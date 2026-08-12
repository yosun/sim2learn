import { z } from 'zod';
import { MasterySession, MasterySessionSchema } from './schema';

const STORAGE_KEY = 'worldmatica.mastery.sessions.v1';
const SessionArchiveSchema = z.array(MasterySessionSchema).max(25);

export function loadMasterySessions(storage: Pick<Storage, 'getItem'> = localStorage): MasterySession[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = SessionArchiveSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function persistMasterySession(
  session: MasterySession,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage
): void {
  const previous = loadMasterySessions(storage);
  const withoutCurrent = previous.filter(candidate => candidate.attemptId !== session.attemptId);
  const archive = SessionArchiveSchema.parse([...withoutCurrent, MasterySessionSchema.parse(session)].slice(-25));
  storage.setItem(STORAGE_KEY, JSON.stringify(archive));
}
