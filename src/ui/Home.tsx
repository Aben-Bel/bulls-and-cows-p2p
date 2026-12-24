import { useState } from 'react';
import { randomId } from '../game/crypto';
import { navigate, roomHash, routeFromPasted } from '../router';
import { markCreated, saveName, savedName } from '../session';
import { Rules } from './Rules';

export function Home({ notice }: { notice: string | null }) {
  const [name, setName] = useState(savedName);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const create = () => {
    saveName(name);
    const roomId = randomId(10);
    markCreated(roomId);
    navigate(roomHash(roomId, randomId(22)));
  };

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const r = routeFromPasted(link);
    if (r.name !== 'room') {
      setLinkError('That doesn’t look like a game link.');
      return;
    }
    saveName(name);
    navigate(roomHash(r.roomId, r.key));
  };

  return (
    <div className="page home">
      <header className="hero">
        <div className="logo" aria-hidden="true">
          <span className="chip bull big">B</span><span className="chip cow big">C</span>
        </div>
        <h1>Bulls &amp; Cows</h1>
        <p className="tagline">The classic code-breaking duel. Two players, peer to peer, end-to-end encrypted.</p>
      </header>

      {notice && <p className="banner warn" role="alert">{notice}</p>}

      <section className="card">
        <label className="field">
          <span>Your name</span>
          <input
            value={name}
            maxLength={40}
            placeholder="Optional"
            onChange={(e) => { setName(e.target.value); saveName(e.target.value); }}
            autoComplete="nickname"
          />
        </label>
        <button className="btn primary wide" onClick={create}>Create a game</button>
        <p className="hint">You&apos;ll get a link to send to your opponent: WhatsApp, Signal, anything.</p>
      </section>

      <form className="card" onSubmit={join}>
        <label className="field">
          <span>Got a link?</span>
          <input
            value={link}
            placeholder="Paste the game link"
            onChange={(e) => { setLink(e.target.value); setLinkError(null); }}
            inputMode="url"
          />
        </label>
        {linkError && <p className="error" role="alert">{linkError}</p>}
        <button className="btn wide" type="submit" disabled={!link.trim()}>Join game</button>
      </form>

      <section className="card"><Rules /></section>

      <footer className="foot">
        No accounts, no game server. Moves and chat travel directly between the two browsers.
      </footer>
    </div>
  );
}
