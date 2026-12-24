# Bulls & Cows, peer to peer

Two-player [Bulls and Cows](https://en.wikipedia.org/wiki/Bulls_and_Cows) in the browser. No accounts, no game server.

**Play:** https://aben-bel.github.io/bulls-and-cows-p2p/

A rewrite of [Aben-Bel/bulls_and_cows](https://github.com/Aben-Bel/bulls_and_cows), which needed a Node/socket.io/MongoDB server to connect the two players.

## How it works

- **Create a game** and send the link to your opponent (WhatsApp, Signal, anything). You can leave the page while you do. When either player comes back, the game reconnects and continues where it left off.
- **Peer to peer:** the browsers find each other through public [Nostr](https://nostr.com) relays using [Trystero](https://github.com/dmotz/trystero), then talk directly over WebRTC. Moves and chat never pass through a server.
- **Encrypted:** WebRTC traffic is always encrypted (DTLS). The connection handshake the relays carry is encrypted too (AES-GCM), with a key that lives only in the invite link after the `#`, which browsers never send to any server.
- **No cheating on answers:** you score your opponent's guesses on your own device, so your secret never leaves it. At the start each player publishes a SHA-256 fingerprint of their secret. At the end both secrets are revealed and every answer is checked against them.
- **Fair rounds:** you can be at most one guess ahead. If you crack the code, your opponent still gets that round's guess, so the same round can end in a draw.

### Limits

- Some networks (strict mobile carrier NATs, some office or university networks) block direct WebRTC connections. The game then says so. A TURN relay fixes this; you can add one at build time with `VITE_TURN_URLS`, `VITE_TURN_USERNAME` and `VITE_TURN_CREDENTIAL`. None is configured by default.
- Saved games live in the browser's local storage. If one player clears site data mid-game, that game can't continue and the app offers a new one.

## Development

```sh
npm install
npm run dev        # http://localhost:5173/bulls-and-cows-p2p/
npm run check      # typecheck + unit tests + end-to-end tests
```

To test alone, open the game in two different browsers or a private window. Tabs in one browser profile count as the same player.

The end-to-end tests (`e2e/`) run two real browsers against each other over WebRTC, with a local signaling relay (`scripts/relay.mjs`) instead of the public one. They cover a full game, a player's tab being killed while they share the link, a disconnect mid-game, a reload, a third player, a wrong link key, damaged links and a second tab. Locally they use your installed Chrome.

Pushing to `main` runs all tests and, if they pass, deploys to GitHub Pages (`.github/workflows/deploy.yml`).
