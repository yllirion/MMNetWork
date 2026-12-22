import { BALLISTIC_DIE, ENERGY_DIE, MISSILE_FACES, sureStrikeFace, weaponFace } from './data/dice.js';
import { TERRAIN } from './data/terrain.js';
import { WEAPONS } from './data/weapons.js';
import { armorBeforeRoll, resolveHit } from './damage.js';
import { addOverheat } from './heat.js';
import { discardAttached, shotSkills, skillCard } from './skills.js';
import { weatherOf } from './weather.js';
import { removeMine } from './mines.js';
import { forestOnLine, igniteForest, igniterDice } from './forest.js';
import { effectiveEvade, missileDamageAfterDefense } from './missileDefense.js';
import { amsRoll, amsSources } from './ams.js';
import { fail } from './errors.js';
import { distance, inArc, lineVariants, same, shotPaths } from './hex.js';
import { checkLine, inFiringArc, nearerEnemyInArc, projection } from './los.js';
import { RuleError } from './errors.js';
import { RULES } from './rules.js';
import { getCell, mechAt, rankOf, systemsOn, targetOf } from './state.js';

// Jump jets used in this activation = radius around the attacker inside which cover is ignored (target and its neighbours never).
export const jjRadiusOf = (s, atk) => (s.activation && s.activation.mechId === atk.id ? s.activation.jumpsUsed : 0);
export const bandOf = (d) => (d <= RULES.bands.short[1] ? 'short' : d <= RULES.bands.medium[1] ? 'medium' : 'long');
export function rangedWeapon(w, shift = 0) {
  if (!w.sub || !shift) return w;
  return { ...w, shift, minRange: Math.max(1, w.minRange + shift), maxRange: w.maxRange + shift };
}
const weaponBand = (w, dist) => bandOf(dist - (w.shift ?? 0));
const isLaser = (w) => w.dice.energy && !w.dice.ballistic && !w.adjacentOnly;

// blind tokens shorten the maximum range of the mech's weapons (adjacent-only weapons keep their reach of 1)
export const blindMax = (atk, w) => (w.maxRange > 1 && atk.blind > 0 ? Math.max(1, w.maxRange - RULES.blindRangePenalty * atk.blind) : w.maxRange);
// Everything that can forbid the shot. Throws RuleError; returns data used by the resolver.
export function validateAttack(s, atk, tgt, weapon, variants = volleyPath(s, atk, tgt, [weapon])) {
  const w = rangedWeapon(weapon, s.activation?.mechId === atk.id ? s.activation.rangeShift : 0);
  if (tgt.isForest) {
    if (!w.dice.energy && w.effect !== 'overheat') fail('only a weapon that can set the forest on fire (energy dice, flamer) may shoot at a forest hex');
    if (mechAt(s, tgt.pos)) fail('there is a mech in that forest: shoot at the mech');
  } else if (tgt.owner === atk.owner) fail('cannot target an ally');
  if (tgt.status !== 'active') fail('target is not active');
  if (!inFiringArc(atk, tgt.pos)) fail('target is outside the front arc');
  const los = attackLine(s, atk, tgt, w, variants);
  return validateLine(s, atk, tgt, w, los);
}

function validateLine(s, atk, tgt, w, los) {
  if (los.blocked) fail('line of fire is blocked');
  if (isLaser(w) && los.maxCover > rankOf(tgt)) fail('laser cannot fire through cover larger than the target');
  const dist = distance(atk.pos, tgt.pos);
  let maxRange = blindMax(atk, w);
  if (isLaser(w)) {
    maxRange -= los.fireHexes + los.fireTarget; // every fire hex on the line AND the target's own fire hex shorten lasers by 1
    maxRange -= (TERRAIN[getCell(s.map, tgt.pos).terrain].waterLaser ?? 0) * tgt.overheat; // target standing in (deep) water
    maxRange -= laserArmorCut(s, atk, tgt, los);    // forest / rocks / nearer enemy: −1 range per point of armor bonus
  }
  if (w.sub === 'srm' && weaponBand(w, dist) === 'long' && dist <= w.maxRange) fail('На дальней дистанции SRM наносят 0 урона, выстрел невозможен');
  if (dist < w.minRange || dist > maxRange) fail(`out of range: ${dist} (allowed ${w.minRange}-${maxRange})`);
  if (isBallisticRange(w)) {                              // evade / virtual evade / cover can push the target beyond the weapon range
    const eff = stretchOf(tgt, w, dist, los.fireHexes + los.fireTarget, los.maxCover).ballisticRange;
    if (eff > maxRange) fail(`effective range ${eff} exceeds the maximum ${maxRange}`);
  }
  return { dist, los, maxRange, cover: los.maxCover, armorHexes: los.armorHexes };
}

