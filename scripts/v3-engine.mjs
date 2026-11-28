// One business engine for the browser's previews and the API's authoritative writes.
import {
  seed,
  transition,
  advanceTime,
  validatePlan,
  planDates,
} from "../artifacts/campus-pass/src/v3/domain.ts";
let input = "";
for await (const chunk of process.stdin) input += chunk;
try {
  const request = JSON.parse(input);
  let state = request.state || seed();
  state.payments ||= [];
  if (request.op === "validatePlan") {
    validatePlan(request.plan, request.outboundMinutes);
    state = planDates(request.plan);
  } else if (request.op === "seed") {
    state.now = request.now;
    state.clockMode = request.clockMode || "real";
  } else if (request.op === "tick") state = advanceTime(state, request.now);
  else if (request.op === "command")
    state = transition(state, request.command, request.key);
  else throw new Error("Unknown engine operation");
  process.stdout.write(JSON.stringify({ state }));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: error.message }));
}
