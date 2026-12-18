import { getShotProfile, SWEET_SPOT } from './shooting.js';

const W = 960;
const H = 520;
const COURT = { left: 75, right: 885, top: 88, bottom: 432 };
const RIM = { x: 852, y: 260 };
const PALETTE = {
  ink: '#171d23', dark: '#222a31', mint: '#b7f5d0', orange: '#ff7648',
  cream: '#f5eddd', purple: '#9a82db', line: '#f7e4bb', wood: '#d69a61',
};
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;
const defaultHome = { name: 'Oakland Oaks', short: 'OAK', color: '#b7f5d0', secondary: '#2a6955' };
const defaultAway = { name: 'Los Angeles Stars', short: 'LA', color: '#a18ade', secondary: '#574277' };

/** A dependency-free, offense-first basketball game. All positions are in 960×520 court space. */
export class BasketballGame {
  constructor(canvas, { onUpdate = () => {}, onEnd = () => {}, onEvent = () => {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    canvas.width = W;
    canvas.height = H;
    canvas.style.touchAction = 'none';
    this.onUpdate = onUpdate;
    this.onEnd = onEnd;
    this.onEvent = onEvent;
    this.phase = 'ready';
    this.home = { ...defaultHome };
    this.away = { ...defaultAway };
    this.muted = false;
    this.keys = new Set();
    this.particles = [];
    this.floaters = [];
    this.time = 0;
    this.emitTime = 0;
    this.lastFrame = performance.now();
    this._resetStats();
    this._arrangePlayers();
    this.courtArt = this._makeCourt();
    this.listeners = [];
    this._listen(window, 'keydown', e => this._key(e, true));
    this._listen(window, 'keyup', e => this._key(e, false));
    this._listen(window, 'blur', () => this._loseFocus());
    this._listen(document, 'visibilitychange', () => { if (document.hidden) this._loseFocus(); });
    this._listen(canvas, 'pointerdown', e => this._pointer(e));
    this._listen(canvas, 'pointermove', e => { if (e.buttons) this._pointer(e); });
    this._frame = this._frame.bind(this);
    this.raf = requestAnimationFrame(this._frame);
    this._emit();
  }

  _listen(target, type, handler) {
    target.addEventListener(type, handler);
    this.listeners.push([target, type, handler]);
  }

  _resetStats() {
    this.homeScore = 0;
    this.awayScore = 0;
    this.quarter = 1;
    this.clock = 45;
    this.shotClock = 20;
    this.charge = 0;
    this.charging = false;
    this.chargeTime = 0;
    this.possessions = 0;
    this.made = 0;
    this.attempts = 0;
    this.threes = 0;
    this.overtime = false;
    this.quarterPending = false;
    this.message = 'YOUR COURT. YOUR DYNASTY.';
    this.messageTime = 0;
    this.mode = 'live';
    this.modeTime = 0;
    this.selected = 0;
    this.ball = null;
    this.target = null;
    this.shake = 0;
    this.endCalled = false;
    this.lastShot = null;
  }

  start({ home = defaultHome, away = defaultAway, difficulty = 'rookie', practice = false, roster = [] } = {}) {
    this.home = { ...defaultHome, ...home };
    this.away = { ...defaultAway, ...away };
    this.difficulty = difficulty;
    this.roster = Array.isArray(roster) ? roster.map(player => ({
      number: player.number,
      shooting: clamp(Number(player.shooting) || 3, 1, 5),
      speed: clamp(Number(player.speed) || 3, 1, 5),
      defense: clamp(Number(player.defense) || 3, 1, 5),
    })) : [];
    this.practice = Boolean(practice);
    this._resetStats();
    this.keys.clear();
    this.particles = [];
    this.floaters = [];
    this.phase = 'playing';
    this.courtArt = this._makeCourt();
    this._newPossession();
    this._say(this.practice ? 'OPEN GYM · FIND YOUR RHYTHM' : 'TIP OFF · ATTACK THE RIGHT HOOP', 3.2);
    this._audio();
    this._sound('start');
    this._emit();
  }

  pause() {
    if (!['playing', 'simulating'].includes(this.phase)) return;
    this.previousPhase = this.phase;
    this.phase = 'paused';
    this.keys.clear();
    this.charging = false;
    this.charge = 0;
    this.target = null;
    this._emit();
  }

  resume() {
    if (this.phase !== 'paused') return;
    this.phase = this.previousPhase || 'playing';
    this.lastFrame = performance.now();
    this._audio();
    this._emit();
  }

  setMuted(muted) { this.muted = Boolean(muted); }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.listeners.forEach(([target, type, handler]) => target.removeEventListener(type, handler));
    this.listeners = [];
    if (this.audioContext) this.audioContext.close().catch(() => {});
    this.phase = 'finished';
  }

  getState() {
    const player = this.players?.[this.selected];
    return {
      phase: this.phase,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      quarter: this.quarter,
      clock: Math.max(0, Math.ceil(this.clock)),
      shotClock: Math.max(0, Math.ceil(this.shotClock)),
      charge: this.charge,
      charging: this.charging,
      message: this.message,
      possessions: this.possessions,
      made: this.made,
      attempts: this.attempts,
      threes: this.threes,
      practice: this.practice || false,
      overtime: this.overtime,
      sweetSpot: [...SWEET_SPOT],
      shotChance: player ? this._shotProfile(this.charging ? this.charge : 0.755).chance : 0,
      shotQuality: player ? this._shotProfile().quality : 'OPEN',
      lastShot: this.lastShot ? { ...this.lastShot } : null,
      mode: this.mode,
      controlled: player ? { x: Math.round(player.x), y: Math.round(player.y), index: this.selected } : null,
    };
  }

  action(name, pressed = true) {
    if (name === 'pause' && pressed) {
      this.phase === 'paused' ? this.resume() : this.pause();
      return;
    }
    if (['left', 'right', 'up', 'down'].includes(name)) {
      if (pressed && this.phase === 'playing') {
        this.keys.add(name);
        this.target = null;
      } else this.keys.delete(name);
      return;
    }
    if (this.phase !== 'playing' || this.mode !== 'live') return;
    if (pressed) this._audio();
    if (name === 'shoot') {
      if (pressed && !this.charging) {
        this.charging = true;
        this.charge = 0;
        this.chargeTime = 0;
        this.target = null;
        this._emit();
      } else if (!pressed && this.charging) this._shoot();
    }
    if (name === 'pass' && pressed && !this.charging) this._pass();
  }

  _key(event, pressed) {
    if (event.target?.matches?.('input, textarea, select, [contenteditable="true"]') || event.metaKey || event.ctrlKey || event.altKey) return;
    // The court can share a page with menus or a modal; shortcuts belong to the visible court.
    if (this.canvas.closest('[hidden]') || document.querySelector('dialog[open]')) return;
    const mapped = {
      ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
      ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
      Space: 'shoot', KeyX: 'pass', KeyP: 'pause', Escape: 'pause',
    }[event.code];
    if (!mapped || this.phase === 'ready' || this.phase === 'finished') return;
    if (mapped !== 'pause' || event.code === 'Space') event.preventDefault();
    if (pressed && event.repeat && ['shoot', 'pass', 'pause'].includes(mapped)) return;
    this.action(mapped, pressed);
  }

  _pointer(event) {
    if (this.phase !== 'playing' || this.mode !== 'live' || this.charging) return;
    event.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / W, rect.height / H);
    const offsetX = (rect.width - W * scale) / 2;
    const offsetY = (rect.height - H * scale) / 2;
    this.target = {
      x: clamp((event.clientX - rect.left - offsetX) / scale, COURT.left + 20, COURT.right - 30),
      y: clamp((event.clientY - rect.top - offsetY) / scale, COURT.top + 25, COURT.bottom - 20),
    };
    this._audio();
    if (event.type === 'pointerdown') this.canvas.setPointerCapture?.(event.pointerId);
  }

