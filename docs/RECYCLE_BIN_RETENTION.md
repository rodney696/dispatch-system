# Recycle bin and data-retention design

This document defines the safety rules for implementing issue #29. It is a design constraint, not a claim that the recycle bin is already implemented.

## User-visible behavior

- Soft-deleting an eligible record removes it from ordinary lists and places it in the administrator/manager recycle bin.
- The bin shows record type, human-readable name, deletion time, expiry time, and the actor who deleted it.
- Restore is available until the 30-day expiry. A restore must re-check uniqueness, parent records, and role permissions; it must fail clearly rather than silently overwrite a conflicting active record.
- Permanent deletion is automatic after expiry. There is no ordinary-user "delete forever" shortcut.

## Data integrity

- Use a nullable `deleted_at` timestamp and a nullable `deleted_by` user reference on eligible root records, or a dedicated deletion ledger where an existing schema cannot safely support those columns.
- Keep audit events immutable. Purging a business record must not erase the audit event that records its creation, deletion, restoration, or purge.
- Prefer soft deletion for clients, objects, tickets, and user accounts. Do not cascade a client deletion into its objects or tickets; reject deletion while live dependants exist, or soft-delete the dependency set in a single transaction with an explicit restore order.
- Never soft-delete or purge the currently authenticated administrator, the last active administrator, or records referenced by required audit/security history.
- A restored user account must remain disabled if it was disabled before deletion; restoration must not silently grant access.

## Retention policy

- Keep operational ticket history for 12 months, measured from the relevant completion/closure timestamp. Open tickets are not eligible for age-based retention.
- Do not age-purge client or object master records merely because they have been inactive for 12 months. They remain until explicitly deleted through the recycle bin.
- Keep audit/security history according to a separate documented security-retention policy; it must not be removed by business-record purge.
- Make the 12-month operational retention period configurable by an administrator, with a safe default of 365 days and validation that prevents zero/negative values.
- The 30-day recycle-bin expiry is fixed as a safety window in the initial release; it is not shortened by the operational retention setting.

## Scheduled maintenance

- Run purge in bounded batches, in transactions, and make it idempotent so retries are safe.
- Record a summary audit event for each maintenance run (counts by entity type, success/failure); do not log secrets or personal data unnecessarily.
- Run maintenance independently of web requests. Surface last-run time and failures in health/operations diagnostics.
- Backups must include the deletion metadata and audit history. Restore rehearsals must cover active, deleted, restored, and expired/purged examples.

## Required verification

1. Role tests: employees cannot view, restore, or purge recycle-bin records; authorized roles can perform only permitted actions.
2. Lifecycle tests: delete -> hidden from normal list -> visible in bin -> restore -> visible again.
3. Expiry tests with a controllable clock: not purged before 30 days; purged at/after expiry.
4. Integrity tests: parent/child relationships, uniqueness conflicts, last administrator protection, and audit preservation.
5. Retention tests: closed tickets older than the configured period are eligible; open tickets and client/object master data are not silently removed.
6. Backup/restore test covering each lifecycle state.

## Implementation order

1. Inspect the existing schema, foreign keys, role checks, audit event model, and scheduler before choosing migration shape.
2. Add reversible schema migration and transactional domain services.
3. Add role-protected API endpoints and tests.
4. Add recycle-bin UI for authorized roles.
5. Add scheduled purge, operational diagnostics, and backup/restore coverage.
6. Update the release checklist only after all automated checks pass.

Issue: #29.
