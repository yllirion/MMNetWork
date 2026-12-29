// Test scenario shared by the hot-seat client and the network server.
import { createGame } from '../core/engine.js';
import { offsetToAxial as ax } from '../core/hex.js';
import { mechFromBuild } from '../core/data/slots.js';
import { createMap } from '../core/state.js';
import { canDeployBothSides } from '../core/deployment.js';
import { getMap } from '../core/mapGenerator.js';
import { makeRng } from '../core/rng.js';
import { BUILDS } from './builds.js';

// ---- scenario: 4 vs 4 from the test builds, on the 17/16 map
const T = (col, row, type, cover) => ({ col, row, type, cover });
const terrain = [T(8,8,'building'),T(8,7,'factory'),T(7,9,'rock'),T(9,9,'rock'),T(8,4,'cliff'),T(8,5,'cliff'),T(8,11,'cliff'),T(8,12,'cliff'),
  T(6,6,'fire'),T(10,10,'fire'),T(5,8,'mud'),T(11,8,'mud'),T(7,12,'water'),T(9,4,'water'),T(10,12,'deepWater'),T(6,4,'deepWater'),T(6,10,'rock',1),T(10,6,'rock',1),
  T(3,6,'forest'),T(4,6,'forest'),T(3,7,'forest'),T(13,10,'forest'),T(12,10,'forest'),T(12,9,'forest'),T(6,13,'forest'),T(7,13,'forest'),T(10,3,'forest'),T(9,3,'forest')];
const mirror = (col, row) => (row & 1 ? 15 : 16) - col;               // odd rows are 16 wide
const TEAMS = [
  { owner: 1, id: 'a', picks: [['Light_Armor5_Speed2plus', 3, 14], ['Medium_Armor4_Speed1plus', 4, 11], ['Heavy_Armor3_Speed2', 4, 5], ['Assault_Armor4_Speed2', 4, 8], ['Light_Armor3_Speed1plus', 2, 11]] },
  { owner: 2, id: 'b', picks: [['Light_Armor1_Speed1plus', 3, 14], ['Medium_Armor3_SpeedX', 4, 11], ['Heavy_Armor5_SpeedX', 4, 5], ['Assault_Armor5_Speed1', 4, 8], ['Medium_Armor5_Speed1plus', 2, 8]] },
];
const terrainTypes = {
  FLAT: 'plain', WOOD: 'forest', BOULDERS: 'rock', BUILDING: 'building', CLIFF: 'cliff',
  SHALLOW_WATER: 'water', DEEP_WATER: 'deepWater', LAVA: 'fire', MUD: 'mud', FACTORY: 'factory',
  DEBRIS: 'rock', WOOD_ON_BOULDER: 'forest', WOOD_ON_DEBRIS: 'forest', DEBRIS_IN_WATER: 'water',
};
const coverSizes = { '🅛': 1, '🅜': 2, '🅗': 3, '🅐': 4 };

function randomBoard(seed) {
  const { width, height, map } = getMap(makeRng(seed).next);
  const terrain = [];
  for (const hex of map) {
    if (hex.x >= width - (hex.y & 1)) continue;
    const type = terrainTypes[hex.type?.name] ?? 'plain';
    const cover = coverSizes[hex.environmentalObj] ?? 0;
    if (type !== 'plain' || cover || hex.inConquestArea || hex.conquestPoint)
      terrain.push({ col: hex.x, row: hex.y, type, cover, inConquestArea: hex.inConquestArea, conquestPoint: hex.conquestPoint });
  }
  return { width, height, terrain };
}

export const newGameState = (seed = (Math.random() * 1e9) | 0, mapMode = 'standard', lineMode = 'legacy', deployment = false, teams = null) => {
  const mechs = [];
  if (teams) {
    deployment = true;
    for (const owner of [1, 2]) teams[owner].forEach(({ name, build }, i) => {
      const { spec } = mechFromBuild(build, { id: (owner === 1 ? 'a' : 'b') + (i + 1),
        name: name + ' · И' + owner, owner, facing: owner === 1 ? 0 : 3 });
      mechs.push(spec);
    });
  } else for (const t of TEAMS) t.picks.forEach(([file, col, row], i) => {
    const b = BUILDS[file], c = t.owner === 1 ? col : mirror(col, row);
    const { spec, unknown } = mechFromBuild(b, { id: t.id + (i + 1), owner: t.owner, pos: ax(c, row), facing: t.owner === 1 ? 0 : 3 });
    spec.name = `${b.mechClass} ${spec.armorClass}/${spec.speed} · И${t.owner}`;
    if (unknown.length) console.warn('unknown slots', file, unknown);
    mechs.push(spec);
  });
  const random = mapMode === 'random';
  for (let attempt = 0; attempt < 64; attempt++) {
    const map = random ? randomBoard(seed + attempt) : { terrain };
    const init = createGame({ seed, map, mechs, lineMode, deployment: random || deployment });
    if (init.deployment && !canDeployBothSides(init)) {
      if (random) continue;
      break;
    }
    init.holdAttack = true;
    return init;
  }
  throw new Error('Недостаточно доступных гексов для расстановки');
};

// Players may confirm independently. The room snapshot persists confirmed library IDs.
export function teamSelectionState(mapMode, lineMode) {
  const state = newGameState(undefined, 'standard', lineMode, true);
  state.deployment.reserve = {};
  state.teamSelection = { id: Date.now().toString(36) + state.seed.toString(36), mapMode, teams: {} };
  state.turn.player = 1;
  return state;
}

export function checkTeamFits(entries, mapMode) {
  // Random terrain is generated after both teams confirm. Even an empty map
  // must have room for this class mix at either edge.
  const reserve = Object.fromEntries(entries.map(({ build }, i) => [i, { id: String(i), owner: 1, cls: build.mechClass.toLowerCase() }]));
  const state = { players: [1], map: createMap(mapMode === 'standard' ? { terrain } : {}),
    mechs: {}, deployment: { reserve } };
  if (!canDeployBothSides(state)) throw new Error('Для этой команды недостаточно гексов расстановки. Уменьши состав.');
}