// How far evade / virtual evade / cover push the target away for ballistic-type range, and what they do to missiles.
export function stretchOf(tgt, w, dist, fireHexes, cover, ignored = 0) {
  const { evade, virt } = effectiveEvade(tgt, fireHexes, w.sub === 'srm' && weaponBand(w, dist) === 'short');
  const mg = w.special === 'mg';                                    // MG: virtual evade counts twice for range
  const evTotal = Math.max(0, evade + virt * (mg ? 2 : 1) - ignored); // fire correction: each extra die ignores one evade
  return { evade, virt, virtRange: virt * (mg ? 2 : 1), evTotal, cover, ballisticRange: dist + evTotal + cover };
}
const isBallisticRange = (w) => !!w.dice.ballistic && w.kind !== 'melee';

// Armor bonuses for the target: terrain on its own hex and on the line of fire, plus a nearer enemy in the attacker's arc.
// Terrain armor bonus (forest, rocks…) in the target's hex and on the line of fire. It is given once against the whole volley,
// and every point of it also shortens the maximum range of lasers (small/medium/large). Omni Shield is not terrain: no effect on range.
export function terrainArmorOf(s, tgt, los) {
  return (TERRAIN[getCell(s.map, tgt.pos).terrain].armor ?? 0) + (los.armorHexes ?? []).reduce((a, k) => a + (TERRAIN[k].armor ?? 0), 0);
}
// Armor known while aiming shortens laser reach. Omni Shield is chosen after the volley.
export const laserArmorCut = (s, atk, tgt, los) => armorBonusOf(s, atk, tgt, los).total;
// line of fire of an attack; fog and dust storm: every attack counts as going through one more fire hex
function attackLine(s, atk, tgt, w, variants) {
  const los = checkLine(s, atk.pos, tgt.pos, { indirect: w.sub === 'lrm', rank: rankOf(atk), jjRadius: jjRadiusOf(s, atk), variants });
  const f = weatherOf(s).fire ?? 0;
  return f ? { ...los, fireHexes: los.fireHexes + f, weatherFire: f } : los;
}
// Rank complete paths before rolling. Each component is compared only on a tie
// in all higher priorities. Every weapon is evaluated along the same candidate.
export function volleyPath(s, atk, tgt, weapons) {
  const [first, second] = lineVariants(atk.pos, tgt.pos);
  if (s.lineMode !== 'priority') return [first, second];
  // Equivalent cells tie for every priority, so their first representative suffices.
  // AMS and ignition later see the actual chosen coordinates.
  for (let i = 1; i < first.length - 1; i++) {
    if (same(first[i], second[i])) continue;
    const left = getCell(s.map, first[i]), right = getCell(s.map, second[i]);
    if (left?.terrain !== right?.terrain || left?.cover !== right?.cover) continue;
    const leftMech = mechAt(s, first[i]), rightMech = mechAt(s, second[i]);
    if ((leftMech && rankOf(leftMech)) === (rightMech && rankOf(rightMech))) second[i] = first[i];
  }
  if (first.every((h, i) => same(h, second[i]))) return [first];

  const dist = distance(atk.pos, tgt.pos);
  const shift = s.activation?.mechId === atk.id ? s.activation.rangeShift : 0;
  const volley = weapons.map(w => rangedWeapon(w, shift));
  let best, bestScore;
  for (const path of shotPaths(first, second)) {
    const variants = [path];
    let forbidden = 0, shield = 0, missileCover = 0, minor = 0;
    const groups = new Map();
    for (const w of volley) {
      const los = attackLine(s, atk, tgt, w, variants);
      if (los.obstacle) return variants; // highest priority, first stable match
      try { validateLine(s, atk, tgt, w, los); }
      catch (e) { if (!(e instanceof RuleError)) throw e; forbidden = 1; }
      if (!tgt.isObject || tgt.isMine) shield = Math.max(shield, los.armorHexes.length);
      const fire = los.fireHexes + los.fireTarget;
      const st = stretchOf(tgt, w, dist, fire, los.maxCover);
      if (w.sub) {
        const group = groups.get(w.sub) ?? { potential: 0, evade: st.evTotal };
        group.potential += w.dice.missile * maxMissileFace;
        groups.set(w.sub, group);
        missileCover = Math.max(missileCover, los.maxCover);
      } else if (isBallisticRange(w)) {
        minor = Math.max(minor, st.evTotal + los.maxCover);
      }
    }
    let remaining = 0, missileEvade = 0;
    for (const { potential, evade } of groups.values()) {
      remaining += Math.max(0, potential - evade);
      missileEvade += Math.min(potential, evade);
    }
    const cut = Math.min(missileCover, remaining);
    const score = [forbidden, missileCover >= 2 ? cut : 0, shield,
      minor + missileEvade + (missileCover === 1 ? cut : 0)];
    const diff = bestScore ? score.findIndex((n, i) => n !== bestScore[i]) : -1;
    if (!bestScore || (diff >= 0 && score[diff] > bestScore[diff])) {
      bestScore = score;
      best = variants;
    }
  }
  return best;
}
const maxMissileFace = Math.max(...MISSILE_FACES.map(f => f.dmg));

