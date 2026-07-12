# F0 Implementation Guide

Status: Implemented and verified locally
Last updated: 2026-07-11

## 1. Purpose

F0 is the backend foundation for Roster Reminder. It does not implement registration,
login, shifts, or notifications. It establishes the environment and application rules
that those features will rely on.

This document explains the implementation that now exists in the repository. Read it
with the code open. The goal is to understand how the pieces interact, not merely to
memorise commands.

Related documents:

- [Product and technical design](design.md)
- [Initial concepts and unknowns](initial-unknowns.md)
- [Backend command reference](../apps/backend/README.md)

## 2. What F0 now provides

F0 includes:

- A pnpm workspace and supported Node.js version.
- Local PostgreSQL, Redis, and Mailpit services through Docker Compose.
- A NestJS root application module.
- Validated, typed application configuration.
- Prisma and PostgreSQL connectivity.
- Versioned database migrations.
- Global API routing and request validation.
- CORS, security headers, and request-body limits.
- Structured logs, request IDs, and secret redaction.
- A stable API error envelope.
- Liveness and database-readiness endpoints.
- Unit, HTTP end-to-end, and real database integration tests.
- A CI workflow that repeats verification on GitHub.

The implementation uses a simple principle:

```text
Fail early on invalid configuration.
Validate every external boundary.
Keep PostgreSQL authoritative.
Make infrastructure health observable.
Test real integrations where mocks would hide mistakes.
```

## 3. Repository structure after F0

```text
roster-reminder/
├── .github/workflows/backend-ci.yml
├── .nvmrc
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── docker/
│   ├── compose.yml
│   └── postgres/init/01-create-test-database.sql
├── docs/
└── apps/backend/
    ├── .env.example
    ├── package.json
    ├── prisma.config.ts
    ├── prisma/
    │   ├── schema.prisma
    │   └── migrations/
    ├── src/
    │   ├── main.ts
    │   ├── app.module.ts
    │   ├── auth/
    │   ├── common/http/
    │   ├── config/
    │   ├── database/
    │   └── health/
    └── test/
```

The root contains workspace-wide tooling. `apps/backend` contains the NestJS
application. Docker configuration is outside the backend because the same services
will eventually support the web app, mobile-related workers, and test tooling.

## 4. Toolchain and workspace

### 4.1 Node.js

The root [.nvmrc](../.nvmrc) selects Node.js 22, and both package files require Node
22 or newer.

Why this matters:

- NestJS 11 and current Prisma versions require a modern runtime.
- Every developer and CI should run compatible JavaScript behavior.
- An explicit minimum produces a useful installation warning rather than obscure
  syntax or runtime failures.

Verify your current runtime:

```bash
node --version
```

The project was verified with Node 22.23.1. A newer compatible Node version may work,
but Node 22 is the reproducible project baseline.

### 4.2 pnpm workspace

The root [pnpm-workspace.yaml](../pnpm-workspace.yaml) declares application and shared
package locations:

```yaml
packages:
  - apps/*
  - packages/*
```

The root [package.json](../package.json) provides commands that forward to the backend:

```text
pnpm dev
pnpm test
pnpm build
pnpm db:deploy
```

The backend still owns its specific scripts. The root acts as a convenient entry point.

### 4.3 Lockfile

[pnpm-lock.yaml](../pnpm-lock.yaml) records exact resolved dependency versions and
integrity data. `package.json` expresses allowed version ranges; the lockfile makes an
installation reproducible.

Use this in CI and clean installations:

```bash
pnpm install --frozen-lockfile
```

`--frozen-lockfile` fails if package manifests and the lockfile disagree. CI should
never silently rewrite dependency resolution.

## 5. Docker services

### 5.1 Compose file

[docker/compose.yml](../docker/compose.yml) declares three services:

| Service | Purpose | Host port |
| --- | --- | --- |
| PostgreSQL | Durable application data | `5433` |
| Redis | Later BullMQ reminder jobs | `6379` |
| Mailpit SMTP | Captures local email | `1025` |
| Mailpit web UI | Displays captured email | `8025` |

