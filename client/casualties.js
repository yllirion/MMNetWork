// Live battle announcements. Several mechs can be lost to the same explosion.
import { $ } from './dom.js';

const queue = [];
let timer;

function showNext() {
  clearTimeout(timer);
  const event = queue.shift(), banner = $('casualty');
  const scene = $('casualtyScene');
  scene.replaceChildren();
  banner.hidden = !event;
  if (!event) return;

  const { mech, destroyed, vp } = event;
  const clip = destroyed && mech.cls === 'light' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('casualtyTitle').textContent = `Мех ${mech.name} ${destroyed ? 'уничтожен' : 'выведен из строя'}`;
  $('casualtyScore').textContent = vp ? `Игрок ${vp.player} получает ${vp.points} VP!` : '';
  if (clip) {
    const img = new Image();
    img.alt = '';
    img.src = globalThis.__IMG?.['light-destroyed.gif'] ?? 'img/light-destroyed.gif';
    scene.append(img);
  }
  timer = setTimeout(showNext, clip ? 4500 : 3000);
}

export function announceCasualties(events, mechs) {
  for (const e of events) {
    if (e.type === 'disabled' || e.type === 'destroyed') {
      queue.push({ mech: mechs[e.mechId], destroyed: e.type === 'destroyed', vp: e.vp });
    }
  }
  if ($('casualty').hidden && queue.length) showNext();
}

export function clearCasualties() {
  queue.length = 0;
  showNext();
}

$('casualtyClose').addEventListener('click', showNext);
