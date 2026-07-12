# Initial Technical Concepts and Unknowns

Status: Learning companion for F0
Last updated: 2026-07-11

## 1. Why this document exists

Before implementing registration, we need a reliable foundation underneath the
`AuthModule`. Authentication is not only a controller with a `/register` endpoint.
It depends on configuration, a database, migrations, validation, application startup,
error handling, and repeatable local services.

This document explains those initial concepts, why they exist, how they fit together,
and the approach proposed for Roster Reminder. It is intentionally more educational
than the main [product and technical design](design.md).

The foundation feature is called **F0**. Its output is not a visible product feature;
its output is a backend that starts predictably and is safe to build upon.

## 2. The complete local picture

During local development, the initial backend system will look like this:

```text
Developer
   |
   | starts NestJS
   v
NestJS API :3000
   |
   | Prisma/database connection
   v
PostgreSQL :5433 on the host, :5432 inside Docker

NestJS API
   |
   | SMTP during authentication development
   v
Mailpit :1025 ---- browser inbox :8025

Later:
NestJS API/worker ---- Redis :6379 ---- reminder jobs
```

The applications have different responsibilities:

- **NestJS** receives HTTP requests and runs application rules.
- **PostgreSQL** permanently stores users, shifts, sessions, and reminders.
- **Prisma** is the database tool used by TypeScript code to work with PostgreSQL.
- **Redis** will temporarily coordinate background jobs; it is not the primary data
  store.
- **Mailpit** captures local emails instead of delivering them to real inboxes.
- **Docker Compose** starts PostgreSQL, Redis, and Mailpit consistently.

## 3. PostgreSQL

### 3.1 What a database does

The NestJS process only holds values in memory while it is running. If it restarts,
those values disappear. PostgreSQL is a relational database that stores information
durably on disk.

Authentication eventually needs records such as:

```text
users
auth_sessions
email_verification_tokens
password_reset_tokens
```

PostgreSQL also enforces rules. Examples include:

- Every user has a unique ID.
- Two users cannot register the same canonical email address.
- An authentication session must reference a real user.
- Deleting a user handles their sessions according to an explicit foreign-key rule.
- Required fields cannot be `NULL`.

These rules belong in the database as well as the application. Application-only
checks are insufficient because concurrent requests can both pass a pre-check before
either writes its record.

### 3.2 Relational concepts

A **table** represents a type of stored record. A **row** is one record and a
**column** is one property.

```text
users table

id       | email             | display_name
---------|-------------------|-------------
uuid-1   | alex@example.com  | Alex
uuid-2   | sam@example.com   | Sam
```

A **primary key** uniquely identifies a row. We will generally use UUIDs so public
identifiers are not simple sequential numbers.

A **foreign key** expresses a relationship:

```text
auth_sessions.user_id -> users.id
```

A **unique constraint** prevents duplicate values. An **index** helps PostgreSQL find
rows efficiently. A unique constraint normally creates or uses a unique index, but
not every index is unique.

### 3.3 Transactions

A transaction groups multiple database operations so they either all succeed or all
fail.

Registration may eventually require:

```text
1. Insert user
2. Insert email-verification token
3. Commit both
```

If step 2 fails, we should not leave a partly created account accidentally. A
transaction rolls step 1 back.

Refresh-token rotation is another important transaction:

```text
1. Verify current session is usable
2. Revoke current refresh credential
3. Create replacement credential
4. Commit
```

Without the transaction, a failure between steps could create an unusable or insecure
session state.

### 3.4 PostgreSQL is the source of truth

The source of truth is the system whose state is authoritative. For Roster Reminder,
PostgreSQL is authoritative for users, shifts, reminder intent, and delivery status.

Redis will later contain an instruction such as “process reminder 123 at 08:00,” but
PostgreSQL determines whether reminder 123 still exists, is still pending, and is
still associated with a valid shift. This distinction lets us repair the queue if
Redis data is lost.

## 4. Prisma

### 4.1 What Prisma is

