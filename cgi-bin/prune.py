#!/usr/bin/env python3
import os, time, sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
VIDEOS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, '..', 'videos'))
MAX_AGE = 10 * 60  # 10 minutes

print("Content-Type: text/plain")
print("Access-Control-Allow-Origin: *")
print("")

now = time.time()
pruned = 0

try:
    for fname in os.listdir(VIDEOS_DIR):
        if fname.startswith('.'):
            continue
        fpath = os.path.join(VIDEOS_DIR, fname)
        if os.path.isfile(fpath) and (now - os.path.getmtime(fpath)) > MAX_AGE:
            os.remove(fpath)
            pruned += 1
except Exception as e:
    print(f"error: {e}")
    sys.exit(0)

print(f"ok pruned={pruned}")
