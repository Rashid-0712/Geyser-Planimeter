(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  function normalizeAngle(angle) {
    let a = angle;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  /**
   * Player-controlled articulated brass Planimeter Rig featuring:
   * - Fixed weighted anchor pole & 2-bone IK linkage arms
   * - Wheeled tracer carriage with magnifier crosshair lens
   * - Physically spinning boundary wheel with vernier drum ticks & trail
   * - Responsive 8-way keyboard controls + optional A* click autopilot
   * - Solid collision detection against field walls, geyser vents, pools & steam
   */
  class PlanimeterRig {
    constructor(playerConfig, fieldConfig) {
      this.cfg = playerConfig;
      this.field = fieldConfig;

      // Fixed polar anchor mounted on the left basalt margin
      this.anchor = {
        x: fieldConfig.LEFT - 32,
        y: (fieldConfig.TOP + fieldConfig.BOTTOM) * 0.5,
      };
      this.armUpper = playerConfig.ARM_UPPER || 610;
      this.armLower = playerConfig.ARM_LOWER || 610;

      // Rig kinematics
      this.x = fieldConfig.LEFT + 66;
      this.y = (fieldConfig.TOP + fieldConfig.BOTTOM) * 0.5;
      this.vx = 0;
      this.vy = 0;
      this.radius = playerConfig.RADIUS || 15;
      this.facing = 0; // radians
      this.speed = 0;
      this.bobPhase = 0;

      // Boundary wheel state
      this.wheelRadius = playerConfig.WHEEL_RADIUS || 11;
      this.wheelAngle = 0;
      this.wheelDistanceMeters = 0;
      this.inPool = false;
      this.inSteamWarning = false;
      this.precisionMode = false;

      // Optional autopilot waypoints (cleared immediately on manual key input)
      this.autopilotWaypoints = [];

      // Collision / feedback state
      this.bumpTimer = 0;
      this.bumpFlash = 0;
      this.onBump = null; // callback(kind, intensity)
      this.trail = [];
      this.trailAccum = 0;
      this.particles = [];
      this.particleTimer = 0;

      // Dash state & VFX
      this.dashTimer = 0;
      this.dashCooldownTimer = 0;
      this.dashDirX = 1;
      this.dashDirY = 0;
      this.afterimages = [];
      this.afterimageTimer = 0;
      this.dashRing = null;

      this.time = 0;
    }

    reset(startX, startY) {
      this.x = startX;
      this.y = startY;
      this.vx = 0;
      this.vy = 0;
      this.speed = 0;
      this.facing = 0;
      this.wheelAngle = 0;
      this.wheelDistanceMeters = 0;
      this.inPool = false;
      this.inSteamWarning = false;
      this.autopilotWaypoints = [];
      this.bumpTimer = 0;
      this.bumpFlash = 0;
      this.trail = [{ x: startX, y: startY, age: 0, pool: false }];
      this.trailAccum = 0;
      this.particles = [];
      this.particleTimer = 0;
      this.dashTimer = 0;
      this.dashCooldownTimer = 0;
      this.afterimages = [];
      this.dashRing = null;
    }

    isDashing() {
      return this.dashTimer > 0;
    }

    getDashCooldownProgress() {
      const cd = this.cfg.DASH_COOLDOWN || 1.15;
      if (this.dashCooldownTimer <= 0) return 1;
      return Math.max(0, Math.min(1, 1 - this.dashCooldownTimer / cd));
    }

    triggerDash(dirX, dirY) {
      if (this.dashTimer > 0 || this.dashCooldownTimer > 0) {
        return false;
      }
      let dx = dirX;
      let dy = dirY;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) {
        dx = Math.cos(this.facing);
        dy = Math.sin(this.facing);
      } else {
        dx /= len;
        dy /= len;
      }

      this.dashDirX = dx;
      this.dashDirY = dy;
      this.dashTimer = this.cfg.DASH_DURATION || 0.22;
      this.dashCooldownTimer = this.cfg.DASH_COOLDOWN || 1.15;
      this.autopilotWaypoints = [];
      this.facing = Math.atan2(dy, dx);
      this.dashRing = { x: this.x, y: this.y, r: this.radius, life: 0, duration: 0.34 };

      // Burst of high-pressure steam sparks behind the carriage
      const back = this.facing + Math.PI;
      for (let i = 0; i < 12; i++) {
        const ang = back + (Math.random() - 0.5) * 0.9;
        const spd = 70 + Math.random() * 140;
        this.particles.push({
          x: this.x + Math.cos(back) * this.radius * 0.7,
          y: this.y + Math.sin(back) * this.radius * 0.7,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 2.6 + Math.random() * 2.2,
          life: 0,
          maxLife: 0.26 + Math.random() * 0.16,
          kind: i % 2 === 0 ? "spark" : "splash",
        });
      }
      return true;
    }

    setAutopilotPath(worldPoints) {
      this.autopilotWaypoints = Array.isArray(worldPoints) ? worldPoints.slice() : [];
    }

    clearAutopilot() {
      this.autopilotWaypoints = [];
    }

    getElbowPoint() {
      const dx = this.x - this.anchor.x;
      const dy = this.y - this.anchor.y;
      const maxReach = this.armUpper + this.armLower - 4;
      const dist = Math.max(0.001, Math.min(maxReach, Math.hypot(dx, dy)));
      const a = this.armUpper;
      const b = this.armLower;

      // Law of cosines for upper arm bend angle
      const cosAngle = Math.max(-1, Math.min(1, (a * a + dist * dist - b * b) / (2 * a * dist)));
      const bend = Math.acos(cosAngle);
      const baseAngle = Math.atan2(dy, dx);

      // Keep elbow curving cleanly upward along the basin margin
      const elbowAngle = baseAngle - bend;
      return {
        x: this.anchor.x + Math.cos(elbowAngle) * a,
        y: this.anchor.y + Math.sin(elbowAngle) * a,
      };
    }

    update(dt, input, vents, pools, fieldConfig) {
      this.time += dt;
      this.bumpTimer = Math.max(0, this.bumpTimer - dt);
      this.bumpFlash = Math.max(0, this.bumpFlash - dt * 3.8);
      this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);

      if (this.dashRing) {
        this.dashRing.life += dt;
        if (this.dashRing.life >= this.dashRing.duration) {
          this.dashRing = null;
        }
      }

      for (let i = this.afterimages.length - 1; i >= 0; i--) {
        this.afterimages[i].life += dt;
        if (this.afterimages[i].life >= this.afterimages[i].maxLife) {
          this.afterimages.splice(i, 1);
        }
      }

      const safeInput = input || {};
      this.precisionMode = Boolean(safeInput.precision);

      // 1. Read keyboard movement vector (8-way normalized)
      let moveX = (safeInput.right ? 1 : 0) - (safeInput.left ? 1 : 0);
      let moveY = (safeInput.down ? 1 : 0) - (safeInput.up ? 1 : 0);

      if (moveX !== 0 || moveY !== 0) {
        this.autopilotWaypoints = [];
        const len = Math.hypot(moveX, moveY);
        moveX /= len;
        moveY /= len;
      } else if (this.autopilotWaypoints.length > 0) {
        // Gentle autopilot following click-selected grid path
        const target = this.autopilotWaypoints[0];
        const tdx = target.x - this.x;
        const tdy = target.y - this.y;
        const tdist = Math.hypot(tdx, tdy);
        if (tdist < 8) {
          this.autopilotWaypoints.shift();
        } else {
          moveX = tdx / tdist;
          moveY = tdy / tdist;
        }
      }

      // 2. Terrain check: mineral pool slow zone
      this.inPool = false;
      for (const pool of pools) {
        const dx = this.x - pool.x;
        const dy = this.y - pool.y;
        const norm =
          (dx * dx) / Math.max(1, pool.rx * pool.rx) +
          (dy * dy) / Math.max(1, pool.ry * pool.ry);
        if (norm <= 1.0) {
          this.inPool = true;
          break;
        }
      }

      // 3. Apply dash override OR normal acceleration, terrain speed limit & damping
      if (this.dashTimer > 0) {
        this.dashTimer = Math.max(0, this.dashTimer - dt);
        const dashSpeed = this.cfg.DASH_SPEED || 620;
        this.vx = this.dashDirX * dashSpeed;
        this.vy = this.dashDirY * dashSpeed;

        this.afterimageTimer += dt;
        if (this.afterimageTimer >= 0.028) {
          this.afterimageTimer = 0;
          this.afterimages.push({
            x: this.x,
            y: this.y,
            facing: this.facing,
            life: 0,
            maxLife: 0.24,
          });
        }
      } else {
        let maxSpeed = this.precisionMode ? this.cfg.PRECISION_SPEED : this.cfg.MAX_SPEED;
        if (this.inPool) {
          maxSpeed *= this.cfg.POOL_SPEED_FACTOR || 0.68;
        }

        if (moveX !== 0 || moveY !== 0) {
          this.vx += moveX * this.cfg.ACCEL * dt;
          this.vy += moveY * this.cfg.ACCEL * dt;
          const spd = Math.hypot(this.vx, this.vy);
          if (spd > maxSpeed) {
            this.vx = (this.vx / spd) * maxSpeed;
            this.vy = (this.vy / spd) * maxSpeed;
          }
        } else {
          const damp = Math.exp(-this.cfg.DRAG * dt);
          this.vx *= damp;
          this.vy *= damp;
          if (Math.hypot(this.vx, this.vy) < 2) {
            this.vx = 0;
            this.vy = 0;
          }
        }
      }

      // 4. Gentle steam pressure push near actively erupting vents
      this.inSteamWarning = false;
      for (const vent of vents) {
        const dx = this.x - vent.x;
        const dy = this.y - vent.y;
        const dist = Math.max(0.001, Math.hypot(dx, dy));
        const steamRange = vent.radius * 3.1;
        if (vent.phaseName === "ERUPT" && dist < steamRange) {
          this.inSteamWarning = true;
          const pushFactor = (1 - dist / steamRange) * (vent.intensity || 0.9);
          const nx = dx / dist;
          const ny = dy / dist;
          this.vx += nx * pushFactor * 260 * dt;
          this.vy += ny * pushFactor * 260 * dt;
        } else if (vent.phaseName === "SURGE" && dist < vent.radius * 2.5) {
          this.inSteamWarning = true;
        }
      }

      // 5. Integrate position and resolve collisions cleanly
      const prevX = this.x;
      const prevY = this.y;

      this.x += this.vx * dt;
      this.y += this.vy * dt;

      this._resolveFieldCollisions(fieldConfig);
      this._resolveVentCollisions(vents);

      // 6. Compute actual displacement to spin the boundary wheel accurately
      const dispX = this.x - prevX;
      const dispY = this.y - prevY;
      const disp = Math.hypot(dispX, dispY);

      this.speed = dt > 0 ? disp / dt : 0;
      if (disp > 0.05) {
        this.wheelAngle += disp / this.wheelRadius;
        const pxPerMeter = (fieldConfig.CELL_SIZE || 44) / (fieldConfig.METERS_PER_CELL || 2);
        this.wheelDistanceMeters += disp / pxPerMeter;
        this.bobPhase += disp * 0.12;

        // Smooth facing turn toward travel direction
        const targetAngle = Math.atan2(dispY, dispX);
        const diff = normalizeAngle(targetAngle - this.facing);
        this.facing += diff * Math.min(1, dt * 14);
      }

      // 7. Record subtle ground wheel-track trail
      this.trailAccum += disp;
      if (this.trailAccum >= 6) {
        this.trailAccum = 0;
        this.trail.push({
          x: this.x,
          y: this.y,
          age: 0,
          pool: this.inPool,
        });
        if (this.trail.length > (this.cfg.MAX_TRAIL || 72)) {
          this.trail.shift();
        }
      }
      for (let i = this.trail.length - 1; i >= 0; i--) {
        this.trail[i].age += dt;
        if (this.trail[i].age > 5.5) {
          this.trail.splice(i, 1);
        }
      }

      // 8. Emit subtle movement dust / pool splash puffs
      if (this.speed > 55) {
        this.particleTimer += dt * (this.inPool ? 16 : 9);
        while (this.particleTimer >= 1) {
          this.particleTimer -= 1;
          const backAngle = this.facing + Math.PI + (Math.random() - 0.5) * 0.9;
          const pSpeed = 16 + Math.random() * 28;
          this.particles.push({
            x: this.x + Math.cos(backAngle) * (this.radius * 0.75),
            y: this.y + Math.sin(backAngle) * (this.radius * 0.75),
            vx: Math.cos(backAngle) * pSpeed,
            vy: Math.sin(backAngle) * pSpeed,
            r: this.inPool ? 3.5 + Math.random() * 3 : 2.5 + Math.random() * 3.5,
            life: 0,
            maxLife: this.inPool ? 0.55 : 0.48,
            kind: this.inPool ? "splash" : "dust",
          });
        }
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= Math.exp(-3.5 * dt);
        p.vy *= Math.exp(-3.5 * dt);
        p.r += (p.kind === "spark" ? -1.5 : 8) * dt;
      }
    }

    _resolveFieldCollisions(F) {
      const minX = F.LEFT + this.radius + 2;
      const maxX = F.RIGHT - this.radius - 2;
      const minY = F.TOP + this.radius + 2;
      const maxY = F.BOTTOM - this.radius - 2;

      let hit = false;
      let hitX = this.x;
      let hitY = this.y;

      if (this.x < minX) {
        this.x = minX;
        if (this.vx < -40) {
          hit = true;
          hitX = F.LEFT + 2;
        }
        this.vx = Math.max(0, this.vx * -0.15);
      } else if (this.x > maxX) {
        this.x = maxX;
        if (this.vx > 40) {
          hit = true;
          hitX = F.RIGHT - 2;
        }
        this.vx = Math.min(0, this.vx * -0.15);
      }

      if (this.y < minY) {
        this.y = minY;
        if (this.vy < -40) {
          hit = true;
          hitY = F.TOP + 2;
        }
        this.vy = Math.max(0, this.vy * -0.15);
      } else if (this.y > maxY) {
        this.y = maxY;
        if (this.vy > 40) {
          hit = true;
          hitY = F.BOTTOM - 2;
        }
        this.vy = Math.min(0, this.vy * -0.15);
      }

      if (hit) {
        this._triggerBump("wall", hitX, hitY, 0.55);
      }
    }

    _resolveVentCollisions(vents) {
      for (const vent of vents) {
        const minDist = vent.radius + this.radius + 5;
        const dx = this.x - vent.x;
        const dy = this.y - vent.y;
        const dist = Math.hypot(dx, dy);

        if (dist < minDist) {
          const safeDist = Math.max(0.001, dist);
          const nx = dx / safeDist;
          const ny = dy / safeDist;

          // Push carriage out along normal so it slides smoothly around curved rim
          this.x = vent.x + nx * minDist;
          this.y = vent.y + ny * minDist;

          const vn = this.vx * nx + this.vy * ny;
          if (vn < 0) {
            const impact = Math.min(1, Math.abs(vn) / 180);
            // Slide along tangent while reflecting only a tiny elastic nudge
            this.vx -= nx * vn * 1.25;
            this.vy -= ny * vn * 1.25;
            if (impact > 0.2) {
              this._triggerBump(
                "vent",
                vent.x + nx * (vent.radius + 2),
                vent.y + ny * (vent.radius + 2),
                impact
              );
            }
          }
        }
      }
    }

    _triggerBump(kind, x, y, intensity) {
      if (this.bumpTimer > 0) {
        return;
      }
      this.bumpTimer = this.cfg.BUMP_COOLDOWN || 0.22;
      this.bumpFlash = Math.min(1, 0.45 + intensity * 0.55);

      // Burst of brass/thermal sparks at collision point
      const sparkCount = kind === "vent" ? 8 : 5;
      for (let i = 0; i < sparkCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 45 + Math.random() * 95 * intensity;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 2.2 + Math.random() * 1.4,
          life: 0,
          maxLife: 0.28 + Math.random() * 0.18,
          kind: "spark",
        });
      }

      if (typeof this.onBump === "function") {
        this.onBump(kind, intensity);
      }
    }

    // -------------------------------------------------------------------------
    // Rendering
    // -------------------------------------------------------------------------

    render(ctx, levelAccent = "#4db8b0") {
      const elbow = this.getElbowPoint();

      this._drawTrail(ctx, levelAccent);
      this._drawDashEffects(ctx, levelAccent);
      this._drawParticles(ctx);
      this._drawLinkageArms(ctx, elbow);
      this._drawAnchorBase(ctx, levelAccent);
      this._drawCarriage(ctx, levelAccent);
      this._drawReadoutBadge(ctx);
    }

    _drawDashEffects(ctx, accent) {
      ctx.save();

      // Expanding dash burst ring
      if (this.dashRing) {
        const t = this.dashRing.life / this.dashRing.duration;
        const r = this.dashRing.r + t * 44;
        const alpha = (1 - t) * 0.72;
        ctx.strokeStyle = `rgba(108, 214, 206, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 3 * (1 - t) + 0.8;
        ctx.beginPath();
        ctx.arc(this.dashRing.x, this.dashRing.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Afterimage silhouettes during high-speed dash
      for (const img of this.afterimages) {
        const alpha = (1 - img.life / img.maxLife) * 0.42;
        ctx.save();
        ctx.translate(img.x, img.y);
        ctx.rotate(img.facing);
        ctx.fillStyle = `rgba(108, 214, 206, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(0, 0, this.radius - 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(240, 190, 122, ${(alpha * 1.1).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // Subtle forward speed streak while actively dashing
      if (this.dashTimer > 0) {
        const back = this.facing + Math.PI;
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2.2;
        for (const offset of [-7, 0, 7]) {
          const px = -Math.sin(this.facing) * offset;
          const py = Math.cos(this.facing) * offset;
          ctx.beginPath();
          ctx.moveTo(this.x + px, this.y + py);
          ctx.lineTo(this.x + px + Math.cos(back) * 34, this.y + py + Math.sin(back) * 34);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      ctx.restore();
    }

    _drawTrail(ctx, accent) {
      if (this.trail.length < 2) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (let i = 1; i < this.trail.length; i++) {
        const p0 = this.trail[i - 1];
        const p1 = this.trail[i];
        const alpha = Math.max(0, 1 - p1.age / 5.5) * (p1.pool ? 0.55 : 0.42);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.strokeStyle = p1.pool
          ? `rgba(108, 214, 206, ${alpha.toFixed(3)})`
          : `rgba(240, 190, 122, ${alpha.toFixed(3)})`;
        ctx.lineWidth = p1.pool ? 3.2 : 2.1;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawParticles(ctx) {
      ctx.save();
      for (const p of this.particles) {
        const t = p.life / p.maxLife;
        const alpha = (1 - t) * (p.kind === "spark" ? 0.92 : 0.45);
        const r = Math.max(0.6, p.r);
        if (p.kind === "spark") {
          ctx.fillStyle = `rgba(255, 198, 108, ${alpha.toFixed(3)})`;
        } else if (p.kind === "splash") {
          ctx.fillStyle = `rgba(138, 232, 224, ${alpha.toFixed(3)})`;
        } else {
          ctx.fillStyle = `rgba(222, 236, 240, ${alpha.toFixed(3)})`;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawLinkageArms(ctx, elbow) {
      const ax = this.anchor.x;
      const ay = this.anchor.y;
      const bx = this.x;
      const by = this.y;

      ctx.save();
      ctx.lineCap = "round";

      // Soft cast shadow on ground
      ctx.strokeStyle = "rgba(0, 0, 0, 0.36)";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(ax + 4, ay + 7);
      ctx.lineTo(elbow.x + 4, elbow.y + 7);
      ctx.lineTo(bx + 4, by + 7);
      ctx.stroke();

      // Upper pole arm (dark brass backing)
      ctx.strokeStyle = "#5c4222";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.stroke();

      // Upper pole arm highlight sheen
      ctx.strokeStyle = "#d9a05b";
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.stroke();

      // Lower tracer arm
      ctx.strokeStyle = "#5c4222";
      ctx.lineWidth = 6.8;
      ctx.beginPath();
      ctx.moveTo(elbow.x, elbow.y);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = "#ecc07d";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(elbow.x, elbow.y);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Machined elbow hinge joint
      ctx.fillStyle = "#18242e";
      ctx.strokeStyle = "#f0be7a";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(elbow.x, elbow.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#4db8b0";
      ctx.beginPath();
      ctx.arc(elbow.x, elbow.y, 3.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    _drawAnchorBase(ctx, accent) {
      const { x, y } = this.anchor;
      ctx.save();
      ctx.translate(x, y);

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.beginPath();
      ctx.arc(2, 4, 22, 0, Math.PI * 2);
      ctx.fill();

      // Weighted brass anchor pad
      const grad = ctx.createRadialGradient(-4, -4, 3, 0, 0, 21);
      grad.addColorStop(0, "#f0c88a");
      grad.addColorStop(0.55, "#8b6334");
      grad.addColorStop(1, "#332515");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#f0be7a";
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner bolt ring
      ctx.fillStyle = "#152028";
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();

      const pulse = 0.65 + Math.sin(this.time * 2.6) * 0.35;
      ctx.fillStyle = accent;
      ctx.globalAlpha = pulse;
      ctx.beginPath();
      ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Tiny "PIVOT" label
      ctx.font = '700 8px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = "rgba(240, 190, 122, 0.8)";
      ctx.textAlign = "center";
      ctx.fillText("PIVOT", 0, 31);

      ctx.restore();
    }

    _drawCarriage(ctx, accent) {
      const bob = this.speed > 12 ? Math.sin(this.bobPhase) * 1.15 : 0;

      ctx.save();
      ctx.translate(this.x, this.y + bob);

      // Steam / collision warning halo
      if (this.inSteamWarning || this.bumpFlash > 0.05) {
        const ringAlpha = Math.max(
          this.bumpFlash * 0.85,
          this.inSteamWarning ? 0.38 + Math.sin(this.time * 16) * 0.16 : 0
        );
        ctx.strokeStyle = `rgba(255, 134, 72, ${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, this.radius + 7, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Precision mode calibration ring
      if (this.precisionMode) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = "rgba(108, 214, 206, 0.72)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, this.radius + 11, this.time * 1.4, this.time * 1.4 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Contact shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.44)";
      ctx.beginPath();
      ctx.ellipse(2, 5, this.radius + 3, this.radius, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(this.facing);

      // Rear-side yoke bracket holding the spinning Boundary Wheel
      this._drawBoundaryWheel(ctx);

      // Main brass tracer carriage chassis
      ctx.fillStyle = "#182630";
      ctx.strokeStyle = this.bumpFlash > 0.25 ? "#ffb06a" : "#f0be7a";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, this.radius - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner metallic bezel ring
      ctx.strokeStyle = "rgba(217, 160, 91, 0.4)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, this.radius - 4.5, 0, Math.PI * 2);
      ctx.stroke();

      // Forward direction pointer fin
      ctx.fillStyle = "#f0be7a";
      ctx.beginPath();
      ctx.moveTo(this.radius + 6, 0);
      ctx.lineTo(this.radius - 4, -5);
      ctx.lineTo(this.radius - 4, 5);
      ctx.closePath();
      ctx.fill();

      // Magnifier crosshair lens glowing with basin accent
      const lensGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, 7.5);
      lensGrad.addColorStop(0, "rgba(255, 255, 255, 0.85)");
      lensGrad.addColorStop(0.5, accent);
      lensGrad.addColorStop(1, "#0f2a30");
      ctx.fillStyle = lensGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();

      // Fine lens crosshair
      ctx.strokeStyle = "rgba(10, 18, 24, 0.68)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-5, 0);
      ctx.lineTo(5, 0);
      ctx.moveTo(0, -5);
      ctx.lineTo(0, 5);
      ctx.stroke();

      ctx.restore();
    }

    /**
     * Draws the rotating knurled Planimeter Boundary Wheel & brass yoke
     * mounted laterally to the carriage axis. Ticks scroll directly from
     * actual wheelAngle displacement so rolling feels physical & precise.
     */
    _drawBoundaryWheel(ctx) {
      const wheelY = -this.radius - 6;
      const wheelW = 18;
      const wheelH = 8;

      ctx.save();
      // Brass mounting yoke struts connecting carriage to wheel axle
      ctx.strokeStyle = "#c9924c";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-6, -this.radius + 3);
      ctx.lineTo(-6, wheelY);
      ctx.moveTo(6, -this.radius + 3);
      ctx.lineTo(6, wheelY);
      ctx.stroke();

      // Axle bar
      ctx.strokeStyle = "#f0be7a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-11, wheelY);
      ctx.lineTo(11, wheelY);
      ctx.stroke();

      // Cylindrical integrating wheel drum
      ctx.beginPath();
      ctx.roundRect(-wheelW * 0.5, wheelY - wheelH * 0.5, wheelW, wheelH, 2.5);
      ctx.fillStyle = "#26333c";
      ctx.fill();
      ctx.strokeStyle = "#f0be7a";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Clip inside drum to render rolling knurled ticks
      ctx.save();
      ctx.clip();
      const spacing = 4.5;
      const phase = ((this.wheelAngle * 5.2) % spacing + spacing) % spacing;
      ctx.strokeStyle = "rgba(240, 212, 162, 0.85)";
      ctx.lineWidth = 1.1;
      for (let tx = -wheelW * 0.5 - spacing + phase; tx <= wheelW * 0.5 + spacing; tx += spacing) {
        ctx.beginPath();
        ctx.moveTo(tx, wheelY - wheelH * 0.5);
        ctx.lineTo(tx, wheelY + wheelH * 0.5);
        ctx.stroke();
      }
      ctx.restore();

      // Tiny rotating index dial cap on side of the wheel
      const dialX = wheelW * 0.5 + 3.5;
      ctx.fillStyle = "#142029";
      ctx.strokeStyle = "#f0be7a";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(dialX, wheelY, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "#6cd6ce";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(dialX, wheelY);
      ctx.lineTo(
        dialX + Math.cos(this.wheelAngle) * 3.2,
        wheelY + Math.sin(this.wheelAngle) * 3.2
      );
      ctx.stroke();

      ctx.restore();
    }

    _drawReadoutBadge(ctx) {
      const distText = `${this.wheelDistanceMeters.toFixed(1)} m`;
      const x = this.x;
      const y = this.y - this.radius - 26;

      ctx.save();
      ctx.font = '700 9.5px ui-monospace, "Cascadia Mono", Consolas, monospace';
      const w = 48;
      ctx.fillStyle = "rgba(9, 16, 22, 0.82)";
      ctx.strokeStyle = this.precisionMode
        ? "rgba(108, 214, 206, 0.65)"
        : "rgba(217, 160, 91, 0.42)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x - w * 0.5, y - 8, w, 15, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = this.precisionMode ? "#6cd6ce" : "#f0be7a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(distText, x, y);
      ctx.restore();
    }
  }

  GP.PlanimeterRig = PlanimeterRig;
})(window);
