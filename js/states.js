(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Lightweight finite state machine supporting lifecycle hooks
   * (onEnter, onExit, update, render) for each registered game state.
   */
  class StateManager {
    constructor(onChange) {
      this.states = new Map();
      this.currentName = null;
      this.current = null;
      this.previousName = null;
      this.onChange = typeof onChange === "function" ? onChange : null;
    }

    register(name, handlers) {
      if (!name) {
        throw new Error("State name must be a non-empty string.");
      }
      this.states.set(name, handlers || {});
    }

    transition(nextName, payload) {
      if (!this.states.has(nextName)) {
        throw new Error(`Unknown game state: "${nextName}"`);
      }
      if (this.currentName === nextName) {
        return false;
      }

      const prevName = this.currentName;
      if (this.current && typeof this.current.onExit === "function") {
        this.current.onExit(nextName, payload);
      }

      this.previousName = prevName;
      this.currentName = nextName;
      this.current = this.states.get(nextName);

      if (typeof this.current.onEnter === "function") {
        this.current.onEnter(prevName, payload);
      }

      if (this.onChange) {
        this.onChange(nextName, prevName, payload);
      }

      return true;
    }

    is(name) {
      return this.currentName === name;
    }

    update(dt) {
      if (this.current && typeof this.current.update === "function") {
        this.current.update(dt);
      }
    }

    render(ctx) {
      if (this.current && typeof this.current.render === "function") {
        this.current.render(ctx);
      }
    }
  }

  GP.StateManager = StateManager;
})(window);
