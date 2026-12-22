// Procedural Web Audio API sound effects & geothermal ambience
let audioCtx = null;
let ambienceStarted = false;

function initAudio() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
  if (!ambienceStarted && audioCtx) {
    ambienceStarted = true;
    // Subtle geothermal rumble using filtered noise
    const bufferSize = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 140;

    const gain = audioCtx.createGain();
    gain.gain.value = 0.08;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);
    noise.start();
  }
}

function playTone(freq, duration, type = "sine", volume = 0.08, endFreq = null) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, audioCtx.currentTime + duration);
  }
  gain.gain.setValueAtTime(volume, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playMoveSound() {
  playTone(220, 0.045, "triangle", 0.05, 160);
}

function playDashSound() {
  playTone(480, 0.16, "sawtooth", 0.07, 140);
}

function playEruptionSound() {
  playTone(95, 0.35, "sawtooth", 0.06, 48);
}

function playLoopCompleteSound() {
  playTone(440, 0.12, "sine", 0.08, 660);
}

function playLevelCompleteSound() {
  playTone(523.25, 0.18, "sine", 0.09);
  setTimeout(() => playTone(659.25, 0.18, "sine", 0.09), 110);
  setTimeout(() => playTone(783.99, 0.28, "sine", 0.1), 220);
}

const burstParticles = [];

function spawnBurst(x, y, color, count = 14) {
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
    const speed = 45 + Math.random() * 85;
    burstParticles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 2.5 + Math.random() * 3,
      color,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.3,
    });
  }
}
// Game screen & canvas configuration
const GAME_WIDTH = 800;
const GAME_HEIGHT = 600;

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

canvas.width = GAME_WIDTH;
canvas.height = GAME_HEIGHT;

// Game states
const GameState = Object.freeze({
  MENU: "MENU",
  PLAYING: "PLAYING",
  PAUSED: "PAUSED",
  GAME_OVER: "GAME_OVER",
  LEVEL_COMPLETE: "LEVEL_COMPLETE",
  INSTRUCTIONS: "INSTRUCTIONS",
  LEVEL_SELECT: "LEVEL_SELECT",
});

let currentState = GameState.MENU;
let selectedLevel = 1;
let unlockedLevel = 1;
let lastTimestamp = 0;
let elapsedTime = 0;
let animTime = 0;

// Mouse state
const mouse = { x: 0, y: 0, hoveredButton: null };

// Menu buttons
const menuButtons = [
  { id: "play", label: "Play", x: GAME_WIDTH / 2 - 120, y: 270, w: 240, h: 52 },
  { id: "instructions", label: "Instructions", x: GAME_WIDTH / 2 - 120, y: 340, w: 240, h: 52 },
  { id: "levelSelect", label: "Level Selection", x: GAME_WIDTH / 2 - 120, y: 410, w: 240, h: 52 },
];

const backButton = { id: "back", label: "Back to Menu", x: GAME_WIDTH / 2 - 110, y: 500, w: 220, h: 46 };
const retryButton = { id: "retry", label: "Retry Level", x: GAME_WIDTH / 2 - 190, y: 380, w: 170, h: 46 };
const nextLevelButton = { id: "nextLevel", label: "Next Level", x: GAME_WIDTH / 2 - 190, y: 380, w: 170, h: 46 };
const menuButton = { id: "menu", label: "Main Menu", x: GAME_WIDTH / 2 + 20, y: 380, w: 170, h: 46 };

const levelButtons = [
  { id: "lvl1", level: 1, label: "1. Steam Vent", x: GAME_WIDTH / 2 - 260, y: 260, w: 160, h: 90 },
  { id: "lvl2", level: 2, label: "2. Magma Basin", x: GAME_WIDTH / 2 - 80, y: 260, w: 160, h: 90 },
  { id: "lvl3", level: 3, label: "3. Caldera Core", x: GAME_WIDTH / 2 + 100, y: 260, w: 160, h: 90 },
];

// Geothermal background particles (steam & embers)
const particles = Array.from({ length: 48 }, () => createParticle(true));

function createParticle(randomY = false) {
  const isEmber = Math.random() < 0.35;
  return {
    x: Math.random() * GAME_WIDTH,
    y: randomY ? Math.random() * GAME_HEIGHT : GAME_HEIGHT - 40 + Math.random() * 40,
    vx: (Math.random() - 0.5) * 18,
    vy: isEmber ? -(35 + Math.random() * 45) : -(20 + Math.random() * 30),
    radius: isEmber ? 1.5 + Math.random() * 2.5 : 6 + Math.random() * 14,
    alpha: isEmber ? 0.85 : 0.12 + Math.random() * 0.18,
    isEmber,
    life: Math.random() * 4,
    maxLife: 3 + Math.random() * 4,
  };
}

// Geyser plumes in the background
const geysers = [
  { x: 130, baseHeight: 160, phase: 0, speed: 1.1 },
  { x: 670, baseHeight: 190, phase: 2.2, speed: 0.9 },
];

// Geothermal basin playfield configuration
const BASIN = { x: 60, y: 100, w: 680, h: 440, gridSize: 40 };
const GRID_COLS = Math.floor(BASIN.w / BASIN.gridSize); // 17
const GRID_ROWS = Math.floor(BASIN.h / BASIN.gridSize); // 11

let gridCells = [];
let hoveredCell = null;
let tracePath = [];

// Player state for grid-based movement (Planimeter Rig)
const player = {
  col: 0,
  row: 0,
  x: BASIN.x + BASIN.gridSize / 2,
  y: BASIN.y + BASIN.gridSize / 2,
  targetX: BASIN.x + BASIN.gridSize / 2,
  targetY: BASIN.y + BASIN.gridSize / 2,
  moveSpeed: 320,
  dashSpeed: 820,
  angle: 0,
  wheelRotation: 0,
  isMoving: false,
  isDashing: false,
  dashCooldown: 2.4,
  dashCooldownTimer: 0,
  dashDriveCost: 25,
  dashTracerCost: 10,
  bumpTimer: 0,
  bumpDx: 0,
  bumpDy: 0,
};

const dashTrail = [];

const LEVEL_NAMES = {
  1: "Steam Vent",
  2: "Magma Basin",
  3: "Caldera Core",
};

const LEVEL_TARGETS = {
  1: 45,
  2: 55,
  3: 65,
};

const LEVEL_TIME_LIMITS = {
  1: 90,
  2: 75,
  3: 65,
};

// Multiple territory objectives: Survey Beacons to enclose
const LEVEL_OBJECTIVES = {
  1: [{ col: 12, row: 5 }],
  2: [{ col: 14, row: 2 }, { col: 14, row: 8 }],
  3: [{ col: 14, row: 2 }, { col: 8, row: 5 }, { col: 14, row: 8 }],
};

let activeBeacons = [];
let totalClaimableCells = 0;
let claimedCellsCount = 1;
let feedbackBanner = { text: "", color: "#3fb950", timer: 0 };

// Two independent battery gauges
const batteries = {
  drive: 100,
  tracer: 100,
  driveMoveCost: 3.0,
  tracerStepCost: 4.0,
  tracerIdleDrain: 2.0,
  driveRegenRate: 5.5,
  tracerRegenRate: 7.5,
  lowThreshold: 25,
};

const LEVEL_VENTS = {
  1: [
    { x: 240, y: 260, radius: 22, phase: 0.0, speed: 1.4 },
    { x: 540, y: 380, radius: 24, phase: 1.8, speed: 1.1 },
  ],
  2: [
    { x: 200, y: 200, radius: 22, phase: 0.4, speed: 1.6 },
    { x: 560, y: 200, radius: 22, phase: 1.7, speed: 1.5 },
    { x: 240, y: 420, radius: 22, phase: 2.9, speed: 1.7 },
    { x: 540, y: 410, radius: 24, phase: 4.1, speed: 1.6 },
  ],
  3: [
    { x: 180, y: 200, radius: 22, phase: 0.2, speed: 1.8 },
    { x: 580, y: 200, radius: 22, phase: 1.5, speed: 1.7 },
    { x: 400, y: 320, radius: 28, phase: 2.9, speed: 1.4 },
    { x: 240, y: 430, radius: 20, phase: 4.1, speed: 1.9 },
    { x: 560, y: 440, radius: 24, phase: 0.9, speed: 1.6 },
  ],
};

