# F1 Authentication implementation guide

Status: Implemented and verified locally

This guide explains F1 as it is built. It should be read together with the approved
design in `docs/design.md`. The design document describes the intended behaviour;
this guide connects that behaviour to the code and database implementation.

## 1. Slice 1: authentication data model

The first slice creates the persistent foundation required by every authentication
flow. It does not expose registration or login endpoints yet.

Files introduced or changed:

- `apps/backend/prisma/schema.prisma` defines the application-facing Prisma models.
- `apps/backend/prisma/migrations/20260714000000_f1_auth_data_model/migration.sql`
  contains the SQL PostgreSQL executes.
- `apps/backend/test/auth-data-model.integration-spec.ts` verifies guarantees that
  must be enforced by a real PostgreSQL database.

### 1.1 Prisma names and PostgreSQL names

The TypeScript side uses conventional camel-case names such as `passwordHash` and
`defaultTimezone`. Prisma's `@map` and `@@map` attributes map those names to SQL's
snake-case names such as `password_hash`, `default_timezone`, and `users`.

This gives each layer names that are natural for that layer without duplicating data.
For example:

```text
TypeScript / Prisma       PostgreSQL
User                      users
emailVerifiedAt           email_verified_at
AuthSession               auth_sessions
absoluteExpiresAt         absolute_expires_at
```

### 1.2 `users`

`users` is the account record and contains:

- A generated UUID primary key. Other tables refer to this stable identifier rather
  than an email address, because a user may later change their email.
- A case-insensitive, unique email address.
- An Argon2id password hash. The original password will never be stored.
- Display name and default IANA time zone.
- The time email verification completed, or `NULL` while unverified.
- An `active` or `disabled` account status.
- Creation and update timestamps.

`email` uses PostgreSQL's `citext` extension. The unique index therefore treats
`Employee@Example.com` and `employee@example.com` as the same value. Application code
will still normalise email input, but database enforcement protects against races and
future code paths that forget the normalisation step.

`emailVerifiedAt` is a timestamp rather than only a Boolean. A non-null value answers
both whether and when verification happened.

### 1.3 `auth_sessions`

An auth session represents one refresh credential. Access JWTs are short-lived and do
not need their own database row.

Important columns:

- `userId` owns the session.
- `familyId` groups the original refresh credential and all credentials created from
  it through rotation.
- `refreshSelector` is a unique, non-secret lookup portion of the refresh token.
- `refreshTokenHash` stores only a verification hash of the secret portion.
- `expiresAt` enforces the 30-day inactivity window for this credential.
- `absoluteExpiresAt` carries the family's fixed 90-day maximum through every
  rotation.
- `lastUsedAt`, `revokedAt`, and `revokeReason` support rotation, logout, replay
  detection, and security diagnosis.
- `userAgent` and `ipAddress` retain limited session context. PostgreSQL validates the
  IP value with its native `inet` type.

The raw refresh token must exist only in the client and briefly in application memory.
If the database is exposed, its hash alone must not be usable as a refresh token.

The absolute-expiry column is an implementation refinement to the original model. If
only the newest rotated row's creation time were available, each rotation could
accidentally restart the 90-day limit.

### 1.4 Single-use token tables

`email_verification_tokens` and `password_reset_tokens` share the same basic shape:

- The token belongs to a user.
- Only a hash is stored.
- `expiresAt` limits how long it is valid.
- `consumedAt` proves whether it has already been used.
- `createdAt` supports audit and cleanup jobs.

They are separate tables because verification and password reset have different
lifetimes and business rules. Keeping them separate also prevents a token issued for
one purpose from being treated as a token for another purpose.

### 1.5 Foreign keys and cascading deletion

Every session or single-use token has a PostgreSQL foreign key to `users`. An orphaned
authentication record cannot exist for an unknown user.

The relations use `ON DELETE CASCADE`. Deleting a user therefore deletes that user's
sessions, verification tokens, and reset tokens in the same database operation. This
is a database integrity rule, not a controller convention.

### 1.6 Indexes

Unique indexes protect email addresses, refresh selectors, and token hashes. Additional
indexes support expected queries:

- Sessions by user for logout-all.
- Sessions by family for refresh-token replay revocation.
- Sessions by user and revocation time for active-session lookup.
- Verification and reset tokens by user for replacement and cleanup.

Indexes make reads faster but consume storage and add work to writes. These indexes
exist because each corresponds to an approved authentication operation.

### 1.7 Migration

