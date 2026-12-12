import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { pool } from "../../infrastructure/database.js";
import { requireRoles } from "../auth/routes.js";
type Role="admin"|"manager"|"dispatcher"|"employee";
type Actor={id:string;role:Role};
const actor=(r:FastifyRequest)=>(r as FastifyRequest&{authSession:Actor}).authSession;
const id=z.object({id:z.string().uuid()});
const create=z.object({clientId:z.string().uuid(),objectId:z.string().uuid(),contactId:z.string().uuid().nullable().optional(),responsibleContactId:z.string().uuid().nullable().optional(),source:z.enum(["phone","email","employee"]),priority:z.enum(["low","normal","high","urgent"]).default("normal"),description:z.string().trim().min(3).max(10000),dispatcherComment:z.string().max(5000).nullable().optional(),equipmentRequired:z.boolean().default(false)});
const statusLabels={new:"Новая",accepted:"Принята",in_progress:"В работе",waiting_equipment:"Ожидает оборудование",completed:"Выполнена",cancelled:"Отменена"};
async function history(ticketId:string,actorId:string,action:string,from:string|null,to:string|null,details:object={}){await pool.query("INSERT INTO ticket_history(ticket_id,actor_id,action,from_status,to_status,details) VALUES($1,$2,$3,$4,$5,$6)",[ticketId,actorId,action,from,to,JSON.stringify(details)]);}
async function notify(userId:string,ticketId:string,kind:string,title:string,body=""){await pool.query("INSERT INTO notifications(user_id,ticket_id,kind,title,body) VALUES($1,$2,$3,$4,$5)",[userId,ticketId,kind,title,body]);}
export async function registerTicketRoutes(app:FastifyInstance){
 const staff={preHandler:requireRoles("admin","manager","dispatcher")};
 const signedIn={preHandler:requireRoles("admin","manager","dispatcher","employee")};
 app.get("/api/dashboard/summary",signedIn,async(req)=>{
  const a=actor(req),employee=a.role==="employee";
  const [counts,recent,team,clients,objects]=await Promise.all([
   pool.query(`SELECT status,count(*)::int AS count FROM tickets WHERE deleted_at IS NULL AND ($1::boolean=false OR assigned_to=$2 OR (status='new' AND assigned_to IS NULL)) GROUP BY status`,[employee,a.id]),
   pool.query(`SELECT t.id,t.ticket_number AS "ticketNumber",c.name AS "clientName",o.name AS "objectName",t.status,t.priority,t.created_at AS "createdAt",u.first_name||' '||u.last_name AS "assigneeName"
    FROM tickets t JOIN clients c ON c.id=t.client_id JOIN service_objects o ON o.id=t.object_id LEFT JOIN object_contacts oc ON oc.id=t.responsible_contact_id LEFT JOIN users u ON u.id=t.assigned_to
    WHERE t.deleted_at IS NULL AND ($1::boolean=false OR t.assigned_to=$2 OR (t.status='new' AND t.assigned_to IS NULL))
    ORDER BY CASE WHEN t.status IN ('new','accepted','in_progress','waiting_equipment') THEN 0 ELSE 1 END,t.updated_at DESC LIMIT 8`,[employee,a.id]),
   employee?Promise.resolve({rows:[{count:null}]}):pool.query("SELECT count(*)::int AS count FROM users WHERE role='employee' AND is_active=true"),
   employee?Promise.resolve({rows:[{count:null}]}):pool.query("SELECT count(*)::int AS count FROM clients WHERE is_active=true"),
   employee?Promise.resolve({rows:[{count:null}]}):pool.query("SELECT count(*)::int AS count FROM service_objects WHERE is_active=true")
  ]);
  const byStatus=Object.fromEntries(counts.rows.map((row:{status:string;count:number})=>[row.status,row.count]));
  return {counts:{total:Object.values(byStatus).reduce((sum,value)=>sum+Number(value),0),new:byStatus.new??0,accepted:byStatus.accepted??0,inProgress:byStatus.in_progress??0,waitingEquipment:byStatus.waiting_equipment??0,completed:byStatus.completed??0,cancelled:byStatus.cancelled??0},recent:recent.rows,teamCount:team.rows[0]?.count??null,clientsCount:clients.rows[0]?.count??null,objectsCount:objects.rows[0]?.count??null};
 });
 app.get("/api/team/colleagues",signedIn,async(req)=>{const a=actor(req);const r=await pool.query('SELECT id,first_name AS "firstName",last_name AS "lastName" FROM users WHERE role=$2 AND is_active=true AND id<>$1 ORDER BY last_name,first_name',[a.id,"employee"]);return {colleagues:r.rows};});
 app.get("/api/tickets",signedIn,async(req,reply)=>{
  const q=z.object({scope:z.enum(["all","free","mine"]).default("all"),status:z.string().optional(),search:z.string().max(120).default("")}).safeParse(req.query);
  if(!q.success)return reply.code(400).send({error:"invalid_query"});
  const a=actor(req);const mine=q.data.scope==="mine"||a.role==="employee";
  const result=await pool.query(`SELECT t.id,t.ticket_number AS "ticketNumber",t.client_id AS "clientId",c.name AS "clientName",t.object_id AS "objectId",o.name AS "objectName",o.address,oc.full_name AS "responsibleContactName",oc.phone AS "responsibleContactPhone",t.source,t.priority,t.status,t.description,t.dispatcher_comment AS "dispatcherComment",t.assigned_to AS "assignedTo",u.first_name||' '||u.last_name AS "assigneeName",t.equipment_required AS "equipmentRequired",t.equipment_received AS "equipmentReceived",t.created_at AS "createdAt",t.updated_at AS "updatedAt"
   FROM tickets t JOIN clients c ON c.id=t.client_id JOIN service_objects o ON o.id=t.object_id LEFT JOIN users u ON u.id=t.assigned_to
   WHERE t.deleted_at IS NULL AND (($5='free' AND t.status='new' AND t.assigned_to IS NULL)
      OR ($5='mine' AND t.assigned_to=$2)
      OR ($5='all' AND ($1::boolean=false OR t.assigned_to=$2 OR (t.status='new' AND t.assigned_to IS NULL))))
   AND ($3::text IS NULL OR t.status=$3) AND ($4='' OR t.description ILIKE '%'||$4||'%' OR c.name ILIKE '%'||$4||'%' OR o.name ILIKE '%'||$4||'%' OR t.ticket_number::text ILIKE '%'||$4||'%')
   ORDER BY CASE WHEN t.status='new' THEN 0 ELSE 1 END,t.created_at DESC LIMIT 200`,
   [mine,a.id,q.data.status??null,q.data.search,q.data.scope]);
  return {tickets:result.rows};
 });
 app.post("/api/tickets",staff,async(req,reply)=>{
  const p=create.safeParse(req.body);if(!p.success)return reply.code(400).send({error:"invalid_input",details:p.error.flatten()});
  const d=p.data,a=actor(req);
  const object=await pool.query("SELECT client_id FROM service_objects WHERE id=$1 AND is_active=true",[d.objectId]);
  if(!object.rowCount||object.rows[0].client_id!==d.clientId)return reply.code(400).send({error:"object_client_mismatch"});
  if(d.contactId){const contact=await pool.query("SELECT 1 FROM client_contacts WHERE id=$1 AND client_id=$2",[d.contactId,d.clientId]);if(!contact.rowCount)return reply.code(400).send({error:"contact_not_found"});}if(d.responsibleContactId){const contact=await pool.query("SELECT 1 FROM object_contacts WHERE id=$1 AND object_id=$2",[d.responsibleContactId,d.objectId]);if(!contact.rowCount)return reply.code(400).send({error:"responsible_contact_not_found"});}
  const result=await pool.query(`INSERT INTO tickets(client_id,object_id,contact_id,responsible_contact_id,source,priority,description,dispatcher_comment,created_by,equipment_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,ticket_number AS "ticketNumber",status,created_at AS "createdAt"`,[d.clientId,d.objectId,d.contactId??null,d.responsibleContactId??null,d.source,d.priority,d.description,d.dispatcherComment??null,a.id,d.equipmentRequired]);
  const t=result.rows[0];await history(t.id,a.id,"created",null,"new",{ticketNumber:t.ticketNumber});
  const employees=await pool.query("SELECT id FROM users WHERE role IN ('admin','manager','dispatcher','employee') AND is_active=true AND id<>$1",[a.id]);
  for(const u of employees.rows)await notify(u.id,t.id,"ticket_created",`Новая заявка №${t.ticketNumber}`,d.description.slice(0,160));
  return reply.code(201).send({ticket:t});
 });
 app.get("/api/tickets/:id",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});
  const a=actor(req);
  const result=await pool.query(`SELECT t.*,t.ticket_number AS "ticketNumber",t.client_id AS "clientId",c.name AS "clientName",t.object_id AS "objectId",o.name AS "objectName",o.address,oc.full_name AS "responsibleContactName",oc.position AS "responsibleContactPosition",oc.phone AS "responsibleContactPhone",oc.secondary_phone AS "responsibleContactSecondaryPhone",oc.email AS "responsibleContactEmail",t.dispatcher_comment AS "dispatcherComment",t.equipment_required AS "equipmentRequired",t.equipment_received AS "equipmentReceived",t.assigned_to AS "assignedTo",u.first_name||' '||u.last_name AS "assigneeName",t.created_at AS "createdAt",t.updated_at AS "updatedAt" FROM tickets t JOIN clients c ON c.id=t.client_id JOIN service_objects o ON o.id=t.object_id LEFT JOIN object_contacts oc ON oc.id=t.responsible_contact_id LEFT JOIN users u ON u.id=t.assigned_to WHERE t.id=$1 AND t.deleted_at IS NULL`,[p.data.id]);
  if(!result.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  const ticket=result.rows[0];if(a.role==="employee"&&ticket.assignedTo!==a.id&&ticket.status!=="new"){const pending=await pool.query("SELECT 1 FROM ticket_transfer_requests WHERE ticket_id=$1 AND to_user_id=$2 AND status='pending'",[p.data.id,a.id]);if(!pending.rowCount)return reply.code(403).send({error:"forbidden"});}
  const [comments,events,attachments]=await Promise.all([
   pool.query(`SELECT c.id,c.body,c.is_internal AS "isInternal",c.created_at AS "createdAt",u.first_name||' '||u.last_name AS "authorName" FROM ticket_comments c JOIN users u ON u.id=c.author_id WHERE c.ticket_id=$1 AND ($2::boolean=true OR c.is_internal=false) ORDER BY c.created_at`,[p.data.id,a.role!=="employee"]),
   pool.query(`SELECT h.id,h.action,h.from_status AS "fromStatus",h.to_status AS "toStatus",h.details,h.created_at AS "createdAt",coalesce(u.first_name||' '||u.last_name,'Система') AS "actorName" FROM ticket_history h LEFT JOIN users u ON u.id=h.actor_id WHERE h.ticket_id=$1 ORDER BY h.created_at`,[p.data.id]),
   pool.query(`SELECT id,file_name AS "fileName",mime_type AS "mimeType",file_size AS "fileSize",created_at AS "createdAt" FROM ticket_attachments WHERE ticket_id=$1 ORDER BY created_at`,[p.data.id])
  ]);
  return {ticket,comments:comments.rows,history:events.rows,attachments:attachments.rows};
 });
 app.post("/api/tickets/:id/claim",{preHandler:requireRoles("employee")},async(req,reply)=>{
  const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});const a=actor(req);
  const r=await pool.query("UPDATE tickets SET assigned_to=$1,status='accepted',updated_at=now() WHERE id=$2 AND deleted_at IS NULL AND status='new' AND assigned_to IS NULL RETURNING ticket_number AS number,status,created_by", [a.id,p.data.id]);
  if(!r.rowCount)return reply.code(409).send({error:"ticket_no_longer_available"});
  await history(p.data.id,a.id,"claimed","new","accepted");await notify(r.rows[0].created_by,p.data.id,"ticket_claimed",`Заявка №${r.rows[0].number} принята`);
  return {status:"accepted"};
 });
 app.post("/api/tickets/:id/status",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params),body=z.object({status:z.enum(["in_progress","waiting_equipment","completed","cancelled"]),equipmentReceived:z.boolean().optional(),result:z.string().max(10000).optional()}).safeParse(req.body);
  if(!p.success||!body.success)return reply.code(400).send({error:"invalid_input"});const a=actor(req);
  const current=await pool.query("SELECT status,assigned_to,created_by,equipment_required,equipment_received FROM tickets WHERE id=$1 AND deleted_at IS NULL",[p.data.id]);if(!current.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  const t=current.rows[0];if(a.role==="employee"&&t.assigned_to!==a.id)return reply.code(403).send({error:"forbidden"});
  if(body.data.status==="cancelled"&&!["admin","manager","dispatcher"].includes(a.role))return reply.code(403).send({error:"forbidden"});
  if(body.data.status==="waiting_equipment"&&a.role==="employee"&&body.data.equipmentReceived!==undefined)return reply.code(403).send({error:"forbidden"});
  if(body.data.status==="completed"&&body.data.result===undefined)return reply.code(400).send({error:"result_required"});
  if(t.equipment_required&&body.data.status==="completed"&&!t.equipment_received&&body.data.equipmentReceived!==true)return reply.code(409).send({error:"equipment_not_received"});
  const allowed:Record<string,string[]>={new:["cancelled"],accepted:["in_progress","waiting_equipment","cancelled"],in_progress:["waiting_equipment","completed","cancelled"],waiting_equipment:["in_progress","completed","cancelled"]};
  if(!allowed[t.status]?.includes(body.data.status))return reply.code(409).send({error:"invalid_status_transition"});
  const received=body.data.equipmentReceived;
  if(received!==undefined&&!["admin","manager","dispatcher"].includes(a.role))return reply.code(403).send({error:"forbidden"});
  if(t.equipment_required&&body.data.status==="in_progress"&&!t.equipment_received&&received!==true&&t.status==="waiting_equipment")return reply.code(409).send({error:"equipment_not_received"});
  const r=await pool.query(`UPDATE tickets SET status=$1,equipment_received=coalesce($2,equipment_received),result=coalesce($3,result),completed_at=CASE WHEN $1='completed' THEN now() ELSE completed_at END,cancelled_at=CASE WHEN $1='cancelled' THEN now() ELSE cancelled_at END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL AND status=$5 RETURNING status`,[body.data.status,received??null,body.data.result??null,p.data.id,t.status]);
  if(!r.rowCount)return reply.code(409).send({error:"ticket_status_changed"});
  await history(p.data.id,a.id,"status_changed",t.status,body.data.status,{equipmentReceived:received??null});
  await notify(t.created_by,p.data.id,"ticket_status",`Заявка: ${statusLabels[body.data.status]}`);
  return {status:r.rows[0].status};
 });
 app.post("/api/tickets/:id/comments",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params),b=z.object({body:z.string().trim().min(1).max(5000),isInternal:z.boolean().default(false)}).safeParse(req.body);
  if(!p.success||!b.success)return reply.code(400).send({error:"invalid_input"});const a=actor(req);
  const t=await pool.query("SELECT assigned_to,status FROM tickets WHERE id=$1 AND deleted_at IS NULL",[p.data.id]);if(!t.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  if(a.role==="employee"&&(t.rows[0].assigned_to!==a.id||b.data.isInternal))return reply.code(403).send({error:"forbidden"});
  const r=await pool.query(`INSERT INTO ticket_comments(ticket_id,author_id,body,is_internal) VALUES($1,$2,$3,$4) RETURNING id,body,is_internal AS "isInternal",created_at AS "createdAt"`,[p.data.id,a.id,b.data.body,b.data.isInternal]);
  await history(p.data.id,a.id,"comment_added",null,null);return reply.code(201).send({comment:r.rows[0]});
 });

 app.post("/api/tickets/:id/equipment",{preHandler:requireRoles("admin","manager","dispatcher")},async(req,reply)=>{
  const p=id.safeParse(req.params),b=z.object({received:z.boolean()}).safeParse(req.body);
  if(!p.success||!b.success)return reply.code(400).send({error:"invalid_input"});
  const r=await pool.query("UPDATE tickets SET equipment_received=$1,updated_at=now() WHERE id=$2 AND deleted_at IS NULL AND equipment_required=true RETURNING status,assigned_to,created_by,ticket_number",[b.data.received,p.data.id]);
  if(!r.rowCount)return reply.code(404).send({error:"ticket_or_equipment_not_found"});
  await history(p.data.id,actor(req).id,"equipment_updated",null,null,{received:b.data.received});
  if(r.rows[0].assigned_to)await notify(r.rows[0].assigned_to,p.data.id,"equipment_updated",b.data.received?"Оборудование получено":"Получение оборудования отменено");
  return {equipmentReceived:b.data.received};
 });
 app.post("/api/tickets/:id/transfers",{preHandler:requireRoles("employee")},async(req,reply)=>{
  const p=id.safeParse(req.params),b=z.object({toUserId:z.string().uuid()}).safeParse(req.body);
  if(!p.success||!b.success)return reply.code(400).send({error:"invalid_input"});
  const a=actor(req);const ticket=await pool.query("SELECT status,assigned_to,ticket_number FROM tickets WHERE id=$1 AND deleted_at IS NULL",[p.data.id]);
  if(!ticket.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  if(ticket.rows[0].assigned_to!==a.id||!["accepted","in_progress","waiting_equipment"].includes(ticket.rows[0].status))return reply.code(403).send({error:"ticket_not_assigned"});
  const target=await pool.query("SELECT id FROM users WHERE id=$1 AND role='employee' AND is_active=true",[b.data.toUserId]);
  if(!target.rowCount||b.data.toUserId===a.id)return reply.code(400).send({error:"invalid_transfer_target"});
  try{
   const r=await pool.query("INSERT INTO ticket_transfer_requests(ticket_id,from_user_id,to_user_id) VALUES($1,$2,$3) RETURNING id",[p.data.id,a.id,b.data.toUserId]);
   await notify(b.data.toUserId,p.data.id,"transfer_request",`Передача заявки №${ticket.rows[0].ticket_number}`,"Коллега предлагает принять эту заявку.");
   return reply.code(201).send({transferId:r.rows[0].id});
  }catch(error){if((error as {code?:string}).code==="23505")return reply.code(409).send({error:"transfer_already_pending"});throw error;}
 });
 app.get("/api/tickets/:id/transfers",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});
  const a=actor(req);const r=await pool.query(`SELECT tr.id,tr.from_user_id AS "fromUserId",tr.to_user_id AS "toUserId",tr.status,tr.created_at AS "createdAt",u.first_name||' '||u.last_name AS "fromName",v.first_name||' '||v.last_name AS "toName" FROM ticket_transfer_requests tr JOIN users u ON u.id=tr.from_user_id JOIN users v ON v.id=tr.to_user_id WHERE tr.ticket_id=$1 AND (tr.from_user_id=$2 OR tr.to_user_id=$2) ORDER BY tr.created_at DESC`,[p.data.id,a.id]);
  return {transfers:r.rows};
 });
 app.post("/api/transfers/:id/respond",{preHandler:requireRoles("employee")},async(req,reply)=>{
  const p=id.safeParse(req.params),b=z.object({accept:z.boolean()}).safeParse(req.body);
  if(!p.success||!b.success)return reply.code(400).send({error:"invalid_input"});
  const a=actor(req);const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const q=await client.query("SELECT id,ticket_id,from_user_id,to_user_id FROM ticket_transfer_requests WHERE id=$1 AND status='pending' FOR UPDATE",[p.data.id]);
   const tr=q.rows[0];if(!tr||tr.to_user_id!==a.id){await client.query("ROLLBACK");return reply.code(404).send({error:"transfer_not_found"});}
   if(b.data.accept){
    const t=await client.query("UPDATE tickets SET assigned_to=$1,updated_at=now() WHERE id=$2 AND deleted_at IS NULL AND assigned_to=$3 AND status IN ('accepted','in_progress','waiting_equipment') RETURNING ticket_number,status",[a.id,tr.ticket_id,tr.from_user_id]);
    if(!t.rowCount){await client.query("ROLLBACK");return reply.code(409).send({error:"ticket_assignment_changed"});}
    await client.query("UPDATE ticket_transfer_requests SET status='accepted',responded_at=now() WHERE id=$1",[p.data.id]);
    await client.query("INSERT INTO ticket_history(ticket_id,actor_id,action,details) VALUES($1,$2,'transferred',$3)",[tr.ticket_id,a.id,JSON.stringify({fromUserId:tr.from_user_id,toUserId:a.id})]);
    await client.query("INSERT INTO notifications(user_id,ticket_id,kind,title) VALUES($1,$2,'transfer_accepted',$3)",[tr.from_user_id,tr.ticket_id,`Заявка №${t.rows[0].ticket_number} передана коллеге`]);
   }else{await client.query("UPDATE ticket_transfer_requests SET status='rejected',responded_at=now() WHERE id=$1",[p.data.id]);await client.query("INSERT INTO notifications(user_id,ticket_id,kind,title) VALUES($1,$2,'transfer_rejected','Коллега отклонил передачу заявки')",[tr.from_user_id,tr.ticket_id]);}
   await client.query("COMMIT");return {status:b.data.accept?"accepted":"rejected"};
  }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
 });
 app.get("/api/notifications",signedIn,async(req)=>{const a=actor(req);const r=await pool.query("SELECT id,ticket_id AS \"ticketId\",kind,title,body,read_at AS \"readAt\",created_at AS \"createdAt\" FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[a.id]);return {notifications:r.rows};});
 app.post("/api/notifications/:id/read",signedIn,async(req,reply)=>{const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});const r=await pool.query("UPDATE notifications SET read_at=now() WHERE id=$1 AND user_id=$2 RETURNING id",[p.data.id,actor(req).id]);if(!r.rowCount)return reply.code(404).send({error:"notification_not_found"});return {ok:true};});
 const attachmentBody=z.object({
  fileName:z.string().trim().min(1).max(160),
  mimeType:z.enum(["image/jpeg","image/png","image/webp","application/pdf"]),
  dataBase64:z.string().min(1).max(1_500_000)
 });
 app.post("/api/tickets/:id/attachments",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params),b=attachmentBody.safeParse(req.body);
  if(!p.success||!b.success)return reply.code(400).send({error:"invalid_attachment"});
  const a=actor(req);
  const ticket=await pool.query("SELECT status,assigned_to FROM tickets WHERE id=$1 AND deleted_at IS NULL",[p.data.id]);
  if(!ticket.rowCount)return reply.code(404).send({error:"ticket_not_found"});
  if(a.role==="employee"&&ticket.rows[0].assigned_to!==a.id)return reply.code(403).send({error:"forbidden"});
  const encoded=b.data.dataBase64.replace(/\s/g,"");
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return reply.code(400).send({error:"invalid_attachment"});
  const data=Buffer.from(encoded,"base64");
  if(data.length===0||data.length>1_048_576||data.toString("base64").replace(/=+$/,"")!==encoded.replace(/=+$/,""))return reply.code(400).send({error:"attachment_too_large_or_invalid"});
  const signatureValid=b.data.mimeType==="image/png"?data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):b.data.mimeType==="image/jpeg"?data[0]===255&&data[1]===216&&data[2]===255:b.data.mimeType==="image/webp"?data.toString("ascii",0,4)==="RIFF"&&data.toString("ascii",8,12)==="WEBP":data.toString("ascii",0,5)==="%PDF-";
  if(!signatureValid)return reply.code(400).send({error:"file_type_mismatch"});
  const fileName=b.data.fileName.replace(/[\x00-\x1f\x7f]/g,"_").replace(/[\/\\"]/g,"_").slice(0,160);
  const saved=await pool.query(`INSERT INTO ticket_attachments(ticket_id,uploaded_by,file_name,mime_type,file_size,file_data) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,file_name AS "fileName",mime_type AS "mimeType",file_size AS "fileSize",created_at AS "createdAt"`,[p.data.id,a.id,fileName,b.data.mimeType,data.length,data]);
  await history(p.data.id,a.id,"attachment_added",null,null,{fileName,fileSize:data.length});
  return reply.code(201).send({attachment:saved.rows[0]});
 });
 app.get("/api/attachments/:id",signedIn,async(req,reply)=>{
  const p=id.safeParse(req.params);if(!p.success)return reply.code(400).send({error:"invalid_id"});
  const a=actor(req);
  const r=await pool.query(`SELECT a.file_name,a.mime_type,a.file_data,t.assigned_to,t.status,t.id AS ticket_id FROM ticket_attachments a JOIN tickets t ON t.id=a.ticket_id WHERE a.id=$1`,[p.data.id]);
  if(!r.rowCount)return reply.code(404).send({error:"attachment_not_found"});
  const file=r.rows[0];
  if(a.role==="employee"&&file.assigned_to!==a.id){
   const pending=await pool.query("SELECT 1 FROM ticket_transfer_requests WHERE ticket_id=$1 AND to_user_id=$2 AND status='pending'",[file.ticket_id,a.id]);
   if(file.status!=="new"&&!pending.rowCount)return reply.code(403).send({error:"forbidden"});
  }
  const safeName=encodeURIComponent(file.file_name).replace(/'/g,"%27");
  reply.header("content-type",file.mime_type).header("content-disposition",`attachment; filename*=UTF-8''${safeName}`).header("x-content-type-options","nosniff").header("cache-control","private, no-store");
  return reply.send(file.file_data);
 });

}
