import { useRef, useState, useSyncExternalStore } from "react";
import { seed, type Command, type DemoState } from "./domain";
import { LIVE, api, getAccount, authSubscribe } from "./account";
export type Identity = {
  role: "student" | "driver" | "operations";
  id: string;
};
let state: DemoState = { ...seed(), now: new Date().toISOString() };
if (LIVE) {
  state = {
    ...state,
    students: [],
    drivers: [],
    history: [],
    runs: [],
    plans: [],
    live: true,
    bookingRequests: [],
  };
}
let loaded = false,
  connection = "Connecting to Campus Pass…";
const listeners = new Set<() => void>();
const tokens = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();
const notify = () => listeners.forEach((fn) => fn());
const identity = (): Identity =>
  location.pathname.includes("operations")
    ? { role: "operations", id: "ops" }
    : location.pathname.includes("driver")
      ? { role: "driver", id: sessionStorage.getItem("campus-captain") || "b" }
      : { role: "student", id: "lina" };
const base =
  (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "") + "/api/v3";
async function json(path: string, init: RequestInit = {}) {
  const response = await fetch(base + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "The booking API is unavailable. Start the Campus Pass server and reconnect.",
    );
  const body = await response.json();
  if (!response.ok)
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : "Check your locations, dates and times, then try again.",
    );
  return body;
}
async function request(path: string, init: RequestInit = {}, who = identity()) {
  if (LIVE)
    return api(
      "/api/v3" + path,
      init.body ? JSON.parse(String(init.body)) : undefined,
      init.method || "GET",
    );
  const key = who.role + who.id;
  if (!tokens.has(key))
    tokens.set(
      key,
      (await json("/session", { method: "POST", body: JSON.stringify(who) }))
        .token,
    );
  return json(path, {
    ...init,
    headers: { Authorization: `Bearer ${tokens.get(key)}` },
  });
}
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}
function save(next: DemoState) {
  state = next;
  loaded = true;
  connection = "";
  notify();
}
export const adapter = {
  getSnapshot: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  async refresh() {
    return serial(async () => {
      if (LIVE && !getAccount()) {
        connection = "";
        loaded = false;
        notify();
        return;
      }
      try {
        save(await request("/state"));
      } catch (error) {
        connection = `Connection unavailable. ${error instanceof Error ? error.message : "Retry to reconnect."}`;
        tokens.clear();
        notify();
      }
    });
  },
  async execute(command: Command, key: string, who?: Identity) {
    return serial(async () => {
      save(
        await request(
          "/commands",
          { method: "POST", body: JSON.stringify({ command, key }) },
          who,
        ),
      );
    });
  },
  async call(path: string, data: unknown) {
    return serial(async () => {
      save(await api("/api/v3" + path, data));
    });
  },
  async reset(clockMode: "real" | "test" = "real", now?: string) {
    return serial(async () => {
      save(
        await request(
          "/reset",
          {
            method: "POST",
            body: JSON.stringify({
              confirm: "RESET_CAMPUS_SANDBOX",
              clockMode,
              now,
            }),
          },
          { role: "operations", id: "ops" },
        ),
      );
      sessionStorage.removeItem("campus-plan-draft-v4");
    });
  },
};
if (LIVE)
  authSubscribe(() => {
    void adapter.refresh();
  });
void adapter.refresh();
setInterval(() => {
  if (!document.hidden) void adapter.refresh();
}, 5000);
window.addEventListener("focus", () => {
  void adapter.refresh();
});
export function useCampus() {
  return useSyncExternalStore(adapter.subscribe, adapter.getSnapshot);
}
export function useConnection() {
  const message = useSyncExternalStore(adapter.subscribe, () => connection);
  return { message, loaded };
}
export function useAction(who?: Identity) {
  const [busy, setBusy] = useState(false),
    pending = useRef(false);
  const retry = useRef<{ fingerprint: string; key: string } | null>(null);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  async function act(command: Command, success = "Saved", key?: string) {
    if (pending.current) return false;
    const fingerprint = JSON.stringify(command);
    const requestKey =
      key ||
      (retry.current?.fingerprint === fingerprint
        ? retry.current.key
        : crypto.randomUUID());
    retry.current = { fingerprint, key: requestKey };
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adapter.execute(command, requestKey, who);
      retry.current = null;
      setNotice(success);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { act, busy, error, notice, setError };
}
export async function searchPlaces(query: string) {
  return request(`/places?q=${encodeURIComponent(query)}`);
}
