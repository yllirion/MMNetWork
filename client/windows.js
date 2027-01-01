// Settings and battle log windows.
import { $, cv, esc, mini, OX, OY, S } from './dom.js';
import { myInput, st, ui } from './ui.js';
import { fromPixel, key } from '../core/hex.js';
import { WEATHER } from '../core/weather.js';
import { fireSw } from './tooltip.js';

// ---- corner buttons: settings window, battle log window
export function renderSettings() {
  $('settings').innerHTML = `<h4>Настройки <button id="setClose" title="Закрыть">✕</button></h4>
    <label>Карта для новой игры <select id="nextMap"><option value="standard">Стандартная карта</option><option value="random"${ui.nextMap === 'random' ? ' selected' : ''}>Случайная карта</option></select></label><br>
    <label><input id="nextDeployment" type="checkbox" ${ui.nextMap === 'random' || ui.libraryTeams ? 'checked disabled' : ui.nextDeployment ? 'checked' : ''}> Расстановка мехов перед боем</label><br>
    ${location.protocol.startsWith('http') ? '<label><input id="libraryTeams" type="checkbox"' + (ui.libraryTeams ? ' checked' : '') + '> Выбрать команды из общей библиотеки</label><br>' : ''}
    <button data-do="new">Новая игра</button>${ui.net ? ' <button data-do="link" title="Скопировать ссылку на эту партию для соперника">🔗 Ссылка на партию</button> <a href="./rooms.html">Сохранённые комнаты</a>' : ''}
    ${ui.net?.seat ? '<button data-do="returnLink" title="Сохрани для себя, чтобы вернуться на своё место из другой вкладки или с другого устройства">Личная ссылка для возврата</button>' : ''}
    <div class="sec"><a href="./mech-builder.html" target="_blank" rel="noopener">Конструктор мехов ↗</a></div>
    <div class="sec"><label>Линия огня <select id="lineMode"><option value="legacy">Старый алгоритм</option><option value="priority">Новый алгоритм</option></select></label></div>
    <div class="sec">Ввод перемещения на карте</div>
    ${[['zones', 'Зоны'], ['petals', 'Лепестки'], ['both', 'Оба']].map(([k, l]) => `<button data-imode="${k}" class="${ui.inputMode === k ? 'on' : ''}">${l}</button>`).join('')}
    ${ui.inputMode === 'petals' ? '' : `<br><small>мёртвая зона в центре ${Math.round(ui.dead * 100)}%</small> <input type="range" id="deadSlider" min="0" max="60" step="5" value="${Math.round(ui.dead * 100)}" style="width:110px;vertical-align:middle">`}
    <div class="sec">Подсказка на карте</div>
    <small>непрозрачность фона <b id="hintVal">${ui.hintAlpha}%</b></small> <input type="range" id="hintSlider" min="20" max="100" step="5" value="${ui.hintAlpha}" style="width:110px;vertical-align:middle">
    <div class="sec">Как двигаться</div>
    <small>Клик по соседнему гексу — шаг; положение курсора в гексе выбирает бесплатный поворот (центр — без поворота). Клик по краю своего меха — поворот на месте, по центру — режим прыжка; зажатая ПКМ — прыжок (отпусти над гексом).</small>
    <div class="sec">Клавиши</div>
    <small>W — вперёд · Q/E — вперёд + поворот · S — назад · A/D — поворот на месте · Space — режим прыжка · Z — отмена</small>`;
  syncLineMode();
}
export function syncLineMode() {
  const select = $('lineMode');
  if (!select) return;
  const s = st();
  select.value = s.lineMode ?? 'legacy';
  select.disabled = !myInput() || !!s.activation?.attack || !!s.pending || s.winner !== null;
}
// the hint popup background follows the slider (a CSS variable, so no re-render is needed)
export const applyHintAlpha = () => document.documentElement.style.setProperty('--hint-alpha', ui.hintAlpha + '%');
export function showSettings(on) { $('settings').style.display = on ? 'block' : 'none'; $('btnSet').classList.toggle('on', on); if (on) renderSettings(); }
export function showLogWin() { $('logwin').style.display = ui.showLog ? 'block' : 'none'; $('roundbar').classList.toggle('on', ui.showLog); }

