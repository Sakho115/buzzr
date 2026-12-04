import fs from 'node:fs';
import path from 'node:path';
import { PUZZLE_BANK } from '../server/puzzles.mjs';

function escapeSql(str) {
  return `'${String(str).replace(/'/g, "''")}'`;
}

function formatTextArray(arr) {
  if (!arr || arr.length === 0) return "'{}'::text[]";
  return `array[${arr.map((item) => escapeSql(item)).join(', ')}]::text[]`;
}

const lines = [
  '-- BUZZR Migration 003: Preloaded 120-Puzzle English Challenge Bank',
  '-- Generated from server/puzzles.mjs (do not edit manually; run scripts/generate-seed-sql.mjs)',
  '',
  'insert into public.puzzles (code, category, difficulty, puzzle_content, correct_answer, accepted_answers, explanation, is_active)',
  'values',
];

const values = PUZZLE_BANK.map(
  (p, idx) =>
    `  (${escapeSql(p.code)}, ${escapeSql(p.category)}, ${escapeSql(p.difficulty)}, ${escapeSql(p.puzzle_content)}, ${escapeSql(p.correct_answer)}, ${formatTextArray(p.accepted_answers)}, ${escapeSql(p.explanation)}, true)${idx === PUZZLE_BANK.length - 1 ? '' : ','}`,
);

lines.push(...values);
lines.push(
  'on conflict (code) do update set',
  '  category = excluded.category,',
  '  difficulty = excluded.difficulty,',
  '  puzzle_content = excluded.puzzle_content,',
  '  correct_answer = excluded.correct_answer,',
  '  accepted_answers = excluded.accepted_answers,',
  '  explanation = excluded.explanation,',
  '  is_active = excluded.is_active;',
  '',
);

const outPath = path.resolve(process.cwd(), 'supabase/migrations/003_seed_puzzles.sql');
fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
console.log(`Wrote ${PUZZLE_BANK.length} puzzles to ${outPath}`);
