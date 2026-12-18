export const SEASON_LENGTH = 5;
export const STORAGE_KEY = 'retro-basketball-season-v1';

export const TEAMS = [
  { id: 'oak', city: 'Oakland', name: 'Oakland Oaks', shortName: 'Oaks', short: 'OAK', abbreviation: 'OAK', color: '#b7f5d0', secondary: '#184f3c' },
  { id: 'bkn', city: 'Brooklyn', name: 'Brooklyn Tempo', shortName: 'Tempo', short: 'BKN', abbreviation: 'BKN', color: '#b8a7e9', secondary: '#45376d' },
  { id: 'mia', city: 'Miami', name: 'Miami Heatwave', shortName: 'Heatwave', short: 'MIA', abbreviation: 'MIA', color: '#f6aa75', secondary: '#824523' },
  { id: 'chi', city: 'Chicago', name: 'Chicago Union', shortName: 'Union', short: 'CHI', abbreviation: 'CHI', color: '#9fc4f6', secondary: '#294b79' },
  { id: 'la', city: 'Los Angeles', name: 'Los Angeles Stars', shortName: 'Stars', short: 'LA', abbreviation: 'LA', color: '#f2d780', secondary: '#806321' },
  { id: 'por', city: 'Portland', name: 'Portland Pines', shortName: 'Pines', short: 'POR', abbreviation: 'POR', color: '#eaaacb', secondary: '#784361' },
];

export const ROSTER = [
  { id: 'carter', name: 'J. Carter', position: 'PG', number: 3, role: 'Shooter', shooting: 4, speed: 4, defense: 2, flavor: 'Cool hands. Deep range. Born for the last shot.' },
  { id: 'williams', name: 'D. Williams', position: 'SG', number: 11, role: 'Playmaker', shooting: 3, speed: 5, defense: 3, flavor: 'Sees the pass before the lane opens.' },
  { id: 'johnson', name: 'A. Johnson', position: 'C', number: 32, role: 'Rebounder', shooting: 3, speed: 2, defense: 5, flavor: 'Owns the paint. Every rebound has his name on it.' },
];

const ATTRIBUTES = ['shooting', 'speed', 'defense'];
const copy = value => JSON.parse(JSON.stringify(value));
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;

function defaultStorage() {
  try { return globalThis.localStorage; } catch { return undefined; }
}

function initialState() {
  return { season: 1, wins: 0, losses: 0, gameIndex: 0, credits: 2, completed: false, history: [], roster: copy(ROSTER) };
}

function validGame(game) {
  return game && integer(game.season, 1) && integer(game.game, 1, SEASON_LENGTH)
    && game.opponentId === TEAMS[game.game].id
    && integer(game.homeScore, 0, 999) && integer(game.awayScore, 0, 999)
    && game.homeScore !== game.awayScore && game.won === (game.homeScore > game.awayScore)
    && integer(game.made) && integer(game.attempts, game.made) && integer(game.threes, 0, game.made);
}

function restore(raw) {
  if (!raw || !integer(raw.season, 1) || !integer(raw.gameIndex, 0, SEASON_LENGTH)
    || !integer(raw.wins, 0, SEASON_LENGTH) || !integer(raw.losses, 0, SEASON_LENGTH)
    || raw.wins + raw.losses !== raw.gameIndex || !integer(raw.credits)
    || raw.completed !== (raw.gameIndex === SEASON_LENGTH) || !Array.isArray(raw.history)
    || !raw.history.every(game => validGame(game) && game.season <= raw.season)) return initialState();

  const games = raw.history.filter(game => game.season === raw.season);
  if (games.length !== raw.gameIndex || games.some((game, index) => game.game !== index + 1)
    || games.filter(game => game.won).length !== raw.wins) return initialState();

  if (!Array.isArray(raw.roster) || raw.roster.length !== ROSTER.length
    || raw.roster.some(player => !player || ATTRIBUTES.some(attribute => !integer(player[attribute], 1, 5)))) return initialState();

  return {
    season: raw.season, wins: raw.wins, losses: raw.losses, gameIndex: raw.gameIndex,
    credits: raw.credits, completed: raw.completed, history: copy(raw.history),
    roster: ROSTER.map((player, index) => ({ ...player, ...Object.fromEntries(ATTRIBUTES.map(attribute => [attribute, raw.roster[index][attribute]])) })),
  };
}