export function armorBonusOf(s, atk, tgt, los) {
  const parts = atk.cockpitCard ? [{ n: 1, where: 'cockpit' }] : [];
  if (tgt.isObject && !tgt.isMine) return { total: parts.length, parts };
  const own = TERRAIN[getCell(s.map, tgt.pos).terrain];
  if (own.armor) parts.push({ n: own.armor, terrain: getCell(s.map, tgt.pos).terrain, where: 'target' });
  for (const k of new Set(los.armorHexes ?? [])) parts.push({ n: los.armorHexes.filter((x) => x === k).length * TERRAIN[k].armor, terrain: k, where: 'line' });
  if (!tgt.isObject && nearerEnemyInArc(s, atk, tgt)) parts.push({ n: 1, terrain: null, where: 'nearer' });
  return { total: parts.reduce((a, p) => a + p.n, 0), parts };
}

// Known protection applies once to the blockable part of the entire volley.
export function volleyProtection(armor, damage, unblockable, blueArmor = 0) {
  const { white, blue, remaining } = armorBeforeRoll(damage, armor.total, blueArmor);
  return { armor, absorbed: white, blueArmor, blueAbsorbed: blue, expected: remaining + unblockable, unblockable };
}


// Step 1: pay for the weapons and roll their dice. A volley is several weapons against ONE target; every weapon keeps its own
// dice (`shots`). The result sits in activation.attack so the player can use fire correction before damage is resolved.
export function startAttack(rng, act, { s, atk, tgt, shots }) {
  const ams = {};                                                   // AMS answer once per missile type of the volley (not correctable)
  for (const sub of ['lrm', 'srm']) if (shots.some((x) => x.w.sub === sub)) ams[sub] = amsRoll(rng, amsSources(s, atk, tgt, sub, shots[0].info.los.variants));
  act.attack = {
    attackerId: atk.id, targetId: tgt.id, ams,
    armorHexes: s.lineMode === 'priority' ? shots.reduce((best, sh) =>
      sh.info.armorHexes.length > best.length ? sh.info.armorHexes : best, []) : shots[0].info.armorHexes,
    rangeShift: act.rangeShift ?? 0,
    trajectory: {
      from: atk.pos, to: tgt.pos, variants: shots[0].info.los.variants,
      counted: [...new Set(shots.flatMap(shot => [...shot.info.los.counted]))],
      showFire: shots.some(shot => !isLaser(shot.w)),
    },
    shots: shots.map(({ wid, w, info }) => {
      const rolls = {};
      for (const g of ['energy', 'ballistic', 'missile']) if (w.dice[g]) rolls[g] = Array.from({ length: w.dice[g] }, () => weaponFace(g, rng.int(6), act));
      return { wid, rolls, amsDevices: ams[w.sub]?.devices ?? 0, ignored: 0, dist: info.dist, fireHexes: info.los.fireHexes + info.los.fireTarget, cover: info.cover, armorHexes: info.armorHexes };
    }),
  };
}

