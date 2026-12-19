// Software-3D canvas renderer: projected terrain patchwork, harbour city
// with lit windows, pine forest, volcano, runway with PAPI, gold rings,
// clouds, rain, contrails, and detailed chase / cockpit aircraft views.
import { terrainHeight, groundColour, makeRng, VOLCANO, RUNWAY, SKIES } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function forwardOf(heading) {
  return [Math.sin(heading), -Math.cos(heading)];
}
export function rightOf(heading) {
  return [Math.cos(heading), Math.sin(heading)];
}

export function makeCamera(state, W, H) {
  const p = state.plane;
  const [fx, fz] = forwardOf(p.heading);
  const [rx, rz] = rightOf(p.heading);
  const back = state.cam === 'cockpit' ? -6 : 118;
  const lift = state.cam === 'cockpit' ? 7 : 34;
  const cam = {
    x: p.x - fx * back, y: p.y + lift, z: p.z - fz * back,
    fx, fz, rx, rz, pitch: p.pitch * 0.82 + (state.cam === 'cockpit' ? -0.015 : 0.055),
    roll: -p.bank * 0.52, focal: H * 1.12, cx: W / 2, cy: H * 0.52, W, H,
  };
  cam.project = (x, y, z) => {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const side = dx * rx + dz * rz;
    const depth = dx * fx + dz * fz;
    if (depth < 8) return null;
    const up = dy + depth * Math.tan(cam.pitch);
    let sx = cam.cx + (side / depth) * cam.focal;
    let sy = cam.cy - (up / depth) * cam.focal;
    if (cam.roll !== 0) {
      const c = Math.cos(cam.roll), s = Math.sin(cam.roll);
      const ox = sx - cam.cx, oy = sy - cam.cy;
      sx = cam.cx + ox * c - oy * s;
      sy = cam.cy + ox * s + oy * c;
    }
    return { x: sx, y: sy, depth, scale: cam.focal / depth };
  };
  return cam;
}

function poly(ctx, pts, fill) {
  if (pts.some((p) => !p)) return false;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  return true;
}

function shade(rgb, light, fogT, fogRgb) {
  const r = clamp(rgb[0] * light[0], 0, 255);
  const g = clamp(rgb[1] * light[1], 0, 255);
  const b = clamp(rgb[2] * light[2], 0, 255);
  return `rgb(${Math.round(lerp(r, fogRgb[0], fogT))},${Math.round(lerp(g, fogRgb[1], fogT))},${Math.round(lerp(b, fogRgb[2], fogT))})`;
}

function fogRgbOf(sky) {
  const m = sky.fog.match(/(\d+),(\d+),(\d+)/);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function drawSky(ctx, W, H, state, cam) {
  const sky = SKIES[state.sky];
  const horizonY = cam.cy + Math.tan(cam.pitch) * cam.focal * 0.9;
  const grad = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, 1));
  grad.addColorStop(0, sky.top);
  grad.addColorStop(0.55, sky.mid);
  grad.addColorStop(1, sky.horizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Sea to the horizon.
  const sea = ctx.createLinearGradient(0, horizonY, 0, H);
  sea.addColorStop(0, shade(sky.sea, [1.25, 1.2, 1.15], 0.45, fogRgbOf(sky)));
  sea.addColorStop(1, shade(sky.sea, sky.light, 0, fogRgbOf(sky)));
  ctx.fillStyle = sea;
  ctx.fillRect(0, Math.max(horizonY, 0), W, H);
  // Sun / moon disc with glow, placed by its world direction.
  const [sdx, sdy, sdz] = sky.sunDir;
  const rel = state.plane.heading;
  const side = sdx * Math.cos(rel) + sdz * Math.sin(rel);
  const fwd = sdx * Math.sin(rel) - sdz * Math.cos(rel);
  if (fwd > 0.05) {
    const sx = cam.cx + (side / fwd) * cam.focal * 0.72;
    const sy = horizonY - (sdy / fwd) * cam.focal * 0.62;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 260);
    glow.addColorStop(0, 'rgba(255,244,200,0.85)');
    glow.addColorStop(0.25, 'rgba(255,205,130,0.35)');
    glow.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 270, sy - 270, 540, 540);
    ctx.beginPath();
    ctx.arc(sx, sy, state.sky === 'night' ? 26 : 38, 0, Math.PI * 2);
    ctx.fillStyle = sky.sun;
    ctx.fill();
    if (state.sky === 'night') {
      ctx.beginPath(); ctx.arc(sx + 13, sy - 7, 22, 0, Math.PI * 2);
      ctx.fillStyle = sky.mid; ctx.fill();
      const rng = makeRng(99);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 130; i++) ctx.fillRect(rng() * W, rng() * horizonY * 0.75, 2, 2);
    }
  }
  return horizonY;
}

