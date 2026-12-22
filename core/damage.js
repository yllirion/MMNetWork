import { discardAttached } from './skills.js';
import { DAMAGE_DIE, MISSILE_DIE } from './data/dice.js';
import { TERRAIN } from './data/terrain.js';
import { CLASSES } from './data/classes.js';
import { distance, key, neighbors } from './hex.js';
import { mineAt, mineTargetId, removeMine } from './mines.js';
import { effectiveEvade, missileDamageAfterDefense } from './missileDefense.js';
import { amsRoll, amsSources } from './ams.js';
import { weatherOf } from './weather.js';
import { checkLine, projection } from './los.js';
import { igniteForest } from './forest.js';
import { pilotFate } from './pilots.js';
import { RULES } from './rules.js';
import { addBlind, getCell, mechAt, rankOf, systemsOn } from './state.js';

export function armorRoll(rng, mech, rear) {
  const faces = CLASSES[mech.cls].armor;
  const dice = rear ? 2 : mech.armorClass;
  const rolls = [], idx = [];
  for (let i = 0; i < dice; i++) {
    const k = rng.int(6), f = faces[k];
    idx.push(k);
    rolls.push(f.mark && mech.crits.armor >= f.mark ? 0 : f.v);
  }
  return { rolls, faces: idx, sum: rolls.reduce((a, b) => a + b, 0) };
}

export function armorBeforeRoll(damage, whiteArmor, blueArmor = 0) {
  const white = Math.min(damage, whiteArmor);
  const blue = Math.min(damage - white, blueArmor);
  return { white, blue, remaining: damage - white - blue };
}

// Armor step. Returns how many damage dice must be rolled, then opens the defender's decision window
// (eject BEFORE the damage dice) unless allowDecision is false.
export function resolveHit(s, rng, events, { sourceId, target, damage, unblockable = 0, rear, bonusArmor = 0, allowDecision = true }) {
  const { white, blue, remaining } = armorBeforeRoll(damage, bonusArmor, target.cataphractArmor);
  let absorbed = white + blue, rolls = [], faces = [];
  if (remaining > 0) { const r = armorRoll(rng, target, rear); rolls = r.rolls; faces = r.faces; absorbed += Math.min(remaining, r.sum); }
  const through = Math.max(0, damage - absorbed) + unblockable;
  events.push({ type: 'armor', targetId: target.id, damage, unblockable, rear: !!rear, faces, rolls, bonusArmor, blueAbsorbed: blue, absorbed, through });
  beginDamage(s, rng, events, target, through, sourceId, allowDecision);
}

export function beginDamage(s, rng, events, target, n, sourceId, allowDecision = true) {
  if (n <= 0 || target.status !== 'active') return;
  if (allowDecision) {
    s.pending = { type: 'DEFENDER_DECISION', player: target.owner, targetId: target.id, dice: n, sourceId, options: ['take', 'eject'] };
    events.push({ type: 'decision_required', player: target.owner, kind: 'eject_or_take', dice: n });
  } else rollDamageDice(s, rng, events, target, n);
}

// Rolls damage dice. If the attacker has an unused TC, it may reroll one die ("crit table") before the result is applied.
export function rollDamageDice(s, rng, events, m, n, sourceId = null) {
  const faces = Array.from({ length: n }, () => rng.int(6));
  const act = s.activation, src = sourceId && s.mechs[sourceId];
  if (src && act && act.mechId === src.id && src.status === 'active' && src.equipment.tc && systemsOn(src) && !act.tcUsed) {
    s.pending = { type: 'TC_REROLL', player: src.owner, targetId: m.id, faces, sourceId, options: ['keep', ...faces.map((_, i) => `reroll:${i}`)] };
    events.push({ type: 'decision_required', player: src.owner, kind: 'tc_reroll', faces: faces.map((f) => DAMAGE_DIE[f]) });
    return;
  }
  applyDamageFaces(s, rng, events, m, faces);
}

function casualtyEvent(s, mech, status) {
  const event = { type: status, mechId: mech.id };
  if (mech.status === 'active') {
    event.vp = { player: s.players.find(player => player !== mech.owner), points: rankOf(mech) };
    if (s.mark?.targetId === mech.id) {
      mech.markVp = 1;
      event.vp.points += mech.markVp;
      event.vp.mark = true;
      s.skills.discard.push(s.mark.card);
      delete s.mark;
    }
  }
  for (const slot of ['arcCard', 'legCard', 'cockpitCard']) discardAttached(s, mech, slot);
  mech.status = status;
  return event;
}

