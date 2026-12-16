# bet-tournament

A betting tournament service. It reads `bet.settled` and `bet.rollback` events from
RabbitMQ, turns winnings into points (1 point per whole 1 USD won) and serves a
leaderboard: the top 100 and the position of the calling player.

Stack: NestJS 12 on Fastify, PostgreSQL 17 (Prisma 7), RabbitMQ 4, Docker.

- **Product decisions and open questions:** [DECISIONS.md](DECISIONS.md) (in Russian).
- **Specs:** [openspec/specs](openspec/specs). **How each feature was planned:** [openspec/changes/archive](openspec/changes/archive).
- **Rules for coding agents:** [AGENTS.md](AGENTS.md).

## Quick start

Requires Docker only.

```bash
docker compose up --build -d                              # postgres, rabbitmq, migrations, app
docker compose --profile tools run --rm producer demo     # publish every edge-case scenario
curl -s localhost:3000/leaderboard -H 'X-Player-Id: <player from the demo output>'
```

| What | Where |
| --- | --- |
| Leaderboard | `GET http://localhost:3000/leaderboard` |
| OpenAPI (Swagger UI) | http://localhost:3000/docs |
| Liveness / readiness | `/health`, `/ready` |
| Prometheus metrics | `/metrics` |
| RabbitMQ UI | http://localhost:15672 (`tournament` / `tournament`) |

Host ports can be changed with `APP_HOST_PORT`, `POSTGRES_HOST_PORT`, `RABBITMQ_HOST_PORT`
and `RABBITMQ_UI_HOST_PORT` if the defaults are taken.

## Producer scenarios

`docker compose --profile tools run --rm producer <scenario>` (or `pnpm producer <scenario>` on the host).
Each scenario prints the player ids it used and what you should see.

| Scenario | What it sends | Expected result |
| --- | --- | --- |
| `happy` | 30 bets, 10 players, 6 currencies | Points = `floor(winAmount × rate)` per bet |
| `duplicates` | The same `bet.settled` 3 times | Points counted once |
| `out-of-order` | `bet.rollback` before its `bet.settled` | The rolled back bet gives 0 |
| `rollback` | A win, its rollback, the rollback again | Exactly the awarded points are removed |
| `conflict` | Same `betId`, different `winAmount` | First result kept, second one in the DLQ |
| `invalid` | Bad JSON, negative amount, unknown currency, future date, no `betId` | 5 messages in the DLQ with `x-error-reason` |
| `load --count N` | N bets for 1000 players | Throughput check |
| `demo` | All of the above except `load` | |

## API

```http
GET /leaderboard
X-Player-Id: player-42          # optional
```

```json
{
  "tournamentId": "winter-cup-2026",
  "generatedAt": "2026-12-16T15:00:00.000Z",
  "top": [{ "position": 1, "playerId": "player-7", "points": 1250 }],
  "player": { "position": 120, "playerId": "player-42", "points": 88 }
}
```

- Order: points, then who reached them first, then `playerId` (D-20). Players with 0 points are not ranked (D-21).
- `player` is `null` without the header or when the player has no points. An invalid header gives 400 (D-22).
- The top is cached for 1 s; the caller position is always fresh (D-23).

## How it works

```mermaid
flowchart LR
  P[Bet system / producer] -- bet.settled, bet.rollback --> X((exchange: bets<br/>topic))
  X --> Q[[tournament.bet-events<br/>quorum, delivery-limit 5]]
  Q --> C[Consumer]
  C -- one transaction --> DB[(PostgreSQL<br/>bets, player_scores)]
  C -- invalid or retries exhausted --> D[[tournament.bet-events.dead]]
  C -- temporary error: copy with x-attempt --> Q
  API[GET /leaderboard] --> DB
```

One event is one database transaction:

1. Lock the player row, then write the bet (`INSERT … ON CONFLICT DO NOTHING` on `betId`).
2. Rebuild the player's total from the player's bets, so arrival order does not matter.
3. Commit, then ack the message.

