import 'server-only';
import { consumeReminderSchedule } from './reminder-schedule-consumer';
import { runReminderScheduler } from './reminder-scheduler';
import type { ReminderProvider } from './reminder-runner';
import type { SubmissionDatabase } from './submission-store';

export async function handleReminderQueue(db: SubmissionDatabase, provider: ReminderProvider, log: (event: string) => void) {
  await consumeReminderSchedule(() => runReminderScheduler(db, provider), log);
}
