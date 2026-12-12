# Dispatch System

Independent dispatch and field-service management application for maintenance teams working with low-voltage and building systems.

## Product principles

- Customers do not need accounts.
- Dispatchers register requests; employees claim available work themselves.
- Roles: administrator, manager, dispatcher, employee.
- Self-service profile and password settings for every role.
- First launch is IP-first: sign in with the initial `admin / admin` account and change the password immediately.
- A domain and HTTPS can be configured later from the application.
- No warehouse, finance, or unrelated optional modules in the first release.
- Neutral branding: organization name, logo, and theme are configurable.

## Technology stack

- Web: React, TypeScript, Vite
- API: Node.js 24 LTS, TypeScript, Fastify
- Database: PostgreSQL
- Deployment: Docker Compose and Caddy
- Tests: Vitest, API integration tests, Playwright end-to-end tests
- CI: GitHub Actions

The runtime baseline is Node.js 24, PostgreSQL 18, Docker Compose, and Caddy 2.

## Repository layout

    apps/api/       Fastify API
    apps/web/       React application
    database/       SQL migrations
    deploy/         Caddy and systemd service definitions
    docs/           Product scope, workflows, and operations
    e2e/            Playwright browser tests

## Development status

The first implementation includes authentication and role-based access, employee invitations, customer and object records, ticket creation and self-claim, status changes, transfers, comments, notifications, attachments, branding settings, domain configuration through Caddy, and automated database backups.

The main branch has passing TypeScript checks, frontend/API builds, API integration tests (including concurrent ticket claim, status and transfer checks, plus administrator/employee profile access and CSRF protection), Chromium first-run, phone-sized navigation/profile editing and 320px horizontal-overflow browser tests, Docker/Caddy validation, container health checks, and a real database backup/restore cycle. The one-command installer has passed clean-install and in-place update rehearsals on Ubuntu 22.04 and 24.04. Debian 12 and 13 installation and update rehearsals also pass with systemd running as PID 1 in privileged Debian containers, including the real backup timer/service and pre-update backup checks. These tests use the CI runner Docker socket and are stronger than a systemd stub, but they still do not replace a rehearsal on dedicated native Debian hosts.

The remaining release checks are a native Debian 12/13 installation/update rehearsal, real HTTPS certificate issuance and renewal using a configured public domain, and final visual review on physical iPhone and Android devices. The project is in release preparation and is not yet declared production-ready.

## Initial deployment goal

On a supported clean Ubuntu/Debian server (Ubuntu 22.04/24.04 or Debian 12/13):

```bash
curl -fsSL https://raw.githubusercontent.com/rodney696/dispatch-system/main/install.sh | sudo bash
```

1. Run the command above.
2. Open the server IP address in a browser.
3. Sign in as `admin` with the initial password `admin`.
4. Set a new password before accessing the rest of the application.
5. Configure a domain and HTTPS later in Settings.

Never expose the initial credentials on a public server longer than necessary.