export function drawTerrain(ctx, state, cam) {
  const sky = SKIES[state.sky];
  const fog = fogRgbOf(sky);
  const cell = 250;
  const radius = 5600;
  const cx0 = Math.floor((cam.x - radius) / cell);
  const cx1 = Math.ceil((cam.x + radius) / cell);
  const cz0 = Math.floor((cam.z - radius) / cell);
  const cz1 = Math.ceil((cam.z + radius) / cell);
  const cells = [];
  for (let gx = cx0; gx <= cx1; gx++) {
    for (let gz = cz0; gz <= cz1; gz++) {
      const x = gx * cell, z = gz * cell;
      const depth = (x - cam.x) * cam.fx + (z - cam.z) * cam.fz;
      if (depth < -cell) continue;
      const dist = Math.hypot(x - cam.x, z - cam.z);
      if (dist > radius) continue;
      cells.push({ gx, gz, x, z, depth, dist });
    }
  }
  cells.sort((a, b) => b.depth - a.depth);
  const cellRng = makeRng(1234);
  const seeds = new Map();
  for (const c of cells) {
    const key = c.gx * 100003 + c.gz;
    if (!seeds.has(key)) seeds.set(key, Math.abs(Math.sin(key * 12.9898) * 43758.5453) % 1);
    const h00 = terrainHeight(c.x, c.z);
    const h10 = terrainHeight(c.x + cell, c.z);
    const h11 = terrainHeight(c.x + cell, c.z + cell);
    const h01 = terrainHeight(c.x, c.z + cell);
    const hMid = (h00 + h10 + h11 + h01) / 4;
    if (hMid <= 2 && c.dist > 900) continue; // far sea already painted
    const pts = [
      cam.project(c.x, Math.max(h00, 0), c.z),
      cam.project(c.x + cell, Math.max(h10, 0), c.z),
      cam.project(c.x + cell, Math.max(h11, 0), c.z + cell),
      cam.project(c.x, Math.max(h01, 0), c.z + cell),
    ];
    if (pts.some((p) => !p)) continue;
    if (pts.every((p) => p.x < -80 || p.x > cam.W + 80 || p.y < -80 || p.y > cam.H + 80)) continue;
    let rgb = groundColour(c.x + cell / 2, c.z + cell / 2, hMid, seeds.get(key));
    if (hMid <= 2) rgb = sky.sea;
    const slope = clamp(1 - ((h10 - h00) + (h01 - h00)) / 420, 0.72, 1.18);
    const light = [sky.light[0] * slope, sky.light[1] * slope, sky.light[2] * slope];
    const fogT = clamp((c.dist - 2100) / 4200, 0, 0.78);
    poly(ctx, pts, shade(rgb, light, fogT, fog));
    // Sun glitter on near water.
    if (hMid <= 2 && c.dist < 2600 && seeds.get(key) > 0.72) {
      const p = cam.project(c.x + cell * seeds.get(key), 1, c.z + cell * 0.5);
      if (p) {
        ctx.fillStyle = 'rgba(255,240,200,0.5)';
        ctx.fillRect(p.x, p.y, Math.max(2, p.scale * 26), 2);
      }
    }
    void cellRng;
  }
  drawRiverAndRoads(ctx, state, cam);
}

function ribbon(ctx, cam, points, width, colour) {
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[i + 1];
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * width, nz = (dx / len) * width;
    const pts = [
      cam.project(x1 + nx, terrainHeight(x1 + nx, z1 + nz) + 2, z1 + nz),
      cam.project(x1 - nx, terrainHeight(x1 - nx, z1 - nz) + 2, z1 - nz),
      cam.project(x2 - nx, terrainHeight(x2 - nx, z2 - nz) + 2, z2 - nz),
      cam.project(x2 + nx, terrainHeight(x2 + nx, z2 + nz) + 2, z2 + nz),
    ];
    poly(ctx, pts, colour);
  }
}

function drawRiverAndRoads(ctx, state, cam) {
  const river = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    river.push([-2900 + t * 4300, -600 + Math.sin(t * 6.2) * 620 + t * 1500]);
  }
  ribbon(ctx, cam, river, 46, state.sky === 'night' ? '#16365e' : '#2e7fae');
  const coastRoad = [];
  for (let i = 0; i <= 16; i++) {
    const a = -0.4 + (i / 16) * 2.5;
    coastRoad.push([Math.cos(a) * 2650 - 100, Math.sin(a) * 2050 + 500]);
  }
  ribbon(ctx, cam, coastRoad, 15, state.sky === 'night' ? '#3c4350' : '#6d7078');
  ribbon(ctx, cam, [[650, 1150], [480, 1750], [360, 2250]], 16, state.sky === 'night' ? '#3c4350' : '#6d7078');
}

