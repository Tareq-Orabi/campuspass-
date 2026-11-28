import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Link, useLocation } from "wouter";
import type { Place } from "./domain";
import {
  CarFront,
  GraduationCap,
  Mail,
  ShieldCheck,
  Bell,
  LogOut,
} from "lucide-react";

export const LIVE = import.meta.env.VITE_CAMPUS_SANDBOX !== "1";
export type Account = {
  id: string;
  name: string;
  email: string;
  role: "student" | "driver" | "operations";
  verified: boolean;
  approved: boolean;
  profile: { plate?: string; capacity?: number };
};
let session: { user: Account | null; ready: boolean; error: string } = {
  user: null,
  ready: !LIVE,
  error: "",
};
let csrf = "";
const watchers = new Set<() => void>();
const emit = () => watchers.forEach((fn) => fn());
export const authSubscribe = (fn: () => void) => {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
};
export const getAccount = () => session.user;
export const homeFor = (role?: string) =>
  role === "operations"
    ? "/operations"
    : role === "driver"
      ? "/driver"
      : "/student";
export async function api(
  path: string,
  data?: unknown,
  method = data === undefined ? "GET" : "POST",
  timeoutMs = 20000,
) {
  const response = await fetch(
    (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "") + path,
    {
      method,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(runtime.mode === "prototype"
          ? { "X-Campus-Workspace": workspaceRole() }
          : {}),
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "The booking server is unavailable. Please try again shortly.",
    );
  const body = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== "/api/auth/login") {
      session = { user: null, ready: true, error: "" };
      csrf = "";
      emit();
    }
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : "Check the information you entered and try again.",
    );
  }
  return body;
}
let accountRequest = 0;
const workspaceRole = () =>
  location.pathname.startsWith("/operations")
    ? "operations"
    : location.pathname.startsWith("/driver")
      ? "driver"
      : "student";
export async function refreshAccount() {
  const requestId = ++accountRequest;
  try {
    const result = await api("/api/auth/me");
    if (requestId !== accountRequest) return;
    csrf = result.csrf;
    session = { user: result.user, ready: true, error: "" };
  } catch (e) {
    if (requestId !== accountRequest) return;
    session = {
      user: null,
      ready: true,
      error:
        e instanceof Error &&
        !e.message.includes("Sign in") &&
        !e.message.includes("session")
          ? e.message
          : "",
    };
  }
  emit();
}
type QuickAccount = {
  label: string;
  role: string;
  email: string;
  password: string;
  name: string;
};
let runtime: { mode: string; quickAccess: QuickAccount[]; campus?: Place } = {
  mode: "loading",
  quickAccess: [],
};
export function useRuntime() {
  return useSyncExternalStore(authSubscribe, () => runtime);
}
const defaultCampus: Place = {
  label: "Al-Ahliyya Amman University",
  lat: 32.04695,
  lng: 35.7786,
};
export function useCampusLocation() {
  return useRuntime().campus ?? defaultCampus;
}
export async function reconnectWorkspace() {
  runtime = { mode: "loading", quickAccess: [] };
  emit();
  try {
    const value = await api("/api/config");
    if (!["prototype", "live"].includes(value.mode))
      throw new Error("Unknown workspace mode");
    runtime = value;
    emit();
    await refreshAccount();
  } catch {
    runtime = { mode: "unavailable", quickAccess: [] };
    emit();
  }
}
if (LIVE) void reconnectWorkspace();
export function useAccount() {
  return useSyncExternalStore(authSubscribe, () => session);
}

export async function signOut() {
  if ("serviceWorker" in navigator) {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await api("/api/notifications/push/unsubscribe", subscription.toJSON());
      await subscription.unsubscribe();
    }
  }
  await api("/api/auth/logout", {});
  csrf = "";
  session = { user: null, ready: true, error: "" };
  sessionStorage.removeItem("campus-plan-draft-v4");
  sessionStorage.removeItem("campus-plan-draft-v5");
  emit();
}

export function AccountGate({ children }: { children: ReactNode }) {
  const auth = useAccount();
  const runtime = useRuntime();
  const [path, navigate] = useLocation();
  const publicPage = path === "/" || path.startsWith("/account");
  const allowed =
    publicPage ||
    (auth.user &&
      (path.startsWith(homeFor(auth.user.role)) ||
        (auth.user.role === "student" && ["/plan", "/trips"].includes(path))));
  useEffect(() => {
    if (runtime.mode === "prototype") {
      if (path.startsWith("/account")) {
        navigate("/student");
        return;
      }
      if (auth.ready && !auth.error && auth.user?.role !== workspaceRole())
        void refreshAccount();
      return;
    }
    if (["loading", "unavailable"].includes(runtime.mode)) return;
    if (LIVE && auth.ready && !publicPage && !allowed)
      navigate(auth.user ? homeFor(auth.user.role) : "/account/sign-in");
  }, [
    auth.ready,
    auth.error,
    auth.user,
    publicPage,
    allowed,
    navigate,
    path,
    runtime.mode,
  ]);
  if (
    LIVE &&
    (runtime.mode === "unavailable" ||
      (runtime.mode === "prototype" && auth.error))
  )
    return (
      <div className="empty-state" role="alert">
        <h2>Let’s reconnect your workspace.</h2>
        <p>
          Your booking service is temporarily unavailable. Your saved journeys
          stay in place.
        </p>
        <button className="primary" onClick={() => void reconnectWorkspace()}>
          Try again
        </button>
      </div>
    );
  if (
    LIVE &&
    (runtime.mode === "loading" ||
      (runtime.mode === "prototype" && path.startsWith("/account")))
  )
    return <div className="account-loading">Opening prototype…</div>;
  if (!LIVE || publicPage) return <>{children}</>;
  if (!auth.ready || !allowed)
    return (
      <div className="account-loading" role="status">
        Opening your workspace…
      </div>
    );
  return (
    <>
      {(!auth.user?.verified ||
        (auth.user.role === "driver" && !auth.user.approved)) && (
        <AccountStatus />
      )}
      {children}
    </>
  );
}

