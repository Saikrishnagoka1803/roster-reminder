# Roster Reminder — Product and Technical Design

Status: Draft
Last updated: 2026-07-11

## 1. Purpose

Roster Reminder helps an individual record work shifts and receive a mobile push
notification before each shift. The first release is intended for real use by a
small group, but users register and manage their schedules independently. Company,
team, manager, and employee administration are later-stage capabilities.

This is a living document. Each feature should be refined here before it is built,
and important implementation decisions should be added to the decision log.

## 2. Confirmed product decisions

- Users initially enter shifts manually.
- A Next.js web app is used to manage shifts and account settings.
- An Expo React Native app supports iOS and Android and receives push notifications.
- Push is the only notification channel in the MVP.
- Reminder timing is an account-level preference, not a per-shift setting.
- One-time, overnight, and basic recurring shifts are supported.
- Custom rotating roster patterns are outside the MVP.
- The application must work across IANA time zones and daylight-saving changes.
- Organisation membership and administrator-managed schedules are future features.

## 3. MVP boundary

### Included

1. Account registration, verification, login, token refresh, logout, and password reset.
2. User profile with name and default time zone.
3. Account-level notification settings.
4. Manual shift creation, viewing, editing, and deletion.
5. Overnight shifts.
6. Basic recurring shifts.
7. Web calendar and upcoming-shifts views.
8. iOS and Android device registration.
9. Durable scheduling and delivery of push reminders.
10. Security, automated tests, deployment, logging, and recovery procedures needed
    for a small production release.

### Excluded

- Organisations, teams, managers, invitations, and roles.
- Manager-created employee shifts.
- Google Calendar and Outlook import.
- Email, SMS, and browser notifications.
- Custom rotating patterns such as two days, two nights, and four days off.
- Shift swaps, availability, payroll, attendance, and workforce optimisation.

## 4. Quality requirements

### Security and privacy

- A user can access only their own profile, shifts, settings, devices, and reminders.
- Passwords are never logged or stored in plain text.
- Refresh credentials are revocable and stored only as hashes in the database.
- Secrets are supplied through the runtime environment and never committed.
- Authentication and password-reset endpoints are rate limited.
- Logs exclude passwords, tokens, reset codes, and complete push tokens.

### Reliability

- A deployment or process restart must not permanently lose scheduled reminders.
- Notification delivery is idempotent: retrying the same job must not intentionally
  send the reminder twice.
- Failed deliveries use bounded retries and record the final failure reason.
- Editing/deleting a shift or changing reminder preferences reconciles pending jobs.

### Time

- Actual instants are stored in UTC.
- The IANA time zone used to interpret a shift is stored with the shift.
- Recurrences are calculated in the shift's IANA time zone before conversion to UTC.
- Numeric UTC offsets are not treated as time zones.

### API

- REST endpoints use JSON and are versioned under `/api/v1`.
- Input is validated at the API boundary.
- Errors use one consistent, documented response shape.
- List endpoints are paginated and have bounded page sizes.

## 5. Architecture

### 5.1 Architectural style

Use a modular monolith with pragmatic clean/hexagonal boundaries. The API and
notification worker may run as separate processes, but initially share the same
codebase and business modules.

```text
Next.js web ─────┐
                 ├──> NestJS REST API ──> PostgreSQL
Expo mobile ─────┘             │
                               └──> Redis/BullMQ ──> NestJS worker
                                                        │
                                                        └──> Expo Push Service
```

Synchronous operations, such as saving a shift, go through the REST API.
Asynchronous side effects, such as sending a reminder, go through durable jobs.

### 5.2 Technology choices

| Area | Choice |
| --- | --- |
| Language | TypeScript |
| Web | Next.js |
| Mobile | Expo React Native |
| API | NestJS |
| Database | PostgreSQL |
| ORM and migrations | Prisma |
| Queue | BullMQ backed by Redis |
| Push provider | Expo Push Service |
| Shared validation | Zod where client/server schemas are shared |
| Backend request validation | NestJS DTOs and `class-validator` |
| Backend unit/integration tests | Jest and Supertest |
| Web end-to-end tests | Playwright |

