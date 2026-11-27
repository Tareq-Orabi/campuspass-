import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const build = spawn("pnpm", ["--filter", "@workspace/campus-pass", "run", "build"], {
  cwd: root, stdio: "inherit", env: process.env,
});
let server;
const stop = (signal) => { build.kill(signal); server?.kill(signal); };
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));
build.on("exit", (code) => {
  if (code !== 0) process.exit(code ?? 1);
  server = spawn("python3", ["scripts/run-campus.py"], {
    cwd: root, stdio: "inherit", env: process.env,
  });
  server.on("exit", (status) => process.exit(status ?? 0));
});
