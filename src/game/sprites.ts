/**
 * Handcrafted procedural pixel-art sprite atlas for Pixel Nova Survivor.
 *
 * Every sprite is defined on an explicit pixel grid with top-left key lighting,
 * dark outline contrast, and crisp nearest-neighbor baking into offscreen canvases
 * (plus pre-baked pure-white hit-flash silhouettes for zero-cost impact flashes).
 */

export interface BakedSprite {
  canvas: HTMLCanvasElement;
  flash: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface SpriteBank {
  heroFrames: [BakedSprite, BakedSprite];
  droneFrames: [BakedSprite, BakedSprite];
  chargerFrames: [BakedSprite, BakedSprite];
  chargerDash: BakedSprite;
  splitterFrames: [BakedSprite, BakedSprite];
  miniSplitterFrames: [BakedSprite, BakedSprite];
  bossFrames: [BakedSprite, BakedSprite];
  xpSmall: BakedSprite;
  xpMed: BakedSprite;
  xpLarge: BakedSprite;
  healCoreFrames: [BakedSprite, BakedSprite];
  orbitBlade: BakedSprite;
  icons: {
    iconPlasma: string;
    iconOrbit: string;
    iconNova: string;
    iconChain: string;
    iconThrusters: string;
    iconMagnet: string;
    iconRepair: string;
    iconHaste: string;
  };
}

function bakeMatrix(
  rows: string[],
  palette: Record<string, string>,
): BakedSprite {
  const height = rows.length;
  const width = rows[0].length;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const flash = document.createElement('canvas');
  flash.width = width;
  flash.height = height;
  const fctx = flash.getContext('2d')!;
  fctx.imageSmoothingEnabled = false;

  for (let y = 0; y < height; y++) {
    const row = rows[y];
    for (let x = 0; x < width; x++) {
      const ch = row[x];
      if (!ch || ch === '.') continue;
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);

      fctx.fillStyle = '#ffffff';
      fctx.fillRect(x, y, 1, 1);
    }
  }

  return { canvas, flash, width, height };
}