### 5.3 Intended repository structure

```text
apps/
  backend/                 NestJS API and worker entry points
  web/                     Next.js application
  mobile/                  Expo application
packages/
  shared-types/            Stable client-facing types only
docs/
  design.md                This document
docker/                    Local PostgreSQL and Redis configuration
```

Backend modules should be organised by business capability, not by one global
controllers/services/repositories directory:

```text
src/
  app.module.ts
  main.ts
  auth/
  users/
  shifts/
  notification-preferences/
  devices/
  reminders/
  common/
  database/
```

For a complex module, dependencies point inward:

```text
HTTP controller -> application use case -> domain rule
                            |
                            v
                    repository/provider port
                            ^
                            |
                  Prisma/Expo/BullMQ adapter
```

Simple CRUD does not require an interface for every class. Ports are introduced
where they protect business rules from infrastructure or make important behaviour
testable.

## 6. Feature roadmap

### F0 — Project foundation

Goal: establish a repeatable local development environment and application shell.

Implementation status: completed and verified locally on 2026-07-11. The GitHub
Actions workflow is configured; its first hosted run requires pushing the repository.

Scope:

- Root workspace and consistent scripts.
- NestJS root `AppModule`, configuration validation, API prefix, global validation,
  CORS policy, error shape, health endpoint, and graceful shutdown.
- PostgreSQL and Redis local services.
- Prisma setup and migration workflow.
- Environment example files without secrets.
- CI checks for formatting, linting, compilation, and tests.

Acceptance criteria:

- A new developer can start dependencies and the API from documented commands.
- `GET /api/v1/health` reports application health.
- Invalid configuration prevents startup with a useful error.
- Lint, unit tests, and build run successfully.

Dependencies: none.

### F1 — Authentication and sessions

Goal: securely identify a user from web and mobile clients.

Detailed design: see section 7.

Implementation status: complete and verified locally; see
`docs/f1-authentication-guide.md`.

Dependencies: F0.

### F2 — User profile and time zone

Goal: let an authenticated user manage their basic profile and default time zone.

Scope:

- View own profile.
- Update display name.
- Select and validate an IANA time-zone identifier.
- Use the device/browser time zone as a registration suggestion, not unquestioned
  source of truth.

Acceptance criteria:

- An authenticated user can read and update only their own profile.
- Invalid time-zone identifiers are rejected.
- Changing the default does not silently reinterpret already stored shifts.

Dependencies: F1.

### F3 — Notification preferences

Goal: configure one account-level reminder policy.

Scope:

- Enable or disable shift reminders.
- Select one supported lead time in minutes.
- Initial supported values: 30, 60, 120, 720, and 1440 minutes.
- Reconcile pending reminders when the preference changes.

Acceptance criteria:

- Preferences belong to exactly one user.
- A preference change updates future pending reminders.
- Sent reminders are never rewritten.
- Newly calculated reminder times in the past are skipped.

Dependencies: F1; reminder reconciliation becomes active with F8.

### F4 — One-time shifts API

Goal: provide secure shift CRUD for one-time and overnight shifts.

Scope:

- Create, retrieve, list, edit, and delete a shift.
- Store title, optional notes, local start/end input, IANA time zone, and calculated
  UTC instants.
- Query calendar ranges and upcoming shifts.
- Enforce ownership on every operation.

Acceptance criteria:

- End is later than start; crossing midnight is valid.
- Daylight-saving gaps/ambiguities receive defined validation behaviour.
- Users cannot infer or access another user's shifts.
- Editing/deleting a shift emits the information needed to reconcile reminders.

Dependencies: F1 and F2.

### F5 — Web scheduling experience

Goal: manage shifts through the Next.js web application.

Scope:

- Registration/login/reset screens.
- Calendar month/week views and upcoming list.
- Create/edit/delete shift form.
- Profile and notification settings.
- Accessible loading, empty, validation, and error states.

Acceptance criteria:

- Core flows are usable with keyboard and common screen sizes.
- Session expiry is handled without losing submitted form input where practical.
- Calendar queries request bounded date ranges.

Dependencies: F1–F4.

### F6 — Mobile application shell

Goal: provide authenticated iOS and Android access.

Scope:

- Authentication and secure token storage.
- Upcoming shift list and shift details.
- Profile and notification settings.
- Deep-link routing foundation for notification taps.

Acceptance criteria:

- Sessions survive a normal app restart.
- Signing out removes local credentials.
- Expired access tokens refresh without exposing refresh tokens to application logs.

Dependencies: F1–F4.

### F7 — Device and push permission registration

Goal: associate push-capable installations with a user.

Scope:

- Explain and request OS notification permission.
- Obtain and submit Expo and native device tokens where available.
- Support multiple devices per user.
- Refresh, disable, and revoke device registrations.

Acceptance criteria:

- Denied permission does not block other application functionality.
- The same installation is not registered repeatedly.
- Logout disables or detaches the appropriate installation.
- Invalid/unregistered provider tokens are disabled after delivery feedback.

Dependencies: F1 and F6.

### F8 — Reminder scheduling and push delivery

Goal: reliably send one reminder according to account settings.

Scope:

- Persist reminder state in PostgreSQL.
- Schedule work through BullMQ.
- Process jobs in a NestJS worker.
- Send through Expo Push Service.
- Retry transient errors with bounded exponential backoff.
- Record sent, skipped, cancelled, and permanently failed outcomes.
- Reconciliation job repairs differences between PostgreSQL and Redis.

Acceptance criteria:

- Creating/editing/deleting a shift produces the correct pending reminder state.
- Duplicate processing does not intentionally duplicate a notification.
- A restart does not lose PostgreSQL reminder intent.
- Delivery receipts update device/reminder status appropriately.

Dependencies: F3, F4, and F7.

### F9 — Basic recurring shifts

Goal: support daily, weekly, and selected-weekday schedules without custom rotations.

Scope:

- Store a recurrence series separately from concrete occurrences/reminders.
- Support an end date or occurrence limit.
- Generate occurrences in the series time zone.
- Edit/delete an entire series; single-occurrence exceptions may be a follow-up slice.

Acceptance criteria:

- Local start time stays stable across daylight-saving changes when that is the
  user's recurrence intent.
- Occurrence generation is bounded and idempotent.
- Notifications are scheduled only for materialised future occurrences.

Dependencies: F4 and F8.

### F10 — Production readiness and deployment

Goal: operate the MVP safely for real users.

Scope:

- Production database, Redis, API, worker, web, and mobile builds.
- HTTPS, environment secrets, migrations, backups, and restoration test.
- Structured logs, error reporting, queue monitoring, and basic alerts.
- Rate limits and security headers.
- Privacy policy, account deletion, and data retention behaviour.

Acceptance criteria:

- Deployment and rollback are documented.
- Database restoration is tested.
- API and worker health are observable.
- A user can request deletion of their account and owned data.

Dependencies: F1–F9 as applicable.

## 7. Detailed design — F1 Authentication and sessions

### 7.1 Authentication ownership

NestJS owns authentication for the initial implementation. It stores password hashes,
issues short-lived access tokens, and manages revocable refresh sessions. This replaces
the earlier option of delegating identity to Supabase Auth. PostgreSQL may still be
hosted by any suitable provider; the application does not depend on Supabase Auth.

Why:

- It keeps authentication behaviour explicit and teachable in the NestJS module.
- Web and mobile use the same API and session rules.
- Refresh sessions, device association, and later organisation policies stay under
  application control.

Cost:

- We own password reset, email verification, abuse protection, key rotation, and
  security maintenance. These are production features, not optional polish.

### 7.2 Email delivery strategy

