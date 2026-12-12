import { useState } from "react";
import { Activity, Bell, BriefcaseBusiness, ClipboardList, LayoutDashboard, Moon, Search, Settings, Sun, Users } from "lucide-react";

const nav = [
  { label: "Обзор", icon: LayoutDashboard },
  { label: "Заявки", icon: ClipboardList, count: "12" },
  { label: "Клиенты и объекты", icon: BriefcaseBusiness },
  { label: "Сотрудники", icon: Users }
];

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  return (
    <div className={`app-shell ${theme}`}>
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Activity size={21} /></div><div><strong>Диспетчерская</strong><span>Система обслуживания</span></div></div>
        <div className="workspace-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav>{nav.map(({ label, icon: Icon, count }) => <button className={label === "Обзор" ? "nav-item active" : "nav-item"} key={label}><Icon size={18}/><span>{label}</span>{count && <small>{count}</small>}</button>)}</nav>
        <div className="sidebar-bottom"><button className="nav-item"><Settings size={18}/><span>Настройки</span></button><div className="profile"><div className="avatar">А</div><div><strong>Администратор</strong><span>Полный доступ</span></div></div></div>
      </aside>
      <main className="main-area">
        <header className="topbar"><div className="breadcrumb">Рабочее пространство <span>/</span> Обзор</div><div className="top-actions"><button className="icon-button" aria-label="Поиск"><Search size={18}/></button><button className="icon-button" aria-label="Уведомления"><Bell size={18}/></button><button className="icon-button" aria-label="Переключить тему" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>{theme === "light" ? <Moon size={18}/> : <Sun size={18}/>}</button></div></header>
        <section className="page-content">
          <div className="page-heading"><div><p className="eyebrow">ПОНЕДЕЛЬНИК · РАБОЧИЙ ОБЗОР</p><h1>Добро пожаловать</h1><p className="muted">Здесь будет собрана текущая работа диспетчерской.</p></div><button className="primary-button">＋ Создать заявку</button></div>
          <div className="notice"><div className="notice-icon"><Activity size={20}/></div><div><strong>Основа системы создана</strong><p>Далее подключаются авторизация, база данных и полноценный рабочий процесс заявок.</p></div></div>
          <div className="section-title"><h2>Состояние системы</h2><span>Предварительный интерфейс</span></div>
          <div className="stat-grid"><article className="stat-card"><span>Новые заявки</span><strong>—</strong><small>Будут отображаться после подключения API</small></article><article className="stat-card"><span>В работе</span><strong>—</strong><small>Текущие задачи сотрудников</small></article><article className="stat-card"><span>Ожидают оборудования</span><strong>—</strong><small>Заявки с отметкой получения</small></article><article className="stat-card"><span>Свободные сотрудники</span><strong>—</strong><small>Доступность команды</small></article></div>
          <div className="empty-panel"><div className="empty-icon"><ClipboardList size={23}/></div><h3>Рабочие заявки появятся здесь</h3><p>Сейчас это каркас интерфейса. Он не имитирует подключённые данные и не создаёт фиктивные заявки.</p></div>
        </section>
      </main>
    </div>
  );
}