// CC: the active mech's own CC, or an allied mech's CC (that mech must see the target; the active mech pays 1 heat).
export function ccSources(s, atk, tgt) {
  const out = atk.equipment.cc ? [{ id: atk.id, self: true }] : [];
  for (const m of Object.values(s.mechs)) {
    if (m.id === atk.id || m.owner !== atk.owner || m.status !== 'active' || !m.equipment.cc || !systemsOn(m)) continue;
    if (inArc(m.pos, m.facing, tgt.pos, RULES.arcDegrees, RULES.arcBoundaryInclusive) && !checkLine(s, m.pos, tgt.pos).blocked) {
      out.push({ id: m.id, self: false });
    }
  }
  return out;
}
// A fire correction costs the SAME dice as activating the weapon: one die for a laser/AC/missile, a pair for Gauss
// (ballistic + ballistic) and PPC (laser + ballistic). CC may stand in for ONE of those dice (any die works).
const SPARE_ORDER = ['jumpjet', 'move', 'missile', 'ballistic', 'laser']; // what we sacrifice first when any die will do
export function planCorrection(s, act, atk, tgt, w, prefer = []) {
  if (w.payWith) return null;                                       // melee attacks have no pilot-die activation
  const spare = act.pool.filter((p) => !p.spent);
  const rank = (p) => -prefer.includes(p.id);
  const need = [...w.pips], pick = [];
  for (const c of [...need]) {
    const p = spare.filter((x) => x.color === c && !pick.includes(x)).sort((x, y) => rank(x) - rank(y))[0];
    if (p) { pick.push(p); need.splice(need.indexOf(c), 1); }
  }
  if (!need.length) return { pipIds: pick.map((p) => p.id), cc: null };
  if (need.length === 1 && !act.ccUsed) {
    const src = ccSources(s, atk, tgt)[0];                          // own CC comes first (no heat)
    const extra = spare.filter((x) => !pick.includes(x))
      .sort((x, y) => rank(x) - rank(y) || SPARE_ORDER.indexOf(x.color) - SPARE_ORDER.indexOf(y.color))[0];
    if (src && extra) return { pipIds: [...pick, extra].map((p) => p.id), cc: src.id, extra: extra.id };
  }
  return null;
}
// How many corrections can still be paid for (each one is a full set of dice, see above).
export function correctionsLeft(s, act, atk, tgt, w) {
  const copy = { ...act, pool: act.pool.map((p) => ({ ...p })) };
  let n = 0;
  for (let plan; (plan = planCorrection(s, copy, atk, tgt, w)); n++) {
    plan.pipIds.forEach((id) => { copy.pool.find((p) => p.id === id).spent = true; });
    if (plan.cc) copy.ccUsed = true;
  }
  return n;
}

// Step 2: evaluate the (possibly corrected) dice of every weapon of the volley, apply evade/range effects, then hand the
// summed damage to the armor step (one armor roll for the whole volley).
export function finishAttack(s, rng, events, act) {
  const A = act.attack, atk = s.mechs[A.attackerId], tgt = targetOf(s, A.targetId);
  const availableSkills = shotSkills(act, tgt);
  let totalDmg = 0, totalUnb = 0, turns = 0; const results = [];
  for (const shot of A.shots) {
    const r = resolveShot(s, atk, tgt, shot, act);
    events.push({ type: 'attack', attackerId: atk.id, targetId: tgt.id, weapon: shot.wid, ...(shot === A.shots[0] && { trajectory: A.trajectory }), ...r.ev });
    totalDmg += r.dmg; totalUnb += r.unblockable; results.push(r);
  }
  act.attack = null;
  totalDmg -= missileCuts(A, results, events);
  turns = volleyTurns(tgt, results);
  if (!tgt.isObject) events.push({ type: 'attack_done', attackerId: atk.id, targetId: tgt.id, flank: projection(tgt, atk.pos) === 'rear' && projection(tgt, act.startPos) === 'front' });
  if (turns > 0 && !tgt.isObject) s.turnQueue = { player: atk.owner, targetId: tgt.id, sourceId: atk.id, turns };   // the attacker chooses AFTER the damage is done
  // forest: the armor it gives is counted first (it still protects against the shot that sets it on fire), then it burns
  const protection = volleyProtection(armorBonusOf(s, atk, tgt, A.armorHexes ? A : A.shots[0]), totalDmg, totalUnb, tgt.cataphractArmor);
  const bonusArmor = protection.armor.total;
  events.push({ type: 'volley_protection', targetId: tgt.id, ...protection });
  discardAttached(s, atk, 'arcCard', events);
  discardAttached(s, atk, 'cockpitCard', events);
  const fires = igniterDice(A.shots);
  if (fires) forestOnLine(s, A.trajectory?.variants ?? lineVariants(atk.pos, tgt.pos), tgt.pos).slice(0, fires).forEach((h) => igniteForest(s, rng, events, h, 'energy'));
  if (results.some(r => !r.ev.miss)) {
    for (const [pos, card] of availableSkills) {
      if (!A.selectedSkills?.[pos]) continue;
      delete act.readySkills[pos];
      const hand = s.hands[atk.owner];
      hand.splice(hand.indexOf(card), 1);
      const sc = skillCard(card);
      if (sc.onHit === 'attach' && tgt.status === 'active') {
        tgt[sc.slot] = card;
        events.push({ type: 'skill_attached', mechId: tgt.id, card });
      } else {
        s.skills.discard.push(card);
        if (sc.onHit === 'overheat') {
          events.push({ type: 'overheat_token', mechId: tgt.id, why: sc.id, n: 1 });
          addOverheat(s, rng, events, tgt, 1);
        }
      }
    }
  }
  const flamed = results.reduce((a, r) => a + (r.overheat ?? 0), 0);
  if (flamed && !tgt.isObject && tgt.status === 'active') { events.push({ type: 'overheat_token', mechId: tgt.id, why: 'flamer', n: flamed }); addOverheat(s, rng, events, tgt, flamed); }
  if (A.shots.some((sh) => WEAPONS[atk.weapons.find((x) => x.id === sh.wid).type].effect === 'overheat') && (!tgt.isObject || tgt.isForest)) igniteForest(s, rng, events, tgt.pos, 'flamer');
  if (tgt.isForest) return;                                        // a forest only burns (above); damage goes nowhere
  if (tgt.isObject) totalDmg = Math.max(0, totalDmg - bonusArmor);
  if (tgt.isBuilding) { damageBuilding(s, events, tgt, totalDmg + totalUnb); return; }
  if (tgt.isMine) {
    const mine = s.mines[tgt.mineId];
    if (!mine) return; // the shot may already have burned down its forest
    if (totalDmg + totalUnb > 0) removeMine(s, events, mine, 'shot');
    else if (bonusArmor) events.push({ type: 'mine_survived', owner: mine.owner, targetId: tgt.id, bonusArmor, absorbed: protection.absorbed });
    return;
  }
  if (tgt.status !== 'active') return;
  if (totalDmg > 0 || totalUnb > 0) {
    const rear = projection(tgt, atk.pos) === 'rear';
    if (totalDmg > bonusArmor && tgt.equipment.os && systemsOn(tgt) && !act.osUsed?.includes(tgt.id)) {      // Omni Shield: the defender decides BEFORE the armor roll
      s.pending = { type: 'OS_DECISION', player: tgt.owner, targetId: tgt.id, sourceId: atk.id, options: ['use', 'skip'], hit: { damage: totalDmg, unblockable: totalUnb, rear, bonusArmor, armor: protection.armor } };
      events.push({ type: 'decision_required', player: tgt.owner, kind: 'os' });
      return;
    }
    resolveHit(s, rng, events, { sourceId: atk.id, target: tgt, damage: totalDmg, unblockable: totalUnb, rear, bonusArmor });
  }
}

