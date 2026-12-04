import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { AlertCircle, ArrowLeft, ArrowRight } from 'lucide-react';
import { BackendStatusBanner } from '../components/BackendStatusBanner';
import { BrandMark, SketchButton, SketchCard, WigglyUnderline } from '../components/SketchPrimitives';
import { generateSessionSecret } from '../lib/answerNormalization';
import { getBackend } from '../lib/backend';
import { toFriendlyErrorMessage } from '../lib/backend/errorUtils';
import { loadParticipantSession, saveParticipantSession } from '../stores/participantSession';

interface JoinFormValues {
  roomCode: string;
  name: string;
  teamName: string;
}

export function JoinRoomPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialCode = (searchParams.get('code') || '').trim().toUpperCase();

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<JoinFormValues>({
    defaultValues: {
      roomCode: initialCode,
      name: '',
      teamName: '',
    },
    mode: 'onBlur',
  });

  useEffect(() => {
    document.title = 'Join Room | BUZZR';
  }, []);

  const onSubmit = async (values: JoinFormValues) => {
    setSubmitError(null);
    const cleanedCode = values.roomCode.trim().toUpperCase();
    const cleanedName = values.name.trim();
    const cleanedTeam = values.teamName.trim();

    if (!cleanedCode) {
      setFocus('roomCode');
      return;
    }
    if (!cleanedName) {
      setFocus('name');
      return;
    }
    if (!cleanedTeam) {
      setFocus('teamName');
      return;
    }

    setIsJoining(true);
    try {
      const backend = await getBackend();
      const existing = loadParticipantSession(cleanedCode);
      const sessionSecret = existing?.sessionSecret || generateSessionSecret();

      const res = await backend.joinRoom({
        roomCode: cleanedCode,
        name: cleanedName,
        teamName: cleanedTeam,
        sessionSecret,
      });

      saveParticipantSession({
        roomCode: res.room.room_code,
        roomId: res.room.id,
        participantId: res.participant.id,
        sessionSecret,
        name: res.participant.name,
        teamName: res.participant.team_name,
      });

      navigate(`/room/${encodeURIComponent(res.room.room_code)}`, { replace: true });
    } catch (err) {
      setSubmitError(toFriendlyErrorMessage(err, 'Unable to join room. Check the room code and try again.'));
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner />

      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-5 sm:px-6">
        <Link to="/" aria-label="Back to BUZZR home">
          <BrandMark compact />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Home</span>
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 pb-16 pt-4">
        <SketchCard className="p-6 sm:p-8">
          <h1 className="text-3xl font-black tracking-tight text-ink">Join an Event Room</h1>
          <WigglyUnderline className="mt-1 w-36" />
          <p className="mt-3 text-sm text-muted">
            Enter the room code shown by your quiz host, along with your name and team name.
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
              const first = (['roomCode', 'name', 'teamName'] as const).find((k) => errs[k]);
              if (first) setFocus(first);
            })}
            noValidate
            className="mt-6 space-y-5"
          >
            <div>
              <label htmlFor="roomCode" className="block text-sm font-bold text-ink">
                Room Code <span aria-hidden="true">*</span>
              </label>
              <span id="roomCode-hint" className="mt-0.5 block text-xs text-muted">
                Short uppercase code (for example, ENG26).
              </span>
              <input
                id="roomCode"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                enterKeyHint="next"
                aria-describedby={errors.roomCode ? 'roomCode-hint roomCode-error' : 'roomCode-hint'}
                aria-invalid={errors.roomCode ? 'true' : 'false'}
                className="sketch-input mt-1.5 font-mono font-bold uppercase tracking-widest"
                placeholder="ENG26"
                {...register('roomCode', {
                  required: 'Enter the event room code.',
                  validate: (v) => v.trim().length >= 3 || 'Room code must be at least 3 characters.',
                })}
              />
              {errors.roomCode && (
                <p id="roomCode-error" className="mt-1.5 flex items-center gap-1 text-xs font-bold text-[#991B1B]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.roomCode.message}</span>
                </p>
              )}
            </div>

            <div>
              <label htmlFor="participantName" className="block text-sm font-bold text-ink">
                Your Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="participantName"
                type="text"
                autoComplete="name"
                enterKeyHint="next"
                aria-describedby={errors.name ? 'name-error' : undefined}
                aria-invalid={errors.name ? 'true' : 'false'}
                className="sketch-input mt-1.5"
                placeholder="Rahul Sharma"
                {...register('name', {
                  required: 'Enter your name.',
                  validate: (v) => v.trim().length > 0 || 'Participant name cannot be empty.',
                  maxLength: { value: 60, message: 'Name must be 60 characters or fewer.' },
                })}
              />
              {errors.name && (
                <p id="name-error" className="mt-1.5 flex items-center gap-1 text-xs font-bold text-[#991B1B]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.name.message}</span>
                </p>
              )}
            </div>

            <div>
              <label htmlFor="teamName" className="block text-sm font-bold text-ink">
                Team Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="teamName"
                type="text"
                autoComplete="organization"
                enterKeyHint="go"
                aria-describedby={errors.teamName ? 'teamName-error' : undefined}
                aria-invalid={errors.teamName ? 'true' : 'false'}
                className="sketch-input mt-1.5"
                placeholder="Team Alpha"
                {...register('teamName', {
                  required: 'Enter your team name.',
                  validate: (v) => v.trim().length > 0 || 'Team name cannot be empty.',
                  maxLength: { value: 60, message: 'Team name must be 60 characters or fewer.' },
                })}
              />
              {errors.teamName && (
                <p id="teamName-error" className="mt-1.5 flex items-center gap-1 text-xs font-bold text-[#991B1B]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.teamName.message}</span>
                </p>
              )}
            </div>

            <SketchButton
              type="submit"
              variant="primary"
              loading={isJoining}
              className="w-full py-3.5 text-base"
            >
              <span>ENTER EVENT ROOM</span>
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </SketchButton>
          </form>
        </SketchCard>
      </main>
    </div>
  );
}
