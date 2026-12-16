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
  $('casualtyTitle').textContent = `Мех ${mech.name} ${destroyed ? 'уничтожен' : 'выведен из строя'}`;
  $('casualtyScore').textContent = vp ? `Игрок ${vp.player} получает ${vp.points} VP!` : '';
  timer = setTimeout(showNext, 3000);
  if (!destroyed || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const file = `${mech.cls}-destroyed.gif`;
  const src = globalThis.__IMG ? globalThis.__IMG[file] : 'img/' + file;
  if (!src) return;
  const img = new Image();
  img.alt = '';
  img.hidden = true;
  img.onload = () => {
    if (!scene.contains(img)) return;
    img.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(showNext, 4500);
  };
  img.onerror = () => img.remove();
  scene.append(img);
  img.src = src;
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
