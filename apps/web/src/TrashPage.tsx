import { useCallback, useEffect, useState } from "react";
import { ArchiveRestore, Trash2, RefreshCw, Clock3 } from "lucide-react";

type TrashItem = { id: string; type: "ticket" | "object" | "client"; number: number | null; title: string; parent_name: string | null; deleted_at: string };
const labels = { ticket: "Заявка", object: "Объект", client: "Клиент" };

export function TrashPage({ csrfToken, isAdmin }: { csrfToken: string; isAdmin: boolean }) {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/trash", { credentials: "same-origin" });
      if (!response.ok) throw new Error("Не удалось загрузить корзину.");
      const data = await response.json() as { items: TrashItem[] };
      setItems(data.items);
      setError("");
    } catch { setError("Не удалось загрузить корзину. Попробуйте обновить страницу."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function restore(item: TrashItem) {
    const key = item.type + ":" + item.id;
    setBusy(key); setError("");
    try {
      const response = await fetch("/api/trash/" + item.type + "/" + item.id + "/restore", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf-token": csrfToken }
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error === "restore_parent_first" ? "Сначала восстановите родительскую запись." : "Не удалось восстановить запись.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Не удалось восстановить запись."); }
    finally { setBusy(null); }
  }

  async function permanentlyDelete(item: TrashItem) {
    if (!window.confirm("Удалить запись без возможности восстановления?")) return;
    const key = item.type + ":" + item.id;
    setBusy(key); setError("");
    try {
      const response = await fetch("/api/trash/" + item.type + "/" + item.id, {
        method: "DELETE", credentials: "same-origin", headers: { "x-csrf-token": csrfToken }
      });
      if (!response.ok) throw new Error("Не удалось окончательно удалить запись.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Не удалось удалить запись."); }
    finally { setBusy(null); }
  }

  return <section className="page-content">
    <div className="page-heading"><div><p className="eyebrow">УПРАВЛЕНИЕ ДАННЫМИ</p><h1>Корзина</h1><p className="muted">Удалённые записи хранятся 30 дней. После этого система удалит их автоматически.</p></div><button className="secondary-button" type="button" onClick={() => void load()}><RefreshCw size={15}/>Обновить</button></div>
    {error && <div className="form-error" role="alert">{error}</div>}
    {items.length === 0 ? <div className="empty-panel"><div className="empty-icon"><Trash2 size={21}/></div><strong>Корзина пуста</strong><p className="muted">Удалённые заявки, объекты и клиенты появятся здесь.</p></div> :
      <div className="trash-list">{items.map(item => {
        const key = item.type + ":" + item.id;
        const days = Math.max(0, 30 - Math.floor((Date.now() - new Date(item.deleted_at).getTime()) / 86400000));
        return <article className="trash-row" key={key}>
          <div className="trash-icon"><Trash2 size={18}/></div>
          <div className="trash-info"><strong>{labels[item.type]}{item.number ? " №" + item.number : ""}: {item.title}</strong>{item.parent_name && <span>{item.parent_name}</span>}<small><Clock3 size={13}/> Удалено {new Date(item.deleted_at).toLocaleString("ru-RU")} · до автоочистки: {days} дн.</small></div>
          <div className="trash-actions"><button className="secondary-button" type="button" disabled={busy===key} onClick={() => void restore(item)}><ArchiveRestore size={15}/>Восстановить</button>{isAdmin&&<button className="text-action danger-action" type="button" disabled={busy===key} onClick={() => void permanentlyDelete(item)}>Удалить навсегда</button>}</div>
        </article>;
      })}</div>}
  </section>;
}
