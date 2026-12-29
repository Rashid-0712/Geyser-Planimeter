(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Deterministic seeded PRNG (Mulberry32) so each geothermal basin has
   * a repeatable, handcrafted-feeling landscape and vent layout.
   */
  function createRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace("#", "");
    const value = parseInt(clean, 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  /**
   * Renders the interactive 2D geothermal basin game environment:
   * - Baked layered ground strata, silica terraces, mineral pools & rock landscape
   * - Precision cartographic survey grid with coordinate markers & compass rose
   * - Animated multi-phase geyser vents with diegetic pressure rings
   * - Layered steam plumes, billowing puffs, bubbles, droplets & surface mist
   * - Subtle pointer survey reticle with live metric coordinate readout
   */
  class GameEnvironment {
    constructor(screenConfig, fieldConfig) {
      this.screen = screenConfig;
      this.field = fieldConfig;
      this.width = screenConfig.WIDTH;
      this.height = screenConfig.HEIGHT;

      this.level = null;
      this.time = 0;

      // Procedural basin geometry
      this.vents = [];
      this.pools = [];
      this.boulders = [];
      this.shrubs = [];
      this.fissures = [];
      this.wisps = [];

      // Dynamic particle systems
      this.steamPuffs = [];
      this.bubbles = [];
      this.droplets = [];
      this.rings = [];

      // Pointer state in logical world coordinates
      this.pointer = { x: this.width * 0.5, y: this.height * 0.5, active: false };
      this.hoveredVent = null;
      this.shakeMag = 0;

      // Offscreen static cache for smooth 60 fps rendering
      this.staticCanvas = document.createElement("canvas");
      this.staticCanvas.width = this.width;
      this.staticCanvas.height = this.height;
      this.staticCtx = this.staticCanvas.getContext("2d");
    }

    loadLevel(level) {
      this.level = level;
      this.time = 0;
      this.steamPuffs = [];
      this.bubbles = [];
      this.droplets = [];
      this.rings = [];
      this.shakeMag = 0;
      this.hoveredVent = null;

      const rng = createRng(level.seed || 101);
      this._generateLandscape(rng, level);
      this._generateVents(rng, level);
      this._generateWisps(rng);
      this._bakeStaticLayer(rng, level);

      // Warm up particles so the basin is immediately alive on frame 1
      for (let i = 0; i < 42; i++) {
        this.update(0.05);
      }
    }

    _generateLandscape(rng, level) {
      const F = this.field;
      this.pools = [];
      this.boulders = [];
      this.shrubs = [];
      this.fissures = [];

      // Decorative mineral runoff pools around the margins and corners
      const poolAnchors = [
        { x: F.LEFT + 115, y: F.TOP + 92, rx: 64, ry: 36 },
        { x: F.RIGHT - 130, y: F.BOTTOM - 96, rx: 78, ry: 42 },
        { x: F.LEFT + 150, y: F.BOTTOM - 82, rx: 56, ry: 30 },
        { x: F.RIGHT - 140, y: F.TOP + 88, rx: 62, ry: 32 },
      ];
      for (let i = 0; i < poolAnchors.length; i++) {
        const a = poolAnchors[i];
        if (i === 2 && rng() < 0.35) continue;
        this.pools.push({
          x: a.x + (rng() - 0.5) * 44,
          y: a.y + (rng() - 0.5) * 28,
          rx: a.rx * (0.8 + rng() * 0.42),
          ry: a.ry * (0.8 + rng() * 0.4),
          rot: (rng() - 0.5) * 0.55,
          phase: rng() * Math.PI * 2,
        });
      }

      // Surrounding basalt boulders framing the survey zone perimeter
      const boulderCount = 34;
      for (let i = 0; i < boulderCount; i++) {
        const side = i % 4;
        let x, y;
        if (side === 0) {
          x = 20 + rng() * (this.width - 40);
          y = 14 + rng() * (F.TOP - 22);
        } else if (side === 1) {
          x = 20 + rng() * (this.width - 40);
          y = F.BOTTOM + 12 + rng() * (this.height - F.BOTTOM - 22);
        } else if (side === 2) {
          x = 12 + rng() * (F.LEFT - 26);
          y = F.TOP + rng() * (F.BOTTOM - F.TOP);
        } else {
          x = F.RIGHT + 14 + rng() * (this.width - F.RIGHT - 28);
          y = F.TOP + rng() * (F.BOTTOM - F.TOP);
        }

        const r = 12 + rng() * 24;
        const points = [];
        const sides = 6 + Math.floor(rng() * 3);
        for (let s = 0; s < sides; s++) {
          const ang = (s / sides) * Math.PI * 2;
          const dist = r * (0.72 + rng() * 0.44);
          points.push({ x: Math.cos(ang) * dist, y: Math.sin(ang) * dist * 0.8 });
        }
        this.boulders.push({ x, y, r, points, shade: 0.85 + rng() * 0.35 });
      }

      // Hardy mineral-edge vegetation tufts in cool outer corners
      for (let i = 0; i < 20; i++) {
        const corner = i % 4;
        let x, y;
        if (corner === 0) {
          x = 16 + rng() * 90;
          y = 16 + rng() * 140;
        } else if (corner === 1) {
          x = this.width - 106 + rng() * 90;
          y = 16 + rng() * 130;
        } else if (corner === 2) {
          x = 16 + rng() * 100;
          y = this.height - 140 + rng() * 124;
        } else {
          x = this.width - 116 + rng() * 98;
          y = this.height - 125 + rng() * 105;
        }
        this.shrubs.push({
          x,
          y,
          r: 7 + rng() * 10,
          blades: 5 + Math.floor(rng() * 4),
          rot: rng() * Math.PI * 2,
        });
      }

      // Ground thermal fracture fissures
      const fissureCount = 4 + Math.min(4, level.vents);
      for (let i = 0; i < fissureCount; i++) {
        const startX = F.LEFT + 110 + rng() * (F.RIGHT - F.LEFT - 220);
        const startY = F.TOP + 80 + rng() * (F.BOTTOM - F.TOP - 160);
        let cx = startX;
        let cy = startY;
        let angle = rng() * Math.PI * 2;
        const pts = [{ x: cx, y: cy }];
        const segs = 4 + Math.floor(rng() * 4);
        for (let s = 0; s < segs; s++) {
          angle += (rng() - 0.5) * 0.9;
          const len = 26 + rng() * 34;
          cx = Math.max(F.LEFT + 28, Math.min(F.RIGHT - 28, cx + Math.cos(angle) * len));
          cy = Math.max(F.TOP + 28, Math.min(F.BOTTOM - 28, cy + Math.sin(angle) * len));
          pts.push({ x: cx, y: cy });
        }
        this.fissures.push(pts);
      }
    }

    _generateVents(rng, level) {
      const F = this.field;
      const count = Math.max(1, level.vents || 2);
      const padX = 148;
      const padY = 108;
      const minSpacing = count >= 5 ? 195 : 225;

      this.vents = [];

      // Distribute vents evenly with guaranteed clearance inside the survey grid
      let attempts = 0;
      while (this.vents.length < count && attempts < 240) {
        attempts += 1;
        const x = F.LEFT + padX + rng() * (F.RIGHT - F.LEFT - padX * 2);
        const y = F.TOP + padY + rng() * (F.BOTTOM - F.TOP - padY * 2);

        let tooClose = false;
        for (const existing of this.vents) {
          const dx = x - existing.x;
          const dy = y - existing.y;
          if (Math.hypot(dx, dy) < minSpacing) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) {
          continue;
        }

        const idx = this.vents.length;
        const radius = 26 + rng() * 11;
        const baseCycle = Math.max(5.0, 9.2 - (level.tempC - 80) * 0.025);
        const cycle = baseCycle + (rng() - 0.5) * 1.6;

        // Irregular organic sinter apron outline
        const apronPoints = [];
        const nodes = 14;
        for (let n = 0; n < nodes; n++) {
          const a = (n / nodes) * Math.PI * 2;
          const rad = radius * (1.85 + rng() * 0.48);
          apronPoints.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad * 0.92 });
        }

        this.vents.push({
          id: `V-${idx + 1}`,
          x,
          y,
          radius,
          apronPoints,
          cycle,
          offset: (idx / count) * cycle + rng() * 1.2,
          phaseName: "CALM",
          intensity: 0,
          progress: 0,
          steamTimer: 0,
          bubbleTimer: 0,
          ringTimer: 0,
          eruptSounded: false,
          maxPlumeH: 130 + rng() * 55,
        });
      }

      // Deterministic fallback placement if random packing ran short
      while (this.vents.length < count) {
        const idx = this.vents.length;
        const cols = Math.ceil(Math.sqrt(count));
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const rows = Math.ceil(count / cols);
        const x =
          F.LEFT +
          ((col + 1) / (cols + 1)) * (F.RIGHT - F.LEFT);
        const y =
          F.TOP +
          ((row + 1) / (rows + 1)) * (F.BOTTOM - F.TOP);

        const apronPoints = [];
        for (let n = 0; n < 14; n++) {
          const a = (n / 14) * Math.PI * 2;
          const rad = 32 * (1.85 + Math.sin(n * 3) * 0.14);
          apronPoints.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad * 0.92 });
        }
        this.vents.push({
          id: `V-${idx + 1}`,
          x,
          y,
          radius: 30,
          apronPoints,
          cycle: 7.5,
          offset: idx * 2.1,
          phaseName: "CALM",
          intensity: 0,
          progress: 0,
          steamTimer: 0,
          bubbleTimer: 0,
          ringTimer: 0,
          maxPlumeH: 155,
        });
      }
    }

    _generateWisps(rng) {
      this.wisps = [];
      for (let i = 0; i < 6; i++) {
        this.wisps.push({
          x: rng() * this.width,
          y: this.field.TOP + 40 + rng() * (this.field.BOTTOM - this.field.TOP - 80),
          rx: 95 + rng() * 90,
          ry: 28 + rng() * 24,
          vx: 10 + rng() * 14,
          alpha: 0.032 + rng() * 0.03,
          phase: rng() * Math.PI * 2,
        });
      }
    }

    _bakeStaticLayer(rng, level) {
      const ctx = this.staticCtx;
      const w = this.width;
      const h = this.height;
      const F = this.field;
      const fw = F.RIGHT - F.LEFT;
      const fh = F.BOTTOM - F.TOP;

      ctx.clearRect(0, 0, w, h);

      // 1. Outer surrounding caldera rock floor
      const outerGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        240,
        w * 0.5,
        h * 0.5,
        w * 0.72
      );
      outerGrad.addColorStop(0, level.groundMid || "#1d2b32");
      outerGrad.addColorStop(0.65, level.rockColor || "#141d24");
      outerGrad.addColorStop(1, "#090f14");
      ctx.fillStyle = outerGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle rocky ledge bands outside the survey zone
      ctx.save();
      ctx.strokeStyle = hexToRgba(level.rimColor || "#c5b08a", 0.08);
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const inset = 14 + i * 24;
        ctx.beginPath();
        ctx.roundRect(F.LEFT - inset, F.TOP - inset, fw + inset * 2, fh + inset * 2, 22 + i * 8);
        ctx.stroke();
      }
      ctx.restore();

      // 2. Active Survey Field Basin Ground (clipped inside rounded frame)
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(F.LEFT, F.TOP, fw, fh, 14);
      ctx.clip();

      const fieldGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.52,
        60,
        w * 0.5,
        h * 0.52,
        fw * 0.65
      );
      fieldGrad.addColorStop(0, level.groundBase || "#25343c");
      fieldGrad.addColorStop(0.75, level.groundMid || "#1d2b32");
      fieldGrad.addColorStop(1, level.bgTop || "#101c24");
      ctx.fillStyle = fieldGrad;
      ctx.fillRect(F.LEFT, F.TOP, fw, fh);

      // Subtle organic mineral sediment speckles & strata patches
      for (let i = 0; i < 24; i++) {
        const sx = F.LEFT + rng() * fw;
        const sy = F.TOP + rng() * fh;
        const sr = 45 + rng() * 95;
        const patch = ctx.createRadialGradient(sx, sy, 4, sx, sy, sr);
        patch.addColorStop(0, hexToRgba(i % 2 === 0 ? level.rimColor : level.accent, 0.065));
        patch.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = patch;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Fine basalt grain pebbles
      for (let i = 0; i < 240; i++) {
        const gx = F.LEFT + rng() * fw;
        const gy = F.TOP + rng() * fh;
        const gr = 1 + rng() * 2.1;
        ctx.fillStyle =
          i % 3 === 0
            ? "rgba(255, 245, 224, 0.045)"
            : "rgba(0, 0, 0, 0.14)";
        ctx.beginPath();
        ctx.arc(gx, gy, gr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Static thermal fractures / fissures with faint mineral crust
      for (const pts of this.fissures) {
        if (pts.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.strokeStyle = "rgba(8, 13, 18, 0.55)";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();

        ctx.strokeStyle = hexToRgba(level.accent, 0.22);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // 4. Static topographic contour halos radiating around each vent
      for (const vent of this.vents) {
        for (let ring = 1; ring <= 3; ring++) {
          ctx.beginPath();
          const scale = 1.0 + ring * 0.65;
          const pts = vent.apronPoints;
          ctx.moveTo(vent.x + pts[0].x * scale, vent.y + pts[0].y * scale);
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i];
            const prev = pts[i - 1];
            const mx = vent.x + (prev.x + p.x) * 0.5 * scale;
            const my = vent.y + (prev.y + p.y) * 0.5 * scale;
            ctx.quadraticCurveTo(vent.x + prev.x * scale, vent.y + prev.y * scale, mx, my);
          }
          ctx.closePath();
          ctx.strokeStyle = hexToRgba(level.rimColor || "#d9a05b", 0.16 - ring * 0.036);
          ctx.lineWidth = 1.2;
          if (ring === 3) {
            ctx.setLineDash([5, 7]);
          } else {
            ctx.setLineDash([]);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // 5. Static decorative mineral pools (water shimmer animated separately)
      for (const pool of this.pools) {
        ctx.save();
        ctx.translate(pool.x, pool.y);
        ctx.rotate(pool.rot);

        // Outer sinter rim
        ctx.beginPath();
        ctx.ellipse(0, 0, pool.rx + 8, pool.ry + 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(level.rimColor || "#c5b08a", 0.16);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(level.rimColor || "#c5b08a", 0.28);
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Mineral pool fill
        const pg = ctx.createRadialGradient(0, -3, 4, 0, 0, pool.rx);
        pg.addColorStop(0, hexToRgba(level.accent, 0.55));
        pg.addColorStop(0.55, hexToRgba(level.poolColor || "#1f6f78", 0.78));
        pg.addColorStop(1, "rgba(10, 26, 32, 0.92)");
        ctx.beginPath();
        ctx.ellipse(0, 0, pool.rx, pool.ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = pg;
        ctx.fill();
        ctx.restore();
      }

      // 6. Precision cartographic coordinate grid inside the survey zone
      const minor = F.GRID_MINOR;
      const major = F.GRID_MAJOR;

      ctx.beginPath();
      ctx.strokeStyle = "rgba(182, 214, 224, 0.085)";
      ctx.lineWidth = 1;
      for (let x = F.LEFT; x <= F.RIGHT; x += minor) {
        ctx.moveTo(x + 0.5, F.TOP);
        ctx.lineTo(x + 0.5, F.BOTTOM);
      }
      for (let y = F.TOP; y <= F.BOTTOM; y += minor) {
        ctx.moveTo(F.LEFT, y + 0.5);
        ctx.lineTo(F.RIGHT, y + 0.5);
      }
      ctx.stroke();

      ctx.beginPath();
      ctx.strokeStyle = "rgba(217, 160, 91, 0.16)";
      ctx.lineWidth = 1;
      for (let x = F.LEFT; x <= F.RIGHT; x += major) {
        ctx.moveTo(x + 0.5, F.TOP);
        ctx.lineTo(x + 0.5, F.BOTTOM);
      }
      for (let y = F.TOP; y <= F.BOTTOM; y += major) {
        ctx.moveTo(F.LEFT, y + 0.5);
        ctx.lineTo(F.RIGHT, y + 0.5);
      }
      ctx.stroke();

      // Inner vignette shadow around the sunken basin edge
      ctx.strokeStyle = "rgba(4, 9, 14, 0.55)";
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.roundRect(F.LEFT, F.TOP, fw, fh, 14);
      ctx.stroke();

      ctx.restore();

      // 7. Outer landscape boulders (framing the survey basin)
      for (const b of this.boulders) {
        ctx.save();
        ctx.translate(b.x, b.y);
        // Contact shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
        ctx.beginPath();
        ctx.ellipse(4, 6, b.r * 0.95, b.r * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();

        // Rock body
        ctx.beginPath();
        ctx.moveTo(b.points[0].x, b.points[0].y);
        for (let i = 1; i < b.points.length; i++) {
          ctx.lineTo(b.points[i].x, b.points[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = b.shade > 1 ? "#243038" : "#182229";
        ctx.fill();
        ctx.strokeStyle = hexToRgba(level.rimColor || "#c5b08a", 0.16);
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Warm lit facet highlight on top-left face
        ctx.beginPath();
        ctx.moveTo(b.points[0].x * 0.55, b.points[0].y * 0.55);
        ctx.lineTo(b.points[1].x * 0.65, b.points[1].y * 0.65);
        ctx.lineTo(b.points[2].x * 0.5, b.points[2].y * 0.5);
        ctx.closePath();
        ctx.fillStyle = "rgba(255, 240, 210, 0.065)";
        ctx.fill();
        ctx.restore();
      }

      // 8. Hardy geothermal-edge shrubs in the outer corners
      for (const s of this.shrubs) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        for (let i = 0; i < s.blades; i++) {
          const ang = (i / s.blades) * Math.PI * 2;
          ctx.save();
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.ellipse(s.r * 0.45, 0, s.r * 0.6, s.r * 0.25, 0, 0, Math.PI * 2);
          ctx.fillStyle = i % 2 === 0 ? "rgba(58, 92, 78, 0.55)" : "rgba(74, 114, 92, 0.42)";
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }

      // 9. Survey Zone Brass Border & Coordinate Axis Markers
      ctx.save();
      ctx.strokeStyle = hexToRgba(level.rimColor || "#d9a05b", 0.46);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(F.LEFT, F.TOP, fw, fh, 14);
      ctx.stroke();

      // Corner brass registration brackets
      const bl = 20;
      const drawBracket = (x, y, dx, dy) => {
        ctx.beginPath();
        ctx.moveTo(x + dx * bl, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + dy * bl);
        ctx.stroke();
      };
      ctx.strokeStyle = "#d9a05b";
      ctx.lineWidth = 2.6;
      drawBracket(F.LEFT - 5, F.TOP - 5, 1, 1);
      drawBracket(F.RIGHT + 5, F.TOP - 5, -1, 1);
      drawBracket(F.LEFT - 5, F.BOTTOM + 5, 1, -1);
      drawBracket(F.RIGHT + 5, F.BOTTOM + 5, -1, -1);

      // Axis labels along bottom and left borders
      ctx.font = '600 11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = "rgba(217, 198, 168, 0.72)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      let colIdx = 0;
      for (let x = F.LEFT + major * 0.5; x < F.RIGHT; x += major) {
        const label = String.fromCharCode(65 + colIdx);
        ctx.fillText(label, x, F.BOTTOM + 20);
        colIdx += 1;
      }

      let rowIdx = 1;
      for (let y = F.TOP + major * 0.5; y < F.BOTTOM; y += major) {
        ctx.fillText(String(rowIdx), F.LEFT - 20, y);
        rowIdx += 1;
      }

      // Scale bar bottom-left
      const sbX = F.LEFT + 14;
      const sbY = F.BOTTOM + 22;
      ctx.strokeStyle = "rgba(217, 160, 91, 0.72)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sbX, sbY - 4);
      ctx.lineTo(sbX, sbY + 3);
      ctx.lineTo(sbX + minor * 2, sbY + 3);
      ctx.lineTo(sbX + minor * 2, sbY - 4);
      ctx.stroke();
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(182, 214, 224, 0.75)";
      ctx.fillText(`${F.METERS_PER_CELL * 2} m`, sbX + minor * 2 + 8, sbY);

      // Subtle compass rose in bottom-right margin
      this._drawCompassRose(ctx, F.RIGHT + 46, F.BOTTOM - 34, 24);
      ctx.restore();
    }

    _drawCompassRose(ctx, cx, cy, r) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = "rgba(217, 160, 91, 0.45)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      // North-South & East-West needles
      ctx.fillStyle = "rgba(217, 160, 91, 0.78)";
      ctx.beginPath();
      ctx.moveTo(0, -r + 3);
      ctx.lineTo(4.5, 0);
      ctx.lineTo(-4.5, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "rgba(152, 174, 185, 0.42)";
      ctx.beginPath();
      ctx.moveTo(0, r - 3);
      ctx.lineTo(4.5, 0);
      ctx.lineTo(-4.5, 0);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-r + 4, 0);
      ctx.lineTo(r - 4, 0);
      ctx.stroke();

      ctx.font = '700 9px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = "rgba(240, 190, 122, 0.9)";
      ctx.textAlign = "center";
      ctx.fillText("N", 0, -r - 7);
      ctx.restore();
    }

    setPointerWorld(x, y) {
      this.pointer.x = x;
      this.pointer.y = y;
      this.pointer.active =
        x >= this.field.LEFT &&
        x <= this.field.RIGHT &&
        y >= this.field.TOP &&
        y <= this.field.BOTTOM;
    }

    update(dt) {
      this.time += dt;
      let peakActiveIntensity = 0;

      // Update drifting surface vapor wisps
      for (const wisp of this.wisps) {
        wisp.x += wisp.vx * dt;
        if (wisp.x - wisp.rx > this.width + 60) {
          wisp.x = -wisp.rx - 40;
        }
      }

      // Check hovered vent for subtle feedback
      this.hoveredVent = null;
      if (this.pointer.active) {
        for (const vent of this.vents) {
          const dist = Math.hypot(this.pointer.x - vent.x, this.pointer.y - vent.y);
          if (dist <= vent.radius * 2.1) {
            this.hoveredVent = vent;
            break;
          }
        }
      }

      // Update each geyser vent pressure cycle and particle emitters
      for (const vent of this.vents) {
        const norm = ((this.time + vent.offset) % vent.cycle) / vent.cycle;
        vent.progress = norm;

        let intensity = 0.08;
        let phaseName = "CALM";
        if (norm < 0.36) {
          phaseName = "CALM";
          intensity = 0.06 + Math.sin(this.time * 3.5 + vent.offset) * 0.025;
        } else if (norm < 0.56) {
          phaseName = "SIMMER";
          const p = (norm - 0.36) / 0.2;
          intensity = 0.08 + p * 0.26;
        } else if (norm < 0.68) {
          phaseName = "SURGE";
          const p = (norm - 0.56) / 0.12;
          intensity = 0.34 + p * p * 0.66;
        } else if (norm < 0.84) {
          phaseName = "ERUPT";
          intensity = 0.88 + Math.sin(this.time * 20 + vent.offset) * 0.12;
        } else {
          phaseName = "COOL";
          const p = (norm - 0.84) / 0.16;
          intensity = (1 - p) * (1 - p) * 0.78 + 0.08;
        }

        vent.phaseName = phaseName;
        vent.intensity = intensity;
        if (phaseName === "ERUPT" && intensity > peakActiveIntensity) {
          peakActiveIntensity = intensity;
        }

        // Expanding steam shockwave rings during surge/erupt
        if (phaseName === "ERUPT" || phaseName === "SURGE") {
          vent.ringTimer += dt * (phaseName === "ERUPT" ? 2.4 : 1.1);
          if (vent.ringTimer >= 1) {
            vent.ringTimer -= 1;
            this.rings.push({
              x: vent.x,
              y: vent.y,
              r: vent.radius * 0.6,
              maxR: vent.radius * (phaseName === "ERUPT" ? 4.1 : 2.6),
              life: 0,
              duration: phaseName === "ERUPT" ? 0.95 : 0.8,
              warm: phaseName === "ERUPT",
            });
          }
        } else {
          vent.ringTimer = 0.6;
        }

        // Simmering bubbles on pool surface
        vent.bubbleTimer += dt * (2.5 + intensity * 14);
        while (vent.bubbleTimer >= 1) {
          vent.bubbleTimer -= 1;
          const ang = Math.random() * Math.PI * 2;
          const rad = Math.random() * vent.radius * 0.75;
          this.bubbles.push({
            x: vent.x + Math.cos(ang) * rad,
            y: vent.y + Math.sin(ang) * rad * 0.9,
            r: 2 + Math.random() * 2.5,
            maxR: 6 + Math.random() * 7 + intensity * 4,
            life: 0,
            duration: 0.45 + Math.random() * 0.45,
          });
        }

        // Rising steam puffs
        vent.steamTimer += dt * (3.0 + intensity * 18);
        while (vent.steamTimer >= 1) {
          vent.steamTimer -= 1;
          this.steamPuffs.push({
            x: vent.x + (Math.random() - 0.5) * vent.radius * 0.9,
            y: vent.y - Math.random() * (intensity * 45 + 6),
            vx: 10 + (Math.random() - 0.5) * (24 + intensity * 38),
            vy: -(22 + intensity * 72 + Math.random() * 28),
            r: 10 + Math.random() * 14 + intensity * 10,
            grow: 18 + intensity * 26,
            life: 0,
            maxLife: 1.4 + Math.random() * 1.15,
            alpha: 0.12 + intensity * 0.16,
            warm: intensity > 0.58,
          });

          // Spray droplets during peak eruption
          if (intensity > 0.52 && Math.random() < 0.7) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 25 + Math.random() * 88 * intensity;
            this.droplets.push({
              x: vent.x + (Math.random() - 0.5) * 10,
              y: vent.y - intensity * 34,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd * 0.55 - 80 * intensity,
              r: 1.6 + Math.random() * 2.2,
              life: 0,
              maxLife: 0.65 + Math.random() * 0.45,
              warm: Math.random() > 0.65,
            });
          }
        }
      }

      // Smooth micro-tremor when vents erupt strongly
      const targetShake = peakActiveIntensity > 0.85 ? (peakActiveIntensity - 0.85) * 9 : 0;
      this.shakeMag += (targetShake - this.shakeMag) * Math.min(1, dt * 8);

      // Cap particles
      if (this.steamPuffs.length > 180) {
        this.steamPuffs.splice(0, this.steamPuffs.length - 180);
      }

      for (let i = this.steamPuffs.length - 1; i >= 0; i--) {
        const p = this.steamPuffs[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.steamPuffs.splice(i, 1);
          continue;
        }
        p.x += (p.vx + Math.sin(this.time * 1.8 + p.y * 0.025) * 12) * dt;
        p.y += p.vy * dt;
        p.r += p.grow * dt;
      }

      for (let i = this.bubbles.length - 1; i >= 0; i--) {
        const b = this.bubbles[i];
        b.life += dt;
        if (b.life >= b.duration) {
          this.bubbles.splice(i, 1);
        }
      }

      for (let i = this.droplets.length - 1; i >= 0; i--) {
        const d = this.droplets[i];
        d.life += dt;
        if (d.life >= d.maxLife) {
          this.droplets.splice(i, 1);
          continue;
        }
        d.vy += 260 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const rg = this.rings[i];
        rg.life += dt;
        if (rg.life >= rg.duration) {
          this.rings.splice(i, 1);
        }
      }
    }

    render(ctx) {
      if (!this.level) {
        return;
      }

      ctx.save();
      if (this.shakeMag > 0.08) {
        const sx = (Math.random() - 0.5) * this.shakeMag * 2;
        const sy = (Math.random() - 0.5) * this.shakeMag * 2;
        ctx.translate(sx, sy);
      }

      // Layer 1: Baked static terrain, pools, grid, boulders & compass rose
      ctx.drawImage(this.staticCanvas, 0, 0);

      // Layer 2: Animated mineral pool ripples
      this._drawPoolShimmers(ctx);

      // Layer 3: Expanding ground mist/pressure rings
      this._drawRings(ctx);

      // Layer 4: Geyser vents (apron, heat pool, diegetic pressure gauge & label)
      this._drawVents(ctx);

      // Layer 5: Simmering bubbles
      this._drawBubbles(ctx);

      // Layer 6: Active geyser vertical plumes
      this._drawPlumes(ctx);

      // Layer 7: Billowing steam puffs & mineral droplets
      this._drawSteamPuffs(ctx);
      this._drawDroplets(ctx);

      // Layer 8: Soft surface steam wisps drifting across the valley
      this._drawWisps(ctx);

      // Layer 9: Subtle brass survey reticle following the pointer
      this._drawReticle(ctx);

      // Layer 10: Basin info strip bottom-center
      this._drawFooterLabel(ctx);

      ctx.restore();
    }

    _drawPoolShimmers(ctx) {
      ctx.save();
      for (const pool of this.pools) {
        const phase = (this.time * 0.42 + pool.phase) % 1;
        ctx.save();
        ctx.translate(pool.x, pool.y);
        ctx.rotate(pool.rot);
        ctx.beginPath();
        ctx.ellipse(
          0,
          0,
          pool.rx * (0.2 + phase * 0.65),
          pool.ry * (0.2 + phase * 0.65),
          0,
          0,
          Math.PI * 2
        );
        ctx.strokeStyle = `rgba(220, 248, 245, ${((1 - phase) * 0.28).toFixed(3)})`;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    _drawRings(ctx) {
      ctx.save();
      for (const rg of this.rings) {
        const t = rg.life / rg.duration;
        const r = rg.r + (rg.maxR - rg.r) * (1 - (1 - t) * (1 - t));
        const alpha = (1 - t) * (rg.warm ? 0.42 : 0.26);
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = rg.warm
          ? `rgba(244, 174, 96, ${alpha.toFixed(3)})`
          : hexToRgba(this.level.accent, alpha);
        ctx.lineWidth = rg.warm ? 2.2 : 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawVents(ctx) {
      const level = this.level;
      for (const vent of this.vents) {
        const intensity = vent.intensity;
        const isHovered = this.hoveredVent === vent;

        ctx.save();
        ctx.translate(vent.x, vent.y);

        // Warm geothermal illumination glow beneath the vent
        const glowR = vent.radius * (2.2 + intensity * 1.45);
        const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, glowR);
        if (vent.phaseName === "ERUPT" || vent.phaseName === "SURGE") {
          aura.addColorStop(0, `rgba(232, 138, 68, ${(0.24 + intensity * 0.26).toFixed(3)})`);
          aura.addColorStop(0.55, hexToRgba(level.accent, 0.14));
        } else {
          aura.addColorStop(0, hexToRgba(level.accent, 0.18 + intensity * 0.14));
        }
        aura.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, glowR, 0, Math.PI * 2);
        ctx.fill();

        // Organic sinter mound apron
        const pts = vent.apronPoints;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
        }
        ctx.closePath();

        const apronGrad = ctx.createRadialGradient(0, 0, vent.radius * 0.5, 0, 0, vent.radius * 2.2);
        apronGrad.addColorStop(0, "#141d22");
        apronGrad.addColorStop(0.52, hexToRgba(level.rimColor || "#c5b08a", 0.32));
        apronGrad.addColorStop(1, "rgba(22, 32, 38, 0.25)");
        ctx.fillStyle = apronGrad;
        ctx.fill();
        ctx.strokeStyle = hexToRgba(level.rimColor || "#d9a05b", 0.44);
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Diegetic circular pressure progress track around the vent
        const gaugeR = vent.radius * 1.38;
        ctx.beginPath();
        ctx.arc(0, 0, gaugeR, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(18, 28, 34, 0.65)";
        ctx.lineWidth = 4;
        ctx.stroke();

        const startA = -Math.PI * 0.5;
        const fillAngle = Math.min(1, vent.progress) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(0, 0, gaugeR, startA, startA + fillAngle);
        ctx.strokeStyle =
          vent.phaseName === "ERUPT"
            ? "#ffb35c"
            : vent.phaseName === "SURGE"
              ? "#e87a3d"
              : level.accent;
        ctx.lineWidth = 3.2;
        ctx.lineCap = "round";
        ctx.stroke();

        // Inner geyser throat water pool
        const throatGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, vent.radius);
        if (vent.phaseName === "ERUPT" || vent.phaseName === "SURGE") {
          throatGrad.addColorStop(0, "#fff4d9");
          throatGrad.addColorStop(0.42, "#f09d51");
          throatGrad.addColorStop(0.85, "#42271f");
          throatGrad.addColorStop(1, "#16191e");
        } else {
          throatGrad.addColorStop(0, "#d8f5f2");
          throatGrad.addColorStop(0.45, level.accent);
          throatGrad.addColorStop(0.88, level.poolColor || "#18464d");
          throatGrad.addColorStop(1, "#111a20");
        }
        ctx.beginPath();
        ctx.arc(0, 0, vent.radius, 0, Math.PI * 2);
        ctx.fillStyle = throatGrad;
        ctx.fill();
        ctx.strokeStyle = hexToRgba(level.rimColor || "#d9a05b", 0.58);
        ctx.lineWidth = 2;
        ctx.stroke();

        // Hover highlight ring
        if (isHovered) {
          ctx.beginPath();
          ctx.setLineDash([5, 5]);
          ctx.arc(0, 0, vent.radius * 2.1, this.time * 0.6, this.time * 0.6 + Math.PI * 2);
          ctx.strokeStyle = "rgba(240, 190, 122, 0.72)";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Vent ID & subtle status badge
        ctx.font = '700 10px ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(241, 245, 246, 0.88)";
        ctx.fillText(vent.id, 0, vent.radius * 2.38);

        if (isHovered) {
          ctx.fillStyle = vent.phaseName === "ERUPT" ? "#ffb35c" : level.accent;
          ctx.fillText(vent.phaseName, 0, vent.radius * 2.38 + 13);
        }

        ctx.restore();
      }
    }

    _drawBubbles(ctx) {
      ctx.save();
      for (const b of this.bubbles) {
        const t = b.life / b.duration;
        const r = b.r + (b.maxR - b.r) * t;
        const alpha = (1 - t) * 0.58;
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(232, 250, 252, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawPlumes(ctx) {
      ctx.save();
      for (const vent of this.vents) {
        const intensity = vent.intensity;
        if (intensity < 0.28) {
          continue;
        }
        const plumeH = vent.maxPlumeH * ((intensity - 0.24) / 0.76);
        const wBase = vent.radius * 0.9;
        const sway = Math.sin(this.time * 9 + vent.offset) * 7 * intensity;

        const pg = ctx.createLinearGradient(vent.x, vent.y, vent.x, vent.y - plumeH);
        pg.addColorStop(0, "rgba(255, 248, 232, 0.92)");
        pg.addColorStop(0.35, "rgba(218, 244, 248, 0.78)");
        pg.addColorStop(1, "rgba(218, 244, 248, 0)");

        ctx.beginPath();
        ctx.moveTo(vent.x - wBase * 0.45, vent.y);
        ctx.quadraticCurveTo(
          vent.x - wBase * 0.65,
          vent.y - plumeH * 0.55,
          vent.x - wBase * 1.15 + sway,
          vent.y - plumeH
        );
        ctx.quadraticCurveTo(
          vent.x + sway * 0.6,
          vent.y - plumeH - 18 * intensity,
          vent.x + wBase * 1.15 + sway,
          vent.y - plumeH
        );
        ctx.quadraticCurveTo(
          vent.x + wBase * 0.65,
          vent.y - plumeH * 0.55,
          vent.x + wBase * 0.45,
          vent.y
        );
        ctx.closePath();
        ctx.fillStyle = pg;
        ctx.fill();
      }
      ctx.restore();
    }

    _drawSteamPuffs(ctx) {
      ctx.save();
      for (const p of this.steamPuffs) {
        const t = p.life / p.maxLife;
        const alpha = p.alpha * Math.sin(Math.min(1, t) * Math.PI);
        const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
        if (p.warm) {
          g.addColorStop(0, `rgba(255, 234, 205, ${alpha.toFixed(3)})`);
          g.addColorStop(0.55, `rgba(195, 224, 230, ${(alpha * 0.5).toFixed(3)})`);
        } else {
          g.addColorStop(0, `rgba(225, 242, 247, ${alpha.toFixed(3)})`);
          g.addColorStop(0.55, `rgba(154, 202, 212, ${(alpha * 0.42).toFixed(3)})`);
        }
        g.addColorStop(1, "rgba(180, 212, 222, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawDroplets(ctx) {
      ctx.save();
      for (const d of this.droplets) {
        const alpha = (1 - d.life / d.maxLife) * 0.78;
        ctx.fillStyle = d.warm
          ? `rgba(255, 202, 132, ${alpha.toFixed(3)})`
          : `rgba(224, 248, 252, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawWisps(ctx) {
      ctx.save();
      for (const w of this.wisps) {
        const yBob = w.y + Math.sin(this.time * 0.65 + w.phase) * 10;
        const g = ctx.createRadialGradient(w.x, yBob, 6, w.x, yBob, w.rx);
        g.addColorStop(0, `rgba(218, 238, 244, ${w.alpha})`);
        g.addColorStop(1, "rgba(218, 238, 244, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(w.x, yBob, w.rx, w.ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawReticle(ctx) {
      if (!this.pointer.active) {
        return;
      }

      const F = this.field;
      const x = this.pointer.x;
      const y = this.pointer.y;

      ctx.save();
      ctx.translate(x, y);

      // Crisp brass surveyor crosshair
      ctx.strokeStyle = "rgba(240, 190, 122, 0.72)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.moveTo(-20, 0);
      ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0);
      ctx.lineTo(20, 0);
      ctx.moveTo(0, -20);
      ctx.lineTo(0, -6);
      ctx.moveTo(0, 6);
      ctx.lineTo(0, 20);
      ctx.stroke();

      ctx.fillStyle = this.level.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Metric coordinate readout pill offset cleanly inside bounds
      const mx = ((x - F.LEFT) / F.GRID_MINOR) * F.METERS_PER_CELL;
      const my = ((y - F.TOP) / F.GRID_MINOR) * F.METERS_PER_CELL;
      const label = `${mx.toFixed(1)}m, ${my.toFixed(1)}m`;

      const offX = x > F.RIGHT - 130 ? -102 : 16;
      const offY = y < F.TOP + 34 ? 22 : -18;

      ctx.fillStyle = "rgba(10, 18, 25, 0.76)";
      ctx.strokeStyle = "rgba(217, 160, 91, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(offX, offY - 10, 86, 19, 4);
      ctx.fill();
      ctx.stroke();

      ctx.font = '600 10px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = "rgba(241, 245, 246, 0.9)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, offX + 43, offY);

      ctx.restore();
    }

    _drawFooterLabel(ctx) {
      const lvl = this.level;
      ctx.save();
      ctx.font = '600 11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = "rgba(182, 214, 224, 0.68)";
      ctx.textAlign = "center";
      ctx.fillText(
        `BASIN ${lvl.code}: ${lvl.name.toUpperCase()}  ·  ${lvl.tempC}°C  ·  ${lvl.vents} VENTS  ·  TARGET ${lvl.targetArea}`,
        this.width * 0.5,
        this.height - 20
      );
      ctx.restore();
    }
  }

  GP.GameEnvironment = GameEnvironment;
})(window);
