// Solstice Archipelago: deterministic terrain, harbour city, farms, pine
// ridges, volcano, canyon, runway, boats and clouds. World units are
// metres; x east, z south, y up. Sea level is y = 0.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function next() {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (t) => t * t * (3 - 2 * t);

// Island silhouette: a fat main island plus a northern islet and a
// south-eastern shoulder, so the coast reads from every heading.
export function islandMask(x, z) {
  const main = 1 - ((x + 200) / 3400) ** 2 - ((z - 300) / 2600) ** 2;
  const north = 1 - ((x - 1500) / 1500) ** 2 - ((z + 2700) / 1100) ** 2;
  const shoulder = 1 - ((x - 2600) / 1600) ** 2 - ((z - 1900) / 1200) ** 2;
  return Math.max(main, north, shoulder);
}

// Rolling value-noise hills from a few sine octaves (deterministic, cheap).
function hills(x, z) {
  return (
    Math.sin(x * 0.00042 + 1.7) * Math.cos(z * 0.00051 - 0.6) * 150 +
    Math.sin(x * 0.00115 - 0.4) * Math.sin(z * 0.00102 + 2.1) * 72 +
    Math.cos((x + z) * 0.0023) * 26
  );
}

export const VOLCANO = { x: -2100, z: -1500, r: 1250, h: 780 };
export const CITY = { x: 650, z: 1150, r: 1050 };
export const RUNWAY = { x: 350, z: 2350, heading: 0.12, length: 1150, width: 92 };
export const CANYON = { x: -1500, z: 900 };

export function terrainHeight(x, z) {
  const mask = islandMask(x, z);
  if (mask <= -0.25) return -26;
  let h = smooth(clamp(mask, 0, 1)) * 235 + hills(x, z) * clamp(mask * 1.6, 0, 1);
  // Volcano cone with a crater dip.
  const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  if (dv < VOLCANO.r) {
    const cone = (1 - dv / VOLCANO.r) ** 1.35 * VOLCANO.h;
    const crater = dv < 210 ? (1 - dv / 210) * 150 : 0;
    h += cone - crater;
  }
  // Snow ridge along the west coast.
  const ridge = Math.exp(-(((x + 2650) / 620) ** 2)) * Math.exp(-(((z + 100) / 2100) ** 2));
  h += ridge * 430;
  // Canyon: carve a winding gorge through the south-west hills.
  const gorgeCentre = CANYON.x + Math.sin((z - CANYON.z) * 0.0016) * 420;
  const dg = Math.abs(x - gorgeCentre);
  if (z > CANYON.z - 1700 && z < CANYON.z + 1700 && dg < 340) {
    h -= (1 - dg / 340) ** 1.6 * 265;
  }
  // Flatten the city bowl and the airfield so buildings and landing sit true.
  const dc = Math.hypot(x - CITY.x, z - CITY.z);
  if (dc < CITY.r) h = h * smooth(clamp(dc / CITY.r, 0, 1)) + 34 * (1 - smooth(clamp(dc / CITY.r, 0, 1)));
  const along = (x - RUNWAY.x) * Math.sin(RUNWAY.heading) + (z - RUNWAY.z) * Math.cos(RUNWAY.heading);
  const across = (x - RUNWAY.x) * Math.cos(RUNWAY.heading) - (z - RUNWAY.z) * Math.sin(RUNWAY.heading);
  if (Math.abs(along) < RUNWAY.length * 0.72 && Math.abs(across) < 330) {
    const t = smooth(clamp(Math.max(Math.abs(along) / (RUNWAY.length * 0.72), Math.abs(across) / 330), 0, 1));
    h = h * t + 26 * (1 - t);
  }
  return Math.max(h, -26);
}

export function isWater(x, z) {
  return terrainHeight(x, z) <= 2;
}

