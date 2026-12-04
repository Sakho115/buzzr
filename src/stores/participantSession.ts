import type { StoredParticipantSession } from '../types/buzzr';

const SESSION_KEY_PREFIX = 'buzzr_participant_session_v1:';

export function saveParticipantSession(session: StoredParticipantSession): void {
  const normalizedCode = session.roomCode.trim().toUpperCase();
  const payload: StoredParticipantSession = {
    ...session,
    roomCode: normalizedCode,
  };
  try {
    window.localStorage.setItem(
      `${SESSION_KEY_PREFIX}${normalizedCode}`,
      JSON.stringify(payload),
    );
  } catch {
    // ignore storage failure
  }
}

export function loadParticipantSession(roomCode: string): StoredParticipantSession | null {
  const normalizedCode = roomCode.trim().toUpperCase();
  try {
    const raw = window.localStorage.getItem(`${SESSION_KEY_PREFIX}${normalizedCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredParticipantSession;
    if (!parsed.participantId || !parsed.sessionSecret || !parsed.roomCode) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearParticipantSession(roomCode: string): void {
  const normalizedCode = roomCode.trim().toUpperCase();
  try {
    window.localStorage.removeItem(`${SESSION_KEY_PREFIX}${normalizedCode}`);
  } catch {
    // ignore
  }
}
