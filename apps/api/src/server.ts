import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";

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

app.get("/health/live", async () => ({ status: "ok" }));

app.get("/health/ready", async (_request, reply) => {
  // Database readiness is added with the database plugin.
  return reply.code(200).send({ status: "ok", checks: { api: "ok" } });
});

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
