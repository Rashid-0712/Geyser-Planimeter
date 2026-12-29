(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Dual independent battery system for Geyser Planimeter:
   * - DRIVE cell: powers rig movement (drains while moving, regenerates while idle)
   * - TRACE cell: powers boundary tracking (drains while tracing, regenerates when idle)
   * Provides low/critical warning detection and crisp status snapshots for the HUD.
   */
  class BatterySystem {
    constructor(config) {
      this.cfg = config || GP.CONFIG.BATTERY;
      this.max = this.cfg.MAX || 100;
      this.lowThreshold = this.cfg.LOW_THRESHOLD || 25;
      this.criticalThreshold = this.cfg.CRITICAL_THRESHOLD || 10;

      this.drive = this._createCell("drive");
      this.trace = this._createCell("trace");

      this.onLowWarning = null; // callback(cellName, level)
      this.onDepleted = null; // callback(cellName)
    }

    _createCell(name) {
      return {
        name,
        level: this.max,
        draining: false,
        regenerating: false,
        low: false,
        critical: false,
        depleted: false,
        warnedLow: false,
        warnedCritical: false,
      };
    }

    reset() {
      this.drive = this._createCell("drive");
      this.trace = this._createCell("trace");
    }

    consumeTraceStep() {
      const cost = this.cfg.TRACE_DRAIN_PER_CELL || 1.5;
      this.trace.level = Math.max(0, this.trace.level - cost);
      this._updateFlags(this.trace);
      return this.trace.level > 0;
    }

    canMove() {
      return this.drive.level > 0.5;
    }

    canTrace() {
      return this.trace.level > 0.5;
    }

    canDash() {
      const cost = this.cfg.DASH_COST || 18;
      return this.drive.level >= cost;
    }

    consumeDash() {
      const cost = this.cfg.DASH_COST || 18;
      if (this.drive.level < cost) {
        return false;
      }
      this.drive.level = Math.max(0, this.drive.level - cost);
      this._updateFlags(this.drive);
      return true;
    }

    update(dt, state) {
      const s = state || {};
      const isMoving = Boolean(s.isMoving);
      const isPrecision = Boolean(s.isPrecision);
      const isTracing = Boolean(s.isTracing);
      const inPool = Boolean(s.inPool);

      // 1. Drive Battery (Mobility)
      if (isMoving) {
        let rate = this.cfg.DRIVE_DRAIN_PER_SEC || 9.5;
        if (isPrecision) {
          rate *= this.cfg.PRECISION_DRAIN_MULT || 1.35;
        }
        this.drive.level = Math.max(0, this.drive.level - rate * dt);
        this.drive.draining = true;
        this.drive.regenerating = false;
      } else {
        let regen = this.cfg.DRIVE_REGEN_PER_SEC || 14.0;
        if (inPool) {
          regen *= this.cfg.POOL_REGEN_BONUS || 1.25;
        }
        const prev = this.drive.level;
        this.drive.level = Math.min(this.max, this.drive.level + regen * dt);
        this.drive.draining = false;
        this.drive.regenerating = this.drive.level > prev;
      }
      this._updateFlags(this.drive);

      // 2. Trace Battery (Boundary Scanner)
      if (isTracing) {
        const rate = this.cfg.TRACE_DRAIN_PER_SEC || 11.5;
        this.trace.level = Math.max(0, this.trace.level - rate * dt);
        this.trace.draining = true;
        this.trace.regenerating = false;
      } else {
        let regen = this.cfg.TRACE_REGEN_PER_SEC || 16.0;
        if (inPool) {
          regen *= this.cfg.POOL_REGEN_BONUS || 1.25;
        }
        const prev = this.trace.level;
        this.trace.level = Math.min(this.max, this.trace.level + regen * dt);
        this.trace.draining = false;
        this.trace.regenerating = this.trace.level > prev;
      }
      this._updateFlags(this.trace);
    }

    _updateFlags(cell) {
      cell.low = cell.level <= this.lowThreshold;
      cell.critical = cell.level <= this.criticalThreshold;
      const wasDepleted = cell.depleted;
      cell.depleted = cell.level <= 0;

      if (cell.low && !cell.warnedLow) {
        cell.warnedLow = true;
        if (typeof this.onLowWarning === "function") {
          this.onLowWarning(cell.name, Math.round(cell.level));
        }
      } else if (cell.level > this.lowThreshold + 5) {
        cell.warnedLow = false;
      }

      if (cell.critical && !cell.warnedCritical) {
        cell.warnedCritical = true;
        if (typeof this.onLowWarning === "function") {
          this.onLowWarning(cell.name, Math.round(cell.level));
        }
      } else if (cell.level > this.criticalThreshold + 5) {
        cell.warnedCritical = false;
      }

      if (cell.depleted && !wasDepleted && typeof this.onDepleted === "function") {
        this.onDepleted(cell.name);
      }
    }

    getSnapshot() {
      return {
        drive: {
          pct: Math.round(this.drive.level),
          low: this.drive.low,
          critical: this.drive.critical,
          depleted: this.drive.depleted,
          draining: this.drive.draining,
          regenerating: this.drive.regenerating,
        },
        trace: {
          pct: Math.round(this.trace.level),
          low: this.trace.low,
          critical: this.trace.critical,
          depleted: this.trace.depleted,
          draining: this.trace.draining,
          regenerating: this.trace.regenerating,
        },
      };
    }
  }

  GP.BatterySystem = BatterySystem;
})(window);
