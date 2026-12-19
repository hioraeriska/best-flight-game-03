// Glass HUD: mission ledger, compass tape, speed/altitude tapes, attitude,
// minimap with route, throttle/fuel/damage bars, target arrow, banners.
import { terrainHeight, RUNWAY } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(13,22,38,0.72)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(140,190,235,0.55)';
  ctx.stroke();
}

function text(ctx, str, x, y, size, colour, weight = 700, align = 'left') {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}

export function headingDeg(plane) {
  return ((plane.heading * 180 / Math.PI) % 360 + 360) % 360;
}

function drawCompass(ctx, W, state) {
  const w = Math.min(560, W * 0.44), x = W / 2 - w / 2, y = 18;
  panel(ctx, x, y, w, 52);
  const hdg = headingDeg(state.plane);
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, 52, 14); ctx.clip();
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round((hdg + d) / 5) * 5) % 360 + 360) % 360;
    const px = W / 2 + (deg - hdg > 180 ? deg - hdg - 360 : deg - hdg < -180 ? deg - hdg + 360 : deg - hdg) * (w / 155);
    if (deg % 45 === 0) {
      text(ctx, names[deg], px, y + 27, 17, deg === 0 ? '#ffb020' : '#e8f2fc', 900, 'center');
    } else if (deg % 10 === 0 && deg % 45 !== 5 && deg % 45 !== 40) {
      text(ctx, String(deg / 10).padStart(2, '0'), px, y + 25, 13, '#b9cfe6', 700, 'center');
    }
    ctx.strokeStyle = 'rgba(200,222,245,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px, y + 36); ctx.lineTo(px, y + 46); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#ffb020';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 10, y + 52); ctx.lineTo(W / 2 + 10, y + 52); ctx.lineTo(W / 2, y + 66);
  ctx.closePath(); ctx.fill();
  text(ctx, `HDG ${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, y + 88, 16, '#ffffff', 900, 'center');
  // Target bug on the tape.
  const target = state.mission.points[state.objective];
  if (target) {
    const bearing = ((Math.atan2(target[0] - state.plane.x, -(target[2] - state.plane.z)) * 180 / Math.PI) + 360) % 360;
    let rel = bearing - hdg;
    if (rel > 180) rel -= 360;
    if (rel < -180) rel += 360;
    const px = W / 2 + clamp(rel, -62, 62) * (w / 155);
    ctx.fillStyle = '#3ee06e';
    ctx.beginPath();
    ctx.moveTo(px, y + 4); ctx.lineTo(px + 7, y + 16); ctx.lineTo(px - 7, y + 16);
    ctx.closePath(); ctx.fill();
  }
}

function drawTape(ctx, x, y, w, h, value, step, label, format, accent) {
  panel(ctx, x, y, w, h, 12);
  text(ctx, label, x + w / 2, y - 10, 13, '#a8d8f0', 800, 'center');
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.clip();
  const mid = y + h / 2;
  const base = Math.round(value / step) * step;
  for (let k = -4; k <= 4; k++) {
    const v = base + k * step;
    const py = mid - (v - value) * (h / (step * 6.4));
    if (py < y + 8 || py > y + h - 4) continue;
    text(ctx, format(v), x + w / 2 - 8, py + 5, 15, '#d7e6f5', 700, 'center');
    ctx.strokeStyle = 'rgba(200,222,245,0.75)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + w - 18, py); ctx.lineTo(x + w - 7, py); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(x - 4, mid - 19, w + 8, 38, 9); ctx.fill();
  text(ctx, format(Math.round(value)), x + w / 2, mid + 8, 24, '#101826', 900, 'center');
}

function drawMinimap(ctx, W, H, state) {
  const size = 178, x = W - size - 22, y = H - size - 54;
  panel(ctx, x, y, size, size, 16);
  const cx = x + size / 2, cy = y + size / 2, r = size / 2 - 14;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#17557f'; ctx.fillRect(x, y, size, size);
  // Island blob from the same mask the terrain uses.
  ctx.fillStyle = '#4d8f4a';
  ctx.beginPath();
  ctx.ellipse(cx - 4, cy + 8, r * 0.82, r * 0.62, -0.15, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + r * 0.36, cy - r * 0.62, r * 0.36, r * 0.26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7a6a58';
  ctx.beginPath(); ctx.arc(cx - r * 0.5, cy - r * 0.36, r * 0.2, 0, Math.PI * 2); ctx.fill();
  const toMap = (wx, wz) => [cx + (wx / 4600) * r, cy + (wz / 4600) * r];
  // City dots.
  ctx.fillStyle = '#ffd98a';
  for (let i = 0; i < 34; i++) {
    const a = i * 2.39996, rr = Math.sqrt(i / 34) * r * 0.24;
    const [mx, my] = toMap(650, 1150);
    ctx.fillRect(mx + Math.cos(a) * rr, my + Math.sin(a) * rr * 0.8, 3, 3);
  }
  // Runway strip.
  const [rx0, ry0] = toMap(RUNWAY.x, RUNWAY.z - 575);
  const [rx1, ry1] = toMap(RUNWAY.x, RUNWAY.z + 575);
  ctx.strokeStyle = '#e8eef7'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(rx0, ry0); ctx.lineTo(rx1, ry1); ctx.stroke();
  // Route line + objective rings.
  const pts = state.mission.points;
  ctx.strokeStyle = 'rgba(255,200,80,0.85)'; ctx.lineWidth = 2;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  pts.forEach(([px, , pz], i) => {
    const [mx, my] = toMap(px, pz);
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  });
  ctx.stroke(); ctx.setLineDash([]);
  pts.forEach(([px, , pz], i) => {
    const [mx, my] = toMap(px, pz);
    ctx.beginPath(); ctx.arc(mx, my, i === state.objective ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = i < state.objective ? '#3ee06e' : i === state.objective ? '#ffb020' : 'rgba(255,255,255,0.85)';
    ctx.fill();
    ctx.strokeStyle = '#101826'; ctx.lineWidth = 1.6; ctx.stroke();
  });
  // Plane arrow.
  const [px, py] = toMap(state.plane.x, state.plane.z);
  ctx.save();
  ctx.translate(px, py); ctx.rotate(state.plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -13); ctx.lineTo(4, 2); ctx.lineTo(13, 8); ctx.lineTo(3, 7);
  ctx.lineTo(3, 12); ctx.lineTo(-3, 12); ctx.lineTo(-3, 7); ctx.lineTo(-13, 8);
  ctx.lineTo(-4, 2); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#101826'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,214,130,0.8)'; ctx.lineWidth = 2.4; ctx.stroke();
  text(ctx, 'SOLSTICE ISLES', x + 12, y + 22, 12, '#a8d8f0', 800);
  text(ctx, 'N ↑', x + size - 14, y + 22, 13, '#ffffff', 900, 'right');
}

function drawBars(ctx, H, state) {
  const x = 22, y = H - 196, w = 238, h = 142;
  panel(ctx, x, y, w, h, 14);
  const rows = [
    ['THROTTLE', state.plane.throttle, '#53b6f2'],
    ['FUEL', state.plane.fuel, '#ffb020'],
    ['DAMAGE', state.plane.damage, '#ff5a4e'],
  ];
  rows.forEach(([label, frac, colour], i) => {
    const ry = y + 28 + i * 42;
    text(ctx, label, x + 16, ry, 13, '#cfe2f2', 800);
    text(ctx, `${Math.round(frac * 100)}%`, x + w - 16, ry, 14, '#ffffff', 900, 'right');
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.roundRect(x + 16, ry + 8, w - 32, 11, 6); ctx.fill();
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.roundRect(x + 16, ry + 8, Math.max(8, (w - 32) * clamp(frac, 0, 1)), 11, 6); ctx.fill();
  });
  // Attitude mini-ball in the corner of the bars panel.
  const ax = x + w - 34, ay = y + 30;
  void ax; void ay;
}

function drawMissionCard(ctx, state) {
  const x = 22, y = 18, w = 348, h = 118;
  panel(ctx, x, y, w, h, 16);
  text(ctx, state.mission.name.toUpperCase(), x + 18, y + 34, 21, '#ffb020', 900);
  text(ctx, state.mission.brief, x + 18, y + 60, 15, '#e8f2fc', 600);
  const target = state.mission.points[state.objective];
  let line = 'MISSION COMPLETE';
  if (target) {
    const dist = Math.round(Math.hypot(target[0] - state.plane.x, target[2] - state.plane.z));
    const kind = state.mission.drop ? 'PAD' : state.mission.landing && state.objective === state.mission.points.length - 1 ? 'RUNWAY' : 'RING';
    line = `${kind} ${state.objective + 1}/${state.mission.points.length} · ${dist} m`;
  }
  text(ctx, line, x + 18, y + 92, 18, '#ffffff', 900);
  // Objective pips.
  state.mission.points.forEach((_, i) => {
    const px = x + w - 24 - (state.mission.points.length - 1 - i) * 22;
    ctx.beginPath(); ctx.arc(px, y + 86, 7, 0, Math.PI * 2);
    ctx.fillStyle = i < state.objective ? '#3ee06e' : i === state.objective ? '#ffb020' : 'rgba(255,255,255,0.3)';
    ctx.fill();
  });
}

function drawScoreCard(ctx, W, state) {
  const w = 238, x = W - w - 22, y = 18, h = 104;
  panel(ctx, x, y, w, h, 16);
  text(ctx, state.cam === 'cockpit' ? 'COCKPIT CAM' : 'CHASE CAM', x + 16, y + 30, 13, '#a8d8f0', 800);
  text(ctx, 'SCORE', x + w - 16, y + 30, 13, '#ffb020', 900, 'right');
  text(ctx, state.score.toLocaleString('en-US'), x + w - 16, y + 66, 34, '#ffffff', 900, 'right');
  const t = Math.max(0, state.timeLeft);
  const mm = String(Math.floor(t / 60)).padStart(2, '0');
  const ss = String(Math.floor(t % 60)).padStart(2, '0');
  text(ctx, `TIME ${mm}:${ss}`, x + w - 16, y + 92, 17, t < 30 ? '#ff8a7a' : '#8fd8f2', 800, 'right');
  if (state.combo > 1) text(ctx, `COMBO ×${state.combo}`, x + 16, y + 66, 17, '#ffd98a', 900);
  if (state.windLabel) text(ctx, state.windLabel, x + 16, y + 92, 13, '#b9cfe6', 700);
}

function drawTargetArrow(ctx, W, H, state) {
  const target = state.mission.points[state.objective];
  if (!target) return;
  const bearing = Math.atan2(target[0] - state.plane.x, -(target[2] - state.plane.z));
  let rel = bearing - state.plane.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const cx = W / 2, cy = H * 0.46, r = Math.min(W, H) * 0.17;
  // Flight-path marker.
  ctx.strokeStyle = 'rgba(120,255,170,0.95)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 30, cy); ctx.lineTo(cx - 15, cy);
  ctx.moveTo(cx + 15, cy); ctx.lineTo(cx + 30, cy);
  ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy - 15);
  ctx.stroke();
  if (Math.abs(rel) > 0.12) {
    const ax = cx + Math.sin(rel) * r;
    const ay = cy - Math.cos(rel) * r * 0.55;
    ctx.save();
    ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.fillStyle = '#ffb020';
    ctx.beginPath();
    ctx.moveTo(0, -17); ctx.lineTo(11, 9); ctx.lineTo(0, 3); ctx.lineTo(-11, 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // Ground-clearance warning.
  const clearance = state.plane.y - terrainHeight(state.plane.x, state.plane.z);
  if (clearance < 90 && state.plane.vy < -4) {
    text(ctx, '⚠ PULL UP', cx, cy + 74, 26, '#ff5a4e', 900, 'center');
  } else if (state.plane.stalled) {
    text(ctx, '⚠ STALL — NOSE DOWN', cx, cy + 74, 24, '#ffb020', 900, 'center');
  }
}

export function drawHud(ctx, W, H, state) {
  drawMissionCard(ctx, state);
  drawCompass(ctx, W, state);
  drawScoreCard(ctx, W, state);
  const tapeY = H * 0.3, tapeH = Math.min(250, H * 0.36);
  drawTape(ctx, 26, tapeY, 92, tapeH, state.plane.speed * 1.94, 20, 'SPEED KT',
    (v) => String(v), '#9fd8f7');
  drawTape(ctx, W - 118, tapeY, 92, tapeH, state.plane.y * 3.28, 200, 'ALTITUDE FT',
    (v) => String(v), '#a9e8b8');
  if (state.cam !== 'cockpit') drawBars(ctx, H, state);
  drawMinimap(ctx, W, H, state);
  drawTargetArrow(ctx, W, H, state);
  // Controls strip.
  const label = state.mission.drop
    ? 'W/S pitch · A/D bank · SHIFT/CTRL throttle · SPACE drop crate · C camera · G gear · M mission · P pause'
    : 'W/S pitch · A/D bank · SHIFT/CTRL throttle · SPACE brake · C camera · G gear · M mission · P pause';
  ctx.font = '700 15px system-ui, sans-serif';
  const tw = ctx.measureText(label).width + 44;
  panel(ctx, W / 2 - tw / 2, H - 44, tw, 32, 16);
  text(ctx, label, W / 2, H - 23, 15, '#e8f2fc', 700, 'center');
  if (state.banner && state.bannerT > 0) {
    const a = clamp(state.bannerT, 0, 1);
    ctx.globalAlpha = a;
    text(ctx, state.banner, W / 2, H * 0.24, 44, '#ffd98a', 900, 'center');
    ctx.globalAlpha = 1;
  }
  if (state.toast && state.toastT > 0) {
    ctx.globalAlpha = clamp(state.toastT, 0, 1);
    text(ctx, state.toast, W / 2, H * 0.8, 22, '#ffffff', 800, 'center');
    ctx.globalAlpha = 1;
  }
}

export function drawMenu(ctx, W, H, state) {
  ctx.fillStyle = 'rgba(8,14,28,0.55)';
  ctx.fillRect(0, 0, W, H);
  const w = Math.min(680, W * 0.86), h = Math.min(560, H * 0.88);
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 24);
  text(ctx, 'SOLSTICE SKIES', W / 2, y + 74, 52, '#ffd98a', 900, 'center');
  text(ctx, 'Six missions over a living archipelago', W / 2, y + 108, 19, '#cfe2f2', 600, 'center');
  state.missions.forEach((m, i) => {
    const ry = y + 150 + i * 46;
    const selected = i === state.missionIndex;
    if (selected) {
      ctx.fillStyle = 'rgba(255,176,32,0.2)';
      ctx.beginPath(); ctx.roundRect(x + 36, ry - 28, w - 72, 40, 10); ctx.fill();
    }
    text(ctx, m.name, x + 56, ry, 20, selected ? '#ffb020' : '#e8f2fc', 800);
    text(ctx, state.best[i] ? `BEST ${state.best[i].toLocaleString('en-US')}` : '', x + w - 56, ry, 15, '#8fd8f2', 700, 'right');
  });
  text(ctx, '↑ ↓ choose · ENTER fly · C camera · mouse steers', W / 2, y + h - 34, 16, '#a8d8f0', 700, 'center');
}

export function drawEndCard(ctx, W, H, state) {
  ctx.fillStyle = 'rgba(8,14,28,0.5)';
  ctx.fillRect(0, 0, W, H);
  const w = 520, h = 330, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 24);
  const won = state.phase === 'won';
  text(ctx, won ? 'MISSION COMPLETE!' : 'FLIGHT OVER', W / 2, y + 78, 40, won ? '#ffd98a' : '#ff8a7a', 900, 'center');
  text(ctx, state.endReason || '', W / 2, y + 118, 18, '#cfe2f2', 600, 'center');
  text(ctx, `SCORE ${state.score.toLocaleString('en-US')}`, W / 2, y + 178, 34, '#ffffff', 900, 'center');
  text(ctx, `Rings ${state.objective}/${state.mission.points.length} · Hull ${Math.round((1 - state.plane.damage) * 100)}% · Fuel ${Math.round(state.plane.fuel * 100)}%`,
    W / 2, y + 216, 17, '#a8d8f0', 700, 'center');
  text(ctx, 'ENTER fly again · M next mission · ESC menu', W / 2, y + h - 40, 16, '#e8f2fc', 700, 'center');
}
