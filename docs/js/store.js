/*
 * Chester's Escape - game store.
 * DemoStore runs the whole game in this browser (localStorage) with bot players,
 * so anyone can try it with nothing hosted. LiveStore talks to the Worker, which
 * runs the same engine on the server. The app only ever calls store.act(name, args).
 */
(function (root) {
  'use strict';
  var E = root.CGEngine, C = root.CGContent, S = root.CGServices;
  var KEY = 'cg.demo.v1';

  function listeners() { var l = []; return { on: function (f) { l.push(f); }, emit: function (x) { l.forEach(function (f) { try { f(x); } catch (e) { console.error(e); } }); } }; }

  // ---- demo -------------------------------------------------------------------
  var DEMO_PLAYERS = [
    { id: 'msploit', name: 'MSploit', blId: '76561199153577883', avatar: 'https://cdn.assets.beatleader.com/76561199153577883R35.png' },
    { id: 'hummingbird', name: 'hummingbird', blId: '76561198786758592', avatar: 'https://cdn.assets.beatleader.com/76561198786758592R14.png', bot: true },
    { id: 'wisp', name: 'Wisp', bot: true },
    { id: 'pumpkin', name: 'Pumpkin Pie', bot: true },
    { id: 'moth', name: 'Mothman', bot: true },
    { id: 'bramble', name: 'Bramble', bot: true },
    { id: 'nyx', name: 'Nyx', bot: true },
    { id: 'gravel', name: 'Gravelord', bot: true }
  ];

  function rng() { return Math.random(); }

  function DemoStore() {
    var ev = listeners();
    this.mode = 'demo';
    this.on = ev.on; this._emit = ev.emit;
    this.isHost = true;
    this.user = null;
    this.online = ['hummingbird', 'nyx', 'moth'];   // a few bots "have the game open" in the demo
    this.accRead = { at: Date.now() - 4 * 60000, next: Date.now() + 11 * 60000, down: null };   // the line under Check my missions (AccSaber games)
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (saved && saved.state && saved.state.v === E.VERSION) {
      this.state = saved.state; this.me = saved.me;
      if (!this.state.board.mapSet && !this.state.board.own) E.upgradeBonus(this.state.board, C.boards['chester-escape']().bonusMaps);
    }
    else this.fresh('cemetery', null, true);
    try { this.hall = JSON.parse(localStorage.getItem(KEY + '.hall') || 'null'); } catch (e) { this.hall = null; }
    if (!Array.isArray(this.hall)) this.hall = demoHall();
  }
  // Two made-up past games so the demo's hall of fame has something in it.
  function demoHall() {
    var day = 86400000, t = Date.now(), who = function (id) { return DEMO_PLAYERS.filter(function (p) { return p.id === id; })[0] || { name: id }; }, n = function (id) { return who(id).name; };
    var game = function (id, title, theme, ago, days, order) {
      var all = order.map(function (pid, i) { return { pid: pid, name: n(pid), place: i + 1, escaped: i < 2 }; });
      return { id: id, title: title, themeId: theme, startedAt: t - (ago + days) * day, endedAt: t - ago * day, days: days, players: all.length,
        top: all.slice(0, 3).map(function (r, i) { return { pid: r.pid, name: r.name, avatar: who(r.pid).avatar || '', place: r.place, escaped: r.escaped, day: r.escaped ? days - 1 + i : null, left: r.escaped ? 0 : 6 }; }), all: all };
    };
    var title = function (id) { return (C.themes[id] || {}).title || 'Beat Saber Games'; };
    return [game('demo-old-1', title('cemetery'), 'cemetery', 40, 12, ['nyx', 'hummingbird', 'moth', 'wisp', 'gravel']),
      game('demo-old-2', title('christmas'), 'christmas', 12, 10, ['hummingbird', 'msploit', 'nyx', 'bramble', 'pumpkin', 'moth'])];
  }

  DemoStore.prototype.fresh = function (themeId, board, withHistory, startsAt, endsAt) {
    var b = board || C.boardFor((C.themes[themeId] || {}).mapSet, themeId);
    var s = E.createGame({ board: b, cards: C.cardsFor(themeId), themeId: themeId, title: C.gameTitle(themeId, b), status: startsAt ? 'signup' : 'running', startsAt: startsAt || null, endsAt: endsAt || null });
    DEMO_PLAYERS.forEach(function (p) { E.addPlayer(s, p); });
    // bots pick routes; you pick yours in the app
    var picks = { hummingbird: 'riskier', wisp: 'longer', pumpkin: 'riskier', moth: 'longer', bramble: 'longer', nyx: 'riskier', gravel: 'longer' };
    Object.keys(picks).forEach(function (id) { E.chooseRoute(s, id, picks[id]); });
    this.state = s; this.me = 'msploit';
    if (withHistory && !startsAt) { for (var d = 0; d < 4; d++) this._botsPlay(true); s.events = s.events.slice(-120); }
    this._save();
  };

  DemoStore.prototype._save = function () {
    try { localStorage.setItem(KEY, JSON.stringify({ state: this.state, me: this.me })); } catch (e) { /* storage full or blocked; demo still runs in memory */ }
  };

  // Bots: most clear yesterday's map, then roll. Some clear today's map right away.
  DemoStore.prototype._botsPlay = function (advance) {
    var s = this.state;
    if (advance) E.advanceDay(s);
    var from = s.events.length;
    s.order.forEach(function (pid) {
      var p = s.players[pid]; if (!p.bot || p.finished || !p.route) return;
      p.tasks.slice().forEach(function (t) { if (Math.random() < 0.85) E.completeTask(s, pid, t.id, { by: 'beatleader', demo: true, diff: ['Hard', 'Expert', 'ExpertPlus'][Math.floor(Math.random() * 3)], acc: 0.88 + Math.random() * 0.08 }); });
      // AccSaber games: most bots finish a daily mission each day, so they move like players do.
      if (E.isAcc(s) && E.canRoll(s, pid).code === 'mission' && Math.random() < 0.85) {
        var a = p.acc || (p.acc = {}); if (a.d !== s.day) { a.d = s.day; a.base = a.cur || 0; a.cur = a.base; } a.cur++;
      }
      var guard = 0;
      while (E.canRoll(s, pid).ok && guard++ < 4) {
        E.roll(s, pid, { rng: rng });
        p.tasks.slice().forEach(function (t) { if (Math.random() < 0.35) E.completeTask(s, pid, t.id, { by: 'beatleader', demo: true, diff: 'Expert', acc: 0.9 + Math.random() * 0.05 }); });
      }
    });
    // Bots cheer and heckle a few of the new moments, so the demo thread has reactions in it.
    var bots = s.order.filter(function (pid) { return s.players[pid].bot; });
    s.events.slice(Math.max(0, from - 12)).forEach(function (e) {
      if (['cleared', 'escaped', 'start', 'pass', 'card', 'warp'].indexOf(e.t) < 0 || Math.random() > 0.45) return;
      var n = 1 + Math.floor(Math.random() * 3);
      for (var k = 0; k < n; k++) {
        var b = bots[Math.floor(Math.random() * bots.length)]; if (!b || b === e.pid) continue;
        var pick = e.t === 'start' ? ['rip', 'lol', 'popcorn', 'mud', 'salt', 'cry', 'rage', 'broken'] : e.t === 'cleared' ? ['ss', 'fire', 'medal', 'love', 'jaw', 'letsgo', 'sabers', 'salt', 'strong', 'sweat'] : e.t === 'escaped' ? ['medal', 'letsgo', 'bump', 'love', 'hero', 'fire', 'salt'] : e.t === 'pass' ? ['fire', 'jaw', 'sabers', 'salt', 'popcorn'] : E.REACTIONS;
        var em = pick[Math.floor(Math.random() * pick.length)];
        var have = s.reactions && s.reactions[e.id] && s.reactions[e.id][em];
        if (!have || have.indexOf(b) < 0) try { E.react(s, b, e.id, em); } catch (x) {}
      }
    });
  };

  DemoStore.prototype.load = function () { return Promise.resolve(this.state); };
  // Host tools' visit log, made up for the demo from the bots.
  DemoStore.prototype.visits = function () {
    var now = Date.now(), m = 60000, s = this.state, out = [];
    var plan = [['hummingbird', 3, null], ['nyx', 11, null], ['moth', 26, null], ['wisp', 95, 72], ['gravel', 180, 171], ['hummingbird', 300, 262], ['pumpkin', 26 * 60, 26 * 60 - 14], ['bramble', 27 * 60, 27 * 60 - 3], ['nyx', 30 * 60, 30 * 60 - 41]];
    plan.forEach(function (x) { var p = s.players[x[0]]; if (!p) return; out.push({ id: x[0], name: p.name, start: now - x[1] * m, end: x[2] == null ? null : now - x[2] * m, last: x[2] == null ? now - 5000 : now - x[2] * m, open: x[2] == null, player: true }); });
    out.push({ id: 'guest', name: 'LJ', start: now - 50 * m, end: now - 47 * m, last: now - 47 * m, open: false, player: false });
    out.sort(function (a, b) { return b.start - a.start; });
    return Promise.resolve({ now: now, visits: out });
  };

  // Host tools' sign-in problems log, made up for the demo (clearing it empties the sample).
  DemoStore.prototype.signins = function () {
    var now = Date.now(), m = 60000;
    if (this.signinsCleared) return Promise.resolve({ now: now, max: 100, log: [] });
    return Promise.resolve({ now: now, max: 100, log: [
      { at: now - 8 * m, id: '100000000000000001', name: 'Sample Player', game: 'GenX', code: 'other-discord', what: 'BeatLeader is linked to a different Discord', n: 2, typed: 'https://beatleader.com/u/1234567', via: 'join', handle: 'sample.player', bl: '1234567', blName: 'SamplePlayer', blDiscord: '100000000000000009', blDiscordName: 'sample_alt', ip: '203.0.113.42', isp: 'Example Cable', loc: 'Columbus, Ohio, US', dev: 'Quest Browser', why: 'Their BeatLeader profile is linked to a different Discord account than the one they signed in with.', fix: 'Sign in with the Discord account that is linked on BeatLeader, or link this one instead. The host cannot let them in with this profile.' },
      { at: now - 95 * m, id: '100000000000000002', name: 'Another Player', game: 'GenX', code: 'bl-clan', what: 'Not in GENX on BeatLeader', typed: '7654321', via: 'join', handle: 'another', bl: '7654321', blName: 'AnotherPlayer', blClans: ['ABC', 'XYZ'], ip: '2001:db8::42', isp: 'Example Fiber', loc: 'Montreal, Quebec, CA', dev: 'Chrome on Windows', why: 'This game needs the GENX clan on BeatLeader and their profile does not have it.', fix: 'Add GENX as one of their clans on beatleader.com, then join again.' },
      { at: now - 26 * 60 * m, id: '', name: '', game: 'GenX', code: 'discord-token', what: 'Discord would not finish the sign-in', n: 3, err: 'invalid_grant', ip: '198.51.100.17', isp: 'Example Mobile', loc: 'Austin, Texas, US', dev: 'Safari on iPhone', why: 'Discord refused to trade the sign-in code for access (invalid_grant). This usually means the Discord page was reloaded or sat too long, so the code was already used.', fix: 'Go back to the game and press Sign in with Discord again, without reloading the Discord page.' }
    ] });
  };

  // Host tools' Stats tab, made up for the demo from the bots: the daily tally from the thread,
  // a few people with notifications on, one person who only looked, and sample GoatCounter numbers.
  DemoStore.prototype.hostStats = function () {
    var s = this.state, days = {}, hours = []; for (var h = 0; h < 24; h++) hours.push(0);
    s.events.forEach(function (e) {
      if (e.t !== 'roll' && e.t !== 'cleared') return;
      var d = days[e.day] || (days[e.day] = [0, 0]);
      if (e.t === 'roll') { d[0]++; hours[new Date(e.at || Date.now()).getUTCHours()]++; } else d[1]++;
    });
    var now = Date.now(), gd = [];
    for (var i = 13; i >= 0; i--) gd.push([new Date(now - i * 86400000).toISOString().slice(0, 10), 4 + Math.round(6 * Math.abs(Math.sin(i * 1.7)))]);
    return Promise.resolve({ now: now, daily: { days: days, hours: hours }, notify: { on: s.order.filter(function (pid, i) { return i % 2 === 0; }), devices: Math.ceil(s.order.length / 2) + 1 },
      lurkers: [{ id: 'guest', name: 'LJ', avatar: '', last: now - 47 * 60000, visits: 2, reacted: true, why: 'can-join' }],
      gc: { visitors: 61, days: gd, refs: [{ name: 'discord.com', count: 30, scheme: 'h' }, { name: '', count: 17, scheme: '' }, { name: 'discord', count: 6, scheme: 'c' }, { name: 'spanky3651.github.io/Playlist-Studio', count: 4, scheme: 'h' }, { name: 'github', count: 2, scheme: 'c' }, { name: 'Google', count: 2, scheme: 'g' }],
        campaigns: [{ name: 'readme', count: 2 }], sizes: [{ id: 'phone', name: '', count: 33 }, { id: 'desktop', name: '', count: 21 }, { id: 'tablet', name: '', count: 4 }, { id: 'desktophd', name: '', count: 3 }],
        browsers: [{ name: 'Chrome', count: 29 }, { name: 'Safari', count: 14 }, { name: 'Edge', count: 8 }, { name: 'Firefox', count: 5 }, { name: 'Oculus Browser', count: 5 }],
        systems: [{ name: 'Android', count: 24 }, { name: 'Windows', count: 21 }, { name: 'iOS', count: 13 }, { name: 'Linux', count: 3 }],
        countries: [{ id: 'US', name: 'United States', count: 38 }, { id: 'GB', name: 'United Kingdom', count: 8 }, { id: 'DE', name: 'Germany', count: 6 }, { id: 'CA', name: 'Canada', count: 5 }, { id: 'AU', name: 'Australia', count: 4 }] } });
  };

  // Host undo and the hall of fame work in the demo too, kept in this browser.
  DemoStore.prototype.act = function (name, a) {
    var self = this, s0 = this.state, snap = E.UNDOABLE.indexOf(name) >= 0 ? { state: JSON.stringify(s0), label: E.hostLabel(s0, name, a || {}), pre: s0.seq } : null;
    var stack = this.undoStack = this.undoStack || [];
    if (name === 'undo') {
      var top = stack[stack.length - 1];
      if (!top) return Promise.reject(new Error('There is nothing to undo.'));
      if (top.post !== s0.seq) return Promise.reject(new Error('Players have done things since then, so undoing it would wipe their moves too.'));
      var old = JSON.parse(top.state); old.seq = Math.max(old.seq || 0, s0.seq) + 1;
      stack.pop(); var below = stack[stack.length - 1]; if (below && below.post === top.pre) below.post = old.seq;
      this.state = old;
      if (old.status !== 'finished') this.hall = this.hall.filter(function (h) { return h.id !== old.id; });
      this._saveHall(); this._save(); this._emit({ action: 'undo', result: { undone: top.label } });
      return Promise.resolve({ undone: top.label });
    }
    var was = s0.status;
    return this._act(name, a).then(function (res) {
      if (self.state.status === 'finished' && (was !== 'finished' || self.state !== s0) && (self.hallHidden || []).indexOf(self.state.id) < 0 && E.addToHall(self.hall, self.state)) self._saveHall();
      if (snap) { snap.post = self.state.seq; snap.at = Date.now(); snap.by = 'MSploit'; stack.push(snap); while (stack.length > 5) stack.shift(); self._emit({ action: 'undo-list' }); }
      return res;
    });
  };
  DemoStore.prototype.undoInfo = function () {
    var l = this.undoStack || [], top = l[l.length - 1];
    return { ok: !!top && top.post === this.state.seq, list: l.slice().reverse().map(function (x) { return { label: x.label, at: x.at, by: x.by }; }) };
  };
  DemoStore.prototype._saveHall = function () { try { localStorage.setItem(KEY + '.hall', JSON.stringify(this.hall)); } catch (e) {} };
  DemoStore.prototype._act = function (name, a) {
    var self = this, s = this.state, me = this.me;
    a = a || {};
    function done(res) { self._save(); self._emit({ action: name, result: res }); return res; }
    try {
      switch (name) {
        case 'join': {
          if (!E.signupsOpen(s)) return Promise.reject(new Error('Sign-ups are closed until the game starts.'));
          var id = a.id || ('p' + Date.now().toString(36));
          E.addPlayer(s, { id: id, name: a.name, avatar: a.avatar, blId: a.blId });
          self.me = id;
          return Promise.resolve(done({ pid: id }));
        }
        case 'playAs': {   // demo: play as MSploit, adding him first when this game doesn't have him yet
          if (!s.players[a.pid]) {
            var dp = DEMO_PLAYERS.filter(function (x) { return x.id === a.pid; })[0];
            if (!dp) return Promise.reject(new Error('No such player.'));
            if (!E.signupsOpen(s) && s.status !== 'running') return Promise.reject(new Error('Sign-ups are closed.'));
            E.addPlayer(s, { id: dp.id, name: dp.name, avatar: dp.avatar, blId: dp.blId });
          }
          self.me = a.pid; return Promise.resolve(done({}));
        }
        case 'clearSignins': self.signinsCleared = true; return Promise.resolve(done({}));
        case 'react': if (!s.players[me]) return Promise.reject(new Error('Join the game to react.')); return Promise.resolve(done(E.react(s, me, a.id, a.emoji)));
        case 'route': return Promise.resolve(done(E.chooseRoute(s, me, a.route)));
        case 'roll': return Promise.resolve(done(E.roll(s, me, { rng: rng, lifeline: !!(a && a.lifeline) })));
        case 'verify':
          if (E.isAcc(s)) {   // demo: pretend AccSaber shows a finished daily mission
            self.accRead = { at: Date.now(), next: Date.now() + 15 * 60000, down: null };
            var c0 = {}; s.order.forEach(function (q) { var pq = s.players[q]; if (pq.blId) c0[pq.blId] = { d: ((pq.acc && pq.acc.cur) || 0) + (q === me ? 1 : 0) }; });
            E.accUpdate(s, c0, Date.now(), { d: true, w: false });
            return Promise.resolve(done({ acc: { daily: E.accDaily(s, s.players[me]), bonus: s.players[me].accBonus || 0, lifelines: E.lifeLeft(s.players[me]), canRoll: E.canRoll(s, me).ok } }));
          }
          return S.checkTasks(E, s, me).then(function (r) { return done(r); });
        case 'claim': return Promise.resolve(done(E.claimTask(s, me, a.task, { url: a.url, note: a.note })));
        case 'pass': {   // demo only: pretend BeatLeader found a pass
          var p = s.players[a.pid || me];
          var t = p.tasks.filter(function (x) { return !a.task || x.id === a.task; })[0];
          if (!t) return Promise.resolve(done({ cleared: [] }));
          return Promise.resolve(done({ cleared: [E.completeTask(s, p.id, t.id, { by: 'beatleader', demo: true, diff: 'Expert', acc: 0.913 })] }));
        }
        // host tools
        case 'advance': if (s.status !== 'running') return Promise.reject(new Error('The game has not started yet.')); self._botsPlay(true); return Promise.resolve(done({ day: s.day }));
        case 'schedule':
          if (s.status !== 'signup') return Promise.reject(new Error('The game has already started.'));
          if (a.startsAt == null) { s.startsAt = null; s.seq++; return Promise.resolve(done({})); }
          if (!(a.startsAt > Date.now() + 60000)) return Promise.reject(new Error('Pick a start time in the future.'));
          s.startsAt = a.startsAt; s.seq++; return Promise.resolve(done({}));
        case 'setEnd':
          if (s.status === 'finished') return Promise.reject(new Error('The game is already over.'));
          if (a.endsAt == null) { s.endsAt = null; s.seq++; return Promise.resolve(done({})); }
          if (!(a.endsAt > Date.now() + 60000)) return Promise.reject(new Error('Pick an end time in the future, after the start.'));
          s.endsAt = a.endsAt; s.seq++; return Promise.resolve(done({}));
        case 'endNow':
          if (!E.endGame(s, Date.now())) return Promise.reject(new Error('The game is not running.'));
          return Promise.resolve(done({}));
        case 'startNow':
          if (!E.startGame(s, Date.now())) return Promise.reject(new Error('The game has already started.'));
          return Promise.resolve(done({}));
        case 'simulate': for (var i = 0; i < (a.days || 3); i++) self._botsPlay(true); return Promise.resolve(done({ day: s.day }));
        case 'approve': return Promise.resolve(done(E.completeTask(s, a.pid, a.task, { by: 'host' })));
        case 'reject': return Promise.resolve(done(E.rejectClaim(s, a.pid, a.task)));
        case 'setpos': return Promise.resolve(done(E.setPosition(s, a.pid, a.pos, { apply: !!a.apply })));
        case 'card': return Promise.resolve(done(E.hostCard(s, a.pid, a.card)));
        case 'resetPlayer': return Promise.resolve(done(E.resetPlayer(s, a.pid)));
        case 'unpause': return Promise.resolve(done(E.unpause(s, a.pid)));
        case 'giveWeekly': { var gw = E.giveWeekly(s, a.pid); return gw ? Promise.reject(new Error(gw)) : Promise.resolve(done({})); }
        case 'removePlayer': E.removePlayer(s, a.pid); if (self.me === a.pid) self.me = null; return Promise.resolve(done({}));
        case 'clearPlayers': if (!E.clearPlayers(s)) return Promise.reject(new Error('You can only clear sign-ups before the game starts.')); self.me = null; return Promise.resolve(done({}));
        case 'signups': if (s.status !== 'signup') return Promise.reject(new Error('The game has already started.')); if (a.closed) s.signupsClosed = true; else delete s.signupsClosed; s.seq++; return Promise.resolve(done({}));
        case 'clearRoute': { var q = s.players[a.pid]; q.route = null; q.pos = -1; q.tasks = []; return Promise.resolve(done({})); }
        case 'settings': Object.assign(s.settings, a.patch || {}); C.fitBoard(s, (C.themes[s.themeId] || {}).mapSet); return Promise.resolve(done(s.settings));
        case 'theme':
          s.themeId = a.theme; s.title = C.gameTitle(a.theme, s.board);
          C.fitBoard(s, (C.themes[a.theme] || {}).mapSet);
          if (s.status === 'signup') C.themeSpaces(s.board, a.theme);   // like the game server: only before the first roll
          var words = C.cardsFor(a.theme), byId = {}; words.forEach(function (c) { byId[c.id] = c; });
          // A theme with its own deck brings its cards before the game starts; once it's running, cards keep their effects and only take the new words.
          if (!E.sameCards(s.cards, words) && s.status !== 'running') E.swapCards(s, words);
          else s.cards = s.cards.map(function (c) { return byId[c.id] ? Object.assign({}, c, { title: byId[c.id].title, art: byId[c.id].art, text: byId[c.id].text, full: byId[c.id].full }) : c; });
          return Promise.resolve(done({}));
        case 'hide': {
          if (s.status !== 'signup') return Promise.reject(new Error('Only a game that has not started can be hidden.'));
          if (a.on) E.hide(s, true, a.until || null); else E.reveal(s);
          return Promise.resolve(done({}));
        }
        case 'hallRemove': {
          self.hall = self.hall.filter(function (h) { return h.id !== a.id; });
          (self.hallHidden = self.hallHidden || []).push(a.id); self._saveHall(); s.seq++;
          return Promise.resolve(done({}));
        }
        case 'newGame': {
          var keepMe = self.me;
          var st0 = a.startsAt > Date.now() + 60000 ? a.startsAt : null;
          self.fresh(a.theme || s.themeId, a.board || null, !!a.history, st0, a.endsAt > (st0 || Date.now()) + 3600000 ? a.endsAt : null);
          if (a.hide) { if (self.state.status !== 'signup') { self.state.status = 'signup'; self.state.day = 1; } E.hide(self.state, true, a.revealAt > Date.now() + 60000 ? a.revealAt : null); }
          if (keepMe && !self.state.players[keepMe]) self.me = 'msploit';
          return Promise.resolve(done({}));
        }
        case 'clearGame': {
          if (s.status === 'running') return Promise.reject(new Error('This game is still running. End it first, then clear it.'));
          var cs = a.startsAt > Date.now() + 60000 ? a.startsAt : null, ct = a.theme || s.themeId;
          var cb = C.boardFor((C.themes[ct] || {}).mapSet, ct, s.settings.accsaber);
          var ns = E.createGame({ board: cb, cards: C.cardsFor(ct), themeId: ct, title: C.gameTitle(ct, cb), settings: s.settings, status: 'signup', startsAt: cs, endsAt: a.endsAt > (cs || Date.now()) + 3600000 ? a.endsAt : null });
          ns.seq = (s.seq || 0) + 1; self.state = ns; self.me = null;
          return Promise.resolve(done({}));
        }
        default: return Promise.reject(new Error('Unknown action ' + name));
      }
    } catch (e) { return Promise.reject(e); }
  };

  // ---- live ---------------------------------------------------------------------
  // The page is on GitHub Pages and the Worker is on its own domain, so sign-in uses
  // a bearer token kept in localStorage (cross-site cookies are blocked by most browsers).
  var TOKEN_KEY = 'cg.token';
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  // After Discord login the Worker sends us back with #token=... in the address.
  // Someone could send a player a link carrying their own sign-in, so the player would quietly be signed in as them. A
  // sign-in this browser didn't start (no press of Sign in in the last 15 minutes) and that isn't already this player's
  // is only taken if the player says yes. Signing in on another browser than the one it started in lands here too.
  var LOGIN_KEY = 'cg.login';
  function whoIs(t) {
    try {
      var b = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
      return JSON.parse(decodeURIComponent(escape(atob(b)))) || {};
    } catch (e) { return {}; }
  }
  function startedLogin() {
    var at = 0; try { at = Number(localStorage.getItem(LOGIN_KEY)) || 0; localStorage.removeItem(LOGIN_KEY); } catch (e) {}
    return Date.now() - at < 15 * 60000;
  }
  function takeTokenFromHash() {
    var m = location.hash.match(/[#&]token=([^&]+)/), t = '';
    if (!m) return;
    try { t = decodeURIComponent(m[1]); } catch (e) {}
    history.replaceState(null, '', location.pathname + location.search);
    var who = whoIs(t), was = token() ? whoIs(token()) : {}, mine = startedLogin();
    // Already signed in as this player: keep that sign-in while it's good, so a made-up link can't sign them out. One with
    // no d is from when they lasted 60 days, and the server refuses it.
    if (!who.id || (!mine && who.id === was.id && was.d && !(was.exp < Date.now()))) return;
    if (mine || root.confirm('Finish signing in as ' + String(who.name || '').replace(/\s+/g, ' ').slice(0, 40) + '?\n\nOnly press OK if you just signed in with Discord yourself. If someone sent you this link, press Cancel.')) setToken(t);
  }
  // Middle click and Open in new tab (its menu) start a sign-in too.
  if (root.document && root.document.addEventListener) ['click', 'auxclick', 'contextmenu'].forEach(function (ev) {
    root.document.addEventListener(ev, function (e) {
      if (e.target && e.target.closest && e.target.closest('a[href*="/auth/login"]')) try { localStorage.setItem(LOGIN_KEY, String(Date.now())); } catch (x) {}
    }, true);
  });

  // Back from AccSaber's sign-in: #ascode=...&asstate=... (or #aserr=...). Read once and taken out of the address; the
  // page finishes it with the player's own session once the game has loaded (LiveStore.accFinish).
  var accBack = null;
  function takeAccFromHash() {
    var q = new URLSearchParams(location.hash.slice(1)), code = q.get('ascode'), err = q.get('aserr');
    if (!code && !err) return;
    accBack = err ? { err: err } : { code: code, state: q.get('asstate') || '' };
    history.replaceState(null, '', location.pathname + location.search);
  }

  // Each clan Discord server has its own game. The page remembers which one you opened last;
  // a ?clan= link (from a notification or a Discord post) picks one directly.
  var CLAN_KEY = 'cg.clan';
  function savedClan() { try { return localStorage.getItem(CLAN_KEY) || ''; } catch (e) { return ''; } }
  function saveClan(id) { try { if (id) localStorage.setItem(CLAN_KEY, id); } catch (e) {} }
  function withClan(path, clan) { return clan ? path + (path.indexOf('?') >= 0 ? '&' : '?') + 'clan=' + encodeURIComponent(clan) : path; }
  function takeClanFromUrl() {
    var q = new URLSearchParams(location.search), c = q.get('clan');
    if (!c) return '';
    saveClan(c); q.delete('clan');
    var rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    return c;
  }
  function switchClan(id) { saveClan(id); location.reload(); }

  function LiveStore(api, cfg) {
    var ev = listeners();
    this.mode = 'live';
    this.api = api.replace(/\/+$/, '');
    this.on = ev.on; this._emit = ev.emit;
    this.user = cfg.user || null;
    this.isHost = !!cfg.isHost;
    this.me = cfg.pid || null;
    this.cfg = cfg;
    this.vapidKey = cfg.vapidKey || '';
    this.canPlay = cfg.access === 'ok';
    this.clan = cfg.clan || '';
    this.clans = cfg.clans || [];
    this.state = null;
    this._seq = -1;
  }
  LiveStore.prototype.undoInfo = function () { return this.undo || { ok: false, list: [] }; };
  LiveStore.prototype.visits = function () { return this._fetch('/api/host/visits'); };
  LiveStore.prototype.signins = function () { return this._fetch('/api/host/signins'); };
  LiveStore.prototype.hostStats = function (fresh) { return this._fetch('/api/host/stats' + (fresh ? '?fresh=1' : '')); };
  LiveStore.prototype._fetch = function (path, opts) {
    opts = opts || {};
    var h = opts.headers || {};
    var t = token(); if (t) h.authorization = 'Bearer ' + t;
    opts.headers = h;
    return fetch(this.api + withClan(path, this.clan), opts).then(json);
  };
  LiveStore.prototype.post = function (path, data) {
    return this._fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data || {}) });
  };
  // The game the page is on goes along, so a sign-in problem is filed under it in Host tools.
  LiveStore.prototype.loginUrl = function () { var c = this.clan || savedClan(); return this.api + '/auth/login?return=' + encodeURIComponent(location.origin + location.pathname) + (c ? '&clan=' + encodeURIComponent(c) : ''); };
  // AccSaber sign-in (AccSaber games): the server makes the address for the player it knows from this session.
  LiveStore.prototype.accStart = function () {
    return this.post('/api/acc/start', { ret: location.origin + location.pathname }).then(function (r) { location.assign(r.url); });
  };
  LiveStore.prototype.accTake = function () { var b = accBack; accBack = null; return b; };
  LiveStore.prototype.accFinish = function (b) {
    var self = this;
    return this.post('/api/acc/finish', { code: b.code, state: b.state }).then(function (r) { self.accLink = r.name || ''; return r; });
  };
  LiveStore.prototype.logout = function () { setToken(''); location.reload(); };
  LiveStore.prototype.load = function () {
    var self = this;
    return this._fetch('/api/state').then(function (r) { if (r.hidden) { location.reload(); return new Promise(function () {}); } self._apply(r); try { self._takeSeen(r.seen); } catch (e) {} return self.state; });
  };
  // Popups already seen (How to play, While you were away, score reveals, badges, the map swap notice, the finale)
  // live in this browser and on the player's account. On load each key keeps whichever copy has seen more, and
  // anything this device knows that the account doesn't yet goes up, so the other device won't show it again.
  // A first visit to a game on a device marks the clears and badges already there as seen without showing them
  // (so a new device doesn't replay the whole game). Those keys stay on this device until a real reveal or badge
  // is shown here, so they never hide something the player's other device hasn't shown yet.
  var BASE_KEY = 'cg.base';
  function baseKeys() { try { var l = JSON.parse(localStorage.getItem(BASE_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
  LiveStore.prototype.seenBase = function (k, on) {
    var l = baseKeys(), i = l.indexOf(k);
    if (on && i < 0) l.push(k); else if (!on && i >= 0) l.splice(i, 1); else return;
    try { localStorage.setItem(BASE_KEY, JSON.stringify(l.slice(-100))); } catch (e) {}
  };
  // This game's keys (and How to play's), the only ones a page sends or takes.
  LiveStore.prototype._seenMine = function (k) {
    var gid = this.state && this.state.id;
    return E.seenKeyOk(k) && (/^cg\.seenHow/.test(k) || !!(gid && k.split('.')[2] === gid));
  };
  LiveStore.prototype._takeSeen = function (srv) {
    if (!srv || typeof srv !== 'object' || !E.mergeSeen) return;
    var self = this, keys = Object.keys(srv), up = [], base = baseKeys();
    try {
      for (var i = 0; i < localStorage.length; i++) { var lk = localStorage.key(i); if (lk && keys.indexOf(lk) < 0) keys.push(lk); }
    } catch (e) { return; }
    keys.forEach(function (k) {
      if (!self._seenMine(k)) return;
      var mine = null; try { mine = localStorage.getItem(k); } catch (e) { return; }
      var v = E.mergeSeen(k, mine, srv[k]);
      if (v == null) return;
      if (v !== mine) { try { localStorage.setItem(k, v); } catch (e) {} }
      if (v !== srv[k] && base.indexOf(k) < 0) up.push(k);
    });
    if (up.length) this.shareSeen(up);
  };
  // Send what this device just marked as seen. Batched for a couple of seconds; `now` sends at once (the page is
  // closing), with keepalive so the send survives it. A failed send is fine: the next page load sends it again.
  LiveStore.prototype.shareSeen = function (keys, now) {
    var self = this; self._seenOut = self._seenOut || {};
    [].concat(keys || []).forEach(function (k) { if (self._seenMine(k)) self._seenOut[k] = 1; });
    clearTimeout(self._seenT);
    if (now) self._flushSeen(); else self._seenT = setTimeout(function () { self._flushSeen(); }, 2000);
  };
  // Skips what was already sent from this page: a "while you were away" mark with no new events goes again only
  // after 15 minutes (its time feeds "You were gone ..."), so hiding and showing the tab doesn't send every time.
  LiveStore.prototype._seenSame = function (k, v) {
    var was = (this._seenSent || {})[k]; if (!was) return false;
    if (was.v === v) return true;
    if (!/^cg\.seen\./.test(k)) return false;
    try { var a = JSON.parse(was.v), b = JSON.parse(v); return a.id === b.id && a.day === b.day && a.place === b.place && Date.now() - was.t < 15 * 60000; } catch (e) { return false; }
  };
  LiveStore.prototype._flushSeen = function () {
    var self = this, base = baseKeys(), ks = Object.keys(self._seenOut || {}).filter(function (k) { return base.indexOf(k) < 0; });
    self._seenOut = {}; clearTimeout(self._seenT); self._seenSent = self._seenSent || {};
    for (var i = 0; i < ks.length; i += 20) {
      var flags = {}, any = false;
      ks.slice(i, i + 20).forEach(function (k) {
        try { var v = localStorage.getItem(k); if (v != null && !self._seenSame(k, v)) { flags[k] = v; any = true; self._seenSent[k] = { v: v, t: Date.now() }; } } catch (e) {}
      });
      if (any) self._fetch('/api/seen', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ flags: flags }) }).catch(function () {});
    }
  };
  LiveStore.prototype._apply = function (r) {
    if (r.state) { this.state = r.state; this._seq = r.state.seq; }
    if (r.me !== undefined) this.me = r.me;
    if (r.isHost !== undefined) this.isHost = r.isHost;
    if (r.user !== undefined) this.user = r.user;
    if (r.access !== undefined) this.access = r.access;
    if (r.joinAsks !== undefined) this.joinAsks = r.joinAsks || [];
    if (r.asked !== undefined) this.asked = !!r.asked;
    if (r.discord !== undefined) this.discord = r.discord;
    if (r.chat !== undefined) this.chat = r.chat;
    if (r.acc !== undefined) this.accRead = r.acc;   // AccSaber games: last read, next read, down since (the line under Check my missions)
    if (r.accClan !== undefined) this.accClan = r.accClan;
    if (r.accLogin !== undefined) this.accLogin = !!r.accLogin;   // this game signs players up with AccSaber
    if (r.accLink !== undefined) this.accLink = r.accLink || '';   // the AccSaber player this Discord account signed in as
    if (r.accClanSlug !== undefined) this.accClanSlug = r.accClanSlug;
    if (r.undo !== undefined) this.undo = r.undo;
    if (r.hostOut !== undefined) this.hostOut = r.hostOut;
    if (r.invisible !== undefined) this.invisible = r.invisible;
    if (r.admins !== undefined) this.admins = r.admins || [];
    if (r.hall !== undefined) this.hall = r.hall;
    if (r.canPlay !== undefined) this.canPlay = r.canPlay;
    if (r.online !== undefined) this.online = r.online || [];
  };
  LiveStore.prototype.poll = function () {
    var self = this;
    return this._fetch('/api/state?since=' + this._seq).then(function (r) {
      if (r.hidden) { location.reload(); return; }   // the host hid the next game: show the between-games page
      var own0 = (self.accRead || {}).own;
      if (r.acc !== undefined) self.accRead = r.acc;   // a read that found nothing new moves no seq, but the last-read line still updates
      if (r.state && r.state.seq !== self._seq) { self._apply(r); self._emit({ action: 'poll' }); }
      else if ((self.accRead || {}).own !== own0) self._emit({ action: 'poll' });   // the AccSaber sign-in ran out: show Sign in again
      else if (r.online && (r.online.slice().sort().join() !== (self.online || []).slice().sort().join())) { self.online = r.online; self._emit({ action: 'online' }); }
    }).catch(function (e) { if (e && e.code === 'no-access' && e.access === 'signin') location.reload(); });   // their sign-in ran out: show the sign-in page, not a frozen game
  };
  // The open page's quiet look at the player's own AccSaber missions. The server sends the game back only when it found
  // something; otherwise this gives null and nothing is redrawn.
  LiveStore.prototype.accAuto = function () {
    var self = this;
    return this.post('/api/act', { action: 'verify', args: { auto: true } }).then(function (r) {
      if (r.state) { self._apply(r); self._emit({ action: 'verify', result: r.result }); return r.result; }
      var own0 = (self.accRead || {}).own;
      if (r.acc !== undefined) self.accRead = r.acc;
      if ((self.accRead || {}).own !== own0) self._emit({ action: 'poll' });
      return null;
    });
  };
  LiveStore.prototype.act = function (name, a) {
    var self = this;
    return this._fetch('/api/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: name, args: a || {} }) })
      .then(function (r) { self._apply(r); self._emit({ action: name, result: r.result }); return r.result; });
  };
  function json(r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (!r.ok) { var e = new Error(j.error || ('Request failed (' + r.status + ')')); e.code = j.code; e.access = j.access; e.status = r.status; throw e; }
      return j;
    });
  }

  // A closed door instead of the game: not signed in, waiting to be let in, or server not reachable.
  function Gate(kind, api, cfg) {
    this.mode = 'gate'; this.kind = kind; this.api = api ? api.replace(/\/+$/, '') : ''; this.user = (cfg && cfg.user) || null; this.startsAt = (cfg && cfg.startsAt) || null;
    this.clan = (cfg && cfg.clan) || ''; this.clans = (cfg && cfg.clans) || []; this.theme = (cfg && cfg.theme) || '';
    this.hidden = (cfg && cfg.hidden) || null; this.hall = (cfg && cfg.hall) || []; this.isHost = false; this.me = null;
    this.cfgUrl = this.api ? this.api + withClan('/api/config', this.clan) : '';
  }
  // Between games: ask now and then whether the next board has been revealed yet.
  Gate.prototype.stillHidden = function () {
    var t = token();
    return fetch(this.cfgUrl, { headers: t ? { authorization: 'Bearer ' + t } : {} }).then(function (r) { return r.json(); }).then(function (c) { return !!(c && c.hidden); }, function () { return true; });
  };
  Gate.prototype.loginUrl = LiveStore.prototype.loginUrl;
  Gate.prototype.logout = LiveStore.prototype.logout;

  // The demo game only runs on your own computer (opening the files, or localhost) for designing and testing.
  function isLocal() { return location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname); }

  function detect() {
    var q = new URLSearchParams(location.search);
    var api = (root.CGConfig && root.CGConfig.api) || '';
    if (isLocal() && (!api || q.get('demo') === '1')) return Promise.resolve(new DemoStore());
    if (!api) return Promise.resolve(new Gate('closed'));
    if (/^#(noclan|noservers)$/.test(location.hash)) { var why = location.hash.slice(1); history.replaceState(null, '', location.pathname + location.search); return Promise.resolve(new Gate(why, api)); }
    takeAccFromHash();
    takeTokenFromHash();
    var t = token(), want = takeClanFromUrl() || savedClan();
    return fetch(api.replace(/\/+$/, '') + withClan('/api/config', want), { headers: t ? { authorization: 'Bearer ' + t } : {} })
      .then(function (r) { if (!r.ok) throw new Error('no api'); return r.json(); })
      .then(function (cfg) {
        if (!cfg || !cfg.live) return new Gate('down', api);
        if (cfg.access === 'signin' || !cfg.user) return new Gate('signin', api, cfg);
        // In more than one clan server and never picked: ask which game first.
        if ((cfg.clans || []).length > 1 && !want) return new Gate('choose', api, cfg);
        if (cfg.clan) saveClan(cfg.clan);
        if (cfg.hidden && (cfg.access === 'ok' || cfg.access === 'pending')) return new Gate('between', api, cfg);
        if (cfg.access === 'ok' || cfg.access === 'pending') return new LiveStore(api, cfg);
        return new Gate('signin', api, cfg);
      }, function () { return new Gate('down', api); });
  }

  root.CGStore = { detect: detect, switchClan: switchClan, DemoStore: DemoStore, LiveStore: LiveStore, DEMO_PLAYERS: DEMO_PLAYERS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
