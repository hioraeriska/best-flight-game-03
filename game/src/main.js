// Solstice Skies: flight model, six-mission loop, input, WebAudio synth,
// deterministic screenshot presets, and the render loop.
import {
  MISSIONS, buildCity, buildForest, buildHarbour, buildClouds,
  makeRng, terrainHeight, RUNWAY,
} from './world.js';
import { renderScene, forwardOf } from './render.js';
import { drawHud, drawMenu, drawEndCard } from './hud.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function createWorld(seed) {
  const rng = makeRng(seed * 7919 + 13);
  return {
    buildings: buildCity(rng),
    trees: buildForest(rng, 900),
    harbour: buildHarbour(rng),
    clouds: buildClouds(rng, 46, false),
    stormClouds: buildClouds(rng, 60, true),
  };
}

export function startPose(mission) {
  const [tx, ty, tz] = mission.points[0];
  // Start 1.5 km back along the approach to the first objective.
  const approaches = {
    rings: [0.7, 0.72], cargo: [-0.6, 0.8], canyon: [0.1, -1],
    storm: [0.25, 0.97], night: [0.03, 1], volcano: [0.85, 0.53],
  };
  const [ax, az] = approaches[mission.id] || [0, 1];
  const x = tx - ax * 1500;
  const z = tz - az * 1500;
  return {
    x, z, y: Math.max(ty + 60, terrainHeight(x, z) + 240),
    heading: Math.atan2(ax, -az),
  };
}

export function createState(seed = 7, missionIndex = 0) {
  const mission = MISSIONS[missionIndex];
  const pose = startPose(mission);
  return {
    seed,
    world: createWorld(seed),
    missions: MISSIONS,
    missionIndex,
    mission,
    sky: mission.sky,
    phase: 'menu',
    cam: 'chase',
    objective: 0,
    score: 0,
    combo: 1,
    comboT: 0,
    time: 0,
    timeLeft: mission.time,
    banner: '',
    bannerT: 0,
    toast: '',
    toastT: 0,
    endReason: '',
    flash: 0,
    wind: mission.sky === 'storm' ? 9 : 3.5,
    windLabel: mission.sky === 'storm' ? 'WIND 18KT GUST' : 'WIND 7 KT',
    crates: [],
    particles: [],
    best: MISSIONS.map(() => 0),
    plane: {
      x: pose.x, y: pose.y, z: pose.z, heading: pose.heading,
      pitch: 0.02, bank: 0, speed: 56, vy: 0, throttle: 0.72,
      gear: false, fuel: 0.92, damage: 0, stalled: false, grounded: false,
    },
  };
}

export function resetMission(state, missionIndex) {
  const fresh = createState(state.seed, missionIndex);
  fresh.world = state.world;
  fresh.best = state.best;
  fresh.cam = state.cam;
  fresh.phase = 'flying';
  Object.assign(state, fresh);
  state.banner = state.mission.name.toUpperCase();
  state.bannerT = 2.4;
  return state;
}

function burst(state, x, y, z, colour, n = 26, speed = 26) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    state.particles.push({
      x, y, z,
      vx: Math.cos(a) * speed * (0.4 + (i % 5) / 6),
      vy: Math.sin(a) * speed * 0.7 + 8,
      vz: Math.sin(a * 1.7) * speed * 0.6,
      life: 1, size: 7 + (i % 4) * 3, colour,
    });
  }
}

export function dropCrate(state) {
  if (!state.mission.drop || state.phase !== 'flying') return false;
  const p = state.plane;
  const [fx, fz] = forwardOf(p.heading);
  state.crates.push({
    x: p.x, y: p.y - 8, z: p.z,
    vx: fx * p.speed * 0.82, vy: p.vy - 2, vz: fz * p.speed * 0.82,
    landed: false, scored: false,
  });
  state.toast = 'Crate away!';
  state.toastT = 1.4;
  return true;
}

function completeObjective(state, points, label) {
  const target = state.mission.points[state.objective];
  state.score += points * state.combo;
  state.combo = Math.min(5, state.combo + 1);
  state.comboT = 14;
  state.objective += 1;
  state.banner = label;
  state.bannerT = 1.8;
  if (target) burst(state, target[0], target[1], target[2], '#ffd98a', 30, 30);
  if (state.objective >= state.mission.points.length && !state.mission.landing) {
    finishMission(state, true, 'Every objective threaded clean.');
  }
}

export function finishMission(state, won, reason) {
  if (state.phase !== 'flying') return;
  state.phase = won ? 'won' : 'lost';
  state.endReason = reason;
  if (won) {
    state.score += Math.round(state.timeLeft) * 12 +
      Math.round((1 - state.plane.damage) * 600) +
      Math.round(state.plane.fuel * 300);
  }
  if (state.score > state.best[state.missionIndex]) {
    state.best[state.missionIndex] = state.score;
  }
}

