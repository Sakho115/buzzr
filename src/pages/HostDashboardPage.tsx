import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  FastForward,
  Lock,
  Play,
  RotateCcw,
  SkipForward,
  XCircle,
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
import type { HostRoomSnapshot, MainQuizOutcome } from '../types/buzzr';

export function HostDashboardPage() {
  const { roomCode = '' } = useParams();
  const normalizedCode = roomCode.trim().toUpperCase();

  const [snapshot, setSnapshot] = useState<HostRoomSnapshot | null>(null);
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [browserOnline, setBrowserOnline] = useState(true);
  const [realtimeState, setRealtimeState] = useState<RealtimeChannelState>('reconnecting');
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const fetchSnapshot = useCallback(async (): Promise<boolean> => {
    try {
      const backend = await getBackend();
      const next = await backend.getHostRoomSnapshotByCode(normalizedCode);
      setSnapshot(next);
      setBrowserOnline(true);
      setError(null);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/networkerror|failed to fetch|fetch failed|load failed/i.test(msg)) {
        setBrowserOnline(false);
        setRealtimeState('offline');
      }
      setError(toFriendlyErrorMessage(err, 'Unable to load host dashboard.'));
      return false;
    } finally {
      setLoading(false);
    }
  }, [normalizedCode]);

  useEffect(() => {
    document.title = `Host: ${normalizedCode} | BUZZR`;
    void fetchSnapshot();
  }, [fetchSnapshot, normalizedCode]);

  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true);
      setRealtimeState('reconnecting');
      setReconnectNonce((n) => n + 1);
      void fetchSnapshot();
    };
    const onOffline = () => {
      setBrowserOnline(false);
      setRealtimeState('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchSnapshot]);

  // Recovery probe only when disconnected/reconnecting
  useEffect(() => {
    if (browserOnline && realtimeState === 'connected') return;
    const probe = window.setInterval(() => {
      void fetchSnapshot().then((ok) => {
        if (ok) setReconnectNonce((n) => n + 1);
      });
    }, 1000);
    return () => window.clearInterval(probe);
  }, [browserOnline, fetchSnapshot, realtimeState]);

  const roomId = snapshot?.room.id;
  useEffect(() => {
    if (!roomId) return;
    let unsub: (() => void) | null = null;
    let active = true;

    void getBackend().then((backend) => {
      if (!active) return;
      unsub = backend.subscribeHostRoom({
        roomId,
        onInvalidate: () => void fetchSnapshot(),
        onPresenceSync: (ids) => setOnlineIds(ids),
        onConnectionChange: (st) => {
          setRealtimeState(st);
          if (st === 'connected') {
            setBrowserOnline(true);
            void fetchSnapshot();
          } else if (st === 'reconnecting') {
            void fetchSnapshot();
          }
        },
      });
    });

    return () => {
      active = false;
      unsub?.();
    };
  }, [fetchSnapshot, reconnectNonce, roomId]);

  const runHostAction = async (label: string, fn: () => Promise<unknown>) => {
    setActionBusy(label);
    setError(null);
    try {
      await fn();
      await fetchSnapshot();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, `Failed to ${label}.`));
    } finally {
      setActionBusy(null);
    }
  };

  const handleOutcome = async (outcome: MainQuizOutcome) => {
    if (!snapshot) return;
    await runHostAction(outcome, async () => {
      const backend = await getBackend();
      return backend.recordPriorityOutcome(snapshot.room.id, outcome);
    });
  };

  if (loading && !snapshot) {
    return (
      <div className="min-h-dvh flex flex-col">
        <BackendStatusBanner />
        <main className="mx-auto flex max-w-md flex-1 items-center justify-center px-4">
          <SketchCard className="p-6 font-bold">Loading live host console...</SketchCard>
        </main>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-dvh flex flex-col">
        <BackendStatusBanner />
        <main className="mx-auto flex max-w-md flex-1 items-center px-4">
          <SketchCard className="w-full p-6">
            <h1 className="text-xl font-black text-[#991B1B]">Room Unavailable</h1>
            <p className="mt-2 text-sm text-ink">{error || 'Could not load this room.'}</p>
            <div className="mt-5">
              <Link to="/admin">
                <SketchButton>Back to Admin Dashboard</SketchButton>
              </Link>
            </div>
          </SketchCard>
        </main>
      </div>
    );
  }

  const { room, current_round, active_queue, stats, participants, round_results } = snapshot;
  const firstPriority = active_queue.find((q) => q.status === 'active') ?? active_queue[0] ?? null;
  const nextInQueue = active_queue.filter((q) =>
    firstPriority ? q.participant_id !== firstPriority.participant_id : true,
  );
  const onlineSet = new Set(onlineIds);

  const roundStatus = current_round?.status ?? 'waiting';
  const canOpenBuzzer =
    room.status === 'open' && (roundStatus === 'waiting' || roundStatus === 'closed');
  const canCloseBuzzer = roundStatus === 'open';
  const canNextRound = roundStatus !== 'open';

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner compact />

      <header className="border-b-2 border-ink bg-white px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/admin" aria-label="Admin Dashboard">
              <BrandMark compact />
            </Link>
            <span className="text-sm font-black text-ink sm:text-base">{room.name}</span>
            <span className="rounded border-2 border-ink bg-paper px-2.5 py-0.5 font-mono text-sm font-black tracking-widest">
              {room.room_code}
            </span>
            {room.is_test_room && <StatusBadge tone="warning">Test Mode</StatusBadge>}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge tone="ink">Round #{current_round?.round_number ?? 1}</StatusBadge>
            <StatusBadge
              tone={
                roundStatus === 'open'
                  ? 'success'
                  : roundStatus === 'completed'
                    ? 'ink'
                    : roundStatus === 'closed'
                      ? 'danger'
                      : 'neutral'
              }
            >
              {roundStatus === 'open'
                ? 'Buzzer Open'
                : roundStatus === 'completed'
                  ? 'Round Completed'
                  : roundStatus === 'closed'
                    ? 'Buzzer Closed'
                    : 'Waiting'}
            </StatusBadge>
            <ConnectionBadge browserOnline={browserOnline} realtimeState={realtimeState} />
            <Link
              to={`/admin/rooms/${encodeURIComponent(room.id)}`}
              className="inline-flex items-center gap-1 rounded border border-ink/40 px-2.5 py-1 text-xs font-bold text-muted hover:border-ink hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Manage</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] p-4 text-sm font-bold text-[#7F1D1D]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* D. Round Controls Bar */}
        <SketchCard variant="flat" className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-black uppercase tracking-wider text-ink">
                Round #{current_round?.round_number ?? 1} Controls
              </h1>
              <p className="text-xs text-muted">
                Priority is assigned when the server validates each correct submission.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <SketchButton
                variant="success"
                disabled={!canOpenBuzzer || Boolean(actionBusy)}
                loading={actionBusy === 'open'}
                onClick={() =>
                  void runHostAction('open', async () => {
                    const b = await getBackend();
                    return b.openBuzzer(room.id);
                  })
                }
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>OPEN BUZZER</span>
              </SketchButton>

              <SketchButton
                variant="warning"
                disabled={!canCloseBuzzer || Boolean(actionBusy)}
                loading={actionBusy === 'close'}
                onClick={() =>
                  void runHostAction('close', async () => {
                    const b = await getBackend();
                    return b.closeBuzzer(room.id);
                  })
                }
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>CLOSE BUZZER</span>
              </SketchButton>

              <SketchButton
                variant="danger"
                disabled={Boolean(actionBusy)}
                loading={actionBusy === 'reset'}
                onClick={() => setConfirmResetOpen(true)}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>RESET ROUND</span>
              </SketchButton>

              <SketchButton
                variant="primary"
                disabled={!canNextRound || Boolean(actionBusy)}
                loading={actionBusy === 'next'}
                onClick={() =>
                  void runHostAction('next', async () => {
                    const b = await getBackend();
                    return b.nextRound(room.id);
                  })
                }
              >
                <FastForward className="h-4 w-4" aria-hidden="true" />
                <span>NEXT ROUND</span>
              </SketchButton>
            </div>
          </div>
        </SketchCard>

        {/* Primary Live Stage: Current Priority + Next in Queue */}
        <div className="grid gap-6 lg:grid-cols-5">
          {/* A. CURRENT PRIORITY + E. ANSWER RESULT CONTROLS */}
          <SketchCard className="p-6 lg:col-span-3" data-testid="current-priority-panel">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-black uppercase tracking-widest text-muted">
                CURRENT PRIORITY — FIRST ELIGIBLE PARTICIPANT
              </h2>
              {firstPriority && <StatusBadge tone="success">Active Priority</StatusBadge>}
            </div>

            {firstPriority ? (
              <div className="mt-4">
                <div className="rounded-xl border-2 border-ink bg-[#EBF6EF] p-5 sm:p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-mono text-4xl font-black tabular-nums text-ink sm:text-5xl">
                      #{firstPriority.queue_position}
                    </span>
                    {firstPriority.created_at && (
                      <span className="font-mono text-xs font-bold text-muted">
                        Qualified {new Date(firstPriority.created_at).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                  <p
                    data-testid="priority-participant-name"
                    className="mt-2 text-3xl font-black tracking-tight text-ink sm:text-4xl"
                  >
                    {firstPriority.name}
                  </p>
                  <p
                    data-testid="priority-team-name"
                    className="mt-1 text-lg font-bold text-[#14532D]"
                  >
                    {firstPriority.team_name}
                  </p>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <SketchButton
                    variant="success"
                    disabled={Boolean(actionBusy)}
                    loading={actionBusy === 'correct'}
                    onClick={() => void handleOutcome('correct')}
                    className="py-3.5"
                  >
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    <span>MARK CORRECT</span>
                  </SketchButton>

                  <SketchButton
                    variant="danger"
                    disabled={Boolean(actionBusy)}
                    loading={actionBusy === 'incorrect'}
                    onClick={() => void handleOutcome('incorrect')}
                    className="py-3.5"
                  >
                    <XCircle className="h-5 w-5" aria-hidden="true" />
                    <span>MARK INCORRECT</span>
                  </SketchButton>

                  <SketchButton
                    variant="secondary"
                    disabled={Boolean(actionBusy)}
                    loading={actionBusy === 'skipped'}
                    onClick={() => void handleOutcome('skipped')}
                    className="py-3.5"
                  >
                    <SkipForward className="h-5 w-5" aria-hidden="true" />
                    <span>SKIP PARTICIPANT</span>
                  </SketchButton>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border-2 border-dashed border-ink/40 bg-paper p-8 text-center">
                {roundStatus === 'completed' ? (
                  <>
                    <Check className="mx-auto h-10 w-10 text-[#4E9B70]" aria-hidden="true" />
                    <p className="mt-2 text-xl font-black text-ink">Round Completed!</p>
                    <p className="mt-1 text-sm text-muted">
                      Click <strong>NEXT ROUND</strong> when ready for the next projector question.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xl font-black text-ink">No Eligible Participant Yet</p>
                    <p className="mt-1 text-sm text-muted">
                      {roundStatus === 'open'
                        ? 'Buzzer is open — waiting for participants to solve their English puzzle.'
                        : 'Open the buzzer so participants can solve a mini-puzzle and enter the queue.'}
                    </p>
                  </>
                )}
              </div>
            )}
          </SketchCard>

          {/* B. NEXT IN QUEUE */}
          <SketchCard className="p-6 lg:col-span-2" data-testid="next-in-queue-panel">
            <h2 className="text-xs font-black uppercase tracking-widest text-muted">
              NEXT IN QUEUE ({nextInQueue.length})
            </h2>

            {nextInQueue.length === 0 ? (
              <p className="mt-4 text-sm text-muted">
                No additional eligible participants waiting in queue.
              </p>
            ) : (
              <ol className="mt-4 space-y-2.5">
                {nextInQueue.map((item) => (
                  <li
                    key={item.participant_id}
                    className="flex items-center justify-between rounded-lg border-2 border-ink bg-paper px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-lg font-black tabular-nums text-ink">
                        #{item.queue_position}
                      </span>
                      <div>
                        <p className="font-bold text-ink">{item.team_name}</p>
                        <p className="text-xs text-muted">{item.name}</p>
                      </div>
                    </div>
                    <StatusBadge tone="neutral">Waiting</StatusBadge>
                  </li>
                ))}
              </ol>
            )}
          </SketchCard>
        </div>

        {/* C. LIVE STATISTICS */}
        <section aria-label="Round Live Statistics">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Participants', value: stats.total_participants },
              { label: 'Buzz Attempts', value: stats.buzz_attempts },
              { label: 'Solved Correct', value: stats.correct_challenges },
              { label: 'Failed / Expired', value: stats.incorrect_challenges },
              { label: 'Solving Now', value: stats.pending_attempts },
              { label: 'Eligible Queue', value: stats.eligible_participants },
            ].map((stat) => (
              <SketchCard key={stat.label} variant="flat" className="p-3.5">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-muted">
                  {stat.label}
                </span>
                <span className="mt-1 block font-mono text-2xl font-black tabular-nums text-ink">
                  {stat.value}
                </span>
              </SketchCard>
            ))}
          </div>
        </section>

        {/* Leaderboard & Main Quiz Results */}
        <div className="grid gap-6 lg:grid-cols-2">
          <SketchCard variant="flat" className="p-5">
            <h2 className="flex items-center gap-2 text-lg font-black text-ink">
              <Award className="h-5 w-5" aria-hidden="true" />
              <span>English Challenge Leaderboard</span>
            </h2>
            {participants.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Waiting for participants to join.</p>
            ) : (
              <ol className="mt-4 space-y-2">
                {participants.map((p, idx) => {
                  const isOnline = onlineSet.has(p.id) || p.connection_status === 'online';
                  return (
                    <li
                      key={p.id}
                      className="flex items-center justify-between rounded-lg border border-ink/30 bg-white px-3.5 py-2 text-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-black">#{idx + 1}</span>
                        <span className="font-bold text-ink">{p.name}</span>
                        <span className="text-xs text-muted">({p.team_name})</span>
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            isOnline ? 'bg-[#4E9B70]' : 'bg-soft-grey border border-ink/40'
                          }`}
                          title={isOnline ? 'Online' : 'Offline'}
                        />
                      </div>
                      <span className="font-mono font-black tabular-nums">
                        {p.total_english_points} pts
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </SketchCard>

          <SketchCard variant="flat" className="p-5">
            <h2 className="text-lg font-black text-ink">Main Quiz Result Summary</h2>
            <p className="mt-0.5 text-xs text-muted">
              Separate record of main projector quiz answers marked by the host.
            </p>
            {round_results.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No main quiz results recorded yet.</p>
            ) : (
              <ul className="mt-4 space-y-2">
                {round_results.map((rr) => (
                  <li
                    key={rr.id}
                    className="flex items-center justify-between rounded-lg border border-ink/30 bg-white px-3.5 py-2 text-sm"
                  >
                    <div>
                      <span className="font-mono text-xs font-bold text-muted">
                        Round #{rr.round_number ?? '?'}
                      </span>
                      <p className="font-bold text-ink">
                        {rr.participant_name} — {rr.team_name}
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        rr.result === 'correct'
                          ? 'success'
                          : rr.result === 'incorrect'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {rr.result}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </SketchCard>
        </div>
      </main>

      <ConfirmDialog
        open={confirmResetOpen}
        title={`Reset Round #${current_round?.round_number ?? 1}?`}
        description="This clears the active eligible queue and closes pending attempts so you can re-open this round, while preserving all historical attempts, scores, and quiz results."
        confirmLabel="Reset Round"
        tone="danger"
        busy={actionBusy === 'reset'}
        onConfirm={() => {
          void runHostAction('reset', async () => {
            const b = await getBackend();
            const res = await b.resetRound(room.id);
            setConfirmResetOpen(false);
            return res;
          });
        }}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}
