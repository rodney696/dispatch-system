import { pool } from "./database.js";

const BATCH_SIZE = 500;
const MAX_BATCHES_PER_TABLE = 10;
const TRASH_DAYS = 30;
const LOCK_ID = 73190422;

async function deleteExpired(client: import("pg").PoolClient, table: "tickets" | "service_objects" | "clients"): Promise<number> {
  let total = 0;
  for (let batch = 0; batch < MAX_BATCHES_PER_TABLE; batch += 1) {
    const entityType = table === "service_objects" ? "object" : table === "tickets" ? "ticket" : "client";
    const sql = "WITH doomed AS (SELECT id FROM " + table + " WHERE deleted_at IS NOT NULL AND deleted_at < now() - ($1::int * interval '1 day') ORDER BY deleted_at LIMIT $2 FOR UPDATE SKIP LOCKED), removed AS (DELETE FROM " + table + " target USING doomed WHERE target.id = doomed.id RETURNING target.id) INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) SELECT NULL,'retention.purged',$3,id,jsonb_build_object('reason','trash_expired','trashDays',$1) FROM removed RETURNING entity_id AS id";
    const result = await client.query<{ id: string }>(sql, [TRASH_DAYS, BATCH_SIZE, entityType]);
    total += result.rowCount ?? 0;
    if ((result.rowCount ?? 0) < BATCH_SIZE) break;
  }
  return total;
}

export async function runRetentionMaintenance(): Promise<{ archived: number; purged: number }> {
  const client = await pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1) AS locked", [LOCK_ID]);
    locked = lock.rows[0]?.locked === true;
    if (!locked) return { archived: 0, purged: 0 };
    await client.query("BEGIN");
    const setting = await client.query<{ value: unknown }>("SELECT value FROM system_settings WHERE key='retention_days'");
    const raw = setting.rows[0]?.value;
    const parsed = typeof raw === "number" ? raw : Number(typeof raw === "string" ? raw : 365);
    const retentionDays = Number.isInteger(parsed) && parsed >= 30 && parsed <= 3650 ? parsed : 365;
    const archived = await client.query<{ id: string }>("WITH due AS (SELECT id FROM tickets WHERE deleted_at IS NULL AND status IN ('completed','cancelled') AND coalesce(completed_at,cancelled_at,updated_at) < now() - ($1::int * interval '1 day') ORDER BY coalesce(completed_at,cancelled_at,updated_at) LIMIT $2 FOR UPDATE SKIP LOCKED), moved AS (UPDATE tickets t SET deleted_at=now(),deleted_by=NULL FROM due WHERE t.id=due.id RETURNING t.id) INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) SELECT NULL,'retention.moved_to_trash','ticket',id,jsonb_build_object('retentionDays',$1) FROM moved RETURNING entity_id AS id", [retentionDays, BATCH_SIZE]);
    const purgedTickets = await deleteExpired(client, "tickets");
    const purgedObjects = await deleteExpired(client, "service_objects");
    const purgedClients = await deleteExpired(client, "clients");
    await client.query("COMMIT");
    return { archived: archived.rowCount ?? 0, purged: purgedTickets + purgedObjects + purgedClients };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]).catch(() => undefined);
    client.release();
  }
}

export function startRetentionMaintenance(logger: { info: (data: unknown, message?: string) => void; error: (data: unknown, message?: string) => void }): void {
  const run = async () => {
    try {
      const result = await runRetentionMaintenance();
      if (result.archived || result.purged) logger.info(result, "Retention maintenance completed");
    } catch (error) {
      logger.error(error, "Retention maintenance failed");
    }
  };
  void run();
  const timer = setInterval(() => void run(), 6 * 60 * 60 * 1000);
  timer.unref();
}