function checkLanding(state) {
  const p = state.plane;
  const [fx, fz] = forwardOf(RUNWAY.heading);
  const [rx, rz] = [fz, -fx];
  const along = (p.x - RUNWAY.x) * fx + (p.z - RUNWAY.z) * fz;
  const across = (p.x - RUNWAY.x) * rx + (p.z - RUNWAY.z) * rz;
  const onStrip = Math.abs(along) < RUNWAY.length / 2 && Math.abs(across) < RUNWAY.width / 2;
  return { onStrip, along, across };
}

export function stepFlight(state, input, dt) {
  const p = state.plane;
  state.time += dt;
  if (state.bannerT > 0) state.bannerT -= dt;
  if (state.toastT > 0) state.toastT -= dt;
  if (state.comboT > 0) { state.comboT -= dt; if (state.comboT <= 0) state.combo = 1; }
  if (state.flash > 0) state.flash = Math.max(0, state.flash - dt * 3.2);
  if (state.sky === 'storm' && Math.random() < dt * 0.14) state.flash = 0.9;

  // Particles and crates always simulate so end cards stay alive.
  for (const pt of state.particles) {
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
    pt.vy -= 22 * dt; pt.life -= dt * 0.75;
  }
  state.particles = state.particles.filter((pt) => pt.life > 0);
  for (const crate of state.crates) {
    if (crate.landed) continue;
    crate.vy = Math.max(crate.vy - 30 * dt, -17); // parachute terminal rate
    crate.vx = lerp(crate.vx, state.wind * 0.7, dt * 0.16);
    crate.vz = lerp(crate.vz, 0, dt * 0.16);
    crate.x += crate.vx * dt; crate.y += crate.vy * dt; crate.z += crate.vz * dt;
    const ground = Math.max(terrainHeight(crate.x, crate.z), 0);
    if (crate.y <= ground + 4) {
      crate.y = ground + 4;
      crate.landed = true;
      const target = state.mission.points[state.objective];
      if (target && state.mission.drop) {
        const dist = Math.hypot(crate.x - target[0], crate.z - target[2]);
        if (dist < 150) {
          crate.scored = true;
          completeObjective(state, dist < 60 ? 900 : 650,
            dist < 60 ? 'BULLSEYE DROP!' : 'CRATE DELIVERED!');
        } else {
          state.toast = `Missed the pad by ${Math.round(dist)} m — drop earlier into the wind`;
          state.toastT = 2.4;
          state.combo = 1;
        }
      }
    }
  }
  if (state.phase !== 'flying') return state;

  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    finishMission(state, false, 'The clock ran out over the archipelago.');
    return state;
  }

  // Controls: keyboard axes plus optional mouse steering targets.
  const pitchIn = clamp(input.pitch + (input.mousePitch || 0), -1, 1);
  const bankIn = clamp(input.bank + (input.mouseBank || 0), -1, 1);
  p.bank = lerp(p.bank, bankIn * 0.92, dt * 2.6);
  p.pitch = lerp(p.pitch, pitchIn * 0.42 + 0.015, dt * 2.2);
  if (input.throttleUp) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (input.throttleDown) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);
  if (p.fuel <= 0) p.throttle = 0;

  const gust = state.sky === 'storm'
    ? Math.sin(state.time * 1.7) * 0.045 + Math.sin(state.time * 4.3) * 0.025 : 0;
  p.bank += gust * dt * 3;
  p.heading += Math.tan(p.bank) * (34 / Math.max(p.speed, 24)) * dt * 1.55;

  const targetSpeed = 24 + p.throttle * 72 - Math.sin(p.pitch) * 34 -
    (p.gear ? 7 : 0) - (input.brake && !state.mission.drop ? 22 : 0);
  p.speed = lerp(p.speed, clamp(targetSpeed, 13, 98), dt * 0.75);
  p.stalled = p.speed < 30 && !p.grounded;
  p.vy = Math.sin(p.pitch) * p.speed * 0.92 - (p.stalled ? 13 : 0) +
    (state.sky === 'storm' ? Math.sin(state.time * 2.4) * 2.6 : 0);
  // Gear-down flare cushion: a slow, configured approach settles, not slams.
  if (p.gear && p.y - Math.max(terrainHeight(p.x, p.z), 0) < 70) {
    p.vy = Math.max(p.vy, -7.5);
  }

  const [fx, fz] = forwardOf(p.heading);
  const windX = state.wind * 0.75;
  p.x += (fx * p.speed * Math.cos(p.pitch) + windX) * dt;
  p.z += fz * p.speed * Math.cos(p.pitch) * dt;
  p.y += p.vy * dt;
  p.y = clamp(p.y, 4, 2400);
  p.fuel = clamp(p.fuel - dt * (0.0016 + p.throttle * 0.0038), 0, 1);
  if (p.fuel === 0 && !state.toast) {
    state.toast = 'Fuel dry — glide for the runway';
    state.toastT = 2.6;
  }

  // Ground contact: landing, ditching, or a crash.
  const ground = Math.max(terrainHeight(p.x, p.z), 0);
  const clearance = p.y - ground;
  if (clearance <= 7) {
    const { onStrip } = checkLanding(state);
    const gentle = p.vy > -9 && Math.abs(p.bank) < 0.34;
    if (onStrip && p.gear && gentle && p.speed < 62) {
      p.y = ground + 7;
      p.vy = 0;
      p.grounded = true;
      p.speed = Math.max(0, p.speed - dt * (input.brake ? 30 : 11));
      p.pitch = lerp(p.pitch, 0, dt * 4);
      p.bank = lerp(p.bank, 0, dt * 4);
      if (state.mission.landing &&
          state.objective >= state.mission.points.length - 1 && p.speed < 3) {
        completeObjective(state, 1200, 'TOUCHDOWN — FULL STOP!');
        finishMission(state, true, 'Wheels down on runway 36, stopped on the centreline.');
      }
    } else if (ground <= 1 && gentle && p.speed < 48) {
      finishMission(state, false, 'Ditched in the lagoon. The harbour boat sends regards.');
      burst(state, p.x, p.y + 6, p.z, '#bfe6ff', 36, 24);
    } else {
      p.damage = 1;
      finishMission(state, false, onStrip && !p.gear
        ? 'Belly landing — the gear was still up (G).'
        : 'Terrain wins this round. Fly the valley, not into it.');
      burst(state, p.x, p.y + 8, p.z, '#ff9a5c', 44, 34);
    }
    return state;
  }
  p.grounded = false;

  // Ring / gate capture.
  const target = state.mission.points[state.objective];
  if (target && !state.mission.drop) {
    const isFinalLanding = state.mission.landing &&
      state.objective === state.mission.points.length - 1;
    if (!isFinalLanding) {
      const dist = Math.hypot(p.x - target[0], p.y - target[1], p.z - target[2]);
      if (dist < 128) {
        const centred = dist < 52;
        completeObjective(state, centred ? 750 : 520,
          centred ? 'DEAD CENTRE!' : 'RING THREADED!');
      }
    }
  }
  return state;
}

