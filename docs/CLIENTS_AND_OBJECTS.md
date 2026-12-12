# Clients and service objects

## Clients
A client is either an organization or an individual. A client record stores its display name, primary phone, email and internal notes. One client may have multiple responsible contacts, each with a name, position, phone, email and notes.

## Service objects
Each service object belongs to exactly one client. It stores a display name, address, entrance, floor and an internal note. Objects can be searched by object name, address or client name.

## Access
The administrator, manager and dispatcher can read and maintain the client and object directories. Employees do not receive unrestricted access to the full customer directory; their object access will be scoped to assigned work when the ticket workflow is added.

## Retention
Records are not hard-deleted from the interface. Client and object archival is represented by an active/inactive flag so that later ticket history can continue to reference the original records.

## Current API
- `GET/POST /api/clients`
- `GET/PATCH /api/clients/:id`
- `POST /api/clients/:id/contacts`
- `GET/POST /api/objects`
- `GET/PATCH /api/objects/:id`

Mutations require a valid session and CSRF token. List endpoints support bounded search and pagination.
