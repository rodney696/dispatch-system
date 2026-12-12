# Clients and service objects

## Clients
A client is either an organization or an individual. A client record stores its display name, primary phone, email and internal notes. One client may have multiple responsible contacts, each with a name, position, phone, email and notes.

## Service objects
Each service object belongs to exactly one client. It stores a display name, address, entrance, floor and an internal note. Objects can be searched by object name, address or client name.

## Object documents
Documents can be attached directly to a service object without creating an inventory of individual devices. Supported formats are PDF, JPEG, PNG and WebP, up to 1 MB per file. File contents are stored in PostgreSQL, so the existing database backup and restore process includes them. Uploading and downloading object documents is restricted to administrators, managers and dispatchers.

## Access
The administrator, manager and dispatcher can read and maintain the client and object directories. Employees do not receive unrestricted access to the full customer directory; they work with the tickets assigned to them.

## Retention
Records are not hard-deleted from the interface. Client and object archival is represented by an active/inactive flag so that ticket history can continue to reference the original records. Object documents remain attached to their object and are included in database backups.

## Current API
- `GET/POST /api/clients`
- `GET/PATCH /api/clients/:id`
- `POST /api/clients/:id/contacts`
- `GET/POST /api/objects`
- `GET/PATCH /api/objects/:id`
- `GET/POST /api/objects/:id/attachments`
- `GET /api/object-attachments/:id`

Mutations require a valid session and CSRF token. List endpoints support bounded search and pagination.