function drawBox(ctx, cam, b, sky, fog, night) {
  const base = terrainHeight(b.x, b.z);
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  const z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
  const top = base + b.h;
  const corners = {
    a: [x0, base, z0], b: [x1, base, z0], c: [x1, base, z1], d: [x0, base, z1],
    A: [x0, top, z0], B: [x1, top, z0], C: [x1, top, z1], D: [x0, top, z1],
  };
  const P = {};
  for (const k of Object.keys(corners)) P[k] = cam.project(...corners[k]);
  if (Object.values(P).some((p) => !p)) return;
  const dist = Math.hypot(b.x - cam.x, b.z - cam.z);
  const fogT = clamp((dist - 2100) / 4200, 0, 0.78);
  const palette = [
    [196, 172, 148], [172, 186, 198], [214, 196, 168], [156, 170, 188],
    [204, 158, 138], [184, 198, 176], [226, 214, 196], [148, 160, 182],
  ];
  const rgb = palette[Math.floor(b.tone * palette.length) % palette.length];
  const faces = [
    { pts: [P.d, P.c, P.C, P.D], mul: 0.92, wall: [x0, x1, z1, z1] },   // south
    { pts: [P.b, P.c, P.C, P.B], mul: 0.74, wall: [x1, x1, z0, z1] },   // east
    { pts: [P.a, P.b, P.B, P.A], mul: 0.82, wall: [x0, x1, z0, z0] },   // north
    { pts: [P.a, P.d, P.D, P.A], mul: 0.66, wall: [x0, x0, z0, z1] },   // west
  ];
  // Draw far faces first by centroid depth.
  faces.sort((f1, f2) =>
    (f2.pts.reduce((s, p) => s + p.depth, 0) - f1.pts.reduce((s, p) => s + p.depth, 0)));
  for (const f of faces.slice(0, 2)) {
    poly(ctx, f.pts, shade(rgb, sky.light.map((v) => v * f.mul), fogT, fog));
    if (dist < 2500) drawWindows(ctx, cam, b, base, f.wall, night, fogT);
  }
  const roofRgb = b.roof > 0.6 ? [150, 84, 66] : [104, 108, 118];
  poly(ctx, [P.A, P.B, P.C, P.D], shade(roofRgb, sky.light, fogT, fog));
  // Rooftop water tank / antenna on taller blocks.
  if (b.h > 150 && dist < 2600) {
    const p = cam.project(b.x, top, b.z);
    const q = cam.project(b.x, top + 42, b.z);
    if (p && q) {
      ctx.strokeStyle = 'rgba(40,44,54,0.8)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      ctx.fillStyle = '#ff5a4e';
      ctx.beginPath(); ctx.arc(q.x, q.y, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawWindows(ctx, cam, b, base, wall, night, fogT) {
  const [wx0, wx1, wz0, wz1] = wall;
  const cols = 4, rows = clamp(Math.floor(b.h / 34), 2, 7);
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const t = (i + 0.5) / cols;
      const x = lerp(wx0, wx1, t);
      const z = lerp(wz0, wz1, t);
      const y = base + ((j + 0.55) / rows) * b.h;
      const p = cam.project(x, y, z);
      if (!p) continue;
      const lit = ((Math.sin((b.lit * 91 + i * 17 + j * 29)) * 43758) % 1 + 1) % 1;
      const on = night ? lit > 0.32 : lit > 0.78;
      const w = clamp(p.scale * 11, 1.4, 7);
      const h = clamp(p.scale * 15, 1.8, 9);
      ctx.fillStyle = on
        ? `rgba(255,214,130,${0.95 - fogT * 0.6})`
        : `rgba(38,58,84,${0.75 - fogT * 0.5})`;
      ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
    }
  }
}

function drawTree(ctx, cam, t, sky, fog) {
  const p = cam.project(t.x, t.h, t.z);
  if (!p) return;
  const dist = Math.hypot(t.x - cam.x, t.z - cam.z);
  const fogT = clamp((dist - 2100) / 4200, 0, 0.78);
  const hgt = clamp(p.scale * 62 * t.s, 3, 90);
  const wid = hgt * 0.34;
  const greens = [[34, 92, 52], [46, 112, 58], [28, 78, 48], [62, 128, 64]];
  const rgb = greens[Math.floor(t.tone * greens.length) % greens.length];
  ctx.fillStyle = shade(rgb, sky.light, fogT, fog);
  for (let layer = 0; layer < 3; layer++) {
    const ly = p.y - hgt * (layer * 0.3);
    const lw = wid * (1 - layer * 0.26);
    ctx.beginPath();
    ctx.moveTo(p.x - lw, ly);
    ctx.lineTo(p.x + lw, ly);
    ctx.lineTo(p.x, ly - hgt * 0.52);
    ctx.closePath(); ctx.fill();
  }
}

function drawBoat(ctx, cam, boat, sky, fog, time) {
  const bob = Math.sin(time * 1.4 + boat.x * 0.01) * 2;
  const p = cam.project(boat.x, 4 + bob, boat.z);
  if (!p) return;
  const s = clamp(p.scale * 90 * boat.s, 3, 70);
  const dist = Math.hypot(boat.x - cam.x, boat.z - cam.z);
  const fogT = clamp((dist - 2100) / 4200, 0, 0.78);
  ctx.fillStyle = shade([238, 240, 244], sky.light, fogT, fog);
  ctx.beginPath();
  ctx.moveTo(p.x - s, p.y); ctx.lineTo(p.x + s, p.y);
  ctx.lineTo(p.x + s * 0.55, p.y + s * 0.24); ctx.lineTo(p.x - s * 0.55, p.y + s * 0.24);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = shade([90, 70, 52], sky.light, fogT, fog);
  ctx.lineWidth = Math.max(1, s * 0.05);
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - s * 1.25); ctx.stroke();
  ctx.fillStyle = shade(boat.tone > 0.5 ? [255, 250, 238] : [255, 176, 92], sky.light, fogT, fog);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - s * 1.25); ctx.lineTo(p.x + s * 0.72, p.y - s * 0.12);
  ctx.lineTo(p.x, p.y - s * 0.12); ctx.closePath(); ctx.fill();
  // Wake.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(p.x - s * 0.5, p.y + s * 0.3); ctx.lineTo(p.x - s * 2.1, p.y + s * 0.62);
  ctx.moveTo(p.x + s * 0.5, p.y + s * 0.3); ctx.lineTo(p.x + s * 2.1, p.y + s * 0.62);
  ctx.stroke();
}

