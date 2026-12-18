import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeasonStore, ROSTER, TEAMS, SEASON_LENGTH, STORAGE_KEY } from './season.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

const victory = { homeScore: 18, awayScore: 14, made: 7, attempts: 10, threes: 4 };

test('game result persists and outside state mutations cannot alter the store', () => {
  const storage = memoryStorage();
  const store = createSeasonStore(storage);
  assert.equal(store.getNextOpponent().id, TEAMS[1].id);
  const result = store.recordGame(victory);
  assert.equal(result.wins, 1);
  assert.equal(result.credits, 4);
  result.roster[0].shooting = 1;
  result.history[0].homeScore = 0;
  assert.equal(store.getState().roster[0].shooting, ROSTER[0].shooting);
  assert.equal(store.getState().history[0].homeScore, 18);
  assert.deepEqual(createSeasonStore(storage).getState(), store.getState());
  assert.equal(store.getNextOpponent().id, TEAMS[2].id);
});

test('full league advances five rounds with balanced deterministic standings', () => {
  const storage = memoryStorage();
  const store = createSeasonStore(storage);
  assert.throws(() => store.nextSeason());
  for (let game = 0; game < SEASON_LENGTH; game++) {
    store.recordGame(game % 2 === 0 ? victory : { ...victory, homeScore: 12 });
    const standings = store.getStandings();
    assert.ok(standings.every(row => row.wins + row.losses === game + 1));
    assert.equal(standings.reduce((total, row) => total + row.wins, 0), (game + 1) * 3);
    assert.deepEqual(createSeasonStore(storage).getStandings(), standings);
  }
  assert.equal(store.getState().completed, true);
  assert.equal(store.getNextOpponent(), null);
  assert.throws(() => store.recordGame(victory));
  const user = store.getStandings().find(row => row.isUser);
  assert.equal(user.wins, 3);
  assert.equal(user.losses, 2);
  const credits = store.getState().credits;
  const next = store.nextSeason();
  assert.equal(next.season, 2);
  assert.equal(next.gameIndex, 0);
  assert.equal(next.history.length, 5);
  assert.equal(next.credits, credits);
  assert.equal(store.getNextOpponent().id, TEAMS[1].id);
  assert.ok(store.getStandings().every(row => row.wins === 0 && row.losses === 0));
  assert.deepEqual(createSeasonStore(storage).getState(), next);
});

test('bad saved data and unavailable storage recover to a playable season', () => {
  for (const value of ['{broken', 'null', '{}', JSON.stringify({ ...createSeasonStore(null).getState(), gameIndex: 3 }), JSON.stringify({ ...createSeasonStore(null).getState(), roster: [] })]) {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, value);
    assert.deepEqual(createSeasonStore(storage).getState(), createSeasonStore(null).getState());
  }
  const store = createSeasonStore({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } });
  assert.equal(store.recordGame(victory).wins, 1);
});

test('training spends credits, enforces limits, and persists across seasons', () => {
  const storage = memoryStorage();
  const store = createSeasonStore(storage);
  const result = store.upgradePlayer(0, 'shooting');
  assert.equal(result.roster[0].shooting, 5);
  assert.equal(result.credits, 0);
  assert.throws(() => store.upgradePlayer(0, 'shooting'));
  assert.throws(() => store.upgradePlayer(0, 'defense'));
  assert.throws(() => store.upgradePlayer(5, 'speed'));
  assert.throws(() => store.upgradePlayer(0, 'name'));
  for (let i = 0; i < SEASON_LENGTH; i++) store.recordGame(victory);
  store.nextSeason();
  assert.equal(createSeasonStore(storage).getState().roster[0].shooting, 5);
  assert.deepEqual(store.reset(), createSeasonStore(null).getState());
});

test('invalid results do not advance or modify the season', () => {
  const store = createSeasonStore(null);
  const before = store.getState();
  for (const result of [undefined, { homeScore: 1, awayScore: 1 }, { homeScore: -1, awayScore: 2 }, { homeScore: 1.5, awayScore: 2 }, { ...victory, attempts: 3 }, { ...victory, threes: 8 }]) {
    assert.throws(() => store.recordGame(result));
    assert.deepEqual(store.getState(), before);
  }
});
