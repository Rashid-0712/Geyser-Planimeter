(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  GP.CONFIG = Object.freeze({
    TITLE: "Geyser Planimeter",

    // Logical canvas dimensions (16:9 aspect ratio)
    SCREEN: Object.freeze({
      WIDTH: 1280,
      HEIGHT: 720,
      ASPECT_RATIO: 1280 / 720,
      MAX_DPR: 2,
      VIEWPORT_PADDING: 32,
    }),

    // Main loop timing guardrails
    LOOP: Object.freeze({
      MAX_DT: 0.05, // Clamp delta time at 50 ms to avoid tab-switch spikes
      FPS_SAMPLE_WINDOW: 0.25, // Seconds between smoothed FPS readout updates
    }),

    // Shared visual palette for canvas rendering
    COLORS: Object.freeze({
      BACKGROUND_TOP: "#0f1a24",
      BACKGROUND_BOTTOM: "#152531",
      GRID_MINOR: "rgba(128, 173, 191, 0.07)",
      GRID_MAJOR: "rgba(128, 173, 191, 0.16)",
      CONTOUR: "rgba(77, 184, 176, 0.22)",
      RETICLE: "rgba(217, 160, 91, 0.45)",
      STEAM_FILL: "rgba(226, 240, 245, 0.08)",
      TEXT_MUTED: "rgba(152, 174, 185, 0.72)",
      ACCENT_BRASS: "#d9a05b",
      ACCENT_TEAL: "#4db8b0",
    }),

    // Canonical game state identifiers
    STATES: Object.freeze({
      BOOT: "BOOT",
      MENU: "MENU",
      PLAYING: "PLAYING",
      PAUSED: "PAUSED",
      GAME_OVER: "GAME_OVER",
    }),

    DEBUG: Object.freeze({
      DEFAULT_VISIBLE: false,
    }),
  });
})(window);