// ---- weather box in the top-left corner of the map: the name and the effect as icons
const WEATHER_FX = {
  normal: () => '',
  perfectVisibility: () => '−1 промах',
  heatstorm: () => '+2 🌡',
  fog: () => `−1 🌡 ${fireSw(1)}`,
  storm: () => mini('tok_virtual_evade', 'virtual evade', 'pi'),
  dust: () => `2 ${mini('tok_blind', 'blind', 'pi')} ${fireSw(1)}`,
};
const WEATHER_TIP = {
  normal: 'без дополнительных эффектов',
  perfectVisibility: 'при выпадении карты все мехи сбрасывают все жетоны BLIND. Каждое баллистическое орудие игнорирует одну метку промаха',
  heatstorm: '+2 тепла за каждую активацию',
  fog: '−1 тепло за каждую активацию; все атаки считаются идущими через огонь',
  storm: 'каждый мех имеет дополнительный virtual evade',
  dust: 'в начале раунда каждый мех получает 2 жетона blind; все атаки считаются идущими через огонь',
};
const weatherScenes = {
  normal: 'normal', fog: 'mist', dust: 'sandstorm', heatstorm: 'SunStrike-Loop',
  perfectVisibility: 'ideal', storm: 'thunderstorm',
};
const weatherSrc = (file) => globalThis.__IMG?.[file] ?? 'img/' + file;
const stage = $('stage'), scene = $('weatherScene');
let introTimer, hoverTimer, weatherName, sceneMode;

function cancelWeatherHover() {
  clearTimeout(hoverTimer);
  hoverTimer = undefined;
  if (sceneMode === 'replay') setSceneMode('background');
}

function setSceneMode(mode) {
  if (mode === sceneMode) return;
  sceneMode = mode;
  scene.src = weatherSrc(weatherName + (mode === 'background' ? '-last.webp' : '.webp'));
  stage.classList.remove('weather-round');
  stage.classList.toggle('weather-intro', mode !== 'background');
}

stage.addEventListener('pointermove', (e) => {
  if (!weatherName || scene.hidden || sceneMode === 'intro' || e.pointerType === 'touch') return;
  let overWeather = false;
  if (!e.buttons && (e.target === cv || e.target === stage)) {
    const rect = cv.getBoundingClientRect();
    const x = (e.clientX - rect.left - cv.clientLeft) * cv.width / cv.clientWidth;
    const y = (e.clientY - rect.top - cv.clientTop) * cv.height / cv.clientHeight;
    const hex = fromPixel((x - OX) / S, (y - OY) / S);
    overWeather = !st().map.cells[key(hex)];
  }
  if (!overWeather) cancelWeatherHover();
  else if (sceneMode === 'background' && hoverTimer === undefined) {
    hoverTimer = setTimeout(() => {
      hoverTimer = undefined;
      setSceneMode('replay');
    }, 2000);
  }
});
for (const event of ['pointerleave', 'pointerdown', 'pointercancel']) {
  stage.addEventListener(event, cancelWeatherHover);
}
window.addEventListener('blur', cancelWeatherHover);

function showWeatherScene(round, id) {
  const roundKey = round + '/' + id;
  if (stage.dataset.weatherRound === roundKey) return;
  stage.dataset.weatherRound = roundKey;
  cancelWeatherHover();
  clearTimeout(introTimer);
  scene.onload = null;
  scene.hidden = true;
  sceneMode = null;
  stage.classList.remove('weather-active', 'weather-intro', 'weather-round');
  weatherName = weatherScenes[id];
  if (!weatherName) {
    scene.removeAttribute('src');
    return;
  }
  scene.onload = () => {
    scene.onload = null;
    scene.hidden = false;
    $('weatherRoundNumber').textContent = 'Раунд ' + round;
    $('weatherRoundName').textContent = WEATHER[id].name;
    stage.classList.add('weather-active', 'weather-intro', 'weather-round');
    introTimer = setTimeout(() => setSceneMode('background'), 3000);
  };
  sceneMode = 'intro';
  scene.src = weatherSrc(weatherName + '.webp');
}

export function renderWeather() {
  const s = st(), id = s.weather?.current ?? 'normal', w = WEATHER[id], left = s.weather?.fixed ? '' : ` · в колоде ${s.weather.deck.length}`;
  if (s.deployment) { showWeatherScene(0, null); return; }
  showWeatherScene(s.round, id);
  const html = `<b>☁ ${esc(w.name)}</b> ${WEATHER_FX[id]()}`;
  const el = $('weather'); if (el.innerHTML !== html) el.innerHTML = html;
  el.title = `Погода раунда: ${w.name} — ${WEATHER_TIP[id]}${left}`;
}
