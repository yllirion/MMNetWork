import { placementPreview } from './deployment.js';
import { inDeploymentZone } from '../core/deployment.js';
// Canvas drawing: hexes, tokens, markers, previews, the roll / shutdown buttons on the token.
import { WEAPONS } from '../core/data/weapons.js';
import { blindMax } from '../core/attack.js';
import { CLASSES } from '../core/data/classes.js';
import { TERRAIN } from '../core/data/terrain.js';
import { mustShutdown } from '../core/engine.js';
import { distance, key, neighbor, toPixel, DIRS } from '../core/hex.js';
import { planStep } from '../core/movement.js';
import { inFiringArc } from '../core/los.js';
import { evadeOf, mechAt } from '../core/state.js';
import { drawZones, drawGhost, drawPetals, drawBadge, drawBanner } from './moveinput.js';
import { $, S, ctx, cv, img } from './dom.js';
import { TOK } from './labels.js';
import { myInput, pix, st, ui } from './ui.js';
import { jumpBudget } from './actions.js';
import { badge, gaRadiusAt, movePreview } from './legal.js';
import { placeInfo } from './tooltip.js';

export const imgCache = {};
export function cimg(name) {                      // canvas image: loads lazily, redraws when ready
  if (typeof Image === 'undefined') return null;
  let i = imgCache[name];
  if (!i) { i = imgCache[name] = new Image(); i.onload = () => draw(); i.src = img(name); }
  return i.complete && i.naturalWidth ? i : null;
}

// ---- drawing
// hexPath draws corner i at angle 60i−30°; the edge between corners i and i+1 faces the neighbour in this direction
export const hexEdgeDir = (i) => i;
export function hexPath(c, context = ctx, radius = S) {
  context.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    context[i ? 'lineTo' : 'moveTo'](c.x + radius * Math.cos(a), c.y + radius * Math.sin(a));
  }
  context.closePath();
}
// handle of a movable own mine: a small disc at the upper-right of its token (canvas coordinates)
export const mineHandle = (mn) => { const p = pix(mn.pos); return { x: p.x + S * 0.56, y: p.y - S * 0.56, r: S * 0.27 }; };
// Keep terrain below the rotating MARK and all interactive map graphics above it.
const terrainCtx = $('terrainLayer').getContext('2d');
// Inset strokes keep each marked hex distinct, including shared edges.
const conquestBorders = [[1, '#BB0066'], [2, 'red'], [3, 'orange'], [4, '#FF33FF'], [6, 'orange']];
function drawTerrain(map) {
  terrainCtx.clearRect(0, 0, cv.width, cv.height);
  terrainCtx.textAlign = 'center';
  terrainCtx.textBaseline = 'middle';
  for (const c of Object.values(map.cells)) {
    const p = pix(c); hexPath(p, terrainCtx); terrainCtx.fillStyle = '#' + TERRAIN[c.terrain].color; terrainCtx.fill(); terrainCtx.strokeStyle = 'rgba(0,0,0,.25)'; terrainCtx.stroke();
    if (c.inConquestArea) {
      for (const [inset, color] of conquestBorders) {
        hexPath(p, terrainCtx, S - inset);
        terrainCtx.strokeStyle = color;
        terrainCtx.stroke();
      }
    }
    if (c.conquestPoint) {
      const y = p.y - 18;
      terrainCtx.beginPath();
      terrainCtx.arc(p.x, y, 8, 0, Math.PI * 2);
      terrainCtx.fillStyle = '#642047';
      terrainCtx.fill();
      terrainCtx.strokeStyle = '#ffc44e';
      terrainCtx.stroke();
      terrainCtx.fillStyle = '#fff';
      terrainCtx.font = 'bold 9px sans-serif';
      terrainCtx.fillText('CP', p.x, y);
    }
    if (c.cover) { terrainCtx.fillStyle = 'rgba(60,60,60,.8)'; terrainCtx.font = '13px sans-serif'; terrainCtx.fillText('▲' + c.cover, p.x, p.y + 14); }
  }
}

