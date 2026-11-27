"""Server-only, opt-in model orchestration. The parent enforces a hard process deadline."""
import json
import os
import sys
from time import time
from urllib.error import URLError
from urllib.request import Request, urlopen

from .ops_analysis import Analyst, TOOLS

DESCRIPTIONS = (
    "Read this analysis's immutable snapshot and demand counts.", "Calculate the nearest feasible baseline.",
    "Simulate the optimized assignment on the same inputs.", "Read the independent, illustrative unit-economics example.",
    "Compare and validate both stored runs.", "Save a recommendation for human approval. Does not book any trip.",
)


def explain_with_model(agent, model, key, base):
    schemas = [{"type": "function", "function": {"name": name, "description": desc,
                "parameters": {"type": "object", "properties": {}, "additionalProperties": False}}}
               for name, desc in zip(TOOLS, DESCRIPTIONS)]
    messages = [{"role": "system", "content": "Analyze this simulated campus dataset. Use the available tools to read the snapshot, evaluate the baseline, simulate the alternative, evaluate economics and compare. You may save a pending recommendation. Explain actual returned figures in two sentences. Distinguish simulated pickup savings from example pricing. You cannot approve or change bookings."},
                {"role": "user", "content": "Compare the two assignment strategies for this frozen snapshot."}]
    # Reserve time and calls for a complete direct comparison if the provider stalls.
    provider_deadline = min(time() + 22, agent.deadline - 20)
    for _ in range(8):
        remaining = provider_deadline - time()
        if remaining < 1:
            break
        req = Request(base.rstrip("/") + "/chat/completions", data=json.dumps({
            "model": model, "messages": messages, "tools": schemas, "tool_choice": "none" if len(agent.a["trace"]) >= 6 else "auto",
        }).encode(), headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
        with urlopen(req, timeout=min(6, remaining)) as response:
            result = json.loads(response.read(250000))
        msg = result["choices"][0]["message"]
        calls = msg.get("tool_calls") or []
        messages.append({k: msg[k] for k in ("role", "content", "tool_calls") if k in msg})
        if not calls:
            if agent.a["comparison"] and agent.a["pricing"] and isinstance(msg.get("content"), str):
                return msg["content"][:1600]
            break
        for call in calls:
            if len(agent.a["trace"]) >= 6:
                break
            name = call["function"]["name"]
            if name not in TOOLS or json.loads(call["function"]["arguments"] or "{}") != {}:
                raise ValueError("Unsupported model tool request")
            result = agent.invoke(name)
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result)})
    raise ValueError("Model did not complete the tool workflow")


def run(aid):
    agent = Analyst(aid)
    a = agent.a
    model = os.getenv("CAMPUS_ANALYST_MODEL")
    key = os.getenv("CAMPUS_ANALYST_API_KEY") or os.getenv("AI_INTEGRATIONS_OPENAI_API_KEY") or os.getenv("OPENAI_API_KEY")
    base = os.getenv("CAMPUS_ANALYST_BASE_URL") or os.getenv("AI_INTEGRATIONS_OPENAI_BASE_URL") or "https://api.openai.com/v1"
    try:
        if model and key and a["note"] != "Direct simulation selected":
            try:
                a["explanation"] = explain_with_model(agent, model, key, base)
                a["mode"], a["note"] = "model", model
            except (KeyError, IndexError, TypeError, ValueError, URLError, OSError, TimeoutError):
                a["note"] = "Provider unavailable or incomplete. Finished with direct simulation."
        elif not a["note"]:
            a["note"] = "Direct simulation · no model configured"
        agent.direct()
        if a["mode"] == "direct":
            a["explanation"] = a["comparison"]["explanation"]
        a["status"] = "completed"
    except Exception as exc:
        a.update(status="failed", error=str(getattr(exc, "detail", exc))[:400])
    agent.persist()


if __name__ == "__main__":
    run(sys.argv[1])
