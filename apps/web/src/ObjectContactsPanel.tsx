import { useEffect, useState, type FormEvent } from "react";
import { Mail, Phone, Plus, Star, Trash2, UserRound, X } from "lucide-react";

type Contact = {
  id: string;
  fullName: string;
  position: string | null;
  phone: string | null;
  secondaryPhone: string | null;
  email: string | null;
  notes: string | null;
  isPrimary: boolean;
};

type Draft = {
  fullName: string;
  position: string;
  phone: string;
  secondaryPhone: string;
  email: string;
  notes: string;
  isPrimary: boolean;
};

const emptyDraft: Draft = {
  fullName: "", position: "", phone: "", secondaryPhone: "", email: "", notes: "", isPrimary: false
};

async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...init.headers }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "request_failed");
  return data as T;
}

export function ObjectContactsPanel({ objectId, csrfToken, initialContacts }: { objectId: string; csrfToken: string; initialContacts: Contact[] }) {
  const [contacts, setContacts] = useState<Contact[]>(initialContacts);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
    setLoading(true);
    try {
      const result = await api<{ contacts: Contact[] }>(`/api/objects/${objectId}/contacts`);
      setContacts(result.contacts);
      setError("");
    } catch {
      setError("Не удалось загрузить ответственных.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { setContacts(initialContacts); setLoading(false); }, [objectId, initialContacts]);

  function beginEdit(contact: Contact) {
    setEditingId(contact.id);
    setDraft({
      fullName: contact.fullName,
      position: contact.position ?? "",
      phone: contact.phone ?? "",
      secondaryPhone: contact.secondaryPhone ?? "",
      email: contact.email ?? "",
      notes: contact.notes ?? "",
      isPrimary: contact.isPrimary
    });
    setShowForm(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const payload = {
      fullName: draft.fullName,
      position: draft.position || null,
      phone: draft.phone || null,
      secondaryPhone: draft.secondaryPhone || null,
      email: draft.email || null,
      notes: draft.notes || null,
      isPrimary: draft.isPrimary
    };
    try {
      if (editingId) {
        await api(`/api/objects/${objectId}/contacts/${editingId}`, {
          method: "PATCH",
          headers: { "x-csrf-token": csrfToken },
          body: JSON.stringify(payload)
        });
      } else {
        await api(`/api/objects/${objectId}/contacts`, {
          method: "POST",
          headers: { "x-csrf-token": csrfToken },
          body: JSON.stringify(payload)
        });
      }
      setDraft(emptyDraft);
      setEditingId(null);
      setShowForm(false);
      await refresh();
    } catch {
      setError("Не удалось сохранить ответственного. Проверьте ФИО и контактные данные.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(contact: Contact) {
    if (!window.confirm(`Удалить контакт «${contact.fullName}» с этого объекта?`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/objects/${objectId}/contacts/${contact.id}`, {
        method: "DELETE",
        headers: { "x-csrf-token": csrfToken }
      });
      await refresh();
    } catch {
      setError("Не удалось удалить контакт.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="object-contacts-panel">
    <div className="object-contacts-heading">
      <div><strong>Ответственные на объекте</strong><small>{contacts.length ? `${contacts.length} контактов` : "Контакты объекта"}</small></div>
      <button type="button" className="text-action" onClick={() => {
        setEditingId(null); setDraft(emptyDraft); setShowForm(value => !value);
      }}><Plus size={14}/> Добавить</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p className="muted small">Загрузка контактов…</p> : contacts.length === 0
      ? <p className="muted small">Ответственные пока не указаны.</p>
      : <div className="object-contact-list">{contacts.map(contact => <article className="object-contact-card" key={contact.id}>
        <div className="object-contact-avatar"><UserRound size={16}/></div>
        <div className="object-contact-info">
          <div className="object-contact-name"><strong>{contact.fullName}</strong>{contact.isPrimary && <span><Star size={12} fill="currentColor"/> Основной</span>}</div>
          {contact.position && <small>{contact.position}</small>}
          <div className="object-contact-details">
            {contact.phone && <span><Phone size={13}/>{contact.phone}</span>}
            {contact.secondaryPhone && <span><Phone size={13}/>{contact.secondaryPhone} · доп.</span>}
            {contact.email && <span><Mail size={13}/>{contact.email}</span>}
          </div>
          {contact.notes && <p>{contact.notes}</p>}
        </div>
        <div className="object-contact-actions">
          <button type="button" className="text-action" onClick={() => beginEdit(contact)}>Изменить</button>
          <button type="button" className="text-action danger-action" disabled={busy} onClick={() => void remove(contact)} aria-label="Удалить контакт"><Trash2 size={14}/></button>
        </div>
      </article>)}</div>}
    {showForm && <form className="object-contact-form" onSubmit={save}>
      <div className="section-title"><h4>{editingId ? "Изменить ответственного" : "Новый ответственный"}</h4>
        <button type="button" className="icon-button" onClick={() => { setShowForm(false); setEditingId(null); }} aria-label="Закрыть"><X size={16}/></button>
      </div>
      <label>ФИО<input value={draft.fullName} onChange={e => setDraft({ ...draft, fullName: e.target.value })} required maxLength={160}/></label>
      <label>Должность<input value={draft.position} onChange={e => setDraft({ ...draft, position: e.target.value })} maxLength={120}/></label>
      <div className="user-form-grid">
        <label>Телефон<input type="tel" value={draft.phone} onChange={e => setDraft({ ...draft, phone: e.target.value })} maxLength={40}/></label>
        <label>Дополнительный телефон<input type="tel" value={draft.secondaryPhone} onChange={e => setDraft({ ...draft, secondaryPhone: e.target.value })} maxLength={40}/></label>
        <label>Email<input type="email" value={draft.email} onChange={e => setDraft({ ...draft, email: e.target.value })} maxLength={254}/></label>
      </div>
      <label>Комментарий<textarea rows={2} value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} maxLength={1000}/></label>
      <label className="object-contact-primary"><input type="checkbox" checked={draft.isPrimary} onChange={e => setDraft({ ...draft, isPrimary: e.target.checked })}/> Основной ответственный за объект</label>
      <div className="form-actions">
        <button type="button" className="secondary-button" onClick={() => { setShowForm(false); setEditingId(null); }}>Отмена</button>
        <button type="submit" className="primary-button" disabled={busy || !draft.fullName.trim()}>{busy ? "Сохраняем…" : "Сохранить контакт"}</button>
      </div>
    </form>}
  </section>;
}
