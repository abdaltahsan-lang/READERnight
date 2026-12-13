from pathlib import Path
import os
import secrets

root = Path(__file__).resolve().parents[1]
env = root / ".env"
if env.exists():
    raise SystemExit(".env already exists. Kept it unchanged.")

with os.fdopen(os.open(env, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
    f.write("DB_PASSWORD=" + secrets.token_hex(24) + "\n")
    f.write("STORE_USER=nightiex_local\n")
    f.write("STORE_PASSWORD=" + secrets.token_hex(28) + "\n")

print("Created .env for local Docker. Now run: docker compose up --build")