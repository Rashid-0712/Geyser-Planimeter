(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Lightweight guided tutorial for Level 1 (basin-01: Silica Terrace).
   * Walks new players through movement, dashing, boundary tracing,
   * and closing their first territory loop with clear visual feedback.
   */
  class TutorialManager {
    constructor() {
      this.steps = [
        {
          id: "move",
          title: "1 / 4 · DRIVE THE RIG",
          text: "Use WASD or Arrow keys to steer the brass planimeter rig.",
        },
        {
          id: "dash",
          title: "2 / 4 · HIGH-SPEED DASH",
          text: "Press E or F to dash quickly (uses DRIVE battery).",
        },
        {
          id: "trace",
          title: "3 / 4 · START TRACING",
          text: "Press Space / T (or Click & Drag on the grid) to start a boundary path.",
        },
        {
          id: "loop",
          title: "4 / 4 · CLOSE A LOOP",
          text: "Return to your starting marker to enclose a territory (Target: 140 m²).",
        },
      ];

      this.active = false;
      this.dismissed = false;
      this.completed = false;
      this.stepIndex = 0;
      this.onUpdate = null; // callback(snapshot)
      this.onStepComplete = null; // callback(stepId)
    }

    startForLevel(level) {
      this.dismissed = false;
      this.completed = false;
      this.stepIndex = 0;
      this.active = Boolean(level && level.id === "basin-01");
      this._emit();
    }

    skip() {
      this.dismissed = true;
      this.active = false;
      this._emit();
    }

    notifyEvent(eventName) {
      if (!this.active || this.dismissed || this.completed) {
        return false;
      }
      const current = this.steps[this.stepIndex];
      if (!current || current.id !== eventName) {
        return false;
      }

      if (typeof this.onStepComplete === "function") {
        this.onStepComplete(current.id);
      }

      this.stepIndex += 1;
      if (this.stepIndex >= this.steps.length) {
        this.completed = true;
        this.active = false;
      }
      this._emit();
      return true;
    }

    getSnapshot() {
      if (!this.active || this.dismissed || this.completed) {
        return { visible: false, stepIndex: this.stepIndex, total: this.steps.length, step: null };
      }
      return {
        visible: true,
        stepIndex: this.stepIndex,
        total: this.steps.length,
        step: this.steps[this.stepIndex],
      };
    }

    _emit() {
      if (typeof this.onUpdate === "function") {
        this.onUpdate(this.getSnapshot());
      }
    }
  }

  GP.TutorialManager = TutorialManager;
})(window);
