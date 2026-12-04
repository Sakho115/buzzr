import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('Production Supabase Bundle Security', () => {
  it('excludes all puzzle answer keys and private server secrets when built for Supabase mode', () => {
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'buzzr-supa-dist-'));
    try {
      execFileSync(
        'npx',
        ['vite', 'build', '--outDir', tmpOut, '--emptyOutDir'],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            NODE_ENV: 'production',
            VITE_SUPABASE_URL: 'https://demo-project.supabase.co',
            VITE_SUPABASE_ANON_KEY: 'demo-public-anon-key',
            SUPABASE_SERVICE_ROLE_KEY: 'SUPER_SECRET_SERVICE_KEY_MUST_NEVER_LEAK',
            DATABASE_PASSWORD: 'SUPER_SECRET_DB_PASSWORD_MUST_NEVER_LEAK',
          },
          stdio: 'pipe',
        },
      );

      const assetsDir = path.join(tmpOut, 'assets');
      const files = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
        expect(content).not.toContain('SUPER_SECRET_SERVICE_KEY_MUST_NEVER_LEAK');
        expect(content).not.toContain('SUPER_SECRET_DB_PASSWORD_MUST_NEVER_LEAK');
        expect(content).not.toContain('Sitting on top of the world');
        expect(content).not.toContain('Forgive and forget');
        expect(content).not.toContain('PUZZLE_BANK');
      }
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  }, 30_000);
});
