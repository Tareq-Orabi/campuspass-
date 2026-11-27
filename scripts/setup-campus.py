"""Apply additive demo tables to the selected database."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "artifacts/api-server"))
from campus.database import backend, setup_schema

setup_schema()
print(f"Campus Pass schema ready ({backend()}).")
