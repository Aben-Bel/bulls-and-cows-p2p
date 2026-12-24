import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { inviteUrl, navigate, roomHash, type Tab } from '../router';
import { getSession, saveName, type Snapshot } from '../session';
import type { NetProblem } from '../net/connection';
import { Board } from './Board';
import { Chat } from './Chat';
import { CodePad } from './CodePad';
import { Rules } from './Rules';

const PROBLEMS: Record<NetProblem, string> = {
  'room-full': 'This game already has two players. Ask for a new link.',
  'wrong-key': 'This link doesn’t match your opponent’s. Ask them to send it again.',
  blocked: 'Your networks are blocking a direct connection (common on some mobile data and office networks). Try both on Wi-Fi.',
  'no-relays': 'Can’t reach the matchmaking relays. Check your internet connection. Retrying…',
};

function StatusPill({ s }: { s: Snapshot }) {
  // [main label, extra detail hidden on very narrow screens, tone]
  const map = {
    connecting: ['Connecting…', '', 'idle'],
    waiting: ['Waiting', ' for opponent', 'warn'],
    connected: ['Connected', ' · encrypted', 'ok'],
    away: ['Opponent away', ' · will reconnect', 'warn'],
    inactive: ['Open in another tab', '', 'idle'],
  } as const;
  const [label, extra, tone] = map[s.net];
  return (
    <span className={`pill ${tone}`} data-testid="net" data-state={s.net}>
      <span className="dot" />{label}{extra && <span className="opt">{extra}</span>}
    </span>
  );
}

function Invite({ roomId, roomKey }: { roomId: string; roomKey: string }) {
  const url = inviteUrl(roomId, roomKey);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const canShare = typeof navigator.share === 'function';
  return (
    <section className="card invite">
      <h2>Invite your opponent</h2>
      <p className="hint">Send them this link. You can leave this page while you do. The game reconnects when you come back.</p>
      <input className="link" readOnly value={url} onFocus={(e) => e.target.select()} data-testid="invite-link" aria-label="Invite link" />
      <div className="row">
        <button className="btn primary" onClick={copy}>{copied ? 'Copied ✓' : 'Copy link'}</button>
        {canShare && (
          <button className="btn" onClick={() => navigator.share({ title: 'Bulls & Cows', text: 'Play Bulls & Cows with me:', url }).catch(() => undefined)}>
            Share…
          </button>
        )}
      </div>
    </section>
  );
}

function SecretSetup({ s, onLock }: { s: Snapshot; onLock: (code: string) => void }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState(s.myName);
  return (
    <section className="card">
      <h2>Pick your secret number</h2>
      <p className="hint">4 different digits. It stays on this device; your opponent tries to guess it.</p>
      <label className="field">
        <span>Your name</span>
        <input value={name} maxLength={40} placeholder="Optional" onChange={(e) => { setName(e.target.value); saveName(e.target.value); }} />
      </label>
      <CodePad value={code} onChange={setCode} onSubmit={() => { saveName(name); onLock(code); }} submitLabel="Lock" masked={false} />
    </section>
  );
}

function SecretBadge({ secret }: { secret: string }) {
  const [show, setShow] = useState(false);
  return (
    <button className="secret" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide your secret' : 'Show your secret'} data-testid="my-secret">
      Your secret: <b>{show ? secret : '••••'}</b> <span aria-hidden="true">{show ? '🙈' : '👁'}</span>
    </button>
  );
}

function TurnLine({ s, opp }: { s: Snapshot; opp: string }) {
  const g = s.room.game;
  let text: string;
  if (g.pending) text = s.net === 'connected' ? 'Sending your guess…' : `Guess saved. It’s sent when ${opp} reconnects.`;
  else if (s.lastChance) text = `${opp} cracked your code! One last guess to draw.`;
  else if (s.canGuess) text = `Your turn · round ${g.mine.length + 1}`;
  else if (g.mine.some((t) => t.bulls === 4)) text = `You cracked it! ${opp} gets one last guess…`;
  else text = `Waiting for ${opp}’s guess…`;
  return <p className={`turnline${s.canGuess ? ' go' : ''}`} data-testid="turn" aria-live="polite">{text}</p>;
}

