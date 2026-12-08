import { defineJob } from '../types.js';

const MINUTE_MS = 60_000;

export default defineJob({
  name: 'work-package-deadlines',
  schedule: '0 17 * * *',
  endpoint: '/notifications/work-package-deadlines',
  // one Slack message per team per matching work package, so allow for slow Slack days
  timeoutMs: 10 * MINUTE_MS
});