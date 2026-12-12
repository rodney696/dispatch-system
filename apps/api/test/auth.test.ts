import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { initializeDatabase, pool } from "../src/infrastructure/database.js";
import { registerAuthRoutes } from "../src/modules/auth/routes.js";
import { registerUserRoutes } from "../src/modules/users/routes.js";
import { registerClientObjectRoutes } from "../src/modules/clients/routes.js";
import { registerTicketRoutes } from "../src/modules/tickets/routes.js";
import { registerSettingsRoutes } from "../src/modules/settings/routes.js";
import { registerTrashRoutes } from "../src/modules/trash/routes.js";

const app = Fastify({ bodyLimit: 2 * 1024 * 1024 });
let sessionCookie = "";
let csrfToken = "";
let employeeCode = "";
let employeeUsername = "";
let managerCode = "";
let employeeCookie = "";
let employeeCsrf = "";
let testClientId = "";
let testObjectId = "";
let testTicketId = "";

beforeAll(async () => {
  await initializeDatabase();
  await app.register(cookie);
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerClientObjectRoutes(app);
  await registerTicketRoutes(app);
  await registerSettingsRoutes(app);
  await registerTrashRoutes(app);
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


  it("lets a signed-in administrator update only their own profile with CSRF protection", async () => {
    const current = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { cookie: sessionCookie }
    });
    expect(current.statusCode).toBe(200);
    expect(current.json().profile.username).toBe("admin");
    expect(current.json().profile.role).toBe("admin");

    const missingCsrf = await app.inject({
      method: "PATCH",
      url: "/api/profile",
      headers: { cookie: sessionCookie },
      payload: { phone: "+37120000000" }
    });
    expect(missingCsrf.statusCode).toBe(403);

    const privilegeChange = await app.inject({
      method: "PATCH",
      url: "/api/profile",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { role: "employee" }
    });
    expect(privilegeChange.statusCode).toBe(400);

    const saved = await app.inject({
      method: "PATCH",
      url: "/api/profile",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { firstName: "Системный", lastName: "Администратор", phone: "+37120000000" }
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().profile.phone).toBe("+37120000000");
    expect(saved.json().profile.role).toBe("admin");
  });

  it("serves public branding and protects admin settings with CSRF", async () => {
    const publicSettings=await app.inject({method:"GET",url:"/api/settings/public"});
    expect(publicSettings.statusCode).toBe(200);
    expect(publicSettings.json().brand.name).toBe("Диспетчерская");
    const forbidden=await app.inject({method:"PATCH",url:"/api/settings",headers:{cookie:sessionCookie},payload:{name:"Changed"}});
    expect(forbidden.statusCode).toBe(403);
    const saved=await app.inject({method:"PATCH",url:"/api/settings",headers:{cookie:sessionCookie,"x-csrf-token":csrfToken},payload:{name:"Dispatch Desk",tagline:"Service operations",accentColor:"#2255aa",logoDataUrl:null,domain:""}});
    expect(saved.statusCode).toBe(200);
    expect(saved.json().brand.name).toBe("Dispatch Desk");
    const invalidDomain=await app.inject({method:"PATCH",url:"/api/settings",headers:{cookie:sessionCookie,"x-csrf-token":csrfToken},payload:{name:"Invalid",tagline:"",accentColor:"#2255aa",logoDataUrl:null,domain:"https://bad.example"}});
    expect(invalidDomain.statusCode).toBe(400);
    const invalidLogo=await app.inject({method:"PATCH",url:"/api/settings",headers:{cookie:sessionCookie,"x-csrf-token":csrfToken},payload:{name:"Invalid",tagline:"",accentColor:"#2255aa",logoDataUrl:"javascript:alert(1)",domain:""}});
    expect(invalidLogo.statusCode).toBe(400);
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
    employeeCookie = (Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader ?? "").split(";")[0] ?? "";
    employeeCsrf = login.json().csrfToken;
    const users = await app.inject({ method: "GET", url: "/api/users", headers: { cookie: employeeCookie } });
    expect(users.statusCode).toBe(403);

    const ownProfile = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { cookie: employeeCookie }
    });
    expect(ownProfile.statusCode).toBe(200);
    expect(ownProfile.json().profile.role).toBe("employee");

    const savedProfile = await app.inject({
      method: "PATCH",
      url: "/api/profile",
      headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf },
      payload: { phone: "+37121111111" }
    });
    expect(savedProfile.statusCode).toBe(200);
    expect(savedProfile.json().profile.phone).toBe("+37121111111");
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
    testClientId = clientId;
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
    testObjectId = objectResponse.json().object.id;
    const documentUpload = await app.inject({
      method: "POST", url: `/api/objects/${testObjectId}/attachments`,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { fileName: "object-plan.png", mimeType: "image/png", dataBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p+0AAAAASUVORK5CYII=" }
    });
    expect(documentUpload.statusCode).toBe(201);
    const objectAttachmentId = documentUpload.json().attachment.id;
    const documents = await app.inject({
      method: "GET", url: `/api/objects/${testObjectId}/attachments`,
      headers: { cookie: sessionCookie }
    });
    expect(documents.statusCode).toBe(200);
    expect(documents.json().attachments).toHaveLength(1);
    expect(documents.json().attachments[0].fileName).toBe("object-plan.png");
    const documentDownload = await app.inject({
      method: "GET", url: `/api/object-attachments/${objectAttachmentId}`,
      headers: { cookie: sessionCookie }
    });
    expect(documentDownload.statusCode).toBe(200);
    expect(documentDownload.headers["content-type"]).toContain("image/png");
    const employeeDocumentAccess = await app.inject({
      method: "GET", url: `/api/object-attachments/${objectAttachmentId}`,
      headers: { cookie: employeeCookie }
    });
    expect(employeeDocumentAccess.statusCode).toBe(403);
    const invalidDocument = await app.inject({
      method: "POST", url: `/api/objects/${testObjectId}/attachments`,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { fileName: "fake.png", mimeType: "image/png", dataBase64: Buffer.from("not a PNG").toString("base64") }
    });
    expect(invalidDocument.statusCode).toBe(400);
    const oversizedPdf = Buffer.alloc(1_048_577, 65);
    oversizedPdf.write("%PDF-");
    const oversizedDocument = await app.inject({
      method: "POST", url: `/api/objects/${testObjectId}/attachments`,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { fileName: "oversized.pdf", mimeType: "application/pdf", dataBase64: oversizedPdf.toString("base64") }
    });
    expect(oversizedDocument.statusCode).toBe(400);
    const details = await app.inject({ method: "GET", url: `/api/clients/${clientId}`, headers: { cookie: sessionCookie } });
    expect(details.statusCode).toBe(200);
    expect(details.json().contacts).toHaveLength(1);
    expect(details.json().objects).toHaveLength(1);
    const search = await app.inject({ method: "GET", url: "/api/objects?search=Test", headers: { cookie: sessionCookie } });
    expect(search.statusCode).toBe(200);
    expect(search.json().objects).toHaveLength(1);
  });


  it("creates a ticket and lets an employee claim it exactly once", async () => {
    const created = await app.inject({
      method: "POST", url: "/api/tickets",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { clientId: testClientId, objectId: testObjectId, source: "phone", priority: "high", description: "Check access control panel", equipmentRequired: true }
    });
    expect(created.statusCode).toBe(201);
    testTicketId = created.json().ticket.id;
    const freeDashboard=await app.inject({method:"GET",url:"/api/dashboard/summary",headers:{cookie:employeeCookie}});
    expect(freeDashboard.statusCode).toBe(200);
    expect(freeDashboard.json().counts.new).toBe(1);
    expect(freeDashboard.json().recent[0].id).toBe(testTicketId);
    const free = await app.inject({ method: "GET", url: "/api/tickets?scope=free", headers: { cookie: employeeCookie } });
    expect(free.statusCode).toBe(200);
    expect(free.json().tickets.some((t: {id:string}) => t.id === testTicketId)).toBe(true);
    const claim = await app.inject({ method: "POST", url: `/api/tickets/${testTicketId}/claim`, headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf } });
    expect(claim.statusCode).toBe(200);
    const duplicate = await app.inject({ method: "POST", url: `/api/tickets/${testTicketId}/claim`, headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf } });
    expect(duplicate.statusCode).toBe(409);
    const upload=await app.inject({method:"POST",url:`/api/tickets/${testTicketId}/attachments`,headers:{cookie:employeeCookie,"x-csrf-token":employeeCsrf},payload:{fileName:"site-photo.png",mimeType:"image/png",dataBase64:"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p+0AAAAASUVORK5CYII="}});
    expect(upload.statusCode).toBe(201);
    const attachmentId=upload.json().attachment.id;
    const download=await app.inject({method:"GET",url:`/api/attachments/${attachmentId}`,headers:{cookie:employeeCookie}});
    expect(download.statusCode).toBe(200);
    expect(download.headers["content-type"]).toBe("image/png");

    const missingCsrf=await app.inject({method:"POST",url:`/api/tickets/${testTicketId}/attachments`,headers:{cookie:employeeCookie},payload:{fileName:"photo.png",mimeType:"image/png",dataBase64:"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p+0AAAAASUVORK5CYII="}});
    expect(missingCsrf.statusCode).toBe(403);

    const mismatchedType=await app.inject({method:"POST",url:`/api/tickets/${testTicketId}/attachments`,headers:{cookie:employeeCookie,"x-csrf-token":employeeCsrf},payload:{fileName:"fake.png",mimeType:"image/png",dataBase64:Buffer.from("not a PNG image").toString("base64")}});
    expect(mismatchedType.statusCode).toBe(400);
    expect(mismatchedType.json().error).toBe("file_type_mismatch");

    const oversized=await app.inject({method:"POST",url:`/api/tickets/${testTicketId}/attachments`,headers:{cookie:employeeCookie,"x-csrf-token":employeeCsrf},payload:{fileName:"large.png",mimeType:"image/png",dataBase64:Buffer.alloc(1_048_577,1).toString("base64")}});
    expect(oversized.statusCode).toBe(400);

    const dashboard=await app.inject({method:"GET",url:"/api/dashboard/summary",headers:{cookie:employeeCookie}});
    expect(dashboard.statusCode).toBe(200);
    expect(dashboard.json().counts.total).toBe(1);
    expect(dashboard.json().recent[0].id).toBe(testTicketId);
    expect(dashboard.json().teamCount).toBeNull();

    const secondUser = await app.inject({
      method: "POST", url: "/api/users",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { firstName: "Олег", lastName: "Проверка", role: "employee" }
    });
    expect(secondUser.statusCode).toBe(201);
    const secondActivation = await app.inject({
      method: "POST", url: "/api/auth/activate",
      payload: { code: secondUser.json().activationCode, password: "second-pass", repeatPassword: "second-pass" }
    });
    expect(secondActivation.statusCode).toBe(200);
    const secondLogin = await app.inject({
      method: "POST", url: "/api/auth/login",
      payload: { username: secondUser.json().user.username, password: "second-pass" }
    });
    expect(secondLogin.statusCode).toBe(200);
    const secondCookieHeader = secondLogin.headers["set-cookie"];
    const secondCookie = (Array.isArray(secondCookieHeader) ? secondCookieHeader[0] : secondCookieHeader ?? "").split(";")[0] ?? "";
    const secondCsrf = secondLogin.json().csrfToken;

    const privateTicket = await app.inject({
      method: "GET", url: `/api/tickets/${testTicketId}`,
      headers: { cookie: secondCookie }
    });
    expect(privateTicket.statusCode).toBe(403);
    const privateAttachment = await app.inject({
      method: "GET", url: `/api/attachments/${attachmentId}`,
      headers: { cookie: secondCookie }
    });
    expect(privateAttachment.statusCode).toBe(403);
    const unauthorizedUpload = await app.inject({
      method: "POST", url: `/api/tickets/${testTicketId}/attachments`,
      headers: { cookie: secondCookie, "x-csrf-token": secondCsrf },
      payload: { fileName: "unauthorized.png", mimeType: "image/png", dataBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p+0AAAAASUVORK5CYII=" }
    });
    expect(unauthorizedUpload.statusCode).toBe(403);

    const reset = await app.inject({
      method: "POST", url: `/api/users/${secondUser.json().user.id}/reset-password`,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken }
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json().temporaryPassword).toBeTruthy();
    const revokedSession = await app.inject({
      method: "GET", url: "/api/auth/me", headers: { cookie: secondCookie }
    });
    expect(revokedSession.statusCode).toBe(401);
    const temporaryLogin = await app.inject({
      method: "POST", url: "/api/auth/login",
      payload: { username: secondUser.json().user.username, password: reset.json().temporaryPassword }
    });
    expect(temporaryLogin.statusCode).toBe(200);
    expect(temporaryLogin.json().passwordChangeRequired).toBe(true);
    const temporaryCookieHeader = temporaryLogin.headers["set-cookie"];
    const temporaryCookie = (Array.isArray(temporaryCookieHeader) ? temporaryCookieHeader[0] : temporaryCookieHeader ?? "").split(";")[0] ?? "";
    const employeeRevoke = await app.inject({
      method: "POST", url: `/api/users/${secondUser.json().user.id}/revoke-sessions`,
      headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf }
    });
    expect(employeeRevoke.statusCode).toBe(403);
    const missingCsrfRevoke = await app.inject({
      method: "POST", url: `/api/users/${secondUser.json().user.id}/revoke-sessions`,
      headers: { cookie: sessionCookie }
    });
    expect(missingCsrfRevoke.statusCode).toBe(403);
    const revoke = await app.inject({
      method: "POST", url: `/api/users/${secondUser.json().user.id}/revoke-sessions`,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken }
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json().revokedSessions).toBeGreaterThan(0);
    const revokedAfterDirectAction = await app.inject({
      method: "GET", url: "/api/auth/me", headers: { cookie: temporaryCookie }
    });
    expect(revokedAfterDirectAction.statusCode).toBe(401);

  });

  it("records ticket comments and prevents unauthorized employee status changes", async () => {
    const comment = await app.inject({ method: "POST", url: `/api/tickets/${testTicketId}/comments`, headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf }, payload: { body: "On the way to the site" } });
    expect(comment.statusCode).toBe(201);
    const status = await app.inject({ method: "POST", url: `/api/tickets/${testTicketId}/status`, headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf }, payload: { status: "completed" } });
    expect(status.statusCode).toBe(400);
    const detail = await app.inject({ method: "GET", url: `/api/tickets/${testTicketId}`, headers: { cookie: employeeCookie } });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().ticket.equipmentRequired).toBe(true);
    expect(detail.json().ticket.equipmentReceived).toBe(false);
    expect(detail.json().comments).toHaveLength(1);
    expect(detail.json().history.length).toBeGreaterThan(1);
  });

  it("completes the equipment and employee handover workflow", async () => {
    const waiting = await app.inject({
      method: "POST", url: `/api/tickets/${testTicketId}/status`,
      headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf },
      payload: { status: "waiting_equipment" }
    });
    expect(waiting.statusCode).toBe(200);
    expect(waiting.json().status).toBe("waiting_equipment");

    const employeeEquipmentChange = await app.inject({
      method: "POST", url: `/api/tickets/${testTicketId}/equipment`,
      headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf },
      payload: { received: true }
    });
    expect(employeeEquipmentChange.statusCode).toBe(403);

    const dispatcherEquipmentChange = await app.inject({
      method: "POST", url: `/api/tickets/${testTicketId}/equipment`,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { received: true }
    });
    expect(dispatcherEquipmentChange.statusCode).toBe(200);
    expect(dispatcherEquipmentChange.json().equipmentReceived).toBe(true);

    const resume = await app.inject({
      method: "POST", url: `/api/tickets/${testTicketId}/status`,
      headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf },
      payload: { status: "in_progress" }
    });
    expect(resume.statusCode).toBe(200);

    const invited = await app.inject({
      method: "POST", url: "/api/users",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { firstName: "Анна", lastName: "Передача", role: "employee" }
    });
    expect(invited.statusCode).toBe(201);
    const activation = await app.inject({
      method: "POST", url: "/api/auth/activate",
      payload: { code: invited.json().activationCode, password: "handover-pass", repeatPassword: "handover-pass" }
    });
    expect(activation.statusCode).toBe(200);
    const login = await app.inject({
      method: "POST", url: "/api/auth/login",
      payload: { username: invited.json().user.username, password: "handover-pass" }
    });
    expect(login.statusCode).toBe(200);
    const cookieHeader = login.headers["set-cookie"];
    const recipientCookie = (Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader ?? "").split(";")[0] ?? "";
    const recipientCsrf = login.json().csrfToken;
    const recipientId = invited.json().user.id;

    const transferAttempts = await Promise.all([
      app.inject({
        method: "POST", url: `/api/tickets/${testTicketId}/transfers`,
        headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf },
        payload: { toUserId: recipientId }
      }),
      app.inject({
        method: "POST", url: `/api/tickets/${testTicketId}/transfers`,
        headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf },
        payload: { toUserId: recipientId }
      })
    ]);
    expect(transferAttempts.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    const transfer = transferAttempts.find((response) => response.statusCode === 201)!;

    const pendingDetails = await app.inject({
      method: "GET", url: `/api/tickets/${testTicketId}`,
      headers: { cookie: recipientCookie }
    });
    expect(pendingDetails.statusCode).toBe(200);
    const response = await app.inject({
      method: "POST", url: `/api/transfers/${transfer.json().transferId}/respond`,
      headers: { cookie: recipientCookie, "x-csrf-token": recipientCsrf },
      payload: { accept: true }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe("accepted");

    const formerAssignee = await app.inject({
      method: "POST", url: `/api/tickets/${testTicketId}/status`,
      headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf },
      payload: { status: "completed", result: "Completed by former assignee" }
    });
    expect(formerAssignee.statusCode).toBe(403);

    const completed = await app.inject({
      method: "POST", url: `/api/tickets/${testTicketId}/status`,
      headers: { cookie: recipientCookie, "x-csrf-token": recipientCsrf },
      payload: { status: "completed", result: "Access control panel tested successfully" }
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json().status).toBe("completed");

    const finalDetails = await app.inject({
      method: "GET", url: `/api/tickets/${testTicketId}`,
      headers: { cookie: recipientCookie }
    });
    expect(finalDetails.statusCode).toBe(200);
    expect(finalDetails.json().ticket.result).toBe("Access control panel tested successfully");
    expect(finalDetails.json().history.some((event: { action: string }) => event.action === "transferred")).toBe(true);

    const recipientNotifications = await app.inject({ method: "GET", url: "/api/notifications", headers: { cookie: recipientCookie } });
    expect(recipientNotifications.statusCode).toBe(200);
    expect(recipientNotifications.json().notifications.some((item: { kind: string }) => item.kind === "transfer_request")).toBe(true);
    const formerNotifications = await app.inject({ method: "GET", url: "/api/notifications", headers: { cookie: employeeCookie } });
    expect(formerNotifications.json().notifications.some((item: { kind: string }) => item.kind === "transfer_accepted")).toBe(true);
  });

  it("serializes concurrent terminal ticket updates", async () => {
    const created = await app.inject({ method: "POST", url: "/api/tickets", headers: { cookie: sessionCookie, "x-csrf-token": csrfToken }, payload: { clientId: testClientId, objectId: testObjectId, source: "phone", description: "Concurrent update check" } });
    expect(created.statusCode).toBe(201);
    const id = created.json().ticket.id;
    const claim = await app.inject({ method: "POST", url: `/api/tickets/${id}/claim`, headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf } });
    expect(claim.statusCode).toBe(200);
    const start = await app.inject({ method: "POST", url: `/api/tickets/${id}/status`, headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf }, payload: { status: "in_progress" } });
    expect(start.statusCode).toBe(200);
    const results = await Promise.all([
      app.inject({ method: "POST", url: `/api/tickets/${id}/status`, headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf }, payload: { status: "completed", result: "Finished" } }),
      app.inject({ method: "POST", url: `/api/tickets/${id}/status`, headers: { cookie: sessionCookie, "x-csrf-token": csrfToken }, payload: { status: "cancelled" } })
    ]);
    expect(results.map((result) => result.statusCode).sort()).toEqual([200, 409]);
  });

  it("allows only one concurrent employee claim and one concurrent status transition", async () => {
    const invited = await app.inject({
      method: "POST", url: "/api/users",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { firstName: "Сергей", lastName: "Гонка", role: "employee" }
    });
    expect(invited.statusCode).toBe(201);
    const activation = await app.inject({
      method: "POST", url: "/api/auth/activate",
      payload: { code: invited.json().activationCode, password: "race-pass", repeatPassword: "race-pass" }
    });
    expect(activation.statusCode).toBe(200);
    const login = await app.inject({
      method: "POST", url: "/api/auth/login",
      payload: { username: invited.json().user.username, password: "race-pass" }
    });
    expect(login.statusCode).toBe(200);
    const cookieHeader = login.headers["set-cookie"];
    const secondEmployeeCookie = (Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader ?? "").split(";")[0] ?? "";
    const secondEmployeeCsrf = login.json().csrfToken;

    const created = await app.inject({
      method: "POST", url: "/api/tickets",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { clientId: testClientId, objectId: testObjectId, source: "phone", priority: "normal", description: "Concurrent claim test", equipmentRequired: false }
    });
    expect(created.statusCode).toBe(201);
    const ticketId = created.json().ticket.id;

    const claims = await Promise.all([
      app.inject({
        method: "POST", url: `/api/tickets/${ticketId}/claim`,
        headers: { cookie: employeeCookie, "x-csrf-token": employeeCsrf }
      }),
      app.inject({
        method: "POST", url: `/api/tickets/${ticketId}/claim`,
        headers: { cookie: secondEmployeeCookie, "x-csrf-token": secondEmployeeCsrf }
      })
    ]);
    expect(claims.map((response) => response.statusCode).sort()).toEqual([200, 409]);

    const winnerIndex = claims.findIndex((response) => response.statusCode === 200);
    const winnerCookie = winnerIndex === 0 ? employeeCookie : secondEmployeeCookie;
    const winnerCsrf = winnerIndex === 0 ? employeeCsrf : secondEmployeeCsrf;
    const transitions = await Promise.all([
      app.inject({
        method: "POST", url: `/api/tickets/${ticketId}/status`,
        headers: { cookie: winnerCookie, "x-csrf-token": winnerCsrf },
        payload: { status: "in_progress" }
      }),
      app.inject({
        method: "POST", url: `/api/tickets/${ticketId}/status`,
        headers: { cookie: winnerCookie, "x-csrf-token": winnerCsrf },
        payload: { status: "in_progress" }
      })
    ]);
    expect(transitions.map((response) => response.statusCode).sort()).toEqual([200, 409]);

    const details = await app.inject({
      method: "GET", url: `/api/tickets/${ticketId}`,
      headers: { cookie: sessionCookie }
    });
    expect(details.statusCode).toBe(200);
    expect(details.json().ticket.status).toBe("in_progress");
  });

  it("moves a client and its object to trash and restores their prior active state", async () => {
    const createdClient = await app.inject({
      method: "POST", url: "/api/clients",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { type: "organization", name: "Trash test client" }
    });
    expect(createdClient.statusCode).toBe(201);
    const clientId = createdClient.json().client.id;
    const createdObject = await app.inject({
      method: "POST", url: "/api/objects",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken },
      payload: { clientId, name: "Trash test object", address: "Test street 1" }
    });
    expect(createdObject.statusCode).toBe(201);
    const objectId = createdObject.json().object.id;

    const moved = await app.inject({
      method: "DELETE", url: "/api/clients/" + clientId,
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken }
    });
    expect(moved.statusCode).toBe(200);
    const activeClients = await app.inject({ method: "GET", url: "/api/clients", headers: { cookie: sessionCookie } });
    expect(activeClients.json().clients.some((item: { id: string }) => item.id === clientId)).toBe(false);
    const trash = await app.inject({ method: "GET", url: "/api/trash", headers: { cookie: sessionCookie } });
    expect(trash.statusCode).toBe(200);
    expect(trash.json().items.some((item: { id: string }) => item.id === clientId)).toBe(true);
    expect(trash.json().items.some((item: { id: string }) => item.id === objectId)).toBe(true);

    const restored = await app.inject({
      method: "POST", url: "/api/trash/client/" + clientId + "/restore",
      headers: { cookie: sessionCookie, "x-csrf-token": csrfToken }
    });
    expect(restored.statusCode).toBe(200);
    const visibleAgain = await app.inject({ method: "GET", url: "/api/objects", headers: { cookie: sessionCookie } });
    expect(visibleAgain.json().objects.some((item: { id: string }) => item.id === objectId)).toBe(true);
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