// Plain damage is applied first (a mech whose HP runs out blows up); then EVERY critical hit is recorded, even after the mech
// is disabled or destroyed (3 crits of a system = disabled; counters cap at 3) — repairs will need the full damage picture.
export function applyDamageFaces(s, rng, events, m, faces) {
  const order = [...faces].sort((a, b) => (DAMAGE_DIE[b] === 'hit') - (DAMAGE_DIE[a] === 'hit'));   // hits first, stable for the rest
  const counts = {};
  for (const f of order) {
    const face = DAMAGE_DIE[f];
    counts[face] = (counts[face] ?? 0) + 1;
  }
  if (order.length) events.push({ type: 'damage_roll', mechId: m.id, counts });
  for (const f of order) {
    const face = DAMAGE_DIE[f];
    if (face === 'hit') {
      if (m.status !== 'destroyed') m.damage++; // still report overkill dice for the shot result and XP
    } else {
      const sys = face.slice(5); // control | armor | cooling
      if (m.crits[sys] < 3) { m.crits[sys]++; }   // cooling crit: no overheat token; the counter itself counts in heat checks (see heat.js / engine.js)
      if (RULES.critAddsDamage && m.status === 'active') m.damage++;
      if (m.crits[sys] >= 3 && m.status === 'active') { events.push(casualtyEvent(s, m, 'disabled')); pilotFate(s, rng, events, m, 'reserve'); }
    }
    events.push({ type: 'damage_die', mechId: m.id, face, idx: f });
    if (m.damage > CLASSES[m.cls].durability && m.status !== 'destroyed') destroyMech(s, rng, events, m, { detonate: true });
  }
  if (m.pilotEjected && m.status === 'active') { events.push({ ...casualtyEvent(s, m, 'disabled'), why: 'ejected' }); pilotFate(s, rng, events, m, 'reserve'); }   // survived the hit without the pilot: out of action
}

function rollDetonation(rng, events, source, targetId) {
  const faces = [];
  let damage = 0;
  for (let i = 0; i < rankOf(source); i++) {
    const face = rng.int(6);
    faces.push(face);
    damage += MISSILE_DIE[face].dmg;
  }
  events.push({ type: 'detonation_hit', sourceId: source.id, targetId, damage, faces });
  return damage;
}

function detonationAfterCover(events, targetId, damage, cover, terrainArmor = 0, mine) {
  const cut = Math.min(damage, cover + terrainArmor);
  if (mine && terrainArmor && cut === damage) {
    const coverAbsorbed = Math.min(cover, damage);
    events.push({ type: 'mine_survived', owner: mine.owner, targetId, bonusArmor: terrainArmor, absorbed: cut - coverAbsorbed, coverAbsorbed });
  } else if (cut) events.push({ type: 'detonation_cover', targetId, cover, terrainArmor, cut });
  return damage - cut;
}

export function destroyMech(s, rng, events, m, { detonate = true } = {}) {
  const event = casualtyEvent(s, m, 'destroyed');
  pilotFate(s, rng, events, m, 'dead');                // the pilot inside dies (a random one from the hand if the mech had none yet)
  const cell = getCell(s.map, m.pos);
  cell.cover = Math.min(4, cell.cover + rankOf(m)); // wreck tile
  events.push(event);
  if (!detonate) return;
  igniteForest(s, rng, events, m.pos, 'explosion');   // a mech blowing up in a forest sets it on fire
  // Detonation: rank-many missile dice (SRM-style) against every neighbour; each neighbour also gets blind tokens equal to the exploded mech's class rank.
  for (const n of neighbors(m.pos)) {
    const targetCell = getCell(s.map, n);
    if (!targetCell) continue;
    const cover = targetCell.cover;
    const terrainArmor = TERRAIN[targetCell.terrain].armor ?? 0;
    const mine = mineAt(s, n);
    if (mine) {
      const id = mineTargetId(mine.id);
      const rolled = rollDetonation(rng, events, m, id);
      if (detonationAfterCover(events, id, rolled, cover, terrainArmor, mine) > 0) removeMine(s, events, mine, 'explosion');
    }
    const t = mechAt(s, n);
    if (!t || t.status !== 'active') continue;
    addBlind(t, rankOf(m), events, 'detonation');
    const dmg = rollDetonation(rng, events, m, t.id);
    const { fireTarget } = checkLine(s, m.pos, t.pos);
    const { evade, virt } = effectiveEvade(t, fireTarget + (weatherOf(s).fire ?? 0), true);
    const ams = amsRoll(rng, amsSources(s, m, t, 'srm'));
    const afterDefense = missileDamageAfterDefense(dmg, t.id, 'srm', evade + virt, 0, ams, events);
    const damage = detonationAfterCover(events, t.id, afterDefense, cover);
    resolveHit(s, rng, events, { sourceId: m.id, target: t, damage, bonusArmor: terrainArmor, rear: projection(t, m.pos) === 'rear', allowDecision: false });
  }
}
export { distance, key };
