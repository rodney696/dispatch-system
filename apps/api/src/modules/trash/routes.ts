import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { pool } from "../../infrastructure/database.js";
import { requireRoles } from "../auth/routes.js";

type Actor = { id: string; role: "admin" | "manager" | "dispatcher" | "employee" };
const actorOf = (request: FastifyRequest) => (request as FastifyRequest & { authSession: Actor }).authSession;
const paramsSchema = z.object({ type: z.enum(["ticket", "object", "client"]), id: z.string().uuid() });

export async function registerTrashRoutes(app: FastifyInstance): Promise<void> {
  const access = { preHandler: requireRoles("admin", "manager", "dispatcher") };

  app.get("/api/trash", access, async () => {
    const [tickets, objects, clients] = await Promise.all([
      pool.query("SELECT t.id,'ticket' AS type,t.ticket_number AS number,t.description AS title,c.name AS parent_name,t.deleted_at AS deleted_at FROM tickets t JOIN clients c ON c.id=t.client_id WHERE t.deleted_at IS NOT NULL ORDER BY t.deleted_at DESC LIMIT 200"),
      pool.query("SELECT o.id,'object' AS type,NULL::bigint AS number,o.name AS title,c.name AS parent_name,o.deleted_at AS deleted_at FROM service_objects o JOIN clients c ON c.id=o.client_id WHERE o.deleted_at IS NOT NULL ORDER BY o.deleted_at DESC LIMIT 200"),
      pool.query("SELECT c.id,'client' AS type,NULL::bigint AS number,c.name AS title,NULL::text AS parent_name,c.deleted_at AS deleted_at FROM clients c WHERE c.deleted_at IS NOT NULL ORDER BY c.deleted_at DESC LIMIT 200")
    ]);
    return { items: [...tickets.rows, ...objects.rows, ...clients.rows].sort((a, b) => new Date(b.deleted_at).getTime() - new Date(a.deleted_at).getTime()).slice(0, 300) };
  });

  app.post("/api/trash/:type/:id/restore", access, async (request, reply) => {
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const { type, id } = parsed.data;
    const actor = actorOf(request);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const table = type === "ticket" ? "tickets" : type === "object" ? "service_objects" : "clients";
      const found = await client.query("SELECT deleted_at FROM " + table + " WHERE id=$1 FOR UPDATE", [id]);
      if (!found.rowCount || !found.rows[0].deleted_at) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "trash_item_not_found" });
      }
      if (type === "ticket") {
        const parent = await client.query("SELECT 1 FROM clients c JOIN service_objects o ON o.client_id=c.id WHERE c.id=(SELECT client_id FROM tickets WHERE id=$1) AND c.deleted_at IS NULL AND o.id=(SELECT object_id FROM tickets WHERE id=$1) AND o.deleted_at IS NULL", [id]);
        if (!parent.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "restore_parent_first" });
        }
        await client.query("UPDATE tickets SET deleted_at=NULL,deleted_by=NULL WHERE id=$1", [id]);
      } else if (type === "object") {
        const parent = await client.query("SELECT 1 FROM service_objects o JOIN clients c ON c.id=o.client_id WHERE o.id=$1 AND c.deleted_at IS NULL", [id]);
        if (!parent.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "restore_parent_first" });
        }
        await client.query("UPDATE tickets SET deleted_at=NULL,deleted_by=NULL WHERE object_id=$1 AND deleted_at=(SELECT deleted_at FROM service_objects WHERE id=$1)", [id]);
        await client.query("UPDATE service_objects SET deleted_at=NULL,deleted_by=NULL,is_active=coalesce(deleted_was_active,true),deleted_was_active=NULL WHERE id=$1", [id]);
      } else {
        await client.query("UPDATE tickets SET deleted_at=NULL,deleted_by=NULL WHERE client_id=$1 AND deleted_at=(SELECT deleted_at FROM clients WHERE id=$1)", [id]);
        await client.query("UPDATE service_objects SET deleted_at=NULL,deleted_by=NULL,is_active=coalesce(deleted_was_active,true),deleted_was_active=NULL WHERE client_id=$1 AND deleted_at=(SELECT deleted_at FROM clients WHERE id=$1)", [id]);
        await client.query("UPDATE clients SET deleted_at=NULL,deleted_by=NULL,is_active=coalesce(deleted_was_active,true),deleted_was_active=NULL WHERE id=$1", [id]);
      }
      await client.query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'trash.restored',$2,$3,'{}'::jsonb)", [actor.id, type, id]);
      await client.query("COMMIT");
      return { restored: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/api/trash/:type/:id", { preHandler: requireRoles("admin") }, async (request, reply) => {
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const { type, id } = parsed.data;
    const actor = actorOf(request);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const table = type === "ticket" ? "tickets" : type === "object" ? "service_objects" : "clients";
      const found = await client.query("SELECT deleted_at FROM " + table + " WHERE id=$1 FOR UPDATE", [id]);
      if (!found.rowCount || !found.rows[0].deleted_at) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "trash_item_not_found" });
      }
      if (type === "client") {
        await client.query("DELETE FROM tickets WHERE client_id=$1", [id]);
        await client.query("DELETE FROM service_objects WHERE client_id=$1", [id]);
        await client.query("DELETE FROM clients WHERE id=$1", [id]);
      } else if (type === "object") {
        await client.query("DELETE FROM tickets WHERE object_id=$1", [id]);
        await client.query("DELETE FROM service_objects WHERE id=$1", [id]);
      } else {
        await client.query("DELETE FROM tickets WHERE id=$1", [id]);
      }
      await client.query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'trash.permanently_deleted',$2,$3,'{}'::jsonb)", [actor.id, type, id]);
      await client.query("COMMIT");
      return { deleted: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/api/clients/:id", access, async (request, reply) => {
    const parsed = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_id" });
    const actor = actorOf(request);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const row = await client.query("SELECT id FROM clients WHERE id=$1 AND deleted_at IS NULL FOR UPDATE", [parsed.data.id]);
      if (!row.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "client_not_found" }); }
      const stamp = await client.query("SELECT now() AS at");
      const deletedAt = stamp.rows[0].at;
      await client.query("UPDATE tickets SET deleted_at=$2,deleted_by=$3 WHERE client_id=$1 AND deleted_at IS NULL", [parsed.data.id, deletedAt, actor.id]);
      await client.query("UPDATE service_objects SET deleted_was_active=is_active, is_active=false, deleted_at=$2,deleted_by=$3 WHERE client_id=$1 AND deleted_at IS NULL", [parsed.data.id, deletedAt, actor.id]);
      await client.query("UPDATE clients SET deleted_was_active=is_active, is_active=false, deleted_at=$2,deleted_by=$3,updated_at=now() WHERE id=$1", [parsed.data.id, deletedAt, actor.id]);
      await client.query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'client.trashed','client',$2,'{}'::jsonb)", [actor.id, parsed.data.id]);
      await client.query("COMMIT");
      return { deleted: true };
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
  });

  app.delete("/api/objects/:id", access, async (request, reply) => {
    const parsed = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_id" });
    const actor = actorOf(request);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const row = await client.query("SELECT id FROM service_objects WHERE id=$1 AND deleted_at IS NULL FOR UPDATE", [parsed.data.id]);
      if (!row.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "object_not_found" }); }
      const stamp = await client.query("SELECT now() AS at");
      const deletedAt = stamp.rows[0].at;
      await client.query("UPDATE tickets SET deleted_at=$2,deleted_by=$3 WHERE object_id=$1 AND deleted_at IS NULL", [parsed.data.id, deletedAt, actor.id]);
      await client.query("UPDATE service_objects SET deleted_was_active=is_active,is_active=false,deleted_at=$2,deleted_by=$3,updated_at=now() WHERE id=$1", [parsed.data.id, deletedAt, actor.id]);
      await client.query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'object.trashed','object',$2,'{}'::jsonb)", [actor.id, parsed.data.id]);
      await client.query("COMMIT");
      return { deleted: true };
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
  });

  app.delete("/api/tickets/:id", access, async (request, reply) => {
    const parsed = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_id" });
    const actor = actorOf(request);
    const result = await pool.query("UPDATE tickets SET deleted_at=now(),deleted_by=$2 WHERE id=$1 AND deleted_at IS NULL RETURNING id", [parsed.data.id, actor.id]);
    if (!result.rowCount) return reply.code(404).send({ error: "ticket_not_found" });
    await pool.query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'ticket.trashed','ticket',$2,'{}'::jsonb)", [actor.id, parsed.data.id]);
    return { deleted: true };
  });
}
