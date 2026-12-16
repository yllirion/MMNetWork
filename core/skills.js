// Skill carousel: a shared deck of numbered cards and a cost track.
// Track position i (0 = top) has cost SKILLS.costs[i]; null = "X" (cannot be bought). The track is shared by both players.

const CATAPHRACT = { id: 'cataphract', image: 'CATAPHRACT.jpg', name: 'CATAPHRACT', text: 'Каждый обменянный куб пилотирования даёт +1 синей брони до начала следующей активации меха. Синяя броня поглощает урон после белой брони, до броска кубиков.' };

const MARK = { id: 'mark', image: 'MARK.jpg', name: 'MARK', text: 'Отметь вражеского меха. Когда он выведен из строя или уничтожен, получи +1 VP и сбрось карту. Новая MARK заменяет предыдущую.' };

// Each numbered entry is a physical copy in the skill deck.
// EXTRA B / L / M / R: a "converted" pilot die of that colour (cannot be converted again); EXTRA E: +1 virtual evade.
export const SKILL_CARDS = {
  1: { id: 'extra_b', name: 'EXTRA B', pip: 'ballistic', text: 'куб пилотирования ballistic (как полученный заменой)' },
  2: { id: 'extra_l', name: 'EXTRA L', pip: 'laser', text: 'куб пилотирования laser (как полученный заменой)' },
  3: { id: 'extra_m', name: 'EXTRA M', pip: 'move', text: 'куб пилотирования move (как полученный заменой)' },
  4: { id: 'extra_r', name: 'EXTRA R', pip: 'missile', text: 'куб пилотирования missile (как полученный заменой)' },
  5: { id: 'extra_e', name: 'EXTRA E', virtual: 1, text: '+1 virtual evade меху' },
  6: { id: 'ignis', name: 'IGNIS', onHit: 'overheat', image: 'IGNIS.jpg', text: 'Одна цель вашей атаки получает жетон overheat при попадании.' },
  7: { id: 'fresh', name: 'FRESH', image: 'FRESH.jpg', text: 'Сними 1 overheat. Если перегрева нет, получи жетон охлаждения.' },
  8: { id: 'arm_actuator', image: 'ARM.jpg', name: 'Target Arm Actuator', onHit: 'attach', slot: 'arcCard', text: 'При попадании ограничивает арку следующей атаки цели. Первые два гекса — прямо, затем полоса шириной в три ряда.' },
  9: { id: 'leg_actuator', image: 'LEG.jpg', name: 'Target Leg Actuator', onHit: 'attach', slot: 'legCard', text: 'При попадании цель получает карту. Первый шаг, поворот, таран или удар оружием ближнего боя стоит на 1 ДД больше.' },
  10: { id: 'cockpit', image: 'CPT.jpg', name: 'Target Cockpit', onHit: 'attach', slot: 'cockpitCard', text: 'При попадании цель получает карту. Цель её следующей атаки получает +1 брони.' },
  11: CATAPHRACT,
  12: CATAPHRACT,
  13: CATAPHRACT,
  14: { id: 'fortress', name: 'FORTRESS', image: 'FORTRESS.jpg', text: 'Сними одно повреждение или один уровень крита охлаждения, управления или брони.' },
  15: MARK,
  16: MARK,
  17: MARK,
  18: { id: 'luxor', name: 'LUXOR', image: 'LUXOR.jpg', text: 'До конца этой активации считай каждую грань энергетического оружейного кубика с 3 огоньками как 2.' },
  19: { id: 'sure_strike', name: 'SURE STRIKE', image: 'SURE STRIKE.jpg', missileVolley: true, text: 'В этом залпе каждая пустая грань ракет становится 1 уроном, остальные дают на 1 урон меньше. Новые грани не дают поворот от LRM.' },
  20: { id: 'sharpshooter', name: 'SHARPSHOOTER', image: 'SHARPSHOOTER.jpg', text: 'До конца активации каждое баллистическое оружие, включая PPC, меняет одну грань промаха на пустую при промахе или одну пустую грань на 1 урон при попадании.' },
  21: { id: 'r_range', name: 'R RANGE', image: 'R RANGE.jpg', text: 'Выбери +1 или −1 к границам дистанций SRM и LRM до конца активации.' },
};
export const SKILLS = { total: Object.keys(SKILL_CARDS).length, track: 10, costs: [2, 3, 4, 5, 6, 7, 8, 9, 10, null] };   // ASSUMPTION: costs rise by 1 from 2, the 10th card is X
export const skillCard = (n) => SKILL_CARDS[n] ?? null;
export const fortressCardInHand = (s, owner) => s.hands[owner].find(card => skillCard(card)?.id === 'fortress');
export function canRepair(mech, system) {
  if (system === 'hit') return mech.damage > 0;
  return ['cooling', 'control', 'armor'].includes(system) && mech.crits[system] > 0;
}
const shuffle = (rng, a) => { for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function discardAttached(s, mech, slot, events) {
  const card = mech[slot];
  if (!card) return;
  s.skills.discard.push(card);
  delete mech[slot];
  if (events) events.push({ type: 'attached_discarded', mechId: mech.id, card });
}

export function shotSkills(act, target) {
  if (!target || target.status !== 'active') return [];
  return Object.entries(act.readySkills ?? {}).filter(([, card]) => {
    const skill = skillCard(card);
    if (skill?.missileVolley) return act.attack?.shots.some(shot => shot.rolls.missile?.length);
    return skill?.onHit && !target.isObject;
  });
}

// Start of the battle: shuffle the deck, deal 10 cards to the track.
export function initSkills(rng) {
  const deck = shuffle(rng, Object.keys(SKILL_CARDS).map(Number));
  return { deck, track: deck.splice(0, SKILLS.track), discard: [] };
}

// Start of a round (from round 2 on): the card on the topmost occupied position leaves the track for the discard pile; then the track closes up and refills.
export function skillsRoundStart(s, rng, events) {
  const k = s.skills; if (!k) return;
  const i = k.track.findIndex((c) => c != null);
  if (i < 0) return;
  const card = k.track[i]; k.track[i] = null; k.discard.push(card);
  events.push({ type: 'skill_discarded', card, pos: i });
  skillsRefill(s, rng, events);                 // the track shifts up and the free bottom position is dealt a new card
}

// End of an activation: cards move UP into the empty positions, then new cards are dealt to the freed bottom positions.
// An empty deck is rebuilt from the discard pile (shuffled).
export function skillsRefill(s, rng, events) {
  const k = s.skills; if (!k) return;
  const cards = k.track.filter((c) => c != null), shifted = cards.length < SKILLS.track && k.track.some((c, i) => c == null && k.track.slice(i).some((x) => x != null));
  const dealt = [];
  while (cards.length < SKILLS.track) {
    if (!k.deck.length) {
      if (!k.discard.length) break;
      k.deck = shuffle(rng, k.discard.splice(0)); events.push({ type: 'skills_reshuffled', size: k.deck.length });
    }
    const c = k.deck.pop(); cards.push(c); dealt.push(c);
  }
  k.track = [...cards, ...Array(SKILLS.track - cards.length).fill(null)];
  if (shifted || dealt.length) events.push({ type: 'skills_refilled', shifted, dealt });
}
