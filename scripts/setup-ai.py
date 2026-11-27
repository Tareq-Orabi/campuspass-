"""Install the optional local CPU model. No credentials or paid service needed."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import venv
ROOT=Path(__file__).resolve().parents[1]
cache=ROOT/'.cache/campus-ai'
cache.mkdir(parents=True,exist_ok=True)
python=cache/'runtime/bin/python'
if not python.exists():venv.create(cache/'runtime',with_pip=True)
env=dict(os.environ,CMAKE_ARGS='-DGGML_METAL=OFF -DGGML_ACCELERATE=OFF',PIP_CACHE_DIR=str(cache/'pip-cache'))
subprocess.run([str(python),'-m','pip','install','-r',str(ROOT/'requirements-ai.txt')],env=env,check=True)
model=cache/'Qwen3-0.6B-Q4_K_M.gguf'
expected='9acfc1e001311f34b4252001b626f2e466d592a42065f66571bff3790d4e1b14'
if not model.exists() or hashlib.file_digest(model.open('rb'),'sha256').hexdigest()!=expected:
    pending=model.with_suffix('.download')
    subprocess.run(['curl','--fail','--location','--show-error','https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF/resolve/main/Qwen_Qwen3-0.6B-Q4_K_M.gguf','--output',str(pending)],check=True)
    if hashlib.file_digest(pending.open('rb'),'sha256').hexdigest()!=expected:raise SystemExit('Model checksum mismatch. Download not activated.')
    pending.replace(model)
print('Local AI installed. Start the prototype normally, or run: '+str(python)+' scripts/serve-ai.py')
