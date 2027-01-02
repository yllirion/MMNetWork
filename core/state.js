import { RULES } from './rules.js';
import { CLASSES } from './data/classes.js';
import { TERRAIN } from './data/terrain.js';
import { distance, key, neighbors, offsetToAxial } from './hex.js';

export const rankOf = (m) => CLASSES[m.cls].rank;
export function victoryPoints(s, player) {
  let points = s.conquestVp?.[player] ?? 0;
  for (const mech of Object.values(s.mechs)) {
    if (mech.owner !== player && (mech.status === 'disabled' || mech.status === 'destroyed')) points += rankOf(mech) + (mech.markVp ?? 0);
  }
  return points;
}
// All marked hexes connected by shared edges belong to one conquest zone.
function zoneContested(map, start, enemies) {
  const occupied = new Set(enemies.map(enemy => getCell(map, enemy.pos)));
  const zone = new Set([start]);
  for (const cell of zone) {
    if (occupied.has(cell)) return true;
    for (const h of neighbors(cell)) {
      const next = getCell(map, h);
      if (next?.inConquestArea) zone.add(next);
    }
  }
  return false;
}

export function claimConquest(s, mech) {
  const cell = getCell(s.map, mech.pos);
  if (!cell.conquestPoint && !cell.inConquestArea) return;
  const enemies = Object.values(s.mechs).filter(other => other.owner !== mech.owner && systemsOn(other));
  const conquest = cell.conquestPoint ? 'point' : 'zone';
  if (enemies.some(other => distance(mech.pos, other.pos) === 1)) {
    return { conquestBlocked: { conquest, reason: 'adjacent' } };
  }
  if (conquest === 'zone' && zoneContested(s.map, cell, enemies)) {
    return { conquestBlocked: { conquest, reason: 'contested' } };
  }

  if (conquest === 'point') delete cell.conquestPoint;
  s.conquestVp ??= {};
  s.conquestVp[mech.owner] = (s.conquestVp[mech.owner] ?? 0) + 1;
  return { vp: { player: mech.owner, points: 1, conquest } };
}
export function addBlind(mech, amount, events, why) {
  const before = mech.blind ?? 0;
  mech.blind = Math.min(RULES.maxBlind, before + amount);
  const added = mech.blind - before;
  if (added > 0) events.push({ type: 'blind', mechId: mech.id, n: mech.blind, added, why });
}
export const getCell = (map, h) => map.cells[key(h)];
export const mechAt = (s, pos, exceptId) =>
  Object.values(s.mechs).find((m) => m.id !== exceptId && (m.status === 'active' || m.status === 'disabled') && key(m.pos) === key(pos));
export const heatCapacity = (m) => m.heatCapacity ?? CLASSES[m.cls].heatCapacity + (m.equipment.heatBonus ?? 0); // a build may set its own capacity
// A mech in emergency shutdown (from its EMERGENCY_SHUTDOWN until its next activation) has every piece of equipment off
// (ECM, AMS, TC, CC, OS…) and a light mech loses its class virtual evade.
export const systemsOn = (m) => m.status === 'active' && !m.shutdown;
export function evadeOf(m) {
  if (m.isObject) return { evade: 0, virtual: 0 };
  const passive = systemsOn(m) ? (CLASSES[m.cls].abilities.innateVirtualEvade ?? 0) + (m.equipment.ecm ? 1 : 0) : 0;
  return { evade: m.evade, virtual: m.virtualEvade + (m.weatherVirtual ?? 0) + passive };
}

// terrain: [{ col, row, type, cover?, inConquestArea?, conquestPoint? }] in offset coordinates (odd-r), 17x17 by default
export function createMap({ width = 17, height = 17, terrain = [] } = {}) {
  const cells = {};
  for (let row = 0; row < height; row++)
    for (let col = 0; col < (row & 1 ? width - 1 : width); col++) { // odd rows have one hex less: a tidy rectangle
      const h = offsetToAxial(col, row);
      cells[key(h)] = { ...h, col, row, terrain: 'plain', cover: 0, hp: 0, edge: 0 };
    }
  for (const t of terrain) {
    const c = cells[key(offsetToAxial(t.col, t.row))];
    if (!c) throw new Error(`terrain outside map: ${t.col},${t.row}`);
    if (t.inConquestArea) c.inConquestArea = true;
    if (t.conquestPoint) c.conquestPoint = true;
    c.terrain = t.type; c.cover = t.cover ?? 0; c.hp = TERRAIN[t.type].hp ?? 0;
  }
  // distance to the nearest off-board hex (1 = border hex)
  let frontier = Object.values(cells).filter((c) => neighbors(c).some((n) => !cells[key(n)]));
  frontier.forEach((c) => (c.edge = 1));
  while (frontier.length) {
    const next = [];
    for (const c of frontier)
      for (const n of neighbors(c)) {
        const nc = cells[key(n)];
        if (nc && !nc.edge) { nc.edge = c.edge + 1; next.push(nc); }
      }
    frontier = next;
  }
  return { width, height, cells };
}

