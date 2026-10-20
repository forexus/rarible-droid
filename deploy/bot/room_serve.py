"""Long-lived table process. The website talks to this. Discord is not involved."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rooms


def main() -> None:
    for line in sys.stdin:
        raw = line.strip()
        if not raw:
            continue
        try:
            body = json.loads(raw)
            rooms.tick()
            view = rooms.act(
                str(body.get("game") or ""),
                str(body.get("discord_id") or ""),
                str(body.get("username") or ""),
                str(body.get("action") or "state"),
                body,
            )
        except Exception:
            view = {"ok": False, "error": "The table stalled."}
        sys.stdout.write(json.dumps(view) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