/** A five-round league: everyone plays each opponent exactly once. */
function leagueSchedule() {
  const rotation = [0, 5, 4, 3, 2, 1];
  const rounds = [];
  for (let round = 0; round < SEASON_LENGTH; round++) {
    rounds.push(Array.from({ length: 3 }, (_, index) => [rotation[index], rotation[5 - index]]));
    rotation.splice(1, 0, rotation.pop());
  }
  return rounds;
}

const SCHEDULE = leagueSchedule();

export function createSeasonStore(storage = defaultStorage()) {
  let state = initialState();
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    if (saved) state = restore(JSON.parse(saved));
  } catch { /* Storage may be blocked, full, or contain invalid JSON. */ }

  function persist() {
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* The game still works in memory. */ }
    return copy(state);
  }

  return {
    getState: () => copy(state),

    getNextOpponent: () => state.completed ? null : copy(TEAMS[state.gameIndex + 1]),

    getStandings() {
      const standings = TEAMS.map((team, index) => ({ team: copy(team), wins: 0, losses: 0, isUser: index === 0 }));
      const games = state.history.filter(game => game.season === state.season);
      for (let round = 0; round < state.gameIndex; round++) {
        for (const [first, second] of SCHEDULE[round]) {
          const firstWon = first === 0 ? games[round].won
            : ((state.season * 19 + round * 13 + first * 7 + second * 11) % 7) < 4;
          standings[firstWon ? first : second].wins++;
          standings[firstWon ? second : first].losses++;
        }
      }
      return standings.sort((a, b) => b.wins - a.wins || a.losses - b.losses || Number(b.isUser) - Number(a.isUser) || a.team.name.localeCompare(b.team.name));
    },

    recordGame({ homeScore, awayScore, made = 0, attempts = made, threes = 0 } = {}) {
      if (state.completed) throw new Error('This season is complete. Start the next season to play again.');
      if (!integer(homeScore, 0, 999) || !integer(awayScore, 0, 999) || homeScore === awayScore) {
        throw new RangeError('Game scores must be whole numbers from 0 to 999 with a winner.');
      }
      if (!integer(made) || !integer(attempts, made) || !integer(threes, 0, made)) {
        throw new RangeError('Shot statistics must be nonnegative whole numbers: threes ≤ made ≤ attempts.');
      }
      const won = homeScore > awayScore;
      const creditsEarned = won ? 2 : 1;
      state.history.push({ season: state.season, game: state.gameIndex + 1, opponentId: TEAMS[state.gameIndex + 1].id, homeScore, awayScore, won, made, attempts, threes, creditsEarned });
      state[won ? 'wins' : 'losses']++;
      state.gameIndex++;
      state.credits += creditsEarned;
      state.completed = state.gameIndex === SEASON_LENGTH;
      return persist();
    },

    nextSeason() {
      if (!state.completed) throw new Error('Finish the current season before starting a new one.');
      state.season++;
      state.wins = 0;
      state.losses = 0;
      state.gameIndex = 0;
      state.completed = false;
      return persist();
    },

    upgradePlayer(index, attribute) {
      if (!integer(index, 0, ROSTER.length - 1) || !ATTRIBUTES.includes(attribute)) throw new RangeError('Choose a player and shooting, speed, or defense.');
      if (state.roster[index][attribute] >= 5) throw new RangeError('This skill is already at its maximum.');
      if (state.credits < 2) throw new RangeError('Training requires 2 credits. Earn more by playing games.');
      state.roster[index][attribute]++;
      state.credits -= 2;
      return persist();
    },

    reset() {
      state = initialState();
      return persist();
    },
  };
}
