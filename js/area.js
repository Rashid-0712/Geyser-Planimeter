(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Performs accurate grid-based territory area calculations, Shoelace
   * centerline cross-checking, target-area comparison, and survey grading
   * (with zero double-counting across overlapping loops).
   */
  class AreaCalculator {
    constructor(fieldConfig) {
      this.field = fieldConfig || { METERS_PER_CELL: 2, CELL_SIZE: 44 };
      this.metersPerCell = this.field.METERS_PER_CELL || 2;
      this.cellAreaSqM = this.metersPerCell * this.metersPerCell;
    }

    parseTargetArea(level) {
      if (!level) return 140;
      if (typeof level.targetAreaSqM === "number" && level.targetAreaSqM > 0) {
        return level.targetAreaSqM;
      }
      const match = String(level.targetArea || "140").match(/(\d+(\.\d+)?)/);
      return match ? Number(match[1]) : 140;
    }

    getTolerance(level) {
      if (level && typeof level.toleranceSqM === "number" && level.toleranceSqM > 0) {
        return level.toleranceSqM;
      }
      const target = this.parseTargetArea(level);
      // Round ~10% tolerance to the nearest 4 m² cell step (minimum ±12 m²)
      return Math.max(12, Math.round((target * 0.1) / this.cellAreaSqM) * this.cellAreaSqM);
    }

    /**
     * Exact polygon area enclosed by an ordered sequence of grid cells using
     * the Shoelace formula (converted from cell units into square meters).
     */
    computeShoelaceAreaSqM(orderedCells) {
      if (!Array.isArray(orderedCells) || orderedCells.length < 3) {
        return 0;
      }
      let sum = 0;
      const n = orderedCells.length;
      for (let i = 0; i < n; i++) {
        const a = orderedCells[i];
        const b = orderedCells[(i + 1) % n];
        sum += a.col * b.row - b.col * a.row;
      }
      const areaInCells = Math.abs(sum) * 0.5;
      return Number((areaInCells * this.cellAreaSqM).toFixed(1));
    }

    /**
     * Computes exact area metrics for a single closed boundary loop.
     */
    evaluateLoop(boundaryCells, interiorCells) {
      const uniqueMap = new Map();
      for (const c of boundaryCells || []) {
        if (c && c.id) uniqueMap.set(c.id, c);
      }
      for (const c of interiorCells || []) {
        if (c && c.id) uniqueMap.set(c.id, c);
      }

      const uniqueCells = Array.from(uniqueMap.values());
      const boundaryCount = (boundaryCells || []).length;
      const interiorCount = (interiorCells || []).length;
      const totalCells = uniqueCells.length;

      const gridAreaSqM = totalCells * this.cellAreaSqM;
      const shoelaceAreaSqM = this.computeShoelaceAreaSqM(boundaryCells);
      const perimeterM = boundaryCount * this.metersPerCell;

      const compactness =
        perimeterM > 0
          ? Number(Math.min(1, (4 * Math.PI * gridAreaSqM) / (perimeterM * perimeterM)).toFixed(2))
          : 0;

      return {
        boundaryCount,
        interiorCount,
        totalCells,
        gridAreaSqM,
        shoelaceAreaSqM,
        perimeterM,
        compactness,
      };
    }

    /**
     * Computes the exact union area across all completed loops (preventing
     * double-counting of overlapping cells) and compares against the target.
     */
    evaluateTotal(completedLoops, level) {
      const targetSqM = this.parseTargetArea(level);
      const toleranceSqM = this.getTolerance(level);
      const totalVentsInLevel = level && level.vents ? level.vents : 0;

      const uniqueAll = new Map();
      const uniqueBoundary = new Map();
      const uniqueInterior = new Map();
      const capturedVents = new Set();
      let shoelaceSumSqM = 0;

      for (const loop of completedLoops || []) {
        for (const c of loop.boundary || []) {
          if (c && c.id) {
            uniqueBoundary.set(c.id, c);
            uniqueAll.set(c.id, c);
          }
        }
        for (const c of loop.interior || []) {
          if (c && c.id) {
            uniqueInterior.set(c.id, c);
            uniqueAll.set(c.id, c);
          }
        }
        for (const vid of loop.ventsCaptured || []) {
          capturedVents.add(vid);
        }
        if (typeof loop.shoelaceAreaSqM === "number") {
          shoelaceSumSqM += loop.shoelaceAreaSqM;
        } else if (Array.isArray(loop.boundary)) {
          shoelaceSumSqM += this.computeShoelaceAreaSqM(loop.boundary);
        }
      }

      let walkableCells = 0;
      let ventCells = 0;
      for (const c of uniqueAll.values()) {
        if (c.terrain === "vent" || !c.walkable) {
          ventCells += 1;
        } else {
          walkableCells += 1;
        }
      }

      const totalCells = uniqueAll.size;
      const totalAreaSqM = totalCells * this.cellAreaSqM;
      const walkableSqM = walkableCells * this.cellAreaSqM;
      const ventSqM = ventCells * this.cellAreaSqM;

      const deltaSqM = totalAreaSqM - targetSqM;
      const absDelta = Math.abs(deltaSqM);
      const ratio = targetSqM > 0 ? totalAreaSqM / targetSqM : 0;
      const accuracyPct =
        totalAreaSqM === 0
          ? 0
          : Math.max(0, Math.round((1 - absDelta / Math.max(targetSqM, 1)) * 100));

      let status = "IDLE";
      let passed = false;
      let rating = "—";
      let message = "Trace a closed loop to measure area.";

      if (totalAreaSqM > 0) {
        if (absDelta <= this.cellAreaSqM) {
          status = "SUCCESS_EXACT";
          passed = true;
          rating = "S · EXACT";
          message = "Dead-on calibration! Target area matched.";
        } else if (absDelta <= toleranceSqM) {
          status = "SUCCESS";
          passed = true;
          rating = accuracyPct >= 95 ? "A · VERIFIED" : "B · PASSED";
          message = "Target area reached within survey tolerance.";
        } else if (deltaSqM < -toleranceSqM) {
          status = "UNDER";
          passed = false;
          rating = "C · UNDER";
          message = `${Math.abs(deltaSqM)} m² short of the target zone.`;
        } else {
          status = "OVER";
          passed = false;
          rating = "C · OVER";
          message = `${deltaSqM} m² over target! Press X to clear & retry.`;
        }
      }

      return {
        totalCells,
        walkableCells,
        ventCells,
        uniqueBoundaryCount: uniqueBoundary.size,
        uniqueInteriorCount: uniqueInterior.size,
        totalAreaSqM,
        walkableSqM,
        ventSqM,
        shoelaceCheckSqM: Number(shoelaceSumSqM.toFixed(1)),
        targetSqM,
        toleranceSqM,
        deltaSqM,
        ratio,
        accuracyPct,
        status,
        passed,
        rating,
        message,
        ventsCaptured: capturedVents.size,
        totalVentsInLevel,
        loopCount: (completedLoops || []).length,
      };
    }

    formatDelta(deltaSqM) {
      if (deltaSqM > 0) return `+${deltaSqM} m²`;
      if (deltaSqM < 0) return `${deltaSqM} m²`;
      return `0 m²`;
    }
  }

  GP.AreaCalculator = AreaCalculator;
})(window);