| Situation | What happens | Decision |
| --- | --- | --- |
| Duplicate delivery | No change | D-10 |
| Same `betId`, other data | Dead-lettered, first result kept | D-11 |
| Rollback before settlement | Tombstone; the later settlement gives 0 | D-13 |
| Rate changed before a rollback | Rollback removes the stored points, no recompute | D-05 |
| Invalid message | Dead-lettered at once with `x-error` | D-15 |
| Database down | Retried 5 times with backoff 1–8 s, then dead-lettered | D-16 |
| Crash between commit and ack | Redelivered, absorbed by idempotency | D-17 |
| Concurrent events of one player | Serialized by the player row lock, no deadlocks | D-18 |
| Totals drifted | `pnpm scores:rebuild` rebuilds them from bets | D-28 |

Money is handled as decimals end to end (decimal.js and `numeric`), never as JS numbers (D-04).

## Configuration

Environment variables are validated at startup; see [.env.example](.env.example).
Tournament dates and currency rates live in [config/tournament.json](config/tournament.json)
(validated too). In production these would come from a GitOps config repository,
and rates from an FX service (D-05, D-25).

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL`, `RABBITMQ_URL` | — | Connections |
| `CONSUMER_ENABLED` | `true` | Run the consumer in this process (D-26) |
| `RABBITMQ_PREFETCH` | `20` | Messages handled at the same time per instance |
| `LEADERBOARD_CACHE_TTL_MS` | `1000` | Top 100 cache lifetime; `0` turns it off |
| `THROTTLE_LIMIT` / `THROTTLE_TTL_MS` | `100` / `60000` | Rate limit per client |
| `SHUTDOWN_GRACE_MS` | `10000` | Time to finish in-flight messages on `SIGTERM` |
| `TOURNAMENT_CONFIG_PATH` | `config/tournament.json` | Tournament and rates file |

## Development

Node 24 and pnpm 11.

```bash
pnpm install                       # also generates the Prisma client
cp .env.example .env
docker compose up -d postgres rabbitmq
pnpm prisma migrate deploy
pnpm start:dev
```

| Check | Command |
| --- | --- |
| Lint, format, types | `pnpm lint`, `pnpm format:check`, `pnpm typecheck` |
| Unit tests (pure logic, no I/O) | `pnpm test` |
| Integration and e2e tests (Testcontainers: real PostgreSQL and RabbitMQ) | `pnpm test:e2e` |

CI runs all of them and builds the Docker image ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

### Numbers from a laptop

One app instance in Docker on a MacBook, `RABBITMQ_PREFETCH=20`: 10 000 `bet.settled`
events for 1000 players went from publish to commit in about 7 s (~1400 events/s), with
about 9 ms of processing per event. `GET /leaderboard` with a caller position answered in ~12 ms.
This is a smoke test, not a benchmark.

## How this was built

The work followed a spec-driven flow with coding agents (Claude Code; the same setup
works for Codex and Cursor):

1. Questions about the task were collected first and answered in [DECISIONS.md](DECISIONS.md).
2. Each feature started as an OpenSpec change (proposal, design, spec deltas, tasks),
   was reviewed, then implemented task by task and archived. The four changes are in
   [openspec/changes/archive](openspec/changes/archive); the resulting specs are in [openspec/specs](openspec/specs).
3. Agent rules live in [AGENTS.md](AGENTS.md); `CLAUDE.md` imports it. Official NestJS and
   Prisma agent skills and the OpenSpec commands are checked in under `.agents/`, `.claude/` and `.cursor/`.
4. Every commit is one Conventional Commit, so `git log` reads as the history of the work.

## Not done on purpose

Multiple tournaments, resettlement with event versions, an FX service, a Redis leaderboard
projection, authentication (the gateway's job), Kubernetes manifests. Each one is described
with its reason in [DECISIONS.md](DECISIONS.md#что-сознательно-не-сделано).