PostgreSQL uses host port 5433 because port 5432 was already occupied on the development
machine. Inside its container, PostgreSQL still listens on 5432:

```text
NestJS -> localhost:5433 -> Docker mapping -> PostgreSQL container:5432
```

### 5.2 Images and containers

The Compose file pins explicit image versions:

```text
postgres:17.5-alpine
redis:8.0.2-alpine
axllent/mailpit:v1.27.1
```

An image is a packaged template. A container is a running instance of that image.
Pinning versions prevents a future `docker compose up` from unexpectedly introducing
a different major version.

### 5.3 Volumes

PostgreSQL and Redis use named volumes:

```text
roster-reminder_postgres_data
roster-reminder_redis_data
```

Container replacement does not remove these volumes. That is why PostgreSQL data
survived when its container was recreated to change the port mapping.

This command preserves named volumes:

```bash
docker compose -f docker/compose.yml down
```

This command deletes them and must be used deliberately:

```bash
docker compose -f docker/compose.yml down --volumes
```

A local volume is persistence, not a production backup.

### 5.4 Health checks

Each service declares a health check:

- PostgreSQL runs `pg_isready`.
- Redis runs `redis-cli ping`.
- Mailpit runs its readiness command.

`docker compose ps` can therefore distinguish:

```text
running but starting
running and healthy
running but unhealthy
```

At the end of F0, all three services reported healthy.

### 5.5 Test database initialization

[01-create-test-database.sql](../docker/postgres/init/01-create-test-database.sql)
creates `roster_reminder_test` when a fresh PostgreSQL volume is initialized.

Two databases are intentional:

```text
roster_reminder       local development data
roster_reminder_test  disposable integration-test data
```

Tests must not migrate, truncate, or reset the development database.

### 5.6 Useful experiments

Inspect status:

```bash
docker compose -f docker/compose.yml ps
```

Query PostgreSQL directly:

```bash
docker compose -f docker/compose.yml exec postgres \
  psql -U roster_app -d roster_reminder -c "SELECT 1;"
```

Ping Redis:

```bash
docker compose -f docker/compose.yml exec redis redis-cli ping
```

Open the Mailpit inbox:

```text
http://localhost:8025
```

## 6. Environment configuration

### 6.1 Local `.env`

The backend reads `apps/backend/.env`. This file is ignored by Git. The committed
[.env.example](../apps/backend/.env.example) documents the required keys without
containing production secrets.

Important F0 values include:

```text
NODE_ENV
PORT
API_PREFIX
CORS_ORIGINS
DATABASE_URL
LOG_LEVEL
BODY_LIMIT
```

F1-related placeholders are also documented so authentication configuration has a
known home later.

### 6.2 Loading configuration

[app-config.module.ts](../apps/backend/src/config/app-config.module.ts) imports
`ConfigModule.forRoot()` globally. Other modules can inject `ConfigService` without
importing configuration repeatedly.

[configuration.ts](../apps/backend/src/config/configuration.ts) converts flat
environment values into grouped application configuration:

```text
app.environment
app.port
app.apiPrefix
app.corsOrigins
app.bodyLimit
database.url
logging.level
```

This grouping is easier to understand and test than scattered direct reads such as
`process.env.DATABASE_URL` throughout feature code.

### 6.3 Joi startup validation

[environment.schema.ts](../apps/backend/src/config/environment.schema.ts) validates
the environment before the API accepts traffic.

Examples:

- `PORT` must be a valid network port.
- `DATABASE_URL` must use the PostgreSQL scheme.
- `LOG_LEVEL` must be one of the supported Pino levels.
- `BODY_LIMIT` must resemble `100kb` or `1mb`.

If `DATABASE_URL` is missing, startup fails immediately. This is better than waiting
until the first registration request to discover that the database was never
configured.

## 7. NestJS application composition

### 7.1 `main.ts`

[main.ts](../apps/backend/src/main.ts) is the executable entry point. It does four
things:

1. Creates the NestJS application from `AppModule`.
2. Installs the Pino logger.
3. Applies global HTTP behavior through `configureApp()`.
4. Reads the validated port and starts listening.

It deliberately contains no authentication or database-query business logic.

```text
main.ts
  -> NestFactory.create(AppModule)
  -> configureApp(app)
  -> app.listen(port)
```

`bodyParser: false` disables Nest/Express's automatic body parser because F0 installs
explicit parsers with a controlled size limit.

`bufferLogs: true` temporarily buffers startup logs until Pino becomes available.

### 7.2 `AppModule`

[app.module.ts](../apps/backend/src/app.module.ts) is the composition root:

```text
AppModule
├── AppConfigModule
├── LoggerModule
├── DatabaseModule
├── HealthModule
└── AuthModule
```

Its job is to assemble modules. It should not become a large service containing
feature rules.

### 7.3 Dependency injection

NestJS constructs registered providers and supplies their dependencies through
constructors. For example, `PrismaService` receives `ConfigService`; the database
health service receives `PrismaService` and `HealthIndicatorService`.

This enables tests to replace a real dependency:

```text
Production health check -> real DatabaseHealthService -> real PrismaService
HTTP e2e test           -> fake DatabaseHealthService
Database integration    -> real PrismaService -> real PostgreSQL
```

The test chooses the appropriate level of realism rather than mocking everything or
making every test depend on Docker.

## 8. Prisma and PostgreSQL

### 8.1 Prisma configuration

[prisma.config.ts](../apps/backend/prisma.config.ts) tells Prisma where to find:

- The Prisma schema.
- Migration files.
- The database URL.

[schema.prisma](../apps/backend/prisma/schema.prisma) selects PostgreSQL and generates
the Prisma Client package.

There are no product models yet. The `User` model belongs to F1.

### 8.2 Driver adapter

[prisma.service.ts](../apps/backend/src/database/prisma.service.ts) creates
`PrismaClient` using `PrismaPg`, which adapts Prisma to the Node PostgreSQL driver.

Conceptually:

```text
NestJS repository/service
        -> PrismaClient
        -> PrismaPg adapter
        -> pg connection pool
        -> PostgreSQL
```

`DATABASE_URL` is obtained through validated `ConfigService`, not read ad hoc.

### 8.3 Lifecycle

`PrismaService` implements `OnModuleDestroy` and calls `$disconnect()` during graceful
shutdown. This releases database connections instead of relying on abrupt process
termination.

[database.module.ts](../apps/backend/src/database/database.module.ts) exports one
shared `PrismaService`. Controllers should not construct their own clients.

### 8.4 Migration history

The F0 baseline migration is:

```text
prisma/migrations/20260711000000_f0_baseline/migration.sql
```

It intentionally creates no product tables. It establishes a real Prisma migration
history and proves deployment commands work before F1.

Development workflow:

```bash
# Edit schema.prisma first
pnpm db:migrate
```

`migrate dev` compares the schema, creates migration SQL, applies it locally, and
regenerates the client. Generated SQL must be reviewed before commit.

Deployment workflow:

```bash
pnpm db:deploy
```

`migrate deploy` applies committed pending migrations. It must not invent new schema
changes in production.

The baseline was applied successfully to both local databases.

## 9. Global HTTP behavior

All global HTTP setup lives in
[configure-app.ts](../apps/backend/src/common/http/configure-app.ts).

### 9.1 API prefix

`app.setGlobalPrefix('api/v1')` transforms:

```text
@Controller('health') + @Get('live')
```

into:

```text
GET /api/v1/health/live
```

This makes the public API version explicit without putting version strings into every
controller.

### 9.2 Request-body limit

JSON and URL-encoded bodies are limited to `BODY_LIMIT`, currently 100 KB.

This protects the process from accidentally accepting arbitrarily large bodies on
ordinary JSON endpoints. File uploads will later use a separate, deliberately designed
path and limits.

An end-to-end test sends more than 100 KB and confirms HTTP 413 with code
`PAYLOAD_TOO_LARGE`.

### 9.3 Helmet