// Volcanic rock ridges creating separate territory zones & complex grid layouts
const LEVEL_ROCKS = {
  1: [],
  2: [
    { col: 8, row: 1 }, { col: 8, row: 2 }, { col: 8, row: 3 },
    { col: 8, row: 7 }, { col: 8, row: 8 }, { col: 8, row: 9 },
    { col: 3, row: 5 }, { col: 4, row: 5 },
    { col: 12, row: 5 }, { col: 13, row: 5 },
  ],
  3: [
    { col: 5, row: 1 }, { col: 5, row: 2 }, { col: 5, row: 3 },
    { col: 11, row: 1 }, { col: 11, row: 2 }, { col: 11, row: 3 },
    { col: 5, row: 7 }, { col: 5, row: 8 }, { col: 5, row: 9 },
    { col: 11, row: 7 }, { col: 11, row: 8 }, { col: 11, row: 9 },
    { col: 8, row: 4 }, { col: 8, row: 6 },
  ],
};
// Steam puffs emitted by basin geyser vents
const ventSteam = [];
let activeVents = [];

function setState(nextState) {
  currentState = nextState;
  mouse.hoveredButton = null;
  canvas.style.cursor = "default";
}

function cellToWorld(col, row) {
  return {
    x: BASIN.x + col * BASIN.gridSize + BASIN.gridSize / 2,
    y: BASIN.y + row * BASIN.gridSize + BASIN.gridSize / 2,
  };
}

function worldToCell(wx, wy) {
  if (wx < BASIN.x || wx >= BASIN.x + BASIN.w || wy < BASIN.y || wy >= BASIN.y + BASIN.h) {
    return null;
  }
  const col = Math.floor((wx - BASIN.x) / BASIN.gridSize);
  const row = Math.floor((wy - BASIN.y) / BASIN.gridSize);
  return { col, row };
}

function initGrid() {
  const vents = LEVEL_VENTS[selectedLevel] || LEVEL_VENTS[1];
  const rocks = LEVEL_ROCKS[selectedLevel] || [];
  const isLevel1 = selectedLevel === 1;
  const isLevel2 = selectedLevel === 2;
  activeVents = vents.map((v, idx) => ({
    ...v,
    state: "INACTIVE", // INACTIVE | WARNING | ERUPTING
    cycleTimer: (idx * 2.3) % (isLevel1 ? 10.0 : isLevel2 ? 7.3 : 6.7),
    inactiveDur: isLevel1 ? 6.5 : isLevel2 ? 3.4 : 2.8,
    warningDur: isLevel1 ? 2.0 : isLevel2 ? 1.3 : 1.1,
    eruptDur: isLevel1 ? 1.5 : isLevel2 ? 2.6 : 2.8,
  }));
  gridCells = [];

  for (let row = 0; row < GRID_ROWS; row++) {
    const rowArr = [];
    for (let col = 0; col < GRID_COLS; col++) {
      const x = BASIN.x + col * BASIN.gridSize;
      const y = BASIN.y + row * BASIN.gridSize;
      const cx = x + BASIN.gridSize / 2;
      const cy = y + BASIN.gridSize / 2;

      const isVent = vents.some((v) => Math.hypot(cx - v.x, cy - v.y) < v.radius + 10);
      const isRock = rocks.some((r) => r.col === col && r.row === row);
      rowArr.push({
        col,
        row,
        x,
        y,
        size: BASIN.gridSize,
        claimed: false,
        inTrace: false,
        isVent,
        isRock,
      });
    }
    gridCells.push(rowArr);
  }

  tracePath = [];
  totalClaimableCells = 0;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if (!gridCells[r][c].isVent && !gridCells[r][c].isRock) {
        totalClaimableCells++;
      }
    }
  }

  // Place player at starting cell (0, 0) and claim it
  player.col = 0;
  player.row = 0;
  const startPos = cellToWorld(0, 0);
  player.x = startPos.x;
  player.y = startPos.y;
  player.targetX = startPos.x;
  player.targetY = startPos.y;
  player.angle = 0;
  player.wheelRotation = 0;
  player.isMoving = false;
  player.isDashing = false;
  player.dashCooldownTimer = 0;
  player.bumpTimer = 0;
  dashTrail.length = 0;
  gridCells[0][0].claimed = true;
  claimedCellsCount = 1;
  batteries.drive = 100;
  batteries.tracer = 100;
  feedbackBanner = { text: "", color: "#3fb950", timer: 0 };

  const objs = LEVEL_OBJECTIVES[selectedLevel] || [];
  activeBeacons = objs.map((b) => ({ ...b, captured: false }));
}

function getClaimedAreaPercent() {
  if (totalClaimableCells === 0) return 0;
  return (claimedCellsCount / totalClaimableCells) * 100;
}

function updateAreaMetrics(newlyClaimed) {
  let count = 0;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if (gridCells[r][c].claimed) count++;
    }
  }
  claimedCellsCount = count;

  const targetPercent = LEVEL_TARGETS[selectedLevel] || 50;
  const currentPercent = getClaimedAreaPercent();

  // Check Survey Beacon objectives
  for (const b of activeBeacons) {
    if (gridCells[b.row]?.[b.col]?.claimed) {
      b.captured = true;
    }
  }
  const allBeaconsCaptured = activeBeacons.every((b) => b.captured);

  if (currentPercent >= targetPercent && allBeaconsCaptured) {
    if (selectedLevel >= unlockedLevel && unlockedLevel < 3) {
      unlockedLevel = selectedLevel + 1;
    }
    playLevelCompleteSound();
    spawnBurst(player.x, player.y, "#3fb950", 24);
    feedbackBanner = {
      text: `All Objectives Complete! (${currentPercent.toFixed(1)}%)`,
      color: "#3fb950",
      timer: 2.5,
    };
    setState(GameState.LEVEL_COMPLETE);
  } else if (currentPercent >= targetPercent && !allBeaconsCaptured) {
    playLoopCompleteSound();
    spawnBurst(player.x, player.y, "#d29922", 14);
    feedbackBanner = {
      text: "Area reached! Enclose remaining Survey Beacons!",
      color: "#d29922",
      timer: 2.0,
    };
  } else if (newlyClaimed > 0) {
    playLoopCompleteSound();
    spawnBurst(player.x, player.y, "#58a6ff", 14);
    feedbackBanner = {
      text: `+${newlyClaimed} cells enclosed (${currentPercent.toFixed(1)}%)`,
      color: "#58a6ff",
      timer: 1.8,
    };
  }
}

function triggerBump(dCol, dRow) {
  player.bumpTimer = 0.16;
  player.bumpDx = dCol * 6;
  player.bumpDy = dRow * 6;
}

function completeBoundaryLoop() {
  // Convert traced path cells into claimed territory
  for (const step of tracePath) {
    const cell = gridCells[step.row][step.col];
    cell.claimed = true;
    cell.inTrace = false;
  }
  tracePath = [];

  // Flood-fill from unclaimed border cells to find exterior cells
  const visited = Array.from({ length: GRID_ROWS }, () => Array(GRID_COLS).fill(false));
  const queue = [];

  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if ((r === 0 || r === GRID_ROWS - 1 || c === 0 || c === GRID_COLS - 1) && !gridCells[r][c].claimed) {
        visited[r][c] = true;
        queue.push({ col: c, row: r });
      }
    }
  }

  const dirs = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];

  while (queue.length > 0) {
    const curr = queue.shift();
    for (const [dc, dr] of dirs) {
      const nc = curr.col + dc;
      const nr = curr.row + dr;
      if (nc >= 0 && nc < GRID_COLS && nr >= 0 && nr < GRID_ROWS && !visited[nr][nc] && !gridCells[nr][nc].claimed) {
        visited[nr][nc] = true;
        queue.push({ col: nc, row: nr });
      }
    }
  }

  // Any unvisited, non-vent, non-rock cell is enclosed inside the loop -> claim it
  let newlyClaimed = tracePath.length;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const cell = gridCells[r][c];
      if (!visited[r][c] && !cell.claimed && !cell.isVent && !cell.isRock) {
        cell.claimed = true;
        newlyClaimed++;
      }
    }
  }

  updateAreaMetrics(newlyClaimed);
}

function isSteamObstacle(col, row) {
  const pos = cellToWorld(col, row);
  return activeVents.some(
    (v) => v.state === "ERUPTING" && Math.hypot(pos.x - v.x, pos.y - v.y) <= v.radius + 38
  );
}

