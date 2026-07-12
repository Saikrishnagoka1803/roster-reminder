# Roster Reminder API

NestJS modular-monolith backend for Roster Reminder.

## Requirements

- Node.js 22 or newer (`.nvmrc` is provided at the repository root)
- pnpm 11
- Docker with Docker Compose for local PostgreSQL, Redis, and Mailpit

The machine's default Node version must satisfy the `engines` field. Check it with:

```bash
node --version
pnpm --version
docker compose version
```

## First-time setup

From the repository root:

```bash
pnpm install
cp apps/backend/.env.example apps/backend/.env
pnpm services:up
pnpm db:generate
pnpm db:migrate
```

The first authentication migration will be added during F1. Until then, Prisma
generation and validation work, while there may be no database migration to apply.

## Run the API

```bash
pnpm dev
```

Default local endpoints:

- API: `http://localhost:3000/api/v1`
- Readiness: `http://localhost:3000/api/v1/health`
- Readiness alias: `http://localhost:3000/api/v1/health/ready`
- Liveness: `http://localhost:3000/api/v1/health/live`
- Mailpit inbox: `http://localhost:8025`

Local PostgreSQL listens on host port `5433` to avoid collisions with existing
PostgreSQL installations. Inside Docker it continues to use port `5432`.

Readiness queries PostgreSQL. Liveness checks only that the API process can answer.

## Local service commands

```bash
pnpm services:up
pnpm services:logs
pnpm services:down
```

PostgreSQL and Redis use named Docker volumes, so `services:down` does not delete
their data. Do not add `--volumes` unless local data deletion is intentional.

## Database workflow

After changing `prisma/schema.prisma` during development:

```bash
pnpm db:migrate
```

This creates and applies a development migration. Inspect and commit the generated
SQL. A deployment applies committed migrations with:

```bash
pnpm db:deploy
```

Production deployment must not run the interactive development migration command.

Useful commands:

```bash
pnpm db:generate
pnpm db:studio
pnpm --filter backend prisma:validate
```

## Verification

```bash
pnpm format:check
pnpm lint
pnpm test
pnpm test:e2e
pnpm test:integration
pnpm build
```

Or run all non-database checks:

```bash
pnpm check
```

End-to-end foundation tests replace the database readiness provider, while integration
tests query a real `roster_reminder_test` database. Integration setup refuses to run
unless the configured database name ends in `_test`.

## Configuration

`apps/backend/.env.example` documents local variables. The real `.env` file is
ignored by Git. Production configuration belongs in the hosting platform's secret
and configuration store.

Important F0 variables:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Runtime environment |
| `PORT` | API listening port |
| `API_PREFIX` | Global REST prefix, normally `api/v1` |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `DATABASE_URL` | PostgreSQL connection string |
| `LOG_LEVEL` | Pino logging threshold |
| `BODY_LIMIT` | Maximum accepted JSON/form request body size |

Startup validates required configuration and exits before accepting traffic if it is
invalid. An empty CORS allowlist disables browser cross-origin access; production
must use explicit origins.

## Safe operational behavior

- HTTP requests receive an `x-request-id` response header.
- Valid incoming request IDs are preserved for tracing.
- Authorization, cookie, password, refresh-token, and generic token fields are
  redacted from HTTP logs.
- API errors use a consistent envelope and do not return stack traces.
- Shutdown hooks close Prisma resources.
- PostgreSQL is authoritative; Redis will only coordinate later background jobs.

See [initial-unknowns.md](../../docs/initial-unknowns.md) for detailed explanations and
[design.md](../../docs/design.md) for product and architecture decisions.