Helmet installs defensive HTTP response headers. It reduces exposure to common browser
behaviors such as content sniffing and framing.

Helmet is defense in depth. It does not replace authentication, authorization,
validation, HTTPS, or safe coding.

### 9.4 CORS

CORS allows only origins listed in `CORS_ORIGINS`. Local defaults include the expected
web development origins.

Requests without an Origin header—such as mobile clients, server-to-server requests,
and command-line tools—are allowed. An unlisted browser origin does not receive an
`Access-Control-Allow-Origin` grant.

Tests verify both allowed and unapproved origins.

### 9.5 Global validation

The global `ValidationPipe` uses:

```text
whitelist: true
forbidNonWhitelisted: true
transform: true
```

When F1 adds a concrete registration DTO:

- Decorated properties are accepted and validated.
- Unknown properties are rejected rather than silently accepted.
- Approved values may be transformed to DTO types.

DTO validation concerns request structure. It does not replace authentication or
authorization.

## 10. Logging and request IDs

### 10.1 Structured logging

[app.module.ts](../apps/backend/src/app.module.ts) configures `nestjs-pino`. Logs are
JSON objects rather than unstructured strings.

Example fields:

```text
level
time
request.id
request.method
request.url
response.statusCode
responseTime
```

Structured logs are easier for production logging systems to search and alert on.

### 10.2 Request IDs

Every request receives an identifier. A valid incoming `x-request-id` is preserved;
otherwise the API generates a UUID. The same value is returned in the response header
and error envelope.

This connects a user-facing error to the relevant server logs without exposing a stack
trace to the user.

### 10.3 Redaction

Pino is configured to redact:

- Authorization headers.
- Cookies.
- Password fields.
- Refresh-token fields.
- Generic token fields.
- `Set-Cookie` response headers.

Redaction is an additional safeguard. Code should still avoid logging secrets in the
first place.

## 11. Error handling

[api-exception.filter.ts](../apps/backend/src/common/http/api-exception.filter.ts)
produces a stable response shape:

```json
{
  "statusCode": 404,
  "code": "NOT_FOUND",
  "message": "Cannot GET /api/v1/example",
  "path": "/api/v1/example",
  "timestamp": "...",
  "requestId": "..."
}
```

Important behavior:

- Unexpected errors return a generic HTTP 500 message.
- Dependency health failure returns a generic safe HTTP 503 message.
- DTO errors return `VALIDATION_FAILED` with details.
- Express body-limit errors retain HTTP 413 instead of becoming HTTP 500.
- Stack traces and database connection details are not returned to clients.

The body-limit end-to-end test found a real integration issue here: Express throws a
non-Nest error carrying an HTTP status. The filter now recognises valid middleware
statuses while hiding internal details.

## 12. Health checks

### 12.1 Endpoints

F0 exposes:

```text
GET /api/v1/health/live
GET /api/v1/health/ready
GET /api/v1/health
```

`/health` and `/health/ready` are readiness checks. `/health/live` is liveness.

### 12.2 Liveness

Liveness returns:

```json
{ "status": "ok" }
```

It does not query PostgreSQL. It answers: “Is the API process alive enough to answer
HTTP?”

### 12.3 Readiness

[database-health.service.ts](../apps/backend/src/health/database-health.service.ts)
executes:

```sql
SELECT 1
```

Readiness answers: “Can this instance currently perform database-backed application
work?”

The full path was verified:

```text
HTTP request
  -> HealthController
  -> DatabaseHealthService
  -> PrismaService
  -> PrismaPg
  -> PostgreSQL on localhost:5433
  -> SELECT 1
```

PostgreSQL was intentionally stopped during verification. Readiness returned HTTP 503,
and PostgreSQL was restored. This proves liveness and readiness represent different
conditions.

## 13. Testing strategy

### 13.1 Unit tests

Run:

```bash
pnpm test
```

Current result: 10 tests passed.

Unit tests cover isolated behavior such as:

- Environment validation.
- Database health success and safe failure.
- Test-database URL protection.
- Existing authentication stub construction.

They are fast and do not require an open HTTP port.