function canMoveTo(col, row) {
  if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) {
    return { ok: false, reason: "BASIN BOUNDARY!" };
  }
  const cell = gridCells[row][col];
  if (cell.isVent) {
    return { ok: false, reason: "GEYSER VENT HAZARD!" };
  }
  if (cell.isRock) {
    return { ok: false, reason: "VOLCANIC ROCK OBSTACLE!" };
  }
  if (isSteamObstacle(col, row)) {
    return { ok: false, reason: "STEAM ERUPTION HAZARD!" };
  }
  if (cell.inTrace) {
    return { ok: false, reason: "INVALID TRACE: CANNOT CROSS PATH!" };
  }
  return { ok: true, reason: "" };
}

function movePlayer(dCol, dRow) {
  player.angle = Math.atan2(dRow, dCol);
  const nextCol = player.col + dCol;
  const nextRow = player.row + dRow;

  const check = canMoveTo(nextCol, nextRow);
  if (!check.ok) {
    triggerBump(dCol, dRow);
    feedbackBanner = { text: check.reason, color: "#f85149", timer: 0.9 };
    return false;
  }

  const targetCell = gridCells[nextRow][nextCol];

  // Battery consumption checks
  if (batteries.drive < batteries.driveMoveCost) {
    triggerBump(dCol, dRow);
    feedbackBanner = { text: "LOW DRIVE BATTERY!", color: "#f85149", timer: 1.2 };
    return false;
  }

  if (!targetCell.claimed && batteries.tracer < batteries.tracerStepCost) {
    triggerBump(dCol, dRow);
    feedbackBanner = { text: "LOW TRACER BATTERY!", color: "#f85149", timer: 1.2 };
    return false;
  }

  batteries.drive = Math.max(0, batteries.drive - batteries.driveMoveCost);

  player.col = nextCol;
  player.row = nextRow;
  const worldPos = cellToWorld(nextCol, nextRow);
  player.targetX = worldPos.x;
  player.targetY = worldPos.y;
  playMoveSound();

  if (targetCell.claimed) {
    if (tracePath.length > 0) {
      completeBoundaryLoop();
    }
  } else {
    batteries.tracer = Math.max(0, batteries.tracer - batteries.tracerStepCost);
    targetCell.inTrace = true;
    tracePath.push({ col: nextCol, row: nextRow });
  }

  return true;
}

function performDash() {
  if (player.dashCooldownTimer > 0) {
    feedbackBanner = {
      text: `DASH COOLDOWN (${player.dashCooldownTimer.toFixed(1)}s)`,
      color: "#d29922",
      timer: 0.8,
    };
    return false;
  }

  if (batteries.drive < player.dashDriveCost) {
    feedbackBanner = { text: "LOW DRIVE FOR DASH!", color: "#f85149", timer: 1.0 };
    return false;
  }

  if (batteries.tracer < player.dashTracerCost) {
    feedbackBanner = { text: "LOW TRACER FOR DASH!", color: "#f85149", timer: 1.0 };
    return false;
  }

  const dCol = Math.round(Math.cos(player.angle));
  const dRow = Math.round(Math.sin(player.angle));
  if (dCol === 0 && dRow === 0) return false;

  let stepsMoved = 0;
  const maxDashSteps = 3;

  for (let i = 0; i < maxDashSteps; i++) {
    const nextCol = player.col + dCol;
    const nextRow = player.row + dRow;

    if (!canMoveTo(nextCol, nextRow).ok) break;
    const targetCell = gridCells[nextRow][nextCol];
    if (!targetCell.claimed && batteries.tracer < batteries.tracerStepCost) break;

    player.col = nextCol;
    player.row = nextRow;
    stepsMoved++;

    if (targetCell.claimed) {
      if (tracePath.length > 0) {
        completeBoundaryLoop();
        break;
      }
    } else {
      batteries.tracer = Math.max(0, batteries.tracer - batteries.tracerStepCost);
      targetCell.inTrace = true;
      tracePath.push({ col: nextCol, row: nextRow });
    }
  }

  if (stepsMoved === 0) {
    triggerBump(dCol, dRow);
    return false;
  }

  batteries.drive = Math.max(0, batteries.drive - player.dashDriveCost);
  batteries.tracer = Math.max(0, batteries.tracer - player.dashTracerCost);
  player.dashCooldownTimer = player.dashCooldown;
  player.isDashing = true;
  playDashSound();
  spawnBurst(player.x, player.y, "#79c0ff", 10);
  const worldPos = cellToWorld(player.col, player.row);
  player.targetX = worldPos.x;
  player.targetY = worldPos.y;
  return true;
}

function startGame() {
  elapsedTime = 0;
  ventSteam.length = 0;
  initGrid();
  setState(GameState.PLAYING);
}

function getCanvasCoords(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * GAME_WIDTH,
    y: ((event.clientY - rect.top) / rect.height) * GAME_HEIGHT,
  };
}