function GuessPad({ s, onGuess }: { s: Snapshot; onGuess: (c: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <CodePad
      value={code}
      onChange={setCode}
      onSubmit={() => { onGuess(code); setCode(''); }}
      submitLabel="Guess"
      disabled={!s.canGuess}
    />
  );
}

function ResultCard({ s, opp, onRematch }: { s: Snapshot; opp: string; onRematch: () => void }) {
  const r = s.result!;
  const g = s.room.game;
  const title = r.kind === 'won' ? 'You won! 🎉' : r.kind === 'lost' ? `${opp} won` : 'It’s a draw!';
  const verify = {
    ok: ['✓ Verified: every answer matched the secret they locked in.', 'ok'],
    bad: ['⚠ Their answers don’t match the secret they locked in. They may have cheated.', 'bad'],
    pending: ['Checking their answers…', 'idle'],
  } as const;
  const v = s.verify ? verify[s.verify] : null;
  return (
    <section className={`card result ${r.kind}`} data-testid="result" data-kind={r.kind}>
      <h2>{title}</h2>
      <p>{r.kind === 'lost' ? `${opp} cracked your code` : r.kind === 'won' ? 'You cracked the code' : 'You both cracked it'} in {r.rounds} {r.rounds === 1 ? 'round' : 'rounds'}.</p>
      <p>
        Your secret: <b className="mono">{g.secret}</b>
        {g.oppReveal && <> · {opp}’s secret: <b className="mono" data-testid="opp-secret">{g.oppReveal.secret}</b></>}
      </p>
      {v && <p className={`verify ${v[1]}`} data-testid="verify" data-state={s.verify}>{v[0]}</p>}
      <div className="row">
        <button className="btn primary" onClick={onRematch}>Play again</button>
        <button className="btn" onClick={() => navigate('#/')}>Leave</button>
      </div>
    </section>
  );
}

export function RoomView({ roomId, roomKey, tab }: { roomId: string; roomKey: string; tab: Tab }) {
  const session = getSession(roomId, roomKey);
  const s = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const g = s.room.game;
  const opp = s.room.opponentName || 'Opponent';

  // Unread chat badge for the small-screen tab bar.
  const received = s.room.chat.filter((c) => c.from === 'them').length;
  const seen = useRef(received);
  if (tab === 'chat') seen.current = received;
  const unread = Math.max(0, received - seen.current);

  useEffect(() => {
    document.title = s.canGuess ? '● Your turn · Bulls & Cows' : 'Bulls & Cows';
  }, [s.canGuess]);

  // A joiner who never finds the creator: they may be offline, or this link may be damaged.
  const lonely = s.net === 'waiting' && !s.room.opponentId && !s.created;
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    setLongWait(false);
    if (!lonely) return;
    const t = setTimeout(() => setLongWait(true), 15_000);
    return () => clearTimeout(t);
  }, [lonely]);

  const setTab = (t: Tab) => navigate(roomHash(roomId, roomKey, t), { replace: true });

  if (s.net === 'inactive') {
    return (
      <div className="page">
        <section className="card center">
          <h2>This game is open in another tab</h2>
          <p className="hint">Only one tab can play at a time.</p>
          <button className="btn primary" onClick={() => session.takeOver()}>Play here instead</button>
        </section>
      </div>
    );
  }

  const play = (
    <>
      {!s.room.opponentId && s.created && <Invite roomId={roomId} roomKey={roomKey} />}
      {!s.room.opponentId && !s.created && s.net !== 'connected' && (
        <section className="card center"><h2>Joining game…</h2><p className="hint">Connecting to the player who sent you the link.</p></section>
      )}
      {s.problem && s.net !== 'connected' && <p className="banner warn" role="alert" data-testid="problem">{PROBLEMS[s.problem]}</p>}
      {!s.problem && lonely && longWait && (
        <p className="banner warn" role="status" data-testid="problem">
          Still looking for the other player. They may not have the game open right now, or this link may be damaged. If it keeps waiting, ask them to send the link again.
        </p>
      )}

      {s.phase === 'setup' && <SecretSetup s={s} onLock={(c) => void session.lockSecret(c)} />}

      {s.phase === 'waiting' && (
        <section className="card center">
          <h2>Secret locked 🔒</h2>
          <p className="hint" data-testid="waiting">
            {s.room.opponentId ? `Waiting for ${opp} to pick their secret…` : 'Waiting for your opponent to join…'}
          </p>
          <SecretBadge secret={g.secret!} />
        </section>
      )}

      {s.phase === 'desync' && (
        <section className="card center">
          <h2>This game can’t continue</h2>
          <p className="hint">One of you lost the saved game (for example by clearing browser data). Start a new round together.</p>
          <button className="btn primary" onClick={() => session.rematch()}>Start a new game</button>
        </section>
      )}

      {s.phase === 'finished' && <ResultCard s={s} opp={opp} onRematch={() => session.rematch()} />}

      {(s.phase === 'playing' || s.phase === 'finished') && (
        <section className="card game">
          <Board mine={g.mine} pending={g.pending} theirs={g.theirs} oppName={opp} />
          {s.phase === 'playing' && (
            <>
              <TurnLine s={s} opp={opp} />
              <GuessPad s={s} onGuess={(c) => session.guess(c)} />
              <SecretBadge secret={g.secret!} />
            </>
          )}
        </section>
      )}

      <section className="card"><Rules /></section>
    </>
  );

  const chat = <Chat messages={s.room.chat} onSend={(t) => session.chat(t)} oppName={opp} />;

  return (
    <div className="page room">
      <header className="topbar">
        <a href="#/" className="brand"><span className="chip bull">B</span><span className="chip cow">C</span> Bulls &amp; Cows</a>
        <StatusPill s={s} />
      </header>
      <div className="vs">
        <span className="me">{s.myName || 'You'}</span>
        <span className="sep">vs</span>
        <span className="them" data-testid="opp-name">{s.room.opponentId ? opp : '…'}</span>
      </div>

      <nav className="tabs" aria-label="View">
        <button className={tab === 'board' ? 'active' : ''} onClick={() => setTab('board')}>Game</button>
        <button className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>
          Chat{unread > 0 && tab !== 'chat' && <span className="badge" data-testid="unread">{unread}</span>}
        </button>
      </nav>

      <div className={`layout tab-${tab}`}>
        <main className="main">{play}</main>
        <aside className="side card">{chat}</aside>
      </div>
    </div>
  );
}
