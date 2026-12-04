import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { BackendStatusBanner } from '../components/BackendStatusBanner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  BrandMark,
  SketchButton,
  SketchCard,
  StatusBadge,
  WigglyUnderline,
} from '../components/SketchPrimitives';
import { getBackend } from '../lib/backend';
import { toFriendlyErrorMessage } from '../lib/backend/errorUtils';
import type { HostRoomSnapshot, Participant, RoomStatus } from '../types/buzzr';

export function AdminRoomDetailPage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();

  const [snapshot, setSnapshot] = useState<HostRoomSnapshot | null>(null);
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [targetDisqualify, setTargetDisqualify] = useState<Participant | null>(null);

  const fetchDetail = useCallback(async () => {
    try {
      const backend = await getBackend();
      const next = await backend.getHostRoomSnapshotById(roomId);
      setSnapshot(next);
      setError(null);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Unable to load room details.'));
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  useEffect(() => {
    if (!snapshot?.room.id) return;
    document.title = `${snapshot.room.name} | Admin | BUZZR`;
    let unsub: (() => void) | null = null;
    let active = true;

    void getBackend().then((backend) => {
      if (!active) return;
      unsub = backend.subscribeHostRoom({
        roomId: snapshot.room.id,
        onInvalidate: () => void fetchDetail(),
        onPresenceSync: (ids) => setOnlineIds(ids),
        onConnectionChange: () => {},
      });
    });

    return () => {
      active = false;
      unsub?.();
    };
  }, [fetchDetail, snapshot?.room.id, snapshot?.room.name]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 2000);
    } catch {
      setError('Clipboard copy failed.');
    }
  };

  const handleStatusChange = async (status: RoomStatus) => {
    if (!snapshot) return;
    setBusy(true);
    try {
      const backend = await getBackend();
      await backend.updateRoomStatus(snapshot.room.id, status);
      await fetchDetail();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Failed to change room status.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRoom = async () => {
    if (!snapshot) return;
    setBusy(true);
    try {
      const backend = await getBackend();
      await backend.deleteRoom(snapshot.room.id);
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Failed to delete room.'));
      setBusy(false);
    }
  };

  const handleToggleDisqualify = async () => {
    if (!snapshot || !targetDisqualify) return;
    setBusy(true);
    try {
      const backend = await getBackend();
      await backend.disqualifyParticipant(
        snapshot.room.id,
        targetDisqualify.id,
        !targetDisqualify.is_disqualified,
      );
      setTargetDisqualify(null);
      await fetchDetail();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Failed to update participant status.'));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="min-h-dvh flex flex-col">
        <BackendStatusBanner />
        <main className="mx-auto flex max-w-md flex-1 items-center justify-center px-4">
          <SketchCard className="flex items-center gap-3 p-6">
            <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
            <span className="font-bold">Loading room management...</span>
          </SketchCard>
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
            <h1 className="text-xl font-black text-[#991B1B]">Room Not Found</h1>
            <p className="mt-2 text-sm text-ink">{error || 'This room could not be loaded.'}</p>
            <div className="mt-5">
              <Link to="/admin">
                <SketchButton>Back to Admin</SketchButton>
              </Link>
            </div>
          </SketchCard>
        </main>
      </div>
    );
  }

  const { room, current_round, rounds, participants, round_results } = snapshot;
  const joinUrl = `${window.location.origin}/join?code=${encodeURIComponent(room.room_code)}`;
  const onlineSet = new Set(onlineIds);

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner />

      <header className="border-b-2 border-ink bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <Link to="/admin" aria-label="Admin Dashboard">
            <BrandMark compact />
          </Link>
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>All Rooms</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-7 sm:px-6">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] p-4 text-sm font-bold text-[#7F1D1D]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <SketchCard className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-3xl font-black tracking-tight text-ink">{room.name}</h1>
                <span className="rounded border-2 border-ink bg-paper px-3 py-1 font-mono text-base font-black tracking-widest">
                  {room.room_code}
                </span>
                <StatusBadge
                  tone={
                    room.status === 'open'
                      ? 'success'
                      : room.status === 'paused'
                        ? 'warning'
                        : room.status === 'closed'
                          ? 'danger'
                          : 'neutral'
                  }
                >
                  {room.status}
                </StatusBadge>
              </div>
              <WigglyUnderline className="mt-1 w-36" />
              {room.description && <p className="mt-2 text-sm text-muted">{room.description}</p>}
            </div>

            <Link to={`/host/${encodeURIComponent(room.room_code)}`}>
              <SketchButton variant="primary" className="py-3 text-base">
                <Radio className="h-5 w-5" aria-hidden="true" />
                <span>OPEN LIVE HOST DASHBOARD</span>
              </SketchButton>
            </Link>
          </div>

          <div className="mt-6 grid gap-3 border-t-2 border-dashed border-ink/25 pt-5 text-sm sm:grid-cols-4">
            <div>
              <span className="block text-xs font-bold uppercase text-muted">Participants</span>
              <span className="font-mono text-xl font-black tabular-nums">{participants.length}</span>
            </div>
            <div>
              <span className="block text-xs font-bold uppercase text-muted">Total Rounds</span>
              <span className="font-mono text-xl font-black tabular-nums">{rounds.length}</span>
            </div>
            <div>
              <span className="block text-xs font-bold uppercase text-muted">Current Round</span>
              <span className="font-mono text-xl font-black tabular-nums">
                #{current_round?.round_number ?? 1} ({current_round?.status ?? 'waiting'})
              </span>
            </div>
            <div>
              <span className="block text-xs font-bold uppercase text-muted">Scoring / Timer</span>
              <span className="font-mono text-xl font-black tabular-nums">
                +{room.english_points} pts / {room.puzzle_timer_seconds}s
              </span>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t-2 border-dashed border-ink/25 pt-4">
            <div className="flex flex-wrap gap-2">
              <SketchButton
                variant="secondary"
                className="px-3 py-2 text-xs"
                onClick={() => void handleCopy('code', room.room_code)}
              >
                {copiedKey === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'code' ? 'Code Copied' : 'Copy Code'}</span>
              </SketchButton>
              <SketchButton
                variant="secondary"
                className="px-3 py-2 text-xs"
                onClick={() => void handleCopy('link', joinUrl)}
              >
                {copiedKey === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'link' ? 'Join Link Copied' : 'Copy Join Link'}</span>
              </SketchButton>
              {room.status !== 'open' && (
                <SketchButton
                  variant="success"
                  disabled={busy}
                  className="px-3 py-2 text-xs"
                  onClick={() => void handleStatusChange('open')}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{room.status === 'paused' ? 'Resume Room' : 'Open Room'}</span>
                </SketchButton>
              )}
              {room.status === 'open' && (
                <SketchButton
                  variant="warning"
                  disabled={busy}
                  className="px-3 py-2 text-xs"
                  onClick={() => void handleStatusChange('paused')}
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause Room</span>
                </SketchButton>
              )}
              {room.status !== 'closed' && (
                <SketchButton
                  variant="secondary"
                  disabled={busy}
                  className="px-3 py-2 text-xs"
                  onClick={() => void handleStatusChange('closed')}
                >
                  <span>Close Room</span>
                </SketchButton>
              )}
            </div>

            <SketchButton
              variant="danger"
              disabled={busy}
              className="px-3 py-2 text-xs"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete Room</span>
            </SketchButton>
          </div>
        </SketchCard>

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Participant List & Leaderboard */}
          <SketchCard className="p-5 lg:col-span-2">
            <h2 id="participants-cap" className="text-xl font-black text-ink">
              Participants &amp; English Points Leaderboard
            </h2>

            {participants.length === 0 ? (
              <p className="mt-4 text-sm text-muted">
                No participants have joined yet. Share code{' '}
                <span className="font-mono font-bold text-ink">{room.room_code}</span> or copy the
                join link.
              </p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="participants-cap"
                className="table-container-wrap mt-4"
              >
                <table className="sketch-table sketch-table-responsive text-sm">
                  <caption className="visually-hidden">
                    Registered participants and English challenge points
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Rank</th>
                      <th scope="col">Participant</th>
                      <th scope="col">Team</th>
                      <th scope="col">Status</th>
                      <th scope="col">Points</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {participants.map((p, idx) => {
                      const isOnline =
                        onlineSet.has(p.id) || p.connection_status === 'online';
                      return (
                        <tr key={p.id}>
                          <td data-label="Rank" className="font-mono font-black">
                            #{idx + 1}
                          </td>
                          <th scope="row" className="font-bold text-ink">
                            {p.name}
                            {p.is_disqualified && (
                              <span className="ml-2 text-xs font-black text-[#991B1B]">
                                (Disqualified)
                              </span>
                            )}
                          </th>
                          <td data-label="Team" className="text-muted">
                            {p.team_name}
                          </td>
                          <td data-label="Status">
                            <StatusBadge tone={isOnline ? 'success' : 'neutral'}>
                              {isOnline ? 'online' : p.connection_status}
                            </StatusBadge>
                          </td>
                          <td data-label="Points" className="font-mono font-black tabular-nums">
                            {p.total_english_points}
                          </td>
                          <td data-label="Action">
                            <button
                              type="button"
                              onClick={() => setTargetDisqualify(p)}
                              className="inline-flex items-center gap-1 rounded border border-ink px-2 py-1 text-xs font-bold hover:bg-soft-grey"
                            >
                              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{p.is_disqualified ? 'Reinstate' : 'Disqualify'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SketchCard>

          {/* Main Quiz Results History */}
          <SketchCard className="p-5">
            <h2 className="text-xl font-black text-ink">Main Quiz Results</h2>
            <p className="mt-1 text-xs text-muted">
              Host outcomes recorded separately from English challenge points.
            </p>
            {round_results.length === 0 ? (
              <p className="mt-4 text-sm text-muted">No main quiz results recorded yet.</p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {round_results.map((rr) => (
                  <li
                    key={rr.id}
                    className="flex items-center justify-between rounded-lg border border-ink/30 bg-paper px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-ink">
                        R{rr.round_number ?? '?'} — {rr.participant_name}
                      </p>
                      <p className="text-muted">{rr.team_name}</p>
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
        open={confirmDelete}
        title={`Delete Room "${room.name}"?`}
        description="All participants, rounds, buzzer attempts, and scores in this room will be permanently removed."
        confirmLabel="Delete Room"
        tone="danger"
        busy={busy}
        onConfirm={() => void handleDeleteRoom()}
        onCancel={() => setConfirmDelete(false)}
      />

      <ConfirmDialog
        open={Boolean(targetDisqualify)}
        title={
          targetDisqualify?.is_disqualified
            ? `Reinstate ${targetDisqualify?.name}?`
            : `Disqualify ${targetDisqualify?.name}?`
        }
        description={
          targetDisqualify?.is_disqualified
            ? 'This participant will be allowed to buzz in upcoming rounds.'
            : 'This removes them from the active queue immediately and blocks further buzz attempts.'
        }
        confirmLabel={targetDisqualify?.is_disqualified ? 'Reinstate' : 'Disqualify'}
        tone="warning"
        busy={busy}
        onConfirm={() => void handleToggleDisqualify()}
        onCancel={() => setTargetDisqualify(null)}
      />
    </div>
  );
}
