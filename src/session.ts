import { commitment, randomHex, randomId } from './game/crypto';
import { parseMsg, type Msg } from './game/protocol';
import { isValidCode } from './game/rules';
import {
  answersMatch, canGuess, connected, lastChance, loadRoom, lockSecret, makeGuess, phase, receive, rematch,
  result, sendChat, type Phase, type Result, type RoomState, type Step,
} from './game/state';
import { connect, type Connection, type NetProblem } from './net/connection';

/**
 * One game room on this device: saved state + network + the rules in game/state.
 * The saved state lets the game survive the page being reloaded, frozen or killed
 * (for example when the phone switches to another app); on return it rejoins
 * the room and both sides resend whatever the other may have missed.
 */

export type NetState = 'connecting' | 'waiting' | 'connected' | 'away' | 'inactive';
export type Verify = 'pending' | 'ok' | 'bad' | null;

export interface Snapshot {
  room: RoomState;
  phase: Phase;
  result: Result | null;
  canGuess: boolean;
  lastChance: boolean;
  net: NetState;
  problem: NetProblem | null;
  verify: Verify;
  myName: string;
  /** This device created the room. */
  created: boolean;
}

const NAME_KEY = 'bc:name';
const roomKey = (id: string) => `bc:room:${id}`;
const activeKey = (id: string) => `bc:active:${id}`;

export function savedName(): string {
  try {
    return (localStorage.getItem(NAME_KEY) ?? '').slice(0, 40);
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.trim().slice(0, 40));
  } catch {
    /* storage unavailable: name just isn't remembered */
  }
}

const createdKey = (id: string) => `bc:created:${id}`;

/** Remember that this device created the room (its link is the original, so never "wrong"). */
export function markCreated(roomId: string): void {
  try {
    localStorage.setItem(createdKey(roomId), '1');
  } catch {
    /* ignore */
  }
}

function wasCreatedHere(roomId: string): boolean {
  try {
    return localStorage.getItem(createdKey(roomId)) === '1';
  } catch {
    return false;
  }
}

export class Session {
  private state: RoomState;
  private net: NetState = 'connecting';
  private problem: NetProblem | null = null;
  private verify: Verify = null;
  private conn: Connection | null = null;
  private leaving: Promise<void> = Promise.resolve();
  private selfId: string | null = null;
  private generation = 0;
  private closed = false;
  private readonly tabId = randomId(12);
  private listeners = new Set<() => void>();
  private snap: Snapshot;
  private readonly cleanup: (() => void)[] = [];

