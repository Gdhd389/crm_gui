"""Copy an explicit browser asset allowlist into a fresh public directory."""
import json
import os
from pathlib import Path
import shutil
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[1]
api = os.environ.get("CRM_AUTH_ORIGIN", "").rstrip("/")
if api:
    parts = urlsplit(api)
    if not (parts.scheme == "https" and parts.hostname and not parts.hostname.endswith(".github.io")
            and not (parts.username or parts.password or parts.path or parts.query or parts.fragment)):
        raise ValueError("CRM_AUTH_ORIGIN must be a dedicated HTTPS origin")
out = root / "dist"
out.mkdir(exist_ok=False)
for name in ("index.html", "app.js", "style.css", "admin-ui.js", "work-ui.js", "content-ui.js", "assistant-ui.js"):
    shutil.copyfile(root / "web" / name, out / name)
(out / "config.js").write_text("window.CRM_API_ORIGIN = " + json.dumps(api) + ";\n")
(out / ".nojekyll").touch()
