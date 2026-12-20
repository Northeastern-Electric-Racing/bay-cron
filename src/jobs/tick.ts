import { defineJob } from '../types.js';

// FinishLine's backend owns the job list and schedules (src/backend/src/utils/scheduled-jobs.utils.ts).
// bay-cron only supplies the heartbeat, so this should be the only job here.
export default defineJob({
  name: 'tick',
  schedule: '* * * * *',
  endpoint: '/notifications/tick',
  // the backend responds as soon as it has claimed due jobs and runs them in the background
  timeoutMs: 30_000
});
