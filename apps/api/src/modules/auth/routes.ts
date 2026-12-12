import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../../infrastructure/database.js";

const SESSION_COOKIE = "dispatch_session";
const IDLE_TIMEOUT_MINUTES = 30;
const ABSOLUTE_TIMEOUT_HOURS = 12;

const loginSchema = z.object({
  username: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(200)
});
const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(1).max(200),
  repeatPassword: z.string().min(1).max(200)
});

type SessionUser = {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  role: "admin" | "manager" | "dispatcher" | "employee";
  must_change_password: boolean;
};
type SessionRow = SessionUser & {
  session_id: string;
  csrf_token: string;
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
};

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function cookieOptions(request: FastifyRequest) {
  const secure = request.protocol === "https";
  return {
    path: "/",
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    maxAge: ABSOLUTE_TIMEOUT_HOURS * 60 * 60
  };
}
function publicUser(user: SessionUser) {
  return {
    id: user.id,
    username: user.username,
    firstName: user.first_name,
    lastName: user.last_name,
    role: user.role,
    mustChangePassword: user.must_change_password
  };
}

async function loadSession(request: FastifyRequest): Promise<SessionRow | null> {
  const token = request.cookies[SESSION_COOKIE];
  if (!token) return null;
  const result = await pool.query<SessionRow>(
    `SELECT s.id AS session_id, s.csrf_token, s.created_at, s.last_seen_at, s.expires_at,
            u.id, u.username, u.first_name, u.last_name, u.role, u.must_change_password
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND u.is_active = true
        AND s.expires_at > now()
        AND s.last_seen_at > now() - ($2 || ' minutes')::interval
        AND s.created_at > now() - ($3 || ' hours')::interval`,
    [digest(token), IDLE_TIMEOUT_MINUTES, ABSOLUTE_TIMEOUT_HOURS]
  );
  const session = result.rows[0] ?? null;
  if (session) {
    await pool.query("UPDATE user_sessions SET last_seen_at = now() WHERE id = $1", [session.session_id]);
  }
  return session;
}

async function requireSession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const session = await loadSession(request);
  if (!session) {
    reply.clearCookie(SESSION_COOKIE, cookieOptions(request));
    await reply.code(401).send({ error: "unauthorized" });
    return;
  }
  (request as FastifyRequest & { authSession: SessionRow }).authSession = session;
}


export function requireRoles(...roles: SessionUser["role"][]) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await requireSession(request, reply);
    if (reply.sent) return;
    const session = (request as FastifyRequest & { authSession: SessionRow }).authSession;
    if (session.must_change_password) {
      await reply.code(403).send({ error: "password_change_required" });
      return;
    }
    if (!roles.includes(session.role)) {
      await reply.code(403).send({ error: "forbidden" });
      return;
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      const csrfHeader = request.headers["x-csrf-token"];
      if (typeof csrfHeader !== "string" || !safeEqual(csrfHeader, session.csrf_token)) {
        await reply.code(403).send({ error: "csrf_invalid" });
      }
    }
  };
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {

  app.post("/api/auth/activate", async (request, reply) => {
    const activationSchema = z.object({
      code: z.string().min(20).max(200),
      password: z.string().min(1).max(200),
      repeatPassword: z.string().min(1).max(200)
    });
    const parsed = activationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    if (parsed.data.password !== parsed.data.repeatPassword) {
      return reply.code(400).send({ error: "passwords_do_not_match" });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const invitation = await client.query<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM user_invitations
          WHERE token_hash = $1 AND accepted_at IS NULL AND revoked_at IS NULL
            AND expires_at > now() FOR UPDATE`,
        [digest(parsed.data.code)]
      );
      const row = invitation.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "activation_code_invalid_or_expired" });
      }
      const passwordHash = await bcrypt.hash(parsed.data.password, 12);
      await client.query(
        "UPDATE users SET password_hash = $1, is_active = true, must_change_password = false, updated_at = now() WHERE id = $2",
        [passwordHash, row.user_id]
      );
      await client.query("UPDATE user_invitations SET accepted_at = now() WHERE id = $1", [row.id]);
      await client.query(
        "INSERT INTO audit_log(actor_user_id, action, entity_type, entity_id) VALUES ($1, 'user.activated', 'user', $2)",
        [row.user_id, row.user_id]
      );
      await client.query("COMMIT");
      return { success: true };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/auth/login", async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });

    const result = await pool.query<SessionUser & { password_hash: string }>(
      `SELECT id, username, password_hash, first_name, last_name, role, must_change_password
         FROM users WHERE username = $1 AND is_active = true`,
      [parsed.data.username]
    );
    const user = result.rows[0];
    const valid = user ? await bcrypt.compare(parsed.data.password, user.password_hash) : false;
    if (!valid || !user) {
      // Keep failure responses indistinguishable for unknown users and wrong passwords.
      return reply.code(401).send({ error: "invalid_credentials" });
    }

    const token = randomBytes(32).toString("base64url");
    const csrfToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + ABSOLUTE_TIMEOUT_HOURS * 60 * 60 * 1000);
    await pool.query(
      `INSERT INTO user_sessions (user_id, token_hash, csrf_token, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [user.id, digest(token), csrfToken, expiresAt, request.headers["user-agent"] ?? null, request.ip]
    );
    reply.setCookie(SESSION_COOKIE, token, cookieOptions(request));
    return {
      user: publicUser(user),
      csrfToken,
      passwordChangeRequired: user.must_change_password
    };
  });

  app.get("/api/auth/me", { preHandler: requireSession }, async (request) => {
    const session = (request as FastifyRequest & { authSession: SessionRow }).authSession;
    return { user: publicUser(session), csrfToken: session.csrf_token };
  });

  app.post("/api/auth/change-password", { preHandler: requireSession }, async (request, reply) => {
    const session = (request as FastifyRequest & { authSession: SessionRow }).authSession;
    const csrfHeader = request.headers["x-csrf-token"];
    if (typeof csrfHeader !== "string" || !safeEqual(csrfHeader, session.csrf_token)) {
      return reply.code(403).send({ error: "csrf_invalid" });
    }
    const parsed = passwordSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input" });
    if (parsed.data.newPassword !== parsed.data.repeatPassword) {
      return reply.code(400).send({ error: "passwords_do_not_match" });
    }
    if (parsed.data.newPassword === "admin") {
      return reply.code(400).send({ error: "choose_a_new_password" });
    }

    const current = await pool.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [session.id]
    );
    const passwordHash = current.rows[0]?.password_hash;
    if (!passwordHash || !(await bcrypt.compare(parsed.data.currentPassword, passwordHash))) {
      return reply.code(400).send({ error: "current_password_incorrect" });
    }
    const nextHash = await bcrypt.hash(parsed.data.newPassword, 12);
    await pool.query(
      "UPDATE users SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2",
      [nextHash, session.id]
    );
    await pool.query(
      "UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL",
      [session.id, session.session_id]
    );
    return { success: true };
  });

  app.post("/api/auth/logout", { preHandler: requireSession }, async (request, reply) => {
    const session = (request as FastifyRequest & { authSession: SessionRow }).authSession;
    const csrfHeader = request.headers["x-csrf-token"];
    if (typeof csrfHeader !== "string" || !safeEqual(csrfHeader, session.csrf_token)) {
      return reply.code(403).send({ error: "csrf_invalid" });
    }
    await pool.query("UPDATE user_sessions SET revoked_at = now() WHERE id = $1", [session.session_id]);
    reply.clearCookie(SESSION_COOKIE, cookieOptions(request));
    return { success: true };
  });
}
