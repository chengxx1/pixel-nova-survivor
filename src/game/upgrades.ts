import type { UpgradeChoice, UpgradeId, WeaponLevels } from './types';

interface UpgradeDef {
  id: UpgradeId;
  title: string;
  tag: string;
  accent: string;
  iconKey: UpgradeChoice['iconKey'];
  maxLevel: number;
  getLevel: (w: WeaponLevels) => number;
  describe: (nextLevel: number) => string;
}

const UPGRADE_DEFS: UpgradeDef[] = [
  {
    id: 'plasma',
    title: 'PLASMA BLASTER',
    tag: 'WEAPON',
    accent: '#38bdf8',
    iconKey: 'iconPlasma',
    maxLevel: 7,
    getLevel: (w) => w.plasma,
    describe: (lv) => {
      if (lv === 2) return '+1 Twin Bolt & +25% Bolt Damage';
      if (lv === 3) return 'Faster Rapid Fire & +1 Bolt Pierce';
      if (lv === 4) return 'Tri-Spread Plasma Volley & +25% DMG';
      if (lv === 5) return '+20% Fire Rate & High-Velocity Bolts';
      if (lv === 6) return 'Quad Nova Barrage & +1 Pierce';
      return 'Overcharged Plasma Core (+35% DMG)';
    },
  },
  {
    id: 'orbit',
    title: 'ORBIT BLADES',
    tag: 'WEAPON',
    accent: '#e879f9',
    iconKey: 'iconOrbit',
    maxLevel: 7,
    getLevel: (w) => w.orbit,
    describe: (lv) => `+1 Energy Blade (${lv + 1} total) & +22% Spin DMG`,
  },
  {
    id: 'nova',
    title: 'NOVA PULSE',
    tag: 'WEAPON',
    accent: '#fb923c',
    iconKey: 'iconNova',
    maxLevel: 7,
    getLevel: (w) => w.nova,
    describe: () => '+22% Shockwave Radius, -12% Cooldown & +30% DMG',
  },
  {
    id: 'chain',
    title: 'CHAIN ARC',
    tag: 'WEAPON',
    accent: '#facc15',
    iconKey: 'iconChain',
    maxLevel: 7,
    getLevel: (w) => w.chain,
    describe: (lv) => `+2 Lightning Jumps (${lv + 2} arcs) & +30% Zap DMG`,
  },
  {
    id: 'haste',
    title: 'RAPID CORE',
    tag: 'PASSIVE',
    accent: '#22d3ee',
    iconKey: 'iconHaste',
    maxLevel: 5,
    getLevel: (w) => w.haste,
    describe: () => '-13% Cooldown across ALL weapons',
  },
  {
    id: 'thrusters',
    title: 'HYPER THRUST',
    tag: 'MOBILITY',
    accent: '#4ade80',
    iconKey: 'iconThrusters',
    maxLevel: 5,
    getLevel: (w) => w.thrusters,
    describe: () => '+16% Ship Speed & Tighter Evade Drift',
  },
  {
    id: 'magnet',
    title: 'TRACTOR BEAM',
    tag: 'UTILITY',
    accent: '#a78bfa',
    iconKey: 'iconMagnet',
    maxLevel: 5,
    getLevel: (w) => w.magnet,
    describe: () => '+42% XP Magnet Pull & +15% Gem Score',
  },
  {
    id: 'repair',
    title: 'NANO REPAIR',
    tag: 'SURVIVAL',
    accent: '#fb7185',
    iconKey: 'iconRepair',
    maxLevel: 99,
    getLevel: () => 0,
    describe: () => 'Restore +40 Hull HP & +15 Max Hull HP',
  },
];

export function rollUpgradeChoices(
  weapons: WeaponLevels,
  hp: number,
  maxHp: number,
): UpgradeChoice[] {
  const eligible = UPGRADE_DEFS.filter((def) => def.getLevel(weapons) < def.maxLevel);
  const pool = [...eligible];

  // Deterministic-feeling Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const chosen: UpgradeDef[] = [];

  // Ensure repair appears if player is hurt below 65% HP
  const hpRatio = maxHp > 0 ? hp / maxHp : 1;
  if (hpRatio < 0.65) {
    const repairIdx = pool.findIndex((d) => d.id === 'repair');
    if (repairIdx >= 0) {
      chosen.push(pool.splice(repairIdx, 1)[0]);
    }
  }

  // Prefer at least one weapon upgrade among the 3 choices for punchy power spikes
  if (!chosen.some((d) => d.tag === 'WEAPON')) {
    const weaponIdx = pool.findIndex((d) => d.tag === 'WEAPON');
    if (weaponIdx >= 0) {
      chosen.push(pool.splice(weaponIdx, 1)[0]);
    }
  }

  while (chosen.length < 3 && pool.length > 0) {
    chosen.push(pool.shift()!);
  }

  // Fallback safeguard: always return 3 choices even if everything else maxed
  while (chosen.length < 3) {
    const repairDef = UPGRADE_DEFS.find((d) => d.id === 'repair')!;
    chosen.push(repairDef);
  }

  // Shuffle chosen order so weapon/repair aren't always in slot 0
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }

  return chosen.map((def) => {
    const currentLevel = def.getLevel(weapons);
    const nextLevel = def.id === 'repair' ? 1 : currentLevel + 1;
    return {
      id: def.id,
      title: def.title,
      tag: def.tag,
      desc: def.describe(nextLevel),
      accent: def.accent,
      iconKey: def.iconKey,
      currentLevel,
      nextLevel,
      maxLevel: def.maxLevel,
    };
  });
}

export function xpRequiredForLevel(level: number): number {
  // Brisk arcade roguelite curve: Level 1 -> 35 XP (~3-4 early gems!)
  return Math.floor(35 + (level - 1) * 32 + Math.pow(level - 1, 1.55) * 10);
}
