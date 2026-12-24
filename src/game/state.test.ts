import { describe, expect, it } from 'vitest';
import { commitment } from './crypto';
import { parseMsg, type Msg } from './protocol';
import { isValidCode, score } from './rules';
import {
  answersMatch, canGuess, connected, lastChance, loadRoom, lockSecret, makeGuess, newRoom, phase,
  receive, rematch, result, sendChat, type RoomState,
} from './state';

const C1 = 'a'.repeat(64);
const C2 = 'b'.repeat(64);
const SALT = '0'.repeat(32);

/** Two players with a message queue between them; `drop` simulates lost messages. */
function pair() {
  const p = { a: newRoom(), b: newRoom() };
  const queue: { to: 'a' | 'b'; msg: Msg }[] = [];
  const send = (from: 'a' | 'b', out: Msg[]) => out.forEach((msg) => queue.push({ to: from === 'a' ? 'b' : 'a', msg }));
  const deliver = (opts: { drop?: (m: Msg) => boolean } = {}) => {
    while (queue.length) {
      const { to, msg } = queue.shift()!;
      if (opts.drop?.(msg)) continue;
      // Every message goes through the same validation as real network input.
      const parsed = parseMsg(JSON.parse(JSON.stringify(msg)));
      expect(parsed).not.toBeNull();
      const step = receive(p[to], parsed!, to);
      p[to] = step.state;
      send(to, step.out);
    }
  };
  const act = (who: 'a' | 'b', f: (s: RoomState) => { state: RoomState; out: Msg[] }) => {
    const step = f(p[who]);
    p[who] = step.state;
    send(who, step.out);
  };
  const start = (secretA = '1234', secretB = '5678') => {
    act('a', (s) => lockSecret(s, secretA, SALT, C1, 'Alice'));
    act('b', (s) => lockSecret(s, secretB, SALT, C2, 'Bob'));
    deliver();
  };
  const guess = (who: 'a' | 'b', g: string) => { act(who, (s) => makeGuess(s, g)); deliver(); };
  return { p, act, deliver, start, guess, queue, send };
}