function drawLighthouse(ctx, cam, lh, sky, fog, time, night) {
  const base = Math.max(terrainHeight(lh.x, lh.z), 4);
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const y0 = base + i * 34, y1 = y0 + 34;
    const w0 = 30 - i * 3, w1 = 30 - (i + 1) * 3;
    const pts = [
      cam.project(lh.x - w0, y0, lh.z), cam.project(lh.x + w0, y0, lh.z),
      cam.project(lh.x + w1, y1, lh.z), cam.project(lh.x - w1, y1, lh.z),
    ];
    poly(ctx, pts, shade(i % 2 ? [244, 240, 232] : [206, 62, 52], sky.light, 0.1, fog));
  }
  const lamp = cam.project(lh.x, base + bands * 34 + 16, lh.z);
  if (!lamp) return;
  ctx.fillStyle = '#2c3442';
  ctx.fillRect(lamp.x - 9, lamp.y - 9, 18, 14);
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(lamp.x, lamp.y - 2, 6, 0, Math.PI * 2); ctx.fill();
  if (night || sky === SKIES.sunset) {
    const sweep = Math.sin(time * 0.7) * 420;
    const grad = ctx.createLinearGradient(lamp.x, lamp.y, lamp.x + sweep, lamp.y + 90);
    grad.addColorStop(0, 'rgba(255,233,168,0.5)');
    grad.addColorStop(1, 'rgba(255,233,168,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(lamp.x, lamp.y);
    ctx.lineTo(lamp.x + sweep, lamp.y + 46);
    ctx.lineTo(lamp.x + sweep, lamp.y + 140);
    ctx.closePath(); ctx.fill();
  }
}

