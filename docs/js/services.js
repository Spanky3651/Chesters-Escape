/*
 * Chester's Escape - BeatSaver and BeatLeader lookups (browser).
 * BeatLeader sends no CORS headers, so its calls go through the game server when signed in,
 * else MSploit's relay Worker (the same one Playlist Studio uses). BeatSaver allows browser calls.
 */
(function (root) {
  'use strict';
  var RELAY = 'https://playlist-replay.msploit.workers.dev/?url=';
  var BL = 'https://api.beatleader.com';
  var BS = 'https://api.beatsaver.com';
  var mem = {};

  function timeout(ms) { var c = new AbortController(); setTimeout(function () { c.abort(); }, ms); return c.signal; }
  function getJson(url, ms) {
    return fetch(url, { signal: timeout(ms || 12000) }).then(function (r) { if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; } return r.json(); });
  }
  function viaRelay(url, ms) { return getJson(RELAY + encodeURIComponent(url), ms); }
  // The game server's BeatLeader lookup (signed-in players), or null when there is none.
  function viaGame(path) {
    var api = (root.CGConfig && root.CGConfig.api) || '', t = '';
    try { t = localStorage.getItem('cg.token') || ''; } catch (e) {}
    if (!api || !t) return null;
    return fetch(api.replace(/\/+$/, '') + '/api/bl?p=' + encodeURIComponent(path), { headers: { authorization: 'Bearer ' + t }, signal: timeout(12000) })
      .then(function (r) { if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; } return r.json(); });
  }
  function blGet(path) {
    var relay = function () { return viaRelay(BL + path).catch(function (e) { if (e.status === 404) throw e; return getJson(BL + path, 8000); }); };
    var g = viaGame(path);
    return g ? g.catch(function (e) { if (e.status === 404) throw e; return relay(); }) : relay();
  }

  function cacheGet(k) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v; } catch (e) { return null; } }
  function cacheSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  // ---- BeatSaver --------------------------------------------------------------
  function map(key) {
    key = String(key || '').toLowerCase().replace(/^!bsr\s*/, '').trim();
    if (!key) return Promise.reject(new Error('No map key'));
    if (mem[key]) return mem[key];
    var cached = cacheGet('cg.bs.' + key);
    if (cached && cached.hash) return (mem[key] = Promise.resolve(cached));
    mem[key] = getJson(BS + '/maps/id/' + key).catch(function () { return viaRelay(BS + '/maps/id/' + key); }).then(function (j) { return remember(key, j); });
    mem[key].catch(function () { delete mem[key]; });
    return mem[key];
  }
  function remember(key, j) {
      var v = (j.versions || [])[0] || {};
      var m = {
        key: key, hash: String(v.hash || '').toUpperCase(),
        name: (j.metadata && j.metadata.songName) || j.name || key,
        sub: (j.metadata && j.metadata.songSubName) || '',
        author: (j.metadata && j.metadata.songAuthorName) || '',
        mapper: (j.metadata && j.metadata.levelAuthorName) || (j.uploader && j.uploader.name) || '',
        cover: v.coverURL || ('https://eu.cdn.beatsaver.com/' + String(v.hash || '').toLowerCase() + '.jpg'),
        preview: v.previewURL || '',
        duration: (j.metadata && j.metadata.duration) || 0,
        bpm: (j.metadata && j.metadata.bpm) || 0,
        diffs: (v.diffs || []).map(function (d) { return { name: d.difficulty, characteristic: d.characteristic, nps: d.nps, stars: d.stars || null }; })
      };
      cacheSet('cg.bs.' + key, m);
      mem[key] = Promise.resolve(m);
      return m;
  }

  // Many maps at once (the board's covers): one BeatSaver request per 50 keys, cache first.
  // Resolves to { key: map } with whatever could be found; never rejects.
  function maps(keys) {
    var want = [], out = {};
    keys.forEach(function (k) {
      k = String(k || '').toLowerCase().trim(); if (!k || out[k] || want.indexOf(k) >= 0) return;
      var c = cacheGet('cg.bs.' + k);
      if (c && c.hash) { out[k] = c; mem[k] = mem[k] || Promise.resolve(c); } else want.push(k);
    });
    var chunks = []; for (var i = 0; i < want.length; i += 50) chunks.push(want.slice(i, i + 50));
    return Promise.all(chunks.map(function (ch) {
      var url = BS + '/maps/ids/' + ch.join(',');
      return getJson(url).catch(function () { return viaRelay(url); }).then(function (j) {
        Object.keys(j || {}).forEach(function (id) { var k = String(id).toLowerCase(); if (j[id] && j[id].versions) out[k] = remember(k, j[id]); });
      }, function () {});
    })).then(function () { return out; });
  }

  // ---- BeatLeader ---------------------------------------------------------------
  // Accepts a profile link, a BeatLeader/ScoreSaber/Steam/Quest id.
  function parsePlayer(input) {
    var s = String(input || '').trim();
    var m = s.match(/beatleader\.(?:com|xyz)\/u\/([^/?#]+)/i) || s.match(/scoresaber\.com\/u\/(\d+)/i) || s.match(/accsaber\.com\/players\/(\d+)/i);
    if (m) return decodeURIComponent(m[1]);
    return s.replace(/[^A-Za-z0-9_-]/g, '');
  }
  function player(input) {
    var id = parsePlayer(input);
    if (!id) return Promise.reject(new Error('Enter your BeatLeader profile link or ID.'));
    return blGet('/player/' + encodeURIComponent(id)).then(function (p) {
      if (!p || !p.id) throw new Error('No BeatLeader player found for that ID.');
      return { id: String(p.id), name: p.name, avatar: p.avatar || '', country: p.country || '', rank: p.rank || 0, pp: p.pp || 0 };
    }, function (e) { if (e.status === 404) throw new Error('No BeatLeader player found for that ID.'); throw new Error("Couldn't reach BeatLeader. Try again in a moment."); });
  }
  // Recent scores, newest first, flattened to what the engine needs.
  function recentScores(blId, count) {
    return blGet('/player/' + encodeURIComponent(blId) + '/scores?sortBy=date&order=desc&count=' + (count || 40)).then(function (j) {
      return (j.data || []).map(function (s) {
        var lb = s.leaderboard || {}, song = lb.song || {}, d = lb.difficulty || {};
        return { id: s.id, hash: String(song.hash || '').toUpperCase(), time: parseInt(s.timeset, 10) || s.timepost || 0, diff: d.difficultyName || '', mode: d.modeName || '', acc: s.accuracy || 0, mods: s.modifiers || '', fc: !!s.fullCombo, name: song.name || '' };
      });
    });
  }

  // Look up the hashes for every key on a player's open tasks, then check their recent scores.
  function checkTasks(E, state, pid) {
    var p = state.players[pid];
    if (!p || !p.tasks.length) return Promise.resolve({ cleared: [], checked: 0 });
    if (!p.blId) return Promise.reject(new Error('Link your BeatLeader profile first.'));
    var keys = []; p.tasks.forEach(function (t) { (t.bsr || []).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
    return Promise.all(keys.map(function (k) { return map(k).then(function (m) { return [k, m.hash]; }, function () { return [k, '']; }); })).then(function (pairs) {
      var hashes = {}; pairs.forEach(function (x) { hashes[String(x[0]).toLowerCase()] = x[1]; });
      return recentScores(p.blId, 50).then(function (scores) {
        return { cleared: E.matchScores(state, pid, scores, hashes), checked: scores.length };
      });
    });
  }

  // One map on BeatLeader for the host's run check: each Standard difficulty's leaderboard (id, plays,
  // who's #1) with the ranks of the given players (blIds: { blId: true }) from its top 300, plus one
  // player's own best on each difficulty. Resolves { diffs: [...], mine: { diff: score } }.
  var DIFF_ORDER = ['Easy', 'Normal', 'Hard', 'Expert', 'ExpertPlus'];
  function mapBoard(hash, blIds, me) {
    hash = String(hash || '').toUpperCase();
    return blGet('/leaderboards/hash/' + hash).then(function (j) {
      var lbs = (j.leaderboards || []).filter(function (l) { return l.difficulty && l.difficulty.modeName === 'Standard' && DIFF_ORDER.indexOf(l.difficulty.difficultyName) >= 0; })
        .sort(function (a, b) { return DIFF_ORDER.indexOf(a.difficulty.difficultyName) - DIFF_ORDER.indexOf(b.difficulty.difficultyName); });
      var pick = function (sc) { return { rank: sc.rank, id: String(sc.playerId), name: (sc.player && sc.player.name) || '', acc: sc.accuracy || 0, fc: !!sc.fullCombo, miss: (sc.missedNotes || 0) + (sc.badCuts || 0), at: (parseInt(sc.timeset, 10) || 0) * 1000 }; };
      return Promise.all(lbs.map(function (l) {
        var d = { diff: l.difficulty.difficultyName, id: l.id, stars: l.difficulty.stars || null, plays: 0, top: null, rows: [], partial: false };
        var page = function (n) {
          return blGet('/leaderboard/' + encodeURIComponent(l.id) + '?page=' + n + '&count=100').then(function (x) {
            var sc = x.scores || [];
            d.plays = x.plays || d.plays;
            if (n === 1 && sc[0]) d.top = pick(sc[0]);
            sc.forEach(function (q) { if (blIds[String(q.playerId)]) d.rows.push(pick(q)); });
            if (sc.length === 100 && n < 3) return page(n + 1);
            if (sc.length === 100) d.partial = true;
          });
        };
        return page(1).then(function () { return d; }, function () { d.failed = true; return d; });
      })).then(function (diffs) {
        var mine = {};
        if (!me) return { diffs: diffs, mine: mine };
        return Promise.all(diffs.map(function (d) {
          var row = d.rows.filter(function (r) { return r.id === String(me); })[0];
          if (row) { mine[d.diff] = row; return null; }
          return blGet('/score/' + encodeURIComponent(me) + '/' + hash + '/' + d.diff + '/Standard').then(function (sc) { if (sc && sc.accuracy) mine[d.diff] = pick(sc); }, function () {});
        })).then(function () { return { diffs: diffs, mine: mine }; });
      });
    });
  }

  function replayUrl(scoreId) { return 'https://replayer.beatleader.com/?scoreId=' + encodeURIComponent(scoreId); }

  // .bplist with every board map. difficulties lists each Standard difficulty so any choice is highlighted.
  function playlist(title, keys, image, by, about) {
    return Promise.all(keys.map(function (k) { return map(k).catch(function () { return null; }); })).then(function (maps) {
      return {
        playlistTitle: title, playlistAuthor: by || 'MSploit', image: image || '',
        playlistDescription: by ? 'Curated by ' + by + ' for ' + title + '. ' + (about || '') : '',
        songs: maps.filter(Boolean).map(function (m) {
          var diffs = m.diffs.filter(function (d) { return d.characteristic === 'Standard'; });
          if (!diffs.length) diffs = m.diffs;
          return { key: m.key, hash: m.hash.toLowerCase(), songName: m.name, levelAuthorName: m.mapper,
            difficulties: diffs.map(function (d) { return { characteristic: d.characteristic, name: d.name }; }) };
        })
      };
    });
  }

  root.CGServices = { map: map, maps: maps, player: player, parsePlayer: parsePlayer, recentScores: recentScores, checkTasks: checkTasks, mapBoard: mapBoard, replayUrl: replayUrl, playlist: playlist, RELAY: RELAY };
})(typeof globalThis !== 'undefined' ? globalThis : this);
