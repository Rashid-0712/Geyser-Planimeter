(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  function formatTime(seconds) {
    const clamped = Math.max(0, seconds);
    const mins = Math.floor(clamped / 60);
    const secs = Math.floor(clamped % 60);
    const tenths = Math.floor((clamped % 1) * 10);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }

  /**
   * Core Game controller owning the main requestAnimationFrame loop,
   * state transitions, input wiring, ambient backdrop rendering, and HUD sync.
   */
  class Game {
    constructor() {
      this.config = GP.CONFIG;
      this.STATES = this.config.STATES;

      this.dom = this._cacheDom();
      this.canvasManager = new GP.CanvasManager(
        this.dom.canvas,
        this.dom.container,
        this.config.SCREEN
      );
      this.ctx = this.canvasManager.ctx;

      // Timing and diagnostics
      this.rafId = null;
      this.lastTimestamp = 0;
      this.lastDt = 0;
      this.ambientTime = 0;
      this.runTime = 0;

      this.fpsAccumulator = 0;
      this.fpsFrames = 0;
      this.currentFps = 0;

      this.debugVisible = this.config.DEBUG.DEFAULT_VISIBLE;

      // State machine
      this.stateManager = new GP.StateManager((next) => this._syncOverlays(next));
      this._registerStates();
      this._bindControls();
    }

    _cacheDom() {
      return {
        container: document.getElementById("game-container"),
        canvas: document.getElementById("game-canvas"),

        hudLayer: document.getElementById("hud-layer"),
        hudState: document.getElementById("hud-state"),
        hudTime: document.getElementById("hud-time"),

        debugOverlay: document.getElementById("debug-overlay"),
        dbgState: document.getElementById("dbg-state"),
        dbgFps: document.getElementById("dbg-fps"),
        dbgDt: document.getElementById("dbg-dt"),
        dbgRes: document.getElementById("dbg-res"),
        dbgDpr: document.getElementById("dbg-dpr"),

        overlayMenu: document.getElementById("overlay-menu"),
        overlayPaused: document.getElementById("overlay-paused"),
        overlayGameOver: document.getElementById("overlay-gameover"),
        gameoverTime: document.getElementById("gameover-time"),

        btnStart: document.getElementById("btn-start"),
        btnPause: document.getElementById("btn-pause"),
        btnEndPreview: document.getElementById("btn-end-preview"),
        btnResume: document.getElementById("btn-resume"),
        btnRestartPause: document.getElementById("btn-restart-pause"),
        btnMenuPause: document.getElementById("btn-menu-pause"),
        btnRestartOver: document.getElementById("btn-restart-over"),
        btnMenuOver: document.getElementById("btn-menu-over"),
      };
    }

    _registerStates() {
      const S = this.STATES;

      this.stateManager.register(S.BOOT, {
        onEnter: () => {
          this._updateDebugPanel();
        },
      });

      this.stateManager.register(S.MENU, {
        update: (dt) => {
          this.ambientTime += dt;
        },
        render: (ctx) => {
          this._renderBackdrop(ctx, false);
        },
      });

      this.stateManager.register(S.PLAYING, {
        onEnter: (prev) => {
          if (prev !== S.PAUSED) {
            this.runTime = 0;
          }
          this._updateHud();
        },
        update: (dt) => {
          this.ambientTime += dt;
          this.runTime += dt;
          this._updateHud();
        },
        render: (ctx) => {
          this._renderBackdrop(ctx, true);
          this._renderPlayingPlaceholder(ctx);
        },
      });

      this.stateManager.register(S.PAUSED, {
        update: () => {
          // Freeze simulation time while paused
        },
        render: (ctx) => {
          this._renderBackdrop(ctx, true);
          this._renderPlayingPlaceholder(ctx);
        },
      });

      this.stateManager.register(S.GAME_OVER, {
        onEnter: () => {
          this.dom.gameoverTime.textContent = formatTime(this.runTime);
        },
        update: (dt) => {
          this.ambientTime += dt * 0.35;
        },
        render: (ctx) => {
          this._renderBackdrop(ctx, false);
        },
      });
    }

    _bindControls() {
      const S = this.STATES;

      this.dom.btnStart.addEventListener("click", () => this.startGame());
      this.dom.btnPause.addEventListener("click", () => this.togglePause());
      this.dom.btnEndPreview.addEventListener("click", () => this.endGame());
      this.dom.btnResume.addEventListener("click", () => this.resumeGame());
      this.dom.btnRestartPause.addEventListener("click", () => this.restartGame());
      this.dom.btnMenuPause.addEventListener("click", () => this.returnToMenu());
      this.dom.btnRestartOver.addEventListener("click", () => this.restartGame());
      this.dom.btnMenuOver.addEventListener("click", () => this.returnToMenu());

      window.addEventListener("keydown", (event) => {
        if (event.repeat) {
          return;
        }

        const key = event.key.toLowerCase();

        if (key === "f3") {
          event.preventDefault();
          this.toggleDebug();
          return;
        }

        if (this.stateManager.is(S.MENU)) {
          if (key === "enter" || key === " ") {
            event.preventDefault();
            this.startGame();
          }
          return;
        }

        if (this.stateManager.is(S.PLAYING)) {
          if (key === "p" || key === "escape") {
            event.preventDefault();
            this.pauseGame();
          } else if (key === "g") {
            event.preventDefault();
            this.endGame();
          }
          return;
        }

        if (this.stateManager.is(S.PAUSED)) {
          if (key === "p" || key === "escape") {
            event.preventDefault();
            this.resumeGame();
          } else if (key === "r") {
            event.preventDefault();
            this.restartGame();
          } else if (key === "m") {
            event.preventDefault();
            this.returnToMenu();
          }
          return;
        }

        if (this.stateManager.is(S.GAME_OVER)) {
          if (key === "enter" || key === "r" || key === " ") {
            event.preventDefault();
            this.restartGame();
          } else if (key === "m") {
            event.preventDefault();
            this.returnToMenu();
          }
        }
      });

      // Reset frame delta after tab visibility changes
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
          this.lastTimestamp = performance.now();
        }
      });
    }

    init() {
      this.stateManager.transition(this.STATES.BOOT);
      this.stateManager.transition(this.STATES.MENU);
      this.startLoop();
    }

    startLoop() {
      if (this.rafId !== null) {
        return;
      }
      this.lastTimestamp = performance.now();
      const tick = (timestamp) => {
        this._frame(timestamp);
        this.rafId = window.requestAnimationFrame(tick);
      };
      this.rafId = window.requestAnimationFrame(tick);
    }

    stopLoop() {
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    _frame(timestamp) {
      const rawDt = (timestamp - this.lastTimestamp) / 1000;
      this.lastTimestamp = timestamp;

      const dt = Math.min(Math.max(rawDt, 0), this.config.LOOP.MAX_DT);
      this.lastDt = dt;

      // Update FPS counter over a smooth sampling window
      this.fpsAccumulator += rawDt > 0 ? rawDt : 0;
      this.fpsFrames += 1;
      if (this.fpsAccumulator >= this.config.LOOP.FPS_SAMPLE_WINDOW) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccumulator);
        this.fpsAccumulator = 0;
        this.fpsFrames = 0;
      }

      this.update(dt);
      this.render();

      if (this.debugVisible) {
        this._updateDebugPanel();
      }
    }

    update(dt) {
      this.stateManager.update(dt);
    }

    render() {
      this.canvasManager.beginFrame();
      this.stateManager.render(this.ctx);
    }

    _renderBackdrop(ctx, active) {
      const { WIDTH, HEIGHT } = this.config.SCREEN;
      const C = this.config.COLORS;

      // Deep geothermal slate gradient
      const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      bg.addColorStop(0, C.BACKGROUND_TOP);
      bg.addColorStop(1, C.BACKGROUND_BOTTOM);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Subtle topographic survey grid
      const minor = 40;
      const major = 160;

      ctx.beginPath();
      ctx.strokeStyle = C.GRID_MINOR;
      ctx.lineWidth = 1;
      for (let x = minor; x < WIDTH; x += minor) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, HEIGHT);
      }
      for (let y = minor; y < HEIGHT; y += minor) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(WIDTH, y + 0.5);
      }
      ctx.stroke();

      ctx.beginPath();
      ctx.strokeStyle = C.GRID_MAJOR;
      ctx.lineWidth = 1;
      for (let x = major; x < WIDTH; x += major) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, HEIGHT);
      }
      for (let y = major; y < HEIGHT; y += major) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(WIDTH, y + 0.5);
      }
      ctx.stroke();

      // Concentric contour pulses radiating from the stage center
      const cx = WIDTH * 0.5;
      const cy = HEIGHT * 0.5;
      const ringCount = 5;
      const speed = active ? 22 : 12;

      for (let i = 0; i < ringCount; i++) {
        const phase = ((this.ambientTime * speed + i * 76) % 380);
        const alpha = (1 - phase / 380) * (active ? 0.28 : 0.16);
        ctx.beginPath();
        ctx.arc(cx, cy, 48 + phase, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(77, 184, 176, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    _renderPlayingPlaceholder(ctx) {
      const { WIDTH, HEIGHT } = this.config.SCREEN;
      const C = this.config.COLORS;
      const cx = WIDTH * 0.5;
      const cy = HEIGHT * 0.5;

      // Center planimeter reticle confirming canvas coordinate origin & loop motion
      const sweepAngle = this.ambientTime * 0.8;
      const outerRadius = 92;

      ctx.save();
      ctx.translate(cx, cy);

      ctx.strokeStyle = C.RETICLE;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, outerRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Crosshairs
      ctx.beginPath();
      ctx.moveTo(-outerRadius - 18, 0);
      ctx.lineTo(-16, 0);
      ctx.moveTo(16, 0);
      ctx.lineTo(outerRadius + 18, 0);
      ctx.moveTo(0, -outerRadius - 18);
      ctx.lineTo(0, -16);
      ctx.moveTo(0, 16);
      ctx.lineTo(0, outerRadius + 18);
      ctx.stroke();

      // Rotating survey arm indicator
      const armX = Math.cos(sweepAngle) * outerRadius;
      const armY = Math.sin(sweepAngle) * outerRadius;
      ctx.strokeStyle = C.ACCENT_BRASS;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(armX, armY);
      ctx.stroke();

      ctx.fillStyle = C.ACCENT_BRASS;
      ctx.beginPath();
      ctx.arc(armX, armY, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = C.ACCENT_TEAL;
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Subtle phase label at bottom center
      ctx.fillStyle = C.TEXT_MUTED;
      ctx.font = '600 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = "center";
      ctx.fillText(
        `CANVAS ${WIDTH}×${HEIGHT} · LOOP ACTIVE · PHASE 1 READY`,
        cx,
        HEIGHT - 28
      );
    }

    _syncOverlays(stateName) {
      const S = this.STATES;

      this.dom.overlayMenu.classList.toggle("hidden", stateName !== S.MENU);
      this.dom.overlayPaused.classList.toggle("hidden", stateName !== S.PAUSED);
      this.dom.overlayGameOver.classList.toggle("hidden", stateName !== S.GAME_OVER);
      this.dom.hudLayer.classList.toggle(
        "hidden",
        stateName !== S.PLAYING && stateName !== S.PAUSED
      );

      this._updateHud();
      this._updateDebugPanel();
    }

    _updateHud() {
      this.dom.hudState.textContent = this.stateManager.currentName || "";
      this.dom.hudTime.textContent = formatTime(this.runTime);
    }

    _updateDebugPanel() {
      this.dom.dbgState.textContent = this.stateManager.currentName || "—";
      this.dom.dbgFps.textContent = String(this.currentFps);
      this.dom.dbgDt.textContent = `${(this.lastDt * 1000).toFixed(1)} ms`;
      this.dom.dbgRes.textContent = `${this.config.SCREEN.WIDTH} × ${this.config.SCREEN.HEIGHT}`;
      this.dom.dbgDpr.textContent = this.canvasManager.dpr.toFixed(2);
    }

    // Public state transition API
    startGame() {
      this.runTime = 0;
      this.stateManager.transition(this.STATES.PLAYING);
    }

    pauseGame() {
      if (this.stateManager.is(this.STATES.PLAYING)) {
        this.stateManager.transition(this.STATES.PAUSED);
      }
    }

    resumeGame() {
      if (this.stateManager.is(this.STATES.PAUSED)) {
        this.stateManager.transition(this.STATES.PLAYING);
      }
    }

    togglePause() {
      if (this.stateManager.is(this.STATES.PLAYING)) {
        this.pauseGame();
      } else if (this.stateManager.is(this.STATES.PAUSED)) {
        this.resumeGame();
      }
    }

    restartGame() {
      this.runTime = 0;
      if (this.stateManager.is(this.STATES.PLAYING)) {
        this._updateHud();
      } else {
        this.stateManager.transition(this.STATES.PLAYING);
      }
    }

    endGame() {
      this.stateManager.transition(this.STATES.GAME_OVER);
    }

    returnToMenu() {
      this.runTime = 0;
      this.stateManager.transition(this.STATES.MENU);
    }

    toggleDebug() {
      this.debugVisible = !this.debugVisible;
      this.dom.debugOverlay.classList.toggle("hidden", !this.debugVisible);
      this.dom.debugOverlay.setAttribute("aria-hidden", String(!this.debugVisible));
      if (this.debugVisible) {
        this._updateDebugPanel();
      }
    }
  }

  GP.Game = Game;
})(window);
