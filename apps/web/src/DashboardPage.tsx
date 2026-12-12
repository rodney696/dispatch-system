import { useEffect,useState } from "react";
import { Activity,ClipboardList,Users,Building2,MapPin,ArrowUpRight,Clock3,CheckCircle2,Package } from "lucide-react";
type Summary={counts:{total:number;new:number;accepted:number;inProgress:number;waitingEquipment:number;completed:number;cancelled:number};recent:{id:string;ticketNumber:number;clientName:string;objectName:string;status:string;priority:string;createdAt:string;assigneeName:string|null}[];teamCount:number|null;clientsCount:number|null;objectsCount:number|null};
const statusLabels:Record<string,string>={new:"Новая",accepted:"Принята",in_progress:"В работе",waiting_equipment:"Ожидает оборудование",completed:"Выполнена",cancelled:"Отменена"};
const priorityLabels:Record<string,string>={low:"Низкий",normal:"Обычный",high:"Высокий",urgent:"Срочный"};
async function api<T>(url:string):Promise<T>{const r=await fetch(url,{credentials:"same-origin"});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error??"request_failed");return d as T;}
export function DashboardPage({firstName,role,onOpenTicket,onOpenTickets}:{firstName:string;role:string;onOpenTicket:(id:string)=>void;onOpenTickets:()=>void}){
 const [data,setData]=useState<Summary|null>(null),[error,setError]=useState("");
 useEffect(()=>{api<Summary>("/api/dashboard/summary").then(setData).catch(()=>setError("Не удалось загрузить сводку. Обновите страницу."));},[]);
 if(error)return <section className="page-content"><div className="page-heading"><div><p className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</p><h1>Обзор</h1></div></div><div className="form-error">{error}</div></section>;
 if(!data)return <section className="page-content"><div className="page-heading"><div><p className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</p><h1>Обзор</h1></div></div><p className="muted">Загружаем текущую сводку…</p></section>;
 const c=data.counts;
 return <section className="page-content dashboard-page">
  <div className="page-heading"><div><p className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</p><h1>Добро пожаловать, {firstName}</h1><p className="muted">Краткая сводка по текущим заявкам и работе команды.</p></div><button className="primary-button" type="button" onClick={onOpenTickets}><ClipboardList size={16}/> Открыть заявки</button></div>
  <div className="dashboard-kpis">
   <button className="dashboard-kpi kpi-primary" type="button" onClick={onOpenTickets}><span>Всего заявок</span><strong>{c.total}</strong><small>За всё время</small><ClipboardList size={19}/></button>
   <button className="dashboard-kpi" type="button" onClick={onOpenTickets}><span>Новые</span><strong>{c.new}</strong><small>Ожидают принятия</small><Activity size={19}/></button>
   <button className="dashboard-kpi" type="button" onClick={onOpenTickets}><span>В работе</span><strong>{c.inProgress+c.accepted}</strong><small>Приняты и выполняются</small><Clock3 size={19}/></button>
   <button className="dashboard-kpi" type="button" onClick={onOpenTickets}><span>Ожидают оборудование</span><strong>{c.waitingEquipment}</strong><small>Нужно получить оборудование</small><Package size={19}/></button>
  </div>
  <div className="dashboard-columns">
   <section className="dashboard-panel"><div className="section-title"><h2>Последние заявки</h2><button className="text-action" type="button" onClick={onOpenTickets}>Все заявки <ArrowUpRight size={14}/></button></div>
    {data.recent.length===0?<div className="empty-panel"><div className="empty-icon"><ClipboardList size={22}/></div><h3>Заявок пока нет</h3><p>Когда появятся обращения, последние заявки будут отображаться здесь.</p></div>:<div className="dashboard-ticket-list">{data.recent.map(ticket=><button type="button" className="dashboard-ticket" key={ticket.id} onClick={()=>onOpenTicket(ticket.id)}><div className="dashboard-ticket-main"><strong>№ {ticket.ticketNumber} · {ticket.clientName}</strong><span>{ticket.objectName}</span><small>{ticket.assigneeName?ticket.assigneeName:"Не назначен"} · {new Date(ticket.createdAt).toLocaleDateString("ru-RU")}</small></div><div className="dashboard-ticket-meta"><span className={"status-pill status-"+ticket.status}>{statusLabels[ticket.status]??ticket.status}</span><small className={"priority-text priority-"+ticket.priority}>{priorityLabels[ticket.priority]??ticket.priority}</small></div><ArrowUpRight size={15}/></button>)}</div>}
   </section>
   <section className="dashboard-panel"><div className="section-title"><h2>Состояние заявок</h2></div><div className="status-overview">{[{key:"new",label:"Новые",value:c.new},{key:"accepted",label:"Приняты",value:c.accepted},{key:"in_progress",label:"В работе",value:c.inProgress},{key:"waiting_equipment",label:"Ожидают оборудование",value:c.waitingEquipment},{key:"completed",label:"Выполнены",value:c.completed}].map(item=><div className="status-overview-row" key={item.key}><span className={"status-dot status-dot-"+item.key}/><span>{item.label}</span><strong>{item.value}</strong></div>)}</div><div className="dashboard-done"><CheckCircle2 size={17}/><span>Завершено заявок</span><strong>{c.completed}</strong></div></section>
  </div>
  {role!=="employee"&&<section className="dashboard-resources"><div className="dashboard-resource"><Users size={18}/><span>Сотрудники</span><strong>{data.teamCount??"—"}</strong></div><div className="dashboard-resource"><Building2 size={18}/><span>Клиенты</span><strong>{data.clientsCount??"—"}</strong></div><div className="dashboard-resource"><MapPin size={18}/><span>Объекты</span><strong>{data.objectsCount??"—"}</strong></div></section>}
 </section>;
}
