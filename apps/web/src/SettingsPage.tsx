import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { ImagePlus, Save, Globe, Palette } from "lucide-react";

export type BrandSettings={name:string;tagline:string;accentColor:string;logoDataUrl:string|null;domain:string|null};
const defaults:BrandSettings={name:"Диспетчерская",tagline:"Система обслуживания",accentColor:"#3869c8",logoDataUrl:null,domain:null};
export function SettingsPage({csrfToken,onBrandSaved}:{csrfToken:string;onBrandSaved:(brand:BrandSettings)=>void}){
 const [brand,setBrand]=useState<BrandSettings>(defaults),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 useEffect(()=>{fetch("/api/settings",{credentials:"same-origin"}).then(async r=>{if(!r.ok)throw new Error();return r.json();}).then(data=>setBrand({...defaults,...data.brand})).catch(()=>setError("Не удалось загрузить настройки."));},[]);
 function update<K extends keyof BrandSettings>(key:K,value:BrandSettings[K]){setBrand(current=>({...current,[key]:value}));}
 async function chooseLogo(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0];if(!file)return;
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)){setError("Поддерживаются PNG, JPEG и WebP.");return;}
  if(file.size>1024*1024){setError("Размер логотипа не должен превышать 1 МБ.");return;}
  const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==="string")update("logoDataUrl",reader.result);};reader.onerror=()=>setError("Не удалось прочитать файл.");reader.readAsDataURL(file);
 }
 async function save(event:FormEvent){
  event.preventDefault();setBusy(true);setError("");setMessage("");
  try{
   const response=await fetch("/api/settings",{method:"PATCH",credentials:"same-origin",headers:{"content-type":"application/json","x-csrf-token":csrfToken},body:JSON.stringify({...brand,domain:brand.domain??""})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error??"save_failed");
   const next={...defaults,...data.brand};setBrand(next);onBrandSaved(next);
   setMessage("Настройки сохранены.");
  }catch(e){const code=e instanceof Error?e.message:"";setError(code==="proxy_unavailable"?"Не удалось применить домен в Caddy. Проверьте, что служба прокси запущена. Остальные настройки не изменены.":"Не удалось сохранить настройки.");}
  finally{setBusy(false);}
 }
 return <section className="page-content"><div className="page-heading"><div><p className="eyebrow">КОНФИГУРАЦИЯ</p><h1>Настройки системы</h1><p className="muted">Название, логотип, оформление и адрес сайта.</p></div></div>
 <form className="system-settings" onSubmit={save}>
  <section className="settings-card"><div className="settings-card-title"><Palette size={18}/><div><h2>Внешний вид</h2><p>Брендинг будет отображаться на экране входа и в рабочем пространстве.</p></div></div>
   <div className="settings-brand-preview">{brand.logoDataUrl?<img src={brand.logoDataUrl} alt="Логотип системы"/>:<div className="brand-mark" style={{background:brand.accentColor+"18",color:brand.accentColor}}>Д</div>}<div><strong>{brand.name||"Название системы"}</strong><span>{brand.tagline}</span></div></div>
   <label>Название системы<input maxLength={60} value={brand.name} onChange={e=>update("name",e.target.value)} required/></label>
   <label>Подзаголовок<input maxLength={100} value={brand.tagline} onChange={e=>update("tagline",e.target.value)} placeholder="Система обслуживания"/></label>
   <label>Основной цвет<div className="color-field"><input type="color" value={brand.accentColor} onChange={e=>update("accentColor",e.target.value)}/><input value={brand.accentColor} onChange={e=>update("accentColor",e.target.value)} pattern="^#[0-9a-fA-F]{6}$"/></div></label>
   <div className="logo-upload"><div>{brand.logoDataUrl?<img src={brand.logoDataUrl} alt="Загруженный логотип"/>:<ImagePlus size={22}/>}</div><label className="secondary-button">Загрузить логотип<input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} hidden/></label>{brand.logoDataUrl&&<button className="text-action" type="button" onClick={()=>update("logoDataUrl",null)}>Убрать логотип</button>}<small>PNG, JPEG или WebP, до 1 МБ.</small></div>
  </section>
  <section className="settings-card"><div className="settings-card-title"><Globe size={18}/><div><h2>Домен и HTTPS</h2><p>После привязки домена Caddy автоматически запросит и обновит TLS-сертификат.</p></div></div>
   <label>Домен сайта<input value={brand.domain??""} onChange={e=>update("domain",e.target.value.trim().toLowerCase())} placeholder="dispatch.example.com" autoComplete="url"/></label>
   <div className="settings-help"><strong>Перед сохранением:</strong><ol><li>Создайте DNS-запись A, указывающую на публичный IP этого сервера.</li><li>Откройте входящие порты TCP 80 и 443 (UDP 443 рекомендуется).</li><li>Укажите домен выше и сохраните. Caddy настроит HTTPS автоматически.</li></ol><p>Пока домен не указан, система продолжает открываться по IP через HTTP. Не указывайте адрес, который ещё не направлен на этот сервер.</p></div>
  </section>
  {error&&<div className="form-error" role="alert">{error}</div>}{message&&<div className="settings-success" role="status">{message}</div>}
  <div className="form-actions"><button className="primary-button" disabled={busy}><Save size={16}/>{busy?"Сохраняем…":"Сохранить настройки"}</button></div>
 </form></section>;
}
