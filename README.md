# Roster Reminder

A web and mobile application for recording work shifts and receiving configurable
mobile reminders.

Documentation:

- [Product, architecture, and feature design](docs/design.md)
- [Initial technical concepts and F0 unknowns](docs/initial-unknowns.md)
- [F0 implementation walkthrough](docs/f0-implementation-guide.md)

## Backend quick start

Requires Node.js 22+, pnpm 11, and Docker Compose.

```bash
pnpm install
cp apps/backend/.env.example apps/backend/.env
pnpm services:up
pnpm db:generate
pnpm dev
```

See [apps/backend/README.md](apps/backend/README.md) for configuration, migrations,
health endpoints, verification commands, and the complete local runbook.
