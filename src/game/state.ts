import { z } from 'zod';
import type { Msg } from './protocol';
import { CODE_LENGTH, MAX_GUESSES, isValidCode, score } from './rules';

/**
 * Pure game state for one player in one room. Every function returns a new
 * state plus the messages to send; nothing here touches the network or storage,
 * so all rules are unit-testable.
 *
 * Rounds are simultaneous: you may be at most one guess ahead of your opponent.
 * When someone cracks the code in round r, the other player still gets their
 * round-r guess, so both players always get the same number of guesses.
 */

export interface Turn {
  guess: string;
  bulls: number;
  cows: number;
}

export interface Game {
  no: number;
  secret: string | null;
  salt: string | null;
  commit: string | null;
  oppCommit: string | null;
  /** My guesses, answered by the opponent. */
  mine: Turn[];
  /** My guess that was sent but not answered yet (it is guess number mine.length). */
  pending: string | null;
  /** Opponent's guesses, answered by me. */
  theirs: Turn[];
  oppReveal: { secret: string; salt: string } | null;
  /** One side lost its saved game, so this game cannot continue. */
  desync: boolean;
}

export interface ChatMsg {
  id: string;
  from: 'me' | 'them';
  text: string;
  at: number;
  acked: boolean;
}

export interface RoomState {
  v: 1;
  opponentId: string | null;
  opponentName: string;
  game: Game;
  chat: ChatMsg[];
}

export interface Step {
  state: RoomState;
  out: Msg[];
}

const MAX_CHAT = 200;

export function newGame(no: number): Game {
  return {
    no, secret: null, salt: null, commit: null, oppCommit: null,
    mine: [], pending: null, theirs: [], oppReveal: null, desync: false,
  };
}

export function newRoom(): RoomState {
  return { v: 1, opponentId: null, opponentName: '', game: newGame(1), chat: [] };
}

// ---------- derived views ----------

export type Result = { kind: 'won' | 'lost' | 'draw'; rounds: number };

const solvedAt = (turns: Turn[]) => turns.findIndex((t) => t.bulls === CODE_LENGTH);

/** Final result once the deciding round is complete on both sides, else null. */
export function result(g: Game): Result | null {
  const solves = [solvedAt(g.mine), solvedAt(g.theirs)].filter((i) => i >= 0);
  if (solves.length === 0) return null;
  const r = Math.min(...solves);
  if (g.mine.length <= r || g.theirs.length <= r) return null;
  const me = g.mine[r]!.bulls === CODE_LENGTH;
  const them = g.theirs[r]!.bulls === CODE_LENGTH;
  return { kind: me && them ? 'draw' : me ? 'won' : 'lost', rounds: r + 1 };
}

export type Phase = 'setup' | 'waiting' | 'playing' | 'finished' | 'desync';

export function phase(g: Game): Phase {
  if (g.desync) return 'desync';
  if (!g.secret) return 'setup';
  if (!g.oppCommit) return 'waiting';
  return result(g) ? 'finished' : 'playing';
}

/** Number of my guesses that have left this device. */
const sentCount = (g: Game) => g.mine.length + (g.pending ? 1 : 0);

/**
 * The opponent's counts must fit ours. theirMine = their guesses I answered and
 * they received (I may have answered one more they have not seen yet).
 * theirTheirs = my guesses they answered (at least all answers I received, at
 * most every guess I sent). Anything else means one side lost its saved game.
 */
export function countsConsistent(g: Game, theirMine: number, theirTheirs: number): boolean {
  const okMine = theirMine <= g.theirs.length && theirMine >= g.theirs.length - 1;
  const okTheirs = theirTheirs >= g.mine.length && theirTheirs <= sentCount(g);
  return okMine && okTheirs;
}

export function canGuess(g: Game): boolean {
  if (phase(g) !== 'playing' || g.pending) return false;
  const k = g.mine.length;
  if (k >= MAX_GUESSES || solvedAt(g.mine) >= 0) return false;
  const theirSolve = solvedAt(g.theirs);
  if (theirSolve >= 0 && k > theirSolve) return false;
  return k <= g.theirs.length;
}

/** Opponent cracked my code; I get one last guess to draw. */
export function lastChance(g: Game): boolean {
  const theirSolve = solvedAt(g.theirs);
  return theirSolve >= 0 && g.mine.length === theirSolve && phase(g) === 'playing';
}