// Deterministic screenshot presets: four gameplay frames, four skies.
export function applyShot(state, shot) {
  state.phase = 'flying';
  const set = (missionIndex, objective, plane, cam, score, combo, timeLeft) => {
    const fresh = createState(state.seed, missionIndex);
    fresh.world = state.world;
    Object.assign(state, fresh);
    state.phase = 'flying';
    state.objective = objective;
    Object.assign(state.plane, plane);
    state.cam = cam;
    state.score = score;
    state.combo = combo;
    state.timeLeft = timeLeft;
    state.time = 42.5;
    state.banner = '';
    state.bannerT = 0;
  };
  if (shot === 1) {
    set(0, 0, {
      x: -60, y: 462, z: 2380, heading: 0.63, pitch: 0.03, bank: -0.24,
      speed: 57, throttle: 0.78, fuel: 0.86, gear: false,
    }, 'chase', 2450, 3, 202);
  } else if (shot === 2) {
    set(2, 2, {
      x: -1130, y: 365, z: -90, heading: 3.76, pitch: -0.02, bank: 0.3,
      speed: 63, throttle: 0.84, fuel: 0.74, gear: false,
    }, 'cockpit', 3610, 4, 128);
    state.flash = 0.12;
  } else if (shot === 3) {
    set(4, 1, {
      x: 402, y: 318, z: 3980, heading: 0.04, pitch: -0.05, bank: 0.05,
      speed: 41, throttle: 0.38, fuel: 0.61, gear: true,
    }, 'chase', 2980, 2, 154);
  } else {
    set(5, 1, {
      x: -680, y: 990, z: -860, heading: -1.27, pitch: 0.04, bank: -0.4,
      speed: 59, throttle: 0.8, fuel: 0.8, gear: false,
    }, 'chase', 4120, 4, 231);
  }
  return state;
}

