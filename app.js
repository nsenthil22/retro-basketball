import { BasketballGame } from './game.js';
import { TEAMS, SEASON_LENGTH, createSeasonStore } from './season.js';

const $ = id => document.getElementById(id);
const store = createSeasonStore();
// Keep touch input inside the arena so it remains available in full screen.
$('arena').append(document.querySelector('.touch-controls'));
const home = TEAMS[0];
const pad = number => String(number).padStart(2, '0');
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const arrow = '<svg><use href="#i-arrow"/></svg>';
let game;
let practice = false;
let active = false;
let recorded = false;
let lastPhase = 'ready';
let currentOpponent = store.getNextOpponent() || TEAMS[1];
let toastTimer;
let muted = true;
try { muted = localStorage.getItem('retro-basketball-muted') !== 'false'; const difficulty = localStorage.getItem('retro-basketball-difficulty'); if (['rookie', 'pro', 'allstar'].includes(difficulty)) $('difficulty').value = difficulty; } catch {}

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3100);
}

function crest(team) { return team.id === 'oak' || team.id === 'por' ? 'oak' : team.id === 'bkn' || team.id === 'mia' ? 'tempo' : 'star'; }

function updateOpponentScoreboard() {
  $('away-city').textContent = currentOpponent.city.toUpperCase();
  $('away-short').textContent = currentOpponent.short;
  $('away-crest').style.color = currentOpponent.color;
  $('away-crest').innerHTML = `<svg><use href="#i-${crest(currentOpponent)}"/></svg>`;
}

function syncSeason() {
  const state = store.getState();
  const next = store.getNextOpponent() || TEAMS[1];
  $('season-tag').textContent = `SEASON ${pad(state.season)}`;
  $('hero-record').textContent = `${state.wins} W — ${state.losses} L`;
  $('hero-week').textContent = state.completed ? 'Season complete' : state.gameIndex === 0 ? 'Opening night' : `Week ${state.gameIndex + 1} of ${SEASON_LENGTH}`;
  $('matchup-label').textContent = state.completed ? 'NEXT SEASON' : 'UP NEXT';
  $('matchup-week').textContent = `${pad(state.completed ? 1 : state.gameIndex + 1)} / ${pad(SEASON_LENGTH)}`;
  $('matchup-crest').style.color = next.color;
  $('matchup-crest').innerHTML = `<svg><use href="#i-${crest(next)}"/></svg>`;
  $('matchup-away').innerHTML = `${escape(next.city.toUpperCase())}<span>${escape(next.shortName.toUpperCase())}</span>`;
  $('league-season-number').textContent = pad(state.season);
  $('credit-count').textContent = state.credits;
  renderRoster();
  renderLeague();
}

function showOverlay(html) { $('overlay-content').innerHTML = html; $('game-overlay').hidden = false; }

function showReady() {
  const state = store.getState();
  const champion = state.completed && store.getStandings()[0].isUser;
  showOverlay(`<span class="eyebrow">${state.completed ? `SEASON ${pad(state.season)} IN THE BOOKS` : 'THE SEASON STARTS HERE'}</span><h2>${state.completed ? champion ? 'RAISE THE BANNER.' : 'RUN IT BACK.' : 'LET’S PLAY BALL.'}</h2><p>${state.completed ? `${state.wins} wins. ${state.losses} losses. A new chapter awaits.` : 'Three players. One court. All you.'}</p><button class="primary-button" id="start-button">${state.completed ? 'NEXT SEASON' : 'TIP OFF'} ${arrow}</button><span class="overlay-note">4 quarters · 3 minutes · endless buckets</span>`);
  $('start-button').addEventListener('click', () => beginGame());
}