Prisma is the database toolkit between NestJS and PostgreSQL. It provides three main
pieces relevant to us:

1. **Prisma schema** — declares database models and relationships.
2. **Prisma Migrate** — creates versioned SQL changes.
3. **Prisma Client** — generates typed TypeScript database operations.

Conceptually:

```text
NestJS service
    |
    | typed Prisma Client call
    v
Prisma
    |
    | SQL
    v
PostgreSQL
```

### 4.2 Schema versus database

A simplified Prisma model might look like:

```prisma
model User {
  id          String   @id @default(uuid()) @db.Uuid
  email       String   @unique
  displayName String
  createdAt   DateTime @default(now())
}
```

This file describes the intended structure. PostgreSQL does not change merely because
we edited the file. A migration must apply the change to the real database.

### 4.3 Generated client

Prisma generates TypeScript types based on the schema. Instead of writing raw SQL for
every operation, application code can use calls resembling:

```ts
await prisma.user.findUnique({ where: { email } });
```

Benefits:

- Type checking catches many field-name and data-shape mistakes.
- Common reads and writes are concise.
- Relations and transactions have a consistent API.
- The schema provides one visible description of the data model.

Trade-offs:

- Generated types do not replace domain validation or authorization.
- Some advanced SQL is clearer or faster when written directly.
- Prisma models should not be returned directly from controllers, especially when
  they contain fields such as `passwordHash`.
- A convenient ORM can still produce inefficient queries if used carelessly.

### 4.4 Prisma inside NestJS

We will create one infrastructure module that owns `PrismaClient` lifecycle:

```text
DatabaseModule
  PrismaService
```

`PrismaService` connects during application startup and disconnects during graceful
shutdown. Feature controllers should not instantiate `PrismaClient` themselves.

The dependency direction is:

```text
AuthController -> AuthService/use case -> repository -> PrismaService
```

This keeps HTTP details out of the database layer and prevents every module from
managing its own connection pool.

## 5. Database migrations

### 5.1 What a migration is

A migration is a versioned, reviewable change to the database schema. Examples:

- Create the `users` table.
- Add `email_verified_at`.
- Create a unique index on canonical email.
- Add `auth_sessions` and its foreign key.

Migrations are committed to Git. They let every developer, test environment, and
production environment apply the same changes in the same order.

```text
migration 001: initial users
migration 002: authentication sessions
migration 003: verification tokens
```

### 5.2 Development versus production migration commands

During development, the migration command can create a new migration from a Prisma
schema change and apply it to the developer database.

In production, deployment must only apply already committed migrations. Production
must not invent a schema change interactively.

The conceptual rule is:

```text
Development: design and create migration
Code review: inspect generated schema/SQL
Production: apply reviewed migration
```

### 5.3 Why not use automatic schema synchronisation

Automatically forcing the production database to match models can hide destructive
changes and provides a weak audit history. Explicit migrations make changes visible
and allow us to plan data transformations.

### 5.4 Seed data

Seeding inserts development/test data. A seed is not a migration:

- Migration: structural or required data change needed by every environment.
- Seed: convenient sample records for a particular environment.

We will not seed real production users or credentials.

## 6. Docker and Docker Compose

### 6.1 The problem Docker solves locally

Without containers, every developer would install and configure their own versions of
PostgreSQL, Redis, and an SMTP server. Differences in versions, ports, credentials, and
extensions create “works on my machine” failures.

Docker runs each dependency in an isolated container. Docker Compose describes how
the containers run together.

```text
docker compose up
  -> PostgreSQL container
  -> Redis container
  -> Mailpit container
```

NestJS can initially run directly on the developer machine for fast reloads while its
dependencies run in containers.

### 6.2 Image, container, volume, and port

- **Image**: packaged filesystem and startup definition, similar to a reusable
  template.
- **Container**: a running instance of an image.
- **Volume**: persistent storage that survives replacing a container.
- **Port mapping**: exposes a container service to the host machine.

