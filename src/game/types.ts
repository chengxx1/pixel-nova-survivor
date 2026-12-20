export type GamePhase = 'title' | 'playing' | 'levelup' | 'paused' | 'gameover';

export type LayoutMode = 'landscape' | 'portrait';

export type EnemyKind = 'drone' | 'charger' | 'splitter' | 'miniSplitter' | 'boss';

export type PickupKind = 'xpSmall' | 'xpMed' | 'xpLarge' | 'heal';

export type UpgradeId =
  | 'plasma'
  | 'orbit'
  | 'nova'
  | 'chain'
  | 'thrusters'
  | 'magnet'
  | 'repair'
  | 'haste';

export interface UpgradeChoice {
  id: UpgradeId;
  title: string;
  tag: string;
  desc: string;
  accent: string;
  iconKey:
    | 'iconPlasma'
    | 'iconOrbit'
    | 'iconNova'
    | 'iconChain'
    | 'iconThrusters'
    | 'iconMagnet'
    | 'iconRepair'
    | 'iconHaste';
  currentLevel: number;
  nextLevel: number;
  maxLevel: number;
}

export interface WeaponLevels {
  plasma: number;
  orbit: number;
  nova: number;
  chain: number;
  thrusters: number;
  magnet: number;
  haste: number;
}

export interface HeroState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingX: number;
  facingY: number;
  hp: number;
  maxHp: number;
  invulnTimer: number;
  hitFlash: number;
  scaleX: number;
  scaleY: number;
  animTime: number;
}

export interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kbX: number;
  kbY: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  contactDamage: number;
  scoreValue: number;
  hitFlash: number;
  scaleX: number;
  scaleY: number;
  animOffset: number;
  // Charger / Boss AI states
  aiTimer: number;
  aiState: 'chase' | 'telegraph' | 'dash' | 'volley';
  dashVx: number;
  dashVy: number;
  bladeHitCooldown: number;
}

export interface ProjectileEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  radius: number;
  life: number;
  maxLife: number;
  pierceLeft: number;
  hitIds: Set<number>;
  fromEnemy: boolean;
  color: 'cyan' | 'amber' | 'crimson';
}

export interface PickupEntity {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  xpValue: number;
  scoreValue: number;
  healValue: number;
  age: number;
  magnetized: boolean;
}

export interface FloatingNumber {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  big: boolean;
}

export interface GameDebugSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  level: number;
  xp: number;
  xpToNext: number;
  hp: number;
  maxHp: number;
  kills: number;
  enemyCount: number;
  gemCount: number;
  elapsedSec: number;
  levelUpChoicesCount: number;
  pausedByHost: boolean;
  layoutMode: LayoutMode;
}

export interface HudSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  isNewBest: boolean;
  level: number;
  xp: number;
  xpToNext: number;
  hp: number;
  maxHp: number;
  kills: number;
  wave: number;
  elapsedSec: number;
  bossName: string | null;
  bossHp: number;
  bossMaxHp: number;
  weapons: WeaponLevels;
  cooldownPct: {
    plasma: number;
    orbit: number;
    nova: number;
    chain: number;
  };
  levelUpChoices: UpgradeChoice[];
  pausedByHost: boolean;
  layoutMode: LayoutMode;
  bannerText: string | null;
  bannerAccent: 'cyan' | 'gold' | 'danger';
}
