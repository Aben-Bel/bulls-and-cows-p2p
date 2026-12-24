// Local signaling relay for tests and offline development (replaces the public Nostr relays).
import { createWsRelayServer } from '@trystero-p2p/ws-relay/server';

const port = Number(process.env.RELAY_PORT || 8787);
const relay = createWsRelayServer({ host: '127.0.0.1', port });
await relay.ready;
console.log(`relay listening on ws://127.0.0.1:${port}`);