The F0 baseline migration established migration history. The F1 migration is the next
immutable database change. It:

1. Enables `citext`.
2. Creates the account-status enum.
3. Creates all four tables.
4. Creates uniqueness and query indexes.
5. Adds foreign-key and cascading-delete constraints.

The migration was deployed to both local databases:

- `roster_reminder` for development.
- `roster_reminder_test` for integration tests.

Committed migrations should not be edited after they have been shared or deployed.
A later correction should normally be expressed as a new migration so every
environment can move through the same history.

### 1.8 Verification completed

The following checks pass for this slice:

- Prisma schema validation and client generation.
- ESLint and NestJS compilation.
- All existing unit tests.
- A real PostgreSQL test proving differently-cased duplicate emails are rejected.
- A real PostgreSQL test proving user deletion removes all related authentication
  records.

## 2. Slice 2: user registration

Registration exposes:

```text
POST /api/v1/auth/register
```

The request body is:

```json
{
  "email": "employee@example.com",
  "password": "a password containing at least 15 characters",
  "displayName": "Example Employee",
  "defaultTimezone": "Europe/Dublin"
}
```

A valid request returns HTTP `202 Accepted` with a neutral message telling the client
to check for a verification link. A duplicate email receives the same public response.
This avoids a registration endpoint that can easily be used to discover which people
already have accounts.

### 2.1 DTO validation and normalisation

`RegisterDto` is the API boundary. Nest's global validation pipe removes no declared
fields, rejects unknown fields, and rejects the complete request when validation
fails.

The DTO:

- Trims and lowercases email addresses before validating them.
- Accepts passwords from 15 through 128 characters.
- Does not trim or otherwise transform passwords.
- Trims display names and accepts 1 through 100 characters.
- Requires a valid IANA time zone, such as `Europe/Dublin` or `Asia/Kolkata`.

Lowercasing helps produce consistent stored and displayed values, while PostgreSQL's
case-insensitive unique constraint remains the final concurrency-safe guarantee.

The full common/breached-password check remains part of the later security-hardening
slice. It will be implemented without transmitting the candidate password to an
external service.

### 2.2 Password hashing

`AuthService` depends on the `PasswordHasher` interface rather than directly on an
Argon2 library. `Argon2PasswordHasher` is the production adapter.

The initial Argon2id configuration is:

```text
memory cost    19,456 KiB
time cost      2 iterations
parallelism    1 lane
```

These settings come from validated environment configuration so they can be
benchmarked and deliberately adjusted for a production runtime. The minimum accepted
memory configuration is 8,192 KiB, preventing an accidental extremely weak setting.

`argon2` includes a native component. pnpm's dependency-build policy explicitly allows
that package's install script in `pnpm-workspace.yaml`. This makes a fresh frozen-lockfile
installation behave consistently in local development and CI.

### 2.3 Verification-token creation

Registration creates 32 cryptographically random bytes and encodes them with Base64URL.
That raw token is intended for the verification link that the email slice will send.

Only its SHA-256 hash is passed to persistence. The raw token is not stored in the
database or logged. When verification is implemented, the submitted token will be
hashed and compared with this stored representation.

The expiry is calculated from the validated 24-hour configuration. The email adapter
receives the raw value only after a new account has been successfully created.

### 2.4 Module and repository boundaries

The responsibilities are separated as follows:

```text
AuthController
  validates the HTTP request and returns HTTP 202
        |
AuthService
  hashes the password and creates the verification credential
        |
UsersRepository interface
  describes the persistence operation
        |
PrismaUsersRepository
  creates the user and token in a PostgreSQL transaction
```

`AuthController` does not access Prisma. `AuthService` does not know SQL table names.
`UsersModule` owns account persistence and exports only its repository interface to
`AuthModule`. This boundary will remain useful when profile operations are introduced.

### 2.5 Transaction and duplicate handling

The user row and verification-token row are created in one Prisma transaction. Either
both commits succeed or neither is retained. A user cannot be left permanently
unverifiable because token insertion failed halfway through registration.

PostgreSQL reports a duplicate case-insensitive email as Prisma error `P2002`. The
repository confirms that the conflict belongs to the email before returning the
internal `email-exists` outcome. Other uniqueness failures are rethrown rather than
being incorrectly hidden as duplicate accounts.

The service performs password hashing before the duplicate result is known. This is
intentional: new and duplicate registrations both perform the dominant expensive
operation, reducing a simple response-timing difference between them.

### 2.6 Registration verification completed

