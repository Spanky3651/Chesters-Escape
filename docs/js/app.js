/*
 * Chester's Escape - the game page.
 */
(function () {
  'use strict';
  var E = window.CGEngine, C = window.CGContent, R = window.CGRender, S = window.CGServices, X = window.CGFx, FX = X.fx;
  var $ = function (id) { return document.getElementById(id); };
  var esc = R.esc;

  var store = null, die = null, svgEl = null, builtKey = '', animating = false, feedMode = 'all', cam = null;
  var muted = false;
  try { muted = localStorage.getItem('cg.muted') === '1'; } catch (e) {}

  function st() { return store.state; }
  // GoatCounter events (show up under app/... in the dashboard). Never sends names or IDs.
  function track(name) { try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: 'app/' + name, title: name, event: true }); } catch (e) {} }
  function theme() { return C.themes[st().themeId] || C.themes.cemetery; }
  function me() { return store.me && st().players[store.me] ? st().players[store.me] : null; }

  // ---- sound ------------------------------------------------------------------
  var ac = null;
  function audio() { if (muted) return null; try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { return null; } return ac; }
  function blip(freq, dur, type, vol, slide) {
    var a = audio(); if (!a) return;
    var o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
    o.type = type || 'triangle'; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(vol || .08, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + .02);
  }
  function rattle() {
    var a = audio(); if (!a) return;
    var len = .05, buf = a.createBuffer(1, a.sampleRate * len, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    var src = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1800 + Math.random() * 1400; g.gain.value = .25;
    src.buffer = buf; src.connect(f); f.connect(g); g.connect(a.destination); src.start();
  }
  var sfx = {
    hop: function () { blip(520 + Math.random() * 80, .09, 'sine', .06); },
    land: function () { blip(300, .18, 'triangle', .09, 220); },
    good: function () { blip(660, .12, 'triangle', .08); setTimeout(function () { blip(880, .18, 'triangle', .08); }, 110); },
    bad: function () { blip(220, .35, 'sawtooth', .05, 110); },
    card: function () { blip(900, .25, 'sine', .05, 300); },
    win: function () { [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { blip(f, .3, 'triangle', .08); }, i * 140); }); }
  };

  // ---- helpers ----------------------------------------------------------------
  var toastT = null;
  var toastEnd = 0;   // when the one showing goes away
  function toast(msg, kind) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast show' + (kind ? ' ' + kind : ''); toastEnd = Date.now() + 3800;
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'toast'; }, 3800);
  }
  // skipAnim: the player tapped the board during their roll, so the rest of the roll plays out at once.
  var skipAnim = false;
  function wait(ms) { return skipAnim ? Promise.resolve() : new Promise(function (r) { setTimeout(r, ms); }); }
  document.addEventListener('pointerdown', function (e) {
    var z = e.target.closest && e.target.closest('.board-zone.busy, #rollStage');
    if (z && animating && !skipAnim && !(e.target.closest('#cardOverlay'))) { skipAnim = true; var zz = document.querySelector('.board-zone'); if (zz) zz.classList.add('skipping'); }
  });
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  // The game's name: a designer board's own name wins over the theme title (C.gameTitle).
  function gameName() { var s = st(); return (s && s.title) || C.gameTitle(s.themeId, s.board) || theme().title; }
  // Finishing words (escape, finish...) come from the theme's family: C.finishWords in content.js. Never write
  // them here. Pass a theme id for another game's words (the Hall of fame's past games); without one it's this game's.
  function fw(themeId) { return C.finishWords((themeId && C.themes[themeId]) || theme()); }
  function spacesLeft(n) { return n + (n === 1 ? ' space' : ' spaces'); }
  function spaceName(sp) {
    if (!sp) return 'the start';
    var k = sp.kind && theme().kinds[sp.kind];
    if (k) return k.title.replace(/!+$/, '');
    if (sp.type === 'map') return E.isAcc(st()) ? 'a turn-over space' : '!bsr ' + sp.bsr.join(' or ');
    if (sp.type === 'card') return 'a card drop';
    if (sp.type === 'blank') return 'a turn-over space';
    return sp.type;
  }
  function avatarHtml(p, cls) {
    var col = R.playerColor(st(), p.id) || '#8a8f98';
    if (p.avatar) return '<img class="' + cls + '" style="--c:' + col + '" src="' + esc(R.pic(p.avatar)) + '" alt="" onerror="if(this.parentNode)this.outerHTML=\'<span class=&quot;' + cls + '&quot; style=&quot;--c:' + col + '&quot;>' + esc(R.initials(p.name)) + '</span>\'">';
    return '<span class="' + cls + '" style="--c:' + col + '">' + esc(R.initials(p.name)) + '</span>';
  }
  function copy(text) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast('Copied ' + text, 'good'); }, function () { window.prompt('Copy this:', text); });
  }
  function fail(e) { console.error(e); toast(e && e.message ? e.message : 'Something went wrong.', 'bad'); }

  // ---- board ------------------------------------------------------------------
  function renderBoard(force) {
    var s = st(), t = theme();
    var key = s.themeId + '|' + s.board.id + '|' + (s.board.background ? s.board.background.length : 0) + '|' + Object.keys(s.board.spaces).map(function (k) { var q = s.board.spaces[k]; return q.type[0] + (q.n || q.to || ''); }).join() + '|' + (E.isAcc(s) ? 'acc' : 'maps');
    if (force || key !== builtKey) {
      $('boardWrap').innerHTML = R.board(s.board, t, { focusable: true, acc: E.isAcc(s), title: s.title });
      svgEl = $('boardWrap').querySelector('svg');
      cam = new X.Camera(svgEl);
      builtKey = key;
      applyNight();
      addCovers();
      artWait(s, t);
    }
    placeTokens();
    markMine();
    previewMoves();
  }
  // Board art (a Taco board, or a designer board's picture) paints in whenever it finishes loading, and until then the
  // tiles and tokens would sit on a bare fill. So while the art loads the square shows the theme's hero and the game's
  // title, and the board fades in once the art is ready. Art that is already loaded skips this, and boards without art
  // never show it. If the art never arrives the board shows anyway after 15 seconds.
  var artSeq = 0;
  function artWait(s, t) {
    var w = $('boardWrap'), art = s.board.background || t.art, my = ++artSeq;
    var srcs = art ? [art].concat(!s.board.background && t.artHero ? [t.artHero.src] : [], !s.board.background && t.artLayers ? t.artLayers.map(function (l) { return l.src; }) : []) : [];
    var imgs = srcs.map(function (src) { var i = new Image(); i.decoding = 'async'; i.src = src; return i; });
    var ready = function (i) { return i.complete && i.naturalWidth > 0; };
    var ld = w.querySelector('.board-ld');
    if (imgs.every(ready)) { if (ld) ld.remove(); w.classList.remove('ld-on'); w.removeAttribute('aria-busy'); return; }
    if (!ld) {
      ld = document.createElement('div'); ld.className = 'board-ld'; ld.setAttribute('aria-hidden', 'true');
      ld.innerHTML = '<div><svg class="ld-hero" viewBox="-36 -42 72 80">' + R.hero(0, 0, 1, t) + '</svg>' +
        '<div class="ld-title">' + esc(s.title || t.title) + '</div><div class="ld-sub">Setting up the board</div><div class="ld-bar"><i></i></div></div>';
      w.appendChild(ld);
    }
    w.classList.add('ld-on'); w.setAttribute('aria-busy', 'true');
    var done = false, show = function () {
      if (done || my !== artSeq) return;
      done = true; w.classList.remove('ld-on'); w.removeAttribute('aria-busy');
      ld.classList.add('out'); setTimeout(function () { ld.remove(); }, 400);
    };
    Promise.all(imgs.map(function (i) { return (i.decode ? i.decode() : new Promise(function (r) { i.onload = i.onerror = r; })).catch(function () {}); })).then(show);
    setTimeout(show, 15000);
  }
  // Song covers on the map tiles, under the !bsr text. Skipped when the board art shows the spaces.
  function addCovers() {
    var s = st(), svg = svgEl; if (!svg || (s.board.background && s.board.artSpaces) || E.isAcc(s)) return;   // AccSaber map spaces have no song
    var keys = [];
    Object.keys(s.board.spaces).forEach(function (id) { var sp = s.board.spaces[id]; if (sp.type === 'map' && sp.bsr && sp.bsr[0]) keys.push(sp.bsr[0]); });
    S.maps(keys).then(function (found) {
      Object.keys(found).forEach(function (k) { mapInfo[k] = found[k]; });
      renderStandings(); renderFeed();
      if (svg !== svgEl) return;   // the board was rebuilt meanwhile
      var NS = 'http://www.w3.org/2000/svg';
      Array.prototype.forEach.call(svg.querySelectorAll('.sp-map'), function (g) {
        var sp = s.board.spaces[g.getAttribute('data-id')], m = sp && sp.bsr && found[String(sp.bsr[0]).toLowerCase()];
        if (!m || !m.cover || g.querySelector('.cover')) return;
        var img = document.createElementNS(NS, 'image'), shade = document.createElementNS(NS, 'rect');
        [['class', 'cover'], ['href', m.cover], ['x', -27], ['y', -27], ['width', 54], ['height', 54], ['preserveAspectRatio', 'xMidYMid slice']].forEach(function (a) { img.setAttribute(a[0], a[1]); });
        [['class', 'cover-shade'], ['x', -27], ['y', -27], ['width', 54], ['height', 54], ['rx', 4]].forEach(function (a) { shade.setAttribute(a[0], a[1]); });
        img.addEventListener('error', function () { img.remove(); shade.remove(); g.classList.remove('has-cover'); });
        var first = g.querySelector('text');
        g.insertBefore(img, first); g.insertBefore(shade, first);
        g.classList.add('has-cover');
      });
    });
  }
  function onlineMap() { var m = {}, s = st(); (store.online || []).forEach(function (pid) { if (s.players[pid]) m[pid] = 1; }); if (store.me && s.players[store.me] && !store.invisible) m[store.me] = 1; return m; }
  function placeTokens(overrides) { R.placeTokens(svgEl, st(), theme(), { me: store.me, overrides: overrides, flair: X.flair(st()), online: onlineMap() }); }
  function markMine() {
    Array.prototype.forEach.call(svgEl.querySelectorAll('.sp.mine'), function (g) { g.classList.remove('mine'); });
    var p = me(); if (!p || !p.route || p.pos < 0) return;
    var id = st().board.routes[p.route][p.pos];
    var g = svgEl.querySelector('.sp[data-id="' + id + '"]'); if (g) g.classList.add('mine');
  }
  // Glow the spaces a d4 can reach (1 to 4 ahead) when you are ready to roll.
  function previewMoves() {
    var hl = svgEl.querySelector('.hl'); if (!hl) return;
    Array.prototype.forEach.call(hl.querySelectorAll('.prev'), function (x) { x.remove(); });
    var p = me(); if (animating || !p || !E.canRoll(st(), p.id).ok) return;
    var last = E.exitIndex(st(), p), o = '', seen = {};
    for (var k = 1; k <= (st().settings.dieSides || 4); k++) {
      var idx = p.pos + k; if (idx > last) { if (st().settings.exactFinish) break; idx = last; }
      if (seen[idx]) continue; seen[idx] = 1;
      var xy = posXY(p, idx);
      o += '<g class="prev" style="animation-delay:' + (k * .12) + 's"><rect x="' + (xy.x - 32) + '" y="' + (xy.y - 32) + '" width="64" height="64" rx="8" class="prev-ring"/>' +
        '<circle cx="' + (xy.x - 26) + '" cy="' + (xy.y - 26) + '" r="11" class="prev-dot"/><text x="' + (xy.x - 26) + '" y="' + (xy.y - 22) + '" text-anchor="middle" class="prev-n">' + (idx === last && p.pos + k > last ? k + '+' : k) + '</text></g>';
    }
    hl.insertAdjacentHTML('beforeend', o);
  }
  function ripple(xy) {
    var hl = svgEl.querySelector('.hl'); if (!hl || !xy) return;
    hl.insertAdjacentHTML('beforeend', '<circle class="ripple" cx="' + xy.x + '" cy="' + xy.y + '" r="30"/><circle class="ripple r2" cx="' + xy.x + '" cy="' + xy.y + '" r="30"/>');
    setTimeout(function () { Array.prototype.forEach.call(hl.querySelectorAll('.ripple'), function (x) { x.remove(); }); }, 1300);
  }
  function isPhone() { return window.matchMedia('(max-width: 760px)').matches; }

  function posXY(p, idx) {
    var b = st().board;
    if (idx < 0) { var s0 = b.starts[p.route]; return { x: s0.x, y: s0.y }; }
    var sp = b.spaces[b.routes[p.route][idx]]; return { x: sp.x, y: sp.y };
  }

  // Zoomed board on phones: scroll so your token is in view.
  function centerOnMe() {
    var w = $('boardWrap'), p = me(); if (!w.classList.contains('zoomed')) return;
    var xy = p && p.route ? posXY(p, p.pos) : { x: 500, y: 500 };
    var scale = svgEl.getBoundingClientRect().width / 1000;
    w.scrollLeft = xy.x * scale - w.clientWidth / 2; w.scrollTop = xy.y * scale - w.clientHeight / 2;
  }

  function followToken(xy) {
    var w = $('boardWrap'); if (!w.classList.contains('zoomed') || !xy) return;
    var scale = svgEl.getBoundingClientRect().width / 1000;
    w.scrollTo({ left: xy.x * scale - w.clientWidth / 2, top: xy.y * scale - w.clientHeight / 2, behavior: 'smooth' });
  }
  // The roll camera: zooms the board toward the moving token and eases back out after.
  // When the player has zoomed in by hand, it scrolls instead so it never fights them.
  function camOK() { return cam && svgEl && !$('boardWrap').classList.contains('zoomed'); }
  function camZoom() { return isPhone() ? 2.3 : 1.75; }
  function camTo(xy, z) { if (camOK()) return cam.focus(xy, z || camZoom()); followToken(xy); return Promise.resolve(); }
  function camHome() { return cam ? cam.home() : Promise.resolve(); }
  function tokEl(pid) { return svgEl && svgEl.querySelector('.tok[data-pid="' + pid + '"]'); }
  function tokFx(pid, cls, ms) { var t = tokEl(pid); if (!t) return; t.classList.remove(cls); void t.getBBox(); t.classList.add(cls); setTimeout(function () { t.classList.remove(cls); }, ms || 600); }

  // ---- header ----------------------------------------------------------------
  // Things waiting on the host: runs to approve and people waiting to get in.
  var lastTodo = 0, skullSaidHi = false;
  // Host tools button: a skull with a jaw that chatters, eyes that light up, and a laugh when you open it.
  var SKULL = '<svg class="skull" viewBox="0 0 24 24" aria-hidden="true"><g class="sk-all">' +
    '<g class="sk-head"><path fill-rule="evenodd" d="M12 2.2c-4.9 0-8.7 3.5-8.7 8.1 0 2.7 1.3 4.8 3.3 6.1v1.3h10.8v-1.3c2-1.3 3.3-3.4 3.3-6.1 0-4.6-3.8-8.1-8.7-8.1zM6.3 11.2a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0zM12.9 11.2a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0zM12 13.6l-1.1 2.1h2.2z"/>' +
    '<circle class="sk-eye" cx="8.7" cy="11.2" r="1.35"/><circle class="sk-eye" cx="15.3" cy="11.2" r="1.35"/></g>' +
    '<path class="sk-jaw" fill-rule="evenodd" d="M6.6 18.3h10.8v1.7c0 .9-.7 1.5-1.5 1.5H8.1c-.8 0-1.5-.6-1.5-1.5zM9.25 18.3h.7v1.5h-.7zM11.65 18.3h.7v1.5h-.7zM14.05 18.3h.7v1.5h-.7z"/></g></svg>';
  function hostTodo() {
    var s = st(), claims = 0;
    s.order.forEach(function (pid) { claims += s.players[pid].claims.length; });
    var pending = (store.access && store.access.pending ? store.access.pending.length : 0) + (store.mode === 'live' && store.joinAsks ? store.joinAsks.length : 0);
    return { claims: claims, pending: pending, total: claims + pending };
  }
  // ---- clan games ------------------------------------------------------------------------------
  // Players in more than one clan server get a switcher with each server's icon.
  function clanIcon(c, cls) {
    var letters = String(c.name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '?';
    var fallback = '<span class="' + cls + '" aria-hidden="true"' + (c.icon ? ' hidden' : '') + '>' + esc(letters) + '</span>';
    return (c.icon ? '<img class="' + cls + '" src="' + esc(c.icon) + '" alt="" onerror="this.hidden=true;this.nextElementSibling.hidden=false">' : '') + fallback;
  }
  var clanSwitchDone = false, clanNext = null;
  // One button in the header showing the current server; it opens a small menu of your servers.
  function renderClanSwitch(src) {
    var el = $('clanSwitch'), list = (src && src.clans) || [];
    if (!el || clanSwitchDone || list.length < 2) return;
    clanSwitchDone = true;
    var cur = list.filter(function (c) { return c.id === src.clan; })[0] || list[0];
    clanNext = list[(list.indexOf(cur) + 1) % list.length];   // a long press jumps here
    el.hidden = false;
    el.innerHTML = '<button type="button" class="nav-btn clan-cur" id="clanBtn" aria-haspopup="menu" aria-expanded="false" title="Switch game (press and hold, or right-click, to jump to ' + esc(clanNext.name) + ')">' + clanIcon(cur, 'clan-ic') +
      '<span class="nm">' + esc(cur.name) + '</span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>';
    $('clanPop').innerHTML = '<p class="cp-h">Switch game</p>' + list.map(function (c) {
      var on = c.id === cur.id;
      return '<button type="button" role="menuitemradio" aria-checked="' + on + '" class="clan-opt' + (on ? ' on' : '') + '"' + (on ? '' : ' data-clan="' + esc(c.id) + '"') + '>' + clanIcon(c, 'clan-ic') + '<span>' + esc(c.name) + '</span>' +
        (on ? '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : '') + '</button>';
    }).join('');
  }
  function closeClan() { var p = $('clanPop'); if (p && !p.hidden) { p.hidden = true; $('clanBtn').setAttribute('aria-expanded', 'false'); } }
  // ---- switching games -----------------------------------------------------------------------------
  // The next game's icon fills the screen from the switcher while the page reloads, then shrinks back into the
  // switcher once the new game shows. The circle takes the server's color from wrangler.toml (blue without one).
  // Skipped when the device asks for less motion.
  var SW_KEY = 'cg.switchFx', switching = false;
  function calmMotion() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || !Element.prototype.animate; }
  function swColor(c) { return /^#[0-9a-f]{6}$/i.test(String((c && c.color) || '')) ? c.color : '#2f7bff'; }
  function swTint(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function swSize() { return { w: document.documentElement.clientWidth || innerWidth, h: innerHeight }; }
  // Puts the circle's center on (x, y), big enough to cover the screen from there. The tint stays centered on the screen.
  function swPlace(disc, x, y, col) {
    var v = swSize(), r = Math.ceil(Math.hypot(Math.max(x, v.w - x), Math.max(y, v.h - y))) + 6;
    disc.style.left = (x - r) + 'px'; disc.style.top = (y - r) + 'px'; disc.style.width = disc.style.height = (2 * r) + 'px';
    disc.style.background = 'radial-gradient(circle ' + Math.round(Math.max(v.w, v.h) * .7) + 'px at ' + Math.round(v.w / 2 - x + r) + 'px ' + Math.round(v.h / 2 - y + r) + 'px, ' + swTint(col, .3) + ', #000), #000';
  }
  function swLayer(c, x, y) {
    var el = document.createElement('div'), col = swColor(c);
    el.className = 'sw-fx'; el.style.setProperty('--sw', col);
    el.innerHTML = '<span class="sr" role="status">Switching to ' + esc(c.name) + '</span><div class="sw-disc" aria-hidden="true"></div><div class="sw-mid" aria-hidden="true">' + clanIcon(c, 'clan-big') + '<span class="sw-nm">' + esc(c.name) + '</span>' +
      '<span class="sw-sub">Loading the board</span><span class="sw-ld"><i></i></span></div>';
    swPlace(el.querySelector('.sw-disc'), x, y, col);
    document.body.appendChild(el);
    return el;
  }
  // Where an icon sits on screen, or null when it isn't showing (no switcher, or scrolled out of view).
  function swSeen(ic) {
    var r = ic && ic.getBoundingClientRect(), v = swSize();
    return r && r.width && r.bottom > 0 && r.right > 0 && r.top < v.h && r.left < v.w ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }
  // The middle of the icon on the button that started the switch (the switcher, or a game card on the picker);
  // the middle of the screen when it's out of view (S pressed with the page scrolled down).
  function swFrom(el) {
    var v = swSize();
    return swSeen(el && (el.querySelector('.clan-ic:not([hidden]), .clan-big:not([hidden])') || el)) || { x: v.w / 2, y: v.h / 2 };
  }
  function switchGame(c, from) {
    if (!c || switching) return;
    switching = true;
    var go = function () { window.CGStore.switchClan(c.id); };
    if (calmMotion()) { toast('Switching to ' + c.name + '…', ''); go(); return; }
    try { sessionStorage.setItem(SW_KEY, JSON.stringify({ id: c.id, name: c.name, icon: c.icon || '', color: c.color || '', at: Date.now() })); } catch (e) {}
    var o = swFrom(from), el = swLayer(c, o.x, o.y);
    el.querySelector('.sw-disc').animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 480, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'both' });
    el.querySelector('.sw-mid').animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.85)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 260, delay: 240, easing: 'ease-out', fill: 'both' });
    setTimeout(go, 520);
  }
  // Just switched: the icon stays over the screen until this game shows, then shrinks into the switcher.
  (function () {
    var c = null, root = document.documentElement;
    try { c = JSON.parse(sessionStorage.getItem(SW_KEY) || 'null'); sessionStorage.removeItem(SW_KEY); } catch (e) {}
    if (!c || !c.name || !(Date.now() - c.at < 20000) || calmMotion()) { root.classList.remove('sw-in'); return; }
    var v = swSize(), col = swColor(c), el = swLayer(c, v.w / 2, v.h / 2), t0 = Date.now();
    el.classList.add('hold');   // solid black behind the circle while the game loads, so a rotation or resize shows no page
    root.classList.remove('sw-in');
    (function wait() {
      if (document.body.classList.contains('booting') && Date.now() - t0 < 16000) { setTimeout(wait, 60); return; }
      setTimeout(shrink, 150);   // let the board paint first
    })();
    function shrink() {
      var ic = document.querySelector('#clanBtn .clan-ic:not([hidden])'), p = swSeen(ic), disc = el.querySelector('.sw-disc');
      el.classList.remove('hold');
      el.querySelector('.sw-mid').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'both' });
      if (!p) { el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, delay: 100, fill: 'both' }).onfinish = function () { el.remove(); }; return; }
      swPlace(disc, p.x, p.y, col);
      disc.animate([{ transform: 'scale(1)' }, { transform: 'scale(0)' }], { duration: 500, delay: 60, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'both' }).onfinish = function () {
        el.remove(); ic.classList.add('sw-pop'); setTimeout(function () { ic.classList.remove('sw-pop'); }, 450);
      };
    }
  })();
  document.addEventListener('click', function (e) {
    if (e.target.closest('#clanBtn')) {
      var pop = $('clanPop'), b = $('clanBtn');
      if (!pop.hidden) { closeClan(); return; }
      pop.hidden = false; b.setAttribute('aria-expanded', 'true');
      var r = b.getBoundingClientRect(), w = pop.offsetWidth, vw = document.documentElement.clientWidth;
      pop.style.top = Math.round(r.bottom + 8) + 'px';
      pop.style.left = Math.round(Math.min(vw - w - 12, Math.max(12, r.right - w))) + 'px';
      return;
    }
    if (!e.target.closest('#clanPop')) closeClan();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeClan(); });
  // Press and hold the switcher (or right-click it on a computer) to jump straight to the next game, in the
  // switcher's order, without opening the menu. The click that ends the hold is swallowed so the menu stays shut.
  // On a computer the S key does the same jump.
  (function () {
    var timer = null, start = null, swallow = false, gone = false;
    function jump(how) {
      if (gone || !clanNext || (store && store.clan === clanNext.id)) return;
      gone = swallow = true; closeClan();
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (x) {}
      track('clan-' + (how || 'hold') + '-' + clanNext.id);
      switchGame(clanNext, $('clanBtn'));
    }
    var cancel = function () { clearTimeout(timer); timer = null; start = null; };
    document.addEventListener('pointerdown', function (e) {
      swallow = false;
      if (!(e.target.closest && e.target.closest('#clanBtn'))) return;
      start = { x: e.clientX, y: e.clientY }; clearTimeout(timer);
      timer = setTimeout(jump, 550);
    });
    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('pointermove', function (e) { if (start && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 12) cancel(); });
    window.addEventListener('click', function (e) { if (swallow && e.target.closest && e.target.closest('#clanBtn')) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
    document.addEventListener('contextmenu', function (e) { if (e.target.closest && e.target.closest('#clanBtn')) { e.preventDefault(); cancel(); jump(); } });
    // S switches games, but not while typing, with a modifier held, or with a dialog or popup open.
    document.addEventListener('keydown', function (e) {
      if (e.key !== 's' && e.key !== 'S') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      var a = document.activeElement;
      if (a && (/INPUT|SELECT|TEXTAREA/.test(a.tagName) || a.isContentEditable)) return;
      var open = ['modal', 'spacePop', 'rxPop', 'remPop', 'hostDrawer', 'replayDock'].some(function (id) { var el = $(id); return el && !el.hidden; });
      if (open || !clanNext) return;
      e.preventDefault();
      jump('key');
    });
  })();
  document.addEventListener('click', function (e) {
    var d = e.target.closest && e.target.closest('#chatBtn, .turn-dc'); if (!d) return;
    track(d.id === 'chatBtn' ? 'discord-chat' : 'discord-turn');
    if (openDiscordApp(d.getAttribute('href'))) e.preventDefault();
  });
  // On a computer a discord.com link opens Discord in the browser, because the desktop app only
  // answers discord:// links. So computers try the app first and offer the browser in a toast;
  // phones keep the normal link, which already opens the app. Once someone picks the browser
  // (no app installed), that device goes straight there next time.
  function onComputer() { var ua = navigator.userAgent; return !/Android|iPhone|iPad|iPod|Mobile/.test(ua) && !(/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); }
  function openDiscordApp(web) {
    var m = /^https:\/\/discord\.com\/channels\/(\d+)\/(\d+)$/.exec(web || ''), pref = null;
    if (!m || !onComputer()) return false;
    try { pref = localStorage.getItem('cg.dcOpen'); } catch (e) {}
    if (pref === 'web') return false;
    var t = $('toast'), done = function () { try { localStorage.setItem('cg.dcOpen', 'app'); } catch (e) {} t.className = 'toast'; window.removeEventListener('blur', done); };
    window.addEventListener('blur', done);   // the app took focus: it opened
    t.innerHTML = 'Opening the Discord app&hellip; <a href="' + esc(web) + '" target="_blank" rel="noopener" id="dcWeb">Use the browser instead</a>';
    t.className = 'toast show act';
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'toast'; window.removeEventListener('blur', done); }, 7000);
    $('dcWeb').onclick = function () { try { localStorage.setItem('cg.dcOpen', 'web'); } catch (e) {} track('discord-web'); t.className = 'toast'; window.removeEventListener('blur', done); };
    location.href = 'discord://-/channels/' + m[1] + '/' + m[2];
    return true;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-clan]'); if (!b) return;
    // On the game picker nothing is picked yet, even though the server names your first clan's game,
    // so every card there counts (tapping that first game used to do nothing).
    var cur = store && store.kind !== 'choose' && store.clan;
    if (b.dataset.clan === cur) return;
    track('clan-' + b.dataset.clan);
    // From the switcher's menu the circle grows from the switcher; on the game picker, from the card you tapped.
    var inMenu = b.closest('#clanPop'), c = ((store && store.clans) || []).filter(function (x) { return x.id === b.dataset.clan; })[0];
    closeClan();
    switchGame(c || { id: b.dataset.clan, name: b.textContent.trim() }, inMenu ? $('clanBtn') : b);
  });

  // Picture cards are full images: fetch them once the page settles so a drawn card shows right away.
  var deckLoaded = {};
  function preloadDeck(t) {
    if (!t.deck || deckLoaded[t.id]) return;
    deckLoaded[t.id] = true;
    setTimeout(function () { t.deck.forEach(function (c) { if (c.full) { var i = new Image(); i.decoding = 'async'; i.src = c.full; } }); }, 2500);
  }
  // The header title. Snowy Escape styles it like LumberJack's board logo: "Chester's" in red, the rest
  // in icy blue, and the "Acc" of AccScape in red, a little smaller and tipped like it was written in.
  function titleHtml(name, t) {
    if (t.look !== 'snowy') return esc(name);
    var m = String(name).match(/^(.*?'s)\s+(.*)$/), r = m ? m[1] : '', rest = esc(m ? m[2] : String(name));
    var b = '<span class="tt-b">' + rest.replace(/Acc(?=Scape)/, '</span><span class="tt-acc">Acc</span><span class="tt-b">') + '</span>';
    return (r ? '<span class="tt-r">' + esc(r) + '</span> ' : '') + b;
  }
  function renderHeader() {
    var s = st(), t = theme();
    renderClanSwitch(store);
    // The page opens in the Beat Saber Games look while the game loads; the game's own theme takes over here.
    if (document.body.classList.contains('booting')) { document.body.classList.remove('bsg', 'booting'); $('brandCrow').setAttribute('viewBox', '-36 -42 72 80'); }
    document.body.setAttribute('data-theme', t.look || t.id);
    R.setFavicon(t);
    preloadDeck(t);
    $('gameTitle').innerHTML = titleHtml(s.title || t.title, t);   // a designer board's own name wins (C.gameTitle)
    $('brandCrow').innerHTML = R.mark(t);
    $('dayNum').textContent = s.status === 'finished' ? 'Game over' : E.isHidden(s) ? 'Hidden from players' : s.status === 'signup' ? (E.signupsOpen(s) ? 'Sign-ups open' : 'Sign-ups closed') : 'Day ' + s.day;
    $('hostBtn').hidden = !store.isHost || adminCard() || skullInCard();   // the skull lives in the host's own card (player or join card)
    $('playlistBtn').hidden = E.isAcc(s);   // AccSaber mode has no maps
    $('accBtn').hidden = !E.isAcc(s);       // ...and links to the missions instead
    var ab = $('accBtn'), slug = store.accClanSlug;   // the clan's missions tab when the game has an AccSaber clan
    ab.href = slug ? 'https://accsaber.com/clans/' + encodeURIComponent(slug) + '?tab=missions' : 'https://accsaber.com/';
    ab.title = slug ? (store.accClan || 'Clan') + ' missions on AccSaber. Your own daily mission is in AccSaber\'s top bar.' : 'Open AccSaber. Missions are in its top bar.';
    // The Discord button, when the server knows the game's channel (from its webhook).
    var chat = store.mode === 'live' && store.chat && store.chat.url, cb = $('chatBtn');
    if (cb) { cb.hidden = !chat; if (chat) { cb.href = chat; cb.title = 'Open the ' + (store.chat.name || 'game') + (store.chat.post === false ? ' game posts' : ' chat') + ' in Discord'; cb.setAttribute('aria-label', cb.title); } }
    var todo = store.isHost ? hostTodo() : { total: 0 };
    document.title = (todo.total ? '(' + todo.total + ') ' : '') + (s.title || t.title);
    var hb = $('hostBtn');
    // The skull is drawn once so its animations keep running; only the badge changes.
    if (!hb.querySelector('.skull')) hb.innerHTML = SKULL;
    // The first time the skull shows on this page load, its jaw opens and shuts once.
    if (!hb.hidden && !skullSaidHi) { skullSaidHi = true; setTimeout(function () { hb.classList.add('hello'); setTimeout(function () { hb.classList.remove('hello'); }, 650); }, 700); }
    var badge = hb.querySelector('.nav-badge');
    if (todo.total) { if (!badge) { hb.insertAdjacentHTML('beforeend', '<span class="nav-badge" aria-hidden="true"></span>'); badge = hb.querySelector('.nav-badge'); } badge.textContent = todo.total; }
    else if (badge) badge.remove();
    hb.classList.toggle('todo', !!todo.total);
    hb.setAttribute('aria-label', todo.total ? 'Host tools, ' + todo.total + ' waiting on you' : 'Host tools');
    hb.title = todo.total ? [todo.claims ? todo.claims + ' run' + (todo.claims === 1 ? '' : 's') + ' to approve' : '', todo.pending ? todo.pending + ' waiting to get in' : ''].filter(Boolean).join(', ') : '';
    if (todo.total > lastTodo) { var nb = hb.querySelector('.nav-badge'); if (nb) { nb.classList.remove('bump'); void nb.offsetWidth; nb.classList.add('bump'); } }
    lastTodo = todo.total;
    var demo = store.mode === 'demo';
    $('demoBar').hidden = !demo;
    if (demo) {
      var sel = $('playAs');
      sel.innerHTML = s.order.map(function (pid) { var p = s.players[pid]; return '<option value="' + esc(pid) + '"' + (pid === store.me ? ' selected' : '') + '>' + esc(p.name) + (p.bot ? ' (bot)' : '') + '</option>'; }).join('');
    }
    tickClock();
  }
  function tickClock() {
    var s = st(); if (!s) return;
    var el = $('dayClock');
    if (s.status === 'signup') { el.textContent = s.startsAt ? 'Starts in ' + fmtLeft(s.startsAt - Date.now(), true) : 'Starting soon'; return; }
    if (s.status === 'finished') { el.textContent = 'Final standings are in'; return; }
    if (store.mode === 'demo') { el.textContent = 'The host starts each new day' + (s.endsAt ? ' · ends in ' + fmtLeft(s.endsAt - Date.now(), true) : ''); return; }
    var at = E.nextCutoff(s.settings), last = lastDay(s, at);
    if (last) at = Math.min(at, s.endsAt);   // the game ends before (or at) the next day's turn: no next day to count to
    var left = at - Date.now();
    if (left < 0) left = 0;
    var h = Math.floor(left / 3600000), m = Math.floor(left % 3600000 / 60000);
    var when = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (last) { el.textContent = 'Final day · ends in ' + (h ? h + 'h ' : '') + m + 'm (' + when + ')'; return; }
    el.textContent = 'Next day in ' + (h ? h + 'h ' : '') + m + 'm (' + when + ')' + (s.endsAt && s.status === 'running' ? ' · ends in ' + fmtLeft(s.endsAt - Date.now(), true) : '');
  }
  // The game's end date falls before the next day's turn (or within a minute of it), so today is the last day.
  function lastDay(s, at) {
    return !!(s && s.status === 'running' && s.endsAt && s.endsAt <= (at || E.nextCutoff(s.settings)) + 60000);
  }

  // ---- countdown to the start ----------------------------------------------------
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtLeft(ms, short) {
    ms = Math.max(0, ms);
    var d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000), sec = Math.floor(ms % 60000 / 1000);
    if (d) return d + 'd ' + h + 'h' + (short ? '' : ' ' + m + 'm');
    if (h) return h + 'h ' + m + 'm';
    return m + 'm ' + pad2(sec) + 's';
  }
  // AccSaber games: a quiet line under Check my missions saying when the game last read AccSaber and when it reads
  // next, so a mission that hasn't shown yet reads as AccSaber's lag, not a bug (Taoh Rihze, Dec 2026). Gold when
  // AccSaber isn't answering. From the Worker's acc info (store.accRead); nothing before the first read or until the
  // Worker sends it. tickCountdowns keeps the minutes current.
  // accFast: the player's AccSaber sign-in reads their own missions, so a finished one shows quickly and the open page
  // checks by itself every minute while today's daily is missing (accOnReturn). Off while that gets no answer.
  function accFast() { var r = store && store.accRead; return !!(r && r.own === 'on' && !r.ownDown); }
  function accWaiting() { var s = st(), p = me(); if (!s || !p || !E.isAcc(s) || p.finished) return false; var c = E.canRoll(s, p.id); return c.code === 'mission' || !!(c.ok && c.bonus && p.rolledDay !== s.day); }
  function minsText(ms) { var m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); }
  function accReadText(r) {
    var now = Date.now();
    if (accFast() && r.ownAt && r.ownAt >= (r.at || 0)) {
      var o = now - r.ownAt, more = accWaiting() ? 'keeps checking while this page is open' : r.next ? 'next check ' + (r.next - now >= 60000 ? 'in ' + minsText(r.next - now) : 'soon') : '';
      return 'Checked AccSaber ' + (o < 60000 ? 'just now' : minsText(o) + ' ago') + (more ? ' \u00b7 ' + more : '');
    }
    if (r.down) return 'AccSaber isn\'t answering. ' + (r.at ? 'Last good check ' + minsText(now - r.at) + ' ago.' : 'The game keeps trying.');
    var ago = now - r.at, left = r.next ? r.next - now : 0;
    return 'Checked AccSaber ' + (ago < 60000 ? 'just now' : minsText(ago) + ' ago') + (r.next ? ' \u00b7 next check ' + (left >= 60000 ? 'in ' + minsText(left) : 'soon') : '');
  }
  function accReadHtml() {
    // No read yet: an empty hidden line, so the tick can show it once the first read arrives without a re-render.
    if (accMissNow()) return '<div class="acc-miss" data-accread><b>Not on AccSaber yet</b><p class="acc-miss-t">' + esc(accMissText()) + '</p></div>' + accLostHtml();
    var r = store && store.accRead, has = !!(r && (r.at || r.down));
    return '<div class="acc-read' + (has && r.down && !accFast() ? ' down' : '') + '" data-accread' + (has ? '' : ' hidden') + '><span class="acc-read-dot" aria-hidden="true"></span><span class="acc-read-t">' + (has ? esc(accReadText(r)) : '') + '</span></div>' + accLostHtml();
  }
  // Their AccSaber sign-in ran out or was removed: the public list still works, only slower.
  function accLostHtml() {
    var r = store && store.accRead;
    return r && r.own === 'lost' ? '<p class="acc-lost">The game can\'t see your missions directly right now, so new ones take longer to show. <button type="button" class="btn link" id="accAgain"' + (accBusy ? ' disabled' : '') + '>' + esc(accBusy || 'Sign in with AccSaber again') + '</button></p>' : '';
  }
  // After a Check my missions that found nothing, the panel keeps a note that AccSaber posts missions up to 10
  // minutes late and the game picks them up on its own (players kept asking, Dec 2026; the toast alone was gone in
  // 4 s). It stays until the panel's state changes: a daily, weekly or lifeline back found, or the day turns. In
  // memory only. The Worker reads the public list at most once every 3 minutes, so a press inside that gap can't find
  // anything new: the check buttons count down instead. With the player's own sign-in the gap is 15 seconds.
  var accMiss = null, accChecking = false, ACC_GAP = 3 * 60000, ACC_OWN_GAP = 15000;
  function accMissKey() {
    var s = st(), p = me();
    if (!s || !p || !E.isAcc(s)) return '';
    var a = p.acc || {};
    return [s.day, E.canRoll(s, p.id).code, p.rolledDay === s.day, p.accBonus || 0, E.lifeLeft(p), a.d === s.day ? a.cur || 0 : -1].join('|');
  }
  function accMissNow() { if (accMiss && accMiss.key !== accMissKey()) accMiss = null; return accMiss; }
  function accWaitLeft() {
    if (!accMissNow()) return 0;
    if (accFast()) return Math.max(0, accMiss.at + ACC_OWN_GAP - Date.now());
    var r = store && store.accRead, from = r && r.at ? Math.min(r.at, accMiss.at) : accMiss.at;
    return Math.max(0, from + ACC_GAP - Date.now());
  }
  function mmss(ms) { var sec = Math.ceil(ms / 1000); return Math.floor(sec / 60) + ':' + pad2(sec % 60); }
  function accMissText() {
    var r = store && store.accRead, tail = (accMiss && accMiss.roll ? 'unlocks your roll' : 'picks it up') + ' on its own, so there\'s no need to keep pressing.';
    if (accFast() && accWaiting()) return 'A finished mission can take a little while to show on AccSaber. The game keeps checking while this page is open and ' + tail;
    if (r && r.down) return 'AccSaber isn\'t answering right now. The game keeps trying and ' + tail;
    var left = r && r.next ? r.next - Date.now() : 0;
    if (accFast()) return 'A finished mission can take a little while to show on AccSaber. Check again soon, or the game checks ' + (left >= 60000 ? 'in ' + minsText(left) : 'soon') + ' and ' + tail.replace(', so there\'s no need to keep pressing', '');
    return 'AccSaber posts a finished mission up to 10 minutes late. The game checks again ' + (r && r.next ? (left >= 60000 ? 'in ' + minsText(left) : 'soon') : 'within 15 minutes') + ' and ' + tail;
  }
  // The check buttons (the panel's, the small one after the day's roll and the phone bar's) while the gap runs.
  function accWaitTick() {
    if (accChecking) return;
    var left = accWaitLeft();
    Array.prototype.forEach.call(document.querySelectorAll('#accCheck, #mAcc'), function (b) {
      if (left > 0) {
        if (b.dataset.label == null) b.dataset.label = b.textContent;
        var t = (b.id === 'mAcc' || b.classList.contains('lf-btn') ? 'Check in ' : 'Check again in ') + mmss(left);
        b.disabled = true; if (b.textContent !== t) b.textContent = t;
      } else if (b.dataset.label != null) { b.disabled = false; b.textContent = b.dataset.label; delete b.dataset.label; }
    });
  }
  function startWhen(ts) { return new Date(ts).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function cdSegments(ms) {
    ms = Math.max(0, ms);
    var parts = [[Math.floor(ms / 86400000), 'days'], [Math.floor(ms % 86400000 / 3600000), 'hours'], [Math.floor(ms % 3600000 / 60000), 'min'], [Math.floor(ms % 60000 / 1000), 'sec']];
    return parts.map(function (x) { return '<span class="cd-seg"><b>' + pad2(x[0]) + '</b><i>' + x[1] + '</i></span>'; }).join('');
  }
  function countdownHtml(ts, label) {
    if (!ts) return '<div class="countdown"><span class="cd-label">' + esc(label || 'The game starts soon') + '</span><span class="cd-date">The host will set the start time.</span></div>';
    return '<div class="countdown"><span class="cd-label">' + esc(label || fw().starts) + '</span>' +
      '<div class="cd-time" data-countdown="' + ts + '" role="timer" aria-label="Starts ' + esc(startWhen(ts)) + '">' + cdSegments(ts - Date.now()) + '</div>' +
      '<span class="cd-date">' + esc(startWhen(ts)) + '</span></div>';
  }
  // Runs every second while sign-ups are open. At zero, start the demo or ask the server.
  var kickAt = 0, starting = false;
  function tickCountdowns() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-ago]'), function (el) { var t = visitAgo(Number(el.dataset.ago)); if (el.textContent !== t) el.textContent = t; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-fago]'), function (el) { var t = (/^sign-up/.test(el.textContent) ? 'sign-up \u00B7 ' : '') + feedAgo(Number(el.dataset.fago)); if (el.textContent !== t) el.textContent = t; });
    var ar = store && store.accRead;
    Array.prototype.forEach.call(document.querySelectorAll('[data-accread]'), function (el) {
      if (el.classList.contains('acc-miss')) { var mt = el.querySelector('.acc-miss-t'), m = accMissNow() ? accMissText() : ''; if (mt && m && mt.textContent !== m) mt.textContent = m; return; }
      if (!ar || (!ar.at && !ar.down)) { el.hidden = true; return; }
      var t = accReadText(ar), tx = el.querySelector('.acc-read-t');
      el.hidden = false; el.classList.toggle('down', !!ar.down && !accFast());
      if (tx && tx.textContent !== t) tx.textContent = t;
    });
    accWaitTick();
    accOnReturn(true);
    var els = document.querySelectorAll('[data-countdown]');
    Array.prototype.forEach.call(els, function (el) {
      var left = Number(el.dataset.countdown) - Date.now();
      if (el.classList.contains('cd-time')) el.innerHTML = left > 0 ? cdSegments(left) : '<span class="cd-now">Starting now</span>';
      else el.textContent = left > 0 ? fmtLeft(left) : 'now';
      // The day's roll just expired at the reset: pick up the new day instead of leaving a stale Roll button.
      if (left <= 0 && el.closest('.exp-chip') && store && store.mode === 'live' && Date.now() - kickAt > 5000) { kickAt = Date.now(); store.poll(); }
    });
    var s = store && store.state;
    if (s && s.status === 'running' && s.endsAt && Date.now() >= s.endsAt) {
      if (store.mode === 'demo') { if (!starting) { starting = true; store.act('endNow').catch(function () {}).then(function () { starting = false; }); } }
      else if (store.mode === 'live' && Date.now() - kickAt > 5000) { kickAt = Date.now(); store.poll(); }
      return;
    }
    if (!s || s.status !== 'signup') return;
    tickClock();
    if (s.startsAt && svgEl && launchFor !== s.startsAt && s.startsAt - Date.now() <= 10500 && s.startsAt - Date.now() > -1500 && document.visibilityState === 'visible') startLaunch(s.startsAt);
    if (!s.startsAt || Date.now() < s.startsAt) return;
    if (store.mode === 'demo') { if (!starting) { starting = true; store.act('startNow').catch(function () {}).then(function () { starting = false; }); } }
    else if (store.mode === 'live' && Date.now() - kickAt > 5000) { kickAt = Date.now(); store.poll(); }
  }

  // ---- me panel ----------------------------------------------------------------
  // A host running the game without playing gets the Admin card, which has its own Host tools button,
  // so the skull in the header steps aside.
  // Where a player's profile link goes: AccSaber in AccSaber games, BeatLeader in map games. null without one.
  function profile(p) {
    if (!p) return null;
    if (E.isAcc(st())) { var a = E.accIdOf(p); return a ? { site: 'AccSaber', url: 'https://accsaber.com/players/' + encodeURIComponent(a) } : null; }
    return p.blId ? { site: 'BeatLeader', url: 'https://beatleader.com/u/' + encodeURIComponent(p.blId) } : null;
  }
  // AccSaber games sign players up with their AccSaber login (the demo pretends to). false while the server has no
  // AccSaber app set, when they use the BeatLeader join.
  function accLogin() { return E.isAcc(st()) && (store.mode === 'demo' || !!store.accLogin); }
  // Signed up without this game's sign-in (carried over from a game of the other kind): they keep their spot until the start.
  function needsLink(p) { return st().status === 'signup' ? lacksLink(p) : ''; }
  function lacksLink(p) {
    if (!p || store.mode !== 'live') return '';
    if (E.isAcc(st())) return store.accLogin && !p.accId ? 'acc' : '';
    return p.accId && !p.blId ? 'bl' : '';
  }
  var accBusy = '', accErr = null;   // the AccSaber sign-in's button text while it works, and what went wrong last
  function accErrHtml() { return accErr ? '<p class="err acc-err" role="alert">' + esc(accErr.msg) + (accErr.code === 'acc-clan' && store.accClanSlug ? ' <a href="https://accsaber.com/clans/' + encodeURIComponent(store.accClanSlug) + '" target="_blank" rel="noopener">Open the clan</a>' : '') + '</p>' : ''; }
  // The sign-up button in AccSaber games. Someone who signed in with AccSaber before just joins.
  function accJoinHtml() {
    var link = store.mode === 'live' && store.accLink, off = accBusy ? ' disabled' : '';
    return accErrHtml() + (link ? '<button type="button" class="btn" id="accJoin"' + off + '>' + esc(accBusy || 'Join as ' + link) + '</button><button type="button" class="btn link acc-other" id="accSwitch"' + off + '>Use a different AccSaber account</button>'
      : '<button type="button" class="btn" id="accSign"' + off + '>' + ACC_MARK + esc(accBusy || 'Sign in with AccSaber') + '</button>');
  }
  function accRender() { renderMe(); renderTurn(); renderBar(); }
  function accFail(e) {
    accBusy = '';
    // Already playing: no panel shows the error, so it goes in a toast.
    if (me() && st().status !== 'signup') toast(e.message, 'bad'); else accErr = { msg: e.message, code: e.code };
    accRender();
  }
  // Off to AccSaber and back to this page, in the same tab like the Discord sign-in.
  function accSign() {
    if (accBusy) return;
    if (store.mode === 'demo') { store.act('playAs', { pid: 'msploit' }).then(function () { toast('You\'re in. Good luck!', 'good'); }, fail); return; }
    accErr = null; accBusy = 'Opening AccSaber'; accRender(); track('acc-signin');
    store.accStart().catch(accFail);
  }
  function accJoin() {
    if (accBusy === 'Joining') return;
    accErr = null; accBusy = 'Joining'; accRender();
    store.act('join', {}).then(function () { accBusy = ''; track('join'); accRender(); toast('You\'re in. Good luck!', 'good'); }, accFail);
  }
  // Back button from AccSaber's page: browsers can bring the old page back as it was, with the button still busy.
  window.addEventListener('pageshow', function (e) { if (e.persisted && accBusy === 'Opening AccSaber') { accBusy = ''; accRender(); } });
  // Back from AccSaber: link the player, then sign them up.
  function accReturn() {
    var b = store.accTake ? store.accTake() : null; if (!b) return;
    if (b.err) { if (b.err !== 'cancel') accFail({ message: b.err === 'expired' ? 'That AccSaber sign-in expired. Try again.' : 'AccSaber stopped the sign-in. Try again.' }); else toast('AccSaber sign-in cancelled.', ''); return; }
    accBusy = 'Signing you in'; accRender();
    store.accFinish(b).then(function (r) {
      track('acc-linked'); accBusy = '';
      // Signed in again during the game: they're playing already, so there's nothing to join.
      if (!r.seated && st().status === 'running' && me() && me().accId) {
        return store.poll().then(function () { accRender(); if (store.accRead && store.accRead.own === 'on') toast('AccSaber is connected. The game can see your missions directly again.', 'good'); else toast('You\'re signed in, but the game still can\'t see your missions directly. It keeps checking the public list.', ''); accBackAt = 0; accOnReturn(); });
      }
      if (!r.seated) { if (accLogin()) accJoin(); else accRender(); return; }
      var kept = needsLink(me());   // already on the list: the sign-in did it all
      return store.poll().then(function () { accRender(); toast(kept ? 'AccSaber linked. Your spot is safe.' : 'You\'re signed up as ' + me().name + ' now.', 'good'); });
    }, accFail);
  }
  function adminCard() { return store.mode === 'live' && !!store.isHost && !!store.hostOut && !me(); }
  // Every other host card (their player card, or the join card before they join) carries the skull in its top right.
  function skullInCard() { return !!store.isHost && !adminCard(); }
  function renderMe() {
    var el = $('mePanel');
    // The skull button is kept across redraws so its animations aren't cut short; only its badge changes.
    var sk = el.querySelector('.me-skull');
    if (sk) sk.remove();
    renderMeCard(el);
    el.classList.toggle('has-skull', skullInCard());
    if (!skullInCard()) return;
    var skN = hostTodo().total;
    if (!sk) {
      sk = document.createElement('button'); sk.type = 'button'; sk.className = 'nav-btn icon host-btn me-skull'; sk.id = 'meTools'; sk.title = 'Host tools (H)'; sk.setAttribute('aria-keyshortcuts', 'H'); sk.innerHTML = SKULL;
      // The first time the skull shows on this page load, its jaw opens and shuts once.
      if (!skullSaidHi) { skullSaidHi = true; setTimeout(function () { sk.classList.add('hello'); setTimeout(function () { sk.classList.remove('hello'); }, 650); }, 700); }
    }
    var skB = sk.querySelector('.nav-badge');
    if (skN) { if (!skB) { sk.insertAdjacentHTML('beforeend', '<span class="nav-badge" aria-hidden="true"></span>'); skB = sk.querySelector('.nav-badge'); } skB.textContent = skN; }
    else if (skB) skB.remove();
    sk.classList.toggle('todo', !!skN);
    sk.setAttribute('aria-label', skN ? 'Host tools, ' + skN + ' waiting on you' : 'Host tools');
    el.insertBefore(sk, el.firstChild);
  }
  function renderMeCard(el) {
    var p = me(), s = st();
    // The demo plays as MSploit for everyone, so only a real sign-in can mark the owner's browser.
    if (store.mode === 'live' && window.CGSkipOwner) window.CGSkipOwner(store.user && store.user.id, p && p.blId);
    if (!p) {
      if (adminCard()) {
        var todo = hostTodo().total;
        el.innerHTML = '<h2 class="admin-head">' + (store.user ? avatarHtml({ id: 'd' + store.user.id, name: store.user.name, avatar: store.user.avatar }, 'admin-ava') : '') + '<span>' + esc(store.user ? store.user.name : 'Host') + '</span> <span class="admin-badge">Admin</span></h2><p class="lede">You\'re running this game, not playing in it. ' + (E.isAcc(s) ? 'The game setup is in Host tools.' : 'Runs to approve and the game setup are in Host tools.') + '</p>' +
          '<div class="row"><button type="button" class="btn host-btn' + (todo ? ' todo' : '') + '" id="meTools" title="Host tools (H)" aria-keyshortcuts="H"' + (todo ? ' aria-label="Host tools, ' + todo + ' waiting on you"' : '') + '>' + SKULL + '<span>Host tools</span>' + (todo ? '<span class="nav-badge" aria-hidden="true">' + todo + '</span>' : '') + '</button><button type="button" class="btn ghost" id="meHost">User log</button><button type="button" class="btn ghost" id="meStats">Stats</button></div>';
        return;
      }
      if (store.mode === 'live' && store.user && !store.canPlay) {
        el.innerHTML = '<h2>You\'re on the list</h2><p class="lede">Thanks, ' + esc(store.user.name) + '. You can watch the game now. The host will let you in to play.</p>' +
          '<div class="row"><button type="button" class="btn ghost" id="checkAgain">Check again</button><button type="button" class="btn link" id="logoutBtn">Sign out</button></div>';
        return;
      }
      if (!E.signupsOpen(s)) {
        el.innerHTML = '<h2>' + fw().join + '</h2><p class="lede">' + (E.isHidden(s) ? 'You can join once the board is revealed.' : 'You can join as soon as the game starts. Watch your clan Discord for the start.') + '</p>';
      } else if (store.mode === 'live' && !store.user) {
        el.innerHTML = '<h2>' + fw().join + '</h2><p class="lede">Sign in with Discord so the game knows which token is yours.</p><a class="btn" href="' + esc(store.loginUrl()) + '">Sign in with Discord</a>';
      } else if (accLogin() && s.status === 'finished') {
        el.innerHTML = '<h2>This game is over</h2><p class="lede">You can join the next one when its sign-ups open.</p>' +
          (store.mode === 'live' && store.user ? '<p class="why">Signed in to Discord as ' + esc(store.user.name) + '. <button type="button" class="btn link" id="logoutBtn">Sign out</button></p>' : '');
      } else if (accLogin()) {
        el.innerHTML = '<h2>' + fw().join + '</h2><p class="lede">' + (store.mode === 'live' && store.accLink ? 'You\'re signed in with AccSaber as <b>' + esc(store.accLink) + '</b>.' : 'Sign in with AccSaber so the game can find your missions. Your name and picture come from there. The game stays signed in to check your missions, and it can\'t change anything on your account.') +
          (store.accClan && !(accErr && accErr.code === 'acc-clan') ? ' This game is for the <b>' + esc(store.accClan) + '</b>.' : '') + '</p>' + accJoinHtml() +
          (store.mode === 'live' && store.user ? '<p class="why">Signed in to Discord as ' + esc(store.user.name) + '. <button type="button" class="btn link" id="logoutBtn">Sign out</button></p>' : '');
      } else {
        el.innerHTML = store.mode === 'live' && store.asked ? '<h2>Waiting for the host</h2><p class="lede">You asked to join without linking Discord on BeatLeader. Once the host checks it\'s you, your token goes on the board.</p><button type="button" class="btn ghost" id="joinBtn">Join with BeatLeader instead</button>' +
          (store.user ? '<p class="why">Signed in as ' + esc(store.user.name) + '. <button type="button" class="btn link" id="logoutBtn">Sign out</button></p>' : '') :
          '<h2>' + fw().join + '</h2><p class="lede">Link your BeatLeader profile. ' + (E.isAcc(s) ? 'The game uses it to find your AccSaber missions.' : 'The game checks it to see when you have played your map.') + '</p><button type="button" class="btn" id="joinBtn">Join the game</button>' +
          (store.mode === 'live' && store.user ? '<p class="why">Signed in as ' + esc(store.user.name) + '. <button type="button" class="btn link" id="logoutBtn">Sign out</button></p>' : '');
      }
      return;
    }
    var col = R.playerColor(s, p.id), route = p.route ? s.board.routeInfo[p.route].name : 'No route yet';
    var r = E.routeOf(s, p), stats = [];
    if (p.route && !p.finished) stats.push('<span class="stat">' + (p.pos < 0 ? 'At the start' : 'Space ' + (p.pos + 1) + ' of ' + r.length) + '</span>');
    if (p.route && !p.finished) stats.push('<span class="stat">' + E.remaining(s, p) + ' to go</span>');
    if (p.shield) stats.push('<span class="stat good">Protected from the next setback</span>');
    if (p.extraRoll) stats.push('<span class="stat good">Bonus roll ready</span>');
    if (p.skip > 0) stats.push('<span class="stat bad">Loses ' + (p.skip > 1 ? 'the next ' + p.skip + ' turns' : 'the next turn') + '</span>');
    if (p.finished) stats.push('<span class="stat good">' + fw().Did + ' on day ' + p.finished.day + ', ' + ordinal(p.finished.place) + ' place</span>');
    // Before any token leaves the start, ahead and behind only say which route is shorter, so they wait for the first move.
    var anyMoved = s.order.some(function (pid) { var q = s.players[pid]; return q.route && (q.pos >= 0 || q.finished); });
    var rv = anyMoved ? X.rivals(s, p.id) : null;
    if (rv && rv.ahead) stats.push('<span class="stat rival">\uD83D\uDD25 <b>' + esc(s.players[rv.ahead.pid].name) + '</b> is ' + rv.ahead.n + ' ahead</span>');
    if (rv && rv.tied.length) stats.push('<span class="stat rival">\uD83E\uDD1D Neck and neck with <b>' + esc(s.players[rv.tied[0]].name) + '</b>' + (rv.tied.length > 1 ? ' +' + (rv.tied.length - 1) : '') + '</span>');
    if (rv && rv.behind) stats.push('<span class="stat rival">\uD83D\uDC40 <b>' + esc(s.players[rv.behind.pid].name) + '</b> is ' + rv.behind.n + ' behind</span>');
    var bl = X.badgesFor(s)[p.id] || [], pf = profile(p);
    el.innerHTML = '<div class="me-row">' + avatarHtml(p, 'me-ava') + '<div><div class="me-name">' + esc(p.name) + '</div><div class="me-sub">' + esc(route) +
      (pf ? ' &middot; <a href="' + pf.url + '" target="_blank" rel="noopener">' + pf.site + '</a>' : '') + '</div></div></div>' +
      (stats.length ? '<div class="me-stats">' + stats.join('') + '</div>' : '') +
      (store.mode === 'live' && accLogin() && s.status === 'signup' && p.accId ? accErrHtml() + '<button type="button" class="btn link" id="accSwitch"' + (accBusy ? ' disabled' : '') + '>' + esc(accBusy || 'Not you? Use a different AccSaber account') + '</button>' : '') +
      '<div class="me-badges">' + bl.map(function (b) { return '<button type="button" class="badge" data-badges="' + esc(p.id) + '" title="' + esc(b.desc) + '"><i aria-hidden="true">' + b.icon + '</i>' + esc(b.name) + '</button>'; }).join('') + '</div>';
    el.style.setProperty('--c', col);
    badgeNotice(p, bl);
    // Roll reminders live behind the bell in the header.
    var rb = $('remBtn'), wantRem = store.mode === 'live' && store.canPlay && !p.finished && s.status !== 'finished' && pushOffer(s);
    if (rb.hidden === wantRem) { rb.hidden = !wantRem; if (!wantRem) closeRem(); }
    fillPush();
  }

  // ---- turn panel --------------------------------------------------------------
  function renderTurn() {
    var p = me(), el = $('turnPanel'), s = st(), t = theme();
    if (s.status === 'finished') {
      var mine = p && (s.final || []).filter(function (r) { return r.pid === p.id; })[0];
      el.innerHTML = '<h2>Game over</h2><p class="lede">' + (mine ? (mine.escaped ? 'You ' + fw().did + ' on day ' + mine.day + ' and finished ' + ordinal(mine.place) + '.' : 'You finished ' + ordinal(mine.place) + ', ' + spacesLeft(mine.left) + ' from the ' + esc(t.goal) + '.') : 'The final standings are in.') + '</p>' +
        '<button type="button" class="btn" id="finaleBtn">See the final standings</button>';
      return;
    }
    var pre = s.status === 'signup' ? countdownHtml(s.startsAt) : '', nl = needsLink(p);
    if (nl) {
      el.innerHTML = '<h2>Keep your spot</h2>' + pre + (nl === 'acc' ? '<p class="lede">You\'re on the list, but this game uses your AccSaber login. Sign in once before the start or your spot goes.</p>' + accJoinHtml()
        : '<p class="lede">You\'re on the list, but this is a map game. ' + (store.asked ? 'You asked the host to keep you in without Discord linked on BeatLeader. They need to approve it before the start, or your spot goes.</p><button type="button" class="btn ghost" id="linkBtn">Link BeatLeader instead</button>' : 'Link your BeatLeader profile before the start or your spot goes.</p><button type="button" class="btn" id="linkBtn">Link BeatLeader</button>'));
      return;
    }
    if (pre && p && p.route) {
      el.innerHTML = '<h2>You\'re signed up</h2>' + pre + '<p class="why">You\'re on the ' + esc(s.board.routeInfo[p.route].name.toLowerCase()) + '. Your first roll unlocks when the countdown ends. ' + (E.isAcc(s) ? 'Come back then, finish an AccSaber daily mission and roll the d4.' : 'Come back then and roll the d4.') + '</p>';
      return;
    }
    if (pre && !p && E.isHidden(s)) { el.innerHTML = '<h2>Hidden from players</h2>' + pre + '<p class="empty">Sign-ups open when the board is revealed. You set that in Host tools.</p>'; return; }
    if (pre && !p && !E.signupsOpen(s)) { el.innerHTML = '<h2>Sign-ups are closed</h2>' + pre + '<p class="empty">Joining opens when the game starts. Come back then to get a token and pick your route.</p>'; return; }
    if (pre && !p) { el.innerHTML = '<h2>Sign-ups are open</h2>' + pre + '<p class="empty">' + (store.mode === 'live' && !store.canPlay ? 'Once the host lets you in, you can join and pick your route before the start.' : (E.isAcc(s) ? 'Join now and pick your route. Day 1 starts when the countdown ends: finish an AccSaber daily mission to roll.' : 'Join now and pick your route. Everyone rolls for the first time when the countdown ends.')) + '</p>'; return; }
    if (!p) { el.innerHTML = '<h2>Your turn</h2><p class="empty">' + (store.mode === 'live' && !store.canPlay ? 'Once the host lets you in, you can join and get a token on the board.' : 'Join the game to get a token on the board.') + '</p>'; return; }
    if (!p.route) {
      el.innerHTML = '<h2>Pick your route</h2>' + pre + '<p class="why">You can\'t change it later.</p><div class="routes">' +
        ['longer', 'riskier'].map(function (r) {
          var info = s.board.routeInfo[r];
          return '<button type="button" class="route-card' + (r === 'riskier' ? ' risk' : '') + '" data-route="' + r + '"><b>' + esc(info.name) + '</b><span>' + esc(routeBlurb(r)) + '</span><span class="rc-stats">' + esc(routeCounts(s.board, r)) + '</span></button>';
        }).join('') + '</div>';
      return;
    }
    var html = '<h2>' + (p.finished ? esc(theme().words.escaped) : 'Your turn') + '</h2>';
    p.tasks.forEach(function (task) { html += taskHtml(p, task); });
    var can = E.canRoll(s, p.id), wkWait = false;
    if (!p.finished) {
      html += '<div class="roll-box"><div id="dieSlot"></div><div class="roll-copy">';
      var bonusNow = p.extraRoll && (p.rolledDay === s.day || (E.isAcc(s) && !E.accDaily(s, p)));   // the next roll is a bonus roll
      var wkRoll = E.isAcc(s) && can.ok && !p.extraRoll && !(p.rolledDay !== s.day && E.accDaily(s, p));
      var wkRolled = wkRoll && p.rolledDay === s.day;   // already rolled today: only the saved bonus is left
      wkWait = wkRoll && !wkRolled;   // no daily yet, bonus saved: the die waits on the daily
      // No daily yet but a weekly bonus saved: the daily comes first (it keeps the bonus), the bonus and lifelines
      // sit in the strip below as the ways to roll without one.
      if (wkRoll && !wkRolled) html += '<b>' + esc(rollTitle({ code: 'mission' })) + '</b><p>' + esc(rollWhy({ code: 'mission' }, p)) + '</p><div class="acc-row acc-stack"><button type="button" class="btn" id="accCheck">Check my missions</button>' +
        '<a class="btn ghost acc-open" href="https://accsaber.com/" target="_blank" rel="noopener">' + ACC_MARK + 'Open AccSaber</a></div>' + accReadHtml() + lifelineHtml(s, p, true) + bonusHtml(p);
      // AccSaber: the day's roll from a daily mission is gone at the reset, so a countdown pill says when (a saved
      // weekly bonus or a Roll again card doesn't expire that way, so they get none).
      else if (can.ok) html += '<b>' + (wkRoll ? 'Weekly bonus roll' : bonusNow ? 'Bonus roll' : 'Ready to roll') + '</b>' +
        (E.isAcc(s) && !wkRoll && !bonusNow ? '<span class="exp-chip" title="An unused roll doesn\'t carry over to the next day">Expires in <span data-countdown="' + E.nextCutoff(s.settings) + '">' + fmtLeft(E.nextCutoff(s.settings) - Date.now()) + '</span></span>' : '') + '<p>' +
        (wkRolled && gateStuck(s, p) ? 'You rolled today, and the gate is closed until tomorrow. A bonus roll can\'t get you out today, so save it for another day.' + refundLine(s, p) : wkRolled ? 'You rolled today. Your weekly bonus roll is saved until you use it, so roll it now or keep it for another day.' + refundLine(s, p) : 'Roll the d4 and move that many spaces.') +
        (E.isAcc(s) && p.accBonus > (wkRoll ? 1 : 0) ? ' You also have ' + (p.accBonus - (wkRoll ? 1 : 0) > 1 ? (p.accBonus - (wkRoll ? 1 : 0)) + ' weekly bonus rolls' : 'a weekly bonus roll') + ' saved.' : '') + '</p><button type="button" class="btn" id="rollBtn">' + (wkRoll ? 'Roll the weekly bonus' : 'Roll the d4') + '</button>' + (wkRolled ? lifelineCheckHtml(s, p) : '');
      else if (can.code === 'paused' && p.paused === 'bl') html += '<b>' + esc(rollTitle(can)) + '</b><p>' + esc(rollWhy(can, p)) + '</p><div class="acc-row"><button type="button" class="btn" id="blCheck">Check again</button>' +
        '<a class="btn ghost" href="https://beatleader.com/u/' + encodeURIComponent(p.blId || '') + '" target="_blank" rel="noopener">Open BeatLeader</a></div>';
      else if (can.code === 'mission' || can.code === 'paused') html += '<b>' + esc(rollTitle(can)) + '</b><p>' + esc(rollWhy(can, p)) + '</p><div class="acc-row acc-stack"><button type="button" class="btn" id="accCheck">' + (can.code === 'paused' ? 'Check again' : 'Check my missions') + '</button>' +
        '<a class="btn ghost acc-open" href="https://accsaber.com/" target="_blank" rel="noopener">' + ACC_MARK + 'Open AccSaber</a></div>' + accReadHtml() +
        (can.code === 'mission' ? lifelineHtml(s, p, false) : '');
      // AccSaber, rolled for today: the lifelines stay in view, and Check my missions looks for a weekly bonus or a
      // daily that gives today's lifeline back without waiting for the next 15-minute read.
      else if (can.code === 'rolled' && E.isAcc(s)) html += '<b>' + esc(rollTitle(can)) + '</b><p>' + esc(rollWhy(can, p)) + '</p><div class="acc-row acc-stack"><button type="button" class="btn ghost" id="accCheck">Check my missions</button>' +
        '<a class="btn ghost acc-open" href="https://accsaber.com/" target="_blank" rel="noopener">' + ACC_MARK + 'Open AccSaber</a></div>' + accReadHtml() + lifelineHtml(s, p, false, true);
      // AccSaber, a lost-turn day: no roll, but the saved bonus waits, missions still count and both dailies can still
      // earn a lifeline, so the hearts, the bonus and Check my missions stay (view only).
      else if (can.code === 'skip' && E.isAcc(s)) html += '<b>' + esc(rollTitle(can)) + '</b><p>' + esc(rollWhy(can, p)) + (p.accBonus ? ' Your weekly bonus roll stays saved. It can\'t be used on a lost turn.' : '') + (E.lifeLeft(p) < E.LIFELINES && !(p.acc && p.acc.lifeDay === s.day) ? ' Both dailies today still earn a lifeline back.' : '') + '</p><div class="acc-row acc-stack"><button type="button" class="btn ghost" id="accCheck">Check my missions</button><a class="btn ghost acc-open" href="https://accsaber.com/" target="_blank" rel="noopener">' + ACC_MARK + 'Open AccSaber</a></div>' + accReadHtml() + lifelineHtml(s, p, false, true) + bonusHtml(p, true);
      else html += '<b>' + esc(rollTitle(can)) + '</b><p>' + esc(rollWhy(can, p)) + '</p><button type="button" class="btn" id="rollBtn" disabled>Roll the d4</button>';
      html += '</div></div>';
    } else {
      html += '<p>You reached the ' + esc(t.goal) + ' on day ' + p.finished.day + ' and finished ' + ordinal(p.finished.place) + '.</p>';
    }
    if (!p.finished) html += nearExit(s, p);
    if (!can.ok && !p.tasks.length) html += chatNudge(p);
    el.innerHTML = html;
    var slot = $('dieSlot');
    if (slot) { if (!die || !document.body.contains(die.el)) die = new window.CGDice.Die(slot); else slot.replaceWith(die.el); die.el.classList.toggle('disabled', !can.ok || wkWait); }
    p.tasks.forEach(function (task) { fillTask(task); });
  }
  // After your day's big moment (a clear, a setback, getting out), a link to talk about it in the
  // game's Discord channel. Only once nothing is left to do today, so the roll button stays alone.
  var CHAT_LINES = {
    escaped: ['You made it!', 'Celebrate in the {c} chat'],
    cleared: ['Nice run!', 'Brag about it in the {c} chat'],
    weekly: ['Weekly mission done!', 'Brag about it in the {c} chat'],
    start: ['Back to the start?', 'Get some sympathy in the {c} chat'],
    bad: ['Rough day?', 'Tell the {c} about it in Discord']
  };
  // With no channel to post in (GenX's is read-only, or the demo), the same headline shows as a plain status line
  // with the thread's icon for that moment.
  var STATUS_LINES = { escaped: 'Nice finish', cleared: 'Map cleared', weekly: 'Bonus roll earned', start: 'Tough break, plenty of game left', bad: 'Tomorrow is a new roll' };
  function chatNudge(p) {
    // post: false: players can't write in the game's channel (GenX), so there's nowhere to brag.
    var chat = store.mode === 'live' && store.chat && store.chat.url && store.chat.post !== false && store.chat.url, s = st();
    var ev = s.events.filter(function (e) { return e.pid === p.id && e.day === s.day && (e.t === 'escaped' || e.t === 'cleared' || e.t === 'weekly' || e.t === 'start' || e.t === 'lost-turn' || e.t === 'skip' || (e.t === 'move' && e.n < 0)); }).pop();
    if (!ev) return '';
    var key = CHAT_LINES[ev.t] ? ev.t : 'bad', line = CHAT_LINES[key];
    var status = STATUS_LINES[key], head = line[0];
    if (key === 'bad' && p.skip > 0) status = 'Next roll on day ' + nextRollDay(s, p);   // tomorrow is a lost turn too
    // The weekly line only shows when you can't roll, so the bonus is usually spent by then: say so. Still saved
    // means a lost-turn day (or a pause) is holding it. A bonus the host added says so instead of "Weekly mission done!".
    if (key === 'weekly') {
      var wUsed = s.events.some(function (e) { return e.t === 'roll' && e.weekly && e.pid === p.id && e.day === s.day && e.id > ev.id; }), wSaved = (p.accBonus || 0) > 0;
      if (ev.host) { head = 'Bonus roll added'; status = wUsed ? 'From the host, and used' : wSaved ? 'From the host, saved' : 'From the host'; }
      else status = wUsed ? 'Bonus roll earned and used' : wSaved ? 'Bonus roll saved' : 'Bonus roll earned';
    }
    if (!chat) return '<div class="turn-dc tdc-status">' + feedIcon(ev, evText(ev) || {}) + '<div><b>' + esc(head) + '</b><span>' + esc(status) + '</span></div></div>';
    var c = store.chat.name || 'game';
    return '<a class="turn-dc" href="' + esc(chat) + '" target="_blank" rel="noopener"><i class="tdc-ic">' + DISCORD_LOGO + '</i><div><b>' + esc(head) + '</b><span>' + esc(line[1].replace('{c}', c)) + '</span></div>' +
      '<svg class="tdc-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a>';
  }
  var DISCORD_LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.3 5.3A17 17 0 0 0 15 4l-.5 1a15 15 0 0 0-5 0L9 4a17 17 0 0 0-4.3 1.3C2 9.3 1.3 13.2 1.6 17a17 17 0 0 0 5.2 2.6l1.1-1.8-1.8-.9.4-.3a12 12 0 0 0 11 0l.4.3-1.8.9 1.1 1.8a17 17 0 0 0 5.2-2.6c.4-4.4-.7-8.3-3.1-11.7zM8.5 14.7c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1zm7 0c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1z"/></svg>';
  // How the Discord feed is doing: the last post, any problem since, and what's waiting, so a
  // quiet channel can be told apart from a broken one.
  var FEED_KINDS = { moments: 'game moments', recap: 'the nightly recap', escape: null, start: 'the game start', end: 'the final results', day: 'the day-before countdown', hour: 'the one-hour countdown', lastcall: 'the last call', signups: 'sign-ups opening', race: 'a race for the exit', test: 'a test post' };
  function feedKind(k) { return k === 'escape' ? fw().a : FEED_KINDS[k] || 'a post'; }   // finish words follow the theme
  function feedStatus(h) {
    if (!h) return '';
    var when = function (t) { return new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); }, now = Date.now(), out = [];
    var bad = h.err && (!h.ok || h.err.at > h.ok.at);
    if (bad) out.push('<p class="feed-warn">\u26A0\uFE0F Discord didn\'t take ' + esc(feedKind(h.err.kind)) + ' on ' + esc(when(h.err.at)) + (h.err.status ? ' (error ' + h.err.status + ')' : ' (no answer)') + '.' +
      (h.waitUntil > now ? ' Posts pause until ' + esc(when(h.waitUntil)) + ', then pick up where they left off.' : h.err.status >= 400 && h.err.status < 500 && h.err.status !== 429 ? ' That post was skipped; the next one will try again.' : '') + '</p>');
    var line = h.ok ? 'Last post: ' + esc(feedKind(h.ok.kind)) + ', ' + esc(when(h.ok.at)) + '.' : 'Nothing has posted yet.';
    if (h.queued) line += ' ' + h.queued + ' moment' + (h.queued === 1 ? '' : 's') + ' waiting' + (h.nextAt > now ? ', next post after ' + esc(when(h.nextAt)) : ', posting on the next check') + '.';
    else if (h.ok && !bad && now - h.ok.at > 2 * 3600000) line += ' Quiet since then: ' + (E.isAcc(st()) ? '' : 'no clear at ' + Math.round((h.bigAcc || .95) * 100) + '% or better, ') + 'no big setback, lead change or ' + fw().verb + '.';
    if (h.outbox) line += ' ' + h.outbox + ' post' + (h.outbox === 1 ? '' : 's') + ' waiting to resend.';
    line += ' Today: ' + (h.today || 0) + ' of ' + (h.cap || 8) + ' moment posts.';
    out.push('<p class="feed-stat">' + line + '</p>');
    return out.join('');
  }
  // The built-in board's route blurbs follow the theme. A designer board keeps its own words.
  function routeBlurb(r) {
    var s = st(), t = theme(), info = s.board.routeInfo[r] || {}, builtIn = C.boards['chester-escape']().routeInfo[r] || {};
    var out = t.routes && t.routes[r] && (!info.blurb || info.blurb === builtIn.blurb) ? t.routes[r].replace('{n}', (s.board.routes[r] || []).length) : info.blurb || '';
    // AccSaber games have no maps: "Plowed paths, more maps." reads "Plowed paths."
    return E.isAcc(s) ? out.replace(/,? (and )?more maps\b/i, '') : out;
  }
  // One space from the exit with the gate closed for today: no roll can move them until tomorrow.
  function gateStuck(s, p) {
    return p.pos >= 0 && E.exitIndex(s, p) - p.pos === 1 && s.settings.oneFinishPerDay !== false && s.finishOrder.length < 3 &&
      s.finishOrder.some(function (pid) { var q = s.players[pid]; return q && q.finished && q.finished.day === s.day; });
  }
  // Within one roll of the exit: a big "N to go", the roll that gets you out (or "Gate closed today" when someone got out
  // today), and under it whether the gate is open today.
  function nearExit(s, p) {
    var last = E.exitIndex(s, p), left = last - p.pos, sides = s.settings.dieSides || 4, exact = s.settings.exactFinish;
    if (p.pos < 0 || left < 1 || left > sides) return '';
    var head, sub = '', bot = '';
    if (exact) { head = 'Roll exactly a <em>' + left + '</em>'; sub = left < sides ? 'Anything higher and you stay put.' : 'A lower roll moves you closer.'; }
    else if (left === 1) head = 'Any roll gets you out';
    else { head = 'Roll a <em>' + left + '</em>' + (left < sides ? ' or more' : ''); sub = 'A lower roll moves you closer.'; }
    if (s.settings.oneFinishPerDay !== false && s.finishOrder.length < 3) {
      var today = s.finishOrder.filter(function (pid) { var q = s.players[pid]; return q && q.finished && q.finished.day === s.day; })[0];
      var close = Object.keys(s.players).filter(function (pid) { var q = s.players[pid]; if (pid === p.id || !q.route || q.finished || q.pos < 0) return false; var l = E.exitIndex(s, q) - q.pos; return l >= 1 && l <= sides; }).map(function (pid) { return s.players[pid].name; });
      var nm = function (n) { return '<span class="ne-name">' + esc(n) + '</span>'; };
      // Already one space short: today's roll can't move them, whatever it is. Further back: reaching the exit stops
      // them one short, and with Exact roll on they still need exactly a 1 from there.
      if (today) {
        // The headline never names a roll that would get them out today: there isn't one.
        head = 'Gate closed today';
        if (left === 1) { sub = (exact ? 'Roll exactly a 1' : 'Any roll gets you out') + ' tomorrow.'; bot = nm(s.players[today].name) + ' got out today, so the gate is closed until tomorrow. Today\'s roll keeps you where you are.'; }
        else { sub = 'Rolling only moves you closer. You can get out from tomorrow.'; bot = nm(s.players[today].name) + ' got out today.'; }
      } else {
        var more = close.length - 2;
        bot = '<b>One ' + esc(fw().a.replace(/^an? /, '')) + ' a day</b> until the podium is full.' + (close.length ? ' ' + (close.length === 1 ? nm(close[0]) + ' is' : nm(close[0]) + (more > 0 ? ', ' + nm(close[1]) + ' and ' + more + ' more' : ' and ' + nm(close[1])) + ' are') + ' close too, so roll early.' : '');
      }
    }
    return '<div class="near-exit"><div class="ne-top"><div class="ne-num"><strong>' + left + '</strong><small>to go</small></div><div class="ne-copy"><b>' + head + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div></div>' +
      (bot ? '<p class="ne-gate">' + bot + '</p>' : '') + '</div>';
  }
  function rollTitle(c) { return { task: 'Play your map', rolled: 'Rolled for today', skip: 'Turn lost', 'not-running': 'Waiting', finished: fw().Did, mission: 'Do a daily mission', paused: 'Paused' }[c.code] || 'Not yet'; }
  // A lost turn waiting after today's roll pushes the next roll past tomorrow.
  function nextRollDay(s, p) { return s.day + (p.skip || 0) + 1; }
  function lostAhead(s, p) {
    if (!p.skip) return '';
    return (p.skip > 1 ? 'You lose your next ' + p.skip + ' turns' : 'You lose your next turn') + ', so your next roll is on day ' + nextRollDay(s, p) + '.';
  }
  // Rolled with a lifeline today and no daily since: a daily before the reset brings it back.
  function refundLine(s, p) { return E.isAcc(s) && p.acc && p.acc.lifeUsed === s.day && p.acc.lifeRefund !== s.day ? ' Finish a daily mission before ' + (store.mode === 'demo' ? 'the day ends' : cutoffLabel(s)) + ' and you get today\'s lifeline back.' : ''; }
  function rollWhy(c, p) {
    var s = st();
    if (c.code === 'task') {
      var why = 'Your next roll unlocks once BeatLeader shows a pass on ' + (p.tasks.length > 1 ? 'each of these maps' : 'this map') + '. Any difficulty, any modifiers.';
      if (p.skippedDay === s.day) why += ' You\'re sitting out today, so play it now and roll on day ' + nextRollDay(s, p) + '.';
      else if (p.rolledDay === s.day && p.skip) why += ' ' + lostAhead(s, p);
      return why;
    }
    if (c.code === 'rolled') {
      if (p.skip) return lostAhead(s, p) + refundLine(s, p) + (store.mode === 'demo' ? ' In the demo, use Start the next day.' : '');
      var here = E.spaceAt(s, p);
      if (here && here.type === 'blank' && p.rolledDay === s.day) return C.spaceEffectText(here, E.isAcc(s)) + refundLine(s, p) + (store.mode === 'demo' ? ' In the demo, use Start the next day.' : '');
      // Rolled with a lifeline and no daily yet: a daily before the reset brings the lifeline back.
      if (E.isAcc(s) && p.acc && p.acc.lifeUsed === s.day && p.acc.lifeRefund !== s.day) return 'You used a lifeline today. Finish a daily mission before ' + (store.mode === 'demo' ? 'the day ends' : cutoffLabel(s)) + ' and you get it back.' + (store.mode === 'demo' ? ' In the demo, use Start the next day.' : '');
      if (E.isAcc(s)) return store.mode === 'demo' ? 'Come back tomorrow. In the demo, use Start the next day.' : 'AccSaber\'s daily missions reset at ' + cutoffLabel(s) + '. Finish one after that to unlock your next roll.';
      return store.mode === 'demo' ? 'Come back tomorrow. In the demo, use Start the next day.' : 'Your next roll opens when the day turns over.';
    }
    if (c.code === 'mission') return 'Finish one AccSaber daily mission to unlock today\'s roll. Resets at ' + cutoffLabel(s) + '.';
    if (c.code === 'skip') return p.skip ? 'You sit this one out. ' + p.skip + ' more after today.' : 'You sit this one out. You can roll again tomorrow.';
    return c.reason;
  }
  // Opens Playlist Studio with the task's map(s) already looked up (a single map opens its preview).
  // The button wears Studio's own logo and colors, since it leads out to that app.
  // The whole board as a Playlist Studio share link (#p= is Studio's own share format: title, author
  // and [hash, difficulty, mode] per song; an empty difficulty lets each player pick one there).
  var STUDIO_HOME = 'https://spanky3651.github.io/Playlist-Studio/?utm_source=chester&utm_campaign=get-the-maps';
  var STUDIO_SYNC = 'https://spanky3651.github.io/Playlist-Studio/?utm_source=chester&utm_campaign=get-the-maps-sync#studio-sync';
  function studioPlaylistLink(title, rows) {
    var json = JSON.stringify({ v: 1, t: String(title || '').slice(0, 120), a: 'MSploit', s: rows });
    var b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return STUDIO_HOME + '#p=' + b64;
  }
  var STUDIO_LOGO = '<span class="studio-logo" aria-hidden="true"><svg viewBox="0 0 64 64"><rect width="64" height="64" fill="#08090c"/><path class="hr" d="M8.06 30.33A24 24 0 0 1 51.9 18.58" stroke="#ff2740" stroke-width="7" stroke-linecap="round" fill="none"/><path class="hb" d="M55.94 33.67A24 24 0 0 1 12.1 45.42" stroke="#2f7bff" stroke-width="7" stroke-linecap="round" fill="none"/><g class="ptri"><circle cx="32" cy="32" r="13.8" fill="#fff"/><path d="M28.12 24.24L40.05 32 28.12 39.76Z" fill="#08090c" stroke="#08090c" stroke-width="1.87" stroke-linejoin="round"/></g></svg></span>';
  function studioLink(keys) {
    return 'https://spanky3651.github.io/Playlist-Studio/?bsr=' + keys.map(encodeURIComponent).join(',') + '&utm_source=chester&utm_campaign=bsr-link';
  }
  function taskHtml(p, task) {
    var s = st(), why = '';
    if (task.bonus) why = 'Bonus map';
    else if (task.card) { var cd = E.cardById(s, task.card); why = (cd ? cd.title : 'Card') + ' card'; }
    else if (task.space) { var sp = s.board.spaces[task.space]; why = sp && sp.kind ? theme().kinds[sp.kind].title : 'Your space'; }
    var claimed = p.claims.some(function (c) { return c.task === task.id; });
    var keys = task.bsr.map(function (k) { return '<button type="button" class="key" data-copy="!bsr ' + esc(k) + '" title="Copy !bsr ' + esc(k) + '">!bsr ' + esc(k) + '</button>'; }).join(task.bsr.length > 1 ? '<span class="why">or</span>' : '');
    var html = '<article class="task" data-task="' + esc(task.id) + '">' +
      '<div class="task-head"><span class="task-cover ph" data-cover>' + esc(task.bsr[0]) + '</span><div>' +
      '<div class="task-why">' + esc(why) + '</div><div class="task-song" data-song>Map ' + esc(task.bsr.join(' or ')) + '</div><div class="task-meta" data-meta>Loading map details</div>' +
      '<div class="task-keys">' + keys + '</div></div></div>';
    if (claimed) {
      html += '<p class="task-note">Sent to the host. Your roll unlocks when they approve it.</p>';
    } else {
      html += '<div class="task-actions"><button type="button" class="btn small" data-verify>Check BeatLeader</button>' +
        '<a class="btn small ghost" target="_blank" rel="noopener" href="https://beatsaver.com/maps/' + esc(task.bsr[0]) + '">BeatSaver</a>' +
        '<a class="btn small ghost studio-btn" target="_blank" rel="noopener" href="' + esc(studioLink(task.bsr)) + '" title="Open this map in Playlist Studio">' + STUDIO_LOGO + '<span>Playlist <b>Studio</b></span></a>' +
        '<button type="button" class="btn small link" data-claim>I played it but it didn\'t show up</button>' +
        (store.mode === 'demo' ? '<button type="button" class="btn small link" data-pass>Pretend I passed it</button>' : '') + '</div>' +
        '<div class="task-claim" data-claimform hidden><input type="url" placeholder="Replay link (optional)" aria-label="Replay link"><button type="button" class="btn small ghost" data-claimsend>Send to the host</button></div>';
    }
    return html + '</article>';
  }
  function fillTask(task) {
    var art = document.querySelector('.task[data-task="' + task.id + '"]'); if (!art) return;
    S.map(task.bsr[0]).then(function (m) {
      var cov = art.querySelector('[data-cover]');
      if (cov) cov.outerHTML = '<img class="task-cover" src="' + esc(m.cover) + '" alt="">';
      art.querySelector('[data-song]').textContent = m.name + (m.sub ? ' ' + m.sub : '');
      art.querySelector('[data-meta]').textContent = [m.author, m.mapper ? 'mapped by ' + m.mapper : ''].filter(Boolean).join(', ');
    }, function () { var mm = art.querySelector('[data-meta]'); if (mm) mm.textContent = "Couldn't load map details. The key still works in game."; });
  }

  // ---- feed --------------------------------------------------------------------
  // Thread icons: drawn line icons tinted by how the moment went (green good, the theme's setback color, gold for your move, grey for info).
  // Theme moments use the icon for what happened (pushed back, sat out); the theme's own name stays in the text.
  var FG = {
    clip: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="m8.5 13 2.5 2.5 4.5-5"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
    pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>',
    sign: '<path d="M12 21V3"/><path d="M12 6h6.5l2 2-2 2H12"/><path d="M12 12H5.5l-2 2 2 2H12"/>',
    join: '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M19 8v6M16 11h6"/>',
    note: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="m7.5 9.5 4.5 4.5 4.5-4.5"/>',
    card: '<rect x="6" y="3.5" width="12" height="17" rx="2"/><path d="m12 8.5 1.3 2.6 2.7.4-2 1.9.5 2.8-2.5-1.3-2.5 1.3.5-2.8-2-1.9 2.7-.4z"/>',
    back: '<path d="M19 12H6"/><path d="m11 6-6 6 6 6"/>',
    ahead: '<path d="M5 12h13"/><path d="m13 6 6 6-6 6"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
    wait: '<path d="M7 3.5h10M7 20.5h10"/><path d="M8 3.5c0 4 4 5.5 4 8.5s-4 4.5-4 8.5M16 3.5c0 4-4 5.5-4 8.5s4 4.5 4 8.5"/>',
    music: '<path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    home: '<path class="nf" d="M4 12a8 8 0 1 0 2.4-5.7"/><path class="nf" d="M4 3.5V8h4.5"/>',
    swirl: '<path class="nf" d="M12 12a1.5 1.5 0 1 1 1.5 1.5A3 3 0 0 1 10.5 10.5 4.5 4.5 0 0 1 15 6a6 6 0 0 1 6 6"/><path class="nf" d="M21 12a9 9 0 0 1-15.5 6.2"/><path class="nf" d="M3 12a9 9 0 0 1 3-6.7"/>',
    send: '<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/>',
    no: '<circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6M15 9l-6 6"/>',
    shield: '<path d="M12 21s7-3.2 7-9V5.5L12 3 5 5.5V12c0 5.8 7 9 7 9z"/>',
    safe: '<path d="M12 21s7-3.2 7-9V5.5L12 3 5 5.5V12c0 5.8 7 9 7 9z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle class="pip" cx="12" cy="12" r="1.2"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    host: '<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17v3h3l5.2-5.2a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.5-.5-.5-2.5z"/>',
    shuffle: '<path class="nf" d="M3 7h4c4.5 0 5.5 10 10 10h4"/><path class="nf" d="M3 17h4c1.8 0 3-1.6 4-3.5M13 10.5c1-1.9 2.2-3.5 4-3.5h4"/><path class="nf" d="m18 4 3 3-3 3M18 14l3 3-3 3"/>',
    bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
    ring: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="m6 6 3.5 3.5M18 6l-3.5 3.5M6 18l3.5-3.5M18 18l-3.5-3.5"/>',
    pause: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>',
    play: '<circle cx="12" cy="12" r="8.5"/><path d="m10 8.5 5 3.5-5 3.5z"/>',
    map: '<path d="m3.5 6 5.5-2.5 6 2.5 5.5-2.5v14.5L15 20.5l-6-2.5-5.5 2.5z"/><path d="M9 3.5V18M15 6v14.5"/>',
    gift: '<rect x="4" y="9" width="16" height="11.5" rx="1.5"/><path d="M3 9h18M12 9v11.5"/><path d="M12 9C10 5 6.5 5.5 7.5 8M12 9c2-4 5.5-3.5 4.5-1"/>'
  };
  var DIE_PIPS = { 1: [[12, 12]], 2: [[8.5, 8.5], [15.5, 15.5]], 3: [[8, 8], [12, 12], [16, 16]], 4: [[8.5, 8.5], [15.5, 8.5], [8.5, 15.5], [15.5, 15.5]],
    5: [[8, 8], [16, 8], [12, 12], [8, 16], [16, 16]], 6: [[8.5, 7.5], [15.5, 7.5], [8.5, 12], [15.5, 12], [8.5, 16.5], [15.5, 16.5]] };
  function fgSvg(inner) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + inner + '</svg>'; }
  function dieGlyph(n) {
    var pips = DIE_PIPS[n] || [];
    return '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/>' + (pips.length ? pips.map(function (q) { return '<circle class="pip" cx="' + q[0] + '" cy="' + q[1] + '" r="1.6"/>'; }).join('') : '<path d="M12 8.5v7M8.5 12h7"/>');
  }
  var FEED_G = { mission: 'clip', weekly: 'star', route: 'sign', join: 'join', cleared: 'note', card: 'card', escaped: 'flag', 'lost-turn': 'wait', skip: 'wait',
    task: 'music', start: 'home', warp: 'swirl', claim: 'send', 'claim-rejected': 'no', shield: 'shield', 'shield-used': 'shield', rest: 'shield', overshoot: 'target',
    'gate-closed': 'lock', 'host-move': 'host', 'host-reset': 'host', reshuffle: 'shuffle', pass: 'bolt', 'lifeline-back': 'ring', paused: 'pause', unpaused: 'play' };
  var FEED_GOLD = { roll: 1, again: 1, task: 1, weekly: 1, overshoot: 1 };
  function feedIcon(e, x) {
    var s = st(), sp = e.space ? s.board.spaces[e.space] : null, g;
    if (e.t === 'roll') g = dieGlyph(e.n);
    else if (e.t === 'again') g = dieGlyph(0);
    else if (e.t === 'move') g = FG[e.n > 0 ? 'ahead' : 'back'];
    else if (e.t === 'land') g = FG[sp && sp.type === 'safe' ? 'safe' : 'pin'];
    else g = FG[FEED_G[e.t]] || '<circle cx="12" cy="12" r="2.5"/>';
    var tone = FEED_GOLD[e.t] ? 'gold' : x.cls === 'good' ? 'good' : x.cls === 'bad' ? 'bad' : 'info';
    return '<span class="fi fi-' + tone + '">' + fgSvg(g) + '</span>';
  }
  function dayIcon(k) { return '<span class="fi fi-day">' + fgSvg(FG[k]) + '</span>'; }
  function evText(e) {
    var s = st(), t = theme(), sp = e.space ? s.board.spaces[e.space] : null, card = e.card ? E.cardById(s, e.card) : null;
    switch (e.t) {
      case 'roll': return { html: (e.lifeline ? 'Used a lifeline and rolled a ' : e.weekly ? 'Weekly bonus roll: ' : e.bonus ? 'Bonus roll: ' : 'Rolled a ') + '<b>' + e.n + '</b>' };
      case 'lifeline-back': return { html: e.refund ? 'Finished an AccSaber daily after a lifeline roll. <b>Lifeline</b> given back' : 'Finished both AccSaber dailies today. <b>Lifeline</b> earned back', cls: 'good' };
      case 'mission': {
        // Only say the roll unlocked when it did: not after a lifeline roll that day, on a lost turn or while paused.
        var used = s.events.some(function (x) { return x.pid === e.pid && x.day === e.day && x.id < e.id && ((x.t === 'roll' && !x.weekly && !x.bonus) || x.t === 'lost-turn'); });
        return { html: 'Finished an AccSaber daily mission' + (used ? '' : e.paused ? '. Rolls stay paused until they rejoin the clan' : '. Today\'s roll is unlocked'), cls: 'good' };
      }
      case 'paused': return { html: 'Left the clan on ' + (e.on === 'bl' ? 'BeatLeader' : 'AccSaber') + '. Rolls are paused until they rejoin', cls: 'bad' };
      case 'unpaused': return { html: 'Back in the clan on ' + (e.on === 'bl' ? 'BeatLeader' : 'AccSaber') + '. Rolls are on again', cls: 'good' };
      case 'weekly': return { html: e.host ? 'The host added this week\'s <b>bonus roll</b>' : 'Finished an AccSaber weekly mission. <b>Bonus roll</b> earned', cls: 'good' };
      case 'land': {
        // Only Safe gets a line: every other space logs what it does, and Safe does nothing, so without this the roll looks like it went nowhere.
        // A Turn over space just says so here: the board's own message (it can be long) shows in the Your turn panel.
        if (sp && sp.type === 'blank') { var kB = sp.kind && t.kinds[sp.kind]; return { html: kB ? '<b>' + esc(kB.title) + '</b>' : 'Landed on <b>Turn over</b>', icon: kB ? kB.icon : '\u2714\uFE0F' }; }
        if (!sp || sp.type !== 'safe') return null;
        var kSafe = sp.kind && t.kinds[sp.kind];
        return { html: '<b>' + esc(kSafe ? kSafe.title : 'Safe!') + '</b> Catch your breath' + (E.isAcc(s) ? '' : ', no map this turn'), cls: 'good', icon: kSafe && kSafe.icon };
      }
      case 'task': return { html: 'Play <b>!bsr ' + esc(e.bsr.join(' or ')) + '</b>' + (e.bonus ? (e.repeat ? ' (bonus map: this space\'s map is already cleared)' : ' (bonus map)') : sp && sp.kind ? ' (' + esc(t.kinds[sp.kind].title) + ')' : card ? ' (' + esc(card.title) + ')' : '') };
      case 'card': return { html: 'Drew <b>' + esc(card ? card.title : 'a card') + '</b>: ' + esc(card ? C.cardEffectText(card, E.isAcc(s)) : ''), cls: card && card.cls === 'trick' ? 'bad' : card && card.cls === 'treasure' ? 'good' : '' };
      case 'move': return { html: (e.n > 0 ? 'Moved ahead ' + e.n : 'Pushed back ' + (-e.n)) + (sp && sp.kind ? ': ' + esc(t.kinds[sp.kind].title) : ''), cls: e.n > 0 ? 'good' : 'bad' };
      case 'skip': return { html: (sp && sp.kind ? esc(t.kinds[sp.kind].title) + ' ' : '') + (e.turns > 1 ? 'Loses ' + e.turns + ' turns' : 'Loses a turn'), cls: 'bad' };
      case 'start': return { html: esc(sp && sp.kind ? t.kinds[sp.kind].title : '') + ' Back to the start', cls: 'bad' };
      case 'warp': return { html: esc(sp && sp.kind ? t.kinds[sp.kind].title : 'Carried away!') + ' Now at ' + esc(spaceName(s.board.spaces[e.to])), cls: sp && sp.kind === 'swim' ? 'good' : 'bad' };
      case 'cleared': {
        var pr = e.proof || {}, how = pr.by === 'beatleader' ? 'on BeatLeader' : pr.by === 'host' ? 'by the host' : '';
        var detail = pr.diff ? ' (' + esc(E.diffLabel(pr.diff, pr.mode)) + (pr.acc ? ', ' + (pr.acc * 100).toFixed(2) + '%' : '') + (pr.firstAcc != null ? ', improved' : '') + ')' : '';
        var rp = pr.score ? replayChip(S.replayUrl(pr.score), e.id) : '';
        var gr = X.grade(pr.acc), song = songFor((e.bsr || [])[0]);
        return { html: '<span class="score-line">' + (gr ? '<span class="grade-chip ' + gr.cls + '" title="' + gr.g + ' rank">' + gr.g + '</span>' : '') + 'Cleared <b>' + (song ? esc(song.name) : '!bsr ' + esc((e.bsr || []).join(' or '))) + '</b> ' + how + detail + rp + '</span>', cls: 'good' };
      }
      case 'claim': return { html: 'Asked the host to approve a run' + (newReplay(e.url) ? (isBLReplay(e.url) ? replayChip(e.url, e.id) : ' (<a href="' + esc(newReplay(e.url)) + '" target="_blank" rel="noopener">replay</a>)') : '') };
      case 'claim-rejected': return { html: 'The host could not confirm that run', cls: 'bad' };
      case 'lost-turn': return { html: 'Sat out this turn', cls: 'bad' };
      case 'escaped': return { html: '<b>' + fw().Bang + '</b> ' + ordinal(e.place) + ' place', cls: 'good' };
      case 'route': return { html: 'Took the ' + esc(s.board.routeInfo[e.route].name.toLowerCase()) };
      case 'join': return { html: 'Joined the game' };
      case 'shield': return { html: 'Protected from the next setback', cls: 'good' };
      case 'shield-used': return { html: 'Protection used up. The setback missed', cls: 'good' };
      case 'again': return { html: 'Gets another roll today', cls: 'good' };
      case 'overshoot': return { html: (e.held ? 'Stopped at the gate. ' : '') + 'Needs exactly ' + e.need + ' to ' + fw().verb };
      case 'gate-closed': return { html: 'Reached the ' + esc(t.goal) + ', but someone already ' + fw().did + ' today. Waits at the gate' + (s.settings.exactFinish ? ' and needs exactly a 1 to walk out.' : ' and walks out on the next roll.'), cls: 'bad' };
      case 'host-move': return { html: 'The host moved this token' };
      case 'host-reset': return { html: 'The host reset this token' };
      case 'rest': {
        // Moved onto a space without a map by a card or event: the space is skipped. Say so, and why.
        var rs = sp, mv = null;
        for (var ri = s.events.length - 1; ri >= 0; ri--) {
          var x = s.events[ri];
          if (x.id >= e.id || x.pid !== e.pid) continue;
          if (!rs && x.t === 'land') rs = s.board.spaces[x.space];
          if (x.t === 'move') { mv = x; break; }
          if (x.t === 'roll') break;
        }
        if (!rs) return null;
        var what = { start: 'back-to-start space', skip: 'lose-a-turn space', move: 'move space', card: 'card drop' }[rs.type] || 'space';
        var kd = rs.kind && t.kinds[rs.kind], by = mv && mv.card ? E.cardById(s, mv.card) : null;
        var from = by ? '<b>' + esc(by.title) + '</b>' : mv && mv.space ? '<b>' + esc(spaceName(s.board.spaces[mv.space])) + '</b>' : 'a card or event';
        var spared = rs.type === 'start' || rs.type === 'skip' || (rs.type === 'move' && rs.n < 0);
        return { html: 'Moved onto ' + (kd && kd.icon ? kd.icon + ' ' : '') + 'a ' + what + ' by ' + from + '. ' + (E.isAcc(s) ? 'Card and event moves never set off another space' : 'Card and event moves only count on maps') + ', so it didn\'t apply', cls: spared ? 'good' : '' };
      }
      case 'reshuffle': return { html: 'The card deck was reshuffled' };
      case 'pass': { var nm = E.passedOver(s, e).map(function (q) { return '<b>' + esc(s.players[q].name) + '</b>'; }); return nm.length ? { html: 'Passed ' + (nm.length > 2 ? nm.slice(0, -1).join(', ') + ' and ' + nm[nm.length - 1] : nm.join(' and ')), cls: 'good' } : null; }
      default: return null;
    }
  }
  // ---- replays: a Replay chip in the thread. On a computer it plays big over the page (theater mode),
  // in a player that lives outside the thread so a redraw doesn't restart it. On phones it opens
  // BeatLeader's viewer in a new tab like before.
  var RP_ICON = '<span class="rp-ico" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M4 2.4L9.8 6 4 9.6Z"/></svg></span>';
  var RD_SVG = {
    out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };
  var dockEv = null;
  // BeatLeader's viewer moved to replayer.beatleader.com. Links saved or pasted with an old host get the new one.
  // Anything that isn't a web address comes out empty.
  function newReplay(url) {
    url = String(url || '').trim(); if (!/^https?:\/\//i.test(url)) return '';
    return url.replace(/^https?:\/\/(www\.)?replay\.beatleader\.(com|xyz)(?=[\/?#]|$)\/?/i, 'https://replayer.beatleader.com/');
  }
  function isBLReplay(url) { return /^https:\/\/replayer\.beatleader\.com\//.test(newReplay(url)); }
  function replayEmbedOK() { return window.matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)').matches; }
  function replayChip(url, evId) {
    var on = dockEv === evId;
    url = newReplay(url);
    return ' <a class="rp-chip" href="' + esc(url) + '" target="_blank" rel="noopener" data-replay="' + esc(url) + '" data-rpev="' + evId + '"' + (on ? ' aria-pressed="true"' : '') + ' title="Watch the replay">' + RP_ICON + '<span>' + (on ? 'Watching' : 'Replay') + '</span></a>';
  }
  function openReplay(a) {
    var url = a.dataset.replay, ev = Number(a.dataset.rpev), d = $('replayDock');
    if (!d || !isBLReplay(url)) return false;
    // The thread column is sticky, which traps anything inside it under the board's own buttons
    // (like Replay day). Living directly on the page lets theater mode sit above everything.
    if (d.parentNode !== document.body) document.body.appendChild(d);
    if (dockEv === ev && !d.hidden) return true;
    var s = st(), e = s.events.filter(function (x) { return x.id === ev; })[0], p = e && s.players[e.pid];
    var song = e ? songFor((e.bsr || [])[0]) : null, pr = (e && e.proof) || {};
    var title = (p ? esc(p.name) : 'Replay') + (song ? ' \u00b7 ' + esc(song.name) : '') + (pr.acc ? ' \u00b7 ' + (pr.acc * 100).toFixed(2) + '%' : '');
    dockEv = ev;
    d.innerHTML = '<div class="rd-head"><span class="rd-title">' + RP_ICON + '<b>' + title + '</b></span><span class="rd-btns">' +
      '<a class="rd-btn" href="' + esc(url) + '" target="_blank" rel="noopener" aria-label="Open on BeatLeader" title="Open on BeatLeader">' + RD_SVG.out + '</a>' +
      '<button type="button" class="rd-btn" data-rd="close" aria-label="Close the replay" title="Close">' + RD_SVG.close + '</button></span></div>' +
      '<div class="rd-frame"><iframe src="' + esc(url) + '" title="Replay" allow="autoplay; fullscreen; xr-spatial-tracking" allowfullscreen></iframe></div>';
    d.hidden = false; bigReplay(true);
    renderFeed();
    var x = d.querySelector('[data-rd="close"]'); if (x) x.focus();
    track('replay-embed');
    return true;
  }
  function bigReplay(on) {
    var d = $('replayDock'); if (!d || d.hidden) return;
    d.classList.toggle('big', on); document.body.classList.toggle('rd-theater', on);
  }
  function closeReplay() {
    var d = $('replayDock'); if (!d || d.hidden) return;
    bigReplay(false); d.hidden = true; d.innerHTML = ''; dockEv = null; renderFeed();
  }
  // On phones the thread is part of the page (no box scrolling inside the page): it shows the newest 8, so Standings
  // isn't pushed far down, and grows by 25 with Show more.
  var feedLimit = 8;
  // Thread times: how long ago, kept current by tickCountdowns; the full date and time on hover. Day lines carry the date.
  function feedDate(t) { return new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); }
  function feedAgo(t) {
    var m = Math.floor((Date.now() - t) / 60000), h = Math.floor(m / 60), d = new Date(t), y = new Date(Date.now() - 86400000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    if (h < 24 && d.toDateString() === new Date().toDateString()) return h + 'h ago';
    if (d.toDateString() === y.toDateString() || h < 24) return 'Yesterday';
    return feedDate(t);
  }
  function feedWhen(e) {
    if (!e.at) return '<span class="when">' + (e.pre ? 'sign-up' : 'day ' + e.day) + '</span>';
    var full = new Date(e.at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return '<span class="when" data-fago="' + e.at + '" title="' + esc(full + (e.pre ? ', sign-up' : ', day ' + e.day)) + '">' + (e.pre ? 'sign-up \u00B7 ' : '') + feedAgo(e.at) + '</span>';
  }
  function renderFeed() {
    var s = st(), list = $('feed'), html = '', lastDay = null, shown = 0, cap = isPhone() ? feedLimit : 120, more = false;
    var evs = s.events.slice().reverse();
    for (var i = 0; i < evs.length; i++) {
      if (shown >= cap) { more = true; break; }
      var e = evs[i];
      if (e.t === 'day') { if (feedMode === 'all') html += '<li class="dayline">Day ' + e.day + (e.at ? ' \u00B7 ' + esc(feedDate(e.at)) : ' begins') + '</li>'; continue; }
      if (e.t === 'begin') { html += '<li class="dayline"><span>' + dayIcon('flag') + 'The game starts. Day 1 begins</span></li>'; continue; }
      if (e.t === 'maps-swapped') { html += '<li class="dayline"><span>' + dayIcon('map') + 'The board has a new map list. Every space has a new map, and clears already logged still count</span></li>'; continue; }
      if (e.t === 'made-up') { if (e.n) html += '<li class="dayline"><span>' + dayIcon('gift') + 'Day ' + e.day + ' was cut short by the clock change, so ' + e.n + (e.n === 1 ? ' player who' : ' players who') + ' didn\'t roll in it ' + (e.n === 1 ? 'gets' : 'get') + ' a bonus roll today' + (store.me && (e.pids || []).indexOf(store.me) >= 0 ? ', including you' : '') + '</span></li>'; continue; }
      if (feedMode === 'me' && e.pid !== store.me) continue;
      var p = s.players[e.pid]; if (e.pid && !p) continue;   // someone who left the game
      var x = evText(e); if (!x) continue;
      var rxh = rxRow(e), nActs = (rxh.match(/class="(rx-add|fd-share)"/g) || []).length;
      html += '<li data-ev="' + e.id + '"' + (nActs ? ' class="has-acts' + (nActs > 1 ? ' two' : '') + '"' : '') + '><span class="ic" aria-hidden="true">' + feedIcon(e, x) + '</span><span>' +
        (feedMode === 'all' && p ? '<span class="who">' + esc(p.name) + '</span> ' : '') +
        '<span class="' + (x.cls || '') + '">' + x.html + '</span> ' + feedWhen(e) + rxh + '</span></li>';
      shown++;
    }
    if (more && isPhone()) html += '<li class="feed-more"><button type="button" class="btn small ghost" id="feedMore">Show more</button></li>';
    list.innerHTML = html || '<li class="empty" style="display:block">' + (feedMode === 'me' ? 'Your moves show up here.' : 'Nothing has happened yet.') + '</li>';
    Array.prototype.forEach.call(document.querySelectorAll('.seg [data-feed]'), function (b) { b.setAttribute('aria-selected', b.dataset.feed === feedMode ? 'true' : 'false'); });
  }

  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#feedMore')) { feedLimit += 25; renderFeed(); } });
  // Reactions under a thread item, plus react and share buttons.
  var RX_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="12" r="8"/><path d="M8 14.5c1.6 1.8 4.4 1.8 6 0"/><path d="M8.5 9.5h.01M13.5 9.5h.01"/><path d="M20 3v4M18 5h4"/></svg>';
  var SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
  // AccSaber games: the mission moments are their clears, so they can be reacted to and shared too.
  var REACTABLE = { cleared: 1, escaped: 1, card: 1, move: 1, start: 1, warp: 1, pass: 1, skip: 1, 'lost-turn': 1, join: 1, 'gate-closed': 1, 'shield-used': 1, mission: 1, weekly: 1, 'lifeline-back': 1 };
  function shareable(e) { return e.pid === store.me && (e.t === 'cleared' || e.t === 'escaped' || (e.t === 'pass' && E.passedOver(st(), e).length) || e.t === 'start' || (e.t === 'warp') || (e.t === 'move' && Math.abs(e.n) >= 3) || e.t === 'card' || e.t === 'weekly' || e.t === 'lifeline-back'); }
  // Who reacts from this browser: your player, or (live) anyone signed in and let in, joined or not.
  function rxMe() {
    var p = me(); if (p) return p;
    if (store.mode === 'live' && store.user && store.canPlay) return { id: 'd' + store.user.id, name: store.user.name, avatar: store.user.avatar };
    return null;
  }
  // A host running this game without playing in it.
  function isAdmin(s, pid) { return !s.players[pid] && (store.admins || []).indexOf(pid) >= 0; }
  function rxRow(e) {
    var s = st(), r = X.rxCounts((s.reactions || {})[e.id]), mine = rxMe(), html = '', t = theme();
    E.REACTIONS.forEach(function (id) {
      var who = (r[id] || []).filter(function (q) { return E.reactor(s, q); }); if (!who.length) return;
      var on = mine && who.indexOf(mine.id) >= 0, label = X.rxLabel(id, t);
      html += '<button type="button" class="rx-chip" data-rx="' + id + '" data-ev="' + e.id + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(label) + ', ' + who.length + '" title="' + esc(label + ': ' + who.map(function (q) { return E.reactor(s, q).name; }).join(', ')) + '"' + (mine ? '' : ' aria-disabled="true"') + '>' + X.rxIcon(id, t) + '<b>' + who.length + '</b></button>';
    });
    var acts = '';
    if (mine && REACTABLE[e.t] && e.pid !== mine.id) acts += '<button type="button" class="rx-add" data-rxadd="' + e.id + '" aria-label="React" title="React">' + RX_ICON + '</button>';
    if (shareable(e)) acts += '<button type="button" class="fd-share" data-share="' + e.id + '" aria-label="Share this moment" title="Share this moment">' + SHARE_ICON + '</button>';
    return (html ? '<span class="rx">' + html + '</span>' : '') + (acts ? '<span class="fd-acts">' + acts + '</span>' : '');
  }
  // The picker leads with what fits the moment: SS and FC for a score, RIP and the bomb for a setback.
  function openRx(btn) {
    var pop = $('rxPop'), id = Number(btn.dataset.rxadd), s = st(), r = X.rxCounts((s.reactions || {})[id]), mine = rxMe(), t = theme();
    var ev = s.events.filter(function (x) { return x.id === id; })[0];
    pop.innerHTML = X.rxOrder(ev).map(function (rid) {
      var on = mine && (r[rid] || []).indexOf(mine.id) >= 0, label = X.rxLabel(rid, t);
      return '<button type="button" data-rx="' + rid + '" data-ev="' + id + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' + X.rxIcon(rid, t) + '<span>' + esc(label) + '</span></button>';
    }).join('');
    pop.hidden = false;
    var b = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, v = window.visualViewport;
    var L = v ? v.offsetLeft : 0, T = v ? v.offsetTop : 0, VW = v ? v.width : innerWidth;
    pop.style.left = Math.max(L + 8, Math.min(L + VW - w - 8, b.left + b.width / 2 - w / 2)) + 'px';
    pop.style.top = (b.top - h - 8 < T + 8 ? b.bottom + 8 : b.top - h - 8) + 'px';
    pop.querySelector('button').focus();
  }
  function closeRx() { var p = $('rxPop'); if (p && !p.hidden) p.hidden = true; }
  function doReact(btn) {
    if (!rxMe()) { toast(store.mode === 'live' && !store.user ? 'Sign in to react.' : 'You can react once the host lets you in.', ''); return; }
    var em = btn.dataset.rx, id = Number(btn.dataset.ev);
    closeRx(); track('react');
    store.act('react', { id: id, emoji: em }).then(function () {
      var chip = document.querySelector('#feed li[data-ev="' + id + '"] .rx-chip[data-rx="' + em + '"]'); if (chip) { void chip.offsetWidth; chip.classList.add('bump'); }
    }, fail);
  }
  // Someone reacted to one of your moments: a quick toast (not for your own reactions).
  var rxSeen = null;
  function rxNotice() {
    var s = st(), mine = me(); if (!s || !mine) return;
    var now = {}, news = [];
    Object.keys(s.reactions || {}).forEach(function (id) {
      var ev = null; for (var i = s.events.length - 1; i >= 0; i--) if (s.events[i].id === Number(id)) { ev = s.events[i]; break; }
      if (!ev || ev.pid !== mine.id) return;
      var rc = X.rxCounts(s.reactions[id]);
      Object.keys(rc).forEach(function (em) { rc[em].forEach(function (q) { if (q === mine.id) return; var k = id + em + q; now[k] = 1; if (rxSeen && !rxSeen[k] && E.reactor(s, q)) news.push({ who: E.reactor(s, q).name, em: em, ev: ev }); }); });
    });
    rxSeen = now;
    if (!news.length) return;
    var n = news[news.length - 1], what = n.ev.t === 'cleared' ? 'your clear' : n.ev.t === 'escaped' ? fw().your : /^(mission|weekly|lifeline-back)$/.test(n.ev.t) ? 'your mission' : 'your move';
    toast(news.length > 1 ? news.length + ' new reactions on your moments' : n.who + ' reacted ' + X.rxLabel(n.em, theme()) + ' to ' + what, 'good');
  }

  // ---- standings -----------------------------------------------------------------
  function songCover(p) {
    var m = p.tasks.length && songFor(p.tasks[0].bsr[0]);
    return m && m.cover ? '<img class="st-cover" src="' + esc(m.cover) + '" alt="" loading="lazy">' : '';
  }
  function badgeIcons(pid, max) {
    var list = X.badgesFor(st())[pid] || []; if (!list.length) return '';
    return '<span class="st-badges" data-badges="' + esc(pid) + '" title="' + esc(list.map(function (b) { return b.name; }).join(', ')) + '. Tap for details.">' + list.slice(0, max).map(function (b) { return b.icon; }).join('') + (list.length > max ? '+' + (list.length - max) : '') + '</span>';
  }
  function renderStandings() {
    var s = st();
    var rank = s.status === 'finished' && s.final ? s.final : E.ranking(s);
    // Before anyone has moved, places only say which route is shorter, so there are none yet:
    // players are listed in the order they signed up until the first token leaves the start.
    var moved = s.status === 'finished' || s.order.some(function (pid) { var q = s.players[pid]; return q.route && (q.pos >= 0 || q.finished); });
    var ids = moved ? rank.map(function (r) { return r.pid; }).filter(function (pid) { return s.players[pid]; }) : s.order.filter(function (pid) { return s.players[pid].route; });
    // Signed up but no route yet: listed last, with no place, so everyone can see they're in.
    if (s.status !== 'finished') ids = ids.concat(s.order.filter(function (pid) { return !s.players[pid].route; }));
    var placeOf = {}; rank.forEach(function (r) { placeOf[r.pid] = r.place; });
    var on = onlineMap(), nOn = Object.keys(on).length;
    var html = '<div class="st-head"><h2>' + (s.status === 'finished' ? 'Final standings' : 'Standings') + (nOn ? ' <span class="online-count" title="Players with the game open right now"><i aria-hidden="true"></i>' + nOn + ' online</span>' : '') + '</h2><button type="button" class="btn small ghost hall-btn" data-hall>\uD83C\uDFC6 Hall of fame</button></div><ol class="st-list' + (moved ? '' : ' no-places') + '">';
    ids.forEach(function (pid, i) {
      var p = s.players[pid], col = R.playerColor(s, pid), pct = Math.round(E.progress(s, p) * 100), none = !p.route;
      var n = moved && !none ? (p.finished ? p.finished.place : s.status === 'finished' ? placeOf[pid] : placeOf[pid] || i + 1) : 0;
      html += '<li><button type="button" class="st' + (n >= 1 && n <= 3 ? ' p' + n : '') + (pid === store.me ? ' me' : '') + (p.finished ? ' done' : '') + (none ? ' noroute' : '') + '" data-pid="' + esc(pid) + '" title="' + esc(p.name) + '" style="--c:' + col + '">' +
        (moved ? '<span class="place' + (p.finished || s.status === 'finished' ? ' ord' : '') + '">' + (none ? '–' : p.finished ? ordinal(p.finished.place) : s.status === 'finished' ? ordinal(placeOf[pid]) : placeOf[pid] || i + 1) + '</span>' : '') + '<span class="ava-wrap' + (on[pid] ? ' online' : '') + '"' + (on[pid] ? ' title="Online now"' : '') + '>' + avatarHtml(p, 'ava') + '</span>' +
        '<span style="min-width:0"><span class="st-line"><span class="nm">' + esc(p.name) + '</span><span class="chip ' + (none ? 'none' : p.route === 'riskier' ? 'risk' : 'long') + '">' + (none ? 'No route yet' : p.route === 'riskier' ? 'Riskier' : 'Longer') + '</span>' + badgeIcons(pid, 4) + '</span>' +
        '<span class="sub" style="display:block"' + (p.tasks.length ? ' title="!bsr ' + esc(p.tasks.map(function (t) { return t.bsr.join(' or '); }).join(', ')) + '"' : '') + '>' + songCover(p) + '<span class="st-t">' + esc(statusLine(p)) + '</span></span><span class="bar"><i style="width:' + pct + '%"></i></span></span></button></li>';
    });
    $('standings').innerHTML = html + '</ol>';
  }
  // What's on a route, to compare the two at a glance.
  function routeCounts(b, r) {
    var n = { map: 0, task: 0, card: 0, good: 0, bad: 0 };
    (b.routes[r] || []).forEach(function (id) {
      var sp = b.spaces[id]; if (!sp) return;
      if (sp.type === 'map') n.map++; else if (sp.type === 'task') n.task++; else if (sp.type === 'card') n.card++;
      else if ((sp.type === 'move' && sp.n > 0) || sp.type === 'safe' || (sp.type === 'warp' && sp.kind === 'swim')) n.good++;
      else if (sp.type !== 'exit' && sp.type !== 'blank') n.bad++;
    });
    var acc = E.isAcc(st());   // AccSaber mode: only what the route has
    var w = function (k, one, many) { return acc && (!n[k] || k === 'map' || k === 'task') ? '' : n[k] + ' ' + (n[k] === 1 ? one : many); };   // no maps or blockers in AccSaber games
    return [w('map', 'map', 'maps'), w('task', 'blocker', 'blockers'), w('card', 'card drop', 'card drops'), w('good', 'boost', 'boosts'), w('bad', 'setback', 'setbacks')].filter(Boolean).join(' \u00b7 ');
  }
  // Song names for the standings. Board maps arrive with the covers; bonus maps are looked up here.
  var mapInfo = {}, mapAsked = {};
  function songFor(key) {
    key = String(key || '').toLowerCase();
    if (mapInfo[key]) return mapInfo[key];
    if (!mapAsked[key]) { mapAsked[key] = 1; S.maps([key]).then(function (f) { if (f[key]) { mapInfo[key] = f[key]; renderStandings(); renderFeed(); } }); }
    return null;
  }
  function statusLine(p) {
    var s = st();
    if (p.finished) return fw().Did + ' on day ' + p.finished.day;
    if (!p.route) return s.status === 'signup' ? 'Signed up, still picking a route' : 'Hasn\'t picked a route, so no rolls yet';
    if (s.status === 'signup') return 'Signed up, waiting for the start';
    if (s.status === 'finished') return spacesLeft(E.remaining(s, p)) + ' to go at the end';
    if (p.tasks.length) return 'Playing ' + p.tasks.map(function (t) { var m = songFor(t.bsr[0]); return m ? m.name : '!bsr ' + t.bsr[0]; }).join(', ');
    if (p.skippedDay === s.day) return 'Sitting out today' + (E.isAcc(s) && p.accBonus ? ', weekly bonus saved' : '');
    var c = E.canRoll(s, p.id), togo = p.pos >= 0 ? ', ' + E.remaining(s, p) + ' to go' : '';
    // Third person: this line shows under other players' names too.
    if (c.ok && c.bonus) return (p.rolledDay === s.day ? 'Rolled today' : 'Waiting on a daily mission') + ', weekly bonus saved' + togo;
    if (c.ok) return 'Ready to roll' + togo;
    if (c.code === 'rolled') return 'Rolled today, ' + E.remaining(s, p) + ' to go';
    if (c.code === 'mission') return 'Waiting on a daily mission' + togo;
    if (c.code === 'paused') return 'Paused, not in the clan on ' + (p.paused === 'bl' ? 'BeatLeader' : 'AccSaber');
    return c.reason;
  }

  // Phone action bar: the one thing you need to do next, always in reach.
  function renderBar() {
    var bar = $('mbar'), p = me(), s = st(), html = '';
    if (!p) { bar.hidden = true; document.body.classList.remove('has-mbar'); return; }
    var ava = avatarHtml(p, 'mb-ava');
    if (needsLink(p)) html = ava + '<span class="mb-txt"><b>Keep your spot</b><span>' + (needsLink(p) === 'acc' ? 'Sign in with AccSaber' : 'Link BeatLeader') + '</span></span><button type="button" class="btn small" id="mGo">Details</button>';
    else if (!p.route) html = ava + '<span class="mb-txt"><b>Pick your route</b><span>Longer or riskier</span></span><button type="button" class="btn small" id="mGo">Choose</button>';
    else if (s.status === 'finished') { var fr = (s.final || []).filter(function (r) { return r.pid === p.id; })[0]; html = ava + '<span class="mb-txt"><b>Game over</b><span>' + (fr ? 'You finished ' + ordinal(fr.place) : 'Final standings are in') + '</span></span><button type="button" class="btn small" id="mFinale">Standings</button>'; }
    else if (s.status === 'signup') html = ava + '<span class="mb-txt"><b>' + (s.startsAt ? 'Starts in <span data-countdown="' + s.startsAt + '">' + fmtLeft(s.startsAt - Date.now()) + '</span>' : 'Starting soon') + '</b><span>You\'re signed up</span></span>';
    else if (p.finished) html = ava + '<span class="mb-txt"><b>' + fw().Bang + '</b><span>' + ordinal(p.finished.place) + ' place on day ' + p.finished.day + '</span></span>';
    else if (p.tasks.length) {
      var claimed = p.claims.length >= p.tasks.length;
      html = ava + '<span class="mb-txt"><b>Play !bsr ' + esc(p.tasks[0].bsr[0]) + '</b><span>' + (claimed ? 'Waiting for the host' : (p.tasks.length > 1 ? p.tasks.length + ' maps to clear' : 'Then check BeatLeader')) + '</span></span>' +
        (claimed ? '<button type="button" class="btn small ghost" id="mGo">Details</button>' : '<button type="button" class="btn small" id="mVerify">Check BeatLeader</button>');
    } else {
      var c = E.canRoll(s, p.id);
      // Only the saved weekly bonus is left: don't make the main button spend it.
      if (c.ok && c.bonus) html = p.rolledDay === s.day ? ava + '<span class="mb-txt"><b>Rolled for today</b><span>' + (refundLine(s, p) ? 'Bonus saved, a daily returns your lifeline' : 'Weekly bonus roll saved') + '</span></span><button type="button" class="btn small ghost" id="mGo">Details</button>'
        : ava + '<span class="mb-txt"><b>Do a daily mission</b><span>Or use your weekly bonus</span></span><button type="button" class="btn small" id="mAcc">Check missions</button>';
      else if (c.ok) html = ava + '<span class="mb-txt"><b>Ready to roll</b><span>' + (E.isAcc(s) && !p.extraRoll && store.mode === 'live' ? 'Roll before ' + esc(cutoffLabel(s)) : spacesLeft(E.remaining(s, p)) + ' to go') + '</span></span><button type="button" class="btn small" id="mRoll">Roll the d4</button>';
      else if (c.code === 'mission') html = ava + '<span class="mb-txt"><b>Do a daily mission</b><span>Then check here</span></span><button type="button" class="btn small" id="mAcc">Check missions</button>';
      else if (c.code === 'paused' && p.paused === 'bl') html = ava + '<span class="mb-txt"><b>Paused</b><span>Add the clan back on BeatLeader</span></span><button type="button" class="btn small" id="mBl">Check again</button>';
      else if (c.code === 'paused') html = ava + '<span class="mb-txt"><b>Paused</b><span>Rejoin the clan on AccSaber</span></span><button type="button" class="btn small" id="mAcc">Check again</button>';
      else html = ava + '<span class="mb-txt"><b>' + esc(rollTitle(c)) + '</b><span>' + esc(c.code === 'rolled' ? (p.skip ? 'Next turn lost. Roll again on day ' + nextRollDay(s, p) : store.mode === 'demo' ? 'Next roll tomorrow' : refundLine(s, p) ? 'A daily before ' + cutoffLabel(s) + ' returns your lifeline' : 'Next roll after the ' + cutoffLabel(s) + ' reset') : c.reason) + '</span></span><button type="button" class="btn small ghost" id="mGo">Details</button>';
    }
    bar.innerHTML = html; bar.hidden = false; document.body.classList.add('has-mbar');
  }

  var lastStatus = null, listed = false, needed = '';   // needed: on the list without this game's sign-in (needsLink)
  function renderAll() {
    if (!st()) return;
    if ((needed || (listed && accLogin())) && !me() && st().status === 'running') { accErr = null; toast((needed || 'acc') === 'acc' && (store.accLink || !needed) ? 'You came off the list when the game started. Join again to play.' : needed === 'acc' ? 'The game started before you signed in with AccSaber, so you came off the list. Sign in to rejoin.' : 'The game started before you linked BeatLeader, so you came off the list. Join again to play.', 'bad'); }
    else if (lastStatus === 'signup' && st().status === 'running') toast(E.isAcc(st()) ? 'The game has started! Finish an AccSaber daily mission to roll.' : 'The game has started! Roll your first d4.', 'good');
    if (lastStatus && lastStatus !== 'finished' && st().status === 'finished') setTimeout(maybeFinale, 400);
    lastStatus = st().status; needed = st().status === 'running' ? '' : lacksLink(me()); listed = !!me() && st().status !== 'running';
    renderHeader(); renderBoard(); renderMe(); renderTurn(); renderFeed(); renderStandings(); renderBar(); renderReplayBtn(); accWaitTick();
    if (!$('hostDrawer').hidden) renderHost();
    applyDusk(); applyNight(); rxNotice();
  }

  // ---- rolling and animation --------------------------------------------------------
  function hopTo(pid, p, idx, fly) {
    var tok = svgEl.querySelector('.tok[data-pid="' + pid + '"]');
    var o = {}; o[pid] = posXY(p, idx);
    if (tok) { tok.classList.toggle('fly', !!fly); tok.classList.remove('hop'); void tok.getBBox(); if (!fly) tok.classList.add('hop'); }
    placeTokens(o);
    camTo(o[pid]);
    if (fly) sfx.land(); else sfx.hop();
    return wait(fly ? 720 : 250);
  }
  function walk(pid, p, from, to, trail) {
    var chain = Promise.resolve(), dir = to >= from ? 1 : -1;
    for (var i = from + dir; dir > 0 ? i <= to : i >= to; i += dir) (function (i) { chain = chain.then(function () { if (trail) FX.ghost(svgEl, posXY(p, i - dir), trail); return hopTo(pid, p, i); }); })(i);
    return chain;
  }

  // ---- replay of the day ----------------------------------------------------------------------
  // Rewinds every token to the start of the last full day from the event log, then plays
  // that day's moves back in order with a caption. Nothing is changed in the game.
  function replayDayNum() {
    var s = st(); if (!s || s.status === 'signup') return 0;
    var d = s.status === 'finished' ? s.day : s.day - 1;
    return d >= 1 && s.events.some(function (e) { return e.day === d && e.t === 'roll' && !e.pre; }) ? d : 0;
  }
  function renderReplayBtn() {
    var b = $('replayBtn'); if (!b) return;
    var d = replayDayNum(); b.hidden = !d || replaying;
    if (d) b.innerHTML = '<span aria-hidden="true">&#9654;</span> Replay day ' + d;
  }
  var replaying = false, replayStop = false;
  function replayDay() {
    var s = st(), d = replayDayNum(); if (!d || animating || replaying) return;
    track('replay-day');
    replayEvents(s.events.filter(function (e) { return e.day === d; }), 'Day ' + d + ' replay', 'That was day ' + d + '.');
  }
  // Plays a stretch of the game thread back on the board: a day, or everything since your last visit.
  function replayEvents(dayEvs, startCap, endCap) {
    var s = st(); if (animating || replaying || !dayEvs.length) return;
    var b = s.board, idx = function (p, spaceId) { return b.routes[p.route] ? b.routes[p.route].indexOf(spaceId) : -1; };
    var firstId = dayEvs[0].id;
    var pos = E.positionsBefore(s, firstId);   // rewind to the start of that day
    // out: finished before this stretch, or during it once it's been shown. They stand on the podium; everyone else is
    // where they were.
    var at = {}, out = {}, xy = function () { var o = {}; Object.keys(at).forEach(function (pid) { if (!out[pid]) o[pid] = posXY(s.players[pid], at[pid]); }); return o; };
    Object.keys(pos).forEach(function (pid) { at[pid] = pos[pid]; var q = s.players[pid]; if (q && q.finished && q.route && pos[pid] === E.exitIndex(s, q)) out[pid] = true; });
    replaying = true; replayStop = false; animating = true; closeSpace();
    var zone = document.querySelector('.board-zone'); zone.classList.add('replaying');
    $('replayBtn').hidden = true; $('replayCap').hidden = false;
    var cap = function (html) { $('replayText').innerHTML = html; };
    cap(startCap);
    placeTokens(xy());
    var hop = function (pid, to, fly) {
      if (replayStop) return Promise.resolve();
      at[pid] = to; delete out[pid]; var tok = svgEl.querySelector('.tok[data-pid="' + pid + '"]');
      if (tok) { tok.classList.toggle('fly', !!fly); tok.classList.remove('hop'); void tok.getBBox(); if (!fly) tok.classList.add('hop'); }
      placeTokens(xy()); var o = xy(); camTo(o[pid], isPhone() ? 2 : 1.45);
      if (fly) sfx.land(); else sfx.hop();
      return wait(fly ? 520 : 170);
    };
    var walkTo = function (pid, from, to) {
      var chain = Promise.resolve(), dir = to >= from ? 1 : -1;
      for (var i = from + dir; dir > 0 ? i <= to : i >= to; i += dir) (function (i) { chain = chain.then(function () { return hop(pid, i); }); })(i);
      return chain;
    };
    var chain = wait(700);
    dayEvs.forEach(function (e) {
      var p = s.players[e.pid];
      chain = chain.then(function () {
        if (replayStop) return;
        if (e.t === 'day') { cap('Day ' + e.day + ' begins'); return wait(700); }
        if (!p || !p.route) return;
        var x = evText(e), name = '<b>' + esc(p.name) + '</b> ';
        var last = E.exitIndex(s, p);
        if (e.t === 'roll') { cap(name + (e.bonus ? 'took a bonus roll: ' : 'rolled a ') + '<b>' + e.n + '</b>'); return wait(350).then(function () { return walkTo(e.pid, e.from, Math.min(e.from + e.n, last)); }); }
        if (e.t === 'move') { if (x) cap(name + x.html); return walkTo(e.pid, e.from, e.to); }
        if (e.t === 'warp' && e.to) { if (x) cap(name + x.html); var wi = idx(p, e.to); if (wi < 0) return null;
          var end = posXY(p, wi), ride = replayStop ? null : rideTo(e.pid, posXY(p, at[e.pid]), e, end, function () { at[e.pid] = wi; placeTokens(xy()); sfx.land(); }, 1000);
          return ride || hop(e.pid, wi, true); }
        if (e.t === 'start') { cap(name + 'went back to the start'); return hop(e.pid, -1, true); }
        if (e.t === 'gate-closed') { cap(name + 'found the gate closed for today'); return hop(e.pid, last - 1); }
        if (e.t === 'host-move') { cap(name + 'was moved by the host'); return hop(e.pid, e.to, true); }
        if (e.t === 'host-reset') { cap(name + 'was reset by the host'); return hop(e.pid, -1, true); }
        if (e.t === 'pass') { if (x) { cap(name + x.html); FX.pop(svgEl, posXY(p, at[e.pid]), 'Passed!', 'gold'); return wait(900); } }
        if (e.t === 'escaped') { cap(name + x.html); FX.burst(svgEl, posXY(p, last), '#ffd34d'); if (ownFx().palace) FX.palace(svgEl, ownFx().palace); return wait(900).then(function () { if (p.finished) { out[e.pid] = true; placeTokens(xy()); } return wait(500); }); }
        if (e.t === 'card' || e.t === 'skip' || (e.t === 'task' && e.bonus) || e.t === 'land') { if (x) { cap(name + x.html); return wait(900); } }
      });
    });
    chain.then(function () { if (!replayStop) { cap(endCap); return wait(1100); } }).then(function () {
      replaying = false; animating = false; zone.classList.remove('replaying'); $('replayCap').hidden = true;
      camHome(); renderAll();
    });
  }

  var stageDie = null;
  function doRoll(lifeline) {
    var p = me(); if (!p || animating) return;
    animating = true;
    ['rollBtn', 'mRoll', 'lifeBtn', 'bonusBtn'].forEach(function (id) { var b = $(id); if (b) b.disabled = true; });
    // A lifeline roll checks AccSaber first (so a daily already done isn't wasted), which can take a few seconds.
    var lb = lifeline && $('lifeBtn'); if (lb) lb.textContent = 'Checking…';
    audio();
    var startPos = p.pos;
    var hl = svgEl.querySelector('.hl'); if (hl) Array.prototype.forEach.call(hl.querySelectorAll('.prev'), function (x) { x.remove(); });
    var zone = document.querySelector('.board-zone'); zone.classList.add('busy');
    if (isPhone() && !lifeline) zone.scrollIntoView({ behavior: 'smooth', block: 'start' });
    track('roll');
    // The day's roll (not the weekly bonus): if the day turned over before this reaches the server, it refuses rather
    // than spend the saved bonus in its place.
    var c0 = E.canRoll(st(), p.id), noWeekly = !lifeline && E.isAcc(st()) && c0.ok && !c0.bonus;
    store.act('roll', lifeline ? { lifeline: true } : noWeekly ? { noWeekly: true, day: st().day } : undefined).then(function (res) {
      // A lifeline that was really spent breaks a heart first (the check may have found a daily instead).
      var spent = res.events.some(function (e) { return e.t === 'roll' && e.pid === store.me && e.lifeline; });
      if (lifeline && !spent) toast('Your daily mission was already done, so you rolled with it and kept your lifeline.', 'good');
      return (spent ? shatterHeart() : Promise.resolve()).then(function () {
        if (isPhone() && lifeline) zone.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return wait(isPhone() && lifeline ? 350 : 0);
      }).then(function () { return res; });
    }).then(function (res) {
      var pp = st().players[store.me];
      res.events.forEach(function (e) { if (e.pid !== pp.id) return; if (e.t === 'card') track('card-' + e.card); if (e.t === 'escaped') track('escaped'); if (e.t === 'warp' || e.t === 'start') track('space-' + e.t); });
      // keep the token where it was until the animation walks it
      var o = {}; o[pp.id] = posXY(pp, startPos); placeTokens(o);
      // The last roll's number stays shown after its animation (forwards), so clear it before the die tumbles.
      var bu0 = $('burst'); bu0.classList.remove('go'); bu0.textContent = '';
      var stage = $('rollStage'); stage.hidden = false; void stage.offsetWidth; stage.classList.add('on');
      stageDie = stageDie || new window.CGDice.Die($('stageDie'));
      var ticks = 0;
      return stageDie.roll(res.roll, { onTick: function () { if (ticks++ % 2 === 0) rattle(); } }).then(function () {
        sfx.land();
        var bu = $('burst'); bu.textContent = res.roll; bu.classList.remove('go'); void bu.offsetWidth; bu.classList.add('go');
        if (die) die.show(res.roll);
        return wait(820);
      }).then(function () {
        stage.classList.remove('on');
        return wait(260);
      }).then(function () {
        stage.hidden = true;
        // the camera moves in on your token, follows the hops, then pulls back out
        camTo(posXY(pp, startPos));
        return wait(camOK() ? 380 : 0).then(function () { return playEvents(pp, res.events, startPos); });
      }).then(function () {
        if (!pp.finished) ripple(posXY(pp, pp.pos));
        return wait(700);
      });
    }).catch(function (e) { if (e && (e.code === 'turned-over' || e.code === 'roll-used') && store.poll) store.poll(); fail(e); }).then(function () {
      camHome();
      $('rollStage').hidden = true; document.querySelector('.board-zone').classList.remove('busy', 'skipping');
      skipAnim = false; animating = false; renderAll();
      var t = document.querySelector('.task'); if (t && !isPhone()) t.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  // What this board's own art can do (render.js ART_FX). Nothing on a designer board.
  function ownFx() { return !st().board.background && R.artFx(theme()) || {}; }
  // Shortcuts on a board with boats: ride the dotted path there. Null when it can't, so the token flies as usual.
  function rideTo(pid, from, e, to, land, ms) {
    var sp = st().board.spaces[e.space], tok = tokEl(pid);
    if (!ownFx().boat || !sp || !tok || tok.classList.contains('piled')) return null;
    return FX.ride(svgEl, from, to, { id: e.space, tok: tok, boat: sp.kind === 'swim', ms: ms, step: camTo, skip: function () { return skipAnim || replaying && replayStop; }, land: land });
  }

  // Each kind of space lands its own way: boosts leave a trail, setbacks shake the token,
  // the river splashes, a map space flips its song up, and escaping sends the hero off the board.
  function playEvents(p, events, startPos) {
    var pos = startPos, chain = Promise.resolve(), escaped = null, last = E.exitIndex(st(), p);
    var col = R.playerColor(st(), p.id), here = function () { return posXY(p, pos); };
    events.forEach(function (e) {
      if (e.pid !== p.id) return;
      chain = chain.then(function () {
        switch (e.t) {
          case 'roll': { var to = Math.min(e.from + e.n, last); return walk(p.id, p, e.from, to).then(function () { pos = to; }); }
          case 'overshoot': toast(e.held ? 'Stopped at the gate. Only the exact roll gets you out, so you need a ' + e.need + '.' : 'You need exactly ' + e.need + ' to reach the exit.'); return;
          case 'move':
            if (e.n > 0) { sfx.good(); FX.pop(svgEl, here(), '+' + e.n, 'good'); FX.burst(svgEl, here(), '#ffd34d'); tokFx(p.id, 'boost', 300 * (e.to - e.from) + 600); return wait(450).then(function () { return walk(p.id, p, e.from, e.to, col); }).then(function () { pos = e.to; }); }
            sfx.bad(); tokFx(p.id, 'shake', 520); FX.flash(svgEl, here(), '#ff5a6e'); FX.pop(svgEl, here(), '\u2212' + (-e.n), 'bad');
            return wait(650).then(function () { return walk(p.id, p, e.from, e.to); }).then(function () { pos = e.to; });
          case 'start': sfx.bad(); tokFx(p.id, 'shake', 520); FX.pop(svgEl, here(), 'Back to start!', 'bad');
            return wait(600).then(function () { FX.puff(svgEl, here()); tokFx(p.id, 'vanish', 460); return wait(380); }).then(function () { return hopTo(p.id, p, -1, true); }).then(function () { pos = -1; FX.puff(svgEl, here()); });
          case 'warp': {
            var idx = E.routeOf(st(), p).indexOf(e.to), swim = st().board.spaces[e.space].kind === 'swim', water = (theme().palette.water || '#5ab0ff');
            (swim ? sfx.good : sfx.bad)();
            if (!swim) FX.swirl(svgEl, here(), ownFx().boat ? '#8fd0ff' : '#c58bff');
            return wait(swim ? 200 : 600).then(function () {
              var end = posXY(p, idx);
              var r = rideTo(p.id, here(), e, end, function () { var o = {}; o[p.id] = end; placeTokens(o); camTo(end); sfx.land(); });
              return r || hopTo(p.id, p, idx, true);
            }).then(function () { pos = idx; if (swim) { FX.splash(svgEl, here(), water); FX.pop(svgEl, here(), 'Splash!', 'good'); } });
          }
          case 'task': {
            var key = e.bsr && e.bsr[0]; if (!key) return;
            return S.map(key).then(function (m) { return m; }, function () { return null; }).then(function (m) { return FX.coverPop(svgEl, here(), m || { name: '!bsr ' + key }, e.bonus ? 'Bonus map' : 'Play this map'); });
          }
          case 'card': return showCard(E.cardById(st(), e.card), p.id);
          case 'skip': sfx.bad(); FX.zzz(svgEl, here()); toast(e.turns > 1 ? 'You lose ' + e.turns + ' turns.' : 'You lose a turn.', 'bad'); return wait(900);
          case 'shield-used': sfx.good(); FX.shield(svgEl, here()); toast('Your protection blocked that setback.', 'good'); return wait(700);
          case 'gate-closed': FX.pop(svgEl, here(), '\uD83D\uDD12 Gate closed', 'gold'); return wait(900);
          case 'pass': { var names = E.passedOver(st(), e).map(function (q) { return st().players[q].name; }); if (!names.length) return; sfx.good(); FX.burst(svgEl, here(), '#ffd34d'); FX.pop(svgEl, here(), 'Passed ' + (names.length > 2 ? names.length + ' players' : names.join(' & ')) + '!', 'gold'); return wait(1000); }
          case 'again': toast('You get another roll today.', 'good'); return;
          case 'escaped': escaped = e; return;
          default: return;
        }
      });
    });
    return chain.then(function () {
      if (!escaped) return;
      var xy = posXY(p, last);
      sfx.win();
      var home = ownFx().palace;   // a palace to go into: its windows light up and fireworks go off before the medal
      return camTo(xy, camZoom() * .8).then(function () {
        return FX.escape(svgEl, xy, theme(), home, function () { FX.palace(svgEl, home); skyShow(6, 260, true); });
      }).then(function () { if (!home || X.still()) return; return wait(700).then(camHome).then(function () { return wait(1500); }); }).then(function () { camHome(); return showWin(p, escaped.place); });
    });
  }

  // ---- cards -------------------------------------------------------------------------
  function cardFront(card) {
    // A picture card (a theme's own deck) is the art itself, words and move included.
    if (card.full) return '<img class="cfull" src="' + esc(card.full) + '" alt="' + esc(card.text + ' ' + C.cardEffectText(card, E.isAcc(st()))) + '" draggable="false">';
    var t = theme(), cc = { treasure: 'var(--treasure)', trick: 'var(--trick)', task: 'var(--task)', fate: 'var(--fate)' }[card.cls];
    return '<div class="ctype">' + esc(t.card[card.cls] || 'Card') + '</div><div class="cart' + (R.isImg(card.art) ? ' pic' : '') + '" aria-hidden="true">' + R.cardArt(card.art) + '</div>' +
      '<div class="ctitle">' + esc(card.title) + '</div><div class="ctext">' + esc(card.text) + '</div><div class="cfx">' + esc(C.cardEffectText(card, E.isAcc(st()))) + '</div>';
  }
  // The card flies out of your token, flips, then shimmers (good), cracks (bad) or glows.
  function showCard(card, fromPid) {
    return new Promise(function (resolve) {
      var t = theme(), ov = $('cardOverlay'), c3 = $('card3d');
      $('cardBack').innerHTML = '<div><svg class="crow" viewBox="-36 -42 72 80" aria-hidden="true">' + R.hero(0, 0, 1, t) + '</svg><p>' + esc(t.card.back) + '</p></div>';
      $('cardFront').classList.toggle('is-full', !!card.full);
      $('cardFront').innerHTML = cardFront(card) + '<span class="shine" aria-hidden="true"></span>' +
        (card.cls === 'trick' ? '<svg class="crack" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true"><path class="hi" d="M100 6 L86 17 L90 27 L75 40 L79 50 L66 62 L69 70 M86 17 L72 15 L63 23 L55 21 M75 40 L62 37 L56 44 M90 27 L99 37 M79 50 L90 58 M66 62 L57 61"/><path d="M100 6 L86 17 L90 27 L75 40 L79 50 L66 62 L69 70 M86 17 L72 15 L63 23 L55 21 M75 40 L62 37 L56 44 M90 27 L99 37 M79 50 L90 58 M66 62 L57 61"/></svg>' : '');
      ov.setAttribute('data-cls', card.cls);
      var tk = fromPid && tokEl(fromPid), fr = tk && tk.getBoundingClientRect();
      c3.style.setProperty('--fx', fr ? (fr.left + fr.width / 2 - window.innerWidth / 2).toFixed(0) + 'px' : '0px');
      c3.style.setProperty('--fy', fr ? (fr.top + fr.height / 2 - window.innerHeight / 2).toFixed(0) + 'px' : '30px');
      var ccol = { treasure: 'var(--treasure)', trick: 'var(--trick)', task: 'var(--task)', fate: 'var(--fate)' }[card.cls];
      $('cardFront').style.setProperty('--cc', ccol); ov.style.setProperty('--cc', ccol);
      c3.classList.remove('show'); ov.classList.remove('ready'); ov.hidden = false;
      sfx.card();
      setTimeout(function () { c3.classList.add('show'); ov.classList.add('ready'); }, 60);
      setTimeout(function () { (card.cls === 'trick' ? sfx.bad : card.cls === 'treasure' ? sfx.good : sfx.land)(); }, 650);
      var ok = $('cardOk');
      setTimeout(function () { ok.focus(); }, 700);
      function close() { ov.hidden = true; ok.removeEventListener('click', close); document.removeEventListener('keydown', key); resolve(); }
      function key(e) { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); close(); } }
      ok.addEventListener('click', close); document.addEventListener('keydown', key);
    });
  }

  // The finish medal: two ribbon strips in the theme's accent and blue, the metal from the place (gold, silver,
  // bronze, plain after 3rd), the place number in the theme's display font.
  function winMedalSvg(place) {
    var metal = place === 1 ? ['#fff8d8', 'var(--gold)', 'color-mix(in srgb, var(--gold) 45%, #000)'] : place === 2 ? ['#ffffff', '#cfd6dc', '#6f7a84'] : place === 3 ? ['#ffe2c4', '#d9894a', '#7a3f14'] : ['#55604f', '#2f382b', '#161b14'];
    var big = place <= 9, label = place <= 3 ? String(place) : ordinal(place);
    return '<svg viewBox="0 0 200 230"><path d="M58 0 H96 L118 96 H80 Z" fill="var(--accent)"/><path d="M104 0 H142 L120 96 H82 Z" fill="var(--bad)"/>' +
      '<defs><radialGradient id="winMetal" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="' + metal[0] + '"/><stop offset=".45" stop-color="' + metal[1] + '"/><stop offset="1" stop-color="' + metal[2] + '"/></radialGradient></defs>' +
      '<circle cx="100" cy="150" r="72" fill="url(#winMetal)" stroke="rgba(0,0,0,.45)" stroke-width="6"/><circle cx="100" cy="150" r="56" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="3"/>' +
      '<text x="100" y="' + (place <= 3 ? 178 : 166) + '" text-anchor="middle" style="font:800 ' + (place <= 3 ? 84 : big ? 52 : 42) + 'px var(--display);fill:' + (place <= 3 ? '#2a1a00' : '#fff') + '">' + label + '</text></svg>';
  }
  function showWin(p, place) {
    return new Promise(function (resolve) {
      var t = theme(), ov = $('winOverlay');
      $('winTitle').textContent = t.words.escaped;
      $('winSub').textContent = p.name + ' made it to the ' + t.goal + ' and finished ' + ordinal(place) + '.';
      $('winMedal').innerHTML = winMedalSvg(place);
      $('winMedal').parentNode.className = 'win-stage ' + (place <= 3 ? 'p' + place : 'pn');
      $('winPeek').innerHTML = '<svg viewBox="-40 -48 80 84">' + R.hero(0, 0, 1, t) + '</svg>';
      $('winShare').onclick = function () { var ev = st().events.filter(function (x) { return x.t === 'escaped' && x.pid === p.id; }).pop(); if (ev) openShare(ev); };
      // Confetti in the theme's own colors, falling once the medal lands.
      var conf = $('confetti'), html = '', cols = ['var(--accent)', 'var(--gold)', 'var(--good)', 'var(--bad)', 'var(--text)'];
      for (var i = 0; i < 80; i++) html += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;background:' + cols[i % cols.length] + ';--dx:' + (Math.random() * 160 - 80).toFixed(0) + 'px;--r:' + (Math.random() * 720).toFixed(0) + 'deg;animation-duration:' + (2.4 + Math.random() * 2).toFixed(2) + 's;animation-delay:' + (.6 + Math.random() * 1.4).toFixed(2) + 's"></i>';
      conf.innerHTML = html; ov.hidden = false; sfx.win();
      var ok = $('winOk'); ok.focus();
      ok.onclick = function () { ov.hidden = true; conf.innerHTML = ''; resolve(); };
    });
  }

  // ---- verification ----------------------------------------------------------------------
  function doVerify(btn) {
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Checking BeatLeader';
    animating = true;   // hold the re-render so the cleared stamp can show first
    track('check-beatleader');
    store.act('verify').then(function (r) {
      var n = (r && r.cleared || []).length;
      track(n ? 'map-cleared' : 'map-not-found-yet');
      if (n) { celebrateClear(r.cleared); }
      else { animating = false; renderAll(); toast('No new score on that map yet. BeatLeader can take a minute after you finish.', ''); }
    }).catch(function (e) { animating = false; renderAll(); if (/Link your BeatLeader/.test(e.message)) openJoin(true); else fail(e); });
  }
  // Lifelines (AccSaber mode): a strip under the mission buttons with a pixel heart per lifeline and a button
  // that rolls today's d4 without a mission. keepWeekly: the player could use a saved weekly bonus roll instead.
  // view: already rolled today, so just the hearts (and how to earn one back at zero), no button.
  var HEART = ['..XX.XX..', '.XXXXXXX.', 'XXXXXXXXX', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '...XXX...', '....X....'];
  function heartEdge(x, y) { return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(function (d) { var r = HEART[y + d[1]]; return !(r && r[x + d[0]] === 'X'); }); }
  function heartColor(x, y) { return heartEdge(x, y) ? '#7a1422' : (x === 2 && y === 1) || (x === 1 && y === 2) ? '#ffd2d8' : '#e23a4e'; }
  function lifeHeart(on) {
    var r = '';
    HEART.forEach(function (row, y) {
      row.split('').forEach(function (c, x) {
        if (c !== 'X' || (!on && !heartEdge(x, y))) return;
        r += '<rect x="' + x + '" y="' + y + '" width="1.02" height="1.02" fill="' + (on ? heartColor(x, y) : 'currentColor') + '"/>';
      });
    });
    return '<svg viewBox="0 0 9 8" shape-rendering="crispEdges" aria-hidden="true">' + r + '</svg>';
  }
  // The view-only hearts with a small Check missions button in place of Roll with one (a saved bonus after the day's roll).
  function lifelineCheckHtml(s, p) {
    var btn = '<button type="button" class="btn ghost small lf-btn" id="accCheck">Check missions</button>';
    // No lifelines left: the strip already holds the earn-one-back line, so the button goes on a row of its own.
    return (E.lifeLeft(p) ? lifelineHtml(s, p, false, true).replace(/<\/div>$/, btn + '</div>') : lifelineHtml(s, p, false, true) + '<div class="lf-chk">' + btn + '</div>') + accReadHtml();
  }
  function lifelineHtml(s, p, keepWeekly, view) {
    var left = E.lifeLeft(p), max = E.LIFELINES, hearts = '';
    for (var i = 0; i < max; i++) hearts += '<span class="lf-h">' + lifeHeart(false) + (i < left ? '<span class="lf-full">' + lifeHeart(true) + '</span>' : '') + '</span>';
    var tip = (keepWeekly ? 'Use a lifeline for today\'s roll and keep your weekly bonus saved.' : 'Dailies too hard today? Use a lifeline to roll anyway.') + ' Finish a daily later today and you get it back. Do both dailies in one day to earn one back.';
    return '<div class="lf"><div class="lf-lbl"><b>Lifelines</b><span class="lf-hearts" role="img" aria-label="' + left + ' of ' + max + ' lifelines left">' + hearts + '</span></div>' +
      (!left ? '<p class="lf-earn">Do both dailies in one day to earn one back.</p>' : view ? '' : '<button type="button" class="btn ghost small lf-btn" id="lifeBtn" title="' + esc(tip) + '">Roll with one</button>') + '</div>';
  }
  // Saved weekly bonus rolls (AccSaber mode): a second strip row with a pixel star per saved roll and a button
  // that spends one. Only shown before the day's daily, when the daily is the better way to roll.
  var STAR = ['....X....', '...XXX...', '...XXX...', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '..XXXXX..', '.XXX.XXX.', '.XX...XX.'];
  function bonusStar() {
    var r = '';
    STAR.forEach(function (row, y) {
      row.split('').forEach(function (c, x) {
        if (c !== 'X') return;
        var edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(function (d) { var rr = STAR[y + d[1]]; return !(rr && rr[x + d[0]] === 'X'); });
        r += '<rect x="' + x + '" y="' + y + '" width="1.02" height="1.02" fill="' + (edge ? '#7a5200' : (x === 4 && y === 2) || (x === 3 && y === 4) ? '#fff1b8' : '#ffc83d') + '"/>';
      });
    });
    return '<svg viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true">' + r + '</svg>';
  }
  function bonusHtml(p, view) {
    var n = p.accBonus || 0, stars = '';
    if (!n) return '';
    for (var i = 0; i < Math.min(n, 4); i++) stars += '<span class="lf-h lf-star">' + bonusStar() + '</span>';
    return '<div class="lf lf-next"><div class="lf-lbl"><b>' + (n > 1 ? 'Bonus rolls' : 'Bonus roll') + '</b><span class="lf-hearts" role="img" aria-label="' + n + ' weekly bonus roll' + (n > 1 ? 's' : '') + ' saved">' + stars + (n > 4 ? '<span class="lf-more">+' + (n - 4) + '</span>' : '') + '</span></div>' +
      (view ? '' : '<button type="button" class="btn ghost small lf-btn" id="bonusBtn" title="Roll your saved weekly bonus now. Finish a daily mission instead and it stays saved.">Use bonus</button>') + '</div>';
  }
  // Using a lifeline: the last full heart flashes, swells and bursts into its pixels, leaving the empty outline.
  function shatterHeart() {
    var hs = document.querySelectorAll('#turnPanel .lf-full'), full = hs[hs.length - 1];
    if (!full || !full.animate || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { if (full) full.remove(); return Promise.resolve(); }
    sfx.bad();
    full.animate([{ filter: 'brightness(1)', transform: 'scale(1)' }, { filter: 'brightness(2.4)', transform: 'scale(1.25)', offset: .6 }, { filter: 'brightness(2.4)', transform: 'scale(1.25)' }], { duration: 260, fill: 'forwards' });
    var slot = full.parentNode, box = slot.getBoundingClientRect(), u = box.width / 9, layer = document.createElement('span');
    layer.className = 'lf-burst'; slot.appendChild(layer);
    setTimeout(function () {
      full.style.visibility = 'hidden';
      HEART.forEach(function (row, y) {
        row.split('').forEach(function (c, x) {
          if (c !== 'X') return;
          var px = document.createElement('i');
          px.style.cssText = 'left:' + x * u + 'px;top:' + y * u + 'px;width:' + (u + .3) + 'px;height:' + (u + .3) + 'px;background:' + heartColor(x, y);
          layer.appendChild(px);
          var vx = (x - 4) * (9 + Math.random() * 9) + (Math.random() - .5) * 14, vy = -(28 + Math.random() * 34) + (y - 3) * 4, T = .75 + Math.random() * .25, k = [];
          for (var i = 0; i <= 8; i++) { var t = i / 8 * T; k.push({ transform: 'translate(' + vx * t + 'px,' + (vy * t + 150 * t * t) + 'px) rotate(' + vx * t * 4 + 'deg)', opacity: i < 5 ? 1 : 1 - (i - 4) / 4 }); }
          px.animate(k, { duration: T * 1000, fill: 'forwards' });
        });
      });
    }, 260);
    return wait(1150);
  }
  // Open AccSaber button icon: a crosshair (accuracy) in the button's text color with a dot in the theme accent.
  var ACC_MARK = '<svg class="acc-mark" viewBox="0 0 16 16" fill="none" stroke="var(--text)" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.2"/><circle cx="8" cy="8" r="1.6" fill="var(--accent)" stroke="none"/><path d="M8 .8v3M8 12.2v3M.8 8h3M12.2 8h3"/></svg>';
  // Coming back to the game while today's roll waits on a mission: check AccSaber quietly, and say so
  // only when the roll unlocked. At most once a minute (the server reads the public list every 3 minutes at most).
  // auto: the same look while the page just stays open, every minute (5 after two hours untouched), for players whose
  // AccSaber sign-in reads their own missions.
  var accBackAt = 0, lastUse = Date.now();
  function accOnReturn(auto) {
    auto = auto === true;   // also a focus listener, which passes its event
    if (typeof store === 'undefined' || !store) return;
    if (auto && (!store.accAuto || !store.accRead || store.accRead.own !== 'on' || document.visibilityState !== 'visible' || Date.now() - accBackAt < (Date.now() - lastUse > 7200000 ? 300000 : 60000))) return;
    var s = st(), p = me();
    if (store.mode !== 'live' || !s || !p || !(E.isAcc(s) || p.paused === 'bl') || animating || accChecking || Date.now() - accBackAt < 60000) return;
    var cr = E.canRoll(s, p.id), code = cr.bonus && p.rolledDay !== s.day ? 'mission' : cr.code, bonus0 = p.accBonus || 0, lives0 = E.lifeLeft(p);
    if (code !== 'mission' && (auto || code !== 'paused')) return;
    accBackAt = Date.now();
    // Like Check my missions, this counts as the player's own check, so the server sends no push for it (the auto one
    // does push: the player may be in the headset):
    // a weekly bonus or a lifeline back found here is told in the toast.
    (auto ? store.accAuto() : store.act('verify')).then(function found(r) {
      if (auto && !r) return;
      if (animating) { setTimeout(function () { found(r); }, 400); return; }   // a roll started meanwhile: let it land first
      s = st(); p = me() || p;
      var a = r && r.acc; renderAll();
      if (r && !a && code === 'paused' && !r.paused) { sfx.good(); toast('You\'re back in the clan. Roll the d4!', 'good'); return; }
      var wk = !!(a && a.bonus > bonus0), back = a && a.lifelines > lives0 ? ' Lifeline back: you have ' + a.lifelines + ' of ' + E.LIFELINES + '.' : '';
      // Still out of the clan: no "roll" toast, but a weekly bonus or a lifeline back still gets told.
      if (a && a.paused) { if (wk || back) { sfx.good(); toast(((wk ? 'Weekly mission found: bonus roll saved for when you\'re back in the clan.' : '') + back).trim(), 'good'); } return; }
      if (a && a.daily && p.rolledDay !== s.day) { sfx.good(); toast('Daily mission found. Roll the d4!' + (wk ? ' Weekly mission found too: bonus roll saved.' : '') + back, 'good'); }
      else if (a && a.canRoll && code === 'paused') { sfx.good(); toast('You\'re back in the clan. Roll the d4!', 'good'); }
      else if (wk) { sfx.good(); toast('Weekly mission found: bonus roll saved.' + back, 'good'); }
      else if (back) { sfx.good(); toast(back.trim(), 'good'); }
    }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { accOnReturn(); if (svgEl) applyNight(); } });
  window.addEventListener('focus', accOnReturn);
  // Map game: paused for leaving the BeatLeader clan, check whether it's back.
  function doBlCheck(btn) {
    btn.disabled = true; btn.textContent = 'Checking BeatLeader';
    track('check-blclan');
    store.act('verify').then(function (r) {
      renderAll();
      if (r && r.paused) toast('BeatLeader still doesn\'t show you in the clan. Add it back on beatleader.com, then check again.', '');
      else { sfx.good(); var bp = me(); toast('You\'re back in the clan.' + (bp && E.canRoll(st(), bp.id).ok ? ' Roll the d4!' : ''), 'good'); }
    }).catch(function (e) { renderAll(); fail(e); });
  }
  // AccSaber mode: look for a newly finished mission (the server reads AccSaber's leaderboard).
  function doAccCheck(btn) {
    // The toast is the only word of what the check found: the server skips the push for the player's own check.
    // Already rolled today, it can only find a weekly bonus or a lifeline back, so the toasts say that.
    // Also counts as rolled: a saved weekly bonus after the day's roll. A lost turn gets its own toasts.
    var s0 = st(), p0 = me(), c0 = p0 ? E.canRoll(s0, p0.id) : {}, skipDay = c0.code === 'skip', rolled = !!(p0 && (c0.code === 'rolled' || (c0.ok && c0.bonus && p0.rolledDay === s0.day))), lives0 = p0 ? E.lifeLeft(p0) : 0, bonus0 = p0 ? p0.accBonus || 0 : 0;
    var dailies = function () { var q = me(), a = q && q.acc, s1 = st(); return a && a.d === s1.day ? Math.max(0, (a.cur || 0) - (a.base || 0)) : 0; }, d0 = dailies();
    var wait = accWaitLeft();
    if (wait > 0) { toast('Not on AccSaber yet. Check again in ' + mmss(wait) + '.', ''); return; }   // the phone bar's button, or a stale tap
    // Nothing found: keep the note in the panel (roll: this check was for today's roll).
    var missed = function (roll) { accMiss = { at: Date.now(), key: accMissKey(), roll: roll }; renderAll(); };
    btn.disabled = true; btn.textContent = 'Checking AccSaber'; accChecking = true; accBackAt = Date.now();
    track('check-accsaber');
    store.act('verify').then(function (r) {
      var a = r && r.acc;
      accChecking = false; accMiss = null;
      renderAll();
      var wk = !!(a && a.bonus > bonus0), back = a && a.lifelines > lives0 ? ' Lifeline back: you have ' + a.lifelines + ' of ' + E.LIFELINES + '.' : '';
      var wkLine = wk ? ' Weekly mission found too: bonus roll saved.' : '';
      if (a && a.paused) toast('You\'re still not in the clan on AccSaber. AccSaber can take up to 10 minutes to update.' + (wk ? ' Weekly mission found: bonus roll saved for when you\'re back.' : '') + back, '');
      else if (a && skipDay) {
        if (wk) { sfx.good(); toast('Weekly mission found: bonus roll saved. It can\'t be used on a lost turn, so it waits for tomorrow.' + back, 'good'); }
        else if (back) { sfx.good(); toast('Daily mission found.' + back, 'good'); }
        else if (dailies() > d0) toast('Daily mission found. It doesn\'t unlock a roll on a lost turn.', '');
        else { toast('Nothing new on AccSaber yet.', ''); missed(false); }
      }
      else if (a && rolled) {
        if (wk) { sfx.good(); toast('Weekly mission found. Your bonus roll is saved' + (gateStuck(st(), me()) ? '. The gate is closed until tomorrow, so keep it for another day.' : ': roll it now or keep it for another day.') + back, 'good'); }
        else if (back) { sfx.good(); toast('Daily mission found.' + back, 'good'); }
        else if (dailies() > d0) { sfx.good(); toast('Daily mission found. You\'re at ' + a.lifelines + ' of ' + E.LIFELINES + ' lifelines, so there\'s nothing to earn back today.', 'good'); }
        else { toast('Nothing new on AccSaber yet.', ''); missed(false); }
      }
      else if (a && a.daily) { sfx.good(); toast('Daily mission found. Roll the d4!' + wkLine + back, 'good'); }
      else if (a && a.canRoll && !a.bonus) { sfx.good(); toast('You can roll. Roll the d4!' + back, 'good'); }
      else if (wk) { sfx.good(); toast('Weekly mission found: bonus roll saved. No finished daily mission yet' + (gateStuck(st(), me()) ? ', and the gate is closed until tomorrow, so keep it for another day.' : ', so roll the bonus now or keep it and do a daily.'), 'good'); }
      else { toast((store.accRead && store.accRead.down && !accFast() ? 'AccSaber isn\'t answering right now.' : 'Not on AccSaber yet.') + (a && a.bonus ? ' Your weekly bonus roll is still saved.' : ''), ''); if (a) missed(true); }
    }).catch(function (e) { accChecking = false; renderAll(); fail(e); });
  }
  function celebrateClear(cleared) {
    sfx.good();
    cleared.forEach(function (t) { var a = document.querySelector('.task[data-task="' + t.id + '"]'); if (a) { a.setAttribute('data-stamp', 'Cleared'); a.classList.add('cleared'); } });
    animating = true;
    var ids = cleared.map(function (t) { return t.id; });
    var evs = st().events.filter(function (e) { return e.t === 'cleared' && e.pid === store.me && ids.indexOf(e.task) >= 0; });
    setTimeout(function () {
      (evs.length ? revealScores(evs) : Promise.resolve()).then(function () {
        animating = false; renderAll();
        var nx = E.canRoll(st(), store.me), then = nx.ok ? 'You can roll again.' : nx.code === 'skip' ? 'You sit out your next turn.' : nx.code === 'task' ? 'One more map to go.' : 'Next roll tomorrow.';
        toast((cleared.length > 1 ? 'Maps cleared. ' : 'Map cleared! ') + then, 'good');
      });
    }, 700);
  }

  // ---- score reveal ------------------------------------------------------------------------
  // Your cleared map, big: the cover, the accuracy counting up, then the rank letter slams down.
  // Shown once per clear (and again for a new personal best), remembered in this browser and on the account.
  // A "seen once" flag changed: the account keeps a copy so the player's other devices don't show it again.
  function shareSeen(k, now) { if (store && store.shareSeen) store.shareSeen(k, now); }
  // `on`: only the first-visit mark (nothing shown), kept on this device; off: something was shown, share it.
  function seenBase(k, on) { if (store && store.seenBase) store.seenBase(k, on); }
  function revKey() { return 'cg.rev.' + st().id; }
  function revRead() { try { return JSON.parse(localStorage.getItem(revKey()) || 'null'); } catch (e) { return null; } }
  function revWrite(r, base) { try { localStorage.setItem(revKey(), JSON.stringify(r)); } catch (e) {} seenBase(revKey(), !!base); if (!base) shareSeen(revKey()); }
  function pendingReveals() {
    var s = st(), mine = me(); if (!s || !mine) return [];
    var list = s.events.filter(function (e) { return e.t === 'cleared' && e.pid === mine.id; });
    var r = revRead();
    if (!r) { r = { id: 0, imp: 0 }; list.forEach(function (e) { r.id = Math.max(r.id, e.id); r.imp = Math.max(r.imp, (e.proof && e.proof.improvedAt) || 0); }); revWrite(r, true); return []; }
    return list.filter(function (e) { return e.id > r.id || ((e.proof && e.proof.improvedAt) || 0) > r.imp; });
  }
  function markRevealed(evs) {
    var r = revRead() || { id: 0, imp: 0 };
    evs.forEach(function (e) { r.id = Math.max(r.id, e.id); r.imp = Math.max(r.imp, (e.proof && e.proof.improvedAt) || 0); });
    revWrite(r);
  }
  function revealScores(evs) {
    markRevealed(evs);
    return evs.reduce(function (ch, e) { return ch.then(function () { return showScore(e); }); }, Promise.resolve());
  }
  // Every so often two tokens sharing a space get into a scuffle (never once they've finished). Never while anything else is
  // happening on the board, and never for reduced motion. ?scuffle=1 speeds it up for testing.
  var scuffleFast = /[?&]scuffle=1\b/.test(location.search);
  function scuffleSoon() { setTimeout(scuffle, scuffleFast ? 2600 : 10000 + Math.random() * 10000); }
  function scuffle() {
    scuffleSoon();
    if (!svgEl || animating || replaying || overlayOpen() || X.still() || document.visibilityState !== 'visible') return;
    var zone = document.querySelector('.board-zone');
    if (zone && /\b(busy|prelaunch|replaying)\b/.test(zone.className)) return;
    if (!$('spacePop').hidden || !$('rxPop').hidden || (cam && cam.raf)) return;
    var s = st(); if (!s || !s.order) return;
    var pos = R.layoutTokens(s, null, store.me), groups = {}, where = {};
    s.order.forEach(function (pid) {
      var p = s.players[pid], L = pos[pid]; if (!p || !p.route || p.finished || !L || L.n < 2 || L.hidden) return;   // finished players are done fighting; tucked into a pile: not visible
      var xy = R.tokenXY(s, p), key = Math.round(xy.x) + ',' + Math.round(xy.y);
      (groups[key] = groups[key] || []).push(pid); where[pid] = key;
    });
    var keys = Object.keys(groups).filter(function (k) { return groups[k].length > 1; });
    if (!keys.length) return;
    var a = null, b = null, kind = Math.random() < .25 ? 'knock' : 'shove';
    // a fresh overtake on a shared space is the likeliest grudge match
    var since = Date.now() - 48 * 3600e3, grudges = [];
    (s.events || []).forEach(function (e) {
      if (e.t !== 'pass' || !e.pid || new Date(e.at).getTime() < since || !where[e.pid]) return;
      E.passedOver(s, e).forEach(function (q) { if (where[q] === where[e.pid]) grudges.push([e.pid, q]); });
    });
    if (grudges.length && Math.random() < .6) {
      var gm = grudges[Math.floor(Math.random() * grudges.length)]; a = gm[0]; b = gm[1];
      if (Math.random() < .5) kind = 'knock';
    } else {
      var g = groups[keys[Math.floor(Math.random() * keys.length)]];
      a = g[Math.floor(Math.random() * g.length)];
      g.forEach(function (q) {
        if (q === a) return;
        var d = Math.pow(pos[q].x - pos[a].x, 2) + Math.pow(pos[q].y - pos[a].y, 2);
        if (b === null || d < Math.pow(pos[b].x - pos[a].x, 2) + Math.pow(pos[b].y - pos[a].y, 2)) b = q;
      });
    }
    if (!a || !b || !pos[a] || !pos[b]) return;
    var lead = X.flair(s).crown, crown = (lead === a || lead === b) && Math.random() < .35 ? lead : null;
    FX.scuffle(svgEl, { pid: a, x: pos[a].x, y: pos[a].y, r: pos[a].r }, { pid: b, x: pos[b].x, y: pos[b].y, r: pos[b].r }, { kind: kind, crown: crown, small: isPhone() });
  }
  function overlayOpen() { return !$('modal').hidden || !$('scoreOverlay').hidden || !$('cardOverlay').hidden || !$('winOverlay').hidden || !$('hostDrawer').hidden || statsOpen() || replaying; }
  function showScore(ev) {
    return new Promise(function (resolve) {
      var pr = ev.proof || {}, key = (ev.bsr || [])[0] || '', gr = X.grade(pr.acc), improved = pr.firstAcc != null && pr.improvedAt;
      var diff = pr.diff ? E.diffLabel(pr.diff, pr.mode) : '';
      var note = improved ? 'Up from ' + (pr.firstAcc * 100).toFixed(2) + '%' : pr.by === 'host' ? 'Approved by the host' : '';
      var ov = $('scoreOverlay'), card = $('scoreCard');
      card.innerHTML = '<div class="sc-bg"></div><div class="sc-in"><div class="sc-k">' + (improved ? 'New personal best' : 'Map cleared') + '</div>' +
        '<img class="sc-cover" alt=""><div class="sc-song">!bsr ' + esc(key) + '</div><div class="sc-meta"></div>' + (diff ? '<span class="sc-diff">' + esc(diff) + '</span>' : '') +
        '<div class="sc-row">' + (gr ? '<div class="sc-acc"><span id="scNum">' + (improved ? (pr.firstAcc * 100).toFixed(2) : '0.00') + '</span><small>%</small></div><div class="sc-grade ' + gr.cls + '" id="scGrade" hidden>' + gr.g + '</div>' : '<div class="sc-host" aria-hidden="true">\u2705</div>') + '</div>' +
        '<div class="sc-note">' + esc(note) + '</div><div class="sc-actions"><button type="button" class="btn" id="scOk">Continue</button><button type="button" class="btn ghost" id="scShare">Share it</button></div></div>';
      card.setAttribute('aria-label', improved ? 'New personal best' : 'Map cleared');
      ov.hidden = false; track('score-reveal');
      S.map(key).then(function (m) {
        var c = card.querySelector('.sc-cover'); if (m.cover) { c.src = m.cover; card.querySelector('.sc-bg').style.backgroundImage = 'url("' + m.cover.replace(/"/g, '') + '")'; }
        card.querySelector('.sc-song').textContent = m.name + (m.sub ? ' ' + m.sub : '');
        card.querySelector('.sc-meta').textContent = [m.author, m.mapper ? 'mapped by ' + m.mapper : ''].filter(Boolean).join(', ');
      }, function () {});
      var num = $('scNum'), done = false;
      function slam() {
        var g = $('scGrade'); if (!g || done) return; done = true;
        num.textContent = (pr.acc * 100).toFixed(2);
        g.hidden = false; void g.offsetWidth; g.classList.add('go');
        if (gr.g === 'SS') { sfx.win(); confettiBurst(); } else sfx.good();
      }
      if (gr) {
        var from = improved ? pr.firstAcc * 100 : 0, to = pr.acc * 100, t0 = 0, lastTick = 0, D = X.still() ? 0 : 1300;
        setTimeout(function () {
          if (!D) return slam();
          requestAnimationFrame(function step(t) {
            if (!t0) t0 = t;
            var k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3), v = from + (to - from) * e;
            if (!done) num.textContent = v.toFixed(2);
            if (v - lastTick > 6) { lastTick = v; blip(300 + v * 6, .04, 'square', .025); }
            if (k < 1 && !done) requestAnimationFrame(step); else slam();
          });
        }, 450);
      } else sfx.good();
      var ok = $('scOk'); setTimeout(function () { ok.focus(); }, 60);
      function close() { done = true; ov.hidden = true; document.removeEventListener('keydown', key2); resolve(); }
      function key2(e) { if (e.key === 'Escape' && $('modal').hidden) { e.preventDefault(); close(); } }
      ok.onclick = close; document.addEventListener('keydown', key2);
      $('scShare').onclick = function () { slam(); openShare(ev); };
    });
  }
  // New clears that showed up on their own (the server checks BeatLeader every 15 minutes).
  function checkNewClears() {
    if (animating || overlayOpen()) return;
    var pend = pendingReveals(); if (!pend.length) return;
    animating = true;
    revealScores(pend).then(function () { animating = false; renderAll(); });
  }

  // ---- badges ----------------------------------------------------------------------------------
  function badgeNotice(p, list) {
    var k = 'cg.badges.' + st().id + '.' + p.id, had = null;
    try { had = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) {}
    // The seen list only grows: a badge that drops off and comes back later isn't announced again.
    var ids = (had || []).slice(); list.forEach(function (b) { if (ids.indexOf(b.id) < 0) ids.push(b.id); });
    try { localStorage.setItem(k, JSON.stringify(ids)); } catch (e) {}
    if (!had) { seenBase(k, true); return; }
    if (ids.length > had.length) { seenBase(k, false); shareSeen(k); }
    var fresh = list.filter(function (b) { return had.indexOf(b.id) < 0; });
    if (!fresh.length) return;
    // Two badges earned at once (First Out and Risk Taker on one roll) each get their toast, one after the other.
    fresh.forEach(function (b, i) {
      setTimeout(function show() {
        // What the player just did gets its answer first; the badge waits for that toast to go.
        if (toastEnd > Date.now()) { setTimeout(show, toastEnd - Date.now() + 150); return; }
        sfx.good(); toast('\uD83C\uDFC5 New badge: ' + b.icon + ' ' + b.name + '. ' + b.desc + '.', 'badge-toast'); track('badge-' + b.id);
      }, 400 + i * 4000);
    });
  }

  // Every badge with what it's for. Earned ones (for this player) light up; the rest show how to get them.
  // Everyone in a pile of tokens, from tapping the pile or its "+N" badge.
  function openPile(key) {
    var s = st(), L = R.layoutTokens(s, null, store.me), pod = key === 'podium', ids = s.order.filter(function (pid) { return L[pid] && L[pid].pile === key; });
    if (!ids.length) return;
    closeSpace();
    if (pod) ids.sort(function (a, b) { return s.players[a].finished.place - s.players[b].finished.place; });
    var p0 = s.players[ids[0]], tid = p0.pos >= 0 ? E.routeOf(s, p0)[p0.pos] : null, sp = tid ? s.board.spaces[tid] : null;
    var rank = {}; (s.status === 'finished' && s.final ? s.final : E.ranking(s)).forEach(function (r) { rank[r.pid] = r; });
    var on = onlineMap();
    track('pile');
    modal(pod ? ids.length + (ids.length === 1 ? ' player ' : ' players ') + fw().did : ids.length + ' players here', '<p class="lede">' + (pod ? 'In the order they finished. Tap a name for their game.' : sp ? esc(R.label(sp, theme())) : 'At the start, waiting for their first roll.') + '</p><ul class="pile-list">' +
      ids.map(function (pid) {
        var p = s.players[pid], r = rank[pid];
        return '<li><button type="button" data-pile-pid="' + esc(pid) + '"' + (pid === store.me ? ' class="me"' : '') + '><span class="ava-wrap' + (on[pid] ? ' online' : '') + '">' + avatarHtml(p, 'ava') + '</span><b>' + esc(p.name) + (pid === store.me ? ' <i>(you)</i>' : '') + '</b>' +
          '<span class="chip ' + (p.route === 'riskier' ? 'risk' : 'long') + '">' + (p.route === 'riskier' ? 'Riskier' : 'Longer') + '</span>' + (pod || r ? '<span class="pl-place">' + ordinal(pod ? p.finished.place : r.place) + '</span>' : '') + '</button></li>';
      }).join('') + '</ul>', null, { cls: 'pile', focusClose: true });
  }
  function pingToken(pid) {
    var tok = svgEl && svgEl.querySelector('.tok[data-pid="' + cssq(pid) + '"]');
    if (tok && tok.classList.contains('piled')) { openPile(tok.getAttribute('data-pile')); return; }   // tucked under a "+N"
    if (tok) { tok.classList.remove('ping'); void tok.getBBox(); tok.classList.add('ping'); $('boardWrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  }
  // ---- player card: one player's game in numbers, worked out from the game log ----
  function playerStats(s, pid) {
    var p = s.players[pid], r = E.routeOf(s, p), last = Math.max(0, r.length - 1), t = E.tallyOf(s, pid), pos = t ? t.pos : -1;
    // start from the running totals for moments already trimmed from the log
    var o = t ? { missions: t.missions || 0, weeklies: t.weeklies || 0, lifeUsed: t.lifeUsed || 0, rolls: t.rolls, total: t.total, clears: t.clears, accs: [], accSum: t.accSum, accN: t.accN, best: t.best, lost: t.lost, gained: t.gained, cards: t.cards, turnsLost: t.turnsLost, passed: t.passed, passedBy: t.passedBy }
      : { missions: 0, weeklies: 0, lifeUsed: 0, rolls: 0, total: 0, clears: 0, accs: [], accSum: 0, accN: 0, best: null, lost: 0, gained: 0, cards: 0, turnsLost: 0, passed: 0, passedBy: 0 };
    s.events.forEach(function (e) {
      if (e.t === 'pass' && E.passedOver(s, e).indexOf(pid) >= 0) o.passedBy++;
      if (e.pid !== pid) return;
      switch (e.t) {
        case 'roll': o.rolls++; o.total += e.n; if (e.lifeline) o.lifeUsed++; pos = Math.min(last, (e.from == null ? pos : e.from) + e.n); break;
        case 'move': if (e.n < 0) o.lost += Math.min(-e.n, Math.max(0, (e.from == null ? pos : e.from) + 1)); else o.gained += e.n; pos = e.to; break;
        case 'warp': { var a = r.indexOf(e.space), b = r.indexOf(e.to); if (a >= 0 && b >= 0) { if (b < a) o.lost += a - b; else o.gained += b - a; pos = b; } break; }
        case 'start': o.lost += Math.max(0, pos + 1); pos = -1; break;
        case 'host-move': pos = e.to; break;
        case 'host-reset': pos = -1; break;
        case 'card': o.cards++; break;
        case 'lost-turn': o.turnsLost++; break;
        case 'pass': o.passed += E.passedOver(s, e).length; break;
        case 'mission': o.missions++; break;
        case 'weekly': o.weeklies++; break;
        case 'cleared':
          o.clears++;
          if (e.proof && e.proof.acc) { o.accs.push(e.proof.acc); if (!o.best || e.proof.acc > o.best.acc) o.best = { acc: e.proof.acc, key: (e.bsr || [])[0], diff: e.proof.diff || '', mode: e.proof.mode }; }
          break;
      }
    });
    o.avgRoll = o.rolls ? o.total / o.rolls : 0;
    var accN = o.accN + o.accs.length, accSum = o.accSum + o.accs.reduce(function (x, y) { return x + y; }, 0);
    o.avgAcc = accN ? accSum / accN : 0; o.accCount = accN;
    return o;
  }
  function openPlayer(pid) {
    var s = st(), p = s.players[pid]; if (!p) return;
    var o = playerStats(s, pid), rank = (s.status === 'finished' && s.final ? s.final : E.ranking(s)).filter(function (x) { return x.pid === pid; })[0];
    var luck = !o.rolls ? 'No rolls yet' : o.avgRoll >= 2.8 ? 'Lucky' : o.avgRoll <= 2.2 ? 'Unlucky' : 'Right on average';
    var tile = function (v, k, sub) { return '<div class="pc-tile"><b>' + v + '</b><span>' + k + '</span>' + (sub ? '<i>' + sub + '</i>' : '') + '</div>'; };
    var song = o.best && o.best.key ? songFor(o.best.key) : null, list = X.badgesFor(s)[pid] || [];
    // Lifelines spent for good (LIFELINES - left) is a floor for used: rolls trimmed before the tally counted them
    // (before Dec 2 2026) are missing from lifeUsed. Back = used minus spent for good.
    var lifeUsed = Math.max(o.lifeUsed, E.LIFELINES - E.lifeLeft(p)), lifeBack = lifeUsed - (E.LIFELINES - E.lifeLeft(p));
    var where = p.finished ? fw().Did + ' on day ' + p.finished.day : !p.route ? 'No route yet' : rank ? spacesLeft(rank.left) + ' to go' : '';
    track('player-card');
    modal(p.name,
      '<div class="pc-head" style="--c:' + R.playerColor(s, pid) + '">' + avatarHtml(p, 'pc-ava') + '<div><div class="pc-place">' + (rank && p.route ? ordinal(rank.place) + ' place' : 'Signed up') + '</div>' +
      '<div class="pc-where">' + esc(where) + (p.route ? ' · ' + esc(s.board.routeInfo[p.route].name) : '') + '</div></div></div>' +
      '<div class="pc-grid">' +
      (E.isAcc(s)
        ? tile(o.missions, 'Days with a daily', 'at least one mission done') +
          tile(E.lifeLeft(p) + ' of ' + E.LIFELINES, 'Lifelines left', lifeUsed ? lifeUsed + ' used' + (lifeBack ? ', ' + lifeBack + ' back' : '') : 'none used yet') +
          // Used = earned minus still saved: a weekly roll is the only thing that spends one, so this holds even
          // after old moments are trimmed from the log (the tally keeps the earned count).
          tile(Math.max(0, o.weeklies - (p.accBonus || 0)) + ' / ' + o.weeklies, 'Weekly bonus rolls', 'used / earned')
        : tile(o.clears, 'Maps cleared') +
          tile(o.accCount ? (o.avgAcc * 100).toFixed(2) + '%' : '–', 'Average accuracy') +
          tile(o.best ? (o.best.acc * 100).toFixed(2) + '%' : '–', 'Highest accuracy', o.best ? esc((song && song.name) || ('!bsr ' + o.best.key)) + (o.best.diff ? ' · ' + esc(E.diffLabel(o.best.diff, o.best.mode)) : '') : '')) +
      tile(o.rolls ? o.avgRoll.toFixed(2) : '–', 'Average roll', esc(luck) + (o.rolls ? ' \u00b7 ' + o.rolls + ' roll' + (o.rolls === 1 ? '' : 's') + ', 2.50 is average' : '')) +
      tile(o.lost, 'Spaces lost', 'to setbacks') +
      tile(o.gained, 'Spaces gained', 'from boosts and shortcuts') +
      tile(o.cards, 'Cards drawn') +
      tile(o.passed + ' / ' + o.passedBy, 'Passed / passed by') +
      (o.turnsLost ? tile(o.turnsLost, 'Turns lost') : '') +
      '</div>' +
      (list.length ? '<div class="pc-badges"><span>Badges</span>' + list.map(function (b) { return '<button type="button" class="badge" data-badges="' + esc(pid) + '" title="' + esc(b.name + ': ' + b.desc) + '"><i aria-hidden="true">' + b.icon + '</i> ' + esc(b.name) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="row" style="margin-top:14px">' + (p.route ? '<button type="button" class="btn ghost" data-pcard-board="' + esc(pid) + '">Show on the board</button>' : '') +
      (profile(p) ? '<a class="btn ghost" href="' + profile(p).url + '" target="_blank" rel="noopener">' + profile(p).site + ' profile</a>' : '') + '</div>',
      null, { cls: 'pcard', focusClose: true });
  }
  // Confetti behind a card: the Hall of fame spotlight and the Game over popup. Same scatter every time.
  function confettiBits() {
    var seed = 7, rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }, bits = '';
    for (var c = 0; c < 40; c++) { var x = rnd() * 100, y = rnd() * 80, w = 4 + rnd() * 4, h = 8 + rnd() * 6, op = .45 + rnd() * .45, rot = Math.round(rnd() * 180); bits += '<rect x="' + x.toFixed(1) + '%" y="' + y.toFixed(1) + '%" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5" fill="' + ['#f2c046', '#e8792a', '#8cc152', '#cfd6df', '#ff8a65'][c % 5] + '" opacity="' + op.toFixed(2) + '" style="transform:rotate(' + rot + 'deg)"/>'; }
    return '<svg class="hf-conf" width="100%" height="100%" aria-hidden="true">' + bits + '</svg>';
  }
  // ---- hall of fame: every finished game in this clan, and the all-time table ----
  function openHall() {
    var hall = (store.hall || []).slice().reverse(), totals = E.hallTotals(store.hall || []).slice(0, 10);
    track('hall-of-fame');
    var MC = ['#f2c046', '#cfd6df', '#d08a4e'], ORD = ['1st', '2nd', '3rd'], medal = ['🥇', '🥈', '🥉'];
    var ava = function (t, cls) { return t.avatar ? '<img class="' + cls + '" src="' + esc(R.pic(t.avatar)) + '" alt="" onerror="this.outerHTML=\'<span class=&quot;' + cls + '&quot;>' + esc(R.initials(t.name)) + '</span>\'">' : '<span class="' + cls + '">' + esc(R.initials(t.name)) + '</span>'; };
    var when = function (ts) { return ts ? new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
    var rm = function (g) { return store.isHost ? '<button type="button" class="btn small link hf-rm" data-hallrm="' + esc(g.id) + '">Remove</button>' : ''; };
    // Each game in the hall keeps its own finish words (its saved theme), not the current game's.
    var did = function (t, g) { return t.escaped ? fw(g.themeId).Did + ' day ' + t.day : t.left + ' to go'; };
    // The newest game in the spotlight: its top 3 in laurels, the winner in the middle, confetti behind.
    var spot = function (g) {
      var laurel = function (col) {
        var l = '';
        for (var k = 0; k < 8; k++) { var a = 115 + k * 17, r = a * Math.PI / 180, lx = (50 + 43 * Math.cos(r)).toFixed(1), ly = (50 + 43 * Math.sin(r)).toFixed(1), rx = (100 - lx).toFixed(1);
          l += '<ellipse cx="' + lx + '" cy="' + ly + '" rx="7.5" ry="3.6" transform="rotate(' + (a + 70) + ' ' + lx + ' ' + ly + ')" fill="' + col + '"/><ellipse cx="' + rx + '" cy="' + ly + '" rx="7.5" ry="3.6" transform="rotate(' + (-(a + 70)) + ' ' + rx + ' ' + ly + ')" fill="' + col + '"/>'; }
        return '<svg class="hf-lau" viewBox="0 0 100 100" aria-hidden="true">' + l + '</svg>';
      };
      var crown = '<svg class="hf-crown" viewBox="0 0 30 21" aria-hidden="true"><path d="M2 19 L1 5 L8.5 11 L15 1 L21.5 11 L29 5 L28 19 Z" fill="#f2c046" stroke="#a9781a" stroke-width="1.2" stroke-linejoin="round"/><circle cx="15" cy="13" r="2" fill="#e8792a"/></svg>';
      var card = function (t, i) {
        var pl = Math.min(2, Math.max(0, (t.place || i + 1) - 1));   // tied players share a place
        return '<div class="hf-tc hf-c' + (i + 1) + '" style="--m:' + MC[pl] + '"><div class="hf-lw">' + laurel(i ? MC[pl] : '#8cc152') + (i ? '' : crown) + ava(t, 'hf-sa') + '</div>' +
          '<span class="hf-pl">' + ORD[pl] + '</span><b>' + esc(t.name) + '</b><span class="hf-dy">' + esc(did(t, g)) + '</span></div>';
      };
      var top = g.top || [], order = [1, 0, 2].filter(function (i) { return top[i]; });
      var out = (g.all || []).filter(function (r) { return r.escaped; }).length;
      return '<div class="hf-spot">' + confettiBits() +
        '<div class="hf-kick">' + esc(g.title) + ' · ' + esc(when(g.endedAt)) + rm(g) + '</div>' +
        '<div class="hf-trio">' + order.map(function (i) { return card(top[i], i); }).join('') + '</div>' +
      (top.length > 3 ? '<div class="hf-also">Also on the podium: ' + top.slice(3).map(function (t) { return '<b>' + esc(t.name) + '</b> (' + ordinal(t.place) + ')'; }).join(', ') + '</div>' : '') +
        '<div class="hf-stats"><span><b>' + g.days + '</b>day' + (g.days === 1 ? '' : 's') + '</span><span><b>' + g.players + '</b>player' + (g.players === 1 ? '' : 's') + '</span><span><b>' + out + '</b>' + fw(g.themeId).did + '</span></div></div>';
    };
    // Older games keep the small card until they get their own look.
    var older = function (g) {
      return '<div class="hf-game"><div class="hf-gh"><b>' + esc(g.title) + '</b><span>' + esc(when(g.endedAt)) + ' · ' + g.days + ' day' + (g.days === 1 ? '' : 's') + ' · ' + g.players + ' player' + (g.players === 1 ? '' : 's') + rm(g) + '</span></div>' +
        '<ol class="hf-pod">' + g.top.map(function (t, i) { var pl = Math.min(2, Math.max(0, (t.place || i + 1) - 1)); return '<li class="p' + (pl + 1) + '"><span class="hf-m">' + medal[pl] + '</span>' + ava(t, 'hf-ava') + '<b>' + esc(t.name) + '</b><span>' + esc(did(t, g)) + '</span></li>'; }).join('') + '</ol></div>';
    };
    var html = !hall.length ? '<p class="lede">No game has finished yet. The first winner goes up here.</p>' :
      spot(hall[0]) + (hall.length > 1 ? '<h3 class="hw-h">Earlier games</h3><div class="hf-games">' + hall.slice(1).map(older).join('') + '</div>' : '') +
      '<h3 class="hw-h">All time</h3><table class="hf-table"><thead><tr><th>Player</th><th>Wins</th><th>Podiums</th><th>' + fw().Col + '</th><th>Games</th></tr></thead><tbody>' +
      totals.map(function (t, i) { return '<tr class="' + (i < 3 ? 'hf-t' + (i + 1) : '') + (t.pid === store.me ? ' me' : '') + '"><td><span class="hf-who"><span class="hf-rank' + (i < 3 ? ' g' + (i + 1) : '') + '">' + (i + 1) + '</span>' + ava(t, 'hf-tava') + '<span>' + esc(t.name) + '</span></span></td><td>' + t.wins + '</td><td>' + t.podiums + '</td><td>' + t.escapes + '</td><td>' + t.games + '</td></tr>'; }).join('') + '</tbody></table>';
    modal('🏆 Hall of fame', html, function (body) { confettiFall(body.querySelector('.hf-spot')); }, { cls: 'hall', focusClose: true });
  }
  // The confetti drifts down the card for as long as the popup is open: each piece falls from
  // above the card to below it, swaying and turning, on its own speed and start so they never move in step.
  // `slow` stretches the fall on a tall card, so a long list of players doesn't speed it up.
  function confettiFall(box, slow) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!box || !box.animate) return;
    var h = box.getBoundingClientRect().height, k = slow ? Math.max(1, h / 450) : 1;
    Array.prototype.forEach.call(box.querySelectorAll('rect'), function (el, i) {
      var rot = parseFloat((el.style.transform.match(/-?[\d.]+/) || [0])[0]) || 0;
      var y = parseFloat(el.getAttribute('y')) / 100 * h, dur = (5000 + (i * 37 % 40) * 100) * k, sway = 6 + i * 13 % 10;
      el.animate([
        { transform: 'translate(0,' + (-y - 20) + 'px) rotate(' + rot + 'deg)' },
        { transform: 'translate(' + sway + 'px,' + ((h + 20) / 2 - y) + 'px) rotate(' + (rot + 180) + 'deg)' },
        { transform: 'translate(0,' + (h + 20 - y) + 'px) rotate(' + (rot + 360) + 'deg)' }
      ], { duration: dur, delay: -(i * 530 * k % dur), iterations: Infinity, easing: 'linear' });
    });
  }
  function openBadges(pid) {
    var s = st(), p = s.players[pid], have = {}, list = X.badgesFor(s)[pid] || [];
    list.forEach(function (b) { have[b.id] = 1; });
    track('badges');
    var rows = X.badgeList(s).slice().sort(function (a, b) { return (have[b.id] || 0) - (have[a.id] || 0); }).map(function (b) {
      var holders = s.order.filter(function (q) { return (X.badgesFor(s)[q] || []).some(function (x) { return x.id === b.id; }); }).map(function (q) { return s.players[q].name; });
      return '<li class="bg-row' + (have[b.id] ? ' got' : '') + '"><span class="bg-ic" aria-hidden="true">' + b.icon + '</span><span><b>' + esc(b.name) + '</b>' + (have[b.id] ? ' <span class="bg-got">Earned</span>' : '') +
        '<span class="bg-desc">' + esc(b.desc) + '</span>' + (holders.length ? '<span class="bg-who">' + esc(holders.length > 4 ? holders.slice(0, 4).join(', ') + ' and ' + (holders.length - 4) + ' more' : holders.join(', ')) + '</span>' : '') + '</span></li>';
    }).join('');
    modal(p ? (p.id === store.me ? 'Your badges' : p.name + '\'s badges') : 'Badges', '<p class="lede">' + (p ? list.length + ' of ' + X.badgeList(s).length + ' earned. ' : '') + 'Badges come from what happens on the board and in your scores. They don\'t change the rules.</p><ul class="bg-list">' + rows + '</ul>');
  }

  // ---- share a moment ----------------------------------------------------------------------------
  function shareSpec(ev) {
    var s = st(), t = theme(), p = s.players[ev.pid] || {}, sp = ev.space ? s.board.spaces[ev.space] : null, kind = sp && sp.kind && t.kinds[sp.kind];
    var o = { theme: t, player: { name: p.name || '', avatar: R.pic(p.avatar), color: R.playerColor(s, ev.pid) }, foot: 'Day ' + ev.day + (p.route ? ' \u00b7 ' + s.board.routeInfo[p.route].name : ''), badges: (X.badgesFor(s)[ev.pid] || []).map(function (b) { return b.icon; }) };
    var pr = ev.proof || {};
    if (ev.t === 'cleared') {
      var gr = X.grade(pr.acc); o.kicker = pr.firstAcc != null ? 'New personal best' : 'Map cleared'; o.headline = pr.acc ? (pr.acc * 100).toFixed(2) + '%' : 'Cleared'; o.grade = gr ? gr.g : null;
      return S.map((ev.bsr || [])[0]).then(function (m) { o.sub = m.name + (pr.diff ? ' \u00b7 ' + E.diffLabel(pr.diff, pr.mode) : ''); o.cover = m.cover; return o; }, function () { o.sub = '!bsr ' + (ev.bsr || [])[0]; return o; });
    }
    if (ev.t === 'weekly') { o.kicker = 'AccSaber'; o.headline = 'Weekly mission done'; o.sub = 'Bonus roll earned'; return Promise.resolve(o); }
    if (ev.t === 'lifeline-back') { o.kicker = 'AccSaber'; o.headline = ev.refund ? 'Daily done' : 'Both dailies done'; o.sub = ev.refund ? 'Lifeline given back' : 'A lifeline back'; return Promise.resolve(o); }
    if (ev.t === 'escaped') { o.kicker = 'The ' + t.goal; o.headline = t.words.escaped; o.sub = ordinal(ev.place) + ' place on day ' + ev.day; }
    else if (ev.t === 'pass') { o.kicker = 'Overtake'; o.headline = 'Passed ' + E.passedOver(s, ev).map(function (q) { return s.players[q].name; }).join(' & '); var at = posAt(s, ev); o.sub = spacesLeft(at != null ? E.routeOf(s, p).length - 1 - at : E.remaining(s, p)) + ' to go'; }
    else if (ev.t === 'start') { o.kicker = 'Ouch'; o.headline = 'Back to the start'; o.sub = kind ? kind.title : ''; }
    else if (ev.t === 'warp') { var fwd = sp && sp.kind === 'swim'; o.kicker = fwd ? 'Lucky break' : 'Swept away'; o.headline = fwd ? 'Carried ahead' : 'Carried away'; o.sub = 'Now at ' + spaceName(s.board.spaces[ev.to]); }
    else if (ev.t === 'move') { o.kicker = ev.n > 0 ? 'Boost' : 'Setback'; o.headline = ev.n > 0 ? 'Jumped ahead ' + ev.n : 'Pushed back ' + (-ev.n); o.sub = kind ? kind.title : ''; }
    else if (ev.t === 'card') { var cd = E.cardById(s, ev.card); var ck = t.card[cd && cd.cls] || 'Card'; o.kicker = /card$/i.test(ck) ? ck : ck + ' card'; o.headline = cd ? cd.title : 'A card'; o.sub = cd ? C.cardEffectText(cd, E.isAcc(s)) : ''; if (cd && R.isImg(cd.art) && /^https:|^img\//.test(cd.art)) o.cover = cd.art; }
    return Promise.resolve(o);
  }
  // Where a player stood right after an old moment (from the moves logged up to it), so a share
  // card from day 2 shows day 2's count, not today's. Null when the log no longer goes back that far.
  function posAt(s, ev) {
    var r = E.routeOf(s, s.players[ev.pid]);
    for (var i = s.events.length - 1; i >= 0; i--) {
      var e = s.events[i]; if (e.id > ev.id || e.pid !== ev.pid) continue;
      if (e.t === 'land' && e.space) return r.indexOf(e.space);
      if (e.t === 'move' && e.to != null) return e.to;
      if (e.t === 'warp' && e.to) return r.indexOf(e.to);
      if (e.t === 'start') return -1;
    }
    return null;
  }
  function openShare(ev) {
    track('share-' + ev.t);
    modal('Share this moment', '<p class="lede">A picture of it for your clan Discord.</p><div id="shBox"><p class="why">Drawing the picture</p></div>', function (body) {
      shareSpec(ev).then(X.shareCard).then(function (blob) {
        var url = URL.createObjectURL(blob), name = gameName().replace(/[^A-Za-z0-9]+/g, '-') + '-' + ev.t + '-day-' + ev.day + '.png';
        var file = window.File ? new File([blob], name, { type: 'image/png' }) : null;
        var canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
        var canCopy = !!(navigator.clipboard && window.ClipboardItem);
        body.querySelector('#shBox').innerHTML = '<img class="share-img" src="' + url + '" alt="Picture of this moment">' +
          '<div class="row" style="margin-top:12px">' + (canShare ? '<button type="button" class="btn" id="shShare">Share</button>' : '') + (canCopy ? '<button type="button" class="btn' + (canShare ? ' ghost' : '') + '" id="shCopy">Copy picture</button>' : '') +
          '<a class="btn ghost" href="' + url + '" download="' + esc(name) + '">Download</a></div><p class="why">Copy it, then paste it straight into a Discord message.</p>';
        var sc = body.querySelector('#shCopy'); if (sc) sc.onclick = function () { navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]).then(function () { track('share-copied'); toast('Copied. Paste it into Discord.', 'good'); }, function () { toast('Your browser would not copy the picture. Use Download instead.', 'bad'); }); };
        var ss = body.querySelector('#shShare'); if (ss) ss.onclick = function () { navigator.share({ files: [file], title: gameName() }).then(function () { track('share-sent'); }, function () {}); };
      }, function (e) { body.querySelector('#shBox').innerHTML = '<p class="err">' + esc(e && e.message ? e.message : 'Could not draw the picture.') + '</p>'; });
    });
  }

  // ---- launch: the last ten seconds before the start ---------------------------------------------
  var launchFor = null;
  function startLaunch(at) {
    launchFor = at;
    var zone = document.querySelector('.board-zone'), box = $('launch'), n = $('launchN'), sub = $('launchSub'), b = st().board;
    var A = b.routes.longer || [], B = b.routes.riskier || [], ids = [], seen = {};
    for (var i = 0; i < Math.max(A.length, B.length); i++) [A[i], B[i]].forEach(function (id) { if (id && !seen[id]) { seen[id] = 1; ids.push(id); } });
    zone.classList.add('prelaunch'); box.hidden = false; sub.textContent = fw().starts;
    FX.lightUp(svgEl, ids, Math.max(800, at - Date.now() - 700));
    track('launch');
    var lastN = null, iv = setInterval(function () {
      var l = at - Date.now(), k = Math.ceil(l / 1000);
      if (k > 0 && k !== lastN) { lastN = k; n.textContent = k; n.className = 'launch-n'; void n.offsetWidth; n.classList.add('tick'); blip(420 + (10 - k) * 40, .12, 'triangle', .07); }
      if (l <= 0) {
        clearInterval(iv);
        n.textContent = 'GO!'; n.className = 'launch-n'; void n.offsetWidth; n.classList.add('go'); sub.textContent = E.isAcc(st()) ? 'Day 1 is open. Finish a daily mission and roll!' : 'Day 1 is open. Roll your d4!';
        sfx.win(); confettiBurst();
        setTimeout(function () { box.hidden = true; zone.classList.remove('prelaunch'); if (svgEl) FX.unlight(svgEl); }, 2300);
      }
    }, 100);
  }

  // ---- day and night: boards with open sky follow the player's own clock (Taco's Lunar New Year) ---------
  // ?hour=22 shows the board at that hour and ?moon=0.5 that moon (0 new, 0.5 full), to check the look.
  var moonTest = (function () { var m = location.search.match(/[?&]moon=(0?\.\d+|[01])/); return m ? Number(m[1]) : null; })();
  var hourTest = (function () { var m = location.search.match(/[?&]hour=(\d+(?:\.\d+)?)/); return m ? Number(m[1]) % 24 : null; })();
  function applyNight() {
    var d = new Date(); if (hourTest != null) d.setHours(Math.floor(hourTest), Math.round(hourTest % 1 * 60));
    FX.night(svgEl, X.nightAt(d), moonTest != null ? moonTest : X.moonPhase(d));
  }

  // ---- dusk: the board darkens in the last hour of a game day ------------------------------------
  var duskTest = (function () { var m = location.search.match(/[?&]dusk=(\d+)/); return m ? Number(m[1]) : null; })();
  function applyDusk() {
    var zone = document.querySelector('.board-zone'), d = $('dusk'), s = st(); if (!zone || !d || !s) return;
    var left = null;
    var last = s.status === 'running' && lastDay(s);
    if (s.status === 'running') { if (store.mode === 'live') left = (last ? Math.min(E.nextCutoff(s.settings), s.endsAt) : E.nextCutoff(s.settings)) - Date.now(); else if (duskTest != null) left = duskTest * 60000; }
    if (left == null || left > 3600000 || left < 0) { d.hidden = true; zone.classList.remove('dusk-on', 'dusk-late'); zone.style.setProperty('--dusk', 0); return; }
    zone.style.setProperty('--dusk', (0.15 + 0.85 * Math.min(1, 1 - left / 3600000)).toFixed(3));
    d.hidden = false; zone.classList.add('dusk-on'); zone.classList.toggle('dusk-late', left < 600000);
    $('duskPill').textContent = '\uD83C\uDF19 ' + (last ? 'Final day' : 'Day ' + s.day) + ' ends in ' + Math.max(1, Math.ceil(left / 60000)) + ' min';
  }

  // ---- easter eggs -----------------------------------------------------------------------------------
  var eggTaps = 0, eggAt = 0, eggSeen = {};
  var EGG_EXTRA = { grave: '\uD83D\uDC7B', tree: '\uD83E\uDD87', turkey: '\uD83E\uDEB6', scarecrow: '\uD83D\uDC26', snowman: '\u2744\uFE0F', present: '\uD83C\uDF81', pumpkin: '\uD83C\uDF83' };
  // The hero answers three quick taps with a line. Keep poking and it gets dizzy, hides for a bit,
  // and eventually gives up its secret. Some lines are about your game right now.
  var heroCombo = 0, heroLast = 0, heroDeck = [], heroHiding = false;
  function heroLine() {
    var s = st(), t = theme(), ctx = X.eggContext(s, store.me, t);
    if (!heroDeck.length) {   // a shuffled deck so lines don't repeat until you've heard them all
      var n = X.eggLines('hero', t).length, idx = []; for (var i = 0; i < n; i++) idx.push(i);
      for (var j = idx.length - 1; j > 0; j--) { var k = Math.floor(Math.random() * (j + 1)), x = idx[j]; idx[j] = idx[k]; idx[k] = x; }
      heroDeck = idx;
    }
    if (ctx.length && Math.random() < .35) return ctx[Math.floor(Math.random() * ctx.length)];
    return X.eggLine('hero', t, heroDeck.pop());
  }
  // Fireworks over boards whose art has open sky (Taco's Lunar New Year). False when the board has none or a show is already on.
  function skyShow(n, gap, quiet) {   // quiet: a finish, not the easter egg
    var sky = svgEl && FX.fireworks(svgEl, n, { gap: gap,
      onUp: function () { blip(260, .5, 'sine', .025, 900); },
      onPop: function () { blip(130, .3, 'triangle', .07, 45); blip(1500 + Math.random() * 900, .12, 'square', .012, 500); } });
    if (sky && !quiet) track('egg-fireworks');
    return sky;
  }
  function eggAnim(el, cls, ms) { ['egg-go', 'egg-spin', 'egg-hide'].forEach(function (c) { el.classList.remove(c); }); void el.getBBox(); el.classList.add(cls); setTimeout(function () { el.classList.remove(cls); }, ms); }
  // Snow on the board's title art falls off and builds back up (render.js LOGO_SNOW). A double tap does it,
  // and so does shaking the phone on Android. iPhones are left out: they would have to ask for motion access first.
  var snowBusy = false;
  function snowOff(el) {
    if (snowBusy || !el || !el.isConnected) return;
    snowBusy = true; track('egg-logo');
    var NS = 'http://www.w3.org/2000/svg', floor = +el.getAttribute('data-floor') || 150, pw = el.querySelector('.ls-powder'), parts = [], t0 = performance.now();
    var cl = [].slice.call(el.querySelectorAll('.ls-clump')), calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    cl.forEach(function (g, i) { g._d = i * 55 + Math.random() * 80; g._vx = (Math.random() - .5) * 1.2; g._rot = (Math.random() - .5) * 50; g._p = 0; });
    blip(300, .35, 'sine', .04, 140);
    function puff(x) {
      for (var k = 0; k < 7; k++) { var c = document.createElementNS(NS, 'circle'); c.setAttribute('r', (2 + Math.random() * 3).toFixed(1)); c.setAttribute('fill', '#fff'); pw.appendChild(c); parts.push({ el: c, x: x, y: floor, vx: (Math.random() - .5) * 3, vy: -Math.random() * 2.5, life: 0 }); }
    }
    function frame(now) {
      var t = now - t0, alive = false;
      cl.forEach(function (g) {
        var x = +g.getAttribute('data-x'), y = +g.getAttribute('data-y'), tt = t - g._d;
        if (calm) { tt = t; if (tt < 3400) { alive = true; g.style.opacity = tt < 400 ? 1 - tt / 400 : tt < 2400 ? 0 : (tt - 2400) / 1000; } else g.style.opacity = ''; return; }
        if (tt < 0) { alive = true; g.setAttribute('transform', 'translate(' + (Math.sin(t / 30) * 1.5).toFixed(1) + ',0)'); return; }
        if (tt < 1300) {
          alive = true;
          var sec = tt / 1000, dy = sec * sec * 520, dx = g._vx * tt / 10;
          g.setAttribute('transform', 'translate(' + dx.toFixed(1) + ',' + dy.toFixed(1) + ') rotate(' + (g._rot * sec).toFixed(1) + ' ' + x + ' ' + y + ')');
          g.style.opacity = Math.max(0, 1 - tt / 1300).toFixed(2);
          if (!g._p && y + dy > floor) { g._p = 1; puff(x + dx); }
        } else if (tt < 4300) { alive = true; g.removeAttribute('transform'); g.style.opacity = 0; }
        else if (tt < 5300) { alive = true; var k = (tt - 4300) / 1000; g.style.opacity = k.toFixed(2); g.setAttribute('transform', 'translate(0,' + ((1 - k) * -6).toFixed(1) + ')'); }
        else { g.style.opacity = ''; g.removeAttribute('transform'); }
      });
      parts.forEach(function (p) {
        p.life += 16; p.vy += .12; p.x += p.vx; p.y += p.vy;
        p.el.setAttribute('cx', p.x.toFixed(1)); p.el.setAttribute('cy', p.y.toFixed(1)); p.el.setAttribute('opacity', Math.max(0, 1 - p.life / 700).toFixed(2));
        if (p.life < 700) alive = true;
      });
      if (alive && el.isConnected) requestAnimationFrame(frame); else { pw.innerHTML = ''; snowBusy = false; }
    }
    requestAnimationFrame(frame);
  }
  // Board life (render.js BOARD_FX): now and then a puff of snow drops off a branch, and bubbles rise from the ice hole.
  var fxLoop = false;
  function boardFxStart() {
    if (fxLoop) return; fxLoop = true;
    var NS = 'http://www.w3.org/2000/svg';
    function drops() { var g = svgEl && svgEl.querySelector('.bfx-drops'); return g && !document.hidden && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? g : null; }
    function run(g, parts, ms) {
      var t0 = performance.now();
      (function f(n) { var k = Math.min((n - t0) / ms, 1); parts.forEach(function (p) { p(k); }); if (k < 1 && g.isConnected) requestAnimationFrame(f); else g.querySelectorAll('.bfx-bit').forEach(function (e) { if (e._t0 === t0) e.remove(); }); })(t0);
      return t0;
    }
    function bit(g, attrs) { var c = document.createElementNS(NS, 'circle'); c.setAttribute('class', 'bfx-bit'); for (var k in attrs) c.setAttribute(k, attrs[k]); g.appendChild(c); return c; }
    (function branch() {
      var g = drops(), spots = g && JSON.parse(g.getAttribute('data-branches') || '[]');
      if (spots && spots.length) {
        var s = spots[Math.floor(Math.random() * spots.length)], parts = [], made = [];
        for (var i = 0; i < 7; i++) (function () {
          var x = s[0] + (Math.random() - .5) * 16, y = s[1] + (Math.random() - .5) * 6, vx = (Math.random() - .5) * 10, d = 30 + Math.random() * 25;
          var c = bit(g, { r: (1 + Math.random() * 1.8).toFixed(1), fill: '#fff' }); made.push(c);
          parts.push(function (k) { c.setAttribute('cx', (x + vx * k).toFixed(1)); c.setAttribute('cy', (y + d * k * k).toFixed(1)); c.setAttribute('opacity', (k < .15 ? k / .15 : 1 - (k - .15) / .85).toFixed(2)); });
        })();
        var t = run(g, parts, 1300); made.forEach(function (c) { c._t0 = t; });
      }
      setTimeout(branch, 3500 + Math.random() * 3000);
    })();
    // The dragon crosses the sky a little after the page opens, then every few minutes.
    (function dragon(ms) {
      setTimeout(function () {
        if (drops() && !animating && !replaying) FX.dragon(svgEl);
        dragon(150000 + Math.random() * 120000);
      }, ms);
    })(20000 + Math.random() * 15000);
    (function bubbles() {
      setTimeout(function () {
        var g = drops(), hole = g && JSON.parse(g.getAttribute('data-hole') || 'null');
        if (hole) for (var i = 0, n = 2 + Math.floor(Math.random() * 2); i < n; i++) setTimeout(function () {
          if (!g.isConnected) return;
          var x = hole[0] + (Math.random() - .5) * 16, c = bit(g, { r: (1.4 + Math.random() * 1.2).toFixed(1), fill: 'none', stroke: '#f2fbff', 'stroke-width': 1 });
          c._t0 = run(g, [function (k) { c.setAttribute('cx', (x + Math.sin(k * 9) * 2).toFixed(1)); c.setAttribute('cy', (hole[1] - 20 * k).toFixed(1)); c.setAttribute('opacity', (k < .2 ? k / .2 : 1 - (k - .2) / .8).toFixed(2)); }], 1600);
        }, i * 350);
        bubbles();
      }, 5000 + Math.random() * 3500);
    })();
  }
  // A shake is three hard jolts inside about two thirds of a second; then it rests a few seconds.
  var shakeOn = false;
  function shakeStart() {
    if (shakeOn || !window.DeviceMotionEvent) return;
    shakeOn = true;
    var hits = 0, hitAt = 0, lastShake = 0;
    window.addEventListener('devicemotion', function (e) {
      var a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
      var m = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z), n = Date.now();
      if (m < 24 || n - hitAt < 120) return;
      hits = n - hitAt < 700 ? hits + 1 : 1; hitAt = n;
      if (hits < 3 || n - lastShake < 4000 || document.hidden) return;
      hits = 0; lastShake = n;
      var el = svgEl && svgEl.querySelector('.logo-snow'); if (el) snowOff(el);
    });
  }
  function doEgg(el) {
    var kind = el.getAttribute('data-egg'), t = Date.now();
    if (kind === 'hero' && heroHiding) return;
    // once the hero is talking, single taps keep the conversation going for a while
    var warm = kind === 'hero' && heroCombo && t - heroLast < 20000;
    eggTaps = t - eggAt < 1400 && eggTaps ? eggTaps + 1 : 1; eggAt = t;
    if (kind === 'logo') { if (eggTaps < 2) return; eggTaps = 0; snowOff(el); return; }
    if (!warm && eggTaps < (kind === 'hero' ? 3 : 1)) return;
    eggTaps = 0; eggSeen[kind] = (eggSeen[kind] || 0) + 1;
    var bb = el.getBBox(), xy = { x: bb.x + bb.width / 2, y: bb.y + bb.height * .3 };
    if (theme().artLayers) xy.low = bb.y + bb.height;   // this board's Taco sits close to the top: his lines go in a speech bubble under him
    track('egg-' + kind);
    if (kind !== 'hero') {
      eggAnim(el, 'egg-go', 1100);
      FX.pop(svgEl, xy, X.eggLine(kind, theme(), eggSeen[kind] - 1), 'egg');
      if (EGG_EXTRA[kind]) setTimeout(function () { FX.pop(svgEl, { x: xy.x + 26, y: xy.y - 20 }, EGG_EXTRA[kind], ''); }, 250);
      blip(520, .12, 'sine', .06, 260);
      return;
    }
    heroCombo = t - heroLast < 20000 ? heroCombo + 1 : 1; heroLast = t;
    var line, cls = 'egg-go', ms = 1100, hold = 2600;
    if (heroCombo === 4) line = 'Okay, okay. I am awake.';
    else if (heroCombo === 5) { line = X.DIZZY[Math.floor(Math.random() * X.DIZZY.length)]; cls = 'egg-spin'; ms = 1300; }
    else if (heroCombo === 6 && skyShow(8)) { line = 'Stand back. I brought fireworks!'; hold = 3200; }   // boards with open sky only
    else if (heroCombo === 7) {
      line = 'BRB. Hiding from you.'; cls = 'egg-hide'; ms = 6200; heroHiding = true;
      FX.puff(svgEl, xy);
      setTimeout(function () { heroHiding = false; FX.pop(svgEl, xy, 'I am back. Did you miss me?', 'egg', 2600); blip(660, .1, 'sine', .05, 990); }, 6000);
    } else if (heroCombo === 10) {
      line = 'You found the secret. Tell no one.'; FX.burst(svgEl, xy, '#ffd34d'); setTimeout(function () { FX.burst(svgEl, xy, '#7fd14f'); }, 250);
      heroCombo = 0; track('egg-secret'); skyShow(16, 260);   // the grand finale
    } else if (Math.random() < .03) {   // rare: a legendary line with sparkles
      line = X.LEGEND[Math.floor(Math.random() * X.LEGEND.length)]; FX.burst(svgEl, xy, '#ffd34d'); track('egg-legend');
    } else line = heroLine();
    eggAnim(el, cls, ms);
    FX.pop(svgEl, xy, line, 'egg', hold);
    blip(880, .12, 'sine', .06, 1320);
  }

  // ---- space popover -------------------------------------------------------------------------
  function openSpace(id, anchor) {
    track('space-details');
    var s = st(), sp = s.board.spaces[id], t = theme(), pop = $('spacePop');
    var k = sp.kind && t.kinds[sp.kind];
    var acc = E.isAcc(s);
    var title = k ? k.title : sp.type === 'card' ? 'Card drop' : sp.type === 'map' && !acc ? 'Map space' : sp.type === 'blank' ? 'Turn over' : 'Space';
    var here = s.order.filter(function (pid) { var p = s.players[pid]; return p.route && p.pos >= 0 && s.board.routes[p.route][p.pos] === id; }).sort(function (a, b) { var x = s.players[a].finished, y = s.players[b].finished; return x && y ? x.place - y.place : x ? -1 : y ? 1 : 0; }).map(function (pid) { return s.players[pid].name; });
    var steps = []; Object.keys(s.board.routes).forEach(function (r) { var i = s.board.routes[r].indexOf(id); if (i >= 0) steps.push(s.board.routeInfo[r].name + ' space ' + (i + 1)); });
    var html = '<button type="button" class="x" data-close aria-label="Close">&times;</button><h3>' + (k ? k.icon + ' ' : '') + esc(title) + '</h3><div class="fx">' + esc(C.spaceEffectText(sp, acc)) + '</div>';
    if (sp.type === 'warp' && s.board.spaces[sp.to]) html += '<p class="why">Takes you to ' + esc(spaceName(s.board.spaces[sp.to])) + '.</p>';
    if (sp.bsr && sp.bsr.length && !acc) html += '<div class="maps">' + sp.bsr.map(function (key) { return '<div class="mapline" data-key="' + esc(key) + '"><img alt=""><div><b data-n>!bsr ' + esc(key) + '</b><div class="why" data-m>Loading</div><div class="row"><button type="button" class="key" data-copy="!bsr ' + esc(key) + '">Copy !bsr ' + esc(key) + '</button><a class="why" target="_blank" rel="noopener" href="https://beatsaver.com/maps/' + esc(key) + '">BeatSaver</a></div></div></div>'; }).join('') + '</div>';
    html += '<p class="here">' + esc(steps.join(', ')) + (here.length ? '. Here now: ' + esc(here.join(', ')) : '') + '</p>';
    pop.innerHTML = html; pop.hidden = false;
    // Fit the part of the page the player can see. When someone has pinch-zoomed on a phone that is
    // only a slice of the layout, so size and place it against the visual viewport, not the window.
    function place() {
      var v = window.visualViewport, de = document.documentElement;
      var L = v ? v.offsetLeft : 0, T = v ? v.offsetTop : 0, VW = v ? v.width : de.clientWidth, VH = v ? v.height : window.innerHeight;
      pop.style.width = Math.min(320, VW - 16) + 'px';
      var r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
      var x = Math.max(L + 8, Math.min(L + VW - pw - 8, r.left + r.width / 2 - pw / 2));
      var y = r.bottom + 10; if (y + ph > T + VH - 8 || (sp.type === 'exit' && svgEl.querySelector('.podium-steps') && r.top - ph - 10 >= T + 8)) y = r.top - ph - 10;   // above the exit, off the podium
      y = Math.max(T + 8, Math.min(y, T + VH - ph - 8));
      pop.style.left = x + 'px'; pop.style.top = y + 'px';
    }
    place();
    (sp.bsr || []).forEach(function (key) {
      S.map(key).then(function (m) {
        var line = pop.querySelector('.mapline[data-key="' + key + '"]'); if (!line) return;
        line.querySelector('img').src = m.cover;
        line.querySelector('[data-n]').textContent = m.name;
        line.querySelector('[data-m]').textContent = [m.author, m.mapper ? 'mapped by ' + m.mapper : ''].filter(Boolean).join(', ');
        if (!pop.hidden) place();
      }, function () { var line = pop.querySelector('.mapline[data-key="' + key + '"] [data-m]'); if (line) line.textContent = "Couldn't load map details"; });
    });
    pop.querySelector('[data-close]').focus();
  }
  function closeSpace() { $('spacePop').hidden = true; }

  // ---- modals --------------------------------------------------------------------------------
  var lastFocus = null;
  function modal(title, body, onOpen, opts) {
    opts = opts || {};
    lastFocus = document.activeElement;
    $('modalTitle').textContent = title; $('modalBody').innerHTML = body; $('modal').hidden = false;
    $('modal').querySelector('.modal').className = 'modal' + (opts.cls ? ' ' + opts.cls : '');
    $('modalBody').scrollTop = 0; $('modal').querySelector('.modal').scrollTop = 0;
    if (onOpen) onOpen($('modalBody'));
    var f = opts.focusClose ? null : $('modalBody').querySelector('input,button,select,a'); (f || $('modalX')).focus();
  }
  function closeModal() {
    $('modal').hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus();
    var then = afterClose; afterClose = null;
    if (then) setTimeout(then, 250); else if (store && store.state) setTimeout(checkNewClears, 300);
  }
  var afterClose = null;   // what to do once a one-time notice is closed (the rest of the page load)

  // ---- the end of the game ------------------------------------------------------------------
  function openFinale() {
    var s = st(), t = theme(), fin = s.final || E.ranking(s);
    track('finale');
    try { localStorage.setItem('cg.finale.' + s.id, '1'); } catch (e) {}
    shareSeen('cg.finale.' + s.id);
    var line = function (r) { return r.escaped ? fw().Did + ' day ' + r.day : r.left + ' to go'; };
    var podium = [fin[1], fin[0], fin[2]].map(function (r, i) {
      if (!r) return '<div class="pod empty"></div>';
      var p = s.players[r.pid], rank = [2, 1, 3][i];
      var bd = (X.badgesFor(s)[r.pid] || []).map(function (b) { return b.icon; }).join('');
      return '<div class="pod pod' + rank + '" style="--c:' + R.playerColor(s, r.pid) + '">' + avatarHtml(p, 'pod-ava') + '<b>' + esc(p.name) + '</b><span>' + esc(line(r)) + '</span><span class="pod-badges" data-badges="' + esc(r.pid) + '">' + bd + '</span><div class="pod-step">' + ordinal(r.place) + '</div></div>';
    }).join('');
    var rest = fin.slice(3).map(function (r) { var p = s.players[r.pid]; return '<li' + (r.pid === store.me ? ' class="me"' : '') + '><span class="place">' + ordinal(r.place) + '</span>' + esc(p.name) + '<span class="why">' + esc(line(r)) + '</span></li>'; }).join('');
    var mine = fin.filter(function (r) { return r.pid === store.me; })[0];
    var winner = fin[0] && s.players[fin[0].pid];
    modal('Game over', '<div class="finale">' + confettiBits() + '<p class="lede">' + (winner ? esc(winner.name) + (fin[0].escaped ? ' reached the ' + esc(t.goal) + ' first.' : ' got closest to the ' + esc(t.goal) + '.') : 'The final standings are in.') + '</p>' +
      '<div class="podium">' + podium + '</div>' + (rest ? '<ol class="finale-rest">' + rest + '</ol>' : '') +
      (mine ? '<p class="finale-me">You finished <b>' + ordinal(mine.place) + '</b>' + (mine.escaped ? ', ' + fw().doing + ' on day ' + mine.day : ', ' + spacesLeft(mine.left) + ' out') + '.</p>' : '') +
      '<div class="row"><button type="button" class="btn" data-finale-close>Back to the board</button><button type="button" class="btn ghost" data-hall>\uD83C\uDFC6 Hall of fame</button></div></div>',
      function (body) {
        body.querySelector('[data-finale-close]').onclick = closeModal;
        confettiFall(body.querySelector('.finale > .hf-conf'), true);
      }, { cls: 'final' });
    confettiBurst();
    if (sfx && sfx.win) sfx.win();
  }
  function confettiBurst() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var box = document.createElement('div'), cols = ['#3fd04a', '#f2a33a', '#a78bfa', '#ffffff', '#ff6b5a', '#4cc9f0'], html = '';
    box.className = 'confetti burst'; box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 110; i++) html += '<i style="left:' + (Math.random() * 100) + '%;background:' + cols[i % cols.length] + ';animation-duration:' + (2.4 + Math.random() * 2.4) + 's;animation-delay:' + (Math.random() * .9) + 's"></i>';
    box.innerHTML = html; document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 6500);
  }
  function maybeFinale() {
    var s = st(); if (!s || s.status !== 'finished') return;
    var seen = false; try { seen = localStorage.getItem('cg.finale.' + s.id) === '1'; } catch (e) {}
    if (!seen) { openFinale(); return true; }
    return false;
  }

  // ---- while you were away ---------------------------------------------------------------------
  // Remembers the last event you saw (per game, in this browser and on the account) and sums up what changed since.
  function seenKey() { return 'cg.seen.' + st().id; }
  function readSeen() { try { return JSON.parse(localStorage.getItem(seenKey()) || 'null'); } catch (e) { return null; } }
  function myPlace() { var r = store.me && E.ranking(st()).filter(function (x) { return x.pid === store.me; })[0]; return r ? r.place : null; }
  function writeSeen(now) {
    var s = st(); if (!s) return;
    var last = s.events.length ? s.events[s.events.length - 1].id : 0;
    try { localStorage.setItem(seenKey(), JSON.stringify({ id: last, at: Date.now(), day: s.day, place: myPlace() })); } catch (e) {}
    shareSeen(seenKey(), now);   // `now`: the page is going away, send it before it closes
  }
  function agoShort(ms) { var m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; }
  function agoText(ms) {
    var h = Math.round(ms / 3600000), d = Math.floor(ms / 86400000);
    return d >= 1 ? d + (d === 1 ? ' day' : ' days') : h >= 1 ? h + (h === 1 ? ' hour' : ' hours') : 'a little while';
  }
  function maybeAway(prev0) {
    var s = st(), prev = prev0 !== undefined ? prev0 : readSeen();
    if (!prev || Date.now() - prev.at < 30 * 60000) return false;
    var evs = s.events.filter(function (e) { return e.id > prev.id; });
    if (!evs.length) return false;
    var t = theme(), mine = [], others = [], cards = 0, cleared = [];
    var who = function (e) { var p = s.players[e.pid]; return p ? esc(p.name) : 'Someone'; };
    evs.forEach(function (e) {
      var meEv = e.pid && e.pid === store.me;
      if (meEv) {
        if (e.t === 'cleared') cleared.push((e.bsr || [])[0]);
        else if (e.t === 'claim-rejected') mine.push('❌ The host could not confirm your run');
        else if (e.t === 'lost-turn') mine.push('💤 You sat out day ' + e.day);
        else if (e.t === 'host-move' || e.t === 'host-reset') mine.push('🧹 The host moved your token');
        else if (e.t === 'weekly') mine.push(e.host ? '⭐ The host added this week\'s <b>bonus roll</b>' : '⭐ You finished a weekly mission: <b>bonus roll</b> saved');
        else if (e.t === 'lifeline-back') mine.push('❤️ You got a lifeline back (' + (e.refund ? 'a daily after your lifeline roll' : 'both dailies') + ' on day ' + e.day + ')');
        else if (e.t === 'paused') mine.push('⏸️ Your rolls were paused: you left the clan');
        else if (e.t === 'unpaused') mine.push('▶️ You\'re back in the clan, rolls are on again');
        else if (e.t === 'pass' && E.passedOver(s, e).length) mine.push('⚡ You passed ' + E.passedOver(s, e).map(function (q) { return '<b>' + esc(s.players[q].name) + '</b>'; }).join(' and '));
        return;
      }
      if (e.t === 'pass' && E.passedOver(s, e).indexOf(store.me) >= 0) { mine.push('⚡ <b>' + who(e) + '</b> passed you'); return; }
      if (e.t === 'card') cards++;
      if (e.t === 'escaped') others.push('🎉 <b>' + who(e) + '</b> ' + fw().did + ', ' + ordinal(e.place) + ' place');
      else if (e.t === 'start') others.push('↩️ <b>' + who(e) + '</b> got sent back to the start');
      else if (e.t === 'move' && e.n <= -3) others.push('⬅️ <b>' + who(e) + '</b> got pushed back ' + (-e.n));
      else if (e.t === 'move' && e.n >= 4) others.push('➡️ <b>' + who(e) + '</b> jumped ahead ' + e.n);
      else if (e.t === 'join') others.push('👋 <b>' + who(e) + '</b> joined');
      else if (e.t === 'begin') others.push('🏁 The game started');
      else if (e.t === 'maps-swapped') others.push('🗺️ The board got a new map list');
      else if (e.t === 'made-up' && e.n) others.push('🎁 ' + e.n + ' bonus roll' + (e.n === 1 ? ' was' : 's were') + ' given for the short day ' + e.day);
      else if (e.t === 'end') others.push('🏆 The game ended');
    });
    if (cleared.length) mine.unshift(cleared.length === 1 ? '✅ Your map <b>!bsr ' + esc(cleared[0]) + '</b> was cleared' : '✅ ' + cleared.length + ' of your maps were cleared: <b>!bsr ' + cleared.map(esc).join(', ') + '</b>');
    // A day whose daily unlocked a roll that was never used: it expired at the reset.
    if (E.isAcc(s)) for (var dd = prev.day; dd < s.day; dd++) {
      var mined = s.events.some(function (e) { return e.pid === store.me && e.t === 'mission' && e.day === dd && (!e.paused || s.events.some(function (u) { return u.pid === store.me && u.t === 'unpaused' && u.day === dd && u.id > e.id; })); });
      var rolledDd = s.events.some(function (e) { return e.pid === store.me && ((e.t === 'roll' && !e.weekly && !e.bonus) || e.t === 'lost-turn') && e.day === dd; });
      if (mined && !rolledDd) mine.push('⌛ Your day ' + dd + ' roll expired unused');
    }
    if (cards) others.push('🃏 ' + cards + (cards === 1 ? ' card was' : ' cards were') + ' drawn');
    var now = myPlace(), lines = mine.slice();
    if (now && prev.place && now !== prev.place) lines.unshift(now < prev.place ? '⬆️ You moved up to <b>' + ordinal(now) + '</b> (you were ' + ordinal(prev.place) + ')' : '⬇️ You dropped to <b>' + ordinal(now) + '</b> (you were ' + ordinal(prev.place) + ')');
    var more = others.length > 7 ? others.length - 7 : 0;
    lines = lines.concat(others.slice(0, 7));
    if (!lines.length) return false;
    var p = me(), next = '';
    if (p && s.status === 'running') {
      var c = E.canRoll(s, p.id);
      next = p.finished ? '' : c.ok && !c.bonus ? 'Your roll is ready.' : p.tasks.length ? 'Next up: play <b>!bsr ' + esc(p.tasks[0].bsr[0]) + '</b>.' :
        E.isAcc(s) && (c.code === 'mission' || (c.bonus && p.rolledDay !== s.day)) ? 'Next up: finish an AccSaber daily mission' + (c.bonus ? ', or use your saved weekly bonus roll.' : '.') : c.code === 'paused' ? 'Rejoin the clan on AccSaber to unpause your rolls.' : '';
    }
    var days = s.day > prev.day ? ' The game went from day ' + prev.day + ' to day ' + s.day + '.' : '';
    var moved = evs.filter(function (e) { return e.t === 'roll' && e.pid !== store.me && s.players[e.pid]; });
    track('away-summary');
    modal('While you were away', '<p class="lede">You were gone ' + agoText(Date.now() - prev.at) + '.' + days + '</p><ul class="away">' + lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul>' +
      (more ? '<p class="why">' + more + ' more in the game thread.</p>' : '') + (next ? '<p class="away-next">' + next + '</p>' : '') +
      '<div class="row">' + (moved.length ? '<button type="button" class="btn" data-away-watch>\u25B6 Watch what happened</button>' : '') + '<button type="button" class="btn' + (moved.length ? ' ghost' : '') + '" data-away-close>Back to the game</button></div>', function (body) {
        body.querySelector('[data-away-close]').onclick = closeModal;
        var w = body.querySelector('[data-away-watch]');
        if (w) w.onclick = function () { closeModal(); track('away-replay'); $('boardWrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); replayEvents(evs.slice(-160), 'While you were away', "You're all caught up."); };
      });
    return true;
  }

  function openHow() {
    var t = theme(), s = st(), b = s.board, ri = b.routeInfo, cardWord = t.words.card.join(' ').toLowerCase();
    track('how-to-play');
    var step = function (icon, h, p) { return '<li class="hw-step"><span class="hw-ic" aria-hidden="true">' + icon + '</span><b>' + h + '</b><span>' + p + '</span></li>'; };
    var acc = E.isAcc(s);
    // Only describe what this board and deck can actually do.
    var onBoard = function (f) { return (b.routes.longer || []).concat(b.routes.riskier || []).some(function (q) { return b.spaces[q] && f(b.spaces[q]); }); };
    var bonusCards = (s.cards || []).some(function (c) { return (c.effects || []).some(function (fx) { return fx.type === 'task'; }); });
    var twoMaps = onBoard(function (sp) { return (sp.type === 'map' || sp.type === 'task') && sp.bsr && sp.bsr.length > 1; });
    var breaks = [onBoard(function (sp) { return sp.type === 'safe'; }) ? 'Safe' : '', onBoard(function (sp) { return sp.type === 'blank'; }) ? 'Turn over' : ''].filter(Boolean);
    var loop = acc ? '<ol class="hw-loop">' +
      step(HOW_CHECK, 'Do a mission', 'One AccSaber daily mission a day.') +
      step(R.dieIcon(), 'Roll the d4', 'Your roll unlocks. Move that many spaces.') +
      step('<svg viewBox="0 0 40 40"><path d="M20 5l4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.3L20 28.6l-9.3 4.9 1.8-10.3L5 15.9l10.4-1.5z" fill="#ffd34d"/></svg>', 'Weekly bonus', 'Your first weekly each week saves a bonus roll.') +
      step(HOW_AGAIN, 'Roll again', 'Missions reset at ' + esc(cutoffLabel(s)) + '.') + '</ol>' : '<ol class="hw-loop">' +
      step(R.dieIcon(), 'Roll the d4', 'Once a day. Move that many spaces.') +
      step(HOW_MAP, 'Play the map', 'Any difficulty, any modifiers.') +
      step(HOW_CHECK, 'Get cleared', 'BeatLeader is checked for you.') +
      step(HOW_AGAIN, 'Roll again', 'Unlocks once your map clears.') + '</ol>';
    var routes = '<div class="hw-routes">' + ['longer', 'riskier'].map(function (r) {
      return '<div class="hw-route' + (r === 'riskier' ? ' risk' : '') + '"><span class="hw-tag">' + (r === 'riskier' ? 'Shorter, harder' : 'Safer, longer') + '</span><b>' + esc(ri[r].name) + '</b><p>' + esc(routeBlurb(r)) + '</p><span class="hw-stats">' + esc(routeCounts(b, r)) + '</span></div>';
    }).join('') + '</div>';
    // One example of every kind of space on this board, cut from the board itself.
    var kinds = [
      // AccSaber games have no maps: map and blocker spaces just end the turn there.
      ['map', function (sp) { return sp.type === 'map' || (E.isAcc(s) && sp.type === 'task'); }, E.isAcc(s) ? 'Space' : 'Map space', E.isAcc(s) ? 'Your turn ends here.' : 'Play its map.' + (twoMaps ? ' Some offer two.' : '')],
      ['card', function (sp) { return sp.type === 'card'; }, cap(cardWord), E.isAcc(s) || !bonusCards ? 'Draw a card. Good or bad.' : 'Draw a card. Good, bad or a bonus map.'],
      ['task', function (sp) { return sp.type === 'task' && !E.isAcc(s); }, 'Blocker', 'Play its map to get past.'],
      ['up', function (sp) { return sp.type === 'move' && sp.n > 0; }, 'Boost', 'Jump ahead.'],
      ['shortcut', function (sp) { return sp.type === 'warp' && sp.kind === 'swim'; }, 'Shortcut', 'Carried ahead.'],
      ['safe', function (sp) { return sp.type === 'safe'; }, 'Safe', E.isAcc(s) ? 'A rest.' : 'A rest. No map.'],
      ['blank', function (sp) { return sp.type === 'blank'; }, 'Turn over', E.isAcc(s) ? 'Your turn ends here.' : 'Your turn ends here. No map.'],
      ['down', function (sp) { return sp.type === 'move' && sp.n < 0; }, 'Setback', 'Sent back.'],
      ['warp', function (sp) { return sp.type === 'warp' && sp.kind !== 'swim'; }, 'Swept away', 'Carried off course.'],
      ['skip', function (sp) { return sp.type === 'skip'; }, 'Lose a turn', 'Sit out a roll.'],
      ['start', function (sp) { return sp.type === 'start'; }, 'Back to start', 'All the way back.'],
      ['exit', function (sp) { return sp.type === 'exit'; }, cap(t.goal), 'First one here wins.']
    ];
    var order = (b.routes.longer || []).concat(b.routes.riskier || []), legend = '';
    kinds.forEach(function (k) {
      var id = order.filter(function (q) { return b.spaces[q] && k[1](b.spaces[q]); })[0]; if (!id) return;
      var sp = b.spaces[id];
      legend += '<li class="hw-sp">' + howTile(sp) + '<span><b>' + esc(k[2]) + '</b><span>' + esc(k[3]) + '</span></span></li>';
    });
    var tip = function (icon, html) { return '<li><span class="hw-ti" aria-hidden="true">' + icon + '</span><span>' + html + '</span></li>'; };
    var tips = '<ul class="hw-tips">' +
      (acc ? tip('✅', 'No maps to play here. Finish one AccSaber daily mission after the reset and your roll for the day unlocks. Roll that day: an unused roll doesn\'t carry over to the next day. The first weekly mission each week adds one bonus roll, saved until you use it (not on a lost turn). ' + (store.mode === 'live' && store.accLogin && !(store.accRead && store.accRead.own === 'lost') ? 'While your roll is waiting, this page keeps checking for your mission, or press Check my missions any time. With the page closed, the game checks every 15 minutes.' : 'The game checks AccSaber for you every 15 minutes, or press Check my missions any time. AccSaber can take up to 10 minutes to show a finished mission.')) +
        tip('🛟', 'Dailies too hard today? Everyone starts with ' + E.LIFELINES + ' lifelines. Use one to take that day\'s roll without a mission. Finish a daily later that day and you get it back. Finish both dailies in one day to earn one back, up to ' + E.LIFELINES + '. Still one roll a day: a lifeline never adds an extra roll.') :
      tip('🎵', 'Every roll ends with a map. Stop on a space without one and you get a bonus map, unless a card took away turns: losing them is the setback.' + (breaks.length ? ' ' + breaks.join(' and ') + (breaks.length > 1 ? ' spaces are the only breaks.' : ' is the only break.') : ''))) +
      tip('🔗', acc ? 'Moved by a card or event? Whatever you land on that way (back to start, lose a turn, move spaces, cards) is skipped. Shortcuts and currents still carry you.' : 'Moved by a card or event? Play the space if it\'s a map. Anything else you land on that way (back to start, lose a turn, move spaces, cards) is skipped. Shortcuts and currents still carry you.') +
      tip('🏁', 'First to the ' + esc(t.goal) + ' wins. Everyone else plays on for their place.') +
      (s.settings.exactFinish ? tip('🎯', 'You need the exact roll to reach the ' + esc(t.goal) + '. Roll higher and you stay where you are. A card or event that would take you there stops you at the gate instead.') : '') +
      (s.settings.oneFinishPerDay !== false ? tip('🚪', 'The podium ' + fw().verbs + ' one a day: if someone got out today, you wait at the gate' + (s.settings.exactFinish ? ' and need exactly a 1 to walk out' : ' until your next roll') + '. Once the top 3 are out, anyone can ' + fw().verb + ' any day.') : '') +
      (s.endsAt && s.status !== 'finished' ? tip('⏳', 'The game ends <b>' + esc(startWhen(s.endsAt)) + '</b>. Not out by then? You\'re placed by how close you got, fewest spaces left first. Players tied on spaces share a place.') : '') + '</ul>';
    var extras = '<ul class="hw-tips">' +
      tip('<span class="hw-rx">' + RX_ICON + '</span>', 'Tap the smiley in the game thread to react to other players. Press and hold a reaction to see who sent it.') +
      tip('<span class="hw-dot"></span>', 'A green dot means that player has the game open.') +
      tip('▶️', 'Coming back? Watch the moves you missed.') +
      (store.mode === 'live' && missionPush(s) ? tip('🔔', 'Tap the bell to get a notification when your daily mission unlocks your roll.') : store.mode === 'live' && E.remindHour(s) != null ? tip('🔔', 'Tap the bell for a reminder when you haven\'t rolled.') : '') +
      // only when this board has something to tap (custom board art replaces the props and hero)
      (document.querySelector('.board-svg .egg') ? tip('👀', 'Some things on the board tap back.') : '') + '</ul>';
    modal('How to play',
      '<div class="hw-hero"><svg viewBox="-31 -36 62 64" aria-hidden="true"><g class="a-bob">' + R.hero(0, 0, 1, t) + '</g></svg><p>' + esc(t.tagline) + '</p></div>' +
      '<h3 class="hw-h">Every day</h3>' + loop +
      '<h3 class="hw-h">Pick a route <span>once, no switching</span></h3>' + routes +
      (legend ? '<h3 class="hw-h">What the spaces do</h3><ul class="hw-legend">' + legend + '</ul>' : '') +
      '<h3 class="hw-h">Good to know</h3>' + tips +
      '<h3 class="hw-h">Around the board</h3>' + extras +
      (acc ? '' : '<div class="hw-help"><b>Played it but it didn\'t count?</b> Use "I played it" and the host can approve it.</div>') +
      '<label class="check sound-opt"><input type="checkbox" id="soundChk"' + (muted ? '' : ' checked') + '> <span>Sound effects</span></label>' +
      '<div class="row hw-done"><button type="button" class="btn" id="howDone">Got it</button></div>',   // it runs about three phone screens, so a way out at the bottom too
      function (body) { var d = body.querySelector('#howDone'); if (d) d.addEventListener('click', closeModal); }, { cls: 'how', focusClose: true });
  }
  function cap(w) { w = String(w || ''); return w.charAt(0).toUpperCase() + w.slice(1); }
  // A small window onto the board around one space, so the legend shows the real thing.
  function howTile(sp) {
    if (!svgEl) return '<span class="hw-tile"></span>';
    var c = svgEl.cloneNode(true);
    ['.tokens', '.podium-steps', '.hl', '.fxl', '.atmo', '.prev', '.bfx', '.sky-fx', '.sky-night', '.moon'].forEach(function (q) { Array.prototype.forEach.call(c.querySelectorAll(q), function (n) { n.remove(); }); });
    Array.prototype.forEach.call(c.querySelectorAll('.sp'), function (n) { n.classList.remove('sel', 'lit', 'mine'); n.setAttribute('tabindex', '-1'); n.removeAttribute('role'); });
    c.setAttribute('viewBox', (sp.x - 37) + ' ' + (sp.y - 37) + ' 74 74');
    c.setAttribute('class', 'hw-tile'); c.setAttribute('aria-hidden', 'true'); c.removeAttribute('role'); c.removeAttribute('aria-label');
    return c.outerHTML;
  }
  var HOW_MAP = '<svg viewBox="0 0 40 40"><g transform="rotate(-12 13 22)"><rect x="3" y="12" width="20" height="20" rx="4" fill="#e3263b" stroke="#050507" stroke-width="1.5"/><path d="M7.5 15.5h11l-5.5 5z" fill="#fff"/></g><g transform="rotate(10 27 18)"><rect x="17" y="6" width="20" height="20" rx="4" fill="#2a78f2" stroke="#050507" stroke-width="1.5"/><path d="M21.5 9.5h11l-5.5 5z" fill="#fff"/></g></svg>';
  var HOW_CHECK = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="var(--good)"/><path d="M12 20.5l5.5 5.5L28.5 14" fill="none" stroke="#06200a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var HOW_AGAIN = '<svg viewBox="0 0 40 40"><path d="M31 15a12 12 0 1 0 1.5 9" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/><path d="M33 6v10H23" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function openJoin(linkOnly) {
    var demo = store.mode === 'demo';
    modal(linkOnly ? 'Link BeatLeader' : 'Join the game',
      (E.isAcc(st()) ? '<p class="lede">Paste your BeatLeader profile link or ID. Your name and avatar come from it, and your AccSaber missions are checked with it.</p>' +
        (store.accClan ? '<p class="why">To sign up, your AccSaber profile needs to be in the <b>' + esc(store.accClan) + '</b>, and this Discord account needs to be linked on your BeatLeader profile (Settings, Socials).</p>' : '')
      : '<p class="lede">Paste your BeatLeader profile link or ID. Your name and avatar come from it, and the game watches it for your map clears.</p>') +
      '<div class="field"><label for="blInput">BeatLeader profile</label><input type="text" id="blInput" placeholder="https://beatleader.com/u/..." autocomplete="off"><span class="hint">ScoreSaber and Steam IDs work too if they are linked on BeatLeader.</span></div>' +
      '<p class="err" id="joinErr" hidden></p><div class="row"><button type="button" class="btn" id="joinGo">' + (linkOnly ? 'Link profile' : 'Join the game') + '</button>' +
      (demo && !linkOnly ? '<button type="button" class="btn ghost" id="joinDemo">Just play as MSploit</button>' : '') + '</div>' +
      '<div class="join-ask" id="joinAsk" hidden><p class="why">Rather not link Discord on BeatLeader? The host can check it\'s you and let you in.</p><div class="row"><button type="button" class="btn ghost" id="joinAskGo">Ask the host instead</button></div></div>',
      function (body) {
        var go = body.querySelector('#joinGo'), input = body.querySelector('#blInput');
        function submit() {
          go.disabled = true; go.textContent = 'Looking you up';
          var go2 = store.mode === 'live'
            ? (S.parsePlayer(input.value) ? store.act('join', { blId: S.parsePlayer(input.value), typed: input.value.slice(0, 200) }) : Promise.reject(new Error('Enter your BeatLeader profile link or ID.')))
            : S.player(input.value).then(function (pl) {
              var existing = st().order.filter(function (pid) { return st().players[pid].blId === pl.id; })[0];
              if (existing) return store.act('playAs', { pid: existing });
              return store.act('join', { name: pl.name, avatar: pl.avatar, blId: pl.id });
            });
          go2.then(function () { track('join'); closeModal(); toast('You\'re in. Good luck!', 'good'); }, function (e) {
            go.disabled = false; go.textContent = linkOnly ? 'Link profile' : 'Join the game';
            var er = body.querySelector('#joinErr'); er.hidden = false; er.textContent = e.message;
            body.querySelector('#joinAsk').hidden = !(e.code === 'no-link' && store.mode === 'live' && (!linkOnly || !(me() || {}).blId));
          });
        }
        // No Discord on their BeatLeader profile: ask the host to check it's them instead.
        var ask = body.querySelector('#joinAskGo');
        ask.addEventListener('click', function () {
          ask.disabled = true; ask.textContent = 'Asking';
          store.act('askJoin', { blId: S.parsePlayer(input.value), typed: input.value.slice(0, 200) }).then(function () {
            track('join-ask'); closeModal(); renderAll(); toast('Asked. Once the host checks it\'s you, you\'re in.', 'good');
          }, function (e) {
            ask.disabled = false; ask.textContent = 'Ask the host instead';
            var er = body.querySelector('#joinErr'); er.hidden = false; er.textContent = e.message;
          });
        });
        go.addEventListener('click', submit);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
        var dj = body.querySelector('#joinDemo');
        if (dj) dj.addEventListener('click', function () { store.act('playAs', { pid: 'msploit' }).then(closeModal); });
      });
  }

  function openPlaylist() {
    var s = st(), keys = E.allMapKeys(s.board, s.cards);
    modal('Get the maps', '<p class="lede">Every map on this board' + (s.board.bonusMaps && s.board.bonusMaps.length ? ' plus the bonus maps' : '') + ', ' + keys.length + ' in all, as a playlist for the game.</p>' +
      '<p class="why">Save it to your Beat Saber Playlists folder, or open it with a playlist mod. In game you can also type the key into Better Song Search.</p>' +
      '<div class="row"><button type="button" class="btn" id="plGo">Download playlist</button>' +
      STUDIO_BTN() + '</div>' +
      '<p class="why">In Studio you can drop songs you\'ve already played, pick a difficulty for each song or rename it. On Quest? <a href="' + STUDIO_SYNC + '" target="_blank" rel="noopener">Studio Sync</a> sends it straight to your headset.</p>' +
      '<p class="err" id="plErr" hidden></p>', function (body) {
      studioButton(body, 'get-maps-studio');
      body.querySelector('#plGo').addEventListener('click', function () { downloadPlaylist(this, body.querySelector('#plErr'), 'get-maps'); });
    });
  }
  // The board's playlist as a .bplist download. A map set can ship its own finished playlist file
  // (the exact list its picker made); otherwise it's built from the board's keys.
  function downloadPlaylist(b, errEl, tag) {
    var s = st(), keys = E.allMapKeys(s.board, s.cards), set = C.mapSets[s.board.mapSet], label = b.textContent;
    b.disabled = true; b.textContent = 'Building playlist';
    var file = set && set.playlist ? fetch(set.playlist).then(function (r) { if (!r.ok) throw new Error('Playlist file missing'); return r.json(); }) : Promise.reject();
    file.catch(function () { return crowCover().then(function (img) { return S.playlist(gameName(), keys, img); }); }).then(function (pl) {
      track(tag);
      var blob = new Blob([JSON.stringify(pl, null, 2)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = gameName().replace(/[^A-Za-z0-9]+/g, '-').replace(/-+$/, '') + '.bplist'; a.click();
      b.disabled = false; b.textContent = label;
      if (errEl && pl.songs.length < keys.length) { errEl.hidden = false; errEl.textContent = (keys.length - pl.songs.length) + " maps couldn't be loaded from BeatSaver and were left out."; }
    }, function (e) { b.disabled = false; b.textContent = label; fail(e); });
  }
  // The Playlist Studio button for the board's maps: disabled until BeatSaver answers.
  // A map set with its own playlist file sends Studio that file (cover, name and author come along);
  // the song list rides in the same link for an older Studio or a file that won't load.
  function studioButton(body, tag) {
    var s = st(), keys = E.allMapKeys(s.board, s.cards), st0 = body.querySelector('#plStudio'), set = C.mapSets[s.board.mapSet];
    var file = set && set.playlist ? new URL(set.playlist, location.href).href : '';
    if (file) { st0.href = STUDIO_HOME + '#pl=' + encodeURIComponent(file); st0.removeAttribute('aria-disabled'); }
    st0.addEventListener('click', function (e) { if (st0.getAttribute('aria-disabled') === 'true') { e.preventDefault(); toast('Getting the maps ready. Try again in a second.', ''); return; } track(tag); });
    S.maps(keys).then(function (found) {
      var rows = keys.map(function (k) { var m = found[k]; return m && m.hash ? [m.hash, '', 'Standard'] : null; }).filter(Boolean);
      if (!rows.length) return;
      var link = studioPlaylistLink(gameName(), rows);
      st0.href = file ? link.replace('#p=', '#pl=' + encodeURIComponent(file) + '&p=') : link; st0.removeAttribute('aria-disabled');
    });
  }
  var STUDIO_BTN = function () { return '<a class="btn ghost studio-btn kick" id="plStudio" target="_blank" rel="noopener" href="' + STUDIO_HOME + '" aria-disabled="true" title="Open these maps in Playlist Studio">' + STUDIO_LOGO + '<span>Playlist <b>Studio</b></span></a>'; };

  // ---- new map list notice ---------------------------------------------------------------------
  // Once per swap (per account when signed in), for players who were in the game when the maps changed (and the
  // host): what changed, their own open map if it moved, and the new playlist.
  function swapSeenKey(s) { return 'cg.swap.' + s.id + '.' + s.mapSwap.id; }
  function maybeSwap(then) {
    var s = st(), w = s && s.mapSwap;
    if (!w || !store || store.mode !== 'live' || overlayOpen()) return false;
    var me = store.me && s.players[store.me];
    if (!(me && (me.joinedAt || 0) < w.at) && !store.isHost) return false;
    try { if (localStorage.getItem(swapSeenKey(s))) return false; localStorage.setItem(swapSeenKey(s), '1'); } catch (e) { return false; }
    shareSeen(swapSeenKey(s));
    var mine = (me && w.changes && w.changes[me.id]) || [];
    var open = {}; if (me) me.tasks.forEach(function (t) { open[t.id] = 1; });
    var bsr = function (keys) { return keys.map(function (k) { return '<span class="sw-name" data-k="' + esc(k) + '">!bsr ' + esc(k) + '</span>'; }).join(' or '); };
    var rows = mine.map(function (c) {
      return '<div class="swap-row you"><span class="swap-ic">🎵</span><span><b>Your ' + (c.bonus ? 'bonus map' : 'map') + ' changed.</b> <s>' + bsr(c.from) + '</s> is now <b>' + bsr(c.to) + '</b> <code>!bsr ' + esc(c.to.join(' or ')) + '</code>.' +
        (open[c.task] ? ' Play the new one to move on.' : '') + '</span></div>';
    }).join('');
    track('map-swap-notice');
    afterClose = then || null;
    modal('New maps on the board',
      '<div class="swap-flag">⚠️ Important update</div>' +
      '<p class="lede">Based on player feedback, the board has a <b>new map list</b>. Every map now comes from the mappers picked for this game, and maps with resets are gone.</p>' +
      '<div class="swap-box">' +
        '<div class="swap-row"><span class="swap-ic">🗺️</span><span><b>Every space has a new map.</b> The board, the routes and where everyone stands stay the same.</span></div>' + rows +
        '<div class="swap-row"><span class="swap-ic">✅</span><span><b>Your clears still count.</b> Maps you already passed stay passed. Nothing to redo, and nobody moves.</span></div>' +
        '<div class="swap-row"><span class="swap-ic">📥</span><span><b>Get the new playlist.</b> The old one won\'t match the board anymore, so grab this one before you play.</span></div>' +
      '</div>' +
      '<div class="row swap-btns"><button type="button" class="btn" id="plGo">Download playlist</button>' + STUDIO_BTN() + '</div>' +
      '<p class="err" id="plErr" hidden></p>' +
      '<p class="why">This only shows once. You can always get the maps again from Get the maps at the top.</p>' +
      '<div class="row"><button type="button" class="btn ghost" id="swapOk">Got it</button></div>', function (body) {
      studioButton(body, 'map-swap-studio');
      body.querySelector('#plGo').addEventListener('click', function () { downloadPlaylist(this, body.querySelector('#plErr'), 'map-swap-download'); });
      body.querySelector('#swapOk').addEventListener('click', closeModal);
      var keys = []; mine.forEach(function (c) { keys = keys.concat(c.from, c.to); });
      if (keys.length) S.maps(keys).then(function (found) {
        body.querySelectorAll('.sw-name').forEach(function (el) { var m = found[String(el.getAttribute('data-k')).toLowerCase()]; if (m && m.name) el.textContent = m.name; });
      });
    }, { cls: 'swap', focusClose: true });
    return true;
  }
  // Square playlist cover: Chester on the theme ground.
  function crowCover() {
    var t = theme();
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><radialGradient id="g" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="' + t.palette.ground + '"/><stop offset="1" stop-color="' + t.palette.ground2 + '"/></radialGradient></defs>' +
      '<rect width="256" height="256" fill="url(#g)"/>' + R.hero(128, 120, 3.2, t) + '</svg>';
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { var c = document.createElement('canvas'); c.width = c.height = 256; c.getContext('2d').drawImage(img, 0, 0, 256, 256); resolve(c.toDataURL('image/png')); };
      img.onerror = function () { resolve(''); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  // ---- results image -------------------------------------------------------------------------
  function toDataUrl(url) {
    return fetch(url, { mode: 'cors' }).then(function (r) { if (!r.ok) throw new Error(); return r.blob(); }).then(function (b) {
      return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(b); });
    });
  }
  function fontCss() {
    var fam = theme().fontQuery || 'Grenze+Gotisch:wght@700';
    var url = 'https://fonts.googleapis.com/css2?family=' + fam + '&family=Atkinson+Hyperlegible:wght@700&display=swap';
    return fetch(url).then(function (r) { return r.text(); }).then(function (css) {
      var urls = css.match(/url\((https:[^)]+)\)/g) || [];
      return Promise.all(urls.map(function (u) { var clean = u.slice(4, -1); return toDataUrl(clean).then(function (d) { css = css.split(clean).join(d); }, function () {}); })).then(function () { return css; });
    }).catch(function () { return ''; });
  }
  // ---- host tools ------------------------------------------------------------------------------
  // Stats: a Host tools tab (hosts only), opened from the Admin card's Stats button, the tab itself,
  // the Today tab's Open stats button, or a #stats link.
  function statsOpen() { return !$('hostDrawer').hidden && hostTab === 'stats'; }
  function renderStats() { var b = $('statsBody'); if (!b) return; b.innerHTML = statsHtml(st()); fillStats(); }
  function openStats() {
    if (!store.isHost) return;
    statsAt = 0;
    if ($('hostDrawer').hidden) openHost('stats'); else showHostTab('stats');
    track('stats-open');
  }
  function openHost(tab) { if (typeof tab === 'string') hostTab = tab; else if (hostTodo().total) hostTab = 'today'; $('hostDrawer').hidden = false; $('scrim').hidden = false; visitsAt = 0; signinAt = 0; renderHost(); $('hostX').focus(); }
  // ---- visit log (host only) ----
  var visitsData = null, visitsAt = 0, visitsAll = false, visitsBusy = false;
  function fillVisits(force) {
    var box = $('visitBox'); if (!box) return;
    if (visitsData && !force && Date.now() - visitsAt < 30000) { drawVisits(box); return; }
    if (visitsData) drawVisits(box);
    if (visitsBusy || !store.visits) return;
    visitsBusy = true;
    store.visits().then(function (r) { visitsBusy = false; if (r && r.visits) { visitsData = r; visitsAt = Date.now(); } var b = $('visitBox'); if (b) drawVisits(b); }, function () { visitsBusy = false; var b = $('visitBox'); if (b && !visitsData) b.innerHTML = '<p class="why">Couldn\'t load the visits right now.</p>'; });
  }
  // How long ago a visit ended: just now, minutes, then hours up to a day, days, months and years.
  // (Named apart from agoText, which the "while you were away" note uses for a plain length of time.)
  function visitAgo(t) {
    var m = Math.floor((Date.now() - t) / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
    var n = function (k, unit) { return k + ' ' + unit + (k === 1 ? '' : 's') + ' ago'; };
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    if (h < 24) return n(h, 'hour');
    if (d < 30) return n(d, 'day');
    if (d < 365) return n(Math.floor(d / 30), 'month');
    return n(Math.floor(d / 365), 'year');
  }
  // ---- sign-in problems log (host only): who couldn't sign in or join, when (Eastern), and why ----
  var signinData = null, signinAt = 0, signinBusy = false;
  function fillSignins(force) {
    var box = $('signinBox'); if (!box) return;
    if (signinData && !force && Date.now() - signinAt < 30000) { drawSignins(box); return; }
    if (signinData) drawSignins(box);
    if (signinBusy || !store.signins) return;
    signinBusy = true;
    store.signins().then(function (r) { signinBusy = false; if (r && r.log) { signinData = r; signinAt = Date.now(); } var b = $('signinBox'); if (b) drawSignins(b); }, function () { signinBusy = false; var b = $('signinBox'), sec = $('signinSec'); if (b && !signinData) { b.innerHTML = '<p class="why">Couldn\'t load the sign-in problems right now.</p>'; if (sec) sec.hidden = false; } });
  }
  function etStamp(t) { return new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; }
  // When a Discord account was made, from its id (the first bits are a timestamp). '' for anything that isn't an id.
  function discordSince(id) {
    try { if (!/^\d{15,22}$/.test(String(id || ''))) return ''; var t = Math.floor(Number(id) / 4194304) + 1420070400000; return new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); } catch (e) { return ''; }
  }
  function drawSignins(box) {
    var list = (signinData && signinData.log) || [], sec = $('signinSec');
    if (sec) sec.hidden = !list.length;
    if (!list.length) { box.innerHTML = ''; return; }
    var blUrl = function (id) { return 'https://beatleader.com/u/' + encodeURIComponent(id); };
    var html = '<ol class="sign-list">' + list.map(function (e) {
      var times = e.n > 1 ? ' <span class="sign-n">' + e.n + ' times</span>' : '';
      // Entries from before the headline was kept show the full reason instead.
      var head = e.what ? '<div class="sg-head" title="' + esc(e.why || '') + '">' + esc(e.what) + times + (e.vet ? ' <span class="sg-dim">Taken off at the check before the start</span>' : '') + '</div>'
        : '<div class="sign-why">' + esc(e.why || '') + times + '</div>';
      var kv = [];
      var typed = e.typed || e.bl;
      if (typed) kv.push([e.typed ? 'Entered' : 'BeatLeader ID', '<code>' + esc(typed) + '</code>' + (e.via ? ' <span class="sg-dim">with ' + (e.via === 'ask' ? 'Ask the host' : 'Join') + '</span>' : '')]);
      if (e.err) kv.push([e.code === 'server-error' ? 'Server error' : e.code === 'acc-error' ? 'AccSaber said' : 'Discord said', '<code>' + esc(e.err) + '</code>']);
      if (e.handle) kv.push(['Signed in as', '@' + esc(e.handle)]);
      if (e.acc) kv.push(['AccSaber', '<a href="https://accsaber.com/players/' + encodeURIComponent(e.acc) + '" target="_blank" rel="noopener">' + esc(e.accName || e.acc) + '</a>']);
      if (e.blName) kv.push(['Profile', '<a href="' + blUrl(e.bl) + '" target="_blank" rel="noopener">' + esc(e.blName) + '</a>']);
      if (e.code === 'other-discord' && e.blDiscord) kv.push(['Profile linked to', '<span class="bad">' + esc(e.blDiscordName || 'Another account') + '</span> <span class="sg-dim">' + esc(e.blDiscord) + '</span>']);
      if (e.code === 'no-link' && e.blName) kv.push(['Profile linked to', '<span class="bad">No Discord</span>']);
      if (e.blClans && e.code === 'bl-clan') kv.push(['Their clans', '<span class="bad">' + (e.blClans.length ? esc(e.blClans.join(', ')) : 'None') + '</span>']);
      if (e.accClan != null) kv.push(['AccSaber clan', '<span' + (e.code === 'acc-clan' ? ' class="bad"' : '') + '>' + esc(e.accClan || 'None') + '</span>']);
      if (e.from) kv.push(['Started by', '<span class="bad">Discord ' + esc(e.from) + '</span>']);
      if (e.takenBy) kv.push(['Already used by', '<span class="bad">' + esc(e.takenBy) + '</span>']);
      if (!e.blName && e.bl && !e.typed) kv[0] = ['BeatLeader', '<a href="' + blUrl(e.bl) + '" target="_blank" rel="noopener">' + esc(e.bl) + '</a>'];
      var since = discordSince(e.id);
      var l2 = [e.loc, e.dev, since ? 'Discord since ' + since : ''].filter(Boolean);
      // Where it came from: the IP (with a copy button) and network, then place, browser and Discord account age, then the error code.
      var net = '<div class="sg-net">' + (e.ip || e.isp ? '<div class="l1">' +
        (e.ip ? '<code>' + esc(e.ip) + '</code><button type="button" class="sg-copy" data-h="signin-copy" data-ip="' + esc(e.ip) + '" aria-label="Copy IP address" title="Copy IP address"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg></button>' : '') +
        (e.isp ? '<span class="sg-isp">' + esc(e.isp) + '</span>' : '') + '</div>' : '') +
        '<div class="l2">' + l2.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '<span class="code">Error <code>' + esc(e.code) + '</code></span></div></div>';
      return '<li class="sign-row"><div class="sign-top"><b class="sign-name">' + esc(e.name || 'Unknown player') + '</b>' + (e.id ? '<span class="sign-id">Discord ' + esc(e.id) + '</span>' : '') +
        '<span class="vis-tag">' + esc(e.game || 'Sign-in step') + '</span><span class="sign-time">' + esc(etStamp(e.at)) + '</span></div>' + head +
        (kv.length ? '<dl class="sg-kv">' + kv.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>' : '') +
        (e.fix ? '<div class="sign-fix"><b>To fix:</b> ' + esc(e.fix) + '</div>' : '') + net + '</li>';
    }).join('') + '</ol><div class="row"><button type="button" class="btn small ghost" data-h="signins-clear">Clear log</button></div>' +
      '<p class="snote">The newest ' + ((signinData && signinData.max) || 100) + ' are kept.</p>';
    box.innerHTML = html;
  }
  function drawVisits(box) {
    var list = (visitsData && visitsData.visits) || [], s = st();
    if (!list.length) { box.innerHTML = '<p class="why">No visits yet.</p>'; return; }
    var clock = function (t) { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
    var dayOf = function (t) { var d = new Date(t), today = new Date(), y = new Date(Date.now() - 86400000); if (d.toDateString() === today.toDateString()) return 'Today'; if (d.toDateString() === y.toDateString()) return 'Yesterday'; return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }); };
    var dur = function (ms) { var m = Math.round(ms / 60000); if (m < 1) return 'under a minute'; if (m < 60) return m + ' min'; return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
    var who = function (v) { return (s && (s.players['d' + v.id] || s.players[v.id])) || null; };
    var ava = function (v) { var p = who(v) || (v.avatar ? { id: 'd' + v.id, name: v.name || '?', avatar: v.avatar } : null); var pl = who(v), img = p ? avatarHtml(p, 'vis-ava') : '<span class="vis-ava guest">' + esc(R.initials(v.name || '?')) + '</span>';
      var pf = profile(pl);
      if (pf) return '<a class="vis-bl" href="' + pf.url + '" target="_blank" rel="noopener" title="' + esc(pl.name) + ' on ' + pf.site + '" aria-label="Open ' + esc(pl.name) + ' on ' + pf.site + '">' + img + '</a>';
      return img; };
    var nameOf = function (v) { return '<span class="vis-name"><b>' + esc(v.name) + '</b>' + (v.player ? '' : '<span class="vis-tag">not playing</span>') + '</span>'; };
    var plural = function (k, w) { return '<b>' + k + '</b> ' + w + (k === 1 ? '' : 's'); };
    var live = list.filter(function (v) { return v.open; }), past = list.filter(function (v) { return !v.open; });
    var people = {}; list.forEach(function (v) { people[v.id] = 1; });
    var html = '<div class="vis-stats">' + (live.length ? '<span class="vis-stat on"><span class="vis-dot" aria-hidden="true"></span><b>' + live.length + '</b> on now</span>' : '') +
      '<span class="vis-stat">' + plural(list.length, 'visit') + '</span><span class="vis-stat">' + plural(Object.keys(people).length, 'person').replace('persons', 'people') + '</span><span class="vis-stat soft">last 2 weeks</span></div>';
    if (live.length) html += '<div class="vis-live">' + live.map(function (v) {
      return '<div class="vis-row live">' + ava(v) + '<div class="vis-main">' + nameOf(v) + '<span class="vis-sub">On since ' + clock(v.start) + ' · ' + dur(Date.now() - v.start) + '</span></div><span class="vis-now"><span class="vis-dot" aria-hidden="true"></span>On now</span></div>';
    }).join('') + '</div>';
    var shown = visitsAll ? past : past.slice(0, 30), count = {};
    shown.forEach(function (v) { var d = dayOf(v.start); count[d] = (count[d] || 0) + 1; });
    var lastDay = '';
    if (shown.length) {
      html += '<ol class="visit-list">';
      shown.forEach(function (v) {
        var day = dayOf(v.start); if (day !== lastDay) { html += '<li class="visit-day"><span>' + esc(day) + '</span><span class="vd-n">' + count[day] + (count[day] === 1 ? ' visit' : ' visits') + '</span></li>'; lastDay = day; }
        var endT = v.end || v.last;
        html += '<li class="vis-row">' + ava(v) + '<div class="vis-main">' + nameOf(v) + '<span class="vis-sub">' + clock(v.start) + ' – ' + clock(endT) + ' · ' + dur(endT - v.start) + '</span></div><span class="vis-ago" data-ago="' + endT + '">' + visitAgo(endT) + '</span></li>';
      });
      html += '</ol>';
    }
    if (past.length > shown.length) html += '<button type="button" class="btn small ghost" data-h="visits-more">Show all ' + past.length + '</button>';
    box.innerHTML = html;
  }
  // ---- Stats tab (host only): how the game is going, from the game itself, plus the server's daily
  // tally, notifications, people who signed in but never joined, and GoatCounter visitors ----
  var statsData = null, statsAt = 0, statsBusy = false, statsMore = {};
  function fillStats(force) {
    var box = $('statsNudge'); if (!box) return;
    if (statsData) drawStatsLive();
    if ((statsData && !force && Date.now() - statsAt < 60000) || statsBusy || !store.hostStats) return;
    statsBusy = true;
    store.hostStats(force).then(function (r) { statsBusy = false; if (r && !r.error) { statsData = r; statsAt = Date.now(); } if (statsOpen()) renderStats(); }, function () { statsBusy = false; var b = $('statsNudge'); if (b && !statsData) b.innerHTML = '<p class="why">Couldn\'t load the stats right now.</p>'; });
  }
  function sBar(lab, n, max, cls, right) {
    return '<div class="gsb"><span class="gsl">' + lab + '</span><span class="gst"><em class="' + (cls || '') + '" style="width:' + (max ? Math.max(2, Math.round(n / max * 100)) : 0) + '%"></em></span><span class="gsn">' + (right != null ? right : n) + '</span></div>';
  }
  function sCard(k, v, sub, cls) { return '<div class="sc' + (cls ? ' ' + cls : '') + '"><span class="sk">' + k + '</span><b>' + v + '</b>' + (sub ? '<em>' + sub + '</em>' : '') + '</div>'; }
  function sMore(key, n, shown) { return n > shown ? '<button type="button" class="btn small ghost" data-h="stats-more" data-k="' + key + '">Show all ' + n + '</button>' : ''; }
  function blWrap(p, inner) { var pf = profile(p); return pf ? '<a class="srow" href="' + pf.url + '" target="_blank" rel="noopener" title="' + esc(p.name) + ' on ' + pf.site + '">' + inner + '</a>' : '<div class="srow">' + inner + '</div>'; }
  // Everything the game state alone can tell.
  function statsFromState(s) {
    var T = (s.tally && s.tally.p) || {}, ev = s.events, o = { clears: 0, missions: 0, weeklies: 0, rolls: 0, accSum: 0, accN: 0, per: {}, maps: {} };
    Object.keys(T).forEach(function (pid) { var t = T[pid], q = o.per[pid] = o.per[pid] || { n: 0, m: 0, aS: 0, aN: 0 }; o.missions += t.missions || 0; o.weeklies += t.weeklies || 0; q.m += t.missions || 0; o.clears += t.clears; o.rolls += t.rolls; o.accSum += t.accSum; o.accN += t.accN; q.n += t.clears; q.aS += t.accSum; q.aN += t.accN; });
    ev.forEach(function (e) {
      if (e.t === 'roll') o.rolls++;
      if (e.t === 'weekly') o.weeklies++;
      if (e.t === 'mission') { o.missions++; (o.per[e.pid] = o.per[e.pid] || { n: 0, m: 0, aS: 0, aN: 0 }).m++; }
      if (e.t !== 'cleared') return;
      var q = o.per[e.pid] = o.per[e.pid] || { n: 0, m: 0, aS: 0, aN: 0 }; o.clears++; q.n++;
      if (e.proof && e.proof.acc) {
        o.accSum += e.proof.acc; o.accN++; q.aS += e.proof.acc; q.aN++;
        var k = (e.bsr || [])[0]; if (k) { var m = o.maps[k] = o.maps[k] || { n: 0, sum: 0, best: 0 }; m.n++; m.sum += e.proof.acc; m.best = Math.max(m.best, e.proof.acc); }
      }
    });
    return o;
  }
  function statsHtml(s) {
    var signup = s.status === 'signup', over = s.status === 'finished', day = s.day, o = statsFromState(s), P = {};
    var ids = s.order, racing = ids.filter(function (pid) { return s.players[pid].route && !s.players[pid].finished; });
    var rank = E.ranking(s), left = {}; rank.forEach(function (r) { left[r.pid] = r; });
    var html = '<section class="hsec"><div class="thread-head"><h3>' + esc(s.title) + (signup ? ', sign-ups' : over ? ', final' : ', day ' + day) + '</h3><button type="button" class="icon-btn refresh-btn" data-h="stats-refresh" aria-label="Refresh" title="Refresh"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20.5V16h-4.5"/></svg></button></div><div class="sgrid">';
    var d = statsData, on = d && d.notify ? d.notify.on.length : null, lurk = d ? d.lurkers.length : null;
    var claims = ids.reduce(function (a, pid) { return a + s.players[pid].claims.length; }, 0), onMap = ids.reduce(function (a, pid) { return a + s.players[pid].tasks.length; }, 0);
    // The same cards at every stage, so the layout never changes; before the start they say what's coming.
    var routed = ids.filter(function (pid) { return s.players[pid].route; }).length;
    var acc = E.isAcc(s), missionToday = racing.filter(function (pid) { return E.accDaily(s, s.players[pid]); }).length;
    // Weekly bonus rolls for the players in the game: used = earned minus still saved (only a weekly roll spends one).
    var wkEarned = 0, wkUsed = 0;
    if (acc) ids.forEach(function (pid) { var w = playerStats(s, pid).weeklies, q = s.players[pid]; wkEarned += w; wkUsed += Math.max(0, w - (q.accBonus || 0)); });
    var rolledToday = racing.filter(function (pid) { return s.players[pid].rolledDay === day; }).length, clearsToday = signup ? 0 : ev(s, day);
    var escaped = ids.filter(function (pid) { return s.players[pid].finished; }).length, spots = Math.max(0, 3 - escaped);
    html += sCard('Players', ids.length, signup ? routed + ' picked a route' : over ? 'Game over' : racing.length + ' still racing', 'hero') +
      (signup ? sCard('Starts', s.startsAt ? '<span data-countdown="' + s.startsAt + '">' + fmtLeft(s.startsAt - Date.now()) + '</span>' : '-', s.startsAt ? esc(startWhen(s.startsAt)) : 'No start time yet')
        : over ? sCard('Rolls', o.rolls, 'over ' + day + ' days') : sCard('Rolled today', rolledToday + '<small> / ' + racing.length + '</small>', racing.length ? Math.round(rolledToday / racing.length * 100) + '% of racers' : '')) +
      (acc ? sCard('Player-days with a daily', o.missions, signup ? 'Counts from the first day' : over ? o.rolls + ' rolls' : clearsToday + ' today') +
        sCard('Weekly bonus rolls', signup ? o.weeklies : wkUsed + '<small> / ' + wkEarned + '</small>', signup ? 'Counts from the first day' : 'used / earned so far')
      : sCard('Maps cleared', o.clears, signup ? 'Counts from the first roll' : over ? o.rolls + ' rolls' : clearsToday + ' today') +
        sCard('Average accuracy', o.accN ? (o.accSum / o.accN * 100).toFixed(2) + '%' : '-', o.accN ? 'across ' + o.accN + ' clears' : 'No clears yet')) +
      sCard('Made it out', escaped, spots ? spots + ' podium spot' + (spots === 1 ? '' : 's') + (escaped ? ' left' : ' open') : 'Podium is full', 'gold') +
      (acc ? sCard('Mission done today', signup ? '-' : missionToday + '<small> / ' + racing.length + '</small>', signup ? 'Counts from the first day' : over ? 'Game over' : (racing.length - missionToday) + ' still need one')
        : sCard('On a map', onMap, signup ? 'Maps come with the first rolls' : claims ? claims + ' run' + (claims === 1 ? '' : 's') + ' for you to approve' : 'Nothing to approve'));
    html += sCard('Notifications on', on == null ? '…' : on + '<small> / ' + ids.length + '</small>', on == null ? '' : d.notify.devices + ' device' + (d.notify.devices === 1 ? '' : 's') + ' signed up') +
      sCard('Signed in, not in', lurk == null ? '…' : lurk, lurk == null ? '' : 'Never joined the game');
    html += '</div></section>';
    {
      // Slipping: still racing, no roll in two or more days.
      var slip = racing.filter(function (pid) { return !over && (s.players[pid].rolledDay || 0) <= day - 2; }).map(function (pid) { return { p: s.players[pid], idle: day - (s.players[pid].rolledDay || 0), never: !s.players[pid].rolledDay }; }).sort(function (a, b) { return b.idle - a.idle; });
      if (!over) slip = ids.filter(function (pid) { return !s.players[pid].route; }).map(function (pid) { return { p: s.players[pid], noroute: true }; }).concat(slip);
      if (!over) P.slip = '<section class="hsec"><h3>Might be slipping <small>no route, or no roll in 2+ days. Tap one for ' + (acc ? 'AccSaber' : 'BeatLeader') + '</small></h3><div class="sbox slist">' + (slip.length ? slip.slice(0, statsMore.slip ? 999 : 6).map(function (x) {
        var r = left[x.p.id];
        if (x.noroute) return blWrap(x.p, avatarHtml(x.p, 'vis-ava') + '<span class="sn2"><b>' + esc(x.p.name) + '</b><em>Signed up but hasn\'t picked a route, so can\'t roll</em></span><span class="sidle">No route</span>');
        return blWrap(x.p, avatarHtml(x.p, 'vis-ava') + '<span class="sn2"><b>' + esc(x.p.name) + '</b><em>' + (r ? r.left + ' to go · ' : '') + esc(s.board.routeInfo[x.p.route].name) + '</em></span><span class="sidle">' + (x.never ? 'Never rolled' : x.idle + ' days') + '</span>');
      }).join('') + (statsMore.slip ? '' : sMore('slip', slip.length, 6)) : '<p class="why">' + (signup ? 'Everyone has picked a route. Players who stop rolling show up here once the game starts.' : 'Everyone still racing rolled today or yesterday.') + '</p>') + '</div></section>';
      // Funnel
      var steps = [['Signed up', ids.length], ['Picked a route', ids.filter(function (pid) { return s.players[pid].route; }).length], ['Rolled at least once', ids.filter(function (pid) { return s.players[pid].rolls > 0 || (s.tally && s.tally.p && s.tally.p[pid] && s.tally.p[pid].rolls); }).length], [E.isAcc(s) ? 'Finished a mission' : 'Cleared a map', ids.filter(function (pid) { return o.per[pid] && (E.isAcc(s) ? o.per[pid].m : o.per[pid].n); }).length], ['Made it out', ids.filter(function (pid) { return s.players[pid].finished; }).length]];
      P.funnel = '<section class="hsec"><h3>From sign-up to the ' + esc(theme().goal || 'exit') + '</h3><div class="sbox">' + steps.map(function (x, i) { return sBar(x[0], x[1], steps[0][1], i === steps.length - 1 ? 'g' : '', '<b>' + x[1] + '</b> <small>' + (steps[0][1] ? Math.round(x[1] / steps[0][1] * 100) : 0) + '%</small>'); }).join('') + '</div></section>';
    }
    // Routes
    var rk = Object.keys(s.board.routes);
    if (rk.length) P.routes = '<section class="hsec"><h3>Routes</h3><div class="rgrid">' + rk.map(function (k, i) {
      var ps = ids.filter(function (pid) { return s.players[pid].route === k; }), live = ps.filter(function (pid) { return left[pid] && !left[pid].escaped; });
      var avg = live.length ? (live.reduce(function (a, pid) { return a + left[pid].left; }, 0) / live.length).toFixed(1) : null, out = ps.filter(function (pid) { return s.players[pid].finished; }).length;
      return sCard((i ? '🌊 ' : '🛤️ ') + esc(s.board.routeInfo[k].name), ps.length + '<small> player' + (ps.length === 1 ? '' : 's') + '</small>', signup ? (ps.length ? 'Picked so far' : 'Nobody yet') : out + ' out' + (avg ? ' · ' + avg + ' to go on average' : ''));
    }).join('') + '</div></section>';
    {
      var songName = function (k) { var f = songFor(k); return f && f.name ? f.name : '!bsr ' + k; };
      var mlist = Object.keys(o.maps).map(function (k) { var m = o.maps[k]; return { k: k, n: m.n, avg: m.sum / m.n, best: m.best }; });
      var hard = mlist.filter(function (m) { return m.n >= 3; }).sort(function (a, b) { return a.avg - b.avg; }).slice(0, 5);
      var most = mlist.slice().sort(function (a, b) { return b.n - a.n || b.best - a.best; }).slice(0, 5);
      var wait = function (msg) { return '<p class="why">' + msg + '</p>'; };
      P.hard = '<section class="hsec"><h3>Hardest maps <small>lowest average accuracy, 3+ clears</small></h3><div class="sbox">' + (hard.length ? hard.map(function (m) { return sBar(esc(songName(m.k)), Math.max(0, m.avg - 0.8), 0.2, 'a', (m.avg * 100).toFixed(1) + '%'); }).join('') : wait(signup ? 'Shows once maps have been cleared. A map needs 3 clears to count.' : 'No map has 3 clears yet.')) + '</div></section>';
      P.most = '<section class="hsec"><h3>Most played maps</h3><div class="sbox">' + (most.length ? most.map(function (m) { return sBar(esc(songName(m.k)), m.n, most[0].n, '', '<b>' + m.n + '</b> <small>best ' + (m.best * 100).toFixed(1) + '%</small>'); }).join('') : wait(signup ? 'Shows once the game starts and maps get cleared.' : 'No clears yet.')) + '</div></section>';
      // Reactions
      var rc = {}, rtot = 0; Object.keys(s.reactions || {}).forEach(function (id) { var r = s.reactions[id]; Object.keys(r).forEach(function (k) { rc[k] = (rc[k] || 0) + r[k].length; rtot += r[k].length; }); });
      var rtop = Object.keys(rc).sort(function (a, b) { return rc[b] - rc[a]; }).slice(0, 6), th = theme();
      P.rx = '<section class="hsec"><h3>Reactions <small>' + rtot + ' on moments still in the thread</small></h3><div class="sbox emo">' + (rtop.length ? rtop.map(function (k) { return '<span class="ech">' + X.rxIcon(k, th) + '<span>' + esc(X.rxLabel(k, th)) + '</span><b>' + rc[k] + '</b></span>'; }).join('') : wait('Nobody has reacted to a moment yet.')) + '</div></section>';
      // Everyone
      // Everyone, in standings order, then anyone without a route.
      var allRows = rank.concat(over ? [] : ids.filter(function (pid) { return !s.players[pid].route; }).map(function (pid) { return { pid: pid, noroute: true }; }));
      var rows = allRows.slice(0, statsMore.all ? 999 : 10);
      P.all = '<section class="hsec"><h3>Everyone <small>tap one for ' + (acc ? 'AccSaber' : 'BeatLeader') + '</small></h3><div class="sbox ptab"><div class="pth"><span>#</span><span>Player</span><span>' + (acc ? 'Missions' : 'Maps') + '</span><span>' + (acc ? 'Lifelines' : 'Acc') + '</span><span>Rolled</span></div>' + rows.map(function (r) {
        var p = s.players[r.pid], q = o.per[r.pid] || { n: 0, m: 0, aN: 0 }, gap = day - (p.rolledDay || 0);
        var last = r.noroute ? 'No route' : signup ? 'Not yet' : r.escaped ? 'Out d' + r.day : !p.rolledDay ? 'Never' : gap === 0 ? 'Today' : gap + (gap === 1 ? ' day' : ' days');
        var inner = '<span>' + (r.noroute || signup ? '–' : r.escaped && r.place <= 3 ? ['🥇', '🥈', '🥉'][r.place - 1] : r.place) + '</span><span class="pnm">' + avatarHtml(p, 'vis-ava') + '<b>' + esc(p.name) + '</b></span><span>' + (acc ? q.m || 0 : q.n) + '</span><span>' + (acc ? E.lifeLeft(p) : q.aN ? (q.aS / q.aN * 100).toFixed(1) + '%' : '-') + '</span><span class="' + (r.noroute || (!signup && !r.escaped && !over && gap >= 2) ? 'cold' : '') + '">' + last + '</span>';
        var pf = profile(p);
        return pf ? '<a class="ptr" href="' + pf.url + '" target="_blank" rel="noopener">' + inner + '</a>' : '<div class="ptr">' + inner + '</div>';
      }).join('') + (allRows.length ? '' : wait('Nobody has signed up yet.')) + (statsMore.all ? '' : sMore('all', allRows.length, 10)) + '</div></section>';
    }
    // Grouped by what you'd do with it: who to nudge first, then the race, activity, maps and visitors.
    var grp = function (t, sub) { return '<h2 class="sgroup">' + t + (sub ? ' <small>' + sub + '</small>' : '') + '</h2>'; }, loading = statsData ? '' : '<p class="why">Loading</p>';
    html += grp('Who to nudge', 'players to message in Discord') + (P.slip || '') + '<div id="statsNudge">' + loading + '</div>' +
      grp('The race') + (P.all || '') + (P.routes || '') + (P.funnel || '') +
      grp('Activity') + '<div id="statsActivity">' + loading + '</div>' +
      (acc ? '' : grp('Maps') + (P.hard || '') + (P.most || '')) + (P.rx || '') +
      grp('Visitors', 'from GoatCounter') + '<div id="statsGC">' + loading + '</div>';
    return html;
    function ev(s, d) { var t = E.isAcc(s) ? 'mission' : 'cleared'; return s.events.filter(function (e) { return e.t === t && e.day === d; }).length; }
  }
  // ---- GoatCounter in the Stats tab: plain names, a line on what each one means, and small icons ----
  // Site icons and flags come from the game server's /api/icon (cached there for a week).
  var GC_ICON = ((window.CGConfig && window.CGConfig.api) || '') + '/api/icon';
  var GC_GLYPH = {
    direct: '<path d="M4 12h11"/><path d="M11 7l5 5-5 5"/><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
    tablet: '<rect x="4.5" y="3" width="15" height="18" rx="2.2"/><path d="M11 18h2"/>',
    laptop: '<rect x="5" y="5" width="14" height="10" rx="1.4"/><path d="M2.5 19h19"/>',
    monitor: '<rect x="2.5" y="3.5" width="19" height="13" rx="1.6"/><path d="M9 20.5h6M12 16.5v4"/>',
    unknown: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 3.6"/><path d="M12 17.2h.01"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'
  };
  function gcIcon(src, label) {
    var l = esc(String(label || '?').replace(/^(your|the) /i, '').charAt(0).toUpperCase() || '?');
    if (!src) return '<span class="gic mono">' + l + '</span>';
    var k = src.slice(0, 2), v = src.slice(2);
    if (k === 'g:') return '<span class="gic gl"><svg viewBox="0 0 24 24" aria-hidden="true">' + (GC_GLYPH[v] || GC_GLYPH.unknown) + '</svg></span>';
    if (k === 's:') return '<span class="gic st">' + STUDIO_LOGO + '</span>';
    if (k === 'b:') return '<span class="gic st"><span class="studio-logo" aria-hidden="true"><svg viewBox="0 0 64 64">' + BSG_LOGO.replace(/bsgTile/g, 'bsgTileGc') + '</svg></span></span>';
    var url = k === 'f:' ? GC_ICON + '?f=' + encodeURIComponent(v) : k === 'u:' ? GC_ICON + '?u=' + encodeURIComponent(v) : GC_ICON + '?d=' + encodeURIComponent(v);
    return '<span class="gic' + (k === 'f:' ? ' flag' : '') + '"><img src="' + esc(url) + '" alt="" loading="lazy" decoding="async" data-l="' + l + '"></span>';
  }
  // An icon that can't load turns into the first letter.
  document.addEventListener('error', function (e) { var t = e.target; if (t && t.tagName === 'IMG' && t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('gic')) { var p = t.parentNode; p.className = 'gic mono'; p.textContent = t.getAttribute('data-l') || '?'; } }, true);
  // Where a visit came from: [pattern on the site name, plain name, what it means, icon]. utm_source tags ("discord",
  // "github") and real sites ("discord.com") land on the same row.
  var GC_SRC = [
    [/^$/, 'Opened the link directly', 'Typed or pasted it, a bookmark, or an app that hides where the click came from (the Discord app on PC and phone usually does)', 'g:direct'],
    [/(^|\.)beatsabergames\.com$/, 'Beat Saber Games', 'The game itself, like moving between its own pages', 'b:'],
    [/discord(app)?\.(com|gg)$|com\.discord|^discord$/, 'Discord', 'A link in a Discord post or message. Can include people coming back from the Discord sign-in page', 'd:discord.com'],
    [/^bio\.beatleader\.|(^|\.)beatleader\.(com|xyz|net|pro)$|^beatleader$/, 'BeatLeader', 'A link on BeatLeader, like a profile bio', 'd:beatleader.com'],
    [/(^|\.)beatsaver\.com$/, 'BeatSaver', 'A link on a BeatSaver map or profile page', 'd:beatsaver.com'],
    [/(^|\.)accsaber\.com$/, 'AccSaber', 'A link on AccSaber', 'd:accsaber.com'],
    [/(^|\.)github\.com$|^github$/, 'GitHub', 'The game\'s GitHub page or README', 'd:github.com'],
    [/^(www\.)?google\.|^google$/, 'Google search', 'Found the game by searching Google', 'd:google.com'],
    [/(^|\.)bing\.com$|^bing$/, 'Bing', 'Found it by searching Bing', 'd:bing.com'],
    [/duckduckgo/, 'DuckDuckGo', 'Found it by searching DuckDuckGo', 'd:duckduckgo.com'],
    [/(^|\.)reddit\.com$|redd\.it$|^reddit$/, 'Reddit', 'A link in a Reddit post or comment', 'd:reddit.com'],
    [/(^|\.)youtube\.com$|youtu\.be$|^youtube$/, 'YouTube', 'A link in a YouTube video or comment', 'd:youtube.com'],
    [/(^|\.)twitch\.tv$|^twitch$/, 'Twitch', 'A link in a Twitch stream or chat', 'd:twitch.tv'],
    [/(^|\.)(x|twitter)\.com$|^t\.co$|^(x|twitter)$/, 'X (Twitter)', 'A link in a post on X', 'd:x.com'],
    [/(^|\.)chatgpt\.com$|^chat\.openai\.com$/, 'ChatGPT', 'Someone asked ChatGPT and it linked the game', 'd:chatgpt.com'],
    [/(^|\.)claude\.ai$/, 'Claude', 'A link from Claude', 'd:claude.ai'],
    [/^gemini\.google\./, 'Gemini', 'Someone asked Gemini and it linked the game', 'd:gemini.google.com'],
    [/(^|\.)perplexity\.ai$/, 'Perplexity', 'Someone asked Perplexity and it linked the game', 'd:perplexity.ai'],
    [/(^|\.)mickool\.net$/, 'mickool.net', 'Your own site', 'd:mickool.net'],
    [/workers\.dev$/, 'The game server', 'Coming back from sign-in through the game server', 'g:link'],
    [/^(localhost|127\.0\.0\.1)/, 'Local testing', 'You, testing on your own computer', 'g:laptop']
  ];
  var GC_REPO = { 'playlist-studio': ['Playlist Studio', 's:'], 'reesaber-studio': ['ReeSaber Studio', 'u:https://spanky3651.github.io/reesaber-studio/'], 'hsv-config-generator': ['HSV Config Generator', 'u:https://spanky3651.github.io/hsv-config-generator/'], 'studio-sync': ['Studio Sync page', 's:'] };
  function gcSource(r) {
    var raw = String(r.name || ''), full = raw.replace(/^[a-z-]+:\/\//i, '').toLowerCase(), host = full.replace(/\/.*$/, ''), path = full.slice(host.length);
    if (/^spanky3651\.github\.io$/.test(host)) {
      var repo = (path.split('/')[1] || '').replace(/[?#].*$/, ''), m = GC_REPO[repo];
      if (repo === 'chesters-escape') return { label: 'Beat Saber Games', note: 'The game itself, at its old GitHub address', icon: 'b:' };
      return m ? { label: m[0], note: 'Clicked through from your ' + m[0], icon: m[1] } : { label: 'Your GitHub pages', note: 'Clicked through from one of your other pages', icon: 'd:github.com' };
    }
    if (/^(playlist-studio|studio-sync)$/.test(host)) return { label: GC_REPO[host][0], note: 'Clicked through from your ' + GC_REPO[host][0], icon: 's:' };
    for (var i = 0; i < GC_SRC.length; i++) if (GC_SRC[i][0].test(host)) return { label: GC_SRC[i][1], note: GC_SRC[i][2], icon: GC_SRC[i][3] };
    if (r.scheme === 'c') return { label: raw.replace(/[-_]+/g, ' ').replace(/^./, function (x) { return x.toUpperCase(); }), note: 'A link you tagged with utm_source=' + raw, icon: 'g:link' };
    return { label: host.replace(/^www\./, '') || 'Somewhere else', note: 'A link on that site', icon: /\./.test(host) ? 'd:' + host.replace(/^www\./, '') : '' };
  }
  var GC_CAMP = { readme: ['The game\'s GitHub README', 'd:github.com'], site: ['Links in your other tools\' footers', 'g:link'], 'cross-link': ['Links between your tools', 'g:link'], 'profile-bio': ['Your BeatLeader profile bio', 'd:beatleader.xyz'], launch: ['Launch post', 'g:link'] };
  // GoatCounter's six screen-size groups (by id, with the name as a fallback for older answers).
  var GC_SIZE = { phone: ['Phones', 'Phone-size screens', 'g:phone'], largephone: ['Big phones and small tablets', 'Large phones, phones held sideways, small tablets', 'g:phone'], tablet: ['Tablets and small laptops', 'Tablet-size screens', 'g:tablet'], desktop: ['Laptops and desktops', 'Regular computer screens', 'g:laptop'], desktophd: ['Big monitors', 'Screens bigger than full HD', 'g:monitor'], unknown: ['Screen size unknown', 'The browser didn\'t say', 'g:unknown'] };
  function gcSizeKey(r) { if (r.id && GC_SIZE[r.id]) return r.id; var n = String(r.name || '').toLowerCase(); return /larger than hd|desktophd/.test(n) ? 'desktophd' : /large phone|small tablet/.test(n) ? 'largephone' : /phone/.test(n) ? 'phone' : /tablet|small laptop/.test(n) ? 'tablet' : /monitor|desktop|computer/.test(n) ? 'desktop' : 'unknown'; }
  var GC_BROWSER = [[/oculus|quest|meta/i, 'Quest browser', 'In the headset', 'd:meta.com'], [/edge/i, '', '', 'u:https://www.microsoft.com/edge'], [/samsung/i, '', '', 'd:samsung.com'], [/opera/i, '', '', 'd:opera.com'], [/firefox/i, '', '', 'u:https://www.mozilla.org/firefox/'],
    [/brave/i, '', '', 'd:brave.com'], [/vivaldi/i, '', '', 'd:vivaldi.com'], [/duckduckgo/i, '', '', 'd:duckduckgo.com'], [/discord/i, 'Discord\'s own browser', 'Opened inside the Discord app', 'd:discord.com'], [/safari/i, '', '', 'u:https://www.apple.com/safari/'], [/chrom/i, '', '', 'u:https://www.google.com/chrome/']];
  var GC_SYSTEM = [[/windows/i, 'u:https://www.microsoft.com/windows'], [/android/i, 'd:android.com'], [/ios|iphone|ipad|mac/i, 'd:apple.com'], [/chrome ?os/i, 'u:https://www.google.com/chromebook/'], [/linux|ubuntu|fedora/i, 'd:kernel.org']];
  // One row: icon, name, what it means, a bar, and count with its share.
  function gcRow(icon, label, note, n, tot, max) {
    var pc = tot ? Math.round(n / tot * 100) : 0;
    return '<div class="grow">' + gcIcon(icon, label) + '<div class="gnm"><b>' + esc(label) + '</b>' + (note ? '<em>' + esc(note) + '</em>' : '') + '<span class="gbar"><i style="width:' + (max ? Math.max(3, Math.round(n / max * 100)) : 0) + '%"></i></span></div><div class="gnum"><b>' + n + '</b><small>' + (pc < 1 && n ? '<1' : pc) + '%</small></div></div>';
  }
  function gcBlock(title, sub, rows, key, show) {
    if (!rows.length) return '';
    rows = rows.slice().sort(function (a, b) { return b.n - a.n; });   // biggest first, so the bars measure against the top row
    var tot = rows.reduce(function (a, r) { return a + r.n; }, 0), max = rows[0].n, all = statsMore[key];
    return '<div class="gblk"><h4 class="hsub">' + title + (sub ? ' <span class="why">' + sub + '</span>' : '') + '</h4><div class="sbox glist">' + rows.slice(0, all ? 999 : show).map(function (r) { return gcRow(r.icon, r.label, r.note, r.n, tot, max); }).join('') + (all ? '' : sMore(key, rows.length, show)) + '</div></div>';
  }
  // Rows with the same plain name (a tagged "discord" link and discord.com) are added together.
  function gcMerge(list) {
    var by = {}, out = [];
    list.forEach(function (r) { var o = by[r.label]; if (o) { o.n += r.n; if (r.tagged) o.tagged += r.n; } else { by[r.label] = r; r.tagged = r.tagged || 0; out.push(r); } });
    out.forEach(function (r) { if (r.tagged && r.note && !/^A link you tagged/.test(r.note)) r.note += r.tagged === r.n ? '. All on a link you tagged' : '. ' + r.tagged + ' of these on a link you tagged'; });
    return out.sort(function (a, b) { return b.n - a.n; });
  }
  function gcHtml(gc) {
    var gd = gc.days || [], vals = gd.map(function (x) { return x[1]; }), gm = Math.max.apply(null, vals.concat([1]));
    var src = gcMerge((gc.refs || []).map(function (r) { var f = gcSource(r); return { label: f.label, note: f.note, icon: f.icon, n: r.count, tagged: r.scheme === 'c' ? r.count : 0 }; }));
    var srcTot = src.reduce(function (a, r) { return a + r.n; }, 0);
    var sizes = (gc.sizes || []).map(function (r) { var k = GC_SIZE[gcSizeKey(r)]; return { label: k[0], note: k[1], icon: k[2], n: r.count }; }).sort(function (a, b) { return b.n - a.n; });
    var sizeTot = sizes.reduce(function (a, r) { return a + r.n; }, 0), small = sizes.filter(function (r) { return r.icon === 'g:phone' || r.icon === 'g:tablet'; }).reduce(function (a, r) { return a + r.n; }, 0);
    var html = '<div class="sgrid two">' +
      sCard('Visitors', gc.visitors || 0, 'in the last 14 days', 'hero') +
      sCard('Busiest day', gd.length ? Math.max.apply(null, vals) : 0, gd.length ? new Date(gd.reduce(function (a, b) { return b[1] > a[1] ? b : a; })[0] + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : '') +
      sCard('Main way in', src.length ? esc(src[0].label) : '-', src.length && srcTot ? Math.round(src[0].n / srcTot * 100) + '% of visitors' : '') +
      sCard('On a phone or tablet', sizeTot ? Math.round(small / sizeTot * 100) + '%' : '-', sizeTot ? 'the rest on a computer' : '') + '</div>';
    html += '<p class="snote">One person counts once a day, so someone who opens the game on three days counts three times. Your own visits are left out.</p>';
    if (gd.length) html += '<div class="sbox" style="margin-top:10px"><div class="dchart short">' + gd.map(function (x) { var dt = new Date(x[0] + 'T12:00:00'); return '<div class="dc" title="' + esc(dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })) + ': ' + x[1] + ' visitor' + (x[1] === 1 ? '' : 's') + '"><div class="dbars"><i class="v" style="height:' + x[1] / gm * 100 + '%"></i></div><span>' + dt.getDate() + '</span></div>'; }).join('') + '</div><div class="leg"><span><i class="v"></i>Visitors each day</span><span class="lsub">Today is on the right</span></div></div>';
    html += gcBlock('How they found the game', 'the site or app they clicked from', src, 'gsrc', 6);
    var browsers = (gc.browsers || []).map(function (r) { var nm = r.name || 'Unknown', m = null; for (var i = 0; i < GC_BROWSER.length; i++) if (GC_BROWSER[i][0].test(nm)) { m = GC_BROWSER[i]; break; } return { label: m && m[1] ? m[1] : nm, note: m && m[2] ? m[2] : '', icon: m ? m[3] : '', n: r.count }; });
    var systems = (gc.systems || []).map(function (r) { var nm = r.name || 'Unknown', ic = ''; for (var i = 0; i < GC_SYSTEM.length; i++) if (GC_SYSTEM[i][0].test(nm)) { ic = GC_SYSTEM[i][1]; break; } return { label: nm, note: '', icon: ic, n: r.count }; });
    var countries = (gc.countries || []).map(function (r) { var cc = String(r.id || '').slice(0, 2).toLowerCase(); return { label: !r.name || /^\(?unknown\)?$/i.test(r.name) ? 'Couldn\'t tell' : r.name, note: '', icon: /^[a-z]{2}$/.test(cc) && cc !== 'xx' ? 'f:' + cc : 'g:unknown', n: r.count }; });
    html += '<div class="gcols">' + gcBlock('Phone or computer', 'by screen width', sizes, 'gsz', 5) + gcBlock('Browser', '', gcMerge(browsers), 'gbr', 5) + gcBlock('System', '', systems, 'gsy', 5) + gcBlock('Country', '', countries, 'gco', 6) + '</div>';
    return html;
  }
  // The parts that come from the server: days, hours, notifications, the not-joined list and GoatCounter.
  function drawStatsLive() {
    var box = $('statsActivity'), d = statsData, s = st(); if (!box || !d) return;
    var html = '', days = d.daily.days || {}, keys = Object.keys(days).map(Number).sort(function (a, b) { return a - b; }), cl = E.isAcc(s) ? 'missions' : 'clears';
    if (s.status === 'signup' || !keys.length) html += '<section class="hsec"><h3>Each day <small>rolls and ' + cl + '</small></h3><div class="sbox"><p class="why">' + (s.status === 'signup' ? 'Fills in day by day once rolling starts' + (s.startsAt ? ', ' + esc(startWhen(s.startsAt)) : '') + '.' : 'Nobody has rolled yet.') + '</p></div></section>';
    else {
      var all = []; for (var i = 1; i <= Math.max(s.day, keys[keys.length - 1]); i++) all.push([i, (days[i] || [0, 0])[0], (days[i] || [0, 0])[1]]);
      var mx = Math.max.apply(null, all.map(function (x) { return Math.max(x[1], x[2]); })) || 1;
      html += '<section class="hsec"><h3>Each day <small>rolls and ' + cl + '</small></h3><div class="sbox"><div class="dchart">' + all.map(function (x) { return '<div class="dc" title="Day ' + x[0] + ': ' + x[1] + ' rolls, ' + x[2] + ' ' + cl + '"><div class="dbars"><i class="r" style="height:' + x[1] / mx * 100 + '%"></i><i class="c" style="height:' + x[2] / mx * 100 + '%"></i></div><span>' + x[0] + '</span></div>'; }).join('') + '</div><div class="leg"><span><i class="r"></i>Rolls</span><span><i class="c"></i>Clears</span>' + (s.status === 'running' ? '<span class="lsub">Day ' + s.day + ' is today</span>' : '') + '</div></div></section>';
    }
    var hrs = d.daily.hours || [], tot = hrs.reduce(function (a, b) { return a + b; }, 0);
    if (!tot) html += '<section class="hsec"><h3>When people play <small>rolls by hour, your time</small></h3><div class="sbox"><p class="why">Shows the busiest hour once people start rolling, so you know when posts and reminders land best.</p></div></section>';
    else {
      var off = -new Date().getTimezoneOffset() / 60, loc = []; for (var h = 0; h < 24; h++) loc[h] = hrs[((h - Math.round(off)) % 24 + 24) % 24] || 0;
      var hm = Math.max.apply(null, loc), pk = loc.indexOf(hm);
      html += '<section class="hsec"><h3>When people play <small>rolls by hour, your time</small></h3><div class="sbox"><div class="hchart">' + loc.map(function (n, k) { return '<div class="hc" title="' + hourLabel(k) + ': ' + n + '"><i style="height:' + (hm ? n / hm * 100 : 0) + '%"' + (k === pk ? ' class="pk"' : '') + '></i></div>'; }).join('') + '</div><div class="hax"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div><p class="snote">Busiest: <b>' + hourLabel(pk) + '</b>. Posts and reminders land best just before.</p></div></section>';
    }
    box.innerHTML = html; html = '';
    var nudge = '';
    // Notifications
    var on = {}; (d.notify.on || []).forEach(function (pid) { on[pid] = 1; });
    var offList = s.order.filter(function (pid) { return !on[pid]; }), onList = s.order.filter(function (pid) { return on[pid]; });
    nudge += '<section class="hsec"><h3>Notifications <small>roll reminders on a phone or computer</small></h3><div class="sbox">' + sBar('Turned on', d.notify.on.length, s.order.length, 'g', '<b>' + d.notify.on.length + '</b> <small>' + (s.order.length ? Math.round(d.notify.on.length / s.order.length * 100) : 0) + '%</small>') + sBar('Not yet', offList.length, s.order.length, '', '<b>' + offList.length + '</b>') +
      // Who has them on (in sign-up order), so the host knows who a push reaches.
      (onList.length ? '<p class="snote">Turned on: ' + onList.slice(0, statsMore.on ? 999 : 12).map(function (pid) { return '<b>' + esc(s.players[pid].name) + '</b>'; }).join(', ') + (!statsMore.on && onList.length > 12 ? ' and ' + (onList.length - 12) + ' more' : '') + '</p>' + (statsMore.on ? '' : sMore('on', onList.length, 12)) : '') + '</div></section>';
    // Signed in, never joined
    var why = { waiting: 'Waiting for you to let them in', 'can-join': 'Can join, hasn\'t', looking: 'Just looking' };
    var lk = d.lurkers || [];
    nudge = '<section class="hsec"><h3>Signed in, never joined <small>from the last two weeks of visits</small></h3><div class="sbox slist">' + (lk.length ? lk.slice(0, statsMore.lurk ? 999 : 8).map(function (x) {
      var img = x.avatar ? avatarHtml({ id: 'd' + x.id, name: x.name, avatar: x.avatar }, 'vis-ava') : '<span class="vis-ava guest">' + esc(R.initials(x.name || '?')) + '</span>';
      return '<div class="srow">' + img + '<span class="sn2"><b>' + esc(x.name) + '</b><em>' + why[x.why] + (x.reacted ? ' · reacted' : '') + '</em></span><span class="sago">' + (x.last ? (x.visits ? x.visits + ' visit' + (x.visits === 1 ? '' : 's') + ', ' : '') + visitAgo(x.last) : 'No visits') + '</span></div>';
    }).join('') + (statsMore.lurk ? '' : sMore('lurk', lk.length, 8)) : '<p class="why">Everyone who signed in has joined.</p>') + '</div></section>' + nudge;
    var nb = $('statsNudge'); if (nb) nb.innerHTML = nudge;
    // GoatCounter
    var gc = d.gc || {};
    html += '<section class="hsec"><h3>Who opened the game <small>last 14 days, signed in or not</small></h3>';
    if (gc.error === 'no-key') html += '<p class="why">Add the GoatCounter API key to the game server to see this. In the worker folder: <code>npx wrangler secret put GC_TOKEN</code>, then paste the same key Playlist Studio uses.</p>';
    else if (gc.error) html += '<p class="why">' + (gc.error === 'auth' ? 'GoatCounter turned the API key down. Check that GC_TOKEN can read the chesters-escape site.' : 'GoatCounter didn\'t answer. Try Refresh in a minute.') + '</p>';
    else html += gcHtml(gc);
    html += '</section>';
    var box2 = $('statsGC'); if (box2) box2.innerHTML = html;
  }
  // User log: Host tools on Today, scrolled so the Visits heading sits just under the tab bar (which
  // stays stuck to the top and would otherwise cover it). Tried again while the list and pictures load
  // and push things around, and never again once you scroll or tap.
  function jumpToVisits() {
    var hb = $('hostBody'), stop = false, quit = function () { stop = true; };
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(function (ev) { hb.addEventListener(ev, quit, { once: true, passive: true }); });
    var go = function () {
      if (stop || $('hostDrawer').hidden || hostTab !== 'today') return;
      var vb = $('visitBox'), sec = vb && vb.closest('section'); if (!sec) return;
      var tabs = hb.querySelector('.htabs'), under = hb.getBoundingClientRect().top + (tabs ? tabs.getBoundingClientRect().bottom - hb.getBoundingClientRect().top : 0);
      hb.scrollTop += sec.getBoundingClientRect().top - under - 10;
    };
    [50, 300, 800, 1500, 2500].forEach(function (ms) { setTimeout(go, ms); });
  }
  function closeHost() { $('hostDrawer').hidden = true; $('scrim').hidden = true; ($('hostBtn').hidden && $('meTools') ? $('meTools') : $('hostBtn')).focus(); setTimeout(checkNewClears, 300); }
  function cutoffLabel(s) {
    if (E.isAcc(s)) return new Date(E.nextCutoff(s.settings)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });   // AccSaber's reset, in your time
    var h = s.settings.cutoffHour || 0, m = s.settings.cutoffMinute || 0; return ((h % 12) || 12) + ':' + pad2(m) + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function toLocalInput(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function readStart(id) {
    var el = $(id), v = el && el.value; if (!v) return null;
    var ts = new Date(v).getTime();
    if (isNaN(ts) || ts < Date.now() + 60000) { toast('Pick a time in the future.', 'bad'); return false; }
    return ts;
  }
  function endSection(s) {
    var running = s.status === 'running';
    return '<section class="hsec"><h3>End of the game</h3><p>' + (s.endsAt ? 'The game locks <b>' + esc(startWhen(s.endsAt)) + '</b>, in <span data-countdown="' + s.endsAt + '">' + fmtLeft(s.endsAt - Date.now()) + '</span>. Standings freeze then.' : 'No end time. The game runs until everyone ' + fw().verbs + '.') + '</p>' +
      '<label class="start-field"><span>End time</span><input type="datetime-local" id="endEdit" value="' + (s.endsAt ? toLocalInput(s.endsAt) : '') + '"></label>' +
      '<div class="row"><button type="button" class="btn small" data-h="setend">Save end time</button>' + (s.endsAt ? '<button type="button" class="btn small ghost" data-h="clearend">Clear end time</button>' : '') +
      (running ? '<button type="button" class="btn small danger" data-h="endnow">End the game now</button>' : '') + '</div></section>';
  }
  // Hide the board between games: players see a secret "?" board until the reveal, when sign-ups open.
  function hideSection(s) {
    var hid = E.isHidden(s), until = hid && s.hidden.until;
    if (!hid) return '<section class="hsec"><h3>Hide the board</h3><p>Players can see this board now. Hide it to keep the next game a secret: they get a Beat Saber Games page with a "?" board until you reveal it, and nobody can join until then.</p>' +
      '<div class="row"><button type="button" class="btn small ghost" data-h="hideboard">Hide the board until sign-ups open</button></div></section>';
    return '<section class="hsec"><h3>Hide the board</h3><p><b>Hidden from players.</b> ' + (until ? 'Sign-ups open and the board shows <b>' + esc(startWhen(until)) + '</b>, in <span data-countdown="' + until + '">' + fmtLeft(until - Date.now()) + '</span>, and the bot posts the game in Discord.' : 'No reveal time yet: players see "Coming soon" until you set one or reveal it.') + '</p>' +
      '<label class="start-field"><span>Open sign-ups and reveal on</span><input type="datetime-local" id="revealEdit" value="' + (until ? toLocalInput(until) : '') + '"></label>' +
      '<div class="row"><button type="button" class="btn small" data-h="setreveal">Save reveal time</button>' + (until ? '<button type="button" class="btn small ghost" data-h="clearreveal">Clear reveal time</button>' : '') + '<button type="button" class="btn small ghost" data-h="revealnow">Reveal now</button></div></section>';
  }
  // Carried-over players who still lack this game's sign-in, so the host knows who comes off at the start.
  function needLinkHtml(s) {
    var w = s.order.filter(function (id) { return needsLink(s.players[id]); }); if (!w.length) return '';
    return '<p class="need-link">' + w.length + (w.length === 1 ? ' player still needs' : ' players still need') + ' to ' + (E.isAcc(s) ? 'sign in with AccSaber' : 'link BeatLeader') + ', or they come off the list at the start: ' + w.map(function (id) { return esc(s.players[id].name); }).join(', ') + '.</p>';
  }
  // For the confirms that start a game on the spot.
  function accOffNote() {
    if (store.mode !== 'live') return '';
    if (accLogin()) return ' Anyone who hasn\'t signed in with AccSaber comes off the list, and can still join after.';
    return st().order.some(function (id) { return lacksLink(st().players[id]); }) ? ' Players who only signed in with AccSaber come off the list, and can still join after.' : '';
  }
  function startSection(s) {
    var open = E.signupsOpen(s), n = s.order.length, clear = '<div class="row"><button type="button" class="btn small danger" data-h="clearplayers">Clear all sign-ups</button></div>';
    if (E.isHidden(s)) return '<section class="hsec"><h3>Before the start</h3><p>' + (s.startsAt ? 'The first roll unlocks <b>' + esc(startWhen(s.startsAt)) + '</b>.' : 'No start time is set yet.') + ' Sign-ups open when the board is revealed.</p>' +
      '<label class="start-field"><span>Start time</span><input type="datetime-local" id="startEdit" value="' + (s.startsAt ? toLocalInput(s.startsAt) : '') + '"></label>' +
      '<div class="row"><button type="button" class="btn small" data-h="reschedule">Save start time</button>' + (s.startsAt ? '<button type="button" class="btn small ghost" data-h="clearstart">Cancel the countdown</button>' : '') + '</div>' +
      (n ? '<h4 class="hsub">Sign-ups</h4><p>' + n + (n === 1 ? ' person is' : ' people are') + ' already in, carried over or signed up before the board was hidden. Clear them to start with an empty list.</p>' + needLinkHtml(s) + clear : '') + '</section>';
    return '<section class="hsec"><h3>Before the start</h3><p>' + (s.startsAt ? 'The first roll unlocks <b>' + esc(startWhen(s.startsAt)) + '</b>, in <span data-countdown="' + s.startsAt + '">' + fmtLeft(s.startsAt - Date.now()) + '</span>.' : 'No start time is set yet.') +
      (open ? ' Until then people can join and pick a route, but nobody rolls.' : ' Sign-ups are closed until then.') + '</p>' +
      '<label class="start-field"><span>Start time</span><input type="datetime-local" id="startEdit" value="' + (s.startsAt ? toLocalInput(s.startsAt) : '') + '"></label>' +
      '<div class="row"><button type="button" class="btn small" data-h="reschedule">Save start time</button>' + (s.startsAt ? '<button type="button" class="btn small ghost" data-h="clearstart">Cancel the countdown</button>' : '') + '<button type="button" class="btn small ghost" data-h="startnow">Start now</button></div>' +
      (s.startsAt ? '<p class="why">Cancel the countdown keeps sign-ups open and everyone where they are, with no start time until you set a new one.</p>' : '') +
      '<h4 class="hsub">Sign-ups</h4>' +
      '<label class="check"><input type="radio" name="sumode" value="open"' + (open ? ' checked' : '') + '> <span>Open. People can join and pick a route now.</span></label>' +
      '<label class="check"><input type="radio" name="sumode" value="closed"' + (open ? '' : ' checked') + '> <span>Closed until the game starts. Joining opens by itself at the start.</span></label>' +
      '<p style="margin-top:10px">' + (n ? n + (n === 1 ? ' person has' : ' people have') + ' signed up.' : 'Nobody has signed up yet.') + '</p>' + needLinkHtml(s) +
      (n ? clear : '') + '</section>';
  }
  // Host tools in four tabs: what needs you today, the players, the game setup, and alerts.
  // Each tab only shows what makes sense for where the game is: sign-ups, running, or over.
  var hostTab = 'today';
  var HOST_TABS = [['today', 'Today'], ['players', 'Players'], ['game', 'Game'], ['stats', 'Stats'], ['alerts', 'Alerts']];
  // A function, not a list: the Moments wording uses this game's finish words.
  function postList() { return [
    ['Countdowns', [['signups', 'When sign-ups open'], ['day', '24 hours before the start, with everyone signed up'], ['hour', 'One hour before the start'], ['start', 'When the game starts'], ['lastcall', '24 hours before the end'], ['end', 'When the game ends, with the top 3']]],
    ['Moments', [['escape', 'Someone ' + fw().verbs], ['leader', 'Someone takes the lead (once a day at most)'], ['setback', 'Big setbacks: back to the start, or 5 or more spaces back'], ['big', 'Clears at 95% or better'], ['gate', 'Someone reaches the exit but has to wait at the gate'], ['race', 'Two or more players can reach the exit with one roll (while only one can ' + fw().verb + ' a day)']]]
  ]; }
  function themeOptions(s, id) {
    return '<select id="' + id + '">' + Object.keys(C.themes).filter(function (k) { return (C.themes[k].family || 'chester') === (theme().family || 'chester'); }).map(function (k) { return '<option value="' + k + '"' + (k === s.themeId ? ' selected' : '') + '>' + esc(C.themes[k].name) + '</option>'; }).join('') + '</select>';
  }
  // Only once a game is over: set up the next one.
  function newGameSection(s) {
    return '<section class="hsec"><h3>Start the next game</h3><p>Everyone who played stays signed up and picks a route again.</p>' +
      (store.mode === 'live' && accLogin() ? '<p>AccSaber games need the AccSaber sign-in. Anyone who hasn\'t done it keeps their spot until the start, then comes off.</p>' : '') +
      '<div class="row"><label>Theme ' + themeOptions(s, 'newTheme') + '</label></div>' +
      '<label class="start-field"><span>Start time (optional)</span><input type="datetime-local" id="newStart"></label>' +
      '<label class="start-field"><span>End time (optional)</span><input type="datetime-local" id="newEnd"></label>' +
      '<label class="check"><input type="checkbox" id="newHide" checked> <span>Hide the board until sign-ups open. Players see a "?" board and nobody can join until the reveal.</span></label>' +
      '<label class="start-field"><span>Open sign-ups and reveal on (optional)</span><input type="datetime-local" id="newReveal"></label>' +
      '<p class="why">With the board hidden, the game waits in sign-ups until the reveal, even without a start time. With a start time, sign-ups open now and the first roll unlocks then. Leave it empty to start right away. Day 1 lasts until the next ' + esc(cutoffLabel(s)) + ' cutoff, so a ' + esc(cutoffLabel(s)) + ' start gives everyone a full first day. With an end time, the game locks then and the standings freeze; without one it runs until everyone ' + fw().verbs + '.</p><div class="row">' +
      '<button type="button" class="btn small" data-h="newgame">Start the next game</button>' + (designerBoard() ? '<button type="button" class="btn small ghost" data-h="loadboard">Start it on the designer board</button>' : '') + '</div>' +
      '<h4 class="hsub">Start fresh instead</h4><p>Clears everyone off the board and empties the thread, so the next game opens with nobody signed up. It uses the theme and times above.</p>' +
      '<div class="row"><button type="button" class="btn small danger" data-h="cleargame" data-f="new">Clear the old game</button></div></section>';
  }
  // ---- Your recent changes: an icon for each kind of change, grouped by day ----
  function rcIcon(label) {
    var L = String(label || '');
    var pairs = [[/^Approved/, '✅'], [/^Rejected/, '❌'], [/^Moved .* to space/, '📍'], [/^Gave/, '🃏'], [/^Reset/, '↩️'], [/^Removed|^Cleared all/, '🗑️'], [/^Opened sign-ups/, '🔓'], [/^Hid the board|reveal/i, '🫣'], [/^Closed sign-ups/, '🔒'],
      [/route/, '🧭'], [/reminders/, '🔔'], [/rules/, '⚙️'], [/theme/, '🎨'], [/board|new game|old game/, '🗺️'], [/start time|countdown/, '⏰'], [/end time|Ended/, '🏁'], [/^Started the game/, '🎲'], [/^Started day/, '🌅']];
    for (var i = 0; i < pairs.length; i++) if (pairs[i][0].test(L)) return pairs[i][1];
    return '✏️';
  }
  function rcDay(t) {
    var d = new Date(t), today = new Date(), y = new Date(Date.now() - 86400000);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  // ---- Runs to approve: the song, the run, why it didn't show up on its own, and how the game's
  // players did on that map on BeatLeader. The lookups run once per run and are kept for 10 minutes. ----
  var apInfo = {}, apTab = {}, DIFF_LABEL = { Easy: 'Easy', Normal: 'Normal', Hard: 'Hard', Expert: 'Expert', ExpertPlus: 'Expert+' };
  function replayFacts(url) {
    var m = String(url || '').match(/(\d+)-(\d{9,11})-([A-Za-z]+)-([A-Za-z]+)-([0-9A-Fa-f]{40})\.bsor/);
    return m ? { player: m[1], at: Number(m[2]) * 1000, diff: m[3], mode: m[4], hash: m[5].toUpperCase() } : null;
  }
  function apKey(p, c) { return c.task + '|' + p.id; }
  function apClock(t) { var d = new Date(t), today = new Date(); return (d.toDateString() === today.toDateString() ? 'today' : d.toLocaleDateString([], { month: 'short', day: 'numeric' })) + ' at ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  function apAcc(r) { return (r.acc * 100).toFixed(2) + '%' + (r.fc ? ' FC' : r.miss ? ', ' + r.miss + ' miss' + (r.miss === 1 ? '' : 'es') : ''); }
  function claimCard(s, p, c) {
    var t = p.tasks.filter(function (k) { return k.id === c.task; })[0] || { bsr: ['?'] }, key = String(t.bsr[0]).toLowerCase(), k = apKey(p, c), info = apInfo[k], song = info && info.song, b = info && info.board;
    var rf = replayFacts(c.url), args = ' data-pid="' + esc(p.id) + '" data-task="' + esc(c.task) + '"';
    var dur = song && song.duration ? Math.floor(song.duration / 60) + ':' + ('0' + Math.round(song.duration % 60)).slice(-2) : '';
    var diffs = song ? song.diffs.filter(function (d) { return d.characteristic === 'Standard'; }).map(function (d) { return DIFF_LABEL[d.name] || d.name; }) : [];
    var html = '<div class="ap-card" data-apcard="' + esc(k) + '" data-apkey="' + esc(key) + '">' +
      '<div class="ap-song">' + (song && song.cover ? '<img class="ap-cov" src="' + esc(song.cover) + '" alt="" onerror="this.outerHTML=\'<span class=&quot;ap-cov&quot;>🎵</span>\'">' : '<span class="ap-cov">🎵</span>') +
      '<span class="ap-main"><span class="ap-title">' + esc(song ? song.name + (song.sub ? ' ' + song.sub : '') : '!bsr ' + t.bsr.join(' or ')) + '</span>' +
      '<span class="ap-sub">' + (song ? esc([song.author, song.mapper ? 'mapped by ' + song.mapper : '', dur].filter(Boolean).join(' · ')) : 'Loading the song…') + '</span>' +
      '<span class="ap-tags"><span class="ap-tag gold">!bsr ' + esc(t.bsr.join(' or ')) + '</span>' + (t.bonus ? '<span class="ap-tag">🎁 Bonus map</span>' : t.card ? '<span class="ap-tag">🃏 From a card</span>' : '') +
      (diffs.length ? '<span class="ap-tag">' + esc(diffs.join(' · ')) + '</span>' : '') + '</span></span></div>';
    // the run itself
    var facts = [], mine = b ? b.mine : null;
    if (rf) {
      var warn = rf.at < (t.since || 0) - 60000 ? ' <b class="ap-bad">Played before they got this map.</b>' : '', other = song && song.hash && rf.hash !== song.hash ? ' <b class="ap-bad">This replay is for a different map.</b>' : '';
      facts.push(['▶️', '<b>' + esc(DIFF_LABEL[rf.diff] || rf.diff) + ' replay</b>, played ' + esc(apClock(rf.at)) + (t.since ? ' <span class="why">(got this map ' + esc(apClock(t.since)) + ')</span>' : '') + warn + other]);
    } else if (newReplay(c.url)) facts.push(['🔗', 'They sent a link: <a href="' + esc(newReplay(c.url)) + '" target="_blank" rel="noopener">open it</a>.']);
    else facts.push(['⚠️', 'No replay sent. Check their BeatLeader profile, or ask them for one.']);
    if (b && rf) {
      var best = mine[rf.diff];
      facts.push(['ℹ️', best ? 'Why it didn\'t show up: ' + esc(p.name) + '\'s ' + esc(DIFF_LABEL[rf.diff] || rf.diff) + ' best is <b>' + esc(apAcc(best)) + '</b> from ' + esc(new Date(best.at).toLocaleDateString([], { month: 'short', day: 'numeric' })) + '. BeatLeader only posts a run that beats it.'
        : esc(p.name) + ' has no ' + esc(DIFF_LABEL[rf.diff] || rf.diff) + ' score on BeatLeader, so a finished run would have shown up. Watch the replay to check it\'s a full pass.']);
    }
    if (b) facts.push(['📊', esc(p.name) + '\'s bests: ' + b.diffs.map(function (d) { var m = mine[d.diff]; return esc(DIFF_LABEL[d.diff] || d.diff) + ' ' + (m ? esc(apAcc(m)) : 'not played'); }).join(' · ')]);
    else if (info && info.failed) facts.push(['📊', 'Couldn\'t reach BeatLeader for scores right now.']);
    else facts.push(['📊', 'Loading their scores from BeatLeader…']);
    html += '<div class="ap-sec"><div class="ap-who">' + avatarHtml(p, 'hp-ava') + '<span><b>' + esc(p.name) + '</b> says they played it <span class="why">· sent ' + esc(agoShort(Date.now() - c.at)) + '</span></span></div>' +
      '<ul class="ap-facts">' + facts.map(function (f) { return '<li><span aria-hidden="true">' + f[0] + '</span><span>' + f[1] + '</span></li>'; }).join('') + '</ul>' + (c.note ? '<p class="ap-note">“' + esc(c.note) + '”</p>' : '') + '</div>';
    // the game's players on this map
    var lb = null;
    if (b && b.diffs.length) {
      var want = apTab[k] || (rf && b.diffs.some(function (d) { return d.diff === rf.diff; }) ? rf.diff : b.diffs[b.diffs.length - 1].diff);
      lb = b.diffs.filter(function (d) { return d.diff === want; })[0] || b.diffs[b.diffs.length - 1];
      var byBl = {}; s.order.forEach(function (q) { var pl = s.players[q]; if (pl.blId) byBl[String(pl.blId)] = pl; });
      html += '<div class="ap-sec"><div class="ap-h"><span>Players in this game on ' + esc(song ? song.name : 'this map') + '</span><span class="ap-tabs" role="group" aria-label="Difficulty">' + b.diffs.map(function (d) {
        return '<button type="button" data-h="aptab" data-ap="' + esc(k) + '" data-d="' + esc(d.diff) + '" aria-pressed="' + (d === lb) + '">' + esc(DIFF_LABEL[d.diff] || d.diff) + '</button>';
      }).join('') + '</span></div>';
      var rows = lb.rows.filter(function (r) { return byBl[r.id]; });
      html += rows.length ? '<div class="ap-lb">' + rows.map(function (r) {
        var pl = byBl[r.id];
        return '<a class="ap-lbr' + (pl.id === p.id ? ' me' : '') + '" href="https://beatleader.com/u/' + encodeURIComponent(r.id) + '" target="_blank" rel="noopener"><span class="rk">#' + r.rank + '</span>' + avatarHtml(pl, 'hp-ava') + '<span class="nm">' + esc(pl.name) + '</span><span class="ac">' + (r.acc * 100).toFixed(2) + '%</span><span class="' + (r.fc ? 'fc">FC' : 'ms">' + r.miss + ' miss') + '</span></a>';
      }).join('') + '</div>' : '<p class="why ap-none">Nobody in this game has a ' + esc(DIFF_LABEL[lb.diff] || lb.diff) + ' score on it' + (lb.partial ? ' in the top 300' : '') + '.</p>';
      if (lb.plays) html += '<p class="why ap-foot">' + lb.plays + ' play' + (lb.plays === 1 ? '' : 's') + ' on BeatLeader' + (lb.top ? '. #1 is ' + esc(lb.top.name) + ' at ' + (lb.top.acc * 100).toFixed(2) + '%' : '') + (lb.partial ? '. Ranks past 300 aren\'t checked' : '') + '.</p>';
      html += '</div>';
    }
    html += '<div class="ap-sec ap-links">' + (newReplay(c.url) ? '<a class="btn small ghost" href="' + esc(newReplay(c.url)) + '" target="_blank" rel="noopener">▶ Watch replay</a>' : '') +
      (lb ? '<a class="btn small ghost" href="https://beatleader.com/leaderboard/global/' + encodeURIComponent(lb.id) + '" target="_blank" rel="noopener">Leaderboard on BeatLeader ↗</a>' : '') +
      (p.blId ? '<a class="btn small ghost" href="https://beatleader.com/u/' + encodeURIComponent(p.blId) + '" target="_blank" rel="noopener">' + esc(p.name) + ' on BeatLeader ↗</a>' : '') + '</div>' +
      '<div class="ap-sec ap-acts"><button type="button" class="btn small good" data-h="approve"' + args + '>Approve</button><button type="button" class="btn small ghost" data-h="reject"' + args + '>Reject</button></div></div>';
    return html;
  }
  function fillClaims() {
    var s = st(); if (!s) return;
    var blIds = {}; s.order.forEach(function (q) { if (s.players[q].blId) blIds[String(s.players[q].blId)] = true; });
    s.order.forEach(function (pid) {
      var p = s.players[pid];
      p.claims.forEach(function (c) {
        var k = apKey(p, c), have = apInfo[k];
        if (have && (have.busy || Date.now() - have.at < 600000)) return;
        var t = p.tasks.filter(function (x) { return x.id === c.task; })[0]; if (!t) return;
        apInfo[k] = Object.assign({}, have || {}, { busy: true, at: Date.now() });
        S.map(t.bsr[0]).then(function (song) {
          apInfo[k].song = song; redrawClaim(k);
          return S.mapBoard(song.hash, blIds, p.blId).then(function (board) { apInfo[k].board = board; apInfo[k].failed = false; });
        }).catch(function () { apInfo[k].failed = true; }).then(function () { apInfo[k].busy = false; apInfo[k].at = Date.now(); redrawClaim(k); });
      });
    });
  }
  function redrawClaim(k) {
    var el = document.querySelector('[data-apcard="' + cssq(k) + '"]'), s = st(); if (!el || !s) return;
    var pid = k.slice(k.indexOf('|') + 1), p = s.players[pid], c = p && p.claims.filter(function (x) { return apKey(p, x) === k; })[0];
    if (c) el.outerHTML = claimCard(s, p, c);
  }

  function renderHost() {
    var s = st(), demo = store.mode === 'demo', T = { today: '', players: '', game: '', stats: '', alerts: '' };
    var signup = s.status === 'signup', running = s.status === 'running', over = s.status === 'finished';
    var claims = [];
    s.order.forEach(function (pid) { s.players[pid].claims.forEach(function (c) { claims.push({ p: s.players[pid], c: c }); }); });
    var ac = !demo && store.access ? store.access : null, waiting = ac ? ac.pending : [], asks = !demo && store.joinAsks ? store.joinAsks : [], todo = claims.length + waiting.length + asks.length;

    // ---- Today: day to day. What needs the host, recent changes, the current day, and who's been on.
    // Setting up a game (start, sign-ups, end, the next game) lives on the Game tab. ----
    // Needs you only shows when something does: runs to approve, people waiting, or asks to join.
    if (todo) T.today += '<section class="hsec attn"><h3>Needs you <span class="nav-badge">' + todo + '</span></h3>';
    if (claims.length) T.today += '<h4 class="hsub">Runs to approve</h4>' + claims.map(function (x) { return claimCard(s, x.p, x.c); }).join('');
    if (waiting.length) T.today += '<h4 class="hsub">Waiting to get in</h4>' + waiting.map(function (w) {
      return '<div class="claim row" style="justify-content:space-between"><span><b>' + esc(w.name) + '</b> <span class="why">' + esc(w.id) + '</span></span><span class="row">' +
        '<button type="button" class="btn small good" data-h="letin" data-id="' + esc(w.id) + '">Let in</button><button type="button" class="btn small ghost" data-h="dismiss" data-id="' + esc(w.id) + '">Dismiss</button></span></div>';
    }).join('');
    if (asks.length) T.today += '<h4 class="hsub">Asked to join without the Discord link</h4><p class="why">Their BeatLeader profile has no Discord linked, so the game can\'t tell it\'s them. Check the profile belongs to that person before you let them in. The clan check already passed.</p>' + asks.map(function (w) {
      return '<div class="claim row" style="justify-content:space-between"><span><b>' + esc(w.name) + '</b> <span class="why">as <a href="https://beatleader.com/u/' + encodeURIComponent(w.blId) + '" target="_blank" rel="noopener">' + esc(w.blName || w.blId) + '</a> on BeatLeader</span></span><span class="row">' +
        '<button type="button" class="btn small good" data-h="approvejoin" data-id="' + esc(w.id) + '">Let in</button><button type="button" class="btn small ghost" data-h="declinejoin" data-id="' + esc(w.id) + '">Decline</button></span></div>';
    }).join('');
    if (todo) T.today += '</section>';
    // Sign-in problems stays hidden until the log has an entry (drawSignins shows it).
    T.today += '<section class="hsec" id="signinSec" hidden><div class="thread-head"><h3>Sign-in problems</h3><button type="button" class="icon-btn refresh-btn" data-h="signins-refresh" aria-label="Refresh" title="Refresh"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20.5V16h-4.5"/></svg></button></div><p>Players who could not sign in or join, with what went wrong and what they can do about it. Each entry also shows the connection it came from (IP, network, place). You also get a notification for each one (the same player and reason only once every 10 minutes). Times are Eastern.</p><div id="signinBox"><p class="why">Loading</p></div></section>';
    T.today += '<section class="hsec"><div class="thread-head"><h3>Visits</h3><button type="button" class="icon-btn refresh-btn" data-h="visits-refresh" aria-label="Refresh" title="Refresh"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20.5V16h-4.5"/></svg></button></div><p>When signed-in people opened the game and when they left. Coming back within 10 minutes counts as the same visit, so a visit ends 10 minutes after they close it, switch away or lock their phone. The last two weeks are kept.</p><div id="visitBox"><p class="why">Loading</p></div></section>';
    var ud = store.undoInfo ? store.undoInfo() : null;
    if (ud && ud.list.length) {
      var lastDay = '';
      T.today += '<section class="hsec"><h3>Your recent changes</h3>' + ud.list.map(function (u, i) {
        var day = rcDay(u.at), head = day !== lastDay ? (lastDay ? '</div>' : '') + '<div class="rc-day">' + esc(day) + '</div><div class="rc-list">' : ''; lastDay = day;
        var right = i === 0 ? (ud.ok ? '<button type="button" class="btn small ghost" data-h="undo">Undo</button>' : '<span class="rc-lock">🔒 Locked</span>') : '';
        return head + '<div class="rc-row' + (i === 0 ? ' new' : '') + '"><span class="rc-ic" aria-hidden="true">' + rcIcon(u.label) + '</span><span class="rc-main"><b>' + esc(u.label) + '</b><span class="why">' +
          esc(new Date(u.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) + (day === 'Today' ? ' \u00b7 ' + esc(agoShort(Date.now() - u.at)) : '') + (u.by ? ' \u00b7 ' + esc(u.by) : '') + '</span></span>' + right + '</div>';
      }).join('') + '</div>' +
        (!ud.ok ? '<div class="rc-note"><span aria-hidden="true">🔒</span><span>Undo is off because players have moved since your last change. Undoing now would wipe their moves.</span></div>'
          : '<div class="rc-note"><span aria-hidden="true">↩️</span><span>Undo takes back the newest change. Discord posts that already went out stay posted.</span></div>') + '</section>';
    }
    if (running) T.today += '<section class="hsec"><h3>Day ' + s.day + '</h3><p>' + (demo ? 'Starting the next day lets every bot ' + (E.isAcc(s) ? 'finish a mission' : 'clear maps') + ' and roll.' : 'The day turns over by itself at ' + esc(cutoffLabel(s)) + '. Start the next day is only for fixing a missed rollover.') + '</p><div class="row">' +
      '<button type="button" class="btn small ghost" data-h="advance">Start the next day</button>' + (demo ? '<button type="button" class="btn small ghost" data-h="simulate">Skip ahead 3 days</button>' : '') + '</div></section>';
    else if (signup) T.today += '<section class="hsec"><h3>Waiting to start</h3><p>' + (s.startsAt ? 'The first roll unlocks <b>' + esc(startWhen(s.startsAt)) + '</b>, in <span data-countdown="' + s.startsAt + '">' + fmtLeft(s.startsAt - Date.now()) + '</span>. ' : 'No start time is set yet. ') +
      (E.signupsOpen(s) ? 'Sign-ups are open' : 'Sign-ups are closed') + ', ' + s.order.length + ' signed up.</p><p class="why">The start time and sign-ups are in the Game tab.</p></section>';
    else T.today += '<section class="hsec"><h3>Game over</h3><p>The standings are frozen.</p><div class="row"><button type="button" class="btn small ghost" data-h="finale">Show the final standings</button></div><p class="why">Set up the next game in the Game tab.</p></section>';
    T.stats = '<div class="hp-stats" id="statsBody">' + statsHtml(s) + '</div>';

    // ---- Players ----
    if (s.order.length > 6 || (ac && ac.allowed.length > 6)) T.players += '<div class="psearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input type="search" id="pSearch" placeholder="Find a player" aria-label="Find a player" autocomplete="off" value="' + esc(playerQuery) + '"><span class="psearch-n" id="pSearchN" aria-live="polite"></span></div>';
    if (!demo) T.players += '<section class="hsec"><h3>You</h3><div class="hp-you-group"><label class="hp-you">' + (store.user ? avatarHtml({ id: store.user.id, name: store.user.name, avatar: store.user.avatar }, 'hp-ava') : '') +
      '<span class="hp-you-main"><b>' + esc(store.user ? store.user.name : 'You') + '</b><span class="why">Hosting, not playing</span></span>' +
      '<span class="hp-switch"><input type="checkbox" role="switch" id="hostOutBox"' + (store.hostOut ? ' checked' : '') + ' aria-label="Hosting, not playing"><i aria-hidden="true"></i></span></label>' +
      '<label class="hp-you"><span class="hp-ava hp-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1"/><path d="M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 10a3 3 0 0 0 4.1 4.1"/></svg></span><span class="hp-you-main"><b>Invisible</b><span class="why">Hide your online dot from players</span></span>' +
      '<span class="hp-switch"><input type="checkbox" role="switch" id="invisibleBox"' + (store.invisible ? ' checked' : '') + ' aria-label="Invisible"><i aria-hidden="true"></i></span></label></div>' +
      '<p class="why hp-you-note">Hosting, not playing gives you an Admin badge instead of the Join button. Invisible keeps you out of the online count. Both are only in this clan\'s game.</p>' +
      (store.user ? '<div class="hp-you-foot"><span class="why">Signed in as ' + esc(store.user.name) + ' on this device</span><button type="button" class="btn small link" id="logoutBtn">Sign out</button></div>' : '') + '</section>';
    if (signup) {
      T.players += '<section class="hsec"><h3>Signed up</h3><p>' + (s.order.length ? 'Tokens go on the board when the game starts.' : 'Nobody has signed up yet.') + '</p>';
      if (s.order.length) T.players += '<table class="ptable"><tbody>' + s.order.map(function (pid) {
        var p = s.players[pid];
        return '<tr data-pname="' + esc(p.name.toLowerCase()) + '"><td><b>' + esc(p.name) + '</b><br><span class="why">' + (p.route ? esc(s.board.routeInfo[p.route].name) : 'No route yet') + (needsLink(p) ? ' · Needs ' + (needsLink(p) === 'acc' ? 'AccSaber sign-in' : 'BeatLeader') : '') + '</span></td>' +
          '<td><div class="row" style="justify-content:flex-end">' + (p.route ? '<button type="button" class="btn small ghost" data-h="clearroute" data-pid="' + esc(pid) + '">Undo route</button>' : '') +
          '<button type="button" class="btn small danger" data-h="removeplayer" data-pid="' + esc(pid) + '">Remove</button></div></td></tr>';
      }).join('') + '</tbody></table>';
      T.players += '</section>';
    } else if (running) {
      T.players += '<section class="hsec"><h3>Players' + (s.order.length ? ' <span class="why">' + s.order.length + '</span>' : '') + '</h3>' + (s.order.length ? '' : '<p>Nobody has joined yet.</p>');
      if (s.order.length) T.players += hostPlayerChips(s) + '<div class="hp-list">' + s.order.map(function (pid) { return hostPlayerCard(s, pid); }).join('') + '</div>';
      T.players += '</section>';
    } else {
      var fin = s.final || E.ranking(s);
      T.players += '<section class="hsec"><h3>Final standings</h3>' + (fin.length ? '<table class="ptable"><tbody>' + fin.map(function (r) {
        var p = s.players[r.pid]; if (!p) return '';
        return '<tr data-pname="' + esc(p.name.toLowerCase()) + '"><td><b>' + ordinal(r.place) + '</b></td><td><b>' + esc(p.name) + '</b></td><td class="why">' + (r.escaped ? fw().Did + ' day ' + r.day : r.left + ' to go') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p>Nobody played this game.</p>') + '</section>';
    }
    if (ac) {
      var names = ac.names || {};
      T.players += '<section class="hsec"><h3>Who can play</h3>' +
        '<label class="check"><input type="radio" name="acmode" value="testers"' + (ac.mode !== 'open' ? ' checked' : '') + '> <span>Only people I let in</span></label>' +
        '<label class="check"><input type="radio" name="acmode" value="open"' + (ac.mode === 'open' ? ' checked' : '') + '> <span>Anyone who signs in with Discord</span></label>' +
        (waiting.length ? '<p style="margin-top:10px">' + waiting.length + (waiting.length === 1 ? ' person is' : ' people are') + ' waiting to get in. Let them in from the Today tab.</p>' : '');
      if (ac.allowed.length) T.players += '<h4 class="hsub">Let in</h4>' + ac.allowed.map(function (id) {
        return '<div class="claim row" data-pname="' + esc(String(names[id] || 'Player').toLowerCase() + ' ' + id) + '" style="justify-content:space-between"><span><b>' + esc(names[id] || 'Player') + '</b> <span class="why">' + esc(id) + '</span></span><button type="button" class="btn small danger" data-h="unallow" data-id="' + esc(id) + '">Remove</button></div>';
      }).join('');
      T.players += '</section>';
    }

    // ---- Game: the game's own setup. Before it starts: start time and sign-ups; once it's over: the next game. ----
    if (signup) T.game += hideSection(s) + startSection(s);
    if (over) T.game += newGameSection(s);
    if (!over) T.game += endSection(s);
    // Game mode sits above the rules: it decides how rolls unlock and when the day turns. Rules never vanish
    // between modes; one the mode sets shows read-only with "set by mode" (Dec 8 2026). Taco themes are map
    // games only, so they show Map game alone; an AccSaber game keeps both so its mode stays visible.
    var acc = E.isAcc(s), accOk = theme().family !== 'taco' || acc, next = over ? ' <span class="why">for the next game</span>' : '';
    var modeBtn = function (k, label) { var on = (k === 'acc') === acc; return '<button type="button" data-h="mode" data-mode="' + k + '" role="radio" aria-checked="' + on + '" aria-selected="' + on + '">' + label + '</button>'; };
    var accReset = esc(new Date(E.nextCutoff({ timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 })).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    T.game += '<section class="hsec"><h3>Game mode' + next + '</h3>' +
      '<div class="seg mode-seg" role="radiogroup" aria-label="Game mode">' + modeBtn('maps', 'Map game') + (accOk ? modeBtn('acc', 'AccSaber game') : '') + '</div>' +
      '<p class="why mode-why">' + (acc ? 'No maps. AccSaber missions unlock the rolls.' : 'Land on a space, play its map, clear it to roll again.') +
      (running && accOk ? ' <b class="mode-lock">Locked while the game runs.</b>' : '') + (accOk ? '' : ' This theme plays as a map game.') + '</p></section>';
    var hint = function (t) { return '<span class="why rule-hint">' + t + '</span>'; };
    T.game += '<section class="hsec"><h3>Rules' + next + '</h3>' +
      (acc ? '<div class="check rule-ro"><svg class="ro-lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span>Rolls <span class="rule-tag">set by mode</span>' + hint('One AccSaber daily mission unlocks the day\'s roll, the first weekly mission each week adds a bonus roll, and the day turns over at AccSaber\'s reset (' + accReset + ' your time).') + '</span></div>'
        : '<label class="check"><input type="checkbox" data-set="oneRollPerDay"' + (s.settings.oneRollPerDay ? ' checked' : '') + '> <span>One roll per day' + hint('Off: players roll again as soon as their map is cleared.') + '</span></label>') +
      '<label class="check"><input type="checkbox" data-set="exactFinish"' + (s.settings.exactFinish ? ' checked' : '') + '> <span>Exact roll needed to ' + fw().verb + '</span></label>' +
      '<label class="check"><input type="checkbox" data-set="oneFinishPerDay"' + (s.settings.oneFinishPerDay !== false ? ' checked' : '') + '> <span>Podium ' + fw().verbs + ' one per day' + hint('After the top 3, anyone can ' + fw().verb + '.') + '</span></label></section>';
    if (!over) {
      T.game += '<section class="hsec"><h3>Theme and board</h3><div class="row"><label>Theme ' + themeOptions(s, 'themeSel') + '</label></div><p style="margin-top:10px">Changing the theme keeps everyone where they are.' + (s.board.own ? ' This theme has its own board for AccSaber games.' : '') + '</p>';
      if (signup && designerBoard()) T.game += '<h4 class="hsub">Designer board</h4><p>Swap this game onto the board from the designer. Sign-ups and the start time stay, and everyone picks a route again.</p><div class="row"><button type="button" class="btn small ghost" data-h="loadboard">Use the designer board</button></div>';
      if (running) T.game += '<p class="why">To start a new game, end this one first (End of the game, above). The next game is set up here once it\'s over.</p>';
      T.game += '</section>';
    }

    // ---- Alerts: Discord posts, roll reminders, this device ----
    if (!demo && store.discord) {
      var dc = store.discord, off = dc.hooked ? '' : ' disabled';
      T.alerts += '<section class="hsec"><h3>Discord posts</h3>' +
        (dc.hooked ? '<p>Automatic posts to the game channel. All of them start off.</p>' + feedStatus(dc.health) : '<p class="why">No channel webhook is set up for this game yet, so nothing can post. Add the webhook to the Worker first.</p>') +
        postList().map(function (g) {
          return '<h4 class="hsub">' + g[0] + (g[0] === 'Moments' ? ' <span class="why">up to ' + ((dc.health && dc.health.cap) || 8) + ' a day, ' + ((dc.health && dc.health.gapH) || 2) + ' hours apart; ' + fw().Col.toLowerCase() + ' always post</span>' : '') + '</h4>' + g[1].filter(function (k) { return !(k[0] === 'big' && E.isAcc(st())); }).map(function (k) {   // AccSaber games have no map clears
            return '<label class="check"><input type="checkbox" data-post="' + k[0] + '"' + (dc[k[0]] ? ' checked' : '') + off + '> <span>' + esc(k[1]) + '</span></label>';
          }).join('');
        }).join('') +
        (dc.hooked ? '<div class="row" style="margin-top:10px"><button type="button" class="btn small ghost" data-h="discordtest">Send a test post</button></div>' : '') + '</section>';
    }
    T.alerts += '<section class="hsec"><h3>' + (E.isAcc(s) ? 'Player notifications' : 'Roll reminders') + (over ? ' <span class="why">for the next game</span>' : '') + '</h3><label class="start-field"><span>Push reminder for players who turn on notifications</span><select id="remindSel"><option value=""' + (E.remindHour(s) == null ? ' selected' : '') + '>Off</option>' +
      [17, 18, 19, 20, 21, 22].map(function (h) { return '<option value="' + h + '"' + (E.remindHour(s) === h ? ' selected' : '') + '>' + hourLabel(h) + ' in each player\'s own time</option>'; }).join('') + '</select></label>' +
      (E.isAcc(s) ? '<label class="check"><input type="checkbox" id="missionPushBox"' + (missionPush(s) ? ' checked' : '') + '> <span><b>Mission pushes.</b> Tell players when the game finds their daily mission, a weekly bonus roll or a lifeline back. Only players with notifications on get them.</span></label>' : '') + '</section>';
    T.alerts += '<section class="hsec"><h3>Host notifications' + (over ? ' <span class="why">for the next game</span>' : '') + '</h3><label class="check"><input type="checkbox" id="finishPushBox"' + (s.settings.finishPush !== false ? ' checked' : '') + '> <span><b>Finish pushes.</b> Tell the hosts when a player ' + fw().verbs + ', with their place. Hosts get them on devices with notifications on for this game.</span></label></section>';
    T.alerts += '<section class="hsec"><h3>Notifications on this device</h3><div id="pushBox" class="push-box" data-kind="host"><p>Checking this device.</p></div></section>';

    var html = '<div class="htabs" role="tablist">' + HOST_TABS.map(function (t) {
      var n = t[0] === 'today' ? todo : 0;
      return '<button type="button" role="tab" class="htab" data-h="tab" data-tab="' + t[0] + '" aria-selected="' + (hostTab === t[0]) + '">' + t[1] + (n ? ' <span class="nav-badge">' + n + '</span>' : '') + '</button>';
    }).join('') + '</div>' + HOST_TABS.map(function (t) { return '<div class="hpane" data-pane="' + t[0] + '" role="tabpanel"' + (hostTab === t[0] ? '' : ' hidden') + '>' + T[t[0]] + '</div>'; }).join('');
    var keep = {}; ['newStart', 'startEdit', 'newEnd', 'endEdit', 'newTheme'].forEach(function (id) { var el = $(id); if (el && el.value && el.dataset.touched) keep[id] = el.value; });
    var ae = document.activeElement, typing = ae && ae.id === 'pSearch' ? [ae.selectionStart, ae.selectionEnd] : null;
    var held = {}; Array.prototype.forEach.call(document.querySelectorAll('#hostBody [data-posfor], #hostBody [data-applyfor], #hostBody [data-cardpick]'), function (el) {
      var k = el.dataset.posfor ? 'pos:' + el.dataset.posfor : el.dataset.applyfor ? 'apply:' + el.dataset.applyfor : 'card:' + el.dataset.cardpick;
      if (el.dataset.touched) held[k] = el.type === 'checkbox' ? el.checked : el.value;
    });
    $('hostBody').innerHTML = html;
    Object.keys(held).forEach(function (k) {
      var i = k.indexOf(':'), kind = k.slice(0, i), pid = k.slice(i + 1), sel = { pos: 'data-posfor', apply: 'data-applyfor', card: 'data-cardpick' }[kind];
      var el = document.querySelector('[' + sel + '="' + cssq(pid) + '"]'); if (!el) return;
      if (el.type === 'checkbox') el.checked = held[k]; else el.value = held[k]; el.dataset.touched = '1';
    });
    if (hostOpen) hostDest(hostOpen);
    fillHostSongs();
    fillClaims();
    filterPlayers();
    if (typing && $('pSearch')) { $('pSearch').focus(); try { $('pSearch').setSelectionRange(typing[0], typing[1]); } catch (e) {} }
    fillVisits();
    fillSignins();
    Object.keys(keep).forEach(function (id) { var el = $(id); if (el) { el.value = keep[id]; el.dataset.touched = '1'; } });
    ['newStart', 'startEdit', 'newEnd', 'endEdit', 'newTheme'].forEach(function (id) { var el = $(id); if (el) el.addEventListener(id === 'newTheme' ? 'change' : 'input', function () { el.dataset.touched = '1'; }); });
    fillPush();
    if (hostTab === 'stats') fillStats(); else if (statsData && $('statsNudge')) drawStatsLive();
  }
  // Players tab search and filter chips: hide players whose name doesn't match or who aren't in the
  // picked group, and say how many are left.
  var playerQuery = '', playerFilter = 'all', hostOpen = null;
  function filterPlayers() {
    var q = playerQuery.trim().toLowerCase(), rows = document.querySelectorAll('#hostBody [data-pname]'), shown = 0;
    Array.prototype.forEach.call(rows, function (r) {
      var inGroup = playerFilter === 'all' || !r.dataset.pf || (' ' + r.dataset.pf + ' ').indexOf(' ' + playerFilter + ' ') >= 0;
      var hit = (!q || r.dataset.pname.indexOf(q) >= 0) && inGroup; r.hidden = !hit; if (hit) shown++;
    });
    Array.prototype.forEach.call(document.querySelectorAll('#hostBody .hp-chip'), function (c) { c.setAttribute('aria-pressed', String(c.dataset.f === playerFilter)); });
    var n = $('pSearchN'); if (n) n.textContent = q ? (shown ? shown + ' found' : 'Nobody matches') : '';
  }

  // ---- Players tab: one card per player. The card says where they are and what's going on;
  // tapping it opens the controls (move, clear their map, give a card, reset). ----
  var ROUTE_COLOR = { longer: '#7cc4ff', riskier: '#ff9b6b' };
  function hpSpaceLabel(s, sp, r) {
    if (!sp) return { icon: '🏁', text: 'At the start' };
    var k = sp.kind && theme().kinds[sp.kind];
    if (sp.type === 'exit') return { icon: k ? k.icon : '🚪', text: cap(theme().goal || 'the exit') };
    if (k) return { icon: k.icon, text: k.title.replace(/!+$/, '') };
    if (E.isAcc(s) && (sp.type === 'map' || sp.type === 'task')) return { icon: '•', text: 'Space' };
    return { icon: { map: '🎵', task: '🎵', card: '🃏', safe: '🛟', blank: '✔️' }[sp.type] || '•', text: { map: 'Map space', task: 'Map space', card: 'Card drop', safe: 'Safe', blank: 'Turn over' }[sp.type] || cap(sp.type) };
  }
  function hpSong(key) { var m = songFor(key); return '<span data-song="' + esc(key) + '">' + (m ? esc(m.name) : '!bsr ' + esc(key)) + '</span>'; }
  function hostPlayerGroups(s, p) {
    var g = [];
    if (p.tasks.length) g.push('map');
    if (p.paused) g.push('paused');
    if (p.route) g.push(p.route); else g.push('noroute');
    if (p.finished) g.push('escaped');
    return g;
  }
  function hostPlayerChips(s) {
    var count = { all: s.order.length };
    s.order.forEach(function (pid) { hostPlayerGroups(s, s.players[pid]).forEach(function (k) { count[k] = (count[k] || 0) + 1; }); });
    var acc = E.isAcc(s);
    var chips = [['all', 'All'], ['map', 'On a map'], ['paused', 'Paused'], ['riskier', 'Riskier'], ['longer', 'Longer'], ['escaped', fw().Did], ['noroute', 'No route']]
      .filter(function (c) { return c[0] === 'all' || (c[0] === 'map' && !acc) || count[c[0]]; });
    if (!chips.some(function (c) { return c[0] === playerFilter; })) playerFilter = 'all';
    return '<div class="hp-chips" role="group" aria-label="Show players">' + chips.map(function (c) {
      return '<button type="button" class="hp-chip" data-h="pfilter" data-f="' + c[0] + '" aria-pressed="' + (playerFilter === c[0]) + '">' + c[1] + '<b>' + (count[c[0]] || 0) + '</b></button>';
    }).join('') + '</div>';
  }
  function hostPlayerCard(s, pid) {
    var p = s.players[pid], r = p.route ? E.routeOf(s, p) : [], sp = p.route && p.pos >= 0 ? s.board.spaces[r[p.pos]] : null, open = hostOpen === pid;
    var here = hpSpaceLabel(s, sp, r), tags = [];
    var where = p.finished ? '🎉 ' + fw().Did + ', ' + ordinal(p.finished.place) : !p.route ? '🧭 Hasn\'t picked a route' : here.icon + ' ' + (sp ? 'Space ' + (p.pos + 1) + ' of ' + r.length + ' · ' : '') + here.text;
    p.tasks.forEach(function (t) { tags.push('<span class="hp-tag map">🎵 ' + hpSong(t.bsr[0]) + (t.bonus ? ' · bonus' : t.card ? ' · card' : '') + '</span>'); });
    if (p.claims.length) tags.push('<span class="hp-tag map">📨 Run sent to you</span>');
    if (p.route && !p.finished && !p.tasks.length) {
      var hc = E.canRoll(s, pid);
      if (hc.ok && !hc.bonus) tags.push('<span class="hp-tag">🎲 Can roll</span>');
      else if (p.rolledDay === s.day) tags.push('<span class="hp-tag ok">✓ Rolled today</span>');
      if (p.accBonus > 0) tags.push('<span class="hp-tag">🎁 Weekly bonus saved</span>');
    }
    if (p.skip && !p.finished) tags.push('<span class="hp-tag warn">💤 Loses ' + p.skip + ' turn' + (p.skip > 1 ? 's' : '') + '</span>');
    if (p.paused && !p.finished) tags.push('<span class="hp-tag warn">⏸️ Paused, not in the clan</span>');
    if (p.shield && !p.finished) tags.push('<span class="hp-tag ok">🛡️ Protected</span>');
    if (p.extraRoll && !p.finished) tags.push('<span class="hp-tag ok">🎁 Extra roll</span>');
    return '<article class="hp-card' + (open ? ' open' : '') + '" data-pname="' + esc(p.name.toLowerCase()) + '" data-pf="' + hostPlayerGroups(s, p).join(' ') + '">' +
      '<button type="button" class="hp-head" data-h="ptoggle" data-pid="' + esc(pid) + '" aria-expanded="' + open + '">' + avatarHtml(p, 'hp-ava') +
      '<span class="hp-main"><span class="hp-name"><b>' + esc(p.name) + '</b>' + (p.route ? '<span class="hp-route" style="--rc:' + ROUTE_COLOR[p.route] + '">' + esc(s.board.routeInfo[p.route].name.replace(/ route$/i, '')) + '</span>' : '') + '</span>' +
      '<span class="hp-where">' + esc(where) + '</span>' + (tags.length ? '<span class="hp-tags">' + tags.join('') + '</span>' : '') + '</span>' +
      '<span class="hp-caret" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></span></button>' +
      (open ? hostPlayerBody(s, p, r) : '') + '</article>';
  }
  function hostPlayerBody(s, p, r) {
    var pid = p.id, html = '<div class="hp-body">';
    if (!p.route) return html + '<p class="why hp-none">Nothing to change until they pick a route.</p></div>';
    html += '<div class="hp-act"><h5>Move token</h5><div class="hp-move"><span class="hp-step"><button type="button" data-h="pstep" data-d="-1" data-pid="' + esc(pid) + '" aria-label="Back one space">−</button>' +
      '<input type="number" inputmode="numeric" min="0" max="' + r.length + '" value="' + (p.pos + 1) + '" aria-label="Space for ' + esc(p.name) + '" data-posfor="' + esc(pid) + '">' +
      '<button type="button" data-h="pstep" data-d="1" data-pid="' + esc(pid) + '" aria-label="Ahead one space">+</button></span>' +
      '<span class="hp-dest" data-destfor="' + esc(pid) + '"></span></div>' +
      '<div class="hp-row"><label class="check"><input type="checkbox" data-applyfor="' + esc(pid) + '"> <span>Also apply that space</span></label>' +
      '<button type="button" class="btn small" data-h="move" data-pid="' + esc(pid) + '" data-movebtn="' + esc(pid) + '">Move</button></div></div>';
    p.tasks.forEach(function (t) {
      html += '<div class="hp-act"><h5>Open map</h5><div class="hp-mapline"><span class="hp-mt"><b>' + hpSong(t.bsr[0]) + '</b><span class="why">!bsr ' + esc(t.bsr.join(' or ')) + (t.bonus ? ' · bonus map' : t.card ? ' · from a card' : '') + '</span></span>' +
        '<button type="button" class="btn small ghost" data-h="clearmap" data-pid="' + esc(pid) + '" data-task="' + esc(t.id) + '">Mark cleared</button></div></div>';
    });
    if (!p.finished) html += '<div class="hp-act"><h5>Give a card</h5><div class="hp-give"><select data-cardpick="' + esc(pid) + '" aria-label="Card for ' + esc(p.name) + '"><option value="">Pick a card…</option>' +
      s.cards.map(function (c) { return '<option value="' + c.id + '">' + esc((c.art ? c.art + ' ' : '') + c.title) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="btn small ghost" data-h="givecard" data-pid="' + esc(pid) + '">Give</button></div></div>';
    if (E.isAcc(s) && s.status === 'running' && !p.finished) {
      var gotWk = p.acc && p.acc.wGot === E.accWeek(Date.now());
      html += '<div class="hp-act"><h5>Weekly bonus</h5><div class="hp-danger"><p>' + (gotWk ? 'They already have this week\'s bonus roll.' : 'Did a weekly mission the game missed, like one done before their first mission check? Give them this week\'s bonus roll. A weekly the game sees later this week won\'t add another.') + '</p><button type="button" class="btn small" data-h="giveweekly" data-pid="' + esc(pid) + '"' + (gotWk ? ' disabled' : '') + '>Give this week\'s bonus</button></div></div>';
    }
    if (p.paused && !p.finished) html += '<div class="hp-act"><h5>Paused</h5><div class="hp-danger"><p>' + (p.paused === 'bl' ? 'BeatLeader' : 'AccSaber') + ' doesn\'t show them in the clan, so their rolls are paused. Let them play anyway if that\'s wrong. The clan check leaves them alone after that.</p><button type="button" class="btn small" data-h="unpause" data-pid="' + esc(pid) + '">Let them play</button></div></div>';
    html += '<div class="hp-act"><h5>Start over</h5><div class="hp-danger"><p>Back to the start with no open maps. Their clears stay.</p><button type="button" class="btn small danger" data-h="reset" data-pid="' + esc(pid) + '">Reset</button></div></div>';
    return html + '</div>';
  }
  // What's on the space the Move box points at, and the Move button says where it goes.
  function hostDest(pid) {
    var s = st(), p = s.players[pid], box = document.querySelector('[data-posfor="' + cssq(pid) + '"]'), out = document.querySelector('[data-destfor="' + cssq(pid) + '"]');
    if (!p || !box || !out) return;
    var r = E.routeOf(s, p), n = Math.max(0, Math.min(r.length, parseInt(box.value, 10) || 0)), sp = n > 0 ? s.board.spaces[r[n - 1]] : null, lab = hpSpaceLabel(s, sp, r);
    out.innerHTML = '<b>' + esc(lab.icon + ' ' + lab.text) + '</b><span class="why">Now on space ' + (p.pos + 1) + '. 0 is the start, ' + r.length + ' is the ' + esc(theme().goal || 'exit') + '.</span>';
    var btn = document.querySelector('[data-movebtn="' + cssq(pid) + '"]');
    if (btn) { btn.textContent = n === p.pos + 1 ? 'Already here' : 'Move to space ' + n; btn.disabled = n === p.pos + 1; }
  }
  function fillHostSongs() {
    var els = document.querySelectorAll('#hostBody [data-song]'), keys = [];
    Array.prototype.forEach.call(els, function (el) { if (keys.indexOf(el.dataset.song) < 0) keys.push(el.dataset.song); });
    if (keys.length) S.maps(keys).then(function (f) { Array.prototype.forEach.call(document.querySelectorAll('#hostBody [data-song]'), function (el) { var m = f[String(el.dataset.song).toLowerCase()]; if (m && m.name) el.textContent = m.name; }); });
  }
  function showHostTab(id) {
    hostTab = id;
    Array.prototype.forEach.call(document.querySelectorAll('#hostBody .htab'), function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === id)); });
    Array.prototype.forEach.call(document.querySelectorAll('#hostBody .hpane'), function (p) { p.hidden = p.dataset.pane !== id; });
    $('hostBody').scrollTop = 0;
    if (id === 'stats') fillStats();
  }

  // ---- push notifications (hosts) ------------------------------------------------
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function currentSub() {
    if (!pushSupported()) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration().then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; }).catch(function () { return null; });
  }
  function urlKey(k) {
    var s = String(k).replace(/-/g, '+').replace(/_/g, '/'); s += '==='.slice((s.length + 3) % 4);
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function myZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }
  // When this player's reminder goes out today, in their own time (e.g. "7 PM" or "4:59 PM").
  function reminderLabel() {
    var s = st(), h = E.remindHour(s); if (h == null) return '';
    var at = E.reminderTime(E.nextCutoff(s.settings), h, myZone() || s.settings.timeZone), d = new Date(at);
    return d.getMinutes() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleTimeString([], { hour: 'numeric' }).replace(/\s+/g, ' ');
  }
  // Devices that turned reminders on before time zones were sent: send theirs once per visit.
  var zoneSent = false;
  function refreshZone(sub) {
    if (zoneSent || !sub || store.mode !== 'live') return; zoneSent = true;
    store.post('/api/push/subscribe', { subscription: sub.toJSON(), label: deviceLabel(), tz: myZone() }).catch(function () {});
  }
  function deviceLabel() {
    var ua = navigator.userAgent;
    var os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Device';
    var br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : 'browser';
    return os + ' ' + br;
  }
  // One switch per device. Hosts hear about sign-ins and runs to approve; players (hosts too,
  // if they play) get the evening reminder when a roll or map is still waiting.
  // AccSaber games push players when the game finds their daily mission (host switch, on unless turned off).
  // The end of the host's "you'll get a notification when..." line: finishes too unless the host turned finish pushes off.
  function hostPushTail() { var s = st(); return !s || !s.settings || s.settings.finishPush === false ? 'is waiting to get in or asks you to approve a run' : 'is waiting to get in, asks you to approve a run or ' + fw().verbs; }
  function missionPush(s) { return !!s && E.isAcc(s) && s.settings.missionPush !== false; }
  // Something for a player to turn notifications on for: roll reminders or mission pushes.
  function pushOffer(s) { return E.remindHour(s) != null || missionPush(s); }
  function hourLabel(h) { h = Number(h); return ((h % 12) || 12) + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function fillPush() {
    var boxes = document.querySelectorAll('.push-box'); if (!boxes.length) return;
    var set = function (html, kind) { Array.prototype.forEach.call(document.querySelectorAll('.push-box'), function (b) { if (!kind || b.dataset.kind === kind) b.innerHTML = typeof html === 'function' ? html(b.dataset.kind) : html; }); };
    if (store.mode !== 'live') { set('<p>Push notifications work on the live site.</p>'); return; }
    if (!pushSupported()) { set(function (k) { return k === 'host' ? '<p>This browser can\'t do push notifications. Chrome on Android or on your PC can.</p>' : ''; }); return; }
    if (!store.vapidKey) { set(function (k) { return k === 'host' ? '<p>Notifications are not set up on the server yet. Add the two VAPID keys to the Worker.</p>' : ''; }); return; }
    if (Notification.permission === 'denied') { set('<p class="why">Notifications are blocked for this site. Allow them in the browser\'s site settings.</p>'); return; }
    var at = reminderLabel(), gs = st(), mp = missionPush(gs), word = mp ? 'Notifications' : 'Roll reminders';
    var pTxt = function (on) {
      var nudge = at ? (mp ? 'at ' : 'a nudge at ') + esc(at) + ' if your roll' + (E.isAcc(gs) ? '' : ' or map') + ' is still waiting' : '';
      if (mp) return on ? 'On. You\'ll hear when your daily mission unlocks your roll, when you save a weekly bonus roll or get a lifeline back' + (at ? ', and ' + nudge : '') + '.'
        : 'Find out when the game sees your daily mission' + (at ? ', and get a nudge at ' + esc(at) + ' if your roll is still waiting' : ', a weekly bonus roll or a lifeline back') + '.';
      return (on ? 'On. You\'ll get ' : 'Get ') + nudge + '.';
    };
    currentSub().then(function (sub) {
      var on = sub && Notification.permission === 'granted';
      if (on) refreshZone(sub);
      var rb = $('remBtn'); if (rb) { rb.classList.toggle('on', !!on); rb.title = word + (on ? ' are on' : ''); }
      set(function (k) {
        if (k === 'host') return on
          ? '<p class="push-on">On for this device. You\'ll get a notification when someone signs up, ' + hostPushTail() + '. It covers every clan you host.</p><div class="row"><button type="button" class="btn small" data-push="test">Send a test</button><button type="button" class="btn small ghost" data-push="off">Turn off</button></div>'
          : '<p>Get a notification on this device when someone signs up, ' + hostPushTail() + ', even with the game closed.</p><div class="row"><button type="button" class="btn small" data-push="on">Turn on notifications</button></div>';
        var bell = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5a6 6 0 0 0-6 6v3.4L4.3 15a1 1 0 0 0 .9 1.5h13.6a1 1 0 0 0 .9-1.5L18 11.9V8.5a6 6 0 0 0-6-6Z"/><path d="M9.5 18.5a2.5 2.5 0 0 0 5 0"/></svg>';
        return '<div class="rem' + (on ? ' on' : '') + '"><span class="rem-bell">' + bell + '</span>' +
          '<span class="rem-txt"><b>' + word + '</b><span>' + (pushOffer(gs) ? pTxt(on) : 'The host has turned off reminders for this game.') + '</span>' +
          (on ? '<button type="button" class="rem-test" data-push="test">Send a test</button>' : '') + '</span>' +
          '<button type="button" class="rem-switch" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + word + '" data-push="' + (on ? 'off' : 'on') + '"><i></i></button></div>';
      });
    });
  }
  function openRem() {
    var pop = $('remPop'), b = $('remBtn'), r = b.getBoundingClientRect();
    pop.hidden = false; b.setAttribute('aria-expanded', 'true');
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    var w = pop.offsetWidth, vw = document.documentElement.clientWidth;
    pop.style.left = Math.round(Math.min(vw - w - 12, Math.max(12, r.right + 8 - w))) + 'px';
    fillPush(); track('reminders-open');
  }
  function closeRem() { var pop = $('remPop'); if (pop && !pop.hidden) { pop.hidden = true; $('remBtn').setAttribute('aria-expanded', 'false'); } }
  function pushOn() {
    var key = urlKey(store.vapidKey), t0 = Date.now(), before = Notification.permission, said = '';
    var ready = function () { return navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }); };
    var fresh = function (reg) { return reg.pushManager.getSubscription().then(function (old) { return old ? old.unsubscribe() : null; }).then(function () { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }); };
    Promise.resolve(Notification.requestPermission()).then(function (perm) {
      said = String(perm);
      // Some Android Chrome setups answer the plain request without asking. Subscribing for push asks on its own, so try it either way.
      return ready().then(function (reg) {
        return fresh(reg).catch(function (e) {
          var ms = Date.now() - t0;
          track('push-fail-' + said + '-' + Notification.permission + (ms < 400 ? '-instant' : ''));
          throw new Error('Chrome turned notifications down. It answered "' + said + '" in ' + (ms < 1000 ? ms + ' ms' : Math.round(ms / 1000) + ' s') + '. Permission was "' + before + '", now "' + Notification.permission + '". ' + (e && e.name ? e.name + ': ' : '') + ((e && e.message) || ''));
        });
      });
    }).then(function (sub) {
      return store.post('/api/push/subscribe', { subscription: sub.toJSON(), label: deviceLabel(), tz: myZone() });
    }).then(function () { track('push-on'); toast('Notifications are on for this device.', 'good'); pushTest(); fillPush(); }, function (e) { fail(e); fillPush(); });
  }
  function pushOff() {
    currentSub().then(function (sub) {
      if (!sub) return null;
      var ep = sub.endpoint;
      return sub.unsubscribe().then(function () { return store.post('/api/push/unsubscribe', { endpoint: ep }); });
    }).then(function () { track('push-off'); toast('Notifications are off for this device.'); fillPush(); }, fail);
  }
  function pushTest() {
    currentSub().then(function (sub) {
      if (!sub) throw new Error('Turn on notifications on this device first.');
      return store.post('/api/push/test', { endpoint: sub.endpoint });
    }).then(function () { track('push-test'); toast('Test sent. It should pop up in a few seconds.', 'good'); }, fail);
  }
  // The designer keeps a board per clan game; boards saved before clans existed are still found.
  function designerBoard() { try { return JSON.parse((store.clan && localStorage.getItem('cg.designer.board.' + store.clan)) || localStorage.getItem('cg.designer.board') || 'null'); } catch (e) { return null; } }
  function cssq(v) { return String(v).replace(/["\\]/g, '\\$&'); }
  function hostAction(btn) {
    var h = btn.dataset.h, pid = btn.dataset.pid;
    var run = function (name, args, msg) { return store.act(name, args).then(function () { track('host-' + h); if (msg) toast(msg, 'good'); }, fail); };
    switch (h) {
      case 'advance': if (store.mode === 'demo' || confirm('Start day ' + (st().day + 1) + ' for everyone now? The day normally turns over by itself at ' + cutoffLabel(st()) + '.')) run('advance', {}, 'Day ' + (st().day + 1) + ' has started.'); break;
      case 'simulate': run('simulate', { days: 3 }, 'Skipped ahead 3 days.'); break;
      case 'tab': showHostTab(btn.dataset.tab); break;
      case 'undo': { var u0 = store.undoInfo().list[0]; if (u0 && confirm('Undo "' + u0.label + '"?')) run('undo', {}, 'Undone: ' + u0.label + '.'); break; }
      case 'ptoggle': hostOpen = hostOpen === pid ? null : pid; renderHost(); if (hostOpen) { var oc = document.querySelector('#hostBody .hp-card.open'); if (oc && oc.scrollIntoView) oc.scrollIntoView({ block: 'nearest' }); } break;
      case 'aptab': apTab[btn.dataset.ap] = btn.dataset.d; redrawClaim(btn.dataset.ap); break;
      case 'pfilter': playerFilter = btn.dataset.f || 'all'; track('host-filter-' + playerFilter); filterPlayers(); break;
      case 'pstep': {
        var sb = document.querySelector('[data-posfor="' + cssq(pid) + '"]'); if (!sb) break;
        sb.value = Math.max(0, Math.min(Number(sb.max) || 0, (parseInt(sb.value, 10) || 0) + Number(btn.dataset.d))); sb.dataset.touched = '1'; hostDest(pid); break;
      }
      case 'givecard': {
        var pick = document.querySelector('[data-cardpick="' + cssq(pid) + '"]'), cid = pick && pick.value, gp = st().players[pid], gc = st().cards.filter(function (c) { return c.id === cid; })[0];
        if (!cid) { toast('Pick a card first.', 'bad'); break; }
        if (!confirm('Give ' + gp.name + ' the card "' + (gc ? gc.title : cid) + '"? It takes effect right away.')) break;
        store.act('card', { pid: pid, card: cid }).then(function () { track('host-card'); toast('Gave ' + gp.name + ' a card.', 'good'); }, fail); break;
      }
      case 'move': {
        var mp = st().players[pid], box = document.querySelector('[data-posfor="' + cssq(pid) + '"]'), to = box ? parseInt(box.value, 10) : NaN, ab = document.querySelector('[data-applyfor="' + cssq(pid) + '"]'), apply = !!(ab && ab.checked);
        if (isNaN(to)) { toast('Type a space number first.', 'bad'); break; }
        if (to === mp.pos + 1) { toast(mp.name + ' is already on space ' + to + '.', ''); break; }
        if (confirm('Move ' + mp.name + ' from space ' + (mp.pos + 1) + ' to space ' + to + '?' + (apply ? ' The space\'s effect applies too.' : ''))) run('setpos', { pid: pid, pos: to - 1, apply: apply }, mp.name + ' moved to space ' + to + '.');
        else { box.value = mp.pos + 1; delete box.dataset.touched; hostDest(pid); }
        break;
      }
      case 'discordtest': if (confirm('Send a test post to the game\'s Discord channel? Everyone in the channel will see it.')) run('discordTest', {}, 'Test post sent. Check the channel.'); break;
      case 'approve': run('approve', { pid: pid, task: btn.dataset.task }, 'Approved.'); break;
      case 'reject': if (confirm('Reject ' + st().players[pid].name + '\'s run? They keep the map and can play it again or send a new run.')) run('reject', { pid: pid, task: btn.dataset.task }, 'Run rejected.'); break;
      case 'clearmap': { var p = st().players[pid], tid = btn.dataset.task || (p.tasks[0] && p.tasks[0].id); if (!tid) break; if (!confirm('Mark ' + p.name + '\'s map as cleared? They can roll again.')) break; run('approve', { pid: pid, task: tid }, 'Map cleared for ' + p.name + '.'); break; }
      case 'unpause': run('unpause', { pid: pid }, st().players[pid].name + ' can roll again.'); break;
      case 'giveweekly': if (confirm('Give ' + st().players[pid].name + ' this week\'s bonus roll?')) run('giveWeekly', { pid: pid }, st().players[pid].name + ' has this week\'s bonus roll.'); break;
      case 'reset': if (confirm('Send ' + st().players[pid].name + ' back to the start and clear their maps?')) run('resetPlayer', { pid: pid }); break;
      case 'newgame': {
        var ns = readStart('newStart'); if (ns === false) break;
        var ne = readStart('newEnd'); if (ne === false) break;
        if (ne && ne < (ns || Date.now()) + 3600000) { toast('The end time needs to be at least an hour after the start.', 'bad'); break; }
        var nh = !!($('newHide') && $('newHide').checked), nr = nh ? readStart('newReveal') : null; if (nr === false) break;
        if (nr && ns && nr >= ns) { toast('The reveal has to come before the start time.', 'bad'); break; }
        if (confirm((nh ? 'Set up the next game with the board hidden' + (nr ? ' until ' + startWhen(nr) : '') + '?' : ns ? 'Start a new game with sign-ups open until ' + startWhen(ns) + '?' : 'Start a new game now?') + (ne ? ' It ends ' + startWhen(ne) + '.' : '') + ' Everyone goes back to the start.' + (nh || ns ? '' : accOffNote()))) run('newGame', { theme: ($('newTheme') && $('newTheme').value) || st().themeId, startsAt: ns, endsAt: ne, hide: nh, revealAt: nr }, nh ? 'The next game is set up and hidden from players.' : ns ? 'Sign-ups are open.' : 'New game started.');
        break;
      }
      case 'cleargame': {
        var f = btn.dataset.f || 'new', cs = readStart(f + 'Start'); if (cs === false) break;
        var ce = readStart(f + 'End'); if (ce === false) break;
        if (ce && ce < (cs || Date.now()) + 3600000) { toast('The end time needs to be at least an hour after the start.', 'bad'); break; }
        var cur = st(), n = cur.order.length;
        if (confirm('Clear the old game?' + (n ? ' All ' + n + (n === 1 ? ' player comes' : ' players come') + ' off the board,' : '') + ' the thread starts empty and sign-ups open' + (cs ? ' until ' + startWhen(cs) : '') + '.' + (ce ? ' The new game ends ' + startWhen(ce) + '.' : '') + ' You can undo it until someone joins.'))
          run('clearGame', { theme: ($(f + 'Theme') && $(f + 'Theme').value) || cur.themeId, startsAt: cs, endsAt: ce, hide: !!($('newHide') && $('newHide').checked), revealAt: $('newHide') && $('newHide').checked ? readStart('newReveal') || null : null }, 'The old game is cleared.');
        break;
      }
      case 'reschedule': { var rs = readStart('startEdit'); if (!rs) { if (rs === null) toast('Pick a start time first.', 'bad'); break; } run('schedule', { startsAt: rs }, 'Start time saved.'); break; }
      case 'setend': { var se = readStart('endEdit'); if (!se) { if (se === null) toast('Pick an end time first.', 'bad'); break; } run('setEnd', { endsAt: se }, 'End time saved.'); break; }
      case 'finale': closeHost(); openFinale(); break;
      case 'clearend': run('setEnd', { endsAt: null }, 'End time cleared.'); break;
      case 'visits-refresh': btn.classList.remove('spin'); void btn.offsetWidth; btn.classList.add('spin'); setTimeout(function () { btn.classList.remove('spin'); }, 700); fillVisits(true); break;
      case 'visits-more': visitsAll = true; fillVisits(); break;
      case 'signins-refresh': btn.classList.remove('spin'); void btn.offsetWidth; btn.classList.add('spin'); setTimeout(function () { btn.classList.remove('spin'); }, 700); fillSignins(true); break;
      case 'signin-copy': copy(btn.dataset.ip || ''); break;
      case 'signins-clear': if (confirm('Clear the whole sign-in problems log?')) { signinData = null; run('clearSignins', {}, 'Sign-in log cleared.').then(function () { fillSignins(true); }); } break;
      case 'stats-refresh': btn.classList.remove('spin'); void btn.offsetWidth; btn.classList.add('spin'); setTimeout(function () { btn.classList.remove('spin'); }, 700); fillStats(true); break;
      case 'stats-more': statsMore[btn.dataset.k] = true; renderStats(); break;
      case 'clearplayers': if (confirm('Take all ' + st().order.length + ' sign-ups off the board? They can join again whenever sign-ups are open.')) run('clearPlayers', {}, 'Sign-ups cleared.'); break;
      case 'hideboard': if (confirm('Hide this board from players? They see a "?" board and nobody can join until you reveal it.')) run('hide', { on: true, until: null }, 'The board is hidden from players.'); break;
      case 'setreveal': { var rv = readStart('revealEdit'); if (!rv) { if (rv === null) toast('Pick a reveal time first.', 'bad'); break; } if (st().startsAt && rv >= st().startsAt) { toast('The reveal has to come before the start time.', 'bad'); break; } run('hide', { on: true, until: rv }, 'Reveal time saved.'); break; }
      case 'clearreveal': run('hide', { on: true, until: null }, 'Reveal time cleared. Players see Coming soon.'); break;
      case 'revealnow': if (confirm('Reveal the board now? Sign-ups open and the bot posts the game in Discord.')) run('hide', { on: false }, 'The board is revealed and sign-ups are open.'); break;
      case 'clearstart': if (confirm('Cancel the countdown? Sign-ups stay open and nobody can roll until you set a new start time.')) run('schedule', { startsAt: null }, 'Countdown canceled. Sign-ups are still open.'); break;
      case 'endnow': if (confirm('End the game now? The standings freeze and nobody can roll again.')) run('endNow', {}, 'The game is over.'); break;
      case 'startnow': if (confirm(E.isAcc(st()) ? 'Start the game now? Day 1 starts right away: everyone rolls once they finish a daily mission.' + accOffNote() : 'Start the game now? Everyone can roll right away.' + accOffNote())) run('startNow', {}, 'The game has started.'); break;
      case 'letin': run('letIn', { id: btn.dataset.id }, 'Let in.'); break;
      case 'dismiss': run('dismiss', { id: btn.dataset.id }); break;
      case 'approvejoin': run('approveJoin', { id: btn.dataset.id }, 'Let in. Their token is on the board.'); break;
      case 'declinejoin': if (confirm('Decline their request? They can still join by linking Discord on BeatLeader.')) run('declineJoin', { id: btn.dataset.id }); break;
      case 'unallow': if (confirm('Remove their access? They will see the invite-only screen.')) run('removeAccess', { id: btn.dataset.id }); break;
      case 'mode': {   // Game mode buttons in Host tools, Game tab
        var wantAcc = btn.dataset.mode === 'acc', cs = st();
        if (wantAcc === E.isAcc(cs)) break;
        if (cs.status === 'running') { toast('The game mode is locked while the game runs. Set it before the start.', 'bad'); break; }
        run('settings', { patch: { accsaber: wantAcc } }, wantAcc ? 'AccSaber game. The day now turns over at AccSaber\'s reset.' : 'Map game.');
        break;
      }
      case 'loadboard': {
        var b = designerBoard(), probs = E.checkBoard(b), cur = st();
        if (probs.length) { toast(probs[0], 'bad'); break; }
        if (cur.status === 'signup') {
          // Still in sign-ups: same start and end, new board.
          var keepStart = cur.startsAt && cur.startsAt > Date.now() + 60000 ? cur.startsAt : null;
          if (confirm('Move this game onto "' + (b.title || 'the designer board') + '"? Sign-ups stay and everyone picks a route again.')) run('newGame', { theme: cur.themeId, board: b, startsAt: keepStart, endsAt: cur.endsAt, signup: true, hide: E.isHidden(cur), revealAt: E.isHidden(cur) ? cur.hidden.until : null }, 'The game is on the designer board now.');
          break;
        }
        var ls = readStart('newStart'); if (ls === false) break;
        var le = readStart('newEnd'); if (le === false) break;
        var lh = !!($('newHide') && $('newHide').checked), lr = lh ? readStart('newReveal') : null; if (lr === false) break;
        if (confirm('Start the next game on "' + (b.title || 'the designer board') + '"' + (lh ? ' with the board hidden' + (lr ? ' until ' + startWhen(lr) : '') : ls ? ' with sign-ups open until ' + startWhen(ls) : '') + '?' + (lh || ls ? '' : accOffNote()))) run('newGame', { theme: ($('newTheme') && $('newTheme').value) || cur.themeId, board: b, startsAt: ls, endsAt: le && le > (ls || Date.now()) + 3600000 ? le : null, hide: lh, revealAt: lr });
        break;
      }
      case 'removeplayer': if (confirm('Take ' + st().players[pid].name + ' off the sign-up list? They can join again while sign-ups are open.')) run('removePlayer', { pid: pid }, 'Removed.'); break;
      case 'clearroute': if (confirm('Clear ' + st().players[pid].name + '\'s route so they can pick again?')) run('clearRoute', { pid: pid }, 'Route cleared.'); break;
    }
  }

  // ---- events --------------------------------------------------------------------------------
  // Who reacted: press and hold a reaction (phones), right-click it (computers), or just tap it
  // when you can't react yourself. Hover still shows the names as a tooltip on computers.
  var rxHeldAt = 0, rxHoldTimer = null;
  function closeRxWho() { var w = $('rxWho'); if (w) w.remove(); }
  function openRxWho(chip) {
    closeRxWho();
    var s = st(), t = theme(), id = chip.dataset.rx, r = X.rxCounts((s.reactions || {})[chip.dataset.ev]);
    var who = (r[id] || []).filter(function (q) { return E.reactor(s, q); }); if (!who.length) return;
    var me0 = rxMe(), box = document.createElement('div'); box.id = 'rxWho'; box.className = 'rx-who'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Who reacted');
    box.innerHTML = '<div class="rw-head">' + X.rxIcon(id, t) + '<b>' + esc(X.rxLabel(id, t)) + '</b><span>' + who.length + '</span></div><ul>' +
      who.map(function (q) { var p = E.reactor(s, q); return '<li>' + avatarHtml(p, 'rw-ava') + '<span>' + esc(p.name) + (me0 && q === me0.id ? ' <i>(you)</i>' : isAdmin(s, q) ? ' <i>(admin)</i>' : '') + '</span></li>'; }).join('') + '</ul>';
    document.body.appendChild(box);
    var b = chip.getBoundingClientRect(), vw = document.documentElement.clientWidth, w = box.offsetWidth, h = box.offsetHeight;
    var left = Math.max(8, Math.min(vw - w - 8, b.left + b.width / 2 - w / 2)), top = b.top - h - 8;
    if (top < 8) top = b.bottom + 8;
    box.style.left = left + 'px'; box.style.top = top + 'px';
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (x) {}
  }
  // Secret reactions: press and hold Strong (the hummingbird), Fire (MSploit), Popcorn (Nic), Stuck! (Road), Let's go! (Lumberjack462) or Hype! (Beeple) in the picker, or right-click them on a computer.
  // The click that ends the hold is swallowed so it doesn't also send Strong or land on what's under the closed picker.
  var SECRET_RX = { strong: 'hbird', fire: 'msploit', popcorn: 'nic', mud: 'road', letsgo: 'lj', hype: 'beeple' }, SECRET_MSG = { hbird: 'You found the secret hummingbird!', msploit: 'You found the secret MSploit!', nic: 'You found the secret Nic!', road: 'You found the secret Road!', lj: 'You found the secret Lumberjack462!', beeple: 'You found the secret Beeple!' };
  var SECRET_SEL = Object.keys(SECRET_RX).map(function (k) { return '#rxPop button[data-rx="' + k + '"]'; }).join(', ');
  var secretAt = 0, secretSwallow = false;
  function secretRx(btn) {
    if (Date.now() - secretAt < 1200) return;
    secretAt = rxHeldAt = Date.now(); secretSwallow = true; clearTimeout(rxHoldTimer);
    var ev = btn.dataset.ev, rx = SECRET_RX[btn.dataset.rx], mine = rxMe(), had = mine && ((X.rxCounts((st().reactions || {})[ev])[rx] || []).indexOf(mine.id) >= 0);
    if (navigator.vibrate) try { navigator.vibrate([10, 40, 10]); } catch (x) {}
    doReact({ dataset: { rx: rx, ev: ev } });
    if (mine && !had) toast(SECRET_MSG[rx], '');
  }
  function bindRxWho() {
    var start = null;
    document.addEventListener('pointerdown', function (e) {
      secretSwallow = false;
      var sb = e.target.closest && e.target.closest(SECRET_SEL);
      if (sb) { start = { x: e.clientX, y: e.clientY }; clearTimeout(rxHoldTimer); rxHoldTimer = setTimeout(function () { secretRx(sb); }, 550); return; }
      var chip = e.target.closest && e.target.closest('.rx-chip'); if (!chip) return;
      start = { x: e.clientX, y: e.clientY };
      clearTimeout(rxHoldTimer);
      rxHoldTimer = setTimeout(function () { rxHeldAt = Date.now(); openRxWho(chip); }, 420);
    });
    window.addEventListener('click', function (e) { if (secretSwallow) { secretSwallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
    var cancel = function () { clearTimeout(rxHoldTimer); start = null; };
    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('pointermove', function (e) { if (start && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 12) cancel(); });
    document.addEventListener('contextmenu', function (e) { var sb = e.target.closest && e.target.closest(SECRET_SEL); if (sb) { e.preventDefault(); secretRx(sb); return; } var chip = e.target.closest && e.target.closest('.rx-chip'); if (!chip) return; e.preventDefault(); rxHeldAt = Date.now(); openRxWho(chip); });
    window.addEventListener('scroll', closeRxWho, true);
    window.addEventListener('resize', closeRxWho);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeRxWho(); });
  }
  function bind() {
    bindRxWho();
    document.addEventListener('click', function (e) {
      var rpa = e.target.closest('[data-replay]'); if (rpa && replayEmbedOK() && openReplay(rpa)) { e.preventDefault(); return; }
      var rdb = e.target.closest('[data-rd]'); if (rdb) { closeReplay(); return; }
      if (e.target.id === 'replayDock') { closeReplay(); return; }
      var c = e.target.closest('[data-copy]'); if (c) { copy(c.dataset.copy); return; }
      var rxa = e.target.closest('[data-rxadd]'); if (rxa) { $('rxPop').hidden ? openRx(rxa) : closeRx(); return; }
      if (Date.now() - rxHeldAt < 700) { rxHeldAt = 0; if (e.target.closest('.rx-chip')) { e.preventDefault(); return; } }
      if (!e.target.closest('#rxWho')) closeRxWho();
      var rxb = e.target.closest('[data-rx]'); if (rxb) { if (rxb.getAttribute('aria-disabled') === 'true') { openRxWho(rxb); return; } doReact(rxb); return; }
      if (!e.target.closest('#rxPop')) closeRx();
      var shb = e.target.closest('[data-share]'); if (shb) { var sev = st().events.filter(function (x) { return x.id === Number(shb.dataset.share); })[0]; if (sev) openShare(sev); return; }
      var egg = e.target.closest('.board-svg .egg'); if (egg && !animating) { doEgg(egg); return; }
      var bdg = e.target.closest('[data-badges]'); if (bdg) { e.preventDefault(); openBadges(bdg.getAttribute('data-badges')); return; }
      if (e.target.closest('#rollBtn') || e.target.closest('#mRoll')) { doRoll(); return; }
      if (e.target.closest('#bonusBtn')) {
        // Spending the weekly bonus before the daily asks first: the daily would roll and keep it saved.
        if (confirm(gateStuck(st(), me()) ? 'The gate is closed until tomorrow, so this roll can\'t get you out. Use your weekly bonus roll anyway?' : 'Use your weekly bonus roll now? If you finish a daily mission instead, it stays saved for another day.')) doRoll();
        return;
      }
      if (e.target.closest('#lifeBtn')) {
        // A lifeline is worth as much as a route pick, so it asks first (it sits right under Open AccSaber).
        var lp = me(), lleft = lp ? E.lifeLeft(lp) : 0;
        if (confirm('Use 1 of your ' + lleft + ' lifeline' + (lleft === 1 ? '' : 's') + ' to roll today without a daily mission?' + (lleft === 1 ? ' It\'s your last one.' : '') + ' Finish a daily later today and you get it back.')) doRoll(true);
        return;
      }
      if (e.target.closest('#finaleBtn') || e.target.closest('#mFinale')) { openFinale(); return; }
      if (e.target.closest('#remBtn')) { $('remPop').hidden ? openRem() : closeRem(); return; }
      if (!e.target.closest('#remPop')) closeRem();
      var pb = e.target.closest('[data-push]'); if (pb) { ({ on: pushOn, off: pushOff, test: pushTest })[pb.dataset.push](); return; }
      var mv = e.target.closest('#mVerify'); if (mv) { doVerify(mv); return; }
      var ma = e.target.closest('#accCheck') || e.target.closest('#mAcc'); if (ma) { doAccCheck(ma); return; }
      var mb = e.target.closest('#blCheck') || e.target.closest('#mBl'); if (mb) { doBlCheck(mb); return; }
      if (e.target.closest('#mGo')) { $('turnPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('turnPanel').focus({ preventScroll: true }); return; }
      var rc = e.target.closest('.route-card'); if (rc) {
        var info = st().board.routeInfo[rc.dataset.route];
        if (confirm('Take the ' + info.name.toLowerCase() + '? You can\'t switch later.')) store.act('route', { route: rc.dataset.route }).then(function () { track('route-' + rc.dataset.route); toast('Good luck out there.', 'good'); }, fail);
        return;
      }
      var v = e.target.closest('[data-verify]'); if (v) { doVerify(v); return; }
      var cl = e.target.closest('[data-claim]'); if (cl) { var f = cl.closest('.task').querySelector('[data-claimform]'); f.hidden = !f.hidden; if (!f.hidden) f.querySelector('input').focus(); return; }
      var cs = e.target.closest('[data-claimsend]'); if (cs) {
        var art = cs.closest('.task'), url = art.querySelector('input').value.trim();
        store.act('claim', { task: art.dataset.task, url: url }).then(function () { track('played-it-claim'); toast('Sent to the host.', 'good'); }, fail); return;
      }
      var ps = e.target.closest('[data-pass]'); if (ps) { animating = true; store.act('pass', { task: ps.closest('.task').dataset.task }).then(function (r) { celebrateClear(r.cleared || []); }, function (er) { animating = false; fail(er); }); return; }
      if (e.target.closest('#joinBtn')) { openJoin(false); return; }
      if (e.target.closest('#linkBtn')) { openJoin(true); return; }
      if (e.target.closest('#accSign') || e.target.closest('#accSwitch') || e.target.closest('#accAgain')) { accSign(); return; }
      if (e.target.closest('#accJoin')) { accJoin(); return; }
      if (e.target.closest('a[href*="/auth/login"]')) track('sign-in');
      if (e.target.closest('#logoutBtn')) { track('sign-out'); store.logout(); return; }
      if (e.target.closest('#meTools')) { var sk = $('meTools'); if (sk && sk.classList.contains('me-skull')) { sk.classList.remove('laugh'); void sk.offsetWidth; sk.classList.add('laugh'); setTimeout(function () { sk.classList.remove('laugh'); }, 900); } openHost(); return; }
      if (e.target.closest('#meHost')) { openHost('today'); jumpToVisits(); return; }
      if (e.target.closest('#meStats')) { openStats(); return; }
      if (e.target.closest('#checkAgain')) { location.reload(); return; }
      var stb = e.target.closest('.st[data-pid]'); if (stb) { openPlayer(stb.dataset.pid); return; }
      if (e.target.closest('[data-hall]')) { openHall(); return; }
      var hr = e.target.closest('[data-hallrm]'); if (hr) {
        var hid = hr.getAttribute('data-hallrm'), hg = (store.hall || []).filter(function (h) { return h.id === hid; })[0];
        if (hg && confirm('Remove "' + hg.title + '" (ended ' + new Date(hg.endedAt).toLocaleDateString() + ') from the hall of fame? Its wins and podiums come off the all-time table too. This can\'t be undone.'))
          store.act('hallRemove', { id: hid }).then(function () { track('host-hall-remove'); toast('Removed from the hall of fame.', 'good'); openHall(); }, fail);
        return;
      }
      var pb = e.target.closest('[data-pcard-board]'); if (pb) { closeModal(); pingToken(pb.getAttribute('data-pcard-board')); return; }
      var pl = e.target.closest('.board-svg .pile-badge, .board-svg .podium-steps, .board-svg .tok[data-pile]'); if (pl) { openPile(pl.getAttribute('data-pile')); return; }
      var ppid = e.target.closest('[data-pile-pid]'); if (ppid) { closeModal(); openPlayer(ppid.getAttribute('data-pile-pid')); return; }
      var tk = e.target.closest('.board-svg .tok');
      if (tk) { var tp = st().players[tk.getAttribute('data-pid')], tid = tp && tp.route && tp.pos >= 0 && st().board.routes[tp.route][tp.pos]; if (tid) { openSpace(tid, tk); return; } }
      var sp = e.target.closest('.board-svg .sp'); if (sp) { openSpace(sp.dataset.id, sp); return; }
      if (e.target.closest('#spacePop [data-close]') || (!e.target.closest('#spacePop') && !$('spacePop').hidden)) closeSpace();
      var fb = e.target.closest('[data-feed]'); if (fb) { feedMode = fb.dataset.feed; renderFeed(); return; }
      var hb = e.target.closest('#hostBody [data-h], #statsBody [data-h]'); if (hb) { hostAction(hb); return; }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { if ($('replayDock') && !$('replayDock').hidden) { closeReplay(); return; } if (!$('rxPop').hidden) { closeRx(); return; } if (!$('remPop').hidden) closeRem(); else if (!$('modal').hidden) closeModal(); else if (!$('spacePop').hidden) closeSpace(); else if (!$('hostDrawer').hidden) closeHost(); }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.board-svg .sp')) { e.preventDefault(); openSpace(e.target.closest('.sp').dataset.id, e.target.closest('.sp')); }
    });
    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.board-svg .podium-steps')) { e.preventDefault(); openPile('podium'); }
    });
    // H opens Host tools, or closes them if they're open (hosts only). Not while typing, with a modifier
    // held, or with a dialog or popup open. Opening goes through the visible skull so it still laughs.
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'h' && e.key !== 'H') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !store || !store.isHost) return;
      var a = document.activeElement;
      if (a && (/INPUT|SELECT|TEXTAREA/.test(a.tagName) || a.isContentEditable)) return;
      var busy = ['modal', 'spacePop', 'rxPop', 'remPop', 'clanPop', 'replayDock', 'rollStage', 'scoreOverlay', 'cardOverlay', 'winOverlay'].some(function (id) { var el = $(id); return el && !el.hidden; });
      if (busy || replaying) return;
      e.preventDefault();
      if (!$('hostDrawer').hidden) { closeHost(); return; }
      var sk = !$('hostBtn').hidden ? $('hostBtn') : $('meTools');
      if (sk) sk.click(); else openHost();
    });
    var hostScrollTo = null, hostScrollT = 0;
    // With Host tools open, Left and Right go to the previous or next tab (wrapping round) and Up and Down
    // scroll the drawer. Not while typing or choosing in a field, with a modifier held, or with a dialog on top.
    document.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'ArrowUp' && k !== 'ArrowDown') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented || $('hostDrawer').hidden) return;
      var a = document.activeElement;
      if (a && (/SELECT|TEXTAREA/.test(a.tagName) || a.isContentEditable || (a.tagName === 'INPUT' && !/^(checkbox|button|submit)$/.test(a.type)))) return;
      var busy = ['modal', 'spacePop', 'rxPop', 'remPop', 'clanPop', 'replayDock', 'rollStage', 'scoreOverlay', 'cardOverlay', 'winOverlay'].some(function (id) { var el = $(id); return el && !el.hidden; });
      if (busy) return;
      e.preventDefault();
      if (k === 'ArrowUp' || k === 'ArrowDown') {
        // Quick taps add up: each one moves on from where the last smooth scroll is heading, not where it has got to.
        var hb = $('hostBody'), max = hb.scrollHeight - hb.clientHeight;
        hostScrollTo = Math.max(0, Math.min(max, (hostScrollTo === null ? hb.scrollTop : hostScrollTo) + (k === 'ArrowDown' ? 80 : -80)));
        hb.scrollTo({ top: hostScrollTo, behavior: e.repeat ? 'auto' : 'smooth' });
        clearTimeout(hostScrollT); hostScrollT = setTimeout(function () { hostScrollTo = null; }, 450);
        return;
      }
      if (e.repeat) return;
      var tabs = Array.prototype.slice.call(document.querySelectorAll('#hostBody .htab'));
      if (!tabs.length) return;
      var i = tabs.findIndex(function (b) { return b.dataset.tab === hostTab; });
      var next = tabs[(i + (k === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      showHostTab(next.dataset.tab);
      if (a && a.classList && a.classList.contains('htab')) next.focus();
    });
    document.addEventListener('input', function (e) {
      if (e.target.id === 'pSearch') { playerQuery = e.target.value; filterPlayers(); }
      else if (e.target.dataset && e.target.dataset.posfor) { e.target.dataset.touched = '1'; hostDest(e.target.dataset.posfor); }
    });
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'playAs') { store.act('playAs', { pid: t.value }); return; }
      if (t.dataset.cardpick || t.dataset.applyfor) { t.dataset.touched = '1'; return; }
      if (t.dataset.set) {
        if (st().status === 'running' && !confirm('Change this rule for everyone in the game that is running now?')) { t.checked = !t.checked; return; }
        var patch = {}; patch[t.dataset.set] = t.checked; store.act('settings', { patch: patch }).catch(fail); return; }
      if (t.id === 'invisibleBox') { var inv = t.checked; store.act('invisible', { on: inv }).then(function () { toast(inv ? 'You\'re invisible. Players won\'t see you online.' : 'Players can see you online again.', 'good'); renderStandings(); placeTokens(); }, function (e) { t.checked = !inv; fail(e); }); return; }
      if (t.id === 'hostOutBox') { var out = t.checked; store.act('hostPlays', { plays: !out }).then(function () { toast(out ? 'You\'re hosting only. The Admin badge is on.' : 'You can join this game again.', 'good'); }, function (e) { t.checked = !out; fail(e); }); return; }
      if (t.name === 'sumode') {
        if (t.value === 'closed' && !confirm('Close sign-ups? Nobody new can join until the game starts.')) { renderHost(); return; }
        store.act('signups', { closed: t.value === 'closed' }).then(function () { toast(t.value === 'closed' ? 'Sign-ups are closed until the game starts.' : 'Sign-ups are open.', 'good'); }, fail); return; }
      if (t.dataset.post) { var on = t.checked; store.act('discordPosts', { kind: t.dataset.post, on: on }).then(function () { track('host-discord-' + t.dataset.post + (on ? '-on' : '-off')); toast(on ? 'That post is on.' : 'That post is off.', 'good'); }, function (e) { t.checked = !on; fail(e); }); return; }
      if (t.name === 'acmode') {
        if (!confirm(t.value === 'open' ? 'Let anyone who signs in with Discord play?' : 'Go back to invite-only? Only people you let in can play.')) { renderHost(); return; }
        store.act('accessMode', { mode: t.value }).then(function () { track('host-access-' + t.value); toast(t.value === 'open' ? 'Anyone who signs in can play now.' : 'Invite-only again.', 'good'); }, fail); return; }
      if (t.id === 'finishPushBox') { var fpOn = t.checked; store.act('settings', { patch: { finishPush: fpOn } }).then(function () { track('host-finish-push-' + (fpOn ? 'on' : 'off')); toast(fpOn ? 'Finish pushes are on.' : 'Finish pushes are off.', 'good'); }, function (e) { t.checked = !fpOn; fail(e); }); return; }
      if (t.id === 'missionPushBox') { var mpOn = t.checked; store.act('settings', { patch: { missionPush: mpOn } }).then(function () { track('host-mission-push-' + (mpOn ? 'on' : 'off')); toast(mpOn ? 'Mission pushes are on.' : 'Mission pushes are off.', 'good'); }, function (e) { t.checked = !mpOn; fail(e); }); return; }
      if (t.id === 'remindSel') { store.act('settings', { patch: { remindHour: t.value === '' ? null : Number(t.value) } }).then(function () { track('host-reminder-' + (t.value || 'off')); toast(t.value === '' ? 'Roll reminders are off.' : 'Roll reminders go out at ' + hourLabel(t.value) + '.', 'good'); }, fail); return; }
      if (t.id === 'themeSel') { store.act('theme', { theme: t.value }).then(function () { track('host-theme-' + t.value); renderBoard(true); }, fail); }
    });
    $('howBtn').onclick = openHow;
    $('playlistBtn').onclick = openPlaylist;
    $('hostBtn').onclick = function () {
      var b = this; b.classList.remove('laugh'); void b.offsetWidth; b.classList.add('laugh');
      setTimeout(function () { b.classList.remove('laugh'); }, 900);
      openHost();
    };
    $('hostX').onclick = closeHost;
    $('scrim').onclick = closeHost;
    $('modalX').onclick = closeModal;
    $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
    $('nextDayBtn').onclick = function () { store.act('advance', {}).then(function () { toast('Day ' + st().day + ' has started. The bots made their moves.', 'good'); }, fail); };
    $('replayBtn').onclick = replayDay;
    $('replaySkip').onclick = function () { replayStop = true; };
    $('zoomBtn').onclick = function () {
      var w = $('boardWrap'), on = !w.classList.contains('zoomed');
      if (on) track('zoom-in');
      if (cam) { cam.tgt = [0, 0, 1000]; cam.set([0, 0, 1000]); }
      w.classList.toggle('zoomed', on); this.setAttribute('aria-pressed', on ? 'true' : 'false'); this.textContent = on ? 'Zoom out' : 'Zoom in';
      if (on) centerOnMe();
    };
    // Sound effects: a quiet switch at the bottom of How to play.
    document.addEventListener('change', function (e) { if (e.target.id !== 'soundChk') return; muted = !e.target.checked; try { localStorage.setItem('cg.muted', muted ? '1' : '0'); } catch (x) {} if (!muted) sfx.hop(); });
  }

  // Ko-fi heart beats once when the footer scrolls into view (hover beat is CSS only).
  (function () {
    var h = document.querySelector('a.kofi-support .kofi-heart');
    if (!h || !('IntersectionObserver' in window)) return;
    h.addEventListener('animationend', function () { h.classList.remove('beat'); });
    var io = new IntersectionObserver(function (ents) { ents.forEach(function (e) { if (e.isIntersecting) { void h.offsetWidth; h.classList.add('beat'); io.disconnect(); } }); }, { threshold: 0.9 });
    io.observe(h);
  })();

  // Footer visit counter from GoatCounter's public counter (needs "Allow adding visitor counts
  // on your website" on in the GoatCounter site settings). Falls back to the SVG counter if the
  // JSON is blocked, and stays hidden if neither loads.
  (function () {
    var box = document.getElementById('footCount'); if (!box) return;
    var BASE = 'https://chesters-escape.goatcounter.com/counter/TOTAL';
    function showText(n) {
      var t = String(n).replace(/\D/g, ''); if (t) n = Number(t).toLocaleString('en-US');   // GoatCounter sends "1 137" with a thin space; show 1,137
      box.title = n + ' total visits to Beat Saber Games';
      box.innerHTML = '<span class="fc-dot">&#9670;</span><span class="fc-n">' + esc(String(n)) + '</span> visits';
      box.hidden = false;
    }
    function showImg() {
      var img = new Image(); img.className = 'fc-img'; img.alt = 'total visits'; img.title = 'Total visits to Beat Saber Games';
      img.onload = function () { box.innerHTML = '<span class="fc-dot">&#9670;</span>'; box.appendChild(img); box.hidden = false; };
      img.onerror = function () {};
      img.src = BASE + '.svg?no_branding=1';
    }
    if (location.protocol === 'file:') return;   // nothing to count on your own PC
    if (!window.fetch) { showImg(); return; }
    fetch(BASE + '.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { var n = d && (d.count || d.count_unique); if (n) showText(n); else showImg(); })
      .catch(showImg);
  })();

  // Footer "Site updated": bump data-updated in index.html whenever the site changes.
  (function () {
    var el = document.getElementById('footUpdated'); if (!el) return;
    var then = new Date(el.getAttribute('data-updated')).getTime(); if (isNaN(then)) return;
    function rel() {
      var s = Math.floor(Math.max(0, Date.now() - then) / 1000);
      if (s < 45) return 'just now';
      var u = [[60, 'minute'], [60, 'hour'], [24, 'day'], [7, 'week'], [4.35, 'month'], [12, 'year']];
      var v = s / 60, i = 0, unit = 'minute';
      for (; i < u.length; i++) { unit = u[i][1]; if (i + 1 >= u.length || v < u[i + 1][0]) break; v = v / u[i + 1][0]; }
      var n = Math.floor(v); if (n < 1) n = 1;
      return n + ' ' + unit + (n === 1 ? '' : 's') + ' ago';
    }
    function tick() { el.textContent = 'Site updated ' + rel(); }
    try { el.title = new Date(then).toLocaleString(); } catch (e) {}
    tick(); setInterval(tick, 60000);
  })();

  // ---- start -----------------------------------------------------------------------------------
  // ---- closed door ---------------------------------------------------------------------------
  function theme0(t) { return t.hero === 'taco' ? 'The game starts in' : null; }
  function renderGate(g) {
    if (window.CGSkipOwner && g.user) window.CGSkipOwner(g.user.id);
    if (g.kind === 'between') return renderBetween(g);
    // Before a game is picked the page is Beat Saber Games: the logo, the wordmark and a plain font.
    // Each game's own theme shows once you pick it.
    var t = g.kind !== 'choose' && g.theme && C.themes[g.theme] || null;
    var logo = '<svg class="gate-logo" viewBox="0 0 64 64" aria-hidden="true">' + BSG_LOGO.replace(/bsgTile/g, 'bsgTileBig') + '</svg>';
    document.body.classList.remove('booting'); if (t) document.body.classList.remove('bsg');
    if (!t) { document.body.classList.add('neutral', 'bsg'); $('gameTitle').innerHTML = BSG_WORDMARK; document.title = 'Beat Saber Games'; }
    track('gate-' + g.kind);
    document.addEventListener('click', function (e) { if (e.target.closest('a[href*="/auth/login"]')) track('sign-in'); });
    document.body.classList.add('gated');
    if (t) { document.body.setAttribute('data-theme', t.look || t.id); $('gameTitle').textContent = t.title; document.title = t.title; }
    R.setFavicon(t);
    if (t) $('brandCrow').innerHTML = R.mark(t);
    else { $('brandCrow').setAttribute('viewBox', '0 0 64 64'); $('brandCrow').innerHTML = BSG_LOGO; }
    if (g.kind !== 'choose') renderClanSwitch(g);
    // Signed out (or the server is unreachable and nobody is signed in on this browser): the landing page from index.html.
    if (!t && $('landing') && (g.kind === 'signin' || (g.kind === 'down' && !signedIn()))) { showLanding(g); return; }
    var msg = {
      closed: ['Coming soon', "The game isn't open yet. Watch your clan Discord for the start."],
      down: ["Can't reach the game", 'The game server is not answering right now. Try again in a minute.'],
      signin: ['Private game', "Sign in with Discord to see your clan's game."],
      pending: ["You're on the list", 'Thanks' + (g.user ? ', ' + g.user.name : '') + '. The host has your request and will let you in. Check back soon.'],
      choose: ['Pick your game', "You're in more than one clan server, so there's a game for each. You can switch any time with the icons at the top of the page."],
      noclan: ['No game for your clan yet', "You're signed in, but none of your Discord servers has a game here yet. If you run a Beat Saber clan, message MSploit about a game for your server."],
      noservers: ["Discord didn't share your servers", "Discord didn't tell the game which servers you're in, so it can't find your clan's game. This is usually Discord being busy. Try again in a minute."]
    }[g.kind];
    var more = '<p class="gate-more">Running a Beat Saber clan? <a href="' + CLAN_DM + '" target="_blank" rel="noopener">Message MSploit</a> about a game for your server.</p>';
    var html = '<section class="gate-card' + (t ? '' : ' bsg-card') + '">' + (t ? '<svg class="gate-crow" viewBox="-36 -42 72 80" aria-hidden="true">' + R.hero(0, 0, 1, t) + '</svg>' : logo);
    // Signed out: what the site is, then Discord sign-in.
    if (g.kind === 'signin' && !t) html += '<h2>' + BSG_WORDMARK + '</h2><p class="gate-tag">Board games for Beat Saber clans</p>' +
      '<p>Roll once a day, clear a map or an AccSaber mission, and race your clan to the finish. Sign in with Discord to see your clan\'s game.</p><div class="row" style="justify-content:center">';
    else html += '<h2>' + esc(msg[0]) + '</h2><p>' + esc(msg[1]) + '</p>' + (t && g.startsAt && g.startsAt > Date.now() ? countdownHtml(g.startsAt, theme0(t)) : '') + '<div class="row" style="justify-content:center">';
    if (g.kind === 'signin') html += '<a class="btn discord" href="' + esc(g.loginUrl()) + '">' + DISCORD_ICON + 'Sign in with Discord</a>';
    if (g.kind === 'noclan') html += '<a class="btn discord" href="' + CLAN_DM + '" target="_blank" rel="noopener">' + DISCORD_ICON + 'Message MSploit</a><a class="btn ghost" href="' + esc(g.loginUrl()) + '">Check again</a>';
    if (g.kind === 'noservers') html += '<a class="btn discord" href="' + esc(g.loginUrl()) + '">' + DISCORD_ICON + 'Try again</a>';
    if (g.kind === 'pending') html += '<button type="button" class="btn ghost" id="gateRetry">Check again</button><button type="button" class="btn link" id="gateOut">Sign out</button>';
    if (g.kind === 'down') html += '<button type="button" class="btn ghost" id="gateRetry">Try again</button>';
    html += '</div>';
    if (g.kind === 'signin' && !t) html += more;
    if (g.kind === 'noservers') html += '<p class="gate-more">Still stuck? <a href="' + CLAN_DM + '" target="_blank" rel="noopener">Message MSploit</a> on Discord.</p>';
    if (g.kind === 'noclan') html += '<p class="gate-more">Just joined your clan\'s server? Check again to sign in once more.</p>';
    if (g.kind === 'choose') html += '<div class="clan-picks">' + g.clans.map(function (c) { return '<button type="button" class="clan-pick" data-clan="' + esc(c.id) + '">' + clanIcon(c, 'clan-big') + '<span>' + esc(c.name) + '</span></button>'; }).join('') + '</div>';
    html += '</section>';
    document.querySelector('main.layout').outerHTML = '<main class="gate">' + html + '</main>';
    var r = $('gateRetry'); if (r) r.onclick = function () { location.reload(); };
    var o = $('gateOut'); if (o) o.onclick = function () { g.logout(); };
    if (g.startsAt) setInterval(tickCountdowns, 1000);
  }

  function signedIn() { try { return !!localStorage.getItem('cg.token'); } catch (e) { return false; } }
  // The landing page ships in index.html so search engines can read it. Move it into the page and point sign-in at the game server.
  function showLanding(g) {
    var lp = $('landing'), si = $('landingSignIn');
    if (si && g.api) si.href = g.loginUrl();
    document.querySelector('main.layout').outerHTML = '<main class="gate lp"></main>';
    document.querySelector('main.gate').appendChild(lp);
    lp.hidden = false;
  }

  // ---- between games: the next board is a secret ---------------------------------------------
  // While the host keeps the next game hidden, players get a Beat Saber Games page: a board of "?"
  // note blocks, a countdown to the reveal and how the game works. The server sends nothing about the game.
  var BSG_LOGO = '<defs><radialGradient id="bsgTile" cx=".3" cy=".25" r=".9"><stop offset="0" stop-color="#12151d"/><stop offset="1" stop-color="#000"/></radialGradient></defs><rect width="64" height="64" rx="12" fill="url(#bsgTile)"/><g transform="rotate(-9 22 34)"><rect x="8" y="20" width="27" height="27" rx="6" fill="#ff2740"/><path d="M13.5 26.5 L30.5 26.5 L22 34.5 Z" fill="#fff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g><g transform="rotate(11 42 31)"><rect x="29" y="17" width="27" height="27" rx="6" fill="#2f7bff" stroke="#08090c" stroke-width="2.6"/><circle cx="36.5" cy="24.5" r="2.4" fill="#fff"/><circle cx="48.5" cy="24.5" r="2.4" fill="#fff"/><circle cx="36.5" cy="36.5" r="2.4" fill="#fff"/><circle cx="48.5" cy="36.5" r="2.4" fill="#fff"/></g>';
  var CLAN_DM = 'https://discord.com/users/909550896571113492';
  var DISCORD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.3 5.3A17 17 0 0 0 15 4l-.5 1a15 15 0 0 0-5 0L9 4a17 17 0 0 0-4.3 1.3C2 9.3 1.3 13.2 1.6 17a17 17 0 0 0 5.2 2.6l1.1-1.8-1.8-.9.4-.3a12 12 0 0 0 11 0l.4.3-1.8.9 1.1 1.8a17 17 0 0 0 5.2-2.6c.4-4.4-.7-8.3-3.1-11.7zM8.5 14.7c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1zm7 0c-1 0-1.9-1-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1z"/></svg>';
  var BSG_WORDMARK = '<span class="bsg-b">Beat</span> <span class="bsg-s">Saber</span> <span class="bsg-g">Games</span>';
  var BT_FLAG = '<svg viewBox="0 0 40 40"><rect x="8" y="5" width="3" height="31" rx="1.5" fill="#cfd6e4"/><path d="M11 7h22v16H11z" fill="#f4f6fb"/><path d="M11 7h5.5v4H11zM22 7h5.5v4H22zM16.5 11H22v4h-5.5zM27.5 11H33v4h-5.5zM11 15h5.5v4H11zM22 15h5.5v4H22zM16.5 19H22v4h-5.5zM27.5 19H33v4h-5.5z" fill="#1b2030"/></svg>';
  function renderBetween(g) {
    var h = g.hidden || {}, until = h.until && h.until > Date.now() ? h.until : null;
    track('gate-between');
    document.body.classList.remove('booting');
    document.body.classList.add('between');
    document.body.removeAttribute('data-theme');
    $('brandCrow').setAttribute('viewBox', '0 0 64 64'); $('brandCrow').innerHTML = BSG_LOGO;
    $('gameTitle').innerHTML = BSG_WORDMARK; document.title = 'Beat Saber Games';
    R.setFavicon(null);
    ['howBtn', 'playlistBtn', 'accBtn', 'chatBtn', 'remBtn', 'hostBtn'].forEach(function (id) { var b = $(id); if (b) b.hidden = true; });
    $('dayNum').textContent = 'Between games';
    $('dayClock').textContent = until ? 'Next game ' + new Date(until).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : 'Coming soon';
    renderClanSwitch(g);
    // The secret board: a grid of red and blue note blocks, each a question mark.
    var blocks = '';
    for (var i = 0; i < 24; i++) blocks += '<span class="bt-note ' + ((i + Math.floor(i / 6)) % 2 ? 'b' : 'r') + '" style="--tilt:' + ((i * 37) % 11 - 5) + 'deg">?</span>';
    var steps = h.acc ? [[HOW_CHECK, 'Do a daily mission', 'One AccSaber daily mission unlocks your roll.'], [R.dieIcon(), 'Roll the d4', 'Move that many spaces.'], ['<svg viewBox="0 0 40 40"><path d="M20 5l4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.3L20 28.6l-9.3 4.9 1.8-10.3L5 15.9l10.4-1.5z" fill="#ffd34d"/></svg>', 'Weekly bonus', 'Your first weekly each week saves a bonus roll.'], [BT_FLAG, 'Race to the finish', 'Cards and shortcuts along the way. First three take the podium.']]
      : [[R.dieIcon(), 'Roll the d4', 'Once a day. Move that many spaces.'], [HOW_MAP, 'Play the map', 'Any difficulty, any modifiers.'], [HOW_CHECK, 'Get cleared', 'BeatLeader is checked for you.'], [BT_FLAG, 'Race to the finish', 'Cards and shortcuts along the way. First three take the podium.']];
    var when = until ? new Date(until).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    var html = '<section class="bt-board panel"><div class="bt-grid" aria-hidden="true">' + blocks + '</div>' +
      '<div class="bt-cap"><h2>The next board is a secret</h2><p>' + (until ? 'Revealed ' + esc(when) + '. Sign-ups open then.' : 'Watch your clan Discord for the reveal.') + '</p></div></section>' +
      '<aside class="bt-side"><section class="panel"><h2>Next game</h2>' +
      (until ? countdownHtml(until, 'Sign-ups open in') : '<p class="bt-soon">Coming soon. The host will set the date.</p>') + '</section>' +
      '<section class="panel"><h2>How it works</h2><ol class="bt-steps">' + steps.map(function (st0) { return '<li><span class="bt-ic" aria-hidden="true">' + st0[0] + '</span><span><b>' + st0[1] + '</b><span>' + st0[2] + '</span></span></li>'; }).join('') + '</ol></section>' +
      ((g.hall || []).length ? '<button type="button" class="btn ghost bt-hall" data-hall>🏆 Hall of fame</button>' : '') + '</aside>';
    document.querySelector('main.layout').outerHTML = '<main class="between-main">' + html + '</main>';
    document.addEventListener('click', function (e) { if (e.target.closest('[data-hall]')) openHall(); });
    $('modalX').onclick = closeModal;
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('modal').hidden) closeModal(); });
    if (until) setInterval(function () { tickCountdowns(); if (Date.now() > until + 3000) location.reload(); }, 1000);
    // The host may reveal it early: check every two minutes.
    setInterval(function () { g.stillHidden().then(function (yes) { if (!yes) location.reload(); }); }, 120000);
  }

  // Footer links to the other tools say which game the click came from (GoatCounter reads utm_campaign).
  function toolLinks(s) {
    var camp = s.kind === 'choose' ? 'picker' : s.clan || (s.mode === 'demo' ? 'demo' : s.kind === 'signin' ? 'signed-out' : s.kind === 'noclan' ? 'no-clan' : s.kind === 'noservers' ? 'no-servers' : 'site');
    Array.prototype.forEach.call(document.querySelectorAll('#footTools a[data-tool]'), function (a) {
      try { var u = new URL(a.href); u.searchParams.set('utm_campaign', camp); a.href = u.toString(); } catch (e) {}
      a.addEventListener('click', function () { track('tool-' + a.dataset.tool + '-' + camp); });
    });
  }

  window.CGStore.detect().then(function (s) {
    store = s;
    toolLinks(s);
    if (store.mode === 'gate') { renderGate(store); throw 'gated'; }
    return store.load();
  }).then(function () {
    bind();
    // Shaking the phone knocks the snow off the title art, on Android only (iPhones need a motion permission prompt).
    var D = window.DeviceMotionEvent;
    if (D && typeof D.requestPermission !== 'function') shakeStart();
    boardFxStart();
    if (store.mode === 'live') track(store.canPlay ? (store.me ? 'visit-player' : 'visit-not-joined') : 'visit-waiting-list');
    // Re-send this device's notification subscription once per visit so every clan has a working copy.
    if (store.mode === 'live' && store.vapidKey && pushSupported() && Notification.permission === 'granted') currentSub().then(refreshZone);
    store.on(function (x) {
      if (animating) return;
      if (x && x.action === 'online') { renderStandings(); placeTokens(); return; }
      renderAll(); if (!maybeSwap()) checkNewClears();
    });
    renderAll();
    accReturn();
    if (/^#host$/.test(location.hash)) { history.replaceState(null, '', location.pathname + location.search); if (store.isHost) openHost(); }
    if (/^#stats$/.test(location.hash)) { history.replaceState(null, '', location.pathname + location.search); if (store.isHost) openStats(); }
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.type !== 'open' && d.type !== 'open-host') return;
      // A notification from the other clan's game opens that game.
      var c = ''; try { c = new URL(d.url || '', location.href).searchParams.get('clan') || ''; } catch (x) {}
      if (c && store.clan && c !== store.clan) { location.href = d.url; return; }
      if ((d.type === 'open-host' || /#host$/.test(d.url || '')) && store.isHost) openHost();
      store.poll && store.poll();
    });
    // Check for news every 20 seconds while someone is using the page. A tab left open and untouched
    // slows down (every 40 seconds after 5 minutes, every 2 minutes after 30) so idle tabs don't eat the
    // server's daily allowance; any tap, key or scroll brings it back to full speed.
    if (store.mode === 'live') {
      var lastPoll = Date.now();
      var used = function () { var idle = Date.now() - lastUse; lastUse = Date.now(); if (idle > 300000 && Date.now() - lastPoll > 20000 && document.visibilityState === 'visible') { lastPoll = Date.now(); store.poll(); } };
      ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(function (ev) { window.addEventListener(ev, used, { passive: true, capture: true }); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') used(); });
      setInterval(function () {
        if (animating || document.visibilityState !== 'visible') return;
        var idle = Date.now() - lastUse, gap = idle < 300000 ? 0 : idle < 1800000 ? 40000 : 120000;
        if (Date.now() - lastPoll < gap - 1000) return;
        lastPoll = Date.now(); store.poll();
      }, 20000);
    }
    setInterval(tickClock, 30000);
    setInterval(tickCountdowns, 1000);
    // AccSaber games play differently, so their How to play has its own seen flag and shows once even to returning players.
    var howKey = 'cg.seenHow' + (st() && E.isAcc(st()) ? '.acc' : ''), seen = false; try { seen = localStorage.getItem(howKey) === '1'; localStorage.setItem(howKey, '1'); } catch (e) {}
    if (!seen) shareSeen(howKey);
    var prevSeen = readSeen(), pend = pendingReveals();
    var rest = function () {
      if (maybeFinale()) return;
      if (pend.length) { animating = true; revealScores(pend).then(function () { animating = false; renderAll(); maybeAway(prevSeen); }); }
      else maybeAway(prevSeen);
    };
    if (!seen) openHow();
    else if (!maybeSwap(rest)) rest();
    setInterval(applyDusk, 30000);
    setInterval(applyNight, 30000);
    scuffleSoon();
    writeSeen();
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') writeSeen(true); });
    window.addEventListener('pagehide', function () { writeSeen(true); });
  }).catch(function (e) {
    if (e === 'gated') return;
    document.body.classList.remove('booting');
    console.error(e);
    $('boardWrap').innerHTML = '<p class="err" style="padding:20px">The game could not load: ' + esc(e.message) + '</p>';
  });
})();
