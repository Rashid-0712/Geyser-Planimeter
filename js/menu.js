(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Renders the animated geothermal valley backdrop behind the main menu,
   * including layered volcanic ridges, shimmering sinter pools, erupting
   * geyser plumes, rising steam/ember particles, brass planimeter arcs,
   * and smooth pointer parallax.
   */
  class MenuScene {
    constructor(screenConfig) {
      this.width = screenConfig.WIDTH;
      this.height = screenConfig.HEIGHT;
      this.time = 0;

      // Normalized pointer offset (-1..1) for parallax
      this.targetPointerX = 0;
      this.targetPointerY = 0;
      this.pointerX = 0;
      this.pointerY = 0;

      // Ambient steam puffs and rising thermal motes
      this.steamPuffs = [];
      this.droplets = [];
      this.ripples = [];
      this.stars = this._createStars(52);
      this.embers = this._createEmbers(38);
      this.mistBands = this._createMistBands(4);

      // Geyser vent definitions across the valley
      this.vents = [
        {
          x: 205,
          y: 526,
          scale: 0.72,
          cycle: 6.2,
          offset: 1.4,
          eruptWidth: 16,
          eruptHeight: 165,
          color: "rgba(190, 232, 238, 0.78)",
          glow: "rgba(77, 184, 176, 0.30)",
          steamTimer: 0,
        },
        {
          x: 1032,
          y: 556,
          scale: 1.08,
          cycle: 5.4,
          offset: 0.0,
          eruptWidth: 24,
          eruptHeight: 265,
          color: "rgba(222, 245, 248, 0.88)",
          glow: "rgba(232, 138, 68, 0.36)",
          steamTimer: 0,
        },
        {
          x: 1168,
          y: 582,
          scale: 0.56,
          cycle: 4.8,
          offset: 2.9,
          eruptWidth: 11,
          eruptHeight: 92,
          color: "rgba(210, 232, 236, 0.65)",
          glow: "rgba(217, 160, 91, 0.25)",
          steamTimer: 0,
        },
      ];

      // Geothermal pool basins in the lower valley
      this.pools = [
        { x: 245, y: 562, rx: 160, ry: 22, inner: "#217a7f", rim: "#8fa89d" },
        { x: 645, y: 616, rx: 245, ry: 30, inner: "#1b6b76", rim: "#b59b71" },
        { x: 1018, y: 598, rx: 185, ry: 25, inner: "#29837e", rim: "#c49d68" },
      ];

      // Warm up particles so the very first frame looks alive
      for (let i = 0; i < 65; i++) {
        this.update(0.05);
      }
    }

    _createStars(count) {
      const stars = [];
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * this.width,
          y: Math.random() * (this.height * 0.44),
          r: 0.6 + Math.random() * 1.4,
          phase: Math.random() * Math.PI * 2,
          speed: 0.6 + Math.random() * 1.4,
          alpha: 0.16 + Math.random() * 0.36,
        });
      }
      return stars;
    }

    _createEmbers(count) {
      const embers = [];
      for (let i = 0; i < count; i++) {
        embers.push(this._resetEmber({}, true));
      }
      return embers;
    }

    _resetEmber(e, randomizeY = false) {
      e.x = Math.random() * this.width;
      e.y = randomizeY ? Math.random() * this.height : this.height - 20 + Math.random() * 40;
      e.vy = 14 + Math.random() * 28;
      e.vx = -6 + Math.random() * 12;
      e.r = 1 + Math.random() * 2.2;
      e.phase = Math.random() * Math.PI * 2;
      e.warm = Math.random() > 0.35;
      e.alpha = 0.25 + Math.random() * 0.45;
      return e;
    }

    _createMistBands(count) {
      const bands = [];
      for (let i = 0; i < count; i++) {
        bands.push({
          x: (i / count) * this.width,
          y: 445 + i * 42,
          w: 440 + Math.random() * 240,
          h: 64 + Math.random() * 34,
          speed: 8 + i * 3.5,
          alpha: 0.045 + i * 0.012,
        });
      }
      return bands;
    }

    setPointerWorld(worldX, worldY) {
      this.targetPointerX = Math.max(-1, Math.min(1, (worldX / this.width) * 2 - 1));
      this.targetPointerY = Math.max(-1, Math.min(1, (worldY / this.height) * 2 - 1));
    }

    addRipple(x, y, color = "rgba(217, 160, 91, 0.55)") {
      this.ripples.push({ x, y, r: 8, maxR: 135, life: 0, duration: 0.85, color });
    }

    _getEruptionIntensity(vent) {
      const t = ((this.time + vent.offset) % vent.cycle) / vent.cycle;
      if (t < 0.22) {
        // Gentle simmer
        return 0.14 + Math.sin(this.time * 7 + vent.offset) * 0.04;
      }
      if (t < 0.36) {
        // Pressure surge ramp-up
        const p = (t - 0.22) / 0.14;
        return 0.16 + p * p * 0.84;
      }
      if (t < 0.58) {
        // Peak eruption with organic flutter
        return 0.88 + Math.sin(this.time * 18 + vent.offset) * 0.12;
      }
      if (t < 0.82) {
        // Graceful subsidence
        const p = (t - 0.58) / 0.24;
        return (1 - p) * (1 - p) * 0.78 + 0.12;
      }
      return 0.12 + Math.sin(this.time * 5 + vent.offset) * 0.03;
    }

    update(dt) {
      this.time += dt;

      // Smooth pointer parallax easing
      const ease = Math.min(1, dt * 4.5);
      this.pointerX += (this.targetPointerX - this.pointerX) * ease;
      this.pointerY += (this.targetPointerY - this.pointerY) * ease;

      // Update drifting mist bands
      for (const band of this.mistBands) {
        band.x += band.speed * dt;
        if (band.x - band.w * 0.5 > this.width + 80) {
          band.x = -band.w * 0.5 - 80;
        }
      }

      // Emit steam and splash droplets from each vent
      for (const vent of this.vents) {
        const intensity = this._getEruptionIntensity(vent);
        vent.steamTimer += dt * (2.6 + intensity * 12);
        while (vent.steamTimer >= 1) {
          vent.steamTimer -= 1;
          const drift = (Math.random() - 0.5) * (18 + intensity * 28);
          this.steamPuffs.push({
            x: vent.x + (Math.random() - 0.5) * 14 * vent.scale,
            y: vent.y - intensity * vent.eruptHeight * 0.35 - Math.random() * 14,
            vx: drift + 10,
            vy: -(24 + intensity * 68 + Math.random() * 24) * vent.scale,
            r: (12 + Math.random() * 16) * vent.scale,
            grow: (18 + intensity * 26) * vent.scale,
            life: 0,
            maxLife: 2.2 + Math.random() * 1.6,
            alpha: 0.12 + intensity * 0.14,
            warmTint: vent.scale > 0.9 && intensity > 0.45,
          });

          if (intensity > 0.5 && Math.random() < 0.72) {
            this.droplets.push({
              x: vent.x + (Math.random() - 0.5) * vent.eruptWidth * 0.7,
              y: vent.y - vent.eruptHeight * intensity * (0.45 + Math.random() * 0.45),
              vx: (Math.random() - 0.5) * 85 * vent.scale,
              vy: -(65 + Math.random() * 110) * vent.scale,
              r: 1.6 + Math.random() * 2.1,
              life: 0,
              maxLife: 0.9 + Math.random() * 0.55,
            });
          }
        }
      }

      // Cap particle counts for steady frame pacing
      if (this.steamPuffs.length > 150) {
        this.steamPuffs.splice(0, this.steamPuffs.length - 150);
      }

      for (let i = this.steamPuffs.length - 1; i >= 0; i--) {
        const p = this.steamPuffs[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.steamPuffs.splice(i, 1);
          continue;
        }
        p.x += (p.vx + Math.sin(this.time * 1.4 + p.y * 0.02) * 14) * dt;
        p.y += p.vy * dt;
        p.r += p.grow * dt;
      }

      for (let i = this.droplets.length - 1; i >= 0; i--) {
        const d = this.droplets[i];
        d.life += dt;
        if (d.life >= d.maxLife) {
          this.droplets.splice(i, 1);
          continue;
        }
        d.vy += 290 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
      }

      for (const e of this.embers) {
        e.y -= e.vy * dt;
        e.x += (e.vx + Math.sin(this.time * 1.6 + e.phase) * 12) * dt;
        if (e.y < -12) {
          this._resetEmber(e, false);
        }
      }

      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.life += dt;
        if (rp.life >= rp.duration) {
          this.ripples.splice(i, 1);
        }
      }
    }

    render(ctx) {
      const w = this.width;
      const h = this.height;
      const px = this.pointerX;
      const py = this.pointerY;

      this._drawSky(ctx, w, h, px, py);
      this._drawStars(ctx, px, py);
      this._drawSurveyOverlay(ctx, w, h, px, py);
      this._drawCalderaLayer(ctx, w, h, px * -6, py * -3, 0.39, "#11222e", 22, 0.0);
      this._drawHorizonSteamGlow(ctx, w, h, px);
      this._drawCalderaLayer(ctx, w, h, px * -13, py * -5, 0.50, "#0e1b25", 34, 1.8);
      this._drawMistBands(ctx, px * -10);
      this._drawSteamPuffs(ctx, px * -18);
      this._drawValleyFloor(ctx, w, h, px * -20);
      this._drawPools(ctx, px * -20);
      this._drawGeysers(ctx, px * -20);
      this._drawDroplets(ctx, px * -20);
      this._drawForegroundRim(ctx, w, h, px * -26);
      this._drawEmbers(ctx, px * -12);
      this._drawRipples(ctx);
      this._drawVignette(ctx, w, h);
    }

    _drawSky(ctx, w, h, px, py) {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#071019");
      sky.addColorStop(0.38, "#0f2230");
      sky.addColorStop(0.68, "#1e323c");
      sky.addColorStop(0.84, "#352e2b");
      sky.addColorStop(1, "#0d161d");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Warm geothermal glow rising from the caldera horizon
      const glowX = w * 0.56 + px * 16;
      const glowY = h * 0.62 + py * 6;
      const pulse = 0.92 + Math.sin(this.time * 0.9) * 0.08;
      const horizon = ctx.createRadialGradient(glowX, glowY, 20, glowX, glowY, 540 * pulse);
      horizon.addColorStop(0, "rgba(232, 138, 68, 0.30)");
      horizon.addColorStop(0.42, "rgba(217, 160, 91, 0.14)");
      horizon.addColorStop(0.76, "rgba(77, 184, 176, 0.07)");
      horizon.addColorStop(1, "rgba(7, 16, 25, 0)");
      ctx.fillStyle = horizon;
      ctx.fillRect(0, 0, w, h);

      // Secondary teal geothermal aura on the left basin
      const leftAura = ctx.createRadialGradient(235 + px * 8, 520, 12, 235 + px * 8, 520, 290);
      leftAura.addColorStop(0, "rgba(77, 184, 176, 0.22)");
      leftAura.addColorStop(1, "rgba(77, 184, 176, 0)");
      ctx.fillStyle = leftAura;
      ctx.fillRect(0, 0, w, h);
    }

    _drawStars(ctx, px, py) {
      ctx.save();
      for (const s of this.stars) {
        const twinkle = 0.65 + 0.35 * Math.sin(this.time * s.speed + s.phase);
        ctx.fillStyle = `rgba(225, 238, 245, ${(s.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x - px * 3, s.y - py * 2, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawSurveyOverlay(ctx, w, h, px, py) {
      const cx = w * 0.5 + px * -5;
      const cy = h * 0.43 + py * -4;

      ctx.save();

      // Fine cartographic grid lines faded at the top
      ctx.beginPath();
      ctx.strokeStyle = "rgba(128, 173, 191, 0.05)";
      ctx.lineWidth = 1;
      for (let x = 80; x < w; x += 80) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
      }
      for (let y = 80; y < h; y += 80) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
      }
      ctx.stroke();

      // Outer brass planimeter protractor ring
      ctx.translate(cx, cy);
      ctx.strokeStyle = "rgba(217, 160, 91, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 290, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating dashed measurement arc
      ctx.save();
      ctx.rotate(this.time * 0.055);
      ctx.setLineDash([8, 14]);
      ctx.strokeStyle = "rgba(77, 184, 176, 0.18)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 326, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Compass ticks around the ring
      ctx.strokeStyle = "rgba(217, 160, 91, 0.2)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const len = i % 3 === 0 ? 11 : 5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (290 - len), Math.sin(a) * (290 - len));
        ctx.lineTo(Math.cos(a) * 290, Math.sin(a) * 290);
        ctx.stroke();
      }
      ctx.restore();

      // Subtle orbiting index marker
      const orbAngle = -this.time * 0.18;
      const ox = Math.cos(orbAngle) * 290;
      const oy = Math.sin(orbAngle) * 290;
      ctx.fillStyle = "rgba(217, 160, 91, 0.55)";
      ctx.beginPath();
      ctx.arc(ox, oy, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    _drawCalderaLayer(ctx, w, h, ox, oy, baseYRatio, fill, amp, seed) {
      const baseY = h * baseYRatio + oy;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-60, h);
      const step = 40;
      for (let x = -60; x <= w + 60; x += step) {
        const n = (x + seed * 140) * 0.0048;
        const peak =
          Math.sin(n) * amp * 1.15 +
          Math.sin(n * 2.3 + seed) * amp * 0.55 +
          Math.cos(n * 4.7 - seed) * amp * 0.22;
        // Slight valley dip in center to frame the title & basin
        const distCenter = Math.abs(x - w * 0.5) / (w * 0.5);
        const bowl = (1 - Math.min(1, distCenter)) * 42;
        ctx.lineTo(x + ox, baseY + peak + bowl);
      }
      ctx.lineTo(w + 60, h);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      // Faint warm rim highlight on the ridge crest
      ctx.strokeStyle = seed > 0 ? "rgba(217, 160, 91, 0.12)" : "rgba(128, 173, 191, 0.08)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    _drawHorizonSteamGlow(ctx, w, h, px) {
      const grad = ctx.createLinearGradient(0, h * 0.42, 0, h * 0.72);
      grad.addColorStop(0, "rgba(232, 138, 68, 0)");
      grad.addColorStop(0.5, "rgba(232, 152, 86, 0.09)");
      grad.addColorStop(1, "rgba(77, 184, 176, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(px * -8, h * 0.42, w + 40, h * 0.30);
    }

    _drawMistBands(ctx, ox) {
      ctx.save();
      for (const band of this.mistBands) {
        const g = ctx.createRadialGradient(
          band.x + ox,
          band.y,
          12,
          band.x + ox,
          band.y,
          band.w * 0.5
        );
        g.addColorStop(0, `rgba(210, 232, 238, ${band.alpha})`);
        g.addColorStop(1, "rgba(210, 232, 238, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(band.x + ox, band.y, band.w * 0.5, band.h, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawValleyFloor(ctx, w, h, ox) {
      const floorGrad = ctx.createLinearGradient(0, h * 0.65, 0, h);
      floorGrad.addColorStop(0, "#14242d");
      floorGrad.addColorStop(0.42, "#19262c");
      floorGrad.addColorStop(1, "#0d141a");

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-60, h);
      ctx.lineTo(-60, 520);
      ctx.quadraticCurveTo(250 + ox, 478, 560 + ox, 540);
      ctx.quadraticCurveTo(850 + ox, 568, 1080 + ox, 518);
      ctx.quadraticCurveTo(1220 + ox, 502, w + 60, 535);
      ctx.lineTo(w + 60, h);
      ctx.closePath();
      ctx.fillStyle = floorGrad;
      ctx.fill();

      // Subtle topographic contour lines curving across the silica floor
      ctx.strokeStyle = "rgba(181, 155, 113, 0.14)";
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 4; i++) {
        const yOff = 562 + i * 32;
        ctx.beginPath();
        ctx.moveTo(-40, yOff);
        ctx.bezierCurveTo(
          320 + ox,
          yOff - 24 + i * 4,
          760 + ox,
          yOff + 26 - i * 3,
          w + 40,
          yOff - 10
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawPools(ctx, ox) {
      ctx.save();
      for (let i = 0; i < this.pools.length; i++) {
        const pool = this.pools[i];
        const px = pool.x + ox;

        // Mineral sinter rim
        ctx.beginPath();
        ctx.ellipse(px, pool.y, pool.rx + 10, pool.ry + 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(217, 180, 122, 0.18)";
        ctx.fill();
        ctx.strokeStyle = "rgba(217, 180, 122, 0.34)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Mineral pool water gradient
        const wg = ctx.createRadialGradient(px, pool.y - 3, 8, px, pool.y, pool.rx);
        wg.addColorStop(0, "rgba(104, 219, 206, 0.72)");
        wg.addColorStop(0.55, pool.inner);
        wg.addColorStop(1, "#0f3138");
        ctx.beginPath();
        ctx.ellipse(px, pool.y, pool.rx, pool.ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = wg;
        ctx.fill();

        // Shimmering expanding ring inside the pool
        const ringPhase = (this.time * 0.45 + i * 0.33) % 1;
        ctx.beginPath();
        ctx.ellipse(
          px,
          pool.y,
          pool.rx * (0.2 + ringPhase * 0.65),
          pool.ry * (0.2 + ringPhase * 0.65),
          0,
          0,
          Math.PI * 2
        );
        ctx.strokeStyle = `rgba(212, 248, 244, ${((1 - ringPhase) * 0.32).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawSteamPuffs(ctx, ox) {
      ctx.save();
      for (const p of this.steamPuffs) {
        const t = p.life / p.maxLife;
        const fade = Math.sin(Math.min(1, t) * Math.PI);
        const alpha = p.alpha * fade;
        const gx = p.x + ox;
        const g = ctx.createRadialGradient(gx, p.y, 1, gx, p.y, p.r);
        if (p.warmTint) {
          g.addColorStop(0, `rgba(246, 224, 198, ${alpha.toFixed(3)})`);
          g.addColorStop(0.6, `rgba(182, 214, 222, ${(alpha * 0.55).toFixed(3)})`);
        } else {
          g.addColorStop(0, `rgba(220, 238, 244, ${alpha.toFixed(3)})`);
          g.addColorStop(0.6, `rgba(148, 196, 206, ${(alpha * 0.45).toFixed(3)})`);
        }
        g.addColorStop(1, "rgba(180, 210, 220, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(gx, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawGeysers(ctx, ox) {
      ctx.save();
      for (const vent of this.vents) {
        const vx = vent.x + ox;
        const vy = vent.y;
        const intensity = this._getEruptionIntensity(vent);
        const jetH = vent.eruptHeight * intensity;
        const baseW = vent.eruptWidth * vent.scale;

        // Warm vent glow at base
        const aura = ctx.createRadialGradient(vx, vy, 4, vx, vy, 95 * vent.scale * (0.7 + intensity * 0.5));
        aura.addColorStop(0, vent.glow);
        aura.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(vx, vy, 95 * vent.scale * (0.7 + intensity * 0.5), 0, Math.PI * 2);
        ctx.fill();

        // Pressurized vertical water/steam jet
        const jetGrad = ctx.createLinearGradient(vx, vy, vx, vy - jetH);
        jetGrad.addColorStop(0, "rgba(235, 248, 250, 0.92)");
        jetGrad.addColorStop(0.45, vent.color);
        jetGrad.addColorStop(1, "rgba(220, 242, 246, 0)");

        ctx.beginPath();
        ctx.moveTo(vx - baseW * 0.55, vy);
        ctx.quadraticCurveTo(
          vx - baseW * (0.35 + intensity * 0.4),
          vy - jetH * 0.55,
          vx - baseW * (0.95 + intensity * 0.9) + Math.sin(this.time * 9 + vent.offset) * 5,
          vy - jetH
        );
        ctx.quadraticCurveTo(
          vx,
          vy - jetH - 22 * vent.scale * intensity,
          vx + baseW * (0.95 + intensity * 0.9) + Math.cos(this.time * 8 + vent.offset) * 5,
          vy - jetH
        );
        ctx.quadraticCurveTo(
          vx + baseW * (0.35 + intensity * 0.4),
          vy - jetH * 0.55,
          vx + baseW * 0.55,
          vy
        );
        ctx.closePath();
        ctx.fillStyle = jetGrad;
        ctx.fill();

        // Sinter cone mound around vent opening
        ctx.beginPath();
        ctx.moveTo(vx - 38 * vent.scale, vy + 18 * vent.scale);
        ctx.quadraticCurveTo(vx - 16 * vent.scale, vy - 2 * vent.scale, vx - 12 * vent.scale, vy - 4 * vent.scale);
        ctx.lineTo(vx + 12 * vent.scale, vy - 4 * vent.scale);
        ctx.quadraticCurveTo(vx + 16 * vent.scale, vy - 2 * vent.scale, vx + 38 * vent.scale, vy + 18 * vent.scale);
        ctx.closePath();
        ctx.fillStyle = "#1a2328";
        ctx.fill();
        ctx.strokeStyle = "rgba(217, 160, 91, 0.38)";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Hot mineral lip at vent mouth
        ctx.beginPath();
        ctx.ellipse(vx, vy - 2 * vent.scale, 13 * vent.scale, 4 * vent.scale, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(232, 138, 68, ${(0.35 + intensity * 0.4).toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();
    }

    _drawDroplets(ctx, ox) {
      ctx.save();
      for (const d of this.droplets) {
        const alpha = (1 - d.life / d.maxLife) * 0.72;
        ctx.fillStyle = `rgba(220, 246, 250, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x + ox, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawForegroundRim(ctx, w, h, ox) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-60, h);
      ctx.lineTo(-60, 628);
      ctx.quadraticCurveTo(160 + ox, 608, 390 + ox, 682);
      ctx.quadraticCurveTo(640 + ox, 718, 920 + ox, 678);
      ctx.quadraticCurveTo(1140 + ox, 624, w + 60, 646);
      ctx.lineTo(w + 60, h);
      ctx.closePath();
      ctx.fillStyle = "#080f14";
      ctx.fill();
      ctx.restore();
    }

    _drawEmbers(ctx, ox) {
      ctx.save();
      for (const e of this.embers) {
        const pulse = 0.7 + 0.3 * Math.sin(this.time * 3.1 + e.phase);
        const alpha = e.alpha * pulse;
        ctx.fillStyle = e.warm
          ? `rgba(240, 174, 96, ${alpha.toFixed(3)})`
          : `rgba(116, 214, 206, ${(alpha * 0.8).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(e.x + ox, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawRipples(ctx) {
      ctx.save();
      for (const rp of this.ripples) {
        const t = rp.life / rp.duration;
        const r = rp.r + (rp.maxR - rp.r) * (1 - (1 - t) * (1 - t));
        const alpha = (1 - t) * 0.65;
        ctx.strokeStyle = rp.color.replace(/[\d.]+\)$/, `${alpha.toFixed(3)})`);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawVignette(ctx, w, h) {
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.45, h * 0.28, w * 0.5, h * 0.5, w * 0.72);
      vig.addColorStop(0, "rgba(0, 0, 0, 0)");
      vig.addColorStop(1, "rgba(4, 8, 12, 0.62)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }
  }

  GP.MenuScene = MenuScene;
})(window);
