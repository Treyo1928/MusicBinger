#!/usr/bin/env python3
import sys, json, subprocess, urllib.parse, os, uuid, re

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
VIDEOS_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, '..', 'videos'))

def respond_error(msg):
    print("Content-Type: application/json")
    print("Access-Control-Allow-Origin: *")
    print("Status: 500 Internal Server Error")
    print("")
    sys.stdout.flush()
    sys.stdout.write(json.dumps({"error": msg}))

def main():
    query = os.environ.get('QUERY_STRING', '')
    params = urllib.parse.parse_qs(query)

    video_id = params.get('id', [''])[0]

    if not re.match(r'^[A-Za-z0-9_-]{1,20}$', video_id):
        respond_error("Invalid video ID")
        return

    os.makedirs(VIDEOS_DIR, exist_ok=True)

    token = uuid.uuid4().hex
    raw_path = os.path.join(VIDEOS_DIR, f'{token}_raw.mp4')
    out_path = os.path.join(VIDEOS_DIR, f'{token}_out.mp4')

    try:
        dl = subprocess.run([
            'yt-dlp',
            '-f', 'bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[ext=mp4]/best',
            '--merge-output-format', 'mp4',
            '-o', raw_path,
            '--no-warnings',
            '--', f'https://www.youtube.com/watch?v={video_id}'
        ], capture_output=True, text=True, timeout=300)

        if dl.returncode != 0:
            respond_error(f"Download failed: {dl.stderr.strip()[-300:]}")
            return

        ff = subprocess.run([
            'ffmpeg', '-y',
            '-i', raw_path,
            '-c', 'copy',
            '-movflags', '+faststart',
            out_path
        ], capture_output=True, text=True, timeout=60)

        if ff.returncode != 0:
            respond_error(f"Remux failed: {ff.stderr.strip()[-300:]}")
            return

        url = f'videos/{token}_out.mp4'
        print("Content-Type: application/json")
        print("Access-Control-Allow-Origin: *")
        print("")
        sys.stdout.flush()
        sys.stdout.write(json.dumps({"url": url}))

    except subprocess.TimeoutExpired:
        respond_error("Processing timed out")
    except Exception as e:
        respond_error(str(e))
    finally:
        if os.path.exists(raw_path):
            try:
                os.remove(raw_path)
            except OSError:
                pass

main()