// --- WebAudio: engine hum, wind, chimes. Created on first gesture. ---
function createAudio() {
  let ctx = null, engine = null, engineGain = null;
  return {
    ensure() {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      engine = ctx.createOscillator();
      engine.type = 'sawtooth';
      engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 420;
      engine.connect(filter); filter.connect(engineGain);
      engineGain.connect(ctx.destination);
      engine.start();
    },
    update(state) {
      if (!ctx || !engine) return;
      const flying = state.phase === 'flying';
      engine.frequency.value = 52 + state.plane.throttle * 96 + state.plane.speed * 0.35;
      engineGain.gain.value = flying ? 0.028 + state.plane.throttle * 0.03 : 0.0;
    },
    chime(big) {
      if (!ctx) return;
      const notes = big ? [660, 880, 1320] : [880, 1174];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine'; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.09 + 0.42);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.09);
        osc.stop(ctx.currentTime + i * 0.09 + 0.45);
      });
    },
  };
}

function boot() {
  const canvas = document.getElementById('game');
  const status = document.getElementById('status');
  const ctx = canvas.getContext('2d');
  const params = new URLSearchParams(location.search);
  const seed = Number(params.get('seed') || 7);
  const shot = Number(params.get('shot') || 0);
  const state = createState(seed, 0);
  if (shot >= 1 && shot <= 4) applyShot(state, shot);
  const audio = createAudio();
  const input = { pitch: 0, bank: 0, throttleUp: false, throttleDown: false, brake: false, mousePitch: 0, mouseBank: 0 };
  const keys = new Set();
  let lastObjective = state.objective;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize);
  resize();

  addEventListener('keydown', (e) => {
    audio.ensure();
    const k = e.key.toLowerCase();
    keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (state.phase === 'menu') {
      if (k === 'arrowdown' || k === 's') state.missionIndex = (state.missionIndex + 1) % MISSIONS.length;
      if (k === 'arrowup' || k === 'w') state.missionIndex = (state.missionIndex + MISSIONS.length - 1) % MISSIONS.length;
      if (k === 'enter') resetMission(state, state.missionIndex);
      return;
    }
    if (k === 'c') state.cam = state.cam === 'chase' ? 'cockpit' : 'chase';
    if (k === 'g' && state.phase === 'flying') {
      state.plane.gear = !state.plane.gear;
      state.toast = state.plane.gear ? 'Gear down — three greens' : 'Gear up';
      state.toastT = 1.4;
    }
    if (k === 'm') resetMission(state, (state.missionIndex + 1) % MISSIONS.length);
    if (k === 'p' && state.phase === 'flying') state.phase = 'paused';
    else if (k === 'p' && state.phase === 'paused') state.phase = 'flying';
    if (k === 'escape') { state.phase = 'menu'; }
    if (k === 'enter' && (state.phase === 'won' || state.phase === 'lost')) {
      resetMission(state, state.missionIndex);
    }
    if (k === ' ' && state.mission.drop) dropCrate(state);
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  canvas.addEventListener('pointermove', (e) => {
    input.mouseBank = clamp((e.clientX / innerWidth - 0.5) * 1.5, -0.75, 0.75);
    input.mousePitch = clamp((0.5 - e.clientY / innerHeight) * 1.1, -0.55, 0.55);
  });
  canvas.addEventListener('pointerdown', () => {
    audio.ensure();
    if (state.phase === 'menu') resetMission(state, state.missionIndex);
    else if (state.mission.drop) dropCrate(state);
  });

  let last = performance.now();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    input.pitch = (keys.has('w') || keys.has('arrowup') ? 1 : 0) -
      (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    input.bank = (keys.has('d') || keys.has('arrowright') ? 1 : 0) -
      (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    input.throttleUp = keys.has('shift');
    input.throttleDown = keys.has('control');
    input.brake = keys.has(' ');
    if (shot) {
      // Screenshot mode: one frozen, deterministic frame.
      state.world.clouds = state.sky === 'storm' ? state.world.stormClouds : state.world.clouds;
    } else if (state.phase !== 'paused' && state.phase !== 'menu') {
      stepFlight(state, input, dt);
    } else {
      state.time += dt * 0.25;
    }
    if (state.objective !== lastObjective) {
      audio.chime(state.objective >= state.mission.points.length);
      lastObjective = state.objective;
    }
    audio.update(state);
    const W = innerWidth, H = innerHeight;
    const view = { ...state, world: { ...state.world,
      clouds: state.sky === 'storm' ? state.world.stormClouds : state.world.clouds } };
    renderScene(ctx, W, H, view);
    drawHud(ctx, W, H, state);
    if (state.phase === 'menu') drawMenu(ctx, W, H, state);
    if (state.phase === 'won' || state.phase === 'lost') drawEndCard(ctx, W, H, state);
    if (state.phase === 'paused') {
      ctx.fillStyle = 'rgba(8,14,28,0.45)'; ctx.fillRect(0, 0, W, H);
      ctx.font = '900 44px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd98a'; ctx.fillText('PAUSED — P to resume', W / 2, H / 2);
    }
    status.textContent = `${state.mission.name}, objective ${state.objective + 1} of ${state.mission.points.length}, score ${state.score}`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') boot();
