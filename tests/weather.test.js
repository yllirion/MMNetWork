import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, createGame } from '../core/engine.js';
import { validateAttack, volleyBreakdown } from '../core/attack.js';
import { WEAPONS } from '../core/data/weapons.js';
import { evadeOf } from '../core/state.js';
import { heatGenerated } from '../core/heat.js';
import { WEATHER, weatherRoundStart } from '../core/weather.js';
import { game, mech, playWith } from './helpers.js';

const pair = (weather) => game([mech('a1', 1, 'medium', 6, 8), mech('b1', 2, 'medium', 10, 8, { facing: 3 })], { weather });

test('weather deck: 25 cards, one weather is drawn at the start; a new card every round; the discard is reshuffled', () => {
  const s = createGame({ seed: 3, mechs: [mech('a1', 1, 'light', 6, 8), mech('b1', 2, 'light', 10, 8)] });
  assert.equal(Object.values(WEATHER).reduce((a, w) => a + w.count, 0), 25);
  assert.equal(s.weather.deck.length + s.weather.discard.length + (s.weather.card ? 1 : 0), 25);
  assert.ok(WEATHER[s.weather.current] && s.weather.current !== 'same');
  // play 30 rounds of shutdowns: the deck never breaks, every weather is a real one
  let st = s; const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const m = Object.values(st.mechs).find((x) => x.owner === st.turn.player && !x.activated);
    let r = apply(st, { type: 'ACTIVATE', player: st.turn.player, mechId: m.id, then: 'shutdown' }); assert.ok(r.ok, r.error); st = r.state;
    if (st.activation) { r = apply(st, { type: 'END_ACTIVATION', player: st.turn.player }); if (r.ok) st = r.state; }
    seen.add(st.weather.current);
    assert.equal(st.weather.deck.length + st.weather.discard.length + (st.weather.card ? 1 : 0), 25);
  }
  assert.ok(st.round > 20); assert.ok(!seen.has('same')); assert.ok(seen.size >= 3);
});

test('opening redraw discards consecutive no-change cards and applies only the final weather', () => {
  const s = pair('normal');
  s.weather = { deck: ['normal', 'same', 'dust', 'same', 'same'], discard: [], current: 'normal', card: null };
  weatherRoundStart(s, null, []);
  assert.equal(s.weather.card, 'dust');
  assert.equal(s.weather.current, 'dust');
  assert.deepEqual(s.weather.discard, ['same', 'same']);
  assert.deepEqual(s.weather.deck, ['normal', 'same']);
  assert.equal(s.mechs.a1.blind, 2);

  s.round++;
  weatherRoundStart(s, null, []);
  assert.equal(s.weather.card, 'dust');
  assert.deepEqual(s.weather.deck, ['normal']);
  assert.deepEqual(s.weather.discard, ['same', 'same', 'same']);
  assert.equal(s.mechs.a1.blind, 4);
});

test('heat storm +2 and fog −1 heat in every activation', () => {
  for (const [w, d] of [['heatstorm', 2], ['fog', -1], ['normal', 0]]) {
    const s = playWith(pair(w), apply, 1, 'a1', ['laser']);
    assert.equal(heatGenerated(s.activation), Math.max(0, d), w);
  }
});

test('thunderstorm: every mech has one more virtual evade', () => {
  assert.equal(evadeOf(pair('storm').mechs.b1).virtual, evadeOf(pair('normal').mechs.b1).virtual + 1);
});

test('fog and dust storm: every attack goes through fire (lasers −1 range); dust storm gives 2 blind tokens at the round start', () => {
  for (const w of ['fog', 'dust']) {
    const s = pair(w), L = validateAttack(s, s.mechs.a1, s.mechs.b1, WEAPONS.laser_l);
    assert.equal(L.los.fireHexes, 1, w);
    assert.equal(L.maxRange, (w === 'dust' ? WEAPONS.laser_l.maxRange - 4 : WEAPONS.laser_l.maxRange) - 1, w);
  }
  assert.equal(pair('dust').mechs.a1.blind, 2);
});

test('perfect visibility ignores one relevant miss mark per ballistic weapon', () => {
  const s = playWith(pair('perfectVisibility'), apply, 1, 'a1', []);
  const shots = [
    ['ac5', [1, 2], 4], ['ac5', [1, 3], 4], ['ac5', [1, 1], 4],
    ['ac5', [1, 2], 7], ['gauss', [2, 2], 4], ['lppc', [1], 4],
  ];
  s.mechs.a1.weapons = shots.map(([type], id) => ({ type, id }));
  s.activation.attack = { attackerId: 'a1', targetId: 'b1', ams: {}, shots: shots.map(([type, ballistic, dist], wid) => ({
    wid, dist, fireHexes: 0, rolls: type === 'lppc' ? { ballistic, energy: [0] } : { ballistic },
  })) };
  const results = () => volleyBreakdown(s).results.map((r) => r.ev.miss);
  assert.deepEqual(results(), [false, false, true, true, false, true]);
  assert.deepEqual(volleyBreakdown(s).results.map(r => r.ev.missIndex), [-1, -1, 1, 1, -1, 0]);
  s.weather.current = 'normal';
  assert.deepEqual(results(), [true, true, true, true, true, true]);
});

test('dust grants only the remaining blind tokens up to four', () => {
  const s = pair('dust');
  s.mechs.a1.blind = 3;
  s.mechs.b1.blind = 4;
  const events = [];
  weatherRoundStart(s, null, events);
  assert.equal(s.mechs.a1.blind, 4);
  assert.equal(s.mechs.b1.blind, 4);
  assert.deepEqual(events.filter(e => e.type === 'blind').map(e => [e.mechId, e.added]), [['a1', 1]]);
});

test('drawing perfect visibility clears all blind tokens on both teams, even on consecutive draws', () => {
  const s = pair('normal'), a = s.mechs.a1, b = s.mechs.b1;
  s.weather = { deck: ['perfectVisibility', 'same', 'perfectVisibility'], discard: [], current: 'dust', card: 'dust' };
  a.blind = 4;
  b.blind = 2;
  b.status = 'disabled';
  const events = [];
  weatherRoundStart(s, null, events);
  assert.deepEqual([a.blind, b.blind], [0, 0]);
  assert.deepEqual(events.filter(e => e.type === 'blind_lost').map(e => e.removed), [4, 2]);

  a.blind = 3; // New tokens can still be gained while visibility is perfect.
  s.round++;
  weatherRoundStart(s, null, []);
  assert.equal(a.blind, 3); // Drawing 'same' keeps the weather without triggering the discard.
  s.round++;
  weatherRoundStart(s, null, []);
  assert.equal(a.blind, 0);
});
