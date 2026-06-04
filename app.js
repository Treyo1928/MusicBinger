'use strict';

// ── State ─────────────────────────────────────────────────────────────────────

let players = [];       // array of HTMLVideoElement
let isScrubbing = false;
let currentGroups = [];
let currentGroup = null;

// ── Utilities ─────────────────────────────────────────────────────────────────

function showView(id) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(id).classList.add('active');
}

function fmt(secs) {
    const s = Math.floor(Math.max(0, secs));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function esc(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ── Init ──────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    // Prune old temp files silently on every page load
    fetch('cgi-bin/prune.py').catch(() => {});

    document.getElementById('playlist-form').addEventListener('submit', onSubmitPlaylist);

    // Scrub bar interaction
    const bar = document.getElementById('scrub-bar');
    bar.addEventListener('pointerdown', () => { isScrubbing = true; });
    bar.addEventListener('pointerup', () => {
        isScrubbing = false;
        if (players.length && players[0].duration) {
            const t = (bar.value / 1000) * players[0].duration;
            players.forEach(v => { v.currentTime = t; });
        }
    });

    // Back button from player goes to set list
    document.getElementById('player-back-btn').addEventListener('click', () => {
        pauseAll();
        showView('view-sets');
    });
});

// ── Playlist fetch ─────────────────────────────────────────────────────────────

async function onSubmitPlaylist(e) {
    e.preventDefault();
    const url = document.getElementById('playlist-url').value.trim();
    const errEl = document.getElementById('setup-error');
    errEl.hidden = true;

    showView('view-loading-playlist');

    try {
        const res = await fetch('cgi-bin/playlist.py?url=' + encodeURIComponent(url));
        const data = await res.json();

        if (data.error) throw new Error(data.error);
        if (!Array.isArray(data) || data.length < 5) {
            throw new Error(`Playlist needs at least 5 videos (found ${Array.isArray(data) ? data.length : 0})`);
        }

        currentGroups = groupBySimilarLength(data);
        if (currentGroups.length === 0) {
            throw new Error('Not enough videos with duration info to form a set of 5');
        }

        renderSets(currentGroups);
        showView('view-sets');
    } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        showView('view-setup');
    }
}

// ── Grouping ──────────────────────────────────────────────────────────────────

function groupBySimilarLength(videos) {
    const withDur = videos.filter(v => v.duration > 0);
    withDur.sort((a, b) => a.duration - b.duration);
    const groups = [];
    for (let i = 0; i + 5 <= withDur.length; i += 5) {
        groups.push(withDur.slice(i, i + 5));
    }
    return groups;
}

// ── Set selection UI ──────────────────────────────────────────────────────────

function renderSets(groups) {
    const grid = document.getElementById('sets-grid');
    grid.innerHTML = '';
    document.getElementById('sets-subtitle').textContent =
        `${groups.length} set${groups.length !== 1 ? 's' : ''} of 5`;

    groups.forEach((group, i) => {
        const minDur = Math.min(...group.map(v => v.duration));
        const maxDur = Math.max(...group.map(v => v.duration));

        const card = document.createElement('div');
        card.className = 'set-card';
        card.innerHTML = `
            <div class="set-card-header">
                <span class="set-number">Set ${i + 1}</span>
                <span class="set-dur-range">${fmt(minDur)} – ${fmt(maxDur)}</span>
            </div>
            <div class="set-thumbs">
                ${group.map(v =>
                    `<img src="${esc(v.thumbnail)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
                ).join('')}
            </div>
            <ul class="set-titles">
                ${group.map(v => `<li>${esc(v.title)}</li>`).join('')}
            </ul>
        `;
        card.addEventListener('click', () => launchSet(group));
        grid.appendChild(card);
    });
}

// ── Video loading & player ────────────────────────────────────────────────────

async function launchSet(group) {
    currentGroup = group;
    showView('view-loading-videos');

    const barsEl = document.getElementById('video-loading-bars');
    barsEl.innerHTML = '';
    const errEl = document.getElementById('loading-videos-error');
    errEl.hidden = true;

    // Build loading bar rows
    const barFills = group.map((v, i) => {
        const item = document.createElement('div');
        item.className = 'video-loading-item';
        item.innerHTML = `
            <span class="track-label">${esc(v.title)}</span>
            <div class="bar-track"><div class="bar-fill" id="bar-${i}"></div></div>
        `;
        barsEl.appendChild(item);
        return document.getElementById(`bar-${i}`);
    });

    // All videos slow down to match the shortest one
    const minDur = Math.min(...group.map(v => v.duration));
    const speeds = group.map(v => v.duration / minDur);

    let urls;
    try {
        urls = await Promise.all(group.map(async (v, i) => {
            const qs = new URLSearchParams({ id: v.id, speed: speeds[i].toFixed(6) });
            const res = await fetch('cgi-bin/video.py?' + qs);
            const data = await res.json();
            if (data.error) throw new Error(`Video "${v.title}": ${data.error}`);
            barFills[i].classList.add('done');
            return data.url;
        }));
    } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        // Let user read the error, then go back on click
        errEl.addEventListener('click', () => showView('view-sets'), { once: true });
        return;
    }

    buildPlayer(group, urls);
    showView('view-player');
}

function buildPlayer(group, urls) {
    const grid = document.getElementById('video-grid');
    grid.innerHTML = '';
    players = [];

    // Row 1: first 3, Row 2: last 2 centered (each video takes 1/3 width)
    const row1 = document.createElement('div');
    row1.className = 'video-row';
    const row2 = document.createElement('div');
    row2.className = 'video-row centered';

    urls.forEach((url, i) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'video-wrapper';

        const vid = document.createElement('video');
        vid.src = url;
        vid.preload = 'auto';
        vid.playsInline = true;

        const tag = document.createElement('div');
        tag.className = 'video-title-tag';
        tag.textContent = group[i].title;

        wrapper.appendChild(vid);
        wrapper.appendChild(tag);
        (i < 3 ? row1 : row2).appendChild(wrapper);
        players.push(vid);
    });

    grid.appendChild(row1);
    grid.appendChild(row2);

    // Sync scrub bar to first video
    players[0].addEventListener('timeupdate', updateScrub);
    players[0].addEventListener('loadedmetadata', () => {
        document.getElementById('time-duration').textContent = fmt(players[0].duration);
    });

    players[0].addEventListener('ended', () => {
        document.getElementById('btn-play').style.display = '';
        document.getElementById('btn-pause').style.display = 'none';
    });
}

function updateScrub() {
    if (isScrubbing || !players[0].duration) return;
    const pct = players[0].currentTime / players[0].duration;
    document.getElementById('scrub-bar').value = Math.round(pct * 1000);
    document.getElementById('time-current').textContent = fmt(players[0].currentTime);
}

// ── Player controls ───────────────────────────────────────────────────────────

function playAll() {
    if (!players.length) return;
    requestAnimationFrame(() => {
        players.forEach(v => v.play().catch(() => {}));
    });
    document.getElementById('btn-play').style.display = 'none';
    document.getElementById('btn-pause').style.display = '';
}

function pauseAll() {
    if (!players.length) return;
    players.forEach(v => v.pause());
    document.getElementById('btn-pause').style.display = 'none';
    document.getElementById('btn-play').style.display = '';
}

function restartAll() {
    if (!players.length) return;
    players.forEach(v => { v.currentTime = 0; });
    playAll();
}
