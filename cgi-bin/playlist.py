#!/usr/bin/env python3
import sys, json, subprocess, urllib.parse, os

def respond(status, body):
    print(f"Content-Type: application/json")
    print(f"Access-Control-Allow-Origin: *")
    if status != 200:
        print(f"Status: {status}")
    print("")
    sys.stdout.flush()
    sys.stdout.write(json.dumps(body))

def main():
    query = os.environ.get('QUERY_STRING', '')
    params = urllib.parse.parse_qs(query)
    url_list = params.get('url', [])

    if not url_list:
        respond(400, {"error": "Missing url parameter"})
        return

    url = url_list[0]

    try:
        result = subprocess.run(
            ['yt-dlp', '--dump-json', '--flat-playlist', '--no-warnings', '--', url],
            capture_output=True, text=True, timeout=120
        )

        if result.returncode != 0:
            err = result.stderr.strip() or "yt-dlp failed"
            respond(500, {"error": err})
            return

        videos = []
        for line in result.stdout.strip().split('\n'):
            if not line.strip():
                continue
            try:
                data = json.loads(line)
                vid_id = data.get('id', '')
                if not vid_id:
                    continue
                duration = data.get('duration') or 0
                # yt-dlp flat-playlist may not have thumbnail; fall back to known URL pattern
                thumb = data.get('thumbnail', '') or f"https://i.ytimg.com/vi/{vid_id}/mqdefault.jpg"
                videos.append({
                    'id': vid_id,
                    'title': data.get('title', 'Unknown'),
                    'duration': int(duration),
                    'thumbnail': thumb,
                })
            except (json.JSONDecodeError, Exception):
                continue

        respond(200, videos)

    except subprocess.TimeoutExpired:
        respond(500, {"error": "Timed out fetching playlist"})
    except Exception as e:
        respond(500, {"error": str(e)})

main()
