#!/usr/bin/env python3
"""
Sends one day's batch of MOCK public posts to the FIND workflow.
Python standard library only.

  python find.py --dry-run                                  # print the payload
  python find.py --base http://127.0.0.1:5678/webhook       # send it to n8n
"""
import argparse, json, pathlib, urllib.request


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", help="n8n webhook base, e.g. http://127.0.0.1:5678/webhook")
    ap.add_argument("--dry-run", action="store_true", help="print the payload, send nothing")
    ap.add_argument("--file", default=str(pathlib.Path(__file__).with_name("mock_posts.json")))
    a = ap.parse_args()

    batch = json.loads(pathlib.Path(a.file).read_text(encoding="utf-8"))
    if a.dry_run or not a.base:
        print(json.dumps(batch))   # ASCII-escaped, safe to pipe on Windows
        return
    req = urllib.request.Request(f"{a.base}/soultied-find", data=json.dumps(batch).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as r:
        print(f"sent {len(batch['posts'])} mock posts -> {r.status}. The digest arrives in Telegram.")


if __name__ == "__main__":
    main()
