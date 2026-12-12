import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Save, UserRound } from "lucide-react";

type Profile = {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: "admin" | "manager" | "dispatcher" | "employee";
};

async function readJson(response: Response) {
  return response.json().catch(() => ({})) as Promise<Record<string, unknown>>;
}

export function ProfilePage({
  csrfToken,
  onProfileSaved
}: {
  csrfToken: string;
  onProfileSaved: (profile: Profile) => void;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/profile", { credentials: "same-origin" })
      .then(async response => {
        const data = await readJson(response);
        if (!response.ok) throw new Error("profile_load_failed");
        return data.profile as Profile;
      })
      .then(value => {
        if (active) setProfile(value);
      })
      .catch(() => {
        if (active) setProfileError("Не удалось загрузить личные данные.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    setSavingProfile(true);
    setProfileError("");
    setProfileMessage("");
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({
          firstName: profile.firstName,
          lastName: profile.lastName,
          phone: profile.phone || null
        })
      });
      const data = await readJson(response);
      if (!response.ok) throw new Error("profile_save_failed");
      const next = data.profile as Profile;
      setProfile(next);
      onProfileSaved(next);
      setProfileMessage("Личные данные сохранены.");
    } catch {
      setProfileError("Не удалось сохранить личные данные.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setSavingPassword(true);
    setPasswordError("");
    setPasswordMessage("");
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ currentPassword, newPassword, repeatPassword })
      });
      const data = await readJson(response);
      if (!response.ok) {
        const code = typeof data.error === "string" ? data.error : "";
        if (code === "current_password_incorrect") throw new Error("current_password_incorrect");
        if (code === "passwords_do_not_match") throw new Error("passwords_do_not_match");
        if (code === "choose_a_new_password") throw new Error("choose_a_new_password");
        throw new Error("password_change_failed");
      }
      setCurrentPassword("");
      setNewPassword("");
      setRepeatPassword("");
      setPasswordMessage("Пароль изменён. Остальные активные сеансы завершены.");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setPasswordError(code === "current_password_incorrect"
        ? "Текущий пароль указан неверно."
        : code === "passwords_do_not_match"
          ? "Новые пароли не совпадают."
          : code === "choose_a_new_password"
            ? "Выберите пароль, отличный от первоначального."
            : "Не удалось изменить пароль.");
    } finally {
      setSavingPassword(false);
    }
  }

  return <section className="page-content">
    <div className="page-heading">
      <div>
        <p className="eyebrow">УЧЁТНАЯ ЗАПИСЬ</p>
        <h1>Мой профиль</h1>
        <p className="muted">Личные данные, пароль и безопасность входа.</p>
      </div>
    </div>
    {loading ? <p className="muted">Загрузка профиля…</p> : !profile ? <div className="form-error" role="alert">{profileError || "Профиль недоступен."}</div> : <div className="profile-settings-grid">
      <form className="settings-card" onSubmit={saveProfile}>
        <div className="settings-card-title">
          <UserRound size={19}/>
          <div><h2>Личные данные</h2><p>Эти сведения отображаются коллегам в рабочем пространстве.</p></div>
        </div>
        <label>Логин<input value={profile.username} readOnly/></label>
        <label>Имя<input value={profile.firstName} onChange={event => setProfile(current => current ? { ...current, firstName: event.target.value } : current)} required maxLength={100}/></label>
        <label>Фамилия<input value={profile.lastName} onChange={event => setProfile(current => current ? { ...current, lastName: event.target.value } : current)} required maxLength={100}/></label>
        <label>Телефон<input value={profile.phone ?? ""} onChange={event => setProfile(current => current ? { ...current, phone: event.target.value } : current)} maxLength={40} placeholder="+371…"/></label>
        {profileError && <div className="form-error" role="alert">{profileError}</div>}
        {profileMessage && <div className="settings-success" role="status">{profileMessage}</div>}
        <div className="form-actions"><button className="primary-button" disabled={savingProfile}><Save size={15}/>{savingProfile ? "Сохраняем…" : "Сохранить данные"}</button></div>
      </form>
      <form className="settings-card" onSubmit={changePassword}>
        <div className="settings-card-title">
          <KeyRound size={19}/>
          <div><h2>Изменить пароль</h2><p>После смены пароля другие активные сеансы будут завершены.</p></div>
        </div>
        <label>Текущий пароль<input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required/></label>
        <label>Новый пароль<input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} required maxLength={200}/></label>
        <label>Повторите новый пароль<input type="password" autoComplete="new-password" value={repeatPassword} onChange={event => setRepeatPassword(event.target.value)} required maxLength={200}/></label>
        {passwordError && <div className="form-error" role="alert">{passwordError}</div>}
        {passwordMessage && <div className="settings-success" role="status">{passwordMessage}</div>}
        <div className="form-actions"><button className="primary-button" disabled={savingPassword}><KeyRound size={15}/>{savingPassword ? "Меняем…" : "Изменить пароль"}</button></div>
      </form>
    </div>}
  </section>;
}
