// The dice / combat window in the middle of the field.
import { volleyBreakdown, correctionsLeft } from '../core/attack.js';
import { CLASSES } from '../core/data/classes.js';
import { MISSILE_FACES, DAMAGE_DIE } from '../core/data/dice.js';
import { WEAPONS } from '../core/data/weapons.js';
import { shotSkills, skillCard } from '../core/skills.js';
import { targetOf, rankOf } from '../core/state.js';
import { $, S, esc, img, mini, skillArt } from './dom.js';
import { ARMOR_IMG, ARMOR_PART, TNAME, DMG_IMG, FACE, TOK, WIMG, wname, wtype } from './labels.js';
import { myInput, name, pix, st, ui } from './ui.js';
import { ARMI, ROLL_ARMOR, turnButtons } from './panel.js';

const damageIcon = '<svg width="16" height="16" viewBox="0 0 220 220" fill="currentColor" aria-hidden="true" style="vertical-align:middle"><path d="M110 2 125 70 181 29 149 91 218 95 155 123 205 170 138 148 148 218 110 160 72 218 82 148 15 170 65 123 2 95 71 91 39 29 95 70Z"/></svg>';

export const amsRow = (a, label) => (a && a.dice ? `<div class="drow sm" title="AMS: жёлтые кубы, ** и *** — промахи">${a.dice.map((f) => `<div class="d"><img src="${img(WIMG.ballistic(f))}" alt=""></div>`).join('')}<small>${label}</small></div>` : (a && a.faces ? `<div class="drow sm">${a.faces.map((f) => `<div class="d"><img src="${img(WIMG.ballistic(f))}" alt=""></div>`).join('')}<small>${label}</small></div>` : ''));
export const shotResult = (x) => (x.miss ? '✖ ПРОМАХ' : `✔ урон ${x.damage}${x.unblockable ? '+' + x.unblockable : ''}`);
export 
// ---- the dice window in the middle of the field
//  while the player can correct a shot: weapon dice with a 🔄 button (and the number of corrections left) over each die;
//  afterwards: a read-only summary (weapon dice → armor dice → damage dice) that never blocks the field and goes away on its own
// the window opens beside the target (about two hexes away, on the side away from the attacker) so it never covers the mech; once dragged it stays where the player put it
function placeDice() {
  const box = $('dice').querySelector('.shot-layout'); if (!box || ui.diceMoved) return;
  const s = st(), id = s.activation?.attack?.targetId ?? ui.lastShot?.targetId, tg = id && targetOf(s, id); if (!tg) return;
  const stage = $('stage').getBoundingClientRect(), cvr = $('cv').getBoundingClientRect(), k = cvr.width / $('cv').width;
  const T = pix(tg.pos), tx = cvr.left - stage.left + T.x * k, ty = cvr.top - stage.top + T.y * k;
  const am = s.activation && s.mechs[s.activation.mechId], ax = am ? cvr.left - stage.left + pix(am.pos).x * k : tx - 1;
  const ay = am ? cvr.top - stage.top + pix(am.pos).y * k : ty;
  const w = box.offsetWidth, h = box.offsetHeight, gap = 2 * Math.sqrt(3) * S * k, W = stage.width, H = stage.height;
  const cy = Math.min(Math.max(ty - h / 2, 4), Math.max(4, H - h - 4)), cx = Math.min(Math.max(tx - w / 2, 4), Math.max(4, W - w - 4));
  const R = { l: tx + gap, t: cy }, L = { l: tx - gap - w, t: cy }, D = { l: cx, t: ty + gap }, U = { l: cx, t: ty - gap - h };
  const cand = (ax <= tx ? [R, L, D, U] : [L, R, D, U]);                         // away from the attacker first
  const fits = (c) => c.l >= 4 && c.t >= 4 && c.l + w <= W - 4 && c.t + h <= H - 4;
  const hitsAtk = (c) => ax > c.l - 28 && ax < c.l + w + 28 && ay > c.t - 28 && ay < c.t + h + 28;     // do not cover the attacker either
  const pick = ui.diceAnchor && ui.diceAnchor.seq === ui.shotSeq ? ui.diceAnchor : cand.find((c) => fits(c) && !hitsAtk(c)) ?? cand.find(fits) ?? cand[0];
  ui.diceAnchor = { l: pick.l, t: pick.t, seq: ui.shotSeq };
  const left = Math.min(Math.max(pick.l, 4), Math.max(4, W - w - 4)), top = Math.min(Math.max(pick.t, 4), Math.max(4, H - h - 4));
  ui.dicePos = { x: Math.round(left + w / 2 - W / 2), y: Math.round(top + h / 2 - H / 2) };
  box.style.transform = `translate(${ui.dicePos.x}px,${ui.dicePos.y}px)`;
}
export const isOpen = (key, auto) => (key in ui.fold ? ui.fold[key] : auto);
export const foldHead = (key, open, title, sum) => `<div class="fold" data-fold="${key}" title="свернуть / развернуть">${open ? '▾' : '▸'} <b>${title}</b>${open ? '' : ` <span class="fsum">${sum}</span>`}</div>`;
export const turnPoints = (shots) => shots.reduce((n, x) => n + (x.faces.missile ?? []).filter((i) => MISSILE_FACES[i].dmg === 0 || MISSILE_FACES[i].srm).length, 0);
// The unified shot window. One layout for the whole shot, filled from the top as the shot goes on:
//   header (target + what we are waiting for) → weapons (missile group first, then single weapons) → total line → armor → damage dice → decision zone
export function renderDice() {
  const s = st(), a = s.activation, el = $('dice'), p = s.pending, corr = !!(a && a.attack);
  if (!corr && !ui.lastShot) { el.innerHTML = ''; return; }
  const L = ui.lastShot, A = corr ? a.attack : null, tid = corr ? A.targetId : L.targetId, m = a && s.mechs[a.mechId];
  const tgt = targetOf(s, tid), tcls = tgt && !tgt.isBuilding ? CLASSES[tgt.cls].armor : null;
  const canAct = myInput();
  // ---- the shots of the window in one shape
  let shots, evCuts, amsEv, coverEv, br = null;
  if (corr) {
    br = volleyBreakdown(s); evCuts = br.events.filter((e) => e.type === 'evade_cut'); amsEv = br.events.filter((e) => e.type === 'ams'); coverEv = br.events.find((e) => e.type === 'cover_cut');
    shots = A.shots.map((sh, si) => { const w = WEAPONS[wtype(m, sh.wid)]; return { si, miss: br.results[si].ev.miss, missIndex: br.results[si].ev.missIndex, name: esc(wname(wtype(m, sh.wid))), sub: w.sub ?? null, faces: br.results[si].ev.faces, dist: sh.dist, left: correctionsLeft(s, a, m, tgt, w) }; });
  } else { evCuts = L.evCuts ?? []; amsEv = L.ams ?? []; coverEv = L.coverCut; shots = L.shots; }
  const total = corr ? { dmg: br.dmg, unb: br.unb } : (() => { const raw = L.shots.reduce((n, x) => n + (x.miss ? 0 : x.damage), 0), cut = evCuts.reduce((n, x) => n + x.cut, 0) + amsEv.reduce((n, x) => n + x.cut, 0) + (coverEv?.cut ?? 0); return { dmg: Math.max(0, raw - cut), unb: L.shots.reduce((n, x) => n + (x.unblockable ?? 0), 0) }; })();
  const dice = (x) => Object.entries(x.faces).flatMap(([k, v]) => v.map((f, i) => ({ k, f, i })));
  const dieImage = (d, missIndex) => {
    const missed = d.k === 'ballistic' && d.i === missIndex;
    return `<img src="${img(WIMG[d.k](d.f))}" ${missed ? 'class="miss-die" alt="Кубик промаха" title="Этот кубик вызвал промах"' : 'alt=""'}>`;
  };
  const correctionButton = (x, d) => {
    if (!canAct) return '';
    if (!x.left) return '<span class="ph"></span>';
    return `<button data-die="${x.si}:${d.k}:${d.i}" title="Корректировка: переброс этого куба">🔄 ${x.left}</button>`;
  };
  const shotHtml = (x) => corr
    ? `<div class="wgrp${x.miss ? ' missed' : ''}"><div class="dhead">${x.name} · дист ${x.dist}</div><div class="drow">${dice(x).map((d) => `<div class="d">${correctionButton(x, d)}${dieImage(d, x.missIndex)}</div>`).join('')}</div></div>`
    : `<div class="wgrp${x.miss ? ' missed' : ''}"><div class="dhead">${x.name}</div><div class="drow">${dice(x).map((d) => `<div class="d">${dieImage(d, x.missIndex)}</div>`).join('')}</div><div class="dres">${shotResult(x)}${x.turns ? ` · поворот до ${x.turns}×60°` : ''}</div></div>`;
  const rawOf = (x) => (x.miss ? 0 : x.damage);
  const groupHtml = (sub, mem) => {                                    // a missile group: launchers, then the one cut chain of the whole group
    const ev = evCuts.find((e) => e.sub === sub), am = amsEv.find((e) => e.sub === sub);
    const raw = corr ? br.results.filter((r) => r.sub === sub).reduce((n, r) => n + r.dmg, 0) : mem.reduce((n, x) => n + rawOf(x), 0);
    const net = Math.max(0, raw - (ev?.cut ?? 0) - (am?.cut ?? 0));
    const pts = sub === 'lrm' ? turnPoints(mem) : 0, rating = sub === 'lrm' && tgt && !tgt.isBuilding ? rankOf(tgt) + (am?.devices ?? A?.ams?.lrm?.devices ?? 0) : 0;
    const evadeCut = ev ? ` − <span title="Уклонение: ${ev.tokens}, игнорируется: ${ev.ignored ?? 0}">${ev.cut} ${mini(TOK.evade, 'evade', 'pi')}${mini(TOK.virtual, 'virtual evade', 'pi')}</span>` : '';
    const amsCut = am ? ` − ${am.cut} ${mini('ams_die', 'AMS', 'pi')}` : '';
    return `<div class="wgrp grp"><div class="dhead">${sub.toUpperCase()}</div>${mem.map(shotHtml).join('')}<hr class="missile-divider">`
      + (am ? amsRow(am, `AMS vs ${sub.toUpperCase()}`) : '')
      + (sub === 'lrm' && pts ? `<div class="chain">поворот: ${pts} ÷ ${rating} → ${Math.floor(pts / Math.max(1, rating))} × 60°</div>` : '')
      + `<div class="chain">Σ ${raw}${evadeCut}${amsCut} = <b>${net}</b></div></div>`;
  };
  const order = ['lrm', 'srm'], groups = order.filter((k) => shots.some((x) => x.sub === k)), singles = shots.filter((x) => !order.includes(x.sub));
  const weaponsInner = `<div class="wcol">${groups.map((k) => groupHtml(k, shots.filter((x) => x.sub === k))).join('')}${coverEv ? `<div class="chain">🧱 укрытие ${coverEv.cover} на линии: ракеты залпа −${coverEv.cut}</div>` : ''}${singles.map(shotHtml).join('')}</div>`;
  const wSum = [...groups.map((k) => k.toUpperCase()), ...singles.map((x) => `${x.name}${corr ? '' : x.miss ? ' ✖' : ' ' + x.damage}`)].join(' · ');
  // ---- stage
  const hasArmor = !!(L && L.armor), hasBld = !!(L && L.building), dmgDice = !corr && L ? (p && p.type === 'TC_REROLL' ? p.faces.map((i) => DAMAGE_DIE[i]) : L.damage) : [];
  const canRerollDamage = canAct && !corr && p?.type === 'TC_REROLL' && p.targetId === tid;
  const mine = !corr && p && p.targetId === tid && ['OS_DECISION', 'DEFENDER_DECISION', 'TC_REROLL', 'TURN_TARGET'].includes(p.type) ? p : null;
  const player = corr ? m.owner : mine?.player;
  const targetName = tgt?.owner ? `<span class="p${tgt.owner}">${name(tid)}</span>` : name(tid);
  const status = corr ? 'корректировка' : mine ? { OS_DECISION: 'Omni Shield', DEFENDER_DECISION: 'принять урон или катапультироваться', TC_REROLL: 'переброс TC', TURN_TARGET: 'разворот цели' }[mine.type] : 'завершено';
  const decision = player ? `<span class="p${player}">Игрок ${player}</span> · ${status}` : status;
  let h = `<div class="shot-layout" style="transform:translate(${ui.dicePos.x}px,${ui.dicePos.y}px)"><div class="dicebox${corr ? '' : ' res'}" data-player="${player ?? ''}"><div class="dgrab" title="потяни, чтобы переместить окно">⠿ → ${targetName}<div class="dstat">${decision}</div></div>`;
  const skills = corr && canAct ? shotSkills(a, tgt) : [];
  const wOpen = isOpen('w', !hasArmor && !hasBld);
  h += (corr ? '' : foldHead('w', wOpen, 'Оружие', wSum)) + (corr || wOpen ? weaponsInner : '');
  const protection = corr ? br.protection : L.protection;
  const expected = protection?.expected ?? total.dmg + total.unb;
  if (protection?.armor.total) {
    const sources = protection.armor.parts.map(part => {
      const source = part.terrain ? `${TNAME[part.terrain]} · ${ARMOR_PART[part.where]}` : ARMOR_PART[part.where];
      return `${source} +${part.n}`;
    });
    h += `<div class="dsub">${ARMI} Бонусная броня: −${protection.absorbed} урона <small>(${sources.join(', ')})</small></div>`;
  }
  if (protection?.blueArmor) {
    h += `<div class="dsub">${ROLL_ARMOR} CATAPHRACT: −${protection.blueAbsorbed} урона</div>`;
  }
  h += `<div class="dtotal">Ожидаемый урон: <b>${expected}</b>${total.unb ? ` (из них без брони: ${total.unb})` : ''}</div>`;
  if (!corr && hasBld) h += `<div class="dsub">${TNAME[L.building.terrain ?? 'building']}: урон ${L.building.damage} · ${L.building.destroyed ? 'теперь ' + TNAME[L.building.becomes].toLowerCase() : 'до разрушения ' + L.building.left}</div>`;
  if (!corr && hasArmor) {
    const ar = L.armor, aOpen = isOpen('a', !dmgDice.length);
    const blocked = Math.max(0, expected - ar.through);
    const armorResult = `Заблокировано <b>${blocked}</b> ${damageIcon}`;
    const cataphract = ar.rollBonus ? `<small>CATAPHRACT +${ar.rollBonus} ${ROLL_ARMOR}</small>` : '';
    h += foldHead('a', aOpen, `Броня (${ar.rear ? 'тыл' : 'фронт'})`, armorResult)
      + (aOpen ? `<div class="drow sm">${ar.faces.map((f, k) => `<div class="d"><img class="${ar.rolls[k] < tcls[f].v ? 'dim' : ''}" src="${img(ARMOR_IMG(f))}" alt="" title="${ar.rolls[k]}"></div>`).join('')}${cataphract}</div><div class="dtotal">${armorResult}</div>` : '');
  }
  if (!corr && dmgDice.length) {
    const row = dmgDice.map((f, i) => {
      const reroll = canRerollDamage ? `<button type="button" data-tc="reroll:${i}" title="TC: перебросить этот кубик" aria-label="Перебросить кубик ${i + 1}: ${FACE[f]}">🔄</button>` : '';
      return `<div class="d">${reroll}<img src="${img(DMG_IMG[f])}" alt="${FACE[f]}" title="${FACE[f]}"></div>`;
    });
    h += `<div class="dsub">Кубы урона${canRerollDamage ? ' — TC: можно перебросить один кубик' : ''}</div><div class="drow sm">${row.join('')}</div>`;
  }
  // ---- the decision zone: always the last thing in the window
  h += '<div class="dzone">';
  if (player && !canAct) h += `<div role="status">Ждем решения <span class="p${player}">игрока ${player}</span></div>`;
  else if (corr) h += `<button data-do="resolve">✔ Завершить выстрел (урон ${expected}${total.unb ? `, из них без брони ${total.unb}` : ''})</button>`;
  else if (mine && mine.type === 'OS_DECISION') h += `<div class="dsub">Активировать <b>Omni Shield</b>: +1 ${ARMI} и +1 ${mini(TOK.overheat, 'overheat', 'pi')}?</div><button data-tc="use">🛡 Активировать OS</button><button data-tc="skip">Не активировать</button>`;
  else if (mine && mine.type === 'DEFENDER_DECISION') h += `<div class="dsub">${targetName} получает ${mine.dice} куб. урона</div><button data-do="take" aria-label="Принять ${mine.dice} урона">Принять ${mine.dice} ${damageIcon}</button><button data-do="eject">Катапультироваться</button>`;
  else if (mine && mine.type === 'TC_REROLL') h += '<button data-tc="keep">Оставить как есть</button>';
  else if (mine && mine.type === 'TURN_TARGET') h += `<div class="dsub"><b>Повернуть цель</b> (до ${mine.turns} × 60°)</div>${turnButtons(mine)}`;
  else if (!p) h += '<button data-do="closeres">Закрыть</button>';
  h += '</div></div>';
  if (skills.length) {
    const cards = skills.map(([pos, card]) => {
      const sc = skillCard(card), checked = !!A.selectedSkills?.[pos];
      return `<button type="button" data-shot-skill="${pos}" aria-label="${sc.name}" aria-pressed="${checked}" title="${sc.text}"><img src="${skillArt(sc)}" alt="${sc.name}">${checked ? '<span aria-hidden="true">✔</span>' : ''}</button>`;
    });
    h += `<aside class="shot-skills" style="grid-template-rows:${cards.length > 1 ? `repeat(${cards.length - 1}, 32px) ` : ''}auto" aria-label="Навыки для этой атаки">${cards.join('')}</aside>`;
  }
  h += '</div>';
  el.innerHTML = h;
  placeDice();
}