### 13.2 HTTP end-to-end tests

Run:

```bash
pnpm test:e2e
```

Current result: 6 tests passed.

They create a real NestJS HTTP application and verify:

- Liveness routing.
- Readiness response integration with a controlled health provider.
- Error envelope and request ID.
- Allowed CORS origin.
- Unapproved CORS origin.
- Request-body size enforcement.

The database readiness provider is replaced in this suite. This keeps HTTP behavior
tests deterministic.

### 13.3 Database integration test

Run:

```bash
DATABASE_URL=postgresql://roster_app:roster_local_password@localhost:5433/roster_reminder_test?schema=public \
pnpm test:integration
```

Current result: 1 test passed.

This test uses real `AppConfigModule`, `DatabaseModule`, `PrismaService`, and
PostgreSQL. It executes `SELECT 1`.

[setup-integration.ts](../apps/backend/test/setup-integration.ts) refuses to continue
unless the database name ends in `_test`. This is a guard against destructive future
test setup touching development or production data.

### 13.4 Why separate test types

```text
Unit test         fast, isolated rule
HTTP e2e test     real HTTP/Nest pipeline, controlled database health
Integration test real Prisma/PostgreSQL connection
```

One giant test type would either be slow and fragile or mock so much that infrastructure
mistakes remain hidden.

## 14. CI workflow

[backend-ci.yml](../.github/workflows/backend-ci.yml) runs on pull requests and pushes
to `main`.

It performs:

1. Repository checkout.
2. pnpm 11.11.0 setup.
3. Node 22 setup.
4. Frozen-lockfile installation.
5. Prisma schema validation.
6. Migration deployment against a PostgreSQL service container.
7. Formatting check.
8. ESLint.
9. Unit tests.
10. HTTP end-to-end tests.
11. Real database integration test.
12. Production build.

The workflow file is syntactically valid. Its first hosted execution requires pushing
the repository to GitHub.

CI is a repeatability check, not a replacement for local understanding. A change is
not safe merely because CI is green; tests must cover the relevant behavior.

## 15. Exact startup flow

When you run:

```bash
pnpm dev
```

the following occurs:

```text
Root pnpm script selects apps/backend
    -> Nest CLI starts watch mode
    -> main.ts executes
    -> AppModule is constructed
    -> environment schema validates process/.env values
    -> LoggerModule creates Pino middleware
    -> DatabaseModule creates PrismaService
    -> HealthModule registers health routes
    -> AuthModule registers the current stub route
    -> configureApp installs prefix, parsers, Helmet, CORS, validation, filters
    -> shutdown hooks are enabled
    -> HTTP server listens on configured port 3000
```

Prisma does not need to run a query during startup. If PostgreSQL is temporarily down,
the process can remain alive while readiness reports 503. Infrastructure can then avoid
routing normal traffic to the unready instance.

## 16. Exact request flow

For:

```text
GET /api/v1/health/ready
```

the flow is:

```text
Express receives request
  -> Pino assigns request ID
  -> Helmet/CORS middleware applies headers/policy
  -> Nest global prefix/router selects HealthController
  -> HealthCheckService invokes DatabaseHealthService
  -> Prisma executes SELECT 1
  -> Terminus builds health result
  -> Pino logs status and duration
  -> response includes x-request-id
```

For a future registration request, validation will occur before the controller receives
the DTO.

## 17. Commands to practise

### Exercise A: inspect services

```bash
docker compose -f docker/compose.yml ps
docker compose -f docker/compose.yml logs postgres
```

Question to answer: what is the difference between `running` and `healthy`?

### Exercise B: inspect migration history

```bash
docker compose -f docker/compose.yml exec postgres \
  psql -U roster_app -d roster_reminder \
  -c 'SELECT migration_name, finished_at FROM "_prisma_migrations";'
```

You should see the F0 baseline migration.

### Exercise C: inspect API headers

Start the API:

```bash
pnpm dev
```

In another terminal:

```bash
curl -i http://localhost:3000/api/v1/health/live
```