function onUpdate(state) {
  $('home-score').textContent = pad(state.homeScore || 0);
  $('away-score').textContent = pad(state.awayScore || 0);
  const seconds = Math.max(0, Math.ceil(state.clock ?? 45));
  $('clock').textContent = practice && active ? '∞' : `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
  $('period').textContent = state.phase === 'ready' ? 'PREGAME' : state.phase === 'finished' ? 'FINAL' : practice ? 'PRACTICE' : state.overtime ? 'OVERTIME' : `QUARTER ${state.quarter || 1}`;
  $('shot-clock').textContent = Math.max(0, Math.ceil(state.shotClock ?? 24));
  $('game-message').textContent = state.message || 'The lights are on. Your legacy is waiting.';
  $('stat-fg').innerHTML = `${state.made || 0} <em>/ ${state.attempts || 0}</em>`;
  $('stat-threes').textContent = state.threes || 0;
  $('stat-pct').innerHTML = `${state.attempts ? Math.round(state.made / state.attempts * 100) : '—'} <em>%</em>`;
  $('pause-button').disabled = !active || state.phase === 'finished' || state.phase === 'ready';
  $('pause-button').setAttribute('aria-label', state.phase === 'paused' ? 'Resume game' : 'Pause game');
  if (state.phase !== lastPhase) {
    if (state.phase === 'paused') {
      showOverlay(`<span class="eyebrow">TAKE A BREATHER</span><h2>TIME OUT.</h2><p>The court will be right here.</p><button class="primary-button" id="resume-button">BACK TO IT ${arrow}</button><button class="overlay-secondary" id="leave-button">${practice ? 'FINISH PRACTICE' : 'LEAVE GAME · RESULT WILL NOT BE SAVED'}</button>`);
      $('resume-button').addEventListener('click', resumeGame);
      $('leave-button').addEventListener('click', returnToLobby);
    } else if (state.phase === 'playing' || state.phase === 'simulating') {
      $('game-overlay').hidden = true;
    }
    lastPhase = state.phase;
  }
}

function onEnd(result) {
  active = false;
  $('difficulty').disabled = false;
  $('practice-button').disabled = false;
  $('pause-button').disabled = true;
  let credits = 0;
  if (!practice && !recorded) {
    try { store.recordGame(result); recorded = true; credits = result.homeScore > result.awayScore ? 2 : 1; } catch (error) { toast(error.message); }
  }
  syncSeason();
  const won = result.homeScore > result.awayScore;
  showOverlay(`<span class="eyebrow">${practice ? 'PUTTING IN THE WORK' : won ? 'THAT’S AN OAKLAND WIN' : 'BACK TO THE DRAWING BOARD'}</span><h2>${practice ? 'GOOD REPS.' : won ? 'ALL HEART. ALL NET.' : 'NEXT GAME IS YOURS.'}</h2><div class="result-score">${pad(result.homeScore)}<em>—</em>${pad(result.awayScore)}</div><p>${practice ? 'Find your rhythm. Then take it to the league.' : `Final score · +${credits} training ${credits === 1 ? 'credit' : 'credits'} earned`}</p><button class="primary-button" id="next-game-button">${store.getState().completed ? 'NEXT SEASON' : 'NEXT GAME'} ${arrow}</button><button class="overlay-secondary" id="result-league-button">VIEW THE STANDINGS ↗</button>`);
  $('next-game-button').addEventListener('click', () => beginGame());
  $('result-league-button').addEventListener('click', () => showView('league'));
}

function makeGame() {
  game = new BasketballGame($('game-canvas'), { onUpdate, onEnd, onEvent: () => {} });
  game.setMuted(muted);
}

function beginGame(isPractice = false) {
  if (active) { showView('court'); if (game.getState().phase === 'paused') resumeGame(); return; }
  if (!isPractice && store.getState().completed) store.nextSeason();
  practice = isPractice;
  active = true;
  recorded = false;
  currentOpponent = store.getNextOpponent() || TEAMS[1];
  updateOpponentScoreboard();
  syncSeason();
  showView('court');
  $('game-overlay').hidden = true;
  $('difficulty').disabled = true;
  $('practice-button').disabled = true;
  game.start({ home, away: currentOpponent, difficulty: $('difficulty').value, practice, roster: store.getState().roster });
  $('game-canvas').focus({ preventScroll: true });
}

function resumeGame() {
  $('game-overlay').hidden = true;
  game.resume();
  $('game-canvas').focus({ preventScroll: true });
}

function returnToLobby() {
  game.destroy();
  active = false;
  practice = false;
  lastPhase = 'ready';
  $('difficulty').disabled = false;
  $('practice-button').disabled = false;
  currentOpponent = store.getNextOpponent() || TEAMS[1];
  makeGame();
  updateOpponentScoreboard();
  showReady();
}

function showView(view) {
  if (!['court', 'roster', 'league'].includes(view)) view = 'court';
  if (view !== 'court' && active) game.pause();
  for (const name of ['court', 'roster', 'league']) $(`${name}-view`).hidden = name !== view;
  document.querySelectorAll('.nav-tab').forEach(button => {
    button.classList.toggle('active', button.dataset.view === view);
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  if (view === 'roster') renderRoster();
  if (view === 'league') renderLeague();
}

function portrait(player, index) {
  const skin = ['#ad714e', '#764c36', '#c38e65'][index];
  const light = ['#c98e65', '#996747', '#dea979'][index];
  return `<svg viewBox="0 0 64 84" aria-hidden="true"><path fill="#162a23" d="M12 79h40v5H12z"/><path fill="${skin}" d="M13 37h10v30H9V46h4m28-9h10v9h4v21H41z"/><path fill="${light}" d="M13 39h6v22h-6zm32 0h6v22h-6z"/><path fill="#9de2b6" d="M23 34h18v7h5v30H18V41h5z"/><path fill="#315d43" d="M19 41h4v29h-4zm22 0h4v29h-4z"/><path fill="#163d2c" d="M24 34h16v7H24z"/><path fill="${skin}" d="M26 27h12v11H26z"/><path fill="${light}" d="M24 10h18v17h-4v5H27v-5h-3z"/><path fill="${skin}" d="M24 15h4v14h-4zm14 9h4v5h-4z"/><path fill="#2c2823" d="M23 8h18v4h3v9h-4v-8H28v5h-5zm5 12h3v3h-3zm9 0h3v3h-3z"/><path fill="#ede2c4" d="M31 27h6v2h-6z"/><path fill="#244b35" d="M18 68h28v10H34v-5h-4v5H18z"/><path fill="#c0f6cf" d="M18 67h28v3H18z"/><text x="32" y="59" fill="#214b33" stroke="none" text-anchor="middle" font-family="monospace" font-weight="bold" font-size="17">${player.number}</text><path fill="${skin}" d="M19 78h10v6H19zm16 0h10v6H35z"/>${index === 1 ? '<path fill="#c4f5c5" d="M23 16h19v3H23z"/>' : ''}</svg>`;
}

function renderRoster() {
  const state = store.getState();
  $('credit-count').textContent = state.credits;
  $('roster-grid').innerHTML = state.roster.map((player, index) => `<article class="player-card"><div class="player-portrait" data-number="${player.number}"><span class="player-position">${player.position} · #${pad(player.number)}</span>${portrait(player, index)}</div><div class="player-content"><h2>${escape(player.name.toUpperCase())}</h2><div class="player-role">${escape(player.role.toUpperCase())}</div><p class="player-description">${escape(player.flavor)}</p>${['shooting', 'speed', 'defense'].map(attribute => `<div class="attribute"><span>${attribute[0].toUpperCase() + attribute.slice(1)}</span><span class="stars" aria-label="${player[attribute]} out of 5">${'★'.repeat(player[attribute])}<span class="empty">${'★'.repeat(5 - player[attribute])}</span></span><button class="upgrade-button" data-player="${index}" data-attribute="${attribute}" ${state.credits < 2 || player[attribute] >= 5 || active ? 'disabled' : ''} aria-label="Train ${escape(player.name)} ${attribute} for 2 credits">${player[attribute] >= 5 ? 'MAX' : '+ 2 ✦'}</button></div>`).join('')}<div class="player-bottom">${active ? 'TRAINING AVAILABLE AFTER THIS GAME' : 'OAKLAND OAKS · BUILT DIFFERENT'}</div></div></article>`).join('');
  document.querySelectorAll('.upgrade-button').forEach(button => button.addEventListener('click', () => {
    try {
      const player = state.roster[Number(button.dataset.player)];
      store.upgradePlayer(Number(button.dataset.player), button.dataset.attribute);
      renderRoster();
      toast(`${player.name} improved ${button.dataset.attribute}. Let’s put it to work.`);
    } catch (error) { toast(error.message); }
  }));
}

