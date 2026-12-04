const FRIENDLY_ERROR_PREFIXES: Array<[string, string]> = [
  ['INVALID_ROOM_CODE:', 'Please enter a valid room code.'],
  ['INVALID_NAME:', 'Please enter a valid participant name (1–60 characters).'],
  ['INVALID_TEAM:', 'Please enter a valid team name (1–60 characters).'],
  ['ROOM_NOT_FOUND:', 'We could not find an event room with that code. Check the spelling and try again.'],
  ['ROOM_CLOSED:', 'This event room is closed and no longer accepting participants.'],
  ['ROOM_PAUSED:', 'This event room is currently paused by the organizer.'],
  ['ROOM_NOT_OPEN:', 'This event room is not open yet. Please wait for the organizer to open it.'],
  ['ROOM_FULL:', 'This room has reached its maximum participant limit.'],
  ['DUPLICATE_PARTICIPANT:', 'That participant and team name are already registered in this room.'],
  ['UNAUTHORIZED_PARTICIPANT:', 'Your session for this room is no longer valid. Please rejoin the room.'],
  ['PARTICIPANT_DISQUALIFIED:', 'You have been marked ineligible by the host for this event.'],
  ['ROUND_CLOSED:', 'The buzzer is currently closed. Wait for the host to open the round.'],
  ['ROUND_COMPLETED:', 'This round is already completed. Wait for the host to start the next round.'],
  ['ROUND_STILL_OPEN:', 'Close the current round buzzer before starting the next round.'],
  ['NO_PRIORITY_PARTICIPANT:', 'There is no eligible participant currently at the front of the queue.'],
  ['DUPLICATE_ROOM_CODE:', 'That room code is already in use. Choose another code.'],
  ['UNAUTHORIZED:', 'Administrator access is required for this action.'],
];

export function toFriendlyErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err ?? '');

  if (raw) {
    console.error('[BUZZR]', raw, err);
  }

  for (const [prefix, friendly] of FRIENDLY_ERROR_PREFIXES) {
    const idx = raw.indexOf(prefix);
    if (idx !== -1) {
      const detail = raw.slice(idx + prefix.length).trim();
      return detail || friendly;
    }
  }

  if (/networkerror|failed to fetch|fetch failed|load failed|err_internet_disconnected/i.test(raw)) {
    return 'Connection lost. Please check your Wi-Fi or mobile signal and try again.';
  }

  if (/invalid login credentials/i.test(raw)) {
    return 'Incorrect email or password.';
  }

  return fallback;
}
