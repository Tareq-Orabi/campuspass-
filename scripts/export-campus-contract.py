"""Export FastAPI's validated Phase 2 models with stable existing operation IDs."""
import sys
from pathlib import Path
import yaml

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "artifacts/api-server"))
from campus.main import app

spec = app.openapi()
spec["info"]["title"] = "Api"
spec["servers"] = [{"url": "/api"}]
spec["paths"] = {path.removeprefix("/api"): value for path, value in spec["paths"].items()
                 if path.startswith("/api/")}
spec["info"]["description"] = "Simulated Campus Pass. Integer fils (1000/JOD), metres and seconds. Offset timestamps, Asia/Amman service days. FastAPI owns validation."
(root / "lib/api-spec/openapi.yaml").write_text(yaml.safe_dump(spec, sort_keys=False))
print("Exported stable Campus Pass API contract.")
