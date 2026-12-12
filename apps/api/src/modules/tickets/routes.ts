import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { pool } from "../../infrastructure/database.js";
import { requireRoles } from "../auth/routes.js";
type Role="admin"|"manager"|"dispatcher"|"employee";
type Actor={id:string;role:Role};
const actor=(r:FastifyRequest)=>(r as FastifyRequest&{authSession:Actor}).authSession;
const id=z.object({id:z.string().uuid()});
const create=z.object({clientId:z.string().uuid(),objectId:z.string().uuid(),contactId:z.string().uuid().nullable().optional(),source:z.enum(["phone","email","employee"]),priority:z.enum(["low","normal","high","urgent"]).default("normal"),description:z.string().trim().min(3).max(10000),dispatcherComment:z.string().max(5000).nullable().optional(),equipmentRequired:z.boolean().default(false)});
const statusLabels={new:"Новая",accepted:"Принята",in_progress:"В работе",waiting_equipment:"Ожидает оборудование",completed:"Выполнена",cancelled:"Отменена"};
async function history(ticketId:string,actorId:string,action:string,from:string|null,to:string|null,details:object={}){await pool.query("INSERT INTO ticket_history(ticket_id,actor_id,action,from_status,to_status,details) VALUES($1,$2,$3,$4,$5,$6)",[ticketId,actorId,action,from,to,JSON.stringify(details)]);}
async function notify(userId:string,ticketId:string,kind:string,title:string,body=""){await pool.query("INSERT INTO notifications(user_id,ticket_id,kind,title,body) VALUES($1,$2,$3,$4,$5)",[userId,ticketId,kind,title,body]);}
export async function registerTicketRoutes(app:FastifyInstance){
 const staff={preHandler:requireRoles("admin","manager","dispatcher")};
 const signedIn={preHandler:requireRoles("admin","manager","dispatcher","employee")};
 app.get("/api/tickets",signedIn,async(req,reply)=>{
  const q=z.object({scope:z.enum(["all","free","mine"]).default("all"),status:z.string().optional(),search:z.string().max(120).default("")}).safeParse(req.query);
  if(!q.success)return reply.code(400).send({error:"invalid_query"});
  const a=actor(req);const mine=q.data.scope==="mine"||a.role==="employee";
  const result=await pool.query(`SELECT t.id,t.ticket_number AS "ticketNumber",t.client_id AS "clientId",c.name AS "clientName",t.object_id AS "objectId",o.name AS "objectName",o.address,t.source,t.priority,t.status,t.description,t.dispatcher_comment AS "dispatcherComment",t.assigned_to AS "assignedTo",u.first_name||' '||u.last_name AS "assigneeName",t.equipment_required AS "equipmentRequired",t.equipment_received AS "equipmentReceived",t.created_at AS "createdAt",t.updated_at AS "updatedAt"
   FROM tickets t JOIN clients c ON c.id=t.client_id JOIN service_objects o ON o.id=t.object_id LEFT JOIN users u ON u.id=t.assigned_to
   WHERE ($1::boolean=false OR t.assigned_to=$2 OR t.status='new')
   AND ($3::text IS NULL OR t.status=$3) AND ($4='' OR t.description ILIKE '%'||$4||'%' OR c.name ILIKE '%'||$4||'%' OR o.name ILIKE '%'||$4||'%' OR t.ticket_number::text ILIKE '%'||$4||'%')
   AND ($5::text<>'free' OR (t.status='new' AND t.assigned_to IS NULL))
   ORDER BY CASE WHEN t.status='new' THEN 0 ELSE 1 END,t.created_at DESC LIMIT 200`,
   [mine,a.id,q.data.status??null,q.data.search,q.data.scope]);
  return {tickets:result.rows};
 });
 app.post("/api/tickets",staff,async(req,reply)=>{
  const p=create.safeParse(req.body);if(!p.success)return reply.code(400).send({error:"invalid_input",details:p.error.flatten()});
  const d=p.data,a=actor(req);
  const object=await pool.query("SELECT client_id FROM service_objects WHERE id=$1 AND is_active=true",[d.objectId]);
  if(!object.rowCount||object.rows[0].client_id!==d.clientId)return reply.code(400).send({error:"object_client_mismatch"});
  if(d.contactId){const contact=await pool.query("SELECT 1 FROM client_contacts WHERE id=$1 AND client_id=$2",[d.contactId,d.clientId]);if(!contact.rowCount)return reply.code(400).send({error:"contact_not_found"});}
  const result=await pool.query(`INSERT INTO tickets(client_id,object_id,contact_id,source,priority,description,dispatcher_comment,created_by,equipment_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,ticket_number AS "ticketNumber",status,created_at AS "createdAt"`,[d.clientId,d.objectId,d.contactId??null,d.source,d.priority,d.description,d.dispatcherComment??null,a.id,d.equipmentRequired]);
  const t=result.rows[0];await history(t.id,a.id,"created",null,"new",{ticketNumber:t.ticketNumber});
  const employees=await pool.query("SELECT id FROM users WHERE role IN ('admin','manager','dispatcher') AND is_active=true AND id<>$1",[a.id]);
  for(const u of employees.rows)await notify(u.id,t.id,"ticket_created",`Новая заявка №${t.ticketNumber}`,d.description.slice(0,160));
  return reply.code(201).send({ticket:t});
 });
 app.get("/api/tickets/:id",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});
  const a=actor(req);
  const result=await pool.query(`SELECT t.*,t.ticket_number AS "ticketNumber",t.client_id AS "clientId",c.name AS "clientName",t.object_id AS "objectId",o.name AS "objectName",o.address,t.assigned_to AS "assignedTo",u.first_name||' '||u.last_name AS "assigneeName",t.created_at AS "createdAt",t.updated_at AS "updatedAt" FROM tickets t JOIN clients c ON c.id=t.client_id JOIN service_objects o ON o.id=t.object_id LEFT JOIN users u ON u.id=t.assigned_to WHERE t.id=$1`,[p.data.id]);
  if(!result.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  const ticket=result.rows[0];if(a.role==="employee"&&ticket.assignedTo!==a.id&&ticket.status!=="new")return reply.code(403).send({error:"forbidden"});
  const [comments,events]=await Promise.all([
   pool.query(`SELECT c.id,c.body,c.is_internal AS "isInternal",c.created_at AS "createdAt",u.first_name||' '||u.last_name AS "authorName" FROM ticket_comments c JOIN users u ON u.id=c.author_id WHERE c.ticket_id=$1 AND ($2::boolean=true OR c.is_internal=false) ORDER BY c.created_at`,[p.data.id,a.role!=="employee"]),
   pool.query(`SELECT h.id,h.action,h.from_status AS "fromStatus",h.to_status AS "toStatus",h.details,h.created_at AS "createdAt",coalesce(u.first_name||' '||u.last_name,'Система') AS "actorName" FROM ticket_history h LEFT JOIN users u ON u.id=h.actor_id WHERE h.ticket_id=$1 ORDER BY h.created_at`,[p.data.id])
  ]);
  return {ticket,comments:comments.rows,history:events.rows};
 });
 app.post("/api/tickets/:id/claim",{preHandler:requireRoles("employee")},async(req,reply)=>{
  const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});const a=actor(req);
  const r=await pool.query("UPDATE tickets SET assigned_to=$1,status='accepted',updated_at=now() WHERE id=$2 AND status='new' AND assigned_to IS NULL RETURNING ticket_number AS number,status,created_by", [a.id,p.data.id]);
  if(!r.rowCount)return reply.code(409).send({error:"ticket_no_longer_available"});
  await history(p.data.id,a.id,"claimed","new","accepted");await notify(r.rows[0].created_by,p.data.id,"ticket_claimed",`Заявка №${r.rows[0].number} принята`);
  return {status:"accepted"};
 });
 app.post("/api/tickets/:id/status",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params),body=z.object({status:z.enum(["in_progress","waiting_equipment","completed","cancelled"]),equipmentReceived:z.boolean().optional(),result:z.string().max(10000).optional()}).safeParse(req.body);
  if(!p.success||!body.success)return reply.code(400).send({error:"invalid_input"});const a=actor(req);
  const current=await pool.query("SELECT status,assigned_to,created_by,equipment_required FROM tickets WHERE id=$1",[p.data.id]);if(!current.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  const t=current.rows[0];if(a.role==="employee"&&t.assigned_to!==a.id)return reply.code(403).send({error:"forbidden"});
  if(body.data.status==="cancelled"&&!["admin","manager","dispatcher"].includes(a.role))return reply.code(403).send({error:"forbidden"});
  if(body.data.status==="waiting_equipment"&&a.role==="employee"&&body.data.equipmentReceived!==undefined)return reply.code(403).send({error:"forbidden"});
  if(body.data.status==="completed"&&body.data.result===undefined)return reply.code(400).send({error:"result_required"});
  const allowed:Record<string,string[]>={accepted:["in_progress","waiting_equipment","cancelled"],in_progress:["waiting_equipment","completed","cancelled"],waiting_equipment:["in_progress","completed","cancelled"]};
  if(!allowed[t.status]?.includes(body.data.status))return reply.code(409).send({error:"invalid_status_transition"});
  const received=body.data.equipmentReceived;
  if(received!==undefined&&!["admin","manager","dispatcher"].includes(a.role))return reply.code(403).send({error:"forbidden"});
  if(t.equipment_required&&body.data.status==="in_progress"&&received!==true&&t.status==="waiting_equipment")return reply.code(409).send({error:"equipment_not_received"});
  const r=await pool.query(`UPDATE tickets SET status=$1,equipment_received=coalesce($2,equipment_received),result=coalesce($3,result),completed_at=CASE WHEN $1='completed' THEN now() ELSE completed_at END,cancelled_at=CASE WHEN $1='cancelled' THEN now() ELSE cancelled_at END,updated_at=now() WHERE id=$4 RETURNING status`,[body.data.status,received??null,body.data.result??null,p.data.id]);
  await history(p.data.id,a.id,"status_changed",t.status,body.data.status,{equipmentReceived:received??null});
  await notify(t.created_by,p.data.id,"ticket_status",`Заявка: ${statusLabels[body.data.status]}`);
  return {status:r.rows[0].status};
 });
 app.post("/api/tickets/:id/comments",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params),b=z.object({body:z.string().trim().min(1).max(5000),isInternal:z.boolean().default(false)}).safeParse(req.body);
  if(!p.success||!b.success)return reply.code(400).send({error:"invalid_input"});const a=actor(req);
  const t=await pool.query("SELECT assigned_to,status FROM tickets WHERE id=$1",[p.data.id]);if(!t.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  if(a.role==="employee"&&(t.rows[0].assigned_to!==a.id||b.data.isInternal))return reply.code(403).send({error:"forbidden"});
  const r=await pool.query(`INSERT INTO ticket_comments(ticket_id,author_id,body,is_internal) VALUES($1,$2,$3,$4) RETURNING id,body,is_internal AS "isInternal",created_at AS "createdAt"`,[p.data.id,a.id,b.data.body,b.data.isInternal]);
  await history(p.data.id,a.id,"comment_added",null,null);return reply.code(201).send({comment:r.rows[0]});
 });
 app.get("/api/notifications",signedIn,async(req)=>{const a=actor(req);const r=await pool.query("SELECT id,ticket_id AS \"ticketId\",kind,title,body,read_at AS \"readAt\",created_at AS \"createdAt\" FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[a.id]);return {notifications:r.rows};});
 app.post("/api/notifications/:id/read",signedIn,async(req,reply)=>{const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});const r=await pool.query("UPDATE notifications SET read_at=now() WHERE id=$1 AND user_id=$2 RETURNING id",[p.data.id,actor(req).id]);if(!r.rowCount)return reply.code(404).send({error:"notification_not_found"});return {ok:true};});
}
