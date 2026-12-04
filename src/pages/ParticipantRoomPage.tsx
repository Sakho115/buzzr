import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  LogOut,
  RefreshCw,
  Send,
  Timer,
  XCircle,
  Zap,
} from 'lucide-react';
import { BackendStatusBanner } from '../components/BackendStatusBanner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ConnectionBadge } from '../components/ConnectionBadge';
import {
  BrandMark,
  SketchButton,
  SketchCard,
  StatusBadge,
} from '../components/SketchPrimitives';
import { getBackend } from '../lib/backend';
import { toFriendlyErrorMessage } from '../lib/backend/errorUtils';
import type { RealtimeChannelState } from '../lib/backend/interface';
import {
  clearParticipantSession,
  loadParticipantSession,
} from '../stores/participantSession';
import type { ParticipantSnapshot, SubmitAnswerResult } from '../types/buzzr';

export function ParticipantRoomPage() {
  const { roomCode = '' } = useParams();
  const normalizedCode = roomCode.trim().toUpperCase();
  const storedSession = useMemo(
    () => loadParticipantSession(normalizedCode),
    [normalizedCode],
  );

  const [snapshot, setSnapshot] = useState<ParticipantSnapshot | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [browserOnline, setBrowserOnline] = useState(true);
  const [realtimeState, setRealtimeState] = useState<RealtimeChannelState>('reconnecting');
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const [isBuzzing, setIsBuzzing] = useState(false);
  const buzzLockRef = useRef(false);

  const [answerText, setAnswerText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<SubmitAnswerResult | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(20);
  const [dismissedAttemptId, setDismissedAttemptId] = useState<string | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  const answerInputRef = useRef<HTMLInputElement>(null);
  const lastAttemptIdRef = useRef<string | null>(null);

  const fetchSnapshot = useCallback(async (): Promise<boolean> => {
    if (!storedSession) {
      setLoading(false);
      return false;
    }
    try {
      const backend = await getBackend();
      const next = await backend.getParticipantState({
        roomCode: normalizedCode,
        participantId: storedSession.participantId,
        sessionSecret: storedSession.sessionSecret,
      });
      const serverMs = Date.parse(next.server_now);
      if (!Number.isNaN(serverMs)) {
        setClockOffsetMs(serverMs - Date.now());
      }
      setSnapshot(next);
      setBrowserOnline(true);
      setLoadError(null);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/networkerror|failed to fetch|fetch failed|load failed/i.test(msg)) {
        setBrowserOnline(false);
        setRealtimeState('offline');
      }
      setLoadError(
        toFriendlyErrorMessage(err, 'Unable to load room state. Please check your connection.'),
      );
      return false;
    } finally {
      setLoading(false);
    }
  }, [normalizedCode, storedSession]);

  useEffect(() => {
    document.title = `${normalizedCode || 'Room'} | BUZZR`;
  }, [normalizedCode]);

  // Initial load + safe puzzle preloading
  useEffect(() => {
    void fetchSnapshot();
    void getBackend().then((b) => b.getSafePuzzleCatalog().catch(() => []));
  }, [fetchSnapshot]);

  // Browser online/offline tracking
  useEffect(() => {
    const handleOnline = () => {
      setBrowserOnline(true);
      setRealtimeState('reconnecting');
      setReconnectNonce((n) => n + 1);
      void fetchSnapshot();
      if (storedSession) {
        void getBackend().then((b) =>
          b
            .setParticipantConnection({
              participantId: storedSession.participantId,
              sessionSecret: storedSession.sessionSecret,
              status: 'online',
            })
            .catch(() => {}),
        );
      }
    };
    const handleOffline = () => {
      setBrowserOnline(false);
      setRealtimeState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [fetchSnapshot, storedSession]);

  // Recovery probe ONLY while disconnected/reconnecting (zero polling when connected)
  useEffect(() => {
    if (browserOnline && realtimeState === 'connected') return;
    const probe = window.setInterval(() => {
      void fetchSnapshot().then((ok) => {
        if (ok) setReconnectNonce((n) => n + 1);
      });
    }, 1000);
    return () => window.clearInterval(probe);
  }, [browserOnline, fetchSnapshot, realtimeState]);

  // Realtime subscription once room ID is known
  const roomId = snapshot?.room.id;
  useEffect(() => {
    if (!roomId || !storedSession) return;
    let unsubscribe: (() => void) | null = null;
    let active = true;

    void getBackend().then((backend) => {
      if (!active) return;
      unsubscribe = backend.subscribeParticipantRoom({
        roomId,
        participantId: storedSession.participantId,
        name: storedSession.name,
        teamName: storedSession.teamName,
        onInvalidate: () => {
          void fetchSnapshot();
        },
        onConnectionChange: (nextState) => {
          setRealtimeState(nextState);
          if (nextState === 'connected') {
            setBrowserOnline(true);
            void fetchSnapshot();
          } else if (nextState === 'reconnecting') {
            void fetchSnapshot();
          }
        },
      });
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [fetchSnapshot, reconnectNonce, roomId, storedSession]);

  // Reset typed answer only when a genuinely new buzz attempt arrives
  const activeAttempt = snapshot?.attempt ?? null;
  useEffect(() => {
    if (!activeAttempt) {
      lastAttemptIdRef.current = null;
      setSubmitResult(null);
      setAnswerText('');
      return;
    }
    if (lastAttemptIdRef.current !== activeAttempt.id) {
      lastAttemptIdRef.current = activeAttempt.id;
      setAnswerText('');
      setSubmitResult(null);
      setDismissedAttemptId(null);
      setActionError(null);
      if (activeAttempt.status === 'pending') {
        requestAnimationFrame(() => answerInputRef.current?.focus());
      }
    }
  }, [activeAttempt]);

  // Live countdown synchronized with server clock offset
  useEffect(() => {
    if (!activeAttempt || activeAttempt.status !== 'pending') return;
    const deadlineMs = Date.parse(activeAttempt.deadline_at);

    const tick = () => {
      const remainingMs = deadlineMs - (Date.now() + clockOffsetMs);
      const nextSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
      setSecondsLeft(nextSeconds);
      if (remainingMs <= 0) {
        void fetchSnapshot();
      }
    };

    tick();
    const interval = window.setInterval(tick, 150);
    return () => window.clearInterval(interval);
  }, [activeAttempt, clockOffsetMs, fetchSnapshot]);

  const isConnected = browserOnline && realtimeState === 'connected';

  const handleBuzz = async () => {
    if (!storedSession || buzzLockRef.current || isBuzzing) return;
    if (!browserOnline) {
      setActionError('You are offline. Wait for your connection to return before buzzing.');
      return;
    }

    buzzLockRef.current = true;
    setIsBuzzing(true);
    setActionError(null);

    try {
      const backend = await getBackend();
      const res = await backend.requestBuzz({
        participantId: storedSession.participantId,
        sessionSecret: storedSession.sessionSecret,
      });
      const serverMs = Date.parse(res.server_now);
      if (!Number.isNaN(serverMs)) setClockOffsetMs(serverMs - Date.now());
      await fetchSnapshot();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/networkerror|failed to fetch|fetch failed|load failed/i.test(msg)) {
        setBrowserOnline(false);
        setRealtimeState('offline');
      }
      setActionError(toFriendlyErrorMessage(err, 'Could not register buzz. Please try again.'));
      await fetchSnapshot();
    } finally {
      buzzLockRef.current = false;
      setIsBuzzing(false);
    }
  };

  const handleSubmitAnswer = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!storedSession || !activeAttempt || isSubmitting) return;

    if (!browserOnline) {
      setActionError(
        'Cannot submit while offline. Your answer is kept below — retry as soon as connection returns.',
      );
      return;
    }

    const trimmed = answerText.trim();
    if (!trimmed) {
      setActionError('Type your answer before submitting.');
      answerInputRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    setActionError(null);

    try {
      const backend = await getBackend();
      const res = await backend.submitPuzzleAnswer({
        attemptId: activeAttempt.id,
        participantId: storedSession.participantId,
        sessionSecret: storedSession.sessionSecret,
        answer: trimmed,
      });
      setSubmitResult(res);
      await fetchSnapshot();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/networkerror|failed to fetch|fetch failed|load failed/i.test(msg)) {
        setBrowserOnline(false);
        setRealtimeState('offline');
      }
      setActionError(
        toFriendlyErrorMessage(
          err,
          'Submission failed before reaching the server. Check your connection and retry.',
        ),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    if (!storedSession) return;
    setIsWithdrawing(true);
    try {
      const backend = await getBackend();
      await backend.withdrawFromQueue({
        participantId: storedSession.participantId,
        sessionSecret: storedSession.sessionSecret,
      });
      setWithdrawOpen(false);
      await fetchSnapshot();
    } catch (err) {
      setActionError(toFriendlyErrorMessage(err, 'Could not withdraw right now.'));
    } finally {
      setIsWithdrawing(false);
    }
  };

  if (!storedSession) {
    return (
      <div className="min-h-dvh flex flex-col">
        <BackendStatusBanner />
        <main className="mx-auto flex max-w-md flex-1 items-center px-4 py-12">
          <SketchCard className="w-full p-6 text-center">
            <h1 className="text-2xl font-black">Join Room {normalizedCode}</h1>
            <p className="mt-2 text-sm text-muted">
              No active participant session was found on this device for room{' '}
              <span className="font-mono font-bold text-ink">{normalizedCode}</span>.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <Link to={`/join?code=${encodeURIComponent(normalizedCode)}`}>
                <SketchButton className="w-full">Go to Join Form</SketchButton>
              </Link>
              <Link to="/" className="text-sm font-bold text-muted hover:text-ink">
                Back to Home
              </Link>
            </div>
          </SketchCard>
        </main>
      </div>
    );
  }

  if (loading && !snapshot) {
    return (
      <div className="min-h-dvh flex flex-col">
        <BackendStatusBanner />
        <main className="mx-auto flex max-w-md flex-1 items-center justify-center px-4">
          <SketchCard className="flex items-center gap-3 p-6">
            <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
            <span className="font-bold">Connecting to room {normalizedCode}...</span>
          </SketchCard>
        </main>
      </div>
    );
  }

  if (loadError && !snapshot) {
    return (
      <div className="min-h-dvh flex flex-col">
        <BackendStatusBanner />
        <main className="mx-auto flex max-w-md flex-1 items-center px-4">
          <SketchCard className="w-full p-6">
            <h1 className="text-xl font-black text-[#991B1B]">Unable to Load Room</h1>
            <p className="mt-2 text-sm text-ink">{loadError}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <SketchButton onClick={() => void fetchSnapshot()}>Retry</SketchButton>
              <Link to={`/join?code=${encodeURIComponent(normalizedCode)}`}>
                <SketchButton variant="secondary">Rejoin Room</SketchButton>
              </Link>
            </div>
          </SketchCard>
        </main>
      </div>
    );
  }

  const room = snapshot!.room;
  const participant = snapshot!.participant;
  const round = snapshot!.round;
  const myQueue = snapshot!.my_queue;
  const totalSeconds = room.puzzle_timer_seconds || 20;
  const progressPct = Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100));

  const isRoomOpen = room.status === 'open';
  const isRoundOpen = round?.status === 'open';
  const canBuzz =
    isRoomOpen &&
    isRoundOpen &&
    !participant.is_disqualified &&
    !activeAttempt &&
    browserOnline &&
    !isBuzzing;

  const showOutcomeScreen =
    activeAttempt &&
    activeAttempt.status !== 'pending' &&
    dismissedAttemptId !== activeAttempt.id;

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner compact />

      <header className="border-b-2 border-ink bg-white px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandMark compact />
            <span className="rounded border-2 border-ink bg-paper px-2 py-0.5 font-mono text-xs font-black tracking-wider">
              {room.room_code}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <ConnectionBadge browserOnline={browserOnline} realtimeState={realtimeState} />
            <button
              type="button"
              onClick={() => {
                clearParticipantSession(normalizedCode);
                window.location.href = '/join';
              }}
              className="inline-flex min-h-[36px] items-center gap-1 rounded border border-ink/40 px-2.5 py-1 text-xs font-bold text-muted hover:border-ink hover:text-ink"
              title="Leave room session"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Leave</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
        {/* Player Identity & Points Card */}
        <SketchCard variant="flat" className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-muted">{room.name}</p>
              <h1 className="mt-0.5 text-xl font-black text-ink sm:text-2xl">{participant.name}</h1>
              <p className="text-sm font-bold text-muted">Team: {participant.team_name}</p>
            </div>

            <div className="flex items-center gap-3">
              <div className="rounded-lg border-2 border-ink bg-paper px-4 py-2 text-right">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-muted">
                  English Points
                </span>
                <span
                  data-testid="participant-points"
                  className="inline-flex items-center gap-1 font-mono text-2xl font-black tabular-nums text-ink"
                >
                  <Award className="h-5 w-5" aria-hidden="true" />
                  {participant.total_english_points}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-ink/25 pt-3 text-xs font-bold">
            <div className="flex items-center gap-2">
              <span className="uppercase tracking-wider text-muted">
                Round #{round?.round_number ?? 1}
              </span>
              {room.status === 'closed' ? (
                <StatusBadge tone="danger">Room Closed</StatusBadge>
              ) : room.status === 'paused' ? (
                <StatusBadge tone="warning">Room Paused</StatusBadge>
              ) : round?.status === 'open' ? (
                <StatusBadge tone="success">Buzzer Open</StatusBadge>
              ) : round?.status === 'completed' ? (
                <StatusBadge tone="ink">Round Completed</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Waiting for Host</StatusBadge>
              )}
            </div>
            {!isConnected && (
              <span className="text-[#991B1B]">
                Live updates paused — reconnecting automatically
              </span>
            )}
          </div>
        </SketchCard>

        {!browserOnline && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] p-4 text-sm font-bold text-[#7F1D1D]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              You are currently offline. Actions cannot be confirmed until connection returns — no
              fake success states will be shown.
            </span>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] p-4 text-sm font-bold text-[#7F1D1D]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
        )}

        {participant.is_disqualified && (
          <SketchCard className="border-[#D85B54] bg-[#FCECEB] p-6 text-center">
            <h2 className="text-xl font-black text-[#7F1D1D]">Marked Ineligible by Host</h2>
            <p className="mt-2 text-sm text-[#7F1D1D]">
              The event host has paused or disqualified your entry for this session.
            </p>
          </SketchCard>
        )}

        {/* Active Puzzle Challenge View */}
        {!participant.is_disqualified && activeAttempt && activeAttempt.status === 'pending' && (
          <SketchCard className="p-6 sm:p-8" data-testid="puzzle-screen">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-muted">
                  ENGLISH CHALLENGE
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <StatusBadge tone="ink">{activeAttempt.puzzle.category}</StatusBadge>
                  <StatusBadge tone="neutral">{activeAttempt.puzzle.difficulty}</StatusBadge>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-lg border-2 border-ink bg-paper px-3.5 py-2">
                <Timer className="h-5 w-5 text-ink" aria-hidden="true" />
                <span
                  data-testid="puzzle-timer"
                  className={`font-mono text-3xl font-black tabular-nums ${
                    secondsLeft <= 5 ? 'text-[#991B1B]' : 'text-ink'
                  }`}
                >
                  {secondsLeft}
                </span>
                <span className="text-xs font-bold text-muted">sec</span>
              </div>
            </div>

            <div
              aria-hidden="true"
              className="mt-4 h-2.5 w-full overflow-hidden rounded-full border border-ink bg-soft-grey"
            >
              <div
                className={`h-full transition-[width] duration-150 ${
                  secondsLeft <= 5 ? 'bg-[#D85B54]' : 'bg-ink'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="mt-6 rounded-xl border-2 border-ink bg-paper p-5 sm:p-6">
              <p
                data-testid="puzzle-content"
                className="whitespace-pre-line font-sans text-lg font-bold leading-relaxed text-ink sm:text-xl"
              >
                {activeAttempt.puzzle.puzzle_content}
              </p>
            </div>

            <form onSubmit={handleSubmitAnswer} className="mt-6 space-y-4">
              <div>
                <label htmlFor="puzzle-answer" className="block text-sm font-bold text-ink">
                  Your Answer
                </label>
                <input
                  ref={answerInputRef}
                  id="puzzle-answer"
                  name="answer"
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="send"
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) {
                        return;
                      }
                      e.preventDefault();
                      void handleSubmitAnswer();
                    }
                  }}
                  disabled={isSubmitting || secondsLeft <= 0}
                  className="sketch-input mt-1.5 font-semibold"
                  placeholder="Type your answer..."
                />
              </div>

              <SketchButton
                type="submit"
                variant="primary"
                loading={isSubmitting}
                disabled={isSubmitting || secondsLeft <= 0}
                className="w-full py-3.5 text-base"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>SUBMIT ANSWER</span>
              </SketchButton>
            </form>
          </SketchCard>
        )}

        {/* Attempt Outcome View (Correct / Incorrect / Expired) */}
        {!participant.is_disqualified && showOutcomeScreen && (
          <SketchCard className="p-6 sm:p-8" data-testid="attempt-outcome">
            {activeAttempt.status === 'correct' ? (
              <div>
                <div className="inline-flex items-center gap-2 rounded-lg border-2 border-[#4E9B70] bg-[#EBF6EF] px-3 py-1.5 text-sm font-black text-[#14532D]">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  <span>CORRECT!</span>
                </div>

                <h2 className="mt-4 text-2xl font-black text-ink sm:text-3xl">
                  You&apos;re eligible to answer.
                </h2>

                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border-2 border-ink bg-paper p-4">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted">
                      Queue Position
                    </span>
                    <p
                      data-testid="queue-position-badge"
                      className="mt-1 font-mono text-3xl font-black tabular-nums text-ink"
                    >
                      #{myQueue?.queue_position ?? activeAttempt.queue_position}
                    </p>
                    <p className="mt-1 text-xs font-bold text-ink">
                      {myQueue?.status === 'active'
                        ? 'CURRENT PRIORITY — Get ready to answer!'
                        : myQueue?.status === 'waiting'
                          ? 'In queue — stand by if priority advances.'
                          : `Status: ${myQueue?.status ?? 'recorded'}`}
                    </p>
                  </div>

                  <div className="rounded-lg border-2 border-ink bg-paper p-4">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted">
                      Challenge Points
                    </span>
                    <p className="mt-1 font-mono text-3xl font-black tabular-nums text-[#14532D]">
                      +{submitResult?.points_awarded ?? room.english_points}
                    </p>
                    <p className="mt-1 text-xs font-bold text-muted">
                      Total score: {participant.total_english_points} pts
                    </p>
                  </div>
                </div>

                {activeAttempt.explanation && (
                  <p className="mt-4 rounded-lg border border-dashed border-ink/40 bg-paper p-3 text-sm text-ink">
                    <span className="font-bold">Explanation:</span> {activeAttempt.explanation}
                  </p>
                )}

                <p className="mt-4 text-xs text-muted">
                  Priority is assigned when the server validates your correct submission.
                </p>

                {(myQueue?.status === 'active' || myQueue?.status === 'waiting') && (
                  <div className="mt-5 flex justify-end">
                    <SketchButton
                      variant="secondary"
                      onClick={() => setWithdrawOpen(true)}
                      className="text-xs"
                    >
                      Withdraw from Queue
                    </SketchButton>
                  </div>
                )}
              </div>
            ) : activeAttempt.status === 'incorrect' ? (
              <div>
                <div className="inline-flex items-center gap-2 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] px-3 py-1.5 text-sm font-black text-[#7F1D1D]">
                  <XCircle className="h-5 w-5" aria-hidden="true" />
                  <span>NOT QUITE!</span>
                </div>
                <h2 className="mt-4 text-2xl font-black text-ink">
                  That answer did not match.
                </h2>
                <p className="mt-2 text-sm text-muted">
                  No English challenge points were awarded for this round. Wait for the host to
                  open the next round.
                </p>
                {activeAttempt.explanation && (
                  <p className="mt-4 rounded-lg border border-dashed border-ink/40 bg-paper p-3 text-sm text-ink">
                    <span className="font-bold">Answer note:</span> {activeAttempt.explanation}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <div className="inline-flex items-center gap-2 rounded-lg border-2 border-[#E8B94D] bg-[#FDF6E2] px-3 py-1.5 text-sm font-black text-ink">
                  <Clock className="h-5 w-5" aria-hidden="true" />
                  <span>TIME&apos;S UP!</span>
                </div>
                <h2 className="mt-4 text-2xl font-black text-ink">
                  Your {totalSeconds}-second challenge window expired.
                </h2>
                <p className="mt-2 text-sm text-muted">
                  Return to the waiting screen and get ready when the host opens the next round.
                </p>
                {activeAttempt.explanation && (
                  <p className="mt-4 rounded-lg border border-dashed border-ink/40 bg-paper p-3 text-sm text-ink">
                    <span className="font-bold">Answer note:</span> {activeAttempt.explanation}
                  </p>
                )}
                <div className="mt-5">
                  <SketchButton
                    variant="secondary"
                    onClick={() => setDismissedAttemptId(activeAttempt.id)}
                  >
                    Return to Waiting Screen
                  </SketchButton>
                </div>
              </div>
            )}
          </SketchCard>
        )}

        {/* Primary BUZZ! Card */}
        {!participant.is_disqualified && (!activeAttempt || dismissedAttemptId === activeAttempt.id) && (
          <SketchCard className="p-6 text-center sm:p-8">
            {room.status === 'closed' ? (
              <div className="py-6">
                <h2 className="text-2xl font-black text-ink">Event Room Closed</h2>
                <p className="mt-2 text-sm text-muted">
                  Thanks for playing! Your final English challenge score is{' '}
                  <span className="font-bold text-ink">{participant.total_english_points} pts</span>.
                </p>
              </div>
            ) : room.status === 'paused' ? (
              <div className="py-6">
                <h2 className="text-2xl font-black text-ink">Room Paused</h2>
                <p className="mt-2 text-sm text-muted">
                  The organizer paused this room briefly. Stay on this page — updates appear
                  automatically.
                </p>
              </div>
            ) : dismissedAttemptId === activeAttempt?.id ? (
              <div className="py-6">
                <h2 className="text-xl font-black text-ink">Waiting for Next Round</h2>
                <p className="mt-2 text-sm text-muted">
                  Your attempt for Round #{round?.round_number ?? 1} has ended. Stay ready for the
                  host to start the next round.
                </p>
              </div>
            ) : (
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted">
                  {isRoundOpen
                    ? 'Round Open — Tap fast to receive your English challenge!'
                    : round?.status === 'completed'
                      ? 'Round completed — waiting for the host to start the next round.'
                      : 'Waiting for the host to open the buzzer...'}
                </p>

                <button
                  type="button"
                  data-testid="buzz-button"
                  disabled={!canBuzz}
                  onClick={() => void handleBuzz()}
                  className={`buzzer-giant buzzer-pulse mt-5 flex w-full flex-col items-center justify-center gap-2 px-6 py-8 font-black tracking-wider ${
                    canBuzz
                      ? 'bg-ink text-paper'
                      : 'bg-soft-grey text-muted'
                  }`}
                >
                  <Zap
                    className={`h-12 w-12 ${canBuzz ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="text-4xl sm:text-5xl">
                    {isBuzzing ? 'BUZZING...' : 'BUZZ!'}
                  </span>
                  <span className="text-xs font-bold uppercase tracking-widest opacity-80">
                    {canBuzz
                      ? `Solve a ${totalSeconds}s English puzzle to qualify`
                      : !browserOnline
                        ? 'Reconnect to buzz'
                        : 'Buzzer Locked'}
                  </span>
                </button>

                <p className="mt-4 text-xs text-muted">
                  Priority is assigned when the server validates your correct submission.
                </p>
              </div>
            )}
          </SketchCard>
        )}

        {/* Live Eligible Queue Summary */}
        {snapshot && snapshot.active_queue.length > 0 && (
          <SketchCard variant="flat" className="p-5">
            <h2 className="text-sm font-black uppercase tracking-wider text-ink">
              Round #{round?.round_number ?? 1} Answer Queue
            </h2>
            <ol className="mt-3 space-y-2">
              {snapshot.active_queue.map((item) => {
                const isMe = item.participant_id === participant.id;
                const isFirst = item.status === 'active';
                return (
                  <li
                    key={item.participant_id}
                    className={`flex items-center justify-between rounded-lg border-2 px-3.5 py-2.5 text-sm ${
                      isFirst
                        ? 'border-ink bg-[#EBF6EF] font-bold'
                        : isMe
                          ? 'border-ink bg-paper font-bold'
                          : 'border-ink/30 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-black tabular-nums">
                        #{item.queue_position}
                      </span>
                      <span>
                        {item.team_name} — {item.name}
                        {isMe ? ' (You)' : ''}
                      </span>
                    </div>
                    {isFirst && <StatusBadge tone="success">Priority</StatusBadge>}
                  </li>
                );
              })}
            </ol>
          </SketchCard>
        )}
      </main>

      <ConfirmDialog
        open={withdrawOpen}
        title="Withdraw from Answer Queue?"
        description="You will give up your current position in this round's answer queue, and priority will move to the next eligible participant. Your English challenge points remain yours."
        confirmLabel="Withdraw"
        tone="warning"
        busy={isWithdrawing}
        onConfirm={() => void handleWithdraw()}
        onCancel={() => setWithdrawOpen(false)}
      />
    </div>
  );
}
