import { randomBytes, createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../../infrastructure/database.js";
import { requireRoles } from "../auth/routes.js";

type Role = "admin" | "manager" | "dispatcher" | "employee";
type Actor = { id: string; role: Role };
const actorOf = (request: FastifyRequest) => (request as FastifyRequest & { authSession: Actor }).authSession;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const paramsSchema = z.object({ id: z.string().uuid() });
const createSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(40).optional().nullable(),
  username: z.string().trim().min(3).max(80).regex(/^[a-zA-Z0-9._-]+$/).optional(),
  role: z.enum(["admin", "manager", "dispatcher", "employee"]).default("employee")
});
const updateSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  role: z.enum(["admin", "manager", "dispatcher", "employee"]).optional(),
  isActive: z.boolean().optional()
});

const transliteration: Record<string, string> = {
  а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",
  н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"kh",ц:"ts",ч:"ch",ш:"sh",щ:"shch",
  ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya"
};
function slugPart(value: string): string {
  return [...value.toLowerCase()].map(char => transliteration[char] ?? char)
    .join("").replace(/[^a-z0-9]+/g, "").slice(0, 30);
}
async function uniqueUsername(firstName: string, lastName: string): Promise<string> {
  const base = [slugPart(lastName), slugPart(firstName)].filter(Boolean).join(".");
  const safeBase = base || "employee";
  let candidate = safeBase;
  let suffix = 2;
  while ((await pool.query("SELECT 1 FROM users WHERE username = $1", [candidate])).rowCount) {
    candidate = `${safeBase}${suffix++}`;
  }
  return candidate;
}
async function audit(actorId: string, action: string, entityId: string, details: object = {}) {
  await pool.query(
    "INSERT INTO audit_log(actor_user_id, action, entity_type, entity_id, details) VALUES ($1,$2,'user',$3,$4)",
    [actorId, action, entityId, JSON.stringify(details)]
  );
}