export function AccountStatus() {
  const { user } = useAccount();
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="account-status">
      <ShieldCheck size={23} />
      <div>
        <b>
          {!user?.verified
            ? "Verify your email to get started"
            : "Your captain application is under review"}
        </b>
        <p>
          {!user?.verified
            ? `We’ll send a verification link to ${user?.email}. Verify it before booking or accepting a route.`
            : "Operations will review your vehicle details before you can receive assignments."}
        </p>
        {message && <p role="status">{message}</p>}
      </div>
      {!user?.verified && (
        <button
          className="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setMessage((await api("/api/auth/resend", {})).message);
            } catch (e) {
              setMessage(String(e instanceof Error ? e.message : e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Resend email
        </button>
      )}
    </div>
  );
}

export function AccountPage() {
  const [path, navigate] = useLocation();
  const { user } = useAccount();
  const runtime = useRuntime();
  const [prefill, setPrefill] = useState<QuickAccount | null>(null);
  const mode = path.split("/").pop() || "sign-in";
  const [role, setRole] = useState<"student" | "driver">("student");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get("token") || "",
  );
  const register = mode === "register",
    forgot = mode === "forgot",
    verify = mode === "verify",
    reset = mode === "reset";
  useEffect(() => {
    setError("");
    setNotice("");
  }, [mode]);
  useEffect(() => {
    if (runtime.mode === "prototype" && ["register", "forgot"].includes(mode))
      navigate("/account/sign-in");
  }, [runtime.mode, mode, navigate]);
  const title = register
    ? "Your campus journey starts here."
    : verify
      ? "One step closer to your ride."
      : reset
        ? "A fresh start for your account."
        : forgot
          ? "Let’s get you back in."
          : "Good to see you again.";
  return (
    <div className="account-layout">
      <section className="account-story">
        <span className="eyebrow">YOUR CAMPUS CONNECTION</span>
        <h1>{title}</h1>
        <p>Less planning around the commute. More room for your day.</p>
        <div className="account-benefits">
          <div>
            <GraduationCap />
            <span>
              <b>Made for campus life</b>Plan a week or a month in one place.
            </span>
          </div>
          <div>
            <Bell />
            <span>
              <b>A little nudge, right on time</b>Confirm the night before and
              15 minutes before pickup.
            </span>
          </div>
          <div>
            <ShieldCheck />
            <span>
              <b>Your ride, clearly priced</b>Private in JOD. Campus Balance for
              Shared.
            </span>
          </div>
        </div>
        <div className="coded-road" aria-hidden="true">
          <span />
          <span />
          <CarFront size={54} />
        </div>
      </section>
      <section className="account-card">
        <div className="account-card-icon">
          <Mail size={25} />
        </div>
        <h2>
          {register
            ? "Create your account"
            : verify
              ? "Verify your email"
              : reset
                ? "Choose a new password"
                : forgot
                  ? "Reset your password"
                  : "Sign in to Campus Pass"}
        </h2>
        <p className="muted">
          {register
            ? "Choose how you’ll travel with us."
            : verify
              ? "Confirm that this email belongs to you."
              : forgot
                ? "We’ll email you a link to reset your password."
                : "Your plans and reminders, all together."}
        </p>
        {runtime.mode === "prototype" && !verify && !reset && !forgot && (
          <div className="prototype-access">
            <div>
              <span className="prototype-tag">PROTOTYPE</span>
              <b>Skip the typing. Pick a workspace.</b>
            </div>
            <p>
              Sample accounts, ready to explore. No email verification needed.
            </p>
            <div className="quick-access-buttons">
              {runtime.quickAccess.map((account) => (
                <button
                  className="secondary"
                  type="button"
                  key={account.role}
                  onClick={() => {
                    setPrefill(account);
                    setError("");
                    setNotice("");
                    if (register) navigate("/account/sign-in");
                  }}
                  aria-pressed={prefill?.role === account.role}
                >
                  {account.role === "student" ? (
                    <GraduationCap size={18} />
                  ) : account.role === "driver" ? (
                    <CarFront size={18} />
                  ) : (
                    <ShieldCheck size={18} />
                  )}
                  Fill {account.label}
                </button>
              ))}
            </div>
            {prefill && (
              <p className="quick-access-hint" role="status">
                {prefill.label} details filled. Press Sign in to open the
                workspace.
              </p>
            )}
          </div>
        )}
        {register && (
          <div className="segments account-role">
            <button
              type="button"
              aria-pressed={role === "student"}
              onClick={() => setRole("student")}
            >
              <GraduationCap size={18} />
              Student
            </button>
            <button
              type="button"
              aria-pressed={role === "driver"}
              onClick={() => setRole("driver")}
            >
              <CarFront size={18} />
              Captain
            </button>
          </div>
        )}
        <form
          key={mode + (prefill?.role || "")}
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            setNotice("");
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            try {
              if (register) {
                const result = await api("/api/auth/register", {
                  ...fields,
                  role,
                  ...(role === "driver"
                    ? { capacity: Number(fields.capacity) }
                    : {}),
                });
                setNotice(result.message);
              } else if (verify || reset) {
                const result = await api("/api/auth/" + mode, {
                  token,
                  ...fields,
                });
                setNotice(result.message);
                if (verify && user) await refreshAccount();
              } else if (forgot)
                setNotice((await api("/api/auth/forgot", fields)).message);
              else {
                const result = await api("/api/auth/login", fields);
                csrf = result.csrf;
                session = { user: result.user, ready: true, error: "" };
                sessionStorage.removeItem("campus-plan-draft-v4");
                sessionStorage.removeItem("campus-plan-draft-v5");
                emit();
                navigate(homeFor(result.user.role));
              }
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {register && (
            <label className="field">
              Full name
              <input
                name="name"
                defaultValue={prefill?.name || ""}
                autoComplete="name"
                required
                minLength={2}
                maxLength={80}
              />
            </label>
          )}
          {!verify && !reset && (
            <label className="field">
              Email address
              <input
                name="email"
                defaultValue={prefill?.email || ""}
                type="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </label>
          )}
          {!verify && !forgot && (
            <label className="field">
              {reset ? "New password" : "Password"}
              <input
                name="password"
                defaultValue={prefill?.password || ""}
                type="password"
                autoComplete={
                  register || reset ? "new-password" : "current-password"
                }
                required
                minLength={register || reset ? 12 : 1}
                maxLength={128}
              />
              {(register || reset) && (
                <small>
                  Use at least 12 characters. A memorable passphrase works well.
                </small>
              )}
            </label>
          )}
          {register && role === "driver" && (
            <div className="account-vehicle">
              <label className="field">
                Vehicle plate
                <input name="plate" required minLength={3} maxLength={30} />
              </label>
              <label className="field">
                Passenger seats
                <select name="capacity" defaultValue="4">
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {error && (
            <p className="feedback error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="feedback success" role="status">
              {notice}
            </p>
          )}
          {(verify || reset) && !token ? (
            <p className="feedback warning">
              Open the link from your email to continue.
            </p>
          ) : (
            <button
              className="primary wide"
              disabled={busy || (!!notice && (verify || reset || register))}
            >
              {busy
                ? "Please wait…"
                : register
                  ? "Create account"
                  : verify
                    ? "Verify email"
                    : reset
                      ? "Save new password"
                      : forgot
                        ? "Send reset link"
                        : "Sign in"}
            </button>
          )}
        </form>
        {runtime.mode !== "prototype" && (
          <div className="account-links">
            {runtime.mode !== "prototype" &&
              !register &&
              !verify &&
              !forgot &&
              !reset && <Link href="/account/forgot">Forgot password?</Link>}
            <Link
              href={
                register || forgot || reset || verify
                  ? "/account/sign-in"
                  : "/account/register"
              }
            >
              {register || forgot || reset || verify
                ? "Back to sign in"
                : "New here? Create an account"}
            </Link>
          </div>
        )}
        {register && role === "driver" && (
          <p className="fine">
            Verify your email, then operations will review your captain
            application.
          </p>
        )}
      </section>
    </div>
  );
}

export function AccountMenu() {
  const { user } = useAccount();
  const runtime = useRuntime();
  const [, navigate] = useLocation();
  const [error, setError] = useState("");
  if (runtime.mode === "prototype")
    return <span className="prototype-tag">No sign-in needed</span>;
  if (!user)
    return (
      <div className="actions">
        <Link className="quiet" href="/account/sign-in">
          Sign in
        </Link>
        <Link className="primary" href="/account/register">
          Get started
        </Link>
      </div>
    );
  return (
    <div className="account-menu">
      <span className="demo-avatar">
        {user.name
          .split(" ")
          .map((n) => n[0])
          .slice(0, 2)
          .join("")}
      </span>
      <span className="account-name">
        {user.name}
        <small>{user.role === "driver" ? "Captain" : user.role}</small>
      </span>
      <button
        className="quiet"
        aria-label="Sign out"
        onClick={async () => {
          try {
            await signOut();
            navigate("/account/sign-in");
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        <LogOut size={18} />
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
