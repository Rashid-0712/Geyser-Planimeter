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

  function formatLevelLabel(level) {
    return `${level.code} · ${level.name}`;
  }

  /**
   * Core Game controller owning the main requestAnimationFrame loop,
   * state transitions, geothermal menu scene, audio feedback, level selection,
   * instructions modal, input wiring, and HUD sync.
   */
  class Game {
    constructor() {
      this.config = GP.CONFIG;
      this.STATES = this.config.STATES;
      this.levels = this.config.LEVELS;
      this.selectedLevel = this.levels[0];

      this.dom = this._cacheDom();
      this.canvasManager = new GP.CanvasManager(
        this.dom.canvas,
        this.dom.container,
        this.config.SCREEN
      );
      this.ctx = this.canvasManager.ctx;

      this.menuScene = new GP.MenuScene(this.config.SCREEN);
      this.sound = new GP.UISound();

      // Timing and diagnostics
      this.rafId = null;
      this.lastTimestamp = 0;
      this.lastDt = 0;
      this.ambientTime = 0;
      this.runTime = 0;
      this.feedbackTimer = null;

      this.fpsAccumulator = 0;
      this.fpsFrames = 0;
      this.currentFps = 0;

      this.debugVisible = this.config.DEBUG.DEFAULT_VISIBLE;

      // State machine
      this.stateManager = new GP.StateManager((next) => this._syncOverlays(next));
      this._registerStates();
      this._buildLevelCards();
      this._syncSelectedLevelUI();
      this._bindControls();
    }

    _cacheDom() {
      return {
        container: document.getElementById("game-container"),
        canvas: document.getElementById("game-canvas"),

        hudLayer: document.getElementById("hud-layer"),
        hudLevel: document.getElementById("hud-level"),
        hudState: document.getElementById("hud-state"),
        hudTime: document.getElementById("hud-time"),

        debugOverlay: document.getElementById("debug-overlay"),
        dbgState: document.getElementById("dbg-state"),
        dbgLevel: document.getElementById("dbg-level"),
        dbgFps: document.getElementById("dbg-fps"),
        dbgDt: document.getElementById("dbg-dt"),
        dbgRes: document.getElementById("dbg-res"),
        dbgDpr: document.getElementById("dbg-dpr"),

        overlayMenu: document.getElementById("overlay-menu"),
        overlayInstructions: document.getElementById("overlay-instructions"),
        overlayLevels: document.getElementById("overlay-levels"),
        overlayPaused: document.getElementById("overlay-paused"),
        overlayGameOver: document.getElementById("overlay-gameover"),

        menuSelectedPill: document.getElementById("menu-selected-pill"),
        levelsGrid: document.getElementById("levels-grid"),
        selectedLevelSummary: document.getElementById("selected-level-summary"),
        levelsFeedback: document.getElementById("levels-feedback"),
        gameoverLevel: document.getElementById("gameover-level"),
        gameoverTime: document.getElementById("gameover-time"),

        btnSound: document.getElementById("btn-sound"),
        iconSoundOn: document.getElementById("icon-sound-on"),
        iconSoundOff: document.getElementById("icon-sound-off"),

        btnPlay: document.getElementById("btn-play"),
        btnLevels: document.getElementById("btn-levels"),
        btnInstructions: document.getElementById("btn-instructions"),

        btnCloseInstructions: document.getElementById("btn-close-instructions"),
        btnInstructionsBack: document.getElementById("btn-instructions-back"),
        btnInstructionsPlay: document.getElementById("btn-instructions-play"),

        btnCloseLevels: document.getElementById("btn-close-levels"),
        btnLevelsBack: document.getElementById("btn-levels-back"),
        btnLaunchLevel: document.getElementById("btn-launch-level"),

        btnPause: document.getElementById("btn-pause"),
        btnEndPreview: document.getElementById("btn-end-preview"),
        btnResume: document.getElementById("btn-resume"),
        btnRestartPause: document.getElementById("btn-restart-pause"),
        btnMenuPause: document.getElementById("btn-menu-pause"),
        btnRestartOver: document.getElementById("btn-restart-over"),
        btnLevelsOver: document.getElementById("btn-levels-over"),
        btnMenuOver: document.getElementById("btn-menu-over"),
      };
    }

    _registerStates() {
      const S = this.STATES;
      const renderMenuBackdrop = (ctx) => this.menuScene.render(ctx);
      const updateMenuBackdrop = (dt) => this.menuScene.update(dt);

      this.stateManager.register(S.BOOT, {
        onEnter: () => this._updateDebugPanel(),
      });

      this.stateManager.register(S.MENU, {
        update: updateMenuBackdrop,
        render: renderMenuBackdrop,
      });

      this.stateManager.register(S.LEVEL_SELECT, {
        onEnter: () => {
          this._clearLevelsFeedback();
          this._syncSelectedLevelUI();
        },
        update: updateMenuBackdrop,
        render: renderMenuBackdrop,
      });

      this.stateManager.register(S.INSTRUCTIONS, {
        update: updateMenuBackdrop,
        render: renderMenuBackdrop,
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
          this._renderPlayingBackdrop(ctx);
          this._renderPlayingPlaceholder(ctx);
        },
      });

      this.stateManager.register(S.PAUSED, {
        update: () => {
          // Freeze simulation time while paused
        },
        render: (ctx) => {
          this._renderPlayingBackdrop(ctx);
          this._renderPlayingPlaceholder(ctx);
        },
      });

      this.stateManager.register(S.GAME_OVER, {
        onEnter: () => {
          this.dom.gameoverLevel.textContent = formatLevelLabel(this.selectedLevel);
          this.dom.gameoverTime.textContent = formatTime(this.runTime);
        },
        update: (dt) => {
          this.menuScene.update(dt * 0.45);
        },
        render: renderMenuBackdrop,
      });
    }

    _buildLevelCards() {
      const grid = this.dom.levelsGrid;
      grid.innerHTML = "";

      for (const level of this.levels) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "level-card";
        card.dataset.levelId = level.id;
        card.setAttribute("role", "option");
        card.setAttribute("aria-selected", String(level.id === this.selectedLevel.id));
        card.style.setProperty("--level-accent", level.accent);
        card.style.setProperty("--level-bg-top", level.bgTop);
        card.style.setProperty("--level-bg-bottom", level.bgBottom);

        if (!level.unlocked) {
          card.classList.add("is-locked");
          card.setAttribute("aria-disabled", "true");
        }

        const lockOverlay = level.unlocked
          ? ""
          : `<span class="lock-tag" aria-hidden="true">LOCKED</span>`;

        card.innerHTML = `
          <div class="level-preview">
            <span class="level-code">BASIN ${level.code}</span>
            <span class="level-badge">${level.difficulty}</span>
            ${lockOverlay}
          </div>
          <h3 class="level-name">${level.name}</h3>
          <p class="level-desc">${level.subtitle}</p>
          <div class="level-meta">
            <span>${level.tempC}°C</span>
            <span>${level.vents} Vents</span>
            <span>${level.targetArea}</span>
          </div>
        `;

        card.addEventListener("mouseenter", () => {
          this.sound.unlock();
          if (level.unlocked) {
            this.sound.playHover();
          }
        });

        card.addEventListener("click", () => {
          this.sound.unlock();
          if (!level.unlocked) {
            this.sound.playLocked();
            this._shakeCard(card);
            this._showLevelsFeedback(`Complete 05 · Rift Conduit to unlock ${level.name}.`);
            return;
          }
          this.selectLevel(level.id);
          this.sound.playClick();
          this._clearLevelsFeedback();
        });

        card.addEventListener("dblclick", () => {
          if (level.unlocked) {
            this.selectLevel(level.id);
            this.startGame();
          }
        });

        grid.appendChild(card);
      }
    }

    _shakeCard(card) {
      card.classList.remove("shake");
      void card.offsetWidth;
      card.classList.add("shake");
    }

    _showLevelsFeedback(message) {
      this.dom.levelsFeedback.textContent = message;
      if (this.feedbackTimer) {
        window.clearTimeout(this.feedbackTimer);
      }
      this.feedbackTimer = window.setTimeout(() => {
        this.dom.levelsFeedback.textContent = "";
      }, 3200);
    }

    _clearLevelsFeedback() {
      if (this.feedbackTimer) {
        window.clearTimeout(this.feedbackTimer);
        this.feedbackTimer = null;
      }
      this.dom.levelsFeedback.textContent = "";
    }

    selectLevel(levelId) {
      const found = this.levels.find((lvl) => lvl.id === levelId && lvl.unlocked);
      if (!found) {
        return false;
      }
      this.selectedLevel = found;
      this._syncSelectedLevelUI();
      this._updateDebugPanel();
      return true;
    }

    _syncSelectedLevelUI() {
      const lvl = this.selectedLevel;
      const label = formatLevelLabel(lvl);
      this.dom.menuSelectedPill.textContent = `Basin ${label}`;
      this.dom.selectedLevelSummary.textContent = `${label} — ${lvl.tempC}°C · ${lvl.vents} Vents · ${lvl.targetArea}`;
      this.dom.hudLevel.textContent = label;

      const cards = this.dom.levelsGrid.querySelectorAll(".level-card");
      cards.forEach((card) => {
        const active = card.dataset.levelId === lvl.id;
        card.classList.toggle("is-selected", active);
        card.setAttribute("aria-selected", String(active));
      });
    }

    _bindButtonHoverSound(buttons) {
      for (const btn of buttons) {
        if (!btn) {
          continue;
        }
        btn.addEventListener("mouseenter", () => {
          this.sound.unlock();
          this.sound.playHover();
        });
      }
    }

    _bindControls() {
      const S = this.STATES;

      // Unlock Web Audio on first user interaction anywhere in the document
      const unlockOnce = () => this.sound.unlock();
      window.addEventListener("pointerdown", unlockOnce, { once: true });
      window.addEventListener("keydown", unlockOnce, { once: true });

      // Pointer parallax and ripple waves on menu scene
      this.dom.container.addEventListener("pointermove", (event) => {
        const world = this.canvasManager.screenToWorld(event.clientX, event.clientY);
        this.menuScene.setPointerWorld(world.x, world.y);
      });

      this.dom.container.addEventListener("pointerdown", (event) => {
        if (this._isMenuFamily()) {
          const world = this.canvasManager.screenToWorld(event.clientX, event.clientY);
          this.menuScene.addRipple(world.x, world.y);
        }
      });

      // Subtle hover audio on primary interactive buttons
      this._bindButtonHoverSound([
        this.dom.btnPlay,
        this.dom.btnLevels,
        this.dom.btnInstructions,
        this.dom.btnSound,
        this.dom.btnCloseInstructions,
        this.dom.btnInstructionsBack,
        this.dom.btnInstructionsPlay,
        this.dom.btnCloseLevels,
        this.dom.btnLevelsBack,
        this.dom.btnLaunchLevel,
        this.dom.btnPause,
        this.dom.btnEndPreview,
        this.dom.btnResume,
        this.dom.btnRestartPause,
        this.dom.btnMenuPause,
        this.dom.btnRestartOver,
        this.dom.btnLevelsOver,
        this.dom.btnMenuOver,
      ]);

      // Sound toggle
      this.dom.btnSound.addEventListener("click", () => {
        const muted = this.sound.toggleMute();
        this.dom.btnSound.classList.toggle("is-muted", muted);
        this.dom.btnSound.setAttribute("aria-pressed", String(muted));
        this.dom.iconSoundOn.classList.toggle("is-hidden", muted);
        this.dom.iconSoundOff.classList.toggle("is-hidden", !muted);
      });

      // Main menu buttons
      this.dom.btnPlay.addEventListener("click", () => {
        this.sound.unlock();
        this.startGame();
      });
      this.dom.btnLevels.addEventListener("click", () => {
        this.sound.unlock();
        this.sound.playClick();
        this.openLevelSelect();
      });
      this.dom.btnInstructions.addEventListener("click", () => {
        this.sound.unlock();
        this.sound.playClick();
        this.openInstructions();
      });

      // Instructions modal buttons
      this.dom.btnCloseInstructions.addEventListener("click", () => this.closeSubmenu());
      this.dom.btnInstructionsBack.addEventListener("click", () => this.closeSubmenu());
      this.dom.btnInstructionsPlay.addEventListener("click", () => this.startGame());
      this.dom.overlayInstructions.addEventListener("click", (event) => {
        if (event.target === this.dom.overlayInstructions) {
          this.closeSubmenu();
        }
      });

      // Level selection modal buttons
      this.dom.btnCloseLevels.addEventListener("click", () => this.closeSubmenu());
      this.dom.btnLevelsBack.addEventListener("click", () => this.closeSubmenu());
      this.dom.btnLaunchLevel.addEventListener("click", () => this.startGame());
      this.dom.overlayLevels.addEventListener("click", (event) => {
        if (event.target === this.dom.overlayLevels) {
          this.closeSubmenu();
        }
      });

      // Active play, pause, and game over buttons
      this.dom.btnPause.addEventListener("click", () => {
        this.sound.playClick();
        this.togglePause();
      });
      this.dom.btnEndPreview.addEventListener("click", () => {
        this.sound.playBack();
        this.endGame();
      });
      this.dom.btnResume.addEventListener("click", () => {
        this.sound.playClick();
        this.resumeGame();
      });
      this.dom.btnRestartPause.addEventListener("click", () => this.restartGame());
      this.dom.btnMenuPause.addEventListener("click", () => this.returnToMenu());
      this.dom.btnRestartOver.addEventListener("click", () => this.restartGame());
      this.dom.btnLevelsOver.addEventListener("click", () => {
        this.sound.playClick();
        this.openLevelSelect();
      });
      this.dom.btnMenuOver.addEventListener("click", () => this.returnToMenu());

      // Keyboard navigation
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
          if (key === "enter") {
            event.preventDefault();
            this.startGame();
          } else if (key === "l") {
            event.preventDefault();
            this.sound.playClick();
            this.openLevelSelect();
          } else if (key === "i") {
            event.preventDefault();
            this.sound.playClick();
            this.openInstructions();
          }
          return;
        }

        if (this.stateManager.is(S.INSTRUCTIONS) || this.stateManager.is(S.LEVEL_SELECT)) {
          if (key === "escape" || key === "m") {
            event.preventDefault();
            this.closeSubmenu();
          } else if (key === "enter" && this.stateManager.is(S.LEVEL_SELECT)) {
            event.preventDefault();
            this.startGame();
          }
          return;
        }

        if (this.stateManager.is(S.PLAYING)) {
          if (key === "p" || key === "escape") {
            event.preventDefault();
            this.sound.playClick();
            this.pauseGame();
          } else if (key === "g") {
            event.preventDefault();
            this.sound.playBack();
            this.endGame();
          }
          return;
        }

        if (this.stateManager.is(S.PAUSED)) {
          if (key === "p" || key === "escape") {
            event.preventDefault();
            this.sound.playClick();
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
          if (key === "enter" || key === "r") {
            event.preventDefault();
            this.restartGame();
          } else if (key === "l") {
            event.preventDefault();
            this.sound.playClick();
            this.openLevelSelect();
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

    _isMenuFamily() {
      const S = this.STATES;
      return (
        this.stateManager.is(S.MENU) ||
        this.stateManager.is(S.LEVEL_SELECT) ||
        this.stateManager.is(S.INSTRUCTIONS)
      );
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

    _renderPlayingBackdrop(ctx) {
      const { WIDTH, HEIGHT } = this.config.SCREEN;
      const C = this.config.COLORS;
      const lvl = this.selectedLevel;

      const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      bg.addColorStop(0, lvl.bgTop);
      bg.addColorStop(1, lvl.bgBottom);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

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

      const cx = WIDTH * 0.5;
      const cy = HEIGHT * 0.5;
      const ringCount = 5;

      for (let i = 0; i < ringCount; i++) {
        const phase = (this.ambientTime * 22 + i * 76) % 380;
        const alpha = (1 - phase / 380) * 0.3;
        ctx.beginPath();
        ctx.arc(cx, cy, 48 + phase, 0, Math.PI * 2);
        ctx.strokeStyle = lvl.accent;
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    _renderPlayingPlaceholder(ctx) {
      const { WIDTH, HEIGHT } = this.config.SCREEN;
      const C = this.config.COLORS;
      const lvl = this.selectedLevel;
      const cx = WIDTH * 0.5;
      const cy = HEIGHT * 0.5;

      const sweepAngle = this.ambientTime * 0.85;
      const outerRadius = 92;

      ctx.save();
      ctx.translate(cx, cy);

      ctx.strokeStyle = C.RETICLE;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, outerRadius, 0, Math.PI * 2);
      ctx.stroke();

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

      ctx.fillStyle = lvl.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      ctx.fillStyle = C.TEXT_MUTED;
      ctx.font = '600 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = "center";
      ctx.fillText(
        `BASIN ${lvl.code}: ${lvl.name.toUpperCase()} · ${lvl.tempC}°C · ${lvl.vents} VENTS · TARGET ${lvl.targetArea}`,
        cx,
        HEIGHT - 28
      );
    }

    _syncOverlays(stateName) {
      const S = this.STATES;

      this.dom.overlayMenu.classList.toggle("hidden", stateName !== S.MENU);
      this.dom.overlayInstructions.classList.toggle("hidden", stateName !== S.INSTRUCTIONS);
      this.dom.overlayLevels.classList.toggle("hidden", stateName !== S.LEVEL_SELECT);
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
      this.dom.hudLevel.textContent = formatLevelLabel(this.selectedLevel);
      this.dom.hudState.textContent = this.stateManager.currentName || "";
      this.dom.hudTime.textContent = formatTime(this.runTime);
    }

    _updateDebugPanel() {
      this.dom.dbgState.textContent = this.stateManager.currentName || "—";
      this.dom.dbgLevel.textContent = this.selectedLevel ? this.selectedLevel.id : "—";
      this.dom.dbgFps.textContent = String(this.currentFps);
      this.dom.dbgDt.textContent = `${(this.lastDt * 1000).toFixed(1)} ms`;
      this.dom.dbgRes.textContent = `${this.config.SCREEN.WIDTH} × ${this.config.SCREEN.HEIGHT}`;
      this.dom.dbgDpr.textContent = this.canvasManager.dpr.toFixed(2);
    }

    // Public navigation & state transition API
    openLevelSelect() {
      this.stateManager.transition(this.STATES.LEVEL_SELECT);
    }

    openInstructions() {
      this.stateManager.transition(this.STATES.INSTRUCTIONS);
    }

    closeSubmenu() {
      this.sound.playBack();
      this.stateManager.transition(this.STATES.MENU);
    }

    startGame() {
      this.sound.playConfirm();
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
      this.sound.playConfirm();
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
      this.sound.playBack();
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
