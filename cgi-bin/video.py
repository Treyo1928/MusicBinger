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

def build_atempo_chain(speed):
    """
    atempo filter only supports 0.5–2.0 per stage; chain them for values outside that range.
    Stages multiply: atempo=2.0,atempo=1.5 → 3.0x total.
    """
    filters = []
    s = speed
    while s > 2.0:
        filters.append('atempo=2.0')
        s /= 2.0
    while s < 0.5:
        filters.append('atempo=0.5')
        s /= 0.5  # /0.5 = *2, "uses up" the 0.5 stage just committed
    filters.append(f'atempo={s:.6f}')
    return ','.join(filters)

def main():
    query = os.environ.get('QUERY_STRING', '')
    params = urllib.parse.parse_qs(query)

    video_id = params.get('id', [''])[0]
    speed_str = params.get('speed', ['1.0'])[0]

    if not re.match(r'^[A-Za-z0-9_-]{1,20}$', video_id):
        respond_error("Invalid video ID")
        return

    try:
        speed = float(speed_str)
        if speed <= 0 or speed > 16:
            raise ValueError("out of range")
    except ValueError:
        respond_error("Invalid speed value")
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

        # Build filter_complex: slow/speed up video and audio together
        video_filter = f'setpts=PTS/{speed:.6f}'
        audio_filter = build_atempo_chain(speed)

        ff = subprocess.run([
            'ffmpeg', '-y',
            '-i', raw_path,
            '-filter_complex', f'[0:v]{video_filter}[v];[0:a]{audio_filter}[a]',
            '-map', '[v]',
            '-map', '[a]',
            '-c:v', 'libx264', '-preset', 'fast', '-crf', '23',
            '-c:a', 'aac', '-b:a', '128k',
            '-movflags', '+faststart',
            out_path
        ], capture_output=True, text=True, timeout=300)

        if ff.returncode != 0:
            respond_error(f"Processing failed: {ff.stderr.strip()[-300:]}")
            return

        url = f'videos/{token}_out.mp4'
        print("Content-Type: application/json")
        print("Access-Control-Allow-Origin: *")
        print("")
        sys.stdout.flush()
        sys.stdout.write(json.dumps({"url": url}))

    except subprocess.TimeoutExpired:
        respond_error("Processing timed out (>5 min)")
    except Exception as e:
        respond_error(str(e))
    finally:
        if os.path.exists(raw_path):
            try:
                os.remove(raw_path)
            except OSError:
                pass

main()
