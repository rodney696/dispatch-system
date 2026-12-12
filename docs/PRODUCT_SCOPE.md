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

## Release gate

A release is not complete until migrations, authentication, authorization, race conditions, installer, health checks, backup/restore, and browser workflows are tested on a clean supported server.
