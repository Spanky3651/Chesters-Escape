/*
 * Chester's Escape - board renderer (SVG). Shared by the game and the designer.
 * CGRender.board(board, theme, opts) returns an SVG string.
 * CGRender.placeTokens(svgEl, state, theme, opts) positions player tokens.
 */
(function (root) {
  'use strict';
  var C = root.CGContent;

  // A card's art: an emoji, or a picture (an image path in the game, a data URL from the card editor).
  function isImg(s) { return /^(data:image\/(png|jpeg|webp);|img\/|https:\/\/)/.test(String(s || '')); }
  function cardArt(art) { return isImg(art) ? '<img class="cart-img" src="' + esc(art) + '" alt="">' : esc(art); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function rnd(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  // ---- decorations -----------------------------------------------------------
  function tombstone(x, y, s, v, pal) {
    var w = 30 * s, h = 38 * s, o = '';
    o += '<g transform="translate(' + x + ',' + y + ')" opacity=".95">';
    o += '<ellipse cx="0" cy="' + (h * .5) + '" rx="' + (w * .7) + '" ry="' + (6 * s) + '" fill="#000" opacity=".25"/>';
    if (v === 0) o += '<path d="M' + (-w / 2) + ',' + (h / 2) + ' V' + (-h / 6) + ' A' + (w / 2) + ',' + (w / 2) + ' 0 0 1 ' + (w / 2) + ',' + (-h / 6) + ' V' + (h / 2) + ' Z" fill="url(#gStone)" stroke="' + pal.stoneDark + '" stroke-width="1.5"/>';
    else if (v === 1) o += '<path d="M' + (-5 * s) + ',' + (h / 2) + ' V' + (-h * .1) + ' H' + (-14 * s) + ' V' + (-h * .3) + ' H' + (-5 * s) + ' V' + (-h * .55) + ' H' + (5 * s) + ' V' + (-h * .3) + ' H' + (14 * s) + ' V' + (-h * .1) + ' H' + (5 * s) + ' V' + (h / 2) + ' Z" fill="url(#gStone)" stroke="' + pal.stoneDark + '" stroke-width="1.5"/>';
    else o += '<path d="M' + (-w / 2) + ',' + (h / 2) + ' V' + (-h * .25) + ' L0,' + (-h * .55) + ' L' + (w / 2) + ',' + (-h * .25) + ' V' + (h / 2) + ' Z" fill="url(#gStone)" stroke="' + pal.stoneDark + '" stroke-width="1.5"/>';
    if (v !== 1) o += '<text x="0" y="' + (2 * s) + '" text-anchor="middle" font-size="' + (8 * s) + '" font-weight="700" fill="' + pal.stoneDark + '" font-family="Georgia,serif">RIP</text>';
    o += '</g>';
    return o;
  }
  // A grey headstone with a cap of snow, for the Christmas board's snowy cemetery.
  function snowyGrave(x, y, s, v, pal) {
    var h = 38 * s, w = 30 * s, top = v === 1 ? -h * .55 : v === 0 ? -h / 6 - w / 2 : -h * .55;
    var cap = '<path d="M' + (-w * .42) + ',' + (top + 6 * s) + ' Q0,' + (top - 7 * s) + ' ' + (w * .42) + ',' + (top + 6 * s) + ' Q0,' + (top + 1 * s) + ' ' + (-w * .42) + ',' + (top + 6 * s) + 'Z" fill="#fff" stroke="#c9dbe8" stroke-width="1"/>';
    return tombstone(x, y, s, v, pal).replace(/url\(#gStone\)/g, 'url(#gGrave)').replace(/<\/g>$/, cap + '</g>');
  }
  function deadTree(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')" stroke="#1b1f17" stroke-linecap="round" fill="none">';
    o += '<ellipse cx="0" cy="4" rx="46" ry="12" fill="#000" opacity=".28" stroke="none"/>';
    o += '<path d="M0,0 C-2,-30 4,-55 -2,-80" stroke-width="12"/>';
    o += '<path d="M-1,-48 C-20,-60 -34,-62 -48,-82 M-30,-64 C-36,-70 -34,-80 -40,-90 M1,-62 C18,-72 30,-74 44,-96 M28,-77 C38,-80 46,-78 56,-84 M-2,-80 C-8,-96 2,-104 -4,-118 M-2,-84 C10,-94 16,-102 14,-114" stroke-width="5"/>';
    o += '<path d="M-48,-82 l-8,-6 M44,-96 l4,-10 M-40,-90 l-10,-2 M14,-114 l6,-6" stroke-width="3"/>';
    o += '</g>';
    return o;
  }
  function bush(x, y, s, col) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="14" rx="26" ry="7" fill="#000" opacity=".25"/>';
    [[-14, 2, 13], [0, -6, 16], [14, 3, 12], [-4, 8, 12], [8, 9, 11]].forEach(function (c) { o += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + c[2] + '" fill="' + col + '"/>'; });
    o += '<circle cx="-4" cy="-10" r="6" fill="#fff" opacity=".07"/></g>';
    return o;
  }
  function pine(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="6" rx="26" ry="7" fill="#24384a" opacity=".18"/>';
    o += '<rect x="-4" y="-6" width="8" height="12" fill="#6b4a2b"/>';
    o += '<path d="M0,-70 L22,-34 H12 L28,-8 H-28 L-12,-34 H-22 Z" fill="#1f5a3a"/>';
    o += '<path d="M0,-70 L10,-54 L4,-56 L0,-50 L-5,-56 L-10,-54 Z M-14,-34 L-6,-30 L0,-36 L7,-30 L14,-34 L10,-40 L-10,-40 Z" fill="#fff" opacity=".9"/>';
    o += '<circle cx="-8" cy="-20" r="2.6" fill="#d7263d"/><circle cx="10" cy="-26" r="2.6" fill="#f4c542"/><circle cx="2" cy="-46" r="2.4" fill="#d7263d"/></g>';
    return o;
  }
  // A snowy pine with no ornaments, for the plain winter look.
  function plainPine(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="6" rx="26" ry="7" fill="#24384a" opacity=".18"/>';
    o += '<rect x="-4" y="-6" width="8" height="12" fill="#6b4a2b"/>';
    o += '<path d="M0,-70 L22,-34 H12 L28,-8 H-28 L-12,-34 H-22 Z" fill="#1f5a3a"/>';
    o += '<path d="M0,-70 L10,-54 L4,-56 L0,-50 L-5,-56 L-10,-54 Z M-14,-34 L-6,-30 L0,-36 L7,-30 L14,-34 L10,-40 L-10,-40 Z M-24,-10 L-12,-6 L-4,-11 L5,-6 L14,-10 L24,-10 L18,-14 L-18,-14 Z" fill="#fff" opacity=".9"/></g>';
    return o;
  }
  // A lamp post with a warm glow, like the lanterns on LumberJack's cards.
  function lantern(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="4" rx="12" ry="4" fill="#24384a" opacity=".18"/>';
    o += '<circle cx="0" cy="-44" r="16" fill="#ffcf6b" opacity=".28"/>';
    o += '<rect x="-2.2" y="-34" width="4.4" height="38" fill="#2b3440"/><rect x="-6" y="0" width="12" height="4" rx="1.5" fill="#2b3440"/>';
    o += '<path d="M-8,-36 H8 L6,-52 H-6 Z" fill="#ffd27a" stroke="#2b3440" stroke-width="2.2" stroke-linejoin="round"/>';
    o += '<path d="M-9,-52 H9 L0,-60 Z" fill="#2b3440"/><path d="M-10,-53 H10" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></g>';
    return o;
  }
  function present(x, y, s, col) {
    return '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')"><ellipse cx="0" cy="13" rx="17" ry="4" fill="#24384a" opacity=".18"/>' +
      '<rect x="-13" y="-10" width="26" height="22" rx="2" fill="' + col + '"/><rect x="-15" y="-14" width="30" height="7" rx="2" fill="' + col + '" stroke="#000" stroke-opacity=".12"/>' +
      '<rect x="-2.5" y="-14" width="5" height="26" fill="#f4c542"/><path d="M0,-14 C-10,-24 -14,-14 0,-14 C10,-24 14,-14 0,-14" fill="none" stroke="#f4c542" stroke-width="3"/></g>';
  }
  function snowman(x, y, s) {
    return '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')"><ellipse cx="0" cy="18" rx="22" ry="5" fill="#24384a" opacity=".18"/>' +
      '<circle cx="0" cy="4" r="16" fill="#fff" stroke="#c9dbe8"/><circle cx="0" cy="-20" r="11" fill="#fff" stroke="#c9dbe8"/>' +
      '<rect x="-9" y="-38" width="18" height="10" fill="#24384a"/><rect x="-13" y="-29" width="26" height="3" fill="#24384a"/>' +
      '<circle cx="-4" cy="-22" r="1.6" fill="#24384a"/><circle cx="4" cy="-22" r="1.6" fill="#24384a"/><path d="M0,-19 l9,2 -9,2 z" fill="#f08a24"/>' +
      '<path d="M-10,-11 h20" stroke="#d7263d" stroke-width="4" stroke-linecap="round"/></g>';
  }
  // Chester: a small round crow. hat = 'none' | 'santa' | 'beanie' | 'pilgrim'
  function chester(x, y, s, hat) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="30" rx="26" ry="5" fill="#000" opacity=".3"/>';
    o += '<path d="M-6,26 l-4,6 M6,26 l4,6" stroke="#e8a33c" stroke-width="3" stroke-linecap="round"/>';
    o += '<path d="M14,8 C34,10 40,22 30,26 C26,20 20,16 14,14 Z" fill="#16181d"/>';
    o += '<ellipse cx="0" cy="6" rx="22" ry="22" fill="#20232a"/>';
    o += '<path d="M-20,4 C-30,10 -30,22 -18,24 C-16,16 -16,10 -20,4 Z" fill="#16181d"/>';
    o += '<g class="eyes"><circle cx="-7" cy="-2" r="6" fill="#fff"/><circle cx="7" cy="-2" r="6" fill="#fff"/>';
    o += '<circle cx="-6" cy="-1" r="3.2" fill="#111"/><circle cx="8" cy="-1" r="3.2" fill="#111"/><circle cx="-5" cy="-2.4" r="1" fill="#fff"/><circle cx="9" cy="-2.4" r="1" fill="#fff"/></g>';
    o += '<path d="M-5,5 L5,5 L0,13 Z" fill="#f2a33a"/>';
    o += '<ellipse cx="-13" cy="8" rx="4" ry="2.5" fill="#ff7b9c" opacity=".55"/><ellipse cx="13" cy="8" rx="4" ry="2.5" fill="#ff7b9c" opacity=".55"/>';
    o += hatSvg(hat);
    o += '</g>';
    return o;
  }
  function hatSvg(hat) {
    var o = '';
    if (hat === 'santa') o += '<path d="M-15,-14 C-10,-34 10,-40 22,-30 C14,-30 12,-24 15,-14 Z" fill="#d7263d"/><rect x="-17" y="-17" width="34" height="7" rx="3.5" fill="#fff"/><circle cx="23" cy="-30" r="5" fill="#fff"/>';
    if (hat === 'beanie') o += '<path d="M-19,15 C-8,21 8,21 19,15 L19,21 C8,27 -8,27 -19,21 Z" fill="#d7263d"/><path d="M-18,18 C-8,23.5 8,23.5 18,18" fill="none" stroke="#fff" stroke-width="1.8" stroke-dasharray="3 2"/>' +
      '<g transform="rotate(-8 12 20)"><rect x="8" y="19" width="9" height="16" rx="2" fill="#d7263d"/><path d="M8,25 H17 M8,30 H17" stroke="#fff" stroke-width="1.8"/><path d="M9,35 v3 M12.5,35 v3 M16,35 v3" stroke="#d7263d" stroke-width="1.6" stroke-linecap="round"/></g>' +
      '<path d="M-16,-12 C-17,-31 17,-31 16,-12 Z" fill="#d7263d"/><path d="M-12,-24 C-5,-27.5 5,-27.5 12,-24" fill="none" stroke="#fff" stroke-width="3"/>' +
      '<rect x="-17.5" y="-17" width="35" height="7" rx="3.5" fill="#fff"/><path d="M-14,-13.5 H14" stroke="#d7263d" stroke-width="2" stroke-dasharray="2.5 2.5"/><circle cx="0" cy="-31" r="5.5" fill="#fff"/>';
    if (hat === 'pilgrim') o += '<ellipse cx="0" cy="-15" rx="23" ry="4.5" fill="#5a4030" stroke="#1a120c" stroke-width="1.2"/><path d="M-12,-16 L-10,-40 L10,-40 L12,-16 Z" fill="#5a4030" stroke="#1a120c" stroke-width="1.2"/><rect x="-11.4" y="-24" width="22.8" height="6" fill="#1a120c"/><rect x="-4.5" y="-25" width="9" height="8" fill="none" stroke="#f2c046" stroke-width="2"/>';
    if (hat === 'party') o += '<path d="M-10,-14 L0,-35 L10,-14 Z" fill="#f2c046" stroke="#c9921c" stroke-width="1.2" stroke-linejoin="round"/><path d="M-7,-20 L5,-23 M-4,-27 L3,-29" stroke="#ff5a8a" stroke-width="2.4" stroke-linecap="round"/><circle cx="0" cy="-36" r="4" fill="#ff5a8a"/><path d="M-11,-14 h22" stroke="#c9921c" stroke-width="2" stroke-linecap="round"/>';
    // Taco's Lunar New Year: a red blossom with gold stamens and three leaves, like hummingbird's art.
    if (hat === 'flower') o += '<g stroke="#1f4a14" stroke-width="1" stroke-linejoin="round"><path d="M-22,-17 Q-31,-21 -36,-12 Q-27,-8 -22,-13 Z" fill="#6cbf3a"/><path d="M-9,-28 Q-7,-39 3,-42 Q4,-31 -4,-25 Z" fill="#6cbf3a"/><path d="M-5,-23 Q3,-31 13,-26 Q6,-18 -4,-19 Z" fill="#8fd24a"/></g>' +
      '<g transform="translate(-15,-21)">' + [0, 72, 144, 216, 288].map(function (a) { return '<ellipse cx="0" cy="-6.6" rx="5.4" ry="6.2" fill="#e2293c" stroke="#7a0f1c" stroke-width="1" transform="rotate(' + a + ')"/>'; }).join('') +
      '<circle r="3.4" fill="#ff8a3c"/><g fill="#ffd84d"><circle cx="0" cy="-3.6" r="1.2"/><circle cx="3.4" cy="-1.1" r="1.2"/><circle cx="2.1" cy="2.9" r="1.2"/><circle cx="-2.1" cy="2.9" r="1.2"/><circle cx="-3.4" cy="-1.1" r="1.2"/></g></g>';
    if (hat === 'witch') o += '<ellipse cx="0" cy="-15" rx="24" ry="4.5" fill="#2d2a5a" stroke="#15132e" stroke-width="1.2"/><path d="M-12,-16 C-8,-28 -2,-38 6,-44 C10,-46 14,-43 12,-40 C8,-40 6,-34 8,-28 L12,-16 Z" fill="#2d2a5a" stroke="#15132e" stroke-width="1.2" stroke-linejoin="round"/><rect x="-11" y="-22" width="22" height="5" fill="#ff8a2b"/><rect x="-3.5" y="-23" width="7" height="7" fill="none" stroke="#f2c046" stroke-width="1.6"/>';
    if (hat === 'bunny') o += '<g stroke="#e4d8e2" stroke-width="1.2"><ellipse cx="-9" cy="-27" rx="5.5" ry="12" transform="rotate(-14 -9 -27)" fill="#fff"/><ellipse cx="9" cy="-27" rx="5.5" ry="12" transform="rotate(14 9 -27)" fill="#fff"/></g><ellipse cx="-9" cy="-27" rx="2.8" ry="8" transform="rotate(-14 -9 -27)" fill="#ff9fb8"/><ellipse cx="9" cy="-27" rx="2.8" ry="8" transform="rotate(14 9 -27)" fill="#ff9fb8"/><path d="M-16,-15 Q0,-24 16,-15" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>';
    if (hat === 'heart') o += '<g transform="translate(16,-26) rotate(14)"><path d="M0,9 C-12,0 -12,-9 -6,-9 C-2.5,-9 0,-6.5 0,-4 C0,-6.5 2.5,-9 6,-9 C12,-9 12,0 0,9 Z" fill="#ff4d6d" stroke="#c9184a" stroke-width="1.2"/></g>';
    return o;
  }
  // Taco: the Beaters mascot, a smiling taco shell with the fillings peeking over the top.
  var TACO_FILL = null;
  function tacoFill() {
    if (TACO_FILL) return TACO_FILL;
    var cy = 27, f = function (n) { return (+n).toFixed(2); };
    var pt = function (deg, r) { var a = deg * Math.PI / 180; return [Math.cos(a) * r, cy + Math.sin(a) * r]; };
    var seed = 11, rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    var at = function (deg, r, rot, body) { var q = pt(deg, r); return '<g transform="translate(' + f(q[0]) + ',' + f(q[1]) + ') rotate(' + f(rot) + ')">' + body + '</g>'; };
    var o = '';
    // a green mound behind everything so the toppings read as one pile
    var d = '';
    for (var a1 = 188, i = 0; a1 <= 352; a1 += 4, i++) { var q1 = pt(a1, (i % 2 ? 31.5 : 33.5) + rnd() * 1.2); d += (i ? 'L' : 'M') + f(q1[0]) + ',' + f(q1[1]); }
    for (var a2 = 352; a2 >= 188; a2 -= 8) { var q2 = pt(a2, 24); d += 'L' + f(q2[0]) + ',' + f(q2[1]); }
    o += '<path d="' + d + 'Z" fill="#2f7d22"/>';
    // lettuce leaves, pointing out from the rim, in two greens
    var LEAF = 'M0,-5.2 Q2.6,-1.2 .4,4.2 Q0,4.6 -.4,4.2 Q-2.6,-1.2 0,-5.2Z';
    for (var l = 0; l < 26; l++) {
      var a3 = 192 + l * 6.2 + rnd() * 3, r3 = 30 + rnd() * 2.2;
      o += at(a3, r3, a3 + 90 + (rnd() - .5) * 50, '<path d="' + LEAF + '" fill="' + (l % 3 === 0 ? '#7fd14f' : l % 3 === 1 ? '#5fb83a' : '#4aa32f') + '" transform="scale(' + f(1.05 + rnd() * .35) + ')"/>');
    }
    for (var sh = 0; sh < 9; sh++) { var a4 = 200 + sh * 17 + rnd() * 6; o += at(a4, 31 + rnd() * 1.5, a4 + 90 + (rnd() - .5) * 60, '<path d="M-2.6,0 L2.6,0" stroke="#b8f08a" stroke-width=".8" stroke-linecap="round"/>'); }
    // meat spilling out low at both ends, in front of the lettuce
    [[188, 1], [352, -1]].forEach(function (m) {
      for (var k = 0; k < 7; k++) o += at(m[0] + m[1] * (k * 2.6), 27 + (k % 3) * 1.6 + rnd(), rnd() * 90, '<path d="M-2.4,-1.4 L.6,-2.3 2.5,-.2 1.4,2 -1.9,1.6Z" fill="' + (k % 2 ? '#8a4b22' : '#6e3a18') + '" stroke="#4e260e" stroke-width=".35" transform="scale(1.35)"/>');
    });
    // diced tomato, red and orange pepper strips, a little cheese
    for (var t = 0; t < 9; t++) {
      var a5 = 197 + t * 17.5 + rnd() * 6;
      o += at(a5, 30.5 + rnd() * 2.4, rnd() * 90, '<rect x="-2" y="-1.6" width="4" height="3.2" rx=".7" fill="#e0412b" stroke="#a82314" stroke-width=".45"/><rect x="-1" y="-.9" width="1.1" height=".7" rx=".3" fill="#ff9b85" opacity=".85"/>');
    }
    for (var s2 = 0; s2 < 6; s2++) {
      var a6 = 206 + s2 * 25 + rnd() * 8, col = s2 % 3 === 2 ? '#f29a2e' : '#d6331f';
      o += at(a6, 32 + rnd() * 1.2, a6 + 90 + (rnd() - .5) * 80, '<rect x="-3.4" y="-.7" width="6.8" height="1.4" rx=".7" fill="' + col + '"/>');
    }
    for (var c = 0; c < 6; c++) { var a7 = 215 + c * 22 + rnd() * 8; o += at(a7, 30 + rnd() * 2, rnd() * 180, '<rect x="-1.8" y="-.45" width="3.6" height=".9" rx=".45" fill="#ffd34d"/>'); }
    return (TACO_FILL = o);
  }
  function taco(x, y, s, hat) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')"><g class="taco-move">';
    o += '<ellipse cx="0" cy="29" rx="29" ry="5" fill="#000" opacity=".28"/>';
    // fillings along the top edge of the shell, drawn like hummingbird's art: meat at the ends,
    // shredded lettuce, tomato chunks and pepper strips (no round toppings)
    o += tacoFill();
    o += '<path d="M-28,27 A28,27 0 0 1 28,27 Z" fill="#f6c64a" stroke="#d48f1c" stroke-width="2" stroke-linejoin="round"/>';
    o += '<path d="M-20,12 A21,20 0 0 1 2,-0.5" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>';
    o += '<circle cx="-16" cy="20" r="1.2" fill="#d48f1c" opacity=".6"/><circle cx="18" cy="21" r="1.2" fill="#d48f1c" opacity=".6"/><circle cx="10" cy="4" r="1.1" fill="#d48f1c" opacity=".55"/><circle cx="-6" cy="5" r="1.1" fill="#d48f1c" opacity=".55"/>';
    o += '<path d="M-12,13 q4,-5 8,0 M4,13 q4,-5 8,0" fill="none" stroke="#3a2410" stroke-width="2.4" stroke-linecap="round"/>';
    o += '<path d="M-4,18 q4,4.5 8,0" fill="none" stroke="#3a2410" stroke-width="2.2" stroke-linecap="round"/>';
    o += '<ellipse cx="-16" cy="18" rx="4" ry="2.4" fill="#ff7b9c" opacity=".6"/><ellipse cx="16" cy="18" rx="4" ry="2.4" fill="#ff7b9c" opacity=".6"/>';
    if (hat === 'shades') o += '<g fill="#1a1a1a"><rect x="-15" y="6.5" width="12" height="8.5" rx="3.5"/><rect x="3" y="6.5" width="12" height="8.5" rx="3.5"/></g><path d="M-3,9 h6 M-15,9 l-9,-3 M15,9 l9,-3" stroke="#1a1a1a" stroke-width="1.8" stroke-linecap="round"/><path d="M-12,8.5 l3,0 M6,8.5 l3,0" stroke="#fff" stroke-opacity=".8" stroke-width="1.6" stroke-linecap="round"/>';
    else if (hat && hat !== 'none') o += '<g transform="translate(2,4) rotate(8)">' + hatSvg(hat) + '</g>';
    o += '</g></g>';
    return o;
  }
  // Browser tab icon for a theme: the theme's character, cropped close, in that theme's hat.
  function faviconSvg(theme) {
    var taco = theme.hero === 'taco', hat = hatFor(theme);
    var vb = hat === 'flower' ? '-36 -41 72 72' : taco ? '-31 -30 62 62' : hat !== 'none' ? '-27 -32 54 54' : '-25 -21 50 50';
    var n = vb.split(' ').map(Number);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vb + '"><rect x="' + n[0] + '" y="' + n[1] + '" width="' + n[2] + '" height="' + n[3] + '" rx="' + (n[2] * .22) + '" fill="' + (theme.favBg || (taco ? '#2a1a0e' : '#f2a33a')) + '"/>' + hero(0, taco ? 2 : 0, 1, theme) + '</svg>';
  }
  function setFavicon(theme) {
    if (typeof document === 'undefined') return;
    var href = 'data:image/svg+xml,' + encodeURIComponent(theme ? faviconSvg(theme) : BSG_ICON);
    var link = document.querySelector('link[rel="icon"]');
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
    if (link.getAttribute('href') !== href) { link.type = 'image/svg+xml'; link.href = href; }
  }
  // The shared icon (sign-in, game picker, between games): the Beat Saber Games logo.
  var BSG_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="f" cx=".3" cy=".25" r=".9"><stop offset="0" stop-color="#12151d"/><stop offset="1" stop-color="#000"/></radialGradient></defs><rect width="64" height="64" rx="12" fill="url(#f)"/><g transform="rotate(-9 22 34)"><rect x="8" y="20" width="27" height="27" rx="6" fill="#ff2740"/><path d="M13.5 26.5 L30.5 26.5 L22 34.5 Z" fill="#ffffff" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></g><g transform="rotate(11 42 31)"><rect x="29" y="17" width="27" height="27" rx="6" fill="#2f7bff" stroke="#08090c" stroke-width="2.6"/><circle cx="36.5" cy="24.5" r="2.4" fill="#ffffff"/><circle cx="48.5" cy="24.5" r="2.4" fill="#ffffff"/><circle cx="36.5" cy="36.5" r="2.4" fill="#ffffff"/><circle cx="48.5" cy="36.5" r="2.4" fill="#ffffff"/></g></svg>';
  // The orange d4 showing a 4 (How it works, the roll).
  var DIE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 6 L94 84 Q96 90 90 90 L10 90 Q4 90 6 84 Z" fill="#9a4a12"/><path d="M50 6 L50 90 L10 90 Q4 90 6 84 Z" fill="#e8822a"/><path d="M50 6 L94 84 Q96 90 90 90 L50 90 Z" fill="#ffb347"/><text x="50" y="80" text-anchor="middle" font-family="Arial Black,Arial" font-weight="900" font-size="40" fill="#1a0f00">4</text></svg>';

  // The theme's main character: Chester, or Taco on the Beaters themes.
  function hero(x, y, s, theme) { return theme && theme.hero === 'taco' ? taco(x, y, s, hatFor(theme)) : chester(x, y, s, theme ? hatFor(theme) : 'none'); }
  // The hero beside the game's name (viewBox -36 -42 72 80). Themes listed here use the hero from their board art, so the two match.
  var ART_MARK = { 'taco-newyear': 1 };
  function mark(theme) {
    var a = theme && ART_MARK[theme.id] && theme.artHero;
    return a ? '<image href="' + esc(a.src) + '" x="-36" y="-34" width="72" height="' + (72 * a.h / a.w).toFixed(1) + '"/>' : hero(0, 0, 1, theme);
  }


  // ---- Thanksgiving farm art --------------------------------------------------
  function pumpkin(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="13" rx="22" ry="5" fill="#5a3616" opacity=".25"/>';
    o += '<ellipse cx="-9" cy="2" rx="11" ry="12" fill="#d9661f"/><ellipse cx="9" cy="2" rx="11" ry="12" fill="#d9661f"/>';
    o += '<ellipse cx="0" cy="2" rx="10" ry="13" fill="#ea7a2c" stroke="#b4501a" stroke-width="1"/>';
    o += '<path d="M-9,-9 Q-12,2 -9,13 M9,-9 Q12,2 9,13" stroke="#b4501a" stroke-width="1" fill="none"/>';
    o += '<path d="M-1,-10 q-1,-6 3,-9" stroke="#5a3a1a" stroke-width="3.2" stroke-linecap="round" fill="none"/>';
    o += '<path d="M2,-12 q8,-6 12,0 q-7,3 -12,0" fill="#4f8a2b"/>';
    o += '<ellipse cx="-4" cy="-4" rx="3" ry="5" fill="#fff" opacity=".18"/></g>';
    return o;
  }
  function hayBale(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="14" rx="28" ry="6" fill="#5a3616" opacity=".25"/>';
    o += '<rect x="-24" y="-12" width="48" height="26" rx="6" fill="#e3b955" stroke="#a87a26" stroke-width="1.5"/>';
    o += '<path d="M-20,-5 h14 M-2,-5 h18 M-18,3 h10 M0,3 h20 M-20,9 h16" stroke="#b98b2e" stroke-width="1.3" stroke-linecap="round"/>';
    o += '<path d="M-10,-12 v26 M10,-12 v26" stroke="#8a4a1a" stroke-width="2.4"/>';
    o += '<path d="M-24,-6 l-4,-2 M24,-4 l4,-3 M-22,10 l-4,2" stroke="#e3b955" stroke-width="1.5" stroke-linecap="round"/></g>';
    return o;
  }
  function cornShock(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="8" rx="22" ry="5" fill="#5a3616" opacity=".25"/>';
    o += '<path d="M-16,8 L-3,-44 L0,-50 L3,-44 L16,8 Z" fill="#cfa24a" stroke="#9a7426" stroke-width="1.2"/>';
    o += '<path d="M-10,8 L-1,-44 M-4,8 L0,-46 M3,8 L1,-44 M9,8 L2,-42" stroke="#9a7426" stroke-width="1" fill="none"/>';
    o += '<path d="M-3,-44 C-14,-52 -20,-50 -24,-58 M3,-44 C12,-54 18,-52 24,-60 M-1,-40 C-12,-40 -18,-34 -24,-36" stroke="#b78a34" stroke-width="2.4" fill="none" stroke-linecap="round"/>';
    o += '<rect x="-9" y="-22" width="18" height="5" rx="2" fill="#8a4a1a"/>';
    o += '<ellipse cx="12" cy="0" rx="4" ry="9" fill="#f2c046" stroke="#c6922a" transform="rotate(18 12 0)"/></g>';
    return o;
  }
  function autumnTree(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="4" rx="48" ry="12" fill="#5a3616" opacity=".25"/>';
    o += '<path d="M-6,4 C-4,-24 -8,-40 -2,-60 L4,-60 C8,-40 4,-24 7,4 Z" fill="#6b4422"/>';
    o += '<path d="M0,-40 C-14,-50 -20,-56 -26,-66 M2,-46 C14,-56 20,-62 26,-74" stroke="#6b4422" stroke-width="4" fill="none" stroke-linecap="round"/>';
    [[-26, -76, 22, '#b23a1c'], [4, -96, 26, '#d9661f'], [28, -74, 22, '#e0a31f'], [-6, -66, 22, '#c8521c'], [-18, -98, 18, '#e0a31f'], [22, -100, 16, '#b23a1c']].forEach(function (c) {
      o += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + c[2] + '" fill="' + c[3] + '"/>';
    });
    o += '<circle cx="-6" cy="-104" r="8" fill="#fff" opacity=".12"/></g>';
    return o;
  }
  function scarecrow(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="6" rx="26" ry="6" fill="#5a3616" opacity=".25"/>';
    o += '<rect x="-3" y="-60" width="6" height="66" fill="#6b4422"/><rect x="-34" y="-46" width="68" height="5" fill="#6b4422"/>';
    o += '<path d="M-34,-48 l-6,-3 M-34,-42 l-7,2 M34,-48 l6,-3 M34,-42 l7,2" stroke="#e3b955" stroke-width="2.2" stroke-linecap="round"/>';
    o += '<path d="M-30,-49 H30 V-38 H14 L12,-12 H-12 L-14,-38 H-30 Z" fill="#b23a1c"/>';
    o += '<path d="M-26,-49 V-38 M-16,-49 V-14 M-6,-49 V-12 M6,-49 V-12 M16,-49 V-14 M26,-49 V-38 M-30,-44 H30 M-13,-30 H13 M-12,-20 H12" stroke="#7a2412" stroke-width="1.4" opacity=".7"/>';
    o += '<path d="M-10,-12 l-3,7 M0,-12 v8 M10,-12 l3,7" stroke="#e3b955" stroke-width="2" stroke-linecap="round"/>';
    o += '<circle cx="0" cy="-62" r="12" fill="#d9b77a" stroke="#a8843e" stroke-width="1.2"/>';
    o += '<path d="M-5,-64 l3,3 M-5,-61 l3,-3 M2,-64 l3,3 M2,-61 l3,-3" stroke="#4a2a10" stroke-width="1.4"/><path d="M-5,-56 q5,3 10,0" stroke="#4a2a10" stroke-width="1.3" fill="none"/>';
    o += '<ellipse cx="0" cy="-71" rx="20" ry="4.5" fill="#e3b955" stroke="#a87a26"/><path d="M-10,-72 Q-9,-86 0,-86 Q9,-86 10,-72 Z" fill="#e3b955" stroke="#a87a26"/><rect x="-10" y="-76" width="20" height="3.5" fill="#b23a1c"/></g>';
    return o;
  }
  function turkey(x, y, s) {
    var o = '<g transform="translate(' + x + ',' + y + ') scale(' + s + ')">';
    o += '<ellipse cx="0" cy="18" rx="26" ry="5" fill="#5a3616" opacity=".25"/>';
    ['#7a3d16', '#d9661f', '#e0a31f', '#b23a1c', '#7a3d16'].forEach(function (c, i) {
      var a = -70 + i * 35;
      o += '<ellipse cx="0" cy="-18" rx="8" ry="22" fill="' + c + '" transform="rotate(' + a + ' 0 2)"/>';
    });
    o += '<ellipse cx="0" cy="4" rx="15" ry="14" fill="#6b3a18"/>';
    o += '<circle cx="0" cy="-12" r="8" fill="#8a4f24"/>';
    o += '<circle cx="-3" cy="-14" r="1.7" fill="#111"/><circle cx="3" cy="-14" r="1.7" fill="#111"/>';
    o += '<path d="M-3,-10 L3,-10 L0,-5 Z" fill="#f2c046"/><path d="M1,-7 q4,4 0,9 q-3,-4 0,-9" fill="#d7263d"/>';
    o += '<path d="M-5,17 v5 M5,17 v5" stroke="#e8a33c" stroke-width="2.4" stroke-linecap="round"/></g>';
    return o;
  }
  function heartShape(col) {
    return '<path d="M0,7 C-9,0 -9,-7 -4.5,-7 C-2,-7 0,-5 0,-3 C0,-5 2,-7 4.5,-7 C9,-7 9,0 0,7 Z" fill="' + col + '"/>';
  }
  function leafShape(col) {
    return '<path d="M0,-7 C5,-6 7,-1 6,3 C4,6 1,7 0,8 C-1,7 -4,6 -6,3 C-7,-1 -5,-6 0,-7 Z M0,-6 V9" fill="' + col + '" stroke="#5a3616" stroke-opacity=".45" stroke-width=".8"/>';
  }

  // ---- per-theme look ---------------------------------------------------------
  // Everything the board draws differently per theme lives here, so a new theme is one more entry.
  var LOOKS = {
    cemetery: {
      sky: 'moon', grain: '.35', pseed: 9, fog: true, parts: 'wisps', river: 'water', fence: 'iron', decor: 'graves', seed: 13,
      vignette: ['#000', '.6'], stone: ['#b3b8ba', '#878d90'],
      title: { shadow: '#0c0e0b', ink: '#d9dcd5', stroke: '#3b3f3a', ink2: '#f2a33a', stroke2: '#2b1a05', tagline: '#e4e6df' },
      good: '#3fd04a', bad: '#a78bfa', warpBad: '#ff4b4b',
      card: 'url(#gCard)', cardText: null, task: ['#16171a', '#f2a33a'], plain: ['#1d201b', '#f1f1ea'], exit: ['#0e100d', '#f2a33a']
    },
    christmas: {
      sky: 'snow', grain: '.07', pseed: 5, fog: false, parts: 'snow', river: 'ice', fence: 'candy', decor: 'winter', seed: 21,
      vignette: ['#24384a', '.25'], stone: ['#ffffff', '#dbe8f2'],
      title: { shadow: '#d7263d', ink: '#24384a', stroke: '#fff', ink2: '#d7263d', stroke2: '#fff', tagline: '#24384a' },
      good: '#2fb35a', bad: '#3a6ea5', warpBad: '#d7263d',
      card: 'url(#gGift)', cardText: '#fff', task: ['#24384a', '#d7263d'], plain: ['#ffffff', '#24384a'], exit: ['#d7263d', '#f4c542']
    },
    // Plain winter (Chester's Snowy Escape): snowy pines, snowmen and lanterns, frosted fence, no gifts or graves.
    snowy: {
      sky: 'snow', grain: '.07', pseed: 5, fog: false, parts: 'snow', river: 'ice', fence: 'frost', decor: 'snowy', seed: 23,
      vignette: ['#24384a', '.25'], stone: ['#ffffff', '#dbe8f2'],
      title: { shadow: '#d7263d', ink: '#24384a', stroke: '#fff', ink2: '#d7263d', stroke2: '#fff', tagline: '#24384a' },
      good: '#2fb35a', bad: '#3a6ea5', warpBad: '#d7263d',
      card: 'url(#gTheme)', cardGrad: ['#5aa9e6', '#2c6aa8'], cardText: '#fff', task: ['#24384a', '#d7263d'], plain: ['#ffffff', '#24384a'], exit: ['#24384a', '#9fd3ff']
    },
    thanksgiving: {
      sky: 'sun', grain: '.12', pseed: 7, fog: false, parts: 'leaves', river: 'creek', fence: 'rail', decor: 'farm', seed: 31,
      vignette: ['#5a3616', '.3'], stone: ['#fff7e6', '#ecd3a2'],
      title: { shadow: '#b23a1c', ink: '#4a2a10', stroke: '#fff4dc', ink2: '#d9661f', stroke2: '#fff4dc', tagline: '#4a2a10' },
      good: '#4f8a2b', bad: '#b23a1c', warpBad: '#c0392b',
      card: 'url(#gHarvest)', cardText: '#fff', task: ['#4a2a10', '#d9661f'], plain: ['#fff8ea', '#4a2a10'], exit: ['#7a2a14', '#f2c046']
    },
    // The taco boards bring their own art, so these only set the spaces, particles and colors.
    halloween: {
      sky: 'art', grain: '0', pseed: 11, fog: false, parts: 'leaves', partColors: ['#e8590c', '#ff8a2b', '#8e44ad', '#5a2d82'], river: 'none', fence: 'none', decor: 'none', seed: 41,
      vignette: ['#2a1040', '.3'], stone: ['#fff8ef', '#eadcf2'],
      title: { shadow: '#ff8a2b', ink: '#3b1d4a', stroke: '#fff', ink2: '#ff8a2b', stroke2: '#fff', tagline: '#3b1d4a' },
      good: '#4caf50', bad: '#8e44ad', warpBad: '#e8590c',
      card: 'url(#gTheme)', cardGrad: ['#ff8a2b', '#c4520f'], cardText: '#fff', task: ['#3b1d4a', '#ff8a2b'], plain: ['#fff4e6', '#3b1d4a'], exit: ['#3b1d4a', '#ff8a2b']
    },
    newyear: {
      sky: 'art', grain: '0', pseed: 11, fog: false, parts: 'petals', partColors: ['#ffc0d5', '#ff8fb8', '#ffffff'], river: 'none', fence: 'none', decor: 'none', seed: 41,
      vignette: ['#0b1240', '.15'], stone: ['#fffaf0', '#f7e3bb'], startText: '#ffe08a',
      title: { shadow: '#f2c046', ink: '#7a1018', stroke: '#fff6dc', ink2: '#c4161c', stroke2: '#fff6dc', tagline: '#7a1018' },
      good: '#35d06a', bad: '#d7263d', warpBad: '#ff5a5a',
      card: 'url(#gTheme)', cardGrad: ['#e2384c', '#a4142a'], cardText: '#ffe9a8', task: ['#6e0f1c', '#f2c046'], plain: ['#fffaf0', '#5a0f14'], exit: ['#a4142a', '#f2c046']
    },
    valentine: {
      sky: 'art', grain: '0', pseed: 11, fog: false, parts: 'hearts', partColors: ['#ff4d6d', '#ff8fab', '#c9184a'], river: 'none', fence: 'none', decor: 'none', seed: 41,
      vignette: ['#7a1030', '.18'], stone: ['#ffffff', '#ffe3ea'],
      title: { shadow: '#ff4d6d', ink: '#7a1030', stroke: '#fff', ink2: '#ff4d6d', stroke2: '#fff', tagline: '#7a1030' },
      good: '#2fb35a', bad: '#c2185b', warpBad: '#c2185b',
      card: 'url(#gTheme)', cardGrad: ['#ff4d6d', '#c9184a'], cardText: '#fff', task: ['#7a1030', '#ffb3c6'], plain: ['#ffffff', '#7a1030'], exit: ['#7a1030', '#ffd1dc']
    },
    spring: {
      sky: 'art', grain: '0', pseed: 11, fog: false, parts: 'petals', partColors: ['#ffc0d5', '#ff8fb8', '#ffffff'], river: 'none', fence: 'none', decor: 'none', seed: 41,
      vignette: ['#2f4a1d', '.2'], stone: ['#ffffff', '#e8f5d8'],
      title: { shadow: '#e75480', ink: '#2f4a1d', stroke: '#fff', ink2: '#e75480', stroke2: '#fff', tagline: '#2f4a1d' },
      good: '#3fa34d', bad: '#e75480', warpBad: '#e75480',
      card: 'url(#gTheme)', cardGrad: ['#ff8fb8', '#e75480'], cardText: '#fff', task: ['#2f4a1d', '#ffd23f'], plain: ['#ffffff', '#2f4a1d'], exit: ['#2f4a1d', '#ffd23f']
    },
    summer: {
      sky: 'art', grain: '0', pseed: 11, fog: false, parts: 'none', partColors: [], river: 'none', fence: 'none', decor: 'none', seed: 41,
      vignette: ['#0b4f6c', '.15'], stone: ['#ffffff', '#fff1d6'],
      title: { shadow: '#ffb703', ink: '#0b4f6c', stroke: '#fff', ink2: '#ffb703', stroke2: '#fff', tagline: '#0b4f6c' },
      good: '#2fb35a', bad: '#ff7b00', warpBad: '#e63946',
      card: 'url(#gTheme)', cardGrad: ['#ffb703', '#fb8500'], cardText: '#fff', task: ['#0b4f6c', '#ffb703'], plain: ['#ffffff', '#0b4f6c'], exit: ['#0b4f6c', '#ffb703']
    }
  };
  function look(theme) { return LOOKS[theme.look || theme.id] || LOOKS.cemetery; }
  function hatFor(theme) { return theme.hat || 'none'; }

  function fence(L) {
    var o = '<g>';
    if (L.fence === 'rail') return railFence();
    var christmas = L.fence === 'candy', frost = L.fence === 'frost';
    var col = christmas ? '#d7263d' : frost ? '#7fb3d9' : '#5e646b', col2 = christmas || frost ? '#fff' : '#8a9097';
    // rails
    o += '<rect x="10" y="10" width="980" height="980" fill="none" stroke="' + col2 + '" stroke-width="4" opacity=".75"/>';
    o += '<rect x="4" y="4" width="992" height="992" fill="none" stroke="' + col + '" stroke-width="6" opacity=".85"/>';
    for (var i = 0; i <= 15; i++) {
      var p = 20 + i * 64 - (i === 15 ? 4 : 0);
      [[p, 6], [p, 994], [6, p], [994, p]].forEach(function (q) {
        if (christmas) o += '<rect x="' + (q[0] - 5) + '" y="' + (q[1] - 5) + '" width="10" height="10" rx="2" fill="#fff" stroke="#d7263d" stroke-width="3"/>';
        else if (frost) o += '<rect x="' + (q[0] - 5) + '" y="' + (q[1] - 5) + '" width="10" height="10" rx="2" fill="#fff" stroke="#7fb3d9" stroke-width="3"/>';
        else o += '<rect x="' + (q[0] - 5) + '" y="' + (q[1] - 5) + '" width="10" height="10" fill="' + col + '" stroke="#2d3135" stroke-width="1.5"/>';
      });
    }
    o += '</g>';
    return o;
  }
  // Split-rail farm fence: two wooden rails with posts.
  function railFence() {
    var o = '<g>';
    o += '<rect x="11" y="11" width="978" height="978" fill="none" stroke="#9c6a34" stroke-width="4" opacity=".9"/>';
    o += '<rect x="4" y="4" width="992" height="992" fill="none" stroke="#7a4e24" stroke-width="6"/>';
    for (var i = 0; i <= 15; i++) {
      var p = 20 + i * 64 - (i === 15 ? 4 : 0);
      [[p, 6], [p, 994], [6, p], [994, p]].forEach(function (q) {
        o += '<rect x="' + (q[0] - 5) + '" y="' + (q[1] - 6) + '" width="10" height="12" rx="2" fill="#5a3616" stroke="#2e1a08" stroke-width="1.5"/>';
      });
    }
    return o + '</g>';
  }

  function river(L, pal) {
    var d = 'M1012,640 C960,636 905,650 862,700 C815,755 770,800 728,848 C690,892 648,930 622,1012';
    if (L.river === 'creek') {
      return '<g><path d="' + d + '" stroke="#6b4a22" stroke-width="154" fill="none" stroke-linecap="round" opacity=".9"/>' +
        '<path d="' + d + '" stroke="#5f9bbd" stroke-width="122" fill="none" stroke-linecap="round"/>' +
        '<path d="' + d + '" stroke="#a9d3ea" stroke-width="3" stroke-dasharray="14 22" fill="none" opacity=".85"/>' +
        '<path d="' + d + '" stroke="#cfe8f5" stroke-width="2" stroke-dasharray="6 30" fill="none" transform="translate(28,8)" opacity=".7"/>' +
        '<path d="' + d + '" stroke="#cfe8f5" stroke-width="2" stroke-dasharray="6 30" fill="none" transform="translate(-30,-6)" opacity=".7"/></g>';
    }
    if (L.river === 'ice') {
      return '<g><path d="' + d + '" stroke="#bfe3f7" stroke-width="150" fill="none" stroke-linecap="round" opacity=".95"/>' +
        '<path d="' + d + '" stroke="#e8f6fd" stroke-width="110" fill="none" stroke-linecap="round"/>' +
        '<path d="M930,640 l20,26 -14,18 M860,780 l-26,18 8,22 M700,870 l22,10 M640,930 l-16,-20" stroke="#8cc4e2" stroke-width="2" fill="none"/></g>';
    }
    return '<g><path d="' + d + '" stroke="#0d2c42" stroke-width="152" fill="none" stroke-linecap="round"/>' +
      '<path d="' + d + '" stroke="' + pal.water + '" stroke-width="122" fill="none" stroke-linecap="round"/>' +
      '<path d="' + d + '" stroke="#3f86b3" stroke-width="3" stroke-dasharray="14 22" fill="none" opacity=".8"/>' +
      '<path d="' + d + '" stroke="#5aa2cf" stroke-width="2" stroke-dasharray="6 30" fill="none" transform="translate(28,8)" opacity=".7"/>' +
      '<path d="' + d + '" stroke="#5aa2cf" stroke-width="2" stroke-dasharray="6 30" fill="none" transform="translate(-30,-6)" opacity=".7"/></g>';
  }

  function background(board, theme, still) {
    var pal = theme.palette, L = look(theme), o = '';
    var art = board.background || theme.art;
    if (art) {
      var afx = !board.background && ART_FX[theme.id];   // a theme whose own art moves
      o += '<image' + (board.background || afx ? ' id="bgArt"' : '') + ' href="' + esc(art) + '" x="0" y="0" width="1000" height="1000" preserveAspectRatio="xMidYMid slice"/>';
      if (afx && afx.sky && !still) o += '<mask id="skyMask" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1000"><image href="' + esc(afx.sky.mask) + '" width="1000" height="1000"/></mask>' +
        '<g mask="url(#skyMask)" aria-hidden="true"><rect class="sky-night" width="1000" height="1000" fill="#040824" opacity="0"/></g>' + moonSvg(afx.moon) +
        '<g class="sky-fx" mask="url(#skyMask)" data-spots="' + esc(JSON.stringify(afx.sky.spots)) + '" data-from="' + afx.sky.from + '" aria-hidden="true"></g>';
      // Pieces of the art on their own layers (branches, lanterns). The art has nothing behind them, so they are drawn even when still.
      if (!board.background) (theme.artLayers || []).forEach(function (l, i) {
        var flies = l.move === 'float' && !still;   // the dragon: its group carries it across the sky now and then (fx.dragon)
        o += (flies ? '<g class="art-flies">' : '') + '<image' + (still ? '' : ' class="art-layer art-' + l.move + '" style="transform-origin:' + l.at[0] + 'px ' + l.at[1] + 'px;animation-duration:' + fxTime(i + 1, 5.5, 8.5) + 's;animation-delay:-' + fxTime(i + 5, 0, 8) + 's"') +
          ' href="' + esc(l.src) + '" x="' + l.x + '" y="' + l.y + '" width="' + l.w + '" height="' + l.h + '"/>' + (flies ? '</g>' : '');
      });
      var hh = !board.background && theme.artHero;
      if (hh) {
        // The art's hero on its own layer so it can peek and wiggle (CSS), clipped at the hill line.
        // 'hill': peeks over a hill and dips behind it (clipped at the hill line). 'hop': hops in place.
        var img = '<image class="art-hero egg' + (hh.move === 'hop' ? ' hop' : '') + '" data-egg="hero" href="' + esc(hh.src) + '" x="' + hh.x + '" y="' + hh.y + '" width="' + hh.w + '" height="' + hh.h + '"/>';
        o += hh.clip ? '<clipPath id="heroClip"><path d="' + hh.clip + '"/></clipPath><g clip-path="url(#heroClip)">' + img + '</g>' : img;
      }
      return o;
    }
    o += '<rect width="1000" height="1000" fill="url(#gGround)"/>';
    o += '<rect width="1000" height="1000" filter="url(#fGrain)" opacity="' + L.grain + '"/>';
    if (L.sky === 'sun') {
      // stubble rows across the field, a low autumn sun and a few fallen leaves
      for (var y = 60; y < 1000; y += 46) o += '<path d="M0,' + y + ' Q250,' + (y - 14) + ' 500,' + y + ' T1000,' + y + '" stroke="#8a5a22" stroke-width="3" fill="none" opacity=".12"/>';
      o += '<circle cx="770" cy="90" r="150" fill="url(#gSun)"/>';
      var r2 = rnd(11), cols = ['#b23a1c', '#d9661f', '#e0a31f', '#8a4a1a'];
      for (var j = 0; j < 40; j++) o += '<g transform="translate(' + (r2() * 1000).toFixed(0) + ',' + (r2() * 1000).toFixed(0) + ') rotate(' + (r2() * 360).toFixed(0) + ') scale(' + (.7 + r2() * .5).toFixed(2) + ')" opacity=".75">' + leafShape(cols[j % 4]) + '</g>';
    } else if (L.sky === 'snow') {
      var r1 = rnd(7);
      for (var i = 0; i < 70; i++) o += '<circle cx="' + (r1() * 1000).toFixed(0) + '" cy="' + (r1() * 1000).toFixed(0) + '" r="' + (1 + r1() * 2.4).toFixed(1) + '" fill="#fff" opacity=".9"/>';
    } else {
      o += '<circle cx="760" cy="96" r="120" fill="url(#gMoon)"/>';
    }
    o += river(L, pal);
    o += '<rect width="1000" height="1000" fill="url(#gVignette)"/>';
    return o;
  }

  // Decorations go on free cells only, so they never sit under a space.
  function decor(board, theme) {
    var pal = theme.palette, L = look(theme), used = {}, o = '';
    var cell = board.cell || 64, pad = 20;
    Object.keys(board.spaces).forEach(function (id) { var s = board.spaces[id]; used[Math.floor((s.x - pad) / cell) + ',' + Math.floor((s.y - pad) / cell)] = 1; });
    // keep the title, tagline, start markers and the river clear
    for (var c = 0; c < 15; c++) for (var r = 0; r < 15; r++) {
      if (r <= 2 && c <= 8) used[c + ',' + r] = 1;
      if (c === 0 && r >= 3 && r <= 10) used[c + ',' + r] = 1;
      if ((c >= 11 && r <= 1) || (c >= 12 && r <= 2)) used[c + ',' + r] = 1;
      var cx = pad + c * cell + cell / 2, cy = pad + r * cell + cell / 2;
      var inRiver = cy > 520 && cx > 560 && (Math.abs((cx - 590) + (cy - 1010) * 0.6) < 160 || (cx > 820 && cy > 560 && cy < 860) || (cy > 790 && cx > 600));
      if (inRiver && !(c >= 11 && r <= 7)) used[c + ',' + r] = 1;
    }
    var spots = [[3, 4], [4, 4], [5, 4], [3, 5], [5, 5], [8, 4], [8, 6], [9, 3], [11, 4], [11, 6], [12, 5], [11, 8], [12, 7], [3, 9], [4, 10], [6, 11], [7, 11], [8, 11], [3, 11], [5, 10], [8, 7], [9, 6], [4, 7], [11, 10], [9, 11]];
    var g = rnd(L.seed);
    spots.forEach(function (q, i) {
      if (used[q[0] + ',' + q[1]]) return;
      var x = pad + q[0] * cell + cell / 2 + (g() - .5) * 18, y = pad + q[1] * cell + cell / 2 + (g() - .5) * 14;
      if (L.decor === 'farm') {
        var k = i % 4, sc = .8 + g() * .3;
        if (k === 0) o += '<g class="egg" data-egg="pumpkin">' + pumpkin(x, y + 6, sc) + '</g>';
        else if (k === 1) o += hayBale(x, y + 4, sc * .9);
        else if (k === 2) o += cornShock(x, y + 20, sc);
        else o += pumpkin(x - 8, y + 8, sc * .75) + pumpkin(x + 10, y + 2, sc * .6);
      } else if (L.decor === 'snowy') {
        if (i % 3 === 0) o += plainPine(x, y + 18, .8 + g() * .3);
        else if (i % 3 === 1) o += i % 2 ? lantern(x, y + 22, .9 + g() * .2) : '<g class="egg" data-egg="snowman">' + snowman(x, y, .75 + g() * .2) + '</g>';
        else o += plainPine(x - 10, y + 16, .6 + g() * .2) + plainPine(x + 12, y + 20, .5 + g() * .2);
      } else if (L.decor === 'winter') {
        if (i % 3 === 0) o += pine(x, y + 18, .8 + g() * .3);
        else if (i % 3 === 1) o += present(x, y, .9 + g() * .3, ['#d7263d', '#2fb35a', '#3a6ea5', '#f4c542'][i % 4]);
        else o += snowyGrave(x, y, .8 + g() * .3, i % 3 === 2 ? (i % 2) : 2, { stoneDark: '#4f6476' });
      } else {
        o += '<g class="egg" data-egg="grave">' + tombstone(x, y, .8 + g() * .35, i % 3, pal) + '</g>';
      }
    });
    if (L.decor === 'farm') {
      o += autumnTree(560, 420, 1.15) + '<g class="egg" data-egg="scarecrow">' + scarecrow(330, 780, 1.1) + '</g>' + autumnTree(890, 320, .85) + hayBale(440, 600, 1.2) + '<g class="egg" data-egg="turkey">' + turkey(655, 605, 1.05) + '</g>' + '<g class="egg" data-egg="pumpkin">' + pumpkin(820, 405, 1.15) + '</g>';
    } else if (L.decor === 'snowy') {
      o += plainPine(560, 400, 1.3) + plainPine(318, 760, 1.2) + '<g class="egg" data-egg="snowman">' + snowman(660, 600, 1.1) + '</g>' + lantern(440, 630, 1.15) + plainPine(890, 330, 1.05) +
        lantern(600, 490, .95) + plainPine(820, 420, .85);
    } else if (L.decor === 'winter') {
      o += pine(560, 400, 1.3) + pine(318, 760, 1.2) + '<g class="egg" data-egg="snowman">' + snowman(660, 600, 1.1) + '</g>' + '<g class="egg" data-egg="present">' + present(440, 610, 1.1, '#d7263d') + '</g>' + pine(890, 330, 1.05) +
        snowyGrave(600, 470, .95, 0, { stoneDark: '#4f6476' }) + snowyGrave(820, 410, .85, 1, { stoneDark: '#4f6476' });
    } else {
      o += '<g class="egg" data-egg="tree">' + deadTree(560, 410, 1.15) + '</g>' + '<g class="egg" data-egg="tree">' + deadTree(330, 770, 1.05) + '</g>' + deadTree(890, 300, .8) + bush(440, 590, 1, '#1f3a17') + bush(650, 610, .9, '#24431b') + bush(820, 400, .8, '#1f3a17');
    }
    return o;
  }

  // Fog drifting low over the ground (under the spaces), and floating lights or snow on top.
  // Pure CSS animation, switched off by prefers-reduced-motion.
  function fog(theme) {
    if (!look(theme).fog) return '';
    return '<g class="atmo fog" aria-hidden="true">' +
      '<ellipse class="fog1" cx="300" cy="640" rx="420" ry="90" fill="url(#gFog)"/>' +
      '<ellipse class="fog2" cx="720" cy="360" rx="380" ry="80" fill="url(#gFog)"/>' +
      '<ellipse class="fog3" cx="520" cy="880" rx="460" ry="70" fill="url(#gFog)"/></g>';
  }
  function particles(theme, many) {
    var L = look(theme), g = rnd(L.pseed), o = '<g class="atmo parts" aria-hidden="true">';
    if (L.parts === 'none') return '';
    if (L.parts === 'leaves' || L.parts === 'petals' || L.parts === 'hearts' || L.parts === 'confetti') {
      // Falling leaves, blossom petals, hearts or confetti: same drift, different shape.
      var cols = L.partColors || ['#b23a1c', '#d9661f', '#e0a31f', '#8a4a1a'], n = many || (L.parts === 'confetti' ? 26 : 16);
      for (var j = 0; j < n; j++) {
        var lx = (g() * 1000).toFixed(0), ld = (12 + g() * 10).toFixed(1), ldl = (-g() * 22).toFixed(1), lsw = (g() * 60 - 30).toFixed(0), lsc = (.8 + g() * .4).toFixed(2), col = cols[j % cols.length];
        var shape = L.parts === 'hearts' ? heartShape(col) : L.parts === 'confetti' ? '<rect x="-3" y="-5" width="6" height="10" rx="1" fill="' + col + '"/>' : L.parts === 'petals' ? '<ellipse rx="4.5" ry="7" fill="' + col + '" stroke="#e75480" stroke-opacity=".35" stroke-width=".8"/>' : leafShape(col);
        o += '<g transform="translate(' + lx + ',-16) scale(' + lsc + ')" opacity=".9"><g class="leaf" style="animation-duration:' + ld + 's;animation-delay:' + ldl + 's;--sway:' + lsw + 'px">' + shape + '</g></g>';
      }
    } else if (L.parts === 'snow') {
      for (var i = 0; i < 46; i++) {
        var x = (g() * 1000).toFixed(0), r = (1.6 + g() * 2.8).toFixed(1), d = (9 + g() * 9).toFixed(1), dl = (-g() * 18).toFixed(1), sway = (g() * 40 - 20).toFixed(0);
        o += '<circle class="flake" cx="' + x + '" cy="-12" r="' + r + '" fill="#fff" stroke="#7fa3c0" stroke-opacity=".55" stroke-width="1" style="animation-duration:' + d + 's;animation-delay:' + dl + 's;--sway:' + sway + 'px"/>';
      }
    } else {
      var spots = [[230, 520], [620, 300], [860, 520], [420, 770], [760, 760], [150, 900], [560, 560]];
      spots.forEach(function (q) {
        var d = (7 + g() * 6).toFixed(1), dl = (-g() * 10).toFixed(1);
        o += '<circle class="wisp" cx="' + q[0] + '" cy="' + q[1] + '" r="9" fill="url(#gWisp)" style="animation-duration:' + d + 's;animation-delay:' + dl + 's"/>';
      });
    }
    return o + '</g>';
  }

  function titleBlock(board, theme) {
    var o = '', T = look(theme).title;
    var parts = splitTitle(theme.title);
    var t2 = theme.titleSize || 70;   // long second words get a smaller size
    o += '<g class="title">';
    o += '<text x="34" y="92" font-family="' + esc(theme.font) + '" font-size="64" font-weight="700" fill="' + T.shadow + '" opacity=".55" transform="translate(4,5)">' + esc(parts[0]) + '</text>';
    o += '<text x="34" y="92" font-family="' + esc(theme.font) + '" font-size="64" font-weight="700" fill="' + T.ink + '" stroke="' + T.stroke + '" stroke-width="1.5" paint-order="stroke">' + esc(parts[0]) + '</text>';
    o += '<text x="70" y="160" font-family="' + esc(theme.font) + '" font-size="' + t2 + '" font-weight="700" fill="' + T.shadow + '" opacity=".55" transform="translate(4,5)">' + esc(parts[1]) + '</text>';
    o += '<text x="70" y="160" font-family="' + esc(theme.font) + '" font-size="' + t2 + '" font-weight="700" fill="' + T.ink2 + '" stroke="' + T.stroke2 + '" stroke-width="2" paint-order="stroke">' + esc(parts[1]) + '</text>';
    o += '<g class="egg board-hero" data-egg="hero">' + hero(575, 128, 1.05, theme) + '</g>';
    // tagline down the left edge, one or two words per line like a carved signpost
    var words = theme.tagline.split(' '), lines = [], cur = '';
    words.forEach(function (w) { if ((cur + ' ' + w).trim().length > 8) { if (cur) lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); });
    if (cur) lines.push(cur);
    lines = lines.slice(0, 14);
    var tsize = theme.taglineSize || 19;   // wide display fonts set a smaller size
    o += '<g font-family="' + esc(theme.font) + '" font-size="' + tsize + '" fill="' + T.tagline + '" text-anchor="middle">';
    lines.forEach(function (l, i) { o += '<text x="52" y="' + (230 + i * (tsize + 5)) + '">' + esc(l) + '</text>'; });
    o += '</g></g>';
    return o;
  }
  function splitTitle(t) {
    var i = t.lastIndexOf(' ');
    return i > 0 ? [t.slice(0, i), t.slice(i + 1)] : [t, ''];
  }

  function startMarkers(board, theme) {
    var o = '', L = look(theme);
    ['longer', 'riskier'].forEach(function (r) {
      var st = board.starts && board.starts[r]; if (!st) return;
      var label = (theme.words && theme.words[r]) || r;
      var fill = L.good;
      o += '<g class="start" transform="translate(' + st.x + ',' + st.y + ')">';
      if (st.dir === 'left') o += '<path d="M24,-14 L-8,-14 L-8,-24 L-28,0 L-8,24 L-8,14 L24,14 Z" fill="#111" stroke="' + fill + '" stroke-width="3"/>';
      else o += '<path d="M-14,-24 L14,-24 L14,4 L24,4 L0,28 L-24,4 L-14,4 Z" fill="#111" stroke="' + fill + '" stroke-width="3"/>';
      o += '<text x="0" y="' + (st.dir === 'left' ? -38 : -36) + '" text-anchor="middle" font-family="Atkinson Hyperlegible, Arial, sans-serif" font-weight="700" font-size="12.5" fill="' + (L.startText || fill) + '" stroke="#000" stroke-width="3" paint-order="stroke">' + esc(label.split(' ')[0]) + '</text>';
      o += '</g>';
    });
    return o;
  }

  // ---- spaces ----------------------------------------------------------------
  function spaceSvg(sp, theme, opts) {
    var pal = theme.palette, L = look(theme), k = sp.kind && theme.kinds[sp.kind];
    var s = 58, h = s / 2, o = '';
    var cls = 'sp sp-' + sp.type + (opts.selected === sp.id ? ' sel' : '') + (opts.artSpaces || opts.designer ? '' : ' tile');
    o += '<g class="' + cls + '" data-id="' + esc(sp.id) + '" transform="translate(' + sp.x + ',' + sp.y + ')" tabindex="' + (opts.focusable ? 0 : -1) + '" role="button" aria-label="' + esc(label(sp, theme, opts.acc)) + '">';
    if (opts.artSpaces) {
      // The background art already shows this space; draw only a hit area (visible in the designer).
      o += '<rect class="face ghost" x="' + (-h) + '" y="' + (-h) + '" width="' + s + '" height="' + s + '" rx="5" fill="' + (opts.designer ? 'rgba(242,163,58,.18)' : 'transparent') + '" stroke="' + (opts.designer ? '#f2a33a' : 'transparent') + '" stroke-width="2"/>';
      return o + '</g>';
    }
    o += '<rect class="sh" x="' + (-h + 2) + '" y="' + (-h + 3) + '" width="' + s + '" height="' + s + '" rx="5" fill="#000" opacity=".35"/>';
    var fill = 'url(#gStone)', stroke = pal.stoneDark, txt = pal.ink;
    if (sp.type === 'card') { fill = L.card; }
    if (sp.type === 'task') { fill = L.task[0]; stroke = L.task[1]; txt = '#fff'; }
    if (sp.type === 'move' || sp.type === 'skip' || sp.type === 'start' || sp.type === 'warp' || sp.type === 'safe') { fill = L.plain[0]; stroke = sp.type === 'move' && sp.n > 0 || sp.type === 'safe' || (sp.type === 'warp' && sp.kind === 'swim') ? L.good : L.bad; txt = L.plain[1]; }
    if (sp.type === 'blank') { fill = L.plain[0]; stroke = pal.stoneDark; txt = L.plain[1]; }
    if (sp.type === 'exit') { fill = L.exit[0]; stroke = L.exit[1]; txt = '#fff'; }
    o += '<rect class="face" x="' + (-h) + '" y="' + (-h) + '" width="' + s + '" height="' + s + '" rx="5" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (sp.type === 'map' || sp.type === 'card' ? 1.5 : 2.5) + '"/>';
    if (sp.type === 'map' || sp.type === 'card') o += '<rect x="' + (-h + 3) + '" y="' + (-h + 3) + '" width="' + (s - 6) + '" height="' + (s - 6) + '" rx="3" fill="none" stroke="#fff" stroke-opacity=".22"/>';
    var f = 'Atkinson Hyperlegible, Arial, sans-serif';
    if (sp.type === 'map' && opts.acc) {
      // AccSaber games have no maps: a map space just ends the turn, so it reads like a Blank space.
      o += t(0, -6, '\u2714', 21, txt, 'serif', 400) + t(0, 15, 'Turn over', 9.4, txt, f, 700);
    } else if (sp.type === 'map') {
      if (sp.bsr.length > 1) {
        o += t(0, -14, '!bsr', 10, txt, f, 700, .75) + t(0, -1, sp.bsr[0], 12.5, txt, f, 700) + t(0, 10, 'or', 9, txt, f, 700, .7) + t(0, 22, sp.bsr[1], 12.5, txt, f, 700);
      } else {
        o += t(0, -6, '!bsr', 12, txt, f, 700, .75) + t(0, 13, sp.bsr[0], 15.5, txt, f, 700);
      }
    } else if (sp.type === 'card') {
      var w = theme.words.card;
      var ct = L.cardText || pal.ink;
      o += t(0, -4, w[0], 13.5, ct, f, 700, .9) + t(0, 12, w[1], 13.5, ct, f, 700, .9);
    } else if (sp.type === 'exit') {
      o += t(0, 2, k ? k.icon : '\uD83D\uDEAA', 26, '#fff', 'serif', 400) + t(0, 24, 'EXIT', 10.5, txt, f, 700);
    } else {
      o += t(0, sp.type === 'task' ? -10 : -6, k ? k.icon : sp.type === 'blank' ? '\u2714' : '?', sp.type === 'task' ? 19 : 21, txt, 'serif', 400);
      var short = shortLabel(sp, theme);
      if (sp.type === 'task' && opts.acc) o += t(0, 15, 'Turn over', 8.6, '#f2c46b', f, 700);
      else if (sp.type === 'task') o += t(0, 9, short, 8.6, '#f2c46b', f, 700) + t(0, 21, '!bsr ' + sp.bsr[0], 9.6, '#fff', f, 700);
      else o += t(0, 15, short, 9.4, txt, f, 700);
    }
    o += '</g>';
    return o;
  }
  function t(x, y, s, size, fill, font, weight, op) {
    return '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-family="' + esc(font) + '" font-size="' + size + '" font-weight="' + weight + '" fill="' + fill + '"' + (op ? ' opacity="' + op + '"' : '') + '>' + esc(s) + '</text>';
  }
  function shortLabel(sp, theme) {
    switch (sp.type) {
      case 'task': return 'to continue';
      case 'move': return sp.n > 0 ? 'Ahead ' + sp.n : 'Back ' + (-sp.n);
      case 'skip': return sp.turns > 1 ? 'Lose ' + sp.turns : 'Lose turn';
      case 'start': return 'To start';
      case 'warp': return sp.kind === 'swim' ? ((theme.words && theme.words.swim) || 'Swim!') : (sp.kind === 'current' ? 'Current' : 'Warp');
      case 'safe': return 'Safe!';
      case 'blank': return 'Turn over';
      default: return '';
    }
  }
  // acc: an AccSaber game, where map spaces have no map.
  function label(sp, theme, acc) {
    var k = sp.kind && theme.kinds[sp.kind];
    var base = k ? k.title : sp.type === 'card' ? 'Card drop' : sp.type === 'map' && !acc ? 'Map space' : sp.type === 'blank' ? 'Turn over' : sp.type === 'map' || sp.type === 'task' ? 'Space' : sp.type;
    var maps = sp.bsr && sp.bsr.length && !acc ? ' !bsr ' + sp.bsr.join(' or ') : '';
    return base + maps + '. ' + C.spaceEffectText(sp, acc);
  }

  function connectors(board, theme) {
    var o = '', L = look(theme);
    // warp arrows, dotted like the original board
    Object.keys(board.spaces).forEach(function (id) {
      var sp = board.spaces[id];
      if (sp.type !== 'warp' || !board.spaces[sp.to]) return;
      var to = board.spaces[sp.to], good = sp.kind === 'swim';
      var col = good ? L.good : L.warpBad;
      var own = !board.background && !board.custom && theme.paths && theme.paths[id + '>' + sp.to];   // a theme's own path for a shortcut it moved
      if (own && Math.abs(sp.x - own[0]) < 40 && Math.abs(sp.y - own[1]) < 40) { o += '<path data-warp="' + esc(id) + '" d="M' + own[0] + ',' + own[1] + ' Q' + own[2] + ',' + own[3] + ' ' + own[4] + ',' + own[5] + '" fill="none" stroke="' + col + '" stroke-width="5" stroke-dasharray="2 12" stroke-linecap="round" opacity=".95" marker-end="url(#mArrow' + (good ? 'G' : 'R') + ')"/>'; return; }
      var mx = (sp.x + to.x) / 2 + (good ? 60 : -50), my = (sp.y + to.y) / 2 + (good ? 60 : -40);
      o += '<path data-warp="' + esc(id) + '" d="M' + sp.x + ',' + sp.y + ' Q' + mx + ',' + my + ' ' + to.x + ',' + to.y + '" fill="none" stroke="' + col + '" stroke-width="5" stroke-dasharray="2 12" stroke-linecap="round" opacity=".95" marker-end="url(#mArrow' + (good ? 'G' : 'R') + ')"/>';
    });
    return o;
  }

  function defs(theme) {
    var pal = theme.palette, L = look(theme);
    return '<defs>' +
      '<radialGradient id="gGround" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="' + pal.ground + '"/><stop offset="1" stop-color="' + pal.ground2 + '"/></radialGradient>' +
      '<radialGradient id="gVignette" cx="50%" cy="50%" r="72%"><stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="' + L.vignette[0] + '" stop-opacity="' + L.vignette[1] + '"/></radialGradient>' +
      '<radialGradient id="gMoon" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff7d6" stop-opacity=".55"/><stop offset=".22" stop-color="#fff2c2" stop-opacity=".22"/><stop offset="1" stop-color="#fff2c2" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="gGrave" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b9c6d1"/><stop offset="1" stop-color="#7d90a1"/></linearGradient>' +
      '<linearGradient id="gStone" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + L.stone[0] + '"/><stop offset="1" stop-color="' + L.stone[1] + '"/></linearGradient>' +
      '<linearGradient id="gCard" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9dcd7"/><stop offset="1" stop-color="#a9adaa"/></linearGradient>' +
      '<linearGradient id="gGift" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e2384c"/><stop offset="1" stop-color="#a4142a"/></linearGradient>' +
      (L.cardGrad ? '<linearGradient id="gTheme" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + L.cardGrad[0] + '"/><stop offset="1" stop-color="' + L.cardGrad[1] + '"/></linearGradient>' : '') +
      '<linearGradient id="gHarvest" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ea7a2c"/><stop offset="1" stop-color="#b4501a"/></linearGradient>' +
      '<radialGradient id="gSun" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff1c4" stop-opacity=".75"/><stop offset=".25" stop-color="#ffd27a" stop-opacity=".35"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="gFog"><stop offset="0" stop-color="#dfe8dc" stop-opacity=".22"/><stop offset="1" stop-color="#dfe8dc" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="gWisp"><stop offset="0" stop-color="#e9ffd0"/><stop offset=".25" stop-color="#9dff6a" stop-opacity=".8"/><stop offset="1" stop-color="#5cff3a" stop-opacity="0"/></radialGradient>' +
      '<filter id="fGrain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .9 0"/></filter>' +
      '<filter id="fGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<marker id="mArrowG" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="' + L.good + '"/></marker>' +
      '<marker id="mArrowR" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="' + L.warpBad + '"/></marker>' +
      '</defs>';
  }

  // Snow sitting on the title in a board's own art. A double tap on the title, or a shake of the phone, knocks it off
  // and it builds back up. The art is the host's own picture, so each board's spot is listed here by its title
  // (letters only): tap is the title's box, floor is where the snow lands, clumps are [x, y, rx, ry] on the painted snow
  // above the letters (kept off the letters themselves).
  // The same boards can also get a quiet bit of life (BOARD_FX): lantern halos that breathe, candles that flicker,
  // windows that warm up, castle windows, chimney smoke, river glints, the water rippling under the ice (masked to
  // the river by a picture in img/boards), snow dropping off branches and bubbles from an ice hole. All [x, y] are board units.
  var BOARD_FX = {
    chesterssnowyaccscape: {
      logo: { tap: [50, 16, 301, 130], floor: 150, clumps: [[88, 33, 9, 3.5], [106, 32, 9, 3.5], [131, 34, 9, 3.5], [158, 37, 10, 3.5], [185, 37, 10, 3.5], [210, 36, 9, 3.5], [233, 37, 9, 3.5], [254, 38, 8, 3.5]] },
      lanterns: [[68, 214, 68], [116, 281, 73], [204, 269, 68], [95, 373, 68], [158, 369, 55], [915, 93, 78], [844, 305, 64], [750, 639, 73], [605, 818, 68], [176, 951, 68]],
      candles: [[159, 441, 32], [185, 455, 32], [70, 605, 36]],
      windows: [[82, 509, 50], [63, 553, 41], [124, 560, 46]],
      castle: [[576, 84], [579, 107], [593, 108], [605, 114], [613, 116], [624, 124]],
      glints: [[812, 612], [778, 690], [726, 760], [703, 827], [846, 654], [750, 913], [657, 887]],
      smoke: [118, 453],
      river: { mask: 'img/boards/snowy-accscape-river.png?v=20261124', box: [589, 571, 411, 429], path: 'M1009 612 C942 609 869 626 797 659 S703 742 672 804 S641 908 657 985' },
      hole: [691, 900],
      branches: [[190, 239], [387, 280], [620, 233], [288, 638], [444, 700], [641, 410]]
    }
  };
  // The same kind of life for a theme's own art, by theme id. stars twinkle, petals blow off the blossom trees,
  // rings spread from a rock in the water, and sky is where Taco's fireworks go off: the mask is the open sky, so they
  // rise from behind the hills and stay behind the title. The same sky is dark at night in the player's own time (fx.night). spots are [x, y] bursts, from is the height they start at.
  // land is the ground's own mask for the night (the palace, the lantern and the flowers stay brighter), moon is [x, y, size],
  // palace is the door Taco goes in when he finishes, boat gives the shortcuts a boat, fireflies and floats (paper
  // lanterns on the water: x, y and how far they drift) come out after dark.
  var ART_FX = {
    'taco-newyear': {
      lanterns: [[52.6, 100.5, 64], [932, 102, 68]],
      candles: [[942, 862, 44], [942, 902, 22]],
      windows: [[17, 694, 17], [37, 697, 22], [61, 697, 22], [83, 694, 17]],
      stars: [[270, 42, 13], [527, 33, 14], [659, 173, 12], [775, 161, 12], [853, 183, 18], [356, 11, 8], [699, 86, 9], [676, 128, 8], [741, 99, 8]],
      glints: [[689, 832], [688, 868], [785, 878], [702, 918], [840, 905], [742, 948], [650, 838]],
      rings: [[722, 966, 30], [716, 845, 20]],
      petals: [[60, 640], [98, 705], [228, 712], [262, 726], [86, 822], [190, 818], [905, 690], [960, 655]],
      river: { mask: 'img/boards/taco-newyear-river.png?v=20261222', box: [470, 800, 460, 200], path: 'M520 822 C600 822 660 826 706 842 S742 880 800 890 S790 940 730 962 S700 990 760 1012' },
      flow: true, own: true, land: 'img/boards/taco-newyear-land.png?v=20261224', moon: [782, 292, 27], palace: [50, 690], boat: true,
      fireflies: [[300, 792], [372, 930], [430, 806], [262, 968], [452, 950], [545, 836], [330, 938], [600, 930]],
      floats: [[584, 822, 122, 24], [600, 830, 104, 20], [716, 934, 92, 46]],
      sky: { mask: 'img/boards/taco-newyear-sky.png?v=20261222', from: 800, spots: [[440, 430], [600, 330], [800, 270], [250, 335], [790, 520], [460, 640], [600, 520], [330, 470], [430, 300], [790, 400]] }
    }
  };
  // The moon over a night sky, at [x, y, r]. fx.night draws tonight's real phase in it.
  function moonSvg(m) {
    if (!m) return '';
    return '<g class="moon" data-r="' + m[2] + '" transform="translate(' + m[0] + ',' + m[1] + ')" opacity="0" aria-hidden="true"><defs><radialGradient id="moonGlow"><stop offset="0" stop-color="#fff1c4" stop-opacity=".5"/><stop offset="1" stop-color="#ffe9b0" stop-opacity="0"/></radialGradient>' +
      '<clipPath id="moonLit"><path d=""/></clipPath></defs><circle class="moon-glow" r="' + m[2] * 2.6 + '" fill="url(#moonGlow)"/><circle r="' + m[2] + '" fill="#1b2550"/>' +
      '<g clip-path="url(#moonLit)"><circle r="' + m[2] + '" fill="#fff4d2"/><g fill="#e8d6a4" opacity=".75"><circle cx="-8" cy="-7" r="6"/><circle cx="7" cy="4" r="7.5"/><circle cx="-6" cy="11" r="4"/><circle cx="11" cy="-12" r="3.4"/></g></g></g>';
  }
  function boardFx(b, title) { return BOARD_FX[String(title || b.title || '').toLowerCase().replace(/[^a-z]/g, '')] || null; }
  function logoSnow(b, title) { var f = boardFx(b, title); return b.logoSnow || (f && f.logo) || null; }
  // Durations and delays vary per light so nothing pulses in step.
  function fxTime(i, lo, hi) { var v = Math.abs(Math.sin(i * 12.9898 + lo * 78.233) * 43758.5453) % 1; return (lo + v * (hi - lo)).toFixed(2); }
  function boardFxSvg(F) {
    var o = '<g class="bfx' + (F.own ? ' own' : '') + '" aria-hidden="true"><defs>' +
      '<radialGradient id="bfxGlow"><stop offset="0" stop-color="#ffd27a" stop-opacity=".9"/><stop offset=".35" stop-color="#ff9a3c" stop-opacity=".45"/><stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="bfxGlow2"><stop offset="0" stop-color="#ffe2a0" stop-opacity=".8"/><stop offset="1" stop-color="#ffb04a" stop-opacity="0"/></radialGradient>' +
      '<filter id="bfxSmoke" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="3.5"/></filter>' +
      '<filter id="bfxBlur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>';
    var R = F.river, i;
    if (R && F.flow) {
      // Two still ripples that fade into each other: the same water without redrawing it every frame.
      [4, 9].forEach(function (seed, k) {
        o += '<filter id="bfxWater' + k + '" filterUnits="userSpaceOnUse" x="' + R.box[0] + '" y="' + R.box[1] + '" width="' + R.box[2] + '" height="' + R.box[3] + '"><feTurbulence type="fractalNoise" baseFrequency="0.010 0.032" numOctaves="2" seed="' + seed + '" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter>';
      });
      o += '<mask id="bfxRiver" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1000"><image href="' + esc(R.mask) + '" width="1000" height="1000"/></mask>' +
        '<radialGradient id="bfxDrift"><stop offset="0" stop-color="#e9f6ff" stop-opacity=".3"/><stop offset="1" stop-color="#e9f6ff" stop-opacity="0"/></radialGradient>';
    } else if (R) {
      o += '<filter id="bfxWater" filterUnits="userSpaceOnUse" x="' + R.box[0] + '" y="' + R.box[1] + '" width="' + R.box[2] + '" height="' + R.box[3] + '">' +
        '<feTurbulence type="fractalNoise" baseFrequency="0.010 0.032" numOctaves="2" seed="4" result="n"><animate attributeName="baseFrequency" dur="16s" values="0.010 0.032;0.013 0.026;0.009 0.036;0.010 0.032" repeatCount="indefinite"/></feTurbulence>' +
        '<feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter>' +
        '<mask id="bfxRiver" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1000"><image href="' + esc(R.mask) + '" width="1000" height="1000"/></mask>' +
        '<path id="bfxFlow" d="' + R.path + '"/>';
    }
    o += '</defs>';
    if (R && F.flow) {
      o += '<g class="bfx-water"><g mask="url(#bfxRiver)"><use href="#bgArt" filter="url(#bfxWater0)"/></g><g class="bfx-ripple"><g mask="url(#bfxRiver)"><use href="#bgArt" filter="url(#bfxWater1)"/></g></g>';
      for (i = 0; i < 4; i++) o += '<ellipse class="bfx-drift" rx="44" ry="11" fill="url(#bfxDrift)" style="animation-delay:-' + (i * 3.75) + 's"/>';
      o += '</g>';
    } else if (R) {
      o += '<g class="bfx-water" mask="url(#bfxRiver)"><use href="#bgArt" filter="url(#bfxWater)"/>';
      for (i = 0; i < 4; i++) o += '<ellipse rx="34" ry="7" fill="#e9f6ff" opacity=".22" filter="url(#bfxBlur)"><animateMotion dur="15s" begin="-' + (i * 3.75) + 's" repeatCount="indefinite" rotate="auto"><mpath href="#bfxFlow"/></animateMotion></ellipse>';
      o += '</g>';
    }
    if (F.land) o += '<mask id="landMask" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1000"><image href="' + esc(F.land) + '" width="1000" height="1000"/></mask><g mask="url(#landMask)"><rect class="land-night" y="540" width="1000" height="460" fill="#040824" opacity="0"/></g>';
    var glow = function (list, cls, grad, lo, hi) {
      return (list || []).map(function (l, j) { return '<circle class="' + cls + '" cx="' + l[0] + '" cy="' + l[1] + '" r="' + l[2] + '" fill="url(#' + grad + ')" style="animation-duration:' + fxTime(j, lo, hi) + 's;animation-delay:-' + fxTime(j + 7, 0, 4) + 's;transform-origin:' + l[0] + 'px ' + l[1] + 'px"/>'; }).join('');
    };
    o += glow(F.lanterns, 'bfx-lan', 'bfxGlow', 2.6, 4.2) + glow(F.candles, 'bfx-can', 'bfxGlow', .9, 1.6) + glow(F.windows, 'bfx-win', 'bfxGlow2', 5, 8);
    o += glow((F.castle || []).map(function (c) { return [c[0], c[1], 9]; }), 'bfx-castle', 'bfxGlow2', 5, 11);
    if (F.smoke) for (i = 0; i < 3; i++) o += '<circle class="bfx-smoke" cx="' + F.smoke[0] + '" cy="' + F.smoke[1] + '" r="7" fill="#e6eef7" filter="url(#bfxSmoke)" style="animation-delay:-' + (i * 2.4).toFixed(1) + 's"/>';
    (F.glints || []).forEach(function (g, j) {
      var x = g[0], y = g[1];
      o += '<path class="bfx-glint" d="M' + x + ' ' + (y - 7) + 'L' + (x + 1.6) + ' ' + (y - 1.6) + ' ' + (x + 7) + ' ' + y + ' ' + (x + 1.6) + ' ' + (y + 1.6) + ' ' + x + ' ' + (y + 7) + ' ' + (x - 1.6) + ' ' + (y + 1.6) + ' ' + (x - 7) + ' ' + y + ' ' + (x - 1.6) + ' ' + (y - 1.6) + 'Z" fill="#fff" style="animation-delay:-' + fxTime(j + 3, 0, 9) + 's;transform-origin:' + x + 'px ' + y + 'px"/>';
    });
    if (F.stars) o += '<defs><radialGradient id="bfxStar"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".25" stop-color="#dbe8ff" stop-opacity=".45"/><stop offset="1" stop-color="#9fc0ff" stop-opacity="0"/></radialGradient></defs>' + glow(F.stars, 'bfx-star', 'bfxStar', 2.4, 5.5);
    (F.rings || []).forEach(function (g, j) {
      for (var k = 0; k < 2; k++) o += '<ellipse class="bfx-ring" cx="' + g[0] + '" cy="' + g[1] + '" rx="' + g[2] + '" ry="' + (g[2] * .28).toFixed(1) + '" fill="none" stroke="#cfe6ff" stroke-width="1.6" style="animation-delay:-' + (j * 1.3 + k * 2.6).toFixed(1) + 's;transform-origin:' + g[0] + 'px ' + g[1] + 'px"/>';
    });
    (F.petals || []).forEach(function (g, j) {
      for (var k = 0; k < (j & 1 ? 1 : 2); k++) o += '<g transform="translate(' + (g[0] + k * 14) + ',' + (g[1] - k * 9) + ')"><ellipse class="bfx-petal" rx="3" ry="4.6" fill="' + (j + k & 1 ? '#ffc0d5' : '#ff8fb8') + '" style="animation-duration:' + fxTime(j * 2 + k, 7, 12) + 's;animation-delay:-' + fxTime(j * 2 + k + 9, 0, 12) + 's"/></g>';
    });
    if (F.fireflies || F.floats) {
      o += '<defs><radialGradient id="bfxFly"><stop offset="0" stop-color="#fffbd0"/><stop offset=".3" stop-color="#ffe46b" stop-opacity=".7"/><stop offset="1" stop-color="#ffd23c" stop-opacity="0"/></radialGradient>' +
        '<radialGradient id="bfxFloat"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".9"/><stop offset=".4" stop-color="#ff9a3c" stop-opacity=".5"/><stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/></radialGradient></defs><g class="after-dark" opacity="0">';
      (F.floats || []).forEach(function (p, j) {
        o += '<g transform="translate(' + p[0] + ',' + p[1] + ')"><g class="bfx-float" style="--dx:' + p[2] + 'px;--dy:' + p[3] + 'px;animation-delay:-' + (j * 11.5) + 's"><circle r="30" fill="url(#bfxFloat)"/><g transform="scale(1.35)"><path d="M-8 1h16l-3 5h-10z" fill="#8e1f24"/><path d="M-6 1q-2-11 6-12q8 1 6 12z" fill="#ffc56b"/><path d="M-2.4 1q-1-7 2.4-8q3.4 1 2.4 8z" fill="#fff3c4"/></g></g></g>';
      });
      (F.fireflies || []).forEach(function (p, j) { o += '<g transform="translate(' + p[0] + ',' + p[1] + ')"><circle class="bfx-fly" r="8" fill="url(#bfxFly)" style="animation-duration:' + fxTime(j, 6, 10) + 's;animation-delay:-' + fxTime(j + 4, 0, 10) + 's"/></g>'; });
      o += '</g>';
    }
    // Snow off the branches and the ice hole's bubbles are dropped in here by app.js now and then.
    o += '<g class="bfx-drops" data-branches="' + esc(JSON.stringify(F.branches || [])) + '" data-hole="' + esc(JSON.stringify(F.hole || null)) + '"></g>';
    return o + '</g>';
  }
  function logoSnowSvg(L) {
    var f = function (n) { return (+n).toFixed(1); }, o = '<g class="egg logo-snow" data-egg="logo" data-floor="' + L.floor + '">';
    o += '<filter id="lsSoft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="1.1"/></filter>';
    o += '<rect x="' + L.tap[0] + '" y="' + L.tap[1] + '" width="' + L.tap[2] + '" height="' + L.tap[3] + '" rx="20" fill="#fff" fill-opacity="0"/>';
    o += '<g filter="url(#lsSoft)" opacity=".92">';
    L.clumps.forEach(function (c) {
      o += '<g class="ls-clump" data-x="' + c[0] + '" data-y="' + c[1] + '"><ellipse cx="' + c[0] + '" cy="' + c[1] + '" rx="' + c[2] + '" ry="' + c[3] + '" fill="#f6fbff" stroke="#b9cde3" stroke-width="1.5"/>' +
        '<ellipse cx="' + f(c[0] - 4) + '" cy="' + f(c[1] - 1.5) + '" rx="' + f(c[2] * .45) + '" ry="' + f(c[3] * .4) + '" fill="#fff"/></g>';
    });
    return o + '</g><g class="ls-powder"></g></g>';
  }
  function board(b, theme, opts) {
    opts = opts || {};
    var o = '<svg class="board-svg" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + esc(theme.title) + ' game board">';
    o += defs(theme);
    o += '<g class="bg">' + background(b, theme, opts.still) + '</g>';
    var bf = !opts.still && (b.background ? boardFx(b, opts.title) : ART_FX[theme.id]);
    if (bf) o += boardFxSvg(bf);
    var under = !opts.still && !b.background && ART_FX[theme.id];   // moving art of its own: petals fall behind the spaces, so they never cover a map code
    if (under) o += particles(theme, 8);
    var ls = b.background && !opts.still && logoSnow(b, opts.title);
    if (ls) o += logoSnowSvg(ls);
    // Theme art (the taco boards) already has its own title and scenery.
    var art = b.background || theme.art;
    if (!art) o += '<g class="decor">' + decor(b, theme) + fence(look(theme)) + '</g>';
    if (!art || (b.background && opts.titleOnImage)) o += titleBlock(b, theme);
    if (!(b.background && b.artSpaces)) o += '<g class="links">' + connectors(b, theme) + '</g>';
    if (!art && !opts.still) o += fog(theme);
    if (!(b.background && b.artSpaces)) o += startMarkers(b, theme);
    o += '<g class="spaces">';
    var so = Object.assign({}, opts, { artSpaces: !!(b.background && b.artSpaces) });
    Object.keys(b.spaces).forEach(function (id) { o += spaceSvg(b.spaces[id], theme, so); });
    o += '</g>';
    o += '<g class="hl"></g><g class="tokens"></g>';
    if (!opts.still && !under) o += particles(theme);
    o += '</svg>';
    return o;
  }

  // ---- tokens ----------------------------------------------------------------
  var COLORS = ['#f2a33a', '#3fd04a', '#4cc9f0', '#f72585', '#b388ff', '#ffd166', '#ff6b6b', '#06d6a0', '#8ecae6', '#e9c46a', '#ff9f1c', '#c77dff'];
  function playerColor(s, pid) { var p = s.players[pid]; if (p && p.color) return p.color; return COLORS[s.order.indexOf(pid) % COLORS.length]; }

  function tokenXY(s, p) {
    var b = s.board;
    if (p.pos < 0 || !p.route) { var st = b.starts && b.starts[p.route || 'longer']; return st ? { x: st.x + (p.route ? 0 : -40), y: st.y + (p.route === 'riskier' ? 0 : 0), start: true } : { x: 960, y: 40, start: true }; }
    var id = b.routes[p.route][p.pos], sp = b.spaces[id];
    return { x: sp.x, y: sp.y, id: id };
  }

  // BeatLeader moved off beatleader.xyz (Nov 2026): old picture links point at the new host.
  function pic(u) { return String(u || '').replace(/^https:\/\/(cdn\.assets|api)\.beatleader\.xyz\//, 'https://$1.beatleader.com/'); }
  function initials(name) { return String(name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '?'; }

  // Lay out all tokens, grouping players on the same space into a small cluster.
  // Lay out all tokens, grouping players on the same space into a small cluster. A crowd of
  // PILE_AT or more becomes a pile: a few tokens fanned over the space (yours on top) and a
  // "+N" badge; the rest are tucked under it and listed when the pile is tapped.
  var PILE_AT = 6, FAN = [[-9, -6], [9, -6], [-5, 8], [8, 8]];

  // Finished players stand on a podium in the open space by the exit: 1st up in the middle, 2nd and 3rd beside, and
  // the rest in a half circle in front (4th in the middle, then left, right, further out, POD.cols to a row).
  var POD = { w: 37, h: [46, 32, 20], r: 16.5, fr: 12, cols: 5, step: 26.4, row: 30, rows: 3, gap: 27 };
  function podFan(i) { var c = i % POD.cols, side = c % 2 ? -1 : 1, n = Math.ceil(c / 2); return { dx: side * n * POD.step, dy: Math.floor(i / POD.cols) * POD.row - n * n * 2.9 }; }
  // Where the podium goes: the first spot beside the exit where it covers no space and stays on the board, with as many
  // rows in front as fit. Decided from the board alone, so it never moves during a game. { x, y (its floor), rows }, or
  // null when a board has no room there, and finished players then share the exit like any other space.
  function podiumSpot(b) {
    var ids = Object.keys(b.spaces), ex = ids.map(function (k) { return b.spaces[k]; }).filter(function (q) { return q.type === 'exit'; })[0];
    if (!ex) return null;
    var solid = ids.map(function (k) { return b.spaces[k]; }).concat(Object.keys(b.starts || {}).map(function (k) { return b.starts[k]; }));
    var half = 2 * POD.step + POD.fr * 1.12 + 3, top = POD.h[0] + 2 * POD.r + 5;
    var free = function (x0, y0, x1, y1) { return x0 >= 3 && y0 >= 3 && x1 <= 997 && y1 <= 997 && solid.every(function (q) { return x1 <= q.x - 30 || x0 >= q.x + 30 || y1 <= q.y - 30 || y0 >= q.y + 30; }); };
    for (var rows = POD.rows; rows > 0; rows--) {
      var low = POD.gap + (rows - 1) * POD.row + POD.fr + 5;
      for (var side = 0; side < 2; side++) for (var i = 0; i < 5; i++) {
        var x = ex.x + [25, -25, 0, 50, -50][i], y = side ? ex.y - 36 - low : ex.y + 126;
        if (free(x - half, y - top, x + half, y + low)) return { x: x, y: y, rows: rows };
      }
    }
    return null;
  }
  // The three steps, 2nd left, 1st middle, 3rd right. A step nobody has reached yet waits empty.
  function podiumSvg(P) {
    var MC = [['#ffd873', '#EF9F27', '#a8650a', '#412402'], ['#f1f4f9', '#C9CED6', '#8b929d', '#2C2C2C'], ['#f39a72', '#D85A30', '#8f3413', '#fff']], w = POD.w, lip = 6;
    var o = '<ellipse cx="' + P.x + '" cy="' + (P.y + 2) + '" rx="65" ry="9" fill="#000" opacity=".5"/>';
    [[1, -1], [2, 1], [0, 0]].forEach(function (q) {
      var c = MC[q[0]], h = POD.h[q[0]], x = P.x + q[1] * w - w / 2, y = P.y - h, fs = Math.min(23, (h - lip) * .95);
      o += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c[1] + '" stroke="#1a1d18" stroke-width="1.7"/>' +
        '<rect x="' + (x + w - 7) + '" y="' + (y + lip) + '" width="7" height="' + (h - lip) + '" fill="' + c[2] + '" opacity=".45"/>' +
        '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + lip + '" fill="' + c[0] + '"/>' +
        '<text x="' + (x + w / 2) + '" y="' + (y + lip + (h - lip) / 2 + fs * .36).toFixed(1) + '" text-anchor="middle" font-family="Atkinson Hyperlegible, Arial, sans-serif" font-weight="700" font-size="' + fs.toFixed(1) + '" fill="' + c[3] + '">' + (q[0] + 1) + '</text>';
    });
    return o;
  }
  function layoutTokens(s, overrides, me) {
    var groups = {}, spot = podiumSpot(s.board), out = {};
    // A finisher being animated (an override) is still on the way: they step up once it's over.
    var up = spot ? s.order.filter(function (pid) { var q = s.players[pid]; return q.route && q.finished && q.finished.place && !(overrides && overrides[pid]); }) : [];
    if (up.length) {
      var room = 3 + spot.rows * POD.cols, most = Math.max.apply(null, up.map(function (pid) { return s.players[pid].finished.place; }));
      // Too many to stand: the last spot becomes the "+N" badge.
      var shown = most > room ? room - 1 : room, end = podFan(shown - 3);
      // You always show: past the last spot you take it, and whoever had it goes under the badge.
      var mine = up.indexOf(me) >= 0 && s.players[me].finished.place > shown ? s.players[me].finished.place - 1 : -1;
      var seat = function (pid) { var k = s.players[pid].finished.place - 1; return mine < 0 ? k : pid === me ? shown - 1 : k === shown - 1 ? mine : k; };
      up.forEach(function (pid) {
        var k = seat(pid), f = k < 3 ? { dx: [0, -1, 1][k] * POD.w, dy: 1 - POD.h[k] - POD.r } : podFan(Math.min(k, shown) - 3);
        out[pid] = { x: spot.x + f.dx, y: spot.y + f.dy + (k < 3 ? 0 : POD.gap), r: k < 3 ? POD.r : POD.fr, n: up.length, pile: 'podium', podium: spot, cx: spot.x + end.dx - 21, cy: spot.y + POD.gap + end.dy + 20 };
        if (k >= shown) out[pid].hidden = true;
      });
    }
    s.order.forEach(function (pid) {
      var p = s.players[pid]; if (!p.route || out[pid]) return;
      var xy = overrides && overrides[pid] ? overrides[pid] : tokenXY(s, p);
      var key = Math.round(xy.x) + ',' + Math.round(xy.y);
      (groups[key] = groups[key] || []).push({ pid: pid, x: xy.x, y: xy.y });
    });
    // Finished players sit in podium order (1st first, then 2nd, 3rd...), everyone else after them.
    function place(pid) { var f = s.players[pid].finished; return f && f.place ? f.place : 999; }
    Object.keys(groups).forEach(function (k) {
      var g = groups[k].sort(function (a, b) { return place(a.pid) - place(b.pid); }), n = g.length;
      if (n >= PILE_AT) {
        var vis = g.slice().sort(function (a, b) { return (b.pid === me) - (a.pid === me); }).slice(0, FAN.length);
        g.forEach(function (it) {
          var vi = vis.indexOf(it);
          out[it.pid] = vi >= 0 ? { x: it.x + FAN[vi][0], y: it.y + FAN[vi][1], r: 14, n: n, pile: k, cx: it.x, cy: it.y } : { x: it.x, y: it.y, r: 14, n: n, pile: k, hidden: true, cx: it.x, cy: it.y };
        });
        return;
      }
      var r = n === 1 ? 23 : n <= 4 ? 15 : 12;
      g.forEach(function (it, i) {
        var dx = 0, dy = 0;
        if (n > 1) {
          var cols = n <= 4 ? 2 : 3, row = Math.floor(i / cols), col = i % cols;
          var rows = Math.ceil(n / cols), step = r * 1.55;
          dx = (col - (Math.min(cols, n - row * cols) - 1) / 2) * step;
          dy = (row - (rows - 1) / 2) * step;
        }
        out[it.pid] = { x: it.x + dx, y: it.y + dy, r: r, n: n };
      });
    });
    return out;
  }

  function placeTokens(svg, s, theme, opts) {
    opts = opts || {};
    var layer = svg.querySelector('.tokens'); if (!layer) return;
    var pos = layoutTokens(s, opts.overrides, opts.me);
    // A lone token's name tag runs into tokens on the spaces next to it, so those show only the
    // initials (tap the token for names). Your own tag always shows.
    var crowded = {};
    Object.keys(pos).forEach(function (a) {
      var A = pos[a]; if (A.n !== 1) return;
      crowded[a] = Object.keys(pos).some(function (b) { var B = pos[b]; return b !== a && !B.podium && Math.abs(B.x - A.x) < 74 && B.y - A.y > -10 && B.y - A.y < 72; });
    });
    // the podium's steps, under every token
    var onPod = Object.keys(pos).filter(function (pid) { return pos[pid].podium; }), steps = svg.querySelector('.podium-steps');
    if (!onPod.length) { if (steps) steps.remove(); }
    else {
      if (!steps) layer.insertAdjacentHTML('beforebegin', '<g class="podium-steps" data-pile="podium" role="button" tabindex="0">' + podiumSvg(pos[onPod[0]].podium) + '</g>');
      svg.querySelector('.podium-steps').setAttribute('aria-label', 'Podium. ' + onPod.length + ' finished. See who');
    }
    var defsEl = svg.querySelector('defs');
    s.order.forEach(function (pid) {
      var p = s.players[pid]; if (!p.route) return;
      var L = pos[pid]; if (!L) return;
      var g = layer.querySelector('[data-pid="' + cssEsc(pid) + '"]');
      var col = playerColor(s, pid), clipId = 'clip-' + pid.replace(/[^a-z0-9]/gi, '');
      if (!defsEl.querySelector('#' + clipId)) defsEl.insertAdjacentHTML('beforeend', '<clipPath id="' + clipId + '" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>');
      if (!g) {
        layer.insertAdjacentHTML('beforeend', '<g class="tok" data-pid="' + esc(pid) + '"><g class="tok-in"></g></g>');
        g = layer.lastElementChild;
        g.style.transform = 'translate(' + L.x + 'px,' + L.y + 'px)';
      }
      var me = opts.me === pid, fl = opts.flair || {};
      var r = L.r * (me ? 1.12 : 1);
      var inner = '';
      inner += '<circle r="' + (r + 4) + '" fill="#000" opacity=".45" cy="3"/>';
      inner += '<circle r="' + (r + 3) + '" fill="' + col + '"/>';
      inner += '<circle r="' + r + '" fill="#1a1d18"/>';
      inner += '<text y="' + (r * .36) + '" text-anchor="middle" font-family="Atkinson Hyperlegible, Arial, sans-serif" font-weight="700" font-size="' + (r * .9) + '" fill="#fff">' + esc(initials(p.name)) + '</text>';
      if (p.avatar) inner += '<image href="' + esc(pic(p.avatar)) + '" x="' + (-r) + '" y="' + (-r) + '" width="' + (2 * r) + '" height="' + (2 * r) + '" clip-path="url(#' + clipId + ')" preserveAspectRatio="xMidYMid slice" onerror="this.remove()"/>';
      if (me) inner += '<circle r="' + (r + 6.5) + '" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="4 4" class="me-ring"/>';
      // Finished: a place badge on the bottom-left (the online dot sits bottom-right, the crown top-right).
      // Gold, silver and bronze for the podium, plain gray after that. On the podium the steps already say 1 to 3.
      if (p.finished && p.finished.place && !(L.podium && p.finished.place < 4)) {
        var pl = p.finished.place, MEDAL = [['#EF9F27', '#412402'], ['#C9CED6', '#2C2C2C'], ['#D85A30', '#fff']];
        var mc = MEDAL[pl - 1] || ['#5E5E5E', '#fff'], br = Math.max(6.5, r * .42), bx = (-r * .74).toFixed(1), by = (r * .74).toFixed(1);
        inner += '<g class="place-badge" transform="translate(' + bx + ',' + by + ')"><circle r="' + br.toFixed(1) + '" fill="' + mc[0] + '" stroke="#1a1d18" stroke-width="1.5"/><text y="' + (br * .36).toFixed(1) + '" text-anchor="middle" font-family="Atkinson Hyperlegible, Arial, sans-serif" font-weight="700" font-size="' + (br * (pl > 9 ? .95 : 1.15)).toFixed(1) + '" fill="' + mc[1] + '">' + pl + '</text></g>';
      }
      if (opts.online && opts.online[pid]) inner += '<circle class="on-dot" cx="' + (r * .74).toFixed(1) + '" cy="' + (r * .74).toFixed(1) + '" r="' + (r * .27).toFixed(1) + '"/>';
      if (fl.crown === pid) inner += '<g class="crown" transform="translate(' + (r * .62).toFixed(1) + ',' + (-r * .78).toFixed(1) + ') rotate(20)"><text text-anchor="middle" font-size="' + (r * 1.05).toFixed(1) + '" y="' + (r * .3).toFixed(1) + '">\uD83D\uDC51</text></g>';
      inner += '<title>' + esc(p.name) + '</title>';
      if (((L.n === 1 && !crowded[pid]) || me) && !L.pile) inner += '<g class="tag"><rect x="-34" y="' + (r + 5) + '" width="68" height="15" rx="7.5" fill="#000" opacity=".78"/><text y="' + (r + 16) + '" text-anchor="middle" font-family="Atkinson Hyperlegible, Arial, sans-serif" font-weight="700" font-size="10.5" fill="#fff">' + esc(trunc(p.name, 11)) + '</text></g>';
      g.querySelector('.tok-in').innerHTML = inner;
      g.classList.toggle('me', me);
      g.classList.toggle('piled', !!L.hidden);
      if (L.pile) g.setAttribute('data-pile', L.pile); else g.removeAttribute('data-pile');
      if (!opts.noMove) g.style.transform = 'translate(' + L.x + 'px,' + L.y + 'px)';
      if (me && !L.podium) layer.appendChild(g);  // draw on top
    });
    // On the podium each token goes over the one to its left, so nobody (your ring included) covers a place badge.
    var line = onPod.sort(function (a, b) { return pos[a].x - pos[b].x; }).map(function (pid) { return layer.querySelector('.tok[data-pid="' + cssEsc(pid) + '"]'); }), last = Array.prototype.filter.call(layer.querySelectorAll('.tok'), function (g) { return line.indexOf(g) >= 0; });
    if (last.some(function (g, i) { return g !== line[i]; })) line.forEach(function (g) { layer.appendChild(g); });
    if (opts.me && !(pos[opts.me] && pos[opts.me].podium)) { var mine = layer.querySelector('[data-pid="' + cssEsc(opts.me) + '"]'); if (mine) layer.appendChild(mine); }   // yours on top
    // a "+N" badge on every pile, drawn over the tokens
    Array.prototype.forEach.call(layer.querySelectorAll('.pile-badge'), function (b) { b.remove(); });
    var piles = {};
    Object.keys(pos).forEach(function (pid) { var L = pos[pid]; if (!L.pile) return; var P = piles[L.pile] = piles[L.pile] || { x: L.cx, y: L.cy, n: L.n, hid: 0 }; if (L.hidden) P.hid++; });
    Object.keys(piles).forEach(function (k) {
      var P = piles[k]; if (!P.hid) return;
      layer.insertAdjacentHTML('beforeend', '<g class="pile-badge" data-pile="' + esc(k) + '" transform="translate(' + (P.x + 21).toFixed(1) + ',' + (P.y - 20).toFixed(1) + ')" role="button" aria-label="' + P.n + ' players here"><circle r="12"/><text y="4.5" text-anchor="middle">+' + P.hid + '</text><title>' + P.n + ' players here. Tap to see who.</title></g>');
    });
    // remove tokens for players who left
    Array.prototype.forEach.call(layer.querySelectorAll('.tok'), function (g) { if (!s.players[g.getAttribute('data-pid')]) g.remove(); });
  }
  function trunc(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }
  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }

  root.CGRender = { mark: mark, artFx: function (theme) { return theme && ART_FX[theme.id] || null; },
    board: board, placeTokens: placeTokens, layoutTokens: layoutTokens, podiumSpot: podiumSpot, tokenXY: tokenXY,
    playerColor: playerColor, initials: initials, pic: pic, chester: chester, taco: taco, hero: hero, dieIcon: function () { return DIE_ICON; }, setFavicon: setFavicon, cardArt: cardArt, isImg: isImg, faviconSvg: faviconSvg, hatFor: hatFor, label: label, esc: esc
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
