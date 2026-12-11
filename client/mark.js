import { $, cv } from './dom.js';
import { myInput, pix, st } from './ui.js';

function position(element, mech) {
  const p = pix(mech.pos);
  element.style.left = (100 * p.x / cv.width) + '%';
  element.style.top = (100 * p.y / cv.height) + '%';
}

export function renderMark() {
  const s = st(), ring = $('markReticle'), targets = $('markTargets');
  const marked = s.mark && s.mechs[s.mark.targetId];
  ring.hidden = !marked;
  if (marked) position(ring, marked);
  targets.replaceChildren();
  if (s.pending?.type !== 'MARK_TARGET' || !myInput()) return;
  for (const id of s.pending.options) {
    const mech = s.mechs[id], button = document.createElement('button');
    button.value = id;
    button.title = 'Разместить MARK · ' + mech.name;
    button.setAttribute('aria-label', button.title);
    position(button, mech);
    targets.append(button);
  }
}
