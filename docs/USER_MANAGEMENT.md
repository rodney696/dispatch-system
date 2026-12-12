# User accounts and invitations

## Account lifecycle

1. An administrator or manager creates a staff account.
2. The system proposes a username from the employee's surname and first name. A collision receives a numeric suffix. An administrator may supply a custom username.
3. The new account is inactive and cannot sign in.
4. A one-time activation token is generated. Only its SHA-256 digest is stored in PostgreSQL.
5. The invitation expires after 24 hours. An administrator or manager can issue a replacement for an account that has not yet been activated.
6. The employee opens the activation link and sets a password. The token is consumed in a database transaction.
7. The employee can then sign in.

The activation token is shown only in the creation/resend response. It must be delivered to the intended employee through a trusted channel.

## Role boundaries in this phase

- **Administrator:** can list and manage all accounts and assign all four roles.
- **Manager:** can create and manage dispatcher/employee accounts; cannot see or modify administrator/manager accounts and cannot grant those roles.
- **Dispatcher / employee:** cannot access account administration.

Mutating role-protected endpoints require a valid session and CSRF token. Sessions are revoked when an account is blocked or its role changes. The final active administrator cannot be disabled or demoted, and an administrator cannot disable their own account.

## Administrator account controls

- Reset an active user's password to a one-time temporary password; the next login requires a password change.
- Revoke all active sessions separately without changing the user's password.
- Blocking an account, changing its role, and resetting its password also revoke its active sessions.

A dedicated audit log viewer and finer-grained permissions are scheduled for later stages.