// Missile damage of a volley is summed per type (LRM / SRM) and then reduced ONCE: first by the target's evade + virtual evade tokens
// (every fire-correction "ignore evade" of those weapons removes one), then by the AMS dice of that type. Returns the total cut.
// Missile damage of the volley is cut in this order: evade (per missile type), AMS (per missile type), then COVER on the line:
// missile weapons must send 1–4 damage into cover of size 1–4 — the whole missile sum of the volley loses the cover size once
// (the largest cover any missile shot of the volley has on its line; LRM count only their two hexes).
export function missileCuts(A, results, events = null) {
  let cut = 0, missileLeft = 0, cover = 0;
  for (const sub of ['lrm', 'srm']) {
    const rs = results.filter((r) => r.sub === sub); if (!rs.length) continue;
    const damage = rs.reduce((a, r) => a + r.dmg, 0);
    cover = Math.max(cover, ...rs.map((r) => r.cover ?? 0));
    const ignored = rs.reduce((a, r) => a + r.evIgnored, 0);
    const left = missileDamageAfterDefense(damage, A.targetId, sub, rs[0].evFlat, ignored, A.ams?.[sub], events);
    cut += damage - left;
    missileLeft += left;
  }
  if (cover && missileLeft > 0) {
    const c = Math.min(missileLeft, cover); cut += c;
    events?.push({ type: 'cover_cut', cover, cut: c, targetId: A.targetId });
  }
  return cut;
}

// Identify the die that reaches the miss threshold. Gauss needs matching marks at medium range.
function ballisticMissIndex(roll, band, gauss, ignored) {
  if (band === 'short') return -1;
  const threshold = (gauss ? roll.length : 1) + ignored;
  let mid = 0, long = 0;
  return roll.findIndex(i => {
    const face = BALLISTIC_DIE[i];
    if (face.missMid) mid++;
    if (face.missLong) long++;
    const marks = band === 'long' ? mid + long : gauss ? Math.max(mid, long) : mid;
    return marks >= threshold;
  });
}

