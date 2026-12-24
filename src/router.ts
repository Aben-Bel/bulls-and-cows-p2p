import { useEffect, useState } from 'react';

/**
 * The URL is the source of truth for where the player is:
 *   #/                      home
 *   #/r/<room>?k=<key>      a game room (k = secret that encrypts the handshake)
 *   ...&tab=chat            chat view on small screens
 * Everything after '#' stays in the browser and is never sent to a server.
 * Links are user-editable, so every part is validated; junk falls back to a sane default.
 */

export type Tab = 'board' | 'chat';
export type Route =
  | { name: 'home'; notice: string | null }
  | { name: 'room'; roomId: string; key: string; tab: Tab };

const ROOM_RE = /^[A-Za-z0-9]{8,32}$/;
const KEY_RE = /^[A-Za-z0-9]{16,64}$/;

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const [path = '', query = ''] = raw.split('?');
  const m = /^\/r\/([^/]+)\/?$/.exec(path);
  if (!m) return { name: 'home', notice: null };
  const params = new URLSearchParams(query);
  let roomId = '';
  try {
    roomId = decodeURIComponent(m[1] ?? '');
  } catch {
    /* malformed %-escape: treated as a damaged link below */
  }
  const key = params.get('k') ?? '';
  if (!ROOM_RE.test(roomId) || !KEY_RE.test(key)) {
    return { name: 'home', notice: 'That game link is incomplete or damaged. Ask for the link again.' };
  }
  const tab: Tab = params.get('tab') === 'chat' ? 'chat' : 'board';
  return { name: 'room', roomId, key, tab };
}

export function roomHash(roomId: string, key: string, tab: Tab = 'board'): string {
  return `#/r/${roomId}?k=${key}${tab === 'chat' ? '&tab=chat' : ''}`;
}

export function inviteUrl(roomId: string, key: string): string {
  return `${location.origin}${location.pathname}${roomHash(roomId, key)}`;
}

/** Accepts a pasted invite link (or just its #/r/... part). */
export function routeFromPasted(text: string): Route {
  const t = text.trim();
  const i = t.indexOf('#');
  return parseRoute(i >= 0 ? t.slice(i) : t);
}

export function navigate(hash: string, opts: { replace?: boolean } = {}) {
  if (opts.replace) {
    history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = hash;
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
