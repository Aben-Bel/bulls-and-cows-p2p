/** Number of digits in a secret code. */
export const CODE_LENGTH = 4;
/** Hard cap on guesses per player per game (there are only 5040 possible codes). */
export const MAX_GUESSES = 200;

/** Four digits, all different. Leading zero allowed (same as the original game). */
export function isValidCode(value: string): boolean {
  return /^\d{4}$/.test(value) && new Set(value).size === CODE_LENGTH;
}

export interface Score {
  bulls: number; // right digit, right place
  cows: number; // right digit, wrong place
}

export function score(secret: string, guess: string): Score {
  let bulls = 0;
  let cows = 0;
  for (let i = 0; i < guess.length; i += 1) {
    const d = guess[i] as string;
    if (secret[i] === d) bulls += 1;
    else if (secret.includes(d)) cows += 1;
  }
  return { bulls, cows };
}