Example port mapping:

```text
host localhost:5433 -> PostgreSQL container:5432
```

The PostgreSQL data directory should use a named volume. Stopping a container should
not erase the local database accidentally.

### 6.3 What belongs in Compose

For the initial local environment:

```text
postgres
redis
mailpit
```

Each service should have:

- An explicitly selected image version rather than an uncontrolled floating version.
- A health check where supported.
- A named volume when data should persist.
- Development-only credentials that are safe to commit in the Compose file if they
  are clearly non-production and not reused elsewhere.
- Documented ports.

### 6.4 Docker is not a backup

A persistent volume protects against ordinary container replacement. It does not
protect against disk failure, accidental deletion, corruption, or a bad migration.
Production requires separate database backups and restoration tests.

## 7. Environment variables and configuration

### 7.1 What an environment variable is

An environment variable supplies configuration from outside the source code:

```text
PORT=3000
DATABASE_URL=postgresql://...
JWT_PRIVATE_KEY=...
```

Different environments need different values:

```text
local       -> local PostgreSQL and Mailpit
test        -> isolated test database and fake email sender
staging     -> hosted non-production services
production  -> production database, Redis, Resend, and signing keys
```

### 7.2 Configuration versus secrets

Not every environment variable is secret:

- `PORT=3000` is configuration.
- `LOG_LEVEL=info` is configuration.
- A database password is a secret.
- A Resend API key is a secret.
- A JWT signing private key is a secret.

Both can come through environment variables, but secrets require stronger handling.
Real secrets must not appear in Git, documentation examples, error messages, or logs.

### 7.3 `.env`, `.env.example`, and production

- `.env` contains a developer's local values and is ignored by Git.
- `.env.example` is committed and lists required variable names with safe placeholders.
- Production values come from the hosting platform's secret/configuration facility,
  not from a committed `.env` file.

An example file documents shape, not real credentials:

```text
NODE_ENV=development
PORT=3000
DATABASE_URL=postgresql://app:app@localhost:5432/roster_reminder
```

### 7.4 Why environment validation is necessary

Environment variables enter Node.js as strings and may be missing or malformed. If we
read `process.env` anywhere in the code without validation, failures occur later and
often with confusing symptoms.

Bad startup behaviour:

```text
Application starts
First user tries to register
Database operation fails because DATABASE_URL was missing
```

Desired startup behaviour:

```text
Application starts
Configuration validation detects missing DATABASE_URL
Application exits with a useful, non-secret error
```

We will validate all required configuration once during startup and expose it through
a typed configuration service. Feature modules should not scatter direct
`process.env.SOME_VALUE` reads throughout the application.

### 7.5 Configuration groups

Keeping configuration grouped makes ownership clearer:

```text
app.port
app.environment
database.url
auth.accessTokenLifetime
auth.refreshInactivityLifetime
auth.refreshAbsoluteLifetime
email.driver
email.resendApiKey
```

Validation can express conditional requirements. For example, a Resend API key is
required when `email.driver=resend`, but not when tests use the fake adapter.

## 8. NestJS modules

### 8.1 What a NestJS module is

A NestJS module groups related controllers and providers and declares which parts are
visible to other modules.

```ts
@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class ExampleModule {}
```

- **imports**: other modules whose exported providers are needed.
- **controllers**: HTTP entry points owned by this module.
- **providers**: injectable services/adapters created by NestJS.
- **exports**: providers this module deliberately exposes to other modules.

Modules are runtime dependency-injection boundaries; folders alone do not enforce
those boundaries.

### 8.2 Dependency injection

Instead of a class constructing all dependencies itself:

```ts
const service = new AuthService(new PrismaClient(), new Argon2Hasher());
```

NestJS creates registered providers and injects them:

```ts
constructor(
  private readonly users: UsersRepository,
  private readonly passwordHasher: PasswordHasher,
) {}
```

Benefits:

- Unit tests can replace infrastructure with fakes.
- Lifecycle is centrally managed.
- Implementations such as Mailpit and Resend can be selected through configuration.
- Business classes depend on capabilities rather than constructing vendors directly.

### 8.3 Root `AppModule`

The root module is the composition root of the NestJS application. It assembles the
application-level modules:

```text
AppModule
  ConfigModule
  DatabaseModule
  HealthModule
  AuthModule
  UsersModule
  EmailModule
```

The current backend starts `AuthModule` directly from `main.ts`. That works for a
small experiment, but makes authentication act as the entire application. F0 will
introduce `AppModule` and have `main.ts` bootstrap it.

The root module should compose features, not contain authentication or shift business
logic itself.

### 8.4 Feature modules versus infrastructure modules

- Feature modules represent business capabilities: `AuthModule`, `UsersModule`,
  `ShiftsModule`.
- Infrastructure modules provide technical capabilities: `DatabaseModule`,
  `ConfigModule`, `EmailModule`.

The distinction prevents a global “utilities” area from becoming an unstructured
collection of unrelated code.

## 9. NestJS application bootstrap

### 9.1 What `main.ts` does

`main.ts` is the process entry point. It should create the NestJS application, apply
global runtime policies, start listening, and handle shutdown.

Conceptually:

```text
load and validate configuration
        ↓
create AppModule
        ↓
apply global API policies
        ↓
listen on configured port
        ↓
graceful shutdown on termination signal
```

It should not implement registration, query Prisma directly, or contain feature rules.

### 9.2 Global API prefix and versioning

The planned API prefix is:

```text
/api/v1
```

Therefore an authentication controller using `@Controller('auth')` exposes:

```text
POST /api/v1/auth/register
```

Versioning gives us a controlled way to introduce breaking contracts later. It does
not mean every internal refactor creates a new API version.

### 9.3 Global validation

Incoming JSON is untrusted. A DTO declares the expected input:

```text
Register request
  email: valid email
  password: 15 through 128 characters
  displayName: bounded non-empty string
  timezone: valid IANA identifier
```

A global validation pipe ensures all controllers receive the same baseline behaviour:

- Reject missing or invalid fields.
- Reject or strip unknown fields according to the chosen policy.
- Transform approved primitive values only when conversion is deliberate.
- Return a consistent validation error.

Validation answers “is the request structurally acceptable?” It does not answer “is
this user allowed to perform the operation?” Authorization remains a separate step.

### 9.4 CORS

CORS is a browser security mechanism controlling which web origins may call the API.
For example:

```text
https://app.roster-reminder.example -> https://api.roster-reminder.example
```

The API must explicitly allow known web origins, methods, headers, and credentials.
Using `*` together with credential cookies is not a safe production policy.

React Native is not governed by browser CORS in the same way, but CORS must still be
configured correctly for Next.js.

### 9.5 Security headers

HTTP security headers instruct browsers to apply protections. NestJS/Express commonly
uses middleware such as Helmet for a secure baseline. Some headers primarily affect
HTML pages, but applying a reviewed API baseline is still useful.

Headers do not replace input validation, authentication, authorization, HTTPS, or
secure cookies.

### 9.6 Request identifiers and logging

Each request should have a request/correlation identifier. Logs can then connect an
incoming request to database and provider errors without logging secrets.

Useful log context:

```text
requestId
route
method
statusCode
duration
authenticated user ID, when appropriate
```

Values that must not be logged include passwords, authorization headers, raw refresh
tokens, verification/reset tokens, and full provider secrets.

### 9.7 Consistent error responses

NestJS exceptions have default responses, but our clients need a stable application
shape. A proposed envelope is:

```json
{
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "The request contains invalid fields.",
  "details": [
    { "field": "email", "code": "INVALID_EMAIL" }
  ],
  "requestId": "..."
}
```

The external message should be safe and useful. Internal stack traces and database
errors belong in protected server logs, not API responses.

Authentication sometimes intentionally uses less-specific errors to prevent account
enumeration.