function resolveShot(s, atk, tgt, A, act) {
  const w = rangedWeapon(WEAPONS[atk.weapons.find((x) => x.id === A.wid).type], act.attack?.rangeShift);
  const st = stretchOf(tgt, w, A.dist, A.fireHexes, A.cover ?? 0, A.ignored);
  const { evade, virt, evTotal } = st;
  const close = weaponBand(w, A.dist) === 'short';

  let dmg = 0, unblockable = 0, heat = 0, missIndex = -1, band = weaponBand(w, A.dist), turns = 0, turnPts = 0;
  const facesUsed = { ...A.rolls };
  const rolls = {};
  if (A.rolls.energy) {
    rolls.energy = A.rolls.energy.map((i) => ENERGY_DIE[i]);
    const sum = rolls.energy.reduce((a, b) => a + b, 0);
    heat += sum;
    if (!w.noDamage) dmg += w.plasma ? sum : rolls.energy.length;     // plasma cutters: damage equals the heat rolled; the flamer's die is heat only
  }
  if (A.rolls.ballistic) {
    band = w.kind === 'melee' ? 'short' : bandOf(A.dist + evTotal + (A.cover ?? 0));
    const ignored = w.kind === 'ballistic' ? weatherOf(s).ballisticMissesIgnored ?? 0 : 0;
    const gauss = w.special === 'gauss';
    let roll = A.rolls.ballistic;
    missIndex = ballisticMissIndex(roll, band, gauss, ignored);
    if (act.sharpshooter && w.kind !== 'melee') {
      const index = missIndex >= 0 ? missIndex : roll.indexOf(0);
      if (index >= 0) {
        roll = [...roll];
        roll[index] = missIndex >= 0 ? 0 : 3; // blank or one damage without a miss mark
        facesUsed.ballistic = roll;
        missIndex = ballisticMissIndex(roll, band, gauss, ignored);
      }
    }
    const faces = roll.map(i => BALLISTIC_DIE[i]);
    rolls.ballistic = faces;
    if (gauss && missIndex < 0 && faces.some(f => f.missMid || f.missLong)) unblockable = 1;
    const cap = [1, 2, 3][Math.min(2, tgt.crits.armor)];     // MG deals at most 1/2/3 per die against intact / 1 / 2 armor crits
    dmg += faces.reduce((a, f) => a + (w.special === 'mg' ? Math.min(f.dmg, cap) : f.dmg), 0);
    if (!w.noHeat) heat += 1;
  }
  if (A.rolls.missile) {
    const srmLive = w.sub === 'srm' && close;
    if (Object.keys(act.attack?.selectedSkills ?? {}).some(pos => skillCard(act.readySkills?.[pos])?.missileVolley)) {
      facesUsed.missile = A.rolls.missile.map(face => sureStrikeFace(face, srmLive));
    }
    const faces = facesUsed.missile.map(i => MISSILE_FACES[i]);
    rolls.missile = faces; // "2 SRM damage" faces count only for SRM at close range
    dmg += faces.reduce((a, f) => a + (f.srm && !srmLive ? 0 : f.dmg), 0);
    heat += faces.length;
    if (w.sub === 'lrm') turnPts = faces.filter((f) => f.dmg === 0 || f.srm).length;   // LRM turn points: every "0" and every "2 SRM" face is 1; the whole volley is summed and divided ONCE (see volleyTurns)
  }
  act.heat.weapons += heat;

  const miss = missIndex >= 0;
  if (miss) { dmg = 0; unblockable = 0; }
  if (w.turnOnHit && !miss) turns = w.turnOnHit;           // AC10 turns the target once, AC20 twice
  const overheat = w.effect === 'overheat' && !miss ? 1 : 0;   // applied by finishAttack (overflow → damage dice)
  if (w.anchorOnHit && !miss) {
    const target = tgt.isMine ? s.mines[tgt.mineId] : tgt;
    target.anchor = (target.anchor ?? 0) + w.anchorOnHit;
  }
  const evFlat = w.dice.missile ? evade + virt : 0;   // evade eats the summed missile damage of the VOLLEY (see missileCuts)
  return { dmg, unblockable, overheat, cover: w.dice.missile ? A.cover ?? 0 : 0, turns, turnPts, amsDevices: A.amsDevices ?? 0, sub: w.sub ?? null, evFlat, evIgnored: A.ignored ?? 0, ev: { turns, dist: A.dist, band, evade, virtualEvade: virt, ignored: A.ignored, faces: facesUsed, rolls, miss, missIndex, damage: dmg, unblockable, heat } };
}