// Colour of one ground patch: beaches, farm patchwork, pine forest, rock,
// snow, city streets. `shade` folds slope and time-of-day lighting in later.
export function groundColour(x, z, h, cellSeed) {
  if (h <= 2) return [24, 96, 138];              // lagoon shallows
  if (h < 14) return [232, 205, 150];            // sand
  const dc = Math.hypot(x - CITY.x, z - CITY.z);
  if (dc < CITY.r * 0.92) {
    const street = (Math.abs(((x % 190) + 190) % 190 - 95) < 13) ||
                   (Math.abs(((z % 190) + 190) % 190 - 95) < 13);
    return street ? [74, 78, 88] : [148, 146, 138];
  }
  if (h > 520) return [240, 244, 250];           // snow
  if (h > 360) return [128, 116, 108];           // bare rock
  if (h > 235) return [74, 104, 72];             // high pine
  // Farm patchwork: each cell picks a crop.
  const crops = [
    [106, 168, 74], [138, 188, 82], [196, 178, 92], [88, 146, 70],
    [168, 196, 96], [214, 196, 110], [96, 160, 96], [150, 172, 78],
  ];
  return crops[Math.floor(cellSeed * crops.length) % crops.length];
}

export function buildCity(rng) {
  const buildings = [];
  for (let gx = -5; gx <= 5; gx++) {
    for (let gz = -5; gz <= 5; gz++) {
      const bx = CITY.x + gx * 190 + (rng() - 0.5) * 46;
      const bz = CITY.z + gz * 190 + (rng() - 0.5) * 46;
      if (Math.hypot(bx - CITY.x, bz - CITY.z) > CITY.r * 0.88) continue;
      if (rng() < 0.14) continue; // a park or plaza gap
      const downtown = 1 - Math.hypot(bx - CITY.x, bz - CITY.z) / CITY.r;
      const tower = downtown > 0.55 && rng() < 0.4;
      buildings.push({
        x: bx, z: bz,
        w: 62 + rng() * 58, d: 62 + rng() * 58,
        h: tower ? 150 + rng() * 190 : 34 + rng() * 96 * (0.4 + downtown),
        tone: rng(), lit: rng(), roof: rng(),
      });
    }
  }
  return buildings;
}

export function buildForest(rng, count) {
  const trees = [];
  let guard = 0;
  while (trees.length < count && guard++ < count * 30) {
    const x = -3600 + rng() * 7600;
    const z = -3600 + rng() * 7600;
    const h = terrainHeight(x, z);
    if (h < 26 || h > 430) continue;
    if (Math.hypot(x - CITY.x, z - CITY.z) < CITY.r) continue;
    trees.push({ x, z, h, s: 0.75 + rng() * 0.9, tone: rng() });
  }
  return trees;
}

export function buildHarbour(rng) {
  const boats = [];
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const r = 1250 + rng() * 1500;
    const x = CITY.x + Math.cos(a) * r;
    const z = CITY.z + Math.sin(a) * r * 0.8 + 500;
    if (!isWater(x, z)) continue;
    boats.push({ x, z, heading: rng() * Math.PI * 2, s: 0.7 + rng() * 1.1, tone: rng() });
  }
  return {
    boats,
    lighthouse: { x: 2050, z: 2750 },
    pier: { x: 1250, z: 2250, heading: 0.7 },
  };
}

export function buildClouds(rng, count, storm) {
  const clouds = [];
  for (let i = 0; i < count; i++) {
    clouds.push({
      x: -5200 + rng() * 10400,
      z: -5200 + rng() * 10400,
      y: storm ? 780 + rng() * 460 : 940 + rng() * 620,
      s: (storm ? 2.4 : 1.5) + rng() * 2.6,
      dark: storm ? 0.55 + rng() * 0.45 : rng() * 0.25,
      puffs: 5 + Math.floor(rng() * 5),
      seed: rng() * 100,
    });
  }
  return clouds;
}

