import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { pool } from "../../infrastructure/database.js";
import { requireRoles } from "../auth/routes.js";

type Actor = { id: string; role: "admin" | "manager" | "dispatcher" | "employee" };
const actorOf = (request: FastifyRequest) => (request as FastifyRequest & { authSession: Actor }).authSession;
const idSchema = z.object({ id: z.string().uuid() });
const listSchema = z.object({ search: z.string().trim().max(120).optional().default(""), limit: z.coerce.number().int().min(1).max(100).optional().default(50), offset: z.coerce.number().int().min(0).max(10000).optional().default(0) });
const clientCreateSchema = z.object({
  type: z.enum(["organization", "individual"]), name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(40).nullable().optional(), email: z.string().trim().email().max(254).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional()
});
const clientUpdateSchema = z.object({
  type: z.enum(["organization", "individual"]).optional(), name: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().max(40).nullable().optional(), email: z.string().trim().email().max(254).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(), isActive: z.boolean().optional()
});
const contactSchema = z.object({
  fullName: z.string().trim().min(1).max(160), position: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(), email: z.string().trim().email().max(254).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional()
});
const objectCreateSchema = z.object({
  clientId: z.string().uuid(), name: z.string().trim().min(1).max(200), address: z.string().trim().min(1).max(500),
  entrance: z.string().trim().max(80).nullable().optional(), floor: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional()
});

const objectContactCreateSchema = z.object({
  fullName: z.string().trim().min(1).max(160),
  position: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  secondaryPhone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  isPrimary: z.boolean().optional().default(false)
});
const objectContactUpdateSchema = objectContactCreateSchema.partial();

const objectAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(["image/jpeg","image/png","image/webp","application/pdf"]),
  dataBase64: z.string().min(1).max(1500000)
});
const objectUpdateSchema = z.object({
  clientId: z.string().uuid().optional(), name: z.string().trim().min(1).max(200).optional(),
  address: z.string().trim().min(1).max(500).optional(), entrance: z.string().trim().max(80).nullable().optional(),
  floor: z.string().trim().max(80).nullable().optional(), notes: z.string().trim().max(5000).nullable().optional(),
  isActive: z.boolean().optional()
});
function decodeObjectAttachment(dataBase64: string, mimeType: string): Buffer | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) return null;
  const data = Buffer.from(dataBase64, "base64");
  if (data.length === 0 || data.length > 1_048_576) return null;
  const signatures: Record<string, (file: Buffer) => boolean> = {
    "image/png": (file) => file.length >= 8 && file.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
    "image/jpeg": (file) => file.length >= 3 && file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff,
    "image/webp": (file) => file.length >= 12 && file.toString("ascii", 0, 4) === "RIFF" && file.toString("ascii", 8, 12) === "WEBP",
    "application/pdf": (file) => file.length >= 5 && file.toString("ascii", 0, 5) === "%PDF-"
  };
  return signatures[mimeType]?.(data) ? data : null;
}
async function writeAudit(actorId: string, action: string, entityType: string, entityId: string, details: object = {}) {
  await pool.query("INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5)", [actorId,action,entityType,entityId,JSON.stringify(details)]);
}
function dynamicUpdate(data: Record<string, unknown>, columns: Record<string, string>, id: string) {
  const values: unknown[]=[]; const sets: string[]=[];
  for (const [key,value] of Object.entries(data)) { const column=columns[key]; if(!column)continue; values.push(value); sets.push(`${column}=$${values.length}`); }
  values.push(id); return {values,sql:sets.join(",")};
}
export async function registerClientObjectRoutes(app: FastifyInstance): Promise<void> {
  const access={preHandler:requireRoles("admin","manager","dispatcher")};
  app.get("/api/clients",access,async(request,reply)=>{
    const parsed=listSchema.safeParse(request.query); if(!parsed.success)return reply.code(400).send({error:"invalid_query"});
    const {search,limit,offset}=parsed.data;
    const result=await pool.query(
      `SELECT c.id,c.client_type AS type,c.name,c.phone,c.email,c.notes,c.is_active AS "isActive",c.created_at AS "createdAt",
              count(DISTINCT o.id)::int AS "objectsCount",count(DISTINCT cc.id)::int AS "contactsCount"
         FROM clients c LEFT JOIN service_objects o ON o.client_id=c.id AND o.is_active=true
         LEFT JOIN client_contacts cc ON cc.client_id=c.id
        WHERE c.is_active=true AND ($1='' OR c.name ILIKE '%'||$1||'%' OR coalesce(c.phone,'') ILIKE '%'||$1||'%' OR coalesce(c.email,'') ILIKE '%'||$1||'%')
        GROUP BY c.id ORDER BY c.name LIMIT $2 OFFSET $3`,[search,limit,offset]);
    return {clients:result.rows};
  });
  app.post("/api/clients",access,async(request,reply)=>{
    const parsed=clientCreateSchema.safeParse(request.body); if(!parsed.success)return reply.code(400).send({error:"invalid_input",details:parsed.error.flatten()});
    const d=parsed.data; const actor=actorOf(request);
    const result=await pool.query(
      `INSERT INTO clients(client_type,name,phone,email,notes,created_by) VALUES($1,$2,$3,$4,$5,$6)
       RETURNING id,client_type AS type,name,phone,email,notes,is_active AS "isActive",created_at AS "createdAt"`,
      [d.type,d.name,d.phone??null,d.email??null,d.notes??null,actor.id]);
    await writeAudit(actor.id,"client.created","client",result.rows[0].id,{type:d.type,name:d.name});
    return reply.code(201).send({client:result.rows[0]});
  });
  app.get("/api/clients/:id",access,async(request,reply)=>{
    const params=idSchema.safeParse(request.params); if(!params.success)return reply.code(400).send({error:"invalid_id"});
    const client=await pool.query(`SELECT id,client_type AS type,name,phone,email,notes,is_active AS "isActive",created_at AS "createdAt" FROM clients WHERE id=$1`,[params.data.id]);
    if(!client.rowCount)return reply.code(404).send({error:"client_not_found"});
    const [contacts,objects]=await Promise.all([
      pool.query(`SELECT id,full_name AS "fullName",position,phone,email,notes,created_at AS "createdAt" FROM client_contacts WHERE client_id=$1 ORDER BY full_name`,[params.data.id]),
      pool.query(
        `SELECT o.id,o.name,o.address,o.entrance,o.floor,o.notes,o.is_active AS "isActive",o.created_at AS "createdAt",
                COALESCE(json_agg(json_build_object(
                  'id',oc.id,'fullName',oc.full_name,'position',oc.position,'phone',oc.phone,
                  'secondaryPhone',oc.secondary_phone,'email',oc.email,'notes',oc.notes,'isPrimary',oc.is_primary
                ) ORDER BY oc.is_primary DESC,oc.full_name) FILTER (WHERE oc.id IS NOT NULL),'[]'::json) AS contacts
           FROM service_objects o LEFT JOIN object_contacts oc ON oc.object_id=o.id
          WHERE o.client_id=$1 GROUP BY o.id ORDER BY o.name`,
        [params.data.id]
      )
    ]);
    return {client:client.rows[0],contacts:contacts.rows,objects:objects.rows};
  });
  app.patch("/api/clients/:id",access,async(request,reply)=>{
    const params=idSchema.safeParse(request.params); const parsed=clientUpdateSchema.safeParse(request.body);
    if(!params.success||!parsed.success||Object.keys(parsed.data).length===0)return reply.code(400).send({error:"invalid_input"});
    const update=dynamicUpdate(parsed.data,{type:"client_type",name:"name",phone:"phone",email:"email",notes:"notes",isActive:"is_active"},params.data.id);
    const result=await pool.query(`UPDATE clients SET ${update.sql},updated_at=now() WHERE id=$${update.values.length} RETURNING id,client_type AS type,name,phone,email,notes,is_active AS "isActive",updated_at AS "updatedAt"`,update.values);
    if(!result.rowCount)return reply.code(404).send({error:"client_not_found"});
    await writeAudit(actorOf(request).id,"client.updated","client",params.data.id,parsed.data); return {client:result.rows[0]};
  });
  app.post("/api/clients/:id/contacts",access,async(request,reply)=>{
    const params=idSchema.safeParse(request.params); const parsed=contactSchema.safeParse(request.body);
    if(!params.success||!parsed.success)return reply.code(400).send({error:"invalid_input"});
    const exists=await pool.query("SELECT 1 FROM clients WHERE id=$1 AND is_active=true",[params.data.id]);
    if(!exists.rowCount)return reply.code(404).send({error:"client_not_found"});
    const d=parsed.data; const result=await pool.query(
      `INSERT INTO client_contacts(client_id,full_name,position,phone,email,notes) VALUES($1,$2,$3,$4,$5,$6)
       RETURNING id,full_name AS "fullName",position,phone,email,notes,created_at AS "createdAt"`,
      [params.data.id,d.fullName,d.position??null,d.phone??null,d.email??null,d.notes??null]);
    await writeAudit(actorOf(request).id,"client.contact_created","client",params.data.id,{contactId:result.rows[0].id});
    return reply.code(201).send({contact:result.rows[0]});
  });
  app.get("/api/objects",access,async(request,reply)=>{
    const querySchema=listSchema.extend({clientId:z.string().uuid().optional()}); const parsed=querySchema.safeParse(request.query);
    if(!parsed.success)return reply.code(400).send({error:"invalid_query"});
    const {search,limit,offset,clientId}=parsed.data;
    const result=await pool.query(
      `SELECT o.id,o.client_id AS "clientId",o.name,o.address,o.entrance,o.floor,o.notes,o.is_active AS "isActive",o.created_at AS "createdAt",
              c.name AS "clientName",c.client_type AS "clientType"
         FROM service_objects o JOIN clients c ON c.id=o.client_id
        WHERE o.is_active=true AND c.is_active=true AND ($1='' OR o.name ILIKE '%'||$1||'%' OR o.address ILIKE '%'||$1||'%' OR c.name ILIKE '%'||$1||'%')
          AND ($2::uuid IS NULL OR o.client_id=$2) ORDER BY o.name LIMIT $3 OFFSET $4`,[search,clientId??null,limit,offset]);
    return {objects:result.rows};
  });
  app.post("/api/objects",access,async(request,reply)=>{
    const parsed=objectCreateSchema.safeParse(request.body); if(!parsed.success)return reply.code(400).send({error:"invalid_input",details:parsed.error.flatten()});
    const d=parsed.data; const actor=actorOf(request);
    const client=await pool.query("SELECT 1 FROM clients WHERE id=$1 AND is_active=true",[d.clientId]);
    if(!client.rowCount)return reply.code(400).send({error:"client_not_found_or_inactive"});
    const result=await pool.query(
      `INSERT INTO service_objects(client_id,name,address,entrance,floor,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)
       RETURNING id,client_id AS "clientId",name,address,entrance,floor,notes,is_active AS "isActive",created_at AS "createdAt"`,
      [d.clientId,d.name,d.address,d.entrance??null,d.floor??null,d.notes??null,actor.id]);
    await writeAudit(actor.id,"object.created","object",result.rows[0].id,{clientId:d.clientId,name:d.name});
    return reply.code(201).send({object:result.rows[0]});
  });
  app.get("/api/objects/:id",access,async(request,reply)=>{
    const params=idSchema.safeParse(request.params); if(!params.success)return reply.code(400).send({error:"invalid_id"});
    const result=await pool.query(
      `SELECT o.id,o.client_id AS "clientId",c.name AS "clientName",o.name,o.address,o.entrance,o.floor,o.notes,o.is_active AS "isActive",o.created_at AS "createdAt"
         FROM service_objects o JOIN clients c ON c.id=o.client_id WHERE o.id=$1`,[params.data.id]);
    if(!result.rowCount)return reply.code(404).send({error:"object_not_found"}); return {object:result.rows[0]};
  });
  app.get("/api/objects/:id/attachments", access, async (request, reply) => {
    const params = idSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_id" });
    const object = await pool.query("SELECT 1 FROM service_objects WHERE id=$1", [params.data.id]);
    if (!object.rowCount) return reply.code(404).send({ error: "object_not_found" });
    const result = await pool.query(
      `SELECT a.id,a.file_name AS "fileName",a.mime_type AS "mimeType",a.file_size AS "fileSize",
              a.created_at AS "createdAt",u.first_name||' '||u.last_name AS "uploadedBy"
         FROM object_attachments a LEFT JOIN users u ON u.id=a.uploaded_by
        WHERE a.object_id=$1 ORDER BY a.created_at DESC`,
      [params.data.id]
    );
    return { attachments: result.rows };
  });
  app.post("/api/objects/:id/attachments", access, async (request, reply) => {
    const params = idSchema.safeParse(request.params);
    const parsed = objectAttachmentSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const object = await pool.query("SELECT 1 FROM service_objects WHERE id=$1 AND is_active=true", [params.data.id]);
    if (!object.rowCount) return reply.code(404).send({ error: "object_not_found" });
    const data = decodeObjectAttachment(parsed.data.dataBase64, parsed.data.mimeType);
    if (!data) return reply.code(400).send({ error: "file_type_or_size_invalid" });
    const fileName = parsed.data.fileName.replace(/[\r\n"]/g, "_");
    const result = await pool.query(
      `INSERT INTO object_attachments(object_id,uploaded_by,file_name,mime_type,file_size,file_data)
       VALUES($1,$2,$3,$4,$5,$6)
       RETURNING id,file_name AS "fileName",mime_type AS "mimeType",file_size AS "fileSize",created_at AS "createdAt"`,
      [params.data.id, actorOf(request).id, fileName, parsed.data.mimeType, data.length, data]
    );
    await writeAudit(actorOf(request).id, "object.attachment_uploaded", "object", params.data.id, { attachmentId: result.rows[0].id, fileName });
    return reply.code(201).send({ attachment: result.rows[0] });
  });
  app.get("/api/object-attachments/:id", access, async (request, reply) => {
    const params = idSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_id" });
    const result = await pool.query(
      "SELECT file_name,mime_type,file_data FROM object_attachments WHERE id=$1",
      [params.data.id]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "attachment_not_found" });
    const file = result.rows[0] as { file_name: string; mime_type: string; file_data: Buffer };
    const safeName = file.file_name.replace(/[\r\n"]/g, "_");
    return reply
      .header("content-disposition", `attachment; filename="document"; filename*=UTF-8''${encodeURIComponent(safeName)}`)
      .header("x-content-type-options", "nosniff")
      .type(file.mime_type)
      .send(file.file_data);
  });
  app.patch("/api/objects/:id",access,async(request,reply)=>{
    const params=idSchema.safeParse(request.params); const parsed=objectUpdateSchema.safeParse(request.body);
    if(!params.success||!parsed.success||Object.keys(parsed.data).length===0)return reply.code(400).send({error:"invalid_input"});
    if(parsed.data.clientId){const client=await pool.query("SELECT 1 FROM clients WHERE id=$1 AND is_active=true",[parsed.data.clientId]);if(!client.rowCount)return reply.code(400).send({error:"client_not_found_or_inactive"});}
    const update=dynamicUpdate(parsed.data,{clientId:"client_id",name:"name",address:"address",entrance:"entrance",floor:"floor",notes:"notes",isActive:"is_active"},params.data.id);
    const result=await pool.query(`UPDATE service_objects SET ${update.sql},updated_at=now() WHERE id=$${update.values.length} RETURNING id,client_id AS "clientId",name,address,entrance,floor,notes,is_active AS "isActive",updated_at AS "updatedAt"`,update.values);
    if(!result.rowCount)return reply.code(404).send({error:"object_not_found"});
    await writeAudit(actorOf(request).id,"object.updated","object",params.data.id,parsed.data); return {object:result.rows[0]};
  });

  app.get("/api/objects/:id/contacts", access, async (request, reply) => {
    const params = idSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_id" });
    const object = await pool.query("SELECT 1 FROM service_objects WHERE id=$1", [params.data.id]);
    if (!object.rowCount) return reply.code(404).send({ error: "object_not_found" });
    const result = await pool.query(
      `SELECT id,full_name AS "fullName",position,phone,secondary_phone AS "secondaryPhone",
              email,notes,is_primary AS "isPrimary",created_at AS "createdAt"
         FROM object_contacts WHERE object_id=$1 ORDER BY is_primary DESC,full_name`,
      [params.data.id]
    );
    return { contacts: result.rows };
  });

  app.post("/api/objects/:id/contacts", access, async (request, reply) => {
    const params = idSchema.safeParse(request.params);
    const parsed = objectContactCreateSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "invalid_input" });
    const d = parsed.data;
    const db = await pool.connect();
    let contact: Record<string, unknown> | undefined;
    try {
      await db.query("BEGIN");
      const object = await db.query("SELECT id FROM service_objects WHERE id=$1 AND is_active=true FOR UPDATE", [params.data.id]);
      if (!object.rowCount) {
        await db.query("ROLLBACK");
        return reply.code(404).send({ error: "object_not_found" });
      }
      if (d.isPrimary) await db.query("UPDATE object_contacts SET is_primary=false,updated_at=now() WHERE object_id=$1", [params.data.id]);
      const result = await db.query(
        `INSERT INTO object_contacts(object_id,full_name,position,phone,secondary_phone,email,notes,is_primary)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id,full_name AS "fullName",position,phone,secondary_phone AS "secondaryPhone",
                   email,notes,is_primary AS "isPrimary",created_at AS "createdAt"`,
        [params.data.id,d.fullName,d.position??null,d.phone??null,d.secondaryPhone??null,d.email??null,d.notes??null,d.isPrimary]
      );
      contact = result.rows[0];
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      db.release();
    }
    await writeAudit(actorOf(request).id, "object.contact_created", "object", params.data.id, { contactId: contact?.["id"] });
    return reply.code(201).send({ contact });
  });

  app.patch("/api/objects/:id/contacts/:contactId", access, async (request, reply) => {
    const params = z.object({ id: z.string().uuid(), contactId: z.string().uuid() }).safeParse(request.params);
    const parsed = objectContactUpdateSchema.safeParse(request.body);
    if (!params.success || !parsed.success || Object.keys(parsed.data).length === 0) return reply.code(400).send({ error: "invalid_input" });
    const d = parsed.data;
    const db = await pool.connect();
    let contact: Record<string, unknown> | undefined;
    try {
      await db.query("BEGIN");
      const object = await db.query("SELECT id FROM service_objects WHERE id=$1 AND is_active=true FOR UPDATE", [params.data.id]);
      if (!object.rowCount) {
        await db.query("ROLLBACK");
        return reply.code(404).send({ error: "object_not_found" });
      }
      const existing = await db.query("SELECT id FROM object_contacts WHERE id=$1 AND object_id=$2", [params.data.contactId,params.data.id]);
      if (!existing.rowCount) {
        await db.query("ROLLBACK");
        return reply.code(404).send({ error: "contact_not_found" });
      }
      if (d.isPrimary === true) await db.query("UPDATE object_contacts SET is_primary=false,updated_at=now() WHERE object_id=$1 AND id<>$2", [params.data.id,params.data.contactId]);
      const update = dynamicUpdate(d as Record<string, unknown>, {
        fullName:"full_name",position:"position",phone:"phone",secondaryPhone:"secondary_phone",
        email:"email",notes:"notes",isPrimary:"is_primary"
      }, params.data.contactId);
      const result = await db.query(
        `UPDATE object_contacts SET ${update.sql},updated_at=now()
          WHERE id=$${update.values.length} AND object_id=$${update.values.length+1}
          RETURNING id,full_name AS "fullName",position,phone,secondary_phone AS "secondaryPhone",
                    email,notes,is_primary AS "isPrimary",updated_at AS "updatedAt"`,
        [...update.values,params.data.id]
      );
      contact = result.rows[0];
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      db.release();
    }
    await writeAudit(actorOf(request).id, "object.contact_updated", "object", params.data.id, { contactId: params.data.contactId });
    return { contact };
  });

  app.delete("/api/objects/:id/contacts/:contactId", access, async (request, reply) => {
    const params = z.object({ id: z.string().uuid(), contactId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_id" });
    const result = await pool.query(
      "DELETE FROM object_contacts WHERE id=$1 AND object_id=$2 RETURNING full_name AS \"fullName\"",
      [params.data.contactId,params.data.id]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "contact_not_found" });
    await writeAudit(actorOf(request).id, "object.contact_deleted", "object", params.data.id, { contactId: params.data.contactId, fullName: result.rows[0].fullName });
    return { success: true };
  });
}
