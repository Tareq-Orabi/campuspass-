"""Build the React UI when needed and start it with the API on one port."""
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
if not shutil.which("node"):
    raise SystemExit("Campus Pass requires Node.js 24+ for its booking engine.")
node_version = subprocess.check_output(["node", "--version"], text=True).strip()
if int(node_version.removeprefix("v").split(".")[0]) < 24:
    raise SystemExit("Campus Pass requires Node.js 24+ for its booking engine.")
modules = ("fastapi", "ortools", "psycopg", "uvicorn", "pwdlib", "pywebpush", "email_validator")
if not all(importlib.util.find_spec(name) for name in modules):
    env_python = ROOT / ".venv/bin/python"
    if env_python.exists() and Path(sys.prefix) != env_python.parent.parent:
        os.execv(str(env_python), [str(env_python), __file__])
    if shutil.which("uv"):
        subprocess.run(["uv", "sync", "--frozen", "--no-install-project"], check=True)
    else:
        if not env_python.exists():
            subprocess.run([sys.executable, "-m", "venv", ".venv"], check=True)
        packages = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["dependencies"]
        versions = {p["name"]: p["version"] for p in tomllib.loads((ROOT / "uv.lock").read_text())["package"]}
        pins = [spec.split(">=")[0] + "==" + versions[spec.split(">=")[0].split("[")[0]] for spec in packages]
        subprocess.run([str(env_python), "-m", "pip", "install", *pins], check=True)
    os.execv(str(env_python), [str(env_python), __file__])

frontend = ROOT / "artifacts/campus-pass"
compiled = frontend / "dist/public/index.html"
build_inputs = [ROOT / "pnpm-lock.yaml", frontend / "package.json", frontend / "vite.config.ts"]
build_inputs.extend((frontend / "src").rglob("*"))
build_inputs.extend((frontend / "public").rglob("*"))
compiled_at = compiled.stat().st_mtime if compiled.is_file() else 0
if any(path.is_file() and path.stat().st_mtime > compiled_at for path in build_inputs):
    subprocess.run(["pnpm", "install", "--frozen-lockfile"], check=True)
    subprocess.run(["pnpm", "--filter", "@workspace/campus-pass", "run", "build"], check=True)

sys.path.insert(0, str(ROOT / "artifacts/api-server"))
from campus.database import backend, setup_schema

if backend() == "postgresql":
    setup_schema()
import uvicorn

uvicorn.run("campus.main:app", host=os.getenv("HOST", "0.0.0.0"), port=int(os.getenv("PORT", "18741")))