// Six missions. Each objective is a ring/gate/drop/landing point in world
// space; the ledger, minimap and target arrow all read from this table.
export const MISSIONS = [
  {
    id: 'rings', name: '1 · Harbour Ring Slalom', brief: 'Thread 8 gold rings over harbour and ridge',
    sky: 'sunset', time: 210,
    points: [
      [900, 330, 1500], [350, 420, 700], [-350, 520, 150], [-1050, 610, -450],
      [-1500, 700, -1050], [-900, 640, -1750], [100, 560, -1500], [950, 450, -650],
    ],
  },
  {
    id: 'cargo', name: '2 · Cargo Drop', brief: 'Drop 4 supply crates onto the lit pads (SPACE)',
    sky: 'day', time: 240, drop: true,
    points: [[-600, 450, 1900], [1650, 460, 350], [-1900, 440, 300], [700, 400, -2100]],
  },
  {
    id: 'canyon', name: '3 · Canyon Gates', brief: 'Race 7 gates down the winding gorge',
    sky: 'storm', time: 170,
    points: [
      [-1500, 360, -500], [-1180, 370, 60], [-1620, 310, 620], [-1280, 330, 1180],
      [-1700, 380, 1740], [-1350, 320, 2300], [-900, 380, 2750],
    ],
  },
  {
    id: 'storm', name: '4 · Storm Climb', brief: 'Climb through 6 rings into the storm cell',
    sky: 'storm', time: 200,
    points: [
      [400, 420, 900], [150, 640, 250], [-250, 880, -450], [-700, 1120, -1150],
      [-1150, 1360, -1750], [-1600, 1580, -2250],
    ],
  },
  {
    id: 'night', name: '5 · Night Landing', brief: 'Two guide rings, then land on runway 36 and stop',
    sky: 'night', time: 200, landing: true,
    points: [[420, 330, 3950], [385, 210, 3250], [350, 60, 2350]],
  },
  {
    id: 'volcano', name: '6 · Volcano Tour', brief: 'Circle the crater through 6 rings, then land home',
    sky: 'dawn', time: 280, landing: true,
    points: [
      [-1250, 760, -850], [-1750, 900, -1150], [-2450, 940, -1400],
      [-2350, 880, -2050], [-1650, 800, -2150], [-950, 680, -1650], [350, 60, 2350],
    ],
  },
];

export const SKIES = {
  sunset: {
    top: '#2e5aa8', mid: '#7fb2dd', horizon: '#ffb36b', sun: '#fff3c4',
    sunDir: [-0.62, 0.24, -0.75], light: [1.08, 0.86, 0.68], fog: 'rgba(255,176,110,',
    sea: [22, 92, 138], ambient: 0.92,
  },
  day: {
    top: '#2f7fd0', mid: '#8fc8ee', horizon: '#dff2fb', sun: '#ffffff',
    sunDir: [0.45, 0.8, -0.4], light: [1.02, 1.0, 0.94], fog: 'rgba(210,235,250,',
    sea: [26, 112, 160], ambient: 1.0,
  },
  storm: {
    top: '#33415e', mid: '#5d6f8c', horizon: '#a8b4c2', sun: '#e8ecf2',
    sunDir: [-0.3, 0.55, -0.6], light: [0.82, 0.86, 0.94], fog: 'rgba(150,162,180,',
    sea: [20, 66, 96], ambient: 0.8,
  },
  night: {
    top: '#060d24', mid: '#12264d', horizon: '#2c4a78', sun: '#f4f7ff',
    sunDir: [0.55, 0.62, -0.55], light: [0.52, 0.6, 0.82], fog: 'rgba(24,44,80,',
    sea: [8, 30, 58], ambient: 0.55,
  },
  dawn: {
    top: '#3a5f9e', mid: '#93b4dc', horizon: '#ffc98f', sun: '#fff0d0',
    sunDir: [0.78, 0.2, -0.35], light: [1.06, 0.9, 0.74], fog: 'rgba(255,198,150,',
    sea: [24, 98, 142], ambient: 0.95,
  },
};
