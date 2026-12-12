# Product scope — first release

## Included

- Administrator, manager, dispatcher, and employee roles with server-side authorization.
- Combined employee and account administration.
- Customers (organizations and individuals), service objects, contacts, and object attachments.
- Dispatch tickets with immutable event history, comments, attachments, and notifications.
- Employee self-claim of unassigned tickets using an atomic server-side operation.
- Employee-to-employee transfer requests with explicit acceptance and at most one pending request per ticket.
- Equipment-received flag; no warehouse module.
- Responsive desktop/mobile interface, light/dark/system appearance.
- Neutral branding and configurable logo, name, and accent.
- First-run IP access and forced initial password change.
- Later domain and HTTPS configuration from the UI.
- Backup and tested restore workflow.

## Explicitly out of scope

No warehouse, finance, customer portal, payroll, or broad analytics in the first release.

## Ticket statuses

- new — blue
- accepted — purple
- in_progress — amber
- waiting_equipment — turquoise
- completed — neutral
- cancelled — red

## Release verification

Verified in GitHub Actions on the main branch:

- TypeScript checks and production builds.
- API integration tests for initial login, roles, clients, objects, ticket creation, atomic employee claim, equipment receipt, employee-to-employee transfer, ticket completion, attachments, and notifications.
- Playwright Chromium first-run flow: `admin/admin`, mandatory password change, ticket navigation, and staff invitation creation.
- Docker Compose startup, API readiness, web entry point, and Caddy configuration validation.
- Database backup and restore, including a marker check proving that post-backup changes are removed.
- Clean one-command installation and daily backup timer on Ubuntu 22.04 and 24.04.\n- In-place update rehearsal on both Ubuntu versions, including a non-empty pre-update database backup and post-update health checks.

## Remaining release gate

Before declaring production readiness, rehearse a clean install on Debian 12/13 and verify automatic HTTPS certificate issuance using a real domain with DNS and inbound ports correctly configured. Race-condition coverage should be expanded with concurrent status-change and handover tests.