// What the UI shows while a weapon is armed and the cursor is over a target: legality, the line and every modifier.
// Structured so the client can lay it out: range line, target line, armor bonus parts, extra notes.
export function shotPreview(s, atk, tgt, weapon, variants = volleyPath(s, atk, tgt, [weapon])) {
  let info = null, error = null;
  const w = rangedWeapon(weapon, s.activation?.mechId === atk.id ? s.activation.rangeShift : 0);
  try { info = validateAttack(s, atk, tgt, weapon, variants); } catch (e) { if (e instanceof RuleError) error = e.message; else throw e; }
  const los = info?.los ?? attackLine(s, atk, tgt, w, variants);
  const dist = distance(atk.pos, tgt.pos), notes = [], rangeMods = [], reachMods = [];
  const st = stretchOf(tgt, w, dist, los.fireHexes + los.fireTarget, los.maxCover);
  let eff = dist, maxRange = info?.maxRange ?? blindMax(atk, w);
  if (isBallisticRange(w)) {
    eff = st.ballisticRange;
    if (st.evade) rangeMods.push({ n: st.evade, what: 'evade' });
    if (st.virtRange) rangeMods.push({ n: st.virtRange, what: w.special === 'mg' ? 'virtual evade (×2 для MG)' : 'virtual evade' });
    if (st.cover) rangeMods.push({ n: st.cover, what: 'cover' });
  } else {
    if (isLaser(w)) {
      const water = (TERRAIN[getCell(s.map, tgt.pos).terrain].waterLaser ?? 0) * tgt.overheat;
      const terr = tgt.isObject && !tgt.isMine ? 0 : terrainArmorOf(s, tgt, los), near = !tgt.isObject && nearerEnemyInArc(s, atk, tgt) ? 1 : 0;
      const cockpit = atk.cockpitCard ? 1 : 0;
      maxRange = Math.max(0, blindMax(atk, w) - los.fireHexes - los.fireTarget - water - terr - near - cockpit);
      if (cockpit) reachMods.push({ n: 1, what: 'Target Cockpit' });
      if (terr) reachMods.push({ n: terr, what: `бонус брони местности (лес, камни): ${terr}` });
      if (near) reachMods.push({ n: near, what: 'бонус брони: есть враг ближе в секторе' });
      if (los.fireHexes + los.fireTarget) reachMods.push({ n: los.fireHexes + los.fireTarget, what: `огонь на линии и в гексе цели (${los.fireHexes + los.fireTarget} гекс.)` });
      if (water) reachMods.push({ n: water, what: `вода × overheat цели ${tgt.overheat}` });
    }
    if (w.dice.missile) notes.push(w.sub === 'srm' && weaponBand(w, dist) === 'short' ? `SRM вблизи: игнорируют по одному evade и virtual evade; оставшиеся вычитаются из урона залпа (−${st.evade + st.virt})` : `evade и virtual evade цели (${st.evade + st.virt}) вычитаются из суммарного урона ракет этого типа в залпе`);
    if (isLaser(w) && los.maxCover) notes.push(`укрытие ${los.maxCover}: лазер ${los.maxCover > rankOf(tgt) ? 'не проходит (выше цели)' : 'не страдает'}`);
    else if (los.maxCover && w.dice.missile) notes.push(`укрытие ${los.maxCover} на линии: −${los.maxCover} к сумме урона ракет залпа`);
  }
  if (w.kind === 'ballistic' && weatherOf(s).ballisticMissesIgnored) notes.push('Идеальная видимость — орудие игнорирует одну метку промаха');
  if (los.weatherFire) notes.push(`погода (${weatherOf(s).name}): атака идёт через огонь (+${los.weatherFire} гекс огня)`);
  if (tgt.isForest) notes.unshift('по лесу: выстрел только поджигает лес — каждый энергетический куб с 2–3 тепла поджигает гекс леса на линии, от стрелка, этот гекс последним');
  if (w.shift) notes.push(`R RANGE ${w.shift > 0 ? '+1' : '−1'} · ${w.sub.toUpperCase()} от ${w.minRange} гекс.`);
  const plain = notes.filter((n) => !n.startsWith('evade и virtual evade'));       // notes the client prints as text; the rest are shown structurally (JJ line, dice, evade / AMS / fire icons)
  if (jjRadiusOf(s, atk) > 0) notes.push(`JJ: укрытия в радиусе ${jjRadiusOf(s, atk)} от стрелка игнорируются (кроме цели и соседних гексов)`);
  if (w.sub) { const ams = amsSources(s, atk, tgt, w.sub, los.variants), n = ams.reduce((a, x) => a + x.dice, 0); if (n) notes.push(`AMS цели и союзников: ${n} куб. баллистики снимут урон ракет${w.sub === 'lrm' ? `; класс для поворота +${ams.reduce((a, x) => a + x.devices, 0)}` : ''}`); }
  if (atk.blind > 0 && w.maxRange > 1) notes.push(`blind ×${atk.blind}: максимальная дальность ${w.maxRange} → ${blindMax(atk, w)}`);
  if (w.turnOnHit) notes.push(`после урона можно повернуть цель на ${w.turnOnHit} × 60°`);
  if (w.sub === 'lrm') notes.push('навесом: считаются только первый гекс и гекс перед целью');
  if (los.fireHexes && !isLaser(w)) notes.push(`огонь на линии: +${los.fireHexes} virtual evade цели (по 1 за гекс)`);
  if (los.fireTarget && !isLaser(w)) notes.push('цель стоит в огне: +1 virtual evade');
  const amsSrc = w.sub ? amsSources(s, atk, tgt, w.sub, los.variants) : [];
  if (atk.blind > 0 && w.maxRange > 1) plain.push(`blind ×${atk.blind}: максимальная дальность ${w.maxRange} → ${blindMax(atk, w)}`);
  const outOfRange = eff > maxRange || dist < w.minRange;
  const band = outOfRange ? 'out' : weaponBand(w, eff);
  const armor = armorBonusOf(s, atk, tgt, los);
  const fire = los.fireHexes + los.fireTarget;
  return { plain, jj: jjRadiusOf(s, atk), evade: st.evade, virt: st.virt, fire, cover: st.cover, pips: w.pips, turnOnHit: w.turnOnHit ?? 0, sub: w.sub ?? null, amsDice: amsSrc.reduce((a, x) => a + x.dice, 0), amsDevices: amsSrc.reduce((a, x) => a + x.devices, 0), building: !!tgt.isBuilding, ok: !error, error, dist, eff, band, maxRange, rangeMods, reachMods, baseMax: blindMax(atk, w), minRange: w.minRange, laserReach: isLaser(w), notes, tcls: tgt.cls, side: projection(tgt, atk.pos), armor, variants: los.variants, counted: [...los.counted] };
}