- Automated tests use an in-memory fake `EmailSender` and make no network calls.
- Local development uses Mailpit over SMTP and its browser inbox.
- Production uses the Resend API behind an `EmailSender` adapter.
- Authentication depends on the application-owned `EmailSender` port, not directly
  on Mailpit, SMTP, or the Resend SDK.
- Production sending uses a domain we control with SPF, DKIM, and DMARC configured.
- Provider API keys and webhook secrets come from validated runtime configuration.
- Provider message identifiers are retained for operational diagnosis, but raw
  verification and reset tokens are never logged.
- Delivery, bounce, and complaint webhooks are authenticated before processing.

Authentication emails initially include email verification, password reset, and
password-changed confirmation. They are transactional messages and remain separate
from any future marketing communication.

### 7.3 Authentication flows

#### Registration

1. Client submits email, password, display name, and suggested IANA time zone.
2. API validates and normalises the input.
3. API creates the user and password hash in one transaction.
4. API creates a single-use email-verification token and sends an email asynchronously.
5. API returns a neutral success response that does not expose sensitive fields.
6. Login remains blocked until email verification in production.

For early local development, email delivery may use a local mail catcher. Verification
must not be removed from the domain model merely to simplify development.

#### Email verification

1. Client submits the opaque verification token.
2. API hashes the submitted token and finds an unconsumed, unexpired record.
3. API marks the user verified and consumes the token transactionally.
4. Reusing the token fails safely.

Verification tokens are valid for 24 hours. Creating a replacement invalidates any
previous outstanding verification token for that user. Resend requests are rate
limited and return a neutral response that does not disclose account existence.

#### Login

1. Client submits email and password.
2. API performs a constant-behaviour credential check.
3. On success, API creates a refresh session and returns an access/refresh pair.
4. The response never includes the password hash.

Errors should not reveal whether a particular email address exists.

#### Access-token use

- Clients send `Authorization: Bearer <access-token>`.
- A global NestJS JWT guard verifies signature, issuer, audience, expiry, and required
  claims.
- Public endpoints opt out explicitly through a `@Public()` decorator.
- Controllers obtain a typed authenticated principal rather than decoding tokens.

#### Refresh-token rotation

1. Client submits its refresh token.
2. API identifies the session using a non-secret selector and verifies the secret
  against the stored hash.
3. API revokes the old refresh credential and creates a replacement atomically.
4. API returns a new access/refresh pair.
5. Reuse of a rotated token revokes the affected session family and requires login.

#### Logout

- Logout revokes the current refresh session.
- Logout-all revokes all refresh sessions for the user.
- Access tokens remain valid only until their short expiry; protected high-risk
  operations can additionally check session state if later required.

#### Forgot/reset password

1. Forgot-password always returns the same response regardless of account existence.
2. If eligible, API creates a hashed, single-use, expiring reset token.
3. Reset verifies and consumes the token, updates the password hash, and revokes all
   existing refresh sessions in one transaction.

Password-reset tokens are valid for 30 minutes and are single-use.

### 7.4 Token and session policy

- Access token: signed JWT with a 15-minute lifetime.
- Refresh token: opaque random credential with a 30-day inactivity lifetime.
- A refresh session family has a 90-day absolute lifetime, after which the user must
  authenticate with their password again.
- Refresh tokens are rotated on every successful use.
- JWT signing keys come from validated environment configuration.
- JWT claims include `sub`, `sessionId`, `type`, `iss`, `aud`, `iat`, and `exp`.
- Do not place profile or authorization data that can become stale into the JWT unless
  a clear invalidation strategy exists.

Web transport decision:

- Prefer refresh tokens in `HttpOnly`, `Secure`, `SameSite` cookies.
- Keep access tokens in memory rather than browser persistent storage.
- Add CSRF protection to cookie-authenticated state-changing endpoints where the
  chosen cookie policy and deployment topology require it.

Mobile transport decision:

- Store the refresh token using the platform secure-storage facility.
- Keep the access token in application memory where practical.

