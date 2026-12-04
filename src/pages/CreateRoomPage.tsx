import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { AlertCircle, ArrowLeft, RefreshCw } from 'lucide-react';
import { BackendStatusBanner } from '../components/BackendStatusBanner';
import { BrandMark, SketchButton, SketchCard, WigglyUnderline } from '../components/SketchPrimitives';
import { generateRoomCode } from '../lib/answerNormalization';
import { getBackend } from '../lib/backend';
import { toFriendlyErrorMessage } from '../lib/backend/errorUtils';
import type { RoomStatus } from '../types/buzzr';

interface CreateRoomFormValues {
  name: string;
  room_code: string;
  description: string;
  max_participants: string;
  english_points: number;
  puzzle_timer_seconds: number;
  status: RoomStatus;
}

export function CreateRoomPage() {
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors },
  } = useForm<CreateRoomFormValues>({
    defaultValues: {
      name: '',
      room_code: generateRoomCode(6),
      description: '',
      max_participants: '',
      english_points: 5,
      puzzle_timer_seconds: 20,
      status: 'open',
    },
    mode: 'onBlur',
  });

  useEffect(() => {
    document.title = 'Create Room | BUZZR';
  }, []);

  const onSubmit = async (values: CreateRoomFormValues) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const backend = await getBackend();
      const maxPart = values.max_participants.trim()
        ? Number(values.max_participants.trim())
        : null;
      const room = await backend.createRoom({
        name: values.name.trim(),
        room_code: values.room_code.trim().toUpperCase(),
        description: values.description.trim() || undefined,
        max_participants: maxPart && !Number.isNaN(maxPart) ? maxPart : null,
        english_points: Number(values.english_points),
        puzzle_timer_seconds: Number(values.puzzle_timer_seconds),
        status: values.status,
      });
      navigate(`/admin/rooms/${encodeURIComponent(room.id)}`, { replace: true });
    } catch (err) {
      setSubmitError(toFriendlyErrorMessage(err, 'Failed to create room.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner />

      <header className="border-b-2 border-ink bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link to="/admin" aria-label="Admin Dashboard">
            <BrandMark compact />
          </Link>
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6">
        <SketchCard className="p-6 sm:p-8">
          <h1 className="text-3xl font-black tracking-tight text-ink">Create Event Room</h1>
          <WigglyUnderline className="mt-1 w-40" />
          <p className="mt-2 text-sm text-muted">
            Configure your quiz room code, challenge scoring, and countdown duration.
          </p>

          {submitError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] p-3.5 text-sm font-semibold text-[#7F1D1D]"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <form
            onSubmit={handleSubmit(onSubmit, (errs) => {
              if (errs.name) setFocus('name');
              else if (errs.room_code) setFocus('room_code');
            })}
            noValidate
            className="mt-6 space-y-5"
          >
            <div>
              <label htmlFor="room-name" className="block text-sm font-bold text-ink">
                Room Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="room-name"
                type="text"
                aria-invalid={errors.name ? 'true' : 'false'}
                className="sketch-input mt-1.5"
                placeholder="English Club Finals — Session A"
                {...register('name', {
                  required: 'Enter a room name.',
                  minLength: { value: 2, message: 'Room name must be at least 2 characters.' },
                })}
              />
              {errors.name && (
                <p className="mt-1 text-xs font-bold text-[#991B1B]">{errors.name.message}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="room-code" className="block text-sm font-bold text-ink">
                  Room Code <span aria-hidden="true">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setValue('room_code', generateRoomCode(6), { shouldValidate: true })}
                  className="inline-flex items-center gap-1 text-xs font-bold text-ink underline-offset-2 hover:underline"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Regenerate</span>
                </button>
              </div>
              <span className="mt-0.5 block text-xs text-muted">
                Easy-to-read uppercase code (excludes 0/O and 1/I/L by default).
              </span>
              <input
                id="room-code"
                type="text"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-invalid={errors.room_code ? 'true' : 'false'}
                className="sketch-input mt-1.5 font-mono font-black uppercase tracking-widest"
                {...register('room_code', {
                  required: 'Room code is required.',
                  pattern: {
                    value: /^[A-Za-z0-9-]{3,16}$/,
                    message: 'Use 3–16 letters, numbers, or hyphens.',
                  },
                })}
              />
              {errors.room_code && (
                <p className="mt-1 text-xs font-bold text-[#991B1B]">{errors.room_code.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="room-desc" className="block text-sm font-bold text-ink">
                Event Description <span className="text-xs font-normal text-muted">(optional)</span>
              </label>
              <textarea
                id="room-desc"
                rows={2}
                className="sketch-input mt-1.5"
                placeholder="40-minute English Club Quiz Night"
                {...register('description')}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="english-points" className="block text-sm font-bold text-ink">
                  Points / Puzzle
                </label>
                <input
                  id="english-points"
                  type="number"
                  min={0}
                  max={100}
                  className="sketch-input mt-1.5 font-mono font-bold"
                  {...register('english_points', { valueAsNumber: true, min: 0, max: 100 })}
                />
              </div>

              <div>
                <label htmlFor="puzzle-timer" className="block text-sm font-bold text-ink">
                  Timer (seconds)
                </label>
                <input
                  id="puzzle-timer"
                  type="number"
                  min={5}
                  max={120}
                  className="sketch-input mt-1.5 font-mono font-bold"
                  {...register('puzzle_timer_seconds', { valueAsNumber: true, min: 5, max: 120 })}
                />
              </div>

              <div>
                <label htmlFor="max-participants" className="block text-sm font-bold text-ink">
                  Max Players
                </label>
                <input
                  id="max-participants"
                  type="number"
                  min={1}
                  max={500}
                  placeholder="Unlimited"
                  className="sketch-input mt-1.5 font-mono font-bold"
                  {...register('max_participants')}
                />
              </div>
            </div>

            <div>
              <label htmlFor="room-status" className="block text-sm font-bold text-ink">
                Initial Room Status
              </label>
              <select id="room-status" className="sketch-input mt-1.5" {...register('status')}>
                <option value="open">Open (participants can join immediately)</option>
                <option value="draft">Draft (hidden until you open it)</option>
                <option value="paused">Paused</option>
              </select>
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <Link to="/admin">
                <SketchButton variant="secondary">Cancel</SketchButton>
              </Link>
              <SketchButton type="submit" variant="primary" loading={submitting}>
                CREATE ROOM
              </SketchButton>
            </div>
          </form>
        </SketchCard>
      </main>
    </div>
  );
}