Tests now cover:

- Password-hashing delegation without altering the password.
- A genuine, verifiable Argon2id hash.
- Cryptographically generated verification tokens and their hashes.
- Neutral duplicate-registration responses.
- HTTP input normalisation and invalid-input rejection.
- Transactional user and token creation against PostgreSQL.
- Case-insensitive duplicate handling without extra verification tokens.

Registration now sends the verification message through the configured email adapter.

## 3. Login and access-token authentication

`POST /api/v1/auth/login` accepts a normalised email address and password. The service
always performs an Argon2 verification, including when the email does not exist. An
unknown user is checked against a fixed dummy Argon2id hash so the most expensive part
of missing-user and wrong-password requests behaves similarly.

Login returns the same `401 Unauthorized` message for:

- An unknown email.
- An incorrect password.
- An unverified account.
- A disabled account.

A successful login creates a refresh-session row and returns:

```json
{
  "accessToken": "signed JWT",
  "refreshToken": "opaque selector.secret credential",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

### 3.1 JWT claims and validation

The access token is a signed JWT with a 15-minute lifetime. It contains only:

- `sub`: the user UUID.
- `sessionId`: the refresh-session UUID that created it.
- `type`: always `access`.
- Standard issuer, audience, issued-at, and expiry claims.

Profile data is excluded because it can change while a JWT remains valid. The signing
secret must contain at least 32 characters and is mandatory in production.

`AccessTokenGuard` is installed globally. Routes are protected unless their controller
or handler explicitly uses `@Public()`. The guard requires an exact Bearer token,
validates signature, issuer, audience, expiry, and token type, and attaches a typed
`AuthPrincipal` to the request.

Health and credential-entry endpoints are explicitly public. Logout, logout-all, and
`GET /auth/me` are protected.

### 3.2 Current user

`GET /api/v1/auth/me` uses the typed principal to load the current active user. It
returns the UUID, email, display name, time zone, and verification timestamp. Password
hashes and internal token/session fields are never selected for this response.

## 4. Refresh sessions and revocation

Refresh tokens are high-entropy opaque values, not JWTs. Their format is:

```text
non-secret-selector.secret
```

The selector performs an indexed database lookup. Only a SHA-256 hash of the random
secret is stored. Because the secret has 256 bits of randomness, a fast cryptographic
hash is appropriate; user-chosen passwords still require slow Argon2id hashing.

### 4.1 Rotation

`POST /api/v1/auth/refresh` performs one PostgreSQL transaction:

1. Parse the selector and secret.
2. Load the current session by selector.
3. Compare secret hashes with a timing-safe comparison.
4. Reject revoked, inactive-expired, or absolute-expired sessions.
5. Revoke the current credential with reason `rotated`.
6. Create a replacement credential in the same family.
7. Return a new access/refresh pair.

Every replacement has a new selector, secret, session UUID, and access JWT. Its
30-day inactivity expiry is capped by the original family's fixed 90-day absolute
expiry.

### 4.2 Replay detection

If a correctly signed old refresh credential is submitted again, its row proves it was
already revoked. The repository marks every still-active session in that family as
revoked with reason `refresh-replay`. The user must then log in again.

Submitting a random token with an unknown selector or wrong secret does not revoke a
real session family.

### 4.3 Logout

- `POST /auth/logout` revokes the supplied current refresh credential belonging to the
  authenticated user.
- `POST /auth/logout-all` revokes every active refresh session for that user.

Already-issued access JWTs can live until their short expiry. This matches the approved
F1 policy and avoids a database lookup on every normal API request.

## 5. Email verification and delivery

The email module exposes an application-owned `EmailSender` interface with three
operations: verification, password reset, and password-changed notification.

Adapters are selected by validated configuration:

- `memory` performs no network call and is used by automated tests.
- `mailpit` sends SMTP to local Mailpit on port 1025.
- `resend` calls the Resend HTTPS API and is required by production validation.

The templates escape the user-controlled display name and safely URL-encode the raw
token. Delivery errors are logged without recipient addresses or tokens and do not
roll back an already-created account or completed password change. Users can recover
through resend or forgot-password.

### 5.1 Verify and resend

`POST /auth/verify-email` hashes the submitted token and consumes an unexpired token in
the same transaction that timestamps the user as verified. A second use, an expired
token, or an unknown token returns a generic invalid/expired response.

`POST /auth/resend-verification` always returns a neutral response. For an active,
unverified account it deletes the previous outstanding token, creates a new 24-hour
token, and sends a replacement message. Unknown, verified, and disabled accounts do
not reveal their state.

## 6. Password reset and password safety

`POST /auth/forgot-password` always returns the same `202 Accepted` response. For an
eligible account it replaces outstanding reset tokens, stores only the new token hash,
and sends a 30-minute reset link.

`POST /auth/reset-password` validates the new password, consumes the token, updates the
Argon2id password hash, and revokes all active refresh sessions in one transaction.
The token is single-use. A password-changed notification is sent after success.

Passwords are screened before registration and reset:

- Local development and tests use a small deterministic common-password set and make
  no network calls.
- Production requires the HIBP driver. It computes SHA-1 locally and sends only the
  first five hash characters to the Pwned Passwords range endpoint with response
  padding enabled. The complete hash and password never leave the API.
- If production screening is unavailable, password creation fails closed with HTTP
  503 rather than accepting an unchecked password.

## 7. Abuse protection and security logging

Nest's throttling guard applies a general 100-request-per-minute limit. Credential
entry endpoints have a stricter five-request-per-minute IP limit. Repeated requests
receive HTTP 429.

The service records rejected authentication and refresh-replay security events without
including submitted email addresses, passwords, or tokens. The existing Pino redaction
also removes authorization headers, cookies, passwords, raw refresh tokens, and opaque
token fields from structured request logs.

Neutral registration, resend, and forgot-password responses reduce direct account
enumeration. Database uniqueness remains the final protection against concurrent
duplicate registration.

## 8. Implemented API

```text
POST /api/v1/auth/register             public, throttled
POST /api/v1/auth/verify-email         public, throttled
POST /api/v1/auth/resend-verification  public, throttled
POST /api/v1/auth/login                public, throttled
POST /api/v1/auth/refresh              public, throttled
POST /api/v1/auth/logout               access token required
POST /api/v1/auth/logout-all           access token required
POST /api/v1/auth/forgot-password      public, throttled
POST /api/v1/auth/reset-password       public, throttled
GET  /api/v1/auth/me                   access token required
```

## 9. Verification completed

The automated tests cover:

- DTO validation, unknown-field rejection, and normalisation.
- Argon2id hashing and verification.
- Password compromise policy and fail-closed behaviour.
- Database-enforced email uniqueness and foreign-key cascading.
- Transactional user/token creation and rollback.
- Registration, delivery capture, verification, and resend replacement.
- Verified/unverified login and generic failures.
- JWT use, missing/malformed/wrong-type/expired JWT rejection, and `/auth/me`.
- Refresh rotation, old-token replay, family revocation, and expiry rules.
- Current logout and logout-all.
- Single-use password reset and session revocation.
- Neutral forgot-password responses and endpoint rate limiting.

## 10. Client transport note

The API currently returns refresh tokens in the JSON session response because the Expo
mobile client needs to place them in platform secure storage. The future web-client
integration should adapt this transport to an `HttpOnly`, `Secure`, `SameSite` cookie
and add CSRF protection where required. Browser code must not persist the returned
refresh token in `localStorage`.

This transport integration belongs with the clients and deployment topology; the F1
backend token lifecycle, persistence, verification, rotation, and revocation behaviour
is complete.



///////???///////////

The F1 backend functional scope is fully implemented and meets its documented acceptance criteria.
Confirmed working:
Registration and transactional user creation
Argon2id hashing and compromised-password screening
Email verification and resend
Verified-user login
Access JWT validation and protected routes
/auth/me
Refresh rotation, expiry, replay detection, and family revocation
Logout and logout-all
Forgot/reset password and session revocation
Rate limiting and secret-safe logging
Mailpit, test-memory, and Resend email adapters
23 unit, 15 E2E, and 6 PostgreSQL integration tests passing

However, these production/client integration items remain:
Web refresh-token delivery through secure HttpOnly cookies and CSRF protection
Real Resend account/domain configuration, including SPF, DKIM, and DMARC
Resend delivery/bounce/complaint webhook processing
A durable email outbox/queue; email is currently attempted after the database transaction, and delivery failure is logged
Redis-backed distributed throttling when running multiple API instances
Production benchmarking of Argon2 parameters
JWT signing-key rotation procedures
Manual security/load testing and deployment configuration

Therefore:
F1 backend feature behaviour: complete
Automated implementation and tests: complete
Web/mobile client integration: not started
Production operations and hardening: still pending, mostly belonging to later client and production-readiness features