/** Checks the opponent's revealed secret against their commitment and every answer they gave me. */
export function answersMatch(g: Game, revealedSecret: string): boolean {
  return g.mine.every((t) => {
    const s = score(revealedSecret, t.guess);
    return s.bulls === t.bulls && s.cows === t.cows;
  });
}

// ---------- outgoing message builders ----------

export function hello(s: RoomState, myName: string): Msg {
  const g = s.game;
  return { t: 'hello', no: g.no, name: myName.slice(0, 40), commit: g.commit, mine: g.mine.length, theirs: g.theirs.length };
}

/** Everything the opponent may have missed while we were disconnected. */
function resends(s: RoomState): Msg[] {
  const g = s.game;
  const out: Msg[] = [];
  if (g.pending) out.push({ t: 'guess', no: g.no, i: g.mine.length, guess: g.pending });
  if (phase(g) === 'finished' && g.secret && g.salt) out.push({ t: 'reveal', no: g.no, secret: g.secret, salt: g.salt });
  for (const c of s.chat) if (c.from === 'me' && !c.acked) out.push({ t: 'chat', id: c.id, text: c.text, at: c.at });
  return out;
}

const withGame = (s: RoomState, game: Game): RoomState => ({ ...s, game });

/** Adds the reveal message if this step just finished the game. */
function finishIfDone(before: Game, s: RoomState, out: Msg[]): Step {
  const g = s.game;
  if (phase(before) !== 'finished' && phase(g) === 'finished' && g.secret && g.salt) {
    out.push({ t: 'reveal', no: g.no, secret: g.secret, salt: g.salt });
  }
  return { state: s, out };
}

// ---------- local actions ----------

export function lockSecret(s: RoomState, secret: string, salt: string, commit: string, myName: string): Step {
  if (!isValidCode(secret) || s.game.secret || s.game.desync) return { state: s, out: [] };
  const next = withGame(s, { ...s.game, secret, salt, commit });
  return { state: next, out: [hello(next, myName)] };
}

export function makeGuess(s: RoomState, guess: string): Step {
  const g = s.game;
  if (!isValidCode(guess) || !canGuess(g)) return { state: s, out: [] };
  return {
    state: withGame(s, { ...g, pending: guess }),
    out: [{ t: 'guess', no: g.no, i: g.mine.length, guess }],
  };
}

export function sendChat(s: RoomState, id: string, text: string, at: number): Step {
  const clean = text.trim().slice(0, 500);
  if (!clean) return { state: s, out: [] };
  const msg: ChatMsg = { id, from: 'me', text: clean, at, acked: false };
  return {
    state: { ...s, chat: [...s.chat, msg].slice(-MAX_CHAT) },
    out: [{ t: 'chat', id, text: clean, at }],
  };
}

export function rematch(s: RoomState): Step {
  const p = phase(s.game);
  if (p !== 'finished' && p !== 'desync') return { state: s, out: [] };
  const no = s.game.no + 1;
  return { state: withGame(s, newGame(no)), out: [{ t: 'rematch', no }] };
}

/** Called when the opponent (re)connects. */
export function connected(s: RoomState, myName: string): Msg[] {
  return [hello(s, myName)];
}

// ---------- incoming messages ----------

