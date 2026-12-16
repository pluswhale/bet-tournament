## Why

The service needs a runtime it can be deployed and operated with before any
business logic lands: validated configuration, a database schema, health and
readiness probes, metrics, structured logs, and a one-command local stack.
Reviewers must be able to run everything with `docker compose up`.

## What Changes

- Typed configuration from environment variables and `config/tournament.json`,
  validated at startup; the service refuses to start on invalid config (DECISIONS D-25).
- PostgreSQL schema (Prisma 7 migrations) for bets and player scores, with
  `tournament_id` on every row (D-07).
- `GET /health` (liveness), `GET /ready` (database and broker), `GET /metrics` (Prometheus).
- JSON logs to stdout; graceful shutdown on `SIGTERM`.
- Multi-stage Docker image (non-root) and a compose stack: PostgreSQL, RabbitMQ
  with management UI, a one-off `migrate` step (D-27) and the app.

Out of scope: event consumption, scoring and the leaderboard API (next changes).

## Capabilities

### New Capabilities
- `service-runtime`: configuration validation, health and readiness, metrics, logs and shutdown behaviour.

### Modified Capabilities

## Impact

New dependencies: `@nestjs/config`, `zod`, `prisma`/`@prisma/client`/`@prisma/adapter-pg`,
`@nestjs/terminus`, `prom-client`. New files: `prisma/`, `config/`, `Dockerfile`,
`docker-compose.yml`, `.env.example`.
