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
      this.storageKey = "geyser_planimeter_unlocked_v1";
      this.unlockedIds = this._loadProgress();
      this.lastEvaluation = null;

      this.dom = this._cacheDom();
      this.canvasManager = new GP.CanvasManager(
        this.dom.canvas,
        this.dom.container,
        this.config.SCREEN
      );
      this.ctx = this.canvasManager.ctx;

      this.menuScene = new GP.MenuScene(this.config.SCREEN);
      this.environment = new GP.GameEnvironment(
        this.config.SCREEN,
        this.config.FIELD
      );
      this.sound = new GP.UISound();
      this.tutorial = new GP.TutorialManager();
      this.keysHeld = new Set();
      this.isMouseDragging = false;
      this.dragMoved = false;

      this.environment.player.onBump = (kind, intensity) => {
        if (kind === "vent") {
          this.sound.playLocked();
          this.environment.shakeMag = Math.max(this.environment.shakeMag, 3.2 * intensity);
        } else {
          this.sound.playHover();
        }
      };

      this.environment.onVentErupt = () => {
        this.sound.playEruption();
      };
      this.environment.onBeaconActivate = () => {
        this.sound.playConfirm();
        this._checkLevelCompletion();
      };

      this.environment.tracker.onStep = () => {
        this.sound.playStep();
        this.tutorial.notifyEvent("trace");
      };
      this.environment.tracker.onInvalid = () => {
        this.sound.playInvalid();
        this.environment.shakeMag = Math.max(this.environment.shakeMag, 2.4);
      };
      this.environment.tracker.onLoopComplete = () => {
        this.tutorial.notifyEvent("loop");
        const evalRes = this.environment.areaCalc.evaluateTotal(
          this.environment.tracker.completedLoops,
          this.selectedLevel
        );
        this.lastEvaluation = evalRes;

        // Level 2+ requires multiple territory loops OR enclosing at least one vent
        const needsMultiLoop =
          this.selectedLevel.id !== "basin-01" &&
          evalRes.loopCount < 2 &&
          evalRes.ventsCaptured < 1;

        // Level 3+ requires all accessible beacons activated as well
        const beacons = this.environment.getBeaconStatus();
        const needsBeacons = beacons.total > 0 && beacons.active < beacons.total;

        if (evalRes.passed && needsBeacons) {
          this.sound.playCapture();
          this.environment.tracker._showToast(
            `AREA MET! ACTIVATE BEACONS (${beacons.active}/${beacons.total})`,
            "info",
            2.8
          );
        } else if (evalRes.passed && needsMultiLoop) {
          this.sound.playCapture();
          this.environment.tracker._showToast(
            `AREA MET! TRACE 1 MORE TERRITORY OR ENCLOSE A VENT`,
            "info",
            2.8
          );
        } else if (evalRes.passed) {
          this.sound.playSuccess();
          this._completeCurrentLevel(evalRes);
        } else if (evalRes.status === "OVER" && evalRes.deltaSqM > evalRes.toleranceSqM * 2) {
          this.sound.playFailure();
          this.endGame();
        } else {
          this.sound.playCapture();
        }
      };
      this.environment.tracker.onCancel = () => {
        this.sound.playBack();
      };

      this.environment.battery.onLowWarning = (cellName, pct) => {
        this.sound.playLowBattery();
        const label = cellName === "drive" ? "DRIVE" : "TRACE";
        this.environment.tracker._showToast(
          `LOW ${label} BATTERY (${pct}%)`,
          "error",
          1.9
        );
      };
      this.environment.battery.onDepleted = (cellName) => {
        this.sound.playInvalid();
        if (cellName === "trace" && this.environment.tracker.isTracing) {
          this.environment.tracker.stopTrace(true);
          this.environment.tracker._showToast(
            "TRACE BATTERY DEPLETED · RECHARGING",
            "error",
            2.2
          );
        } else if (cellName === "drive") {
          this.environment.tracker._showToast(
            "DRIVE BATTERY DEPLETED · RECHARGING",
            "error",
            2.2
          );
        }
      };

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

      this.tutorial.onUpdate = (snap) => this._syncTutorialBanner(snap);
      this.tutorial.onStepComplete = () => this.sound.playConfirm();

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
        hudTime: document.getElementById("hud-time"),
        hudArea: document.getElementById("hud-area"),
        hudPressureChip: document.getElementById("hud-pressure-chip"),
        hudPressure: document.getElementById("hud-pressure"),
        hudObjective: document.getElementById("hud-objective"),

        battDriveChip: document.getElementById("batt-drive-chip"),
        battDriveFill: document.getElementById("batt-drive-fill"),
        battDrivePct: document.getElementById("batt-drive-pct"),
        battTraceChip: document.getElementById("batt-trace-chip"),
        battTraceFill: document.getElementById("batt-trace-fill"),
        battTracePct: document.getElementById("batt-trace-pct"),

        tutorialBanner: document.getElementById("tutorial-banner"),
        tutorialTitle: document.getElementById("tutorial-title"),
        tutorialText: document.getElementById("tutorial-text"),
        btnSkipTutorial: document.getElementById("btn-skip-tutorial"),

        debugOverlay: document.getElementById("debug-overlay"),
        dbgState: document.getElementById("dbg-state"),
        dbgLevel: document.getElementById("dbg-level"),
        dbgCell: document.getElementById("dbg-cell"),
        dbgFps: document.getElementById("dbg-fps"),
        dbgDt: document.getElementById("dbg-dt"),
        dbgRes: document.getElementById("dbg-res"),
        dbgDpr: document.getElementById("dbg-dpr"),

        overlayMenu: document.getElementById("overlay-menu"),
        overlayInstructions: document.getElementById("overlay-instructions"),
        overlayLevels: document.getElementById("overlay-levels"),
        overlayPaused: document.getElementById("overlay-paused"),
        overlayComplete: document.getElementById("overlay-complete"),
        overlayGameOver: document.getElementById("overlay-gameover"),

        completeLevel: document.getElementById("complete-level"),
        completeArea: document.getElementById("complete-area"),
        completeAccuracy: document.getElementById("complete-accuracy"),
        completeTime: document.getElementById("complete-time"),
        completeUnlockNote: document.getElementById("complete-unlock-note"),
        btnNextLevel: document.getElementById("btn-next-level"),
        btnReplayComplete: document.getElementById("btn-replay-complete"),
        btnLevelsComplete: document.getElementById("btn-levels-complete"),
        btnMenuComplete: document.getElementById("btn-menu-complete"),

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
            this.environment.loadLevel(this.selectedLevel);
            this.tutorial.startForLevel(this.selectedLevel);
          }
          this._updateHud();
        },
        update: (dt) => {
          this.ambientTime += dt;
          this.runTime += dt;
          const inp = this._getMoveInput();
          if (inp.up || inp.down || inp.left || inp.right) {
            if (this.environment.player.wheelDistanceMeters >= 1.2) {
              this.tutorial.notifyEvent("move");
            }
          }
          this.environment.update(dt, inp);
          this._updateHud();
        },
        render: (ctx) => {
          this.environment.render(ctx);
        },
      });

      this.stateManager.register(S.PAUSED, {
        update: () => {
          // Freeze simulation time while paused
        },
        render: (ctx) => {
          this.environment.render(ctx);
        },
      });

      this.stateManager.register(S.LEVEL_COMPLETE, {
        update: (dt) => {
          this.menuScene.update(dt * 0.4);
        },
        render: renderMenuBackdrop,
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

        const isUnlocked = this.unlockedIds.has(level.id);
        if (!isUnlocked) {
          card.classList.add("is-locked");
          card.setAttribute("aria-disabled", "true");
        }

        const lockIconSvg = isUnlocked
          ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg>`
          : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>`;

        const lockOverlay = isUnlocked
          ? `<span class="unlock-tag" aria-hidden="true" title="Unlocked">${lockIconSvg}</span>`
          : `<span class="lock-tag" aria-hidden="true">${lockIconSvg} LOCKED</span>`;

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
          if (this.unlockedIds.has(level.id)) {
            this.sound.playHover();
          }
        });

        card.addEventListener("click", () => {
          this.sound.unlock();
          if (!this.unlockedIds.has(level.id)) {
            this.sound.playLocked();
            this._shakeCard(card);
            this._showLevelsFeedback(`Complete the previous basin to unlock ${level.name}.`);
            return;
          }
          this.selectLevel(level.id);
          this.sound.playClick();
          this._clearLevelsFeedback();
        });

        card.addEventListener("dblclick", () => {
          if (this.unlockedIds.has(level.id)) {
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
      const found = this.levels.find(
        (lvl) => lvl.id === levelId && this.unlockedIds.has(lvl.id)
      );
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

      // Pointer parallax and ripple waves on menu scene, grid hover & drag-trace in play
      this.dom.container.addEventListener("pointermove", (event) => {
        const world = this.canvasManager.screenToWorld(event.clientX, event.clientY);
        this.menuScene.setPointerWorld(world.x, world.y);
        const changed = this.environment.setPointerWorld(world.x, world.y);

        if (this.stateManager.is(S.PLAYING) && this.isMouseDragging && changed) {
          const cell = this.environment.grid.worldToCell(world.x, world.y);
          if (cell) {
            this.dragMoved = true;
            if (!this.environment.tracker.isTracing) {
              const startCell = this._dragStartCell || cell;
              this.environment.tracker.startTraceAtCell(startCell, "mouse", this.environment.vents);
            }
            if (this.environment.tracker.isTracing) {
              this.environment.tracker.traceToCell(cell, this.environment.vents);
            }
          }
        }

        if (changed && this.debugVisible && this.stateManager.is(S.PLAYING)) {
          this._updateDebugPanel();
        }
      });

      this.dom.container.addEventListener("pointerdown", (event) => {
        const world = this.canvasManager.screenToWorld(event.clientX, event.clientY);
        if (this._isMenuFamily()) {
          this.menuScene.addRipple(world.x, world.y);
          return;
        }
        if (this.stateManager.is(S.PLAYING) && event.target === this.dom.canvas) {
          this.sound.unlock();
          if (event.button === 2) {
            this.environment.tracker.stopTrace(false);
            return;
          }
          const cell = this.environment.grid.worldToCell(world.x, world.y);
          if (!cell) return;
          this.isMouseDragging = true;
          this.dragMoved = false;
          this._dragStartCell = cell;

          // If mouse trace is already open, clicking directly extends it
          if (this.environment.tracker.isTracing && this.environment.tracker.traceSource === "mouse") {
            this.environment.tracker.traceToCell(cell, this.environment.vents);
            this.dragMoved = true;
          }
        }
      });

      this.dom.container.addEventListener("contextmenu", (event) => {
        if (this.stateManager.is(S.PLAYING)) {
          event.preventDefault();
        }
      });

      window.addEventListener("pointerup", (event) => {
        if (!this.isMouseDragging) return;
        const wasDrag = this.dragMoved;
        this.isMouseDragging = false;
        this.dragMoved = false;

        if (!wasDrag && this.stateManager.is(S.PLAYING) && !this.environment.tracker.isTracing) {
          const world = this.canvasManager.screenToWorld(event.clientX, event.clientY);
          const res = this.environment.grid.handleClickWorld(world.x, world.y, event.shiftKey);
          if (res.action === "move" && Array.isArray(res.path) && res.path.length > 1) {
            this.environment.player.setAutopilotPath(
              res.path.slice(1).map((cell) => ({ x: cell.cx, y: cell.cy }))
            );
            this.sound.playClick();
          } else if (res.action === "claim") {
            this.sound.playClick();
          } else if (res.action === "blocked") {
            this.sound.playLocked();
          } else if (res.action === "select") {
            this.sound.playHover();
          }
        }
        if (this.debugVisible) {
          this._updateDebugPanel();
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
      this.dom.btnSkipTutorial.addEventListener("click", () => {
        this.sound.playBack();
        this.tutorial.skip();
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

      this.dom.btnNextLevel.addEventListener("click", () => this.advanceToNextLevel());
      this.dom.btnReplayComplete.addEventListener("click", () => this.restartGame());
      this.dom.btnLevelsComplete.addEventListener("click", () => {
        this.sound.playClick();
        this.openLevelSelect();
      });
      this.dom.btnMenuComplete.addEventListener("click", () => this.returnToMenu());

      // Track held keyboard keys for smooth continuous planimeter movement
      window.addEventListener("keydown", (event) => {
        const key = event.key.toLowerCase();
        if (
          key === "w" ||
          key === "a" ||
          key === "s" ||
          key === "d" ||
          key === "arrowup" ||
          key === "arrowdown" ||
          key === "arrowleft" ||
          key === "arrowright" ||
          key === "shift"
        ) {
          this.keysHeld.add(key);
          if (this.stateManager.is(S.PLAYING) && key.startsWith("arrow")) {
            event.preventDefault();
          }
        }

        if (event.repeat) {
          return;
        }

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
          if (key === "escape" && this.environment.tracker.isTracing) {
            event.preventDefault();
            this.environment.tracker.stopTrace(false);
          } else if (key === "p" || key === "escape") {
            event.preventDefault();
            this.sound.playClick();
            this.pauseGame();
          } else if (key === "g") {
            event.preventDefault();
            this.sound.playBack();
            this.endGame();
          } else if (key === "v") {
            event.preventDefault();
            this.environment.grid.toggleOverlay();
            this.sound.playHover();
          } else if (key === " " || key === "t") {
            event.preventDefault();
            if (this.environment.tracker.isTracing) {
              this.environment.tracker.stopTrace(false);
            } else {
              const cell = this.environment.grid.getCell(
                this.environment.grid.marker.col,
                this.environment.grid.marker.row
              );
              this.environment.tracker.startTraceAtCell(cell, "rig", this.environment.vents);
            }
          } else if (key === "z" || key === "backspace") {
            event.preventDefault();
            this.environment.tracker.undoLastStep();
          } else if (key === "c") {
            event.preventDefault();
            this.environment.tracker.stopTrace(false);
          } else if (key === "e" || key === "f") {
            event.preventDefault();
            this._triggerDash();
          } else if (key === "x") {
            event.preventDefault();
            this.environment.tracker.clearCompletedTerritories();
            this.sound.playBack();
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

      window.addEventListener("keyup", (event) => {
        this.keysHeld.delete(event.key.toLowerCase());
      });

      window.addEventListener("blur", () => {
        this.keysHeld.clear();
      });

      // Reset frame delta & held keys after tab visibility changes
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
          this.lastTimestamp = performance.now();
        } else {
          this.keysHeld.clear();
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

    _syncOverlays(stateName) {
      const S = this.STATES;

      this.dom.overlayMenu.classList.toggle("hidden", stateName !== S.MENU);
      this.dom.overlayInstructions.classList.toggle("hidden", stateName !== S.INSTRUCTIONS);
      this.dom.overlayLevels.classList.toggle("hidden", stateName !== S.LEVEL_SELECT);
      this.dom.overlayPaused.classList.toggle("hidden", stateName !== S.PAUSED);
      this.dom.overlayComplete.classList.toggle("hidden", stateName !== S.LEVEL_COMPLETE);
      this.dom.overlayGameOver.classList.toggle("hidden", stateName !== S.GAME_OVER);
      this.dom.hudLayer.classList.toggle(
        "hidden",
        stateName !== S.PLAYING && stateName !== S.PAUSED
      );
      if (stateName !== S.PLAYING) {
        this.dom.tutorialBanner.classList.add("hidden");
      } else {
        this._syncTutorialBanner(this.tutorial.getSnapshot());
      }

      this._updateHud();
      this._updateDebugPanel();
    }

    _syncTutorialBanner(snap) {
      if (!this.dom.tutorialBanner) return;
      const show = snap && snap.visible && this.stateManager.is(this.STATES.PLAYING);
      this.dom.tutorialBanner.classList.toggle("hidden", !show);
      if (show && snap.step) {
        this.dom.tutorialTitle.textContent = snap.step.title;
        this.dom.tutorialText.textContent = snap.step.text;
      }
    }

    _updateHud() {
      this.dom.hudLevel.textContent = formatLevelLabel(this.selectedLevel);
      this.dom.hudTime.textContent = formatTime(this.runTime);

      // Area progress
      const evalRes = this.environment.areaCalc.evaluateTotal(
        this.environment.tracker.completedLoops,
        this.selectedLevel
      );
      this.dom.hudArea.textContent = `${evalRes.totalAreaSqM} / ${evalRes.targetSqM} m²`;

      // Peak active geyser pressure status
      let peakPhase = "CALM";
      const rank = { INACTIVE: 0, CALM: 1, COOL: 2, SIMMER: 3, SURGE: 4, ERUPT: 5 };
      for (const v of this.environment.vents) {
        if ((rank[v.phaseName] || 0) > (rank[peakPhase] || 0)) {
          peakPhase = v.phaseName;
        }
      }
      this.dom.hudPressure.textContent = peakPhase;
      this.dom.hudPressureChip.classList.toggle("hud-pressure-surge", peakPhase === "SURGE");
      this.dom.hudPressureChip.classList.toggle("hud-pressure-erupt", peakPhase === "ERUPT");

      // Objective indicator
      const beacons = this.environment.getBeaconStatus();
      if (beacons.total > 0) {
        this.dom.hudObjective.textContent = `BEACONS ${beacons.active}/${beacons.total}`;
      } else if (this.selectedLevel.id !== "basin-01") {
        this.dom.hudObjective.textContent = `LOOPS ${evalRes.loopCount}/2`;
      } else {
        this.dom.hudObjective.textContent = `LOOPS ${evalRes.loopCount}`;
      }

      const snap = this.environment.battery.getSnapshot();
      this._syncBatteryGauge(
        this.dom.battDriveChip,
        this.dom.battDriveFill,
        this.dom.battDrivePct,
        snap.drive
      );
      this._syncBatteryGauge(
        this.dom.battTraceChip,
        this.dom.battTraceFill,
        this.dom.battTracePct,
        snap.trace
      );
    }

    _syncBatteryGauge(chipEl, fillEl, pctEl, data) {
      if (!chipEl || !fillEl || !pctEl) return;
      fillEl.style.width = `${data.pct}%`;
      pctEl.textContent = `${data.pct}%`;
      chipEl.classList.toggle("is-low", data.low && !data.critical);
      chipEl.classList.toggle("is-critical", data.critical);
      chipEl.classList.toggle("is-regen", data.regenerating && !data.low);
      const bar = fillEl.parentElement;
      if (bar) {
        bar.setAttribute("aria-valuenow", String(data.pct));
      }
    }

    _triggerDash() {
      const player = this.environment.player;
      const battery = this.environment.battery;
      if (player.dashCooldownTimer > 0) {
        this.sound.playHover();
        return;
      }
      if (!battery.canDash()) {
        this.sound.playInvalid();
        this.environment.tracker._showToast(
          `NEED ${this.config.BATTERY.DASH_COST}% DRIVE TO DASH`,
          "error",
          1.4
        );
        return;
      }
      const inp = this._getMoveInput();
      const dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      const dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      if (player.triggerDash(dx, dy)) {
        battery.consumeDash();
        this.sound.playDash();
        this.tutorial.notifyEvent("dash");
        this.environment.shakeMag = Math.max(this.environment.shakeMag, 3.6);
      }
    }

    _getMoveInput() {
      return {
        up: this.keysHeld.has("w") || this.keysHeld.has("arrowup"),
        down: this.keysHeld.has("s") || this.keysHeld.has("arrowdown"),
        left: this.keysHeld.has("a") || this.keysHeld.has("arrowleft"),
        right: this.keysHeld.has("d") || this.keysHeld.has("arrowright"),
        precision: this.keysHeld.has("shift"),
      };
    }

    _updateDebugPanel() {
      this.dom.dbgState.textContent = this.stateManager.currentName || "—";
      this.dom.dbgLevel.textContent = this.selectedLevel ? this.selectedLevel.id : "—";
      const gridStatus = this.environment.grid.getStatusSummary();
      const wheelM = this.environment.player.wheelDistanceMeters.toFixed(1);
      const trace = this.environment.tracker.getSummary();
      this.dom.dbgCell.textContent = this.stateManager.is(this.STATES.PLAYING)
        ? `${gridStatus.hoveredId}/${gridStatus.markerId} · ${wheelM}m · P:${trace.pathLength} L:${trace.loopCount}`
        : "—";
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
        this.keysHeld.clear();
        this.isMouseDragging = false;
        this.dragMoved = false;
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
      this.environment.loadLevel(this.selectedLevel);
      if (this.stateManager.is(this.STATES.PLAYING)) {
        this._updateHud();
      } else {
        this.stateManager.transition(this.STATES.PLAYING);
      }
    }

    _checkLevelCompletion() {
      const evalRes = this.environment.areaCalc.evaluateTotal(
        this.environment.tracker.completedLoops,
        this.selectedLevel
      );
      const beacons = this.environment.getBeaconStatus();
      const beaconsReady = beacons.total === 0 || beacons.active >= beacons.total;
      const needsMultiLoop =
        this.selectedLevel.id !== "basin-01" &&
        evalRes.loopCount < 2 &&
        evalRes.ventsCaptured < 1;

      if (evalRes.passed && beaconsReady && !needsMultiLoop) {
        this.sound.playSuccess();
        this._completeCurrentLevel(evalRes);
      }
    }

    _loadProgress() {
      const unlocked = new Set(["basin-01"]);
      try {
        const raw = global.localStorage && global.localStorage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            for (const id of parsed) {
              if (this.levels.some((l) => l.id === id)) {
                unlocked.add(id);
              }
            }
          }
        }
      } catch (_) {
        // Fallback to only basin-01 unlocked if storage is unavailable
      }
      return unlocked;
    }

    _saveProgress() {
      try {
        if (global.localStorage) {
          global.localStorage.setItem(
            this.storageKey,
            JSON.stringify(Array.from(this.unlockedIds))
          );
        }
      } catch (_) {
        // Ignore storage write errors
      }
    }

    _completeCurrentLevel(evalRes) {
      this.keysHeld.clear();
      this.isMouseDragging = false;
      this.dragMoved = false;

      const isFinalInferno = this.selectedLevel.id === "basin-05";
      const idx = this.levels.findIndex((l) => l.id === this.selectedLevel.id);
      const nextLevel =
        !isFinalInferno && idx >= 0 && idx + 1 < this.levels.length
          ? this.levels[idx + 1]
          : null;

      if (isFinalInferno) {
        this.stateManager.transition(this.STATES.GAME_OVER);
        return;
      }

      let unlockMsg = "";
      if (nextLevel && !this.unlockedIds.has(nextLevel.id)) {
        this.unlockedIds.add(nextLevel.id);
        this._saveProgress();
        this._buildLevelCards();
        this._syncSelectedLevelUI();
        unlockMsg = `Unlocked Basin ${nextLevel.code} · ${nextLevel.name}!`;
      } else if (nextLevel) {
        unlockMsg = `Next: Basin ${nextLevel.code} · ${nextLevel.name}`;
      } else {
        unlockMsg = "All basins surveyed!";
      }

      this.dom.completeLevel.textContent = formatLevelLabel(this.selectedLevel);
      this.dom.completeArea.textContent = `${evalRes.totalAreaSqM} m² / ${evalRes.targetSqM} m²`;
      this.dom.completeAccuracy.textContent = `${evalRes.accuracyPct}% · ${evalRes.rating}`;
      this.dom.completeTime.textContent = formatTime(this.runTime);
      this.dom.completeUnlockNote.textContent = unlockMsg;
      this.dom.btnNextLevel.style.display = nextLevel ? "" : "none";

      this.stateManager.transition(this.STATES.LEVEL_COMPLETE);
    }

    advanceToNextLevel() {
      const idx = this.levels.findIndex((l) => l.id === this.selectedLevel.id);
      const nextLevel = idx >= 0 && idx + 1 < this.levels.length ? this.levels[idx + 1] : null;
      if (!nextLevel || !this.unlockedIds.has(nextLevel.id)) {
        this.openLevelSelect();
        return;
      }
      this.selectedLevel = nextLevel;
      this._buildLevelCards();
      this._syncSelectedLevelUI();
      this.startGame();
    }

    endGame() {
      this.keysHeld.clear();
      this.stateManager.transition(this.STATES.GAME_OVER);
    }

    returnToMenu() {
      this.keysHeld.clear();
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