### 9.8 Graceful shutdown

When deployment sends a termination signal, the API should:

1. Stop accepting new work.
2. Allow in-flight requests a bounded time to finish.
3. Close database and queue connections.
4. Exit cleanly.

Without graceful shutdown, deployments can interrupt writes or leave jobs in unclear
states.

## 10. Health checks

### 10.1 Liveness and readiness

Health is not just “the process exists.” Two useful concepts are:

- **Liveness**: the process is running and not irrecoverably stuck.
- **Readiness**: the process can currently serve meaningful traffic.

An initial endpoint is planned:

```text
GET /api/v1/health
```

It may report basic application status. Deployment infrastructure should also have a
readiness check that accounts for critical dependencies such as PostgreSQL.

### 10.2 Avoid leaking infrastructure details

A public health endpoint should not reveal database hostnames, credentials, versions,
stack traces, or internal network structure. Detailed diagnostic health can be
protected or limited to internal monitoring.

### 10.3 Dependency failure behaviour

If PostgreSQL is unavailable, an API process may be alive but unable to register or
authenticate users. Readiness should fail so the platform does not route normal
traffic to that instance.

Redis is not required for the first registration slice, but later the API and worker
will need separate health expectations. The API might remain useful for reading shifts
while reminder processing is degraded, so health design should distinguish components.

## 11. Redis and BullMQ preview

Redis is an in-memory data server with persistence options. BullMQ stores job metadata
in Redis and coordinates producers and workers.

Later, creating a shift will lead to:

```text
PostgreSQL transaction records reminder intent
          ↓
BullMQ receives delayed job containing reminder ID
          ↓
Worker wakes and reloads reminder from PostgreSQL
          ↓
Worker sends push and records outcome
```

Redis is included in the local foundation early so the environment does not need to
be redesigned when notifications begin. We do not need to build reminder queues during
authentication.

## 12. Mailpit and Resend preview

### 12.1 Mailpit locally

NestJS sends SMTP messages to Mailpit on the local network. Mailpit displays them in a
browser instead of delivering them to the internet.

This lets us test:

- Verification link construction.
- Password-reset link construction.
- HTML and plain-text content.
- Token expiry and single-use behaviour.
- Resend flow without sending real mail.

### 12.2 Resend in production

The production adapter will call the Resend API. Provider configuration includes an
API key, verified sending domain, sender address, and authenticated webhook secret.

Our application interface isolates the vendor:

```text
Auth use case -> EmailSender port -> Resend adapter
                              \----> Mailpit adapter
                              \----> test fake
```

The database records whether our application requested delivery and may retain the
provider message ID. A provider accepting a message is not identical to the recipient
successfully receiving it; delivery/bounce webhooks provide later status.

## 13. Testing layers

### 13.1 Unit tests

Test one class or rule with dependencies replaced by fakes. They are fast and answer
questions such as:

- Does registration ask the password hasher to hash a valid password?
- Does an unverified account fail login?
- Does refresh-token replay revoke the session family?

Unit tests do not prove that Prisma migrations or HTTP routes work.

### 13.2 Integration tests

Test multiple real components together, especially Prisma with a real isolated
PostgreSQL database. They verify:

- Constraints and relationships.
- Transactions.
- Concurrent uniqueness behaviour.
- Prisma-to-PostgreSQL type mapping.

Mocks cannot accurately reproduce every database behaviour.

### 13.3 End-to-end tests

Start the NestJS application and make real HTTP requests:

```text
register -> verify -> login -> authenticated request -> refresh -> logout
```

These tests prove that routing, validation, modules, guards, services, and database
integration work together.

### 13.4 Test database isolation

Tests must never use a developer or production database accidentally. The test
environment needs a distinct database URL and a clear reset strategy. A safety check
should refuse destructive test setup when the database does not look like a test
database.

## 14. Proposed F0 implementation sequence

F0 should be implemented in small steps so failures remain easy to understand:

1. **Correct application composition**
   - Add `AppModule`.
   - Bootstrap it from `main.ts`.
   - Keep the existing `AuthModule` as a feature module.

2. **Local dependencies**
   - Add Docker Compose services for PostgreSQL, Redis, and Mailpit.
   - Add named volumes, explicit ports, and health checks.

3. **Configuration**
   - Add `.env.example`.
   - Load and validate typed configuration during startup.
   - Fail immediately when required values are invalid.

4. **Prisma**
   - Add Prisma schema and generated client.
   - Add `DatabaseModule` and `PrismaService`.
   - Establish development and production migration scripts.

5. **Global HTTP behaviour**
   - Add `/api/v1` prefix.
   - Add global DTO validation.
   - Configure CORS from validated origins.
   - Add security headers, body limits, and a stable error envelope.

6. **Operations**
   - Add request IDs and structured safe logging.
   - Add health/readiness checks.
   - Enable graceful shutdown.

7. **Verification**
   - Add unit and end-to-end foundation tests.
   - Run formatting, lint, tests, and build.
   - Document exact local commands.

F0 does not yet implement real registration. It establishes everything registration
requires so F1 does not mix foundational setup with business behaviour.

## 15. Initial decisions versus later decisions

### Decided now

- NestJS modular monolith.
- PostgreSQL and Prisma.
- REST API under `/api/v1`.
- Docker Compose for local dependencies.
- Mailpit locally and Resend in production.
- Redis/BullMQ for later background work.
- Configuration validation at startup.
- One root `AppModule`.

### Values to determine during F0 implementation

These are implementation details, not unresolved product direction:

- Exact supported Node.js runtime version.
- Exact pinned PostgreSQL, Redis, and Mailpit image versions.
- Configuration validation library.
- Logging library and request-ID middleware.
- Health-check package versus a small internal implementation.
- Local port values if defaults conflict on the development machine.
- Test database creation/reset mechanism.
- Whether the root workspace standardises on npm or migrates to pnpm before web and
  mobile applications are scaffolded.

We should select these based on compatibility, maintenance status, simplicity, and
the existing repository—not personal preference alone.

## 16. Common misconceptions

### “Prisma is the database.”

No. PostgreSQL is the database. Prisma describes, migrates, and queries it.

### “Docker stores our production data safely.”

No. Docker packages/runs services. Volumes provide local persistence, while production
durability requires managed storage, backups, and tested restoration.

### “DTO validation makes an endpoint secure.”

It only validates request structure. Authentication identifies the caller;
authorization decides what that caller may do; database constraints protect stored
invariants.

### “A JWT means we do not need sessions.”

Our short-lived access JWT can be verified without a database lookup, but rotating,
revocable refresh credentials still have server-side session records.

### “If the email API returns success, the user received the message.”

It usually means the provider accepted the message. Later delivery, bounce, and
complaint events describe what happened afterward.

### “Redis replaces PostgreSQL for reminders.”

No. Redis/BullMQ coordinates when work runs. PostgreSQL retains authoritative reminder
intent and outcome.

### “The root module should contain all logic.”

No. `AppModule` composes modules. Feature rules remain inside their feature modules.

## 17. F0 completion checklist

- [x] NestJS starts through `AppModule`.
- [x] `/api/v1/health` responds with the agreed safe format.
- [x] PostgreSQL, Redis, and Mailpit start through Docker Compose.
- [x] PostgreSQL data uses a named local volume.
- [x] Required environment variables are documented and validated.
- [x] No real secret is committed.
- [x] Prisma Client is lifecycle-managed by `DatabaseModule`.
- [x] Migration creation and deployment commands are documented and verified.
- [x] Global validation and API error formatting are tested.
- [x] Production CORS is allowlist-based.
- [x] Graceful shutdown closes resources.
- [x] Integration tests refuse non-test database names.
- [x] Format, lint, unit, integration, end-to-end, and build checks succeed locally.
- [x] GitHub Actions CI is configured; its first hosted run awaits a repository push.