### 7.5 Password policy

- Minimum 15 characters and maximum 128 characters.
- Permit spaces and Unicode; do not silently trim or otherwise transform a password.
- Do not require arbitrary mixtures of uppercase, lowercase, numbers, and symbols.
- Reject known-common and breached passwords without sending the candidate password
  to an external service.
- Allow pasting and password managers, and do not require routine password expiry.
- Hash passwords using Argon2id with parameters benchmarked for the deployment
  environment.
- Enforce request-body size limits and rate limits on credential endpoints.

### 7.6 Data model

```text
users
  id                    uuid primary key
  email                 case-insensitive unique value
  password_hash         text
  display_name          text
  default_timezone      text
  email_verified_at     timestamptz nullable
  status                active | disabled
  created_at            timestamptz
  updated_at            timestamptz

auth_sessions
  id                    uuid primary key
  user_id               uuid foreign key -> users
  family_id             uuid
  refresh_selector      unique non-secret selector
  refresh_token_hash    text
  user_agent            text nullable
  ip_address             network value nullable
  expires_at            timestamptz
  absolute_expires_at   timestamptz
  last_used_at          timestamptz nullable
  revoked_at            timestamptz nullable
  revoke_reason         text nullable
  created_at            timestamptz

email_verification_tokens
  id                    uuid primary key
  user_id               uuid foreign key -> users
  token_hash            text unique
  expires_at            timestamptz
  consumed_at           timestamptz nullable
  created_at            timestamptz

password_reset_tokens
  id                    uuid primary key
  user_id               uuid foreign key -> users
  token_hash            text unique
  expires_at            timestamptz
  consumed_at           timestamptz nullable
  created_at            timestamptz
```

Email uniqueness must use a database-enforced canonical/case-insensitive strategy,
not only an application-level pre-check.

### 7.7 API contract

```text
POST /api/v1/auth/register
POST /api/v1/auth/verify-email
POST /api/v1/auth/resend-verification
POST /api/v1/auth/login
POST /api/v1/auth/refresh
POST /api/v1/auth/logout
POST /api/v1/auth/logout-all
POST /api/v1/auth/forgot-password
POST /api/v1/auth/reset-password
GET  /api/v1/auth/me
```

The exact DTO and response schemas will be specified immediately before implementation.
Responses use appropriate HTTP status codes and the common error envelope.

### 7.8 NestJS module boundaries

```text
AuthModule
  AuthController
  AuthService / application use cases
  PasswordHasher port -> Argon2 adapter
  TokenSigner port -> JWT adapter
  SessionRepository port -> Prisma adapter

UsersModule
  User entity/profile rules
  UserRepository port -> Prisma adapter

EmailModule
  EmailSender port -> development/production adapter
```

`AuthModule` may call the public interface of `UsersModule`; it must not query another
module's Prisma tables from controllers. Token and password utilities remain internal
to authentication.

### 7.9 Error and abuse behaviour

- Duplicate registration and forgot-password responses should avoid unnecessary
  account enumeration.
- Login returns one generic invalid-credentials response.
- Rate limits apply by IP and, where safe, normalised account identifier.
- Repeated failures are logged as security events without logging submitted secrets.
- Locked/disabled accounts receive a generic authentication failure externally.
- Database uniqueness violations are mapped to stable API errors rather than leaked.

### 7.10 Testing strategy

Unit tests:

- Registration validation and password hashing delegation.
- Login success/failure without leaking account existence.
- JWT claim creation and verification.
- Refresh rotation, replay detection, expiry, and revocation.
- Password reset consumes tokens and revokes sessions.

Integration tests with PostgreSQL:

- Email uniqueness under concurrent registration.
- Transactional token rotation.
- Single-use verification/reset tokens.
- Session and user foreign-key behaviour.

End-to-end tests:

- Register -> verify -> login -> access `/auth/me` -> refresh -> logout.
- Invalid, expired, malformed, and revoked credentials.
- Authorization header parsing and protected/public endpoint behaviour.
- Rate-limit behaviour at a small test threshold.

