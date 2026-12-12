# Ticket workflow

## Dispatcher
A dispatcher creates a ticket for an existing client and service object. A ticket records its source (phone, email or employee), priority, description, optional internal note and whether equipment is required. New tickets enter the shared unassigned queue; the dispatcher does not manually assign an employee.

## Employee
Employees can see free tickets and tickets assigned to them. Claiming is an atomic database update: only one employee can claim a new ticket. The employee can start work, move the ticket to waiting for equipment, add comments and submit a completion result.

## Equipment
The equipment flag is informational; this release does not introduce warehouse or stock accounting. A manager, dispatcher or administrator records that the required equipment has been received. The employee can then resume work.

## Handover
An employee can request transfer to another active employee. The recipient explicitly accepts or rejects. A partial unique index prevents more than one pending transfer request per ticket. Assignment changes only after acceptance and the original employee still owns the ticket if the request is rejected.

## Audit and notifications
Status changes, claims, comments, file uploads, creation and transfer decisions are written to ticket history. Tickets support JPEG, PNG, WebP and PDF attachments up to 1 MiB per file; file content is stored in PostgreSQL and included in database backups. Notifications are stored per user and linked to the ticket. The API exposes a recent notification list and a read action.

## Statuses
- new — created and available for claim
- accepted — claimed by an employee
- in_progress — work started
- waiting_equipment — work paused until equipment is received
- completed — completion result recorded
- cancelled — cancelled by an administrator, manager or dispatcher

## API
- `GET/POST /api/tickets`
- `GET /api/tickets/:id`
- `POST /api/tickets/:id/claim`
- `POST /api/tickets/:id/status`
- `POST /api/tickets/:id/comments`
- `POST /api/tickets/:id/equipment`
- `POST /api/tickets/:id/transfers`
- `GET /api/tickets/:id/transfers`
- `POST /api/transfers/:id/respond`
- `GET /api/notifications`
- `POST /api/notifications/:id/read`

All write operations require an authenticated session and valid CSRF token. Role checks are enforced on the API, not only in the browser.