  _loseFocus() {
    this.keys.clear();
    this.target = null;
    if (['playing', 'simulating'].includes(this.phase)) this.pause();
  }

  _arrangePlayers() {
    this.selected = 0;
    this.players = [
      { x: 550, y: 262, number: '01', skin: '#b8754e', hair: '#352821', anim: 0, speed: 0, home: true },
      { x: 710, y: 142, number: '07', skin: '#e2ac81', hair: '#563b2a', anim: 2, speed: 0, home: true },
      { x: 702, y: 378, number: '23', skin: '#875434', hair: '#262226', anim: 4, speed: 0, home: true },
    ];
    this.players.forEach((player, index) => {
      const stats = this.roster?.[index];
      player.shooting = stats?.shooting || 3;
      player.runSpeed = 144 + (stats?.speed || 3) * 10;
      if (stats?.number != null) player.number = String(stats.number).padStart(2, '0');
    });
    this.defenders = [
      { x: 647, y: 262, number: '11', skin: '#d7956c', hair: '#302b29', anim: 1, speed: 0, home: false },
      { x: 757, y: 160, number: '04', skin: '#825438', hair: '#262226', anim: 3, speed: 0, home: false },
      { x: 770, y: 365, number: '32', skin: '#e0b28d', hair: '#634231', anim: 5, speed: 0, home: false },
    ];
  }

  _newPossession() {
    this._arrangePlayers();
    this.phase = 'playing';
    this.mode = 'live';
    this.modeTime = 0;
    this.shotClock = 20;
    this.charging = false;
    this.charge = 0;
    this.ball = null;
    this.target = null;
    this.possessions++;
    if (this.possessions > 1) this._say('YOUR BALL · MAKE IT COUNT', 1.8);
    this._emit();
  }

  _pass() {
    const from = this.players[this.selected];
    const next = (this.selected + 1) % 3;
    const to = this.players[next];
    this.ball = { x: from.x + 12, y: from.y - 17, from: { x: from.x + 12, y: from.y - 17 }, to: { x: to.x, y: to.y - 17 }, progress: 0, duration: Math.max(0.24, distance(from, to) / 850), next };
    this.mode = 'passing';
    this.target = null;
    this._sound('pass');
    this._say('SWING IT', 0.7);
  }

  _shotProfile(charge = this.charge) {
    return getShotProfile({ shooter: this.players[this.selected], defenders: this.defenders, rim: RIM, charge, difficulty: this.difficulty });
  }

  _shoot() {
    const player = this.players[this.selected];
    this.charging = false;
    this.attempts++;
    this.target = null;
    const profile = this._shotProfile();
    const { distance: dist, chance, perfect, points, dunk, timingLabel, quality, missMessage } = profile;
    const made = Math.random() < chance;
    this.lastShot = { chance, quality, timingLabel, points, made };
    this._say(`${dunk ? 'AT THE RIM' : timingLabel} · ${quality} · ${Math.round(chance * 100)}%`, 1.5);
    this.floaters.push({ x: player.x, y: player.y - 62, text: dunk ? 'AT THE RIM' : perfect ? 'GOOD RELEASE' : this.charge < SWEET_SPOT[0] ? 'EARLY' : 'LATE', color: perfect ? PALETTE.mint : PALETTE.cream, life: 1.4, maxLife: 1.4 });
    this.ball = {
      x: player.x + 9, y: player.y - 31,
      from: { x: player.x + 9, y: player.y - 31 },
      to: { x: RIM.x, y: RIM.y - 8 },
      progress: 0, duration: dunk ? 0.44 : clamp(dist / 380, 0.66, 1.18),
      arc: dunk ? 36 : clamp(dist * 0.27, 48, 108), made, points, perfect, dunk, missMessage,
    };
    this.mode = 'shooting';
    this._sound('shoot');
    this._emit();
  }