describe('rules', () => {
  it('scores bulls and cows', () => {
    expect(score('1234', '1234')).toEqual({ bulls: 4, cows: 0 });
    expect(score('1234', '4321')).toEqual({ bulls: 0, cows: 4 });
    expect(score('1234', '5678')).toEqual({ bulls: 0, cows: 0 });
    expect(score('1234', '1243')).toEqual({ bulls: 2, cows: 2 });
    expect(score('5678', '5612')).toEqual({ bulls: 2, cows: 0 });
  });
  it('accepts only four different digits', () => {
    expect(isValidCode('0123')).toBe(true);
    for (const bad of ['1123', '123', '12345', 'abcd', '12a4', '', ' 123', '١٢٣٤']) expect(isValidCode(bad)).toBe(false);
  });
  it('commitment is deterministic and depends on secret and salt', async () => {
    expect(await commitment('1234', SALT)).toBe(await commitment('1234', SALT));
    expect(await commitment('1234', SALT)).not.toBe(await commitment('1243', SALT));
    expect(await commitment('1234', SALT)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('game flow', () => {
  it('waits for both secrets before play', () => {
    const t = pair();
    t.act('a', (s) => lockSecret(s, '1234', SALT, C1, 'Alice'));
    t.deliver();
    expect(phase(t.p.a.game)).toBe('waiting');
    expect(phase(t.p.b.game)).toBe('setup');
    expect(canGuess(t.p.b.game)).toBe(false);
    t.act('b', (s) => lockSecret(s, '5678', SALT, C2, 'Bob'));
    t.deliver();
    expect(phase(t.p.a.game)).toBe('playing');
    expect(t.p.a.opponentName).toBe('Bob');
  });

  it('rejects invalid secrets and guesses', () => {
    const t = pair();
    t.act('a', (s) => lockSecret(s, '1123', SALT, C1, 'A'));
    expect(t.p.a.game.secret).toBeNull();
    t.start();
    t.act('a', (s) => makeGuess(s, '1123'));
    expect(t.p.a.game.pending).toBeNull();
    expect(t.queue).toHaveLength(0);
  });

  it('answers guesses with the right score on both boards', () => {
    const t = pair();
    t.start();
    t.guess('a', '5612');
    expect(t.p.a.game.mine).toEqual([{ guess: '5612', bulls: 2, cows: 0 }]);
    expect(t.p.b.game.theirs).toEqual([{ guess: '5612', bulls: 2, cows: 0 }]);
  });

  it('lets a player be at most one guess ahead', () => {
    const t = pair();
    t.start();
    t.guess('a', '5612');
    expect(canGuess(t.p.a.game)).toBe(false);
    t.act('a', (s) => makeGuess(s, '9870'));
    expect(t.p.a.game.pending).toBeNull();
    t.guess('b', '1243');
    expect(canGuess(t.p.a.game)).toBe(true);
  });

  it('refuses a guess sent more than one round ahead (cheating client)', () => {
    const t = pair();
    t.start();
    t.guess('a', '5612');
    // A forges guess #1 before B has guessed at all.
    const step = receive(t.p.b, { t: 'guess', no: 1, i: 1, guess: '9870' }, 'b');
    expect(step.state.game.theirs).toHaveLength(1);
    expect(step.out).toEqual([]);
  });

  it('gives the other player a last chance, then decides', () => {
    const t = pair();
    t.start('1234', '5678');
    t.guess('a', '5678'); // A cracks it in round 1
    expect(result(t.p.a.game)).toBeNull();
    expect(lastChance(t.p.b.game)).toBe(true);
    expect(canGuess(t.p.a.game)).toBe(false);
    t.guess('b', '1243');
    expect(result(t.p.a.game)).toEqual({ kind: 'won', rounds: 1 });
    expect(result(t.p.b.game)).toEqual({ kind: 'lost', rounds: 1 });
    expect(phase(t.p.b.game)).toBe('finished');
    // Both revealed their secrets when the game ended.
    expect(t.p.a.game.oppReveal?.secret).toBe('5678');
    expect(t.p.b.game.oppReveal?.secret).toBe('1234');
    expect(answersMatch(t.p.a.game, t.p.a.game.oppReveal!.secret)).toBe(true);
  });

  it('is a draw when both crack it in the same round', () => {
    const t = pair();
    t.start('1234', '5678');
    t.guess('a', '5678');
    t.guess('b', '1234');
    expect(result(t.p.a.game)?.kind).toBe('draw');
    expect(result(t.p.b.game)?.kind).toBe('draw');
  });

  it('detects an opponent who lied about bulls and cows', () => {
    const t = pair();
    t.start('1234', '5678');
    t.act('a', (s) => makeGuess(s, '5612'));
    // B's client lies: claims 0 bulls 0 cows.
    const lie = receive(t.p.a, { t: 'answer', no: 1, i: 0, guess: '5612', bulls: 0, cows: 0 }, 'a');
    expect(answersMatch(lie.state.game, '5678')).toBe(false);
  });
});

describe('reconnects and lost messages', () => {
  it('resends a guess whose answer was lost, without double counting', () => {
    const t = pair();
    t.start();
    t.act('a', (s) => makeGuess(s, '5612'));
    t.deliver({ drop: (m) => m.t === 'answer' }); // answer lost when the connection dropped
    expect(t.p.a.game.pending).toBe('5612');
    expect(t.p.b.game.theirs).toHaveLength(1);
    // Reconnect: both say hello, A resends the pending guess, B answers again from its record.
    t.send('a', connected(t.p.a, 'Alice'));
    t.send('b', connected(t.p.b, 'Bob'));
    t.deliver();
    expect(t.p.a.game.pending).toBeNull();
    expect(t.p.a.game.mine).toEqual([{ guess: '5612', bulls: 2, cows: 0 }]);
    expect(t.p.b.game.theirs).toHaveLength(1);
    expect(t.p.a.game.desync).toBe(false);
  });

  it('ignores duplicate guesses and answers', () => {
    const t = pair();
    t.start();
    t.guess('a', '5612');
    const dup = receive(t.p.b, { t: 'guess', no: 1, i: 0, guess: '5612' }, 'b');
    expect(dup.state.game.theirs).toHaveLength(1);
    expect(dup.out[0]).toMatchObject({ t: 'answer', i: 0, bulls: 2 });
    const dupAns = receive(t.p.a, { t: 'answer', no: 1, i: 0, guess: '5612', bulls: 2, cows: 0 }, 'a');
    expect(dupAns.state.game.mine).toHaveLength(1);
  });

  it('flags a desync when one side lost its saved game', () => {
    const t = pair();
    t.start();
    t.guess('a', '5612');
    t.guess('b', '1243');
    t.p.b = newRoom(); // B cleared site data
    t.act('b', (s) => lockSecret(s, '9876', SALT, C2.replace('b', 'c'), 'Bob'));
    t.send('a', connected(t.p.a, 'Alice'));
    t.deliver();
    expect(phase(t.p.a.game)).toBe('desync');
    expect(phase(t.p.b.game)).toBe('desync');
    // Either side can start over from there.
    t.act('a', rematch);
    t.deliver();
    expect(t.p.a.game.no).toBe(2);
    expect(t.p.b.game.no).toBe(2);
    expect(phase(t.p.b.game)).toBe('setup');
  });

  it('catches up on a rematch it missed while offline', () => {
    const t = pair();
    t.start('1234', '5678');
    t.guess('a', '5678');
    t.guess('b', '1234');
    t.act('a', rematch);
    t.deliver({ drop: (m) => m.t === 'rematch' });
    expect(t.p.b.game.no).toBe(1);
    t.send('a', connected(t.p.a, 'Alice'));
    t.deliver();
    expect(t.p.b.game.no).toBe(2);
    expect(phase(t.p.b.game)).toBe('setup');
  });
});

describe('chat', () => {
  it('delivers once, acks, and resends unacked messages after reconnect', () => {
    const t = pair();
    t.act('a', (s) => sendChat(s, 'msg00001', 'hello <img src=x onerror=alert(1)>', 1));
    t.deliver({ drop: (m) => m.t === 'chat' });
    expect(t.p.b.chat).toHaveLength(0);
    t.send('b', connected(t.p.b, 'Bob'));
    t.deliver();
    expect(t.p.b.chat.map((c) => c.text)).toEqual(['hello <img src=x onerror=alert(1)>']);
    expect(t.p.a.chat[0]!.acked).toBe(true);
    const again = receive(t.p.b, { t: 'chat', id: 'msg00001', text: 'hello', at: 1 }, 'b');
    expect(again.state.chat).toHaveLength(1);
  });
});

describe('untrusted input', () => {
  it('drops malformed peer messages', () => {
    const junk: unknown[] = [
      null, 'hello', 42, {}, { t: 'nope' },
      { t: 'guess', no: 1, i: 0, guess: '12a4' },
      { t: 'guess', no: 1, i: -1, guess: '1234' },
      { t: 'answer', no: 1, i: 0, guess: '1234', bulls: 5, cows: 0 },
      { t: 'chat', id: 'x', text: 'hi', at: 1 },
      { t: 'chat', id: 'msg00001', text: 'x'.repeat(501), at: 1 },
      { t: 'hello', no: 1, name: 'x'.repeat(41), commit: null, mine: 0, theirs: 0 },
      { t: 'reveal', no: 1, secret: '1234', salt: 'zz' },
    ];
    for (const j of junk) expect(parseMsg(j)).toBeNull();
  });

  it('loads saved state tolerantly', () => {
    expect(loadRoom(null)).toEqual(newRoom());
    expect(loadRoom('{not json')).toEqual(newRoom());
    expect(loadRoom('{"v":2}')).toEqual(newRoom());
    const t = pair();
    t.start();
    t.guess('a', '5612');
    expect(loadRoom(JSON.stringify(t.p.a))).toEqual(t.p.a);
  });
});