function renderLeague() {
  const state = store.getState();
  const standings = store.getStandings();
  $('standings-body').innerHTML = standings.map((row, index) => `<tr class="${row.isUser ? 'user-team' : ''}"><td>${pad(index + 1)}</td><td><span class="table-team"><i style="background:${row.team.color}"></i>${escape(row.team.name)}${row.isUser ? '<span class="you-badge">YOU</span>' : ''}</span></td><td>${row.wins}</td><td>${row.losses}</td><td>${row.wins + row.losses ? (row.wins / (row.wins + row.losses)).toFixed(3).replace(/^0/, '') : '—'}</td></tr>`).join('');
  const history = state.history.filter(item => item.season === state.season);
  $('schedule-list').innerHTML = TEAMS.slice(1).map((team, index) => {
    const result = history[index];
    return `<div class="schedule-row"><span class="schedule-week">${pad(index + 1)}</span><span class="schedule-team">${escape(team.name)}<small>HOME · OAKLAND ARENA</small></span>${result ? `<span class="schedule-result ${result.won ? 'win' : 'loss'}">${result.won ? 'W' : 'L'} ${result.homeScore}–${result.awayScore}</span>` : index === state.gameIndex ? '<span class="next-tag">UP NEXT</span>' : '<span class="schedule-result">—</span>'}</div>`;
  }).join('');
  $('league-play-button').innerHTML = `${active ? 'RETURN TO GAME' : state.completed ? 'START NEXT SEASON' : 'PLAY NEXT GAME'} ${arrow}`;
  $('league-subtitle').textContent = state.completed ? standings[0].isUser ? `Champions of season ${state.season}. Hang the banner, then chase another.` : `Season ${state.season} complete. Finish, learn, and come back stronger.` : 'Five games to make your mark. Finish on top to bring it home.';
}