  _resolveShot() {
    const shot = this.ball;
    this.mode = 'result';
    this.modeTime = 0;
    if (shot.made) {
      this.homeScore += shot.points;
      this.made++;
      if (shot.points === 3) this.threes++;
      const message = shot.dunk ? 'BOOM SHAKALAKA! +2' : shot.points === 3 ? 'FROM DOWNTOWN! +3' : 'BUCKET! +2';
      this._say(message, 2.0);
      this._event('score', message);
      this.floaters.push({ x: RIM.x - 18, y: RIM.y - 35, text: `+${shot.points}`, color: PALETTE.mint, life: 1.4, maxLife: 1.4 });
      for (let i = 0; i < 22; i++) this.particles.push({ x: RIM.x, y: RIM.y - 10, vx: (Math.random() - 0.5) * 145, vy: -40 - Math.random() * 120, life: 0.65 + Math.random() * 0.5, color: [PALETTE.mint, PALETTE.cream, PALETTE.orange][i % 3] });
      this.shake = shot.dunk ? 0.3 : 0.13;
      this._sound('score');
    } else {
      this._say(shot.missMessage, 2.2);
      this._event('miss', shot.missMessage);
      this._sound('miss');
    }
    this._emit();
  }

  _startOpponent() {
    if (this.practice) { this._newPossession(); return; }
    if (this.quarterPending) { this._advanceQuarter(); return; }
    if (this.overtime && this.homeScore !== this.awayScore) { this._finish(); return; }
    this.phase = 'simulating';
    this.mode = 'opponent';
    this.modeTime = 0;
    this.ball = null;
    this.opponentScored = false;
    const averageDefense = this.roster?.length ? this.roster.reduce((sum, player) => sum + player.defense, 0) / this.roster.length : 3;
    this.opponentMake = Math.random() < (this.difficulty === 'rookie' ? 0.44 : this.difficulty === 'pro' ? 0.56 : 0.65) - (averageDefense - 3) * 0.045;
    this.opponentPoints = Math.random() < 0.26 ? 3 : 2;
    this._say(`${this.away.short} ON THE BREAK…`, 2.5);
    this._emit();
  }

  _advanceQuarter() {
    this.quarterPending = false;
    if (this.quarter >= 4 && this.homeScore !== this.awayScore) { this._finish(); return; }
    if (this.quarter >= 4) {
      this.overtime = true;
      this.quarter = 5;
      this.clock = 0;
      this._newPossession();
      this._say('OVERTIME · NEXT BUCKET WINS', 3);
      this._event('quarter', 'Sudden death! Next bucket wins.');
    } else {
      this.quarter++;
      this.clock = 45;
      this._newPossession();
      this._say(`QUARTER ${this.quarter} · LET’S HOOP`, 2.5);
      this._event('quarter', `Quarter ${this.quarter}. Fresh clock, fresh chance.`);
    }
    this._sound('start');
    this._emit();
  }

  _finish() {
    this.phase = 'finished';
    this.keys.clear();
    this.charging = false;
    this.charge = 0;
    this.target = null;
    this._say(this.homeScore > this.awayScore ? 'THAT’S A WIN. NICE WORK, COACH.' : 'FINAL BUZZER · RUN IT BACK', 99);
    this._sound(this.homeScore > this.awayScore ? 'win' : 'buzzer');
    this._emit();
    if (!this.endCalled) {
      this.endCalled = true;
      this.onEnd(this.getState());
    }
  }

  _say(message, duration) { this.message = message; this.messageTime = duration; }
  _event(type, text) { this.onEvent({ type, text }); }
  _emit() { this.onUpdate(this.getState()); }

  _moveTowards(player, target, speed, dt) {
    const dx = target.x - player.x;
    const dy = target.y - player.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.min(dist, speed * dt);
    if (dist > 1) {
      player.x += dx / dist * step;
      player.y += dy / dist * step;
    }
    player.speed = step / Math.max(dt, 0.001);
    player.anim += dt * (player.speed > 12 ? 12 : 2);
  }

