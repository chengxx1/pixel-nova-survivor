import { RetroAudioEngine } from './audio';
import { PAL, PixelFxSystem, type Rgb } from './pixelfx';
import { type BakedSprite, getSpriteBank, type SpriteBank } from './sprites';
import type {
  EnemyEntity,
  EnemyKind,
  FloatingNumber,
  GameDebugSnapshot,
  GamePhase,
  HeroState,
  HudSnapshot,
  LayoutMode,
  PickupEntity,
  PickupKind,
  ProjectileEntity,
  UpgradeChoice,
  WeaponLevels,
} from './types';
import { rollUpgradeChoices, xpRequiredForLevel } from './upgrades';

const ARENA_HALF = 520;
const MAX_ENEMIES = 72;
const MAX_PICKUPS = 130;
const WAVE_DURATION_SEC = 22;

interface Star {
  x: number;
  y: number;
  layer: number; // 0 far, 1 mid, 2 near
  color: string;
  twinklePhase: number;
  size: number;
}

interface DemoEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  kind: 'drone' | 'splitter';
  animOffset: number;
}

interface VirtualStick {
  active: boolean;
  pointerId: number;
  originX: number;
  originY: number;
  currX: number;
  currY: number;
  vecX: number;
  vecY: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onScoreMilestone: (score: number, bestScore: number, level: number, elapsedSec: number) => void;
  onGameOver: (score: number, bestScore: number, level: number, elapsedSec: number) => void;
}

