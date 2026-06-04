'use strict';

// ── State ─────────────────────────────────────────────────────────────────────

let players = [];
let isScrubbing = false;
let currentGroups = [];
let currentGroup = null;
let videoCount = 5;
let baseIndex = 0;

let stereoMode = false;
let allTracks = [];
let stereoCustomL = null;
let stereoCustomR = null;
let audioCtx = null;
let panners = [];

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
    fetch('cgi-bin/prune.py').catch(() => {});

    document.getElementById('playlist-form').addEventListener('submit', onSubmitPlaylist);

    document.getElementById('stereo-mode').addEventListener('change', e => {
        document.getElementById('count-row').hidden = e.target.checked;
    });

    const countInput = document.getElementById('video-count');
    document.getElementById('count-dec').addEventListener('click', () => {
        const v = parseInt(countInput.value, 10);
        if (v > 2) countInput.value = v - 1;
    });
    document.getElementById('count-inc').addEventListener('click', () => {
        const v = parseInt(countInput.value, 10);
        if (v < 16) countInput.value = v + 1;
    });

    const bar = document.getElementById('scrub-bar');
    bar.addEventListener('pointerdown', () => { isScrubbing = true; });
    bar.addEventListener('pointerup', () => {
        isScrubbing = false;
        if (!players.length) return;
        const fraction = bar.value / 1000;
        players.forEach(v => { if (v.duration) v.currentTime = fraction * v.duration; });
    });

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

    stereoMode = document.getElementById('stereo-mode').checked;
    videoCount = stereoMode
        ? 2
        : Math.max(2, Math.min(16, parseInt(document.getElementById('video-count').value, 10) || 5));

    showView('view-loading-playlist');

    try {
        const res = await fetch('cgi-bin/playlist.py?url=' + encodeURIComponent(url));
        const data = await res.json();

        if (data.error) throw new Error(data.error);
        if (!Array.isArray(data) || data.length < videoCount) {
            throw new Error(`Playlist needs at least ${videoCount} videos (found ${Array.isArray(data) ? data.length : 0})`);
        }

        allTracks = data;
        currentGroups = groupBySimilarLength(data, videoCount);
        if (currentGroups.length === 0) {
            throw new Error('Not enough videos with duration info to form a set');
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

function groupBySimilarLength(videos, count) {
    const withDur = videos.filter(v => v.duration > 0);
    withDur.sort((a, b) => a.duration - b.duration);
    const groups = [];
    for (let i = 0; i + count <= withDur.length; i += count) {
        groups.push(withDur.slice(i, i + count));
    }
    return groups;
}

// ── Set selection UI ──────────────────────────────────────────────────────────

function renderSets(groups) {
    const grid = document.getElementById('sets-grid');
    grid.innerHTML = '';
    const n = groups[0].length;
    document.getElementById('sets-subtitle').textContent =
        `${groups.length} suggested set${groups.length !== 1 ? 's' : ''} of ${n}`;

    if (stereoMode) {
        const customCard = document.createElement('div');
        customCard.className = 'set-card';
        customCard.innerHTML = `
            <div class="set-card-header">
                <span class="set-number">Custom</span>
                <span class="set-dur-range">Pick any two</span>
            </div>
            <p style="font-size:.83rem;color:var(--muted);margin-top:.25rem">
                Choose any L and R track from the full playlist
            </p>
        `;
        customCard.addEventListener('click', showStereoPicker);
        grid.appendChild(customCard);
    }

    groups.forEach((group, i) => {
        const minDur = Math.min(...group.map(v => v.duration));
        const maxDur = Math.max(...group.map(v => v.duration));

        const card = document.createElement('div');
        card.className = 'set-card';
        card.innerHTML = `
            <div class="set-card-header">
                <span class="set-number">${stereoMode ? 'Pair' : 'Set'} ${i + 1}</span>
                <span class="set-dur-range">${fmt(minDur)} – ${fmt(maxDur)}</span>
            </div>
            <div class="set-thumbs">
                ${group.map(v =>
                    `<img src="${esc(v.thumbnail)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
                ).join('')}
            </div>
            <ul class="set-titles">
                ${group.map((v, j) => `<li>${stereoMode ? (j === 0 ? '🟢 L — ' : '🔴 R — ') : ''}${esc(v.title)}</li>`).join('')}
            </ul>
        `;
        card.addEventListener('click', () => launchSet(group));
        grid.appendChild(card);
    });
}

// ── Stereo custom picker ──────────────────────────────────────────────────────

function showStereoPicker() {
    stereoCustomL = null;
    stereoCustomR = null;

    const list = document.getElementById('stereo-track-list');
    list.innerHTML = '';

    allTracks.forEach((track, i) => {
        const item = document.createElement('div');
        item.className = 'stereo-track-item';
        item.id = `stereo-track-${i}`;
        item.innerHTML = `
            <img src="${esc(track.thumbnail)}" alt="" onerror="this.style.visibility='hidden'">
            <span class="stereo-track-title">${esc(track.title)}</span>
            <span class="stereo-track-dur">${fmt(track.duration)}</span>
            <button class="stereo-lr-btn l-btn" onclick="assignStereo(${i},'L')">L</button>
            <button class="stereo-lr-btn r-btn" onclick="assignStereo(${i},'R')">R</button>
        `;
        list.appendChild(item);
    });

    updateStereoPickerUI();
    showView('view-stereo-picker');
}

function assignStereo(idx, side) {
    if (side === 'L') {
        stereoCustomL = stereoCustomL === idx ? null : idx;
        if (stereoCustomL === stereoCustomR) stereoCustomR = null;
    } else {
        stereoCustomR = stereoCustomR === idx ? null : idx;
        if (stereoCustomR === stereoCustomL) stereoCustomL = null;
    }
    updateStereoPickerUI();
}

function updateStereoPickerUI() {
    allTracks.forEach((_, i) => {
        const item = document.getElementById(`stereo-track-${i}`);
        if (!item) return;
        item.classList.toggle('selected-l', i === stereoCustomL);
        item.classList.toggle('selected-r', i === stereoCustomR);
    });
    document.getElementById('stereo-launch-btn').hidden =
        stereoCustomL === null || stereoCustomR === null;
}

function launchStereoPair() {
    launchSet([allTracks[stereoCustomL], allTracks[stereoCustomR]]);
}

// ── Video loading & player ────────────────────────────────────────────────────

async function launchSet(group) {
    currentGroup = group;
    baseIndex = 0;
    panners = [];
    showView('view-loading-videos');

    // Prune before downloading new videos
    fetch('cgi-bin/prune.py').catch(() => {});

    const barsEl = document.getElementById('video-loading-bars');
    barsEl.innerHTML = '';
    const errEl = document.getElementById('loading-videos-error');
    errEl.hidden = true;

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

    let urls;
    try {
        urls = await Promise.all(group.map(async (v, i) => {
            const qs = new URLSearchParams({ id: v.id });
            const res = await fetch('cgi-bin/video.py?' + qs);
            const data = await res.json();
            if (data.error) throw new Error(`"${v.title}": ${data.error}`);
            barFills[i].classList.add('done');
            return data.url;
        }));
    } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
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

    const n = group.length;
    const cols = n <= 2 ? n : n <= 4 ? 2 : n <= 6 ? 3 : 4;
    grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;

    urls.forEach((url, i) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'video-wrapper';

        const vid = document.createElement('video');
        vid.src = url;
        vid.preload = 'auto';
        vid.playsInline = true;

        const speedBadge = document.createElement('button');
        speedBadge.className = 'speed-badge';
        speedBadge.id = `speed-${i}`;
        speedBadge.title = 'Click to set as base speed (1×)';
        speedBadge.addEventListener('click', () => setBase(i));

        const bottomBar = document.createElement('div');
        bottomBar.className = 'video-bottom-bar';

        const titleEl = document.createElement('div');
        titleEl.className = 'video-title-tag';
        titleEl.textContent = group[i].title;

        const volSlider = document.createElement('input');
        volSlider.type = 'range';
        volSlider.className = 'volume-slider';
        volSlider.min = 0;
        volSlider.max = 1;
        volSlider.step = 0.05;
        volSlider.value = 1;
        volSlider.title = 'Volume';
        volSlider.addEventListener('input', () => { vid.volume = parseFloat(volSlider.value); });

        bottomBar.appendChild(titleEl);
        bottomBar.appendChild(volSlider);
        wrapper.appendChild(vid);
        wrapper.appendChild(speedBadge);
        wrapper.appendChild(bottomBar);
        grid.appendChild(wrapper);
        players.push(vid);
    });

    document.getElementById('stereo-controls').hidden = !stereoMode;

    setBase(0);

    players[0].addEventListener('timeupdate', updateScrub);
    players[0].addEventListener('loadedmetadata', () => {
        document.getElementById('time-duration').textContent = fmt(players[0].duration);
    });
    players[0].addEventListener('ended', () => {
        document.getElementById('btn-play').style.display = '';
        document.getElementById('btn-pause').style.display = 'none';
    });
}

// ── Speed / base selection ────────────────────────────────────────────────────

function setBase(idx) {
    baseIndex = idx;
    const baseDur = currentGroup[idx].duration;

    players.forEach((v, i) => {
        const speed = currentGroup[i].duration / baseDur;
        v.playbackRate = speed;

        const badge = document.getElementById(`speed-${i}`);
        badge.classList.toggle('is-base', i === idx);

        const channel = stereoMode ? (i === 0 ? 'L  ' : 'R  ') : '';
        badge.textContent = i === idx
            ? `${channel}1.00× base`
            : `${channel}${speed.toFixed(2)}×`;
    });
}

function updateScrub() {
    if (isScrubbing || !players[0] || !players[0].duration) return;
    const pct = players[0].currentTime / players[0].duration;
    document.getElementById('scrub-bar').value = Math.round(pct * 1000);
    document.getElementById('time-current').textContent = fmt(players[0].currentTime);
}

// ── Stereo audio panning ──────────────────────────────────────────────────────

function setupStereoPanning() {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    players.forEach((v, i) => {
        if (panners[i]) return;
        const source = audioCtx.createMediaElementSource(v);
        const panner = audioCtx.createStereoPanner();
        panner.pan.value = i === 0 ? -1 : 1;
        source.connect(panner);
        panner.connect(audioCtx.destination);
        panners[i] = panner;
    });
}

function swapStereo() {
    panners.forEach(p => { if (p) p.pan.value *= -1; });
    // Swap L/R labels on badges
    const b0 = document.getElementById('speed-0');
    const b1 = document.getElementById('speed-1');
    if (b0 && b1) {
        const swap = t => t.startsWith('L') ? 'R' + t.slice(1) : 'L' + t.slice(1);
        b0.textContent = swap(b0.textContent);
        b1.textContent = swap(b1.textContent);
    }
}

// ── Player controls ───────────────────────────────────────────────────────────

function playAll() {
    if (!players.length) return;
    if (stereoMode) setupStereoPanning();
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
