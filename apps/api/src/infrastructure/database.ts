import { Pool } from "pg";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = path.resolve(here, "../../../../database/migrations");

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000
});

export async function initializeDatabase(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(73190421)");
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const files = (await readdir(migrationsDirectory))
      .filter((name) => name.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const version = file.replace(/\.sql$/, "");
      const alreadyApplied = await client.query(
        "SELECT 1 FROM schema_migrations WHERE version = $1",
        [version]
      ).catch((error: unknown) => {
        if ((error as { code?: string }).code === "42P01") return { rowCount: 0 };
        throw error;
      });
      if (alreadyApplied.rowCount) continue;

      const sql = await readFile(path.join(migrationsDirectory, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations(version) VALUES ($1) ON CONFLICT DO NOTHING",
          [version]
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }

    const count = await client.query<{ count: string }>("SELECT count(*)::text AS count FROM users");
    if (count.rows[0]?.count === "0") {
      const passwordHash = await bcrypt.hash(process.env.INITIAL_ADMIN_PASSWORD ?? "admin", 12);
      await client.query(
        `INSERT INTO users (username, password_hash, first_name, last_name, role, is_active, must_change_password)
         VALUES ('admin', $1, 'Системный', 'администратор', 'admin', true, true)
         ON CONFLICT (username) DO NOTHING`,
        [passwordHash]
      );
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(73190421)").catch(() => undefined);
    client.release();
  }
}
