import { useCallback, useEffect, useState } from "react";
import { Bell, Check, Clock3, GraduationCap, RefreshCw, Sparkles } from "lucide-react";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { getDatabase } from "../lib/database";
import { generateDueNotifications, listNotifications, loadStudyPreferences, markAllNotificationsRead, markNotificationRead, type StudyNotification } from "../lib/study-plan";

interface Props { desktop: boolean; onOpenStudyPlan: () => void }

export default function Notifications({ desktop, onOpenStudyPlan }: Props) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<StudyNotification[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const unread = items.filter((item) => !item.read_at).length;

  const refresh = useCallback(async () => {
    if (!desktop) return;
    try {
      const db = await getDatabase();
      const [rows, preferences] = await Promise.all([listNotifications(db, 30), loadStudyPreferences(db)]);
      setItems(rows);
      setEnabled(preferences.in_app_notifications);
    } catch { /* The shell remains usable if SQLite is not ready yet. */ }
  }, [desktop]);

  const checkDue = useCallback(async () => {
    if (!desktop) return;
    try {
      const db = await getDatabase();
      const result = await generateDueNotifications(db);
      if (result.allowSystem && result.notifications.length) {
        for (const item of result.notifications) {
          try { sendNotification({ title: item.title, body: item.message }); }
          catch { /* OS permission errors must not block internal reminders. */ }
        }
      }
      if (result.notifications.length) await refresh();
    } catch { /* Retry the reminder check at the next interval. */ }
  }, [desktop, refresh]);

  useEffect(() => {
    const handleRefresh = () => { void refresh(); };
    window.addEventListener("hermione:notifications-changed", handleRefresh);
    return () => window.removeEventListener("hermione:notifications-changed", handleRefresh);
  }, [refresh]);

  useEffect(() => {
    void refresh(); void checkDue();
    const timer = window.setInterval(() => { void checkDue(); void refresh(); }, 60000);
    return () => window.clearInterval(timer);
  }, [refresh, checkDue]);

  async function openItem(item: StudyNotification) {
    setLoading(true);
    try {
      const db = await getDatabase();
      if (!item.read_at) await markNotificationRead(db, item.id);
      await refresh(); setOpen(false); onOpenStudyPlan();
    } finally { setLoading(false); }
  }
  async function markAll() {
    try { const db = await getDatabase(); await markAllNotificationsRead(db); await refresh(); }
    catch { /* Keep the list available if marking read fails. */ }
  }
  const iconFor = (type: string) => type === "review" ? <RefreshCw size={15} /> : type === "session" ? <Clock3 size={15} /> : type === "result" ? <GraduationCap size={15} /> : <Sparkles size={15} />;

  return <div className="notification-anchor">
    <button className={"notification-bell " + (open ? "active" : "")} title="Centro notifiche" aria-label="Centro notifiche" onClick={() => { setOpen((value) => !value); void refresh(); }}>
      <Bell size={17} />{enabled && unread > 0 && <span className="notification-count">{unread > 9 ? "9+" : unread}</span>}
    </button>
    {open && <div className="notification-popover">
      <div className="notification-popover-head"><div><strong>Notifiche</strong><small>{enabled ? unread + " da leggere" : "Centro notifiche disattivato"}</small></div><button className="text-button" disabled={!unread} onClick={() => void markAll()}><Check size={13} /> Segna tutte come lette</button></div>
      {!enabled ? <div className="notification-empty">Attiva il centro notifiche nelle preferenze del Piano di Studio.</div> : items.length ? <div className="notification-list">{items.map((item) => <button key={item.id} className={"notification-entry " + (!item.read_at ? "unread" : "")} onClick={() => void openItem(item)} disabled={loading}><span className={"notification-entry-icon " + item.priority}>{iconFor(item.type)}</span><span className="notification-entry-copy"><strong>{item.title}</strong><small>{item.message}</small><time>{new Date(item.created_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}</time></span></button>)}</div> : <div className="notification-empty">Non ci sono ancora notifiche. Hermione ti avviserà per sessioni, ripassi e aggiornamenti del tutor.</div>}
      <div className="notification-popover-foot"><button className="text-button" onClick={() => { setOpen(false); onOpenStudyPlan(); }}>Apri Piano di Studio →</button></div>
    </div>}
  </div>;
}