export async function registerUserRoutes(app: FastifyInstance): Promise<void> {
  const profileAccess = { preHandler: requireRoles("admin", "manager", "dispatcher", "employee") };
  const profileSchema = z.object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().max(40).nullable().optional()
  }).strict();

  app.get("/api/profile", profileAccess, async (request, reply) => {
    const actor = actorOf(request);
    const result = await pool.query(
      `SELECT id, username, first_name AS "firstName", last_name AS "lastName",
              phone, role
         FROM users WHERE id=$1 AND is_active=true`,
      [actor.id]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "user_not_found" });
    return { profile: result.rows[0] };
  });

  app.patch("/api/profile", profileAccess, async (request, reply) => {
    const parsed = profileSchema.safeParse(request.body);
    if (!parsed.success || Object.keys(parsed.data).length === 0) {
      return reply.code(400).send({ error: "invalid_profile" });
    }
    const actor = actorOf(request);
    const updated = await pool.query(
      `UPDATE users SET
         first_name=CASE WHEN $1::boolean THEN $2 ELSE first_name END,
         last_name=CASE WHEN $3::boolean THEN $4 ELSE last_name END,
         phone=CASE WHEN $5::boolean THEN $6 ELSE phone END,
         updated_at=now()
       WHERE id=$7 AND is_active=true
       RETURNING id,username,first_name AS "firstName",last_name AS "lastName",phone,role`,
      [
        Object.hasOwn(parsed.data, "firstName"), parsed.data.firstName ?? null,
        Object.hasOwn(parsed.data, "lastName"), parsed.data.lastName ?? null,
        Object.hasOwn(parsed.data, "phone"), parsed.data.phone ?? null,
        actor.id
      ]
    );
    if (!updated.rowCount) return reply.code(404).send({ error: "user_not_found" });
    await audit(actor.id, "user.profile_updated", actor.id, {
      changedFields: Object.keys(parsed.data)
    });
    return { profile: updated.rows[0] };
  });
  app.get("/api/users", { preHandler: requireRoles("admin", "manager") }, async (request) => {
    const actor = actorOf(request);
    const result = await pool.query(
      `SELECT id, username, first_name AS "firstName", last_name AS "lastName",
              phone, role, is_active AS "isActive", must_change_password AS "mustChangePassword", created_at AS "createdAt"
         FROM users
        WHERE ($1 = 'admin' OR role NOT IN ('admin','manager'))
        ORDER BY last_name, first_name`,
      [actor.role]
    );
    return { users: result.rows };
  });

  app.post("/api/users", { preHandler: requireRoles("admin", "manager") }, async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", details: parsed.error.flatten() });
    const actor = actorOf(request);
    if (actor.role === "manager" && ["admin", "manager"].includes(parsed.data.role)) {
      return reply.code(403).send({ error: "role_not_allowed" });
    }
    const username = parsed.data.username ?? await uniqueUsername(parsed.data.firstName, parsed.data.lastName);
    const token = randomBytes(32).toString("base64url");
    const placeholderHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users(username,password_hash,first_name,last_name,phone,role,is_active,must_change_password)
         VALUES($1,$2,$3,$4,$5,$6,false,true) RETURNING id`,
        [username, placeholderHash, parsed.data.firstName, parsed.data.lastName, parsed.data.phone ?? null, parsed.data.role]
      );
      const userId = inserted.rows[0]!.id;
      await client.query(
        "INSERT INTO user_invitations(user_id,token_hash,created_by,expires_at) VALUES($1,$2,$3,now()+interval '24 hours')",
        [userId, digest(token), actor.id]
      );
      await client.query(
        "INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,'user.created','user',$2,$3)",
        [actor.id, userId, JSON.stringify({ username, role: parsed.data.role })]
      );
      await client.query("COMMIT");
      return reply.code(201).send({
        user: { id: userId, username, firstName: parsed.data.firstName, lastName: parsed.data.lastName, role: parsed.data.role, isActive: false },
        activationCode: token,
        expiresInHours: 24
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "username_already_exists" });
      throw error;
    } finally {
      client.release();
    }
  });

  app.patch("/api/users/:id", { preHandler: requireRoles("admin", "manager") }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    const parsed = updateSchema.safeParse(request.body);
    if (!params.success || !parsed.success || Object.keys(parsed.data).length === 0) {
      return reply.code(400).send({ error: "invalid_input" });
    }
    const actor = actorOf(request);
    const targetResult = await pool.query<{ role: Role; is_active: boolean }>(
      "SELECT role, is_active FROM users WHERE id=$1", [params.data.id]
    );
    const target = targetResult.rows[0];
    if (!target) return reply.code(404).send({ error: "user_not_found" });
    if (actor.role === "manager" && (["admin", "manager"].includes(target.role) ||
        (parsed.data.role !== undefined && ["admin", "manager"].includes(parsed.data.role)))) {
      return reply.code(403).send({ error: "role_not_allowed" });
    }
    if (actor.id === params.data.id && parsed.data.isActive === false) {
      return reply.code(400).send({ error: "cannot_disable_own_account" });
    }
    const nextRole = parsed.data.role ?? target.role;
    const nextActive = parsed.data.isActive ?? target.is_active;
    if (target.role === "admin" && (nextRole !== "admin" || !nextActive)) {
      const count = await pool.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM users WHERE role='admin' AND is_active=true"
      );
      if (Number(count.rows[0]?.count ?? 0) <= 1) return reply.code(409).send({ error: "cannot_remove_last_active_admin" });
    }

    const columns: Record<string, string> = {
      firstName: "first_name", lastName: "last_name", phone: "phone", role: "role", isActive: "is_active"
    };
    const values: unknown[] = [];
    const sets: string[] = [];
    for (const [key, value] of Object.entries(parsed.data)) {
      values.push(value);
      sets.push(`${columns[key]}=$${values.length}`);
    }
    values.push(params.data.id);
    const updated = await pool.query(
      `UPDATE users SET ${sets.join(",")}, updated_at=now() WHERE id=$${values.length}
       RETURNING id,username,first_name AS "firstName",last_name AS "lastName",phone,role,is_active AS "isActive"`,
      values
    );
    if (parsed.data.isActive === false || (parsed.data.role && parsed.data.role !== target.role)) {
      await pool.query("UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL", [params.data.id]);
    }
    await audit(actor.id, "user.updated", params.data.id, parsed.data);
    return { user: updated.rows[0] };
  });

  app.post("/api/users/:id/revoke-sessions", { preHandler: requireRoles("admin") }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_input" });
    const actor = actorOf(request);
    if (actor.id === params.data.id) return reply.code(400).send({ error: "cannot_revoke_own_sessions" });
    const target = await pool.query("SELECT id FROM users WHERE id=$1", [params.data.id]);
    if (!target.rowCount) return reply.code(404).send({ error: "user_not_found" });
    const revoked = await pool.query(
      "UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL RETURNING id",
      [params.data.id]
    );
    const revokedSessions = revoked.rowCount ?? 0;
    await audit(actor.id, "user.sessions_revoked", params.data.id, { revokedSessions });
    return { revokedSessions };
  });

  app.post("/api/users/:id/reset-password", { preHandler: requireRoles("admin") }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_input" });
    const actor = actorOf(request);
    if (actor.id === params.data.id) return reply.code(400).send({ error: "cannot_reset_own_password" });
    const target = await pool.query<{ role: Role; is_active: boolean }>(
      "SELECT role,is_active FROM users WHERE id=$1", [params.data.id]
    );
    if (!target.rowCount) return reply.code(404).send({ error: "user_not_found" });
    if (!target.rows[0]!.is_active) return reply.code(409).send({ error: "user_not_active" });

    const temporaryPassword = randomBytes(12).toString("base64url");
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    await pool.query(
      "UPDATE users SET password_hash=$1,must_change_password=true,updated_at=now() WHERE id=$2",
      [passwordHash, params.data.id]
    );
    await pool.query(
      "UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
      [params.data.id]
    );
    await audit(actor.id, "user.password_reset", params.data.id);
    return { temporaryPassword, mustChangePassword: true };
  });

  app.post("/api/users/:id/invitation", { preHandler: requireRoles("admin", "manager") }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_input" });
    const actor = actorOf(request);
    const target = await pool.query<{ role: Role; is_active: boolean }>(
      "SELECT role,is_active FROM users WHERE id=$1", [params.data.id]
    );
    const row = target.rows[0];
    if (!row) return reply.code(404).send({ error: "user_not_found" });
    if (actor.role === "manager" && ["admin", "manager"].includes(row.role)) return reply.code(403).send({ error: "role_not_allowed" });
    if (row.is_active) return reply.code(409).send({ error: "user_already_active" });

    const token = randomBytes(32).toString("base64url");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE user_invitations SET revoked_at=now() WHERE user_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL", [params.data.id]);
      await client.query(
        "INSERT INTO user_invitations(user_id,token_hash,created_by,expires_at) VALUES($1,$2,$3,now()+interval '24 hours')",
        [params.data.id,digest(token),actor.id]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await audit(actor.id, "user.invitation_resent", params.data.id);
    return { activationCode: token, expiresInHours: 24 };
  });
}
