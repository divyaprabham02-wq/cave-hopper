(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // HUD & Overlay elements
  const hudLevel = document.getElementById('hud-level');
  const hudScore = document.getElementById('hud-score');
  const hudEnergy = document.getElementById('hud-energy');
  const hudGems = document.getElementById('hud-gems');
  const hudGemsTotal = document.getElementById('hud-gems-total');
  const hudLives = document.getElementById('hud-lives');
  const hudTime = document.getElementById('hud-time');
  const btnMute = document.getElementById('btn-mute');
  const btnPause = document.getElementById('btn-pause');
  const btnRestart = document.getElementById('btn-restart');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlaySub = document.getElementById('overlay-sub');
  const overlayBtn = document.getElementById('overlay-btn');

  const W = canvas.width;
  const H = canvas.height;
  const GRAVITY = 1750;
  const MAX_FALL = 880;
  const MOVE_SPEED = 290;
  const JUMP_VEL = -610;
  const WALL_SLIDE_SPEED = 140;
  const WALL_JUMP_VX = 340;
  const WALL_JUMP_VY = -560;
  const COYOTE_TIME = 0.11;
  const JUMP_BUFFER = 0.12;

  // --- Audio (Web Audio API synth) ---
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, endFreq, dur, type = 'triangle', vol = 0.12) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  const sfx = {
    jump: () => playTone(260, 520, 0.12, 'triangle', 0.1),
    land: (strength = 0.5) => playTone(110 + strength * 40, 55, 0.08 + strength * 0.05, 'triangle', 0.05 + strength * 0.06),
    wallJump: () => playTone(320, 620, 0.11, 'triangle', 0.1),
    gem: () => {
      playTone(660, 990, 0.08, 'sine', 0.1);
      setTimeout(() => playTone(990, 1320, 0.12, 'sine', 0.09), 65);
    },
    stomp: () => playTone(220, 90, 0.14, 'square', 0.08),
    hurt: () => playTone(200, 65, 0.28, 'sawtooth', 0.12),
    checkpoint: () => {
      playTone(440, 554, 0.1, 'sine', 0.1);
      setTimeout(() => playTone(659, 880, 0.18, 'sine', 0.1), 90);
    },
    win: () => {
      playTone(523, 523, 0.1, 'triangle', 0.1);
      setTimeout(() => playTone(659, 659, 0.1, 'triangle', 0.1), 100);
      setTimeout(() => playTone(784, 1046, 0.28, 'triangle', 0.12), 200);
    },
    crumble: () => playTone(120, 70, 0.16, 'sawtooth', 0.06),
    rockBreak: () => playTone(95, 45, 0.18, 'triangle', 0.1),
  };

  // --- Ambient Cavern Background Music (Web Audio API loop) ---
  let bgmTimer = null;
  let bgmStep = 0;
  const bgmPatterns = [
    [220, 261.63, 329.63, 261.63, 196, 246.94, 293.66, 246.94], // Level 1
    [196, 233.08, 293.66, 233.08, 174.61, 220, 261.63, 220],   // Level 2
    [246.94, 293.66, 369.99, 293.66, 220, 261.63, 329.63, 261.63], // Level 3
    [164.81, 196, 246.94, 196, 146.83, 174.61, 220, 174.61],   // Level 4
    [146.83, 174.61, 220, 261.63, 220, 174.61, 196, 246.94],   // Level 5
  ];

  function startBGM() {
    if (bgmTimer) return;
    bgmTimer = setInterval(() => {
      if (muted || !audioCtx || state !== 'playing') return;
      const pattern = bgmPatterns[currentLevelIdx % bgmPatterns.length];
      const freq = pattern[bgmStep % pattern.length];
      playTone(freq, freq, 0.28, 'sine', 0.032);
      if (bgmStep % 4 === 0) {
        playTone(freq * 0.5, freq * 0.5, 0.55, 'triangle', 0.025);
      }
      bgmStep++;
    }, 340);
  }

  // --- Input ---
  const keys = new Set();
  let jumpPressedThisFrame = false;

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    ensureAudio();
    if (!keys.has(e.code) && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW')) {
      jumpPressedThisFrame = true;
    }
    if (e.code === 'KeyR' && (state === 'playing' || state === 'paused')) {
      btnPause.textContent = '⏸';
      state = 'playing';
      hideOverlay();
      loadLevel(currentLevelIdx, false);
    }
    if ((e.code === 'KeyP' || e.code === 'Escape') && (state === 'playing' || state === 'paused')) {
      togglePause();
    }
    if (e.code === 'Enter' && state !== 'playing') {
      handleOverlayAction();
    }
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') && state === 'playing' && energy >= 30 && dashTimer <= 0) {
      energy -= 30;
      dashTimer = 0.16;
      player.vx = player.facing * 560;
      player.vy = Math.min(player.vy, 0);
      sfx.wallJump();
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, '#facc15', 10, 140);
      updateHUD();
    }
    keys.add(e.code);
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Touch buttons
  document.querySelectorAll('.touch-btn').forEach((btn) => {
    const code = btn.dataset.key;
    const down = (e) => {
      e.preventDefault();
      ensureAudio();
      if (code === 'Space' && !keys.has(code)) jumpPressedThisFrame = true;
      keys.add(code);
    };
    const up = (e) => {
      e.preventDefault();
      keys.delete(code);
    };
    btn.addEventListener('touchstart', down, { passive: false });
    btn.addEventListener('touchend', up, { passive: false });
    btn.addEventListener('touchcancel', up, { passive: false });
    btn.addEventListener('mousedown', down);
    btn.addEventListener('mouseup', up);
    btn.addEventListener('mouseleave', up);
  });

  btnMute.addEventListener('click', () => {
    muted = !muted;
    btnMute.textContent = muted ? '🔇' : '🔊';
  });

  function togglePause() {
    if (state === 'playing') {
      btnPause.textContent = '▶';
      showOverlay('PAUSED', `Taking a breather in ${level.name}.`, 'RESUME', 'paused');
    } else if (state === 'paused') {
      btnPause.textContent = '⏸';
      state = 'playing';
      hideOverlay();
    }
  }

  btnPause.addEventListener('click', () => {
    ensureAudio();
    togglePause();
  });

  btnRestart.addEventListener('click', () => {
    ensureAudio();
    if (state === 'playing' || state === 'paused') {
      btnPause.textContent = '⏸';
      state = 'playing';
      hideOverlay();
      loadLevel(currentLevelIdx, false);
    }
  });

  // --- Levels ---
  // Coordinates in world pixels. Ground/walls are solid rects.
  function createLevels() {
    return [
      {
        name: 'Beginner Cave',
        width: 2400,
        height: 760,
        bgTop: '#101b2e',
        bgBottom: '#070b14',
        accent: '#5efce8',
        spawn: { x: 80, y: 460 },
        portal: { x: 2240, y: 316 },
        platforms: [
          // Starting cavern floor
          { x: 0, y: 540, w: 460, h: 220 },
          // Stepping stones
          { x: 520, y: 480, w: 150, h: 28 },
          { x: 740, y: 420, w: 170, h: 28 },
          // Mid plateau with checkpoint
          { x: 990, y: 460, w: 340, h: 300 },
          // Upper bonus ledge
          { x: 1090, y: 310, w: 140, h: 24 },
          // Bridge gap with moving platform
          { x: 1620, y: 460, w: 280, h: 300 },
          // Wall jump chimney-ish step up
          { x: 1960, y: 400, w: 120, h: 360 },
          { x: 2140, y: 380, w: 260, h: 380 },
          // Ceiling decorative overhangs
          { x: 0, y: 0, w: 2400, h: 36 },
          { x: -40, y: 0, w: 40, h: 760 },
          { x: 2400, y: 0, w: 40, h: 760 },
        ],
        moving: [
          { x: 1380, y: 440, w: 120, h: 24, ax: 1380, ay: 440, bx: 1490, by: 360, speed: 1.5, t: 0 },
        ],
        crumbling: [],
        spikes: [
          { x: 1140, y: 442, w: 48, h: 18 },
        ],
        enemies: [
          { x: 1660, y: 432, minX: 1630, maxX: 1760, vx: 60 },
        ],
        checkpoints: [
          { x: 1020, y: 416 },
        ],
        gems: [
          { x: 200, y: 495 },
          { x: 300, y: 495 },
          { x: 400, y: 455 },
          { x: 595, y: 430 },
          { x: 705, y: 395 },
          { x: 825, y: 370 },
          { x: 960, y: 410 },
          { x: 1160, y: 260 },
          { x: 1300, y: 410 },
          { x: 1495, y: 310 },
          { x: 1680, y: 405 },
          { x: 1760, y: 380 },
          { x: 1850, y: 405 },
          { x: 2020, y: 345 },
          { x: 2210, y: 330 },
        ],
      },
      {
        name: 'Rocky Tunnel',
        width: 2650,
        height: 820,
        bgTop: '#161433',
        bgBottom: '#070612',
        accent: '#a78bfa',
        spawn: { x: 80, y: 520 },
        portal: { x: 2490, y: 296 },
        platforms: [
          { x: 0, y: 600, w: 360, h: 220 },
          // Narrow tunnel ceiling overhang
          { x: 420, y: 360, w: 220, h: 48 },
          { x: 430, y: 540, w: 130, h: 26 },
          { x: 930, y: 500, w: 280, h: 320 },
          // Narrow upper tunnel beam
          { x: 980, y: 320, w: 200, h: 40 },
          // Wall jump shaft
          { x: 1320, y: 220, w: 44, h: 420 },
          { x: 1490, y: 320, w: 44, h: 500 },
          { x: 1490, y: 320, w: 240, h: 34 },
          // High island
          { x: 1860, y: 420, w: 190, h: 400 },
          { x: 2360, y: 360, w: 290, h: 460 },
          // Bounds
          { x: 0, y: 0, w: 2650, h: 36 },
          { x: -40, y: 0, w: 40, h: 820 },
          { x: 2650, y: 0, w: 40, h: 820 },
        ],
        moving: [
          { x: 1750, y: 360, w: 96, h: 22, ax: 1740, ay: 340, bx: 1740, by: 480, speed: 2.1, t: 0 },
          { x: 2120, y: 420, w: 110, h: 22, ax: 2100, ay: 450, bx: 2240, by: 360, speed: 2.0, t: 0.7 },
        ],
        crumbling: [
          { x: 630, y: 500, w: 110, h: 22 },
          { x: 780, y: 480, w: 110, h: 22 },
          { x: 1950, y: 290, w: 100, h: 22 },
        ],
        spikes: [
          { x: 1010, y: 482, w: 72, h: 18 },
          { x: 1580, y: 302, w: 48, h: 18 },
          { x: 1920, y: 402, w: 48, h: 18 },
        ],
        enemies: [
          { x: 1110, y: 472, minX: 1085, maxX: 1185, vx: 85 },
          { x: 1650, y: 292, minX: 1630, maxX: 1705, vx: 70 },
          { x: 2400, y: 332, minX: 2375, maxX: 2465, vx: 75 },
        ],
        checkpoints: [
          { x: 960, y: 456 },
          { x: 1510, y: 276 },
        ],
        gems: [
          { x: 220, y: 550 },
          { x: 495, y: 490 },
          { x: 685, y: 445 },
          { x: 835, y: 425 },
          { x: 1045, y: 420 },
          { x: 1150, y: 445 },
          { x: 1410, y: 430 },
          { x: 1410, y: 310 },
          { x: 1605, y: 245 },
          { x: 1740, y: 300 },
          { x: 1900, y: 365 },
          { x: 2000, y: 235 },
          { x: 2210, y: 325 },
          { x: 2450, y: 295 },
        ],
      },
      {
        name: 'Crystal Cavern',
        width: 2800,
        height: 820,
        bgTop: '#241321',
        bgBottom: '#0a0509',
        accent: '#fb7185',
        spawn: { x: 80, y: 540 },
        portal: { x: 2630, y: 236 },
        platforms: [
          { x: 0, y: 620, w: 300, h: 200 },
          { x: 680, y: 560, w: 220, h: 260 },
          // Dual wall jump pillars
          { x: 1060, y: 280, w: 42, h: 540 },
          { x: 1220, y: 180, w: 42, h: 460 },
          { x: 1380, y: 320, w: 42, h: 500 },
          { x: 1380, y: 320, w: 260, h: 32 },
          // Mid boss-ish run
          { x: 1760, y: 460, w: 320, h: 360 },
          // Final ascent
          { x: 2500, y: 300, w: 300, h: 520 },
          // Bounds
          { x: 0, y: 0, w: 2800, h: 36 },
          { x: -40, y: 0, w: 40, h: 820 },
          { x: 2800, y: 0, w: 40, h: 820 },
        ],
        moving: [
          { x: 380, y: 560, w: 100, h: 22, ax: 350, ay: 560, bx: 530, by: 520, speed: 2.1, t: 0 },
          { x: 2150, y: 420, w: 100, h: 22, ax: 2140, ay: 460, bx: 2240, by: 310, speed: 2.0, t: 0.3 },
        ],
        crumbling: [
          { x: 930, y: 520, w: 96, h: 22 },
          { x: 1650, y: 390, w: 90, h: 22 },
          { x: 2310, y: 300, w: 110, h: 22 },
        ],
        spikes: [
          { x: 750, y: 542, w: 48, h: 18 },
          { x: 1470, y: 302, w: 48, h: 18 },
          { x: 1850, y: 442, w: 48, h: 18 },
          { x: 1960, y: 442, w: 48, h: 18 },
        ],
        enemies: [
          { x: 815, y: 532, minX: 798, maxX: 875, vx: 90 },
          { x: 1550, y: 292, minX: 1525, maxX: 1615, vx: 95 },
          { x: 1790, y: 432, minX: 1770, maxX: 1835, vx: 80 },
          { x: 2025, y: 432, minX: 2010, maxX: 2060, vx: 80 },
        ],
        checkpoints: [
          { x: 710, y: 516 },
          { x: 1405, y: 276 },
          { x: 1785, y: 416 },
        ],
        switches: [
          { x: 1125, y: 590, targetGate: 0, pressed: false },
        ],
        gates: [
          { x: 2485, y: 120, w: 22, h: 180, open: false },
        ],
        hiddenLedges: [
          { x: 720, y: 310, w: 180, h: 24 },
        ],
        gems: [
          { x: 190, y: 570 },
          { x: 460, y: 490 },
          { x: 620, y: 495 },
          { x: 760, y: 265 }, // hidden upper path bonus
          { x: 810, y: 265 }, // hidden upper path bonus
          { x: 860, y: 265 }, // hidden upper path bonus
          { x: 785, y: 465 },
          { x: 978, y: 465 },
          { x: 1155, y: 410 },
          { x: 1155, y: 270 },
          { x: 1315, y: 250 },
          { x: 1500, y: 245 },
          { x: 1700, y: 335 },
          { x: 1820, y: 405 },
          { x: 1915, y: 375 },
          { x: 2020, y: 405 },
          { x: 2210, y: 265 },
          { x: 2365, y: 245 },
          { x: 2580, y: 245 },
        ],
      },
      {
        name: 'Lava Cave',
        width: 2950,
        height: 820,
        bgTop: '#2d1410',
        bgBottom: '#0d0403',
        accent: '#fb923c',
        spawn: { x: 80, y: 540 },
        portal: { x: 2790, y: 216 },
        platforms: [
          { x: 0, y: 620, w: 260, h: 200 },
          { x: 760, y: 540, w: 180, h: 280 },
          { x: 1120, y: 460, w: 220, h: 360 },
          // Narrow wall-jump chimney
          { x: 1500, y: 240, w: 40, h: 580 },
          { x: 1650, y: 180, w: 40, h: 480 },
          { x: 1650, y: 320, w: 220, h: 32 },
          // Gauntlet island
          { x: 2020, y: 420, w: 260, h: 400 },
          { x: 2680, y: 280, w: 270, h: 540 },
          // Bounds
          { x: 0, y: 0, w: 2950, h: 36 },
          { x: -40, y: 0, w: 40, h: 820 },
          { x: 2950, y: 0, w: 40, h: 820 },
        ],
        moving: [
          { x: 350, y: 560, w: 92, h: 22, ax: 320, ay: 560, bx: 480, by: 500, speed: 2.3, t: 0 },
          { x: 1880, y: 360, w: 90, h: 22, ax: 1875, ay: 330, bx: 1875, by: 460, speed: 2.4, t: 0.4 },
          { x: 2380, y: 380, w: 96, h: 22, ax: 2360, ay: 410, bx: 2520, by: 290, speed: 2.3, t: 0.9 },
        ],
        crumbling: [
          { x: 560, y: 540, w: 86, h: 22 },
          { x: 650, y: 500, w: 80, h: 22 },
          { x: 980, y: 490, w: 90, h: 22 },
          { x: 1380, y: 420, w: 86, h: 22 },
          { x: 2560, y: 290, w: 86, h: 22 },
        ],
        spikes: [
          { x: 820, y: 522, w: 48, h: 18 },
          { x: 1180, y: 442, w: 48, h: 18 },
          { x: 1730, y: 302, w: 48, h: 18 },
          { x: 2090, y: 402, w: 48, h: 18 },
          { x: 2190, y: 402, w: 48, h: 18 },
        ],
        enemies: [
          { x: 880, y: 512, minX: 870, maxX: 920, vx: 95 },
          { x: 1260, y: 432, minX: 1235, maxX: 1315, vx: 100 },
          { x: 1810, y: 292, minX: 1785, maxX: 1845, vx: 90 },
          { x: 2145, y: 392, minX: 2138, maxX: 2180, vx: 85 },
          { x: 2730, y: 252, minX: 2700, maxX: 2780, vx: 95 },
        ],
        checkpoints: [
          { x: 780, y: 496 },
          { x: 1690, y: 276 },
          { x: 2040, y: 376 },
        ],
        switches: [
          { x: 2210, y: 408, targetGate: 0, pressed: false },
        ],
        gates: [
          { x: 2680, y: 120, w: 22, h: 160, open: false },
        ],
        gems: [
          { x: 180, y: 570 },
          { x: 430, y: 465 },
          { x: 600, y: 485 },
          { x: 690, y: 445 },
          { x: 860, y: 465 },
          { x: 1025, y: 435 },
          { x: 1230, y: 385 },
          { x: 1420, y: 365 },
          { x: 1595, y: 420 },
          { x: 1595, y: 270 },
          { x: 1780, y: 245 },
          { x: 1930, y: 295 },
          { x: 2140, y: 345 },
          { x: 2440, y: 275 },
          { x: 2600, y: 235 },
          { x: 2740, y: 215 },
        ],
      },
      {
        name: 'Final Escape',
        width: 3150,
        height: 840,
        bgTop: '#0d2226',
        bgBottom: '#03080a',
        accent: '#2dd4bf',
        spawn: { x: 80, y: 560 },
        portal: { x: 2980, y: 196 },
        platforms: [
          { x: 0, y: 640, w: 240, h: 200 },
          { x: 720, y: 560, w: 200, h: 280 },
          { x: 1180, y: 480, w: 180, h: 360 },
          // Triple wall-jump ascent
          { x: 1500, y: 280, w: 38, h: 560 },
          { x: 1645, y: 180, w: 38, h: 480 },
          { x: 1790, y: 260, w: 38, h: 580 },
          { x: 1790, y: 260, w: 210, h: 32 },
          // Final gauntlet
          { x: 2320, y: 380, w: 220, h: 460 },
          { x: 2860, y: 260, w: 290, h: 580 },
          // Bounds
          { x: 0, y: 0, w: 3150, h: 36 },
          { x: -40, y: 0, w: 40, h: 840 },
          { x: 3150, y: 0, w: 40, h: 840 },
        ],
        moving: [
          { x: 340, y: 580, w: 88, h: 20, ax: 310, ay: 580, bx: 470, by: 520, speed: 2.6, t: 0 },
          { x: 980, y: 520, w: 84, h: 20, ax: 960, ay: 560, bx: 1080, by: 440, speed: 2.7, t: 0.5 },
          { x: 2080, y: 340, w: 88, h: 20, ax: 2060, ay: 300, bx: 2200, by: 400, speed: 2.5, t: 0.2 },
          { x: 2620, y: 340, w: 88, h: 20, ax: 2590, ay: 380, bx: 2730, by: 240, speed: 2.7, t: 0.8 },
        ],
        crumbling: [
          { x: 540, y: 540, w: 80, h: 20 },
          { x: 630, y: 510, w: 72, h: 20 },
          { x: 1390, y: 420, w: 78, h: 20 },
          { x: 2010, y: 260, w: 74, h: 20 },
          { x: 2555, y: 290, w: 72, h: 20 },
        ],
        spikes: [
          { x: 780, y: 542, w: 48, h: 18 },
          { x: 1235, y: 462, w: 48, h: 18 },
          { x: 1860, y: 242, w: 48, h: 18 },
          { x: 2390, y: 362, w: 48, h: 18 },
          { x: 2465, y: 362, w: 48, h: 18 },
        ],
        enemies: [
          { x: 845, y: 532, minX: 830, maxX: 900, vx: 105 },
          { x: 1300, y: 452, minX: 1285, maxX: 1340, vx: 105 },
          { x: 1925, y: 232, minX: 1910, maxX: 1975, vx: 100 },
          { x: 2345, y: 352, minX: 2328, maxX: 2380, vx: 95 },
          { x: 2900, y: 232, minX: 2875, maxX: 2960, vx: 110 },
        ],
        checkpoints: [
          { x: 740, y: 516 },
          { x: 1810, y: 216 },
          { x: 2340, y: 336 },
        ],
        switches: [
          { x: 1965, y: 254, targetGate: 0, pressed: false },
        ],
        gates: [
          { x: 2840, y: 100, w: 22, h: 160, open: false },
        ],
        hiddenLedges: [
          { x: 1180, y: 290, w: 170, h: 22 },
        ],
        gems: [
          { x: 170, y: 590 },
          { x: 400, y: 485 },
          { x: 580, y: 485 },
          { x: 666, y: 455 },
          { x: 820, y: 485 },
          { x: 1020, y: 410 },
          { x: 1220, y: 245 }, // hidden bonus ledge
          { x: 1265, y: 245 }, // hidden bonus ledge
          { x: 1310, y: 245 }, // hidden bonus ledge
          { x: 1265, y: 405 },
          { x: 1425, y: 365 },
          { x: 1590, y: 420 },
          { x: 1590, y: 270 },
          { x: 1735, y: 230 },
          { x: 1910, y: 185 },
          { x: 2130, y: 265 },
          { x: 2430, y: 300 },
          { x: 2590, y: 235 },
          { x: 2680, y: 195 },
          { x: 2920, y: 195 },
        ],
      },
    ];
  }

  // --- Game State ---
  let state = 'title'; // title | playing | levelclear | gameover | victory
  let levels = createLevels();
  let currentLevelIdx = 0;
  let level = null;
  let lives = 3;
  let score = 0;
  let energy = 100;
  let dashTimer = 0;
  let totalTime = 0;
  let collectedGems = 0;
  let respawnPoint = { x: 80, y: 460 };
  let camera = { x: 0, y: 0 };
  let shakeTime = 0;
  let shakeMag = 0;
  let animTime = 0;

  let particles = [];
  let dustMotes = [];
  let fallingRocks = [];
  let rockCooldown = 1.4;
  let floatingTexts = [];

  const player = {
    x: 80, y: 460, w: 28, h: 38,
    vx: 0, vy: 0,
    facing: 1,
    onGround: false,
    wallDir: 0,
    coyote: 0,
    jumpBuffer: 0,
    invuln: 0,
    squash: 1,
    ridingPlatform: null,
  };

  function initDust() {
    dustMotes = Array.from({ length: 45 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 1 + Math.random() * 2.2,
      vx: -10 + Math.random() * 20,
      vy: -14 - Math.random() * 18,
      a: 0.15 + Math.random() * 0.45,
    }));
  }

  function spawnParticles(x, y, color, count = 10, speed = 160) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        life: 0.35 + Math.random() * 0.3,
        maxLife: 0.65,
        r: 2 + Math.random() * 3,
        color,
      });
    }
  }

  function shake(mag, dur = 0.16) {
    shakeMag = Math.max(shakeMag, mag);
    shakeTime = Math.max(shakeTime, dur);
  }

  function loadLevel(idx, resetLives = false) {
    currentLevelIdx = idx;
    const raw = createLevels()[idx];
    const diff = 1 + idx * 0.1; // +10% difficulty scaling per completed level
    level = {
      ...raw,
      moving: raw.moving.map((m) => ({ ...m, speed: m.speed * diff, dx: 0, dy: 0 })),
      crumbling: raw.crumbling.map((c) => ({ ...c, state: 'solid', timer: 0 })),
      enemies: raw.enemies.map((e) => ({ ...e, vx: e.vx * (1 + idx * 0.12), w: 30, h: 28, alive: true, squash: 0 })),
      checkpoints: raw.checkpoints.map((cp) => ({ ...cp, active: false })),
      switches: (raw.switches || []).map((sw) => ({ ...sw, pressed: false })),
      gates: (raw.gates || []).map((gt) => ({ ...gt, open: false })),
      hiddenLedges: (raw.hiddenLedges || []).map((hl) => ({ ...hl })),
      gems: raw.gems.map((g) => ({ ...g, collected: false })),
    };

    if (resetLives) {
      lives = 3;
      score = 0;
      totalTime = 0;
    }

    collectedGems = 0;
    energy = 100;
    dashTimer = 0;
    respawnPoint = { ...level.spawn };
    resetPlayerAtRespawn();
    particles = [];
    fallingRocks = [];
    floatingTexts = [];
    rockCooldown = 1.6;
    updateHUD();
  }

  function resetPlayerAtRespawn() {
    player.x = respawnPoint.x;
    player.y = respawnPoint.y;
    player.vx = 0;
    player.vy = 0;
    player.onGround = false;
    player.wallDir = 0;
    player.coyote = 0;
    player.jumpBuffer = 0;
    player.invuln = 0.6;
    player.ridingPlatform = null;
    camera.x = Math.max(0, Math.min(level.width - W, player.x - W * 0.4));
    camera.y = Math.max(0, Math.min(level.height - H, player.y - H * 0.55));
  }

  function showOverlay(title, sub, btnText, nextState) {
    state = nextState;
    overlayTitle.textContent = title;
    overlaySub.textContent = sub;
    overlayBtn.textContent = btnText;
    overlay.classList.add('visible');
  }

  function hideOverlay() {
    overlay.classList.remove('visible');
  }

  function handleOverlayAction() {
    ensureAudio();
    startBGM();
    if (state === 'paused') {
      btnPause.textContent = '⏸';
      state = 'playing';
      hideOverlay();
    } else if (state === 'title' || state === 'gameover' || state === 'victory') {
      loadLevel(0, true);
      state = 'playing';
      hideOverlay();
    } else if (state === 'levelclear') {
      loadLevel(currentLevelIdx + 1, false);
      state = 'playing';
      hideOverlay();
    }
  }

  overlayBtn.addEventListener('click', handleOverlayAction);

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  function updateHUD() {
    hudLevel.textContent = currentLevelIdx + 1;
    hudScore.textContent = score;
    hudEnergy.textContent = Math.round(energy);
    hudGems.textContent = collectedGems;
    hudGemsTotal.textContent = level ? level.gems.length : 0;
    hudLives.textContent = '♥'.repeat(Math.max(0, lives)) + '♡'.repeat(Math.max(0, 3 - lives));
    hudTime.textContent = formatTime(totalTime);
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function hurtPlayer() {
    if (player.invuln > 0) return;
    lives--;
    sfx.hurt();
    shake(8, 0.25);
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, '#ff6b81', 16, 200);
    updateHUD();

    if (lives <= 0) {
      showOverlay(
        'GAME OVER',
        `The cavern claimed you in ${level.name}. Final Score: ${score} • Crystals: ${collectedGems}/${level.gems.length}. Don't give up!`,
        'TRY AGAIN',
        'gameover'
      );
    } else {
      resetPlayerAtRespawn();
    }
  }

  function getSolidPlatforms() {
    const list = level.platforms.slice();
    for (const m of level.moving) list.push(m);
    for (const c of level.crumbling) {
      if (c.state !== 'gone') list.push(c);
    }
    for (const gt of level.gates) {
      if (!gt.open) list.push(gt);
    }
    for (const hl of level.hiddenLedges) {
      list.push(hl);
    }
    return list;
  }

  function update(dt) {
    animTime += dt;

    // Update ambient dust
    for (const d of dustMotes) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y < -10) { d.y = H + 10; d.x = Math.random() * W; }
      if (d.x < -10) d.x = W + 10;
      if (d.x > W + 10) d.x = -10;
    }

    if (state !== 'playing') {
      jumpPressedThisFrame = false;
      return;
    }

    totalTime += dt;
    if (dashTimer > 0) dashTimer = Math.max(0, dashTimer - dt);
    if (energy < 100) {
      energy = Math.min(100, energy + dt * 6); // slow passive recharge
      hudEnergy.textContent = Math.round(energy);
    }

    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeMag = 0;
    }

    // Update moving platforms
    for (const m of level.moving) {
      const oldX = m.x;
      const oldY = m.y;
      m.t += m.speed * dt;
      const p = (Math.sin(m.t) + 1) * 0.5;
      m.x = m.ax + (m.bx - m.ax) * p;
      m.y = m.ay + (m.by - m.ay) * p;
      m.dx = m.x - oldX;
      m.dy = m.y - oldY;
    }

    // Carry player if riding a moving platform
    if (player.onGround && player.ridingPlatform) {
      player.x += player.ridingPlatform.dx;
      player.y += player.ridingPlatform.dy;
    }

    // Update crumbling ledges
    for (const c of level.crumbling) {
      if (c.state === 'shaking') {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.state = 'gone';
          c.timer = 2.6;
          sfx.crumble();
          spawnParticles(c.x + c.w / 2, c.y + c.h / 2, '#94a3b8', 10, 110);
        }
      } else if (c.state === 'gone') {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.state = 'solid';
        }
      }
    }

    // Input
    const left = keys.has('ArrowLeft') || keys.has('KeyA');
    const right = keys.has('ArrowRight') || keys.has('KeyD');
    const jumpHeld = keys.has('Space') || keys.has('ArrowUp') || keys.has('KeyW');

    if (jumpPressedThisFrame) {
      player.jumpBuffer = JUMP_BUFFER;
      jumpPressedThisFrame = false;
    } else {
      player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
    }

    const dir = (right ? 1 : 0) - (left ? 1 : 0);
    if (dir !== 0) player.facing = dir;

    const accel = player.onGround ? 2400 : 1650;
    const targetVx = dir * MOVE_SPEED;
    if (player.vx < targetVx) player.vx = Math.min(targetVx, player.vx + accel * dt);
    else if (player.vx > targetVx) player.vx = Math.max(targetVx, player.vx - accel * dt);

    // Coyote time
    if (player.onGround) player.coyote = COYOTE_TIME;
    else player.coyote = Math.max(0, player.coyote - dt);

    // Jump / Wall-jump
    if (player.jumpBuffer > 0) {
      if (player.coyote > 0) {
        player.vy = JUMP_VEL;
        player.onGround = false;
        player.coyote = 0;
        player.jumpBuffer = 0;
        player.squash = 1.28;
        sfx.jump();
        spawnParticles(player.x + player.w / 2, player.y + player.h, level.accent, 6, 80);
      } else if (player.wallDir !== 0) {
        player.vx = -player.wallDir * WALL_JUMP_VX;
        player.vy = WALL_JUMP_VY;
        player.facing = -player.wallDir;
        player.wallDir = 0;
        player.jumpBuffer = 0;
        player.squash = 1.25;
        sfx.wallJump();
        spawnParticles(player.x + player.w / 2, player.y + player.h / 2, '#e2e8f0', 7, 100);
      }
    }

    // Variable jump height
    if (!jumpHeld && player.vy < -220) {
      player.vy *= 0.86;
    }

    // Gravity (with apex hang-time + slightly faster fall) + Wall slide
    let grav = GRAVITY;
    if (!player.onGround) {
      if (Math.abs(player.vy) < 120 && jumpHeld) {
        grav = GRAVITY * 0.65; // smoother hang at jump apex
      } else if (player.vy > 0) {
        grav = GRAVITY * 1.18; // snappier descent
      }
    }
    player.vy += grav * dt;
    if (!player.onGround && player.wallDir !== 0 && player.vy > WALL_SLIDE_SPEED) {
      player.vy = WALL_SLIDE_SPEED;
    }
    if (player.vy > MAX_FALL) player.vy = MAX_FALL;

    const solids = getSolidPlatforms();

    // Move X
    player.x += player.vx * dt;
    player.wallDir = 0;
    for (const s of solids) {
      if (rectsOverlap(player, s)) {
        if (player.vx > 0) {
          player.x = s.x - player.w;
          player.vx = 0;
          if (!player.onGround && right) player.wallDir = 1;
        } else if (player.vx < 0) {
          player.x = s.x + s.w;
          player.vx = 0;
          if (!player.onGround && left) player.wallDir = -1;
        }
      }
    }

    // Move Y
    const wasOnGround = player.onGround;
    player.onGround = false;
    player.ridingPlatform = null;
    player.y += player.vy * dt;
    for (const s of solids) {
      if (rectsOverlap(player, s)) {
        if (player.vy >= 0) {
          player.y = s.y - player.h;
          if (!wasOnGround && player.vy > 180) {
            const impact = Math.min(1, (player.vy - 180) / 680);
            player.squash = 0.86 - impact * 0.28;
            sfx.land(impact);
            spawnParticles(
              player.x + player.w / 2,
              player.y + player.h,
              '#94a3b8',
              Math.round(4 + impact * 9),
              60 + impact * 110
            );
            if (impact > 0.55) shake(impact * 5, 0.1);
          }
          player.vy = 0;
          player.onGround = true;
          if (s.dx !== undefined) player.ridingPlatform = s;
          if (s.state === 'solid') {
            s.state = 'shaking';
            s.timer = Math.max(0.28, 0.55 - currentLevelIdx * 0.06);
          }
        } else if (player.vy < 0) {
          player.y = s.y + s.h;
          player.vy = 0;
        }
      }
    }

    player.squash += (1 - player.squash) * Math.min(1, dt * 14);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);

    // Fell into lava / out of world
    if (player.y + player.h > level.height - 26) {
      spawnParticles(player.x + player.w / 2, level.height - 28, '#f97316', 14, 180);
      hurtPlayer();
    }

    // Spikes
    for (const sp of level.spikes) {
      const hit = { x: sp.x + 4, y: sp.y + 4, w: sp.w - 8, h: sp.h - 4 };
      if (rectsOverlap(player, hit)) {
        hurtPlayer();
        break;
      }
    }

    // Enemies (patrolling slimes)
    for (const e of level.enemies) {
      if (!e.alive) continue;
      e.x += e.vx * dt;
      if (e.x < e.minX) { e.x = e.minX; e.vx = Math.abs(e.vx); }
      if (e.x > e.maxX) { e.x = e.maxX; e.vx = -Math.abs(e.vx); }

      if (rectsOverlap(player, e)) {
        const playerBottom = player.y + player.h;
        if (player.vy > 0 && playerBottom - e.y < 18) {
          // Stomp!
          e.alive = false;
          score += 250;
          player.vy = -470;
          player.squash = 1.28;
          sfx.stomp();
          shake(4, 0.12);
          spawnParticles(e.x + e.w / 2, e.y + e.h / 2, '#4ade80', 14, 170);
          updateHUD();
        } else {
          hurtPlayer();
        }
      }
    }

    // Gems
    for (const g of level.gems) {
      if (g.collected) continue;
      const dx = player.x + player.w / 2 - g.x;
      const dy = player.y + player.h / 2 - g.y;
      if (dx * dx + dy * dy < 28 * 28) {
        g.collected = true;
        collectedGems++;
        score += 100;
        energy = Math.min(100, energy + 25);
        sfx.gem();
        spawnParticles(g.x, g.y, level.accent, 10, 140);
        updateHUD();
      }
    }

    // Environmental switches (unlock gates, costs 25 energy)
    for (const sw of level.switches) {
      if (sw.pressed) continue;
      if (rectsOverlap(player, { x: sw.x - 10, y: sw.y - 14, w: 36, h: 24 })) {
        if (energy < 25) {
          spawnParticles(sw.x + 8, sw.y, '#ef4444', 4, 60);
          continue;
        }
        energy -= 25;
        sw.pressed = true;
        const gate = level.gates[sw.targetGate];
        if (gate) {
          gate.open = true;
          spawnParticles(gate.x + gate.w / 2, gate.y + gate.h / 2, level.accent, 22, 180);
        }
        score += 300;
        sfx.checkpoint();
        spawnParticles(sw.x + 8, sw.y, '#22d3ee', 16, 140);
        shake(4, 0.16);
        updateHUD();
      }
    }

    // Checkpoints
    for (const cp of level.checkpoints) {
      if (!cp.active && Math.abs(player.x - cp.x) < 34 && Math.abs(player.y + player.h - (cp.y + 44)) < 56) {
        cp.active = true;
        respawnPoint = { x: cp.x, y: cp.y };
        sfx.checkpoint();
        spawnParticles(cp.x + 12, cp.y + 10, '#facc15', 14, 130);
        floatingTexts.push({ x: cp.x + 12, y: cp.y - 8, text: 'CHECKPOINT!', life: 1.1 });
      }
    }

    // Portal (win level)
    const pt = level.portal;
    const pdx = player.x + player.w / 2 - pt.x;
    const pdy = player.y + player.h / 2 - (pt.y + 24);
    if (pdx * pdx + pdy * pdy < 36 * 36) {
      score += 500;
      updateHUD();
      sfx.win();
      spawnParticles(pt.x, pt.y + 24, level.accent, 28, 220);
      if (currentLevelIdx < levels.length - 1) {
        showOverlay(
          'CAVERN CLEARED!',
          `${level.name} complete • Score: ${score} • Crystals: ${collectedGems}/${level.gems.length}`,
          'NEXT CAVERN',
          'levelclear'
        );
      } else {
        showOverlay(
          'YOU ESCAPED!',
          `All 5 caverns cleared in ${formatTime(totalTime)}! • Score: ${score} • Crystals: ${collectedGems}/${level.gems.length}`,
          'PLAY AGAIN',
          'victory'
        );
      }
    }

    // Falling ceiling rocks triggered by player movement
    if (Math.abs(player.vx) > 45) {
      rockCooldown -= dt * (0.85 + Math.abs(player.vx) / MOVE_SPEED);
      const maxRocks = currentLevelIdx >= 3 ? 6 : 4;
      if (rockCooldown <= 0 && fallingRocks.length < maxRocks) {
        const isBeginner = currentLevelIdx === 0;
        const speedBoost = 1 + currentLevelIdx * 0.14; // faster rocks in deeper levels
        const burstCount = currentLevelIdx >= 3 ? 2 : 1; // Lava Cave & Final Escape drop challenging pairs
        for (let b = 0; b < burstCount; b++) {
          const offsetX = player.facing * (40 + b * 95 + Math.random() * 140) + (Math.random() - 0.5) * 60;
          const rx = Math.max(40, Math.min(level.width - 60, player.x + offsetX));
          const roll = Math.random();
          const base = isBeginner
            ? { size: 22, grav: 760, maxVy: 520, warn: 0.85, shake: 2.0, debris: 8, color: '#64748b' }
            : roll < 0.38
            ? { size: 14, grav: 1450, maxVy: 920, warn: 0.4,  shake: 1.5, debris: 6,  color: '#64748b' } // Small fast pebble
            : roll < 0.78
            ? { size: 24, grav: 1120, maxVy: 760, warn: 0.55, shake: 3.0, debris: 10, color: '#475569' } // Medium rock
            : { size: 36, grav: 860,  maxVy: 620, warn: 0.75, shake: 5.5, debris: 16, color: '#334155' }; // Heavy boulder
          const type = {
            ...base,
            grav: base.grav * speedBoost,
            maxVy: Math.min(1100, base.maxVy * speedBoost),
            warn: Math.max(0.28, base.warn / Math.sqrt(speedBoost)),
          };
          fallingRocks.push({
            x: rx,
            y: 36,
            w: type.size,
            h: type.size,
            vy: 0,
            grav: type.grav,
            maxVy: type.maxVy,
            shake: type.shake,
            debris: type.debris,
            color: type.color,
            state: 'warning',
            timer: type.warn + b * 0.22,
          });
        }
        rockCooldown = currentLevelIdx >= 3 ? 1.6 + Math.random() * 1.1 : 2.0 + Math.random() * 1.6;
      }
    }

    for (let i = fallingRocks.length - 1; i >= 0; i--) {
      const r = fallingRocks[i];
      if (r.state === 'warning') {
        r.timer -= dt;
        if (Math.random() < dt * 12) {
          spawnParticles(r.x + r.w / 2, r.y + r.h, '#94a3b8', 1, 35);
        }
        if (r.timer <= 0) r.state = 'falling';
      } else {
        r.vy = Math.min(r.maxVy, r.vy + r.grav * dt);
        r.y += r.vy * dt;
        if (Math.random() < dt * 16) {
          spawnParticles(r.x + r.w / 2, r.y, '#94a3b8', 1, 25);
        }

        // Hit player
        if (rectsOverlap(player, r)) {
          hurtPlayer();
          spawnParticles(r.x + r.w / 2, r.y + r.h / 2, '#94a3b8', r.debris, 140);
          sfx.rockBreak();
          fallingRocks.splice(i, 1);
          continue;
        }

        // Hit any solid platform (static, moving, or intact crumbling)
        let hitGround = r.y > level.height - 28;
        if (!hitGround) {
          for (const s of solids) {
            if (s.y <= 40) continue; // ignore ceiling
            if (rectsOverlap(r, s)) {
              if (s.state === 'solid') { s.state = 'shaking'; s.timer = 0.5; }
              hitGround = true;
              break;
            }
          }
        }
        if (hitGround) {
          sfx.rockBreak();
          shake(r.shake, 0.1 + r.shake * 0.02);
          spawnParticles(r.x + r.w / 2, r.y + r.h / 2, r.color, r.debris, 110 + r.debris * 4);
          fallingRocks.splice(i, 1);
        }
      }
    }

    // Floating texts
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.life -= dt;
      ft.y -= 28 * dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Camera follow with slight look-ahead
    const targetCamX = player.x - W * 0.4 + player.facing * 55;
    const targetCamY = player.y - H * 0.56;
    camera.x += (targetCamX - camera.x) * Math.min(1, dt * 6.5);
    camera.y += (targetCamY - camera.y) * Math.min(1, dt * 6);
    camera.x = Math.max(0, Math.min(level.width - W, camera.x));
    camera.y = Math.max(0, Math.min(level.height - H, camera.y));

    hudTime.textContent = formatTime(totalTime);
  }

  function drawBackground() {
    ctx.imageSmoothingEnabled = false;
    const theme = currentLevelIdx === 0
      ? { top: '#132a3e', mid: '#0d1b2a', bot: '#070e17', rock: '#0c1826', ridge: '#15283d', vine: '#0f766e', glow: 'rgba(126, 232, 250, 0.10)', spore: '#fef08a' }
      : currentLevelIdx === 1
      ? { top: '#1d1b38', mid: '#121126', bot: '#080712', rock: '#0e0d1f', ridge: '#1b1836', vine: '#4338ca', glow: 'rgba(167, 139, 250, 0.10)', spore: '#c4b5fd' }
      : currentLevelIdx === 2
      ? { top: '#2a153a', mid: '#180c24', bot: '#09040f', rock: '#14091f', ridge: '#27133b', vine: '#a21caf', glow: 'rgba(232, 121, 249, 0.12)', spore: '#f0abfc' }
      : currentLevelIdx === 3
      ? { top: '#3b1510', mid: '#210a08', bot: '#0d0302', rock: '#1a0705', ridge: '#30100b', vine: '#b45309', glow: 'rgba(251, 146, 60, 0.15)', spore: '#fdba74' }
      : { top: '#0c2a2e', mid: '#07191c', bot: '#02080a', rock: '#051315', ridge: '#0f2c30', vine: '#0d9488', glow: 'rgba(45, 212, 191, 0.14)', spore: '#5eead4' };

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, theme.top);
    grad.addColorStop(0.55, theme.mid);
    grad.addColorStop(1, theme.bot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const accent = level ? level.accent : '#5efce8';

    // Distant glowing mineral shafts
    const shaftOff = -((camera.x * 0.08) % 320);
    for (let x = shaftOff - 320; x < W + 320; x += 320) {
      const sg = ctx.createLinearGradient(x + 80, 0, x + 80, H * 0.85);
      sg.addColorStop(0, theme.glow);
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(Math.floor(x + 48), 0, 64, Math.floor(H * 0.85));
    }

    // Extra volcanic under-glow in Lava Cave & Final Escape
    if (currentLevelIdx >= 3) {
      const ug = ctx.createLinearGradient(0, H * 0.45, 0, H);
      ug.addColorStop(0, 'rgba(249, 115, 22, 0)');
      ug.addColorStop(1, currentLevelIdx === 3 ? 'rgba(239, 68, 68, 0.24)' : 'rgba(20, 184, 166, 0.18)');
      ctx.fillStyle = ug;
      ctx.fillRect(0, Math.floor(H * 0.45), W, Math.ceil(H * 0.55));
    }

    // Far pixel-art cave silhouettes (stalactites & vaulted pillars)
    const off1 = -Math.floor((camera.x * 0.14) % 240);
    for (let x = off1 - 240; x < W + 240; x += 240) {
      ctx.fillStyle = theme.rock;
      ctx.fillRect(x, 0, 120, 20);
      ctx.fillRect(x + 12, 20, 96, 20);
      ctx.fillRect(x + 28, 40, 64, 24);
      ctx.fillRect(x + 44, 64, 32, 28);
      ctx.fillRect(x + 52, 92, 16, 24);

      ctx.fillRect(x + 110, H - 140, 24, 140);
      ctx.fillRect(x + 98, H - 112, 48, 112);
      ctx.fillRect(x + 82, H - 80, 80, 80);
      ctx.fillRect(x + 66, H - 48, 112, 48);

      // Distant glowing crystal cluster speck
      ctx.fillStyle = accent + '55';
      ctx.fillRect(x + 118, H - 146, 6, 6);
      ctx.fillRect(x + 126, H - 138, 4, 8);
      ctx.fillRect(x + 56, 116, 6, 6);
    }

    // Midground pixel-art cavern ridges & hanging vines
    const off2 = -Math.floor((camera.x * 0.3) % 192);
    for (let x = off2 - 192; x < W + 192; x += 192) {
      ctx.fillStyle = theme.ridge;
      ctx.fillRect(x, H - 72, 192, 72);
      ctx.fillRect(x + 16, H - 96, 96, 24);
      ctx.fillRect(x + 32, H - 116, 48, 20);
      ctx.fillRect(x + 128, H - 88, 48, 16);

      ctx.fillStyle = accent + '28';
      ctx.fillRect(x + 32, H - 116, 48, 4);
      ctx.fillRect(x + 16, H - 96, 96, 4);

      // Hanging pixel vine
      ctx.fillStyle = theme.vine;
      ctx.fillRect(x + 90, 0, 4, 68);
      ctx.fillRect(x + 86, 24, 4, 8);
      ctx.fillRect(x + 94, 44, 4, 8);
      ctx.fillStyle = theme.spore;
      ctx.fillRect(x + 88, 68, 8, 6);
    }

    // Floating bioluminescent pixel spores
    for (const d of dustMotes) {
      const s = Math.max(2, Math.round(d.r * 1.5));
      ctx.globalAlpha = d.a;
      ctx.fillStyle = theme.spore;
      ctx.fillRect(Math.floor(d.x), Math.floor(d.y), s, s);
    }
    ctx.globalAlpha = 1;
  }

  function drawPlatform(p, style = 'rock') {
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);
    const pw = Math.floor(p.w);
    const ph = Math.floor(p.h);
    const accent = level ? level.accent : '#5efce8';

    ctx.save();
    if (style === 'moving') {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(px, py, pw, ph);
      ctx.fillStyle = '#334155';
      ctx.fillRect(px + 2, py + 2, pw - 4, 6);
      // Glowing pixel trim
      ctx.fillStyle = accent;
      for (let x = px + 6; x < px + pw - 6; x += 14) {
        ctx.fillRect(x, py + ph - 5, 6, 3);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
    } else if (style === 'crumble') {
      const shakeX = p.state === 'shaking' ? Math.floor((Math.random() - 0.5) * 6) : 0;
      const dx = px + shakeX;
      ctx.fillStyle = p.state === 'shaking' ? '#7f1d1d' : '#3b4252';
      ctx.fillRect(dx, py, pw, ph);
      ctx.fillStyle = p.state === 'shaking' ? '#ef4444' : '#64748b';
      ctx.fillRect(dx, py, pw, 4);
      // Pixel cracks
      ctx.fillStyle = '#0f172a';
      for (let x = dx + 14; x < dx + pw - 10; x += 22) {
        ctx.fillRect(x, py + 4, 3, 8);
        ctx.fillRect(x + 3, py + 10, 3, 6);
      }
      ctx.strokeStyle = p.state === 'shaking' ? '#fca5a5' : '#94a3b8';
      ctx.lineWidth = 2;
      ctx.strokeRect(dx + 1, py + 1, pw - 2, ph - 2);
    } else {
      // Main rock body with pixel stone brick pattern
      ctx.fillStyle = '#151c2c';
      ctx.fillRect(px, py, pw, ph);

      const tile = 32;
      for (let ty = py; ty < py + ph; ty += tile) {
        const row = Math.floor((ty - py) / tile);
        const offset = (row % 2) * 16;
        for (let tx = px - offset; tx < px + pw; tx += tile) {
          const bx = Math.max(px, tx);
          const bw = Math.min(px + pw, tx + tile) - bx;
          const bh = Math.min(py + ph, ty + tile) - ty;
          if (bw <= 2 || bh <= 2) continue;

          // Deterministic stone shade
          const hash = ((tx * 73856093) ^ (ty * 19349663)) & 3;
          ctx.fillStyle = hash === 0 ? '#1e293b' : hash === 1 ? '#192234' : hash === 2 ? '#232f46' : '#161f30';
          ctx.fillRect(bx + 1, ty + 1, bw - 2, bh - 2);

          // Top-left bevel pixel highlight
          ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.fillRect(bx + 1, ty + 1, bw - 2, 2);
        }
      }

      // Mossy / mineral top lip (skip ceiling blocks at y=0)
      if (py > 0) {
        ctx.fillStyle = '#0f766e';
        ctx.fillRect(px, py, pw, 6);
        ctx.fillStyle = accent;
        ctx.fillRect(px, py, pw, 2);

        // Decorative pixel moss overhang & occasional glowing mushrooms/crystals
        for (let x = px + 8; x < px + pw - 16; x += 28) {
          const h = ((x * 2654435761) >>> 0) % 7;
          ctx.fillStyle = '#115e59';
          ctx.fillRect(x, py + 6, 8, 2 + (h % 4));
          if (h === 0 && pw >= 80) {
            // Tiny glowing cave mushroom
            ctx.fillStyle = '#cbd5e1';
            ctx.fillRect(x + 2, py - 6, 2, 6);
            ctx.fillStyle = accent;
            ctx.fillRect(x - 1, py - 9, 8, 4);
            ctx.fillRect(x + 1, py - 11, 4, 2);
          } else if (h === 3 && pw >= 120) {
            // Tiny pixel crystal cluster
            ctx.fillStyle = accent;
            ctx.fillRect(x, py - 8, 4, 8);
            ctx.fillRect(x + 4, py - 5, 3, 5);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(x + 1, py - 7, 2, 2);
          }
        }
      }

      // Crisp dark border
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
    }
    ctx.restore();
  }

  function render() {
    drawBackground();
    if (!level) return;

    const sx = shakeTime > 0 ? (Math.random() - 0.5) * shakeMag * 2 : 0;
    const sy = shakeTime > 0 ? (Math.random() - 0.5) * shakeMag * 2 : 0;

    ctx.save();
    ctx.translate(-Math.round(camera.x) + sx, -Math.round(camera.y) + sy);

    // Platforms
    for (const p of level.platforms) drawPlatform(p, 'rock');
    for (const hl of level.hiddenLedges) {
      ctx.save();
      ctx.globalAlpha = 0.72;
      drawPlatform(hl, 'rock');
      ctx.restore();
    }
    for (const m of level.moving) drawPlatform(m, 'moving');
    for (const c of level.crumbling) {
      if (c.state !== 'gone') drawPlatform(c, 'crumble');
    }

    // Environmental gates
    for (const gt of level.gates) {
      if (gt.open) continue;
      ctx.save();
      ctx.fillStyle = '#0ea5e9';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
      ctx.fillRect(gt.x, gt.y, gt.w, gt.h);
      ctx.fillStyle = '#e0f2fe';
      for (let y = gt.y + 8; y < gt.y + gt.h - 8; y += 18) {
        ctx.fillRect(gt.x + 6, y, gt.w - 12, 6);
      }
      ctx.restore();
    }

    // Environmental switches & glowing connector line to door
    for (const sw of level.switches) {
      const gate = level.gates[sw.targetGate];
      if (gate && !gate.open) {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.25)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(sw.x + 12, sw.y + 4);
        ctx.lineTo(gate.x + gate.w / 2, gate.y + gate.h / 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      ctx.fillStyle = '#334155';
      ctx.fillRect(sw.x, sw.y + 6, 24, 6);
      ctx.fillStyle = sw.pressed ? '#4ade80' : '#f59e0b';
      const sh = sw.pressed ? 3 : 8;
      ctx.fillRect(sw.x + 4, sw.y + 6 - sh, 16, sh);
    }

    // Bubbling pixel-art lava at bottom of gaps
    const lavaY = level.height - 28;
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, lavaY, level.width, 60);
    ctx.fillStyle = '#f97316';
    for (let x = 0; x < level.width; x += 24) {
      const wave = Math.round(Math.sin(animTime * 4 + x * 0.08) * 3);
      ctx.fillRect(x, lavaY - 2 + wave, 20, 6);
      if (((x * 31) % 5) === 0) {
        ctx.fillStyle = '#fde047';
        ctx.fillRect(x + 6, lavaY - 4 + wave, 6, 3);
        ctx.fillStyle = '#f97316';
      }
    }
    const lavaGlow = ctx.createLinearGradient(0, lavaY - 44, 0, lavaY);
    lavaGlow.addColorStop(0, 'rgba(249, 115, 22, 0)');
    lavaGlow.addColorStop(1, 'rgba(249, 115, 22, 0.28)');
    ctx.fillStyle = lavaGlow;
    ctx.fillRect(0, lavaY - 44, level.width, 44);

    // Spikes
    ctx.fillStyle = '#e2e8f0';
    for (const sp of level.spikes) {
      const count = Math.floor(sp.w / 16);
      for (let i = 0; i < count; i++) {
        const bx = sp.x + i * 16;
        ctx.beginPath();
        ctx.moveTo(bx, sp.y + sp.h);
        ctx.lineTo(bx + 8, sp.y);
        ctx.lineTo(bx + 16, sp.y + sp.h);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Environmental switches (unlock gates, costs 25 energy)
    for (const sw of level.switches) {
      if (sw.pressed) continue;
      if (rectsOverlap(player, { x: sw.x - 10, y: sw.y - 14, w: 36, h: 24 })) {
        if (energy < 25) {
          spawnParticles(sw.x + 8, sw.y, '#ef4444', 4, 60);
          continue;
        }
        energy -= 25;
        sw.pressed = true;
        const gate = level.gates[sw.targetGate];
        if (gate) {
          gate.open = true;
          spawnParticles(gate.x + gate.w / 2, gate.y + gate.h / 2, level.accent, 22, 180);
        }
        score += 300;
        sfx.checkpoint();
        spawnParticles(sw.x + 8, sw.y, '#22d3ee', 16, 140);
        shake(4, 0.16);
        updateHUD();
      }
    }

    // Checkpoints (lanterns)
    for (const cp of level.checkpoints) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(cp.x + 10, cp.y + 6, 4, 38);
      if (cp.active) {
        const glow = ctx.createRadialGradient(cp.x + 12, cp.y + 8, 2, cp.x + 12, cp.y + 8, 36);
        glow.addColorStop(0, 'rgba(250, 204, 21, 0.7)');
        glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cp.x + 12, cp.y + 8, 36, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = cp.active ? '#facc15' : '#64748b';
      ctx.beginPath();
      ctx.arc(cp.x + 12, cp.y + 8, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Exit Portal
    const pt = level.portal;
    const pulse = 1 + Math.sin(animTime * 4) * 0.1;
    const pglow = ctx.createRadialGradient(pt.x, pt.y + 24, 6, pt.x, pt.y + 24, 58 * pulse);
    pglow.addColorStop(0, level.accent + 'dd');
    pglow.addColorStop(0.5, level.accent + '44');
    pglow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pglow;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y + 24, 58 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y + 24, 18 * pulse, 30 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Gems
    for (const g of level.gems) {
      if (g.collected) continue;
      const gy = g.y + Math.sin(animTime * 4 + g.x * 0.05) * 5;
      ctx.save();
      ctx.translate(g.x, gy);
      ctx.shadowColor = level.accent;
      ctx.shadowBlur = 14;
      ctx.fillStyle = level.accent;
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(9, 0);
      ctx.lineTo(0, 11);
      ctx.lineTo(-9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(4, 0);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Enemies (glowing cave slimes)
    for (const e of level.enemies) {
      if (!e.alive) continue;
      const bounce = Math.abs(Math.sin(animTime * 6 + e.x * 0.04)) * 4;
      ctx.save();
      ctx.translate(e.x + e.w / 2, e.y + e.h);
      ctx.fillStyle = '#22c55e';
      ctx.shadowColor = '#4ade80';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(0, -10 + bounce * 0.3, 15, Math.PI, 0);
      ctx.lineTo(15, 0);
      ctx.lineTo(-15, 0);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      // Eyes
      ctx.fillStyle = '#052e16';
      const ex = e.vx > 0 ? 3 : -3;
      ctx.beginPath();
      ctx.arc(-5 + ex, -11, 2.5, 0, Math.PI * 2);
      ctx.arc(5 + ex, -11, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Player warm lantern glow
    const pcx = player.x + player.w / 2;
    const pcy = player.y + player.h / 2;
    const lg = ctx.createRadialGradient(pcx, pcy, 8, pcx, pcy, 150);
    lg.addColorStop(0, 'rgba(255, 224, 150, 0.22)');
    lg.addColorStop(1, 'rgba(255, 224, 150, 0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(pcx, pcy, 150, 0, Math.PI * 2);
    ctx.fill();

    // Player (animated pixel-art cave explorer)
    if (!(player.invuln > 0 && Math.floor(player.invuln * 18) % 2 === 0)) {
      ctx.save();
      ctx.translate(Math.round(pcx), Math.round(player.y + player.h));
      const sxp = 1 / player.squash;
      const syp = player.squash;
      ctx.scale(sxp * player.facing, syp);

      const isMoving = Math.abs(player.vx) > 15;
      const walkCycle = isMoving && player.onGround ? Math.sin(animTime * 16) : 0;
      const bob = isMoving && player.onGround ? Math.abs(Math.sin(animTime * 16)) * -2 : 0;

      // Flowing pixel scarf trailing behind
      const scarfWave = isMoving ? Math.sin(animTime * 18) * 3 : Math.sin(animTime * 3) * 1;
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(-16, -24 + bob, 6, 4);
      ctx.fillRect(-20, -22 + bob + scarfWave, 5, 4);

      // Cloak / torso
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-10, -24 + bob, 20, 18);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-8, -22 + bob, 16, 12);

      // Belt & buckle
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-10, -10 + bob, 20, 3);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(2, -10 + bob, 4, 3);

      // Helmet / head
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-10, -36 + bob, 20, 12);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-12, -32 + bob, 24, 4);

      // Visor & glowing eye
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-2, -30 + bob, 12, 6);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(5, -28 + bob, 3, 3);

      // Headlamp + pixel beam
      ctx.fillStyle = '#fde047';
      ctx.fillRect(10, -34 + bob, 4, 4);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.14)';
      ctx.beginPath();
      ctx.moveTo(14, -33 + bob);
      ctx.lineTo(54, -44 + bob);
      ctx.lineTo(54, -18 + bob);
      ctx.lineTo(14, -30 + bob);
      ctx.closePath();
      ctx.fill();

      // Animated pixel boots (walk cycle, jump tuck, fall brace)
      const leftStep = !player.onGround ? (player.vy < 0 ? -3 : 2) : Math.round(walkCycle * 4);
      const rightStep = !player.onGround ? (player.vy < 0 ? 3 : -2) : Math.round(-walkCycle * 4);
      const bootY = !player.onGround && player.vy < 0 ? -8 : -6;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-8 + leftStep, bootY, 6, 6);
      ctx.fillRect(2 + rightStep, bootY, 6, 6);
      ctx.fillStyle = '#475569';
      ctx.fillRect(-8 + leftStep, bootY, 6, 2);
      ctx.fillRect(2 + rightStep, bootY, 6, 2);

      ctx.restore();
    }

    // Falling ceiling rocks (pixel-art)
    for (const r of fallingRocks) {
      const jitter = r.state === 'warning' ? Math.floor((Math.random() - 0.5) * 4) : 0;
      const rx = Math.round(r.x + jitter);
      const ry = Math.round(r.y);
      if (r.state === 'warning') {
        // Subtle telegraph dust streak below rock
        ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
        ctx.fillRect(rx + Math.floor(r.w / 2) - 1, ry + r.h, 2, 180);
      }
      ctx.fillStyle = r.color;
      ctx.fillRect(rx, ry, r.w, r.h);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(rx + 2, ry + 2, Math.max(4, r.w - 8), 4);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(rx + 4, ry + r.h - 6, Math.max(4, r.w - 8), 4);
      ctx.strokeStyle = r.state === 'warning' ? '#fbbf24' : '#0f172a';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx + 1, ry + 1, r.w - 2, r.h - 2);
    }

    // Floating feedback texts
    ctx.font = 'bold 12px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    for (const ft of floatingTexts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, ft.life));
      ctx.fillStyle = '#0f172a';
      ctx.fillText(ft.text, Math.round(ft.x) + 1, Math.round(ft.y) + 1);
      ctx.fillStyle = '#facc15';
      ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
    }
    ctx.globalAlpha = 1;

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  // --- Loop ---
  let lastTs = 0;
  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  initDust();
  loadLevel(0, true);
  requestAnimationFrame(loop);
})();
