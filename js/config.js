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
      LEVEL_COMPLETE: "LEVEL_COMPLETE",
      GAME_OVER: "GAME_OVER",
    }),

    // Dual independent battery system for the planimeter rig & boundary tracker
    BATTERY: Object.freeze({
      MAX: 100,
      LOW_THRESHOLD: 25,
      CRITICAL_THRESHOLD: 10,
      DRIVE_DRAIN_PER_SEC: 12.0, // %/s while moving the rig
      PRECISION_DRAIN_MULT: 1.4, // extra load while holding Shift
      THERMAL_LOAD_MULT: 1.35, // extra drain inside erupting steam zones
      DRIVE_REGEN_PER_SEC: 10.5, // %/s while parked/idle
      POOL_REGEN_BONUS: 1.3, // bonus recharge inside warm mineral pools
      TRACE_DRAIN_PER_SEC: 3.0, // %/s while boundary tracing is active
      TRACE_DRAIN_PER_CELL: 0.0, // % cost per newly traced cell
      TRACE_REGEN_PER_SEC: 18.0, // %/s while not tracing
      DASH_COST: 26, // % DRIVE battery consumed per high-speed dash
      DASH_FATIGUE_STEP: 6, // extra % cost for rapid chained dashes
    }),

    // Player planimeter rig physics & geometry
    PLAYER: Object.freeze({
      RADIUS: 15,
      MAX_SPEED: 235, // px/s
      PRECISION_SPEED: 110, // px/s while holding Shift
      DASH_SPEED: 620, // px/s during high-speed dash
      DASH_DURATION: 0.22, // seconds
      DASH_COOLDOWN: 1.55, // seconds before next dash
      ACCEL: 1750, // px/s²
      DRAG: 12.0, // damping rate when coasting
      POOL_SPEED_FACTOR: 0.68, // viscous slow inside mineral pools
      WHEEL_RADIUS: 11,
      ARM_UPPER: 610, // articulated brass pole arm reach
      ARM_LOWER: 610, // articulated brass tracer arm reach
      MAX_TRAIL: 72,
      BUMP_COOLDOWN: 0.22,
    }),

    // Active survey field bounds aligned to exact integer grid cells (24 x 12)
    FIELD: Object.freeze({
      LEFT: 112,
      TOP: 94,
      RIGHT: 1168,
      BOTTOM: 622,
      COLS: 24,
      ROWS: 12,
      CELL_SIZE: 44,
      MAJOR_EVERY: 4,
      GRID_MINOR: 44,
      GRID_MAJOR: 176,
      METERS_PER_CELL: 2,
      MOVE_RANGE: 4,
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
        targetAreaSqM: 140,
        toleranceSqM: 16,
        unlocked: true,
        accent: "#4db8b0",
        poolColor: "#1f6f78",
        bgTop: "#0d1b24",
        bgBottom: "#172d38",
        groundBase: "#24333a",
        groundMid: "#1d2b32",
        rimColor: "#c5b08a",
        rockColor: "#162026",
        seed: 101,
      }),
      Object.freeze({
        id: "basin-02",
        code: "02",
        name: "Sulphur Springs",
        subtitle: "Challenging mineral flats with four vents and twin thermal zones.",
        difficulty: "Medium",
        tempC: 108,
        vents: 4,
        targetArea: "196 m²",
        targetAreaSqM: 196,
        toleranceSqM: 16,
        unlocked: false,
        accent: "#d9b44a",
        poolColor: "#5e6a2e",
        bgTop: "#131c1e",
        bgBottom: "#232d26",
        groundBase: "#2d3328",
        groundMid: "#232920",
        rimColor: "#d6b85a",
        rockColor: "#1b1f1a",
        seed: 207,
      }),
      Object.freeze({
        id: "basin-03",
        code: "03",
        name: "Obsidian Vent",
        subtitle: "Volcanic fissures, 5 vents, and 3 survey beacons to activate.",
        difficulty: "Hard",
        tempC: 128,
        vents: 5,
        targetArea: "260 m²",
        targetAreaSqM: 260,
        toleranceSqM: 18,
        beaconsRequired: 3,
        unlocked: false,
        accent: "#e87a3d",
        poolColor: "#33475c",
        bgTop: "#12131c",
        bgBottom: "#241d26",
        groundBase: "#26232c",
        groundMid: "#1e1b24",
        rimColor: "#b88968",
        rockColor: "#141219",
        seed: 313,
      }),
      Object.freeze({
        id: "basin-04",
        code: "04",
        name: "Volcanic Frontier",
        subtitle: "Scorched basalt ridge with 6 active vents and 4 beacons.",
        difficulty: "Hard",
        tempC: 144,
        vents: 6,
        targetArea: "320 m²",
        targetAreaSqM: 320,
        toleranceSqM: 18,
        beaconsRequired: 4,
        unlocked: false,
        accent: "#ff6b4a",
        poolColor: "#5c2c24",
        bgTop: "#140d10",
        bgBottom: "#2b1614",
        groundBase: "#2b1f20",
        groundMid: "#211618",
        rimColor: "#d9895b",
        rockColor: "#140e0f",
        seed: 421,
      }),
      Object.freeze({
        id: "basin-05",
        code: "05",
        name: "Final Inferno",
        subtitle: "Extreme volcanic caldera with 6 vents and 5 beacons.",
        difficulty: "Expert",
        tempC: 184,
        vents: 6,
        targetArea: "412 m²",
        targetAreaSqM: 412,
        toleranceSqM: 16,
        beaconsRequired: 5,
        unlocked: false,
        accent: "#ff4d3d",
        poolColor: "#63221c",
        bgTop: "#1a090c",
        bgBottom: "#381212",
        groundBase: "#331c1e",
        groundMid: "#261214",
        rimColor: "#f09c51",
        rockColor: "#170a0c",
        seed: 557,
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
        targetAreaSqM: 520,
        toleranceSqM: 36,
        unlocked: false,
        accent: "#f0b65a",
        poolColor: "#3d2f22",
        bgTop: "#171310",
        bgBottom: "#291e16",
        groundBase: "#2f271f",
        groundMid: "#251e18",
        rimColor: "#e6b96d",
        rockColor: "#18130f",
        seed: 683,
      }),
    ]),

    DEBUG: Object.freeze({
      DEFAULT_VISIBLE: false,
    }),
  });
})(window);
