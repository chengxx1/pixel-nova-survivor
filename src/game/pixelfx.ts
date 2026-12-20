/**
 * pixelfx-inspired Dual-Buffer Pixel VFX Renderer.
 *
 * Implements the two-buffer pixel art VFX architecture:
 * 1) `color` buffer: crisp integer pixels, hard palette ramp steps, and 4x4 Bayer
 *    ordered dithering for fadeouts (never blurry alpha mush).
 * 2) `light` buffer: subtle additive RGB glow (k = 0.25..0.55) stamped around
 *    explosions, nova shockwaves, chain lightning, and pickups, composited with
 *    Canvas2D `'lighter'` blending over the pixel-art scene.
 */

export type Rgb = [number, number, number];

// Curated neo-retro hard palette ramps (dark edge -> mid -> bright -> white-hot core)
export const PAL = {
  fire: [
    [66, 15, 32],
    [185, 28, 28],
    [249, 115, 22],
    [253, 224, 71],
    [255, 255, 245],
  ] as Rgb[],
  nova: [
    [49, 16, 107],
    [168, 85, 247],
    [244, 114, 182],
    [103, 232, 249],
    [255, 255, 255],
  ] as Rgb[],
  electric: [
    [14, 116, 144],
    [56, 189, 248],
    [250, 204, 21],
    [254, 249, 195],
    [255, 255, 255],
  ] as Rgb[],
  cyber: [
    [15, 58, 122],
    [37, 99, 235],
    [34, 211, 238],
    [165, 243, 252],
    [255, 255, 255],
  ] as Rgb[],
  acid: [
    [6, 78, 59],
    [22, 163, 74],
    [74, 222, 128],
    [217, 249, 157],
    [255, 255, 255],
  ] as Rgb[],
  gold: [
    [120, 53, 15],
    [217, 119, 6],
    [250, 204, 21],
    [254, 240, 138],
    [255, 255, 255],
  ] as Rgb[],
  crimson: [
    [69, 10, 26],
    [190, 18, 60],
    [244, 63, 94],
    [253, 164, 175],
    [255, 255, 255],
  ] as Rgb[],
};

// Classic 4x4 Bayer ordered dither matrix (0..15)
const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -9 * t);
}

function easeOutQuart(t: number): number {
  const inv = 1 - Math.min(1, Math.max(0, t));
  return 1 - inv * inv * inv * inv;
}

// Deterministic fast hash for pixel lightning & seeded sparks (no visual jitter flicker)
function hash01(n: number): number {
  let x = (n | 0) * 374761393;
  x = (x ^ (x >> 13)) * 1274126177;
  return ((x ^ (x >> 16)) >>> 0) / 4294967295;
}

interface DebrisBit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  ramp: Rgb[];
  drag: number;
  glow: number;
}

interface ShockwaveRingFx {
  x: number;
  y: number;
  maxRadius: number;
  t: number;
  duration: number;
  ramp: Rgb[];
  thickness: number;
  lightK: number;
  layer: 'back' | 'front';
}

interface ExplosionCoreFx {
  x: number;
  y: number;
  radius: number;
  t: number;
  duration: number;
  ramp: Rgb[];
  seed: number;
  lightK: number;
}

interface LightningArcFx {
  points: Array<{ x: number; y: number }>;
  t: number;
  duration: number;
  ramp: Rgb[];
  seed: number;
}

interface SparkleBurstFx {
  x: number;
  y: number;
  t: number;
  duration: number;
  ramp: Rgb[];
  radius: number;
}

export class PixelFxSystem {
  private width = 320;
  private height = 180;

  private colorCanvas: HTMLCanvasElement;
  private colorCtx: CanvasRenderingContext2D;
  private colorImg: ImageData;
  private colorU8: Uint8ClampedArray;

  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D;
  private lightImg: ImageData;
  private lightU8: Uint8ClampedArray;

  private debris: DebrisBit[] = [];
  private rings: ShockwaveRingFx[] = [];
  private cores: ExplosionCoreFx[] = [];
  private arcs: LightningArcFx[] = [];
  private sparkles: SparkleBurstFx[] = [];
  private seedCounter = 1;

