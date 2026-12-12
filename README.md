# Dispatch System

Independent dispatch and field-service management application for maintenance teams working with low-voltage and building systems.

## Product principles

- Customers do not need accounts.
- Dispatchers register requests; employees claim available work themselves.
- Roles: administrator, manager, dispatcher, employee.
- First launch is IP-first: sign in with the initial `admin / admin` account and change the password immediately.
- A domain and HTTPS can be configured later from the application.
- No warehouse, finance, or unrelated optional modules in the first release.
- Neutral branding: organization name, logo, and theme are configurable.

## Planned stack

- Web: React, TypeScript, Vite
- API: Node.js 24 LTS, TypeScript, Fastify
- Database: PostgreSQL
- Deployment: Docker Compose and Caddy
- Tests: Vitest, API integration tests, Playwright end-to-end tests
- CI: GitHub Actions

Exact dependency versions and supported operating systems will be pinned and verified in CI before release.

## Repository layout

    apps/api/       Fastify API
    apps/web/       React application
    database/       SQL migrations
    deploy/         Docker, Caddy, installer
    docs/           Architecture and operations
    tests/          Integration and end-to-end tests

## Development status

The first implementation now includes authentication and role-based access, employee invitations, customer and object records, ticket creation and self-claim, status changes, transfers, comments, notifications, attachments, branding settings, domain configuration through Caddy, and automated database backups.

The application is still in release preparation, not declared production-ready. The CI pipeline currently checks TypeScript, frontend/API builds, API integration tests, installer and backup-script syntax, Docker Compose configuration, Caddy configuration, container startup, API readiness, and the web entry point. The remaining release gate is a full browser-based workflow pass and a clean-server installation/upgrade/restore rehearsal on supported operating systems. HTTPS certificate issuance must also be verified with a real DNS name pointing to the target server.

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