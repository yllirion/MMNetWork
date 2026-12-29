import { Game } from '../core/game.js';
import { checkTeamFits, newGameState } from './scenario.js';
import { $, esc } from './dom.js';
import { st, ui } from './ui.js';
import { copyLink } from './session.js';
import { refresh } from './refresh.js';

const dialog = $('teamPick');
let entries = [], loaded = false, loading = false, submitting = false;
let screen = '', request = 0;

function player() { return ui.net ? ui.net.seat : st().turn.player; }
function counts() {
  return new Map(Array.from($('teamList').querySelectorAll('input'), el => [+el.dataset.id, el.value]));
}
function renderList(selected) {
  $('teamList').innerHTML = entries.map(({ id, name, build, issue }) =>
    `<label><span><b>${esc(name)}</b> №${id} · ${esc(build.mechClass)} ${esc(build.armor)}/${esc(build.speed)}
      <small>${esc(issue || build.slots.join(' · '))}</small></span>
      <input type="number" min="0" max="${4 * st().map.height}" step="1" data-id="${id}" value="${esc(selected.get(id) || 0)}"
      aria-label="Количество: ${esc(name)}" ${issue ? 'disabled' : ''}></label>`).join('');
}
async function load() {
  const generation = ++request;
  const selected = counts();
  const ready = st().teamSelection.teams[player()] || [];
  for (const id of new Set(ready)) if (!selected.has(id)) selected.set(id, ready.filter(p => p === id).length);
  loading = true;
  $('teamMsg').textContent = 'Загрузка…';
  syncButtons();
  try {
    const response = await fetch('/api/builds', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (generation !== request) return;
    entries = data;
    loaded = true;
    renderList(selected);
    $('teamMsg').textContent = entries.length ? '' : 'Библиотека пуста. Сохрани меха в конструкторе и обнови список.';
  } catch {
    if (generation === request) $('teamMsg').textContent = 'Не удалось загрузить библиотеку. Попробуй обновить список.';
  } finally {
    if (generation === request) { loading = false; syncButtons(); }
  }
}
function syncButtons() {
  $('teamReady').disabled = !loaded || loading || submitting || !player() || (ui.net && !ui.net.online) || !entries.some(e => !e.issue);
  $('refreshTeams').disabled = loading || submitting;
  $('teamList').inert = loading || submitting;
}

export function renderTeamPick() {
  const setup = st().teamSelection;
  if (!setup) {
    if (dialog.open) dialog.close();
    if (screen) { screen = ''; request++; }
    return;
  }
  if (!dialog.open) dialog.showModal();
  const seat = player();
  const key = setup.id + '/' + seat;
  const own = setup.teams[seat], other = setup.teams[seat === 1 ? 2 : 1];
  $('teamState').textContent = !seat ? 'Оба игрока выбирают команды.' : (own
    ? 'И' + seat + ' подтвердил команду. Ждём соперника. До его подтверждения можно изменить состав.'
    : 'И' + seat + ', выбери количество мехов каждой сборки.' + (other ? ' Команда соперника готова.' : ''));
  $('teamForm').hidden = !seat;
  $('teamInvite').hidden = !ui.net;
  $('reviseTeam').hidden = !!ui.net || !setup.teams[1] || seat !== 2;
  if (key !== screen) {
    screen = key;
    entries = []; loaded = false; submitting = false;
    $('teamList').replaceChildren();
    load();
  }
  syncButtons();
}
dialog.addEventListener('cancel', e => e.preventDefault());
$('refreshTeams').onclick = load;
$('teamInvite').onclick = () => copyLink(false);
$('reviseTeam').onclick = () => {
  st().turn.player = 1;
  refresh();
};
$('teamForm').onsubmit = e => {
  e.preventDefault();
  if ($('teamReady').disabled) return;
  const seat = player(), setup = st().teamSelection, limit = 4 * st().map.height;
  const ids = [];
  for (const [id, value] of counts()) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || ids.length + n > limit) {
      $('teamMsg').textContent = 'Команда должна поместиться в зоне расстановки.'; return;
    }
    for (let i = 0; i < n; i++) ids.push(id);
  }
  if (!ids.length) { $('teamMsg').textContent = 'Добавь хотя бы одного меха.'; return; }
  if (ui.net) {
    submitting = true;
    syncButtons();
    ui.net.pickTeam(ids, setup.id, result => {
      submitting = false;
      if (!result.ok) $('teamMsg').textContent = result.error;
      syncButtons();
    });
    return;
  }
  try {
    const byId = new Map(entries.map(e => [e.id, e]));
    checkTeamFits(ids.map(id => byId.get(id)), setup.mapMode);
    const teams = { ...setup.teams, [seat]: ids };
    if (teams[1] && teams[2]) {
      const forces = {};
      for (const p of [1,2]) forces[p] = teams[p].map(id => byId.get(id));
      ui.g = new Game(newGameState(undefined, setup.mapMode, st().lineMode, true, forces));
    } else {
      // Hot-seat players use the same browser and pick in sequence.
      setup.teams = teams;
      st().turn.player = seat === 1 ? 2 : 1;
    }
    refresh();
  } catch (err) { $('teamMsg').textContent = err.message; }
};
