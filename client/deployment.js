import { deploymentCells } from '../core/deployment.js';
import { CLASSES } from '../core/data/classes.js';
import { fromPixel, key } from '../core/hex.js';
import { $, cv, esc, img, OX, OY, S } from './dom.js';
import { myInput, pix, st, ui } from './ui.js';
import { netStatus, send } from './session.js';
import { critIcons } from './mechcard.js';
import { pickFacing } from './moveinput.js';
import { refresh } from './refresh.js';

const sides = { left: 'Слева', right: 'Справа' };
const facings = [0, 1, 2, 3, 4, 5];

function rosterToken(m, placed, selectable) {
  const durability = CLASSES[m.cls].durability;
  const hp = Array.from({ length: durability }, (_, i) => '<i' + (i < m.damage ? ' class="damaged"' : '') + '></i>').join('');
  return `<button class="deploy-mech" data-mech="${esc(m.id)}" aria-pressed="${ui.placement?.id === m.id}" ${selectable ? '' : 'disabled'}>
    <span class="deploy-token p${m.owner}">${m.cls[0].toUpperCase()}</span>
    <span class="deploy-hp" aria-label="Повреждений ${m.damage} из ${durability}">${hp}${critIcons(m)}</span>
    <span>${esc(m.name.split(' · ')[0])}${placed ? ' ✓' : ''}</span></button>`;
}

export function renderDeployment() {
  const s = st(), d = s.deployment, turn = s.turn.player;
  const allowed = myInput(), own = ui.net ? ui.net.seat || 1 : turn;
  if (!allowed || !d.reserve[ui.placement?.id]) ui.placement = null;
  const draft = ui.placement;
  const instruction = !allowed ? 'Ждём решения игрока ' + turn : !d.sides ? 'Выбери свою сторону карты'
    : !draft ? 'Выбери меха для расстановки' : !draft.pos ? 'Нажми у края подсвеченного гекса, в сторону которого должен смотреть мех'
    : 'Подтверди размещение кнопкой на мехе или нажми у другого края гекса для поворота';
  const controls = !d.sides && allowed ? Object.entries(sides).map(([side, label]) => `<button data-side="${side}">${label}</button>`).join('')
    : '';
  const columns = [own, s.players.find(p => p !== own)].map(p => {
    const all = [...Object.values(d.reserve), ...Object.values(s.mechs)].filter(m => m.owner === p).sort((a,b) => a.id.localeCompare(b.id));
    return `<section><h4 class="p${p}">Игрок ${p}</h4>${d.sides ? '<small>' + sides[d.sides[p]] + '</small>' : ''}
      ${all.map(m => rosterToken(m, !!s.mechs[m.id], allowed && !!d.sides && p === turn && !s.mechs[m.id])).join('')}</section>`;
  }).join('');
  $('roster').innerHTML = `<h3>Расстановка мехов</h3><p aria-live="polite">${esc(ui.flashMsg || instruction)}</p>
    ${controls}<div class="deploy-teams">${columns}</div>`;
  $('roundbar').innerHTML = `Расстановка · ходит <span class="p${turn}">игрок ${turn}</span>${netStatus()}`;
  const confirm = $('confirmPlacement');
  confirm.hidden = !draft?.pos;
  if (draft?.pos) {
    confirm.firstElementChild.src = img('deploy_confirm');
    const { x, y } = pix(draft.pos);
    confirm.style.left = (100 * x / cv.width) + '%';
    confirm.style.top = (100 * y / cv.height) + '%';
  }
}

export function rosterClick(e) {
  const button = e.target.closest('button');
  if (!button || button.disabled || !myInput() || !st().deployment) return;
  const { side, mech } = button.dataset;
  if (side) return send({ type: 'CHOOSE_DEPLOYMENT_SIDE', side });
  if (mech) {
    const cells = deploymentCells(st(), mech);
    ui.placement = { id: mech, facing: st().deployment.sides[st().turn.player] === 'left' ? 0 : 3,
      pos: null, cells: new Set(cells.map(key)) };
  }
  refresh();
}

export function placementPreview(pt) {
  const draft = ui.placement;
  if (!pt || !draft || !myInput()) return null;
  const h = fromPixel((pt.x - OX) / S, (pt.y - OY) / S);
  if (!draft.cells.has(key(h))) return null;
  const g = pickFacing({ mode: ui.inputMode, dead: ui.dead, S }, pix(h), pt.x, pt.y, facings, draft.facing);
  return { h, g, all: facings, base: draft.facing };
}

export function draftPlacement(pt) {
  const preview = placementPreview(pt);
  if (preview?.g == null) return;
  ui.placement.pos = preview.h;
  ui.placement.facing = preview.g;
  refresh();
}

export function confirmPlacement() {
  const draft = ui.placement;
  if (myInput() && draft?.pos) send({ type: 'DEPLOY_MECH', mechId: draft.id, to: draft.pos, facing: draft.facing });
}
