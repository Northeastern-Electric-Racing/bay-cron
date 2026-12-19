# bay-cron

Sends FinishLine's scheduler heartbeat from a 24/7 server in the bay, instead of GitHub Actions (whose scheduled runs were delayed by hours).

bay-cron doesn't know which jobs exist. Once a minute it sends an authenticated `POST /notifications/tick` to the FinishLine backend. The backend's job registry (`src/backend/src/utils/scheduled-jobs.utils.ts` in FinishLine) decides what is due, claims each scheduled run exactly once, and runs it.

## How it works

There is one job, `src/jobs/tick.ts`:

```ts
export default defineJob({
  name: 'tick',
  schedule: '* * * * *',
  endpoint: '/notifications/tick',
  timeoutMs: 30_000
});
```

The backend replies `202` right away with which jobs it started and which it skipped, then runs them in the background:

```
[2026-12-20T14:00:00.412Z] tick: ok 202 in 38ms {"started":["meeting-attendance","daily-notifications"],"missed":[]}
```

`missed` lists jobs whose scheduled time passed its grace window (usually one hour) with no tick, for example because this server was down. Those runs are skipped, not sent late.

Each request sends the shared secret as the raw `Authorization` header value, with no `Bearer` prefix. The backend rejects anything that doesn't match its own `NOTIFICATION_ENDPOINT_SECRET`.

### Adding or changing a job

Don't do it here. Add it to the registry in FinishLine and deploy the backend; bay-cron needs no change. Per-job run history (last run, success, error) lives in the backend's `Scheduled_Job` table.

## Setup

You need Docker with the Compose plugin and a reachable FinishLine backend.

Create a `.env` in the repo root:

```dotenv
BACKEND_URL=http://host.docker.internal:3001
NOTIFICATION_ENDPOINT_SECRET=<must match the backend's NOTIFICATION_ENDPOINT_SECRET>
```

Leave `BACKEND_URL` without a trailing slash. Never commit `.env`.

bay-cron runs in its own container, so `localhost` inside it means the container itself. To reach a backend running on the same machine, use `host.docker.internal`. The compose file maps it to the host with:

```yaml
extra_hosts:
  - 'host.docker.internal:host-gateway'
```

For a remote backend, set `BACKEND_URL` to its real URL.

> **Testing against a local FinishLine?** Every job really runs. Notifications go to whatever Slack channels and users the backend's database points at. Before starting bay-cron, check that team channels point at a test channel and that seeded users don't carry real people's Slack IDs.

## Running it with Docker

All commands are run from the repo root.

| What | Command |
| --- | --- |
| Build and start (or apply changes) | `docker compose up -d --build` |
| Start without rebuilding | `docker compose up -d` |
| Stop | `docker compose stop` |
| Restart | `docker compose restart` |
| Status and restart count | `docker compose ps` |
| Follow logs | `docker compose logs -f bay-cron` |
| Pull latest and redeploy | `git pull --ff-only && docker compose up -d --build` |

The container uses `restart: always`, so it comes back after crashes and reboots. A crash loop shows up as a rising restart count in `docker ps`. Logs are capped at 3 × 10 MB.

### Checking connectivity

Confirm the container can reach the backend:

```sh
docker exec bay-cron sh -c 'wget -qO- "$BACKEND_URL" || curl -s "$BACKEND_URL"'
```

A working backend responds with `"Welcome to FinishLine"`.

### Triggering a tick manually

A tick only runs jobs that are due. To force one specific job, call its own endpoint instead (for example `/notifications/attendance`). From the backend's host:

```sh
curl -i -X POST http://localhost:3001/notifications/tick -H "Authorization: <secret>"
```

| Response | Meaning |
| --- | --- |
| `200` / `202` | It worked. |
| `401` | Wrong secret or header format. |
| `403` | The backend's `ADMIN_USER_ID` user lacks an `ADMIN`/`APP_ADMIN` role. |
| `500` | Check the backend's logs. |

## TUI
![bay-cron TUI](bay-cron-demo.png)
`bay-cron-tui` is a terminal dashboard that shows:

- The container's state, uptime, restart count, and current commit.
- The tick job, with its last run, next run, and last output line (which lists the backend jobs it started).
- A live tail of the container's logs.

It also runs the start, stop, pull, and build actions above.

### Building

The TUI is a single Go binary, so the server needs no Go or Node installed. Build it anywhere with Go, cross-compiling for the server:

```sh
cd tui
go mod tidy
GOOS=linux GOARCH=amd64 go build -o bay-cron-tui .
scp bay-cron-tui <server>:~/
```

On the server, optionally put it on your `PATH`:

```sh
sudo mv ~/bay-cron-tui /usr/local/bin/
```

### Running

```sh
bay-cron-tui                                   # defaults: ~/Projects/bay-cron, container "bay-cron"
bay-cron-tui -dir /path/to/bay-cron -container bay-cron -lines 2000
```

Your user needs access to Docker without `sudo`, meaning membership in the `docker` group.

### Keys

| Key | Action |
| --- | --- |
| `s` | Start (`docker compose up -d`) |
| `x` | Stop |
| `p` | Pull (`git pull --ff-only`) |
| `b` | Build and restart (`docker compose up -d --build`) |
| `u` | Pull, then build |
| `tab` | Switch between container logs and action output |
| `↑` / `↓`, `PgUp` / `PgDn` | Scroll |
| `f` | Follow the log again |
| `q` | Quit |

### How it reads jobs

The TUI has no separate config. It reads everything from the container's logs:

- **Name, schedule, and timezone** come from the startup `scheduled …` lines. Next runs are computed from those.
- **Last run** is the most recent log line that mentions a job's name or endpoint. The line is shown in red if it looks like a failure, meaning it contains an error word or a 4xx/5xx status. Include the job name in any log line a job prints so this stays accurate.

Git and SSH prompts are disabled for actions, so a `git pull` that needs credentials fails with an error instead of hanging. Quitting during an action leaves the action running in the background.