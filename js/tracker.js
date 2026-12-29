(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Core Phase 6 boundary-tracking engine for Geyser Planimeter.
   * - Tracks orthogonal paths across grid cells (via Planimeter Rig OR mouse drag)
   * - Prevents invalid tracing (blocked vent mouths, active eruptions, jumps,
   *   and degenerate zero-area loops)
   * - Supports effortless backtrack undo (stepping onto previous cell)
   * - Detects completed closed boundary loops (start closure & self-intersection)
   * - Computes exact enclosed territory via padded exterior flood-fill
   * - Stores & renders completed traced territories with area stamps & animations
   */
  class BoundaryTracker {
    constructor(grid, fieldConfig) {
      this.grid = grid;
      this.field = fieldConfig;

      this.isTracing = false;
      this.traceSource = null; // "rig" | "mouse" | null
      this.activePath = []; // array of GridSystem cell objects
      this.activeSet = new Map(); // cell.id -> index in activePath

      this.completedLoops = []; // historical captured territory loops
      this.capturedVentIds = new Set();

      // Visual feedback state
      this.invalidFlash = null; // { cell, timer, duration, reason }
      this.callouts = []; // floating world-space messages
      this.toast = null; // { text, tone, timer, duration }
      this.time = 0;

      // Optional event hooks for audio / HUD / future scoring phases
      this.onStep = null;
      this.onInvalid = null;
      this.onLoopComplete = null;
      this.onCancel = null;
    }

    reset() {
      this.isTracing = false;
      this.traceSource = null;
      this.activePath = [];
      this.activeSet.clear();
      this.completedLoops = [];
      this.capturedVentIds.clear();
      this.invalidFlash = null;
      this.callouts = [];
      this.toast = null;
    }

    // -------------------------------------------------------------------------
    // Tracing lifecycle
    // -------------------------------------------------------------------------

    startTraceAtCell(cell, source = "rig", vents = []) {
      if (!cell) {
        return { ok: false, reason: "OUT OF BOUNDS" };
      }
      const check = this._validateCell(cell, vents);
      if (!check.ok) {
        this._triggerInvalid(cell, check.reason);
        return check;
      }

      this.isTracing = true;
      this.traceSource = source;
      this.activePath = [cell];
      this.activeSet.clear();
      this.activeSet.set(cell.id, 0);

      if (typeof this.onStep === "function") {
        this.onStep(cell, this.activePath.length);
      }
      this._showToast("TRACING ACTIVE · CLOSE A LOOP", "info", 2.2);
      return { ok: true, cell };
    }

    stopTrace(silent = false) {
      if (!this.isTracing && this.activePath.length === 0) {
        return false;
      }
      this.isTracing = false;
      this.traceSource = null;
      this.activePath = [];
      this.activeSet.clear();

      if (!silent) {
        this._showToast("TRACE CANCELLED", "muted", 1.5);
        if (typeof this.onCancel === "function") {
          this.onCancel();
        }
      }
      return true;
    }

    undoLastStep() {
      if (!this.isTracing || this.activePath.length === 0) {
        return false;
      }
      if (this.activePath.length === 1) {
        return this.stopTrace(false);
      }
      const removed = this.activePath.pop();
      this.activeSet.delete(removed.id);
      if (typeof this.onStep === "function") {
        this.onStep(this.activePath[this.activePath.length - 1], this.activePath.length);
      }
      return true;
    }

    clearCompletedTerritories() {
      this.completedLoops = [];
      this.capturedVentIds.clear();
      this.grid.clearAllClaims();
      this._showToast("TERRITORIES CLEARED", "muted", 1.6);
    }

    /**
     * Attempts to extend the active boundary path to `targetCell`.
     * Handles:
     * - Orthogonal interpolation for fast cursor/rig movement
     * - Automatic backtrack undo onto the previous cell
     * - Validation against blocked vent mouths & active eruptions
     * - Automatic loop closure detection & flood-fill area capture
     */
    traceToCell(targetCell, vents = []) {
      if (!this.isTracing || !targetCell) {
        return { action: "none" };
      }

      const last = this.activePath[this.activePath.length - 1];
      if (!last || targetCell.id === last.id) {
        return { action: "same" };
      }

      const manhattan = this.grid.manhattanDistance(last, targetCell);
      if (manhattan > 1) {
        // Fill fast drags orthogonally step by step so no gaps occur
        const steps = this._buildOrthogonalSteps(last, targetCell);
        let outcome = { action: "none" };
        for (const stepCell of steps) {
          outcome = this._appendSingleStep(stepCell, vents);
          if (outcome.action === "closed" || outcome.action === "invalid") {
            return outcome;
          }
        }
        return outcome;
      }

      return this._appendSingleStep(targetCell, vents);
    }

    _buildOrthogonalSteps(fromCell, toCell) {
      const steps = [];
      let col = fromCell.col;
      let row = fromCell.row;
      let guard = 0;

      while ((col !== toCell.col || row !== toCell.row) && guard < 40) {
        guard += 1;
        const dc = toCell.col - col;
        const dr = toCell.row - row;
        if (Math.abs(dc) >= Math.abs(dr)) {
          col += Math.sign(dc);
        } else {
          row += Math.sign(dr);
        }
        const next = this.grid.getCell(col, row);
        if (!next) break;
        steps.push(next);
      }
      return steps;
    }

    _appendSingleStep(cell, vents) {
      const pathLen = this.activePath.length;
      const last = this.activePath[pathLen - 1];
      if (!last || cell.id === last.id) {
        return { action: "same" };
      }

      // Enforce 4-neighbor adjacency
      if (this.grid.manhattanDistance(last, cell) !== 1) {
        this._triggerInvalid(cell, "NON-ADJACENT STEP");
        return { action: "invalid", reason: "NON-ADJACENT STEP" };
      }

      // Backtrack onto immediately preceding cell -> clean undo
      if (pathLen >= 2 && cell.id === this.activePath[pathLen - 2].id) {
        this.undoLastStep();
        return { action: "undo", cell };
      }

      // Check if we touched an existing cell on the active path -> potential loop closure!
      if (this.activeSet.has(cell.id)) {
        const hitIdx = this.activeSet.get(cell.id);
        const loopSlice = this.activePath.slice(hitIdx);
        if (loopSlice.length < 4) {
          this._triggerInvalid(cell, "LOOP TOO SMALL");
          return { action: "invalid", reason: "LOOP TOO SMALL" };
        }
        return this._attemptCloseLoop(loopSlice, vents);
      }

      // Validate cell terrain & active eruption hazard
      const check = this._validateCell(cell, vents);
      if (!check.ok) {
        this._triggerInvalid(cell, check.reason);
        return { action: "invalid", reason: check.reason };
      }

      this.activePath.push(cell);
      this.activeSet.set(cell.id, this.activePath.length - 1);

      if (typeof this.onStep === "function") {
        this.onStep(cell, this.activePath.length);
      }
      return { action: "step", cell, length: this.activePath.length };
    }

    _validateCell(cell, vents) {
      if (!cell.walkable || cell.terrain === "vent") {
        return { ok: false, reason: "BLOCKED VENT" };
      }

      // Prevent tracing right through an erupting vent's immediate rim
      if (Array.isArray(vents)) {
        for (const vent of vents) {
          if (vent.phaseName === "ERUPT") {
            const dist = Math.hypot(cell.col - vent.col, cell.row - vent.row);
            if (dist <= 1.45) {
              return { ok: false, reason: `ACTIVE ERUPTION (${vent.id})` };
            }
          }
        }
      }

      return { ok: true };
    }

    // -------------------------------------------------------------------------
    // Loop closure & padded exterior flood-fill area calculation
    // -------------------------------------------------------------------------

    _attemptCloseLoop(boundaryCells, vents) {
      const enclosed = this._computeEnclosedCells(boundaryCells);

      // Require at least 1 strictly interior cell so degenerate lines/bars are rejected
      if (enclosed.interior.length < 1) {
        const last = boundaryCells[boundaryCells.length - 1];
        this._triggerInvalid(last, "NO ENCLOSED AREA");
        return { action: "invalid", reason: "NO ENCLOSED AREA" };
      }

      const allLoopCells = [...boundaryCells, ...enclosed.interior];
      const cellArea = this.grid.metersPerCell * this.grid.metersPerCell;

      // Identify any geyser vents captured inside the completed loop
      const ventsCaptured = [];
      if (Array.isArray(vents)) {
        const loopIdSet = new Set(allLoopCells.map((c) => c.id));
        for (const vent of vents) {
          const ventCell = this.grid.getCell(vent.col, vent.row);
          if (ventCell && loopIdSet.has(ventCell.id)) {
            ventsCaptured.push(vent.id);
            this.capturedVentIds.add(vent.id);
          }
        }
      }

      // Claim walkable enclosed + boundary cells in GridSystem
      const claimable = allLoopCells.filter((c) => c.walkable);
      this.grid.setCellsClaimed(claimable, true);

      // Compute centroid for floating stamp label
      let sumX = 0;
      let sumY = 0;
      for (const c of allLoopCells) {
        sumX += c.cx;
        sumY += c.cy;
      }
      const cx = sumX / allLoopCells.length;
      const cy = sumY / allLoopCells.length;

      const areaSqM = allLoopCells.length * cellArea;
      const perimeterM = boundaryCells.length * this.grid.metersPerCell;

      const loopRecord = {
        id: `L-${this.completedLoops.length + 1}`,
        boundary: boundaryCells.slice(),
        interior: enclosed.interior.slice(),
        allCells: allLoopCells,
        areaSqM,
        perimeterM,
        ventsCaptured,
        centroid: { x: cx, y: cy },
        flash: 1.0,
        createdAt: this.time,
      };
      this.completedLoops.push(loopRecord);

      // Reset active open trace cleanly
      this.isTracing = false;
      this.traceSource = null;
      this.activePath = [];
      this.activeSet.clear();

      // Celebrate capture!
      const ventNote = ventsCaptured.length > 0 ? ` · ${ventsCaptured.join(", ")} ENCLOSED` : "";
      this.callouts.push({
        x: cx,
        y: cy,
        text: `+${areaSqM} m²${ventNote}`,
        color: ventsCaptured.length > 0 ? "#6cd6ce" : "#f0be7a",
        life: 0,
        duration: 2.3,
      });
      this._showToast(`LOOP COMPLETE · ${areaSqM} m² (${perimeterM}m PERIM)`, "success", 2.8);

      if (typeof this.onLoopComplete === "function") {
        this.onLoopComplete(loopRecord);
      }

      return { action: "closed", loop: loopRecord };
    }

    /**
     * Flood-fills from a 1-cell virtual border outside the grid treating
     * `boundaryCells` as impassable walls. Any cell NOT reachable from the
     * outside is strictly enclosed inside the completed loop.
     */
    _computeEnclosedCells(boundaryCells) {
      const cols = this.grid.cols;
      const rows = this.grid.rows;
      const padCols = cols + 2;
      const padRows = rows + 2;

      const wall = new Uint8Array(padCols * padRows);
      const outside = new Uint8Array(padCols * padRows);
      const idx = (pc, pr) => pr * padCols + pc;

      for (const c of boundaryCells) {
        wall[idx(c.col + 1, c.row + 1)] = 1;
      }

      const queue = [[0, 0]];
      outside[idx(0, 0)] = 1;
      let head = 0;

      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];

      while (head < queue.length) {
        const [pc, pr] = queue[head++];
        for (const [dx, dy] of dirs) {
          const nc = pc + dx;
          const nr = pr + dy;
          if (nc < 0 || nc >= padCols || nr < 0 || nr >= padRows) continue;
          const nIdx = idx(nc, nr);
          if (outside[nIdx] || wall[nIdx]) continue;
          outside[nIdx] = 1;
          queue.push([nc, nr]);
        }
      }

      const interior = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const pIdx = idx(c + 1, r + 1);
          if (!outside[pIdx] && !wall[pIdx]) {
            interior.push(this.grid.getCell(c, r));
          }
        }
      }

      return { interior };
    }

    // -------------------------------------------------------------------------
    // Feedback helpers
    // -------------------------------------------------------------------------

    _triggerInvalid(cell, reason) {
      this.invalidFlash = {
        cell,
        reason,
        timer: 0,
        duration: 0.7,
      };
      this._showToast(reason, "error", 1.7);
      if (typeof this.onInvalid === "function") {
        this.onInvalid(reason, cell);
      }
    }

    _showToast(text, tone = "info", duration = 2.0) {
      this.toast = { text, tone, timer: 0, duration };
    }

    getSummary() {
      return {
        isTracing: this.isTracing,
        pathLength: this.activePath.length,
        loopCount: this.completedLoops.length,
        capturedVents: this.capturedVentIds.size,
      };
    }

    update(dt) {
      this.time += dt;

      for (const loop of this.completedLoops) {
        if (loop.flash > 0) {
          loop.flash = Math.max(0, loop.flash - dt * 1.45);
        }
      }

      if (this.invalidFlash) {
        this.invalidFlash.timer += dt;
        if (this.invalidFlash.timer >= this.invalidFlash.duration) {
          this.invalidFlash = null;
        }
      }

      if (this.toast) {
        this.toast.timer += dt;
        if (this.toast.timer >= this.toast.duration) {
          this.toast = null;
        }
      }

      for (let i = this.callouts.length - 1; i >= 0; i--) {
        const co = this.callouts[i];
        co.life += dt;
        co.y -= 20 * dt;
        if (co.life >= co.duration) {
          this.callouts.splice(i, 1);
        }
      }
    }

    // -------------------------------------------------------------------------
    // Rendering
    // -------------------------------------------------------------------------

    renderBaseLayer(ctx) {
      this._drawCompletedLoopEffects(ctx);
      this._drawActivePath(ctx);
      this._drawInvalidFlash(ctx);
    }

    renderOverlayLayer(ctx) {
      this._drawLoopStamps(ctx);
      this._drawCallouts(ctx);
      this._drawToast(ctx);
    }

    _drawCompletedLoopEffects(ctx) {
      if (this.completedLoops.length === 0) return;

      ctx.save();
      for (const loop of this.completedLoops) {
        // Subtle animated brass flash immediately after capturing a territory
        if (loop.flash > 0.01) {
          ctx.fillStyle = `rgba(240, 204, 130, ${(loop.flash * 0.36).toFixed(3)})`;
          for (const c of loop.allCells) {
            ctx.fillRect(c.x + 1, c.y + 1, c.size - 2, c.size - 2);
          }
        }

        // Crisp subtle diagonal survey hatching across enclosed interior cells
        ctx.strokeStyle = "rgba(240, 190, 122, 0.14)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const c of loop.interior) {
          if (!c.playerClaimed && c.terrain !== "vent") continue;
          ctx.moveTo(c.x + 6, c.y + c.size - 6);
          ctx.lineTo(c.x + c.size - 6, c.y + 6);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawActivePath(ctx) {
      if (this.activePath.length === 0) return;

      const start = this.activePath[0];
      const len = this.activePath.length;

      ctx.save();

      // Tint each traced boundary cell
      for (let i = 0; i < len; i++) {
        const c = this.activePath[i];
        ctx.fillStyle = i === 0
          ? "rgba(108, 214, 206, 0.24)"
          : "rgba(240, 190, 122, 0.20)";
        ctx.fillRect(c.x + 2, c.y + 2, c.size - 4, c.size - 4);
      }

      // Luminous brass-amber centerline connecting traced cells
      if (len >= 2) {
        ctx.beginPath();
        ctx.moveTo(this.activePath[0].cx, this.activePath[0].cy);
        for (let i = 1; i < len; i++) {
          ctx.lineTo(this.activePath[i].cx, this.activePath[i].cy);
        }
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(240, 190, 122, 0.35)";
        ctx.lineWidth = 10;
        ctx.stroke();

        ctx.strokeStyle = "#f5c87d";
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }

      // Corner/node beads along path
      for (let i = 1; i < len; i++) {
        const c = this.activePath[i];
        ctx.fillStyle = i === len - 1 ? "#ffffff" : "#f0be7a";
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, i === len - 1 ? 4.5 : 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pulsing closure beacon ring on start cell
      const readyToClose = len >= 4;
      const pulse = 1 + Math.sin(this.time * (readyToClose ? 8 : 4)) * 0.14;
      ctx.strokeStyle = readyToClose ? "#6cd6ce" : "rgba(240, 190, 122, 0.85)";
      ctx.lineWidth = readyToClose ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.arc(start.cx, start.cy, 12 * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = readyToClose ? "#6cd6ce" : "#f0be7a";
      ctx.beginPath();
      ctx.arc(start.cx, start.cy, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    _drawInvalidFlash(ctx) {
      if (!this.invalidFlash) return;
      const { cell, timer, duration } = this.invalidFlash;
      if (!cell) return;

      const t = timer / duration;
      const alpha = (1 - t) * 0.88;
      const shake = Math.sin(timer * 55) * (1 - t) * 3.5;

      ctx.save();
      ctx.translate(shake, 0);
      ctx.fillStyle = `rgba(232, 78, 62, ${(alpha * 0.35).toFixed(3)})`;
      ctx.fillRect(cell.x + 1, cell.y + 1, cell.size - 2, cell.size - 2);

      ctx.strokeStyle = `rgba(255, 112, 92, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(cell.x + 2, cell.y + 2, cell.size - 4, cell.size - 4);

      // Bold X cross
      ctx.beginPath();
      ctx.moveTo(cell.x + 11, cell.y + 11);
      ctx.lineTo(cell.x + cell.size - 11, cell.y + cell.size - 11);
      ctx.moveTo(cell.x + cell.size - 11, cell.y + 11);
      ctx.lineTo(cell.x + 11, cell.y + cell.size - 11);
      ctx.stroke();
      ctx.restore();
    }

    _drawLoopStamps(ctx) {
      if (this.completedLoops.length === 0) return;

      ctx.save();
      ctx.font = '700 10px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      for (const loop of this.completedLoops) {
        const label =
          loop.ventsCaptured.length > 0
            ? `${loop.areaSqM} m² ★`
            : `${loop.areaSqM} m²`;
        const w = Math.max(54, ctx.measureText(label).width + 16);
        const { x, y } = loop.centroid;

        ctx.fillStyle = "rgba(10, 18, 25, 0.80)";
        ctx.strokeStyle =
          loop.ventsCaptured.length > 0
            ? "rgba(108, 214, 206, 0.68)"
            : "rgba(240, 190, 122, 0.56)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(x - w * 0.5, y - 10, w, 20, 999);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = loop.ventsCaptured.length > 0 ? "#6cd6ce" : "#f0be7a";
        ctx.fillText(label, x, y + 0.5);
      }
      ctx.restore();
    }

    _drawCallouts(ctx) {
      ctx.save();
      ctx.font = '700 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      for (const co of this.callouts) {
        const t = co.life / co.duration;
        const alpha = Math.max(0, 1 - t * t);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = "rgba(6, 12, 18, 0.85)";
        ctx.fillText(co.text, co.x + 1, co.y + 1);
        ctx.fillStyle = co.color;
        ctx.fillText(co.text, co.x, co.y);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    _drawToast(ctx) {
      if (!this.toast) return;
      const { text, tone, timer, duration } = this.toast;
      const fadeIn = Math.min(1, timer / 0.14);
      const fadeOut = Math.min(1, (duration - timer) / 0.25);
      const alpha = Math.max(0, Math.min(fadeIn, fadeOut));

      let border = "rgba(217, 160, 91, 0.55)";
      let fg = "#f0be7a";
      if (tone === "error") {
        border = "rgba(255, 112, 92, 0.78)";
        fg = "#ff9d8c";
      } else if (tone === "success") {
        border = "rgba(108, 214, 206, 0.78)";
        fg = "#6cd6ce";
      } else if (tone === "muted") {
        border = "rgba(152, 174, 185, 0.42)";
        fg = "#b8cbd4";
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      const w = ctx.measureText(text).width + 26;
      const cx = (this.field.LEFT + this.field.RIGHT) * 0.5;
      const y = this.field.TOP + 22;

      ctx.fillStyle = "rgba(9, 16, 22, 0.9)";
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(cx - w * 0.5, y - 13, w, 26, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, cx, y + 0.5);
      ctx.restore();
    }
  }

  GP.BoundaryTracker = BoundaryTracker;
})(window);
