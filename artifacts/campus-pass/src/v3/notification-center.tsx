import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  Bell,
  BellRing,
  CheckCheck,
  Clock3,
  Moon,
  Sunrise,
} from "lucide-react";
import { api, homeFor, useAccount, useRuntime } from "./account";

type Notice = {
  id: string;
  title: string;
  body: string;
  href: string;
  due: number;
  expires: number;
  readAt: number | null;
};
function useInbox() {
  const { user } = useAccount();
  const [items, setItems] = useState<Notice[]>([]),
    [error, setError] = useState("");
  async function refresh() {
    if (!user) return;
    try {
      setItems(await api("/api/notifications"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [user?.id]);
  return { items, error, refresh };
}
export function NotificationLink() {
  const { user } = useAccount();
  const { items } = useInbox();
  const unread = items.filter(
    (n) => !n.readAt && n.expires > Date.now() / 1000,
  ).length;
  if (!user) return null;
  return (
    <Link
      href={homeFor(user.role) + "/notifications"}
      className="notification-link"
      aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
    >
      <Bell size={20} />
      {unread > 0 && <span>{unread}</span>}
    </Link>
  );
}
export function NotificationPage() {
  const prototype = useRuntime().mode === "prototype";
  const { items, error, refresh } = useInbox();
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker
        .getRegistration()
        .then((r) => r?.pushManager.getSubscription())
        .then((s) => setEnabled(!!s))
        .catch(() => {});
  }, []);
  async function togglePush() {
    setBusy(true);
    setMessage("");
    try {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      )
        throw new Error(
          "This browser does not support push reminders. Your email and in-app reminders are still available. On iPhone, add Campus Pass to your Home Screen.",
        );
      if (!window.isSecureContext)
        throw new Error("Browser reminders need a secure HTTPS connection.");
      const config = await api("/api/notifications/push/config");
      if (!config.configured)
        throw new Error(
          "Browser reminders are awaiting server configuration. In-app reminders remain available.",
        );
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (enabled && existing) {
        await api("/api/notifications/push/unsubscribe", existing.toJSON());
        await existing.unsubscribe();
        setEnabled(false);
        setMessage("Browser reminders disabled on this device.");
        return;
      }
      if ((await Notification.requestPermission()) !== "granted")
        throw new Error(
          "Notifications were not allowed. You can enable them later in your browser settings.",
        );
      const padded =
        config.publicKey + "=".repeat((4 - (config.publicKey.length % 4)) % 4);
      const bytes = Uint8Array.from(
        atob(padded.replace(/-/g, "+").replace(/_/g, "/")),
        (c) => c.charCodeAt(0),
      );
      const subscription =
        existing ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytes,
        }));
      await api("/api/notifications/push/subscribe", subscription.toJSON());
      setEnabled(true);
      setMessage("Browser reminders enabled on this device.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">A LITTLE HEADS-UP</span>
        <h1>Stay a step ahead.</h1>
        <p className="muted">Your ride updates, without the noise.</p>
      </div>
      <div className="reminder-layout">
        <section>
          <div className="reminder-settings">
            <span className="reminder-icon">
              <BellRing />
            </span>
            <div>
              <h2>Your browser, in the loop.</h2>
              <p>
                {prototype
                  ? "This prototype shows both confirmation windows on each ride. No emails or browser push messages are sent."
                  : "Get a reminder even when Campus Pass isn’t open. Email reminders go to your verified account address."}
              </p>
              {!prototype && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={togglePush}
                >
                  {busy
                    ? "Updating…"
                    : enabled
                      ? "Disable on this device"
                      : "Enable browser reminders"}
                </button>
              )}
            </div>
          </div>
          {message && (
            <p role="status" className="feedback">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="feedback error">
              {error}
            </p>
          )}
          <div className="section-title">
            <h2>Your updates</h2>
            <button className="quiet" onClick={refresh}>
              Refresh
            </button>
          </div>
          {items.length === 0 ? (
            <div className="notification-empty">
              <CheckCheck size={32} />
              <h3>You’re all caught up.</h3>
              <p>
                Once you reserve a ride, your confirmation reminders will appear
                here when they’re due.
              </p>
            </div>
          ) : (
            items.map((n) => (
              <article
                key={n.id}
                className={`notice-card ${n.readAt ? "" : "unread"}`}
              >
                <Bell size={20} />
                <div>
                  <h3>{n.title}</h3>
                  <p>{n.body}</p>
                  <small>
                    {new Date(n.due * 1000).toLocaleString("en-GB", {
                      timeZone: "Asia/Amman",
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    · Amman
                  </small>
                  <div className="actions">
                    <Link className="text-link" href={n.href}>
                      {n.expires > Date.now() / 1000
                        ? "Review and confirm ride"
                        : "View ride"}
                    </Link>
                    {!n.readAt && (
                      <button
                        className="quiet"
                        onClick={async () => {
                          try {
                            await api(
                              "/api/notifications/" + n.id + "/read",
                              {},
                            );
                            await refresh();
                          } catch (e) {
                            setMessage(String(e));
                          }
                        }}
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))
          )}
        </section>
        <aside className="reminder-guide">
          <span className="eyebrow">TWO QUICK CHECKS</span>
          <div>
            <Moon />
            <h3>The night before</h3>
            <p>
              Confirm between 18:00 and 22:00 so your seat is ready for
              tomorrow.
            </p>
          </div>
          <div>
            <Sunrise />
            <h3>15 minutes before</h3>
            <p>
              Let us know you’re ready. This check closes 5 minutes before
              departure.
            </p>
          </div>
          <p className="fine">
            <Clock3 size={15} />
            All reminder times follow Amman time. Opening a reminder never
            confirms a trip automatically.
          </p>
        </aside>
      </div>
    </>
  );
}
