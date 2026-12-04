import type { BackendMode } from '../../types/buzzr';

declare const __BUZZR_SUPABASE_URL__: string | undefined;
declare const __BUZZR_SUPABASE_ANON_KEY__: string | undefined;
declare const __BUZZR_LOCAL_COORDINATOR_URL__: string | undefined;

export interface BackendRuntimeConfig {
  mode: BackendMode;
  supabaseUrl: string;
  supabaseAnonKey: string;
  localCoordinatorUrl: string;
  isSupabaseConfigured: boolean;
  isLocalCoordinatorConfigured: boolean;
  label: string;
}

function readRuntimeOverride(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function getBackendConfig(): BackendRuntimeConfig {
  const supabaseUrl = (
    (typeof __BUZZR_SUPABASE_URL__ !== 'undefined' ? __BUZZR_SUPABASE_URL__ : '') ||
    import.meta.env.VITE_SUPABASE_URL ||
    ''
  ).trim();

  const supabaseAnonKey = (
    (typeof __BUZZR_SUPABASE_ANON_KEY__ !== 'undefined' ? __BUZZR_SUPABASE_ANON_KEY__ : '') ||
    import.meta.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  const localCoordinatorUrl = (
    readRuntimeOverride('buzzr_local_coordinator_url') ||
    (typeof __BUZZR_LOCAL_COORDINATOR_URL__ !== 'undefined'
      ? __BUZZR_LOCAL_COORDINATOR_URL__
      : '') ||
    import.meta.env.VITE_LOCAL_COORDINATOR_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  const isSupabaseConfigured =
    Boolean(supabaseUrl) &&
    Boolean(supabaseAnonKey) &&
    /^https?:\/\//i.test(supabaseUrl);

  const isLocalCoordinatorConfigured =
    !isSupabaseConfigured &&
    Boolean(localCoordinatorUrl) &&
    /^https?:\/\//i.test(localCoordinatorUrl);

  const mode: BackendMode = isSupabaseConfigured
    ? 'supabase'
    : isLocalCoordinatorConfigured
      ? 'local-coordinator'
      : 'local-sandbox';

  const label =
    mode === 'supabase'
      ? 'Supabase PostgreSQL + Realtime'
      : mode === 'local-coordinator'
        ? `Local LAN Coordinator (${localCoordinatorUrl})`
        : 'Local Development Fallback (No Supabase Configured)';

  return {
    mode,
    supabaseUrl,
    supabaseAnonKey,
    localCoordinatorUrl,
    isSupabaseConfigured,
    isLocalCoordinatorConfigured,
    label,
  };
}
