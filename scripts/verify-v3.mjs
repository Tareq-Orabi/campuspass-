import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const require = createRequire(join(root, "artifacts/api-server/package.json"));
const { build } = require("esbuild");
const temporary = await mkdtemp(join(tmpdir(), "campus-v3-tests-"));
try {
  const output = join(temporary, "tests.mjs");
  await build({
    stdin: {
      contents: 'import "./domain.test.ts"; import "./journey-ui.test.ts";',
      resolveDir: join(root, "artifacts/campus-pass/src/v3"),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: output,
  });
  const result = spawnSync(process.execPath, ["--test", output], {
    stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporary, { recursive: true, force: true });
}
