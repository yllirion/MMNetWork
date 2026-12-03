import { amsReduction } from './ams.js';
import { evadeOf } from './state.js';

export function effectiveEvade(target, fireHexes, closeSrm) {
  const tokens = evadeOf(target);
  const ignore = closeSrm ? 1 : 0;
  return {
    evade: Math.max(0, tokens.evade - ignore),
    virt: Math.max(0, tokens.virtual + fireHexes - ignore),
  };
}

// Resolve one missile group against one target, before cover and armor.
export function missileDamageAfterDefense(damage, targetId, sub, tokens, ignored, ams, events) {
  const evaded = Math.min(damage, Math.max(0, tokens - ignored));
  if (tokens) events?.push({ type: 'evade_cut', sub, tokens, ignored, cut: evaded, targetId });
  const left = damage - evaded;
  if (!ams) return left;
  const cut = Math.min(left, amsReduction(ams));
  events?.push({ type: 'ams', sub, faces: ams.dice, devices: ams.devices, cut, targetId });
  return left - cut;
}