export function drawRunway(ctx, state, cam) {
  const sky = SKIES[state.sky];
  const fog = fogRgbOf(sky);
  const night = state.sky === 'night' || state.sky === 'sunset';
  const [fx, fz] = forwardOf(RUNWAY.heading);
  const [rx, rz] = rightOf(RUNWAY.heading);
  const y = 28;
  const corner = (along, across) => cam.project(
    RUNWAY.x + fx * along + rx * across, y,
    RUNWAY.z + fz * along + rz * across);
  const L = RUNWAY.length / 2, Wd = RUNWAY.width / 2;
  poly(ctx, [corner(-L, -Wd), corner(-L, Wd), corner(L, Wd), corner(L, -Wd)],
    shade([52, 56, 64], sky.light, 0.05, fog));
  // Threshold piano keys both ends.
  for (const end of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const a0 = end * (L - 90), a1 = end * (L - 12);
      poly(ctx, [corner(a0, i * 11 - 4), corner(a0, i * 11 + 4),
        corner(a1, i * 11 + 4), corner(a1, i * 11 - 4)], 'rgba(245,247,250,0.92)');
    }
  }
  // Centreline dashes.
  for (let a = -L + 130; a < L - 110; a += 92) {
    poly(ctx, [corner(a, -3.4), corner(a, 3.4), corner(a + 48, 3.4), corner(a + 48, -3.4)],
      'rgba(245,247,250,0.9)');
  }
  // Edge + threshold lights, PAPI beside the 36 threshold.
  for (let a = -L; a <= L; a += 96) {
    for (const side of [-1, 1]) {
      const p = corner(a, side * (Wd + 7));
      if (!p) continue;
      ctx.fillStyle = night ? '#ffe9a8' : 'rgba(255,240,200,0.7)';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale * 5, 1.2, 4.5), 0, Math.PI * 2); ctx.fill();
    }
  }
  const altErr = state.plane.y - 210;
  for (let i = 0; i < 4; i++) {
    const p = corner(L - 60, Wd + 34 + i * 20);
    if (!p) continue;
    ctx.fillStyle = altErr > (1.5 - i) * 55 ? '#ffffff' : '#ff4a3e';
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale * 7, 2, 6), 0, Math.PI * 2); ctx.fill();
  }
  const num = corner(L - 190, 0);
  if (num && num.depth < 2600) {
    ctx.fillStyle = 'rgba(245,247,250,0.95)';
    ctx.font = `800 ${clamp(num.scale * 74, 10, 64)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('36', num.x, num.y);
  }
  // Terminal, tower and windsock.
  drawBox(ctx, cam, { x: RUNWAY.x + 330, z: RUNWAY.z - 60, w: 260, d: 110, h: 52, tone: 0.2, lit: 0.7, roof: 0.2 }, sky, fog, night);
  drawBox(ctx, cam, { x: RUNWAY.x + 300, z: RUNWAY.z + 210, w: 54, d: 54, h: 168, tone: 0.45, lit: 0.3, roof: 0.1 }, sky, fog, night);
  const sockBase = corner(-L + 160, Wd + 90);
  if (sockBase) {
    const sway = Math.sin(state.time * 2.2) * 8;
    ctx.strokeStyle = '#dfe6ee'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sockBase.x, sockBase.y);
    ctx.lineTo(sockBase.x, sockBase.y - clamp(sockBase.scale * 66, 6, 44)); ctx.stroke();
    ctx.fillStyle = '#ff7a3c';
    ctx.beginPath();
    const ty = sockBase.y - clamp(sockBase.scale * 66, 6, 44);
    ctx.moveTo(sockBase.x, ty - 5); ctx.lineTo(sockBase.x + 30 + sway, ty + 2);
    ctx.lineTo(sockBase.x, ty + 8); ctx.closePath(); ctx.fill();
  }
}

export function drawRings(ctx, state, cam) {
  const pts = state.mission.points;
  for (let i = pts.length - 1; i >= 0; i--) {
    const [x, y, z] = pts[i];
    const isNext = i === state.objective;
    const done = i < state.objective;
    if (done) continue; // cleared rings live on the minimap and pips
    const c = cam.project(x, y, z);
    if (!c) continue;
    // Ring plane faces the previous point (or the plane at mission start).
    const prev = i === 0 ? [state.plane.x, state.plane.y, state.plane.z] : pts[i - 1];
    let ax = x - prev[0], az = z - prev[2];
    const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    const radius = state.mission.drop ? 95 : 118;
    ctx.beginPath();
    let started = false;
    for (let k = 0; k <= 36; k++) {
      const t = (k / 36) * Math.PI * 2;
      const px = x + (-az) * Math.cos(t) * radius;
      const pz = z + ax * Math.cos(t) * radius;
      const py = y + Math.sin(t) * radius;
      const p = cam.project(px, py, pz);
      if (!p) { started = false; continue; }
      if (!started) { ctx.moveTo(p.x, p.y); started = true; }
      else ctx.lineTo(p.x, p.y);
    }
    const pulse = 1 + Math.sin(state.time * 4) * 0.12;
    ctx.lineWidth = clamp(c.scale * (isNext ? 17 * pulse : 9), 2, 22);
    ctx.strokeStyle = done ? 'rgba(110,230,160,0.5)'
      : isNext ? 'rgba(255,176,32,0.98)' : 'rgba(255,255,255,0.55)';
    ctx.shadowColor = isNext ? 'rgba(255,170,30,0.9)' : 'transparent';
    ctx.shadowBlur = isNext ? 22 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (state.mission.drop) {
      // Lit drop pad on the ground under the ring.
      const gy = terrainHeight(x, z) + 3;
      const pad = [];
      for (let k = 0; k < 20; k++) {
        const t = (k / 20) * Math.PI * 2;
        pad.push(cam.project(x + Math.cos(t) * 95, gy, z + Math.sin(t) * 95));
      }
      ctx.beginPath();
      pad.forEach((p, k) => { if (p) { if (k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); } });
      ctx.closePath();
      ctx.fillStyle = isNext ? 'rgba(255,176,32,0.34)' : 'rgba(255,255,255,0.16)';
      ctx.fill();
      ctx.strokeStyle = isNext ? '#ffb020' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 3; ctx.stroke();
    }
    if (c.depth < 3600 && i === state.objective) {
      ctx.font = `900 ${clamp(c.scale * 120, 15, 74)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(20,26,40,0.65)';
      const label = String(i + 1);
      ctx.strokeText(label, c.x, c.y - clamp(c.scale * radius, 12, 150) - 8);
      ctx.fillStyle = isNext ? '#ffb020' : 'rgba(255,255,255,0.85)';
      ctx.fillText(label, c.x, c.y - clamp(c.scale * radius, 12, 150) - 8);
    }
    // Beacon pillar on the next objective so it reads at any distance.
    if (isNext) {
      const ground = cam.project(x, terrainHeight(x, z), z);
      if (ground) {
        const grad = ctx.createLinearGradient(0, c.y, 0, ground.y);
        grad.addColorStop(0, 'rgba(255,190,60,0)');
        grad.addColorStop(1, 'rgba(255,190,60,0.4)');
        ctx.fillStyle = grad;
        ctx.fillRect(c.x - 5, c.y, 10, Math.max(0, ground.y - c.y));
      }
    }
  }
}

export function drawClouds(ctx, state, cam) {
  const sky = SKIES[state.sky];
  const sorted = [...state.world.clouds].sort((a, b) =>
    Math.hypot(b.x - cam.x, b.z - cam.z) - Math.hypot(a.x - cam.x, a.z - cam.z));
  for (const cloud of sorted) {
    const p = cam.project(cloud.x, cloud.y, cloud.z);
    if (!p || p.depth > 9000 || p.depth < 650) continue;
    const base = clamp(p.scale * 105 * cloud.s, 8, 185);
    const rng = makeRng(Math.floor(cloud.seed * 1000) + 7);
    const dark = cloud.dark;
    const top = state.sky === 'night' ? [52, 66, 96] : [255, 252, 248];
    const bottom = state.sky === 'sunset' || state.sky === 'dawn'
      ? [255, 178, 140] : [196, 208, 224];
    for (let i = 0; i < cloud.puffs; i++) {
      const ox = (rng() - 0.5) * base * 1.7;
      const oy = (rng() - 0.5) * base * 0.34;
      const r = base * (0.34 + rng() * 0.4);
      const mixv = clamp(oy / base + 0.5, 0, 1);
      const rgb = [0, 1, 2].map((k) => lerp(top[k], bottom[k], mixv) * (1 - dark * 0.42));
      ctx.fillStyle = `rgba(${rgb.map(Math.round).join(',')},0.8)`;
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    void sky;
  }
}

export function drawWeather(ctx, W, H, state) {
  if (state.sky !== 'storm') return;
  const rng = makeRng(Math.floor(state.time * 24) + 5);
  ctx.strokeStyle = 'rgba(210,226,245,0.5)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < 150; i++) {
    const x = rng() * (W + 120) - 60;
    const y = rng() * H;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 9, y + 30);
  }
  ctx.stroke();
  if (state.flash > 0) {
    ctx.fillStyle = `rgba(240,246,255,${state.flash * 0.5})`;
    ctx.fillRect(0, 0, W, H);
  }
}