function updateSound() {
  const label = muted ? 'Turn sound on' : 'Mute sound';
  $('sound-button').setAttribute('aria-label', label);
  $('sound-button').title = label;
  $('sound-button').innerHTML = `<svg><use href="#i-${muted ? 'mute' : 'sound'}"/></svg>`;
  game?.setMuted(muted);
}

document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
document.querySelector('.brand').addEventListener('click', event => { event.preventDefault(); showView('court'); });
$('sound-button').addEventListener('click', () => { muted = !muted; updateSound(); try { localStorage.setItem('retro-basketball-muted', String(muted)); } catch {} });
$('difficulty').addEventListener('change', () => { try { localStorage.setItem('retro-basketball-difficulty', $('difficulty').value); } catch {} });
$('practice-button').addEventListener('click', () => beginGame(true));
$('league-play-button').addEventListener('click', () => beginGame());
$('pause-button').addEventListener('click', () => { if (active) game.getState().phase === 'paused' ? resumeGame() : game.pause(); });
$('fullscreen-button').addEventListener('click', async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('arena').requestFullscreen(); }
  catch { toast('Full screen isn’t available in this browser. You can still play here.'); }
});
function openHelp() { if (active) game.pause(); $('help-dialog').showModal(); }
$('help-button').addEventListener('click', openHelp);
$('controls-help').addEventListener('click', openHelp);
$('close-help').addEventListener('click', () => $('help-dialog').close());
$('got-it-button').addEventListener('click', () => $('help-dialog').close());
$('help-dialog').addEventListener('click', event => { if (event.target === $('help-dialog')) { const r = $('help-dialog').getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) $('help-dialog').close(); } });
document.querySelectorAll('[data-action]').forEach(button => {
  button.addEventListener('pointerdown', event => { event.preventDefault(); button.setPointerCapture(event.pointerId); game.action(button.dataset.action, true); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, event => { event.preventDefault(); game.action(button.dataset.action, false); });
});

makeGame();
syncSeason();
updateOpponentScoreboard();
updateSound();
showReady();

// Read-only access to gameplay state makes browser verification and score inspection easy.
window.retroBasketball = { getState: () => game.getState(), getSeason: () => store.getState() };