  _update(dt) {
    this.time += dt;
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 180 * dt; p.life -= dt; }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const f of this.floaters) { f.y -= dt * 23; f.life -= dt; }
    this.floaters = this.floaters.filter(f => f.life > 0);
    this.shake = Math.max(0, this.shake - dt);
    if (!['playing', 'simulating'].includes(this.phase)) return;
    this.modeTime += dt;
    this.messageTime = Math.max(0, this.messageTime - dt);
    if (!this.practice && !this.overtime && !this.quarterPending) {
      this.clock = Math.max(0, this.clock - dt);
      if (this.clock <= 0) {
        this.quarterPending = true;
        this._sound('buzzer');
        if (this.mode === 'live' || this.mode === 'passing') {
          this.charging = false;
          this.charge = 0;
          this._advanceQuarter();
          return;
        }
      }
    }
    if (this.mode === 'live') {
      if (!this.practice) this.shotClock -= dt;
      if (this.shotClock <= 0) {
        this.shotClock = 0;
        this.charging = false;
        this.charge = 0;
        this._say('SHOT CLOCK · TURNOVER', 1.4);
        this._event('turnover', 'Shot clock expired. Get a shot up within 20 seconds.');
        this._sound('buzzer');
        this.mode = 'turnover';
        this.modeTime = 0;
        this._emit();
        return;
      }
      this._updatePlayers(dt);
      if (this.charging) {
        this.chargeTime += dt;
        this.charge = clamp(this.chargeTime / 1.03, 0, 1);
        if (this.chargeTime >= 1.42) this._shoot();
      }
      if (this.messageTime === 0) {
        const look = this._shotProfile(0.755);
        this.message = this.charging ? 'GREEN BOOSTS YOUR ODDS · FIND A GOOD LOOK' : look.quality !== 'OPEN' ? 'FIND SPACE · MOVE OR PASS' : look.distance > 280 ? 'DEEP RANGE · DRIVE OR SWING THE BALL' : 'YOU’RE OPEN · TAKE YOUR SHOT';
      }
    } else if (this.mode === 'passing') {
      this.ball.progress = Math.min(1, this.ball.progress + dt / this.ball.duration);
      const t = this.ball.progress;
      this.ball.x = lerp(this.ball.from.x, this.ball.to.x, t);
      this.ball.y = lerp(this.ball.from.y, this.ball.to.y, t) - Math.sin(t * Math.PI) * 15;
      if (t >= 1) {
        this.selected = this.ball.next;
        this.ball = null;
        this.mode = 'live';
        this.modeTime = 0;
      }
    } else if (this.mode === 'shooting') {
      this.ball.progress = Math.min(1, this.ball.progress + dt / this.ball.duration);
      const t = this.ball.progress;
      this.ball.x = lerp(this.ball.from.x, this.ball.to.x, t);
      this.ball.y = lerp(this.ball.from.y, this.ball.to.y, t) - Math.sin(t * Math.PI) * this.ball.arc;
      if (t >= 1) this._resolveShot();
    } else if (this.mode === 'result') {
      if (this.ball?.made) {
        this.ball.x = RIM.x - this.modeTime * 9;
        this.ball.y = RIM.y - 8 + Math.min(26, this.modeTime * 68);
      } else if (this.ball) {
        this.ball.x = RIM.x - this.modeTime * 91;
        this.ball.y = RIM.y + Math.sin(this.modeTime * 6) * -28 + this.modeTime * 39;
      }
      if (this.modeTime > 1.15) this._startOpponent();
    } else if (this.mode === 'turnover') {
      if (this.modeTime > 1.15) this._startOpponent();
    } else if (this.mode === 'opponent') {
      this._updateOpponent(dt);
    }
  }

  _updatePlayers(dt) {
    const player = this.players[this.selected];
    let dx = Number(this.keys.has('right')) - Number(this.keys.has('left'));
    let dy = Number(this.keys.has('down')) - Number(this.keys.has('up'));
    const keyboardDist = Math.hypot(dx, dy);
    if (keyboardDist) {
      dx /= keyboardDist;
      dy /= keyboardDist;
      this._moveTowards(player, { x: player.x + dx * 100, y: player.y + dy * 100 }, this.charging ? 66 : player.runSpeed, dt);
    } else if (this.target) {
      this._moveTowards(player, this.target, player.runSpeed, dt);
      if (distance(player, this.target) < 3) this.target = null;
    } else {
      player.speed = 0;
      player.anim += dt * 2;
    }
    player.x = clamp(player.x, COURT.left + 24, COURT.right - 29);
    player.y = clamp(player.y, COURT.top + 32, COURT.bottom - 17);
    this.players.forEach((teammate, i) => {
      if (i === this.selected) return;
      const lane = i === 0 ? { x: 622, y: 260 } : i === 1 ? { x: 726, y: 143 } : { x: 712, y: 378 };
      lane.x += Math.sin(this.time * 0.65 + i * 2) * 22;
      lane.y += Math.cos(this.time * 0.74 + i * 3) * 12;
      if (distance(lane, player) < 72) lane.x -= 85;
      this._moveTowards(teammate, lane, 47, dt);
    });
    this.defenders.forEach((defender, i) => {
      const mark = this.players[i];
      const dxRim = RIM.x - mark.x;
      const dyRim = RIM.y - mark.y;
      const len = Math.hypot(dxRim, dyRim) || 1;
      const cushion = i === this.selected ? 55 : 46;
      const target = {
        x: clamp(mark.x + dxRim / len * cushion, 460, 838),
        y: clamp(mark.y + dyRim / len * cushion + Math.sin(this.time * 1.8 + i * 2) * 13, 118, 413),
      };
      const defenseSpeed = this.difficulty === 'rookie' ? 81 : this.difficulty === 'pro' ? 108 : 127;
      this._moveTowards(defender, target, defenseSpeed, dt);
      // Contact slows a drive without taking control away from the player.
      const separation = distance(defender, player);
      if (separation < 23) {
        const angle = Math.atan2(player.y - defender.y, player.x - defender.x);
        player.x = clamp(player.x + Math.cos(angle) * (23 - separation) * 0.48, COURT.left + 24, COURT.right - 29);
        player.y = clamp(player.y + Math.sin(angle) * (23 - separation) * 0.48, COURT.top + 32, COURT.bottom - 17);
      }
    });
  }

  _updateOpponent(dt) {
    this.defenders.forEach((defender, i) => this._moveTowards(defender, { x: 200 + i * 85, y: 260 + (i - 1) * 89 }, 224, dt));
    this.players.forEach((player, i) => this._moveTowards(player, { x: 305 + i * 66, y: 260 + (i - 1) * 88 }, 190, dt));
    const handler = this.defenders[0];
    if (this.modeTime < 1.6) this.ball = { x: handler.x - 13, y: handler.y - 8 + Math.sin(this.time * 17) * 7 };
    else if (this.modeTime < 2.4) {
      const t = clamp((this.modeTime - 1.6) / 0.8, 0, 1);
      this.ball = { x: lerp(200, 108, t), y: lerp(238, 252, t) - Math.sin(t * Math.PI) * 70 };
    } else if (!this.opponentScored) {
      this.opponentScored = true;
      this.ball = null;
      if (this.opponentMake) {
        this.awayScore += this.opponentPoints;
        this._say(`${this.away.short} GETS ${this.opponentPoints} · ANSWER BACK`, 1.6);
        this.floaters.push({ x: 132, y: 208, text: `+${this.opponentPoints}`, color: this.away.color, life: 1.2, maxLife: 1.2 });
        this._sound('opponent');
      } else {
        this._say('DEFENSIVE STOP · YOUR BALL', 1.6);
        this._sound('pass');
      }
      this._emit();
    }
    if (this.modeTime > 3.25) {
      if (this.overtime && this.homeScore !== this.awayScore) this._finish();
      else if (this.quarterPending) this._advanceQuarter();
      else this._newPossession();
    }
  }

  _frame(now) {
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;
    this._update(dt);
    this._render();
    this.emitTime += dt;
    if (this.emitTime >= 0.1) { this.emitTime = 0; this._emit(); }
    this.raf = requestAnimationFrame(this._frame);
  }

  _makeCourt() {
    const art = document.createElement('canvas');
    art.width = W;
    art.height = H;
    const ctx = art.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#202a30';
    ctx.fillRect(0, 0, W, H);
    // Stadium seats: a fixed seed makes the crowd feel hand-drawn and keeps it stable.
    let seed = 91278;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const shirts = ['#b7f5d0', '#698278', '#b69376', '#ea835d', '#927fbd', '#d2c6a6', '#4c6665', '#465358'];
    for (const baseline of [2, 464]) {
      for (let row = 0; row < 3; row++) {
        ctx.fillStyle = row === 0 ? '#323b3f' : '#2b3439';
        ctx.fillRect(15, baseline + row * 15 + 8, 930, 5);
        for (let x = 19; x < 944; x += 15) {
          if (rand() < 0.13 || (x > 451 && x < 500)) continue;
          const y = baseline + row * 15 + 2;
          ctx.fillStyle = shirts[Math.floor(rand() * shirts.length)];
          ctx.fillRect(x, y + 5, 9, 7);
          ctx.fillStyle = ['#b57d59', '#deaa7c', '#815b43'][Math.floor(rand() * 3)];
          ctx.fillRect(x + 2, y, 5, 5);
          ctx.fillStyle = '#2c2827';
          ctx.fillRect(x + 2, y, 5, 2);
        }
      }
    }
    // Slender stadium fascia and painted out-of-bounds apron.
    ctx.fillStyle = '#121b21';
    ctx.fillRect(0, 50, W, 23);
    ctx.fillRect(0, 448, W, 16);
    ctx.fillStyle = '#56675b';
    ctx.fillRect(38, 73, 884, 375);
    ctx.fillStyle = '#879076';
    ctx.fillRect(47, 77, 866, 366);
    ctx.fillStyle = '#b5794e';
    ctx.fillRect(62, 80, 836, 360);
    // Alternating maple boards, staggered joins, fine grain.
    const boards = ['#d59a64', '#d9a06a', '#d19a67', '#dca66f', '#d7a06a', '#d09862'];
    for (let y = 82, row = 0; y < 440; y += 18, row++) {
      ctx.fillStyle = boards[row % boards.length];
      ctx.fillRect(64, y, 832, 17);
      ctx.fillStyle = 'rgba(114,72,41,0.15)';
      ctx.fillRect(64, y + 17, 832, 1);
      for (let x = 64 + (row % 3) * 49; x < 896; x += 147) ctx.fillRect(x, y, 1, 18);
      ctx.fillStyle = 'rgba(255,224,166,0.10)';
      for (let n = 0; n < 7; n++) {
        const x = 65 + rand() * 785;
        ctx.fillRect(x, y + 5 + rand() * 7, 20 + rand() * 28, 1);
      }
    }
    ctx.fillStyle = '#bc7650';
    ctx.fillRect(COURT.left, 186, 128, 148);
    ctx.fillRect(757, 186, 128, 148);
    ctx.fillStyle = 'rgba(183,89,55,0.19)';
    ctx.fillRect(COURT.left, 186, 128, 74);
    ctx.fillRect(757, 186, 128, 74);
    ctx.strokeStyle = PALETTE.line;
    ctx.lineWidth = 2;
    ctx.strokeRect(COURT.left, COURT.top, COURT.right - COURT.left, COURT.bottom - COURT.top);
    ctx.beginPath();
    ctx.moveTo(480, COURT.top);
    ctx.lineTo(480, COURT.bottom);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(480, 260, 55, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeRect(COURT.left, 186, 128, 148);
    ctx.strokeRect(757, 186, 128, 148);
    ctx.beginPath(); ctx.arc(203, 260, 54, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(757, 260, 54, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
    ctx.save();
    ctx.setLineDash([5, 7]);
    ctx.beginPath(); ctx.arc(203, 260, 54, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(757, 260, 54, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.restore();
    const radius = 202, dy = 145, offset = Math.sqrt(radius * radius - dy * dy);
    const startAngle = Math.atan2(-dy, -offset);
    ctx.beginPath(); ctx.moveTo(COURT.right, 115); ctx.lineTo(RIM.x - offset, 115);
    ctx.arc(RIM.x, 260, radius, startAngle, -Math.PI * 2 - startAngle, true);
    ctx.lineTo(COURT.right, 405); ctx.stroke();
    const leftRim = W - RIM.x;
    ctx.beginPath(); ctx.moveTo(COURT.left, 115); ctx.lineTo(leftRim + offset, 115);
    ctx.arc(leftRim, 260, radius, Math.atan2(-dy, offset), Math.atan2(dy, offset));
    ctx.lineTo(COURT.left, 405); ctx.stroke();
    ctx.beginPath(); ctx.arc(RIM.x, 260, 30, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(leftRim, 260, 30, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    for (const x of [119, 145, 176, 784, 815, 841]) {
      ctx.fillStyle = PALETTE.line;
      ctx.fillRect(x, 180, 2, 6);
      ctx.fillRect(x, 334, 2, 6);
    }
    // Original center-court mark: an orange ball in a dark badge.
    ctx.fillStyle = 'rgba(126,81,48,0.13)';
    ctx.beginPath(); ctx.arc(482, 263, 39, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#405a4d';
    ctx.beginPath(); ctx.arc(480, 260, 38, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e9d6b2'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(480, 260, 34, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#dd8e53';
    ctx.beginPath(); ctx.arc(480, 260, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#405a4d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(456, 260); ctx.lineTo(504, 260); ctx.moveTo(480, 236); ctx.lineTo(480, 284); ctx.stroke();
    ctx.beginPath(); ctx.arc(448, 260, 39, -0.65, 0.65); ctx.stroke();
    ctx.beginPath(); ctx.arc(512, 260, 39, Math.PI - 0.65, Math.PI + 0.65); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = 'bold 9px monospace';
    ctx.fillStyle = '#c9c6ac';
    ctx.fillText('★  RETRO BASKETBALL  ★', 480, 65);
    ctx.font = 'bold 8px monospace';
    ctx.fillStyle = '#90a593';
    ctx.fillText('ALL HEART. ALL HOOPS.', 210, 65);
    ctx.fillText('EST. 1994', 755, 65);
    ctx.fillStyle = '#c4bd99';
    ctx.fillText('HOME COURT', 480, 459);
    ctx.save();
    ctx.translate(47, 260); ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#d6dfbf'; ctx.font = 'bold 11px monospace';
    ctx.fillText(this.home.short || 'HOME', 0, 0); ctx.restore();
    ctx.save();
    ctx.translate(918, 260); ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#d6dfbf'; ctx.font = 'bold 11px monospace';
    ctx.fillText('MAKE SOME NOISE', 0, 0); ctx.restore();
    // Courtside seats, scorer’s table, and bench bottles.
    ctx.fillStyle = '#202c32'; ctx.fillRect(376, 75, 72, 10); ctx.fillRect(513, 75, 72, 10);
    ctx.fillStyle = '#b7f5d0'; ctx.fillRect(399, 77, 10, 3); ctx.fillRect(536, 77, 10, 3);
    for (const x of [307, 323, 339, 608, 624, 640]) {
      ctx.fillStyle = '#344e48'; ctx.fillRect(x, 76, 12, 9);
      ctx.fillStyle = '#83a097'; ctx.fillRect(x + 2, 76, 8, 2);
    }
    return art;
  }

  _render() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (this.shake > 0) ctx.translate(Math.sin(this.time * 130) * this.shake * 8, Math.cos(this.time * 90) * this.shake * 6);
    ctx.drawImage(this.courtArt, 0, 0);
    this._drawCrowdEnergy(ctx);
    this._drawHoop(ctx, false);
    this._drawHoop(ctx, true);
    if (this.target && this.phase === 'playing' && this.mode === 'live') {
      ctx.strokeStyle = 'rgba(245,237,221,0.65)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(this.target.x, this.target.y, 9, 5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = PALETTE.cream; ctx.fillRect(this.target.x - 2, this.target.y - 1, 4, 2);
    }
    const controlled = this.players[this.selected];
    if (['ready', 'playing', 'paused'].includes(this.phase) && this.mode !== 'opponent') {
      ctx.fillStyle = 'rgba(32,55,42,0.16)';
      ctx.beginPath(); ctx.ellipse(controlled.x, controlled.y + 4, 21, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = PALETTE.mint; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(controlled.x, controlled.y + 3, 20, 9, 0, 0, Math.PI * 2); ctx.stroke();
      // A small, calm direction guide points toward the attacking basket.
      if (!this.charging && this.mode === 'live' && this.phase === 'playing') {
        const angle = Math.atan2(RIM.y - controlled.y, RIM.x - controlled.x);
        ctx.save(); ctx.translate(controlled.x, controlled.y); ctx.rotate(angle);
        ctx.fillStyle = 'rgba(245,237,221,0.65)';
        ctx.beginPath(); ctx.moveTo(30, -4); ctx.lineTo(38, 0); ctx.lineTo(30, 4); ctx.fill(); ctx.restore();
      }
    }
    [...this.players, ...this.defenders].sort((a, b) => a.y - b.y).forEach(player => this._drawPlayer(ctx, player));
    if (this.ball) this._drawBall(ctx, this.ball.x, this.ball.y, this.mode === 'shooting' ? 7 : 6);
    else if (this.mode !== 'opponent' && this.mode !== 'turnover') {
      const y = this.charging ? controlled.y - 44 : controlled.y - 13 + Math.abs(Math.sin(this.time * 9)) * 12;
      this._drawBall(ctx, controlled.x + (this.charging ? 1 : 15), y, 6);
    }
    if (this.charging) this._drawMeter(ctx, controlled);
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.fillStyle = p.color; ctx.fillRect(Math.round(p.x), Math.round(p.y), 4, 4);
    }
    ctx.globalAlpha = 1;
    for (const f of this.floaters) {
      ctx.globalAlpha = Math.min(1, f.life * 2.8);
      this._pixelText(ctx, f.text, f.x, f.y, f.color, f.text.startsWith('+') ? 22 : 12);
    }
    ctx.globalAlpha = 1;
    this._drawCourtUI(ctx);
    ctx.restore();
  }

  _drawCrowdEnergy(ctx) {
    if (this.mode !== 'result' || !this.ball?.made) return;
    const wave = Math.floor(this.time * 9) % 2;
    ctx.fillStyle = PALETTE.mint;
    for (let i = 0; i < 16; i++) {
      const x = 30 + i * 59;
      ctx.fillRect(x, 22 + ((i + wave) % 2) * 3, 2, 7);
      ctx.fillRect(x + 8, 20 + ((i + wave) % 2) * 3, 2, 7);
      ctx.fillRect(x + 18, 479 + ((i + wave) % 2) * 3, 2, 7);
    }
  }

  _drawHoop(ctx, right) {
    const x = right ? RIM.x : W - RIM.x;
    const sign = right ? 1 : -1;
    ctx.fillStyle = 'rgba(47,35,29,0.18)'; ctx.fillRect(x + sign * 19 - 3, 238, 8, 49);
    ctx.fillStyle = '#3c4a45'; ctx.fillRect(x + sign * 39 - 4, 248, 8, 30);
    ctx.fillStyle = '#f4ecdc'; ctx.fillRect(x + sign * 21 - 3, 236, 6, 45);
    ctx.fillStyle = '#bcc6b6'; ctx.fillRect(x + sign * 21 - 3, 277, 6, 4);
    ctx.fillStyle = '#bb603a'; ctx.fillRect(x + Math.min(0, sign * 18), 254, 18, 5);
    ctx.strokeStyle = '#ffcf9a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, 260, 11, 7, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,250,229,0.8)'; ctx.lineWidth = 1.2;
    for (const offset of [-8, -3, 3, 8]) {
      ctx.beginPath(); ctx.moveTo(x + offset, 262); ctx.lineTo(x + offset * 0.55, 275); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(x - 7, 267); ctx.lineTo(x + 7, 267); ctx.moveTo(x - 5, 273); ctx.lineTo(x + 5, 273); ctx.stroke();
    ctx.strokeStyle = '#f17c45'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(x, 259, 11, 6, 0, 0, Math.PI * 2); ctx.stroke();
  }

  _drawPlayer(ctx, player) {
    const controlled = player === this.players[this.selected];
    const moving = player.speed > 12 && ['playing', 'simulating'].includes(this.phase);
    const stride = moving ? Math.round(Math.sin(player.anim) * 3) : 0;
    const idle = Math.sin(this.time * 2 + player.anim) > 0 ? 0 : 1;
    const shooting = controlled && (this.charging || (this.mode === 'shooting' && this.ball?.progress < 0.36));
    const team = player.home ? this.home : this.away;
    const px = Math.round(player.x), py = Math.round(player.y);
    ctx.fillStyle = 'rgba(50,36,31,0.22)';
    ctx.beginPath(); ctx.ellipse(px + 2, py + 2, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(px, py - idle);
    const fill = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    // Every athlete is built from chunky blocks, with no external sprite assets.
    fill('#26352f', -9, -15 + stride, 7, 13);
    fill('#26352f', 2, -15 - stride, 7, 13);
    fill(player.skin, -8, -10 + stride, 5, 8);
    fill(player.skin, 3, -10 - stride, 5, 8);
    fill('#f5eddd', -10, -3 + stride, 8, 4);
    fill('#f5eddd', 2, -3 - stride, 10, 4);
    fill('#33473d', -10, 0 + stride, 8, 2);
    fill('#33473d', 2, 0 - stride, 10, 2);
    fill('#26332e', -11, -31, 22, 17);
    fill(team.color, -9, -31, 18, 17);
    fill(team.secondary || '#415647', -9, -17, 18, 5);
    fill(team.color, -9, -15, 7, 4);
    fill(team.color, 2, -15, 7, 4);
    fill('rgba(255,255,255,0.18)', -8, -30, 3, 12);
    fill('#fff0d7', -8, -18, 16, 2);
    if (shooting) {
      fill(player.skin, -14, -42, 5, 15);
      fill(player.skin, 9, -42, 5, 15);
      fill(player.skin, -10, -45, 6, 5);
      fill(player.skin, 4, -45, 6, 5);
    } else {
      fill(player.skin, -14, -29 + stride, 5, 14);
      fill(player.skin, 10, -29 - stride, 5, 14);
      fill(team.color, -14, -30 + stride, 5, 5);
      fill(team.color, 10, -30 - stride, 5, 5);
      fill('#ead5af', -14, -19 + stride, 5, 3);
    }
    fill('#3b2e26', -8, -43, 16, 13);
    fill(player.skin, -7, -43, 14, 12);
    fill(player.skin, -9, -39, 18, 5);
    fill('rgba(55,30,24,0.18)', 3, -38, 4, 7);
    fill(player.hair, -7, -45, 14, 5);
    fill(player.hair, -8, -42, 3, 5);
    fill('#2b2d2a', 2, -38, 2, 2);
    fill('#f3e6cc', 1, -33, 5, 1);
    ctx.font = 'bold 7px monospace'; ctx.textAlign = 'center';
    ctx.fillStyle = '#243b33'; ctx.fillText(player.number, 0, -22);
    if (controlled && this.mode !== 'opponent') {
      const bob = Math.round(Math.sin(this.time * 4) * 2);
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath(); ctx.moveTo(-7, -56 + bob); ctx.lineTo(7, -56 + bob); ctx.lineTo(0, -48 + bob); ctx.fill();
      ctx.fillStyle = PALETTE.mint;
      ctx.beginPath(); ctx.moveTo(-5, -55 + bob); ctx.lineTo(5, -55 + bob); ctx.lineTo(0, -50 + bob); ctx.fill();
    }
    ctx.restore();
  }

  _drawBall(ctx, x, y, radius) {
    x = Math.round(x); y = Math.round(y);
    ctx.fillStyle = '#643a27'; ctx.fillRect(x - radius + 2, y - radius, radius * 2 - 4, radius * 2); ctx.fillRect(x - radius, y - radius + 2, radius * 2, radius * 2 - 4);
    ctx.fillStyle = '#f59143'; ctx.fillRect(x - radius + 2, y - radius + 1, radius * 2 - 4, radius * 2 - 2); ctx.fillRect(x - radius + 1, y - radius + 3, radius * 2 - 2, radius * 2 - 6);
    ctx.fillStyle = '#783e24'; ctx.fillRect(x, y - radius + 1, 1, radius * 2 - 2); ctx.fillRect(x - radius + 1, y, radius * 2 - 2, 1);
    ctx.fillStyle = '#ffbb69'; ctx.fillRect(x - radius + 3, y - radius + 2, 3, 2);
  }

  _drawMeter(ctx, player) {
    const x = clamp(player.x - 57, 88, 754);
    const y = clamp(player.y - 91, 104, 332);
    ctx.fillStyle = PALETTE.ink; ctx.fillRect(x - 4, y - 4, 122, 25);
    ctx.fillStyle = '#29343a'; ctx.fillRect(x, y, 114, 13);
    const greenStart = Math.round(SWEET_SPOT[0] * 114);
    const greenEnd = Math.round(SWEET_SPOT[1] * 114);
    ctx.fillStyle = '#8c7650'; ctx.fillRect(x, y, greenStart, 13);
    ctx.fillStyle = PALETTE.mint; ctx.fillRect(x + greenStart, y, greenEnd - greenStart, 13);
    ctx.fillStyle = '#bf7054'; ctx.fillRect(x + greenEnd, y, 114 - greenEnd, 13);
    ctx.fillStyle = 'rgba(23,29,35,0.42)'; ctx.fillRect(x + this.charge * 114, y, 114 - this.charge * 114, 13);
    ctx.fillStyle = '#fffdf0'; ctx.fillRect(x + Math.round(this.charge * 114) - 2, y - 3, 4, 19);
    const profile = this._shotProfile();
    ctx.fillStyle = PALETTE.ink; ctx.fillRect(x - 12, y + 23, 138, 18);
    ctx.font = 'bold 7px monospace'; ctx.textAlign = 'center'; ctx.fillStyle = PALETTE.mint;
    ctx.fillText(`${profile.quality} · ${Math.round(profile.chance * 100)}% CHANCE`, x + 57, y + 34);
  }

  _drawCourtUI(ctx) {
    if (this.phase === 'ready') {
      this._pill(ctx, 'YOU', this.players[0].x, this.players[0].y + 28, PALETTE.mint);
      ctx.fillStyle = 'rgba(23,29,35,0.75)'; ctx.fillRect(692, 92, 182, 24);
      ctx.fillStyle = PALETTE.cream; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
      ctx.fillText('ATTACK THIS BASKET →', 783, 108);
      return;
    }
    if (this.phase === 'finished') return;
    if (this.mode === 'opponent') {
      this._pill(ctx, 'DEFENSE · SIMULATING', 480, 118, PALETTE.cream);
    } else if (this.phase === 'playing' && this.mode === 'live') {
      const player = this.players[this.selected];
      const three = distance(player, RIM) > 202;
      this._pill(ctx, three ? '3 PT RANGE' : '2 PT RANGE', player.x, player.y + 26, PALETTE.mint, true);
      if (this.shotClock < 6) this._pill(ctx, `SHOOT! ${Math.ceil(this.shotClock)}`, 480, 116, PALETTE.orange);
    }
    if (this.phase !== 'paused' && this.messageTime > 0 && !this.charging) {
      const width = Math.min(450, this.message.length * 7 + 32);
      ctx.fillStyle = 'rgba(23,29,35,0.90)'; ctx.fillRect((W - width) / 2, 395, width, 27);
      ctx.fillStyle = this.mode === 'result' && this.ball?.made ? PALETTE.mint : PALETTE.cream;
      ctx.font = 'bold 11px monospace'; ctx.textAlign = 'center'; ctx.fillText(this.message, W / 2, 413);
    }
  }

  _pill(ctx, text, x, y, color, small = false) {
    const width = text.length * (small ? 5 : 6) + 14;
    x = clamp(x, width / 2 + 70, W - width / 2 - 70);
    ctx.fillStyle = 'rgba(23,29,35,0.88)'; ctx.fillRect(Math.round(x - width / 2), y - 10, width, small ? 17 : 21);
    ctx.fillStyle = color; ctx.font = `bold ${small ? 8 : 10}px monospace`; ctx.textAlign = 'center';
    ctx.fillText(text, x, y + (small ? 2 : 4));
  }

  _pixelText(ctx, text, x, y, color, size = 14) {
    ctx.font = `900 ${size}px monospace`; ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.ink; ctx.fillText(text, Math.round(x) + 2, Math.round(y) + 2);
    ctx.fillStyle = color; ctx.fillText(text, Math.round(x), Math.round(y));
  }

  _audio() {
    if (this.muted) return;
    try {
      if (!this.audioContext) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) this.audioContext = new AudioContext();
      }
      if (this.audioContext?.state === 'suspended') this.audioContext.resume().catch(() => {});
    } catch { /* Audio is optional, including in restricted or embedded browsers. */ }
  }

  _sound(type) {
    if (this.muted || !this.audioContext || this.audioContext.state !== 'running') return;
    const sequences = {
      start: [[440, 0, 0.07], [660, 0.08, 0.07], [880, 0.16, 0.14]],
      pass: [[310, 0, 0.045]],
      shoot: [[260, 0, 0.08], [390, 0.045, 0.055]],
      score: [[523, 0, 0.08], [659, 0.08, 0.08], [784, 0.16, 0.14]],
      miss: [[140, 0, 0.11], [105, 0.085, 0.1]],
      opponent: [[330, 0, 0.07], [260, 0.08, 0.09]],
      buzzer: [[105, 0, 0.26]],
      win: [[523, 0, 0.1], [659, 0.12, 0.1], [784, 0.24, 0.1], [1047, 0.38, 0.25]],
    };
    const now = this.audioContext.currentTime;
    for (const [frequency, delay, duration] of sequences[type] || []) {
      const osc = this.audioContext.createOscillator();
      const gain = this.audioContext.createGain();
      osc.type = type === 'miss' || type === 'buzzer' ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(frequency, now + delay);
      gain.gain.setValueAtTime(0, now + delay);
      gain.gain.linearRampToValueAtTime(0.025, now + delay + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + duration);
      osc.connect(gain); gain.connect(this.audioContext.destination);
      osc.start(now + delay); osc.stop(now + delay + duration + 0.02);
    }
  }
}
