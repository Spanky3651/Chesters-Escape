/*
 * Chester's Escape - game engine
 * Pure rules, no DOM. Runs in the browser (demo mode) and inside the
 * Cloudflare Worker (live mode), so both always play by the same rules.
 *
 * Board model
 *   board.spaces  { id: { id, x, y, type, kind?, bsr?, n?, turns?, to? } }
 *   board.routes  { longer: [ids...], riskier: [ids...] }  (each ends on the exit)
 *   board.starts  { longer: {x,y,label}, riskier: {x,y,label} }
 *   A player's position is an index into their route. -1 means the start marker.
 *
 * Space types
 *   map    play a map (bsr: one or more keys, any one counts)
 *   task   event that blocks until its map is played ("Chased by a cat! !bsr 20848 to continue")
 *   card   draw a card
 *   move   move n spaces (n can be negative)
 *   skip   lose `turns` turns
 *   start  back to the start marker
 *   warp   jump to space `to` (river currents), the destination applies normally
 *   safe   nothing happens
 *   exit   the gates, you escaped
 */
(function (root) {
  'use strict';

  var VERSION = 1;

  var DEFAULTS = {
    dieSides: 4,
    exactFinish: false,      // true = you need the exact roll to reach the exit
    oneFinishPerDay: true,   // the first three escape one per day (the next one waits at the gate); after that, any day
    oneRollPerDay: true,
    cutoffHour: 0,           // local hour the day rolls over (0 = midnight)
    cutoffMinute: 59,
    timeZone: 'America/New_York',
    remindHour: 19,          // roll reminders for players who turned them on (null = off)
    missionPush: true,       // AccSaber mode: push a player when the game finds their daily mission, weekly bonus or lifeline back
    finishPush: true,        // push the hosts when a player finishes, with their place
    accsaber: false          // AccSaber mode: no maps, a daily AccSaber mission earns the day's roll
  };

  // ---- AccSaber mode -----------------------------------------------------------
  // The roll is earned on AccSaber instead of with a map: finish one daily mission after the reset
  // and today's roll unlocks. The first weekly mission each week adds one bonus roll, kept until used.
  // p.acc holds the player's mission counts from AccSaber's public leaderboard:
  //   d/base/cur   game day, daily count at the day's start, daily count now
  //   wk/wbase/wcur  AccSaber week, weekly count at the week's start, weekly count now
  //   wGot         the week the bonus roll was given
  //   ds/ws        when base and wbase were set: a mission finished since then isn't in them (accOwn)
  var ACC_WEEK0 = Date.UTC(1970, 0, 5, 4);   // a Monday, 4:00 AM UTC (AccSaber's weekly reset)
  function isAcc(s) { return !!(s && s.settings && s.settings.accsaber); }
  function accWeek(t) { return Math.floor(((t || now()) - ACC_WEEK0) / (7 * 86400000)); }
  function accDaily(s, p) { var a = p.acc; return !!(a && a.d === s.day && a.cur > a.base); }
  // Lifelines: on a day the dailies are too hard, a lifeline stands in for the day's mission. Everyone
  // starts with LIFELINES; finishing both dailies in one game day earns one back, never above LIFELINES.
  // A daily finished later the same game day gives the lifeline used that day back, so rolling early
  // with one ends the same as waiting for the daily would have.
  // Still one roll a day: a lifeline only unlocks that day's roll, it never adds one.
  var LIFELINES = 3;
  function lifeLeft(p) { return p.lifelines == null ? LIFELINES : p.lifelines; }
  function canLifeline(s, pid) {
    var p = s.players[pid];
    if (!isAcc(s) || !p) return { ok: false, code: 'no-lifeline', reason: 'Lifelines are only in AccSaber games.' };
    var c = canRoll(s, pid);
    if (!c.ok && c.code !== 'mission') return c;
    if (p.rolledDay === s.day || accDaily(s, p)) return { ok: false, code: 'no-lifeline', reason: 'You don\'t need a lifeline today.' };
    if (lifeLeft(p) < 1) return { ok: false, code: 'no-lifeline', reason: 'You have no lifelines left. Finish both dailies in one day to earn one back.' };
    return { ok: true };
  }
  // The player's AccSaber ID. It comes from their AccSaber sign-in; games from before that (Dec 2026) used the
  // BeatLeader ID, which is the same number on AccSaber.
  function accIdOf(p) { return (p && (p.accId || p.blId)) || ''; }
  // New mission counts from AccSaber. counts: { AccSaber ID: { d, w } }. known: { d, w } says whether the
  // whole list was read for that pool, so a player missing from it has done none. rebase: this read
  // was taken right at the reset, so today's count starts from it.
  // clanWant: the AccSaber clan players must be in (a slug); someone seen outside it is paused until they're back.
  function accUpdate(s, counts, at, known, rebase, clanWant) {
    var wk = accWeek(at), changed = false;
    s.order.forEach(function (pid) {
      var p = s.players[pid], aid = accIdOf(p); if (!p || !aid || p.finished) return;
      var c = counts[aid] || {}, a = p.acc || (p.acc = {});
      if (clanWant && c.c !== undefined && !p.clanOk) {   // clanOk: the host let them play anyway
        var inClan = c.c === clanWant;
        if (!inClan && !p.paused) { p.paused = 'clan'; changed = true; if (s.status === 'running') emit(s, p, { t: 'paused' }); }
        else if (inClan && p.paused === 'clan') { delete p.paused; changed = true; if (s.status === 'running') emit(s, p, { t: 'unpaused' }); }
      }
      var d = c.d != null ? c.d : known.d ? 0 : null, w = c.w != null ? c.w : known.w ? 0 : null;
      // Counts only ever go up. A lower one means the player slipped between pages of the list.
      if (d != null && a.cur > d) d = a.cur;
      if (w != null && a.wcur > w) w = a.wcur;
      if (d != null) {
        if (a.d !== s.day || rebase) { a.base = rebase || a.cur == null ? d : a.cur; a.d = s.day; a.ds = now(); changed = true; }
        var was = a.cur > a.base;
        if (a.cur !== d) { a.cur = d; changed = true; }
        // paused: the clan check above already paused them, so the daily doesn't unlock a roll (the thread says so).
        if (!was && a.cur > a.base && s.status === 'running') emit(s, p, p.paused ? { t: 'mission', paused: true } : { t: 'mission' });
        // A daily after a lifeline roll the same game day: that lifeline comes back.
        if (a.cur > a.base && a.lifeUsed === s.day && a.lifeRefund !== s.day && s.status === 'running' && lifeLeft(p) < LIFELINES) {
          a.lifeRefund = s.day; p.lifelines = lifeLeft(p) + 1; changed = true;
          emit(s, p, { t: 'lifeline-back', refund: true });
        }
        // Both dailies done in one game day: a lifeline back, if one was used.
        if (a.cur - a.base >= 2 && a.lifeDay !== s.day && s.status === 'running' && lifeLeft(p) < LIFELINES) {
          a.lifeDay = s.day; p.lifelines = lifeLeft(p) + 1; changed = true;
          emit(s, p, { t: 'lifeline-back' });
        }
      }
      if (w != null) {
        if (a.wk !== wk) {
          var fresh = rebase || a.wcur == null;
          a.wbase = fresh ? w : a.wcur; a.ws = fresh ? now() : wkFrom(a, wk); a.wk = wk; changed = true;
        }
        if (a.wcur !== w) { a.wcur = w; changed = true; }
        if (w > a.wbase && a.wGot !== wk && s.status === 'running') {
          a.wGot = wk; p.accBonus = (p.accBonus || 0) + 1; changed = true;
          emit(s, p, { t: 'weekly' });
        }
      }
    });
    if (changed) s.seq++;
    return changed;
  }
  // When a new AccSaber week's count starts: the reset, or the day's turn if that ran late (its read already counted
  // what was finished up to then).
  function wkFrom(a, wk) { return Math.max(ACC_WEEK0 + wk * 7 * 86400000, a.ds || 0); }
  // A player's own missions, read with their AccSaber sign-in, which shows a finished one long before the public list
  // does. list: [{ id, pool, completedAt, status }]. The ones finished since the day's (or week's) count started are
  // added to where it started, and accUpdate keeps the higher of that and the public count, so the public list
  // catching up later never counts a mission twice. Returns true when something new was found.
  function accOwn(s, pid, list, at) {
    var p = s.players[pid], a = p && p.acc, aid = accIdOf(p);
    if (!isAcc(s) || s.status !== 'running' || !a || !aid || p.finished || a.cur == null || a.d !== s.day || !a.ds) return false;
    var done = function (pool, from) {
      var ids = {};
      (list || []).forEach(function (m) {
        if (!m || m.id == null || String(m.pool || '').toLowerCase() !== pool || (m.status && String(m.status).toLowerCase() !== 'completed')) return;
        if (Date.parse(m.completedAt) >= from) ids[m.id] = 1;
      });
      return Object.keys(ids).length;
    };
    var c = {}, one = {}, wk = accWeek(at), same = a.wk === wk, d = done('daily', a.ds);
    if (d) c.d = a.base + d;
    var from = same ? a.ws : wkFrom(a, wk), w = a.wcur != null && from ? done('weekly', from) : 0;
    if (w) c.w = (same ? a.wbase : a.wcur) + w;
    one[aid] = c;
    return accUpdate(s, one, at, { d: false, w: false });
  }
  // Map game with a BeatLeader clan: a player seen outside it is paused ('bl') until they're back in it.
  // Only while the game runs; the host's "let them play" (clanOk) wins.
  function blClanSeen(s, pid, inClan) {
    var p = s.players[pid];
    if (!p || p.finished || p.clanOk || s.status !== 'running') return false;
    if (!inClan && !p.paused) { p.paused = 'bl'; emit(s, p, { t: 'paused', on: 'bl' }); s.seq++; return true; }
    if (inClan && p.paused === 'bl') { delete p.paused; emit(s, p, { t: 'unpaused', on: 'bl' }); s.seq++; return true; }
    return false;
  }
  // The host lets a paused player play again, and the clan check leaves them alone from then on.
  function unpause(s, pid) {
    var p = s.players[pid]; if (!p) return false;
    p.clanOk = true;
    if (p.paused) { delete p.paused; if (s.status === 'running') emit(s, p, { t: 'unpaused' }); }
    s.seq++;
    return true;
  }
  // The host hands out this AccSaber week's bonus roll, for a player whose weekly mission the game
  // missed (done before their first mission read, say). It counts as the week's bonus, so a weekly
  // the game sees later this week doesn't add a second one. Returns an error string or null.
  function giveWeekly(s, pid) {
    var p = s.players[pid];
    if (!p) return 'No such player.';
    if (!isAcc(s)) return 'Only AccSaber games have weekly bonus rolls.';
    if (s.status !== 'running') return 'The game has not started yet.';
    if (p.finished) return p.name + ' has already finished.';
    var a = p.acc || (p.acc = {}), wk = accWeek(now());
    if (a.wGot === wk) return p.name + ' already got this week\'s bonus roll.';
    a.wGot = wk; p.accBonus = (p.accBonus || 0) + 1;
    emit(s, p, { t: 'weekly', host: true });
    s.seq++;
    return null;
  }
  // At the day's turn: today's count starts where yesterday's ended (the worker reads it again
  // right after the reset to make it exact).
  function accNewDay(s) {
    s.order.forEach(function (pid) { var a = s.players[pid].acc; if (a && a.cur != null) { a.base = a.cur; a.d = s.day; a.ds = now(); } });
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function now() { return Date.now(); }
  function rngInt(rng, n) { return Math.floor((rng || Math.random)() * n); }

  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) { var j = rngInt(rng, i + 1); var t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }

  // ---- game setup -------------------------------------------------------------
  function createGame(opts) {
    var board = clone(opts.board);
    var cards = clone(opts.cards || []);
    var s = {
      v: VERSION,
      id: opts.id || ('g' + now().toString(36)),
      title: opts.title || board.title || "Chester's Escape",
      themeId: opts.themeId || board.themeId || 'cemetery',
      board: board,
      cards: cards,
      deck: shuffle(cards.map(function (c) { return c.id; }), opts.rng),
      discard: [],
      settings: Object.assign({}, DEFAULTS, opts.settings || {}),
      day: 1,
      status: opts.status || 'running',     // signup | running | finished
      startsAt: opts.startsAt || null,      // signup only: when the first roll unlocks (ms)
      endsAt: opts.endsAt || null,          // optional: when the game locks and the standings freeze (ms)
      startedAt: opts.startedAt || now(),
      players: {},
      order: [],          // join order
      finishOrder: [],
      events: [],         // global feed, newest last
      seq: 0
    };
    return s;
  }

  function addPlayer(s, info) {
    if (s.players[info.id]) {
      var p0 = s.players[info.id];
      ['name', 'avatar', 'blId', 'accId', 'color', 'bot', 'discordId'].forEach(function (k) { if (info[k] != null) p0[k] = info[k]; });
      return p0;
    }
    var p = {
      id: info.id, name: info.name || 'Player', avatar: info.avatar || '', blId: info.blId || '', discordId: info.discordId || '',
      color: info.color || '', bot: !!info.bot,
      route: null, pos: -1, tasks: [], skip: 0, skippedDay: 0, rolledDay: 0, extraRoll: false, shield: false,
      claims: [], finished: null, rolls: 0, joinedAt: now()
    };
    if (info.accId) p.accId = info.accId;   // AccSaber games only
    s.players[p.id] = p; s.order.push(p.id);
    emit(s, p, { t: 'join' });
    return p;
  }

  function removePlayer(s, pid) {
    if (!s.players[pid]) return;
    delete s.players[pid];
    s.order = s.order.filter(function (x) { return x !== pid; });
    s.finishOrder = s.finishOrder.filter(function (x) { return x !== pid; });
    renumberFinish(s);
    // Before the game starts, someone who leaves takes their sign-up moments out of the thread too.
    if (s.status === 'signup') dropOrphans(s);
  }
  // A finisher taken off the podium mid-game (removed, reset or moved back): everyone who finished after
  // them moves up a place, so no place repeats. Once the game is over the final standings are kept as they were.
  function renumberFinish(s) {
    if (s.status === 'finished') return;
    s.finishOrder.forEach(function (x, i) { var q = s.players[x]; if (q && q.finished) q.finished.place = i + 1; });
  }
  function dropOrphans(s) {
    var gone = {};
    s.events = s.events.filter(function (e) { if (e.pre && e.pid && !s.players[e.pid]) { gone[e.id] = 1; return false; } return true; });
    if (s.reactions) Object.keys(s.reactions).forEach(function (k) { if (gone[k]) delete s.reactions[k]; });
  }

  // Host tool during sign-ups: take everyone off the board.
  function clearPlayers(s) {
    if (s.status !== 'signup') return false;
    s.order.slice().forEach(function (pid) { removePlayer(s, pid); });
    return true;
  }
  function signupsOpen(s) { return !(s.status === 'signup' && (s.signupsClosed || s.hidden)); }
  // Hidden board between games: until the reveal, players see a "next board is a secret" page instead of
  // this game, and nobody can join. s.hidden.until is when it reveals itself (null: when the host does).
  function isHidden(s) { return !!(s && s.status === 'signup' && s.hidden); }
  function hide(s, on, until) {
    if (s.status !== 'signup') return false;
    if (on) s.hidden = { until: until || null }; else delete s.hidden;
    s.seq++;
    return true;
  }
  // The reveal: the board shows and sign-ups open.
  function reveal(s) {
    if (!isHidden(s)) return false;
    delete s.hidden; delete s.signupsClosed;
    s.seq++;
    return true;
  }

  function chooseRoute(s, pid, route) {
    var p = need(s, pid);
    if (p.route) throw err('route-set', 'Your route is already locked in.');
    if (!s.board.routes[route]) throw err('bad-route', 'That route does not exist.');
    p.route = route; p.pos = -1;
    emit(s, p, { t: 'route', route: route });
    return p;
  }

  // ---- helpers ---------------------------------------------------------------
  function err(code, msg) { var e = new Error(msg); e.code = code; return e; }
  function need(s, pid) { var p = s.players[pid]; if (!p) throw err('no-player', 'Player not found.'); return p; }
  function routeOf(s, p) { return (p && p.route && s.board.routes[p.route]) || []; }
  function spaceAt(s, p) { var r = routeOf(s, p); return p.pos >= 0 && p.pos < r.length ? s.board.spaces[r[p.pos]] : null; }
  function exitIndex(s, p) { return routeOf(s, p).length - 1; }
  function progress(s, p) {
    if (p.finished) return 1;
    var r = routeOf(s, p); if (!r.length) return 0;
    return Math.max(0, (p.pos + 1) / r.length);
  }
  function remaining(s, p) { var r = routeOf(s, p); return r.length ? (r.length - 1 - p.pos) : null; }
  // Spaces left only compare between players who walk the same spaces to the exit: the same route,
  // or both already on the stretch the routes share at the end. The routes differ in length, so
  // anywhere else "ahead", "behind" and "passed" would say nothing real.
  function sharedTail(s, a, b) {
    var x = s.board.routes[a] || [], y = s.board.routes[b] || [], k = 0;
    while (k < x.length && k < y.length && x[x.length - 1 - k] === y[y.length - 1 - k]) k++;
    return k;
  }
  function sameTrackLeft(s, ra, la, rb, lb) {
    if (!ra || !rb) return false;
    if (ra === rb) return true;
    var k = sharedTail(s, ra, rb);
    return la != null && lb != null && la < k && lb < k;
  }
  // Comeback measures how much of your own route is done (start 0, exit 1), not spaces left, so a
  // longer route never makes you look last. Shares compare as fractions n/d with cross-multiplying.
  function routeShare(s, p, pos) {
    var len = (s.board.routes[p.route] || []).length;
    if (p.finished && pos == null) return { n: 1, d: 1 };
    return len ? { n: Math.max(0, pos + 1), d: len } : null;
  }
  function shareCmp(a, b) { return a.n * b.d - b.n * a.d; }
  // Who was alone in last place, by share of route done, when this day began (4+ racing).
  function lastAtDayStart(s, dayId) {
    var racers = s.order.filter(function (pid) { return s.players[pid].route; });
    if (racers.length < 4) return null;
    var pos = positionsBefore(s, dayId), sh = {};
    racers.forEach(function (pid) { if (pos[pid] != null) { var x = routeShare(s, s.players[pid], pos[pid]); if (x) sh[pid] = x; } });
    var ids = Object.keys(sh); if (ids.length < 4) return null;
    var low = ids.reduce(function (m, k) { return shareCmp(sh[k], sh[m]) < 0 ? k : m; }, ids[0]);
    var at = ids.filter(function (k) { return shareCmp(sh[k], sh[low]) === 0; });
    return at.length === 1 && shareCmp(sh[low], { n: 1, d: 1 }) < 0 ? low : null;
  }
  // Place by share of route done right now (finished players count as done); ties share a place.
  function sharePlaces(s) {
    var racers = s.order.filter(function (pid) { return s.players[pid].route; }), sh = {}, out = {};
    racers.forEach(function (pid) { var p = s.players[pid]; sh[pid] = p.finished ? { n: 1, d: 1 } : routeShare(s, p, p.pos) || { n: 0, d: 1 }; });
    racers.forEach(function (pid) { out[pid] = 1 + racers.filter(function (q) { return shareCmp(sh[q], sh[pid]) > 0; }).length; });
    return out;
  }
  function sameTrack(s, a, b) { return !!(a && b) && sameTrackLeft(s, a.route, remaining(s, a), b.route, remaining(s, b)); }

  function emit(s, p, ev) {
    ev.id = ++s.seq; ev.pid = p ? p.id : null; ev.day = s.day; ev.at = ev.at || now();
    if (s.status === 'signup') ev.pre = true;
    s.events.push(ev);
    if (s.events.length > 800) {
      // The oldest moments leave the log, but what they count toward (stats, badges, reactions
      // received) is kept in s.tally so nothing earned early in a big game goes missing.
      var cut = s.events.length - 800;
      for (var i = 0; i < cut; i++) foldEvent(s, s.events[i]);
      s.events.splice(0, cut);
      if (s.reactions) {
        var oldest = s.events[0].id;
        Object.keys(s.reactions).forEach(function (k) {
          if (Number(k) >= oldest) return;
          var gone = s.tally && s.tally.ev && s.tally.ev[k];
          if (gone && s.players[gone]) { var r = s.reactions[k]; Object.keys(r).forEach(function (em) { tallyFor(s, gone).rx += r[em].filter(function (q) { return q !== gone; }).length; }); }
          delete s.reactions[k];
        });
      }
      if (s.tally) delete s.tally.ev;
    }
    return ev;
  }

  // Emoji reactions on moments in the game thread (scores, escapes, setbacks...). Tapping the
  // same one again takes it back. Stored per event as { emoji: [player ids] }.
  // The game's own reactions (drawn and animated by the page): SS, fire, let's go, love it (the cat), no way, fist bump, medal, the saber cube, popcorn, LOL, press F,
  // salty, RIP, the theme's hero, crying, sweating, rage, hurry up, strong and heartbroken, plus the secret hummingbird, MSploit, Nic, Road, Lumberjack462 and Beeple (hold Strong, Fire, Popcorn, Stuck!, Let's go! or Hype! in the picker). Reactions saved under an older set (plain emoji, then
  // GG, full combo, miss, bomb, o7, pat pat) map onto the closest current one so they still count and can be taken back.
  var REACTIONS = ['ss', 'fire', 'letsgo', 'love', 'jaw', 'bump', 'medal', 'sabers', 'popcorn', 'lol', 'pressf', 'salt', 'rip', 'hero', 'cry', 'sweat', 'rage', 'hurry', 'strong', 'broken', 'hbird', 'msploit', 'nic', 'mud', 'hype', 'road', 'lj', 'beeple'];
  var LEGACY_REACTIONS = { '\uD83D\uDC4F': 'letsgo', '\uD83C\uDF89': 'letsgo', '\uD83D\uDD25': 'fire', '\uD83D\uDE02': 'salt', '\uD83D\uDC80': 'rip', '\uD83D\uDE31': 'jaw', gg: 'letsgo', fc: 'ss', miss: 'pressf', bomb: 'pressf', salute: 'bump', pat: 'pressf' };
  // Someone signed in who isn't on the board can react too: pass who ({ name, avatar }) and
  // their name is kept with the game so the thread can show it.
  function react(s, pid, evId, emoji, who) {
    if (!s.players[pid]) {
      if (!who || !who.name) need(s, pid);
      s.fans = s.fans || {};
      s.fans[pid] = { id: pid, name: String(who.name).slice(0, 60), avatar: String(who.avatar || '').slice(0, 300) };
    }
    if (REACTIONS.indexOf(emoji) < 0) throw err('bad-emoji', 'Pick one of the reactions.');
    evId = Number(evId);
    if (!s.events.some(function (e) { return e.id === evId; })) throw err('no-event', 'That moment is no longer in the thread.');
    s.reactions = s.reactions || {};
    var r = s.reactions[evId] = s.reactions[evId] || {};
    var keys = [emoji].concat(Object.keys(LEGACY_REACTIONS).filter(function (k) { return LEGACY_REACTIONS[k] === emoji; }));
    var had = keys.some(function (k) { return r[k] && r[k].indexOf(pid) >= 0; });
    if (had) keys.forEach(function (k) { if (r[k]) { r[k] = r[k].filter(function (q) { return q !== pid; }); if (!r[k].length) delete r[k]; } });
    else (r[emoji] = r[emoji] || []).push(pid);
    if (!Object.keys(r).length) delete s.reactions[evId];
    s.seq++;
    return s.reactions[evId] || {};
  }

  // A player, or someone who only reacted. Null when neither.
  function reactor(s, pid) { return s.players[pid] || (s.fans && s.fans[pid]) || null; }

  // Spaces left for everyone still racing (escaped players count as -1).
  function leftMap(s) {
    var m = {};
    s.order.forEach(function (pid) { var q = s.players[pid]; if (q.route) m[pid] = q.finished ? -1 : remaining(s, q); });
    return m;
  }
  // After a roll: who this player really moved past (same track only, see sameTrack).
  // same: true marks passes logged this way; older ones could name players on the other route.
  function passCheck(s, p, before) {
    if (p.finished || before[p.id] == null) return;
    var mine = remaining(s, p), over = [];
    Object.keys(before).forEach(function (q) {
      if (q === p.id || before[q] < 0 || !s.players[q] || s.players[q].finished || !sameTrack(s, p, s.players[q])) return;
      if (before[q] < before[p.id] && mine < remaining(s, s.players[q])) over.push(q);
    });
    if (over.length) emit(s, p, { t: 'pass', over: over, same: true });
  }
  // Who a pass event went past. Older passes keep only players on the passer's own route.
  function passedOver(s, e) {
    var p = s.players[e.pid];
    return (e.over || []).filter(function (q) { var o = s.players[q]; return o && (e.same || (p && o.route === p.route)); });
  }

  // ---- rolling ---------------------------------------------------------------
  function canRoll(s, pid) {
    var p = s.players[pid];
    if (!p) return { ok: false, code: 'no-player', reason: 'Join the game first.' };
    if (s.status !== 'running') return { ok: false, code: 'not-running', reason: s.status === 'signup' ? 'The game has not started yet.' : 'The game is over.' };
    if (p.finished) return { ok: false, code: 'finished', reason: 'You already made it out.' };
    if (!p.route) return { ok: false, code: 'no-route', reason: 'Pick your route first.' };
    if (p.tasks.length) return { ok: false, code: 'task', reason: p.tasks.length > 1 ? 'Play your ' + p.tasks.length + ' maps first.' : 'Play your map first.' };
    if (p.skippedDay === s.day) return { ok: false, code: 'skip', reason: 'You lose this turn.' };
    if (p.paused) return { ok: false, code: 'paused', reason: p.paused === 'bl' ? 'You left the clan on BeatLeader, so your rolls are paused. Add it back on beatleader.com, then check again.' : 'You left the clan on AccSaber, so your rolls are paused. Rejoin it, then check again.' };
    if (isAcc(s)) {
      // A bonus roll (a Roll again card, or a made-up day) is good today even after a weekly bonus roll or
      // before the day's mission: extraRoll is cleared at the day's turn, so it is always today's.
      if (p.extraRoll || (p.rolledDay !== s.day && accDaily(s, p))) return { ok: true };
      // Only the saved weekly bonus allows a roll right now: ok, but marked, so reminders and the
      // status line don't call the player "ready to roll" when they can only spend the bonus.
      if (p.accBonus > 0) return { ok: true, bonus: true };
      if (p.rolledDay === s.day) return { ok: false, code: 'rolled', reason: 'You already rolled today.' };
      return { ok: false, code: 'mission', reason: 'Finish an AccSaber daily mission to unlock today\'s roll.' };
    }
    if (s.settings.oneRollPerDay && p.rolledDay === s.day && !p.extraRoll) return { ok: false, code: 'rolled', reason: 'You already rolled today.' };
    return { ok: true };
  }

  function roll(s, pid, opts) {
    opts = opts || {};
    var life = !!opts.lifeline;
    var c = life ? canLifeline(s, pid) : canRoll(s, pid);
    if (!c.ok) throw err(c.code, c.reason);
    var p = s.players[pid];
    var sides = s.settings.dieSides || 4;
    var n = opts.forced || (rngInt(opts.rng, sides) + 1);
    var bonus = !life && p.extraRoll && (p.rolledDay === s.day || (isAcc(s) && !accDaily(s, p)));
    // AccSaber mode: the day's roll needs today's mission; without it, a saved weekly bonus roll is
    // used, unless the player chose to spend a lifeline on the day's roll instead.
    var weekly = !life && !bonus && isAcc(s) && !(p.rolledDay !== s.day && accDaily(s, p)) && p.accBonus > 0;
    if (bonus) p.extraRoll = false;
    if (life) { p.lifelines = lifeLeft(p) - 1; (p.acc || (p.acc = {})).lifeUsed = s.day; }
    if (weekly) p.accBonus--; else if (!bonus) p.rolledDay = s.day;   // a bonus roll before the day's own roll leaves that one waiting
    p.rolls++;
    var before = leftMap(s);
    var start = emit(s, p, { t: 'roll', n: n, from: p.pos, bonus: bonus || weekly, weekly: weekly || undefined, lifeline: life || undefined });
    var steps = [];
    var ctx = { rng: opts.rng, steps: steps, depth: 0, firstEvent: start.id };
    var target = p.pos + n, last = exitIndex(s, p);
    if (target > last && s.settings.exactFinish) {
      emit(s, p, { t: 'overshoot', need: last - p.pos });
      mustPlay(s, p, ctx);
      return result(s, p, n, start.id, steps);
    }
    walk(s, p, Math.min(target, last), ctx);
    land(s, p, 'roll', ctx);
    mustPlay(s, p, ctx);
    passCheck(s, p, before);
    return result(s, p, n, start.id, steps);
  }

  // Every roll ends with a map to play. If the turn stops on a space without one
  // (a card, an event, lose a turn, back to start), the player gets a bonus map.
  // Exceptions: a Safe or Blank space, escaping, a bonus roll still to take today, or a lose-a-turn card
  // drawn this turn: losing the turns is the setback, so no map on top of it (Nov 28 2026). A lose-a-turn
  // space still comes with a map.
  function mustPlay(s, p, ctx) {
    if (isAcc(s)) return;   // AccSaber mode has no maps
    if (p.finished || p.tasks.length || p.extraRoll) return;
    if (ctx && ctx.firstEvent != null && s.events.some(function (e) { return e.id >= ctx.firstEvent && e.pid === p.id && e.t === 'skip' && e.card; })) return;
    var sp = spaceAt(s, p);
    if (sp && (sp.type === 'safe' || sp.type === 'blank' || sp.type === 'exit')) return;
    var keys = pickBonus(s, ctx && ctx.rng, p);
    if (keys.length) addTask(s, p, { bsr: keys, space: sp ? sp.id : null, bonus: true, source: 'bonus' });
  }

  function result(s, p, n, fromId, steps) {
    return { roll: n, steps: steps, events: s.events.filter(function (e) { return e.id >= fromId; }), player: p };
  }

  // Move the token one space at a time so the UI can animate each hop.
  function walk(s, p, to, ctx) {
    var dir = to >= p.pos ? 1 : -1;
    while (p.pos !== to) { p.pos += dir; ctx.steps.push(p.pos); }
  }

  function jump(s, p, to, ctx) { p.pos = to; ctx.steps.push({ jump: to }); }

  // Apply whatever is on the current space.
  // via: 'roll' (normal landing), 'effect' (moved by a card or move space), 'warp' (board current)
  function land(s, p, via, ctx) {
    ctx.depth++;
    if (ctx.depth > 8) return;
    var last = exitIndex(s, p);
    if (p.pos >= last) { p.pos = last; return finish(s, p, ctx); }
    if (p.pos < 0) { p.pos = -1; return; }
    var sp = spaceAt(s, p);
    if (!sp) return;
    var chained = via === 'effect';   // a space reached by a card or event only applies if it has a map
    emit(s, p, { t: 'land', space: sp.id, via: via });
    switch (sp.type) {
      case 'map':
      case 'task':
        if (isAcc(s)) break;
        spaceTask(s, p, sp, ctx && ctx.rng);
        break;
      case 'card':
        if (chained) { emit(s, p, { t: 'rest', reason: 'no-chain-card', space: sp.id }); break; }
        drawCard(s, p, ctx);
        break;
      case 'move':
        if (chained) { emit(s, p, { t: 'rest', reason: 'no-chain', space: sp.id }); break; }
        applyMove(s, p, sp.n, ctx, { space: sp.id });
        break;
      case 'skip':
        if (chained) { emit(s, p, { t: 'rest', reason: 'no-chain', space: sp.id }); break; }
        applySkip(s, p, sp.turns || 1, { space: sp.id });
        break;
      case 'start':
        if (chained) { emit(s, p, { t: 'rest', reason: 'no-chain', space: sp.id }); break; }
        if (useShield(s, p, { space: sp.id })) break;
        jump(s, p, -1, ctx);
        emit(s, p, { t: 'start', space: sp.id });
        break;
      case 'warp':
        var idx = routeOf(s, p).indexOf(sp.to);
        if (idx < 0) break;
        if (idx < p.pos && useShield(s, p, { space: sp.id })) break;
        jump(s, p, idx, ctx);
        emit(s, p, { t: 'warp', space: sp.id, to: sp.to });
        land(s, p, 'warp', ctx);
        break;
      case 'exit':
        finish(s, p, ctx);
        break;
      default:
        break;
    }
  }

  function applyMove(s, p, n, ctx, src) {
    if (!n) return;
    if (n < 0 && useShield(s, p, src)) return;
    var last = exitIndex(s, p);
    var to = Math.max(-1, Math.min(last, p.pos + n));
    // Exact roll on: only a roll can take you out. A card or space that would reach or pass the
    // exit stops you at the gate (one space short), and you still need the exact roll from there.
    var held = s.settings.exactFinish && n > 0 && to >= last;
    if (held) to = Math.max(p.pos, last - 1);
    var moved = to !== p.pos;
    if (moved) {
      emit(s, p, Object.assign({ t: 'move', n: held ? to - p.pos : n, from: p.pos, to: to }, src));
      walk(s, p, to, ctx);
    }
    if (held) emit(s, p, Object.assign({ t: 'overshoot', need: last - p.pos, held: true }, src));
    if (moved) land(s, p, 'effect', ctx);
  }

  function applySkip(s, p, turns, src) {
    if (useShield(s, p, src)) return;
    p.skip += turns;
    emit(s, p, Object.assign({ t: 'skip', turns: turns, total: p.skip }, src));
  }

  function useShield(s, p, src) {
    if (!p.shield) return false;
    p.shield = false;
    emit(s, p, Object.assign({ t: 'shield-used' }, src));
    return true;
  }

  // True when this player already cleared one of these maps in this game. p.clearedMaps keeps every
  // cleared key (the event log only keeps the newest events); the log covers clears from before it existed.
  function clearedBefore(s, p, keys) {
    var want = {};
    (keys || []).forEach(function (k) { want[String(k).toLowerCase()] = 1; });
    function hit(k) { return want[String(k).toLowerCase()]; }
    return (p.clearedMaps || []).some(hit) || s.events.some(function (e) { return e.t === 'cleared' && e.pid === p.id && (e.bsr || []).some(hit); });
  }

  // A map space's map. Landing on a space whose map this player already cleared gives a bonus map in
  // its place, so nobody has to play (and beat their score on) the same song twice (Dec 13 2026).
  // With no bonus map to give, the space's own map stays.
  function spaceTask(s, p, sp, rng) {
    if (sp.bsr && sp.bsr.length && clearedBefore(s, p, sp.bsr)) {
      var keys = pickBonus(s, rng, p);
      if (keys.length) return addTask(s, p, { bsr: keys, space: sp.id, bonus: true, source: 'bonus', repeat: true });
    }
    return addTask(s, p, { bsr: sp.bsr || [], space: sp.id, kind: sp.kind || null, source: 'space' });
  }

  // Games already running: an open space map this player already cleared becomes a bonus map.
  // A map already sent to the host stays until the host rules on it. Returns how many changed.
  function swapRepeats(s, rng) {
    if (!s || isAcc(s) || s.status !== 'running') return 0;
    var n = 0;
    s.order.forEach(function (pid) {
      var p = s.players[pid];
      if (!p || p.finished) return;
      p.tasks.slice().forEach(function (t) {
        if (t.source !== 'space' || !clearedBefore(s, p, t.bsr)) return;
        if (p.claims.some(function (c) { return c.task === t.id; })) return;
        var keys = pickBonus(s, rng, p);
        if (!keys.length) return;
        p.tasks = p.tasks.filter(function (x) { return x !== t; });
        addTask(s, p, { bsr: keys, space: t.space || null, bonus: true, source: 'bonus', repeat: true });
        n++;
      });
    });
    return n;
  }

  function addTask(s, p, task) {
    task.id = 't' + (++s.seq);
    task.since = now();
    task.day = s.day;
    p.tasks.push(task);
    emit(s, p, { t: 'task', task: task.id, bsr: task.bsr, space: task.space || null, card: task.card || null, bonus: task.bonus || undefined, repeat: task.repeat || undefined });
    return task;
  }

  // ---- cards -----------------------------------------------------------------
  // A new card set for the game (a theme with its own deck): fresh shuffled deck, nothing in the discard.
  function swapCards(s, cards, rng) {
    s.cards = clone(cards || []);
    s.deck = shuffle(s.cards.map(function (c) { return c.id; }), rng);
    s.discard = [];
  }
  // True when the two card lists are the same cards (same ids), only maybe worded differently.
  function sameCards(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    var ids = {}; a.forEach(function (c) { ids[c.id] = 1; });
    return b.every(function (c) { return ids[c.id]; });
  }

  function mapOnly(card) { return !!(card && card.effects && card.effects.length && card.effects.every(function (fx) { return fx.type === 'task'; })); }
  // AccSaber boards have no maps, so a card that only jumps you to the next map is set aside too.
  function jumpsToMap(card) { return !!(card && card.effects && card.effects.some(function (fx) { return fx.type === 'toNext' && (fx.kind || 'map') === 'map'; })); }
  function cardById(s, id) { for (var i = 0; i < s.cards.length; i++) if (s.cards[i].id === id) return s.cards[i]; return null; }

  function drawCard(s, p, ctx, forcedId) {
    if (!s.cards.length) return null;
    var id = forcedId;
    if (!id) {
      // AccSaber games have no maps, so a card that only hands out a bonus map is set aside unplayed.
      for (var tries = 0; tries <= s.cards.length && !id; tries++) {
        if (!s.deck.length) { s.deck = shuffle(s.discard.splice(0), ctx && ctx.rng); emit(s, null, { t: 'reshuffle' }); }
        id = s.deck.shift();
        if (id && isAcc(s) && (mapOnly(cardById(s, id)) || jumpsToMap(cardById(s, id)))) { s.discard.push(id); id = null; }
      }
      if (!id) return null;
    } else {
      s.deck = s.deck.filter(function (x) { return x !== id; });
    }
    s.discard.push(id);
    var card = cardById(s, id);
    emit(s, p, { t: 'card', card: id });
    (card.effects || []).forEach(function (fx) { applyCardEffect(s, p, fx, card, ctx || { steps: [], depth: 0 }); });
    return card;
  }

  function applyCardEffect(s, p, fx, card, ctx) {
    var src = { card: card.id };
    switch (fx.type) {
      case 'move': applyMove(s, p, fx.n, ctx, src); break;
      case 'skip': applySkip(s, p, fx.turns || 1, src); break;
      case 'again': p.extraRoll = true; emit(s, p, { t: 'again', card: card.id }); break;
      case 'shield': p.shield = true; emit(s, p, { t: 'shield', card: card.id }); break;
      case 'task':
        if (isAcc(s)) break;
        var keys = fx.bsr && fx.bsr.length ? fx.bsr : pickBonus(s, ctx && ctx.rng, p);
        addTask(s, p, { bsr: keys, card: card.id, source: 'card' });
        break;
      case 'toNext':
        var r = routeOf(s, p), want = fx.kind || 'map';
        for (var i = p.pos + 1; i < r.length; i++) {
          var sp = s.board.spaces[r[i]];
          if (sp.type === want || (want === 'map' && sp.type === 'task') || sp.type === 'exit') { applyMove(s, p, i - p.pos, ctx, src); return; }
        }
        break;
      default: break;
    }
  }

  // A board still on (part of) the built-in bonus list picks up newer built-in maps.
  // A board whose designer chose their own bonus maps is left alone.
  function upgradeBonus(board, builtIn) {
    var cur = (board && board.bonusMaps) || [];
    if (!board || !builtIn || cur.length >= builtIn.length) return false;
    if (!cur.every(function (k) { return builtIn.indexOf(k) >= 0; })) return false;
    board.bonusMaps = builtIn.slice();
    return true;
  }

  // A bonus map, preferring ones this player has not been given yet.
  function pickBonus(s, rng, p) {
    var pool = s.board.bonusMaps || [];
    if (!pool.length) return [];
    if (p) {
      var had = {};
      s.events.forEach(function (e) { if (e.t === 'task' && e.pid === p.id) (e.bsr || []).forEach(function (k) { had[String(k).toLowerCase()] = 1; }); });
      p.tasks.forEach(function (t) { (t.bsr || []).forEach(function (k) { had[String(k).toLowerCase()] = 1; }); });
      (p.clearedMaps || []).forEach(function (k) { had[k] = 1; });
      var fresh = pool.filter(function (k) { return !had[String(k).toLowerCase()]; });
      if (fresh.length) pool = fresh;
    }
    return [pool[rngInt(rng, pool.length)]];
  }

  // ---- tasks / verification ----------------------------------------------------
  function completeTask(s, pid, taskId, proof) {
    var p = need(s, pid);
    var i = -1;
    for (var k = 0; k < p.tasks.length; k++) if (p.tasks[k].id === taskId) i = k;
    if (i < 0) throw err('no-task', 'That map is already cleared.');
    var t = p.tasks.splice(i, 1)[0];
    p.claims = p.claims.filter(function (c) { return c.task !== taskId; });
    var done = p.clearedMaps || (p.clearedMaps = []);
    (t.bsr || []).forEach(function (k) { k = String(k).toLowerCase(); if (done.indexOf(k) < 0) done.push(k); });
    emit(s, p, { t: 'cleared', task: t.id, bsr: t.bsr, space: t.space || null, card: t.card || null, proof: proof || { by: 'host' } });
    return t;
  }

  // Player says "I played it" (score did not show on BeatLeader, e.g. not a new PB). Host approves.
  function claimTask(s, pid, taskId, info) {
    var p = need(s, pid);
    var t = p.tasks.filter(function (x) { return x.id === taskId; })[0];
    if (!t) throw err('no-task', 'That map is already cleared.');
    if (p.claims.some(function (c) { return c.task === taskId; })) throw err('claimed', 'Already sent to the host.');
    var c = { task: taskId, at: now(), note: (info && info.note) || '', url: (info && info.url) || '' };
    p.claims.push(c);
    emit(s, p, { t: 'claim', task: taskId, url: c.url });
    return c;
  }

  function rejectClaim(s, pid, taskId) {
    var p = need(s, pid);
    p.claims = p.claims.filter(function (c) { return c.task !== taskId; });
    // Sent in before the maps were swapped and turned down: now it moves to the new song.
    p.tasks.forEach(function (t) { if (t.id === taskId && t.swapLater) { t.was = (t.was || []).concat(t.bsr || []); t.bsr = t.swapLater; t.swappedAt = now(); delete t.swapLater; } });
    emit(s, p, { t: 'claim-rejected', task: taskId });
  }

  // Check a list of recent BeatLeader scores against a player's open tasks.
  // scores: [{ hash, time (unix seconds), diff, acc, id }]  hashesByKey: { bsrKey: hash }
  function matchScores(s, pid, scores, hashesByKey) {
    var p = need(s, pid), cleared = [];
    p.tasks.slice().forEach(function (t) {
      var hashes = (t.bsr || []).map(function (k) { return (hashesByKey[String(k).toLowerCase()] || '').toUpperCase(); }).filter(Boolean);
      var was = (t.was || []).map(function (k) { return (hashesByKey[String(k).toLowerCase()] || '').toUpperCase(); }).filter(Boolean);
      var hit = null;
      (scores || []).forEach(function (sc) {
        if (hit) return;
        var h = String(sc.hash || '').toUpperCase(), ms = sc.time * 1000;
        if (ms < t.since - 60000) return;
        if (hashes.indexOf(h) >= 0) hit = sc;
        // The board's maps were swapped while this one was open: a run of the old song from before
        // the swap still clears it, so a score BeatLeader hadn't reported yet isn't lost.
        else if (was.indexOf(h) >= 0 && t.swappedAt && ms <= t.swappedAt + 60000) { hit = sc; t.bsr = t.was.slice(); }
      });
      if (hit) cleared.push(completeTask(s, pid, t.id, { by: 'beatleader', score: hit.id || null, diff: hit.diff || '', mode: hit.mode || 'Standard', acc: hit.acc || null, mods: hit.mods || '' }));
    });
    return cleared;
  }

  // What to call a clear's difficulty. A Lawless run is also "ExpertPlus" on BeatLeader, so the mode
  // names it instead (Lawless is much harder): "Lawless" for Expert+, "Lawless Expert" otherwise.
  function diffLabel(diff, mode) {
    var d = String(diff || '').replace('ExpertPlus', 'Expert+');
    if (mode !== 'Lawless') return d;   // only Lawless is renamed; every other mode keeps its difficulty name
    return !d || d === 'Expert+' ? mode : mode + ' ' + d;
  }

  // Clears logged before the mode was kept have no proof.mode. Read it from the player's BeatLeader scores
  // (same shape as matchScores: id, hash, diff, acc, mode): the event by its score id, the stored best by
  // difficulty and accuracy. Returns how many events are still unknown.
  function fillModes(s, pid, scores, hashesByKey) {
    var open = 0, byId = {};
    (scores || []).forEach(function (sc) { if (sc.id != null) byId[sc.id] = sc; });
    s.events.forEach(function (e) {
      var pr = e.proof;
      if (e.t !== 'cleared' || e.pid !== pid || !pr || pr.by !== 'beatleader' || pr.mode !== undefined) return;
      var sc = pr.score != null ? byId[pr.score] : null;
      if (!sc) {
        // The score was beaten since: if every score the player has on that map and difficulty is one mode, it was that mode.
        var hs = (e.bsr || []).map(function (k) { return (hashesByKey[String(k).toLowerCase()] || '').toUpperCase(); }).filter(Boolean), modes = {}, n = 0;
        (scores || []).forEach(function (x) { if (hs.indexOf(String(x.hash || '').toUpperCase()) >= 0 && x.diff === pr.diff) { modes[x.mode || 'Standard'] = 1; n++; } });
        if (n && Object.keys(modes).length === 1) sc = { mode: Object.keys(modes)[0] };
      }
      if (sc) { pr.mode = sc.mode || 'Standard'; s.seq++; } else open++;
    });
    var t = tallyOf(s, pid);
    if (t && t.best && t.best.mode === undefined) {
      var h = String(hashesByKey[String(t.best.key || '').toLowerCase()] || '').toUpperCase(), hit = null;
      (scores || []).forEach(function (sc) { if (!hit && h && String(sc.hash || '').toUpperCase() === h && sc.diff === t.best.diff && Math.abs(sc.acc - t.best.acc) < 1e-9) hit = sc; });
      if (hit) { t.best.mode = hit.mode || 'Standard'; s.seq++; } else open++;
    }
    return open;
  }
  // The scores are all the player has, and some clears are still unknown: they were Standard (or the score is gone).
  function assumeStandard(s, pid) {
    s.events.forEach(function (e) { var pr = e.proof; if (e.t === 'cleared' && e.pid === pid && pr && pr.by === 'beatleader' && pr.mode === undefined) pr.mode = 'Standard'; });
    var t = tallyOf(s, pid); if (t && t.best && t.best.mode === undefined) t.best.mode = 'Standard';
    s.seq++;
  }

  // A player went back and beat their score on a map they already cleared: the log keeps the best
  // run on the difficulty that cleared it. Same scores and hashes as matchScores. Returns the events changed.
  function improveClears(s, pid, scores, hashesByKey) {
    var changed = [];
    s.events.forEach(function (e) {
      var pr = e.proof;
      if (e.t !== 'cleared' || e.pid !== pid || !pr || pr.by !== 'beatleader' || !pr.diff || pr.mode === undefined) return;   // mode still unknown: wait for fillModes
      var hashes = (e.bsr || []).map(function (k) { return (hashesByKey[String(k).toLowerCase()] || '').toUpperCase(); }).filter(Boolean);
      var best = null;
      (scores || []).forEach(function (sc) {
        if (hashes.indexOf(String(sc.hash || '').toUpperCase()) < 0 || sc.diff !== pr.diff || (sc.mode || 'Standard') !== (pr.mode || 'Standard') || !(sc.acc > (best ? best.acc : pr.acc || 0))) return;
        if (pr.score && sc.id === pr.score) return;
        best = sc;
      });
      if (!best) return;
      if (pr.firstAcc == null) pr.firstAcc = pr.acc;
      pr.score = best.id || pr.score; pr.acc = best.acc; pr.mods = best.mods || ''; pr.improvedAt = now();
      changed.push(e);
    });
    if (changed.length) s.seq++;
    return changed;
  }

  // ---- days ------------------------------------------------------------------
  // Sign-ups are open: players can join and pick a route, but nobody rolls until the start.
  function startGame(s, at) {
    if (s.status !== 'signup') return false;
    s.status = 'running'; s.day = 1; s.startedAt = at || now();
    delete s.signupsClosed; delete s.hidden;   // joining always reopens once the game is running
    // AccSaber mode: day 1 counts from the mission totals read just before the start, so missions
    // done during sign-ups don't count as day 1's. Weekly totals keep the week's start, so a weekly
    // done earlier in the same AccSaber week still earns week 1's bonus roll.
    if (isAcc(s)) accNewDay(s);
    emit(s, null, { t: 'begin' });
    // A weekly mission already done this AccSaber week (before the start) earns week 1's bonus now.
    if (isAcc(s)) {
      var wk = accWeek(s.startedAt);
      s.order.forEach(function (pid) {
        var p = s.players[pid], a = p && p.acc;
        if (!a || p.finished || a.wk !== wk || !(a.wcur > a.wbase) || a.wGot === wk) return;
        a.wGot = wk; p.accBonus = (p.accBonus || 0) + 1;
        emit(s, p, { t: 'weekly' });
      });
    }
    return true;
  }

  function advanceDay(s) {
    if (s.status !== 'running') return s.day;
    s.day++;
    s.order.forEach(function (pid) {
      var p = s.players[pid];
      if (p.finished) return;
      p.extraRoll = false;
      if (p.skip > 0) { p.skip--; p.skippedDay = s.day; emit(s, p, { t: 'lost-turn', left: p.skip }); }
    });
    if (isAcc(s)) accNewDay(s);
    emit(s, null, { t: 'day', day: s.day });
    return s.day;
  }

  function finish(s, p, ctx) {
    if (p.finished) return;
    // One escape per day for the podium: if someone already got out today, wait one space short of the exit.
    // Games made before this rule have no setting saved, so they get it too.
    // Only the podium (the first three out) is held to one escape a day; after that the gate is open.
    if (s.settings.oneFinishPerDay !== false && s.finishOrder.length < 3 && s.finishOrder.some(function (pid) { var q = s.players[pid]; return q && q.finished && q.finished.day === s.day; })) {
      p.pos = Math.max(-1, exitIndex(s, p) - 1);
      if (ctx && ctx.steps) ctx.steps.push(p.pos);
      emit(s, p, { t: 'gate-closed' });
      var wait = spaceAt(s, p);   // waiting on a map space: play that map today
      if (wait && !isAcc(s) && (wait.type === 'map' || wait.type === 'task') && wait.bsr && wait.bsr.length) spaceTask(s, p, wait, ctx && ctx.rng);
      return;
    }
    p.tasks = []; p.claims = [];
    s.finishOrder.push(p.id);
    p.finished = { day: s.day, place: s.finishOrder.length, at: now() };
    emit(s, p, { t: 'escaped', place: p.finished.place });
    // Everyone on the board is out: the game is over.
    var racing = s.order.filter(function (pid) { return s.players[pid].route; });
    if (racing.length && racing.every(function (pid) { return s.players[pid].finished; })) endGame(s);
  }

  // Standings: escaped players by place, then everyone else by spaces left (fewest first).
  function ranking(s) {
    var ids = s.order.filter(function (pid) { return s.players[pid].route; });
    ids.sort(function (a, b) {
      var A = s.players[a], B = s.players[b];
      if (A.finished || B.finished) return (A.finished ? A.finished.place : 1e6) - (B.finished ? B.finished.place : 1e6);
      return remaining(s, A) - remaining(s, B) || s.order.indexOf(a) - s.order.indexOf(b);
    });
    // Ties share a place and the next player takes the very next number (1, 1, 2), not a skipped one.
    var out = [], place = 0, prevLeft = null;
    ids.forEach(function (pid) {
      var p = s.players[pid], left = p.finished ? 0 : remaining(s, p);
      if (p.finished) place = p.finished.place; else if (left !== prevLeft) place = place + 1;
      prevLeft = p.finished ? null : left;
      out.push({ pid: pid, place: place, escaped: !!p.finished, left: left, day: p.finished ? p.finished.day : null });
    });
    return out;
  }

  // A roll reminder for this player today, or null if they are all set.
  function reminderFor(s, pid) {
    var p = s.players[pid];
    if (!p || !p.route || p.finished || s.status !== 'running') return null;
    var open = p.tasks.filter(function (t) { return !p.claims.some(function (c) { return c.task === t.id; }); });
    if (open.length) return { title: 'Your map is still open', body: 'Play !bsr ' + open[0].bsr.join(' or ') + ' to unlock your next roll.' };
    var cr = canRoll(s, pid);
    // A saved weekly bonus is kept until used, so it never needs a reminder of its own.
    if (cr.ok && cr.bonus) { if (p.rolledDay === s.day) return null; cr = { ok: false, code: 'mission' }; }
    if (cr.ok && isAcc(s) && accDaily(s, p)) return { title: 'Your roll is waiting', body: 'Your daily mission unlocked today\'s roll. Roll before the day turns over.' };
    if (cr.ok) return { title: 'Your roll is waiting', body: 'You haven\'t rolled today. The day turns over at the cutoff.' };
    if (cr.code === 'mission') return { title: 'Your roll is waiting', body: 'Finish an AccSaber daily mission to unlock today\'s roll' + (lifeLeft(p) > 0 ? ', or use a lifeline if your dailies are too hard.' : '.') };
    return null;
  }
  // The reminder hour, or null when the host turned reminders off. Games made before the
  // setting existed have none saved, so they get the default.
  function remindHour(s) {
    var h = s.settings ? s.settings.remindHour : undefined;
    if (h === undefined) return DEFAULTS.remindHour;
    return h === null || h === '' ? null : Number(h);
  }
  // When a player in time zone `tz` gets today's reminder: the last `hour`:00 their time that is
  // at least 2 hours before the cutoff. If that lands within 2 hours of the day starting (the
  // cutoff is evening for them, say Hawaii), it goes 2 hours before the cutoff instead.
  function reminderTime(cutoff, hour, tz) {
    var HOUR = 3600000, latest = cutoff - 2 * HOUR, dayStart = cutoff - 24 * HOUR;
    for (var t = Math.floor(latest / HOUR) * HOUR; t > dayStart; t -= HOUR) {
      var p = zoneParts(new Date(t), tz || DEFAULTS.timeZone);
      if (p.h === Number(hour)) { var at = t - p.mi * 60000; return at - dayStart >= 2 * HOUR ? at : latest; }
    }
    return latest;
  }
  function localHour(ts, tz) { return zoneParts(new Date(ts), tz || DEFAULTS.timeZone).h; }

  // Where every token was just before event `firstId`, worked out backwards from now.
  function positionsBefore(s, firstId) {
    var pos = {}, b = s.board;
    var idx = function (p, spaceId) { return b.routes[p.route] ? b.routes[p.route].indexOf(spaceId) : -1; };
    s.order.forEach(function (pid) { var p = s.players[pid]; if (p.route) pos[pid] = p.finished ? exitIndex(s, p) : p.pos; });
    for (var i = s.events.length - 1; i >= 0; i--) {
      var e = s.events[i]; if (e.id < firstId) break;
      var p = s.players[e.pid]; if (!p || !p.route) continue;
      if (e.t === 'roll' || e.t === 'move') pos[e.pid] = e.from;
      else if ((e.t === 'warp' || e.t === 'start') && e.space) { var k = idx(p, e.space); if (k >= 0) pos[e.pid] = k; }
      else if ((e.t === 'host-move' || e.t === 'host-reset') && e.from != null) pos[e.pid] = e.from;
      else if (e.t === 'route') pos[e.pid] = -1;
    }
    return pos;
  }

  // Lock the game and freeze the standings.
  function endGame(s, at) {
    if (s.status !== 'running') return false;
    s.status = 'finished'; s.endedAt = at || now();
    s.final = ranking(s);
    emit(s, null, { t: 'end', winner: s.final[0] ? s.final[0].pid : null });
    return true;
  }

  // ---- host tools ------------------------------------------------------------
  function setPosition(s, pid, pos, opts) {
    var p = need(s, pid);
    var last = exitIndex(s, p), from = p.pos;
    p.pos = Math.max(-1, Math.min(last, pos));
    if (p.finished && p.pos < last) { p.finished = null; s.finishOrder = s.finishOrder.filter(function (x) { return x !== pid; }); renumberFinish(s); }
    emit(s, p, { t: 'host-move', from: from, to: p.pos });
    if (opts && opts.apply) { var ctx = { steps: [], depth: 0 }; land(s, p, 'roll', ctx); }
    return p;
  }

  function hostCard(s, pid, cardId) { var p = need(s, pid); return drawCard(s, p, { steps: [], depth: 0 }, cardId); }

  function resetPlayer(s, pid) {
    var p = need(s, pid), from = p.pos;
    p.pos = -1; p.tasks = []; p.claims = []; p.skip = 0; p.skippedDay = 0; p.rolledDay = 0; p.extraRoll = false; p.shield = false; p.finished = null;
    s.finishOrder = s.finishOrder.filter(function (x) { return x !== pid; });
    renumberFinish(s);
    emit(s, p, { t: 'host-reset', from: from });
  }

  // State a player is allowed to see (live mode strips nothing secret today, but keep one place for it).
  function publicState(s) { return clone(s); }

  // Every map key on the board and in the bonus pool, for the playlist download.
  function allMapKeys(board, cards) {
    var seen = {}, out = [];
    function add(k) { k = String(k).toLowerCase(); if (k && !seen[k]) { seen[k] = 1; out.push(k); } }
    ['longer', 'riskier'].concat(Object.keys(board.routes)).forEach(function (r) {
      (board.routes[r] || []).forEach(function (id) { var sp = board.spaces[id]; (sp && sp.bsr || []).forEach(add); });
    });
    (board.bonusMaps || []).forEach(add);
    (cards || []).forEach(function (c) { (c.effects || []).forEach(function (fx) { (fx.bsr || []).forEach(add); }); });
    return out;
  }

  // Validate a board from the designer before it is used.
  function checkBoard(b) {
    var problems = [];
    if (!b || !b.spaces || !b.routes) return ['Board is missing spaces or routes.'];
    Object.keys(b.routes).forEach(function (r) {
      var list = b.routes[r];
      if (!list.length) { problems.push('The ' + r + ' route has no spaces.'); return; }
      list.forEach(function (id, i) { if (!b.spaces[id]) problems.push(r + ' route step ' + (i + 1) + ' points at a missing space.'); });
      var last = b.spaces[list[list.length - 1]];
      if (last && last.type !== 'exit') problems.push('The ' + r + ' route must end on the exit space.');
    });
    Object.keys(b.spaces).forEach(function (id) {
      var sp = b.spaces[id];
      if ((sp.type === 'map' || sp.type === 'task') && !(sp.bsr && sp.bsr.length)) problems.push('Space ' + id + ' needs a map key.');
      if (sp.type === 'warp' && !b.spaces[sp.to]) problems.push('Space ' + id + ' warps to a missing space.');
      if (sp.type === 'move' && !sp.n) problems.push('Space ' + id + ' needs a move amount.');
    });
    return problems;
  }

  // Next day cutoff as a UTC timestamp, in the game's time zone.
  function nextCutoff(settings, from) {
    from = from || now();
    var tz = settings.timeZone || 'America/New_York';
    var h = settings.cutoffHour || 0, m = settings.cutoffMinute || 0;
    // Walk forward by calendar day in the zone (today, tomorrow, ...) and turn h:m local on that day into
    // a UTC instant, using the zone's offset at that moment. The offset is checked twice so the day the
    // clocks change gets it right (the first game of November 2026 rolled over an hour early without this).
    var p0 = zoneParts(new Date(from), tz);
    for (var dayOffset = 0; dayOffset < 3; dayOffset++) {
      var wall = Date.UTC(p0.y, p0.mo - 1, p0.d + dayOffset, h, m);
      var guess = wall - zoneOffset(new Date(wall), tz);
      guess = wall - zoneOffset(new Date(guess), tz);
      if (guess > from) return guess;
    }
    return from + 86400000;
  }
  function zoneParts(d, tz) {
    var f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    var o = {}; f.formatToParts(d).forEach(function (x) { o[x.type] = x.value; });
    return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute };
  }
  function zoneOffset(d, tz) {
    var p = zoneParts(d, tz);
    var asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
    return asUtc - (d.getTime() - d.getUTCSeconds() * 1000 - d.getUTCMilliseconds());
  }

  // ---- running totals for moments trimmed from the log ------------------------------
  function tallyFor(s, pid) {
    var T = (s.tally = s.tally || {}), P = (T.p = T.p || {});
    return (P[pid] = P[pid] || { rolls: 0, total: 0, clears: 0, accSum: 0, accN: 0, best: null, lost: 0, gained: 0, cards: 0, turnsLost: 0, passed: 0, passedBy: 0, pos: -1, run4: 0, days: {}, flags: {}, rx: 0 });
  }
  function foldEvent(s, e) {
    var T = (s.tally = s.tally || {});
    if (e.pid) (T.ev = T.ev || {})[e.id] = e.pid;   // so reactions on it still count after it's gone
    if (e.t === 'pass') passedOver(s, e).forEach(function (q) { tallyFor(s, q).passedBy++; });
    if (e.t === 'day') {   // who was dead last when this day began (for the Comeback badge)
      var lp = lastAtDayStart(s, e.id); if (lp) tallyFor(s, lp).flags.wasLast = 1;
    }
    var p = s.players[e.pid]; if (!p) return;
    var t = tallyFor(s, e.pid), r = routeOf(s, p), last = Math.max(0, r.length - 1);
    switch (e.t) {
      case 'roll': t.rolls++; t.total += e.n; t.pos = Math.min(last, (e.from == null ? t.pos : e.from) + e.n); t.run4 = e.n === 4 ? t.run4 + 1 : 0; if (t.run4 >= 3) t.flags.fours = 1; if (e.lifeline) t.lifeUsed = (t.lifeUsed || 0) + 1; break;
      case 'move': if (e.n < 0) t.lost += Math.min(-e.n, Math.max(0, (e.from == null ? t.pos : e.from) + 1)); else t.gained += e.n; t.pos = e.to; break;
      case 'warp': { var a = r.indexOf(e.space), b = r.indexOf(e.to); if (a >= 0 && b >= 0) { if (b < a) t.lost += a - b; else if (b > a) { t.gained += b - a; t.flags.current = 1; } t.pos = b; } break; }
      case 'start': t.lost += Math.max(0, t.pos + 1); t.pos = -1; t.flags.sent = 1; break;
      case 'host-move': t.pos = e.to; break;
      case 'host-reset': t.pos = -1; break;
      case 'card': t.cards++; break;
      case 'lost-turn': t.turnsLost++; break;
      case 'pass': t.passed += passedOver(s, e).length; break;
      case 'shield-used': t.flags.shield = 1; break;
      case 'mission': t.missions = (t.missions || 0) + 1; t.days[e.day] = 1; break;
      case 'weekly': t.weeklies = (t.weeklies || 0) + 1; break;
      case 'cleared':
        t.clears++; t.days[e.day] = 1;
        if (e.proof && e.proof.acc) {
          t.accSum += e.proof.acc; t.accN++;
          if (!t.best || e.proof.acc > t.best.acc) t.best = { acc: e.proof.acc, key: (e.bsr || [])[0], diff: e.proof.diff || '', mode: e.proof.mode };
          if (e.proof.acc >= 0.95) t.flags.golden = 1;
        }
        break;
    }
  }
  function tallyOf(s, pid) { return s.tally && s.tally.p && s.tally.p[pid] || null; }

  // ---- hall of fame ----------------------------------------------------------------
  // One record per finished game, kept by the game server across games.
  function hallEntry(s) {
    var fin = s.final || ranking(s);
    var who = function (pid) { return s.players[pid] || {}; };
    return {
      id: s.id, title: s.title, themeId: s.themeId, startedAt: s.startedAt || null, endedAt: s.endedAt || now(), days: s.day, players: fin.length,
      // The podium is everyone placed 3rd or better, so a tie for 3rd keeps every tied player.
      top: fin.filter(function (r, i) { return i < 3 || r.place <= 3; }).map(function (r) { return { pid: r.pid, name: who(r.pid).name || 'Player', avatar: who(r.pid).avatar || '', place: r.place, escaped: !!r.escaped, day: r.day || null, left: r.left || 0 }; }),
      all: fin.map(function (r) { return { pid: r.pid, name: who(r.pid).name || 'Player', avatar: who(r.pid).avatar || '', place: r.place, escaped: !!r.escaped }; })
    };
  }
  function addToHall(hall, s) {
    if (!s || s.status !== 'finished' || !(s.final || []).length) return false;
    if (hall.some(function (h) { return h.id === s.id; })) return false;
    hall.push(hallEntry(s));
    while (hall.length > 50) hall.shift();
    return true;
  }
  // Wins, podiums and escapes per player across every game in the hall.
  function hallTotals(hall) {
    var by = {};
    (hall || []).forEach(function (g) {
      (g.all || []).forEach(function (r) {
        var t = by[r.pid] = by[r.pid] || { pid: r.pid, name: r.name, games: 0, wins: 0, podiums: 0, escapes: 0, best: Infinity };
        t.name = r.name; if (r.avatar) t.avatar = r.avatar; t.games++; if (r.place === 1) t.wins++; if (r.place <= 3) t.podiums++; if (r.escaped) t.escapes++; if (r.place < t.best) t.best = r.place;
      });
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.wins - a.wins || b.podiums - a.podiums || b.escapes - a.escapes || b.games - a.games || a.best - b.best || String(a.name).localeCompare(String(b.name)); });   // ties: the better finish first
  }

  // ---- host undo -------------------------------------------------------------------
  // Host changes that can be taken back, and how each reads in the undo list.
  var UNDOABLE = ['advance', 'approve', 'reject', 'setpos', 'card', 'giveWeekly', 'resetPlayer', 'removePlayer', 'clearPlayers', 'signups', 'clearRoute', 'settings', 'theme', 'newGame', 'schedule', 'startNow', 'setEnd', 'endNow', 'clearGame', 'hide'];
  function hostLabel(s, action, a) {
    a = a || {};
    var nm = (s.players[a.pid] || {}).name || 'a player', card = a.card ? (s.cards || []).filter(function (c) { return c.id === a.card; })[0] : null;
    switch (action) {
      case 'advance': return 'Started day ' + (s.day + 1);
      case 'approve': return 'Approved ' + nm + '’s map';
      case 'reject': return 'Rejected ' + nm + '’s run';
      case 'setpos': return 'Moved ' + nm + ' to space ' + (Number(a.pos) + 1);
      case 'card': return 'Gave ' + nm + (card ? ' “' + card.title + '”' : ' a card');
      case 'giveWeekly': return 'Gave ' + nm + ' this week’s bonus roll';
      case 'resetPlayer': return 'Reset ' + nm;
      case 'removePlayer': return 'Removed ' + nm;
      case 'clearPlayers': return 'Cleared all sign-ups';
      case 'signups': return a.closed ? 'Closed sign-ups' : 'Opened sign-ups';
      case 'hide': return a.on ? (a.until ? 'Set the reveal time' : 'Hid the board') : 'Revealed the board';
      case 'clearRoute': return 'Cleared ' + nm + '’s route';
      case 'settings': return a.patch && 'remindHour' in a.patch ? 'Changed roll reminders' : a.patch && 'missionPush' in a.patch ? 'Changed mission pushes' : a.patch && 'finishPush' in a.patch ? 'Changed finish pushes' : 'Changed the rules';
      case 'theme': return 'Changed the theme';
      case 'newGame': return a.signup ? 'Moved the game to another board' : 'Started a new game';
      case 'schedule': return a.startsAt == null ? 'Canceled the countdown' : 'Changed the start time';
      case 'startNow': return 'Started the game';
      case 'setEnd': return a.endsAt == null ? 'Cleared the end time' : 'Changed the end time';
      case 'endNow': return 'Ended the game';
      case 'clearGame': return 'Cleared the old game';
      default: return action;
    }
  }

  // A day that ended far too early (the first day of the November 2026 Beaters game lasted one hour,
  // because it started an hour before the clocks fell back): everyone still racing who didn't roll in
  // it gets one bonus roll, once. Returns how many got one, or null when there's nothing to make up.
  function makeUpShortDay(s, day) {
    if (s.status !== 'running' || s.day <= day) return null;
    s.madeUp = s.madeUp || [];
    if (s.madeUp.indexOf(day) >= 0) return null;
    var started = null, ended = null;
    s.events.forEach(function (e) {
      if (day === 1 && e.t === 'begin' && started == null) started = e.at;
      if (e.t === 'day' && e.day === day && started == null) started = e.at;
      if (e.t === 'day' && e.day === day + 1 && ended == null) ended = e.at;
    });
    if (started == null || ended == null || ended - started >= 20 * 3600000) return null;
    var rolled = {}; s.events.forEach(function (e) { if (e.t === 'roll' && e.day === day) rolled[e.pid] = 1; });
    var got = s.order.filter(function (pid) { var p = s.players[pid]; return !p.finished && !rolled[pid]; });
    got.forEach(function (pid) { s.players[pid].extraRoll = true; });
    s.madeUp.push(day);
    emit(s, null, { t: 'made-up', day: day, minutes: Math.round((ended - started) / 60000), n: got.length, pids: got });
    return got.length;
  }

  // The board moves to a new map list while the game runs. Every map and blocker space gets its
  // new song, the bonus pool is replaced, and every open map follows: a space's map becomes that
  // space's new song, a bonus map becomes a new bonus map. Clears already logged stay as they are.
  // An open map the player already sent to the host keeps its song until the host rules on it.
  // Runs once per swap id; s.mapSwap says what changed for whom, for the one-time notice.
  function swapMaps(s, board, id, rng) {
    if (!board || !board.spaces || (s.mapSwap && s.mapSwap.id === id)) return null;
    var oldBonus = {};
    (s.board.bonusMaps || []).forEach(function (k) { oldBonus[String(k).toLowerCase()] = 1; });
    Object.keys(s.board.spaces).forEach(function (sid) {
      var sp = s.board.spaces[sid], nw = board.spaces[sid];
      if ((sp.type === 'map' || sp.type === 'task') && nw && nw.bsr && nw.bsr.length) sp.bsr = nw.bsr.slice();
    });
    s.board.bonusMaps = (board.bonusMaps || []).slice();
    var at = now(), changes = {};
    s.order.forEach(function (pid) {
      var p = s.players[pid];
      if (!p || p.finished) return;
      p.tasks.forEach(function (t) {
        var old = (t.bsr || []).slice(), nw = null, sp = t.space && s.board.spaces[t.space];
        if ((t.source === 'space' || (!t.source && !t.bonus && !t.card)) && sp && sp.bsr && sp.bsr.length) {
          nw = sp.bsr.slice();
          // The space's new song is one this player already cleared: a bonus map instead, as on landing.
          if (clearedBefore(s, p, nw)) { var b = pickBonus(s, rng, p); if (b.length) { nw = b; t.source = 'bonus'; t.bonus = true; t.repeat = true; delete t.kind; } }
        }
        else if (old.length && old.every(function (k) { return oldBonus[String(k).toLowerCase()]; })) nw = pickBonus(s, rng, p);
        if (!nw || !nw.length || nw.join() === old.join()) return;
        if (p.claims.some(function (c) { return c.task === t.id; })) { t.swapLater = nw; return; }
        t.was = (t.was || []).concat(old); t.swappedAt = at; t.bsr = nw;
        (changes[pid] = changes[pid] || []).push({ task: t.id, from: old, to: nw, bonus: t.source !== 'space' && !!(t.source || t.bonus || t.card) || undefined });
      });
    });
    s.mapSwap = { id: id, at: at, changes: changes };
    emit(s, null, { t: 'maps-swapped', swap: id, n: Object.keys(changes).length });
    return changes;
  }

  // ---- "seen once" flags kept on the player's account -------------------------------------------
  // The popups that show once (How to play, While you were away, a score reveal, a new badge, the map
  // swap notice, the finale) remember they were shown in the browser. The game server keeps a copy per
  // player too, so a popup seen on the phone isn't shown again on the PC. Only these keys are kept.
  var SEEN_KEY = /^cg\.(?:(?:seen|rev|finale)\.[A-Za-z0-9_-]{1,40}|swap\.[A-Za-z0-9_-]{1,40}\.[A-Za-z0-9_.-]{1,40}|badges\.[A-Za-z0-9_-]{1,40}\.[A-Za-z0-9_-]{1,40}|seenHow(?:\.acc)?)$/;
  function seenKeyOk(k) { return typeof k === 'string' && SEEN_KEY.test(k); }
  // Two saved values of the same key (strings as stored, or null): the one that has seen more. Never goes back.
  function mergeSeen(k, a, b) {
    a = a == null || a === '' ? null : String(a); b = b == null || b === '' ? null : String(b);
    if (a === null || b === null) return a === null ? b : a;
    if (a === b) return a;
    if (/^cg\.(?:finale|swap|seenHow)/.test(k)) return a === '1' || b === '1' ? '1' : a;
    var pa = null, pb = null; try { pa = JSON.parse(a); } catch (e) {} try { pb = JSON.parse(b); } catch (e) {}
    if (!pa || typeof pa !== 'object') return pb && typeof pb === 'object' ? b : a;
    if (!pb || typeof pb !== 'object') return a;
    var n = function (v) { v = Number(v); return isFinite(v) ? v : 0; };
    if (/^cg\.seen\./.test(k)) return n(pb.id) > n(pa.id) || (n(pb.id) === n(pa.id) && n(pb.at) > n(pa.at)) ? b : a;
    if (/^cg\.rev\./.test(k)) return JSON.stringify({ id: Math.max(n(pa.id), n(pb.id)), imp: Math.max(n(pa.imp), n(pb.imp)) });
    if (/^cg\.badges\./.test(k) && Array.isArray(pa) && Array.isArray(pb)) {
      var ids = pa.slice(); pb.forEach(function (x) { if (ids.indexOf(x) < 0) ids.push(x); });
      return JSON.stringify(ids);
    }
    return a;
  }

  var E = {
    VERSION: VERSION, makeUpShortDay: makeUpShortDay, swapMaps: swapMaps, DEFAULTS: DEFAULTS,
    createGame: createGame, swapCards: swapCards, sameCards: sameCards, addPlayer: addPlayer, accIdOf: accIdOf, removePlayer: removePlayer, clearPlayers: clearPlayers, react: react, reactor: reactor, REACTIONS: REACTIONS, LEGACY_REACTIONS: LEGACY_REACTIONS, signupsOpen: signupsOpen, isHidden: isHidden, hide: hide, reveal: reveal, chooseRoute: chooseRoute,
    canRoll: canRoll, swapRepeats: swapRepeats, canLifeline: canLifeline, lifeLeft: lifeLeft, LIFELINES: LIFELINES, roll: roll, advanceDay: advanceDay, unpause: unpause, giveWeekly: giveWeekly, blClanSeen: blClanSeen, isAcc: isAcc, accWeek: accWeek, accDaily: accDaily, accUpdate: accUpdate, accOwn: accOwn,
    completeTask: completeTask, claimTask: claimTask, rejectClaim: rejectClaim, matchScores: matchScores, improveClears: improveClears, diffLabel: diffLabel, fillModes: fillModes, assumeStandard: assumeStandard,
    setPosition: setPosition, hostCard: hostCard, resetPlayer: resetPlayer,
    routeOf: routeOf, spaceAt: spaceAt, progress: progress, remaining: remaining, sameTrack: sameTrack, sameTrackLeft: sameTrackLeft, passedOver: passedOver, exitIndex: exitIndex,
    cardById: cardById, publicState: publicState, allMapKeys: allMapKeys, checkBoard: checkBoard,
    nextCutoff: nextCutoff, shuffle: shuffle, clone: clone, startGame: startGame, upgradeBonus: upgradeBonus,
    endGame: endGame, ranking: ranking, hallEntry: hallEntry, tallyOf: tallyOf, foldEvent: foldEvent, addToHall: addToHall, hallTotals: hallTotals, UNDOABLE: UNDOABLE, hostLabel: hostLabel, positionsBefore: positionsBefore, lastAtDayStart: lastAtDayStart, sharePlaces: sharePlaces, reminderFor: reminderFor, localHour: localHour, remindHour: remindHour, reminderTime: reminderTime,
    seenKeyOk: seenKeyOk, mergeSeen: mergeSeen
  };
  root.CGEngine = E;
  if (typeof module !== 'undefined' && module.exports) module.exports = E;
})(typeof globalThis !== 'undefined' ? globalThis : this);