// Buildings have no armor and no decision window. They collapse into rocks or fire once they have taken their HP in damage
// (by default the damage of ONE attack has to reach it — it does not accumulate, see RULES.buildingDamageAccumulates).
function damageBuilding(s, events, b, dmg) {
  const cell = getCell(s.map, b.pos), terrain = cell.terrain;
  const { hp, destroyedTerrain } = TERRAIN[terrain];
  let left = hp, destroyed = false, becomes = null;
  if (dmg > 0) {
    if (RULES.buildingDamageAccumulates) { cell.hp -= dmg; left = Math.max(0, cell.hp); destroyed = cell.hp <= 0; }
    else { destroyed = dmg >= hp; left = destroyed ? 0 : hp - dmg; }
  }
  if (destroyed) { becomes = destroyedTerrain; cell.terrain = becomes; cell.hp = 0; cell.cover = 0; }
  events.push({ type: 'building_hit', terrain, hex: b.pos, damage: dmg, left, destroyed, becomes });
}

// Turn steps of a volley: AC10/AC20 hits add up; the LRM points ("0" and "2 SRM" faces of ALL LRM shots) are summed and divided by (target class + AMS devices) once.
export function volleyTurns(tgt, results) {
  const lrm = results.filter((r) => r.sub === 'lrm'), pts = lrm.reduce((a, r) => a + r.turnPts, 0), dev = lrm[0]?.amsDevices ?? 0;
  return results.reduce((a, r) => a + r.turns, 0) + (pts ? Math.floor(pts / (rankOf(tgt) + dev)) : 0);
}

// Total damage the volley would deal right now (for the "finish the shot (damage N)" button). Works on a copy: no side effects.
// Same evaluation as volleyDamage, but with every figure the shot window needs: per-shot results and the evade / AMS cut events of the missile groups.
export function volleyBreakdown(s) {
  const c = structuredClone(s), A = c.activation.attack, atk = c.mechs[A.attackerId], tgt = targetOf(c, A.targetId);
  let dmg = 0, unb = 0; const results = [], events = [];
  for (const shot of A.shots) { const r = resolveShot(c, atk, tgt, shot, c.activation); dmg += r.dmg; unb += r.unblockable; results.push({ ...r, wid: shot.wid }); }
  const cut = missileCuts(A, results, events);
  return { protection: volleyProtection(armorBonusOf(c, atk, tgt, A.armorHexes ? A : A.shots[0]), dmg - cut, unb, tgt.cataphractArmor), dmg: dmg - cut, unb, raw: dmg, turns: volleyTurns(tgt, results), results, events };
}
export function volleyDamage(s) {
  const { dmg, unb, turns, protection } = volleyBreakdown(s);
  return { dmg, unb, turns, expected: protection.expected };
}
