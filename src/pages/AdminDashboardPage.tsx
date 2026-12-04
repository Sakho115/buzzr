import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  LogOut,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  Trash2,
  XCircle,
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
import { useAuthStore } from '../stores/authStore';
import type {
  AdminDashboardStats,
  HealthCheckReport,
  Room,
  RoomStatus,
} from '../types/buzzr';

export function AdminDashboardPage() {
  const { adminUser, signOut } = useAuthStore();
  const navigate = useNavigate();

  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [roomToDelete, setRoomToDelete] = useState<Room | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [testModeBusy, setTestModeBusy] = useState(false);
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthReport, setHealthReport] = useState<HealthCheckReport | null>(null);

  const loadDashboard = useCallback(async () => {
    setError(null);
    try {
      const backend = await getBackend();
      const [nextStats, nextRooms] = await Promise.all([
        backend.getAdminDashboardStats(),
        backend.listRooms(),
      ]);
      setStats(nextStats);
      setRooms(nextRooms);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Failed to load dashboard data.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = 'Admin Dashboard | BUZZR';
    void loadDashboard();
  }, [loadDashboard]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setError('Clipboard copy was blocked by the browser. Copy manually instead.');
    }
  };

  const handleRoomStatus = async (room: Room, status: RoomStatus) => {
    setBusyRoomId(room.id);
    setError(null);
    try {
      const backend = await getBackend();
      await backend.updateRoomStatus(room.id, status);
      await loadDashboard();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not update room status.'));
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!roomToDelete) return;
    setDeleting(true);
    setError(null);
    try {
      const backend = await getBackend();
      await backend.deleteRoom(roomToDelete.id);
      setRoomToDelete(null);
      await loadDashboard();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Could not delete room.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleResetTestMode = async () => {
    setTestModeBusy(true);
    setError(null);
    try {
      const backend = await getBackend();
      await backend.resetTestMode();
      await loadDashboard();
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Failed to initialize test mode.'));
    } finally {
      setTestModeBusy(false);
    }
  };

  const handleRunHealthCheck = async () => {
    setHealthBusy(true);
    setError(null);
    try {
      const backend = await getBackend();
      const report = await backend.runSystemHealthCheck();
      setHealthReport(report);
    } catch (err) {
      setError(toFriendlyErrorMessage(err, 'Health check failed to execute.'));
    } finally {
      setHealthBusy(false);
    }
  };

  const eventRooms = rooms.filter((r) => !r.is_test_room);
  const testRooms = rooms.filter((r) => r.is_test_room);

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner />

      <header className="border-b-2 border-ink bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link to="/admin" aria-label="Admin Dashboard">
              <BrandMark compact />
            </Link>
            <StatusBadge tone="ink">Admin</StatusBadge>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-bold text-muted">{adminUser?.email}</span>
            <Link to="/admin/rooms/create">
              <SketchButton variant="primary" className="py-2 text-sm">
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Create Room</span>
              </SketchButton>
            </Link>
            <SketchButton
              variant="secondary"
              className="py-2 text-sm"
              onClick={async () => {
                await signOut();
                navigate('/admin/login', { replace: true });
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Logout</span>
            </SketchButton>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-7 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black tracking-tight text-ink">
              Organizer Dashboard
            </h1>
            <WigglyUnderline className="mt-1 w-40" />
          </div>
          <SketchButton
            variant="secondary"
            className="py-2 text-xs"
            onClick={() => void loadDashboard()}
            loading={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </SketchButton>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] p-4 text-sm font-bold text-[#7F1D1D]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Overview Statistics */}
        <section aria-label="Event Overview Statistics">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: 'Total Rooms', value: stats?.total_rooms ?? 0 },
              { label: 'Active Rooms', value: stats?.active_rooms ?? 0 },
              { label: 'Total Participants', value: stats?.total_participants ?? 0 },
              { label: 'Completed Rounds', value: stats?.total_completed_rounds ?? 0 },
              { label: 'Points Awarded', value: stats?.total_english_points_awarded ?? 0 },
            ].map((item) => (
              <SketchCard key={item.label} variant="flat" className="p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">
                  {item.label}
                </p>
                <p className="mt-1 font-mono text-3xl font-black tabular-nums text-ink">
                  {item.value}
                </p>
              </SketchCard>
            ))}
          </div>
        </section>

        {/* Event Rooms List */}
        <section aria-labelledby="rooms-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="rooms-heading" className="text-2xl font-black text-ink">
              Event Rooms
            </h2>
            <Link to="/admin/rooms/create">
              <SketchButton variant="secondary" className="py-2 text-xs">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Room</span>
              </SketchButton>
            </Link>
          </div>

          {eventRooms.length === 0 ? (
            <SketchCard className="p-8 text-center">
              <p className="text-lg font-bold text-ink">No event rooms created yet.</p>
              <p className="mt-1 text-sm text-muted">
                Create your event room to get a shareable room code and live host console.
              </p>
              <div className="mt-5">
                <Link to="/admin/rooms/create">
                  <SketchButton>Create First Room</SketchButton>
                </Link>
              </div>
            </SketchCard>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {eventRooms.map((room) => {
                const joinUrl = `${window.location.origin}/join?code=${encodeURIComponent(room.room_code)}`;
                const busy = busyRoomId === room.id;

                return (
                  <SketchCard key={room.id} className="flex flex-col justify-between p-5">
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-xl font-black text-ink">{room.name}</h3>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="rounded border-2 border-ink bg-paper px-2 py-0.5 font-mono text-sm font-black tracking-widest">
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
                        </div>

                        <div className="text-right text-xs font-bold text-muted">
                          <p>+{room.english_points} pts / puzzle</p>
                          <p>{room.puzzle_timer_seconds}s timer</p>
                        </div>
                      </div>

                      {room.description && (
                        <p className="mt-3 text-sm text-muted">{room.description}</p>
                      )}
                    </div>

                    <div className="mt-5 space-y-3 border-t-2 border-dashed border-ink/20 pt-4">
                      <div className="flex flex-wrap gap-2">
                        <Link to={`/host/${encodeURIComponent(room.room_code)}`}>
                          <SketchButton variant="primary" className="px-3 py-2 text-xs">
                            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Live Host</span>
                          </SketchButton>
                        </Link>
                        <Link to={`/admin/rooms/${encodeURIComponent(room.id)}`}>
                          <SketchButton variant="secondary" className="px-3 py-2 text-xs">
                            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Manage</span>
                          </SketchButton>
                        </Link>
                        <SketchButton
                          variant="secondary"
                          className="px-3 py-2 text-xs"
                          onClick={() => void handleCopy(`code-${room.id}`, room.room_code)}
                        >
                          {copiedKey === `code-${room.id}` ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Code Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy Code</span>
                            </>
                          )}
                        </SketchButton>
                        <SketchButton
                          variant="secondary"
                          className="px-3 py-2 text-xs"
                          onClick={() => void handleCopy(`link-${room.id}`, joinUrl)}
                        >
                          {copiedKey === `link-${room.id}` ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Link Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy Join Link</span>
                            </>
                          )}
                        </SketchButton>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-2">
                          {room.status !== 'open' && (
                            <SketchButton
                              variant="success"
                              disabled={busy}
                              className="px-3 py-1.5 text-xs"
                              onClick={() => void handleRoomStatus(room, 'open')}
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{room.status === 'paused' ? 'Resume Room' : 'Open Room'}</span>
                            </SketchButton>
                          )}
                          {room.status === 'open' && (
                            <SketchButton
                              variant="warning"
                              disabled={busy}
                              className="px-3 py-1.5 text-xs"
                              onClick={() => void handleRoomStatus(room, 'paused')}
                            >
                              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Pause Room</span>
                            </SketchButton>
                          )}
                          {room.status !== 'closed' && (
                            <SketchButton
                              variant="secondary"
                              disabled={busy}
                              className="px-3 py-1.5 text-xs"
                              onClick={() => void handleRoomStatus(room, 'closed')}
                            >
                              <span>Close Room</span>
                            </SketchButton>
                          )}
                        </div>

                        <SketchButton
                          variant="danger"
                          disabled={busy}
                          className="px-3 py-1.5 text-xs"
                          onClick={() => setRoomToDelete(room)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </SketchButton>
                      </div>
                    </div>
                  </SketchCard>
                );
              })}
            </div>
          )}
        </section>

        {/* Event-Day Test Mode & System Health Panel */}
        <section aria-labelledby="test-mode-heading">
          <SketchCard variant="muted" className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded border-2 border-ink bg-white px-2.5 py-0.5 text-xs font-black uppercase tracking-wider">
                  <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Isolated Sandbox</span>
                </div>
                <h2 id="test-mode-heading" className="mt-2 text-2xl font-black text-ink">
                  Event-Day Test Mode &amp; System Health
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Rehearse the complete flow with sample participants and run live diagnostics. Test
                  rooms are strictly isolated from event room metrics.
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <SketchButton
                  variant="secondary"
                  loading={testModeBusy}
                  onClick={() => void handleResetTestMode()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Setup / Reset Test Data</span>
                </SketchButton>
                <SketchButton
                  variant="primary"
                  loading={healthBusy}
                  onClick={() => void handleRunHealthCheck()}
                >
                  <Activity className="h-4 w-4" aria-hidden="true" />
                  <span>Run System Health Check</span>
                </SketchButton>
              </div>
            </div>

            {testRooms.length > 0 && (
              <div className="mt-5 rounded-xl border-2 border-ink bg-white p-4">
                {testRooms.map((tr) => (
                  <div key={tr.id} className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-black text-ink">{tr.name}</p>
                      <p className="text-xs text-muted">
                        Code: <span className="font-mono font-bold text-ink">{tr.room_code}</span> •{' '}
                        Status: <span className="uppercase font-bold">{tr.status}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link to={`/host/${encodeURIComponent(tr.room_code)}`}>
                        <SketchButton variant="primary" className="px-3 py-1.5 text-xs">
                          Open Test Host Dashboard
                        </SketchButton>
                      </Link>
                      <a
                        href={`/join?code=${encodeURIComponent(tr.room_code)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <SketchButton variant="secondary" className="px-3 py-1.5 text-xs">
                          Join Test Room (New Tab)
                        </SketchButton>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {healthReport && (
              <div className="mt-5 rounded-xl border-2 border-ink bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-ink/30 pb-3">
                  <p className="font-black text-ink">
                    Health Diagnostic Summary
                  </p>
                  <StatusBadge tone={healthReport.overallOk ? 'success' : 'danger'}>
                    {healthReport.overallOk ? 'All Checks Passed' : 'Attention Required'}
                  </StatusBadge>
                </div>

                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {healthReport.items.map((item) => (
                    <li
                      key={item.key}
                      className="flex items-start gap-2.5 rounded-lg border border-ink/25 bg-paper p-3 text-xs"
                    >
                      {item.status === 'pass' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4E9B70]" aria-hidden="true" />
                      ) : (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D85B54]" aria-hidden="true" />
                      )}
                      <div>
                        <p className="font-bold text-ink">
                          {item.label}
                          {item.latencyMs !== undefined ? ` (${item.latencyMs}ms)` : ''}
                        </p>
                        <p className="mt-0.5 text-muted">{item.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </SketchCard>
        </section>
      </main>

      <ConfirmDialog
        open={Boolean(roomToDelete)}
        title={`Delete Room "${roomToDelete?.name ?? ''}"?`}
        description="This permanently deletes the room, all participant registrations, rounds, buzzer attempts, and score events. This action cannot be undone."
        confirmLabel="Delete Room"
        tone="danger"
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setRoomToDelete(null)}
      />
    </div>
  );
}
