## 1. Configuration

- [x] 1.1 Add the env schema and tournament config schema with `.env.example` and `config/tournament.json`; verify with unit tests for valid and invalid configs
- [x] 1.2 Wire `ConfigModule` globally with fail-fast validation; verify the app refuses to start with a broken config

## 2. Database

- [x] 2.1 Add Prisma 7 schema, config and the initial migration for `bets` and `player_scores`; verify `prisma migrate deploy` applies on an empty database
- [x] 2.2 Add `PrismaService` with connect on init and disconnect on shutdown; verify `pnpm typecheck`

## 3. Operations

- [x] 3.1 Add a shared RabbitMQ connection (amqp-connection-manager) and `/health` + `/ready` with Terminus; verify `/ready` is 503 when the broker is down
- [x] 3.2 Add `/metrics` with prom-client; verify the default metrics are present
- [x] 3.3 Enable JSON logs and shutdown hooks; verify log lines are JSON and `SIGTERM` exits with 0

## 4. Containers

- [x] 4.1 Add the multi-stage Dockerfile and compose stack (postgres, rabbitmq, migrate, app); verify `docker compose up --build` reaches a ready app
- [x] 4.2 Add a Docker image build job to CI; verify the workflow file is valid
