"""Prototype preview by default; set CAMPUS_MODE=live for real accounts."""
import os
os.environ.setdefault("CAMPUS_MODE", "prototype")
if os.environ.get("CAMPUS_MODE", "live") == "sandbox":
    from .legacy_main import *  # legacy tests and explicitly selected sandbox
else:
    from .production import app