export class PixelNovaEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sprites: SpriteBank;
  private fx: PixelFxSystem;
  private audio: RetroAudioEngine;
  private callbacks: EngineCallbacks;

  private logicalW = 426;
  private logicalH = 240;
  private pixelScale = 3;
  private layoutMode: LayoutMode = 'landscape';

  private phase: GamePhase = 'title';
  private pausedByHost = false;
  private phaseBeforeHostPause: GamePhase = 'title';

  // Persistent / run stats
  private score = 0;
  private bestScore = 0;
  private runStartedBest = 0;
  private isNewBest = false;
  private level = 1;
  private xp = 0;
  private xpToNext = xpRequiredForLevel(1);
  private kills = 0;
  private wave = 1;
  private elapsedSec = 0;
  private lastScoreSaveMark = 0;
  private scoreDirty = false;
  private scoreFlushCooldown = 0;

  // Entities
  private hero: HeroState;
  private weapons: WeaponLevels;
  private enemies: EnemyEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private pickups: PickupEntity[] = [];
  private floatingNums: FloatingNumber[] = [];
  private levelUpChoices: UpgradeChoice[] = [];
  private nextEntityId = 1;

  // Weapon timers
  private plasmaTimer = 0.12;
  private novaTimer = 2.6;
  private chainTimer = 1.1;
  private orbitAngle = 0;
  private thrusterTimer = 0;

  // Wave & Spawn Director
  private spawnTimer = 0.25;
  private earlyWaveSpawned = false;
  private bossesSpawnedForWave = new Set<number>();
  private bannerText: string | null = null;
  private bannerAccent: 'cyan' | 'gold' | 'danger' = 'cyan';
  private bannerTimer = 0;

  // Game-feel juice (real-time decoupled trauma shake + overlapping-safe hit-stop)
  private trauma = 0;
  private shakeTime = 0;
  private shakeX = 0;
  private shakeY = 0;
  private hitStopRemaining = 0;
  private hitStopScale = 1;
  private screenFlashAlpha = 0;
  private screenFlashColor = '#ffffff';
  private lastBigFlashAt = 0;

  // Camera
  private camX = 0;
  private camY = 0;

  // Starfield & Title Attract Mode
  private stars: Star[] = [];
  private demoTime = 0;
  private demoDrones: DemoEntity[] = [];
  private demoShotTimer = 0.35;
  private demoNovaTimer = 2.8;

  // Input state
  private keysDown = new Set<string>();
  private stick: VirtualStick = {
    active: false,
    pointerId: -1,
    originX: 0,
    originY: 0,
    currX: 0,
    currY: 0,
    vecX: 0,
    vecY: 0,
  };

  // Loop management
  private rafId: number | null = null;
  private lastFrameTs = 0;
  private hudSyncAccumulator = 0;

  constructor(
    canvas: HTMLCanvasElement,
    audio: RetroAudioEngine,
    callbacks: EngineCallbacks,
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
    this.sprites = getSpriteBank();
    this.audio = audio;
    this.callbacks = callbacks;
    this.fx = new PixelFxSystem(this.logicalW, this.logicalH);

    this.hero = this.createInitialHero();
    this.weapons = this.createInitialWeapons();

    this.generateStars();
    this.seedDemoEntities();
    this.handleResize();
    this.bindInputListeners();
  }

  private createInitialHero(): HeroState {
    return {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      facingX: 0,
      facingY: -1,
      hp: 100,
      maxHp: 100,
      invulnTimer: 0,
      hitFlash: 0,
      scaleX: 1,
      scaleY: 1,
      animTime: 0,
    };
  }

  private createInitialWeapons(): WeaponLevels {
    return {
      plasma: 1,
      orbit: 1,
      nova: 1,
      chain: 1,
      thrusters: 0,
      magnet: 0,
      haste: 0,
    };
  }

  private generateStars(): void {
    this.stars = [];
    const paletteFar = ['#312e81', '#3b4a7a', '#4338ca', '#475569'];
    const paletteMid = ['#60a5fa', '#818cf8', '#a78bfa', '#67e8f9'];
    const paletteNear = ['#e0f2fe', '#fef08a', '#f5d0fe', '#ffffff'];
    let s = 1337;
    const rand = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 150; i++) {
      const layer = i < 75 ? 0 : i < 125 ? 1 : 2;
      const pal = layer === 0 ? paletteFar : layer === 1 ? paletteMid : paletteNear;
      this.stars.push({
        x: rand() * 800,
        y: rand() * 800,
        layer,
        color: pal[Math.floor(rand() * pal.length)],
        twinklePhase: rand() * Math.PI * 2,
        size: layer === 2 && rand() > 0.72 ? 2 : 1,
      });
    }
  }

  private seedDemoEntities(): void {
    this.demoDrones = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const dist = 78 + (i % 3) * 18;
      this.demoDrones.push({
        x: Math.cos(ang) * dist,
        y: Math.sin(ang) * dist,
        vx: 0,
        vy: 0,
        hp: 20,
        kind: i % 3 === 0 ? 'splitter' : 'drone',
        animOffset: i * 0.4,
      });
    }
  }

  // ==========================================================================
  // PUBLIC LIFECYCLE & CONTROL API
  // ==========================================================================

  public setSavedBestScore(best: number): void {
    this.bestScore = Math.max(this.bestScore, Math.floor(best));
    this.lastScoreSaveMark = Math.max(this.lastScoreSaveMark, this.bestScore);
    this.emitHud();
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameTs = performance.now();
    const step = (ts: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
      this.lastFrameTs = ts;
      this.tick(rawDt);
      this.render();
      this.rafId = window.requestAnimationFrame(step);
    };
    this.rafId = window.requestAnimationFrame(step);
  }

  public renderImmediateFirstFrame(): void {
    this.render();
  }

  public handleResize(): void {
    const cssW = Math.max(240, window.innerWidth);
    const cssH = Math.max(240, window.innerHeight);
    this.layoutMode = cssW >= cssH ? 'landscape' : 'portrait';
    this.pixelScale = Math.min(cssW, cssH) >= 600 ? 3 : 2;
    this.logicalW = Math.max(160, Math.round(cssW / this.pixelScale));
    this.logicalH = Math.max(160, Math.round(cssH / this.pixelScale));

    if (this.canvas.width !== this.logicalW || this.canvas.height !== this.logicalH) {
      this.canvas.width = this.logicalW;
      this.canvas.height = this.logicalH;
      this.ctx.imageSmoothingEnabled = false;
      this.fx.resize(this.logicalW, this.logicalH);
    }
    this.updateCamera(1);
    this.emitHud();
  }

  public startNewRun(): void {
    if (this.pausedByHost) return;
    this.audio.unlock();
    this.audio.resetStreak();
    this.audio.playUiClick();

    this.phase = 'playing';
    this.score = 0;
    this.runStartedBest = this.bestScore;
    this.isNewBest = false;
    this.level = 1;
    this.xp = 0;
    this.xpToNext = xpRequiredForLevel(1);
    this.kills = 0;
    this.wave = 1;
    this.elapsedSec = 0;
    this.lastScoreSaveMark = this.bestScore;
    this.scoreDirty = false;
    this.scoreFlushCooldown = 0;

    this.hero = this.createInitialHero();
    this.weapons = this.createInitialWeapons();
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.floatingNums = [];
    this.levelUpChoices = [];
    this.fx.clearAll();

    this.plasmaTimer = 0.12;
    this.novaTimer = 2.6;
    this.chainTimer = 1.05;
    this.orbitAngle = 0;
    this.spawnTimer = 0.25;
    this.earlyWaveSpawned = false;
    this.bossesSpawnedForWave.clear();

    this.trauma = 0;
    this.hitStopRemaining = 0;
    this.hitStopScale = 1;
    this.screenFlashAlpha = 0;
    this.clearStick();

    this.showBanner('WAVE 1 — SWARM DETECTED', 'cyan', 2.2);
    this.updateCamera(1);
    this.fx.spawnHealRing(this.hero.x, this.hero.y);
    this.emitHud();
  }

  public restartGame(): void {
    if (this.pausedByHost) return;
    this.startNewRun();
  }

  public toggleManualPause(): void {
    if (this.pausedByHost) return;
    if (this.phase === 'playing') {
      this.flushScoreMilestone(true);
      this.phase = 'paused';
      this.clearInputs();
      this.audio.playUiClick();
      this.audio.setPaused(true);
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.resumeFromManualPause();
    }
  }

  public resumeFromManualPause(): void {
    if (this.pausedByHost) return;
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.audio.setPaused(false);
    this.audio.playUiClick();
    this.emitHud();
  }

  public setHostPaused(paused: boolean): void {
    if (paused === this.pausedByHost) return;
    this.pausedByHost = paused;
    if (paused) {
      this.flushScoreMilestone(true);
      this.phaseBeforeHostPause = this.phase;
      this.clearInputs();
      this.audio.setPaused(true);
      if (this.phase === 'playing') {
        this.phase = 'paused';
      }
    } else {
      const targetPhase = this.phaseBeforeHostPause;
      this.phase = targetPhase;
      this.audio.setPaused(this.phase === 'paused');
      this.lastFrameTs = performance.now();
    }
    this.emitHud();
  }

  public selectUpgrade(index: number): boolean {
    if (this.pausedByHost || this.phase !== 'levelup') return false;
    const choice = this.levelUpChoices[index];
    if (!choice) return false;

    this.applyUpgrade(choice);
    this.levelUpChoices = [];
    this.phase = 'playing';
    this.audio.playUpgradePick();
    this.fx.spawnLevelUpBurst(this.hero.x, this.hero.y);
    this.hero.scaleX = 1.28;
    this.hero.scaleY = 0.78;
    this.addTrauma(0.24);
    this.showBanner(`${choice.title} UPGRADED!`, 'gold', 1.7);

    // Check if overflow XP triggers another level immediately
    if (this.xp >= this.xpToNext) {
      this.triggerLevelUp();
    }
    this.emitHud();
    return true;
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public isHostPaused(): boolean {
    return this.pausedByHost;
  }

  public getDebugSnapshot(): GameDebugSnapshot {
    return {
      phase: this.phase,
      score: Math.floor(this.score),
      bestScore: Math.floor(this.bestScore),
      level: this.level,
      xp: Math.floor(this.xp),
      xpToNext: Math.floor(this.xpToNext),
      hp: Math.ceil(this.hero.hp),
      maxHp: this.hero.maxHp,
      kills: this.kills,
      enemyCount: this.enemies.length,
      gemCount: this.pickups.length,
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
      levelUpChoicesCount: this.levelUpChoices.length,
      pausedByHost: this.pausedByHost,
      layoutMode: this.layoutMode,
    };
  }

  public getHudSnapshot(): HudSnapshot {
    const boss = this.enemies.find((e) => e.kind === 'boss') ?? null;
    const hasteMult = this.getHasteMult();
    const plasmaMax = this.getPlasmaCooldown() * hasteMult;
    const novaMax = this.getNovaCooldown() * hasteMult;
    const chainMax = this.getChainCooldown() * hasteMult;

    return {
      phase: this.phase,
      score: Math.floor(this.score),
      bestScore: Math.floor(this.bestScore),
      isNewBest: this.isNewBest,
      level: this.level,
      xp: Math.floor(this.xp),
      xpToNext: Math.floor(this.xpToNext),
      hp: Math.ceil(this.hero.hp),
      maxHp: this.hero.maxHp,
      kills: this.kills,
      wave: this.wave,
      elapsedSec: this.elapsedSec,
      bossName: boss ? 'DREADNOUGHT NOVA' : null,
      bossHp: boss ? Math.max(0, Math.ceil(boss.hp)) : 0,
      bossMaxHp: boss ? boss.maxHp : 0,
      weapons: { ...this.weapons },
      cooldownPct: {
        plasma: Math.max(0, Math.min(1, 1 - this.plasmaTimer / Math.max(0.05, plasmaMax))),
        orbit: 1,
        nova: Math.max(0, Math.min(1, 1 - this.novaTimer / Math.max(0.1, novaMax))),
        chain: Math.max(0, Math.min(1, 1 - this.chainTimer / Math.max(0.1, chainMax))),
      },
      levelUpChoices: this.levelUpChoices,
      pausedByHost: this.pausedByHost,
      layoutMode: this.layoutMode,
      bannerText: this.bannerTimer > 0 ? this.bannerText : null,
      bannerAccent: this.bannerAccent,
    };
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(this.getHudSnapshot());
  }

  // ==========================================================================
  // INPUT BINDING (WASD / ARROWS + FLOATING VIRTUAL THUMBSTICK)
  // ==========================================================================

  private bindInputListeners(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }
      if (this.pausedByHost) return;
      this.audio.unlock();
      this.keysDown.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.clearInputs();
    });

    // Floating virtual thumbstick anywhere on the game canvas
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.pausedByHost || this.phase !== 'playing') return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.audio.unlock();
      const pt = this.clientToLogical(e.clientX, e.clientY);
      this.stick.active = true;
      this.stick.pointerId = e.pointerId;
      this.stick.originX = pt.x;
      this.stick.originY = pt.y;
      this.stick.currX = pt.x;
      this.stick.currY = pt.y;
      this.stick.vecX = 0;
      this.stick.vecY = 0;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.stick.active || e.pointerId !== this.stick.pointerId) return;
      if (this.pausedByHost || this.phase !== 'playing') {
        this.clearStick();
        return;
      }
      const pt = this.clientToLogical(e.clientX, e.clientY);
      const dx = pt.x - this.stick.originX;
      const dy = pt.y - this.stick.originY;
      const dist = Math.hypot(dx, dy);
      const maxPull = 22;
      const deadzone = 3;

      if (dist <= deadzone) {
        this.stick.currX = pt.x;
        this.stick.currY = pt.y;
        this.stick.vecX = 0;
        this.stick.vecY = 0;
      } else {
        const clamped = Math.min(dist, maxPull);
        const mag = Math.min(1, (dist - deadzone) / (maxPull - deadzone));
        const nx = dx / dist;
        const ny = dy / dist;
        this.stick.currX = this.stick.originX + nx * clamped;
        this.stick.currY = this.stick.originY + ny * clamped;
        this.stick.vecX = nx * mag;
        this.stick.vecY = ny * mag;
      }
    });

    const endStick = (e: PointerEvent) => {
      if (this.stick.active && e.pointerId === this.stick.pointerId) {
        this.clearStick();
      }
    };
    this.canvas.addEventListener('pointerup', endStick);
    this.canvas.addEventListener('pointercancel', endStick);
  }

  private clientToLogical(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * this.logicalW;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * this.logicalH;
    return { x, y };
  }

  private clearStick(): void {
    this.stick.active = false;
    this.stick.pointerId = -1;
    this.stick.vecX = 0;
    this.stick.vecY = 0;
  }

  private clearInputs(): void {
    this.keysDown.clear();
    this.clearStick();
  }

  private sampleMovementInput(): { x: number; y: number } {
    let kx = 0;
    let ky = 0;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) kx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) kx += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) ky -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) ky += 1;

    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      return { x: kx / len, y: ky / len };
    }
    if (this.stick.active) {
      return { x: this.stick.vecX, y: this.stick.vecY };
    }
    return { x: 0, y: 0 };
  }

  // ==========================================================================
  // GAME-FEEL JUICE HELPERS (REAL-TIME DECAYING TRAUMA + HIT-STOP)
  // ==========================================================================

  private addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  private triggerHitStop(duration: number, slowScale = 0.08): void {
    // Overlapping-safe hit-stop: skip if one is already active to avoid multi-kill freeze lock!
    if (this.hitStopRemaining > 0.005) return;
    this.hitStopRemaining = Math.min(0.12, duration);
    this.hitStopScale = slowScale;
  }

  private triggerSubtleFlash(color: string, alpha: number): void {
    // Respect WCAG photosensitivity limit (max ~3 flashes/sec)
    const now = performance.now();
    if (now - this.lastBigFlashAt < 360) return;
    this.lastBigFlashAt = now;
    this.screenFlashColor = color;
    this.screenFlashAlpha = Math.min(0.32, alpha);
  }

  private updateRealTimeJuice(realDt: number): void {
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 2.6 * realDt);
      this.shakeTime += realDt * 34;
      const shake = this.trauma * this.trauma * 5.2;
      this.shakeX = Math.sin(this.shakeTime * 1.7) * shake;
      this.shakeY = Math.sin(this.shakeTime * 2.3 + 0.9) * shake;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }

    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - realDt);
      if (this.hitStopRemaining <= 0) {
        this.hitStopScale = 1;
      }
    }

    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - realDt * 2.2);
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - realDt);
    }
  }

  private showBanner(text: string, accent: 'cyan' | 'gold' | 'danger', duration = 2.0): void {
    this.bannerText = text;
    this.bannerAccent = accent;
    this.bannerTimer = duration;
    this.emitHud();
  }

  // ==========================================================================
  // CORE TICK
  // ==========================================================================

  private tick(realDt: number): void {
    if (this.pausedByHost) return;

    this.updateRealTimeJuice(realDt);

    if (this.phase === 'title') {
      this.tickTitleBackdrop(realDt);
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    const simDt = realDt * (this.hitStopRemaining > 0 ? this.hitStopScale : 1);
    this.elapsedSec += simDt;

    // Advance waves
    const newWave = 1 + Math.floor(this.elapsedSec / WAVE_DURATION_SEC);
    if (newWave > this.wave) {
      this.wave = newWave;
      const waveBonus = 120 * (this.wave - 1);
      this.addScore(waveBonus);
      this.spawnFloatingNumber(this.hero.x, this.hero.y - 14, `+${waveBonus} WAVE!`, '#facc15', true);
      if (this.wave % 3 === 0) {
        this.showBanner(`WAVE ${this.wave} — DREADNOUGHT BOSS!`, 'danger', 2.8);
      } else {
        this.showBanner(`WAVE ${this.wave} — INTENSITY UP`, 'cyan', 2.2);
      }
    }

    this.updateHero(simDt);
    this.updateWaveSpawner(simDt);
    this.updateWeapons(simDt);
    this.updateProjectiles(simDt);
    this.updateEnemies(simDt);
    this.updatePickups(simDt);
    this.updateFloatingNumbers(simDt);
    this.fx.update(simDt);
    this.updateCamera(simDt);

    // Throttled live persistence whenever a new best score has been reached
    if (this.scoreFlushCooldown > 0) {
      this.scoreFlushCooldown = Math.max(0, this.scoreFlushCooldown - realDt);
    }
    if (this.scoreDirty && this.scoreFlushCooldown <= 0) {
      this.flushScoreMilestone(false);
    }

    this.hudSyncAccumulator += realDt;
    if (this.hudSyncAccumulator >= 0.08) {
      this.hudSyncAccumulator = 0;
      this.emitHud();
    }
  }

  private tickTitleBackdrop(dt: number): void {
    this.demoTime += dt;
    // Graceful Lissajous patrol for live starfighter showcase behind title modal
    const nextX = Math.sin(this.demoTime * 0.65) * 65;
    const nextY = Math.sin(this.demoTime * 1.15) * 32;
    const vx = (nextX - this.hero.x) / Math.max(0.001, dt);
    const vy = (nextY - this.hero.y) / Math.max(0.001, dt);
    this.hero.x = nextX;
    this.hero.y = nextY;
    const spd = Math.hypot(vx, vy);
    if (spd > 1) {
      this.hero.facingX = vx / spd;
      this.hero.facingY = vy / spd;
    }
    this.hero.animTime += dt;
    this.orbitAngle += dt * 3.1;

    this.thrusterTimer -= dt;
    if (this.thrusterTimer <= 0) {
      this.thrusterTimer = 0.045;
      this.fx.spawnThrusterDot(
        this.hero.x - this.hero.facingX * 7,
        this.hero.y - this.hero.facingY * 7,
        -this.hero.facingX * 26 + (Math.random() - 0.5) * 10,
        -this.hero.facingY * 26 + (Math.random() - 0.5) * 10,
      );
    }

    // Orbit ambient demo drones & fire occasional demo bursts
    for (let i = 0; i < this.demoDrones.length; i++) {
      const d = this.demoDrones[i];
      const ang = this.demoTime * 0.45 + (i / this.demoDrones.length) * Math.PI * 2;
      const dist = 74 + Math.sin(this.demoTime * 1.3 + i) * 16;
      d.x = this.hero.x + Math.cos(ang) * dist;
      d.y = this.hero.y + Math.sin(ang) * dist;
    }

    this.demoShotTimer -= dt;
    if (this.demoShotTimer <= 0 && this.demoDrones.length > 0) {
      this.demoShotTimer = 0.48;
      const target = this.demoDrones[Math.floor(this.demoTime * 2) % this.demoDrones.length];
      this.fx.spawnChainArc([
        { x: this.hero.x, y: this.hero.y },
        { x: target.x, y: target.y },
      ]);
      this.fx.spawnExplosion(target.x, target.y, 0.78, PAL.fire, 8);
    }

    this.demoNovaTimer -= dt;
    if (this.demoNovaTimer <= 0) {
      this.demoNovaTimer = 3.2;
      this.fx.spawnNovaPulse(this.hero.x, this.hero.y, 58);
    }

    this.fx.update(dt);
    this.updateCamera(dt);
  }

  // ==========================================================================
  // HERO MOVEMENT & WEAPON STATS
  // ==========================================================================

  private getHeroMoveSpeed(): number {
    return 76 * (1 + this.weapons.thrusters * 0.16);
  }

  private getHasteMult(): number {
    return Math.pow(0.87, this.weapons.haste);
  }

  private getMagnetRadius(): number {
    return 66 * (1 + this.weapons.magnet * 0.42);
  }

  private getPlasmaCooldown(): number {
    const table = [0.32, 0.3, 0.26, 0.25, 0.21, 0.2, 0.18];
    return table[Math.min(table.length - 1, this.weapons.plasma - 1)];
  }

  private getNovaCooldown(): number {
    return Math.max(1.75, 4.0 * Math.pow(0.88, this.weapons.nova - 1));
  }

  private getChainCooldown(): number {
    return Math.max(1.0, 2.35 * Math.pow(0.9, this.weapons.chain - 1));
  }

  private updateHero(dt: number): void {
    const input = this.sampleMovementInput();
    const moveSpeed = this.getHeroMoveSpeed();
    const targetVx = input.x * moveSpeed;
    const targetVy = input.y * moveSpeed;

    // Snappy arcade acceleration
    const accel = Math.min(1, dt * 16);
    this.hero.vx += (targetVx - this.hero.vx) * accel;
    this.hero.vy += (targetVy - this.hero.vy) * accel;

    this.hero.x += this.hero.vx * dt;
    this.hero.y += this.hero.vy * dt;

    // Soft arena boundary clamp
    const bound = ARENA_HALF - 12;
    this.hero.x = Math.max(-bound, Math.min(bound, this.hero.x));
    this.hero.y = Math.max(-bound, Math.min(bound, this.hero.y));

    const speed = Math.hypot(this.hero.vx, this.hero.vy);
    if (speed > 6) {
      this.hero.facingX = this.hero.vx / speed;
      this.hero.facingY = this.hero.vy / speed;
      this.thrusterTimer -= dt;
      if (this.thrusterTimer <= 0) {
        this.thrusterTimer = 0.036;
        this.fx.spawnThrusterDot(
          this.hero.x - this.hero.facingX * 7 + (Math.random() - 0.5) * 2,
          this.hero.y - this.hero.facingY * 7 + (Math.random() - 0.5) * 2,
          -this.hero.facingX * 28,
          -this.hero.facingY * 28,
        );
      }
    } else {
      // Gently face nearest threat when stationary
      const nearest = this.findNearestEnemy(this.hero.x, this.hero.y, 190);
      if (nearest) {
        const dx = nearest.x - this.hero.x;
        const dy = nearest.y - this.hero.y;
        const d = Math.hypot(dx, dy);
        if (d > 1) {
          this.hero.facingX = dx / d;
          this.hero.facingY = dy / d;
        }
      }
    }

    this.hero.animTime += dt;
    if (this.hero.invulnTimer > 0) this.hero.invulnTimer = Math.max(0, this.hero.invulnTimer - dt);
    if (this.hero.hitFlash > 0) this.hero.hitFlash = Math.max(0, this.hero.hitFlash - dt);

    // Return squash-and-stretch scale to (1, 1)
    const spring = Math.min(1, dt * 14);
    this.hero.scaleX += (1 - this.hero.scaleX) * spring;
    this.hero.scaleY += (1 - this.hero.scaleY) * spring;
  }

  private damageHero(amount: number, sourceX: number, sourceY: number): void {
    if (this.hero.invulnTimer > 0 || this.phase !== 'playing') return;
    this.hero.hp = Math.max(0, this.hero.hp - amount);
    this.hero.invulnTimer = 0.58;
    this.hero.hitFlash = 0.14;
    this.hero.scaleX = 1.3;
    this.hero.scaleY = 0.72;

    const dx = this.hero.x - sourceX;
    const dy = this.hero.y - sourceY;
    const d = Math.max(1, Math.hypot(dx, dy));
    this.hero.vx += (dx / d) * 65;
    this.hero.vy += (dy / d) * 65;

    this.audio.playHurt();
    this.addTrauma(0.55);
    this.triggerHitStop(0.055, 0.1);
    this.triggerSubtleFlash('#f43f5e', 0.24);
    this.fx.spawnHitSparks(this.hero.x, this.hero.y, dx / d, dy / d, PAL.crimson, 10);
    this.spawnFloatingNumber(this.hero.x, this.hero.y - 10, `-${Math.ceil(amount)}`, '#fb7185', true);

    if (this.hero.hp <= 0) {
      this.handleGameOver();
    } else {
      this.emitHud();
    }
  }

  private handleGameOver(): void {
    this.phase = 'gameover';
    this.clearInputs();
    this.audio.playGameOver();
    this.fx.spawnExplosion(this.hero.x, this.hero.y, 1.9, PAL.nova, 32);
    this.addTrauma(0.85);

    const finalScore = Math.floor(this.score);
    if (finalScore > this.bestScore) {
      this.bestScore = finalScore;
      this.isNewBest = true;
    }

    this.callbacks.onGameOver(finalScore, this.bestScore, this.level, this.elapsedSec);
    this.emitHud();
  }

  // ==========================================================================
  // WAVE & MINI-BOSS DIRECTOR
  // ==========================================================================

  private updateWaveSpawner(dt: number): void {
    // Spawn Mini-Boss on Wave 3, 6, 9...
    if (this.wave % 3 === 0 && !this.bossesSpawnedForWave.has(this.wave)) {
      this.bossesSpawnedForWave.add(this.wave);
      this.spawnBoss();
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;

    if (!this.earlyWaveSpawned) {
      // Immediate crisp opening engagement within ~0.25s around player at safe distance!
      this.earlyWaveSpawned = true;
      const count = 5;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + 0.3;
        const dist = 74 + (i % 2) * 14;
        this.spawnEnemyAtAngle('drone', angle, dist);
      }
      this.spawnTimer = 1.55;
      return;
    }

    const baseInterval = Math.max(0.45, 1.48 - this.wave * 0.11);
    this.spawnTimer = baseInterval;

    if (this.enemies.length >= MAX_ENEMIES) return;

    const batchSize = Math.min(6, 2 + Math.floor(this.wave * 0.65));
    const minDist = Math.min(this.logicalW, this.logicalH) * 0.44;
    const maxDist = Math.max(this.logicalW, this.logicalH) * 0.56;

    for (let i = 0; i < batchSize; i++) {
      if (this.enemies.length >= MAX_ENEMIES) break;
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.max(82, minDist + Math.random() * Math.max(24, maxDist - minDist));
      const kind = this.pickEnemyKind();
      this.spawnEnemyAtAngle(kind, angle, dist);
    }
  }

  private pickEnemyKind(): EnemyKind {
    const r = Math.random();
    if (this.elapsedSec < 12) {
      return 'drone';
    }
    if (this.wave === 1) {
      return r < 0.8 ? 'drone' : 'charger';
    }
    if (this.wave === 2) {
      if (r < 0.55) return 'drone';
      if (r < 0.8) return 'charger';
      return 'splitter';
    }
    if (r < 0.44) return 'drone';
    if (r < 0.72) return 'charger';
    return 'splitter';
  }

  private spawnEnemyAtAngle(kind: EnemyKind, angle: number, dist: number): void {
    const bound = ARENA_HALF - 16;
    const x = Math.max(-bound, Math.min(bound, this.hero.x + Math.cos(angle) * dist));
    const y = Math.max(-bound, Math.min(bound, this.hero.y + Math.sin(angle) * dist));
    this.spawnEnemy(kind, x, y);
  }

  private spawnEnemy(kind: EnemyKind, x: number, y: number): void {
    const waveScale = 1 + (this.wave - 1) * 0.24;
    let hp = 22;
    let radius = 6.5;
    let speed = 28;
    let damage = 12;
    let scoreValue = 25;

    if (kind === 'drone') {
      hp = Math.round(22 * waveScale);
      radius = 6.5;
      speed = 28 + Math.min(20, this.wave * 2);
      damage = 11;
      scoreValue = 25;
    } else if (kind === 'charger') {
      hp = Math.round(54 * waveScale);
      radius = 7.5;
      speed = 24 + Math.min(16, this.wave * 1.5);
      damage = 18;
      scoreValue = 65;
    } else if (kind === 'splitter') {
      hp = Math.round(42 * waveScale);
      radius = 7.5;
      speed = 22 + Math.min(14, this.wave * 1.5);
      damage = 14;
      scoreValue = 55;
    } else if (kind === 'miniSplitter') {
      hp = Math.round(16 * waveScale);
      radius = 4.5;
      speed = 42 + Math.min(18, this.wave * 2);
      damage = 9;
      scoreValue = 20;
    } else if (kind === 'boss') {
      hp = Math.round(360 * (1 + (this.wave - 3) * 0.32));
      radius = 13;
      speed = 21;
      damage = 24;
      scoreValue = 380;
    }

    this.enemies.push({
      id: this.nextEntityId++,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      kbX: 0,
      kbY: 0,
      hp,
      maxHp: hp,
      radius,
      speed,
      contactDamage: damage,
      scoreValue,
      hitFlash: 0,
      scaleX: 0.5,
      scaleY: 1.4,
      animOffset: Math.random() * 6,
      aiTimer: kind === 'charger' ? 1.8 + Math.random() * 1.4 : 2.6,
      aiState: 'chase',
      dashVx: 0,
      dashVy: 0,
      bladeHitCooldown: 0,
    });
  }

  private spawnBoss(): void {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.max(92, Math.min(this.logicalW, this.logicalH) * 0.45);
    this.spawnEnemyAtAngle('boss', angle, dist);
    this.audio.playBossAlert();
    this.addTrauma(0.45);
    this.emitHud();
  }

  // ==========================================================================
  // 4 AUTO-FIRE WEAPONS (PLASMA BLASTER, ORBIT BLADES, NOVA PULSE, CHAIN ARC)
  // ==========================================================================

  private updateWeapons(dt: number): void {
    const hasteMult = this.getHasteMult();

    // 1) Plasma Blaster
    this.plasmaTimer -= dt;
    if (this.plasmaTimer <= 0) {
      const target = this.findNearestEnemy(this.hero.x, this.hero.y, 200);
      if (target) {
        this.firePlasmaBlaster(target);
        this.plasmaTimer = this.getPlasmaCooldown() * hasteMult;
      } else {
        this.plasmaTimer = 0.08;
      }
    }

    // 2) Orbit Blades (always spinning around hero!)
    const bladeCount = this.weapons.orbit + 1;
    const orbitRadius = 25 + this.weapons.orbit * 2.5;
    const orbitSpeed = (3.1 + this.weapons.orbit * 0.35) / Math.max(0.55, hasteMult);
    const bladeDamage = 14 + this.weapons.orbit * 5;
    this.orbitAngle = (this.orbitAngle + orbitSpeed * dt) % (Math.PI * 2);

    for (let i = 0; i < bladeCount; i++) {
      const ang = this.orbitAngle + (i / bladeCount) * Math.PI * 2;
      const bx = this.hero.x + Math.cos(ang) * orbitRadius;
      const by = this.hero.y + Math.sin(ang) * orbitRadius;
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        if (e.bladeHitCooldown > 0) continue;
        const d = Math.hypot(e.x - bx, e.y - by);
        if (d <= e.radius + 5.5) {
          e.bladeHitCooldown = 0.26;
          const kdx = e.x - this.hero.x;
          const kdy = e.y - this.hero.y;
          const kd = Math.max(1, Math.hypot(kdx, kdy));
          this.damageEnemy(e, bladeDamage, (kdx / kd) * 65, (kdy / kd) * 65, PAL.nova);
        }
      }
    }

    // 3) Nova Pulse (expanding shockwave ring)
    this.novaTimer -= dt;
    if (this.novaTimer <= 0) {
      this.fireNovaPulse();
      this.novaTimer = this.getNovaCooldown() * hasteMult;
    }

    // 4) Chain Arc (forking pixel lightning)
    this.chainTimer -= dt;
    if (this.chainTimer <= 0) {
      const fired = this.fireChainArc();
      this.chainTimer = fired ? this.getChainCooldown() * hasteMult : 0.2;
    }
  }

  private firePlasmaBlaster(target: EnemyEntity): void {
    const lv = this.weapons.plasma;
    const boltCount = lv >= 7 ? 5 : lv >= 6 ? 4 : lv >= 4 ? 3 : lv >= 2 ? 2 : 1;
    const damage = 18 + (lv - 1) * 5;
    const pierce = lv >= 6 ? 2 : lv >= 3 ? 1 : 0;
    const speed = lv >= 5 ? 275 : 245;

    const baseAng = Math.atan2(target.y - this.hero.y, target.x - this.hero.x);
    const spreadStep = 0.14;

    for (let i = 0; i < boltCount; i++) {
      const offset = (i - (boltCount - 1) / 2) * spreadStep;
      const ang = baseAng + offset;
      this.projectiles.push({
        x: this.hero.x + Math.cos(ang) * 7,
        y: this.hero.y + Math.sin(ang) * 7,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        damage,
        radius: 3.2,
        life: 0,
        maxLife: 1.05,
        pierceLeft: pierce,
        hitIds: new Set(),
        fromEnemy: false,
        color: lv >= 5 ? 'amber' : 'cyan',
      });
    }
    this.audio.playShoot();
  }

  private fireNovaPulse(): void {
    const lv = this.weapons.nova;
    const radius = 58 + (lv - 1) * 13;
    const damage = 24 + (lv - 1) * 12;

    this.fx.spawnNovaPulse(this.hero.x, this.hero.y, radius);
    this.audio.playNova();
    this.addTrauma(0.28);
    this.hero.scaleX = 1.24;
    this.hero.scaleY = 0.82;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dx = e.x - this.hero.x;
      const dy = e.y - this.hero.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= radius + e.radius) {
        const d = Math.max(1, dist);
        const kb = e.kind === 'boss' ? 28 : 118;
        this.damageEnemy(e, damage, (dx / d) * kb, (dy / d) * kb, PAL.nova);
      }
    }
  }

  private fireChainArc(): boolean {
    const first = this.findNearestEnemy(this.hero.x, this.hero.y, 160);
    if (!first) return false;

    const lv = this.weapons.chain;
    const maxTargets = 2 + lv * 2 - 1; // Lv1 = 3, Lv2 = 5, Lv3 = 7...
    const damage = 20 + (lv - 1) * 9;
    const hopRange = 86;

    const points: Array<{ x: number; y: number }> = [{ x: this.hero.x, y: this.hero.y }];
    const hitSet = new Set<number>();
    const targets: EnemyEntity[] = [first];
    hitSet.add(first.id);

    let curr = first;
    while (targets.length < maxTargets) {
      let best: EnemyEntity | null = null;
      let bestDist = hopRange;
      for (const e of this.enemies) {
        if (hitSet.has(e.id) || e.hp <= 0) continue;
        const d = Math.hypot(e.x - curr.x, e.y - curr.y);
        if (d < bestDist) {
          bestDist = d;
          best = e;
        }
      }
      if (!best) break;
      hitSet.add(best.id);
      targets.push(best);
      curr = best;
    }

    for (const t of targets) {
      points.push({ x: t.x, y: t.y });
    }
    this.fx.spawnChainArc(points);
    this.audio.playChain();
    this.addTrauma(0.14);

    for (const t of targets) {
      if (this.enemies.includes(t)) {
        this.damageEnemy(t, damage, 0, 0, PAL.electric);
      }
    }
    return true;
  }

  private findNearestEnemy(x: number, y: number, maxRange: number): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestDist2 = maxRange * maxRange;
    for (const e of this.enemies) {
      const dx = e.x - x;
      const dy = e.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        best = e;
      }
    }
    return best;
  }

  // ==========================================================================
  // PROJECTILES, ENEMIES & PICKUPS SIMULATION
  // ==========================================================================

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.projectiles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.fromEnemy) {
        const d = Math.hypot(p.x - this.hero.x, p.y - this.hero.y);
        if (d <= p.radius + 5.5) {
          this.damageHero(p.damage, p.x, p.y);
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      // Hero projectile vs enemies
      let consumed = false;
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        if (p.hitIds.has(e.id)) continue;
        const dist = Math.hypot(p.x - e.x, p.y - e.y);
        if (dist <= e.radius + p.radius) {
          p.hitIds.add(e.id);
          const spd = Math.max(1, Math.hypot(p.vx, p.vy));
          const kb = e.kind === 'boss' ? 12 : 46;
          this.damageEnemy(
            e,
            p.damage,
            (p.vx / spd) * kb,
            (p.vy / spd) * kb,
            p.color === 'amber' ? PAL.gold : PAL.cyber,
          );
          if (p.pierceLeft > 0) {
            p.pierceLeft -= 1;
          } else {
            consumed = true;
            break;
          }
        }
      }
      if (consumed) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private damageEnemy(
    enemy: EnemyEntity,
    amount: number,
    kbX: number,
    kbY: number,
    sparkRamp: Rgb[],
  ): void {
    enemy.hp -= amount;
    enemy.hitFlash = 0.085;
    enemy.scaleX = 1.28;
    enemy.scaleY = 0.76;
    enemy.kbX += kbX;
    enemy.kbY += kbY;

    this.fx.spawnHitSparks(
      enemy.x,
      enemy.y,
      kbX || (Math.random() - 0.5),
      kbY || -1,
      sparkRamp,
      4,
    );

    if (enemy.hp <= 0) {
      this.killEnemy(enemy);
    } else {
      this.audio.playHit();
    }
  }

  private killEnemy(enemy: EnemyEntity): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx >= 0) {
      this.enemies.splice(idx, 1);
    }
    this.kills += 1;
    this.addScore(enemy.scoreValue);

    const isBoss = enemy.kind === 'boss';
    const isHeavy = enemy.kind === 'charger' || enemy.kind === 'splitter';

    // Tiered game-feel feedback bundle
    if (isBoss) {
      this.fx.spawnExplosion(enemy.x, enemy.y, 2.3, PAL.nova, 34);
      this.fx.spawnExplosion(enemy.x - 8, enemy.y + 5, 1.5, PAL.fire, 16);
      this.audio.playKill(true);
      this.addTrauma(0.75);
      this.triggerHitStop(0.09, 0.06);
      this.triggerSubtleFlash('#facc15', 0.25);
      this.spawnFloatingNumber(enemy.x, enemy.y - 10, `+${enemy.scoreValue} BOSS!`, '#fde047', true);
      this.showBanner('DREADNOUGHT DESTROYED!', 'gold', 2.2);
      // Boss jackpot drops
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        this.spawnPickup('xpLarge', enemy.x + Math.cos(a) * 10, enemy.y + Math.sin(a) * 10);
      }
      this.spawnPickup('heal', enemy.x, enemy.y);
    } else if (isHeavy) {
      const ramp = enemy.kind === 'splitter' ? PAL.acid : PAL.nova;
      this.fx.spawnExplosion(enemy.x, enemy.y, 1.25, ramp, 14);
      this.audio.playKill(true);
      this.addTrauma(0.24);
      this.triggerHitStop(0.032, 0.12);
      this.spawnFloatingNumber(enemy.x, enemy.y - 6, `+${enemy.scoreValue}`, '#fde047', false);
      this.spawnPickup('xpMed', enemy.x, enemy.y);
      if (Math.random() < 0.16) {
        this.spawnPickup('heal', enemy.x + 6, enemy.y - 4);
      }
      if (enemy.kind === 'splitter' && this.enemies.length < MAX_ENEMIES - 1) {
        this.spawnEnemy('miniSplitter', enemy.x - 7, enemy.y);
        this.spawnEnemy('miniSplitter', enemy.x + 7, enemy.y);
      }
    } else {
      const ramp = enemy.kind === 'miniSplitter' ? PAL.acid : PAL.fire;
      this.fx.spawnExplosion(enemy.x, enemy.y, 0.92, ramp, 10);
      this.audio.playKill(false);
      this.addTrauma(0.12);
      this.spawnPickup('xpSmall', enemy.x, enemy.y);
      if (Math.random() < 0.04) {
        this.spawnPickup('heal', enemy.x + 4, enemy.y);
      }
    }
  }

  private updateEnemies(dt: number): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.bladeHitCooldown > 0) e.bladeHitCooldown = Math.max(0, e.bladeHitCooldown - dt);

      const spring = Math.min(1, dt * 13);
      e.scaleX += (1 - e.scaleX) * spring;
      e.scaleY += (1 - e.scaleY) * spring;

      const dx = this.hero.x - e.x;
      const dy = this.hero.y - e.y;
      const dist = Math.max(0.01, Math.hypot(dx, dy));
      const nx = dx / dist;
      const ny = dy / dist;

      // Enemy-specific AI
      if (e.kind === 'charger') {
        e.aiTimer -= dt;
        if (e.aiState === 'chase') {
          e.vx = nx * e.speed;
          e.vy = ny * e.speed;
          if (e.aiTimer <= 0 && dist < 120) {
            e.aiState = 'telegraph';
            e.aiTimer = 0.42;
            e.dashVx = nx * 132;
            e.dashVy = ny * 132;
            this.fx.spawnTelegraphRing(e.x, e.y, 16);
          }
        } else if (e.aiState === 'telegraph') {
          e.vx *= 0.85;
          e.vy *= 0.85;
          if (e.aiTimer <= 0) {
            e.aiState = 'dash';
            e.aiTimer = 0.45;
            e.scaleX = 1.3;
            e.scaleY = 0.72;
          }
        } else if (e.aiState === 'dash') {
          e.vx = e.dashVx;
          e.vy = e.dashVy;
          if (e.aiTimer <= 0) {
            e.aiState = 'chase';
            e.aiTimer = 2.4 + Math.random() * 1.1;
          }
        }
      } else if (e.kind === 'boss') {
        e.aiTimer -= dt;
        e.vx = nx * e.speed;
        e.vy = ny * e.speed;
        if (e.aiTimer <= 0) {
          e.aiTimer = 2.75;
          this.fx.spawnTelegraphRing(e.x, e.y, 26);
          const count = 8;
          const base = Math.atan2(dy, dx);
          for (let k = 0; k < count; k++) {
            const ang = base + (k / count) * Math.PI * 2;
            this.projectiles.push({
              x: e.x + Math.cos(ang) * 12,
              y: e.y + Math.sin(ang) * 12,
              vx: Math.cos(ang) * 76,
              vy: Math.sin(ang) * 76,
              damage: 14,
              radius: 3.4,
              life: 0,
              maxLife: 2.6,
              pierceLeft: 0,
              hitIds: new Set(),
              fromEnemy: true,
              color: 'crimson',
            });
          }
        }
      } else {
        e.vx = nx * e.speed;
        e.vy = ny * e.speed;
      }

      // Soft separation between nearby swarmers so sprites never collapse into one blob
      let sepX = 0;
      let sepY = 0;
      for (let j = i - 1; j >= Math.max(0, i - 10); j--) {
        const o = this.enemies[j];
        const sdx = e.x - o.x;
        const sdy = e.y - o.y;
        const sd2 = sdx * sdx + sdy * sdy;
        const minSep = e.radius + o.radius + 1;
        if (sd2 > 0.01 && sd2 < minSep * minSep) {
          const sd = Math.sqrt(sd2);
          const push = (minSep - sd) * 3.2;
          sepX += (sdx / sd) * push;
          sepY += (sdy / sd) * push;
        }
      }

      // Apply velocity + decaying knockback
      const kbDecay = Math.exp(-8 * dt);
      e.kbX *= kbDecay;
      e.kbY *= kbDecay;

      e.x += (e.vx + e.kbX + sepX) * dt;
      e.y += (e.vy + e.kbY + sepY) * dt;

      const bound = ARENA_HALF - 10;
      e.x = Math.max(-bound, Math.min(bound, e.x));
      e.y = Math.max(-bound, Math.min(bound, e.y));

      // Contact collision with hero
      const heroDist = Math.hypot(this.hero.x - e.x, this.hero.y - e.y);
      if (heroDist <= e.radius + 5.5) {
        this.damageHero(e.contactDamage, e.x, e.y);
        if (this.phase !== 'playing') return;
      }
    }
  }

  private spawnPickup(kind: PickupKind, x: number, y: number): void {
    if (this.pickups.length >= MAX_PICKUPS) {
      // Consolidate oldest small XP gem into the new one to keep entity count crisp
      const oldestIdx = this.pickups.findIndex((p) => p.kind === 'xpSmall');
      if (oldestIdx >= 0) {
        this.pickups.splice(oldestIdx, 1);
      } else {
        return;
      }
    }
    const ang = Math.random() * Math.PI * 2;
    const popSpeed = 24 + Math.random() * 18;
    const xpValue = kind === 'xpLarge' ? 55 : kind === 'xpMed' ? 24 : kind === 'xpSmall' ? 12 : 0;
    const scoreValue =
      kind === 'xpLarge' ? 120 : kind === 'xpMed' ? 40 : kind === 'xpSmall' ? 15 : 30;
    const healValue = kind === 'heal' ? 24 : 0;

    this.pickups.push({
      id: this.nextEntityId++,
      kind,
      x,
      y,
      vx: Math.cos(ang) * popSpeed,
      vy: Math.sin(ang) * popSpeed,
      xpValue,
      scoreValue,
      healValue,
      age: 0,
      magnetized: false,
    });
  }

  private updatePickups(dt: number): void {
    const magnetRad = this.getMagnetRadius();
    const gemScoreMult = 1 + this.weapons.magnet * 0.15;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += dt;

      const dx = this.hero.x - p.x;
      const dy = this.hero.y - p.y;
      const dist = Math.hypot(dx, dy);

      if (p.age > 0.14 && (p.magnetized || dist <= magnetRad)) {
        p.magnetized = true;
        const pullSpeed = 165 + Math.min(180, p.age * 95);
        const d = Math.max(0.1, dist);
        p.vx = (dx / d) * pullSpeed;
        p.vy = (dy / d) * pullSpeed;
      } else {
        const drag = Math.exp(-6.5 * dt);
        p.vx *= drag;
        p.vy *= drag;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (dist <= 9.5) {
        this.pickups.splice(i, 1);
        const bonusScore = Math.round(p.scoreValue * gemScoreMult);
        this.addScore(bonusScore);

        if (p.kind === 'heal') {
          this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + p.healValue);
          this.audio.playHeal();
          this.fx.spawnHealRing(this.hero.x, this.hero.y);
          this.spawnFloatingNumber(this.hero.x, this.hero.y - 10, `+${p.healValue} HP`, '#4ade80', false);
        } else {
          this.xp += p.xpValue;
          this.audio.playGem();
          const ramp =
            p.kind === 'xpLarge' ? PAL.nova : p.kind === 'xpMed' ? PAL.gold : PAL.cyber;
          this.fx.spawnPickupSparkle(p.x, p.y, ramp);
          if (this.xp >= this.xpToNext) {
            this.triggerLevelUp();
            return;
          }
        }
      }
    }
  }

  private triggerLevelUp(): void {
    this.xp = Math.max(0, this.xp - this.xpToNext);
    this.level += 1;
    this.xpToNext = xpRequiredForLevel(this.level);
    this.addScore(80 * this.level);

    this.levelUpChoices = rollUpgradeChoices(this.weapons, this.hero.hp, this.hero.maxHp);
    this.phase = 'levelup';
    this.flushScoreMilestone(true);
    this.clearInputs();
    this.audio.playLevelUp();
    this.fx.spawnLevelUpBurst(this.hero.x, this.hero.y);
    this.emitHud();
  }

  private applyUpgrade(choice: UpgradeChoice): void {
    switch (choice.id) {
      case 'plasma':
        this.weapons.plasma = Math.min(choice.maxLevel, this.weapons.plasma + 1);
        break;
      case 'orbit':
        this.weapons.orbit = Math.min(choice.maxLevel, this.weapons.orbit + 1);
        break;
      case 'nova':
        this.weapons.nova = Math.min(choice.maxLevel, this.weapons.nova + 1);
        this.novaTimer = Math.min(this.novaTimer, 0.25);
        break;
      case 'chain':
        this.weapons.chain = Math.min(choice.maxLevel, this.weapons.chain + 1);
        this.chainTimer = Math.min(this.chainTimer, 0.2);
        break;
      case 'thrusters':
        this.weapons.thrusters = Math.min(choice.maxLevel, this.weapons.thrusters + 1);
        break;
      case 'magnet':
        this.weapons.magnet = Math.min(choice.maxLevel, this.weapons.magnet + 1);
        break;
      case 'haste':
        this.weapons.haste = Math.min(choice.maxLevel, this.weapons.haste + 1);
        break;
      case 'repair':
        this.hero.maxHp += 15;
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + 40);
        this.fx.spawnHealRing(this.hero.x, this.hero.y);
        break;
    }
  }

  private addScore(points: number): void {
    this.score += points;
    const floored = Math.floor(this.score);
    if (floored > this.bestScore) {
      this.bestScore = floored;
      if (this.bestScore > this.runStartedBest) {
        this.isNewBest = true;
      }
      if (this.bestScore > this.lastScoreSaveMark) {
        this.scoreDirty = true;
        if (this.scoreFlushCooldown <= 0) {
          this.flushScoreMilestone(false);
        }
      }
    }
  }

  private flushScoreMilestone(force: boolean): void {
    const cleanBest = Math.floor(this.bestScore);
    if (cleanBest <= 0) return;
    if (!force && !this.scoreDirty) return;
    if (cleanBest <= this.lastScoreSaveMark) {
      this.scoreDirty = false;
      return;
    }
    this.lastScoreSaveMark = cleanBest;
    this.scoreDirty = false;
    this.scoreFlushCooldown = 0.65;
    this.callbacks.onScoreMilestone(
      Math.floor(this.score),
      cleanBest,
      this.level,
      this.elapsedSec,
    );
  }

  private spawnFloatingNumber(
    x: number,
    y: number,
    text: string,
    color: string,
    big: boolean,
  ): void {
    if (this.floatingNums.length >= 24) this.floatingNums.shift();
    this.floatingNums.push({
      x,
      y,
      vy: -22,
      text,
      color,
      life: 0,
      maxLife: big ? 0.9 : 0.6,
      big,
    });
  }

  private updateFloatingNumbers(dt: number): void {
    for (let i = this.floatingNums.length - 1; i >= 0; i--) {
      const f = this.floatingNums[i];
      f.life += dt;
      if (f.life >= f.maxLife) {
        this.floatingNums.splice(i, 1);
        continue;
      }
      f.y += f.vy * dt;
      f.vy *= Math.exp(-2.8 * dt);
    }
  }

  private updateCamera(dt: number): void {
    const targetX = this.hero.x - this.logicalW * 0.5;
    const targetY = this.hero.y - this.logicalH * 0.5;
    const follow = Math.min(1, dt * 10);
    this.camX += (targetX - this.camX) * follow;
    this.camY += (targetY - this.camY) * follow;
  }

  // ==========================================================================
  // CRISP PIXEL-ART RENDERING PIPELINE
  // ==========================================================================

  private render(): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const rCamX = Math.round(this.camX + this.shakeX);
    const rCamY = Math.round(this.camY + this.shakeY);

    // 1. Deep space backdrop + subtle nebula glow + parallax starfield + sector grid
    this.renderSpaceBackdrop(ctx, rCamX, rCamY);

    // 2. Collect soft ambient glows for pixelfx back pass
    const ambientGlows: Array<{ x: number; y: number; r: number; rgb: Rgb; k: number }> = [
      { x: this.hero.x, y: this.hero.y, r: 16, rgb: [56, 189, 248], k: 0.25 },
    ];
    for (const p of this.pickups) {
      const rgb: Rgb =
        p.kind === 'heal'
          ? [74, 222, 128]
          : p.kind === 'xpLarge'
            ? [232, 121, 249]
            : p.kind === 'xpMed'
              ? [250, 204, 21]
              : [34, 211, 238];
      ambientGlows.push({ x: p.x, y: p.y, r: 7, rgb, k: 0.26 });
    }
    for (const pr of this.projectiles) {
      const rgb: Rgb =
        pr.color === 'crimson'
          ? [244, 63, 94]
          : pr.color === 'amber'
            ? [250, 204, 21]
            : [34, 211, 238];
      ambientGlows.push({ x: pr.x, y: pr.y, r: 6, rgb, k: 0.34 });
    }

    // 3. pixelfx BACK layer (telegraph rings, secondary nova echoes, ambient glows)
    this.fx.renderLayer(ctx, rCamX, rCamY, 'back', ambientGlows);

    // 4. Pickups
    this.renderPickups(ctx, rCamX, rCamY);

    // 5. Enemies (or title demo drones)
    if (this.phase === 'title') {
      this.renderDemoDrones(ctx, rCamX, rCamY);
    } else {
      this.renderEnemies(ctx, rCamX, rCamY);
    }

    // 6. Hero + Orbit Blades
    this.renderHeroAndBlades(ctx, rCamX, rCamY);

    // 7. Projectiles
    this.renderProjectiles(ctx, rCamX, rCamY);

    // 8. pixelfx FRONT layer (explosions, nova shockwaves, chain lightning, pixel debris)
    this.fx.renderLayer(ctx, rCamX, rCamY, 'front');

    // 9. Floating pixel score/damage popups
    this.renderFloatingNumbers(ctx, rCamX, rCamY);

    // 10. Floating Virtual Thumbstick indicator (when actively dragging)
    if (this.stick.active && this.phase === 'playing') {
      this.renderVirtualStick(ctx);
    }

    // 11. Subtle hit/boss screen tint flash
    if (this.screenFlashAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = this.screenFlashAlpha;
      ctx.fillStyle = this.screenFlashColor;
      ctx.fillRect(0, 0, this.logicalW, this.logicalH);
      ctx.restore();
    }
  }

  private renderSpaceBackdrop(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
  ): void {
    // Deep Neo-Retro cosmic navy gradient
    const grad = ctx.createLinearGradient(0, 0, 0, this.logicalH);
    grad.addColorStop(0, '#07091b');
    grad.addColorStop(0.52, '#0c102d');
    grad.addColorStop(1, '#120b2a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.logicalW, this.logicalH);

    // Organic deep-space nebula clouds drifting with low parallax (no rectangular edges)
    const nebPeriodX = this.logicalW + 180;
    const nebPeriodY = this.logicalH + 180;
    const neb1X = (((-camX * 0.08 + 70) % nebPeriodX) + nebPeriodX) % nebPeriodX - 90;
    const neb1Y = (((-camY * 0.08 + 50) % nebPeriodY) + nebPeriodY) % nebPeriodY - 90;
    const neb2X =
      (((-camX * 0.06 + this.logicalW * 0.65) % nebPeriodX) + nebPeriodX) % nebPeriodX - 90;
    const neb2Y =
      (((-camY * 0.06 + this.logicalH * 0.68) % nebPeriodY) + nebPeriodY) % nebPeriodY - 90;

    const g1 = ctx.createRadialGradient(neb1X, neb1Y, 4, neb1X, neb1Y, 82);
    g1.addColorStop(0, 'rgba(126, 34, 206, 0.22)');
    g1.addColorStop(0.55, 'rgba(88, 28, 135, 0.09)');
    g1.addColorStop(1, 'rgba(88, 28, 135, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, this.logicalW, this.logicalH);

    const g2 = ctx.createRadialGradient(neb2X, neb2Y, 4, neb2X, neb2Y, 76);
    g2.addColorStop(0, 'rgba(14, 116, 144, 0.20)');
    g2.addColorStop(0.55, 'rgba(14, 116, 144, 0.07)');
    g2.addColorStop(1, 'rgba(14, 116, 144, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, this.logicalW, this.logicalH);

    // 3-layer parallax starfield
    const t = this.phase === 'title' ? this.demoTime : this.elapsedSec;
    const parallax = [0.16, 0.36, 0.64];
    for (const st of this.stars) {
      const p = parallax[st.layer];
      const sx =
        ((((st.x - camX * p) % this.logicalW) + this.logicalW) % this.logicalW) | 0;
      const sy =
        ((((st.y - camY * p) % this.logicalH) + this.logicalH) % this.logicalH) | 0;
      const twinkle = st.layer === 2 && Math.sin(t * 4.5 + st.twinklePhase) > 0.72;
      ctx.fillStyle = twinkle ? '#ffffff' : st.color;
      ctx.fillRect(sx, sy, st.size, st.size);
    }

    // Crisp space sector coordinate grid dots (world-locked so speed feels visceral!)
    const gridStep = 48;
    const startX = Math.floor(camX / gridStep) * gridStep;
    const startY = Math.floor(camY / gridStep) * gridStep;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.13)';
    for (let gx = startX; gx <= camX + this.logicalW + gridStep; gx += gridStep) {
      if (gx < -ARENA_HALF || gx > ARENA_HALF) continue;
      const sx = Math.round(gx - camX);
      for (let gy = startY; gy <= camY + this.logicalH + gridStep; gy += gridStep) {
        if (gy < -ARENA_HALF || gy > ARENA_HALF) continue;
        const sy = Math.round(gy - camY);
        ctx.fillRect(sx, sy, 2, 1);
        ctx.fillRect(sx, sy, 1, 2);
      }
    }

    // Glowing arena perimeter border when player nears edge
    const left = Math.round(-ARENA_HALF - camX);
    const top = Math.round(-ARENA_HALF - camY);
    const size = ARENA_HALF * 2;
    ctx.strokeStyle = 'rgba(244, 63, 142, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(left, top, size, size);
  }

  private drawSprite(
    ctx: CanvasRenderingContext2D,
    sprite: BakedSprite,
    sx: number,
    sy: number,
    scaleX = 1,
    scaleY = 1,
    angle = 0,
    flash = false,
  ): void {
    const img = flash ? sprite.flash : sprite.canvas;
    const hw = sprite.width * 0.5;
    const hh = sprite.height * 0.5;

    if (angle === 0 && Math.abs(scaleX - 1) < 0.02 && Math.abs(scaleY - 1) < 0.02) {
      ctx.drawImage(img, Math.round(sx - hw), Math.round(sy - hh));
      return;
    }

    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    if (angle !== 0) ctx.rotate(angle);
    if (scaleX !== 1 || scaleY !== 1) ctx.scale(scaleX, scaleY);
    ctx.drawImage(img, -Math.round(hw), -Math.round(hh));
    ctx.restore();
  }

  private renderPickups(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    const t = this.elapsedSec;
    for (const p of this.pickups) {
      const sx = p.x - camX;
      const sy = p.y - camY + Math.sin(t * 6 + p.id) * 1.4;
      if (sx < -12 || sy < -12 || sx > this.logicalW + 12 || sy > this.logicalH + 12) continue;

      let sprite: BakedSprite;
      if (p.kind === 'heal') {
        sprite = this.sprites.healCoreFrames[Math.floor(t * 5) & 1];
      } else if (p.kind === 'xpLarge') {
        sprite = this.sprites.xpLarge;
      } else if (p.kind === 'xpMed') {
        sprite = this.sprites.xpMed;
      } else {
        sprite = this.sprites.xpSmall;
      }
      this.drawSprite(ctx, sprite, sx, sy);
    }
  }

  private renderDemoDrones(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    for (const d of this.demoDrones) {
      const sx = d.x - camX;
      const sy = d.y - camY;
      const frameIdx = Math.floor((this.demoTime + d.animOffset) * 6) & 1;
      const sp =
        d.kind === 'splitter'
          ? this.sprites.splitterFrames[frameIdx]
          : this.sprites.droneFrames[frameIdx];
      this.drawSprite(ctx, sp, sx, sy);
    }
  }

  private renderEnemies(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    const t = this.elapsedSec;
    for (const e of this.enemies) {
      const sx = e.x - camX;
      const sy = e.y - camY;
      if (sx < -24 || sy < -24 || sx > this.logicalW + 24 || sy > this.logicalH + 24) continue;

      const frameIdx = Math.floor((t + e.animOffset) * 7) & 1;
      let sp: BakedSprite;
      if (e.kind === 'boss') {
        sp = this.sprites.bossFrames[frameIdx];
      } else if (e.kind === 'charger') {
        sp = e.aiState === 'dash' ? this.sprites.chargerDash : this.sprites.chargerFrames[frameIdx];
      } else if (e.kind === 'splitter') {
        sp = this.sprites.splitterFrames[frameIdx];
      } else if (e.kind === 'miniSplitter') {
        sp = this.sprites.miniSplitterFrames[frameIdx];
      } else {
        sp = this.sprites.droneFrames[frameIdx];
      }

      const flipX = this.hero.x < e.x ? -1 : 1;
      this.drawSprite(
        ctx,
        sp,
        sx,
        sy,
        e.scaleX * flipX,
        e.scaleY,
        0,
        e.hitFlash > 0,
      );

      // Compact in-world HP bar for damaged heavies & mini-boss
      if ((e.kind === 'boss' || e.kind === 'charger' || e.kind === 'splitter') && e.hp < e.maxHp) {
        const bw = e.kind === 'boss' ? 28 : 14;
        const bh = e.kind === 'boss' ? 3 : 2;
        const bx = Math.round(sx - bw / 2);
        const by = Math.round(sy - e.radius - 6);
        ctx.fillStyle = '#090b1a';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = e.kind === 'boss' ? '#f43f5e' : '#fb923c';
        ctx.fillRect(bx, by, Math.max(1, Math.round(bw * (e.hp / e.maxHp))), bh);
      }
    }
  }

  private renderHeroAndBlades(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    const hsx = this.hero.x - camX;
    const hsy = this.hero.y - camY;

    // Orbit Blades
    const bladeCount = this.weapons.orbit + 1;
    const orbitRadius = 25 + this.weapons.orbit * 2.5;
    for (let i = 0; i < bladeCount; i++) {
      const ang = this.orbitAngle + (i / bladeCount) * Math.PI * 2;
      const bx = hsx + Math.cos(ang) * orbitRadius;
      const by = hsy + Math.sin(ang) * orbitRadius;
      this.drawSprite(ctx, this.sprites.orbitBlade, bx, by, 1, 1, ang * 2.2, false);
    }

    // Subtle orbit ring trace
    ctx.save();
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(Math.round(hsx), Math.round(hsy), Math.round(orbitRadius), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Hero starfighter (blinks softly during invuln frames)
    const blinkHide =
      this.hero.invulnTimer > 0 && Math.floor(this.hero.invulnTimer * 24) % 2 === 0;
    if (!blinkHide) {
      const frame = Math.floor(this.hero.animTime * 12) & 1;
      const angle = Math.atan2(this.hero.facingY, this.hero.facingX) + Math.PI * 0.5;
      this.drawSprite(
        ctx,
        this.sprites.heroFrames[frame],
        hsx,
        hsy,
        this.hero.scaleX,
        this.hero.scaleY,
        angle,
        this.hero.hitFlash > 0,
      );
    }
  }

  private renderProjectiles(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    for (const p of this.projectiles) {
      const sx = Math.round(p.x - camX);
      const sy = Math.round(p.y - camY);
      if (sx < -8 || sy < -8 || sx > this.logicalW + 8 || sy > this.logicalH + 8) continue;

      if (p.fromEnemy) {
        ctx.fillStyle = '#be123c';
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
        ctx.fillStyle = '#fda4af';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 1, sy - 1, 2, 2);
      } else {
        const ang = Math.atan2(p.vy, p.vx);
        const tx = Math.round(sx - Math.cos(ang) * 4);
        const ty = Math.round(sy - Math.sin(ang) * 4);
        ctx.fillStyle = p.color === 'amber' ? '#f59e0b' : '#0ea5e9';
        ctx.fillRect(tx - 1, ty - 1, 3, 3);
        ctx.fillStyle = p.color === 'amber' ? '#fde047' : '#38bdf8';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 1, sy - 1, 2, 2);
      }
    }
  }

  private renderFloatingNumbers(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    if (this.floatingNums.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of this.floatingNums) {
      const sx = Math.round(f.x - camX);
      const sy = Math.round(f.y - camY);
      const alpha = Math.max(0, 1 - Math.pow(f.life / f.maxLife, 2));
      ctx.globalAlpha = alpha;
      ctx.font = f.big ? 'bold 8px monospace' : 'bold 7px monospace';
      ctx.fillStyle = '#090b1a';
      ctx.fillText(f.text, sx + 1, sy + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, sx, sy);
    }
    ctx.restore();
  }

  private renderVirtualStick(ctx: CanvasRenderingContext2D): void {
    const ox = Math.round(this.stick.originX);
    const oy = Math.round(this.stick.originY);
    const cx = Math.round(this.stick.currX);
    const cy = Math.round(this.stick.currY);

    ctx.save();
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.48)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ox, oy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 2, cy - 2, 4, 4);
    ctx.restore();
  }
}
