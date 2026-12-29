// Immutable library entries share the SQLite database with rooms.
import { norm, parseSlots } from './core/data/slots.js';

const classes = ['Light', 'Medium', 'Heavy', 'Assault', 'Armored infantry'];
const shortText = value => typeof value === 'string' && value.length > 0 && value.length <= 100;
const numberIn = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;

function checkedBuild({ name, build } = {}) {
  if (!shortText(name?.trim?.()) || !classes.includes(build?.mechClass) || !Array.isArray(build.slots)
    || build.slots.length > 8 || !build.slots.every(shortText) || !numberIn(build.tonnage, 0.5, 100)
    || !Number.isInteger(build.heatcapacity) || !numberIn(build.heatcapacity, 0, 100)) return null;
  const infantry = build.mechClass === 'Armored infantry';
  if (!infantry && (!['1','2','3','4','5'].includes(String(build.armor)) ||
    typeof build.speed !== 'string' || !['2+','1+','X','2','1','0'].includes(norm(build.speed)))) return null;
  if (build.house != null && !shortText(build.house)) return null;
  const data = { version: build.slotModifiers ? '1.1' : '1.0', mechClass: build.mechClass,
    armor: infantry ? '' : String(build.armor), speed: infantry ? '' : build.speed,
    tonnage: build.tonnage, heatcapacity: build.heatcapacity, house: build.house ?? 'none', slots: build.slots };
  if (build.slotModifiers != null) {
    if (typeof build.slotModifiers !== 'object' || Array.isArray(build.slotModifiers)) return null;
    const mods = Object.entries(build.slotModifiers);
    if (!mods.every(([k,v]) => /^[0-7]$/.test(k) && +k < data.slots.length && Array.isArray(v) && v.length <= 8 && v.every(shortText))) return null;
    data.slotModifiers = Object.fromEntries(mods);
  }
  if (build.slotPositions != null) {
    const p = build.slotPositions;
    if (!Array.isArray(p) || p.length !== data.slots.length || !p.every((v,i) => Number.isInteger(v) && v >= 0 && v < 8 && (!i || p[i-1] < v))) return null;
    data.slotPositions = p;
  }
  if (build.tokenSettings) {
    const { size, color } = build.tokenSettings;
    if (!Number.isInteger(+size) || !numberIn(+size,100,4096) || !/^#[0-9a-f]{6}$/i.test(color)) return null;
    data.tokenSettings = { size: String(size), color };
  }
  return { name: name.trim(), build: data };
}

export function battleIssue(build) {
  if (build.mechClass === 'Armored infantry') return 'Пехота пока не поддерживается в бою';
  if (Object.values(build.slotModifiers ?? {}).some(mods => mods.length)) return 'Модификаторы оружия пока не поддерживаются в бою';
  const { unknown } = parseSlots(build.slots);
  return unknown.length ? 'Нет боевых правил для ' + unknown.join(', ') : '';
}

export async function serveBuildLibrary(req, res, store) {
  function reply(status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  try {
    if (req.method === 'GET') return reply(200, store.listBuilds().map(entry => ({ ...entry, issue: battleIssue(entry.build) })));
    if (req.method !== 'POST') return reply(405, { error: 'Метод недоступен' });
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415, { error: 'Требуется JSON' });
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 16384) return reply(413, { error: 'Слишком большой файл сборки' });
      chunks.push(chunk);
    }
    let entry;
    try { entry = checkedBuild(JSON.parse(Buffer.concat(chunks).toString())); } catch {}
    if (!entry) return reply(400, { error: 'Проверь имя, характеристики и слоты сборки (размер жетона 100–4096 px).' });
    return reply(200, { id: store.addBuild(entry) });
  } catch (error) {
    console.error('Build library error', error);
    reply(500, { error: 'Библиотека временно недоступна' });
  }
}