export function makeMech(spec) {
  if (!CLASSES[spec.cls]) throw new Error(`unknown class ${spec.cls}`);
  return {
    id: spec.id, owner: spec.owner, name: spec.name ?? spec.id, cls: spec.cls,
    pos: { ...spec.pos }, facing: spec.facing ?? 0,
    speed: spec.speed ?? '1',                       // '2+','1+','X','2','1','0'
    armorClass: spec.armorClass ?? CLASSES[spec.cls].rank,
    weapons: (spec.weapons ?? []).map((type, i) => ({ id: `w${i}`, type })),
    equipment: { jumpjets: 0, jjNames: [], ecm: false, masc: false, cc: false, tc: false, os: false, ga: false, ams: 0, ...(spec.equipment ?? {}) },
    ...(spec.heatCapacity != null ? { heatCapacity: spec.heatCapacity } : {}),
    coolers: spec.coolers ?? 'standard',            // 'standard' | 'compact' | 'double'
    damage: 0, crits: { control: 0, armor: 0, cooling: 0 },
    overheat: 0, coolingTokens: 0, evade: 0, virtualEvade: 0, anchor: 0, blind: Math.min(RULES.maxBlind, spec.blind ?? 0),
    activated: false, status: 'active',             // active | disabled | destroyed
    shutdown: false,
  };
}

// Targets: a mech id, or "bld:q,r" for a building hex (a light pseudo-target built on the fly, never stored in s.mechs).
export const buildingId = (h) => `bld:${h.q},${h.r}`;
// pseudo-target id of a hex that can be shot at: a building, or a forest
export function hexTargetId(s, h) {
  const type = getCell(s.map, h)?.terrain;
  return type === 'forest' || type === 'factory' ? `${type}:${h.q},${h.r}` : buildingId(h);
}
export function targetOf(s, id) {
  if (s.mechs[id]) return s.mechs[id];
  if (String(id).startsWith('mine:')) {                      // a mine: light pseudo-target, any damage destroys it
    const mine = s.mines?.[id.slice(5)]; if (!mine) return null;
    return { id, name: 'Мина', isMine: true, isObject: true, mineId: mine.id, pos: mine.pos, owner: mine.owner, status: 'active', cls: 'light', facing: 0, evade: 0, virtualEvade: 0, overheat: 0, anchor: mine.anchor ?? 0,
      crits: { control: 0, armor: 0, cooling: 0 }, equipment: {}, weapons: [], armorClass: 0 };
  }
  if (String(id).startsWith('forest:')) {                    // a forest hex: only weapons that can set it on fire may shoot at it
    const [q, r] = id.slice(7).split(',').map(Number), cell = getCell(s.map, { q, r });
    if (!cell || cell.terrain !== 'forest') return null;
    return { id, name: 'Лес', isForest: true, isObject: true, pos: { q, r }, owner: 0, status: 'active', cls: 'assault', facing: 0, evade: 0, virtualEvade: 0, overheat: 0, anchor: 0,
      crits: { control: 0, armor: 0, cooling: 0 }, equipment: {}, weapons: [], armorClass: 0 };
  }
  const [prefix, coords] = String(id).split(':');
  if (!coords || (prefix !== 'bld' && prefix !== 'factory')) return null;
  const [q, r] = coords.split(',').map(Number), cell = getCell(s.map, { q, r });
  if (cell?.terrain !== (prefix === 'factory' ? 'factory' : 'building')) return null;
  return { id, name: prefix === 'factory' ? 'Завод' : 'Здание', isBuilding: true, isObject: true, pos: { q, r }, owner: 0, status: 'active', cls: 'assault', facing: 0, evade: 0, virtualEvade: 0, overheat: 0, anchor: 0,
    crits: { control: 0, armor: 0, cooling: 0 }, equipment: {}, weapons: [], armorClass: 0 };
}
