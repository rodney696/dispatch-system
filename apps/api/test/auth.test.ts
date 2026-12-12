import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { initializeDatabase, pool } from "../src/infrastructure/database.js";
import { registerAuthRoutes } from "../src/modules/auth/routes.js";

const app = Fastify();
let sessionCookie = "";
let csrfToken = "";

beforeAll(async () => {
  await initializeDatabase();
  await app.register(cookie);
  await registerAuthRoutes(app);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("initial administrator authentication", () => {
  it("creates the initial admin account with a forced password change", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: "admin", password: "admin" }
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.user.username).toBe("admin");
    expect(body.user.role).toBe("admin");
    expect(body.passwordChangeRequired).toBe(true);
    csrfToken = body.csrfToken;
    const setCookie = response.headers["set-cookie"];
    sessionCookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie ?? "").split(";")[0] ?? "";
    expect(sessionCookie).toContain("dispatch_session=");
  });

  it("requires a CSRF token to change the initial password", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      headers: { cookie: sessionCookie },
      payload: { currentPassword: "admin", newPassword: "new-safe-pass", repeatPassword: "new-safe-pass" }
    });
    expect(response.statusCode).toBe(403);
  });

  it("changes the password and clears the forced-change flag", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/change-password",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { currentPassword: "admin", newPassword: "new-safe-pass", repeatPassword: "new-safe-pass" }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().success).toBe(true);

    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: sessionCookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.mustChangePassword).toBe(false);
  });

  it("rejects the old password and accepts the changed password", async () => {
    const oldLogin = await app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "admin", password: "admin" } });
    const newLogin = await app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "admin", password: "new-safe-pass" } });
    expect(oldLogin.statusCode).toBe(401);
    expect(newLogin.statusCode).toBe(200);
  });

  it("revokes the session on logout", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken }
    });
    expect(response.statusCode).toBe(200);
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: sessionCookie } });
    expect(me.statusCode).toBe(401);
  });
});