const jumpColor = 'rgba(170,60,255,.95)';
function drawJumpArc(from, to) {
  ctx.save();
  ctx.strokeStyle = jumpColor;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.quadraticCurveTo((from.x + to.x) / 2, (from.y + to.y) / 2 - S * 0.9, to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

export function draw() {
  const s = st(); ctx.clearRect(0, 0, cv.width, cv.height); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const act = s.activation && s.mechs[s.activation.mechId];
  const mp = movePreview(), pv = mp && !mp.bad && mp.type !== 'arm' && mp.g !== null && mp.g !== undefined ? mp : null;   // where the mech would stand / look
  drawTerrain(s.map);
  if (s.deployment) {
    const draft = ui.placement, side = s.deployment.sides?.[s.turn.player];
    if (side) for (const cell of Object.values(s.map.cells)) {
      if (!inDeploymentZone(s.map, cell, side)) continue;
      hexPath(pix(cell));
      ctx.fillStyle = draft?.cells.has(key(cell)) ? 'rgba(40,196,92,.48)' :
        s.turn.player === 1 ? 'rgba(60,140,255,.16)' : 'rgba(226,85,85,.16)';
      ctx.fill();
    }
    for (const mech of Object.values(s.mechs)) drawMech(mech, null);
    const preview = placementPreview(ui.ptr);
    if (draft?.pos) {
      const sameHex = preview && key(preview.h) === key(draft.pos);
      const mech = { ...s.deployment.reserve[draft.id], pos: draft.pos, facing: sameHex ? preview.g ?? draft.facing : draft.facing };
      drawMech(mech, mech);
    }
    if (preview) {
      const center = pix(preview.h);
      if (ui.inputMode !== 'petals') drawZones(ctx, S, center, preview, ui.dead, ui.ptr);
      if (preview.g != null && (!draft.pos || key(preview.h) !== key(draft.pos))) {
        drawGhost(ctx, S, center, preview.g, 0.7, s.turn.player === 1 ? '#4a90e2' : '#e25555');
      }
      if (ui.inputMode !== 'zones') drawPetals(ctx, S, center, preview, ui.inputMode, ui.ptr);
    }
    return;
  }
  if (act) {                      // Outline the firing arc from the active mech or its preview position.
    const rp = pv ? { pos: pv.h, facing: pv.g, arcCard: act.arcCard } : act;
    const maxRange = s.activation.rangeShift === 1 && act.weapons.some(w => WEAPONS[w.type].sub === 'lrm') ? 10 : 9;
    const arcReach = blindMax(act, { maxRange });
    const reach = new Set(Object.values(s.map.cells).filter((c) => distance(rp.pos, c) >= 1 && distance(rp.pos, c) <= arcReach && inFiringArc(rp, c)).map(key));
    for (const k of reach) { hexPath(pix(s.map.cells[k])); ctx.fillStyle = pv ? 'rgba(60,140,255,.12)' : 'rgba(240,180,41,.12)'; ctx.fill(); }
    ctx.strokeStyle = pv ? 'rgba(60,140,255,.95)' : 'rgba(240,160,20,.95)'; ctx.lineWidth = 2.5; ctx.beginPath();
    for (const k of reach) { const c = s.map.cells[k], p = pix(c);
      for (let i = 0; i < 6; i++) { if (reach.has(key(neighbor(c, hexEdgeDir(i))))) continue;
        const a1 = (Math.PI / 180) * (60 * i - 30), a2 = (Math.PI / 180) * (60 * (i + 1) - 30);
        ctx.moveTo(p.x + S * Math.cos(a1), p.y + S * Math.sin(a1)); ctx.lineTo(p.x + S * Math.cos(a2), p.y + S * Math.sin(a2)); } }
    ctx.stroke(); ctx.lineWidth = 1;
  }
  for (const [, h] of ui.legal.moves) { hexPath(pix(h)); ctx.fillStyle = 'rgba(60,200,90,.45)'; ctx.fill(); }
  if (act && ui.legal.moves.size) { ctx.font = 'bold 12px sans-serif'; ctx.fillStyle = '#123'; for (const [, h] of ui.legal.moves) { try { const q = pix(h); ctx.fillText(String(planStep(s, act, h).cost), q.x, q.y + S * 0.55); } catch (_) {} } }
  for (const [, h] of ui.legal.jumps) { hexPath(pix(h)); ctx.fillStyle = 'rgba(60,170,255,.55)'; ctx.fill(); }
  if (act && s.activation.route.length) {            // path walked in this activation + the facing the mech started with
    const r = s.activation.route, a0 = pix(r[0]);
    ctx.save();
    for (let i = 1; i < r.length; i++) {
      const from = pix(r[i - 1]), to = pix(r[i]);
      if (r[i].jump) {
        if (from.x !== to.x || from.y !== to.y) drawJumpArc(from, to);
        hexPath(to);
        ctx.strokeStyle = jumpColor;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.strokeStyle = 'rgba(240,180,41,.9)';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(to.x, to.y, 3.5, 0, 7);
        ctx.fillStyle = 'rgba(240,180,41,.95)';
        ctx.fill();
      }
    }
    ctx.restore();
    const d = toPixel(DIRS[s.activation.startFacing]), L = Math.hypot(d.x, d.y), ux = d.x / L, uy = d.y / L, sz = S * 0.34;
    ctx.beginPath(); ctx.moveTo(a0.x + ux * sz * 1.5, a0.y + uy * sz * 1.5); ctx.lineTo(a0.x - ux * sz * 0.6 - uy * sz, a0.y - uy * sz * 0.6 + ux * sz); ctx.lineTo(a0.x - ux * sz * 0.6 + uy * sz, a0.y - uy * sz * 0.6 - ux * sz); ctx.closePath();
    ctx.fillStyle = '#f0b429'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke();
  }
  for (const [, h] of ui.legal.hexTargets) { const p = pix(h); ctx.beginPath(); ctx.arc(p.x, p.y, S * 0.9, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#ff3b3b'; ctx.stroke(); ctx.lineWidth = 1; }   // buildings: a circle like mechs
  for (const id of ui.legal.rams) { const p = pix(s.mechs[id].pos); ctx.beginPath(); ctx.arc(p.x, p.y, S * 0.9, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#ff8c1a'; ctx.stroke(); ctx.lineWidth = 1; }
  for (const id of ui.legal.targets) { const p = pix(s.mechs[id].pos); ctx.beginPath(); ctx.arc(p.x, p.y, S * 0.9, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#ff3b3b'; ctx.stroke(); ctx.lineWidth = 1; }
  if (mp && !mp.bad && mp.type !== 'arm' && ui.inputMode !== 'petals') drawZones(ctx, S, pix(mp.h), mp, ui.dead, ui.ptr);
  for (const mn of Object.values(s.mines ?? {})) {            // mines: armed (spiky) = placed / moved this round, locked = ready to be moved
    const p = pix(mn.pos), im = cimg(`mine_p${mn.owner}_${mn.activated ? 'inactive' : 'active'}`), r = S * 0.62;
    if (im) ctx.drawImage(im, p.x - r, p.y - r, 2 * r, 2 * r); else { ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fillStyle = '#222'; ctx.fill(); }
    if (mn.anchor) drawToken(TOK.anchor, p.x - r, p.y + r / 2, mn.anchor);
    if (ui.legal.mineSel.has(mn.id)) {
      const sel = mn.id === ui.mineSel, col = sel ? '#7CFC00' : '#f0b429';
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 3, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.stroke(); ctx.lineWidth = 1;
      const hd = mineHandle(mn);                                   // the handle: a click on it picks the mine, the rest of the hex stays a movement target
      ctx.beginPath(); ctx.arc(hd.x, hd.y, hd.r, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#222'; ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = '#222'; ctx.font = `bold ${Math.round(hd.r * 1.5)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(sel ? '✓' : '✥', hd.x, hd.y + 1);
    }
  }
  for (const [, h] of [...ui.legal.mineHexes, ...ui.legal.mineStep]) { const p = pix(h); ctx.beginPath(); ctx.arc(p.x, p.y, S * 0.55, 0, 7); ctx.setLineDash([5, 3]); ctx.lineWidth = 3; ctx.strokeStyle = '#7CFC00'; ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1; }
  // Paint the hovered mech last so its badges and counts stay above adjacent tokens.
  const hoveredMech = ui.ptr && ui.hover && mechAt(s, ui.hover);
  for (const m of Object.values(s.mechs)) {
    if (m !== hoveredMech && (m.status === 'active' || m.status === 'disabled')) drawMech(m, act);
  }
  if (hoveredMech) drawMech(hoveredMech, act);
  drawRollButtons();
  if (mp && !mp.bad && mp.type !== 'arm') {
    if (pv && key(mp.h) !== key(act.pos)) {            // path + ghost on the destination hex
      const from = pix(act.pos), to = pix(mp.h);
      if (mp.type === 'jump') drawJumpArc(from, to);
      else {
        ctx.save(); ctx.setLineDash([6, 4]); ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(30,100,200,.9)';
        ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke(); ctx.restore();
      }
      drawGhost(ctx, S, to, pv.g, 0.7, act.owner === 1 ? '#4a90e2' : '#e25555');
    } else if (pv) drawGhost(ctx, S, pix(act.pos), pv.g, 0.55, act.owner === 1 ? '#4a90e2' : '#e25555');   // turn in place: where it will look
    if (ui.inputMode !== 'zones') drawPetals(ctx, S, pix(mp.h), mp, ui.inputMode, ui.ptr);
  }
  const gr = ui.gaMode ? gaRadiusAt(ui.hover) : ui.gaPrev;
  if (gr && act) for (const c of Object.values(s.map.cells)) if (distance(act.pos, c) <= gr) { hexPath(pix(c)); ctx.fillStyle = 'rgba(255,140,0,.22)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,140,0,.7)'; ctx.stroke(); }   // GA radius preview
  if (ui.turnPrev && s.mechs[ui.turnPrev.id]) { const tm = s.mechs[ui.turnPrev.id]; drawGhost(ctx, S, pix(tm.pos), ui.turnPrev.facing, 0.8, tm.owner === 1 ? '#4a90e2' : '#e25555'); }
  if (!act && !s.pending && s.winner === null) for (const m of Object.values(s.mechs)) if (m.status === 'active' && !m.activated && m.owner === s.turn.player && CLASSES[m.cls].rank === s.turn.rank) {
    const p = pix(m.pos); ctx.beginPath(); ctx.arc(p.x, p.y, S * 0.95, 0, 7); ctx.lineWidth = m.id === ui.chosenMech ? 6 : 3; ctx.strokeStyle = m.id === ui.chosenMech ? '#7CFC00' : '#f0b429'; ctx.stroke(); ctx.lineWidth = 1; }
  const shot = s.activation?.attack ?? (ui.preview ? null : ui.lastShot);
  const trajectory = shot?.trajectory ?? (ui.preview && {
    from: act.pos, to: ui.previewPos, variants: ui.preview[0].variants,
    counted: ui.preview.flatMap(p => p.counted), showFire: ui.preview.some(p => !p.laserReach),
  });
  if (trajectory) {
    const { from, to, variants, showFire } = trajectory;
    const A = pix(from), T = pix(to), counted = new Set(trajectory.counted);
    const col = shot?.trajectory || ui.preview.every(p => p.ok) ? '240,180,41' : '226,85,85';
    { hexPath(T); ctx.fillStyle = `rgba(${col},0.38)`; ctx.fill(); }          // the target hex is lit like the hexes of the line
    for (const v of variants) for (const h of v.slice(1, -1)) { const k = key(h), cell = s.map.cells[k]; if (!cell) continue; hexPath(pix(h)); ctx.fillStyle = `rgba(${col},${counted.has(k) ? 0.38 : 0.12})`; ctx.fill(); if (counted.has(k) && cell.cover) { ctx.fillStyle = '#000'; ctx.font = 'bold 11px sans-serif'; ctx.fillText('укр.' + cell.cover, pix(h).x, pix(h).y - 12); } }
    // terrain on the line that matters for this shot: armor tokens (rock) and +1 virtual evade (fire; lasers lose range instead)
    const best = (f) => variants.reduce((acc, v) => { const hs = v.slice(1, -1).filter((h) => counted.has(key(h)) && f(s.map.cells[key(h)])); return hs.length > acc.length ? hs : acc; }, []);
    const armHs = best((c) => c && TERRAIN[c.terrain].armor), fireHs = showFire ? best((c) => c && TERRAIN[c.terrain].fire) : [];
    const tc0 = s.map.cells[key(to)];
    const mark = (h, name, n, dx) => { const q = pix(h), r = 11; ctx.beginPath(); ctx.arc(q.x + dx, q.y, r + 2, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fill(); const im = cimg(name); if (im) { ctx.save(); ctx.beginPath(); ctx.arc(q.x + dx, q.y, r, 0, 7); ctx.clip(); ctx.drawImage(im, q.x + dx - r, q.y - r, r * 2, r * 2); ctx.restore(); }
      if (n > 1) { ctx.font = 'bold 12px sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(n, q.x + dx + r, q.y + r - 1); ctx.fillStyle = '#fff'; ctx.fillText(n, q.x + dx + r, q.y + r - 1); ctx.lineWidth = 1; } };
    armHs.forEach((h) => mark(h, 'icon_armor', TERRAIN[s.map.cells[key(h)].terrain].armor, fireHs.some((f) => key(f) === key(h)) ? -9 : 0));
    fireHs.forEach((h) => mark(h, TOK.virtual, 1, armHs.some((f) => key(f) === key(h)) ? 9 : 0));
    if (tc0 && TERRAIN[tc0.terrain].fire && showFire) mark(to, TOK.virtual, 1, 0);   // the target stands in fire: +1 virtual evade
    if (tc0 && TERRAIN[tc0.terrain].armor) mark(to, 'icon_armor', TERRAIN[tc0.terrain].armor, 0);   // the target's own hex
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(T.x, T.y); ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 3; ctx.setLineDash([8, 5]); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
    if (shot?.trajectory && s.mechs[shot.targetId]) {
      ctx.save();
      ctx.font = 'bold 19px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('❌', T.x, T.y);
      ctx.restore();
    }
  }
  if (ui.hover) { hexPath(pix(ui.hover)); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1; }
  const hadBadge = !!ui.badgeRect;
  ui.badgeRect = null;
  if (mp && ui.ptr) { const [txt, col] = badge(mp); ui.badgeRect = drawBadge(ctx, cv.width, cv.height, ui.ptr, txt, col); }
  const dl = drawDebuffList();                                    // the unfolded debuff list: on top of every token
  if (dl && !ui.badgeRect) ui.badgeRect = dl;                     // the hex hint keeps clear of it too
  if (ui.badgeRect || hadBadge) placeInfo();                      // the step / jump badge appeared or moved: move the hint out of its way
  if (ui.rmb) drawBanner(ctx, cv.width, jumpBudget() ? 'РЕЖИМ ПРЫЖКА · отпусти ПКМ над гексом (вне поля — отмена)' : 'не хватает двигателей или кубов ⇧', jumpBudget() ? 'rgba(150,60,230,.92)' : 'rgba(220,40,40,.9)');
  else if (ui.jumpMode) drawBanner(ctx, cv.width, 'РЕЖИМ ПРЫЖКА (клик по своему центру или кнопка — выключить)', 'rgba(150,60,230,.85)');
}
export function drawCrit(sys, lvl, x, y) {              // images crit_<system>_<1..3> if present; otherwise the damage-die icon with level dots
  const named = `crit_${sys}_${lvl}`, i = (!globalThis.__IMG || named in globalThis.__IMG) ? cimg(named) : null, r = 9;
  if (i) { ctx.drawImage(i, x - r, y - r, r * 2, r * 2); return; }
  const f = cimg('dmg_crit_' + sys);
  ctx.fillStyle = '#111'; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  if (f) ctx.drawImage(f, x - r + 1, y - r + 1, r * 2 - 2, r * 2 - 2);
  ctx.strokeStyle = lvl >= 3 ? '#ff2d2d' : '#f0b429'; ctx.lineWidth = 1.5; ctx.strokeRect(x - r, y - r, r * 2, r * 2); ctx.lineWidth = 1;
  for (let k = 0; k < lvl; k++) { ctx.fillStyle = '#ff2d2d'; ctx.fillRect(x - 6 + k * 5, y + r - 3, 4, 3); }
}
export function drawToken(name, x, y, n) {            // token icon with a count (the count is hidden for a single token)
  const i = cimg(name), r = 6.5;
  if (i) ctx.drawImage(i, x - r, y - r, r * 2, r * 2);
  else { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = '#ccc'; ctx.fill(); }
  if (n > 1) { ctx.font = 'bold 11px sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(n, x + r, y + r - 1); ctx.fillStyle = '#fff'; ctx.fillText(n, x + r, y + r - 1); ctx.lineWidth = 1; }
}
export // pilot-roll buttons drawn on the token of the activated mech: green = roll the pilot dice, red = emergency shutdown
function rollButtons() {
  const s = st(), a = s.activation; if (!a || a.phase !== 'ROLL' || s.pending || s.winner !== null || !myInput()) return [];
  const m = s.mechs[a.mechId], p = pix(m.pos), r = Math.max(13, S * 0.42), y = Math.max(r + 2, p.y - S * 0.15), dx = S * 1.22;
  return mustShutdown(m) ? [{ id: 'shutdown', x: p.x, y, r, title: 'Экстренное отключение (бросок невозможен: перегрев или нет кубов после сброса)' }]
    : [{ id: 'roll', x: p.x - dx, y, r, title: 'Бросок пилотирования' }, { id: 'shutdown', x: p.x + dx, y, r, title: 'Экстренное отключение (вместо броска)' }];
}
export const btnAt = (pt) => pt && rollButtons().find((b) => Math.hypot(pt.x - b.x, pt.y - b.y) <= b.r + 2);
export function drawRollButtons() {
  for (const b of rollButtons()) {
    const hot = ui.hoverBtn === b.id, roll = b.id === 'roll';
    ctx.save(); ctx.shadowColor = '#0009'; ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r + (hot ? 2 : 0), 0, 7); ctx.fillStyle = roll ? (hot ? '#43c966' : '#2fa84f') : (hot ? '#ee5555' : '#d63838'); ctx.fill(); ctx.restore();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.lineWidth = 1;
    ctx.strokeStyle = ctx.fillStyle = '#fff'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    if (roll) { const q = b.r * 0.55; ctx.beginPath(); ctx.roundRect(b.x - q, b.y - q, q * 2, q * 2, 4); ctx.stroke();
      for (const [ox, oy] of [[-0.45, -0.45], [0, 0], [0.45, 0.45]]) { ctx.beginPath(); ctx.arc(b.x + ox * q, b.y + oy * q, 2, 0, 7); ctx.fill(); } }
    else { const q = b.r * 0.5; ctx.beginPath(); ctx.arc(b.x, b.y + 1, q, -Math.PI * 0.32, Math.PI * 1.32, false); ctx.stroke(); ctx.beginPath(); ctx.moveTo(b.x, b.y - q - 2); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    ctx.lineCap = 'butt'; ctx.lineWidth = 1;
  }
}
// ---- temporary debuffs: one slot on the token, the full list on hover
const DEBUFFS = [
  { key: 'anchor' }, { key: 'blind' },
  { key: 'arcCard', label: 'ARM' }, { key: 'legCard', label: 'LEG' }, { key: 'cockpitCard', label: 'CPT' },
];
export const debuffsOf = (m) => DEBUFFS.filter((d) => m[d.key] > 0);
export const debuffSlot = (m) => { const p = pix(m.pos); return { x: p.x - 20, y: p.y + 10 }; };
// the mech whose debuff slot (a slightly larger area than the icon, the "!" included) is under the cursor, if it has more than one debuff
function debuffHover() {
  if (!ui.ptr) return null;
  for (const m of Object.values(st().mechs)) {
    if (m.status !== 'active' && m.status !== 'disabled') continue;
    const sl = debuffSlot(m);
    if (ui.ptr.x >= sl.x - 20 && ui.ptr.x <= sl.x + 11 && Math.abs(ui.ptr.y - sl.y) <= 11 && debuffsOf(m).length > 1) return m;
  }
  return null;
}
function drawDebuffList() {
  const m = debuffHover(); if (!m) return;
  const deb = debuffsOf(m), sl = debuffSlot(m), rowH = 20, w = 46, h = deb.length * rowH + 8;   // one row per active effect
  let x = sl.x - 22 - w, y = sl.y - h / 2;
  if (x < 2) x = sl.x + 14; y = Math.max(2, Math.min(cv.height - h - 2, y));
  ctx.save(); ctx.shadowColor = '#0008'; ctx.shadowBlur = 8; ctx.fillStyle = 'rgba(16,18,22,.93)';
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 6) : ctx.rect(x, y, w, h); ctx.fill(); ctx.restore();
  ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  deb.forEach((d, i) => {
    const cy = y + 4 + rowH * i + rowH / 2;
    ctx.fillStyle = '#e8ecf2';
    if (d.label) { ctx.fillText(d.label, x + 6, cy + 1); return; }
    const ic = cimg(TOK[d.key]);
    if (ic) ctx.drawImage(ic, x + 6, cy - 7, 14, 14);
    ctx.fillText(String(m[d.key]), x + 26, cy + 1);
  });
  return { x, y, w, h };
}
export function drawMech(m, act) {
  const p = pix(m.pos), d = toPixel(DIRS[m.facing]), L = Math.hypot(d.x, d.y), dead = m.status === 'disabled';
  ctx.globalAlpha = m.activated ? 0.5 : 1;   // only the body of a mech that has finished is dimmed
  ctx.beginPath(); ctx.arc(p.x, p.y, S * 0.62, 0, 7); ctx.fillStyle = dead ? '#777' : m.owner === 1 ? '#4a90e2' : '#e25555'; ctx.fill();
  ctx.strokeStyle = act && act.id === m.id ? '#f0b429' : '#111'; ctx.lineWidth = act && act.id === m.id ? 3 : 1.5; ctx.stroke(); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + (d.x / L) * S * 0.95, p.y + (d.y / L) * S * 0.95); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); ctx.lineWidth = 1;
  ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.fillText(dead ? '✖' : m.cls[0].toUpperCase(), p.x - 2, p.y + 1);
  ctx.globalAlpha = 1;
  const dur = CLASSES[m.cls].durability;
  for (let i = 0; i < dur; i++) { ctx.fillStyle = i < m.damage ? '#ff2d2d' : '#222'; ctx.fillRect(p.x - dur * 3 + i * 6, p.y + S * 0.72, 5, 5); }
  const ev = evadeOf(m);                                   // two aligned columns: left overheat/anchor, right evade/virtual evade
  if (m.overheat) drawToken(TOK.overheat, p.x - 20, p.y - 10, m.overheat);
  if (m.coolingTokens) drawToken(TOK.cooling, p.x - (m.overheat ? 35 : 20), p.y - 10, m.coolingTokens);
  const deb = debuffsOf(m);
  if (deb.length) {
    const sl = debuffSlot(m), first = deb[0];
    if (first.label) {
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = '#181b21';
      ctx.fillRect(sl.x - 12, sl.y - 7, 24, 14);
      ctx.fillStyle = '#fff';
      ctx.fillText(first.label, sl.x, sl.y);
    } else drawToken(TOK[first.key], sl.x, sl.y, m[first.key]);
    if (deb.length > 1) {
      const x = sl.x - (first.label ? 16 : 12);
      ctx.font = 'bold 14px sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText('!', x, sl.y);
      ctx.fillStyle = '#fff'; ctx.fillText('!', x, sl.y); ctx.lineWidth = 1;
    }
  }
  if (ev.evade) drawToken(TOK.evade, p.x + 20, p.y - 10, ev.evade);
  if (ev.virtual) drawToken(TOK.virtual, p.x + 20, p.y + 10, ev.virtual);
  const sys = ['control', 'armor', 'cooling'].filter((k) => m.crits[k] > 0);       // critical damage badges above the mech, 3 levels per system
  sys.forEach((k, i) => drawCrit(k, m.crits[k], p.x + (i - (sys.length - 1) / 2) * 19, p.y - S * 0.98));
  ctx.globalAlpha = 1;
}
