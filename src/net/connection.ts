import type { JsonValue, Room, RoomError, TurnServerConfig } from 'trystero';

/**
 * Thin wrapper around a Trystero room. Signaling goes through public Nostr
 * relays (or a local ws-relay in tests); the relays only see an encrypted
 * handshake (AES-GCM, key derived from the secret in the invite link). After
 * that, all game data flows directly between the two browsers over WebRTC,
 * which is always encrypted (DTLS).
 */

export const APP_ID = 'aben-bel.github.io/bulls-and-cows-p2p';

export type NetProblem =
  | 'room-full' // a third person opened the link
  | 'wrong-key' // link key does not match the other player's
  | 'blocked' // peers found each other but their networks block a direct connection
  | 'no-relays'; // could not reach any signaling relay

export interface NetEvents {
  onMessage: (data: unknown, userId: string) => void;
  onJoin: (userId: string) => void;
  onLeave: (userId: string) => void;
  onProblem: (problem: NetProblem) => void;
}

export interface Connection {
  send: (data: unknown, target: string | null) => Promise<void>;
  selfId: Promise<string>;
  leave: () => Promise<void>;
}

function turnServers(): TurnServerConfig[] | undefined {
  const urls = import.meta.env.VITE_TURN_URLS as string | undefined;
  if (!urls) return undefined;
  return [{
    urls: urls.split(',').map((u) => u.trim()).filter(Boolean),
    username: import.meta.env.VITE_TURN_USERNAME as string | undefined,
    credential: import.meta.env.VITE_TURN_CREDENTIAL as string | undefined,
  }];
}

async function join(roomId: string, password: string): Promise<Room> {
  const base = { appId: APP_ID, password, maxUsers: 2, turnConfig: turnServers() };
  const local = import.meta.env.VITE_SIGNAL_URL as string | undefined;
  if (local) {
    // Test builds: signaling through a local relay instead of public Nostr relays.
    const { joinRoom } = await import('@trystero-p2p/ws-relay');
    return joinRoom({ ...base, relayConfig: { urls: [local] } }, roomId);
  }
  const { joinRoom } = await import('trystero');
  return joinRoom({ ...base, relayConfig: { warnOnRelayFailure: false } }, roomId);
}

export async function connect(roomId: string, password: string, ev: NetEvents): Promise<Connection> {
  const room = await join(roomId, password);
  const action = room.makeAction<JsonValue>('bc');

  action.onMessage((data, ctx) => ev.onMessage(data, ctx.userId));
  room.onUserJoin(({ userId }) => ev.onJoin(userId), { replay: true });
  room.onUserLeave(({ userId }) => ev.onLeave(userId));
  room.onError((err: RoomError) => {
    const alone = Object.keys(room.getPeers()).length === 0;
    if (err.code === 'room-full' && alone) ev.onProblem('room-full');
    else if (err.code === 'decrypt-failed') ev.onProblem('wrong-key');
    else if (err.code === 'peer-connect-failed') ev.onProblem('blocked');
    else if (err.code === 'relay-failed') ev.onProblem('no-relays');
  });

  return {
    send: (data, target) => action.send(data as JsonValue, target ? { target } : undefined),
    selfId: room.getSelf().then((s) => s.userId),
    leave: () => room.leave(),
  };
}