export function receive(s: RoomState, msg: Msg, myName: string): Step {
  const g = s.game;
  const none: Step = { state: s, out: [] };

  switch (msg.t) {
    case 'hello': {
      let next: RoomState = { ...s, opponentName: msg.name.trim().slice(0, 40) };
      const out: Msg[] = [];
      if (msg.no > g.no) {
        // They started a new game while we were apart.
        next = withGame(next, newGame(msg.no));
        out.push(hello(next, myName));
      } else if (msg.no < g.no) {
        out.push(hello(next, myName)); // they will catch up
        return { state: next, out };
      }
      let game = next.game;
      if (game.oppCommit) {
        // Their secret is fixed for the whole game; a different one means they lost their saved game.
        if (msg.commit !== game.oppCommit) game = { ...game, desync: true };
      } else if (msg.commit) {
        game = { ...game, oppCommit: msg.commit };
      }
      if (!countsConsistent(game, msg.mine, msg.theirs)) game = { ...game, desync: true };
      next = withGame(next, game);
      return { state: next, out: [...out, ...resends(next)] };
    }

    case 'guess': {
      if (msg.no !== g.no || !g.secret || g.desync) return none;
      const prev = g.theirs[msg.i];
      if (prev) {
        // Already answered (our answer got lost): answer again, same result.
        if (prev.guess !== msg.guess) return none;
        return { state: s, out: [{ t: 'answer', no: g.no, i: msg.i, guess: prev.guess, bulls: prev.bulls, cows: prev.cows }] };
      }
      if (msg.i !== g.theirs.length) return none; // gap: they will resend
      if (!isValidCode(msg.guess)) return none;
      if (msg.i > sentCount(g)) return none; // more than one round ahead
      if (solvedAt(g.theirs) >= 0) return none;
      const mySolve = solvedAt(g.mine);
      if (mySolve >= 0 && msg.i > mySolve) return none;
      const sc = score(g.secret, msg.guess);
      const next = withGame(s, { ...g, theirs: [...g.theirs, { guess: msg.guess, ...sc }] });
      return finishIfDone(g, next, [{ t: 'answer', no: g.no, i: msg.i, guess: msg.guess, ...sc }]);
    }

    case 'answer': {
      if (msg.no !== g.no || g.desync) return none;
      if (g.pending !== msg.guess || msg.i !== g.mine.length) return none; // duplicate or stale
      if (msg.bulls + msg.cows > CODE_LENGTH) return none;
      const next = withGame(s, {
        ...g, pending: null, mine: [...g.mine, { guess: msg.guess, bulls: msg.bulls, cows: msg.cows }],
      });
      return finishIfDone(g, next, []);
    }

    case 'reveal': {
      if (msg.no !== g.no || g.oppReveal) return none;
      return { state: withGame(s, { ...g, oppReveal: { secret: msg.secret, salt: msg.salt } }), out: [] };
    }

    case 'chat': {
      const ack: Msg = { t: 'chatAck', id: msg.id };
      if (s.chat.some((c) => c.id === msg.id)) return { state: s, out: [ack] };
      const text = msg.text.trim();
      if (!text) return { state: s, out: [ack] };
      const c: ChatMsg = { id: msg.id, from: 'them', text, at: msg.at, acked: true };
      return { state: { ...s, chat: [...s.chat, c].slice(-MAX_CHAT) }, out: [ack] };
    }

    case 'chatAck': {
      if (!s.chat.some((c) => c.id === msg.id && c.from === 'me' && !c.acked)) return none;
      return { state: { ...s, chat: s.chat.map((c) => (c.id === msg.id ? { ...c, acked: true } : c)) }, out: [] };
    }

    case 'rematch': {
      if (msg.no <= g.no) return none;
      return { state: withGame(s, newGame(msg.no)), out: [] };
    }
  }
}

// ---------- persistence (saved state is untrusted too: it may be old or edited) ----------

const TurnSchema = z.object({
  guess: z.string().refine(isValidCode),
  bulls: z.number().int().min(0).max(4),
  cows: z.number().int().min(0).max(4),
});
const GameSchema = z.object({
  no: z.number().int().min(1),
  secret: z.string().refine(isValidCode).nullable(),
  salt: z.string().nullable(),
  commit: z.string().nullable(),
  oppCommit: z.string().nullable(),
  mine: z.array(TurnSchema).max(MAX_GUESSES),
  pending: z.string().refine(isValidCode).nullable(),
  theirs: z.array(TurnSchema).max(MAX_GUESSES),
  oppReveal: z.object({ secret: z.string(), salt: z.string() }).nullable(),
  desync: z.boolean(),
});
const RoomSchema = z.object({
  v: z.literal(1),
  opponentId: z.string().nullable(),
  opponentName: z.string().max(40),
  game: GameSchema,
  chat: z.array(z.object({
    id: z.string(), from: z.enum(['me', 'them']), text: z.string().max(500), at: z.number(), acked: z.boolean(),
  })).max(MAX_CHAT),
});

/** Parses saved JSON; anything unreadable gives a fresh room instead of a crash. */
export function loadRoom(json: string | null): RoomState {
  if (!json) return newRoom();
  try {
    const r = RoomSchema.safeParse(JSON.parse(json));
    return r.success ? (r.data as RoomState) : newRoom();
  } catch {
    return newRoom();
  }
}