### 7.11 Authentication acceptance criteria

- A new user can register and verify their email.
- A verified user can log in and receive a usable session.
- An unverified, disabled, or invalid user cannot log in.
- Protected endpoints reject missing, invalid, wrong-type, or expired access tokens.
- Refresh rotates credentials and rejects replay.
- Current-session and all-session logout work as specified.
- Password reset is single-use and revokes existing sessions.
- Neither API responses nor logs expose hashes, raw tokens, or account existence through
  forgot-password behaviour.
- Unit, integration, and end-to-end authentication tests pass.

### 7.12 Authentication implementation slices

Implement F1 in small reviewable slices:

1. Database and configuration foundation required by authentication.
2. Users model, registration DTO, password hashing, and registration transaction.
3. Login, access JWT, authentication guard, `@Public()`, and `/auth/me`.
4. Refresh-session persistence, rotation, logout, and logout-all.
5. Email verification and resend flow.
6. Forgot/reset-password flow.
7. Rate limiting, security logging, and complete end-to-end coverage.

## 8. Future organisation evolution

Do not add nullable `organisation_id` columns throughout the MVP. When organisation
support is designed, introduce explicit organisation and membership concepts:

```text
organisations
memberships (organisation_id, user_id, role, status)
teams
shift_assignments
```

Existing personal shifts can remain owned by a user or be migrated through an explicit
workflow. Avoiding premature tenancy rules keeps the MVP secure and understandable.

## 9. Decision log

| ID | Decision | Status |
| --- | --- | --- |
| ADR-001 | Use a NestJS modular monolith, not microservices, for the MVP. | Accepted |
| ADR-002 | Use REST under `/api/v1` for web and mobile clients. | Accepted |
| ADR-003 | Store instants in UTC and retain IANA time-zone context. | Accepted |
| ADR-004 | Use PostgreSQL as source of truth and BullMQ/Redis for execution. | Accepted |
| ADR-005 | Reminder timing is one account-level preference in the MVP. | Accepted |
| ADR-006 | NestJS owns user credentials and sessions instead of Supabase Auth. | Accepted |
| ADR-007 | Use Prisma for PostgreSQL access and migrations. | Accepted |
| ADR-008 | Use Argon2id for password hashing and rotating opaque refresh tokens. | Accepted |
| ADR-009 | Use a fake email adapter in tests, Mailpit locally, and Resend in production. | Accepted |
| ADR-010 | Require email verification before the first production login. | Accepted |
| ADR-011 | Access tokens expire after 15 minutes. | Accepted |
| ADR-012 | Refresh sessions have a 30-day inactivity and 90-day absolute lifetime. | Accepted |
| ADR-013 | Accept passwords from 15 through 128 characters without composition rules. | Accepted |
| ADR-014 | Email-verification tokens are single-use and expire after 24 hours. | Accepted |
| ADR-015 | Password-reset tokens are single-use and expire after 30 minutes. | Accepted |

## 10. Approved F1 implementation baseline

The authentication design decisions required to begin implementation are resolved:

1. NestJS owns authentication and sessions.
2. Prisma manages PostgreSQL access and migrations.
3. Tests use a fake email sender, local development uses Mailpit, and production uses
   Resend behind an adapter.
4. Production login requires a verified email address.
5. Access tokens last 15 minutes; refresh sessions use 30-day inactivity and 90-day
   absolute limits.
6. Passwords contain 15 through 128 characters and are hashed with Argon2id.


//////////

Locked requirement: Each user configures two reusable profile-level timing presets: a default day shift and a default night shift. In the monthly calendar, the user may select at most one shift per date and create it using either preset or custom start/end times. Any saved shift can later be edited with custom times or reset to either profile preset; custom shifts do not require a day/night classification. Shift dates appear maroon, non-shift dates dark green, and the backend stores exact timezone-aware start and end timestamps for every shift.