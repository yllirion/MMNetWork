// One refresh of everything after a state or UI change.
import { renderTeamPick } from './team-pick.js';
import { CONVERSIONS } from '../core/engine.js';
import { st, ui } from './ui.js';
import { convFits, jumpBudget } from './actions.js';
import { computeLegal } from './legal.js';
import { draw } from './render.js';
import { renderDice } from './dicewin.js';
import { panel } from './panel.js';
import { renderMech } from './mechcard.js';
import { info } from './tooltip.js';
import { renderMark } from './mark.js';
import { renderFortress } from './fortress.js';
import { renderWeather, syncLineMode } from './windows.js';

export function syncActivation() {
  const curAct = st().activation?.mechId ?? null;
  if (curAct !== ui.lastActId) { ui.lastActId = curAct; ui.gaMode = false; ui.mineMode = null; ui.mineSel = null; ui.lastShot = null; ui.diceMoved = false; ui.armed = []; ui.ramMode = null; ui.ramExtra = 0; ui.jumpMode = false; ui.conv = null; ui.sel.clear(); }   // a new activation starts with nothing selected
}

export function refresh() {
  renderTeamPick();
  syncActivation();
  if (ui.conv && !convFits(CONVERSIONS[ui.conv], ui.sel.size)) ui.conv = null;
  const a = st().activation;
  if (ui.gaMode && !(a && a.phase === 'PLAY' && !a.attack && !st().pending && !a.gaUsed)) ui.gaMode = false;
  if (ui.jumpMode && !(a && a.phase === 'PLAY' && !a.attack && !st().pending && jumpBudget())) ui.jumpMode = false;
  if (!(st().pending?.type === 'TURN_TARGET')) ui.turnPrev = null;
  syncLineMode(); computeLegal(); info(ui.hover); panel(); renderMech(); renderDice(); renderFortress(); renderMark(); renderWeather(); draw();
}
