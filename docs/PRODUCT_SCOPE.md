# Product scope — first release

## Included

- Administrator, manager, dispatcher, and employee roles with server-side authorization.
- Combined employee and account administration.
- Self-service personal profile for all roles: update name and phone, view login, and change own password.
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

Verified in GitHub Actions:

- TypeScript checks and production builds.
- API integration tests for initial login, role permissions, administrator and employee self-service profiles, CSRF enforcement, rejection of role changes through profile updates, clients, objects, object documents, ticket creation, atomic employee claim, equipment receipt, employee-to-employee transfer, ticket completion, concurrent claims, concurrent status changes, and unique pending handovers.
- Playwright Chromium first-run flow: `admin/admin`, mandatory password change, ticket navigation, and staff invitation creation.
- Playwright phone-sized viewport checks at 390px and 320px: mobile navigation between Tickets, Settings, and the personal profile; profile editing and horizontal-overflow assertion.
- Docker Compose startup, API readiness, web entry point, and Caddy configuration validation.
- Database backup and restore, including a marker check proving that post-backup changes are removed.
- Clean one-command installation and daily backup timer on Ubuntu 22.04 and 24.04.
- In-place update rehearsal on both Ubuntu versions, including a non-empty pre-update database backup and post-update health checks.
- Debian 12 and 13 clean-install/update rehearsals with systemd running as PID 1, a real enabled/active backup timer, an executed backup service, pre-update backup verification, and application health checks. The application stack uses the CI runner Docker socket.

## Remaining release gate

- Run a native clean-install and update rehearsal on dedicated Debian 12/13 hosts with systemd. The current Debian checks validate Debian userspace and Docker operation, but systemd is stubbed in those container tests.
- Verify automatic HTTPS certificate issuance and renewal with a real domain whose DNS points to the target server and whose inbound ports 80/443 are reachable.
- Perform a final visual review on actual iPhone and Android devices, including long ticket descriptions, attachments, and small-screen keyboard behavior.

The application is not declared production-ready until the remaining release gates above are completed.
