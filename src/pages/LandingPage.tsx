import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Zap } from 'lucide-react';
import { BackendStatusBanner } from '../components/BackendStatusBanner';
import { BrandMark, SketchButton, SketchCard, WigglyUnderline } from '../components/SketchPrimitives';

export function LandingPage() {
  useEffect(() => {
    document.title = 'BUZZR — Event Buzzer & English Challenge';
  }, []);

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner />

      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
        <Link to="/" aria-label="BUZZR Home" className="rounded-md focus-visible:outline-ink">
          <BrandMark />
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-3">
          <Link
            to="/join"
            className="text-sm font-bold text-ink underline-offset-4 hover:underline"
          >
            Join Room
          </Link>
          <Link
            to="/admin/login"
            className="text-sm font-bold text-muted underline-offset-4 hover:text-ink hover:underline"
          >
            Admin
          </Link>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 pb-16 pt-6 sm:px-6">
        <SketchCard className="w-full p-7 sm:p-12">
          <div className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-soft-grey px-3 py-1 text-xs font-bold uppercase tracking-wider">
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Live English Club Event Buzzer</span>
          </div>

          <h1 className="mt-5 text-5xl font-black tracking-tight text-ink sm:text-6xl">
            BUZZR
          </h1>
          <WigglyUnderline className="mt-1" />

          <p className="mt-5 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            Think Fast. Solve Smart. Buzz First.
          </p>
          <p className="mt-2 text-lg font-medium text-muted">
            A fast-paced English challenge and quiz buzzer.
          </p>

          <hr className="sketch-divider my-7" />

          <p className="text-base leading-relaxed text-ink">
            Join your event, solve the challenge, and earn your chance to answer.
          </p>

          <div className="mt-8 flex flex-col gap-4 sm:flex-row">
            <Link to="/join" className="flex-1">
              <SketchButton
                variant="primary"
                className="sketch-wiggle-hover w-full py-3.5 text-base"
              >
                <span>JOIN A ROOM</span>
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </SketchButton>
            </Link>

            <Link to="/admin/login" className="sm:w-auto">
              <SketchButton variant="secondary" className="w-full py-3.5 text-base">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                <span>ADMIN LOGIN</span>
              </SketchButton>
            </Link>
          </div>

          <div className="mt-8 grid gap-3 border-t-2 border-dashed border-ink/25 pt-6 text-sm text-muted sm:grid-cols-3">
            <div>
              <span className="font-black text-ink">1. Buzz</span>
              <p className="mt-0.5">Tap when your host opens the round.</p>
            </div>
            <div>
              <span className="font-black text-ink">2. Solve in 20s</span>
              <p className="mt-0.5">Beat a short English mini-puzzle.</p>
            </div>
            <div>
              <span className="font-black text-ink">3. Answer Live</span>
              <p className="mt-0.5">Earn your spot in the answer queue.</p>
            </div>
          </div>
        </SketchCard>
      </main>
    </div>
  );
}
