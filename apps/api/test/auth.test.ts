import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { initializeDatabase, pool } from "../src/infrastructure/database.js";
import { registerAuthRoutes } from "../src/modules/auth/routes.js";
import { registerUserRoutes } from "../src/modules/users/routes.js";
import { registerClientObjectRoutes } from "../src/modules/clients/routes.js";

const app = Fastify();
let sessionCookie = "";
let csrfToken = "";
let employeeCode = "";
let employeeUsername = "";
let managerCode = "";

beforeAll(async () => {
  await initializeDatabase();
  await app.register(cookie);
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerClientObjectRoutes(app);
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


  it("blocks protected user administration until the initial password is changed", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/users",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { firstName: "Тест", lastName: "Ранний", role: "employee" }
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe("password_change_required");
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


  it("creates an employee account with a 24-hour activation code", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/users",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { firstName: "Иван", lastName: "Петров", phone: "+37120000000", role: "employee" }
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.user.username).toBe("petrov.ivan");
    expect(body.user.isActive).toBe(false);
    expect(body.expiresInHours).toBe(24);
    employeeCode = body.activationCode;
    employeeUsername = body.user.username;
  });

  it("activates an invited employee and restricts user administration", async () => {
    const activation = await app.inject({
      method: "POST",
      url: "/api/auth/activate",
      payload: { code: employeeCode, password: "employee-pass", repeatPassword: "employee-pass" }
    });
    expect(activation.statusCode).toBe(200);

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: employeeUsername, password: "employee-pass" }
    });
    expect(login.statusCode).toBe(200);
    const cookieHeader = login.headers["set-cookie"];
    const employeeCookie = (Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader ?? "").split(";")[0] ?? "";
    const users = await app.inject({ method: "GET", url: "/api/users", headers: { cookie: employeeCookie } });
    expect(users.statusCode).toBe(403);
  });


  it("blocks account mutations without a CSRF token", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/users",
      headers: { cookie: sessionCookie },
      payload: { firstName: "Тест", lastName: "Безопасность", role: "employee" }
    });
    expect(response.statusCode).toBe(403);
  });

  it("does not allow managers to grant privileged roles", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/users",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { firstName: "Мария", lastName: "Руководитель", role: "manager" }
    });
    expect(created.statusCode).toBe(201);
    managerCode = created.json().activationCode;

    const activation = await app.inject({
      method: "POST",
      url: "/api/auth/activate",
      payload: { code: managerCode, password: "manager-pass", repeatPassword: "manager-pass" }
    });
    expect(activation.statusCode).toBe(200);

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: "rukovoditel.mariya", password: "manager-pass" }
    });
    expect(login.statusCode).toBe(200);
    const cookieHeader = login.headers["set-cookie"];
    const managerCookie = (Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader ?? "").split(";")[0] ?? "";
    const managerCsrf = login.json().csrfToken;

    const promotion = await app.inject({
      method: "PATCH",
      url: `/api/users/${(await pool.query("SELECT id FROM users WHERE username=$1", [employeeUsername])).rows[0].id}`,
      headers: { cookie: managerCookie, "x-csrf-token": managerCsrf },
      payload: { role: "admin" }
    });
    expect(promotion.statusCode).toBe(403);
  });

  it("creates and searches clients and objects", async () => {
    const clientResponse = await app.inject({
      method: "POST", url: "/api/clients",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { type: "organization", name: "Test Organization", phone: "+37120000001" }
    });
    expect(clientResponse.statusCode).toBe(201);
    const clientId = clientResponse.json().client.id;
    const contactResponse = await app.inject({
      method: "POST", url: `/api/clients/${clientId}/contacts`,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { fullName: "Contact Person", position: "Engineer" }
    });
    expect(contactResponse.statusCode).toBe(201);
    const objectResponse = await app.inject({
      method: "POST", url: "/api/objects",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { clientId, name: "Office 1", address: "Riga, Test Street 10", notes: "Entry notes" }
    });
    expect(objectResponse.statusCode).toBe(201);
    const details = await app.inject({ method: "GET", url: `/api/clients/${clientId}`, headers: { cookie: sessionCookie } });
    expect(details.statusCode).toBe(200);
    expect(details.json().contacts).toHaveLength(1);
    expect(details.json().objects).toHaveLength(1);
    const search = await app.inject({ method: "GET", url: "/api/objects?search=Test", headers: { cookie: sessionCookie } });
    expect(search.statusCode).toBe(200);
    expect(search.json().objects).toHaveLength(1);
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
