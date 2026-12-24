/*
 * Chester's Escape - the show: board camera, landing effects, score grades, badges,
 * token flair, rivals and share cards. Pure helpers; app.js decides when to use them.
 */
(function (root) {
  'use strict';
  var E = root.CGEngine, R = root.CGRender, esc = R.esc;
  var NS = 'http://www.w3.org/2000/svg';
  function still() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function cssq(v) { return String(v).replace(/["\\]/g, '\\$&'); }
  function star(R) {
    var o = '';
    for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? R * .45 : R; o += (i ? 'L' : 'M') + (Math.cos(a) * r).toFixed(1) + ' ' + (Math.sin(a) * r).toFixed(1); }
    return o + 'z';
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // ---- camera: zooms the board's viewBox toward a point and eases back ------------------------
  function Camera(svg) { this.svg = svg; this.cur = [0, 0, 1000]; this.tgt = [0, 0, 1000]; this.raf = 0; this.waiters = []; }
  Camera.prototype.focus = function (xy, zoom) {
    if (!xy) return this.settled();
    var w = 1000 / (zoom || 1.7);
    this.tgt = [clamp(xy.x - w / 2, 0, 1000 - w), clamp(xy.y - w / 2, 0, 1000 - w), w];
    return this.run();
  };
  Camera.prototype.home = function () { this.tgt = [0, 0, 1000]; return this.run(); };
  Camera.prototype.zoomed = function () { return this.cur[2] < 999; };
  Camera.prototype.set = function (v) { this.cur = v.slice(); this.svg.setAttribute('viewBox', v[0].toFixed(2) + ' ' + v[1].toFixed(2) + ' ' + v[2].toFixed(2) + ' ' + v[2].toFixed(2)); };
  Camera.prototype.settled = function () { var self = this; return this.raf ? new Promise(function (r) { self.waiters.push(r); }) : Promise.resolve(); };
  Camera.prototype.run = function () {
    var self = this;
    if (still()) { this.set(this.tgt); return Promise.resolve(); }
    if (!this.raf) {
      var last = performance.now();
      var step = function (t) {
        var dt = Math.min(64, t - last); last = t;
        var k = 1 - Math.exp(-dt / 150), done = true, n = [];
        for (var i = 0; i < 3; i++) { var d = self.tgt[i] - self.cur[i]; n.push(Math.abs(d) < .4 ? self.tgt[i] : self.cur[i] + d * k); if (Math.abs(d) >= .4) done = false; }
        self.set(n);
        if (done || !self.svg.isConnected) { self.raf = 0; var w = self.waiters; self.waiters = []; w.forEach(function (f) { f(); }); return; }
        self.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }
    return this.settled();
  };

  // ---- effects drawn on the board (SVG units) -------------------------------------------------
  function layer(svg) {
    var l = svg.querySelector('.fxl');
    if (!l) { l = document.createElementNS(NS, 'g'); l.setAttribute('class', 'fxl'); var tok = svg.querySelector('.tokens'); tok.parentNode.insertBefore(l, tok.nextSibling); }
    return l;
  }
  function add(svg, html, ms) {
    var l = layer(svg); l.insertAdjacentHTML('beforeend', html);
    var el = l.lastElementChild; setTimeout(function () { if (el) el.remove(); }, ms || 1400);
    return el;
  }
  // A speech bubble under a speaker who sits close to the top of the board (xy.low is his bottom edge). The words are
  // measured once drawn, so the bubble fits them in any font and stays inside the part of the board on screen.
  function say(svg, xy, text, big, ms) {
    var fs = big ? 33 : 19, lh = fs * 1.25, px = fs * .8, py = fs * .55, tail = fs * .6, cap = big ? 22 : 28, rows = [''];
    String(text).split(' ').forEach(function (w) { var r = rows[rows.length - 1]; if (r && (r + ' ' + w).length > cap) rows.push(w); else rows[rows.length - 1] = r ? r + ' ' + w : w; });
    var g = add(svg, '<g><g class="fx-say" style="animation-duration:' + (ms || 1500) / 1000 + 's"><path/><text font-size="' + fs + '" text-anchor="middle">' +
      rows.map(function (r, i) { return '<tspan x="0" y="' + (tail + py + fs * .86 + i * lh).toFixed(1) + '">' + esc(r) + '</tspan>'; }).join('') + '</text></g></g>', ms || 1500);
    var v = svg.viewBox.baseVal, half = g.querySelector('text').getBBox().width / 2 + px, h = tail + py * 2 + fs + (rows.length - 1) * lh, rad = fs * .7;
    var x = clamp(xy.x, v.x + half + 10, v.x + v.width - half - 10), tx = clamp(xy.x - x, -half + rad + tail, half - rad - tail), n = function (k) { return k.toFixed(1); };
    g.setAttribute('transform', 'translate(' + n(x) + ',' + n(xy.low + 4) + ')');
    var a = 'a' + n(rad) + ',' + n(rad) + ' 0 0 1 ', b = n(rad), c = n(-rad);
    g.querySelector('path').setAttribute('d', 'M' + n(-half + rad) + ',' + n(tail) + 'H' + n(tx - tail * .8) + 'L' + n(tx) + ',0L' + n(tx + tail * .8) + ',' + n(tail) + 'H' + n(half - rad) + a + b + ',' + b +
      'V' + n(h - rad) + a + c + ',' + b + 'H' + n(-half + rad) + a + c + ',' + c + 'V' + n(tail + rad) + a + b + ',' + c + 'Z');
    g.firstElementChild.style.transformOrigin = n(tx) + 'px 0px';   // it grows out of the tail
  }
  // The finish on a board whose hero has somewhere to go: he pops up at the exit, hops twice for joy, then leaps in at
  // the door (home) and gets small. inside() runs as he goes in.
  function goHome(svg, xy, theme, home, inside) {
    var l = layer(svg);
    l.insertAdjacentHTML('beforeend', '<g class="fx-exit" transform="translate(' + xy.x + ',' + xy.y + ')"><circle class="fx-gate" r="40"/><circle class="fx-gate g2" r="40"/></g>'); var gate = l.lastElementChild;
    l.insertAdjacentHTML('beforeend', '<g class="fx-hero"><g class="fx-hero-in">' + R.mark(theme) + '</g></g>'); var hero = l.lastElementChild, t0 = 0, dur = 2000;
    return new Promise(function (resolve) {
      function frame(t) {
        t0 = t0 || t;
        var k = Math.min(1, (t - t0) / dur), x = xy.x, y = xy.y - 8, s = 1.15, a = 0, o = 1;
        if (k < .15) s = 1.15 * k / .15;
        else if (k < .55) { var h = (k - .15) / .2 % 1; y -= Math.sin(h * Math.PI) * 34; a = Math.sin(h * Math.PI * 2) * 8; }
        else { var e = (k - .55) / .45; x += (home[0] - xy.x) * e; y += (home[1] - y) * e - Math.sin(e * Math.PI) * 95; s = 1.15 - .95 * e * e; a = e * 360; o = e > .85 ? (1 - e) / .15 : 1; }
        hero.setAttribute('transform', 'translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + s.toFixed(3) + ') rotate(' + a.toFixed(1) + ')'); hero.setAttribute('opacity', o.toFixed(2));
        if (k < 1) { requestAnimationFrame(frame); return; }
        hero.remove(); gate.remove(); if (inside) inside(); resolve();
      }
      requestAnimationFrame(frame);
    });
  }
  // How dark the sky is at a time of day on the player's own clock: 0 by day, 1 at night. The sun comes up from
  // 6 to 7 AM and goes down from 6 to 7 PM.
  function nightAt(d) {
    var h = d.getHours() + d.getMinutes() / 60;
    return h >= 7 && h < 18 ? 0 : h >= 19 || h < 6 ? 1 : h < 7 ? 7 - h : h - 18;
  }
  // The real moon: 0 new, .5 full, back to 1. Counted from the new moon of Jan 6 2000.
  function moonPhase(d) { var p = (d.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 / 29.530588853 % 1; return p < 0 ? p + 1 : p; }
  var LAND = .56;
  var NIGHT = .72;   // the dark at full night, and at the height of a fireworks show by day
  var fx = {
    // Day or night over a board whose art has open sky (render.js ART_FX sky). Does nothing on other boards.
    // The land darkens with it, and the moon (in tonight's phase), fireflies and floating lanterns come out.
    night: function (svg, v, phase) {
      var r = svg && svg.querySelector('.sky-night'); if (!r) return;
      r._night = v; r.setAttribute('opacity', (NIGHT * v).toFixed(3));
      var land = svg.querySelector('.land-night'), dark = svg.querySelector('.after-dark'), moon = svg.querySelector('.moon');
      if (land) land.setAttribute('opacity', (LAND * v).toFixed(3));
      if (dark) { dark.setAttribute('opacity', v.toFixed(3)); dark.style.display = v ? '' : 'none'; }
      if (!moon) return;
      moon.setAttribute('opacity', v.toFixed(3));
      if (phase == null) return;
      // Lit from the right while it fills, from the left while it empties.
      var R = +moon.getAttribute('data-r'), wax = phase <= .5, k = Math.cos(phase * 2 * Math.PI), lit = (1 - k) / 2;
      var p = moon.querySelector('clipPath path');
      p.setAttribute('d', 'M0,' + -R + 'A' + R + ',' + R + ' 0 0 ' + (wax ? 1 : 0) + ' 0,' + R + 'A' + (Math.abs(k) * R).toFixed(2) + ',' + R + ' 0 0 ' + ((k > 0) === wax ? 0 : 1) + ' 0,' + -R + 'Z');
      moon.querySelector('.moon-glow').setAttribute('opacity', (.15 + .85 * lit).toFixed(2));
    },
    // The dragon leaves its spot over the top, crosses the sky behind the spaces and comes back.
    dragon: function (svg) {
      var g = svg && svg.querySelector('.art-flies'); if (!g || still() || !g.animate || g._fly) return false;
      var b = g.getBBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2, T = 13000;
      g.style.transformOrigin = cx + 'px ' + cy + 'px';
      var at = function (t, x, y, a, e) { return { offset: t / T, transform: 'translate(' + (x - cx).toFixed(1) + 'px,' + (y - cy).toFixed(1) + 'px) rotate(' + a + 'deg)', easing: e || 'linear' }; };
      var ks = [at(0, cx, cy, 0, 'ease-in'), at(1500, cx - 60, -70, 14), at(1500, 1090, 470, 0)], N = 10;
      for (var i = 1; i < N; i++) { var k = i / N; ks.push(at(1500 + 9300 * k, 1090 - 1180 * k, 470 + Math.sin(k * Math.PI) * 195 + Math.sin(k * Math.PI * 5) * 16, (Math.cos(k * Math.PI) * -9).toFixed(1))); }
      ks.push(at(10800, -90, 470, 9), at(10800, cx + 70, -70, -12, 'ease-out'), at(T, cx, cy, 0));
      g._fly = g.animate(ks, { duration: T }); g._fly.onfinish = g._fly.oncancel = function () { g._fly = null; };
      return true;
    },
    // Boats: a token rides its shortcut's dotted path from a to b, in a little boat, or spinning when the current takes it.
    // Null when the board has no such path or motion is off, so the caller moves it the usual way.
    // o: tok (the token), id (the space), boat, ms, step(xy) while it goes, skip() to jump ahead, land() to put the real token down.
    ride: function (svg, a, b, o) {
      var path = svg.querySelector('.links path[data-warp="' + cssq(o.id) + '"]'), tok = o.tok;
      if (still() || !path || !tok) return null;
      var len = path.getTotalLength(), p0 = path.getPointAtLength(0), p1 = path.getPointAtLength(len), d0 = Math.hypot(p0.x - a.x, p0.y - a.y), d1 = Math.hypot(b.x - p1.x, b.y - p1.y), all = d0 + len + d1;
      function at(d) {
        if (d < d0) return { x: a.x + (p0.x - a.x) * d / d0, y: a.y + (p0.y - a.y) * d / d0 };
        if (d <= d0 + len) return path.getPointAtLength(d - d0);
        var k = (d - d0 - len) / (d1 || 1); return { x: p1.x + (b.x - p1.x) * k, y: p1.y + (b.y - p1.y) * k };
      }
      var l = layer(svg); l.insertAdjacentHTML('beforeend', '<g class="fx-ride">' + (o.boat ? '<path d="M-42,-2Q-34,8 0,8T42,-2L36,12H-36Z" fill="#6d1119"/>' : '') + '<g class="fx-rider"></g>' +
        (o.boat ? '<path d="M-44,-6Q-32,14 0,14T44,-6Q42,30 20,33H-20Q-42,30 -44,-6Z" fill="#c4232f" stroke="#f2c046" stroke-width="3" stroke-linejoin="round"/><path d="M-36,17Q0,29 36,17" fill="none" stroke="#f2c046" stroke-width="2.4" stroke-linecap="round"/><circle cx="-45" cy="-8" r="4.5" fill="#f2c046"/><circle cx="45" cy="-8" r="4.5" fill="#f2c046"/>' : '') + '</g>');
      var g = l.lastElementChild, rider = g.querySelector('.fx-rider'), c = tok.querySelector('.tok-in').cloneNode(true);
      Array.prototype.forEach.call(c.querySelectorAll('.tag, title'), function (n) { n.remove(); });
      c.removeAttribute('class'); rider.appendChild(c); tok.style.visibility = 'hidden';
      var t0 = 0, ms = o.ms || clamp(700 + all * 3, 1200, 2000), wake = 0, seen = 0;
      return new Promise(function (resolve) {
        function frame(t) {
          t0 = t0 || t;
          var k = o.skip && o.skip() || !svg.isConnected ? 1 : Math.min(1, (t - t0) / ms), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2, q = at(all * e);
          g.setAttribute('transform', 'translate(' + q.x.toFixed(1) + ',' + q.y.toFixed(1) + ')' + (o.boat ? ' rotate(' + (Math.sin(t / 170) * 5).toFixed(1) + ')' : ''));
          if (o.boat) rider.setAttribute('transform', 'translate(0,-8) scale(.92)'); else rider.setAttribute('transform', 'rotate(' + (e * -720).toFixed(0) + ')');
          if (t - wake > 170 && k < 1) { wake = t; add(svg, '<ellipse class="fx-wake" cx="' + q.x.toFixed(0) + '" cy="' + (q.y + (o.boat ? 30 : 16)).toFixed(0) + '" rx="26" ry="8"/>', 900); }
          if (o.step && t - seen > 200) { seen = t; o.step(q); }
          if (k < 1) { requestAnimationFrame(frame); return; }
          tok.style.transition = 'none'; o.land(); void tok.getBoundingClientRect(); tok.style.transition = ''; tok.style.visibility = ''; g.remove(); resolve();
        }
        requestAnimationFrame(frame);
      });
    },
    // The palace windows flare when somebody makes it in.
    palace: function (svg, at) {
      if (still()) return;
      add(svg, '<g transform="translate(' + at[0] + ',' + at[1] + ')"><circle class="fx-palace" r="105" fill="url(#bfxGlow)"/><circle class="fx-palace p2" r="52" fill="url(#bfxGlow2)"/></g>', 3400);
    },
    pop: function (svg, xy, text, cls, ms) {
      // Long lines wrap onto two or three rows and stay inside the board. On a phone-sized board the hero's lines are
      // drawn bigger, and a new line replaces the last one, so quick taps stay readable.
      var egg = cls === 'egg', big = egg && svg.getBoundingClientRect().width < 520;
      if (egg) Array.prototype.forEach.call(svg.querySelectorAll('.fx-pop.egg, .fx-say'), function (e) { (e.parentNode || e).remove(); });
      if (egg && xy.low) return say(svg, xy, text, big, ms);
      var words = String(text).split(' '), rows = [''], cap = big ? 20 : 26;
      words.forEach(function (w) { var r = rows[rows.length - 1]; if (r && (r + ' ' + w).length > cap) rows.push(w); else rows[rows.length - 1] = r ? r + ' ' + w : w; });
      var wide = Math.max.apply(null, rows.map(function (r) { return r.length; })) * (big ? 18.5 : 11.5), x = clamp(xy.x, wide / 2 + 8, 1000 - wide / 2 - 8), lh = big ? 42 : 26, y = xy.y - 34;
      var body = rows.length === 1 ? esc(text) : rows.map(function (r, i) { return '<tspan x="0" dy="' + (i ? lh : -(rows.length - 1) * lh) + '">' + esc(r) + '</tspan>'; }).join('');
      add(svg, '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><text class="fx-pop ' + (cls || '') + (big ? ' big' : '') + '" text-anchor="middle"' + (ms ? ' style="animation-duration:' + (ms / 1000) + 's"' : '') + '>' + body + '</text></g>', ms || 1500);
    },
    ghost: function (svg, xy, color) { add(svg, '<circle class="fx-ghost" cx="' + xy.x + '" cy="' + xy.y + '" r="22" fill="' + color + '"/>', 700); },
    flash: function (svg, xy, color) {
      add(svg, '<g transform="translate(' + xy.x + ',' + xy.y + ')"><circle class="fx-flash" r="30" stroke="' + color + '"/><circle class="fx-flash f2" r="30" stroke="' + color + '"/></g>', 1000);
    },
    splash: function (svg, xy, color) {
      var o = '<g transform="translate(' + xy.x + ',' + xy.y + ')"><circle class="fx-flash" r="26" stroke="' + color + '"/>';
      for (var i = 0; i < 12; i++) {
        var a = (i / 12) * Math.PI * 2, d = 34 + (i % 3) * 12;
        o += '<circle class="fx-drop" r="' + (3 + i % 3) + '" fill="' + color + '" style="--dx:' + (Math.cos(a) * d).toFixed(1) + 'px;--dy:' + (Math.sin(a) * d - 22).toFixed(1) + 'px;animation-delay:' + (i % 4) * 30 + 'ms"/>';
      }
      add(svg, o + '</g>', 1100);
    },
    swirl: function (svg, xy, color) {
      add(svg, '<g transform="translate(' + xy.x + ',' + xy.y + ')"><circle class="fx-swirl" r="34" stroke="' + color + '"/><circle class="fx-swirl s2" r="22" stroke="' + color + '"/></g>', 1100);
    },
    puff: function (svg, xy) {
      var o = '<g transform="translate(' + xy.x + ',' + xy.y + ')">';
      for (var i = 0; i < 7; i++) { var a = (i / 7) * Math.PI * 2; o += '<circle class="fx-puff" r="' + (10 + i % 3 * 4) + '" style="--dx:' + (Math.cos(a) * 30).toFixed(1) + 'px;--dy:' + (Math.sin(a) * 24 - 10).toFixed(1) + 'px"/>'; }
      add(svg, o + '</g>', 1000);
    },
    zzz: function (svg, xy) {
      add(svg, '<g transform="translate(' + (xy.x + 18) + ',' + (xy.y - 24) + ')"><text class="fx-z">z</text><text class="fx-z z2" x="12" y="-10">z</text><text class="fx-z z3" x="24" y="-22">Z</text></g>', 1900);
    },
    shield: function (svg, xy) { add(svg, '<g transform="translate(' + xy.x + ',' + xy.y + ')"><circle class="fx-shield" r="34"/></g>', 1100); },
    burst: function (svg, xy, color) {
      var o = '<g transform="translate(' + xy.x + ',' + xy.y + ')">';
      for (var i = 0; i < 10; i++) { var a = (i / 10) * Math.PI * 2; o += '<path class="fx-ray" d="M0,-6 L3,0 L0,6 L-3,0Z" fill="' + color + '" style="--dx:' + (Math.cos(a) * 46).toFixed(1) + 'px;--dy:' + (Math.sin(a) * 46).toFixed(1) + 'px;--r:' + Math.round(a * 57.3 + 90) + 'deg"/>'; }
      add(svg, o + '</g>', 900);
    },
    // Fireworks over a board whose art has open sky (render.js ART_FX sky): each rocket climbs from behind the hills and
    // bursts. Night falls for the show. The layer sits behind the title, the branches and the spaces. Sparks are one path per burst, so a full show
    // stays light. Reduced motion shows still bursts that fade. onUp and onPop are for the sounds.
    fireworks: function (svg, n, o) {
      var g = svg.querySelector('.sky-fx'); if (!g || g._show) return false;
      o = o || {};
      var spots = JSON.parse(g.getAttribute('data-spots') || '[]'), from = +g.getAttribute('data-from') || 800, calm = still();
      var COL = [['#ffd84d', '#fff3b0'], ['#ff4d5e', '#ffd0b0'], ['#ff8fc4', '#ffe3f0'], ['#6fe39a', '#e6ffd8'], ['#8fd0ff', '#ffffff'], ['#ffa53c', '#fff0c0']];
      var shots = [], t0 = performance.now(), bag = [], nr = svg.querySelector('.sky-night'), dark = nr && nr._night || 0, land = svg.querySelector('.land-night');   // at night the show only needs a little more dark
      for (var i = 0; i < n; i++) {
        if (!bag.length) { bag = spots.slice(); for (var b = bag.length - 1; b > 0; b--) { var q = Math.floor(Math.random() * (b + 1)), w = bag[b]; bag[b] = bag[q]; bag[q] = w; } }
        var s = bag.pop(), big = 84 + Math.random() * 44, kind = i % 3, m = kind === 2 ? 50 : 38, sp = [];
        for (var k = 0; k < m; k++) {
          var a = k / m * Math.PI * 2 + Math.random() * .1;   // a ball, a ring with a heart of sparks, or a five-petal blossom
          var v = kind === 0 ? .35 + .65 * Math.sqrt(Math.random()) : kind === 1 ? (k % 3 ? 1 : .45) : .55 + .45 * Math.abs(Math.cos(a * 2.5));
          sp.push([Math.cos(a) * v * big, Math.sin(a) * v * big]);
        }
        shots.push({ at: calm ? i * 500 : i * (o.gap || 480) + Math.random() * 160, up: calm ? 0 : 620 + (from - s[1]) * .55, x: s[0], y: s[1], x0: s[0] + (Math.random() - .5) * 70, c: COL[(i + Math.floor(Math.random() * 2)) % COL.length], sp: sp });
      }
      var LIFE = 1900, last = Math.max.apply(null, shots.map(function (s) { return s.at + s.up; })) + LIFE; g._show = true;
      var dusk = document.createElementNS(NS, 'rect'); dusk.setAttribute('width', 1000); dusk.setAttribute('height', 1000); dusk.setAttribute('fill', '#040824'); dusk.setAttribute('opacity', 0); g.appendChild(dusk);
      function path(col, sw) { var p = document.createElementNS(NS, 'path'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', col); p.setAttribute('stroke-width', sw); p.setAttribute('stroke-linecap', 'round'); g.appendChild(p); return p; }
      function sparks(s, k, tail) {   // k 0 to 1: fast out, then slowing and falling
        var f = function (z) { return 1 - Math.pow(1 - z, 3); }, a = f(k), b = f(Math.max(0, k - tail)), fall = 46 * k * k, fb = 46 * Math.pow(Math.max(0, k - tail), 2), d = '', h = '';
        for (var i = 0; i < s.sp.length; i++) { var q = s.sp[i]; d += 'M' + (s.x + q[0] * b).toFixed(1) + ' ' + (s.y + q[1] * b + fb).toFixed(1) + 'L' + (s.x + q[0] * a).toFixed(1) + ' ' + (s.y + q[1] * a + fall).toFixed(1); h += 'M' + (s.x + q[0] * a).toFixed(1) + ' ' + (s.y + q[1] * a + fall).toFixed(1) + 'h.1'; }
        return [d, h];
      }
      function ground(v) { if (land && nr) land.setAttribute('opacity', (LAND * Math.max(nr._night || 0, v)).toFixed(3)); }   // by day the hills go dark for the show too
      function end() { g.textContent = ''; g._show = false; ground(0); }
      function frame(now) {
        if (!g.isConnected) return;
        var t = now - t0, live = false;
        dusk.setAttribute('opacity', ((NIGHT - .5 * dark) * clamp(Math.min(t / 700, (last - t) / 900), 0, 1)).toFixed(2));
        ground(clamp(Math.min(t / 700, (last - t) / 900), 0, 1));
        shots.forEach(function (s) {
          var u = t - s.at; if (s.done) return; live = true; if (u < 0) return;
          if (u >= s.up + LIFE && !s.a) { if (s.r) s.r.remove(); s.done = true; return; }   // went off while the tab was hidden: skip it quietly
          if (u < s.up) {
            if (!s.r) { s.r = path('#ffe9a8', 3.4); if (o.onUp) o.onUp(); }
            var k = 1 - Math.pow(1 - u / s.up, 2), kb = 1 - Math.pow(1 - Math.max(0, u - 110) / s.up, 2), X = function (z) { return (s.x0 + (s.x - s.x0) * z).toFixed(1); }, Y = function (z) { return (from + (s.y - from) * z).toFixed(1); };
            s.r.setAttribute('d', 'M' + X(kb) + ' ' + Y(kb) + 'L' + X(k) + ' ' + Y(k)); return;
          }
          if (!s.a) {
            if (s.r) s.r.remove();
            s.f = document.createElementNS(NS, 'circle'); s.f.setAttribute('cx', s.x); s.f.setAttribute('cy', s.y); s.f.setAttribute('r', 150); s.f.setAttribute('fill', 'url(#bfxStar)'); g.appendChild(s.f);
            s.g = path(s.c[0], 9); s.a = path(s.c[0], 3); s.h = path(s.c[1], 4.6); if (o.onPop) o.onPop();
          }
          var z = Math.min(1, (u - s.up) / LIFE), kk = calm ? .55 : z, op = calm ? Math.sin(z * Math.PI) : z < .45 ? 1 : 1 - (z - .45) / .55, d = sparks(s, kk, .15);
          s.a.setAttribute('d', d[0]); s.g.setAttribute('d', d[0]); s.h.setAttribute('d', d[1]); s.a.setAttribute('opacity', op.toFixed(2)); s.h.setAttribute('opacity', op.toFixed(2)); s.g.setAttribute('opacity', (op * .35 * (calm ? 1 : Math.min(1, z / .2))).toFixed(2));
          s.f.setAttribute('opacity', (calm ? 0 : Math.max(0, .55 * (1 - z * 3.5))).toFixed(2));
          if (z >= 1) { s.a.remove(); s.g.remove(); s.h.remove(); s.f.remove(); s.done = true; }
        });
        if (live || t < last) requestAnimationFrame(frame); else end();
      }
      requestAnimationFrame(frame);
      return true;
    },
    // Two tokens sharing a space scuffle: wind up, knock heads, spring back. A is the attacker; on a
    // 'knock' B gets sent flying for a moment and sees stars. o.crown names a token whose crown pops off.
    scuffle: function (svg, A, B, o) {
      o = o || {};
      var ga = svg.querySelector('.tok[data-pid="' + cssq(A.pid) + '"]'), gb = svg.querySelector('.tok[data-pid="' + cssq(B.pid) + '"]');
      if (still() || !ga || !gb) return wait(0);
      var dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / d, uy = dy / d, k = o.small ? .75 : 1;
      var knock = o.kind === 'knock', dur = knock ? 1250 : 900, toks = [ga, gb];
      function go(g, sx, sy, cls) {
        g.classList.remove('scuf', 'scuf-hit', 'crown-pop');
        g.style.setProperty('--ux', (sx * k).toFixed(3)); g.style.setProperty('--uy', (sy * k).toFixed(3));
        g.style.setProperty('--s', Math.abs(sx) < .3 ? 0 : sx > 0 ? 1 : -1);
        void g.getBoundingClientRect(); g.classList.add(cls);
      }
      go(ga, ux, uy, 'scuf'); go(gb, -ux, -uy, knock ? 'scuf-hit' : 'scuf');
      if (o.crown === A.pid) ga.classList.add('crown-pop');
      if (o.crown === B.pid) gb.classList.add('crown-pop');
      setTimeout(function () {
        var mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, h = '<g transform="translate(' + mx.toFixed(1) + ',' + my.toFixed(1) + ')">';
        for (var i = 0; i < 4; i++) { var a = (i / 4) * Math.PI * 2 + .4; h += '<circle class="fx-dust" r="' + (4 + i % 2 * 2) + '" cy="6" style="--dx:' + (Math.cos(a) * 16).toFixed(1) + 'px;--dy:' + (Math.sin(a) * 8 + 4).toFixed(1) + 'px"/>'; }
        for (var j = 0; j < 6; j++) h += '<g transform="rotate(' + (j * 60 + 30) + ')"><path class="fx-clash" d="M0 -8V-19"/></g>';
        h += '<path class="fx-star" d="' + star(7) + '" style="--dx:' + (-12 - Math.random() * 6).toFixed(1) + 'px;--dy:-26px"/><path class="fx-star" d="' + star(6) + '" style="--dx:' + (11 + Math.random() * 6).toFixed(1) + 'px;--dy:-30px;animation-delay:60ms"/>';
        add(svg, h + '</g>', 900);
      }, 340);
      if (knock) setTimeout(function () {
        var h = '<g transform="translate(' + B.x.toFixed(1) + ',' + (B.y - (B.r || 15) - 9).toFixed(1) + ')"><g class="fx-orbit-w">';
        for (var i = 0; i < 3; i++) h += '<path class="fx-orbit" d="' + star(4.8) + '" style="animation-delay:' + (-i * .3).toFixed(1) + 's"/>';
        add(svg, h + '</g></g>', 1500);
      }, 520);
      setTimeout(function () { toks.forEach(function (g) { g.classList.remove('scuf', 'scuf-hit', 'crown-pop'); }); }, (o.crown ? Math.max(dur, 1150) : dur) + 40);
      return wait(dur + 60);
    },
    // A song card that flips up out of the space: cover, then the song name.
    coverPop: function (svg, xy, m, label) {
      var w = 168, h = 214, x = clamp(xy.x - w / 2, 8, 1000 - w - 8), y = clamp(xy.y - h - 40, 8, 1000 - h - 8);
      if (y + h > xy.y - 30 && xy.y - h - 40 < 8) y = clamp(xy.y + 44, 8, 1000 - h - 8);
      var name = m && m.name ? m.name : '';
      var o = '<g class="fx-cover" transform="translate(' + x + ',' + y + ')" style="--ox:' + (xy.x - x - w / 2).toFixed(0) + 'px;--oy:' + (xy.y - y - h / 2).toFixed(0) + 'px"><g class="fx-cover-in">' +
        '<rect width="' + w + '" height="' + h + '" rx="14" fill="#101010" stroke="#fff" stroke-width="3"/>' +
        '<text x="' + w / 2 + '" y="22" text-anchor="middle" class="fx-cover-k">' + esc(label || 'Play this map') + '</text>' +
        (m && m.cover ? '<image href="' + esc(m.cover) + '" x="14" y="32" width="' + (w - 28) + '" height="' + (w - 28) + '" preserveAspectRatio="xMidYMid slice"/>' : '<rect x="14" y="32" width="' + (w - 28) + '" height="' + (w - 28) + '" rx="8" fill="#222"/>') +
        '<text x="' + w / 2 + '" y="' + (h - 16) + '" text-anchor="middle" class="fx-cover-n">' + esc(name.length > 19 ? name.slice(0, 18) + '…' : name) + '</text></g></g>';
      add(svg, o, 1900);
      return wait(still() ? 300 : 1500);
    },
    // Pre-launch: light the spaces up along both routes, one after another.
    lightUp: function (svg, ids, total) {
      ids.forEach(function (id, i) {
        setTimeout(function () { var g = svg.querySelector('.sp[data-id="' + id + '"]'); if (g) g.classList.add('lit'); }, total * i / Math.max(1, ids.length));
      });
    },
    unlight: function (svg) { Array.prototype.forEach.call(svg.querySelectorAll('.sp.lit'), function (g) { g.classList.remove('lit'); }); },
    // The escape: the hero leaves the board (Chester flies off, Taco hops away) with a sparkle trail.
    escape: function (svg, xy, theme, home, inside) {
      if (still()) return wait(200);
      if (home) return goHome(svg, xy, theme, home, inside);
      var flier = theme.hero !== 'taco';
      var l = layer(svg);
      l.insertAdjacentHTML('beforeend', '<g class="fx-exit" transform="translate(' + xy.x + ',' + xy.y + ')"><circle class="fx-gate" r="40"/><circle class="fx-gate g2" r="40"/></g>');
      var gate = l.lastElementChild;
      l.insertAdjacentHTML('beforeend', '<g class="fx-hero"><g class="fx-hero-in">' + R.hero(0, 0, 1.25, theme) + '</g></g>');
      var hero = l.lastElementChild;
      var start = performance.now(), dur = 2300;
      var tx = xy.x > 500 ? -120 : 1120, ty = flier ? -140 : xy.y;
      if (!flier) { tx = xy.x > 500 ? xy.x + 420 : xy.x - 420; }
      var lastSpark = 0;
      return new Promise(function (resolve) {
        function frame(t) {
          var k = Math.min(1, (t - start) / dur), e = k < .2 ? 0 : (k - .2) / .8;
          var x, y, s;
          if (flier) {
            var ee = e * e * (3 - 2 * e);
            x = xy.x + (tx - xy.x) * ee; y = xy.y + (ty - xy.y) * ee - Math.sin(ee * Math.PI) * 120;
            s = k < .2 ? k / .2 : 1 + e * .3;
          } else {
            var hops = 4, ph = (e * hops) % 1;
            x = xy.x + (tx - xy.x) * e; y = xy.y - Math.abs(Math.sin(ph * Math.PI)) * 90 * (1 - e * .4);
            s = k < .2 ? k / .2 : 1;
          }
          hero.setAttribute('transform', 'translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + s.toFixed(3) + ')' + (flier ? ' rotate(' + (Math.sin(t / 90) * 8).toFixed(1) + ')' : ''));
          if (t - lastSpark > 55 && k > .2) { lastSpark = t; add(svg, '<circle class="fx-spark" cx="' + x.toFixed(0) + '" cy="' + (y + 20).toFixed(0) + '" r="' + (3 + Math.random() * 4).toFixed(1) + '"/>', 900); }
          if (k < 1) requestAnimationFrame(frame); else { hero.remove(); gate.remove(); resolve(); }
        }
        requestAnimationFrame(frame);
      });
    }
  };

  // ---- grades (Beat Saber's own rank letters) --------------------------------------------------
  function grade(acc) {
    if (acc == null || isNaN(acc)) return null;
    var p = acc * 100;
    var g = p >= 90 ? 'SS' : p >= 80 ? 'S' : p >= 65 ? 'A' : p >= 50 ? 'B' : p >= 35 ? 'C' : p >= 20 ? 'D' : 'E';
    return { g: g, cls: 'g-' + g };
  }

  // ---- badges: earned from the game thread, no rule changes ----------------------------------
  var BADGES = [
    { id: 'first', icon: '🥇', name: 'First Out', desc: 'First player to reach the finish' },
    { id: 'risk', icon: '🎲', name: 'Risk Taker', desc: 'Reached the finish on the riskier route' },
    { id: 'golden', icon: '✨', name: 'Golden Run', desc: 'Cleared a map at 95% or better' },
    { id: 'streak', icon: '🔥', name: 'On Fire', desc: 'Cleared a map 3 days in a row' },
    { id: 'comeback', icon: '📈', name: 'Comeback', desc: 'Climbed from last place into the top half' },
    { id: 'phoenix', icon: '🔁', name: 'Back From the Start', desc: 'Sent back to the start and still reached the finish' },
    { id: 'shield', icon: '🛡️', name: 'Untouchable', desc: 'A setback bounced off your protection' },
    { id: 'fours', icon: '🎯', name: 'Hot Hand', desc: 'Rolled a 4 three times in a row' },
    { id: 'current', icon: '🌊', name: 'Rode the Current', desc: 'Got carried ahead by the board' },
    { id: 'crowd', icon: '📣', name: 'Crowd Favorite', desc: 'Got 10 reactions on your moments' }
  ];
  var BADGE_BY = {}; BADGES.forEach(function (b) { BADGE_BY[b.id] = b; });
  // The badges this game can actually give. AccSaber games have no maps, so Golden Run can't happen
  // and On Fire counts daily missions. A badge the board or deck has no way to give is left out:
  // Untouchable needs a protection card, Rode the Current a warp that moves you ahead, Back From the
  // Start a back-to-start space, Risk Taker a riskier route. The words follow the theme's goal.
  var listCache = { key: '', val: null };
  function badgeList(s) {
    var b = s.board || {}, sp = b.spaces || {}, routes = b.routes || {}, acc = E.isAcc(s);
    var key = s.id + '|' + s.seq + '|' + s.themeId + '|' + acc;
    if (listCache.key === key) return listCache.val;
    var t = (root.CGContent && root.CGContent.themes[s.themeId]) || {}, goal = t.goal || 'exit', no = {};
    if (acc) no.golden = 1;
    if (!(s.cards || []).some(function (c) { return (c.effects || []).some(function (fx) { return fx.type === 'shield'; }); })) no.shield = 1;
    if (!Object.keys(routes).some(function (r) { var ids = routes[r] || []; return ids.some(function (id, i) { var x = sp[id]; return x && x.type === 'warp' && ids.indexOf(x.to) > i; }); })) no.current = 1;
    if (!Object.keys(sp).some(function (id) { return sp[id].type === 'start'; })) no.phoenix = 1;
    if (!routes.riskier) no.risk = 1;
    var desc = {
      first: 'First player to reach the ' + goal,
      risk: 'Reached the ' + goal + ' on the riskier route',
      phoenix: 'Sent back to the start and still reached the ' + goal
    };
    if (acc) desc.streak = 'Finished a daily mission 3 days in a row';
    var val = BADGES.filter(function (x) { return !no[x.id]; }).map(function (x) { return desc[x.id] ? Object.assign({}, x, { desc: desc[x.id] }) : x; });
    listCache = { key: key, val: val };
    return val;
  }
  var badgeCache = { key: '', val: null };
  function badgesFor(s) {
    var key = s.id + '|' + s.seq + '|' + s.events.length;
    if (badgeCache.key === key) return badgeCache.val;
    var out = {}, b = s.board;
    s.order.forEach(function (pid) { out[pid] = {}; });
    var give = function (pid, id) { if (out[pid]) out[pid][id] = 1; };
    var clearDays = {}, runs = {}, sent = {}, wasLastT = {}, gotT = {};
    // what older moments (trimmed from the log in a big game) already earned
    s.order.forEach(function (pid) {
      var t = E.tallyOf && E.tallyOf(s, pid); if (!t) return;
      ['golden', 'fours', 'shield', 'current'].forEach(function (k) { if (t.flags[k]) give(pid, k); });
      if (t.flags.sent) sent[pid] = 1;
      if (t.flags.wasLast) wasLastT[pid] = 1;
      runs[pid] = t.run4 || 0; gotT[pid] = t.rx || 0;
      Object.keys(t.days || {}).forEach(function (d) { (clearDays[pid] = clearDays[pid] || {})[d] = 1; });
    });
    s.events.forEach(function (e) {
      var p = s.players[e.pid]; if (!p) return;
      if (e.t === 'cleared') {
        (clearDays[e.pid] = clearDays[e.pid] || {})[e.day] = 1;
        if (e.proof && e.proof.acc >= 0.95) give(e.pid, 'golden');
      }
      if (e.t === 'mission') (clearDays[e.pid] = clearDays[e.pid] || {})[e.day] = 1;
      if (e.t === 'roll') { runs[e.pid] = e.n === 4 ? (runs[e.pid] || 0) + 1 : 0; if (runs[e.pid] >= 3) give(e.pid, 'fours'); }
      if (e.t === 'shield-used') give(e.pid, 'shield');
      if (e.t === 'start') sent[e.pid] = 1;
      if (e.t === 'warp' && p.route && b.routes[p.route]) { var r = b.routes[p.route]; if (r.indexOf(e.to) > r.indexOf(e.space)) give(e.pid, 'current'); }
    });
    // On Fire: a cleared map (or an AccSaber daily mission) on three game days in a row.
    Object.keys(clearDays).forEach(function (pid) {
      var d = clearDays[pid];
      if (Object.keys(d).some(function (k) { k = Number(k); return d[k + 1] && d[k + 2]; })) give(pid, 'streak');
    });
    s.order.forEach(function (pid) {
      var p = s.players[pid];
      if (p.finished) { if (p.finished.place === 1) give(pid, 'first'); if (p.route === 'riskier') give(pid, 'risk'); if (sent[pid]) give(pid, 'phoenix'); }
    });
    // Reactions on your moments.
    var got = Object.assign({}, gotT);
    Object.keys(s.reactions || {}).forEach(function (id) {
      var ev = null; for (var i = s.events.length - 1; i >= 0; i--) if (s.events[i].id === Number(id)) { ev = s.events[i]; break; }
      if (!ev || !ev.pid) return;
      var r = s.reactions[id]; Object.keys(r).forEach(function (em) { got[ev.pid] = (got[ev.pid] || 0) + r[em].filter(function (q) { return q !== ev.pid; }).length; });
    });
    Object.keys(got).forEach(function (pid) { if (got[pid] >= 10) give(pid, 'crowd'); });
    // Comeback: dead last at the start of some day (with 4+ racing), top half now. Both ends go by
    // share of your own route done, so picking the longer route never counts as being last.
    var racers = s.order.filter(function (pid) { return s.players[pid].route; });
    if (racers.length >= 4) {
      var wasLast = Object.assign({}, wasLastT);
      s.events.forEach(function (e) { if (e.t !== 'day') return; var lp = E.lastAtDayStart(s, e.id); if (lp) wasLast[lp] = 1; });
      var places = E.sharePlaces(s), half = Math.ceil(racers.length / 2);
      racers.forEach(function (pid) { if (wasLast[pid] && (s.players[pid].finished || places[pid] <= half)) give(pid, 'comeback'); });
    }
    var val = {};
    var all = badgeList(s);
    Object.keys(out).forEach(function (pid) { val[pid] = all.filter(function (x) { return out[pid][x.id]; }); });
    badgeCache = { key: key, val: val };
    return val;
  }

  // ---- token flair: a crown for the leader ----
  function flair(s) {
    var o = { crown: null };
    if (s.status !== 'running') return o;
    var rank = E.ranking(s).filter(function (r) { return !r.escaped; });
    if (rank.length >= 2 && rank[0].left < rank[1].left && s.players[rank[0].pid].pos >= 0) o.crown = rank[0].pid;
    return o;
  }

  // ---- rivals: who is just ahead and just behind you on the same track ---------------------------
  // Spaces left only compare on one route (or once both are on the stretch the routes share at the end):
  // the routes differ in length, so another route's count says nothing. See E.sameTrack.
  function rivals(s, pid) {
    var me = s.players[pid]; if (!me || !me.route || me.finished || s.status !== 'running') return null;
    var mine = E.remaining(s, me), ahead = null, behind = null, tied = [];
    s.order.forEach(function (q) {
      var p = s.players[q]; if (q === pid || p.finished || !E.sameTrack(s, me, p)) return;
      var l = E.remaining(s, p);
      if (l < mine && (!ahead || l > ahead.left)) ahead = { pid: q, left: l, n: mine - l };
      else if (l > mine && (!behind || l < behind.left)) behind = { pid: q, left: l, n: l - mine };
      else if (l === mine) tied.push(q);
    });
    return { ahead: ahead, behind: behind, tied: tied };
  }

  // ---- share cards: a 1200x630 picture of one moment, made for Discord ---------------------
  function loadImg(url) {
    if (!url) return Promise.resolve(null);
    return fetch(url, { mode: 'cors' }).then(function (r) { if (!r.ok) throw new Error(); return r.blob(); }).then(function (b) {
      return new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = URL.createObjectURL(b); });
    }).catch(function () { return null; });
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function fit(g, text, max, size, font) { var s = size; g.font = font.replace('{s}', s); while (s > 20 && g.measureText(text).width > max) { s -= 2; g.font = font.replace('{s}', s); } return s; }
  function heroImg(theme) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -46 80 88">' + R.hero(0, 0, 1, theme) + '</svg>';
    return new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
  }
  // o: { theme, kicker, headline, sub, foot, player: {name, avatar, color}, cover, grade, badges: [icons] }
  function shareCard(o) {
    var t = o.theme, pal = t.palette, disp = t.font, ui = "'Atkinson Hyperlegible', system-ui, sans-serif";
    var fonts = document.fonts ? Promise.all([document.fonts.load('700 80px ' + disp), document.fonts.load('700 30px ' + ui)]).catch(function () {}) : Promise.resolve();
    return Promise.all([fonts, loadImg(o.player && o.player.avatar), loadImg(o.cover), heroImg(t)]).then(function (r) {
      var av = r[1], cov = r[2], hero = r[3];
      var c = document.createElement('canvas'); c.width = 1200; c.height = 630;
      var g = c.getContext('2d');
      var bg = g.createLinearGradient(0, 0, 1200, 630); bg.addColorStop(0, '#000'); bg.addColorStop(1, pal.ground2); g.fillStyle = bg; g.fillRect(0, 0, 1200, 630);
      var glow = g.createRadialGradient(900, 260, 20, 900, 260, 520); glow.addColorStop(0, pal.accent + '66'); glow.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = glow; g.fillRect(0, 0, 1200, 630);
      // diagonal rays behind the right side
      g.save(); g.translate(900, 270); g.globalAlpha = .08; g.fillStyle = pal.accent;
      for (var i = 0; i < 16; i++) { g.rotate(Math.PI / 8); g.beginPath(); g.moveTo(0, 0); g.lineTo(700, -40); g.lineTo(700, 40); g.closePath(); g.fill(); }
      g.restore();
      g.strokeStyle = pal.accent; g.lineWidth = 8; rr(g, 14, 14, 1172, 602, 26); g.stroke();
      var L = 64;
      if (hero) g.drawImage(hero, L, 52, 70, 77);
      g.fillStyle = '#fff'; g.font = '700 30px ' + disp; g.fillText(t.title, L + 86, 102);
      g.fillStyle = pal.accent; g.font = '700 26px ' + ui; g.fillText(String(o.kicker || '').toUpperCase(), L, 190);
      g.fillStyle = '#fff'; var hs = fit(g, o.headline, o.cover || o.grade ? 640 : 1060, 104, '700 {s}px ' + disp); g.fillText(o.headline, L, 190 + hs);
      var y = 190 + hs + 56;
      if (o.sub) { g.fillStyle = '#d8d8d8'; fit(g, o.sub, o.cover ? 640 : 1060, 34, '700 {s}px ' + ui); g.fillText(o.sub, L, y); y += 50; }
      if (o.badges && o.badges.length) { g.font = '40px ' + ui; g.fillText(o.badges.slice(0, 8).join(' '), L, y + 10); }
      // player chip
      if (o.player) {
        var py = 520, col = o.player.color || pal.accent;
        g.fillStyle = col; g.beginPath(); g.arc(L + 34, py, 37, 0, Math.PI * 2); g.fill();
        g.save(); g.beginPath(); g.arc(L + 34, py, 32, 0, Math.PI * 2); g.clip();
        if (av) g.drawImage(av, L + 2, py - 32, 64, 64); else { g.fillStyle = '#1a1d18'; g.fillRect(L, py - 34, 70, 70); g.fillStyle = '#fff'; g.font = '700 26px ' + ui; g.textAlign = 'center'; g.fillText(R.initials(o.player.name), L + 34, py + 9); g.textAlign = 'left'; }
        g.restore();
        g.fillStyle = '#fff'; g.font = '700 34px ' + ui; g.fillText(o.player.name, L + 88, py + 4);
        if (o.foot) { g.fillStyle = '#bdbdbd'; g.font = '700 22px ' + ui; g.fillText(o.foot, L + 88, py + 36); }
      }
      // right side: song cover with the grade stamped on it, or a big grade alone
      if (cov || o.grade) {
        var cx = 780, cy = 120, cs = 340;
        g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 40; g.fillStyle = '#111'; rr(g, cx, cy, cs, cs, 22); g.fill(); g.restore();
        if (cov) { g.save(); rr(g, cx, cy, cs, cs, 22); g.clip(); g.drawImage(cov, cx, cy, cs, cs); g.restore(); }
        g.lineWidth = 6; g.strokeStyle = '#fff'; rr(g, cx, cy, cs, cs, 22); g.stroke();
        if (o.grade) {
          var gc = { SS: '#ffd34d', S: '#f0f0f0', A: '#5fd068', B: '#5ab0ff', C: '#c58bff', D: '#ff8a5a', E: '#ff5a6e' }[o.grade] || '#fff';
          g.save(); g.translate(cx + cs - 20, cy + cs - 10); g.rotate(-0.18);
          g.fillStyle = 'rgba(0,0,0,.82)'; g.beginPath(); g.arc(0, 0, 82, 0, Math.PI * 2); g.fill();
          g.lineWidth = 8; g.strokeStyle = gc; g.stroke();
          g.fillStyle = gc; g.font = '800 ' + (o.grade.length > 1 ? 78 : 96) + 'px ' + ui; g.textAlign = 'center'; g.fillText(o.grade, 0, o.grade.length > 1 ? 27 : 33);
          g.restore();
        }
      }
      g.fillStyle = 'rgba(255,255,255,.55)'; g.font = '700 20px ' + ui; g.textAlign = 'right'; g.fillText('beatsabergames.com', 1150, 590); g.textAlign = 'left';
      return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error('Could not draw the picture.')); }, 'image/png'); });
    });
  }

  // ---- easter eggs: a few lines for the hero, and props that react to taps ---------------------
  var LINES = {
    chester: ['Caw! I am not lost. I am exploring.', 'Have you tried Slower Song?', 'One more map, then bed. Probably.', 'I saw a 4 once. It was beautiful.',
      'I only collect shiny things. And SS ranks.', 'My wings are basically sabers. Basically.', 'Left, right, duck the wall. I practice every night.', 'Is that a bomb or a black note? Asking for a friend.',
      'Feathers do not sweat. They glisten.', 'Caw caw. That means GG.', 'I tried Expert+. Expert+ tried me back.', 
      'Please do not roll a 1. Please do not roll a 1.', 'Nobody tells you how hard sabers are with wings.', 'I am 87% crow and 13% vibes.',
      'Stream maps are just fast flapping.', 'I would dodge that wall but I am very small.', 'You call it a miss. I call it a feather check.'],
    taco: ['Extra cheese, please!', 'I am not a snack. I am a contestant.', 'Has anyone seen my hat?', 'Hot sauce gives me +2 speed.', 'Crunchy shell, soft heart.',
      'I put the TAC in tactical.', 'Lettuce be friends.', 'Never fold under pressure. Unless you are a taco.', 'My shell cracked on that last stream map.',
      'I would full combo this, but my toppings keep falling.', 'Guac is extra. So is my energy.', 'Taco Tuesday is every day if you believe.', 'Salsa dancing counts as cardio, right?',
      'Nacho average contestant.', 'Who rolled a 4? Me. I did.', 'If I lose, I am the snack.', 'Spicy maps only. Mild is for spectators.', 'I am 90% shell and 10% swing.',
      'Hold the onions. Hold the walls too.', 'Shredded lettuce, shredded accuracy.'],
    // Only for Taco's Lunar New Year.
    tacoNewyear: ['Do you like my flower? It is not a topping.', 'A dumpling is just a taco that keeps secrets.', 'New year, same shell.', 'My new year promise: fewer misses, more cheese.',
      'I hid a tortilla in my red envelope.', 'Is the dragon home? I brought salsa.', 'Firecrackers are loud. So is my crunch.', 'I was told there would be dumplings.',
      'I swept the whole house. Then I shed lettuce everywhere.', 'Lantern light is very flattering on a shell.', 'I joined the lion dance. I was the snack.', 'The dragon invited me for dinner. Wait. As a guest, right?'],
    // Only for the haunted cemetery: the other Chester themes have no gravekeeper or ghosts.
    chesterGrave: ['Do not tell the gravekeeper I am out here.', 'The ghosts here have great accuracy. All that free time.', 'If the gravekeeper asks, I was never here.'],
    grave: ['Boo!', 'Shh, I am resting.', 'Five more minutes...'],
    tree: ['*bats scatter*', 'Creak...'],
    turkey: ['GOBBLE!', 'Not today, chef.', 'Gobble gobble?'],
    scarecrow: ['*crows scatter*', 'Hay there.'],
    pumpkin: ['*grins*', 'Pie? Never heard of it.'],
    snowman: ['Do you want to build a... never mind.', 'Brr!', '*hat flies off*'],
    present: ['Not until the 25th!', '*rattle rattle*']
  };
  // Lines about this game right now: where you are, who leads, what time it is.
  function eggContext(s, meId, theme, now) {
    var out = [], taco = theme.hero === 'taco', goal = theme.goal || 'exit', me = meId && s.players[meId], d = new Date(now || Date.now()), h = d.getHours();
    if (s.status === 'signup') out.push('The game has not started and you are already poking me?');
    if (me && me.finished) out.push('You made it out and came back to poke me? Respect.');
    else if (me && me.tasks && me.tasks.length) out.push('You have a map waiting. Go play it, I will guard your spot.');
    else if (me && me.route && s.status === 'running') { var left = E.remaining(s, me); if (left > 0) out.push(left + ' spaces to the ' + goal + '. You got this.'); }
    if (s.status === 'running') {
      var lead = flair(s).crown;   // the crowned leader: nobody when tied for the lead or before anyone moves
      if (lead && lead !== meId && s.players[lead]) out.push(s.players[lead].name + ' is out in front. Rude.');
      out.push('Day ' + s.day + '. Still ' + (taco ? 'crunchy' : 'flapping') + '.');
    }
    if (h < 5) out.push('It is ' + ((h % 12) || 12) + ':' + ('0' + d.getMinutes()).slice(-2) + ' AM. Go to bed. After one more ' + (E.isAcc(s) ? 'mission' : 'map') + '.');
    else if (h < 9) out.push('Early session? Warm up those wrists.');
    return out;
  }
  var DIZZY = ['Whoa, stop spinning me!', '@_@ Which way is the exit?', 'I see three d4s now.'];
  var LEGEND = ['Legendary line: you are my favorite player.', 'Legendary line: the next roll is a 4. Trust me.', 'Legendary line: I have seen an SS on every map. In my dreams.'];
  // Every line for a kind, the theme's own included.
  function eggLines(kind, theme) {
    var look = theme.look || theme.id, list = LINES[kind === 'hero' ? (theme.hero === 'taco' ? 'taco' : 'chester') : kind] || LINES.grave;
    if (kind === 'hero' && theme.hero !== 'taco' && look === 'cemetery') list = list.concat(LINES.chesterGrave);
    if (kind === 'hero' && theme.hero === 'taco' && look === 'newyear') list = list.concat(LINES.tacoNewyear);
    return list;
  }
  function eggLine(kind, theme, n) { var list = eggLines(kind, theme); return list[n % list.length]; }

  // ---- the game's reactions --------------------------------------------------------------------
  // Drawn as small pictures (no emoji font differences between phones and PCs).
  var BLACK = "'Arial Black', 'Atkinson Hyperlegible', Arial, sans-serif";
  function txt(x, y, size, fill, stroke, sw, t, extra) { return '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-family="' + BLACK + '" font-weight="900" font-size="' + size + '" fill="' + fill + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="' + sw + '" paint-order="stroke" stroke-linejoin="round"' : '') + (extra || '') + '>' + t + '</text>'; }
  // A Beat Saber note: dark bevel, bright red or blue face, white arrow (or a dot) near the top.
  var uid = 0;
  function note(x, y, w, h, c, mark, r) {
    var C = c === 'r' ? ['#6e0c18', '#e3263b', '#ff8a95'] : ['#0a2a66', '#2a78f2', '#93c4ff'], f = function (n) { return (+n).toFixed(1); };
    r = r || 3.4;
    var o = '<rect x="' + f(x) + '" y="' + f(y) + '" width="' + f(w) + '" height="' + f(h) + '" rx="' + f(r) + '" fill="' + C[0] + '" stroke="#050507" stroke-width="1.5"/>' +
      '<rect x="' + f(x + 1.5) + '" y="' + f(y + 1.5) + '" width="' + f(w - 3) + '" height="' + f(h - 3) + '" rx="' + f(Math.max(1, r - 1.3)) + '" fill="' + C[1] + '"/>' +
      '<rect x="' + f(x + 1.5) + '" y="' + f(y + 1.5) + '" width="' + f(w - 3) + '" height="' + f((h - 3) * .4) + '" rx="' + f(Math.max(1, r - 1.3)) + '" fill="' + C[2] + '" opacity=".35"/>';
    var cx = x + w / 2, ay = y + 2.6, aw = w * .27, ah = h * .17;
    if (mark === 'arrow') o += '<path d="M' + f(cx - aw) + ' ' + f(ay) + 'H' + f(cx + aw) + 'L' + f(cx) + ' ' + f(ay + ah) + 'z" fill="#fff" stroke="#fff" stroke-width="1.2" stroke-linejoin="round" opacity=".45" transform="translate(0 .3)"/><path d="M' + f(cx - aw) + ' ' + f(ay) + 'H' + f(cx + aw) + 'L' + f(cx) + ' ' + f(ay + ah) + 'z" fill="#fff" stroke="#fff" stroke-width=".6" stroke-linejoin="round"/>';
    if (mark === 'dot') o += '<circle cx="' + f(cx) + '" cy="' + f(ay + 1.8) + '" r="1.7" fill="#fff"/>';
    return o;
  }
  var RX = {
    ss: { label: 'SS rank', svg: function () { return '<g class="a-ss"><circle class="a-ring" cx="16" cy="16" r="12.6" fill="#121212" stroke="#ffd34d" stroke-width="2.6"/>' + txt(16, 20.6, 12.5, '#ffd34d', '', 0, 'SS') + '</g><path class="a-twinkle" d="M27 2l1 2.6 2.6 1-2.6 1L27 9.2 26 6.6 23.4 5.6 26 4.6z" fill="#fff"/>'; } },
    fire: { label: 'Fire', svg: function () {
      return '<g class="a-flame"><path d="M16 30.5c-6.6 0-10.6-4.3-10.6-10 0-4.6 2.7-7.6 5-10.4.4 2.8 1.6 4.4 3.2 5.2C13 10 15.4 5.5 18.8 2c.4 4.8 3 7.6 5.3 10.6 1.5 2 2.4 4.3 2.4 7.4 0 5.7-4 10.5-10.5 10.5z" fill="#ff4d1f" stroke="#5a1200" stroke-width="1.4" stroke-linejoin="round"/></g>' +
        '<g class="a-flame2"><path d="M16 30.5c-3.9 0-6.3-2.5-6.3-5.8 0-2.8 1.7-4.6 3.2-6.4.3 1.6 1 2.6 2 3.1-.4-3 1.2-5.6 3.3-7.6.3 3 1.9 4.6 3.2 6.4.9 1.2 1.4 2.6 1.4 4.5 0 3.3-2.4 5.8-6.8 5.8z" fill="#ffb02e"/></g>' +
        '<path class="a-core" d="M16 30.5c-2 0-3.2-1.2-3.2-2.9 0-1.6 1.2-2.6 2.2-3.8.6 1.4 1.6 2 2.6 2.4.6.4 1.5 1.1 1.5 1.7 0 1.6-1.2 2.6-3.1 2.6z" fill="#fff3b8"/>' +
        '<circle class="a-ember" cx="8.5" cy="12" r="1.3" fill="#ffb02e"/><circle class="a-ember e2" cx="24.5" cy="10" r="1.1" fill="#ffd36b"/><circle class="a-ember e3" cx="20" cy="5" r=".9" fill="#ff7a3c"/>';
    } },
    letsgo: { label: "Let's go!", svg: function () {
      return '<g class="a-bar1"><rect x="2.5" y="3" width="27" height="12" rx="3" fill="#2bbd5e" stroke="#0a3a1b" stroke-width="1.8"/><rect x="4.4" y="4.6" width="23.2" height="3.6" rx="1.8" fill="#9af5b8" opacity=".55"/>' + txt(16, 12.6, 8.4, '#fff', '#0a3a1b', 2.4, 'LET\u2019S') + '</g>' +
        '<g class="a-bar2"><rect x="4.5" y="16.5" width="23" height="13" rx="3" fill="#1c9f6d" stroke="#0a3a1b" stroke-width="1.8"/><rect x="6.2" y="18" width="19.6" height="3.4" rx="1.7" fill="#8debc6" opacity=".45"/>' +
        txt(10.6, 27, 10, '#fff', '#0a3a1b', 2.4, 'G') + '<g class="a-goflame" transform="translate(12.3 17.2) scale(.3)"><path d="M16 30.5c-6.6 0-10.6-4.3-10.6-10 0-4.6 2.7-7.6 5-10.4.4 2.8 1.6 4.4 3.2 5.2C13 10 15.4 5.5 18.8 2c.4 4.8 3 7.6 5.3 10.6 1.5 2 2.4 4.3 2.4 7.4 0 5.7-4 10.5-10.5 10.5z" fill="#ff5a1f" stroke="#0a3a1b" stroke-width="3"/><path d="M16 30.5c-3.9 0-6.3-2.5-6.3-5.8 0-2.8 1.7-4.6 3.2-6.4.3 1.6 1 2.6 2 3.1-.4-3 1.2-5.6 3.3-7.6.3 3 1.9 4.6 3.2 6.4.9 1.2 1.4 2.6 1.4 4.5 0 3.3-2.4 5.8-6.8 5.8z" fill="#ffd23f"/></g>' + txt(23.6, 27, 10, '#fff', '#0a3a1b', 2.4, '!') + '</g>';
    } },
    love: { label: 'Love it!', svg: function () {
      var H = function (cls, x, y, s) { return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><path class="a-heart ' + cls + '" d="M0 1.2C0-.6 2.2-1 2.6.6 3-1 5.2-.6 5.2 1.2 5.2 3 2.6 4.6 2.6 4.6S0 3 0 1.2z" fill="#ff4d7a" stroke="#5a0018" stroke-width=".8"/></g>'; };
      return '<path d="M9.6 8.4L10.3 2.4l3.9 3.8z" fill="#f29a3a" stroke="#4a2306" stroke-width="1.1" stroke-linejoin="round"/><path d="M22.4 8.4L21.7 2.4l-3.9 3.8z" fill="#f29a3a" stroke="#4a2306" stroke-width="1.1" stroke-linejoin="round"/>' +
        '<path d="M10.8 6.6l.4-2.6 1.8 1.8zM21.2 6.6l-.4-2.6-1.8 1.8z" fill="#ffc2a6"/>' +
        '<path d="M8.2 23.2Q8.2 15.4 16 15.4t7.8 7.8z" fill="#f29a3a" stroke="#4a2306" stroke-width="1.1"/>' +
        '<circle cx="16" cy="11.4" r="7.2" fill="#f29a3a" stroke="#4a2306" stroke-width="1.1"/>' +
        '<path d="M16 4.6v2.3M13.5 5.2l.6 1.9M18.5 5.2l-.6 1.9M9.4 11.6h1.8M20.8 11.6h1.8" stroke="#b5561a" stroke-width="1.1" stroke-linecap="round"/>' +
        '<ellipse cx="16" cy="14.3" rx="3.7" ry="2.6" fill="#fff4e6"/>' +
        '<path d="M11.7 10.5q1.4-1.7 2.8 0M17.5 10.5q1.4-1.7 2.8 0" fill="none" stroke="#2a1405" stroke-width="1.25" stroke-linecap="round"/>' +
        '<path d="M15.2 12.9l.8.8.8-.8z" fill="#e0607e"/><path d="M14.5 14.3q1.5 2.3 3 0z" fill="#8a1f33" stroke="#2a1405" stroke-width=".7" stroke-linejoin="round"/>' +
        '<g class="a-table"><rect x="1" y="22.6" width="30" height="3.3" rx="1.2" fill="#a8672f" stroke="#3a1f0a" stroke-width="1.2"/><rect x="4" y="25.6" width="2.4" height="5.4" fill="#7a4720" stroke="#3a1f0a" stroke-width="1"/><rect x="25.6" y="25.6" width="2.4" height="5.4" fill="#7a4720" stroke="#3a1f0a" stroke-width="1"/></g>' +
        '<g class="a-pawL"><rect x="5.4" y="14.6" width="4.8" height="8.4" rx="2.4" fill="#f29a3a" stroke="#4a2306" stroke-width="1.1"/><ellipse cx="7.8" cy="22.2" rx="2.8" ry="1.7" fill="#fff4e6" stroke="#4a2306" stroke-width="1"/></g>' +
        '<g class="a-pawR"><rect x="21.8" y="14.6" width="4.8" height="8.4" rx="2.4" fill="#f29a3a" stroke="#4a2306" stroke-width="1.1"/><ellipse cx="24.2" cy="22.2" rx="2.8" ry="1.7" fill="#fff4e6" stroke="#4a2306" stroke-width="1"/></g>' +
        '<path class="a-hitL" d="M2.6 20.6l-1.8-1.8M2.2 22.6H.2" stroke="#fff" stroke-width="1" stroke-linecap="round"/><path class="a-hitR" d="M29.4 20.6l1.8-1.8M29.8 22.6h2" stroke="#fff" stroke-width="1" stroke-linecap="round"/>' +
        H('h1', 2.2, 12, 1) + H('h2', 24.8, 11, 1) + H('h3', 13.4, -1, .9);
    } },
    popcorn: { label: 'Popcorn', svg: function () {
      var K = function (x, y, cls) { return '<g transform="translate(' + x + ' ' + y + ')"><path class="' + (cls || '') + '" d="M0 0a1.7 1.7 0 0 1 2.6-1.2a1.7 1.7 0 0 1 2.6 1.2a1.6 1.6 0 0 1-.6 2.8a1.7 1.7 0 0 1-3.4.2a1.6 1.6 0 0 1-1.2-3z" fill="#fff4d6" stroke="#9a6b22" stroke-width=".8"/></g>'; };
      return '<g class="a-bucket">' + K(8.6, 11, '') + K(12.4, 9.4, '') + K(16.2, 10.2, '') + K(19.6, 9, '') + K(22, 11.2, '') + K(14.4, 12, '') +
        '<path d="M7 14h18l-2.5 16h-13z" fill="#fff" stroke="#3a1f0a" stroke-width="1.5" stroke-linejoin="round"/><path d="M7.00 14L10.00 14L11.67 30L9.50 30zM13.00 14L16.00 14L16.00 30L13.83 30zM19.00 14L22.00 14L20.33 30L18.17 30z" fill="#e8343f"/>' +
        '<path d="M7 14h18l-2.5 16h-13z" fill="none" stroke="#3a1f0a" stroke-width="1.5" stroke-linejoin="round"/><rect x="6" y="12.8" width="20" height="2.6" rx="1.3" fill="#fff" stroke="#3a1f0a" stroke-width="1.3"/></g>' +
        K(9.4, 9, 'a-pop k1') + K(18.6, 8.4, 'a-pop k2') + K(14, 8, 'a-pop k3');
    } },
    lol: { label: 'LOL', svg: function () {
      return '<g class="a-rock"><path d="M16 3.4L28.6 26.6q1 2.2-1.4 2.2H4.8q-2.4 0-1.4-2.2z" fill="#e8822a" stroke="#4a2306" stroke-width="1.6" stroke-linejoin="round"/><path d="M16 3.4L28.6 26.6q1 2.2-1.4 2.2H16z" fill="#ffb347" opacity=".55"/>' +
        txt(16, 13, 5.4, '#4a2306', '', 0, '4') + '<path d="M10.6 16.6l2.8 1.6-2.8 1.6M21.4 16.6l-2.8 1.6 2.8 1.6" fill="none" stroke="#2a1405" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="M12 21.4h8q0 5-4 5t-4-5z" fill="#5a1220" stroke="#2a1405" stroke-width="1.1" stroke-linejoin="round"/><path d="M13.6 24.8q2.4-1.6 4.8 0q-1 1.4-2.4 1.4t-2.4-1.4z" fill="#ff7a8e"/></g>' +
        '<path class="a-tearL" d="M9.6 17.4q-4.4.4-6 4.2q-.4 1.8 1.2 2 2.2-.6 3.2-3.4z" fill="#6cc4ff" stroke="#0e3d63" stroke-width=".9" stroke-linejoin="round"/><path class="a-tearR" d="M22.4 17.4q4.4.4 6 4.2q.4 1.8-1.2 2-2.2-.6-3.2-3.4z" fill="#6cc4ff" stroke="#0e3d63" stroke-width=".9" stroke-linejoin="round"/>';
    } },
    jaw: { label: 'No way!', svg: function () {
      return '<g class="a-jawhead">' + note(7, 3.4, 18, 15.6, 'b', 'arrow') +
        '<g class="a-eyes"><circle cx="12.4" cy="11.6" r="3.2" fill="#fff" stroke="#0b0c12" stroke-width=".9"/><circle cx="19.6" cy="11.6" r="3.2" fill="#fff" stroke="#0b0c12" stroke-width=".9"/><circle cx="12.4" cy="11.6" r="1.1" fill="#111"/><circle cx="19.6" cy="11.6" r="1.1" fill="#111"/></g></g>' +
        '<rect x="9" y="17" width="14" height="9" rx="2" fill="#1a0a12"/><path d="M11 24.8q5-3 10 0v1.2H11z" fill="#ff6b84"/>' +
        '<g class="a-jaw">' + note(7.6, 18.4, 16.8, 6.8, 'b', '', 3) + '</g>' +
        '<path class="a-shock" d="M3.4 4.6l2 2.6M2.4 9.6h2.8M28.6 4.6l-2 2.6M29.6 9.6h-2.8" stroke="#ffd34d" stroke-width="1.5" stroke-linecap="round"/>';
    } },
    bump: { label: 'Fist bump', svg: function () {
      var face = function (cx, cy) { return '<circle cx="' + (cx - 2) + '" cy="' + cy + '" r=".95" fill="#fff"/><circle cx="' + (cx + 2) + '" cy="' + cy + '" r=".95" fill="#fff"/><path d="M' + (cx - 1.5) + ' ' + (cy + 2.2) + 'q1.5 1.3 3 0" fill="none" stroke="#fff" stroke-width=".9" stroke-linecap="round"/>'; };
      var fist = function (x, y, col) { return '<rect x="' + (x - 2.3) + '" y="' + (y - 2.1) + '" width="4.6" height="4.2" rx="1.6" fill="' + col + '" stroke="#050507" stroke-width="1"/><path d="M' + (x - 1) + ' ' + (y - 2) + 'v1.4M' + (x + .4) + ' ' + (y - 2) + 'v1.4" stroke="#050507" stroke-width=".6" stroke-linecap="round"/>'; };
      return '<g class="a-noteL">' + note(1.2, 13, 11.4, 12.6, 'r', 'arrow', 2.6) + face(6.9, 21) + '<ellipse cx="4.6" cy="27.4" rx="1.8" ry="1" fill="#111"/><ellipse cx="9.2" cy="27.4" rx="1.8" ry="1" fill="#111"/></g>' +
        '<g class="a-noteR">' + note(19.4, 13, 11.4, 12.6, 'b', 'arrow', 2.6) + face(25.1, 21) + '<ellipse cx="22.8" cy="27.4" rx="1.8" ry="1" fill="#111"/><ellipse cx="27.4" cy="27.4" rx="1.8" ry="1" fill="#111"/></g>' +
        '<g class="a-armL"><path d="M12.4 20.4L14.2 19.4" stroke="#1b1b22" stroke-width="2" stroke-linecap="round"/>' + fist(13.8, 19.2, '#ff8a95') + '</g>' +
        '<g class="a-armR"><path d="M19.6 20.4L17.8 19.4" stroke="#1b1b22" stroke-width="2" stroke-linecap="round"/>' + fist(18.2, 19.2, '#93c4ff') + '</g>' +
        '<g class="a-spark"><path d="M16 11.2l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z" fill="#ffd34d" stroke="#5a3a00" stroke-width=".5"/><path d="M12.8 12.4l-1.4-1.6M19.2 12.4l1.4-1.6M16 9.6V8" stroke="#ffd34d" stroke-width="1" stroke-linecap="round"/></g>';
    } },
    medal: { label: 'Acc medal', svg: function () {
      var id = 'mclip' + (++uid);
      return '<g class="a-swing"><path d="M10.2 0.6h5.2l3 11.6h-5.2z" fill="#e3263b" stroke="#050507" stroke-width="1.1" stroke-linejoin="round"/><path d="M21.8 0.6h-5.2l-3 11.6h5.2z" fill="#2a78f2" stroke="#050507" stroke-width="1.1" stroke-linejoin="round"/>' +
        '<circle cx="16" cy="20.4" r="9" fill="#e8a417" stroke="#5a3a00" stroke-width="1.4"/><circle cx="16" cy="20.4" r="6.6" fill="#ffd34d" stroke="#b07a10" stroke-width="1"/>' +
        '<circle cx="16" cy="20.4" r="4.4" fill="none" stroke="#b0420e" stroke-width="1.3"/><circle cx="16" cy="20.4" r="1.6" fill="#e3263b"/>' +
        '<path d="M16 14.6v2.4M16 23.8v2.4M10.2 20.4h2.4M19.4 20.4h2.4" stroke="#b0420e" stroke-width="1.2" stroke-linecap="round"/>' +
        '<clipPath id="' + id + '"><circle cx="16" cy="20.4" r="8.3"/></clipPath><g clip-path="url(#' + id + ')"><g class="a-glint"><rect x="9" y="10" width="2.4" height="22" fill="#fff" opacity=".7" transform="rotate(30 16 20.4)"/></g></g></g>' +
        '<path class="a-twinkle" d="M27.4 9.4l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" fill="#fff"/>';
    } },
    pressf: { label: 'Press F', svg: function () {
      return '<circle class="a-ripple" cx="16" cy="18" r="12" fill="none" stroke="#ffd34d" stroke-width="1.3"/><circle class="a-ripple r2" cx="16" cy="18" r="12" fill="none" stroke="#ffd34d" stroke-width="1"/>' +
        '<rect x="4.6" y="9.4" width="22.8" height="20.2" rx="4.6" fill="#7d8694" stroke="#14171c" stroke-width="1.6"/>' +
        '<g class="a-key"><rect x="6.2" y="6.2" width="19.6" height="18" rx="3.8" fill="#eef0f3" stroke="#14171c" stroke-width="1.4"/><rect x="8" y="7.8" width="16" height="5" rx="2.4" fill="#fff" opacity=".8"/>' +
        txt(16, 20.6, 12.5, '#1f232a', '', 0, 'F') + '<path d="M13.8 22.2h4.4" stroke="#1f232a" stroke-width=".9" stroke-linecap="round" opacity=".5"/></g>';
    } },
    sabers: { label: 'Sabers up', svg: function () {
      var saber = function (cls, hx, hy, tx, ty, col, core) {
        return '<g class="' + cls + '"><line x1="' + hx + '" y1="' + hy + '" x2="' + tx + '" y2="' + ty + '" stroke="' + col + '" stroke-width="5" stroke-linecap="round" opacity=".3" class="a-glow"/><line x1="' + hx + '" y1="' + hy + '" x2="' + tx + '" y2="' + ty + '" stroke="' + col + '" stroke-width="2.6" stroke-linecap="round"/><line x1="' + hx + '" y1="' + hy + '" x2="' + tx + '" y2="' + ty + '" stroke="' + core + '" stroke-width=".9" stroke-linecap="round"/></g>';
      };
      return '<g class="a-cube"><ellipse cx="12.6" cy="28.8" rx="2.4" ry="1.3" fill="#1b1b22"/><ellipse cx="19.4" cy="28.8" rx="2.4" ry="1.3" fill="#1b1b22"/>' +
        note(8.6, 12.4, 14.8, 15.4, 'r', 'arrow') +
        '<ellipse cx="13.4" cy="21.2" rx="1.7" ry="2" fill="#fff"/><ellipse cx="18.6" cy="21.2" rx="1.7" ry="2" fill="#fff"/><circle cx="13.8" cy="21.6" r=".9" fill="#111"/><circle cx="18.2" cy="21.6" r=".9" fill="#111"/>' +
        '<path d="M14.2 24.4q1.8 1.6 3.6 0" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/></g>' +
        '<g class="a-armL">' + saber('', 6.4, 16.8, 3.4, 5.6, '#ff3b4a', '#ffd6da') + '<line x1="6.4" y1="16.8" x2="7.4" y2="19.6" stroke="#1b1b22" stroke-width="2.6" stroke-linecap="round"/><circle cx="7.6" cy="19.8" r="1.8" fill="#4a4f66" stroke="#0b0c12" stroke-width=".9"/></g>' +
        '<g class="a-armR">' + saber('', 25.6, 16.8, 28.6, 5.6, '#2f86ff', '#d6e8ff') + '<line x1="25.6" y1="16.8" x2="24.6" y2="19.6" stroke="#1b1b22" stroke-width="2.6" stroke-linecap="round"/><circle cx="24.4" cy="19.8" r="1.8" fill="#4a4f66" stroke="#0b0c12" stroke-width=".9"/></g>' +
        '<circle class="a-clash" cx="16" cy="6" r="1.3" fill="#fff"/>';
    } },
    salt: { label: 'Salty', svg: function () { return '<g class="a-shaker"><path d="M10.2 13h11.6l-1.4 14.4a2.2 2.2 0 0 1-2.2 2H13.8a2.2 2.2 0 0 1-2.2-2z" fill="#f5f7f9" stroke="#3d4650" stroke-width="1.5"/><path d="M10.6 13q0-7.6 5.4-7.6t5.4 7.6z" fill="#aab6c2" stroke="#3d4650" stroke-width="1.5"/><circle cx="14.2" cy="9.6" r=".9" fill="#56606a"/><circle cx="17.8" cy="9.6" r=".9" fill="#56606a"/><circle cx="16" cy="7.8" r=".9" fill="#56606a"/>' + txt(16, 23.6, 5, '#5f6c78', '', 0, 'SALT', ' textLength="8.6" lengthAdjust="spacingAndGlyphs"') + '</g><rect class="a-grain" x="6" y="3" width="1.8" height="1.8" fill="#fff"/><rect class="a-grain g2" x="3.4" y="6" width="1.5" height="1.5" fill="#fff"/><rect class="a-grain g3" x="7.6" y="8" width="1.4" height="1.4" fill="#fff"/>'; } },
    rip: { label: 'RIP', svg: function () { return '<path d="M8 28.5V13.5a8 8 0 0 1 16 0v15z" fill="#a3a9ac" stroke="#2c3134" stroke-width="1.8"/><path d="M10 13.5a6 6 0 0 1 6-6" fill="none" stroke="#fff" stroke-width="1.2" opacity=".5"/>' + txt(16, 21.8, 7.6, '#3b4043', '', 0, 'RIP') + '<path d="M4 29.2h24" stroke="#4f8a2b" stroke-width="2.6" stroke-linecap="round"/><g class="a-ghost"><path d="M22.5 11.5a4 4 0 0 1 8 0v5.5l-1.3-1.1-1.4 1.1-1.3-1.1-1.4 1.1-1.3-1.1-1.3 1.1z" fill="#fff" stroke="#2c3134" stroke-width=".9" opacity=".95"/><circle cx="25" cy="11.6" r=".75" fill="#222"/><circle cx="28" cy="11.6" r=".75" fill="#222"/></g>'; } },
    cry: { label: "Crying", svg: function () { return "<g class=\"a-sob\"><rect x=\"5.0\" y=\"3.5\" width=\"22.0\" height=\"22.5\" rx=\"3.4\" fill=\"#0a2a66\" stroke=\"#050507\" stroke-width=\"1.5\"/><rect x=\"6.5\" y=\"5.0\" width=\"19.0\" height=\"19.5\" rx=\"2.1\" fill=\"#2a78f2\"/><rect x=\"6.5\" y=\"5.0\" width=\"19.0\" height=\"7.8\" rx=\"2.1\" fill=\"#93c4ff\" opacity=\".35\"/><path d=\"M10.1 6.1H21.9L16.0 9.9z\" fill=\"#fff\" stroke=\"#fff\" stroke-width=\".6\" stroke-linejoin=\"round\"/><path d=\"M9.4 11.8l3.6-1.6M22.6 11.8l-3.6-1.6\" stroke=\"#0a1f4d\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><circle cx=\"12\" cy=\"15.6\" r=\"3\" fill=\"#fff\" stroke=\"#0a1f4d\" stroke-width=\".8\"/><circle cx=\"12\" cy=\"15.6\" r=\"1.6500000000000001\" fill=\"#111\"/><circle cx=\"20\" cy=\"15.6\" r=\"3\" fill=\"#fff\" stroke=\"#0a1f4d\" stroke-width=\".8\"/><circle cx=\"20\" cy=\"15.6\" r=\"1.6500000000000001\" fill=\"#111\"/><path d=\"M9.4 17.6q2.6 1.6 5.2 0v.9q-2.6 1.5-5.2 0zM17.4 17.6q2.6 1.6 5.2 0v.9q-2.6 1.5-5.2 0z\" fill=\"#8fd3ff\"/><path class=\"a-lip\" d=\"M12.6 23.2q1.1-1.4 2.2 0t2.2 0 2.2 0\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1.2\" stroke-linecap=\"round\"/></g><path class=\"a-stream\" d=\"M10.2 19.2q-.6 4-.2 9.2M21.8 19.2q.6 4 .2 9.2\" fill=\"none\" stroke=\"#6cc4ff\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-dasharray=\"2.4 2\"/>"; } },
    sweat: { label: "Sweating", svg: function () { return "<g class=\"a-pant\"><rect x=\"5.0\" y=\"4.0\" width=\"22.0\" height=\"22.0\" rx=\"3.4\" fill=\"#6e0c18\" stroke=\"#050507\" stroke-width=\"1.5\"/><rect x=\"6.5\" y=\"5.5\" width=\"19.0\" height=\"19.0\" rx=\"2.1\" fill=\"#e3263b\"/><rect x=\"6.5\" y=\"5.5\" width=\"19.0\" height=\"7.6\" rx=\"2.1\" fill=\"#ff8a95\" opacity=\".35\"/><path d=\"M10.1 6.6H21.9L16.0 10.3z\" fill=\"#fff\" stroke=\"#fff\" stroke-width=\".6\" stroke-linejoin=\"round\"/><path d=\"M9 12.4h5M18 12.4h5\" stroke=\"#3a0810\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><path d=\"M9.5 15q2.2-1.6 4.4 0M18.1 15q2.2-1.6 4.4 0\" fill=\"none\" stroke=\"#3a0810\" stroke-width=\"1.4\" stroke-linecap=\"round\"/><ellipse class=\"a-mouth\" cx=\"16\" cy=\"21\" rx=\"3\" ry=\"2.2\" fill=\"#3a0810\"/></g><path class=\"a-drop d1\" d=\"M27 8q-2 3 0 4q2-1 0-4z\" fill=\"#8fd3ff\" stroke=\"#0e3d63\" stroke-width=\".5\"/><path class=\"a-drop d2\" d=\"M4 10q-2 3 0 4q2-1 0-4z\" fill=\"#8fd3ff\" stroke=\"#0e3d63\" stroke-width=\".5\"/>"; } },
    rage: { label: "Rage", svg: function () { return "<g class=\"a-shake\"><rect x=\"5.0\" y=\"7.0\" width=\"22.0\" height=\"21.0\" rx=\"3.4\" fill=\"#6e0c18\" stroke=\"#050507\" stroke-width=\"1.5\"/><rect x=\"6.5\" y=\"8.5\" width=\"19.0\" height=\"18.0\" rx=\"2.1\" fill=\"#e3263b\"/><rect x=\"6.5\" y=\"8.5\" width=\"19.0\" height=\"7.2\" rx=\"2.1\" fill=\"#ff8a95\" opacity=\".35\"/><path d=\"M10.1 9.6H21.9L16.0 13.2z\" fill=\"#fff\" stroke=\"#fff\" stroke-width=\".6\" stroke-linejoin=\"round\"/><path d=\"M8.5 13l5 2.2M23.5 13l-5 2.2\" stroke=\"#2a0006\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><circle cx=\"12\" cy=\"17.4\" r=\"1.6\" fill=\"#fff\"/><circle cx=\"20\" cy=\"17.4\" r=\"1.6\" fill=\"#fff\"/><circle cx=\"12\" cy=\"17.6\" r=\".8\" fill=\"#111\"/><circle cx=\"20\" cy=\"17.6\" r=\".8\" fill=\"#111\"/><path d=\"M11 24q5-3.4 10 0\" fill=\"none\" stroke=\"#2a0006\" stroke-width=\"1.6\" stroke-linecap=\"round\"/></g><g class=\"a-steam\"><circle cx=\"4\" cy=\"8\" r=\"2.4\" fill=\"#e8e8e8\"/><circle cx=\"2.6\" cy=\"4.6\" r=\"1.8\" fill=\"#e8e8e8\"/></g><g class=\"a-steam s2\"><circle cx=\"28\" cy=\"8\" r=\"2.4\" fill=\"#e8e8e8\"/><circle cx=\"29.4\" cy=\"4.6\" r=\"1.8\" fill=\"#e8e8e8\"/></g>"; } },
    hurry: { label: "Hurry up", svg: function () { return "<g class=\"a-jit\"><rect x=\"14.6\" y=\"2\" width=\"2.8\" height=\"4\" rx=\"1\" fill=\"#9aa3ad\" stroke=\"#050507\" stroke-width=\".9\"/><path d=\"M24 7l2-2\" stroke=\"#9aa3ad\" stroke-width=\"2\" stroke-linecap=\"round\"/><circle cx=\"16\" cy=\"18\" r=\"11\" fill=\"#f5f7f9\" stroke=\"#050507\" stroke-width=\"1.6\"/><circle cx=\"16\" cy=\"18\" r=\"8.6\" fill=\"none\" stroke=\"#e3263b\" stroke-width=\"1.2\" stroke-dasharray=\"1 3.5\"/><path class=\"a-hand\" d=\"M16 18V10.4\" stroke=\"#e3263b\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><circle cx=\"16\" cy=\"18\" r=\"1.4\" fill=\"#050507\"/></g><path class=\"a-tick\" d=\"M3 10l2.5 1.5M2.4 16H5M29 16h-2.6\" stroke=\"#ffd34d\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>"; } },
    strong: { label: "Strong", svg: function () { return "<g class=\"a-pow\"><path d=\"M6 11l-2.6-2M9.6 9L9 5.8M3.6 14.6H1\" stroke=\"#ffd34d\" stroke-width=\"1.5\" stroke-linecap=\"round\"/></g><g class=\"a-arm\"><g transform=\"translate(2.4 3.4) scale(.85)\"><path d=\"M1 30.5V20Q4.5 13.5 10.5 11.5Q16 10 19.6 15.2L19 9.6Q16 9.6 15 7.4Q14.2 4.6 15.8 2.8Q18 1 22.4 1.6Q27.2 2.4 28 6.4L29.6 17Q31.2 25.5 27.4 28.6Q24.6 30.6 18 30.5z\" fill=\"#ffcc4d\" stroke=\"#7a4c0c\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/><path d=\"M2.4 29.2H18q6.4.1 8.8-2 2.2-2 2.2-6.2\" fill=\"none\" stroke=\"#e8a530\" stroke-width=\"2.2\" stroke-linecap=\"round\" opacity=\".9\"/><path d=\"M19.6 15.2q1.8 2.6 1 6\" fill=\"none\" stroke=\"#7a4c0c\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M15.6 5.2q2 .6 3.6-.4M15.4 7.6q2 .4 3.4-.6\" fill=\"none\" stroke=\"#7a4c0c\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M19 9.6q2.6.8 4.6-1.6\" fill=\"none\" stroke=\"#7a4c0c\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path class=\"a-shine\" d=\"M6.2 16.4Q8.6 13.6 12.4 13.2\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1.6\" stroke-linecap=\"round\" opacity=\".7\"/></g></g>"; } },
    broken: { label: "Heartbroken", svg: function () { return "<g class=\"a-hl\"><path d=\"M16 8.7C14.2 6.3 12 4.5 9 4.5 5.8 4.5 3 7 3 10.5 3 15 6 20 16 27L14.5 19.7 17 15.7 14 12.7z\" fill=\"#e3263b\" stroke=\"#050507\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/></g><g class=\"a-hr\"><path d=\"M16 8.7C17.8 6.3 20 4.5 23 4.5c3.2 0 6 2.5 6 6 0 4.5-3 9.5-13 16.5L14.5 19.7 17 15.7 14 12.7z\" fill=\"#e3263b\" stroke=\"#050507\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/></g><path class=\"a-tear\" d=\"M24 21q1.6 2.4 0 3.4-1.6-1 0-3.4z\" fill=\"#6cc4ff\"/>"; } },
    hbird: { label: "Hummingbird", svg: function () { return "<g transform=\"translate(0 .4)\"><g class=\"a-fl\"><path d=\"M6.4 31.6C6.6 28.4 6.4 25.6 6.2 23\" fill=\"none\" stroke=\"#2f8f3c\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><path d=\"M6.4 27.6C8.4 26.4 9.8 26.8 10.6 28C9 28.8 7.6 28.8 6.4 27.6Z\" fill=\"#3fb83a\" stroke=\"#1d5e22\" stroke-width=\".7\" stroke-linejoin=\"round\"/><path d=\"M6.2 23.6C4.8 22.2 4.2 20.4 4.3 18.4H8.1C8.2 20.4 7.6 22.2 6.2 23.6Z\" fill=\"#e3265f\" stroke=\"#6b0f2e\" stroke-width=\".9\" stroke-linejoin=\"round\"/><ellipse cx=\"6.2\" cy=\"18.3\" rx=\"2.9\" ry=\"1.1\" fill=\"#ff6fa0\" stroke=\"#6b0f2e\" stroke-width=\".9\"/><path d=\"M5.6 20.2C5.8 21.4 6 22.2 6.2 22.8\" fill=\"none\" stroke=\"#ff9cbc\" stroke-width=\".6\" stroke-linecap=\"round\"/></g><g class=\"a-hov\"><g transform=\"translate(3.6 3.3) scale(.9)\"><g class=\"a-wfar\"><path d=\"M16.2 13.4C16.6 8 19.4 3.2 24.4 0.8C24.2 6 21.8 10.8 18.2 14.6Z\" fill=\"#7fe0c4\" stroke=\"#0d3b2a\" stroke-width=\".9\" stroke-linejoin=\"round\" opacity=\".55\"/></g><path d=\"M21.4 21.2L29.6 24.6L27.2 26.2L30 28.6L25.6 28.2L20.2 23.4Z\" fill=\"#1f7a55\" stroke=\"#0d3b2a\" stroke-width=\"1.1\" stroke-linejoin=\"round\"/><path d=\"M9.6 14.6C10.4 19.6 15.6 23.4 22.6 23.8C23.4 22.4 23.2 21 22.2 19.8C20.4 15.4 17.6 11.4 13.6 9.6C11.2 9.2 9.4 11.6 9.6 14.6Z\" fill=\"#2fbf71\" stroke=\"#0d3b2a\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M12.6 18.2C15.6 21.4 18.8 22.8 22.6 23.8C20.6 21.4 18.6 19.8 16.2 18.4Z\" fill=\"#e8f6ee\"/><path d=\"M15 11.2C17.6 12.2 19.6 14.6 21.2 17.6\" fill=\"none\" stroke=\"#7ef0a8\" stroke-width=\"1.1\" stroke-linecap=\"round\" opacity=\".8\"/><circle cx=\"12.4\" cy=\"12.6\" r=\"3.9\" fill=\"#2fbf71\" stroke=\"#0d3b2a\" stroke-width=\"1.2\"/><path d=\"M9.3 13.5C9.3 16.8 11.6 19 15.2 18.8C15.6 16.8 15.2 14.8 14 13.4C12.4 14.1 10.8 14.1 9.3 13.5Z\" fill=\"#f4f7f5\" stroke=\"#0d3b2a\" stroke-width=\".9\" stroke-linejoin=\"round\"/><ellipse cx=\"11.4\" cy=\"15.2\" rx=\"1.3\" ry=\".75\" fill=\"#ffffff\" transform=\"rotate(30 11.4 15.2)\"/><path d=\"M9 11.5L0.7 15L1 15.7L9.2 14.1Z\" fill=\"#f1e3b8\" stroke=\"#0d3b2a\" stroke-width=\".6\" stroke-linejoin=\"round\"/><circle cx=\"11.2\" cy=\"11.8\" r=\"1.15\" fill=\"#111\"/><circle cx=\"10.85\" cy=\"11.45\" r=\".4\" fill=\"#fff\"/><path d=\"M13.2 11.6l1.2.3\" stroke=\"#fff\" stroke-width=\".7\" stroke-linecap=\"round\" opacity=\".9\"/><g class=\"a-wnear\"><path d=\"M16.4 14.2C16.2 8.4 19.6 3.4 25.8 1.2C26 7 23.4 11.8 18.6 15.8Z\" fill=\"#9ff2da\" stroke=\"#0d3b2a\" stroke-width=\"1.1\" stroke-linejoin=\"round\"/><path d=\"M17.6 13.6C19.4 9.4 21.6 6 24.6 3.6M18.6 14.6C21 11.2 23 8.6 25.2 6.6\" fill=\"none\" stroke=\"#3aa486\" stroke-width=\".7\" stroke-linecap=\"round\"/></g></g></g></g>"; } },
    msploit: { label: "MSploit", svg: function () { return "<path d=\"M16 1.8C23.2 3.4 27 9.2 27.2 16.4C27.4 22.4 28.4 27.2 30 31.8H2C3.6 27.2 4.6 22.4 4.8 16.4C5 9.2 8.8 3.4 16 1.8Z\" fill=\"#1c1f25\" stroke=\"#050507\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M15 3.2C9.6 5 6.4 10 6.2 16.4C6 22 5 26.6 3.6 30.8\" fill=\"none\" stroke=\"#4aa8ff\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M17 3.2C22.4 5 25.6 10 25.8 16.4C26 22 27 26.6 28.4 30.8\" fill=\"none\" stroke=\"#ff3b4f\" stroke-width=\"1\" stroke-linecap=\"round\"/><path d=\"M16 5.6C21.6 7.2 24.4 11.6 24.6 17C24.8 22.6 24.2 27.4 23.6 31.8H8.4C7.8 27.4 7.2 22.6 7.4 17C7.6 11.6 10.4 7.2 16 5.6Z\" fill=\"#050608\"/><path d=\"M9.4 16C9.4 12.6 12.2 10.6 16 10.6C19.8 10.6 22.6 12.6 22.6 16C22.6 19.4 19.8 21.4 16 21.4C12.2 21.4 9.4 19.4 9.4 16Z\" fill=\"#7a0f1c\"/><path d=\"M10.2 18.4C11.8 20.4 13.8 21 16 21C18.2 21 20.2 20.4 21.8 18.4\" fill=\"none\" stroke=\"#e3263b\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><g class=\"a-tm\"><path d=\"M9.93 18.62L9.56 19.22L9.25 19.84L8.99 20.48L8.79 21.11L8.65 21.74L8.56 22.37L8.52 22.99L8.54 23.59L8.6 24.18L8.72 24.75L8.88 25.29L9.09 25.81L9.34 26.29L9.65 26.73L9.99 27.13L10.38 27.48L10.8 27.78L11.26 28.01A0.7 0.7 0 0 1 11.94 26.79L11.7 26.57L11.49 26.33L11.32 26.07L11.17 25.78L11.06 25.46L10.97 25.13L10.91 24.77L10.89 24.4L10.9 24.02L10.94 23.63L11.01 23.23L11.12 22.83L11.26 22.43L11.43 22.04L11.64 21.66L11.88 21.29L12.15 20.93L12.47 20.58Z\" fill=\"#c81b2e\" stroke=\"#050507\" stroke-width=\"1\" stroke-linejoin=\"round\"/><path d=\"M19.53 20.58L19.85 20.93L20.12 21.29L20.36 21.66L20.57 22.04L20.74 22.43L20.88 22.83L20.99 23.23L21.06 23.63L21.1 24.02L21.11 24.4L21.09 24.77L21.03 25.13L20.94 25.46L20.83 25.78L20.68 26.07L20.51 26.33L20.3 26.57L20.06 26.79A0.7 0.7 0 0 1 20.74 28.01L21.2 27.78L21.62 27.48L22.01 27.13L22.35 26.73L22.66 26.29L22.91 25.81L23.12 25.29L23.28 24.75L23.4 24.18L23.46 23.59L23.48 22.99L23.44 22.37L23.35 21.74L23.21 21.11L23.01 20.48L22.75 19.84L22.44 19.22L22.07 18.62Z\" fill=\"#c81b2e\" stroke=\"#050507\" stroke-width=\"1\" stroke-linejoin=\"round\"/><path d=\"M12.54 20.47L12.48 20.95L12.45 21.44L12.43 21.92L12.43 22.4L12.44 22.87L12.47 23.33L12.53 23.78L12.59 24.21L12.68 24.64L12.79 25.05L12.91 25.45L13.06 25.83L13.23 26.19L13.41 26.53L13.62 26.84L13.85 27.13L14.1 27.4L14.37 27.62A0.6 0.6 0 0 1 15.23 26.78L15.12 26.58L15.02 26.37L14.94 26.14L14.88 25.89L14.83 25.62L14.79 25.34L14.77 25.04L14.76 24.73L14.77 24.41L14.79 24.07L14.82 23.73L14.87 23.37L14.94 23.01L15.02 22.64L15.11 22.26L15.21 21.89L15.33 21.51L15.46 21.13Z\" fill=\"#e3263b\" stroke=\"#050507\" stroke-width=\"1\" stroke-linejoin=\"round\"/><path d=\"M16.54 21.13L16.67 21.51L16.79 21.89L16.89 22.26L16.98 22.64L17.06 23.01L17.13 23.37L17.18 23.73L17.21 24.07L17.23 24.41L17.24 24.73L17.23 25.04L17.21 25.34L17.17 25.62L17.12 25.89L17.06 26.14L16.98 26.37L16.88 26.58L16.77 26.78A0.6 0.6 0 0 1 17.63 27.62L17.9 27.4L18.15 27.13L18.38 26.84L18.59 26.53L18.77 26.19L18.94 25.83L19.09 25.45L19.21 25.05L19.32 24.64L19.41 24.21L19.47 23.78L19.53 23.33L19.56 22.87L19.57 22.4L19.57 21.92L19.55 21.44L19.52 20.95L19.46 20.47Z\" fill=\"#e3263b\" stroke=\"#050507\" stroke-width=\"1\" stroke-linejoin=\"round\"/></g><path d=\"M9.6 13.4H22.4V14.4C22.4 17.2 20.799999999999997 18.4 18.9 18.4C17.099999999999998 18.4 16.9 17.2 16.5 15.8H15.5C15.1 17.2 14.899999999999999 18.4 13.1 18.4C11.2 18.4 9.6 17.2 9.6 14.4Z\" fill=\"#0b0c0f\" stroke=\"#050507\" stroke-width=\".8\" stroke-linejoin=\"round\"/><g class=\"a-glint\"><path d=\"M11.6 16.6L13.6 14.8M18.2 16.6L20.2 14.8\" stroke=\"#fff\" stroke-width=\"1\" stroke-linecap=\"round\"/></g><g class=\"a-sb\"><path class=\"a-glow\" d=\"M1.6 19.6L19.2 28.6\" stroke=\"#3d9bff\" stroke-width=\"4.6\" stroke-linecap=\"round\" opacity=\".35\"/><path d=\"M1.6 19.6L19.2 28.6\" stroke=\"#3d9bff\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><path d=\"M1.6 19.6L19.2 28.6\" stroke=\"#fff\" stroke-width=\".9\" stroke-linecap=\"round\"/><path d=\"M19.2 28.6L21.8 30\" stroke=\"#050507\" stroke-width=\"3.2\" stroke-linecap=\"round\"/><path d=\"M19.2 28.6L21.8 30\" stroke=\"#9aa1ab\" stroke-width=\"1.5\" stroke-linecap=\"round\"/></g><g class=\"a-sr\"><path class=\"a-glow\" d=\"M30.4 19.6L12.8 28.6\" stroke=\"#ff2d45\" stroke-width=\"4.6\" stroke-linecap=\"round\" opacity=\".35\"/><path d=\"M30.4 19.6L12.8 28.6\" stroke=\"#ff2d45\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><path d=\"M30.4 19.6L12.8 28.6\" stroke=\"#fff\" stroke-width=\".9\" stroke-linecap=\"round\"/><path d=\"M12.8 28.6L10.2 30\" stroke=\"#050507\" stroke-width=\"3.2\" stroke-linecap=\"round\"/><path d=\"M12.8 28.6L10.2 30\" stroke=\"#9aa1ab\" stroke-width=\"1.5\" stroke-linecap=\"round\"/></g>"; } },
    nic: { label: "Nic", svg: function () { return "<g class=\"a-bob\"><g class=\"a-flame\"><path d=\"M9.4 16.4C8.2 11.8 10.2 7.8 13.2 5.2C13 7.2 13.6 8.4 14.6 8.8C15 5.2 17.4 2.4 21.2 1C20 4.2 21.8 6.8 22.6 9.8C23.2 12 22.8 14.6 21.8 16.4Z\" fill=\"#232429\" stroke=\"#050507\" stroke-width=\".8\" stroke-linejoin=\"round\"/></g><path d=\"M7 14.2V24Q7 28.6 11.6 28.6H20.4Q25 28.6 25 24V14.2\" fill=\"#0d0d10\" stroke=\"#f2b632\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g class=\"a-hornL\"><path d=\"M7 15.4C5.2 13 5 10.2 6.6 7.4C6.8 9.6 7.8 11.2 9.6 12.6C8.4 13.4 7.6 14.2 7 15.4Z\" fill=\"#f2b632\" stroke=\"#f2b632\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"a-hornR\"><path d=\"M25 15.4C26.8 12.8 27 9.4 25.6 6.2C25 9 23.6 11 21.8 12.4C23.2 13.2 24.2 14.2 25 15.4Z\" fill=\"#f2b632\" stroke=\"#f2b632\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"a-moon\"><path d=\"M15.2 5.6C11.2 7 9.8 10.8 11.2 14.6C12.2 13.9 12.6 12.9 12.6 11.8C12.3 9.4 13.3 7.2 15.2 5.6Z\" fill=\"#f2b632\"/></g><g class=\"a-xl\"><path d=\"M10.6 19.8l2.8 2.8M13.4 19.8l-2.8 2.8\" stroke=\"#f2b632\" stroke-width=\"1.9\" stroke-linecap=\"round\"/></g><g class=\"a-xr\"><path d=\"M18.6 19.8l2.8 2.8M21.4 19.8l-2.8 2.8\" stroke=\"#f2b632\" stroke-width=\"1.9\" stroke-linecap=\"round\"/></g></g>"; } },
    // Road's own avatar art (roadnottaken2718), cut out, with the ear dial spinning. It's a picture rather than drawing code, so rxIcon shows it as an <img>.
    road: { label: 'Road', img: 'img/rx/road.webp?v=20261107' },
    // Lumberjack462's axe (her Discord emoji, a blue axe), chopping from straight up to flat and back, with two fading copies as a motion trail.
    lj: { label: 'Lumberjack462', svg: function () { var a = "<g transform=\"translate(6 21.5) scale(.75)\"><path d=\"M0 1L0 -24\" stroke=\"#3b1d08\" stroke-width=\"4.8\" stroke-linecap=\"round\"/><path d=\"M0 1L0 -24\" stroke=\"#b5733d\" stroke-width=\"2.8\" stroke-linecap=\"round\"/><path d=\"M-2.6 -23.5L2 -23.5L8 -27Q11.8 -19 8 -11L2 -14.5L-2.6 -14.5Z\" fill=\"#5fa7d6\" stroke=\"#1b3f5c\" stroke-width=\"1.3\" stroke-linejoin=\"round\"/><path d=\"M7.4 -24.6Q9.9 -19 7.4 -13.4\" stroke=\"#e6f6ff\" stroke-width=\"1.1\" stroke-linecap=\"round\" fill=\"none\"/></g>"; return '<g class="a-chop a-g2">' + a + '</g><g class="a-chop a-g1">' + a + '</g><g class="a-chop">' + a + '</g>'; } },
    // Beeple's own avatar art, cut out, hopping with a squash on each landing. A picture like Road's, so rxIcon shows it as an <img>.
    beeple: { label: 'Beeple', img: 'img/rx/beeple.webp?v=20261212' },
    // The mud pit pig, sinking and struggling back up. Took Press F's place in the picker (nobody used it).
    mud: { label: 'Stuck!', svg: function () { return "<g class=\"a-bub b1\"><circle cx=\"5.6\" cy=\"22.4\" r=\"1.1\" fill=\"none\" stroke=\"#8a5a34\" stroke-width=\".7\"/></g><g class=\"a-bub b2\"><circle cx=\"27\" cy=\"23\" r=\".8\" fill=\"none\" stroke=\"#8a5a34\" stroke-width=\".6\"/></g><ellipse cx=\"16\" cy=\"25.6\" rx=\"15\" ry=\"5.6\" fill=\"#4a2c17\"/><g class=\"a-sink\"><g transform=\"translate(0 -1.3)\"><g class=\"a-ear\"><path d=\"M9.2 11.4L8.4 5.6Q11.6 6.4 12.8 9.4Z\" fill=\"#f29bb0\" stroke=\"#b85a72\" stroke-width=\".8\" stroke-linejoin=\"round\"/><path d=\"M22.8 11.4L23.6 5.6Q20.4 6.4 19.2 9.4Z\" fill=\"#f29bb0\" stroke=\"#b85a72\" stroke-width=\".8\" stroke-linejoin=\"round\"/></g><circle cx=\"16\" cy=\"17.4\" r=\"8.6\" fill=\"#f7b3c2\" stroke=\"#b85a72\" stroke-width=\".9\"/><path d=\"M13.4 10.6Q16 8.6 18.8 10.4Q19.6 12 17.6 12.2Q16.4 13.4 15 12.4Q12.6 12.6 13.4 10.6Z\" fill=\"#6b4226\"/><circle cx=\"17.2\" cy=\"13.8\" r=\".55\" fill=\"#6b4226\"/><path d=\"M11.2 14.2L13.8 13.2M20.8 14.2L18.2 13.2\" stroke=\"#3a1f10\" stroke-width=\".9\" stroke-linecap=\"round\"/><g class=\"a-eye\"><circle cx=\"12.8\" cy=\"16.2\" r=\"1.8\" fill=\"#fff\"/><circle cx=\"19.2\" cy=\"16.2\" r=\"1.8\" fill=\"#fff\"/><circle cx=\"12.9\" cy=\"15.5\" r=\".95\" fill=\"#1a1012\"/><circle cx=\"19.1\" cy=\"15.5\" r=\".95\" fill=\"#1a1012\"/></g><ellipse cx=\"16\" cy=\"20.6\" rx=\"3.4\" ry=\"2.4\" fill=\"#f28aa4\" stroke=\"#b85a72\" stroke-width=\".8\"/><ellipse cx=\"14.8\" cy=\"20.6\" rx=\".55\" ry=\".8\" fill=\"#8f3c55\"/><ellipse cx=\"17.2\" cy=\"20.6\" rx=\".55\" ry=\".8\" fill=\"#8f3c55\"/><path class=\"a-drop\" d=\"M24.6 12.4Q25.6 14 25.6 14.8A1 1 0 0 1 23.6 14.8Q23.6 14 24.6 12.4Z\" fill=\"#9fd8ff\" stroke=\"#3d7fb0\" stroke-width=\".5\"/></g></g><path class=\"a-mud\" d=\"M1 25.4Q1.6 22.6 4.6 22.8Q6.6 21.4 9 22.6Q11.4 21.8 13 23Q16 22 19 23Q21 21.8 23.2 22.8Q25.6 21.6 27.6 22.8Q30.6 22.8 31 25.4Q31 31 16 31Q1 31 1 25.4Z\" fill=\"#6b4226\" stroke=\"#3d2412\" stroke-width=\".8\" stroke-linejoin=\"round\"/><path class=\"a-mud\" d=\"M5 25.2Q9 24 12.6 25M20 24.8Q24 24.2 27.2 25.4\" stroke=\"#8a5a34\" stroke-width=\".8\" fill=\"none\" stroke-linecap=\"round\"/><g class=\"a-fleck f1\"><circle cx=\"8\" cy=\"21.4\" r=\".9\" fill=\"#6b4226\"/></g><g class=\"a-fleck f2\"><circle cx=\"24.4\" cy=\"21.2\" r=\".8\" fill=\"#6b4226\"/></g>"; } },
    // HYPE HYPE in pixel letters, the lines swapping cyan and red on the beat. Took Hurry up's place in the picker (nobody used it).
    hype: { label: 'Hype!', svg: function () { return "<g class=\"a-hype\"><g class=\"a-top\"><g fill=\"#0b0710\"><path d=\"M2.60 6.30h1.87v1.87h-1.87zM6.30 6.30h1.87v1.87h-1.87zM10.00 6.30h1.87v1.87h-1.87zM13.70 6.30h1.87v1.87h-1.87zM17.40 6.30h1.87v1.87h-1.87zM19.25 6.30h1.87v1.87h-1.87zM21.10 6.30h1.87v1.87h-1.87zM24.80 6.30h1.87v1.87h-1.87zM26.65 6.30h1.87v1.87h-1.87zM28.50 6.30h1.87v1.87h-1.87zM2.60 8.15h1.87v1.87h-1.87zM6.30 8.15h1.87v1.87h-1.87zM10.00 8.15h1.87v1.87h-1.87zM13.70 8.15h1.87v1.87h-1.87zM17.40 8.15h1.87v1.87h-1.87zM21.10 8.15h1.87v1.87h-1.87zM24.80 8.15h1.87v1.87h-1.87zM2.60 10.00h1.87v1.87h-1.87zM4.45 10.00h1.87v1.87h-1.87zM6.30 10.00h1.87v1.87h-1.87zM11.85 10.00h1.87v1.87h-1.87zM17.40 10.00h1.87v1.87h-1.87zM19.25 10.00h1.87v1.87h-1.87zM21.10 10.00h1.87v1.87h-1.87zM24.80 10.00h1.87v1.87h-1.87zM26.65 10.00h1.87v1.87h-1.87zM2.60 11.85h1.87v1.87h-1.87zM6.30 11.85h1.87v1.87h-1.87zM11.85 11.85h1.87v1.87h-1.87zM17.40 11.85h1.87v1.87h-1.87zM24.80 11.85h1.87v1.87h-1.87zM2.60 13.70h1.87v1.87h-1.87zM6.30 13.70h1.87v1.87h-1.87zM11.85 13.70h1.87v1.87h-1.87zM17.40 13.70h1.87v1.87h-1.87zM24.80 13.70h1.87v1.87h-1.87zM26.65 13.70h1.87v1.87h-1.87zM28.50 13.70h1.87v1.87h-1.87z\"/></g><g class=\"a-c1\"><path fill=\"#b8f4ff\" d=\"M1.90 5.60h1.87v1.87h-1.87zM5.60 5.60h1.87v1.87h-1.87zM9.30 5.60h1.87v1.87h-1.87zM13.00 5.60h1.87v1.87h-1.87zM16.70 5.60h1.87v1.87h-1.87zM18.55 5.60h1.87v1.87h-1.87zM20.40 5.60h1.87v1.87h-1.87zM24.10 5.60h1.87v1.87h-1.87zM25.95 5.60h1.87v1.87h-1.87zM27.80 5.60h1.87v1.87h-1.87z\"/><path fill=\"#8fdcff\" d=\"M1.90 7.45h1.87v1.87h-1.87zM5.60 7.45h1.87v1.87h-1.87zM9.30 7.45h1.87v1.87h-1.87zM13.00 7.45h1.87v1.87h-1.87zM16.70 7.45h1.87v1.87h-1.87zM20.40 7.45h1.87v1.87h-1.87zM24.10 7.45h1.87v1.87h-1.87z\"/><path fill=\"#64bfff\" d=\"M1.90 9.30h1.87v1.87h-1.87zM3.75 9.30h1.87v1.87h-1.87zM5.60 9.30h1.87v1.87h-1.87zM11.15 9.30h1.87v1.87h-1.87zM16.70 9.30h1.87v1.87h-1.87zM18.55 9.30h1.87v1.87h-1.87zM20.40 9.30h1.87v1.87h-1.87zM24.10 9.30h1.87v1.87h-1.87zM25.95 9.30h1.87v1.87h-1.87z\"/><path fill=\"#3fa2ff\" d=\"M1.90 11.15h1.87v1.87h-1.87zM5.60 11.15h1.87v1.87h-1.87zM11.15 11.15h1.87v1.87h-1.87zM16.70 11.15h1.87v1.87h-1.87zM24.10 11.15h1.87v1.87h-1.87z\"/><path fill=\"#2a8cff\" d=\"M1.90 13.00h1.87v1.87h-1.87zM5.60 13.00h1.87v1.87h-1.87zM11.15 13.00h1.87v1.87h-1.87zM16.70 13.00h1.87v1.87h-1.87zM24.10 13.00h1.87v1.87h-1.87zM25.95 13.00h1.87v1.87h-1.87zM27.80 13.00h1.87v1.87h-1.87z\"/></g><g class=\"a-c2\"><path fill=\"#ff9ab2\" d=\"M1.90 5.60h1.87v1.87h-1.87zM5.60 5.60h1.87v1.87h-1.87zM9.30 5.60h1.87v1.87h-1.87zM13.00 5.60h1.87v1.87h-1.87zM16.70 5.60h1.87v1.87h-1.87zM18.55 5.60h1.87v1.87h-1.87zM20.40 5.60h1.87v1.87h-1.87zM24.10 5.60h1.87v1.87h-1.87zM25.95 5.60h1.87v1.87h-1.87zM27.80 5.60h1.87v1.87h-1.87z\"/><path fill=\"#ff6f8f\" d=\"M1.90 7.45h1.87v1.87h-1.87zM5.60 7.45h1.87v1.87h-1.87zM9.30 7.45h1.87v1.87h-1.87zM13.00 7.45h1.87v1.87h-1.87zM16.70 7.45h1.87v1.87h-1.87zM20.40 7.45h1.87v1.87h-1.87zM24.10 7.45h1.87v1.87h-1.87z\"/><path fill=\"#f24a6c\" d=\"M1.90 9.30h1.87v1.87h-1.87zM3.75 9.30h1.87v1.87h-1.87zM5.60 9.30h1.87v1.87h-1.87zM11.15 9.30h1.87v1.87h-1.87zM16.70 9.30h1.87v1.87h-1.87zM18.55 9.30h1.87v1.87h-1.87zM20.40 9.30h1.87v1.87h-1.87zM24.10 9.30h1.87v1.87h-1.87zM25.95 9.30h1.87v1.87h-1.87z\"/><path fill=\"#e0294f\" d=\"M1.90 11.15h1.87v1.87h-1.87zM5.60 11.15h1.87v1.87h-1.87zM11.15 11.15h1.87v1.87h-1.87zM16.70 11.15h1.87v1.87h-1.87zM24.10 11.15h1.87v1.87h-1.87z\"/><path fill=\"#d0103a\" d=\"M1.90 13.00h1.87v1.87h-1.87zM5.60 13.00h1.87v1.87h-1.87zM11.15 13.00h1.87v1.87h-1.87zM16.70 13.00h1.87v1.87h-1.87zM24.10 13.00h1.87v1.87h-1.87zM25.95 13.00h1.87v1.87h-1.87zM27.80 13.00h1.87v1.87h-1.87z\"/></g></g><g class=\"a-bot\"><g fill=\"#0b0710\"><path d=\"M2.60 17.75h1.87v1.87h-1.87zM6.30 17.75h1.87v1.87h-1.87zM10.00 17.75h1.87v1.87h-1.87zM13.70 17.75h1.87v1.87h-1.87zM17.40 17.75h1.87v1.87h-1.87zM19.25 17.75h1.87v1.87h-1.87zM21.10 17.75h1.87v1.87h-1.87zM24.80 17.75h1.87v1.87h-1.87zM26.65 17.75h1.87v1.87h-1.87zM28.50 17.75h1.87v1.87h-1.87zM2.60 19.60h1.87v1.87h-1.87zM6.30 19.60h1.87v1.87h-1.87zM10.00 19.60h1.87v1.87h-1.87zM13.70 19.60h1.87v1.87h-1.87zM17.40 19.60h1.87v1.87h-1.87zM21.10 19.60h1.87v1.87h-1.87zM24.80 19.60h1.87v1.87h-1.87zM2.60 21.45h1.87v1.87h-1.87zM4.45 21.45h1.87v1.87h-1.87zM6.30 21.45h1.87v1.87h-1.87zM11.85 21.45h1.87v1.87h-1.87zM17.40 21.45h1.87v1.87h-1.87zM19.25 21.45h1.87v1.87h-1.87zM21.10 21.45h1.87v1.87h-1.87zM24.80 21.45h1.87v1.87h-1.87zM26.65 21.45h1.87v1.87h-1.87zM2.60 23.30h1.87v1.87h-1.87zM6.30 23.30h1.87v1.87h-1.87zM11.85 23.30h1.87v1.87h-1.87zM17.40 23.30h1.87v1.87h-1.87zM24.80 23.30h1.87v1.87h-1.87zM2.60 25.15h1.87v1.87h-1.87zM6.30 25.15h1.87v1.87h-1.87zM11.85 25.15h1.87v1.87h-1.87zM17.40 25.15h1.87v1.87h-1.87zM24.80 25.15h1.87v1.87h-1.87zM26.65 25.15h1.87v1.87h-1.87zM28.50 25.15h1.87v1.87h-1.87z\"/></g><g class=\"a-c1\"><path fill=\"#ff9ab2\" d=\"M1.90 17.05h1.87v1.87h-1.87zM5.60 17.05h1.87v1.87h-1.87zM9.30 17.05h1.87v1.87h-1.87zM13.00 17.05h1.87v1.87h-1.87zM16.70 17.05h1.87v1.87h-1.87zM18.55 17.05h1.87v1.87h-1.87zM20.40 17.05h1.87v1.87h-1.87zM24.10 17.05h1.87v1.87h-1.87zM25.95 17.05h1.87v1.87h-1.87zM27.80 17.05h1.87v1.87h-1.87z\"/><path fill=\"#ff6f8f\" d=\"M1.90 18.90h1.87v1.87h-1.87zM5.60 18.90h1.87v1.87h-1.87zM9.30 18.90h1.87v1.87h-1.87zM13.00 18.90h1.87v1.87h-1.87zM16.70 18.90h1.87v1.87h-1.87zM20.40 18.90h1.87v1.87h-1.87zM24.10 18.90h1.87v1.87h-1.87z\"/><path fill=\"#f24a6c\" d=\"M1.90 20.75h1.87v1.87h-1.87zM3.75 20.75h1.87v1.87h-1.87zM5.60 20.75h1.87v1.87h-1.87zM11.15 20.75h1.87v1.87h-1.87zM16.70 20.75h1.87v1.87h-1.87zM18.55 20.75h1.87v1.87h-1.87zM20.40 20.75h1.87v1.87h-1.87zM24.10 20.75h1.87v1.87h-1.87zM25.95 20.75h1.87v1.87h-1.87z\"/><path fill=\"#e0294f\" d=\"M1.90 22.60h1.87v1.87h-1.87zM5.60 22.60h1.87v1.87h-1.87zM11.15 22.60h1.87v1.87h-1.87zM16.70 22.60h1.87v1.87h-1.87zM24.10 22.60h1.87v1.87h-1.87z\"/><path fill=\"#d0103a\" d=\"M1.90 24.45h1.87v1.87h-1.87zM5.60 24.45h1.87v1.87h-1.87zM11.15 24.45h1.87v1.87h-1.87zM16.70 24.45h1.87v1.87h-1.87zM24.10 24.45h1.87v1.87h-1.87zM25.95 24.45h1.87v1.87h-1.87zM27.80 24.45h1.87v1.87h-1.87z\"/></g><g class=\"a-c2\"><path fill=\"#b8f4ff\" d=\"M1.90 17.05h1.87v1.87h-1.87zM5.60 17.05h1.87v1.87h-1.87zM9.30 17.05h1.87v1.87h-1.87zM13.00 17.05h1.87v1.87h-1.87zM16.70 17.05h1.87v1.87h-1.87zM18.55 17.05h1.87v1.87h-1.87zM20.40 17.05h1.87v1.87h-1.87zM24.10 17.05h1.87v1.87h-1.87zM25.95 17.05h1.87v1.87h-1.87zM27.80 17.05h1.87v1.87h-1.87z\"/><path fill=\"#8fdcff\" d=\"M1.90 18.90h1.87v1.87h-1.87zM5.60 18.90h1.87v1.87h-1.87zM9.30 18.90h1.87v1.87h-1.87zM13.00 18.90h1.87v1.87h-1.87zM16.70 18.90h1.87v1.87h-1.87zM20.40 18.90h1.87v1.87h-1.87zM24.10 18.90h1.87v1.87h-1.87z\"/><path fill=\"#64bfff\" d=\"M1.90 20.75h1.87v1.87h-1.87zM3.75 20.75h1.87v1.87h-1.87zM5.60 20.75h1.87v1.87h-1.87zM11.15 20.75h1.87v1.87h-1.87zM16.70 20.75h1.87v1.87h-1.87zM18.55 20.75h1.87v1.87h-1.87zM20.40 20.75h1.87v1.87h-1.87zM24.10 20.75h1.87v1.87h-1.87zM25.95 20.75h1.87v1.87h-1.87z\"/><path fill=\"#3fa2ff\" d=\"M1.90 22.60h1.87v1.87h-1.87zM5.60 22.60h1.87v1.87h-1.87zM11.15 22.60h1.87v1.87h-1.87zM16.70 22.60h1.87v1.87h-1.87zM24.10 22.60h1.87v1.87h-1.87z\"/><path fill=\"#2a8cff\" d=\"M1.90 24.45h1.87v1.87h-1.87zM5.60 24.45h1.87v1.87h-1.87zM11.15 24.45h1.87v1.87h-1.87zM16.70 24.45h1.87v1.87h-1.87zM24.10 24.45h1.87v1.87h-1.87zM25.95 24.45h1.87v1.87h-1.87zM27.80 24.45h1.87v1.87h-1.87z\"/></g></g></g><g class=\"a-spark\"><path d=\"M29.4 2.2l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z\" fill=\"#ffe27a\"/><path d=\"M2 28.2l.4 1 1 .4-1 .4-.4 1-.4-1-1-.4 1-.4z\" fill=\"#7ee8ff\"/></g>"; } },
    hero: { label: '', svg: null }
  };
  // Which reactions lead the picker for each kind of moment.
  var RX_ORDER = {
    cleared: ['ss', 'fire', 'medal', 'strong', 'love', 'jaw', 'sweat', 'letsgo', 'bump', 'sabers', 'salt', 'hero', 'lol', 'popcorn', 'cry','broken', 'rage', 'mud', 'rip', 'hype'],
    escaped: ['medal', 'letsgo', 'bump', 'love', 'fire', 'strong', 'jaw', 'hero', 'sabers', 'salt', 'cry','broken', 'rage', 'ss', 'popcorn', 'sweat', 'lol', 'mud', 'rip', 'hype'],
    bad: ['mud', 'cry','broken', 'rip', 'rage', 'lol', 'popcorn', 'salt', 'sweat', 'bump', 'jaw', 'hero', 'love', 'strong', 'fire', 'letsgo', 'sabers', 'medal', 'ss', 'hype'],
    good: ['fire', 'jaw', 'strong', 'love', 'sabers', 'letsgo', 'bump', 'salt', 'sweat', 'popcorn', 'hero', 'medal', 'lol', 'rage', 'ss', 'cry','broken', 'mud', 'rip', 'hype'],
    other: ['letsgo', 'bump', 'hype', 'love', 'lol', 'popcorn', 'hero', 'fire', 'jaw', 'strong', 'sweat', 'medal', 'sabers', 'salt', 'rage', 'cry','broken', 'mud', 'rip', 'ss']
  };
  // Stuck! follows the theme: the theme's own character stuck in its back-to-start spot, sinking and struggling
  // like the mud pit pig (which stays for the mud pit). The theme's `stuck` in content.js picks the drawing.
  var MOUND = 'M1 25.4Q1.6 22.6 4.6 22.8Q6.6 21.4 9 22.6Q11.4 21.8 13 23Q16 22 19 23Q21 21.8 23.2 22.8Q25.6 21.6 27.6 22.8Q30.6 22.8 31 25.4Q31 31 16 31Q1 31 1 25.4Z';
  var SOFT = 'M1 25.6Q2 21.4 7 21.8Q10 19.6 14 21Q17.6 19.4 21.4 21Q25.6 19.8 28.4 22.6Q31 23.4 31 25.6Q31 31 16 31Q1 31 1 25.6Z';
  function stuckHero(t, base) { var taco = t && t.hero === 'taco'; return '<g class="a-sink"><g transform="translate(16 ' + (base + (taco ? -4.5 : 0)) + ') scale(' + (taco ? 0.38 : 0.34) + ')">' + R.hero(0, 0, 1, t) + '</g></g>'; }
  function stuckGround(d, fill, stroke, extra) { return '<path class="a-ground" d="' + d + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width=".8" stroke-linejoin="round"/>' + (extra || ''); }
  function stuckStone(snow) { return '<path d="M21 5h6.4a3.2 3.2 0 0 1 3.2 3.2V21H17.8V8.2A3.2 3.2 0 0 1 21 5z" fill="#9aa0a3" stroke="#2c3134" stroke-width="1"/><path d="M24.2 8.6v6M21.8 10.8h4.8" stroke="#5d6366" stroke-width="1.2" stroke-linecap="round"/>' + (snow ? '<path d="M18.4 6.6q5.8-2.6 11.6 0 .4.8.6 1.6-6-1.2-12.8 0z" fill="#fff"/>' : ''); }
  function stuckFlakes() { return '<g class="a-flk" fill="#fff"><circle cx="4" cy="6" r=".8"/><circle cx="9" cy="3.4" r=".6"/><circle cx="28" cy="2.6" r=".6"/><circle cx="3" cy="14" r=".5"/></g>'; }
  var STUCK = {
    grave: function (t) { return stuckStone() + '<ellipse cx="14" cy="24" rx="12" ry="4" fill="#120d08"/>' + stuckHero(t, 19) + stuckGround(MOUND, '#5a3b22', '#2a1a0c', '<path d="M5 25.2Q9 24 12.6 25M20 24.8Q24 24.2 27.2 25.4" stroke="#7a5233" stroke-width=".8" fill="none" stroke-linecap="round"/>'); },
    snowgrave: function (t) { return stuckStone(1) + '<ellipse cx="14" cy="24" rx="12" ry="4" fill="#1b2433"/>' + stuckHero(t, 19) + stuckGround(SOFT, '#f4f8ff', '#8fa6c4') + stuckFlakes(); },
    snowdrift: function (t) { return stuckHero(t, 18) + stuckGround(SOFT, '#f4f8ff', '#8fa6c4', '<path d="M6 25.6Q9 24.4 12 25.4M19 25.2Q22.6 24 26 25.4" stroke="#c9d7ea" stroke-width=".9" fill="none" stroke-linecap="round"/>') + stuckFlakes(); },
    sand: function (t) { return stuckHero(t, 18) + stuckGround(SOFT, '#f2d28a', '#b08a3e', '<circle cx="8" cy="26.6" r=".6" fill="#c9a352"/><circle cx="13" cy="28.4" r=".5" fill="#c9a352"/><circle cx="21" cy="27.6" r=".6" fill="#c9a352"/>') + '<path d="M24.6 16.4h4.8l-.9 5h-3z" fill="#ff5b6b" stroke="#8a1d28" stroke-width=".7" stroke-linejoin="round"/><path d="M25 16.4q2.4-2.8 4.8 0" fill="none" stroke="#8a1d28" stroke-width=".7"/>'; },
    rabbithole: function (t) { return '<ellipse cx="16" cy="23.6" rx="10.5" ry="3.8" fill="#1a1208"/>' + stuckHero(t, 20) + stuckGround('M1 25.4Q1.4 22.6 4.6 22.6Q7 22.4 8.4 23.6Q12 25.6 16 25.6T23.6 23.6Q25 22.4 27.4 22.6Q30.6 22.6 31 25.4Q31 31 16 31Q1 31 1 25.4Z', '#6cbf4a', '#2e6b1d', '<path d="M4 23l.6-2.4.8 2M27.4 23l.6-2.6.8 2.2M9 27.6l.5-2 .7 1.8M21 27.8l.5-2 .7 1.8" stroke="#2e6b1d" stroke-width=".8" fill="none" stroke-linecap="round"/><circle cx="26" cy="28" r="1.3" fill="#ffd34d"/><circle cx="26" cy="28" r=".55" fill="#e8822a"/>'); },
    letters: function (t) {
      var ball = function (x, y, r) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="#fff4f6" stroke="#c0607a" stroke-width=".7"/><path d="M' + (x - r * 0.6) + ' ' + (y - r * 0.1) + 'l' + (r * 0.5) + ' ' + (r * 0.4) + ' ' + (r * 0.3) + ' ' + (-r * 0.6) + ' ' + (r * 0.4) + ' ' + (r * 0.5) + '" fill="none" stroke="#e7a3b4" stroke-width=".6"/>'; };
      return stuckHero(t, 18) + '<g class="a-ground">' + ball(4.4, 26.4, 3) + ball(10, 24.4, 3.2) + ball(16.4, 25, 3.3) + ball(22.6, 24.2, 3) + ball(27.8, 26.4, 2.8) + ball(7.4, 29, 2.6) + ball(13.6, 29.2, 2.8) + ball(20, 29, 2.8) + ball(25.6, 29.4, 2.4) + '</g>' +
        '<path class="a-heart" d="M26 7.6c.8-1.6 3-1.2 3 .6 0 1.6-3 3.4-3 3.4s-3-1.8-3-3.4c0-1.8 2.2-2.2 3-.6z" fill="#ff4d6d" stroke="#8a1d33" stroke-width=".6"/>';
    },
    peonies: function (t) {   // rolled down the hill and landed in the flower bed
      var peony = function (x, y, s) { var o = '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><path d="M-4.6 1.4Q-7.4 .4 -7.8 3Q-5.4 4.6 -3 3ZM4.6 1.4Q7.4 .4 7.8 3Q5.4 4.6 3 3Z" fill="#3f8f2c" stroke="#1f4a14" stroke-width=".6"/>'; for (var i = 0; i < 6; i++) o += '<ellipse cx="0" cy="-2.5" rx="2.1" ry="2.6" fill="#e2293c" stroke="#7a0f1c" stroke-width=".55" transform="rotate(' + i * 60 + ')"/>'; return o + '<circle r="1.7" fill="#ffd34d"/></g>'; };
      return stuckHero(t, 18) + stuckGround('M1 26Q3 22 8 23.4Q16 25.4 23 22.6Q28.6 20.6 31 24.4V28Q31 31 28 31H4Q1 31 1 28Z', '#6cbf4a', '#2e6b1d', '<path d="M4.6 26l.5-2 .7 1.8M26.6 25l.5-2.2.7 2" stroke="#2e6b1d" stroke-width=".8" fill="none" stroke-linecap="round"/>') +
        '<g class="a-ground">' + peony(6, 26.6, .82) + peony(14, 28.2, .72) + peony(20.6, 26.8, .66) + peony(27, 27, .84) + '</g>';
    },
    bus: function (t) {
      return '<g class="a-bus"><rect x="16" y="9.4" width="14.6" height="9.4" rx="2" fill="#ffcc33" stroke="#6b4a00" stroke-width=".8"/><rect x="17.6" y="11" width="3" height="3.2" rx=".6" fill="#9fd8ff"/><rect x="21.6" y="11" width="3" height="3.2" rx=".6" fill="#9fd8ff"/><rect x="25.6" y="11" width="3" height="3.2" rx=".6" fill="#9fd8ff"/><circle cx="19.4" cy="19" r="1.6" fill="#222"/><circle cx="27.2" cy="19" r="1.6" fill="#222"/><circle cx="14" cy="16" r="1.2" fill="#bfc6d2" opacity=".8"/><circle cx="12" cy="14.6" r=".9" fill="#bfc6d2" opacity=".6"/></g>' +
        '<g transform="translate(-4.6 2)">' + stuckHero(t, 19) + '</g>' + stuckGround('M1 24.2Q1 22.6 3 22.6H29Q31 22.6 31 24.2V29Q31 31 29 31H3Q1 31 1 29Z', '#3a3f4b', '#1d2027', '<path d="M4 26.8h4M12 26.8h4M20 26.8h4" stroke="#ffd34d" stroke-width="1"/>');
    }
  };
  function stuckIcon(theme, cls) { return '<svg class="' + (cls || 'rx-ico') + ' rx-mud rx-stuck" viewBox="0 0 32 32" aria-hidden="true">' + STUCK[theme.stuck](theme) + '</svg>'; }
  function rxLabel(id, theme) { return id === 'hero' ? (theme && theme.hero === 'taco' ? 'Taco!' : 'Caw!') : (RX[id] ? RX[id].label : ''); }
  function rxIcon(id, theme, cls) {
    if (id === 'hero') return '<svg class="' + (cls || 'rx-ico') + ' rx-hero' + (theme && theme.hero === 'taco' ? ' taco' : '') + '" viewBox="' + (theme && theme.hat === 'flower' ? '-36 -44 72 74' : '-31 -36 62 64') + '" aria-hidden="true"><g class="a-bob">' + R.hero(0, 0, 1, theme) + '</g></svg>';
    if (id === 'mud' && theme && STUCK[theme.stuck]) return stuckIcon(theme, cls);
    if (RX[id] && RX[id].img) return '<img class="' + (cls || 'rx-ico') + ' rx-' + id + '" src="' + RX[id].img + '" alt="" aria-hidden="true" draggable="false" decoding="async">';
    return RX[id] ? '<svg class="' + (cls || 'rx-ico') + ' rx-' + id + '" viewBox="0 0 32 32" aria-hidden="true">' + RX[id].svg() + '</svg>' : '';
  }
  // Which reactions to offer first for a moment. The hummingbird, MSploit, Nic, Road, Lumberjack462 and Beeple are left out on purpose:
  // they're the secret ones, sent by pressing and holding Strong, Fire, Popcorn, Stuck!, Let's go! or Hype! in the picker.
  function rxOrder(e) {
    if (!e) return RX_ORDER.other;
    if (e.t === 'cleared') return RX_ORDER.cleared;
    if (e.t === 'escaped') return RX_ORDER.escaped;
    if (e.t === 'start' || e.t === 'skip' || e.t === 'lost-turn' || e.t === 'gate-closed' || (e.t === 'move' && e.n < 0) || e.t === 'claim-rejected') return RX_ORDER.bad;
    if (e.t === 'pass' || e.t === 'shield-used' || e.t === 'warp' || (e.t === 'move' && e.n > 0) || e.t === 'weekly' || e.t === 'lifeline-back') return RX_ORDER.good;
    if (e.t === 'mission') return RX_ORDER.cleared;
    return RX_ORDER.other;
  }
  // One event's reactions as { id: [player ids] }, with old emoji reactions folded in.
  function rxCounts(r) {
    var out = {}, L = E.LEGACY_REACTIONS || {};
    Object.keys(r || {}).forEach(function (k) {
      var id = E.REACTIONS.indexOf(k) >= 0 ? k : L[k]; if (!id) return;
      (r[k] || []).forEach(function (q) { out[id] = out[id] || []; if (out[id].indexOf(q) < 0) out[id].push(q); });
    });
    return out;
  }

  root.CGFx = { nightAt: nightAt, moonPhase: moonPhase, STUCK_SPOTS: Object.keys(STUCK).concat('mud'), rxIcon: rxIcon, rxLabel: rxLabel, rxOrder: rxOrder, rxCounts: rxCounts, Camera: Camera, fx: fx, grade: grade, badgeList: badgeList, BADGES: BADGES, BADGE_BY: BADGE_BY, badgesFor: badgesFor, flair: flair, rivals: rivals, shareCard: shareCard, eggLine: eggLine, eggLines: eggLines, eggContext: eggContext, DIZZY: DIZZY, LEGEND: LEGEND, still: still };
})(typeof globalThis !== 'undefined' ? globalThis : this);
