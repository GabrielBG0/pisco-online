# Pisco online

Real-time multiplayer version of the card game Pisco. 2 to 8 players (default max 6), each on their own phone. No accounts: create a room, share the 4-letter code or link, play.

The server is authoritative. Hidden cards never leave the server unless a rule says a player may see them, and peeks are one-shot events that the client drops when the countdown ends.

## Run it

```bash
npm install && npm run build && npm start
```

Listens on `0.0.0.0` and `$PORT` (default 3000). Development with reload: `npm run dev` (server on 3000, Vite on 5173 with a proxy for `/ws`).

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Unit tests, the 5,000 game simulation (about 2 minutes), integration and i18n tests |
| `SIM_GAMES=500 npm test` | Faster run with fewer simulated games |
| `npm run typecheck` | TypeScript check of everything |
| `npm run bot -- ws://localhost:3000/ws ABCD Bot` | Headless bot that joins a room and plays random legal moves |

## Let friends join

**Friends on mobile data (easiest).** Start the server, then in a second terminal:

```bash
cloudflared tunnel --url http://localhost:3000
```

Share the printed `https://...trycloudflare.com` URL. ngrok works the same way: `ngrok http 3000`. WebSockets work through both. Share links look like `https://your-url/?room=ABCD`.

**Same Wi-Fi (LAN).** The server prints a `Network:` URL on start, for example `http://192.168.0.20:3000`. Open it on the phones. You may need to allow port 3000 through your firewall.

## Layout

- `shared/` the rules engine as pure functions (`createGame`, `applyAction`, `viewFor`, `scoreHand`, `cardPoints`, `reshuffleIfNeeded`), types, constants, message validation and a view-only bot. No I/O, no timers, randomness only through an injected `rng`.
- `server/` plain Node HTTP (serves the built client) plus `ws`. Rooms live in memory. All timers live here (initial peek end, give timeout, reveal refresh, optional turn timer) and are turned into engine actions.
- `client/` Vite, React, plain CSS. English and pt-BR in `client/src/i18n.ts`.
- `tests/` vitest.

## Defaults I picked (change in `shared/constants.ts`, or in the lobby)

From the spec:

| Setting | Default |
|---|---|
| `loseThreshold` | 60 (reaching exactly 60 loses) |
| `continueAfterLoss` | off |
| `maxRounds` | none |
| `peekSeconds` | 5 |
| `jumpWindowMs` | 2000 |
| `giveSeconds` | 10 (then the server picks a random card) |
| Turn timer | off |
| Max players | 6 (up to 8) |
| Wrong jump reveal | 3 seconds (`WRONG_JUMP_REVEAL_MS`) |
| Deck | 52 cards, no jokers, all kings worth 10 |
| Initial peek | free choice of 2 of 4 cards |
| Q | looks at any single card, including your own |
| J and K swaps | optional, partner chosen blind from your own slots |
| Jumping during powers and final turns | allowed |
| Stop | allowed at the start of any of your own turns, no penalty |
| Placing into an empty slot | not allowed (only replace existing cards or discard) |

Decisions the spec left open (all easy to change):

- **Jump window closing.** A jump is accepted while a card sits on top of the discard pile and the next player has not started acting. When the next player draws from the deck the window closes (so the drawer cannot be exploited), and it reopens when any card lands on the discard pile. Drawing and taking the discard are blocked for `jumpWindowMs` after each landing. Stop is not gated.
- **Skipping a power.** `powerSwap { skip: true }` is accepted both before looking (skip the whole power) and after looking (skip the swap).
- **Stale power targets.** If a jump empties or changes a card you looked at while you decide on a J or K swap, that candidate is dropped. If none is left the power ends. A look at an empty slot is rejected and you pick again.
- **Reserved slot during a give.** The slot a jump emptied on another player is reserved for the card being given, so a penalty card never lands there.
- **Gives at round end.** Outstanding gives are resolved at random when the round ends. A give is cancelled if the giver has no cards left.
- **Deck fully exhausted** (deck empty and only the top discard left): the round ends immediately and scores as if Stop was called (`stopCaller` is null).
- **Phases.** `FINAL_TURNS` is the "awaiting action" phase after Stop. Holding a drawn card and power resolution keep their own phases, and `stopCaller` tells you the round is in its final turns.
- **Game end in default mode.** The phase goes straight to `GAME_END` and the last round's showdown is shown together with the final standings. `maxRounds` ends the game in both modes.
- **Host extras** (beyond the spec message list): `host { cmd }` with `skipTurn`, `forceNext`, `endGame`, `playAgain`, `lobby`. Players who join late are rejected once a game started; they come back with their token.
- **Disconnected players** keep their seat. Without a turn timer the host skips their turn from the menu (the three dots). Players who never picked their initial peek cards get an automatic pick after 25 seconds.
- **Tap target size.** Own cards and buttons are at least 48 px. Opponent mini cards are 32 px wide with an invisible 48 px hit area (cards are spaced to avoid overlap), to fit 5 opponents on a 360x640 screen.

## Rules summary

Lowest total wins a round. Ace 1, 2 to 7 and 9, 10 face value, **8 is 0**, J, Q, K are 10. On your turn: draw (swap with one of your cards, or discard; a discarded Q, J or K may trigger its power), take the top discard and swap it in, or call Stop. Anyone may jump in on a card matching the top discard at any time. See the spec in the repository history for the full rules.

## Security and robustness

JSON messages are validated and size-capped (4 KB), actions are rate limited per socket (token bucket), room codes use letters without I and O, rooms idle for 6 hours are removed, heartbeat ping every 15 seconds drops dead sockets after 40 seconds while keeping the seat, and the client reconnects with exponential backoff from 500 ms to 5 s and shows a "Reconnecting..." banner.


## Accounts and security

The server requires login by default. Accounts live in a SQLite file (`data/pisco.db`, Node 22.13+ built-in `node:sqlite`).

- Passwords are hashed with scrypt; session tokens are random and only their SHA-256 is stored. Sessions last 30 days and `Log out` revokes them.
- Signup is invite only. Create codes on the server with `npm run invite [count]`, or in the web page when logged in as an admin. Grant the role with `npm run admin <username>` (`--remove` takes it away). Set `SIGNUP=open` or `SIGNUP=closed` to change that.
- The WebSocket must authenticate within 8 seconds, and in game the display name is the account name (the client cannot choose another).
- Login and signup are rate limited per IP and per username, the API and WebSocket check `Origin` against `ALLOWED_ORIGINS`, and there are per IP connection caps, a rooms per user cap, and security headers (CSP, frame, referrer).
- `AUTH=off` disables login for playing on a home network. Do not expose that mode to the internet.

Environment variables: `PORT`, `HOST`, `AUTH`, `SIGNUP`, `DB_PATH`, `ALLOWED_ORIGINS`, `TRUST_PROXY` (see `server/index.ts`).

## Deploying (Vercel client + Oracle VM server)

1. VM: clone, `npm ci && npm run build`, copy `deploy/pisco.env.example` to `/etc/pisco.env` (mode 600) and edit it, install `deploy/pisco.service`, add `deploy/Caddyfile.snippet` to Caddy, open DNS for the API subdomain.
2. Create the first invite on the VM: `npm run invite`.
3. Vercel: import the repo (settings come from `vercel.json`) and set `VITE_SERVER_URL=https://pisco-api.gabrielbg.dev`.
