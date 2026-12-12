import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import { initializeDatabase, pool } from "./infrastructure/database.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerUserRoutes } from "./modules/users/routes.js";
import { registerClientObjectRoutes } from "./modules/clients/routes.js";
import { registerTicketRoutes } from "./modules/tickets/routes.js";
import { registerSettingsRoutes } from "./modules/settings/routes.js";
import { registerTrashRoutes } from "./modules/trash/routes.js";
import { startRetentionMaintenance } from "./infrastructure/retention.js";

const app = Fastify({
  logger: true,
  trustProxy: true,
  bodyLimit: 2 * 1024 * 1024
});

await app.register(helmet);
await app.register(cors, {
  origin: process.env.WEB_ORIGIN?.split(",") ?? false,
  credentials: true
});
await app.register(cookie);

app.get("/health/live", async () => ({ status: "ok" }));
app.get("/health/ready", async (_request, reply) => {
  try {
    await pool.query("SELECT 1");
    return { status: "ok", checks: { api: "ok", database: "ok" } };
  } catch {
    return reply.code(503).send({ status: "error", checks: { api: "ok", database: "unavailable" } });
  }
});

await initializeDatabase();
await registerAuthRoutes(app);
await registerUserRoutes(app);
await registerClientObjectRoutes(app);
await registerTicketRoutes(app);
await registerSettingsRoutes(app);
await registerTrashRoutes(app);
startRetentionMaintenance(app.log);

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  await pool.end();
  process.exit(1);
}
