import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    __BUZZR_SUPABASE_URL__: JSON.stringify(''),
    __BUZZR_SUPABASE_ANON_KEY__: JSON.stringify(''),
    __BUZZR_LOCAL_COORDINATOR_URL__: JSON.stringify(''),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/unit/**/*.test.{ts,tsx}'],
    css: false,
  },
});