function isPointInRect(px, py, rect) {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

function getActiveButtons() {
  if (currentState === GameState.MENU) return menuButtons;
  if (currentState === GameState.INSTRUCTIONS) return [backButton];
  if (currentState === GameState.LEVEL_SELECT) {
    return [...levelButtons.filter((b) => b.level <= unlockedLevel), backButton];
  }
  if (currentState === GameState.GAME_OVER) return [retryButton, menuButton];
  if (currentState === GameState.LEVEL_COMPLETE) return [nextLevelButton, menuButton];
  return [];
}

canvas.addEventListener("mousemove", (event) => {
  const pos = getCanvasCoords(event);
  mouse.x = pos.x;
  mouse.y = pos.y;

  const buttons = getActiveButtons();
  mouse.hoveredButton = buttons.find((btn) => isPointInRect(pos.x, pos.y, btn)) || null;
  canvas.style.cursor = mouse.hoveredButton ? "pointer" : "default";

  if (currentState === GameState.PLAYING) {
    hoveredCell = worldToCell(pos.x, pos.y);
  } else {
    hoveredCell = null;
  }
});

canvas.addEventListener("click", (event) => {
  initAudio();
  const pos = getCanvasCoords(event);
  const clicked = getActiveButtons().find((btn) => isPointInRect(pos.x, pos.y, btn));
  if (!clicked) return;

  if (clicked.id === "play") {
    startGame();
  } else if (clicked.id === "instructions") {
    setState(GameState.INSTRUCTIONS);
  } else if (clicked.id === "levelSelect") {
    setState(GameState.LEVEL_SELECT);
  } else if (clicked.id === "back" || clicked.id === "menu") {
    setState(GameState.MENU);
  } else if (clicked.id === "retry") {
    startGame();
  } else if (clicked.id === "nextLevel") {
    selectedLevel = selectedLevel < 3 ? selectedLevel + 1 : 1;
    startGame();
  } else if (clicked.level !== undefined) {
    selectedLevel = clicked.level;
    startGame();
  }
});

// Keyboard input handling for state transitions
window.addEventListener("keydown", (event) => {
  initAudio();
  const key = event.key.toLowerCase();

  if (currentState === GameState.MENU) {
    if (key === "enter" || key === " ") {
      event.preventDefault();
      startGame();
    }
  } else if (currentState === GameState.INSTRUCTIONS || currentState === GameState.LEVEL_SELECT) {
    if (key === "escape") {
      setState(GameState.MENU);
    }
  } else if (currentState === GameState.PLAYING) {
    if (key === "p" || key === "escape") {
      setState(GameState.PAUSED);
    } else if (key === "g") {
      setState(GameState.GAME_OVER);
    } else if (key === "arrowup" || key === "w") {
      event.preventDefault();
      movePlayer(0, -1);
    } else if (key === "arrowdown" || key === "s") {
      event.preventDefault();
      movePlayer(0, 1);
    } else if (key === "arrowleft" || key === "a") {
      event.preventDefault();
      movePlayer(-1, 0);
    } else if (key === "arrowright" || key === "d") {
      event.preventDefault();
      movePlayer(1, 0);
    } else if (key === "shift" || key === " ") {
      event.preventDefault();
      performDash();
    }
  } else if (currentState === GameState.PAUSED) {
    if (key === "p" || key === "escape") {
      setState(GameState.PLAYING);
    }
  } else if (currentState === GameState.GAME_OVER) {
    if (key === "enter" || key === " " || key === "r") {
      event.preventDefault();
      startGame();
    }
  } else if (currentState === GameState.LEVEL_COMPLETE) {
    if (key === "enter" || key === " ") {
      event.preventDefault();
      selectedLevel = selectedLevel < 3 ? selectedLevel + 1 : 1;
      startGame();
    } else if (key === "escape") {
      setState(GameState.MENU);
    }
  }
});

function update(dt) {
  animTime += dt;

  // Update background particles
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.x += p.vx * dt + Math.sin(animTime * 2 + i) * (p.isEmber ? 0.3 : 0.15);
    p.y += p.vy * dt;
    p.life += dt;

    if (p.y < -30 || p.life > p.maxLife) {
      particles[i] = createParticle(false);
    }
  }

  if (currentState === GameState.PLAYING) {
    elapsedTime += dt;
    if (feedbackBanner.timer > 0) {
      feedbackBanner.timer = Math.max(0, feedbackBanner.timer - dt);
    }
    const timeLimit = LEVEL_TIME_LIMITS[selectedLevel] || 90;
    if (elapsedTime >= timeLimit) {
      setState(GameState.GAME_OVER);
      return;
    }

    // Smoothly interpolate player position toward target grid cell
    const dx = player.targetX - player.x;
    const dy = player.targetY - player.y;
    const dist = Math.hypot(dx, dy);
    const activeSpeed = player.isDashing ? player.dashSpeed : player.moveSpeed;
    if (dist > 0.5) {
      const step = Math.min(dist, activeSpeed * dt);
      player.x += (dx / dist) * step;
      player.y += (dy / dist) * step;
      player.wheelRotation += step * 0.14;
      player.isMoving = true;

      if (player.isDashing) {
        dashTrail.push({ x: player.x, y: player.y, angle: player.angle, life: 0, maxLife: 0.28 });
      }
    } else {
      player.x = player.targetX;
      player.y = player.targetY;
      player.isMoving = false;
      player.isDashing = false;
    }

    if (player.dashCooldownTimer > 0) {
      player.dashCooldownTimer = Math.max(0, player.dashCooldownTimer - dt);
    }

    for (let i = dashTrail.length - 1; i >= 0; i--) {
      dashTrail[i].life += dt;
      if (dashTrail[i].life >= dashTrail[i].maxLife) {
        dashTrail.splice(i, 1);
      }
    }

    for (let i = burstParticles.length - 1; i >= 0; i--) {
      const bp = burstParticles[i];
      bp.x += bp.vx * dt;
      bp.y += bp.vy * dt;
      bp.life += dt;
      if (bp.life >= bp.maxLife) {
        burstParticles.splice(i, 1);
      }
    }

    if (player.bumpTimer > 0) {
      player.bumpTimer = Math.max(0, player.bumpTimer - dt);
    }

    // Quick repositioning check: standing in an active steam eruption drains batteries
    if (isSteamObstacle(player.col, player.row)) {
      batteries.drive = Math.max(0, batteries.drive - 18 * dt);
      batteries.tracer = Math.max(0, batteries.tracer - 18 * dt);
      if (feedbackBanner.timer <= 0) {
        feedbackBanner = { text: "STEAM HEAT! REPOSITION!", color: "#f85149", timer: 0.6 };
      }
    }
    // Battery regeneration & passive tracer drain
      batteries.drive = Math.min(100, batteries.drive + batteries.driveRegenRate * dt);
    }
    if (!player.isMoving) {
    if (tracePath.length === 0) {
    } else {
      batteries.tracer = Math.max(0, batteries.tracer - batteries.tracerIdleDrain * dt);
    }

    // Update geyser eruption pressure cycles & emit steam puffs
    for (const v of activeVents) {
      const totalCycle = v.inactiveDur + v.warningDur + v.eruptDur;
      v.cycleTimer = (v.cycleTimer + dt) % totalCycle;

      const prevState = v.state;
      if (v.cycleTimer < v.inactiveDur) {
        v.state = "INACTIVE";
      } else if (v.cycleTimer < v.inactiveDur + v.warningDur) {
        v.state = "WARNING";
      } else {
        v.state = "ERUPTING";
        if (prevState !== "ERUPTING") {
          playEruptionSound();
        }
      }

      const spawnChance = v.state === "ERUPTING" ? 0.9 : v.state === "WARNING" ? 0.45 : 0.15;
      if (Math.random() < spawnChance) {
        const isErupting = v.state === "ERUPTING";
        ventSteam.push({
          x: v.x + (Math.random() - 0.5) * v.radius * (isErupting ? 1.4 : 0.7),
          y: v.y - 4,
          vx: (Math.random() - 0.5) * (isErupting ? 46 : 18),
          vy: -(isErupting ? 75 + Math.random() * 55 : 22 + Math.random() * 20),
          radius: isErupting ? 9 + Math.random() * 12 : 5 + Math.random() * 7,
          life: 0,
          maxLife: isErupting ? 0.7 + Math.random() * 0.5 : 0.9 + Math.random() * 0.7,
        });
      }
    }

    for (let i = ventSteam.length - 1; i >= 0; i--) {
      const s = ventSteam[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.radius += 10 * dt;
      s.life += dt;
      if (s.life >= s.maxLife) {
        ventSteam.splice(i, 1);
      }
    }
  }
}

function drawRoundedRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function drawGeothermalBackground() {
  // Deep volcanic sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, GAME_HEIGHT);
  skyGrad.addColorStop(0, "#0b1320");
  skyGrad.addColorStop(0.55, "#152232");
  skyGrad.addColorStop(1, "#2a1810");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  // Subtle magma glow at the horizon
  const glowGrad = ctx.createRadialGradient(
    GAME_WIDTH / 2,
    GAME_HEIGHT - 20,
    40,
    GAME_WIDTH / 2,
    GAME_HEIGHT - 20,
    420
  );
  glowGrad.addColorStop(0, "rgba(255, 107, 43, 0.35)");
  glowGrad.addColorStop(0.6, "rgba(255, 80, 20, 0.12)");
  glowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  // Animated geyser plumes
  for (const g of geysers) {
    const pulse = (Math.sin(animTime * g.speed + g.phase) + 1) * 0.5;
    const height = g.baseHeight * (0.45 + 0.55 * pulse);
    const plumeGrad = ctx.createLinearGradient(g.x, GAME_HEIGHT - 50, g.x, GAME_HEIGHT - 50 - height);
    plumeGrad.addColorStop(0, "rgba(120, 220, 255, 0.38)");
    plumeGrad.addColorStop(0.6, "rgba(200, 240, 255, 0.18)");
    plumeGrad.addColorStop(1, "rgba(255, 255, 255, 0)");

    ctx.fillStyle = plumeGrad;
    ctx.beginPath();
    ctx.moveTo(g.x - 10, GAME_HEIGHT - 50);
    ctx.quadraticCurveTo(g.x - 28 - pulse * 12, GAME_HEIGHT - 50 - height * 0.6, g.x, GAME_HEIGHT - 50 - height);
    ctx.quadraticCurveTo(g.x + 28 + pulse * 12, GAME_HEIGHT - 50 - height * 0.6, g.x + 10, GAME_HEIGHT - 50);
    ctx.closePath();
    ctx.fill();
  }

  // Volcanic rock silhouettes
  ctx.fillStyle = "#11161f";
  ctx.beginPath();
  ctx.moveTo(0, GAME_HEIGHT);
  ctx.lineTo(0, GAME_HEIGHT - 95);
  ctx.lineTo(95, GAME_HEIGHT - 65);
  ctx.lineTo(130, GAME_HEIGHT - 52);
  ctx.lineTo(175, GAME_HEIGHT - 78);
  ctx.lineTo(310, GAME_HEIGHT - 55);
  ctx.lineTo(490, GAME_HEIGHT - 62);
  ctx.lineTo(630, GAME_HEIGHT - 82);
  ctx.lineTo(670, GAME_HEIGHT - 52);
  ctx.lineTo(725, GAME_HEIGHT - 72);
  ctx.lineTo(GAME_WIDTH, GAME_HEIGHT - 90);
  ctx.lineTo(GAME_WIDTH, GAME_HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Glowing hot-spring / magma rim at the bottom
  const poolGrad = ctx.createLinearGradient(0, GAME_HEIGHT - 36, 0, GAME_HEIGHT);
  poolGrad.addColorStop(0, "rgba(255, 115, 45, 0.45)");
  poolGrad.addColorStop(1, "rgba(255, 65, 20, 0.85)");
  ctx.fillStyle = poolGrad;
  ctx.fillRect(0, GAME_HEIGHT - 22, GAME_WIDTH, 22);

  // Steam & ember particles
  for (const p of particles) {
    ctx.save();
    ctx.globalAlpha = p.alpha * (1 - p.life / p.maxLife);
    ctx.fillStyle = p.isEmber ? "#ff9b42" : "#cdeeff";
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
    // Survey Beacons (multiple territory objectives)
  for (const b of activeBeacons) {
    const pos = cellToWorld(b.col, b.row);
    const pulse = 0.5 + 0.5 * Math.sin(animTime * 5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 10 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = b.captured ? "#3fb950" : "#ffd1a8";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = b.captured ? "#3fb950" : "#ff9b42";
    ctx.fill();
    ctx.restore();
  }

  // Burst particles (loop completion & dash sparks)
  for (const bp of burstParticles) {
    const alpha = 1 - bp.life / bp.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Dash afterimage trail
  for (const t of dashTrail) {
    const alpha = (1 - t.life / t.maxLife) * 0.5;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.fillStyle = `rgba(121, 192, 255, ${alpha})`;
    drawRoundedRect(-11, -9, 22, 18, 5);
    ctx.fill();
    ctx.restore();
  }

  // Player-controlled Planimeter Rig & Boundary Wheel
  ctx.save();
  const bumpOffset = player.bumpTimer > 0 ? Math.sin((player.bumpTimer / 0.16) * Math.PI) : 0;
  const rigX = player.x + player.bumpDx * bumpOffset;
  const rigY = player.y + player.bumpDy * bumpOffset + (player.isMoving ? Math.sin(animTime * 28) * 1.2 : 0);

  ctx.translate(rigX, rigY);
  ctx.rotate(player.angle);

  // Articulated tracer arm
  ctx.strokeStyle = "#8b949e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.stroke();

  // Rig chassis
  ctx.fillStyle = "#1f6feb";
  ctx.strokeStyle = "#79c0ff";
  ctx.lineWidth = 2;
  drawRoundedRect(-11, -9, 22, 18, 5);
  ctx.fill();
  ctx.stroke();

  // Boundary wheel (rotates with movement)
  ctx.save();
  ctx.translate(0, 0);
  ctx.rotate(player.wheelRotation);
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#d29922";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff2b2";
  ctx.stroke();

  // Wheel spokes
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.strokeStyle = "#0b1320";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Direction indicator tip
  ctx.beginPath();
  ctx.arc(12, 0, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#3fb950";
  ctx.fill();

  ctx.restore();

  ctx.restore();
  }
}

function drawButton(btn, isSelected = false) {
  const isHovered = mouse.hoveredButton && mouse.hoveredButton.id === btn.id;

  ctx.save();
  drawRoundedRect(btn.x, btn.y, btn.w, btn.h, 10);

  if (isHovered) {
    ctx.fillStyle = "#ff7b39";
    ctx.shadowColor = "rgba(255, 123, 57, 0.55)";
    ctx.shadowBlur = 16;
  } else if (isSelected) {
    ctx.fillStyle = "#1f6feb";
  } else {
    ctx.fillStyle = "rgba(22, 32, 46, 0.88)";
  }
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = isHovered ? "#ffd1a8" : isSelected ? "#58a6ff" : "#3a506b";
  ctx.stroke();

  ctx.fillStyle = isHovered ? "#0b1320" : "#f0f6fc";
  ctx.font = "bold 19px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2);
  // Survey Beacons (multiple territory objectives)
  for (const b of activeBeacons) {
    const pos = cellToWorld(b.col, b.row);
    const pulse = 0.5 + 0.5 * Math.sin(animTime * 5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 10 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = b.captured ? "#3fb950" : "#ffd1a8";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = b.captured ? "#3fb950" : "#ff9b42";
    ctx.fill();
    ctx.restore();
  }

  // Burst particles (loop completion & dash sparks)
  for (const bp of burstParticles) {
    const alpha = 1 - bp.life / bp.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Dash afterimage trail
  for (const t of dashTrail) {
    const alpha = (1 - t.life / t.maxLife) * 0.5;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.fillStyle = `rgba(121, 192, 255, ${alpha})`;
    drawRoundedRect(-11, -9, 22, 18, 5);
    ctx.fill();
    ctx.restore();
  }

  // Player-controlled Planimeter Rig & Boundary Wheel
  ctx.save();
  const bumpOffset = player.bumpTimer > 0 ? Math.sin((player.bumpTimer / 0.16) * Math.PI) : 0;
  const rigX = player.x + player.bumpDx * bumpOffset;
  const rigY = player.y + player.bumpDy * bumpOffset + (player.isMoving ? Math.sin(animTime * 28) * 1.2 : 0);

  ctx.translate(rigX, rigY);
  ctx.rotate(player.angle);

  // Articulated tracer arm
  ctx.strokeStyle = "#8b949e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.stroke();

  // Rig chassis
  ctx.fillStyle = "#1f6feb";
  ctx.strokeStyle = "#79c0ff";
  ctx.lineWidth = 2;
  drawRoundedRect(-11, -9, 22, 18, 5);
  ctx.fill();
  ctx.stroke();

  // Boundary wheel (rotates with movement)
  ctx.save();
  ctx.translate(0, 0);
  ctx.rotate(player.wheelRotation);
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#d29922";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff2b2";
  ctx.stroke();

  // Wheel spokes
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.strokeStyle = "#0b1320";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Direction indicator tip
  ctx.beginPath();
  ctx.arc(12, 0, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#3fb950";
  ctx.fill();

  ctx.restore();

  ctx.restore();
}

function renderMenu() {
  // Title with geothermal glow
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.shadowColor = "rgba(255, 120, 50, 0.65)";
  ctx.shadowBlur = 22;
  ctx.fillStyle = "#ff9b42";
  ctx.font = "bold 48px system-ui, sans-serif";
  ctx.fillText("GEYSER PLANIMETER", GAME_WIDTH / 2, 135);

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#9ecbff";
  ctx.font = "16px system-ui, sans-serif";
  ctx.fillText("Measure the thermal basins. Master the eruptions.", GAME_WIDTH / 2, 185);
  // Survey Beacons (multiple territory objectives)
  for (const b of activeBeacons) {
    const pos = cellToWorld(b.col, b.row);
    const pulse = 0.5 + 0.5 * Math.sin(animTime * 5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 10 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = b.captured ? "#3fb950" : "#ffd1a8";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = b.captured ? "#3fb950" : "#ff9b42";
    ctx.fill();
    ctx.restore();
  }

  // Burst particles (loop completion & dash sparks)
  for (const bp of burstParticles) {
    const alpha = 1 - bp.life / bp.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Dash afterimage trail
  for (const t of dashTrail) {
    const alpha = (1 - t.life / t.maxLife) * 0.5;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.fillStyle = `rgba(121, 192, 255, ${alpha})`;
    drawRoundedRect(-11, -9, 22, 18, 5);
    ctx.fill();
    ctx.restore();
  }

  // Player-controlled Planimeter Rig & Boundary Wheel
  ctx.save();
  const bumpOffset = player.bumpTimer > 0 ? Math.sin((player.bumpTimer / 0.16) * Math.PI) : 0;
  const rigX = player.x + player.bumpDx * bumpOffset;
  const rigY = player.y + player.bumpDy * bumpOffset + (player.isMoving ? Math.sin(animTime * 28) * 1.2 : 0);

  ctx.translate(rigX, rigY);
  ctx.rotate(player.angle);

  // Articulated tracer arm
  ctx.strokeStyle = "#8b949e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.stroke();

  // Rig chassis
  ctx.fillStyle = "#1f6feb";
  ctx.strokeStyle = "#79c0ff";
  ctx.lineWidth = 2;
  drawRoundedRect(-11, -9, 22, 18, 5);
  ctx.fill();
  ctx.stroke();

  // Boundary wheel (rotates with movement)
  ctx.save();
  ctx.translate(0, 0);
  ctx.rotate(player.wheelRotation);
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#d29922";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff2b2";
  ctx.stroke();

  // Wheel spokes
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.strokeStyle = "#0b1320";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Direction indicator tip
  ctx.beginPath();
  ctx.arc(12, 0, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#3fb950";
  ctx.fill();

  ctx.restore();

  ctx.restore();

  for (const btn of menuButtons) {
    drawButton(btn);
  }
}

function renderInstructions() {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#ff9b42";
  ctx.font = "bold 36px system-ui, sans-serif";
  ctx.fillText("INSTRUCTIONS", GAME_WIDTH / 2, 110);

  // Panel
  drawRoundedRect(GAME_WIDTH / 2 - 280, 160, 560, 290, 12);
  ctx.fillStyle = "rgba(17, 25, 36, 0.85)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#3a506b";
  ctx.stroke();

  ctx.fillStyle = "#e6edf3";
  ctx.font = "18px system-ui, sans-serif";
  const lines = [
    "• Trace and measure geothermal basins with your planimeter.",
    "• Watch out for rising steam pressure and geyser eruptions.",
    "• Press P or ESC during gameplay to pause.",
    "• Press R or ENTER on Game Over to try again.",
  ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, GAME_WIDTH / 2, 220 + idx * 52);
  });
  // Survey Beacons (multiple territory objectives)
  for (const b of activeBeacons) {
    const pos = cellToWorld(b.col, b.row);
    const pulse = 0.5 + 0.5 * Math.sin(animTime * 5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 10 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = b.captured ? "#3fb950" : "#ffd1a8";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = b.captured ? "#3fb950" : "#ff9b42";
    ctx.fill();
    ctx.restore();
  }

  // Burst particles (loop completion & dash sparks)
  for (const bp of burstParticles) {
    const alpha = 1 - bp.life / bp.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Dash afterimage trail
  for (const t of dashTrail) {
    const alpha = (1 - t.life / t.maxLife) * 0.5;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.fillStyle = `rgba(121, 192, 255, ${alpha})`;
    drawRoundedRect(-11, -9, 22, 18, 5);
    ctx.fill();
    ctx.restore();
  }

  // Player-controlled Planimeter Rig & Boundary Wheel
  ctx.save();
  const bumpOffset = player.bumpTimer > 0 ? Math.sin((player.bumpTimer / 0.16) * Math.PI) : 0;
  const rigX = player.x + player.bumpDx * bumpOffset;
  const rigY = player.y + player.bumpDy * bumpOffset + (player.isMoving ? Math.sin(animTime * 28) * 1.2 : 0);

  ctx.translate(rigX, rigY);
  ctx.rotate(player.angle);

  // Articulated tracer arm
  ctx.strokeStyle = "#8b949e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.stroke();

  // Rig chassis
  ctx.fillStyle = "#1f6feb";
  ctx.strokeStyle = "#79c0ff";
  ctx.lineWidth = 2;
  drawRoundedRect(-11, -9, 22, 18, 5);
  ctx.fill();
  ctx.stroke();

  // Boundary wheel (rotates with movement)
  ctx.save();
  ctx.translate(0, 0);
  ctx.rotate(player.wheelRotation);
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#d29922";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff2b2";
  ctx.stroke();

  // Wheel spokes
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.strokeStyle = "#0b1320";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Direction indicator tip
  ctx.beginPath();
  ctx.arc(12, 0, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#3fb950";
  ctx.fill();

  ctx.restore();

  ctx.restore();

  drawButton(backButton);
}

function renderLevelSelect() {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#ff9b42";
  ctx.font = "bold 36px system-ui, sans-serif";
  ctx.fillText("LEVEL SELECTION", GAME_WIDTH / 2, 120);

  ctx.fillStyle = "#9ecbff";
  ctx.font = "16px system-ui, sans-serif";
  ctx.fillText("Choose a geothermal zone to begin", GAME_WIDTH / 2, 165);
  // Survey Beacons (multiple territory objectives)
  for (const b of activeBeacons) {
    const pos = cellToWorld(b.col, b.row);
    const pulse = 0.5 + 0.5 * Math.sin(animTime * 5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 10 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = b.captured ? "#3fb950" : "#ffd1a8";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = b.captured ? "#3fb950" : "#ff9b42";
    ctx.fill();
    ctx.restore();
  }

  // Burst particles (loop completion & dash sparks)
  for (const bp of burstParticles) {
    const alpha = 1 - bp.life / bp.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Dash afterimage trail
  for (const t of dashTrail) {
    const alpha = (1 - t.life / t.maxLife) * 0.5;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.fillStyle = `rgba(121, 192, 255, ${alpha})`;
    drawRoundedRect(-11, -9, 22, 18, 5);
    ctx.fill();
    ctx.restore();
  }

  // Player-controlled Planimeter Rig & Boundary Wheel
  ctx.save();
  const bumpOffset = player.bumpTimer > 0 ? Math.sin((player.bumpTimer / 0.16) * Math.PI) : 0;
  const rigX = player.x + player.bumpDx * bumpOffset;
  const rigY = player.y + player.bumpDy * bumpOffset + (player.isMoving ? Math.sin(animTime * 28) * 1.2 : 0);

  ctx.translate(rigX, rigY);
  ctx.rotate(player.angle);

  // Articulated tracer arm
  ctx.strokeStyle = "#8b949e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.stroke();

  // Rig chassis
  ctx.fillStyle = "#1f6feb";
  ctx.strokeStyle = "#79c0ff";
  ctx.lineWidth = 2;
  drawRoundedRect(-11, -9, 22, 18, 5);
  ctx.fill();
  ctx.stroke();

  // Boundary wheel (rotates with movement)
  ctx.save();
  ctx.translate(0, 0);
  ctx.rotate(player.wheelRotation);
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#d29922";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff2b2";
  ctx.stroke();

  // Wheel spokes
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.strokeStyle = "#0b1320";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Direction indicator tip
  ctx.beginPath();
  ctx.arc(12, 0, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#3fb950";
  ctx.fill();

  ctx.restore();

  ctx.restore();

  for (const btn of levelButtons) {
    const isLocked = btn.level > unlockedLevel;
    if (isLocked) {
      ctx.save();
      drawRoundedRect(btn.x, btn.y, btn.w, btn.h, 10);
      ctx.fillStyle = "rgba(22, 32, 46, 0.45)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#30363d";
      ctx.stroke();
      ctx.fillStyle = "#6e7681";
      ctx.font = "bold 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 - 12);
      ctx.font = "13px system-ui, sans-serif";
      ctx.fillText("LOCKED", btn.x + btn.w / 2, btn.y + btn.h / 2 + 14);
      ctx.restore();
    } else {
      drawButton(btn, selectedLevel === btn.level);
    }
  }
  drawButton(backButton);
}

function renderBasinEnvironment() {
  // Surrounding volcanic ridge frame
  ctx.fillStyle = "#18202c";
  ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  // Subtle ambient thermal glow around the basin
  const basinGlow = ctx.createRadialGradient(
    GAME_WIDTH / 2,
    BASIN.y + BASIN.h / 2,
    80,
    GAME_WIDTH / 2,
    BASIN.y + BASIN.h / 2,
    460
  );
  basinGlow.addColorStop(0, "rgba(255, 110, 45, 0.14)");
  basinGlow.addColorStop(1, "rgba(11, 19, 32, 0.6)");
  ctx.fillStyle = basinGlow;
  ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  // Basin ground
  ctx.save();
  drawRoundedRect(BASIN.x, BASIN.y, BASIN.w, BASIN.h, 14);
  const groundGrad = ctx.createLinearGradient(BASIN.x, BASIN.y, BASIN.x, BASIN.y + BASIN.h);
  groundGrad.addColorStop(0, "#1c2736");
  groundGrad.addColorStop(1, "#232a35");
  ctx.fillStyle = groundGrad;
  ctx.fill();

  ctx.lineWidth = 3;
  ctx.strokeStyle = "#3a4b61";
  ctx.stroke();
  ctx.clip();

  // Planimeter measurement grid & individual cells
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const cell = gridCells[row]?.[col];
      if (!cell) continue;

      if (cell.isRock) {
        ctx.fillStyle = "#2d333b";
        ctx.fillRect(cell.x + 2, cell.y + 2, cell.size - 4, cell.size - 4);
        ctx.strokeStyle = "#484f58";
        ctx.lineWidth = 2;
        ctx.strokeRect(cell.x + 3, cell.y + 3, cell.size - 6, cell.size - 6);
      } else if (cell.claimed) {
        ctx.fillStyle = "rgba(63, 185, 80, 0.16)";
        ctx.fillRect(cell.x, cell.y, cell.size, cell.size);
      } else if (cell.inTrace) {
        ctx.fillStyle = "rgba(255, 155, 66, 0.24)";
        ctx.fillRect(cell.x, cell.y, cell.size, cell.size);
      }

      if (hoveredCell && hoveredCell.col === col && hoveredCell.row === row) {
        ctx.fillStyle = cell.isVent ? "rgba(248, 81, 73, 0.25)" : "rgba(88, 166, 255, 0.22)";
        ctx.fillRect(cell.x, cell.y, cell.size, cell.size);
        ctx.strokeStyle = cell.isVent ? "#f85149" : "#58a6ff";
        ctx.lineWidth = 2;
        ctx.strokeRect(cell.x + 1, cell.y + 1, cell.size - 2, cell.size - 2);
      }
    }
  }

  ctx.strokeStyle = "rgba(130, 185, 255, 0.11)";
  ctx.lineWidth = 1;
  for (let gx = BASIN.x + BASIN.gridSize; gx < BASIN.x + BASIN.w; gx += BASIN.gridSize) {
    ctx.beginPath();
    ctx.moveTo(gx, BASIN.y);
    ctx.lineTo(gx, BASIN.y + BASIN.h);
    ctx.stroke();
  }
  for (let gy = BASIN.y + BASIN.gridSize; gy < BASIN.y + BASIN.h; gy += BASIN.gridSize) {
    ctx.beginPath();
    ctx.moveTo(BASIN.x, gy);
    ctx.lineTo(BASIN.x + BASIN.w, gy);
    ctx.stroke();
  }

  // Active traced path line
  if (tracePath.length > 0) {
    ctx.save();
    ctx.strokeStyle = "#ff9b42";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(255, 155, 66, 0.75)";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    tracePath.forEach((step, idx) => {
      const pos = cellToWorld(step.col, step.row);
      if (idx === 0) ctx.moveTo(pos.x, pos.y);
      else ctx.lineTo(pos.x, pos.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // Territory boundaries around claimed cells
  ctx.strokeStyle = "#3fb950";
  ctx.lineWidth = 2.5;
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const cell = gridCells[row]?.[col];
      if (!cell || !cell.claimed) continue;

      const topUnclaimed = row === 0 || !gridCells[row - 1][col].claimed;
      const bottomUnclaimed = row === GRID_ROWS - 1 || !gridCells[row + 1][col].claimed;
      const leftUnclaimed = col === 0 || !gridCells[row][col - 1].claimed;
      const rightUnclaimed = col === GRID_COLS - 1 || !gridCells[row][col + 1].claimed;

      ctx.beginPath();
      if (topUnclaimed) {
        ctx.moveTo(cell.x, cell.y);
        ctx.lineTo(cell.x + cell.size, cell.y);
      }
      if (bottomUnclaimed) {
        ctx.moveTo(cell.x, cell.y + cell.size);
        ctx.lineTo(cell.x + cell.size, cell.y + cell.size);
      }
      if (leftUnclaimed) {
        ctx.moveTo(cell.x, cell.y);
        ctx.lineTo(cell.x, cell.y + cell.size);
      }
      if (rightUnclaimed) {
        ctx.moveTo(cell.x + cell.size, cell.y);
        ctx.lineTo(cell.x + cell.size, cell.y + cell.size);
      }
      ctx.stroke();
    }
  }

  // Geyser vents (INACTIVE, WARNING, ERUPTING)
  for (const v of activeVents) {
    const pressure = (Math.sin(animTime * v.speed + v.phase) + 1) * 0.5;

    // Temporary steam obstacle zone during eruption
    if (v.state === "ERUPTING") {
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.radius + 36, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(210, 240, 255, 0.16)";
      ctx.fill();
      ctx.strokeStyle = "rgba(121, 192, 255, 0.55)";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (v.state === "WARNING") {
      // Visual warning before eruption
      const warnPulse = 0.5 + 0.5 * Math.sin(animTime * 14);
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.radius + 14 + warnPulse * 12, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(248, 81, 73, ${0.45 + warnPulse * 0.5})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      // Inactive pressure ring
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.radius + 6 + pressure * 8, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 130, 60, ${0.15 + pressure * 0.2})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Crater rim
    ctx.beginPath();
    ctx.arc(v.x, v.y, v.radius, 0, Math.PI * 2);
    ctx.fillStyle = "#2d333b";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = v.state === "WARNING" ? "#f85149" : v.state === "ERUPTING" ? "#79c0ff" : "#6e7681";
    ctx.stroke();

    // Glowing thermal core
    const coreGrad = ctx.createRadialGradient(v.x, v.y, 2, v.x, v.y, v.radius * 0.72);
    coreGrad.addColorStop(0, v.state === "ERUPTING" ? "#e0f7ff" : "#fff2b2");
    coreGrad.addColorStop(0.45, v.state === "ERUPTING" ? "#58a6ff" : "#ff8c3a");
    coreGrad.addColorStop(1, v.state === "ERUPTING" ? "#1f6feb" : "#7a2308");
    ctx.beginPath();
    ctx.arc(v.x, v.y, v.radius * (v.state === "ERUPTING" ? 0.78 : 0.55 + pressure * 0.15), 0, Math.PI * 2);
    ctx.fillStyle = coreGrad;
    ctx.fill();
  }

  // Rising steam puffs
  for (const s of ventSteam) {
    const alpha = (1 - s.life / s.maxLife) * 0.35;
    ctx.fillStyle = `rgba(210, 240, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // Survey Beacons (multiple territory objectives)
  for (const b of activeBeacons) {
    const pos = cellToWorld(b.col, b.row);
    const pulse = 0.5 + 0.5 * Math.sin(animTime * 5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 10 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = b.captured ? "#3fb950" : "#ffd1a8";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = b.captured ? "#3fb950" : "#ff9b42";
    ctx.fill();
    ctx.restore();
  }

  // Burst particles (loop completion & dash sparks)
  for (const bp of burstParticles) {
    const alpha = 1 - bp.life / bp.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Dash afterimage trail
  for (const t of dashTrail) {
    const alpha = (1 - t.life / t.maxLife) * 0.5;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.fillStyle = `rgba(121, 192, 255, ${alpha})`;
    drawRoundedRect(-11, -9, 22, 18, 5);
    ctx.fill();
    ctx.restore();
  }

  // Player-controlled Planimeter Rig & Boundary Wheel
  ctx.save();
  const bumpOffset = player.bumpTimer > 0 ? Math.sin((player.bumpTimer / 0.16) * Math.PI) : 0;
  const rigX = player.x + player.bumpDx * bumpOffset;
  const rigY = player.y + player.bumpDy * bumpOffset + (player.isMoving ? Math.sin(animTime * 28) * 1.2 : 0);

  ctx.translate(rigX, rigY);
  ctx.rotate(player.angle);

  // Articulated tracer arm
  ctx.strokeStyle = "#8b949e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.stroke();

  // Rig chassis
  ctx.fillStyle = "#1f6feb";
  ctx.strokeStyle = "#79c0ff";
  ctx.lineWidth = 2;
  drawRoundedRect(-11, -9, 22, 18, 5);
  ctx.fill();
  ctx.stroke();

  // Boundary wheel (rotates with movement)
  ctx.save();
  ctx.translate(0, 0);
  ctx.rotate(player.wheelRotation);
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#d29922";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff2b2";
  ctx.stroke();

  // Wheel spokes
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.strokeStyle = "#0b1320";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Direction indicator tip
  ctx.beginPath();
  ctx.arc(12, 0, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#3fb950";
  ctx.fill();

  ctx.restore();

  ctx.restore();

  // Level 1 guided tutorial prompt
  if (selectedLevel === 1 && currentState === GameState.PLAYING) {
    let tutorialText = "";
    if (claimedCellsCount === 1 && tracePath.length === 0) {
      tutorialText = "Tutorial: Use Arrow Keys or WASD to move the planimeter rig.";
    } else if (tracePath.length > 0) {
      tutorialText = "Tutorial: Return to green territory to close the loop and enclose area!";
    } else {
      tutorialText = "Tutorial: Press SPACE / SHIFT to Dash! Enclose 45% of the basin.";
    }

    ctx.save();
    ctx.fillStyle = "rgba(13, 17, 23, 0.82)";
    drawRoundedRect(GAME_WIDTH / 2 - 270, BASIN.y + BASIN.h - 38, 540, 28, 6);
    ctx.fill();
    ctx.strokeStyle = "#3a506b";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#9ecbff";
    ctx.font = "14px system-ui, sans-serif";
    ctx.fillText(tutorialText, GAME_WIDTH / 2, BASIN.y + BASIN.h - 24);
    ctx.restore();
  }

  // Top HUD bar
  ctx.fillStyle = "rgba(13, 17, 23, 0.85)";
  ctx.fillRect(0, 0, GAME_WIDTH, 68);
  ctx.strokeStyle = "#30363d";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 68);
  ctx.lineTo(GAME_WIDTH, 68);
  ctx.stroke();

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ff9b42";
  ctx.font = "bold 18px system-ui, sans-serif";
  ctx.fillText(`Lv.${selectedLevel}: ${LEVEL_NAMES[selectedLevel] || "Basin"}`, 24, 24);

  const areaPct = getClaimedAreaPercent();
  const targetPct = LEVEL_TARGETS[selectedLevel] || 50;
  const timeLimit = LEVEL_TIME_LIMITS[selectedLevel] || 90;
  const timeLeft = Math.max(0, timeLimit - elapsedTime);

  const capturedCount = activeBeacons.filter((b) => b.captured).length;
  ctx.fillStyle = areaPct >= targetPct ? "#3fb950" : "#79c0ff";
  ctx.font = "bold 15px system-ui, sans-serif";
  ctx.fillText(
    `Area: ${areaPct.toFixed(1)}% / ${targetPct}%  |  Beacons: ${capturedCount}/${activeBeacons.length}`,
    24,
    48
  );

  // Progress bar
  const barX = 330;
  const barY = 26;
  const barW = 180;
  const barH = 14;
  ctx.fillStyle = "#21262d";
  ctx.fillRect(barX, barY, barW, barH);
  const fillRatio = Math.min(1, areaPct / targetPct);
  ctx.fillStyle = areaPct >= targetPct ? "#3fb950" : "#1f6feb";
  ctx.fillRect(barX, barY, barW * fillRatio, barH);
  ctx.strokeStyle = "#30363d";
  ctx.strokeRect(barX, barY, barW, barH);

  // Geyser pressure status indicator
  const hasErupting = activeVents.some((v) => v.state === "ERUPTING");
  const hasWarning = activeVents.some((v) => v.state === "WARNING");
  const pressureLabel = hasErupting ? "ERUPTING!" : hasWarning ? "WARNING" : "CALM";
  const pressureColor = hasErupting ? "#79c0ff" : hasWarning ? "#f85149" : "#3fb950";

  ctx.textAlign = "center";
  ctx.fillStyle = pressureColor;
  ctx.font = "bold 13px system-ui, sans-serif";
  ctx.fillText(`GEYSER PRESSURE: ${pressureLabel}`, 420, 52);

  ctx.textAlign = "right";
  ctx.fillStyle = timeLeft <= 15 ? "#f85149" : "#e6edf3";
  ctx.font = "16px system-ui, sans-serif";
  ctx.fillText(`Time Left: ${timeLeft.toFixed(1)}s  |  P: Pause`, GAME_WIDTH - 24, 34);

  // Transient feedback banner
  if (feedbackBanner.timer > 0) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = feedbackBanner.color;
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.fillText(feedbackBanner.text, GAME_WIDTH / 2, 84);
    ctx.restore();
  }

  // Bottom HUD: Two independent battery gauges + Dash status
  drawBatteryGauge("DRIVE", batteries.drive, 60, GAME_HEIGHT - 42, 220, 20, "#58a6ff");
  drawBatteryGauge("TRACER", batteries.tracer, GAME_WIDTH - 280, GAME_HEIGHT - 42, 220, 20, "#ff9b42");

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 13px system-ui, sans-serif";
  if (player.dashCooldownTimer > 0) {
    ctx.fillStyle = "#d29922";
    ctx.fillText(`DASH: ${player.dashCooldownTimer.toFixed(1)}s`, GAME_WIDTH / 2, GAME_HEIGHT - 32);
  } else {
    ctx.fillStyle = "#3fb950";
    ctx.fillText("DASH READY (SPACE / SHIFT)", GAME_WIDTH / 2, GAME_HEIGHT - 32);
  }
  ctx.restore();
}

function drawBatteryGauge(label, value, x, y, w, h, normalColor) {
  const isLow = value < batteries.lowThreshold;
  const pulse = isLow ? 0.55 + 0.45 * Math.sin(animTime * 8) : 1;

  ctx.save();
  ctx.fillStyle = "#0d1117";
  drawRoundedRect(x, y, w, h, 5);
  ctx.fill();

  ctx.fillStyle = isLow ? `rgba(248, 81, 73, ${pulse})` : normalColor;
  const fillW = Math.max(0, ((w - 4) * value) / 100);
  if (fillW > 0) {
    drawRoundedRect(x + 2, y + 2, fillW, h - 4, 3);
    ctx.fill();
  }

  ctx.strokeStyle = isLow ? "#f85149" : "#30363d";
  ctx.lineWidth = 1.5;
  drawRoundedRect(x, y, w, h, 5);
  ctx.stroke();

  ctx.fillStyle = "#f0f6fc";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(`${label}: ${Math.round(value)}%`, x + 8, y + h / 2);

  if (isLow) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffd1a8";
    ctx.fillText("LOW!", x + w - 8, y + h / 2);
  }
  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  if (currentState === GameState.MENU) {
    drawGeothermalBackground();
    renderMenu();
    return;
  }
  if (currentState === GameState.INSTRUCTIONS) {
    drawGeothermalBackground();
    renderInstructions();
    return;
  }
  if (currentState === GameState.LEVEL_SELECT) {
    drawGeothermalBackground();
    renderLevelSelect();
    return;
  }

  renderBasinEnvironment();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (currentState === GameState.PAUSED) {
    ctx.fillStyle = "rgba(11, 19, 32, 0.72)";
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    ctx.fillStyle = "#d29922";
    ctx.font = "bold 36px system-ui, sans-serif";
    ctx.fillText("PAUSED", GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20);

    ctx.fillStyle = "#e6edf3";
    ctx.font = "18px system-ui, sans-serif";
    ctx.fillText("Press P or ESC to Resume", GAME_WIDTH / 2, GAME_HEIGHT / 2 + 24);
  } else if (currentState === GameState.LEVEL_COMPLETE) {
    ctx.fillStyle = "rgba(11, 19, 32, 0.82)";
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    const areaPct = getClaimedAreaPercent();
    const targetPct = LEVEL_TARGETS[selectedLevel] || 50;
    const accuracy = Math.min(100, (areaPct / targetPct) * 100);

    ctx.fillStyle = "#3fb950";
    ctx.font = "bold 40px system-ui, sans-serif";
    ctx.fillText(`LEVEL ${selectedLevel} COMPLETED!`, GAME_WIDTH / 2, GAME_HEIGHT / 2 - 60);

    ctx.fillStyle = "#e6edf3";
    ctx.font = "20px system-ui, sans-serif";
    ctx.fillText(
      `Enclosed Area: ${areaPct.toFixed(1)}% / Target: ${targetPct}%`,
      GAME_WIDTH / 2,
      GAME_HEIGHT / 2 - 12
    );

    ctx.fillStyle = "#79c0ff";
    ctx.font = "18px system-ui, sans-serif";
    ctx.fillText(
      `Area Accuracy: ${accuracy.toFixed(1)}%  |  Time: ${elapsedTime.toFixed(1)}s`,
      GAME_WIDTH / 2,
      GAME_HEIGHT / 2 + 22
    );

    if (selectedLevel < 3) {
      ctx.fillStyle = "#ff9b42";
      ctx.font = "bold 17px system-ui, sans-serif";
      ctx.fillText(`Level ${selectedLevel + 1} Unlocked!`, GAME_WIDTH / 2, GAME_HEIGHT / 2 + 56);
    }

    ctx.fillStyle = "#9ecbff";
    ctx.font = "15px system-ui, sans-serif";
    ctx.fillText("Press ENTER / SPACE for Next Level  |  ESC: Menu", GAME_WIDTH / 2, GAME_HEIGHT / 2 + 150);

    drawButton(nextLevelButton);
    drawButton(menuButton);
  } else if (currentState === GameState.GAME_OVER) {
    ctx.fillStyle = "rgba(11, 19, 32, 0.78)";
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    const areaPct = getClaimedAreaPercent();
    const targetPct = LEVEL_TARGETS[selectedLevel] || 50;

    ctx.fillStyle = "#f85149";
    ctx.font = "bold 40px system-ui, sans-serif";
    ctx.fillText("TIME EXPIRED — GAME OVER", GAME_WIDTH / 2, GAME_HEIGHT / 2 - 40);

    ctx.fillStyle = "#e6edf3";
    ctx.font = "20px system-ui, sans-serif";
    ctx.fillText(
      `Enclosed Area: ${areaPct.toFixed(1)}% / Target: ${targetPct}%`,
      GAME_WIDTH / 2,
      GAME_HEIGHT / 2 + 6
    );

    ctx.fillStyle = "#9ecbff";
    ctx.font = "15px system-ui, sans-serif";
    ctx.fillText("Press ENTER, SPACE, or R to Retry", GAME_WIDTH / 2, GAME_HEIGHT / 2 + 150);

    drawButton(retryButton);
    drawButton(menuButton);
  }
}

function gameLoop(timestamp) {
  const dt = lastTimestamp ? Math.min((timestamp - lastTimestamp) / 1000, 0.1) : 0;
  lastTimestamp = timestamp;

  update(dt);
  render();

  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);
