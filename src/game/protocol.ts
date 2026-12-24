import { z } from 'zod';
import { MAX_GUESSES } from './rules';

/**
 * Wire protocol between the two players. Everything arriving from the peer is
 * untrusted: it is parsed with these schemas and dropped if it does not match.
 * Every message is safe to receive more than once (resends after reconnects).
 */
const code = z.string().regex(/^\d{4}$/);
const gameNo = z.number().int().min(1).max(1_000_000);
const index = z.number().int().min(0).max(MAX_GUESSES - 1);
const count = z.number().int().min(0).max(4);

export const Hello = z.object({
  t: z.literal('hello'),
  no: gameNo,
  name: z.string().max(40),
  commit: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  // How many guesses each side has recorded; used to detect lost saved state.
  mine: z.number().int().min(0).max(MAX_GUESSES),
  theirs: z.number().int().min(0).max(MAX_GUESSES),
});
export const Guess = z.object({ t: z.literal('guess'), no: gameNo, i: index, guess: code });
export const Answer = z.object({
  t: z.literal('answer'), no: gameNo, i: index, guess: code, bulls: count, cows: count,
});
export const Reveal = z.object({
  t: z.literal('reveal'), no: gameNo, secret: code, salt: z.string().regex(/^[0-9a-f]{32}$/),
});
export const Chat = z.object({
  t: z.literal('chat'),
  id: z.string().regex(/^[A-Za-z0-9]{8,32}$/),
  text: z.string().min(1).max(500),
  at: z.number().int().nonnegative(),
});
export const ChatAck = z.object({ t: z.literal('chatAck'), id: z.string().regex(/^[A-Za-z0-9]{8,32}$/) });
export const Rematch = z.object({ t: z.literal('rematch'), no: gameNo });

export const Msg = z.discriminatedUnion('t', [Hello, Guess, Answer, Reveal, Chat, ChatAck, Rematch]);
export type Msg = z.infer<typeof Msg>;

/** Returns the message, or null for anything malformed. Never throws. */
export function parseMsg(raw: unknown): Msg | null {
  const r = Msg.safeParse(raw);
  return r.success ? r.data : null;
}