  constructor(readonly roomId: string, private readonly key: string) {
    this.state = this.load();
    this.snap = this.buildSnapshot();
    this.claimTab();
    void this.open();

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      this.checkTab();
      this.reconnectSoonIfAlone();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === activeKey(this.roomId)) this.checkTab();
      if (e.key === roomKey(this.roomId) && this.net === 'inactive') this.state = this.load();
    };
    const onOnline = () => this.reconnectSoonIfAlone();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', onOnline);
    this.cleanup.push(
      () => document.removeEventListener('visibilitychange', onVisible),
      () => window.removeEventListener('pageshow', onVisible),
      () => window.removeEventListener('storage', onStorage),
      () => window.removeEventListener('online', onOnline),
    );
  }

  // ---------- React binding ----------

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.snap;

  private buildSnapshot(): Snapshot {
    const g = this.state.game;
    return {
      room: this.state,
      phase: phase(g),
      result: result(g),
      canGuess: canGuess(g),
      lastChance: lastChance(g),
      net: this.net,
      problem: this.problem,
      verify: this.verify,
      myName: savedName(),
      created: wasCreatedHere(this.roomId),
    };
  }

  private emit() {
    this.snap = this.buildSnapshot();
    this.listeners.forEach((fn) => fn());
  }

  // ---------- storage ----------

  private load(): RoomState {
    try {
      return loadRoom(localStorage.getItem(roomKey(this.roomId)));
    } catch {
      return loadRoom(null);
    }
  }

  private save() {
    try {
      localStorage.setItem(roomKey(this.roomId), JSON.stringify(this.state));
    } catch {
      /* storage full or blocked: the game still works, it just can't survive a reload */
    }
  }

  // ---------- one active tab per room ----------

  private claimTab() {
    try {
      localStorage.setItem(activeKey(this.roomId), this.tabId);
    } catch {
      /* no storage: nothing to coordinate */
    }
  }

  private checkTab() {
    let active: string | null = null;
    try {
      active = localStorage.getItem(activeKey(this.roomId));
    } catch {
      return;
    }
    if (active && active !== this.tabId && this.net !== 'inactive') {
      // The game was opened in another tab (e.g. the link was tapped again). Step aside.
      this.net = 'inactive';
      void this.drop();
      this.emit();
    }
  }

  /** "Use here": take the game back from another tab. */
  takeOver() {
    this.claimTab();
    this.state = this.load();
    this.net = 'connecting';
    this.emit();
    void this.open();
  }

  // ---------- network ----------

  private async open() {
    if (this.closed || this.net === 'inactive') return;
    const gen = ++this.generation;
    await this.leaving; // joining a room that is still being left would throw
    if (gen !== this.generation || this.closed) return;
    try {
      const conn = await connect(this.roomId, this.key, {
        onMessage: (data, userId) => gen === this.generation && this.onMessage(data, userId),
        onJoin: (userId) => gen === this.generation && this.onJoin(userId),
        onLeave: (userId) => gen === this.generation && this.onLeave(userId),
        onProblem: (p) => {
          if (gen !== this.generation) return;
          // A stranger with a damaged link is their problem, not the creator's.
          if (p === 'wrong-key' && wasCreatedHere(this.roomId)) return;
          this.problem = p;
          this.emit();
        },
      });
      if (gen !== this.generation || this.closed) {
        void conn.leave();
        return;
      }
      this.conn = conn;
      this.selfId = await conn.selfId;
      if (this.net === 'connecting') this.net = this.state.opponentId ? 'away' : 'waiting';
      this.emit();
    } catch {
      if (gen !== this.generation) return;
      this.problem = 'no-relays';
      this.emit();
      setTimeout(() => gen === this.generation && void this.open(), 5000);
    }
  }

  private async drop() {
    this.generation += 1;
    const c = this.conn;
    this.conn = null;
    if (c) this.leaving = c.leave().catch(() => undefined);
    await this.leaving;
  }

  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** After the page wakes up or the network returns, rejoin if the opponent doesn't reappear. */
  private reconnectSoonIfAlone() {
    if (this.net === 'inactive' || this.closed) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(async () => {
      if (this.net === 'connected' || this.net === 'inactive' || this.closed) return;
      await this.drop();
      this.net = 'connecting';
      this.emit();
      void this.open();
    }, 5000);
  }

  private onJoin(userId: string) {
    if (userId === this.selfId) return;
    if (this.state.opponentId && this.state.opponentId !== userId) return; // not our opponent
    if (!this.state.opponentId) this.state = { ...this.state, opponentId: userId };
    this.net = 'connected';
    this.problem = null;
    this.save();
    this.send(connected(this.state, savedName()));
    this.emit();
  }

  private onLeave(userId: string) {
    if (userId !== this.state.opponentId) return;
    this.net = 'away';
    this.emit();
  }

  private onMessage(data: unknown, userId: string) {
    if (userId !== this.state.opponentId) return;
    const msg = parseMsg(data);
    if (!msg) return;
    this.apply(receive(this.state, msg, savedName()));
  }

  private send(out: Msg[]) {
    const c = this.conn;
    const target = this.state.opponentId;
    if (!c || !target || this.net !== 'connected') return; // resent automatically on reconnect
    for (const m of out) void c.send(m, target).catch(() => undefined);
  }

  private apply(step: Step) {
    const changed = step.state !== this.state;
    this.state = step.state;
    if (changed) this.save();
    this.send(step.out);
    void this.updateVerify();
    this.emit();
  }

  private async updateVerify() {
    const g = this.state.game;
    if (phase(g) !== 'finished') {
      this.verify = null;
      return;
    }
    const r = g.oppReveal;
    if (!r || !g.oppCommit) {
      this.verify = 'pending';
      return;
    }
    const ok = isValidCode(r.secret)
      && (await commitment(r.secret, r.salt)) === g.oppCommit
      && answersMatch(g, r.secret);
    const v: Verify = ok ? 'ok' : 'bad';
    if (v !== this.verify) {
      this.verify = v;
      this.emit();
    }
  }

  // ---------- player actions ----------

  async lockSecret(secret: string) {
    if (!isValidCode(secret)) return;
    const salt = randomHex(16);
    const commit = await commitment(secret, salt);
    this.apply(lockSecret(this.state, secret, salt, commit, savedName()));
  }

  guess(code: string) {
    this.apply(makeGuess(this.state, code));
  }

  chat(text: string) {
    this.apply(sendChat(this.state, randomId(16), text, Date.now()));
  }

  rematch() {
    this.apply(rematch(this.state));
  }

  async close() {
    this.closed = true;
    this.cleanup.forEach((f) => f());
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    await this.drop();
  }
}

// One session per room, created outside React so re-renders never rejoin.
const sessions = new Map<string, Session>();

export function getSession(roomId: string, key: string): Session {
  let s = sessions.get(roomId);
  if (!s) {
    s = new Session(roomId, key);
    sessions.set(roomId, s);
  }
  return s;
}

export function closeOtherSessions(keep: string | null) {
  for (const [id, s] of sessions) {
    if (id !== keep) {
      sessions.delete(id);
      void s.close();
    }
  }
}
