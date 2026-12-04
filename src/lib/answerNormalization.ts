/**
 * Normalizes a puzzle answer identically to PostgreSQL `public.normalize_answer`:
 * - lowercases
 * - turns hyphens and underscores into spaces
 * - strips non-alphanumeric characters (except whitespace)
 * - collapses consecutive whitespace and trims
 */
export function normalizeAnswer(value: string): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAnswerMatch(
  submitted: string,
  correctAnswer: string,
  acceptedAnswers: string[] = [],
): boolean {
  const normalized = normalizeAnswer(submitted);
  if (!normalized) return false;

  if (normalized === normalizeAnswer(correctAnswer)) {
    return true;
  }

  return acceptedAnswers.some((alt) => normalizeAnswer(alt) === normalized);
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates an easy-to-announce 6-character uppercase room code without ambiguous
 * characters (0, O, 1, I, L).
 */
export function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

export function generateSessionSecret(): string {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.randomUUID) {
    return `${globalThis.crypto.randomUUID()}-${globalThis.crypto.randomUUID()}`;
  }
  return `sec-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
