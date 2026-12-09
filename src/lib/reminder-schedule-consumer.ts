import 'server-only';
type SchedulerResult = { status: 'complete' | 'busy' | 'continuation-required'; unknown?: number };

/** Queue delivery must be retried until the durable scan completes. */
export async function consumeReminderSchedule(run: () => Promise<SchedulerResult>, log: (event: string) => void) {
  let result: SchedulerResult;
  try {
    result = await run();
  } catch {
    log('reminder-scan-failed');
    throw new Error('reminder-scan-failed');
  }
  if (result.unknown) log('reminder-send-unknown');
  if (result.status === 'busy' || result.status === 'continuation-required') {
    throw new Error('reminder-scan-incomplete');
  }
  log('reminder-scan-complete');
}
