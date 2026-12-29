(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  function hexToRgba(hex, alpha) {
    const clean = (hex || "#4db8b0").replace("#", "");
    const value = parseInt(clean, 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  /**
   * Manages the coordinate-based survey grid, individual grid cells,
   * territory ownership & boundary contours, hover/selection highlighting,
   * and grid-based movement calculations (step, Dijkstra reach, A* path).
   */
  class GridSystem {
    constructor(fieldConfig) {
      this.field = fieldConfig;
      this.left = fieldConfig.LEFT;
      this.top = fieldConfig.TOP;
      this.cols = fieldConfig.COLS;
      this.rows = fieldConfig.ROWS;
      this.cellSize = fieldConfig.CELL_SIZE;
      this.majorEvery = fieldConfig.MAJOR_EVERY || 4;
      this.metersPerCell = fieldConfig.METERS_PER_CELL || 2;
      this.moveRange = fieldConfig.MOVE_RANGE || 4;

      this.width = this.cols * this.cellSize;
      this.height = this.rows * this.cellSize;
      this.right = this.left + this.width;
      this.bottom = this.top + this.height;

      // 2D array indexed as cells[row][col]
      this.cells = [];
      this.territories = new Map(); // id -> { id, label, color, borderColor, cellCount, dashed }

      // Interaction & visualization state
      this.hoveredCell = null;
      this.selectedCell = null;
      this.reachable = new Map(); // "col,row" -> { cell, cost, parent }
      this.previewPath = [];
      this.previewPathCost = 0;
      this.showOverlay = true;
      this.showTerritories = true;
      this.showMarker = true;

      // Animated surveyor marker position on the grid
      this.marker = {
        col: 1,
        row: Math.floor(this.rows * 0.5),
        renderX: 0,
        renderY: 0,
        targetX: 0,
        targetY: 0,
        moveQueue: [],
      };

      this._initCells();
      this._snapMarkerToCell(this.marker.col, this.marker.row);
    }

    _initCells() {
      this.cells = [];
      const areaSqM = this.metersPerCell * this.metersPerCell;

      for (let row = 0; row < this.rows; row++) {
        const rowArr = [];
        for (let col = 0; col < this.cols; col++) {
          const x = this.left + col * this.cellSize;
          const y = this.top + row * this.cellSize;
          rowArr.push({
            col,
            row,
            id: this.cellLabel(col, row),
            x,
            y,
            cx: x + this.cellSize * 0.5,
            cy: y + this.cellSize * 0.5,
            size: this.cellSize,
            terrain: "normal", // "normal" | "pool" | "vent" | "rim" | "thermal"
            territory: null,
            playerClaimed: false,
            temperature: 28,
            elevation: 0,
            walkable: true,
            cost: 1,
            areaSqM,
          });
        }
        this.cells.push(rowArr);
      }
    }

    resetForLevel(level, vents, pools) {
      this._initCells();
      this.territories.clear();
      this.hoveredCell = null;
      this.previewPath = [];
      this.previewPathCost = 0;

      const ambientTemp = Math.max(24, Math.round((level.tempC || 80) * 0.34));

      // Register player survey territory style
      this.territories.set("player", {
        id: "player",
        label: "SURVEYED",
        color: "rgba(240, 190, 122, 0.22)",
        borderColor: "#f0be7a",
        dashed: false,
        cellCount: 0,
      });

      // Distinct warm/cool geothermal territory colors per vent
      const ventPalette = [
        level.accent || "#4db8b0",
        "#e89b4a",
        "#63b3ed",
        "#e06c5c",
        "#9fd36b",
        "#d896f2",
      ];

      vents.forEach((vent, idx) => {
        const tid = vent.id;
        const accent = ventPalette[idx % ventPalette.length];
        this.territories.set(tid, {
          id: tid,
          label: tid,
          color: hexToRgba(accent, 0.14),
          borderColor: hexToRgba(accent, 0.85),
          dashed: true,
          cellCount: 0,
        });
      });

      // Evaluate terrain, temperature, walkability, and vent territories per cell
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          const cell = this.cells[row][col];

          // Base gentle elevation wave across the basin
          cell.elevation = Number(
            (
              1.4 +
              Math.sin(col * 0.32 + (level.seed || 1) * 0.05) * 0.7 +
              Math.cos(row * 0.45) * 0.5
            ).toFixed(1)
          );

          // Temperature and territory ownership from nearest vent
          let bestDist = Infinity;
          let nearestVent = null;
          let heatSum = 0;

          for (const vent of vents) {
            const dCells = this.euclideanDistance(cell, { col: vent.col, row: vent.row });
            if (dCells < bestDist) {
              bestDist = dCells;
              nearestVent = vent;
            }
            heatSum += Math.max(0, 1 - dCells / 6.5);
          }

          cell.temperature = Math.round(
            ambientTemp + Math.min(1.15, heatSum) * ((level.tempC || 90) - ambientTemp)
          );

          if (nearestVent) {
            if (bestDist < 0.2) {
              cell.terrain = "vent";
              cell.walkable = false;
              cell.cost = Infinity;
              cell.territory = nearestVent.id;
            } else if (bestDist <= 1.45) {
              cell.terrain = "rim";
              cell.cost = 1.5;
              cell.territory = nearestVent.id;
            } else if (bestDist <= 2.35) {
              cell.terrain = "thermal";
              cell.cost = 1.25;
              cell.territory = nearestVent.id;
            }
          }

          // Check runoff pool overlap
          if (cell.terrain === "normal") {
            for (const pool of pools) {
              const dx = cell.cx - pool.x;
              const dy = cell.cy - pool.y;
              const norm =
                (dx * dx) / Math.max(1, pool.rx * pool.rx) +
                (dy * dy) / Math.max(1, pool.ry * pool.ry);
              if (norm <= 1.0) {
                cell.terrain = "pool";
                cell.cost = 2;
                break;
              }
            }
          }
        }
      }

      this._recountTerritories();

      // Place the surveyor marker on a clean, open cell on the left side of the field
      let startCol = 1;
      let startRow = Math.floor(this.rows * 0.5);
      outer: for (let c = 1; c < Math.min(6, this.cols); c++) {
        for (let r = 2; r < this.rows - 2; r++) {
          const candidate = this.getCell(c, r);
          if (candidate && candidate.walkable && candidate.terrain === "normal") {
            startCol = c;
            startRow = r;
            break outer;
          }
        }
      }

      this._snapMarkerToCell(startCol, startRow);
      this.marker.moveQueue = [];
      this.selectedCell = this.getCell(startCol, startRow);
      this._recomputeReachable();
    }

    _recountTerritories() {
      for (const t of this.territories.values()) {
        t.cellCount = 0;
      }
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          const cell = this.cells[row][col];
          const activeId = this._getEffectiveTerritory(cell);
          if (activeId && this.territories.has(activeId)) {
            this.territories.get(activeId).cellCount += 1;
          }
        }
      }
    }

    _getEffectiveTerritory(cell) {
      if (!cell) return null;
      return cell.playerClaimed ? "player" : cell.territory;
    }

    _snapMarkerToCell(col, row) {
      const cell = this.getCell(col, row);
      if (!cell) return;
      this.marker.col = col;
      this.marker.row = row;
      this.marker.renderX = cell.cx;
      this.marker.renderY = cell.cy;
      this.marker.targetX = cell.cx;
      this.marker.targetY = cell.cy;
    }

    // -------------------------------------------------------------------------
    // Coordinate conversion & lookup helpers
    // -------------------------------------------------------------------------

    cellLabel(col, row) {
      // A..X columns, 1..12 rows
      return `${String.fromCharCode(65 + col)}${row + 1}`;
    }

    isInBounds(col, row) {
      return col >= 0 && col < this.cols && row >= 0 && row < this.rows;
    }

    getCell(col, row) {
      if (!this.isInBounds(col, row)) {
        return null;
      }
      return this.cells[row][col];
    }

    worldToCell(wx, wy) {
      if (wx < this.left || wx >= this.right || wy < this.top || wy >= this.bottom) {
        return null;
      }
      const col = Math.floor((wx - this.left) / this.cellSize);
      const row = Math.floor((wy - this.top) / this.cellSize);
      return this.getCell(col, row);
    }

    cellToWorld(col, row) {
      return {
        x: this.left + (col + 0.5) * this.cellSize,
        y: this.top + (row + 0.5) * this.cellSize,
      };
    }

    cellRect(col, row) {
      return {
        x: this.left + col * this.cellSize,
        y: this.top + row * this.cellSize,
        w: this.cellSize,
        h: this.cellSize,
      };
    }

    getNeighbors(col, row, includeDiagonals = false) {
      const dirs = includeDiagonals
        ? [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
          ]
        : [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
      const out = [];
      for (const [dx, dy] of dirs) {
        const c = this.getCell(col + dx, row + dy);
        if (c) {
          out.push(c);
        }
      }
      return out;
    }

    // -------------------------------------------------------------------------
    // Grid-based movement & distance calculations
    // -------------------------------------------------------------------------

    manhattanDistance(a, b) {
      return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
    }

    chebyshevDistance(a, b) {
      return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
    }

    euclideanDistance(a, b) {
      return Math.hypot(a.col - b.col, a.row - b.row);
    }

    getCellKey(col, row) {
      return `${col},${row}`;
    }

    /**
     * Dijkstra flood fill computing all cells reachable from (startCol, startRow)
     * within maxCost, respecting terrain movement cost and blocked vent cells.
     */
    getReachableCells(startCol, startRow, maxCost = this.moveRange) {
      const start = this.getCell(startCol, startRow);
      const result = new Map();
      if (!start) return result;

      const open = [{ cell: start, cost: 0 }];
      result.set(this.getCellKey(start.col, start.row), {
        cell: start,
        cost: 0,
        parent: null,
      });

      while (open.length > 0) {
        open.sort((a, b) => a.cost - b.cost);
        const current = open.shift();
        const curKey = this.getCellKey(current.cell.col, current.cell.row);
        const best = result.get(curKey);
        if (best && current.cost > best.cost) continue;

        for (const nb of this.getNeighbors(current.cell.col, current.cell.row, false)) {
          if (!nb.walkable) continue;
          const nextCost = Number((current.cost + nb.cost).toFixed(2));
          if (nextCost > maxCost) continue;

          const nbKey = this.getCellKey(nb.col, nb.row);
          const prev = result.get(nbKey);
          if (!prev || nextCost < prev.cost) {
            result.set(nbKey, { cell: nb, cost: nextCost, parent: curKey });
            open.push({ cell: nb, cost: nextCost });
          }
        }
      }

      return result;
    }

    /**
     * A* shortest path on the 4-connected survey grid honoring terrain cost
     * and non-walkable geyser vent throat cells.
     */
    findPath(startCol, startRow, goalCol, goalRow) {
      const start = this.getCell(startCol, startRow);
      const goal = this.getCell(goalCol, goalRow);
      if (!start || !goal || !goal.walkable) {
        return { path: [], cost: Infinity, meters: Infinity };
      }
      if (start.col === goal.col && start.row === goal.row) {
        return { path: [start], cost: 0, meters: 0 };
      }

      const startKey = this.getCellKey(start.col, start.row);
      const goalKey = this.getCellKey(goal.col, goal.row);

      const open = [startKey];
      const cameFrom = new Map();
      const gScore = new Map([[startKey, 0]]);
      const fScore = new Map([[startKey, this.manhattanDistance(start, goal)]]);
      const closed = new Set();

      while (open.length > 0) {
        let bestIdx = 0;
        let bestF = fScore.get(open[0]) ?? Infinity;
        for (let i = 1; i < open.length; i++) {
          const f = fScore.get(open[i]) ?? Infinity;
          if (f < bestF) {
            bestF = f;
            bestIdx = i;
          }
        }

        const currentKey = open.splice(bestIdx, 1)[0];
        if (currentKey === goalKey) {
          const path = [];
          let k = currentKey;
          while (k) {
            const [c, r] = k.split(",").map(Number);
            path.unshift(this.getCell(c, r));
            k = cameFrom.get(k);
          }
          const totalCost = Number((gScore.get(goalKey) || 0).toFixed(2));
          return {
            path,
            cost: totalCost,
            meters: (path.length - 1) * this.metersPerCell,
          };
        }

        closed.add(currentKey);
        const [cc, cr] = currentKey.split(",").map(Number);

        for (const nb of this.getNeighbors(cc, cr, false)) {
          const nbKey = this.getCellKey(nb.col, nb.row);
          if (closed.has(nbKey) || !nb.walkable) continue;

          const tentativeG = (gScore.get(currentKey) ?? Infinity) + nb.cost;
          if (tentativeG < (gScore.get(nbKey) ?? Infinity)) {
            cameFrom.set(nbKey, currentKey);
            gScore.set(nbKey, tentativeG);
            fScore.set(nbKey, tentativeG + this.manhattanDistance(nb, goal));
            if (!open.includes(nbKey)) {
              open.push(nbKey);
            }
          }
        }
      }

      return { path: [], cost: Infinity, meters: Infinity };
    }

    _recomputeReachable() {
      this.reachable = this.getReachableCells(this.marker.col, this.marker.row, this.moveRange);
      this._updatePreviewPath();
    }

    _updatePreviewPath() {
      if (!this.hoveredCell || !this.hoveredCell.walkable) {
        this.previewPath = [];
        this.previewPathCost = 0;
        return;
      }
      const key = this.getCellKey(this.hoveredCell.col, this.hoveredCell.row);
      if (this.reachable.has(key) && (this.hoveredCell.col !== this.marker.col || this.hoveredCell.row !== this.marker.row)) {
        const res = this.findPath(
          this.marker.col,
          this.marker.row,
          this.hoveredCell.col,
          this.hoveredCell.row
        );
        this.previewPath = res.path;
        this.previewPathCost = res.cost;
      } else {
        this.previewPath = [];
        this.previewPathCost = 0;
      }
    }

    // -------------------------------------------------------------------------
    // Player / pointer interaction API
    // -------------------------------------------------------------------------

    setPointerWorld(wx, wy) {
      const next = this.worldToCell(wx, wy);
      const changed = next !== this.hoveredCell;
      this.hoveredCell = next;
      if (changed) {
        this._updatePreviewPath();
      }
      return changed;
    }

    stepMarker(dx, dy) {
      const targetCol = this.marker.col + dx;
      const targetRow = this.marker.row + dy;
      const target = this.getCell(targetCol, targetRow);
      if (!target || !target.walkable) {
        return false;
      }
      this.marker.moveQueue = [];
      this.marker.col = target.col;
      this.marker.row = target.row;
      this.marker.targetX = target.cx;
      this.marker.targetY = target.cy;
      this.selectedCell = target;
      this._recomputeReachable();
      return true;
    }

    handleClickWorld(wx, wy, toggleClaim = false) {
      const cell = this.worldToCell(wx, wy);
      if (!cell) {
        return { action: "none" };
      }

      if (toggleClaim && cell.walkable) {
        cell.playerClaimed = !cell.playerClaimed;
        this._recountTerritories();
        return { action: "claim", cell };
      }

      this.selectedCell = cell;
      if (!cell.walkable) {
        return { action: "blocked", cell };
      }

      const key = this.getCellKey(cell.col, cell.row);
      if (cell.col === this.marker.col && cell.row === this.marker.row) {
        return { action: "select", cell };
      }

      // Move smoothly along A* shortest path when clicking a reachable cell
      if (this.reachable.has(key)) {
        const res = this.findPath(this.marker.col, this.marker.row, cell.col, cell.row);
        if (res.path.length > 1) {
          this.marker.moveQueue = res.path.slice(1);
          const next = this.marker.moveQueue.shift();
          this.marker.col = next.col;
          this.marker.row = next.row;
          this.marker.targetX = next.cx;
          this.marker.targetY = next.cy;
          this._recomputeReachable();
          return { action: "move", cell, path: res.path, cost: res.cost };
        }
      }

      return { action: "select", cell };
    }

    toggleClaimAtMarker() {
      const cell = this.getCell(this.marker.col, this.marker.row);
      if (!cell || !cell.walkable) return null;
      cell.playerClaimed = !cell.playerClaimed;
      this._recountTerritories();
      return cell;
    }

    setCellsClaimed(cells, claimed = true) {
      if (!Array.isArray(cells)) return 0;
      let changed = 0;
      for (const cell of cells) {
        if (!cell || !cell.walkable) continue;
        if (cell.playerClaimed !== claimed) {
          cell.playerClaimed = claimed;
          changed += 1;
        }
      }
      this._recountTerritories();
      return changed;
    }

    clearAllClaims() {
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          this.cells[row][col].playerClaimed = false;
        }
      }
      this._recountTerritories();
    }

    getPlayerAreaSqM() {
      const t = this.territories.get("player");
      return t ? t.cellCount * this.metersPerCell * this.metersPerCell : 0;
    }

    getStatusSummary() {
      const active = this.hoveredCell || this.selectedCell;
      const cellId = active ? active.id : "—";
      const area = this.getPlayerAreaSqM();
      return {
        hoveredId: this.hoveredCell ? this.hoveredCell.id : "—",
        markerId: this.cellLabel(this.marker.col, this.marker.row),
        activeId: cellId,
        claimedSqM: area,
      };
    }

    syncMarkerToWorld(wx, wy) {
      const cell = this.worldToCell(wx, wy);
      if (!cell) return false;
      this.marker.moveQueue = [];
      const changed = cell.col !== this.marker.col || cell.row !== this.marker.row;
      this.marker.col = cell.col;
      this.marker.row = cell.row;
      this.marker.renderX = cell.cx;
      this.marker.renderY = cell.cy;
      this.marker.targetX = cell.cx;
      this.marker.targetY = cell.cy;
      if (changed) {
        this.selectedCell = cell;
        this._recomputeReachable();
      }
      return changed;
    }

    toggleOverlay() {
      this.showOverlay = !this.showOverlay;
      return this.showOverlay;
    }

    update(dt) {
      // Smoothly interpolate surveyor marker across queued path cells
      const speed = 13;
      const ease = Math.min(1, dt * speed);
      this.marker.renderX += (this.marker.targetX - this.marker.renderX) * ease;
      this.marker.renderY += (this.marker.targetY - this.marker.renderY) * ease;

      const dist = Math.hypot(
        this.marker.targetX - this.marker.renderX,
        this.marker.targetY - this.marker.renderY
      );
      if (dist < 2.2 && this.marker.moveQueue.length > 0) {
        const next = this.marker.moveQueue.shift();
        this.marker.col = next.col;
        this.marker.row = next.row;
        this.marker.targetX = next.cx;
        this.marker.targetY = next.cy;
        this._recomputeReachable();
      }
    }

    // -------------------------------------------------------------------------
    // Rendering
    // -------------------------------------------------------------------------

    renderBaseLayer(ctx, time) {
      if (!this.showOverlay) {
        return;
      }

      // 1. Subtle individual cell grid lines
      this._drawCellGrid(ctx);

      // 2. Territory shading fills & crisp outer boundary contours
      if (this.showTerritories) {
        this._drawTerritoryFills(ctx);
        this._drawTerritoryBoundaries(ctx);
      }

      // 3. Reachable movement range shading around active surveyor marker
      this._drawReachableCells(ctx);

      // 4. Hovered cell & row/col subtle crosshair highlight
      this._drawHoveredHighlight(ctx, time);

      // 5. Selected cell corner highlight
      this._drawSelectedHighlight(ctx, time);

      // 6. A* shortest-path preview trail
      this._drawPreviewPath(ctx, time);

      // 7. Animated brass surveyor marker (hidden when full PlanimeterRig is active)
      if (this.showMarker) {
        this._drawMarker(ctx, time);
      }
    }

    renderOverlayLayer(ctx) {
      if (!this.showOverlay) {
        return;
      }
      this._drawCellTooltip(ctx);
      this._drawAreaCounterPill(ctx);
    }

    _drawCellGrid(ctx) {
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = "rgba(182, 214, 224, 0.11)";
      ctx.lineWidth = 1;
      for (let col = 0; col <= this.cols; col++) {
        const x = this.left + col * this.cellSize + 0.5;
        ctx.moveTo(x, this.top);
        ctx.lineTo(x, this.bottom);
      }
      for (let row = 0; row <= this.rows; row++) {
        const y = this.top + row * this.cellSize + 0.5;
        ctx.moveTo(this.left, y);
        ctx.lineTo(this.right, y);
      }
      ctx.stroke();

      // Major coordinate lines every 4 cells
      ctx.beginPath();
      ctx.strokeStyle = "rgba(217, 160, 91, 0.22)";
      ctx.lineWidth = 1.2;
      for (let col = 0; col <= this.cols; col += this.majorEvery) {
        const x = this.left + col * this.cellSize + 0.5;
        ctx.moveTo(x, this.top);
        ctx.lineTo(x, this.bottom);
      }
      for (let row = 0; row <= this.rows; row += this.majorEvery) {
        const y = this.top + row * this.cellSize + 0.5;
        ctx.moveTo(this.left, y);
        ctx.lineTo(this.right, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    _drawTerritoryFills(ctx) {
      ctx.save();
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          const cell = this.cells[row][col];
          const tid = this._getEffectiveTerritory(cell);
          if (!tid) continue;
          const t = this.territories.get(tid);
          if (!t) continue;
          ctx.fillStyle = t.color;
          ctx.fillRect(cell.x + 1, cell.y + 1, cell.size - 2, cell.size - 2);
        }
      }
      ctx.restore();
    }

    /**
     * Draws only outer boundary edges where adjacent cells belong to different
     * territories, producing crisp merged territory contour polygons.
     */
    _drawTerritoryBoundaries(ctx) {
      ctx.save();
      ctx.lineCap = "round";

      for (const [tid, t] of this.territories.entries()) {
        if (t.cellCount === 0) continue;

        ctx.beginPath();
        for (let row = 0; row < this.rows; row++) {
          for (let col = 0; col < this.cols; col++) {
            const cell = this.cells[row][col];
            if (this._getEffectiveTerritory(cell) !== tid) continue;

            const north = this.getCell(col, row - 1);
            const south = this.getCell(col, row + 1);
            const west = this.getCell(col - 1, row);
            const east = this.getCell(col + 1, row);

            const pad = 1.5;
            if (!north || this._getEffectiveTerritory(north) !== tid) {
              ctx.moveTo(cell.x + pad, cell.y + pad);
              ctx.lineTo(cell.x + cell.size - pad, cell.y + pad);
            }
            if (!south || this._getEffectiveTerritory(south) !== tid) {
              ctx.moveTo(cell.x + pad, cell.y + cell.size - pad);
              ctx.lineTo(cell.x + cell.size - pad, cell.y + cell.size - pad);
            }
            if (!west || this._getEffectiveTerritory(west) !== tid) {
              ctx.moveTo(cell.x + pad, cell.y + pad);
              ctx.lineTo(cell.x + pad, cell.y + cell.size - pad);
            }
            if (!east || this._getEffectiveTerritory(east) !== tid) {
              ctx.moveTo(cell.x + cell.size - pad, cell.y + pad);
              ctx.lineTo(cell.x + cell.size - pad, cell.y + cell.size - pad);
            }
          }
        }

        ctx.strokeStyle = t.borderColor;
        ctx.lineWidth = tid === "player" ? 2.6 : 2.0;
        if (t.dashed) {
          ctx.setLineDash([6, 4]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.stroke();
      }

      ctx.setLineDash([]);
      ctx.restore();
    }

    _drawReachableCells(ctx) {
      if (this.reachable.size <= 1) return;

      ctx.save();
      for (const entry of this.reachable.values()) {
        const c = entry.cell;
        if (c.col === this.marker.col && c.row === this.marker.row) continue;

        ctx.fillStyle = "rgba(108, 214, 206, 0.085)";
        ctx.fillRect(c.x + 2, c.y + 2, c.size - 4, c.size - 4);

        ctx.fillStyle = "rgba(108, 214, 206, 0.34)";
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawHoveredHighlight(ctx, time) {
      const c = this.hoveredCell;
      if (!c) return;

      ctx.save();

      // Subtle row & column guide lines
      ctx.fillStyle = "rgba(240, 190, 122, 0.045)";
      ctx.fillRect(this.left, c.y, this.width, c.size);
      ctx.fillRect(c.x, this.top, c.size, this.height);

      // Highlight cell fill
      ctx.fillStyle = c.walkable
        ? "rgba(240, 190, 122, 0.16)"
        : "rgba(232, 92, 68, 0.22)";
      ctx.fillRect(c.x + 1, c.y + 1, c.size - 2, c.size - 2);

      // Crisp border
      const pulse = 0.72 + Math.sin(time * 6) * 0.2;
      ctx.strokeStyle = c.walkable
        ? `rgba(240, 190, 122, ${pulse.toFixed(3)})`
        : `rgba(232, 108, 80, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(c.x + 1.5, c.y + 1.5, c.size - 3, c.size - 3);

      // Subtle coordinate watermark inside empty hovered cell
      if (c.terrain !== "vent") {
        ctx.font = '700 10px ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.fillStyle = "rgba(255, 244, 222, 0.85)";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(c.id, c.cx, c.cy);
      }

      ctx.restore();
    }

    _drawSelectedHighlight(ctx, time) {
      const c = this.selectedCell;
      if (!c) return;

      ctx.save();
      const s = 9;
      const x1 = c.x + 2;
      const y1 = c.y + 2;
      const x2 = c.x + c.size - 2;
      const y2 = c.y + c.size - 2;
      const alpha = 0.78 + Math.sin(time * 4) * 0.18;

      ctx.strokeStyle = `rgba(108, 214, 206, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x1, y1 + s);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1 + s, y1);
      // Top-right
      ctx.moveTo(x2 - s, y1);
      ctx.lineTo(x2, y1);
      ctx.lineTo(x2, y1 + s);
      // Bottom-left
      ctx.moveTo(x1, y2 - s);
      ctx.lineTo(x1, y2);
      ctx.lineTo(x1 + s, y2);
      // Bottom-right
      ctx.moveTo(x2 - s, y2);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x2, y2 - s);
      ctx.stroke();
      ctx.restore();
    }

    _drawPreviewPath(ctx, time) {
      if (this.previewPath.length < 2) return;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(this.previewPath[0].cx, this.previewPath[0].cy);
      for (let i = 1; i < this.previewPath.length; i++) {
        ctx.lineTo(this.previewPath[i].cx, this.previewPath[i].cy);
      }
      ctx.strokeStyle = "rgba(240, 190, 122, 0.85)";
      ctx.lineWidth = 2.8;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -time * 24;
      ctx.stroke();
      ctx.setLineDash([]);

      // Node dots along path
      for (let i = 1; i < this.previewPath.length; i++) {
        const node = this.previewPath[i];
        ctx.fillStyle = i === this.previewPath.length - 1 ? "#f0be7a" : "#6cd6ce";
        ctx.beginPath();
        ctx.arc(node.cx, node.cy, i === this.previewPath.length - 1 ? 5 : 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawMarker(ctx, time) {
      const mx = this.marker.renderX;
      const my = this.marker.renderY;
      const pulse = 1 + Math.sin(time * 4.5) * 0.08;

      ctx.save();
      ctx.translate(mx, my);

      // Soft beacon glow
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 20 * pulse);
      glow.addColorStop(0, "rgba(240, 190, 122, 0.45)");
      glow.addColorStop(1, "rgba(240, 190, 122, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 20 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Brass surveyor diamond marker
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = "#142029";
      ctx.strokeStyle = "#f0be7a";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.rect(-8, -8, 16, 16);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#6cd6ce";
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    _drawCellTooltip(ctx) {
      const c = this.hoveredCell;
      if (!c) return;

      const terr = this._getEffectiveTerritory(c) || "OPEN";
      const pathText =
        this.previewPath.length > 1
          ? `  ·  ${(this.previewPath.length - 1) * this.metersPerCell}m (C:${this.previewPathCost})`
          : "";
      const line1 = `${c.id} · ${c.terrain.toUpperCase()} · ${c.temperature}°C`;
      const line2 = c.walkable
        ? `ZONE: ${terr}  ·  COST ${c.cost}${pathText}`
        : `ZONE: ${terr}  ·  BLOCKED VENT`;

      const boxW = Math.max(198, Math.max(line1.length, line2.length) * 6.8 + 18);
      const boxH = 42;
      let bx = c.x + c.size + 10;
      let by = c.y - 6;

      if (bx + boxW > this.right + 16) {
        bx = c.x - boxW - 10;
      }
      if (by + boxH > this.bottom + 14) {
        by = this.bottom - boxH + 6;
      }
      if (by < this.top - 4) {
        by = this.top + 4;
      }

      ctx.save();
      ctx.fillStyle = "rgba(9, 16, 22, 0.88)";
      ctx.strokeStyle = "rgba(217, 160, 91, 0.45)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 10.5px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = "#f0be7a";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(line1, bx + 10, by + 8);

      ctx.font = '600 10px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = "rgba(214, 232, 238, 0.9)";
      ctx.fillText(line2, bx + 10, by + 23);
      ctx.restore();
    }

    _drawAreaCounterPill(ctx) {
      const area = this.getPlayerAreaSqM();
      const markerLabel = this.cellLabel(this.marker.col, this.marker.row);
      const targetText = this.targetAreaLabel ? ` / ${this.targetAreaLabel}` : "";
      const modeText = this.tracingActive ? "TRACING ON" : "Space Trace";
      const text = `CELL ${markerLabel}  ·  TRACED ${area} m²${targetText}  ·  ${modeText}  ·  Drag Draw  ·  C Cancel`;

      ctx.save();
      ctx.font = '600 10.5px ui-monospace, "Cascadia Mono", Consolas, monospace';
      const w = ctx.measureText(text).width + 24;
      const x = this.left + (this.width - w) * 0.5;
      const y = this.bottom + 36;

      ctx.fillStyle = "rgba(10, 18, 25, 0.78)";
      ctx.strokeStyle = this.tracingActive
        ? "rgba(240, 190, 122, 0.65)"
        : "rgba(141, 180, 196, 0.24)";
      ctx.lineWidth = this.tracingActive ? 1.4 : 1;
      ctx.beginPath();
      ctx.roundRect(x, y, w, 24, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = this.tracingActive ? "#f0be7a" : "rgba(222, 236, 242, 0.88)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x + w * 0.5, y + 12.5);
      ctx.restore();
    }
  }

  GP.GridSystem = GridSystem;
})(window);
