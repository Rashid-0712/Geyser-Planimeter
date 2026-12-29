(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Manages the HTML5 canvas sizing, DPR scaling, responsive viewport fitting,
   * and coordinate conversion between client pointer positions and logical space.
   */
  class CanvasManager {
    constructor(canvasEl, containerEl, screenConfig) {
      this.canvas = canvasEl;
      this.container = containerEl;
      this.config = screenConfig;

      const ctx = this.canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not acquire 2D rendering context.");
      }
      this.ctx = ctx;

      this.logicalWidth = screenConfig.WIDTH;
      this.logicalHeight = screenConfig.HEIGHT;
      this.displayWidth = screenConfig.WIDTH;
      this.displayHeight = screenConfig.HEIGHT;
      this.dpr = 1;

      this._onResize = () => this.resize();
      window.addEventListener("resize", this._onResize);
      this.resize();
    }

    resize() {
      const padding = this.config.VIEWPORT_PADDING || 0;
      const availableWidth = Math.max(320, window.innerWidth - padding);
      const availableHeight = Math.max(180, window.innerHeight - padding);
      const targetRatio = this.config.ASPECT_RATIO;

      let width = availableWidth;
      let height = width / targetRatio;

      if (height > availableHeight) {
        height = availableHeight;
        width = height * targetRatio;
      }

      this.displayWidth = Math.floor(width);
      this.displayHeight = Math.floor(height);

      this.container.style.width = `${this.displayWidth}px`;
      this.container.style.height = `${this.displayHeight}px`;

      const rawDpr = window.devicePixelRatio || 1;
      this.dpr = Math.min(rawDpr, this.config.MAX_DPR || 2);

      // Keep internal backing buffer scaled cleanly to the logical 1280x720 coordinate system
      this.canvas.width = Math.round(this.logicalWidth * this.dpr);
      this.canvas.height = Math.round(this.logicalHeight * this.dpr);

      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    /**
     * Converts browser viewport coordinates (e.g., mouse/pointer event clientX/Y)
     * into logical canvas coordinates (0..WIDTH, 0..HEIGHT).
     */
    screenToWorld(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return { x: 0, y: 0 };
      }
      return {
        x: ((clientX - rect.left) / rect.width) * this.logicalWidth,
        y: ((clientY - rect.top) / rect.height) * this.logicalHeight,
      };
    }

    /**
     * Resets the transform and clears the full logical canvas frame.
     */
    beginFrame() {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.clearRect(0, 0, this.logicalWidth, this.logicalHeight);
    }

    destroy() {
      window.removeEventListener("resize", this._onResize);
    }
  }

  GP.CanvasManager = CanvasManager;
})(window);
