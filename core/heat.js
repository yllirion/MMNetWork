import { RULES } from './rules.js';
import { TERRAIN } from './data/terrain.js';
import { rollDamageDice } from './damage.js';
import { getCell, heatCapacity } from './state.js';

// Heat generated so far in this activation (compared with the capacity at the end of it).
export const heatGenerated = (act) =>      // weather heat: heat storm +2, fog −1 (never below 0 in total)
  Math.max(0, Math.ceil(act.movePips / 2) + act.initialEvade + act.heat.weapons + act.heat.jumps + act.heat.equipment + (act.heat.weather ?? 0));

export function coolingFactors(s, m, act) {
  const terrain = getCell(s.map, m.pos).terrain;
  return {
    sink: m.coolers,
    sinkCooling: m.coolers === 'double' ? 2 : 1,
    shutdownCooling: act?.shutdown ? 1 : 0,
    terrain,
    terrainCooling: TERRAIN[terrain].extraCool ?? 0,
  };
}
export const coolingPower = (f) => f.sinkCooling + f.shutdownCooling + f.terrainCooling;

// End-of-activation heat control: cool first, then generated heat vs capacity, then overflow damage.
export function heatControl(s, rng, events, m, act) {
  const cooling = coolingFactors(s, m, act);
  const before = m.overheat;
  m.overheat = Math.max(0, before - coolingPower(cooling));
  const cooled = before - m.overheat;                // tokens actually removed (coolers, shutdown, water)
  const generated = heatGenerated(act);
  const capacity = heatCapacity(m);
  const excess = Math.max(0, generated - capacity);
  const coolingSpent = Math.min(m.coolingTokens ?? 0, m.overheat + excess);
  const tokensAdded = Math.max(0, excess - coolingSpent);
  m.overheat += excess - coolingSpent;

  // Cooling crits don't place tokens, but they count as effective overheat in the overflow check.
  let overflow = 0;
  const eff = m.overheat + m.crits.cooling;
  if (eff > RULES.maxOverheat) { overflow = eff - RULES.maxOverheat; m.overheat = RULES.maxOverheat; }
  events.push({ type: 'heat_control', cooling, mechId: m.id, generated, capacity, coolingSpent, tokensAdded, before, cooled, overheat: m.overheat, overflow });
  if (overflow > 0) {
    rollDamageDice(s, rng, events, m, overflow); // unblockable: no armor roll, no eject window
  }
}

// EVERY overheat token outside the heat control goes through here (fire, flamer, OS, mine, forest): tokens above the maximum
// are dropped at once, one unblockable damage die each. A mech never holds more than RULES.maxOverheat tokens.
export function addOverheat(s, rng, events, m, n) {
  m.overheat += n;
  let overflow = 0;
  if (m.overheat > RULES.maxOverheat) { overflow = m.overheat - RULES.maxOverheat; m.overheat = RULES.maxOverheat; }
  if (overflow > 0) {
    rollDamageDice(s, rng, events, m, overflow);
  }
  return overflow;
}
