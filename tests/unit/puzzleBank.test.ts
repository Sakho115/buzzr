import { describe, expect, it } from 'vitest';
import { PUZZLE_BANK } from '../../server/puzzles.mjs';
import {
  generateRoomCode,
  isAnswerMatch,
  normalizeAnswer,
} from '../../src/lib/answerNormalization';

describe('English Mini-Puzzle Bank & Answer Normalization', () => {
  it('has at least 100 usable puzzles with unique codes and valid metadata', () => {
    expect(PUZZLE_BANK.length).toBeGreaterThanOrEqual(100);

    const codes = new Set<string>();
    const validDifficulties = new Set(['Easy', 'Medium', 'Hard']);
    const validCategories = new Set([
      'Rebus puzzles',
      'Wordplay',
      'English idioms',
      'Vocabulary',
      'Riddles',
      'Hidden words',
      'Tongue twisters',
      'Word associations',
      'Common English expressions',
      'Spelling challenges',
    ]);

    for (const p of PUZZLE_BANK) {
      expect(codes.has(p.code)).toBe(false);
      codes.add(p.code);
      expect(validCategories.has(p.category)).toBe(true);
      expect(validDifficulties.has(p.difficulty)).toBe(true);
      expect(p.puzzle_content.trim().length).toBeGreaterThan(3);
      expect(normalizeAnswer(p.correct_answer).length).toBeGreaterThan(0);
      expect(p.explanation.trim().length).toBeGreaterThan(5);
    }
  });

  it('maintains the 70% core language / 30% vocabulary-spelling-association-twister balance', () => {
    const coreCategories = new Set([
      'Rebus puzzles',
      'Wordplay',
      'English idioms',
      'Riddles',
      'Hidden words',
      'Common English expressions',
    ]);

    const coreCount = PUZZLE_BANK.filter((p) => coreCategories.has(p.category)).length;
    const secondaryCount = PUZZLE_BANK.length - coreCount;

    const corePct = coreCount / PUZZLE_BANK.length;
    const secondaryPct = secondaryCount / PUZZLE_BANK.length;

    expect(corePct).toBeCloseTo(0.7, 2);
    expect(secondaryPct).toBeCloseTo(0.3, 2);
  });

  it('normalizes whitespace, casing, hyphens, and punctuation cleanly without broad fuzzy matching', () => {
    expect(normalizeAnswer('  Read   Between-the-Lines!!  ')).toBe('read between the lines');
    expect(normalizeAnswer("Don't")).toBe('dont');

    expect(isAnswerMatch('  SILENT ', 'silent')).toBe(true);
    expect(isAnswerMatch('a keyboard!', 'keyboard', ['a keyboard'])).toBe(true);
    expect(isAnswerMatch('race-car', 'racecar', ['race car'])).toBe(true);

    // Must NOT accept overly broad fuzzy typos or unrelated strings
    expect(isAnswerMatch('silnt', 'silent')).toBe(false);
    expect(isAnswerMatch('silently', 'silent')).toBe(false);
    expect(isAnswerMatch('   ', 'silent')).toBe(false);
  });

  it('generates unambiguous uppercase room codes without 0, O, 1, I, or L', () => {
    const generated = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const code = generateRoomCode(6);
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      generated.add(code);
    }
    expect(generated.size).toBeGreaterThan(95);
  });
});
