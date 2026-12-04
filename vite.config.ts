import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // Support standard VITE_* vars as well as public Supabase vars provisioned by
  // the Vercel Marketplace integration without ever exposing private secrets.
  const supabaseUrl =
    env.VITE_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    '';

  const supabaseAnonKey =
    env.VITE_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';

  const localCoordinatorUrl =
    env.VITE_LOCAL_COORDINATOR_URL ||
    process.env.VITE_LOCAL_COORDINATOR_URL ||
    '';

  return {
    plugins: [
      react(),
      {
        name: 'strip-local-sandbox-when-remote-configured',
        enforce: 'pre',
        resolveId(source) {
          if (
            (supabaseUrl || localCoordinatorUrl) &&
            source.includes('localSandboxBackend')
          ) {
            return '\0virtual:disabled-local-sandbox';
          }
          return null;
        },
        load(id) {
          if (id === '\0virtual:disabled-local-sandbox') {
            return 'export class LocalSandboxBackend { constructor() { throw new Error("Local fallback disabled in configured build."); } }';
          }
          return null;
        },
      },
    ],
    define: {
      __BUZZR_SUPABASE_URL__: JSON.stringify(supabaseUrl),
      __BUZZR_SUPABASE_ANON_KEY__: JSON.stringify(supabaseAnonKey),
      __BUZZR_LOCAL_COORDINATOR_URL__: JSON.stringify(localCoordinatorUrl),
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks: {
            router: ['react-router-dom'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
    },
  };
});
