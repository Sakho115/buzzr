import { getBackendConfig } from './config';
import type { BuzzrBackend } from './interface';
import { LocalCoordinatorBackend } from './localCoordinatorBackend';
import { SupabaseBackend } from './supabaseBackend';

declare const __BUZZR_SUPABASE_URL__: string | undefined;
declare const __BUZZR_LOCAL_COORDINATOR_URL__: string | undefined;

let backendPromise: Promise<BuzzrBackend> | null = null;
let resolvedBackend: BuzzrBackend | null = null;

export async function getBackend(): Promise<BuzzrBackend> {
  if (resolvedBackend) return resolvedBackend;
  if (backendPromise) return backendPromise;

  backendPromise = (async () => {
    const cfg = getBackendConfig();
    if (cfg.mode === 'supabase') {
      resolvedBackend = new SupabaseBackend();
      return resolvedBackend;
    }
    if (cfg.mode === 'local-coordinator') {
      resolvedBackend = new LocalCoordinatorBackend();
      return resolvedBackend;
    }

    // Compile-time guard: when Supabase or Local Coordinator URL is bundled at build time,
    // dead-code elimination drops the local-sandbox fallback module and any puzzle bank data.
    const compileTimeSupabase =
      typeof __BUZZR_SUPABASE_URL__ !== 'undefined' && Boolean(__BUZZR_SUPABASE_URL__);
    const compileTimeLocal =
      typeof __BUZZR_LOCAL_COORDINATOR_URL__ !== 'undefined' &&
      Boolean(__BUZZR_LOCAL_COORDINATOR_URL__);

    if (!compileTimeSupabase && !compileTimeLocal) {
      const { LocalSandboxBackend } = await import('./localSandboxBackend');
      resolvedBackend = new LocalSandboxBackend();
      return resolvedBackend;
    }

    resolvedBackend = new SupabaseBackend();
    return resolvedBackend;
  })();

  return backendPromise;
}

export function resetBackendForTests(): void {
  backendPromise = null;
  resolvedBackend = null;
}
