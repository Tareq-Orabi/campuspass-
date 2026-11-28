"""Lifecycle for the optional prototype-only CPU model process."""
import os
from pathlib import Path
import subprocess
from urllib.request import urlopen

ROOT=Path(__file__).resolve().parents[3]

def start():
    if os.getenv('CAMPUS_MODE')!='prototype' or os.getenv('CAMPUS_AI_AUTOSTART','1')!='1' or os.getenv('CAMPUS_AI_URL'):
        return None
    binary = os.getenv('CAMPUS_AI_BINARY')
    if binary and Path(binary).is_file():
        runtime = Path(binary).parent
        model = runtime / 'Qwen3-0.6B-Q4_K_M.gguf'
        return subprocess.Popen([
            binary, '--model', str(model), '--alias', 'Qwen3-0.6B-Q4_K_M',
            '--host', '127.0.0.1', '--port', '18750', '--n-gpu-layers', '0',
            '--ctx-size', '1024', '--batch-size', '128', '--ubatch-size', '64',
            '--threads', '2', '--parallel', '1', '--reasoning-budget', '0',
            '--sleep-idle-seconds', '60', '--cache-ram', '0', '--no-webui',
        ], env=dict(os.environ, LD_LIBRARY_PATH=str(runtime)))
    python=ROOT/'.cache/campus-ai/runtime/bin/python'
    model=ROOT/'.cache/campus-ai/Qwen3-0.6B-Q4_K_M.gguf'
    if not python.is_file() or not model.is_file():return None
    try:
        with urlopen('http://127.0.0.1:18750/health',timeout=1):return None
    except Exception:pass
    with (ROOT/'.cache/campus-ai/runtime.log').open('a') as log:
        return subprocess.Popen([str(python),str(ROOT/'scripts/serve-ai.py')],cwd=ROOT,stdout=log,stderr=log)


def stop(process):
    if process and process.poll() is None:
        process.terminate()
        try:process.wait(timeout=3)
        except subprocess.TimeoutExpired:process.kill();process.wait(timeout=3)
