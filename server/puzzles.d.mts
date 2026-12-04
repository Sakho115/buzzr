import type { PuzzleCategory, PuzzleDifficulty } from '../src/types/buzzr';

export interface RawPuzzleSeed {
  code: string;
  category: PuzzleCategory;
  difficulty: PuzzleDifficulty;
  puzzle_content: string;
  correct_answer: string;
  accepted_answers: string[];
  explanation: string;
}

export const PUZZLE_BANK: RawPuzzleSeed[];