  constructor(width: number, height: number) {
    this.colorCanvas = document.createElement('canvas');
    this.colorCtx = this.colorCanvas.getContext('2d')!;
    this.lightCanvas = document.createElement('canvas');
    this.lightCtx = this.lightCanvas.getContext('2d')!;
    this.colorImg = this.colorCtx.createImageData(1, 1);
    this.colorU8 = this.colorImg.data;
    this.lightImg = this.lightCtx.createImageData(1, 1);
    this.lightU8 = this.lightImg.data;
    this.resize(width, height);
  }

  public resize(width: number, height: number): void {
    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));
    if (w === this.width && h === this.height && this.colorCanvas.width === w) return;
    this.width = w;
    this.height = h;
    this.colorCanvas.width = w;
    this.colorCanvas.height = h;
    this.lightCanvas.width = w;
    this.lightCanvas.height = h;
    this.colorImg = this.colorCtx.createImageData(w, h);
    this.colorU8 = this.colorImg.data;
    this.lightImg = this.lightCtx.createImageData(w, h);
    this.lightU8 = this.lightImg.data;
  }

  public clearAll(): void {
    this.debris.length = 0;
    this.rings.length = 0;
    this.cores.length = 0;
    this.arcs.length = 0;
    this.sparkles.length = 0;
  }

  private nextSeed(): number {
    this.seedCounter = (this.seedCounter + 1) & 0x7fffffff;
    return this.seedCounter;
  }

  // ==========================================================================
  // HIGH-LEVEL VFX SPAWNERS
  // ==========================================================================

  public spawnExplosion(
    x: number,
    y: number,
    scale = 1,
    ramp: Rgb[] = PAL.fire,
    debrisCount = 12,
  ): void {
    const seed = this.nextSeed();
    this.cores.push({
      x,
      y,
      radius: Math.max(6, 11 * scale),
      t: 0,
      duration: 0.28 + scale * 0.08,
      ramp,
      seed,
      lightK: Math.min(0.6, 0.35 + scale * 0.1),
    });

    if (scale >= 1.15) {
      this.rings.push({
        x,
        y,
        maxRadius: 18 * scale,
        t: 0,
        duration: 0.28 + scale * 0.06,
        ramp,
        thickness: scale >= 1.8 ? 3 : 2,
        lightK: 0.42,
        layer: 'front',
      });
    }

    const capped = Math.min(36, debrisCount);
    for (let i = 0; i < capped; i++) {
      if (this.debris.length >= 260) break;
      const angle = (i / capped) * Math.PI * 2 + (hash01(seed + i * 17) - 0.5) * 0.65;
      const spd = (28 + hash01(seed + i * 31) * 85) * Math.min(1.8, 0.75 + scale * 0.45);
      const maxLife = 0.2 + hash01(seed + i * 47) * 0.28 * Math.min(1.5, scale);
      this.debris.push({
        x: x + Math.cos(angle) * 2,
        y: y + Math.sin(angle) * 2,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        size: hash01(seed + i * 59) > 0.68 ? 2 : 1,
        life: 0,
        maxLife,
        ramp,
        drag: 3.4,
        glow: 0.28,
      });
    }
  }

  public spawnHitSparks(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    ramp: Rgb[] = PAL.cyber,
    count = 5,
  ): void {
    const seed = this.nextSeed();
    const baseAngle = Math.atan2(dirY, dirX);
    for (let i = 0; i < count; i++) {
      if (this.debris.length >= 260) break;
      const spread = (hash01(seed + i * 23) - 0.5) * 1.6;
      const spd = 42 + hash01(seed + i * 41) * 75;
      this.debris.push({
        x,
        y,
        vx: Math.cos(baseAngle + spread) * spd,
        vy: Math.sin(baseAngle + spread) * spd,
        size: i === 0 ? 2 : 1,
        life: 0,
        maxLife: 0.12 + hash01(seed + i * 67) * 0.14,
        ramp,
        drag: 5.2,
        glow: 0.26,
      });
    }
  }

  public spawnNovaPulse(x: number, y: number, maxRadius: number): void {
    const seed = this.nextSeed();
    this.rings.push({
      x,
      y,
      maxRadius,
      t: 0,
      duration: 0.42,
      ramp: PAL.nova,
      thickness: 4,
      lightK: 0.52,
      layer: 'front',
    });
    // Secondary trailing inner echo ring
    this.rings.push({
      x,
      y,
      maxRadius: maxRadius * 0.72,
      t: -0.04,
      duration: 0.36,
      ramp: PAL.cyber,
      thickness: 2,
      lightK: 0.32,
      layer: 'back',
    });
    // Radial plasma sparks
    const sparks = 18;
    for (let i = 0; i < sparks; i++) {
      if (this.debris.length >= 260) break;
      const a = (i / sparks) * Math.PI * 2 + hash01(seed + i * 19) * 0.25;
      const spd = maxRadius * (1.8 + hash01(seed + i * 37) * 0.9);
      this.debris.push({
        x: x + Math.cos(a) * 6,
        y: y + Math.sin(a) * 6,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: i % 3 === 0 ? 2 : 1,
        life: 0,
        maxLife: 0.26 + hash01(seed + i * 53) * 0.16,
        ramp: i % 2 === 0 ? PAL.nova : PAL.cyber,
        drag: 3.6,
        glow: 0.36,
      });
    }
  }

  public spawnChainArc(points: Array<{ x: number; y: number }>): void {
    if (points.length < 2) return;
    const seed = this.nextSeed();
    this.arcs.push({
      points: points.map((p) => ({ x: p.x, y: p.y })),
      t: 0,
      duration: 0.22,
      ramp: PAL.electric,
      seed,
    });
    for (let i = 1; i < points.length; i++) {
      this.sparkles.push({
        x: points[i].x,
        y: points[i].y,
        t: 0,
        duration: 0.18,
        ramp: PAL.electric,
        radius: 6,
      });
      this.spawnHitSparks(points[i].x, points[i].y, 0, -1, PAL.electric, 4);
    }
  }

  public spawnPickupSparkle(x: number, y: number, ramp: Rgb[] = PAL.cyber): void {
    this.sparkles.push({
      x,
      y,
      t: 0,
      duration: 0.22,
      ramp,
      radius: 5,
    });
    this.spawnHitSparks(x, y, 0, -1, ramp, 3);
  }

  public spawnHealRing(x: number, y: number): void {
    this.rings.push({
      x,
      y,
      maxRadius: 24,
      t: 0,
      duration: 0.36,
      ramp: PAL.acid,
      thickness: 2,
      lightK: 0.4,
      layer: 'front',
    });
    this.spawnPickupSparkle(x, y, PAL.acid);
  }

  public spawnLevelUpBurst(x: number, y: number): void {
    this.rings.push({
      x,
      y,
      maxRadius: 68,
      t: 0,
      duration: 0.55,
      ramp: PAL.gold,
      thickness: 4,
      lightK: 0.55,
      layer: 'front',
    });
    this.rings.push({
      x,
      y,
      maxRadius: 46,
      t: 0,
      duration: 0.45,
      ramp: PAL.cyber,
      thickness: 3,
      lightK: 0.42,
      layer: 'back',
    });
    this.spawnExplosion(x, y, 1.4, PAL.gold, 24);
  }

  public spawnTelegraphRing(x: number, y: number, radius: number): void {
    this.rings.push({
      x,
      y,
      maxRadius: radius,
      t: 0,
      duration: 0.35,
      ramp: PAL.crimson,
      thickness: 2,
      lightK: 0.34,
      layer: 'back',
    });
  }

  public spawnThrusterDot(x: number, y: number, vx: number, vy: number): void {
    if (this.debris.length >= 250) return;
    this.debris.push({
      x,
      y,
      vx,
      vy,
      size: 1,
      life: 0,
      maxLife: 0.16,
      ramp: PAL.cyber,
      drag: 2.2,
      glow: 0.24,
    });
  }

  // ==========================================================================
  // SIMULATION TICK
  // ==========================================================================

  public update(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const b = this.debris[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.debris.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-b.drag * dt);
      b.vx *= damp;
      b.vy *= damp;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      if (r.t >= r.duration) {
        this.rings.splice(i, 1);
      }
    }

    for (let i = this.cores.length - 1; i >= 0; i--) {
      const c = this.cores[i];
      c.t += dt;
      if (c.t >= c.duration) {
        this.cores.splice(i, 1);
      }
    }

    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.t += dt;
      if (a.t >= a.duration) {
        this.arcs.splice(i, 1);
      }
    }

    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const s = this.sparkles[i];
      s.t += dt;
      if (s.t >= s.duration) {
        this.sparkles.splice(i, 1);
      }
    }
  }

  // ==========================================================================
  // PIXEL BUFFER PRIMITIVES (INTEGER + 4x4 BAYER DITHER + ADDITIVE LIGHT)
  // ==========================================================================

  private clearBuffers(): void {
    this.colorU8.fill(0);
    this.lightU8.fill(0);
  }

  private setColorPx(x: number, y: number, rgb: Rgb, alpha = 1): void {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    if (alpha < 0.99) {
      const threshold = (BAYER4[((iy & 3) << 2) | (ix & 3)] + 0.5) / 16;
      if (alpha <= threshold) return;
    }
    const idx = (iy * this.width + ix) << 2;
    this.colorU8[idx] = rgb[0];
    this.colorU8[idx + 1] = rgb[1];
    this.colorU8[idx + 2] = rgb[2];
    this.colorU8[idx + 3] = 255;
  }

  private addLightDisc(cx: number, cy: number, radius: number, rgb: Rgb, k: number): void {
    if (k <= 0.01 || radius <= 0.5) return;
    const r = Math.ceil(radius);
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(this.width - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(this.height - 1, Math.ceil(cy + r));
    const invR2 = 1 / (radius * radius);
    const lr = rgb[0] * k;
    const lg = rgb[1] * k;
    const lb = rgb[2] * k;

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const dy2 = dy * dy;
      let idx = (y * this.width + minX) << 2;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const d2 = (dx * dx + dy2) * invR2;
        if (d2 < 1) {
          const falloff = (1 - d2) * (1 - d2);
          const nr = this.lightU8[idx] + lr * falloff;
          const ng = this.lightU8[idx + 1] + lg * falloff;
          const nb = this.lightU8[idx + 2] + lb * falloff;
          this.lightU8[idx] = nr > 255 ? 255 : nr;
          this.lightU8[idx + 1] = ng > 255 ? 255 : ng;
          this.lightU8[idx + 2] = nb > 255 ? 255 : nb;
          this.lightU8[idx + 3] = 255;
        }
        idx += 4;
      }
    }
  }

  private drawDitherDisc(cx: number, cy: number, radius: number, rgb: Rgb, alpha: number): void {
    const r = Math.ceil(radius);
    const r2 = radius * radius;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(this.width - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(this.height - 1, Math.ceil(cy + r));
    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) {
          this.setColorPx(x, y, rgb, alpha);
        }
      }
    }
  }

  private drawPixelRing(
    cx: number,
    cy: number,
    radius: number,
    thickness: number,
    ramp: Rgb[],
    alpha: number,
  ): void {
    const outer = radius;
    const inner = Math.max(0, radius - thickness);
    const outer2 = outer * outer;
    const inner2 = inner * inner;
    const mid = (outer + inner) * 0.5;
    const minX = Math.max(0, Math.floor(cx - outer - 1));
    const maxX = Math.min(this.width - 1, Math.ceil(cx + outer + 1));
    const minY = Math.max(0, Math.floor(cy - outer - 1));
    const maxY = Math.min(this.height - 1, Math.ceil(cy + outer + 1));

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const dy2 = dy * dy;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const d2 = dx * dx + dy2;
        if (d2 <= outer2 && d2 >= inner2) {
          const dist = Math.sqrt(d2);
          const edgeNorm = 1 - Math.min(1, Math.abs(dist - mid) / Math.max(0.8, thickness * 0.55));
          const rampIdx = Math.min(
            ramp.length - 1,
            Math.max(0, Math.floor(edgeNorm * ramp.length)),
          );
          this.setColorPx(x, y, ramp[rampIdx], alpha * (0.55 + edgeNorm * 0.45));
        }
      }
    }
  }

  private drawPixelLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    rgb: Rgb,
    alpha: number,
    thick = false,
  ): void {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      this.setColorPx(ix0, iy0, rgb, alpha);
      if (thick) {
        this.setColorPx(ix0 + 1, iy0, rgb, alpha * 0.75);
        this.setColorPx(ix0, iy0 + 1, rgb, alpha * 0.75);
      }
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = err * 2;
      if (e2 > -dy) {
        err -= dy;
        ix0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  private drawJaggedBolt(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    ramp: Rgb[],
    alpha: number,
    seed: number,
  ): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(3, Math.min(12, Math.floor(len / 9)));
    const nx = len > 0.1 ? -dy / len : 0;
    const ny = len > 0.1 ? dx / len : 0;

    let px = ax;
    let py = ay;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const jitter =
        i === steps ? 0 : (hash01(seed + i * 71) - 0.5) * Math.min(11, len * 0.24);
      const qx = ax + dx * f + nx * jitter;
      const qy = ay + dy * f + ny * jitter;

      // Outer electric glow stroke
      this.drawPixelLine(px, py, qx, qy, ramp[1], alpha * 0.85, true);
      // White-hot inner core stroke
      this.drawPixelLine(px, py, qx, qy, ramp[4], alpha, false);
      if (i % 2 === 0) {
        this.addLightDisc(qx, qy, 8, ramp[2], 0.3 * alpha);
      }
      px = qx;
      py = qy;
    }
  }

  // ==========================================================================
  // COMPOSITING PASSES ('back' behind sprites, 'front' in front of sprites)
  // ==========================================================================

  public renderLayer(
    targetCtx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    layer: 'back' | 'front',
    ambientGlows?: Array<{ x: number; y: number; r: number; rgb: Rgb; k: number }>,
  ): void {
    this.clearBuffers();
    let hasPixels = false;

    // Subtle additive light around hero / gems / bolts on the 'back' pass
    if (layer === 'back' && ambientGlows) {
      for (const g of ambientGlows) {
        const sx = g.x - camX;
        const sy = g.y - camY;
        if (sx + g.r < 0 || sy + g.r < 0 || sx - g.r > this.width || sy - g.r > this.height) {
          continue;
        }
        this.addLightDisc(sx, sy, g.r, g.rgb, g.k);
        hasPixels = true;
      }
    }

    // Shockwave rings
    for (const r of this.rings) {
      if (r.layer !== layer || r.t < 0) continue;
      const p = Math.min(1, r.t / r.duration);
      const sx = r.x - camX;
      const sy = r.y - camY;
      const rad = Math.max(2, r.maxRadius * easeOutExpo(p));
      if (sx + rad < -4 || sy + rad < -4 || sx - rad > this.width + 4 || sy - rad > this.height + 4) {
        continue;
      }
      const alpha = 1 - p * p;
      const thick = Math.max(1, r.thickness * (1 - p * 0.55));
      this.drawPixelRing(sx, sy, rad, thick, r.ramp, alpha);
      this.addLightDisc(sx, sy, rad * 1.15, r.ramp[2], r.lightK * (1 - p));
      hasPixels = true;
    }

    if (layer === 'front') {
      // Multi-stage pixelfx explosions (white hero frame -> core + shadow rim -> dither smoke)
      for (const c of this.cores) {
        const p = Math.min(1, c.t / c.duration);
        const sx = c.x - camX;
        const sy = c.y - camY;
        const maxR = c.radius * 1.4;
        if (
          sx + maxR < 0 ||
          sy + maxR < 0 ||
          sx - maxR > this.width ||
          sy - maxR > this.height
        ) {
          continue;
        }
        hasPixels = true;

        if (p < 0.16) {
          // 1-2 frame white-hot hero flash
          const flashR = c.radius * (0.55 + p * 3.2);
          this.drawDitherDisc(sx, sy, flashR, c.ramp[4], 1);
          this.addLightDisc(sx, sy, flashR * 2.1, c.ramp[3], c.lightK * 1.15);
        } else {
          const ep = easeOutQuart((p - 0.16) / 0.84);
          const outerR = c.radius * (0.75 + ep * 0.65);
          const alpha = Math.max(0, 1 - ep * 1.05);
          // Dark base ramp silhouette
          this.drawDitherDisc(sx + 1, sy + 1, outerR, c.ramp[0], alpha * 0.9);
          // Main flame body (offset slightly top-left for directional light!)
          this.drawDitherDisc(sx, sy, outerR * 0.86, c.ramp[1], alpha);
          // Mid hot core
          if (ep < 0.72) {
            this.drawDitherDisc(
              sx - 1,
              sy - 1,
              outerR * (0.62 - ep * 0.5),
              c.ramp[2],
              1 - ep * 0.9,
            );
          }
          // Bright pinpoint center
          if (ep < 0.42) {
            this.drawDitherDisc(sx - 1, sy - 1, outerR * (0.35 - ep * 0.6), c.ramp[3], 1);
          }
          // Cutout dark-smoke hole at tail end so it dissipates like authentic pixel fire
          if (ep > 0.45) {
            const smokePuffs = 3;
            for (let k = 0; k < smokePuffs; k++) {
              const ang = hash01(c.seed + k * 29) * Math.PI * 2;
              const dist = outerR * (0.35 + ep * 0.4);
              this.drawDitherDisc(
                sx + Math.cos(ang) * dist,
                sy + Math.sin(ang) * dist - ep * 3,
                Math.max(1.5, outerR * 0.35 * (1 - ep)),
                c.ramp[0],
                (1 - ep) * 0.7,
              );
            }
          }
          this.addLightDisc(sx, sy, outerR * 1.9, c.ramp[2], c.lightK * (1 - ep));
        }
      }

      // Forking pixel lightning arcs
      for (const arc of this.arcs) {
        const p = Math.min(1, arc.t / arc.duration);
        const alpha = 1 - p * p;
        const jitterFrame = Math.floor(arc.t * 28);
        for (let i = 0; i < arc.points.length - 1; i++) {
          const a = arc.points[i];
          const b = arc.points[i + 1];
          this.drawJaggedBolt(
            a.x - camX,
            a.y - camY,
            b.x - camX,
            b.y - camY,
            arc.ramp,
            alpha,
            arc.seed + i * 131 + jitterFrame * 17,
          );
        }
        hasPixels = true;
      }

      // Cross-star pickup & zap sparkles
      for (const s of this.sparkles) {
        const p = Math.min(1, s.t / s.duration);
        const sx = Math.round(s.x - camX);
        const sy = Math.round(s.y - camY);
        if (sx < -8 || sy < -8 || sx > this.width + 8 || sy > this.height + 8) continue;
        const arm = Math.max(1, Math.round(s.radius * Math.sin(p * Math.PI)));
        const col = p < 0.35 ? s.ramp[4] : s.ramp[2];
        const alpha = 1 - p * 0.7;
        for (let d = -arm; d <= arm; d++) {
          this.setColorPx(sx + d, sy, col, alpha);
          this.setColorPx(sx, sy + d, col, alpha);
        }
        this.addLightDisc(sx, sy, s.radius * 1.8, s.ramp[2], 0.38 * (1 - p));
        hasPixels = true;
      }

      // Sharp pixel debris & spark bits
      for (const b of this.debris) {
        const p = b.life / b.maxLife;
        const sx = Math.round(b.x - camX);
        const sy = Math.round(b.y - camY);
        if (sx < -4 || sy < -4 || sx > this.width + 4 || sy > this.height + 4) continue;
        const rampIdx = Math.max(
          0,
          Math.min(b.ramp.length - 1, Math.floor((1 - p) * b.ramp.length)),
        );
        const rgb = b.ramp[rampIdx];
        const alpha = p > 0.65 ? (1 - p) / 0.35 : 1;
        this.setColorPx(sx, sy, rgb, alpha);
        if (b.size > 1 && p < 0.6) {
          this.setColorPx(sx + 1, sy, rgb, alpha);
          this.setColorPx(sx, sy + 1, rgb, alpha);
          this.setColorPx(sx + 1, sy + 1, b.ramp[Math.max(0, rampIdx - 1)], alpha * 0.85);
        }
        if (b.glow > 0.05 && p < 0.55) {
          this.addLightDisc(sx, sy, 3.2, rgb, b.glow * (1 - p));
        }
        hasPixels = true;
      }
    }

    if (!hasPixels) return;

    // Blit crisp pixel color buffer
    this.colorCtx.putImageData(this.colorImg, 0, 0);
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = false;
    targetCtx.globalCompositeOperation = 'source-over';
    targetCtx.drawImage(this.colorCanvas, 0, 0);

    // Blit additive glow buffer
    this.lightCtx.putImageData(this.lightImg, 0, 0);
    targetCtx.globalCompositeOperation = 'lighter';
    targetCtx.drawImage(this.lightCanvas, 0, 0);
    targetCtx.restore();
  }
}