Find `x-request-id` and Helmet headers.

### Exercise D: test request-ID propagation

```bash
curl -i \
  -H 'x-request-id: learning-request-1' \
  http://localhost:3000/api/v1/health/live
```

Confirm the same identifier appears in the response.

### Exercise E: safely observe readiness failure

Only do this when no other local work depends on PostgreSQL:

```bash
docker compose -f docker/compose.yml stop postgres
curl -i http://localhost:3000/api/v1/health/ready
docker compose -f docker/compose.yml start postgres
```

Expected behavior: readiness returns 503 while the database is down, then returns 200
after PostgreSQL becomes healthy again.

### Exercise F: prove the database guard

This must refuse to run because the URL points at the development database:

```bash
DATABASE_URL=postgresql://roster_app:roster_local_password@localhost:5433/roster_reminder \
pnpm test:integration
```

Then run the correct `_test` version and observe it pass.

## 18. What F0 intentionally does not do

F0 does not include:

- A `User` table.
- Password hashing.
- Registration DTOs or real registration behavior.
- JWT creation.
- Refresh sessions.
- Email sending.
- BullMQ queues.
- Shift tables or calendar behavior.

Those belong to later feature slices. Adding them to F0 would make it harder to tell
whether a problem came from foundational infrastructure or authentication logic.

## 19. Recommended reading order

Do not try to read every framework manual before continuing. Use this order:

1. **NestJS modules and providers** — understand how `AppModule`, feature modules, and
   dependency injection relate. Read the official [NestJS overview and fundamentals](https://docs.nestjs.com/).
2. **NestJS configuration** — compare the official validation example with our Joi
   schema: [Configuration](https://docs.nestjs.com/techniques/configuration).
3. **NestJS request validation** — focus on `ValidationPipe`, `whitelist`,
   `forbidNonWhitelisted`, and `transform`: [Validation](https://docs.nestjs.com/techniques/validation).
4. **NestJS health checks** — understand indicators and readiness responses:
   [Terminus health checks](https://docs.nestjs.com/recipes/terminus).
5. **Docker Compose basics** — focus on services, ports, volumes, and lifecycle:
   [Docker Compose documentation](https://docs.docker.com/compose/).
6. **Prisma Migrate** — understand schema changes and committed SQL history:
   [Getting started with Prisma Migrate](https://www.prisma.io/docs/orm/prisma-migrate/getting-started).
7. **Migration deployment** — understand why production uses `migrate deploy`:
   [Prisma migrate deploy](https://www.prisma.io/docs/cli/migrate/deploy).
8. **PostgreSQL tutorial** — learn tables, constraints, transactions, and indexes:
   [PostgreSQL official tutorial](https://www.postgresql.org/docs/current/tutorial.html).

Suggested learning approach:

```text
Read one topic
  -> locate its implementation in this repository
  -> run one safe experiment
  -> explain the behavior in your own words
```

The most valuable first code-reading path is:

```text
main.ts
  -> app.module.ts
  -> app-config.module.ts / environment.schema.ts
  -> configure-app.ts
  -> database.module.ts / prisma.service.ts
  -> health.module.ts / health.controller.ts / database-health.service.ts
  -> app.e2e-spec.ts / database.integration-spec.ts
```

## 20. Understanding checklist

You understand F0 when you can answer these without guessing:

- Why does PostgreSQL use host port 5433 but container port 5432?
- What survives when a container is recreated, and why?
- Why is `.env.example` committed while `.env` is ignored?
- What is the difference between Prisma, PostgreSQL, and a migration?
- Why do development and deployment use different migration commands?
- What does `AppModule` own, and what should it never contain?
- What is the difference between environment validation and request DTO validation?
- Why are liveness and readiness separate?
- Why can the API process be alive while readiness returns 503?
- How does a request ID connect a response to a server log?
- Why are HTTP end-to-end tests and database integration tests separate?
- How does the `_test` suffix guard reduce risk?
- What does CI repeat that was already checked locally?

If any answer remains unclear, use that question as the next focused discussion rather
than moving immediately into authentication code.
