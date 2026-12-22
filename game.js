// Game screen & canvas configuration
const GAME_WIDTH = 800;
const GAME_HEIGHT = 600;

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

// Ensure logical dimensions match configuration
canvas.width = GAME_WIDTH;
canvas.height = GAME_HEIGHT;

// Basic game states
const GameState = Object.freeze({
  MENU: "MENU",
  PLAYING: "PLAYING",
  PAUSED: "PAUSED",
  GAME_OVER: "GAME_OVER",
});

let currentState = GameState.MENU;
let lastTimestamp = 0;
let elapsedTime = 0;

/**
 * Transitions the game to a new state.
 * @param {string} nextState
 */
function setState(nextState) {
  currentState = nextState;
  if (nextState === GameState.PLAYING && elapsedTime === 0) {
    elapsedTime = 0;
  }
}

/**
 * Resets the game session and starts playing.
 */
function startGame() {
  elapsedTime = 0;
  setState(GameState.PLAYING);
}

// Keyboard input handling for state transitions
window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();

  if (currentState === GameState.MENU) {
    if (key === "enter" || key === " ") {
      event.preventDefault();
      startGame();
    }
  } else if (currentState === GameState.PLAYING) {
    if (key === "p" || key === "escape") {
      setState(GameState.PAUSED);
    } else if (key === "g") {
      // Quick trigger to test GAME_OVER state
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

/**
 * Updates game logic based on delta time (in seconds).
 * @param {number} dt
 */
function update(dt) {
  if (currentState === GameState.PLAYING) {
    elapsedTime += dt;
  }
}

/**
 * Renders the current frame to the canvas.
 */
function render() {
  ctx.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  // Background
  ctx.fillStyle = "#161b22";
  ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (currentState === GameState.MENU) {
    ctx.fillStyle = "#58a6ff";
    ctx.font = "bold 42px system-ui, sans-serif";
    ctx.fillText("GEYSER PLANIMETER", GAME_WIDTH / 2, GAME_HEIGHT / 2 - 40);

    ctx.fillStyle = "#e6edf3";
    ctx.font = "20px system-ui, sans-serif";
    ctx.fillText("Press ENTER or SPACE to Start", GAME_WIDTH / 2, GAME_HEIGHT / 2 + 20);
  } else if (currentState === GameState.PLAYING) {
    ctx.fillStyle = "#3fb950";
    ctx.font = "bold 28px system-ui, sans-serif";
    ctx.fillText("PLAYING", GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20);

    ctx.fillStyle = "#8b949e";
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

/**
 * Main game loop driven by requestAnimationFrame.
 * @param {number} timestamp
 */
function gameLoop(timestamp) {
  const dt = lastTimestamp ? Math.min((timestamp - lastTimestamp) / 1000, 0.1) : 0;
  lastTimestamp = timestamp;

  update(dt);
  render();

  requestAnimationFrame(gameLoop);
}

// Start the main game loop
requestAnimationFrame(gameLoop);
