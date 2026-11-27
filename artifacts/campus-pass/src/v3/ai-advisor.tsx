import { useEffect, useRef, useState } from "react";
import { BrainCircuit, Sparkles } from "lucide-react";
import { api, useRuntime } from "./account";
import { useCampus } from "./adapter";
import { coinPrice, date, time, type ReturnOption } from "./domain";

type Result = {
  source: "ai" | "rules" | "none";
  model: string | null;
  message: string;
  summary?: string;
  ranked: (ReturnOption & { facts: string[] })[];
  example: boolean;
  requestId: string | null;
  revision: number | null;
  notice: string;
  cached: boolean;
};
export function AIAdvisor() {
  const state = useCampus(),
    runtime = useRuntime();
  const requests = (state.bookingRequests || []).filter(
    (r) =>
      r.direction === "Return" &&
      ["scheduled", "waiting", "choices"].includes(r.status),
  );
  const [selected, setSelected] = useState(""),
    [priority, setPriority] = useState("balanced"),
    [budget, setBudget] = useState("5"),
    [wait, setWait] = useState("60");
  const [result, setResult] = useState<Result | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const generation = useRef(0);
  const target =
    (selected === "example" || requests.some((r) => r.id === selected)
      ? selected
      : "") ||
    requests[0]?.id ||
    (runtime.mode === "prototype" ? "example" : "");
  const revision = requests.find((r) => r.id === target)?.revision;
  useEffect(() => {
    generation.current++;
    setResult(null);
    setBusy(false);
    setError("");
  }, [target, priority, budget, wait, revision]);
  async function recommend() {
    const ticket = ++generation.current;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const value = await api(
        "/api/ai/recommend",
        {
          requestId: target === "example" ? null : target,
          example: target === "example",
          priority,
          budget: Math.round(Number(budget) * 1000),
          maxWait: Number(wait),
        },
        "POST",
        60000,
      );
      if (ticket === generation.current) setResult(value);
    } catch (e) {
      if (ticket === generation.current)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }
  return (
    <section className="ai-advisor" id="campus-ai" aria-label="AI ride advisor">
      <div className="section-title">
        <div>
          <span className="eyebrow">
            <BrainCircuit size={18} /> CAMPUS AI
          </span>
          <h2>A better ride for your priorities.</h2>
        </div>
        <span className="status">AI ride comparison</span>
      </div>
      <p>
        Compare eligible rides and captains by cost, wait and arrival. AI
        recommends; you choose. No automatic booking or charge.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void recommend();
        }}
      >
        <div className="ai-controls">
          <label className="field">
            Compare
            <select
              value={target}
              onChange={(e) => setSelected(e.target.value)}
            >
              {requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {date(r.pickup)} · {time(r.pickup)} return
                </option>
              ))}
              {runtime.mode === "prototype" && (
                <option value="example">Try the noon-return example</option>
              )}
              {!target && <option value="">Plan a return first</option>}
            </select>
          </label>
          <label className="field">
            What matters most?
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              <option value="balanced">Balance cost and waiting</option>
              <option value="cheapest">Spend fewer coins</option>
              <option value="fastest">Get home sooner</option>
            </select>
          </label>
          <label className="field">
            Budget · coins
            <input
              type="number"
              min="0.01"
              max="100"
              step="0.01"
              required
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </label>
          <label className="field">
            Maximum wait · minutes
            <input
              type="number"
              min="0"
              max="180"
              step="1"
              required
              value={wait}
              onChange={(e) => setWait(e.target.value)}
            />
          </label>
        </div>
        {target === "example" && (
          <p className="ai-example">
            Example data · 12:00 Private for 3.20 coins, 12:15 Shared for 2.40,
            or 13:00 Shared for 2.00. Change your priority and let the real
            model compare them. These examples are not bookings.
          </p>
        )}
        <button className="primary" disabled={busy || !target}>
          <Sparkles size={17} />
          {busy
            ? "AI is thinking · this may take a minute…"
            : "Ask AI to compare"}
        </button>
      </form>
      <div aria-live="polite">
        {error && (
          <p role="alert" className="feedback error">
            {error}
          </p>
        )}
        {result && (
          <div className="ai-result">
            <div className="section-title">
              <h3>
                {result.source === "ai"
                  ? "AI recommendation"
                  : result.source === "rules"
                    ? "Basic comparison · AI unavailable"
                    : "No suitable ride"}
              </h3>
              {result.source === "ai" && (
                <span className="status">
                  Qwen · {result.cached ? "recent result" : "model inference"}
                </span>
              )}
            </div>
            <p>{result.message}</p>
            {result.summary && (
              <p className="return-search-note">{result.summary}</p>
            )}
            {result.ranked.map((o, i) => (
              <article className="ai-ranked" key={o.id}>
                <span className="ai-rank">{i + 1}</span>
                <div>
                  <h4>
                    {o.mode === "PRIVATE" ? "Private" : "Shared"} ·{" "}
                    {time(o.pickup)}
                    {i === 0 ? " · Suggested first" : ""}
                  </h4>
                  <p>
                    {o.driverName} · {o.seatsAvailable} available{" "}
                    {o.seatsAvailable === 1 ? "seat" : "seats"} ·{" "}
                    {coinPrice(o.fare)}
                  </p>
                  <div className="ai-facts">
                    {o.facts.map((f) => (
                      <span key={f}>{f}</span>
                    ))}
                  </div>
                </div>
              </article>
            ))}
            <p className="fine">{result.notice}</p>
            <small>
              Model: {result.model || "Not used"}. Only anonymous ride facts are
              sent to the local model.
            </small>
          </div>
        )}
      </div>
    </section>
  );
}
