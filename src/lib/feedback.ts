import 'server-only';
import type { SubmissionDatabase } from './submission-store';

export async function saveFeedback(db: SubmissionDatabase, email: string, input: unknown) {
  if (!input || typeof input !== 'object') return false;
  const { requestId, name, role, note } = input as Record<string, unknown>;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)) return false;
  if (typeof name !== 'string' || !name.trim() || name.length > 80) return false;
  if (typeof note !== 'string' || !note.trim() || note.length > 2000) return false;
  if (role !== 'sender' && role !== 'receiver' && role !== 'both') return false;
  await db.query(`INSERT INTO digixmas.feedback (account_email, request_id, name, role, note)
    VALUES ($1, $2, $3, $4, $5) ON CONFLICT (account_email, request_id) DO NOTHING`,
  [email, requestId, name.trim(), role, note.trim()]);
  return true;
}
