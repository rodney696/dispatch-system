import type { FastifyInstance, FastifyRequest } from "fastify";
import { writeFile } from "node:fs/promises";
import { z } from "zod";
import { pool } from "../../infrastructure/database.js";
import { requireRoles } from "../auth/routes.js";

const domainSchema=z.string().trim().max(253).regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i);
const brandSchema=z.object({
 name:z.string().trim().min(1).max(60),
 tagline:z.string().trim().max(100).default(""),
 accentColor:z.string().regex(/^#[0-9a-fA-F]{6}$/),
 logoDataUrl:z.string().max(1_500_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\\/]+=*$/).nullable(),
 domain:z.union([domainSchema,z.literal("")]).nullable()
});
const defaultBrand={name:"Диспетчерская",tagline:"Система обслуживания",accentColor:"#3869c8",logoDataUrl:null,domain:null};
async function getBrand(){
 const result=await pool.query("SELECT value FROM system_settings WHERE key='brand'");
 return {...defaultBrand,...(result.rows[0]?.value??{})};
}
function caddyfile(domain:string){
 return `{
  admin 0.0.0.0:2019
}
${domain} {
  encode zstd gzip
  handle /api/* {
    reverse_proxy api:3000
  }
  handle /health/* {
    reverse_proxy api:3000
  }
  handle {
    reverse_proxy web:8080
  }
}
`;
}
async function applyDomain(domain:string|null){
 const config=domain?caddyfile(domain):`{
  admin 0.0.0.0:2019
}
:80 {
  encode zstd gzip
  handle /api/* {
    reverse_proxy api:3000
  }
  handle /health/* {
    reverse_proxy api:3000
  }
  handle {
    reverse_proxy web:8080
  }
}
`;
 await writeFile("/etc/caddy/Caddyfile",config,{encoding:"utf8",mode:0o644});
 const response=await fetch("http://caddy:2019/load?adapter=caddyfile",{method:"POST",headers:{"content-type":"text/caddyfile"},body:config,signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error("caddy_reload_failed");
}
export async function registerSettingsRoutes(app:FastifyInstance){
 app.get("/api/settings/public",async()=>({brand:await getBrand()}));
 app.get("/api/settings",{preHandler:requireRoles("admin")},async()=>({brand:await getBrand()}));
 app.patch("/api/settings",{preHandler:requireRoles("admin")},async(req,reply)=>{
  const session=(req as FastifyRequest&{authSession:{csrf_token:string}}).authSession;
  if(req.headers["x-csrf-token"]!==session.csrf_token)return reply.code(403).send({error:"csrf_invalid"});
  const parsed=brandSchema.safeParse(req.body);
  if(!parsed.success)return reply.code(400).send({error:"invalid_settings"});
  const brand={...parsed.data,domain:parsed.data.domain||null};
  const previous=await getBrand();
  await pool.query("INSERT INTO system_settings(key,value,updated_at) VALUES('brand',$1,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()",[JSON.stringify(brand)]);
  if(previous.domain!==brand.domain){
   try{await applyDomain(brand.domain);}
   catch{
    await applyDomain(previous.domain).catch(()=>undefined);
    await pool.query("UPDATE system_settings SET value=$1,updated_at=now() WHERE key='brand'",[JSON.stringify(previous)]);
    return reply.code(503).send({error:"proxy_unavailable"});
   }
  }
  return {brand};
 });
}
