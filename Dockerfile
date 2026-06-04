FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 ffmpeg curl ca-certificates \
    && curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
       -o /usr/local/bin/yt-dlp \
    && chmod +x /usr/local/bin/yt-dlp \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /var/www
COPY server.py server.py
COPY . music-binger/
RUN chmod +x music-binger/cgi-bin/*.py && mkdir -p music-binger/videos

EXPOSE 8080
CMD ["python3", "server.py"]
