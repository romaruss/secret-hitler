# Secret Hitler Online

**Live site:** <https://secret-hitler-online-wgh8.onrender.com>

A modern, self-hosted implementation of the [Secret Hitler](https://www.secrethitler.com/) board game for 5–10 players. Rewritten in TypeScript with a fully server-authoritative game engine, Socket.IO state synchronization and optional email accounts backed by PostgreSQL or SQLite.

## Screenshots

![Welcome screen](docs/screenshots/welcome.png)

| Lobby                                                  | In-game voting                                 |
| ------------------------------------------------------ | ---------------------------------------------- |
| ![Lobby with four players](docs/screenshots/lobby.png) | ![Voting in a game](docs/screenshots/game.png) |

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="Mobile layout" width="300">
</p>

## Live demo

The app is deployed at [secret-hitler-online-wgh8.onrender.com](https://secret-hitler-online-wgh8.onrender.com). It runs as a single Render web service backed by a Neon PostgreSQL database. Render's free plan spins the service down after 15 minutes without traffic, so the first visit afterwards can take about a minute while it wakes up. Accounts and stats stay in Neon; an in-progress room lives in server memory.

## What changed from the original project

This is a full rewrite of [romaruss/secret-hitler](https://github.com/romaruss/secret-hitler). The main changes are:

- **Modern TypeScript stack:** Fastify 5, Socket.IO 4, Vite 7, Zod validation and vanilla TypeScript on the client — no jQuery.
- **Server-authoritative rules engine:** clients only send intents; the server validates every move and sends each player a personalized snapshot, so refreshes and reconnects are safe.
- **Rebuilt responsive UI:** a new visual identity and mobile layout for the welcome, lobby and game screens, including role reveal, board tracks, player states, voting cards, chat and feedback.
- **Database layer and persistence:** PostgreSQL and SQLite drivers share the same schema and migration runner, with parameterized queries and persistent accounts and game statistics. SQLite allows a zero-dependency self-hosted setup.
- **Authentication and security:** guest login, optional email accounts with 6-digit passcodes, hashed tokens and passcodes, input validation, Helmet CSP/HSTS, escaped user content and no hardcoded credentials.
- **Deployment:** Docker Compose setups for PostgreSQL and SQLite, plus a Render Blueprint with health check, HTTPS configuration from `RENDER_EXTERNAL_URL` and a production build that keeps build-time dev dependencies available.
- **Testing and tooling:** Vitest tests for the rules engine and database, an automated five-player smoke game, ESLint, Prettier and type-checking; the dependency audit is clean.
- **Bug fixes:** fixed the original's incompatible Socket.IO versions, broken static asset paths and reconnecting `pg.Client` per query.

## Highlights

- Complete rules engine (5–10 players, fascist powers, veto, term limits, forced policies, Hitler election and assassination victories).
- Server-authoritative: clients only send intents, the server validates every move.
- Full personalized snapshots (`game:state`) after every action, so reconnecting or refreshing is safe.
- Lobby with automatic countdown and public/private knowledge tracking (investigations, fascist teammates, peeks).
- In-game chat with typing indicators and a feedback endpoint.
- Guest accounts out of the box; optional email registration with a 6-digit passcode (SMTP or console fallback).
- Responsive vanilla TypeScript UI (no jQuery), built with Vite.

## Stack

| Layer    | Technology                                 |
| -------- | ------------------------------------------ |
| Runtime  | Node.js 22.13+ (ES Modules)                |
| Server   | Fastify 5, Socket.IO 4                     |
| Database | PostgreSQL 14+ or SQLite 3.35+             |
| Client   | TypeScript, Vite 7                         |
| Tooling  | ESLint 9 (flat config), Prettier, Vitest 4 |
| Schema   | Zod 4, deterministic RNG via `seedrandom`  |

## Quick start with Docker

```bash
cp .env.example .env            # optional: adjust ports/passwords/SMTP
docker compose up --build
```

Open <http://localhost:3039>. The database schema is applied automatically on startup.

To stop and remove the database volume as well:

```bash
docker compose down -v
```

### SQLite instead of PostgreSQL

To run without a separate database container, use the SQLite Compose file. Data is persisted in the `sqlite_data` volume:

```bash
docker compose -f docker-compose.sqlite.yml up --build
docker compose -f docker-compose.sqlite.yml down -v   # also deletes the SQLite data
```

## Local development

Prerequisites: Node.js 22.13+ and either a PostgreSQL 14+ database or a local SQLite file.

```bash
npm install
cp .env.example .env
# PostgreSQL: create the database and point DATABASE_URL at it
# SQLite: set DATABASE_URL=sqlite:./data/secret-hitler.db (no server needed)
npm run db:migrate
npm run dev
```

`npm run dev` starts the API/socket server (tsx watch) and the Vite dev server together. Vite proxies the API and Socket.IO traffic to the backend; open the URL printed by Vite.

### Production build

```bash
npm run build      # compiles server -> dist/server and client -> dist/client
npm start          # serves API, sockets and static client on PORT
```

## Deploy on Render (free)

The repository includes a Render Blueprint (`render.yaml`) that runs the whole app as one free Node web service with auto-deploy from `master`.

1. Create a free PostgreSQL database on [Neon](https://neon.tech) and copy its connection string. Render's free web service has an ephemeral disk, so SQLite would lose data on every restart or deploy; Neon keeps accounts and stats persistent.
2. In Render, choose **New → Blueprint**, connect the GitHub repository `romaruss/secret-hitler` and approve the `render.yaml` service.
3. When prompted for `DATABASE_URL`, paste the Neon PostgreSQL connection string (for example `postgresql://user:password@host/db?sslmode=require`).
4. After the first deploy, open the generated `https://<service>.onrender.com` URL (this deployment: <https://secret-hitler-online-wgh8.onrender.com>). `PUBLIC_URL` automatically falls back to Render's `RENDER_EXTERNAL_URL`, which enables HTTPS/HSTS and the correct CSP.

Notes:

- Keep a single instance: game rooms live in memory, so multiple instances would not share games.
- Do not add `npm audit fix --force` to the build command: dependencies in `package-lock.json` are already clean, and forcing major upgrades during a deploy is unsafe. The build command must remain `npm ci --include=dev && npm run build` so TypeScript is available during the build even when `NODE_ENV=production`.
- A free Render web service spins down after 15 minutes without traffic and wakes on the next request, so the first player may wait for a cold start. Active WebSocket traffic keeps it running.
- Outbound SMTP ports are restricted on the free plan. Guest login works out of the box; email passcodes require an SMTP provider reachable from Render (or a custom HTTP email integration). Leave `SMTP_*` unset to log passcodes to the server console.
- If you attach a custom domain, set `PUBLIC_URL=https://your-domain` manually. To change regions or service size, edit `render.yaml` before creating the Blueprint.

Manual setup without a Blueprint uses the same values: build `npm ci --include=dev && npm run build`, start `npm start`, health check `/api/health`, `NODE_ENV=production`, `DATABASE_URL=<Postgres URL>`, and Node 24.

## Configuration

Environment variables are validated with Zod at startup. See `.env.example`. `HOST_PORT` is read by Docker Compose only; inside the container the app always listens on `PORT=3000`.

| Variable              | Default                                                         | Description                                                                |
| --------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `NODE_ENV`            | `development`                                                   | `development`, `test` or `production`.                                     |
| `PORT`                | `3000`                                                          | HTTP port.                                                                 |
| `HOST`                | `0.0.0.0`                                                       | Bind address.                                                              |
| `LOG_LEVEL`           | `info`                                                          | `debug`, `info`, `warn`, `error`.                                          |
| `PUBLIC_URL`          | `http://localhost:3039`                                         | Public origin; also enables HSTS/HTTPS upgrades when `https://`.           |
| `HOST_PORT`           | `3039`                                                          | Docker Compose host port mapped to container port 3000.                    |
| `DATABASE_URL`        | `postgres://secrethitler:change-me@localhost:5432/secrethitler` | PostgreSQL URL or `sqlite:<path>`; the driver is inferred from the scheme. |
| `MIN_PLAYERS`         | `5`                                                             | Minimum players to start (3 allowed for quick testing).                    |
| `START_DELAY_SECONDS` | `30`                                                            | Countdown once enough players joined.                                      |
| `SMTP_HOST`           | unset                                                           | If unset, email passcodes are printed to the server log.                   |
| `SMTP_PORT`           | `587`                                                           | SMTP port.                                                                 |
| `SMTP_USER`           | unset                                                           | SMTP username.                                                             |
| `SMTP_PASS`           | unset                                                           | SMTP password.                                                             |
| `SMTP_FROM`           | `Secret Hitler Online <hello@example.com>`                      | Sender address.                                                            |

### Database backends

The backend is selected at install/configuration time by `DATABASE_URL`:

- `postgres://…` or `postgresql://…` uses the `pg` connection pool (recommended for larger deployments and multiple app instances).
- `sqlite:<path>` uses Node's built-in SQLite driver. No database server is required; relative paths are resolved from the working directory and parent directories are created automatically. `sqlite::memory:` is available for ephemeral runs.

Both drivers share the same queries and are migrated automatically on startup with the matching schema. If PostgreSQL is unreachable the server still starts: games work in memory, but accounts and stats are unavailable and a warning is logged. SQLite is embedded and synchronous, which is ideal for small self-hosted games; a bad path or permissions error is a fatal configuration error. Because game rooms live in memory, both setups run as a single app process unless you add a shared Socket.IO adapter.

## Authentication

- **Guest**: `POST /api/auth/guest` creates a temporary account and returns a token.
- **Email registration**: `POST /api/auth/register` with `{ email, name }`.
- **Email login**: `POST /api/auth/start` sends a 6-digit passcode, then `POST /api/auth/verify` with `{ email, code }` exchanges it for a token.

Tokens are random 256-bit secrets; only their SHA-256 hash is stored, with a 30-day expiry. The browser keeps the token in `localStorage` and presents it during the Socket.IO handshake (`auth.token`). Usernames and emails are unique case-insensitively.

## Scripts

| Command              | Description                                                     |
| -------------------- | --------------------------------------------------------------- |
| `npm run dev`        | Server + client in watch mode.                                  |
| `npm run build`      | Build server and client for production.                         |
| `npm start`          | Run the production server.                                      |
| `npm test`           | Run the Vitest engine test suite.                               |
| `npm run smoke`      | Play a full automated game against a running server (5 guests). |
| `npm run typecheck`  | Type-check server and client.                                   |
| `npm run lint`       | ESLint over the whole repository.                               |
| `npm run format`     | Format with Prettier.                                           |
| `npm run db:migrate` | Apply the SQL schema (idempotent).                              |

## Project layout

```
shared/            Protocol types shared by server and client
server/src/
  auth/            Guest/email authentication, tokens, SMTP mailer
  db/              Driver selection (PostgreSQL/SQLite), schemas, migration runner
  game/            Pure rules engine, deck, RNG, constants
  http/            Fastify routes
  rooms/           Room lifecycle, broadcasting, persistence
  sockets/         Socket.IO wiring
  index.ts         Application entry point
client/src/
  ui/              Welcome, lobby and game views
  api.ts           Auth HTTP calls
  socket.ts        Typed Socket.IO client
  session.ts       Token storage
server/tests/      Engine and SQLite database tests
```

## Game engine notes

- Roles are dealt according to the official player-count distribution; Hitler knows their fascists only in games with 6 or fewer players.
- Fascist powers by player count: peek/investigate/special election/bullet as in the board game; veto unlocks with the fifth fascist policy.
- Term limits: the previous chancellor is always ineligible; the previous president is ineligible in games with more than 5 players.
- Three failed elections enact the top policy and grant no power.
- When fewer than three policies remain at the end of a legislative session, the remaining deck is shuffled together with the discard pile; the same check happens before revealing a forced policy.
- A veto accepted by the president returns the policies to the deck and advances the turn; an override forces the chancellor to enact.
- Hitler wins immediately when elected chancellor after three fascist policies, or when the fascists enact six policies. Liberals win with five liberal policies or by assassinating Hitler.
