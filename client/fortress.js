import { canRepair, fortressCardInHand, skillCard } from '../core/skills.js';
import { $, cv, skillArt } from './dom.js';
import { myInput, pix, st } from './ui.js';

const repairs = [
  ['cooling', 'Снять крит охлаждения', 6, 36.5],
  ['control', 'Снять крит управления', 59.5, 36.5],
  ['armor', 'Снять крит брони', 6, 72],
  ['hit', 'Снять повреждение', 59.5, 72],
];

export function renderFortress() {
  const s = st(), mech = s.mechs[s.activation?.mechId], box = $('fortress');
  const rangeChoice = s.pending?.type === 'R_RANGE';
  const card = rangeChoice ? s.pending.card : mech && fortressCardInHand(s, mech.owner);
  box.hidden = card == null || mech.status !== 'active' || s.winner !== null;
  if (box.hidden) return;
  const point = pix(mech.pos), x = 100 * point.x / cv.width;
  box.style.left = x < 50 ? `calc(${x}% + 3cqw)` : `calc(${x}% - 3cqw - var(--card-width))`;
  box.style.setProperty('--mech-y', (100 * point.y / cv.height) + '%');
  box.setAttribute('aria-label', rangeChoice ? 'Выбор дальности R RANGE' : 'Ремонт FORTRESS');
  if (rangeChoice) {
    box.innerHTML = `<img src="${skillArt(skillCard(card))}" alt="R RANGE">` + s.pending.options.map(mode =>
      `<button data-range-shift="${mode}" aria-label="Дальность ракет ${mode}" title="Дальность ракет ${mode}" ${myInput() ? '' : 'disabled'}></button>`
    ).join('');
    return;
  }
  box.innerHTML = `<img src="${skillArt(skillCard(card))}" alt="FORTRESS">` + repairs.map(([system, label, left, top]) => {
    const enabled = myInput() && !s.pending && canRepair(mech, system);
    return `<button data-repair="${system}" title="${label}" aria-label="${label}" style="left:${left}%;top:${top}%" ${enabled ? '' : 'disabled'}></button>`;
  }).join('');
}
