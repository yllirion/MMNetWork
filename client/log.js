// The battle log.
import { CLASSES } from '../core/data/classes.js';
import { ENERGY_DIE, BALLISTIC_DIE, MISSILE_FACES } from '../core/data/dice.js';
import { $, esc, img, mini, vpIcon } from './dom.js';
import { SYS_RU, ARMOR_IMG, COOLER_RU, TNAME, DMG_IMG, FACE, MINE_FACE_IMG, MINE_FACE_TXT, TOK, WIMG, XP_RU, className, wname, wtype } from './labels.js';
import { WEATHER } from '../core/weather.js';
import { skillCard } from '../core/skills.js';
import { name, st } from './ui.js';
import { targetOf } from '../core/state.js';
import { ARMI, ROLL_ARMOR } from './panel.js';

export function log(html) { const d = document.createElement('div'); d.innerHTML = html; $('log').prepend(d); }

export const fmtDie = { energy: (i) => ENERGY_DIE[i] + '🌡', ballistic: (i) => { const f = BALLISTIC_DIE[i]; return f.dmg + (f.missMid ? '**' : f.missLong ? '***' : ''); },
  missile: (i) => { const f = MISSILE_FACES[i]; return f.dmg + (f.srm ? 'ˢ' : ''); } };
export const weaponMinis = (rolls) => Object.entries(rolls).flatMap(([k, v]) => v.map((i) => mini(WIMG[k](i), fmtDie[k](i)))).join('');
// «игрок N» in the colour of that player
const pl = (p, word = 'игрок') => `<span class="p${p}">${word} ${p}</span>`;
const cardName = (card) => esc(skillCard(card)?.name ?? '№' + card);
export function logEvent(e) {
  const s = st();
  const n = (id) => { const o = targetOf(s, id)?.owner; return o ? `<span class="p${o}">${name(id)}</span>` : name(id); };   // mech names in the colour of their player
  const vp = e.vp ? ` · ${pl(e.vp.player)} +${e.vp.points} VP ${vpIcon(e.vp.player)}${e.vp.mark ? ' (включая +1 за MARK)' : ''}` : '';
  const t = {
    activation_started: () => {
      const pilot = s.pilots?.[e.pilotId];
      const detail = pilot ? ` (Пилот ${esc(pilot.name)} ${'★'.repeat(pilot.skill)})` : '';
      const activation = `▶ ${n(e.mechId)} активируется${detail}`;
      const conquest = e.vp?.conquest ?? e.conquestBlocked?.conquest;
      if (!conquest) return activation + vp;
      const objective = conquest === 'point' ? 'за точку CP' : 'за контроль зоны';
      if (e.conquestBlocked) {
        const reason = e.conquestBlocked.reason === 'adjacent' ? 'в соседнем гексе вражеский мех' : 'в зоне есть вражеский мех';
        return `${activation} · 0 VP ${objective} (${reason})`;
      }
      return `${activation}${vp} ${objective}`;
    },
    pilot_fate: () => `👤 пилот ${esc(e.name)}${e.random ? ' (случайный из руки — мех ещё не активировался)' : ''} ${e.fate === 'dead' ? '<b>погиб</b> вместе с мехом' : 'выбыл из боя — <b>в резерве</b>'} (${n(e.mechId)})`,
    pilot_roll: () => `🎲 ${e.dice.map((d) => mini(d.color + (d.evade ? '_e' : ''), d.color)).join('')}${e.mustDiscard ? ` (сбросить ${e.mustDiscard})` : ''}`,
    moved: () => `${n(e.mechId)} шаг (цена ${e.cost})`, turned: () => `${n(e.mechId)} поворот`, jumped: () => `⇧ ${n(e.mechId)} ${e.inPlace ? 'прыжок на месте' : 'прыжок'}`,
    attack: () => `💥 ${n(e.attackerId)} → ${n(e.targetId)} [${esc(wname(wtype(s.mechs[e.attackerId], e.weapon)))}] дист ${e.dist} (${e.band}) ${weaponMinis(e.faces)} ${e.miss ? 'ПРОМАХ' : 'урон ' + e.damage + (e.unblockable ? '+' + e.unblockable : '')}`,
    attack_rolled: () => `🎲 ${n(e.attackerId)}: ${e.shots.map((x) => `[${esc(wname(wtype(s.mechs[e.attackerId], x.weapon)))}] ${weaponMinis(x.rolls)}`).join(' ')} — можно корректировать`, rerolled: () => `↻ переброс → ${weaponMinis(e.rolls)}`,
    ignored_evade: () => `◇ игнор evade (всего ${e.total})`, masc: () => `${n(e.mechId)}: MASC — 2 ДД, +1 тепло`, mass_activation: () => `${n(e.mechId)}: массовая активация (${e.color}) — орудий ${e.weapons.length}${e.extraHeat ? `, штраф +${e.extraHeat} тепла` : ''}`, tc_used: () => `TC: смена типа действия атаки`,
    cc_used: () => `CC (${n(e.ccMechId)}): куб заменён для корректировки${e.extraHeat ? ', +1 тепло' : ''}`, tc_reroll: () => `TC: переброс куба урона №${e.index + 1}`,
    armor: () => { const c = CLASSES[s.mechs[e.targetId].cls].armor;
      const extra = e.blueAbsorbed ? ` · CATAPHRACT поглощает ${e.blueAbsorbed} ${ROLL_ARMOR}` : e.rollBonus ? ` · CATAPHRACT +${e.rollBonus} ${ROLL_ARMOR}` : '';
      return e.faces.length ? `🛡 ${n(e.targetId)} (${e.rear ? 'тыл' : 'фронт'}) ${e.faces.map((f, k) => mini(ARMOR_IMG(f), '', e.rolls[k] < c[f].v ? 'mini dim' : 'mini')).join('')}${extra} поглощено ${e.absorbed}${e.bonusArmor ? ` (в т.ч. бонус ${e.bonusArmor})` : ''}, прошло ${e.through}`
        : `🛡 ${n(e.targetId)}: бонус брони ${e.bonusArmor}${extra}, прошло ${e.through}`; },
    decision_required: () => e.kind === 'os' ? `⚠ ${pl(e.player, 'игрок')}: Omni Shield — активировать до броска брони?` : e.kind === 'turn_target' ? `⚠ ${pl(e.player, 'игрок')}: поворот цели (до ${e.turns} × 60°)` : e.kind === 'tc_reroll' ? `⚠ ${pl(e.player, 'игрок')}: TC — переброс куба урона?` : `⚠ ${pl(e.player, 'игрок')}: катапульта или принять ${e.dice} куб. урона`,
    damage_roll: () => {
      const groups = Object.entries(e.counts).map(([face, count]) => `${count}&nbsp;${mini(DMG_IMG[face], FACE[face])}`);
      return `<b>${n(e.mechId)} получает повреждения</b>: ${groups.join(' · ')}`;
    },
    destroyed: () => `☠ ${n(e.mechId)} уничтожен${vp}`, ejected: () => `🪂 ${n(e.mechId)} катапультировался`,
    disabled: () => `✖ ${n(e.mechId)} выведен из строя${vp}`, detonation_hit: () => `🔥 детонация → ${n(e.targetId)}: ${weaponMinis({ missile: e.faces ?? [] })} урон ${e.damage}`,
    detonation_cover: () => `🛡 Защита гекса цели ${n(e.targetId)} поглотила ${e.cut} урона от взрыва (укрытие ${e.cover}${e.terrainArmor ? `, местность +${e.terrainArmor}` : ''})`,
    cover_cut: () => `🧱 укрытие ${e.cover} на линии: ракеты залпа теряют −${e.cut} урона`,
    evade_cut: () => `🌀 evade цели (${e.sub.toUpperCase()}): ${mini('tok_evade', 'evade', 'pi')}${e.tokens}${e.ignored ? `, проигнорировано ${e.ignored}` : ''} → −${e.cut} урона ракет залпа`,
    ams: () => `🛰 AMS цели (${e.sub.toUpperCase()}): ${weaponMinis({ ballistic: e.faces })} −${e.cut} урона ракет`,
    target_turned: () => e.steps ? `↻ ${n(e.mechId)} повёрнут: ${e.flip ? '180°' : e.steps * 60 + '°'}${e.unblockable ? `, +${e.unblockable} неблокируемого урона` : ''}` : `${n(e.mechId)} не повёрнут`,
    star: () => `★ ${pl(e.player, 'игрок')} получает звезду: <b>${XP_RU[e.kind]}</b> (${n(e.mechId)}), всего ${e.total}`,
    skill_attached: () => `🃏 ${n(e.mechId)} получает ${cardName(e.card)}`,
    attached_discarded: () => `🃏 ${n(e.mechId)} сбрасывает ${cardName(e.card)}`,
    arc_restricted: () => `🃏 ${n(e.mechId)} получает Target Arm Actuator до следующей атаки`,
    arc_restored: () => `🃏 ${n(e.mechId)} сбрасывает Target Arm Actuator · обычная арка восстановлена`,
    cataphract: () => `🃏 CATAPHRACT · ${n(e.mechId)} получает +${e.added} ${ROLL_ARMOR}`,
    range_shift: () => `🃏 R RANGE · ${n(e.mechId)} сдвигает дальность ракет на ${e.mode} до конца активации`,
    fortress_repair: () => `🃏 ${cardName(e.card)} · ${n(e.mechId)} снимает ${e.system === 'hit' ? '1 повреждение' : '1 уровень крита (' + SYS_RU[e.system] + ')'}`,
    fresh: () => `🃏 FRESH · ${n(e.mechId)} ${e.removed ? `снимает 1 ${mini(TOK.overheat, 'overheat', 'pi')}` : `получает 1 ${mini(TOK.cooling, 'охлаждение', 'pi')}`}`,
    skill_effect: () => `🃏 ${cardName(e.card)} · ${n(e.mechId)}: ${e.color ? `+ куб пилотирования ${mini(e.color, e.color, "pi")} (как от замены)` : `+${e.virtual} ${mini('tok_virtual_evade', 'virtual evade', 'pi')}`}`,
    skill_bought: () => `🃏 ${pl(e.player, 'игрок')} (${n(e.mechId)}) покупает навык ${cardName(e.card)} за ${e.cost} evade (свободно ${e.evadeLeft}; жетоны меха остаются)`,
    mine_placed: () => `${n(e.mechId)} ставит мину`, mine_moved: () => `${n(e.mechId)} двигает мину`,
    forest_burns: () => `🔥 лес (${e.hex.q},${e.hex.r}) загорелся — ${{ energy: 'энергетический куб 2/3 тепла', flamer: 'огнемёт', mine: 'мина: overheat', explosion: 'взрыв меха' }[e.why] ?? e.why}`,
    mine_survived: () => `Мина ${pl(e.owner, 'игрока')} уцелела · бонусная броня +${e.bonusArmor} ${ARMI} поглотила ${e.absorbed} урона${e.coverAbsorbed ? ` · укрытие поглотило ${e.coverAbsorbed}` : ''}`,
    mine_removed: () => `мина ${pl(e.owner, 'игрока')} уничтожена (${{ fire: 'сгорела в огне', shot: 'по ней попали', explosion: 'взрыв соседнего меха' }[e.why] ?? e.why})`,
    mine_detonation: () => `💥 мина ${pl(e.owner, 'игрока')} детонирует под ${n(e.targetId)}: кубы ${e.faces.map((f) => `<img class="pi" src="${img(MINE_FACE_IMG[f])}" alt="${f}">`).join(' ')}`,
    mine_effect: () => `мина → ${n(e.targetId)}: <img class="pi" src="${img(MINE_FACE_IMG[e.face])}" alt=""> ${MINE_FACE_TXT[e.face]}`,
    anchor_token: () => `${n(e.mechId)} получает ${mini(TOK.anchor, 'anchor', 'pi')} (мина), всего ${e.n}`,
    skills_expired: () => `🃏 навыки ${pl(e.player, 'игрока')} на одну активацию: ${e.cards.map(cardName).join(', ')} уходят в сброс`,
    skill_discarded: () => `🃏 навык ${cardName(e.card)} уходит в сброс`, skills_refilled: () => `🃏 трек навыков: ${e.shifted ? 'карты сдвинуты вверх' : ''}${e.dealt.length ? (e.shifted ? ', ' : '') + 'сдано ' + e.dealt.map(cardName).join(', ') : ''}`, skills_reshuffled: () => `🃏 колода пуста: сброс перемешан в новую колоду (${e.size})`,
    cooling_used: () => `🌡 ${n(e.mechId)} расходует ${mini(TOK.cooling, 'Охлаждение', 'pi')} при входе в огонь`,
    heat_control: () => {
      const token = mini(TOK.overheat, 'Жетон перегрева', 'pi');
      const factors = [];
      if (e.cooling) {
        const { sink, sinkCooling, shutdownCooling, terrain, terrainCooling } = e.cooling;
        factors.push(`охладители ${COOLER_RU[sink]} +${sinkCooling}`);
        if (shutdownCooling) factors.push(`экстренное отключение +${shutdownCooling}`);
        if (terrainCooling) factors.push(`${TNAME[terrain].toLowerCase()} +${terrainCooling}`);
      }
      const reasons = factors.length ? ` (${factors.join(', ')})` : '';
      const absorbed = Math.min(e.generated, e.capacity);
      const capacity = absorbed < e.capacity ? ` из ${e.capacity}` : '';
      const overflow = e.overflow ? `. Кубики урона за перегрев: ${e.overflow}` : '';
      return `🌡 ${n(e.mechId)}: остыл на ${e.cooled ?? 0} ${mini(TOK.cooling, 'Жетон охлаждения', 'pi')}${reasons}. За активацию получил ${e.generated} 🌡, поглощено ${absorbed}${capacity}. ${e.coolingSpent ? `Охлаждение сняло ${e.coolingSpent} ${token}. ` : ''}Штраф за перегрев: ${e.tokensAdded} ${token}${overflow}`;
    },
    overheat_token: () => `🌡 ${n(e.mechId)} получает ${mini('tok_overheat', 'overheat', 'pi')}${e.n > 1 ? ' ×' + e.n : ''} (${{ start_in_fire: 'активация в огне', enter_fire: 'вход в огонь', flamer: 'огнемёт', ignis: 'IGNIS', ga: 'GA', os: 'OS', mine: 'мина', fire_appeared: 'под ним загорелся лес' }[e.why] ?? 'вход в огонь'})`,
    ga_used: () => `⚓ ${n(e.mechId)}: GA, радиус ${e.radius} — ${mini('tok_anchor', 'anchor', 'pi')} получают: ${e.affected.map(n).join(', ')}${e.faces ? `; тепло ${e.faces.map((f) => mini(WIMG.energy(f), 'энергетический куб', 'pi')).join('')} = +${e.heat}` : ''}`, os_used: () => `🛡 ${n(e.mechId)}: Omni Shield — +1 ${ARMI}`,
    blind: () => `${n(e.mechId)} получает ${mini('tok_blind', 'blind', 'pi')}${e.added > 1 ? ' ×' + e.added : ''} (${e.why === 'mine' ? 'мина' : e.why === 'weather' ? 'пылевая буря' : 'детонация'}), всего ${e.n}`,
    blind_lost: () => `${n(e.mechId)} теряет ${mini('tok_blind', 'blind', 'pi')}${e.removed > 1 ? ' ×' + e.removed : ''} (осталось ${e.left}${e.why === 'perfectVisibility' ? ', идеальная видимость' : ''})`,
    building_hit: () => `${e.terrain === 'factory' ? '🏭' : '🏢'} ${TNAME[e.terrain ?? 'building']} (${e.hex.q},${e.hex.r}): урон ${e.damage}${e.destroyed ? ` → ${TNAME[e.becomes].toLowerCase()}` : `, осталось ${e.left}`}`,
    ram: () => `🐏 ${n(e.attackerId)} таранит ${n(e.targetId)}${e.via === 'jump' ? ' (JJ)' : ''}: урон ${e.damage}${e.extra ? ` (доп. ${e.extra})` : ''}`,
    weather: () => `☁ погода раунда ${e.round}: <b>${esc(WEATHER[e.weather].name)}</b>${e.same ? ' (не меняется)' : ''}`, weather_reshuffled: () => '☁ колода погоды перемешана из сброса',
    round_started: () => `═══ раунд ${e.round} ═══`, class_started: () => `— класс ${className(e.rank)} —`,
    game_over: () => `🏁 ${e.winner ? 'победил ' + pl(e.winner) : 'ничья'}`, emergency_shutdown: () => `${n(e.mechId)}: экстренное отключение`,
  }[e.type];
  if (t) log(t());
}
