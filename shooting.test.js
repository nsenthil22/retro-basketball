import test from 'node:test';
import assert from 'node:assert/strict';
import { getShotProfile } from './shooting.js';
import { BasketballGame } from './game.js';

const rim = { x: 852, y: 260 };
const profile = (range = 230, options = {}) => getShotProfile({ shooter: { x: rim.x - range, y: rim.y, shooting: 3 }, rim, difficulty: 'pro', ...options });

test('open shots have basketball-like odds and range has no accuracy cliff', () => {
  assert.equal(profile(60).chance, 0.78);
  assert.equal(profile(150).chance, 0.59);
  assert.equal(profile(230).chance, 0.42);
  assert.equal(profile(300).chance, 0.29);
  let last = profile(0).chance;
  for (let range = 1; range <= 800; range++) {
    const chance = profile(range).chance;
    assert.ok(chance <= last && last - chance < 0.01, `range ${range}`);
    last = chance;
  }
  assert.equal(profile(202).points, 2);
  assert.equal(profile(202.001).points, 3);
  assert.ok(Math.abs(profile(202).chance - profile(202.001).chance) < 0.0001);
});

test('good timing, shooter skill, difficulty, and defensive spacing all matter', () => {
  const open = profile();
  assert.ok(open.chance > profile(230, { charge: 0.45 }).chance * 2);
  assert.ok(open.chance > profile(230, { charge: 1 }).chance * 2);
  const skilled = profile(230, { shooter: { x: 622, y: 260, shooting: 5 } });
  assert.ok(skilled.chance > open.chance);
  assert.ok(profile(230, { difficulty: 'rookie' }).chance > open.chance);
  assert.ok(profile(230, { difficulty: 'allstar' }).chance < open.chance);
  const defended = profile(230, { defenders: [{ x: 677, y: 260 }] });
  const smothered = profile(230, { defenders: [{ x: 642, y: 260 }] });
  const behind = profile(230, { defenders: [{ x: 567, y: 260 }] });
  assert.equal(defended.quality, 'CONTESTED');
  assert.equal(smothered.quality, 'SMOTHERED');
  assert.ok(open.chance > behind.chance && behind.chance > defended.chance && defended.chance > smothered.chance);
  assert.ok(profile(230, { defenders: [{ x: 677, y: 260 }, { x: 670, y: 270 }] }).chance < defended.chance);
});

test('crossing under the rim cannot evade a close defender', () => {
  const defenders = [{ x: 838, y: 260 }];
  const left = profile(1, { defenders });
  const right = profile(-1, { defenders });
  assert.equal(left.contest, right.contest);
  assert.equal(left.chance, right.chance);
});

test('all reachable shot profiles are finite and neither guaranteed nor impossible', () => {
  for (const range of [0, 20, 60, 150, 202, 230, 300, 500, 800]) {
    for (const shooting of [1, 3, 5]) for (const charge of [0, 0.5, 0.67, 0.755, 0.84, 1]) {
      const shot = profile(range, { shooter: { x: 852 - range, y: 260, shooting }, charge, difficulty: 'rookie' });
      assert.ok(Number.isFinite(shot.chance) && shot.chance >= 0.02 && shot.chance <= 0.94);
    }
  }
});

function gameHarness(range) {
  const game = Object.create(BasketballGame.prototype);
  Object.assign(game, { players: [{ x: 852 - range, y: 260, shooting: 5 }], selected: 0, defenders: [], charge: 0.755, charging: true, attempts: 0, made: 0, threes: 0, homeScore: 0, floaters: [], particles: [], difficulty: 'rookie', _sound() {}, _emit() {}, _event() {} });
  return game;
}

test('the engine uses one probability roll: green threes AND dunks can miss', t => {
  let rolls = 0;
  t.mock.method(Math, 'random', () => { rolls++; return 0.999; });
  for (const range of [230, 30]) {
    const game = gameHarness(range);
    game._shoot();
    assert.equal(game.ball.made, false);
    assert.equal(game.ball.perfect, true);
    assert.equal(game.ball.dunk, range === 30);
    assert.equal(game.attempts, 1);
    game._resolveShot();
    assert.equal(game.homeScore, 0);
    assert.equal(game.made, 0);
    assert.equal(game.message, 'GOOD LOOK · DIDN’T FALL. KEEP SHOOTING.');
  }
  assert.equal(rolls, 2);
});

test('made shots still award the right points and update shooting statistics', t => {
  t.mock.method(Math, 'random', () => 0);
  for (const range of [30, 230]) {
    const game = gameHarness(range);
    game._shoot();
    game._resolveShot();
    assert.equal(game.homeScore, range === 30 ? 2 : 3);
    assert.equal(game.made, 1);
    assert.equal(game.threes, range === 30 ? 0 : 1);
  }
});

test('a reproducible population of actual green shots matches their make probability', t => {
  let state = 825;
  t.mock.method(Math, 'random', () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; });
  const sampleCount = 10000;
  for (const range of [60, 150, 230, 300]) {
    const game = gameHarness(range);
    let makes = 0;
    for (let i = 0; i < sampleCount; i++) {
      game._shoot();
      makes += Number(game.ball.made);
      game.floaters.length = 0;
    }
    assert.ok(Math.abs(makes / sampleCount - game.lastShot.chance) < 0.02, `range ${range}: ${makes / sampleCount} vs ${game.lastShot.chance}`);
  }
});
