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
  INSTRUCTIONS: "INSTRUCTIONS",
  LEVEL_SELECT: "LEVEL_SELECT",
});

let currentState = GameState.MENU;
let selectedLevel = 1;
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

function setState(nextState) {
  currentState = nextState;
  mouse.hoveredButton = null;
  canvas.style.cursor = "default";
}

function startGame() {
  elapsedTime = 0;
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
  if (currentState === GameState.LEVEL_SELECT) return [...levelButtons, backButton];
  return [];
}

canvas.addEventListener("mousemove", (event) => {
  const pos = getCanvasCoords(event);
  mouse.x = pos.x;
  mouse.y = pos.y;

  const buttons = getActiveButtons();
  mouse.hoveredButton = buttons.find((btn) => isPointInRect(pos.x, pos.y, btn)) || null;
  canvas.style.cursor = mouse.hoveredButton ? "pointer" : "default";
});

canvas.addEventListener("click", (event) => {
  const pos = getCanvasCoords(event);
  const clicked = getActiveButtons().find((btn) => isPointInRect(pos.x, pos.y, btn));
  if (!clicked) return;

  if (clicked.id === "play") {
    startGame();
  } else if (clicked.id === "instructions") {
    setState(GameState.INSTRUCTIONS);
  } else if (clicked.id === "levelSelect") {
    setState(GameState.LEVEL_SELECT);
  } else if (clicked.id === "back") {
    setState(GameState.MENU);
  } else if (clicked.level !== undefined) {
    selectedLevel = clicked.level;
    startGame();
  }
});

// Keyboard input handling for state transitions
window.addEventListener("keydown", (event) => {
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
  ctx.restore();

  for (const btn of levelButtons) {
    drawButton(btn, selectedLevel === btn.level);
  }
  drawButton(backButton);
}

function render() {
  ctx.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  drawGeothermalBackground();

  if (currentState === GameState.MENU) {
    renderMenu();
    return;
  }
  if (currentState === GameState.INSTRUCTIONS) {
    renderInstructions();
    return;
  }
  if (currentState === GameState.LEVEL_SELECT) {
    renderLevelSelect();
    return;
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (currentState === GameState.PLAYING) {
    ctx.fillStyle = "#3fb950";
    ctx.font = "bold 28px system-ui, sans-serif";
    ctx.fillText(`PLAYING — LEVEL ${selectedLevel}`, GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20);

    ctx.fillStyle = "#c9d1d9";
    ctx.font = "18px system-ui, sans-serif";
    ctx.fillText(
      `Time: ${elapsedTime.toFixed(1)}s  |  P / ESC: Pause  |  G: Game Over`,
      GAME_WIDTH / 2,
      GAME_HEIGHT / 2 + 24
    );
  } else if (currentState === GameState.PAUSED) {
    ctx.fillStyle = "#d29922";
    ctx.font = "bold 36px system-ui, sans-serif";
    ctx.fillText("PAUSED", GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20);

    ctx.fillStyle = "#e6edf3";
    ctx.font = "18px system-ui, sans-serif";
    ctx.fillText("Press P or ESC to Resume", GAME_WIDTH / 2, GAME_HEIGHT / 2 + 24);
  } else if (currentState === GameState.GAME_OVER) {
    ctx.fillStyle = "#f85149";
    ctx.font = "bold 40px system-ui, sans-serif";
    ctx.fillText("GAME OVER", GAME_WIDTH / 2, GAME_HEIGHT / 2 - 30);

    ctx.fillStyle = "#e6edf3";
    ctx.font = "18px system-ui, sans-serif";
    ctx.fillText(
      `Survived: ${elapsedTime.toFixed(1)}s  |  Press ENTER, SPACE, or R to Restart`,
      GAME_WIDTH / 2,
      GAME_HEIGHT / 2 + 20
    );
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