function bakeIconDataUrl(rows: string[], palette: Record<string, string>, scale = 4): string {
  const h = rows.length;
  const w = rows[0].length;
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (!ch || ch === '.') continue;
      const col = palette[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return c.toDataURL('image/png');
}

// ============================================================================
// 16x16 HERO STARFIGHTER (pointing UP; rotated smoothly to aim/facing)
// ============================================================================
const HERO_PAL: Record<string, string> = {
  o: '#0c1026', // dark space outline
  d: '#1d3b7a', // deep hull shadow
  b: '#3869d4', // hull mid blue
  l: '#7cc7ff', // hull top-left highlight
  w: '#f0f9ff', // bright white-cyan cockpit glint
  c: '#22d3ee', // glowing cyan canopy
  m: '#f43f8e', // neon magenta wingtip trim
  p: '#a855f7', // violet accent
  f: '#fde047', // bright thruster core
  e: '#fb923c', // thruster orange
  r: '#ef4444', // thruster tail
};

const HERO_FRAME_0 = [
  '.......oo.......',
  '......olbo......',
  '......olbo......',
  '.....olwwbo.....',
  '.....olccbo.....',
  '....oolccboo....',
  '...omolbbdomo...',
  '..omlbbdbbbmmo..',
  '.omllbbddbbpmmo.',
  '.omllbbddbbpmmo.',
  'omollddddddpbomo',
  'oo.oobdbbbooo.oo',
  '....oobbboo.....',
  '.....of.fo......',
  '.....oe.eo......',
  '......r.r.......',
];

const HERO_FRAME_1 = [
  '.......oo.......',
  '......olbo......',
  '......olbo......',
  '.....olwwbo.....',
  '.....olccbo.....',
  '....oolccboo....',
  '...omolbbdomo...',
  '..omlbbdbbbmmo..',
  '.omllbbddbbpmmo.',
  '.omllbbddbbpmmo.',
  'omollddddddpbomo',
  'oo.oobdbbbooo.oo',
  '....oobbboo.....',
  '.....ow.wo......',
  '.....of.fo......',
  '.....er.re......',
];

// ============================================================================
// 16x16 DRONE SWARMER (crimson-amber cyber wasp)
// ============================================================================
const DRONE_PAL: Record<string, string> = {
  o: '#1a0613',
  d: '#7f1d1d',
  r: '#dc2626',
  l: '#fb7185',
  y: '#fde047',
  w: '#fffbeb',
  g: '#475569',
  s: '#94a3b8',
};

const DRONE_FRAME_0 = [
  '....oo....oo....',
  '...osgo..ogso...',
  '..osggooooogso..',
  '..ooollllllooo..',
  '...oolrrrddoo...',
  '..oolrrwwrrdoo..',
  '..olrrywwyrrdo..',
  '.oolrrryyrrrdoo.',
  '.oorrddddddrrdo.',
  '..oordooooordoo.',
  '...oo.o..o.oo...',
  '..oo..o..o..oo..',
  '..o..........o..',
  '................',
  '................',
  '................',
];

const DRONE_FRAME_1 = [
  '................',
  '..oo........oo..',
  '.osgo.oooo.ogso.',
  '..osgollllogso..',
  '...oolrrrddoo...',
  '..oolrrwwrrdoo..',
  '..olrrywwyrrdo..',
  '.oolrrryyrrrdoo.',
  '.oorrddddddrrdo.',
  '..oordooooordoo.',
  '...oo.o..o.oo...',
  '....o......o....',
  '................',
  '................',
  '................',
  '................',
];

// ============================================================================
// 16x16 ARMORED CHARGER (heavy violet-gunmetal vanguard rammer)
// ============================================================================
const CHARGER_PAL: Record<string, string> = {
  o: '#120824',
  d: '#3b1c6e',
  p: '#7e22ce',
  l: '#c084fc',
  g: '#475569',
  s: '#cbd5e1',
  m: '#f43f8e',
  w: '#fdf4ff',
  y: '#fb923c',
};

const CHARGER_FRAME_0 = [
  '.....oooooo.....',
  '...oossssssoo...',
  '..osslpppppsso..',
  '.osllppwwpplgso.',
  '.oslppmwwmpdgso.',
  'ooslppmmmmppdgoo',
  'osllppddddppdggo',
  'osggppppppppdggo',
  'oogggddddddgggoo',
  '.ooggddddddggoo.',
  '..ooppddddppoo..',
  '..oomo.oo.omoo..',
  '...oo..yy..oo...',
  '.......yy.......',
  '................',
  '................',
];

const CHARGER_FRAME_1 = [
  '.....oooooo.....',
  '...oossssssoo...',
  '..osslpppppsso..',
  '.osllppwwpplgso.',
  '.oslppmwwmpdgso.',
  'ooslppmmmmppdgoo',
  'osllppddddppdggo',
  'osggppppppppdggo',
  'oogggddddddgggoo',
  '.ooggddddddggoo.',
  '..ooppddddppoo..',
  '..ooyo.oo.oyoo..',
  '..ooyy.mm.yyoo..',
  '.......mm.......',
  '................',
  '................',
];

const CHARGER_DASH = [
  '.....oooooo.....',
  '...oowwwwwwoo...',
  '..owwlmmmmmwwo..',
  '.owllmmwwmmlgwo.',
  '.owlmmmwwmmdgwo.',
  'oowlmmmmmmmmdgoo',
  'owllmmppppppdggo',
  'owggmmmmmmmmdggo',
  'oogggppppppgggoo',
  '.ooggppppppggoo.',
  '..oommppppmmmoo.',
  '..ooyo.ww.oyoo..',
  '..ooyy.yy.yyoo..',
  '....yy.mm.yy....',
  '......mmmm......',
  '................',
];

// ============================================================================
// 16x16 SPLITTER ORB (unstable emerald-lime bio-plasma core)
// ============================================================================
const SPLITTER_PAL: Record<string, string> = {
  o: '#052014',
  d: '#15803d',
  g: '#22c55e',
  l: '#86efac',
  y: '#d9f99d',
  w: '#ffffff',
  t: '#14b8a6',
};

const SPLITTER_FRAME_0 = [
  '.....oooooo.....',
  '...oolllllloo...',
  '..olllggggggoo..',
  '.olllgwwwwggdoo.',
  '.ollgwwyywwgddo.',
  'oollgwywwywgddoo',
  'oolggyywwyyggdoo',
  'oolgggtyytgggdoo',
  'ooltggggggggtdoo',
  'oodttggggggttdoo',
  '.ooddtggggtddoo.',
  '.oooddddddddooo.',
  '..oooddddddooo..',
  '...oooooooooo...',
  '....oo....oo....',
  '................',
];

const SPLITTER_FRAME_1 = [
  '....oo....oo....',
  '...oolllllloo...',
  '..ollgggggggoo..',
  '.ollggyyyyggdoo.',
  '.olggywWWwygddo.'.toLowerCase(),
  'oolggywwwwygddoo',
  'oolggywyywyggdoo',
  'ooltggyyyyggtdoo',
  'oolttggggggttdoo',
  'ooddtggggggtddoo',
  '.oodddggggdddoo.',
  '.oooddddddddooo.',
  '..oooddddddooo..',
  '...oooooooooo...',
  '................',
  '................',
];

// ============================================================================
// 10x10 MINI-SPLITTER SHARD
// ============================================================================
const MINI_SPLITTER_0 = [
  '...oooo...',
  '..ollloo..',
  '.ollwwgdo.',
  'ollwyywgdo',
  'olgywwygdo',
  'olggyyggdo',
  'oodggggddo',
  '.oodddddo.',
  '..oooooo..',
  '..........',
];

const MINI_SPLITTER_1 = [
  '..........',
  '...oooo...',
  '..olggoo..',
  '.olgyygdo.',
  'olgywwygdo',
  'olgywwygdo',
  '.oodggddo.',
  '..oodddo..',
  '...oooo...',
  '..........',
];

// ============================================================================
// 28x28 MINI-BOSS — DREADNOUGHT NOVA CORE
// ============================================================================
const BOSS_PAL: Record<string, string> = {
  o: '#10051c',
  d: '#4c1d95',
  p: '#7c3aed',
  l: '#c4b5fd',
  g: '#334155',
  s: '#94a3b8',
  r: '#dc2626',
  m: '#f43f8e',
  y: '#facc15',
  w: '#ffffff',
  c: '#fb923c',
};

const BOSS_FRAME_0 = [
  '.........oooooooooo.........',
  '.......oossssssssssoo.......',
  '......ossllppppppggsso......',
  '....ooslppddddddddppgsoo....',
  '...osllpddrrrrrrrrddpgsso...',
  '..osllpdrrmmmmmmmmrrdpggso..',
  '.osllpdrmmyyyyyyyymmrddggso.',
  '.oslppdrmyywwwwwwyymrddggso.',
  'ooslpddrmywwccccwwymrddpggoo',
  'oslppddrmywccwwccwymrddppggo',
  'osggpddrmywcwwwwcwymrddppggo',
  'osggpddrmywccwwccwymrddppggo',
  'osggpddrmywwccccwwymrddppggo',
  'osgppddrmyywwwwwwyymrddppggo',
  'osppdddrrmmyyyyyymmrrdddppgo',
  'ooppddddrrmmmmmmmmrrddddppoo',
  '.oopppdddrrrrrrrrrrdddpppoo.',
  '.oosgppdddddddddddddppggsoo.',
  '..oosggppddddddddddppggsoo..',
  '...oosgggppppppppppgggsoo...',
  '....ooosggddddddddggsooo....',
  '....oo.oosgddddddgsoo.oo....',
  '...omo..oooddddddooo..omo...',
  '...oymo...oooooooo...omyo...',
  '....oyo....oo..oo....oyo....',
  '.....o.....cy..yc.....o.....',
  '...........rr..rr...........',
  '............................',
];

const BOSS_FRAME_1 = [
  '.........oooooooooo.........',
  '.......oossssssssssoo.......',
  '......ossllppppppggsso......',
  '....ooslppddddddddppgsoo....',
  '...osllpddrrrrrrrrddpgsso...',
  '..osllpdrrmmccccmmrrdpggso..',
  '.osllpdrmmccyyyyccmmrddggso.',
  '.oslppdrmcyywwwwyycmrddggso.',
  'ooslpddrmyywwmmwwyymrddpggoo',
  'oslppddrmywwmwwmwwymrddppggo',
  'osggpddrmywmmwwmmwymrddppggo',
  'osggpddrmywwmwwmwwymrddppggo',
  'osggpddrmyywwmmwwyymrddppggo',
  'osgppddrmcyywwwwyycmrddppggo',
  'osppdddrrmmccyyccmmrrdddppgo',
  'ooppddddrrmmccccmmrrddddppoo',
  '.oopppdddrrrrrrrrrrdddpppoo.',
  '.oosgppdddddddddddddppggsoo.',
  '..oosggppddddddddddppggsoo..',
  '...oosgggppppppppppgggsoo...',
  '....ooosggddddddddggsooo....',
  '....oo.oosgddddddgsoo.oo....',
  '...oyo..oooddddddooo..oyo...',
  '...owyo...oooooooo...oywo...',
  '....omo....oo..oo....omo....',
  '.....o.....yy..yy.....o.....',
  '...........cc..cc...........',
  '...........rr..rr...........',
];

// ============================================================================
// PICKUPS & ORBIT BLADE
// ============================================================================
const XP_SMALL_GRID = [
  '...oo...',
  '..occo..',
  '.ocwwco.',
  'ocwbbcco',
  'ocbbbbdo',
  '.ocbbdo.',
  '..oddo..',
  '...oo...',
];
const XP_SMALL_PAL: Record<string, string> = {
  o: '#042f2e',
  d: '#0284c7',
  b: '#06b6d4',
  c: '#67e8f9',
  w: '#ffffff',
};

const XP_MED_GRID = [
  '....oo....',
  '...oyyo...',
  '..oywwyo..',
  '.oywggyyo.',
  'oywggggdyo',
  'oygggggddo',
  '.oygggddo.',
  '..oygddo..',
  '...oddo...',
  '....oo....',
];
const XP_MED_PAL: Record<string, string> = {
  o: '#422006',
  d: '#d97706',
  g: '#f59e0b',
  y: '#fde047',
  w: '#ffffff',
};

const XP_LARGE_GRID = [
  '....oo....',
  '...ommo...',
  '..omwwmo..',
  '.omwppwmo.',
  'omwppppdmo',
  'omppppddmo',
  '.ompppddo.',
  '..ompddo..',
  '...oddo...',
  '....oo....',
];
const XP_LARGE_PAL: Record<string, string> = {
  o: '#3b0764',
  d: '#a21caf',
  p: '#e879f9',
  m: '#f472b6',
  w: '#ffffff',
};

const HEAL_0 = [
  '...oooo...',
  '..ollllo..',
  '.ollwwllo.',
  'ollgwwgllo',
  'olwwwwwwlo',
  'olwwwwwwdo',
  'oldgwwgddo',
  '.oldwwddo.',
  '..oddddo..',
  '...oooo...',
];
const HEAL_1 = [
  '...oooo...',
  '..oggggo..',
  '.oglwwlgo.',
  'oggwwwwggo',
  'ogwwwwwwgo',
  'ogwwwwwwdo',
  'odgwwwwddo',
  '.oddwwddo.',
  '..oddddo..',
  '...oooo...',
];
const HEAL_PAL: Record<string, string> = {
  o: '#052e16',
  d: '#16a34a',
  g: '#22c55e',
  l: '#86efac',
  w: '#ffffff',
};

const ORBIT_BLADE_GRID = [
  '....oo....',
  '...owwo...',
  '..owccwo..',
  '.owcmcmwo.',
  'owcmwwmcwo',
  'owcmwwmcwo',
  '.owcmcmwo.',
  '..owccwo..',
  '...owwo...',
  '....oo....',
];
const ORBIT_BLADE_PAL: Record<string, string> = {
  o: '#1e1b4b',
  c: '#22d3ee',
  m: '#f472b6',
  w: '#ffffff',
};

// ============================================================================
// 10x10 PIXEL UPGRADE & WEAPON ICONS (exported as crisp data URLs for HUD/Cards)
// ============================================================================
const ICON_PLASMA = [
  '........oo',
  '......oowc',
  '.....owwcb',
  '....owcbb.',
  '...owcbb..',
  '..owcbb...',
  '.owcbb....',
  'owcbb.....',
  'wcbo......',
  'oo........',
];
const ICON_ORBIT = [
  '...oooo...',
  '.ooccccoo.',
  '.oc....mo.',
  'oc..ww..mo',
  'oc.wmmw.mo',
  'oc.wmmw.mo',
  'oc..ww..mo',
  '.om....co.',
  '.oommmmoo.',
  '...oooo...',
];
const ICON_NOVA = [
  '....ww....',
  '..ooyyoo..',
  '.oyywwyyo.',
  '.oywccwyo.',
  'wywccccwyw',
  'wywccccwyw',
  '.oywccwyo.',
  '.oyywwyyo.',
  '..ooyyoo..',
  '....ww....',
];
const ICON_CHAIN = [
  '.....ooo..',
  '....oyywo.',
  '...oywyo..',
  '..oywyoo..',
  '.oywyyyyo.',
  '.oooywyo..',
  '....oywo..',
  '...oyyo...',
  '..oyyo....',
  '..ooo.....',
];
const ICON_THRUSTERS = [
  '....oo....',
  '...owwo...',
  '..olbbbo..',
  '.olbwwbbo.',
  '.olbbbbbo.',
  'oobbbbbboo',
  'oo.o..o.oo',
  '...y..y...',
  '..oy..yo..',
  '..or..ro..',
];
const ICON_MAGNET = [
  '.oo....oo.',
  'owwo..owwo',
  'owwo..owwo',
  'oppo..oppo',
  'oppo..oppo',
  'opp....ppo',
  'oppp..pppo',
  '.oppppppo.',
  '..oppppo..',
  '...oooo...',
];
const ICON_REPAIR = [
  '...oooo...',
  '...owwo...',
  '...owwo...',
  'ooowwwwooo',
  'owwwwwwwwo',
  'owwwwwwwwo',
  'ooorwwrooo',
  '...orro...',
  '...orro...',
  '...oooo...',
];
const ICON_HASTE = [
  '..oo..oo..',
  '..oc..oc..',
  '..oc..oc..',
  '..occ.occ.',
  '..owwcowwc',
  '..owwcowwc',
  '..occ.occ.',
  '..oc..oc..',
  '..oc..oc..',
  '..oo..oo..',
];

const ICON_PAL: Record<string, string> = {
  o: '#0f172a',
  w: '#ffffff',
  c: '#38bdf8',
  b: '#2563eb',
  l: '#7dd3fc',
  m: '#e879f9',
  p: '#a855f7',
  y: '#facc15',
  r: '#fb7185',
};

let cachedBank: SpriteBank | null = null;

export function getSpriteBank(): SpriteBank {
  if (cachedBank) return cachedBank;

  cachedBank = {
    heroFrames: [bakeMatrix(HERO_FRAME_0, HERO_PAL), bakeMatrix(HERO_FRAME_1, HERO_PAL)],
    droneFrames: [bakeMatrix(DRONE_FRAME_0, DRONE_PAL), bakeMatrix(DRONE_FRAME_1, DRONE_PAL)],
    chargerFrames: [
      bakeMatrix(CHARGER_FRAME_0, CHARGER_PAL),
      bakeMatrix(CHARGER_FRAME_1, CHARGER_PAL),
    ],
    chargerDash: bakeMatrix(CHARGER_DASH, CHARGER_PAL),
    splitterFrames: [
      bakeMatrix(SPLITTER_FRAME_0, SPLITTER_PAL),
      bakeMatrix(SPLITTER_FRAME_1, SPLITTER_PAL),
    ],
    miniSplitterFrames: [
      bakeMatrix(MINI_SPLITTER_0, SPLITTER_PAL),
      bakeMatrix(MINI_SPLITTER_1, SPLITTER_PAL),
    ],
    bossFrames: [bakeMatrix(BOSS_FRAME_0, BOSS_PAL), bakeMatrix(BOSS_FRAME_1, BOSS_PAL)],
    xpSmall: bakeMatrix(XP_SMALL_GRID, XP_SMALL_PAL),
    xpMed: bakeMatrix(XP_MED_GRID, XP_MED_PAL),
    xpLarge: bakeMatrix(XP_LARGE_GRID, XP_LARGE_PAL),
    healCoreFrames: [bakeMatrix(HEAL_0, HEAL_PAL), bakeMatrix(HEAL_1, HEAL_PAL)],
    orbitBlade: bakeMatrix(ORBIT_BLADE_GRID, ORBIT_BLADE_PAL),
    icons: {
      iconPlasma: bakeIconDataUrl(ICON_PLASMA, ICON_PAL, 4),
      iconOrbit: bakeIconDataUrl(ICON_ORBIT, ICON_PAL, 4),
      iconNova: bakeIconDataUrl(ICON_NOVA, ICON_PAL, 4),
      iconChain: bakeIconDataUrl(ICON_CHAIN, ICON_PAL, 4),
      iconThrusters: bakeIconDataUrl(ICON_THRUSTERS, ICON_PAL, 4),
      iconMagnet: bakeIconDataUrl(ICON_MAGNET, ICON_PAL, 4),
      iconRepair: bakeIconDataUrl(ICON_REPAIR, ICON_PAL, 4),
      iconHaste: bakeIconDataUrl(ICON_HASTE, ICON_PAL, 4),
    },
  };

  return cachedBank;
}
