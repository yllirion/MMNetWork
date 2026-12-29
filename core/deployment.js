import { cannotOccupy } from './movement.js';
import { mechAt } from './state.js';
import { key } from './hex.js';
import { fail } from './errors.js';
import { startRound } from './round.js';
import { weatherRoundStart } from './weather.js';

export function inDeploymentZone(map, cell, side) {
  const fromEdge = side === 'left' ? cell.col : map.width - (cell.row & 1) - 1 - cell.col;
  return fromEdge < 4;
}

function teamOptions(s, player, side) {
  const free = Object.values(s.map.cells).filter(c => inDeploymentZone(s.map, c, side) && !mechAt(s, c));
  return Object.values(s.deployment.reserve).filter(m => m.owner === player)
    .map(m => ({ id: m.id, cells: free.filter(c => !cannotOccupy(s, m, c)) }));
}

// Match every remaining mech to a distinct legal hex, reserving the proposed hex first.
function canFit(options, reserved) {
  const assigned = new Map();
  function place(mech, seen) {
    for (const cell of mech.cells) {
      if (cell === reserved || seen.has(cell)) continue;
      seen.add(cell);
      const previous = assigned.get(cell);
      if (!previous || place(previous, seen)) {
        assigned.set(cell, mech);
        return true;
      }
    }
    return false;
  }
  return options.every(m => place(m, new Set()));
}

export function canDeployBothSides(s) {
  return s.players.every(p => ['left', 'right'].every(side => canFit(teamOptions(s, p, side))));
}

export function deploymentCells(s, id) {
  const player = s.turn.player, side = s.deployment?.sides?.[player];
  if (!side) return [];
  const options = teamOptions(s, player, side);
  const mech = options.find(m => m.id === id);
  if (!mech) return [];
  const rest = options.filter(m => m !== mech);
  return mech.cells.filter(c => canFit(rest, c));
}

export function beginDeployment(s, rng) {
  if (s.players.length !== 2 || s.map.width < 9) throw new Error('Deployment requires two players and separate four-hex zones');
  const reserve = s.mechs;
  for (const mech of Object.values(reserve)) mech.pos = null;
  s.mechs = {};
  s.deployment = { reserve, sides: null };
  const [first, second] = s.players;
  const counts = s.players.map(p => Object.values(reserve).filter(m => m.owner === p).length);
  const player = counts[0] === counts[1] ? s.players[rng.int(2)] : counts[0] > counts[1] ? first : second;
  s.turn = { player, rank: 0 };
  s.round = 0;
}

export function chooseDeploymentSide({ s, a }) {
  if (s.deployment.sides || !['left', 'right'].includes(a.side)) fail('Нельзя выбрать эту сторону');
  const opponent = s.players.find(p => p !== a.player);
  s.deployment.sides = { [a.player]: a.side, [opponent]: a.side === 'left' ? 'right' : 'left' };
}

export function deployMech({ s, a, rng, events }) {
  if (!Number.isInteger(a.facing) || a.facing < 0 || a.facing > 5) fail('Выбери направление меха');
  const cell = deploymentCells(s, a.mechId).find(c => a.to && key(c) === key(a.to));
  if (!cell) fail('Мех нельзя разместить в этом гексе');
  const reserve = s.deployment.reserve, m = reserve[a.mechId];
  m.pos = { q: cell.q, r: cell.r };
  m.facing = a.facing;
  s.mechs[m.id] = m;
  delete reserve[m.id];
  const remaining = Object.values(reserve);
  if (remaining.length) {
    s.turn.player = remaining.find(m => m.owner !== a.player)?.owner ?? a.player;
    return;
  }
  delete s.deployment;
  s.round = 1;
  startRound(s);
  events.push({ type: 'round_started', round: 1, ...s.turn });
  weatherRoundStart(s, rng, events);
}
