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
      BACKGROUND_TOP: "#0b151e",
      BACKGROUND_MID: "#122430",
      BACKGROUND_BOTTOM: "#1c2c34",
      HORIZON_GLOW: "rgba(232, 138, 68, 0.28)",
      GRID_MINOR: "rgba(128, 173, 191, 0.06)",
      GRID_MAJOR: "rgba(128, 173, 191, 0.14)",
      CONTOUR: "rgba(77, 184, 176, 0.22)",
      RETICLE: "rgba(217, 160, 91, 0.45)",
      STEAM_FILL: "rgba(232, 241, 244, 0.16)",
      TEXT_MUTED: "rgba(152, 174, 185, 0.78)",
      ACCENT_BRASS: "#d9a05b",
      ACCENT_AMBER: "#e87a3d",
      ACCENT_TEAL: "#4db8b0",
      ACCENT_EMERALD: "#2ea89c",
    }),

    // Canonical game state identifiers
    STATES: Object.freeze({
      BOOT: "BOOT",
      MENU: "MENU",
      LEVEL_SELECT: "LEVEL_SELECT",
      INSTRUCTIONS: "INSTRUCTIONS",
      PLAYING: "PLAYING",
      PAUSED: "PAUSED",
      GAME_OVER: "GAME_OVER",
    }),

    // Geothermal survey basins available from Level Selection
    LEVELS: Object.freeze([
      Object.freeze({
        id: "basin-01",
        code: "01",
        name: "Silica Terrace",
        subtitle: "Calm terraced pools with steady steam intervals.",
        difficulty: "Easy",
        tempC: 82,
        vents: 2,
        targetArea: "140 m²",
        unlocked: true,
        accent: "#4db8b0",
        poolColor: "#1f6f78",
        bgTop: "#0d1b24",
        bgBottom: "#172d38",
      }),
      Object.freeze({
        id: "basin-02",
        code: "02",
        name: "Sulphur Springs",
        subtitle: "Warm golden mineral flats with paired vents.",
        difficulty: "Easy",
        tempC: 94,
        vents: 3,
        targetArea: "195 m²",
        unlocked: true,
        accent: "#d9b44a",
        poolColor: "#5e6a2e",
        bgTop: "#131c1e",
        bgBottom: "#232d26",
      }),
      Object.freeze({
        id: "basin-03",
        code: "03",
        name: "Obsidian Vent",
        subtitle: "Narrow volcanic fissures and surging pressure cycles.",
        difficulty: "Medium",
        tempC: 118,
        vents: 4,
        targetArea: "260 m²",
        unlocked: true,
        accent: "#e87a3d",
        poolColor: "#33475c",
        bgTop: "#12131c",
        bgBottom: "#241d26",
      }),
      Object.freeze({
        id: "basin-04",
        code: "04",
        name: "Caldera Shelf",
        subtitle: "Layered sinter rims spanning a wide thermal ridge.",
        difficulty: "Medium",
        tempC: 132,
        vents: 4,
        targetArea: "320 m²",
        unlocked: true,
        accent: "#4ea8de",
        poolColor: "#1d5a7a",
        bgTop: "#0b1623",
        bgBottom: "#162a3d",
      }),
      Object.freeze({
        id: "basin-05",
        code: "05",
        name: "Rift Conduit",
        subtitle: "Rapid alternating plumes across deep fracture lines.",
        difficulty: "Hard",
        tempC: 164,
        vents: 5,
        targetArea: "410 m²",
        unlocked: true,
        accent: "#e05a47",
        poolColor: "#522f2b",
        bgTop: "#181014",
        bgBottom: "#2d1a1a",
      }),
      Object.freeze({
        id: "basin-06",
        code: "06",
        name: "Crown Geyser",
        subtitle: "Complete Rift Conduit to unlock the grand eruption.",
        difficulty: "Expert",
        tempC: 196,
        vents: 6,
        targetArea: "520 m²",
        unlocked: false,
        accent: "#f0b65a",
        poolColor: "#3d2f22",
        bgTop: "#171310",
        bgBottom: "#291e16",
      }),
    ]),

    DEBUG: Object.freeze({
      DEFAULT_VISIBLE: false,
    }),
  });
})(window);
