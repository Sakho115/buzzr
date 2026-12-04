import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Radio, Wrench } from 'lucide-react';
import { getBackendConfig } from '../lib/backend/config';
import { resetBackendForTests } from '../lib/backend';
import { SketchButton, SketchCard } from './SketchPrimitives';

export function BackendStatusBanner({ compact = false }: { compact?: boolean }) {
  const cfg = getBackendConfig();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [setupOpen, setSetupOpen] = useState(false);
  const [lanUrl, setLanUrl] = useState(() => {
    try {
      return window.localStorage.getItem('buzzr_local_coordinator_url') || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (setupOpen && !dialog.open) dialog.showModal();
    else if (!setupOpen && dialog.open) {
      dialog.returnValue = '';
      dialog.close();
    }
  }, [setupOpen]);

  if (cfg.mode === 'supabase') {
    if (compact) return null;
    return (
      <div className="border-b-2 border-ink bg-[#EBF6EF] px-4 py-1.5 text-xs font-bold text-[#14532D]">
        <div className="mx-auto flex max-w-6xl items-center justify-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Connected to Supabase Live PostgreSQL + Realtime</span>
        </div>
      </div>
    );
  }

  const handleSaveLanUrl = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cleaned = lanUrl.trim().replace(/\/+$/, '');
      if (cleaned) window.localStorage.setItem('buzzr_local_coordinator_url', cleaned);
      else window.localStorage.removeItem('buzzr_local_coordinator_url');
      resetBackendForTests();
      window.location.reload();
    } catch {
      // ignore
    }
  };

  return (
    <>
      <div
        role="region"
        aria-label="Backend mode notice"
        className={`border-b-2 border-ink px-4 py-2 text-xs font-bold text-ink ${
          cfg.mode === 'local-coordinator' ? 'bg-[#FDF6E2]' : 'bg-[#FCECEB]'
        }`}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {cfg.mode === 'local-coordinator' ? (
              <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#991B1B]" aria-hidden="true" />
            )}
            <span>
              {cfg.mode === 'local-coordinator'
                ? `Local LAN Coordinator Active (${cfg.localCoordinatorUrl}) — Not connected to Supabase`
                : 'Supabase credentials are not configured — running Local Browser Fallback (single-device dev mode only)'}
            </span>
          </div>
          {!compact && (
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className="inline-flex items-center gap-1 rounded border border-ink bg-white px-2.5 py-1 text-xs font-bold underline-offset-2 hover:underline"
            >
              <Wrench className="h-3 w-3" aria-hidden="true" />
              <span>Setup Guide</span>
            </button>
          )}
        </div>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={() => setSetupOpen(false)}
        onCancel={(e) => {
          e.preventDefault();
          setSetupOpen(false);
        }}
      >
        <SketchCard className="p-6">
          <h1 id={titleId} className="text-lg font-black text-ink">
            Database &amp; Coordinator Setup
          </h1>
          <p className="mt-2 text-sm text-muted">
            BUZZR automatically connects to Supabase when{' '}
            <code className="rounded bg-soft-grey px-1 py-0.5 font-mono text-xs">
              VITE_SUPABASE_URL
            </code>{' '}
            and{' '}
            <code className="rounded bg-soft-grey px-1 py-0.5 font-mono text-xs">
              VITE_SUPABASE_ANON_KEY
            </code>{' '}
            are provided (or provisioned by the Vercel Marketplace Supabase integration).
          </p>

          <form onSubmit={handleSaveLanUrl} className="mt-4 space-y-3">
            <div>
              <label htmlFor="lan-coord-url" className="block text-xs font-bold uppercase tracking-wide">
                Optional Local LAN Coordinator URL
              </label>
              <input
                id="lan-coord-url"
                type="url"
                placeholder="http://192.168.1.100:8787"
                value={lanUrl}
                onChange={(e) => setLanUrl(e.target.value)}
                className="sketch-input mt-1 text-sm"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <SketchButton type="button" variant="secondary" onClick={() => setSetupOpen(false)}>
                Close
              </SketchButton>
              <SketchButton type="submit" variant="primary">
                Apply Mode
              </SketchButton>
            </div>
          </form>
        </SketchCard>
      </dialog>
    </>
  );
}