export function drawCratesAndParticles(ctx, state, cam) {
  for (const crate of state.crates) {
    const p = cam.project(crate.x, crate.y, crate.z);
    if (!p) continue;
    const s = clamp(p.scale * 26, 3, 34);
    ctx.fillStyle = '#c98d4b';
    ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    ctx.strokeStyle = '#7a5326'; ctx.lineWidth = 2;
    ctx.strokeRect(p.x - s / 2, p.y - s / 2, s, s);
    ctx.beginPath();
    ctx.moveTo(p.x - s / 2, p.y - s / 2); ctx.lineTo(p.x + s / 2, p.y + s / 2);
    ctx.moveTo(p.x + s / 2, p.y - s / 2); ctx.lineTo(p.x - s / 2, p.y + s / 2);
    ctx.stroke();
    if (!crate.landed) {
      ctx.fillStyle = 'rgba(255,120,80,0.9)';
      ctx.beginPath();
      ctx.arc(p.x, p.y - s * 1.15, s * 0.85, Math.PI, 0);
      ctx.closePath(); ctx.fill();
    }
  }
  for (const pt of state.particles) {
    const p = cam.project(pt.x, pt.y, pt.z);
    if (!p) continue;
    ctx.fillStyle = pt.colour;
    ctx.globalAlpha = clamp(pt.life, 0, 1);
    ctx.beginPath();
    ctx.arc(p.x, p.y, clamp(p.scale * pt.size, 1.5, 16), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// Detailed chase-view bush plane: cream fuselage, red cheatline, glass
// canopy with sun glint, spinning prop disc, ailerons, gear, nav lights.
export function drawAircraft(ctx, W, H, state) {
  const p = state.plane;
  const cx = W / 2 + p.bank * -26;
  const cy = H * 0.585 - p.pitch * 120;
  const s = Math.min(W, H) / 700;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.bank * 0.82);
  ctx.scale(s, s);
  // Contrails from wingtips.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 308, 26);
    ctx.quadraticCurveTo(side * 330, 120, side * 300, 235);
    ctx.stroke();
  }
  // Tailplane + fin.
  ctx.fillStyle = '#c63b2e';
  ctx.beginPath();
  ctx.moveTo(-118, 92); ctx.lineTo(118, 92); ctx.lineTo(86, 122); ctx.lineTo(-86, 122);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-13, 96); ctx.lineTo(0, 8); ctx.lineTo(15, 96); ctx.closePath();
  ctx.fillStyle = '#e0492f'; ctx.fill();
  ctx.fillStyle = '#fff6e8';
  ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('S', 1, 72);
  // Main wing with red tips and aileron split lines.
  const wing = ctx.createLinearGradient(-330, 0, 330, 0);
  wing.addColorStop(0, '#d8452f'); wing.addColorStop(0.16, '#fdf3df');
  wing.addColorStop(0.5, '#fffaf0'); wing.addColorStop(0.84, '#fdf3df');
  wing.addColorStop(1, '#d8452f');
  ctx.fillStyle = wing;
  ctx.beginPath();
  ctx.moveTo(-332, 18); ctx.quadraticCurveTo(-160, -8, -52, 2);
  ctx.lineTo(52, 2); ctx.quadraticCurveTo(160, -8, 332, 18);
  ctx.lineTo(318, 52); ctx.quadraticCurveTo(150, 34, 48, 40);
  ctx.lineTo(-48, 40); ctx.quadraticCurveTo(-150, 34, -318, 52);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,60,40,0.35)'; ctx.lineWidth = 2;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 190, 8); ctx.lineTo(side * 196, 42);
    ctx.moveTo(side * 262, 13); ctx.lineTo(side * 266, 47);
    ctx.stroke();
  }
  // Fuselage.
  const body = ctx.createLinearGradient(-46, 0, 46, 0);
  body.addColorStop(0, '#e8dcc4'); body.addColorStop(0.5, '#fffaf0');
  body.addColorStop(1, '#d9c9a8');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -168);
  ctx.quadraticCurveTo(34, -120, 40, -30);
  ctx.quadraticCurveTo(42, 60, 20, 118);
  ctx.quadraticCurveTo(8, 138, 0, 140);
  ctx.quadraticCurveTo(-8, 138, -20, 118);
  ctx.quadraticCurveTo(-42, 60, -40, -30);
  ctx.quadraticCurveTo(-34, -120, 0, -168);
  ctx.closePath(); ctx.fill();
  // Red cheatline sweeping to the tail.
  ctx.fillStyle = '#d8452f';
  ctx.beginPath();
  ctx.moveTo(-39, -6); ctx.quadraticCurveTo(0, 14, 39, -6);
  ctx.quadraticCurveTo(34, 58, 17, 112); ctx.quadraticCurveTo(0, 96, -17, 112);
  ctx.quadraticCurveTo(-34, 58, -39, -6);
  ctx.closePath(); ctx.fill();
  // Canopy glass with sky reflection and pilot silhouette.
  const glass = ctx.createLinearGradient(0, -128, 0, -18);
  glass.addColorStop(0, '#bfe6ff'); glass.addColorStop(0.55, '#3d7fb8');
  glass.addColorStop(1, '#1d4e79');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(0, -130);
  ctx.quadraticCurveTo(25, -104, 26, -58);
  ctx.quadraticCurveTo(25, -26, 0, -18);
  ctx.quadraticCurveTo(-25, -26, -26, -58);
  ctx.quadraticCurveTo(-25, -104, 0, -130);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(-10, -96, 6, 26, 0.35, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(24,32,48,0.85)';
  ctx.beginPath(); ctx.arc(0, -64, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(-11, -56, 22, 20);
  // Propeller blur disc + spinner at the nose.
  ctx.fillStyle = 'rgba(30,34,44,0.20)';
  ctx.beginPath(); ctx.ellipse(0, -166, 86, 15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(30,34,44,0.4)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, -166, 86, 15, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#c63b2e';
  ctx.beginPath(); ctx.ellipse(0, -168, 11, 15, 0, 0, Math.PI * 2); ctx.fill();
  // Exhaust puffs and gear.
  if (state.plane.gear) {
    ctx.strokeStyle = '#39424f'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 30, 44); ctx.lineTo(side * 58, 96); ctx.stroke();
      ctx.fillStyle = '#22262e';
      ctx.beginPath(); ctx.ellipse(side * 60, 104, 13, 17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c8d2dc';
      ctx.beginPath(); ctx.arc(side * 60, 104, 5, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Nav lights: red left, green right, strobe tail.
  const blink = (state.time % 1.1) < 0.09;
  ctx.fillStyle = '#ff4a3e';
  ctx.beginPath(); ctx.arc(-330, 30, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3ee06e';
  ctx.beginPath(); ctx.arc(330, 30, 7, 0, Math.PI * 2); ctx.fill();
  if (blink) {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(0, 138, 9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// Cockpit: glareshield, four steam gauges, attitude ball, yoke, throttle.
export function drawCockpit(ctx, W, H, state) {
  const p = state.plane;
  const dashY = H * 0.66;
  ctx.fillStyle = '#171e2a';
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, dashY + 90);
  ctx.quadraticCurveTo(W * 0.18, dashY - 26, W * 0.5, dashY - 34);
  ctx.quadraticCurveTo(W * 0.82, dashY - 26, W, dashY + 90);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#232e40';
  ctx.fillRect(0, dashY + 66, W, 5);
  // Nose cowling ahead.
  ctx.fillStyle = '#e0492f';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 52, dashY + 8); ctx.lineTo(W / 2, dashY - 118);
  ctx.lineTo(W / 2 + 52, dashY + 8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff6e8';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 15, dashY + 6); ctx.lineTo(W / 2, dashY - 112);
  ctx.lineTo(W / 2 + 15, dashY + 6); ctx.closePath(); ctx.fill();
  const gauges = [
    { label: 'AIRSPEED KT', value: Math.round(p.speed * 1.94), frac: clamp(p.speed / 95, 0, 1) },
    { label: 'ALTITUDE FT', value: Math.round(p.y * 3.28), frac: clamp(p.y / 1700, 0, 1) },
    { label: 'HEADING', value: String(Math.round(((p.heading * 180 / Math.PI) % 360 + 360) % 360)).padStart(3, '0') + '°', frac: ((p.heading / (Math.PI * 2)) % 1 + 1) % 1 },
    { label: 'VERT SPEED', value: (p.vy >= 0 ? '+' : '') + Math.round(p.vy * 197), frac: clamp(0.5 + p.vy / 36, 0, 1) },
  ];
  const gy = dashY + (H - dashY) * 0.36;
  const gr = Math.min(W, H) * 0.088;
  gauges.forEach((g, i) => {
    const gx = W * (0.335 + i * 0.11);
    ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fillStyle = '#0d1320'; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#46536a'; ctx.stroke();
    for (let t = 0; t <= 10; t++) {
      const a = Math.PI * 0.75 + (t / 10) * Math.PI * 1.5;
      ctx.strokeStyle = '#aebdd2'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(a) * gr * 0.8, gy + Math.sin(a) * gr * 0.8);
      ctx.lineTo(gx + Math.cos(a) * gr * 0.92, gy + Math.sin(a) * gr * 0.92);
      ctx.stroke();
    }
    const na = Math.PI * 0.75 + g.frac * Math.PI * 1.5;
    ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(na) * gr * 0.78, gy + Math.sin(na) * gr * 0.78); ctx.stroke();
    ctx.fillStyle = '#e8eef7';
    ctx.font = `800 ${gr * 0.34}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(String(g.value), gx, gy + gr * 0.52);
    ctx.font = `700 ${gr * 0.17}px system-ui, sans-serif`;
    ctx.fillStyle = '#8fa3bd';
    ctx.fillText(g.label, gx, gy + gr * 0.76);
  });
  // Attitude ball above the middle gauges.
  const ax = W * 0.5, ay = dashY + 26, ar = gr * 0.72;
  ctx.save();
  ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.clip();
  ctx.translate(ax, ay); ctx.rotate(-p.bank);
  ctx.fillStyle = '#3d7fb8'; ctx.fillRect(-ar, -ar + p.pitch * 60, ar * 2, ar * 2);
  ctx.fillStyle = '#8a6844'; ctx.fillRect(-ar, p.pitch * 60, ar * 2, ar * 2);
  ctx.restore();
  ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2);
  ctx.lineWidth = 4; ctx.strokeStyle = '#46536a'; ctx.stroke();
  ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(ax - ar * 0.62, ay); ctx.lineTo(ax - ar * 0.18, ay);
  ctx.lineTo(ax, ay + 7); ctx.lineTo(ax + ar * 0.18, ay); ctx.lineTo(ax + ar * 0.62, ay);
  ctx.stroke();
  // Yoke and throttle quadrant.
  const yokeX = W * 0.5, yokeY = H - 86;
  ctx.strokeStyle = '#0c1119'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(yokeX - 74, yokeY); ctx.quadraticCurveTo(yokeX, yokeY - 42, yokeX + 74, yokeY);
  ctx.stroke();
  ctx.fillStyle = '#0c1119';
  ctx.fillRect(yokeX - 17, yokeY - 24, 34, 30);
  ctx.fillStyle = '#ffb020';
  ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('S', yokeX, yokeY - 3);
  const tx = W * 0.205, ty = dashY + (H - dashY) * 0.4;
  ctx.fillStyle = '#101722';
  ctx.beginPath(); ctx.roundRect(tx - 42, ty - 62, 84, 132, 12); ctx.fill();
  ctx.strokeStyle = '#46536a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#8fa3bd'; ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText('THROTTLE', tx, ty - 38);
  ctx.strokeStyle = '#5a6a82'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(tx, ty - 22); ctx.lineTo(tx, ty + 46); ctx.stroke();
  const knobY = ty + 46 - p.throttle * 68;
  ctx.fillStyle = '#e0492f';
  ctx.beginPath(); ctx.roundRect(tx - 25, knobY - 10, 50, 20, 8); ctx.fill();
  ctx.fillStyle = '#fff6e8'; ctx.fillRect(tx - 25, knobY - 2, 50, 4);
  // Warning lamps.
  const lamps = [
    ['GEAR', p.gear, '#3ee06e'], ['STALL', p.stalled, '#ff4a3e'],
    ['FUEL', p.fuel < 0.25, '#ffb020'], ['DMG', p.damage > 0.45, '#ff4a3e'],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const lx = W * (0.345 + i * 0.103), ly = H - 58;
    ctx.fillStyle = on ? colour : '#2a3446';
    ctx.beginPath(); ctx.roundRect(lx - 38, ly - 14, 76, 26, 7); ctx.fill();
    ctx.fillStyle = on ? '#141a26' : '#71839c';
    ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, lx, ly + 4);
  });
}

export function drawWorldObjects(ctx, state, cam) {
  const sky = SKIES[state.sky];
  const fog = fogRgbOf(sky);
  const night = state.sky === 'night' || state.sky === 'sunset' || state.sky === 'dawn';
  const items = [];
  for (const b of state.world.buildings) {
    const d = Math.hypot(b.x - cam.x, b.z - cam.z);
    if (d < 4600) items.push({ d, draw: () => drawBox(ctx, cam, b, sky, fog, night) });
  }
  for (const t of state.world.trees) {
    const d = Math.hypot(t.x - cam.x, t.z - cam.z);
    if (d < 3400) items.push({ d, draw: () => drawTree(ctx, cam, t, sky, fog) });
  }
  for (const boat of state.world.harbour.boats) {
    const d = Math.hypot(boat.x - cam.x, boat.z - cam.z);
    if (d < 5200) items.push({ d, draw: () => drawBoat(ctx, cam, boat, sky, fog, state.time) });
  }
  items.sort((a, b) => b.d - a.d);
  for (const item of items) item.draw();
  drawLighthouse(ctx, cam, state.world.harbour.lighthouse, sky, fog, state.time, night);
  // Volcano smoke plume.
  const crater = cam.project(VOLCANO.x, terrainHeight(VOLCANO.x, VOLCANO.z) + 60, VOLCANO.z);
  if (crater && crater.depth < 8000) {
    for (let i = 0; i < 9; i++) {
      const t = ((state.time * 0.05 + i / 9) % 1);
      const r = clamp(crater.scale * (42 + t * 170), 3, 95);
      ctx.fillStyle = `rgba(235,232,230,${0.32 * (1 - t)})`;
      ctx.beginPath();
      ctx.ellipse(crater.x + t * 190, crater.y - t * 230, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,110,40,0.85)';
    ctx.beginPath();
    ctx.ellipse(crater.x, crater.y + 6, clamp(crater.scale * 90, 3, 60),
      clamp(crater.scale * 26, 1.5, 18), 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function renderScene(ctx, W, H, state) {
  const cam = makeCamera(state, W, H);
  drawSky(ctx, W, H, state, cam);
  drawTerrain(ctx, state, cam);
  drawRunway(ctx, state, cam);
  drawWorldObjects(ctx, state, cam);
  drawRings(ctx, state, cam);
  drawCratesAndParticles(ctx, state, cam);
  drawClouds(ctx, state, cam);
  if (state.cam === 'cockpit') drawCockpit(ctx, W, H, state);
  else drawAircraft(ctx, W, H, state);
  drawWeather(ctx, W, H, state);
  // Soft vignette for depth.
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.52, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(10,16,30,0)');
  vg.addColorStop(1, 'rgba(10,16,30,0.28)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  return cam;
}
