/*
 * Chester's Escape - boards, themes and card decks.
 * A board is the path (which spaces, in which order, with which maps).
 * A theme is the look and the words (cemetery vs Christmas). The same board
 * can be played in any theme: event spaces carry a `kind`, and each theme
 * gives that kind its own name and icon.
 */
(function (root) {
  'use strict';

  var CELL = 64, PAD = 20;
  function at(c, r) { return { x: PAD + c * CELL + CELL / 2, y: PAD + r * CELL + CELL / 2 }; }

  // ---- Chester's Escape board -------------------------------------------------
  // Grid is 15 x 15 cells on a 1000 x 1000 board. Each entry: [col, row, type, extra]
  // Map keys come from the original game board.
  var LONGER = [
    [11, 1, 'map', { bsr: ['4f33e', '4f3c2'] }],
    [10, 1, 'map', { bsr: ['4fde6'] }],
    [10, 2, 'map', { bsr: ['4fdf9'] }],
    [10, 3, 'card'],
    [10, 4, 'map', { bsr: ['4feec'] }],
    [10, 5, 'map', { bsr: ['4ff41'] }],
    [10, 6, 'card'],
    [10, 7, 'map', { bsr: ['4ff40'] }],
    [10, 8, 'task', { kind: 'terror', bsr: ['20a96'] }],
    [10, 9, 'map', { bsr: ['4fded'] }],
    [9, 9, 'map', { bsr: ['4fd41'] }],
    [8, 9, 'move', { kind: 'flowers', n: 2 }],
    [7, 9, 'map', { bsr: ['4ffd0'] }],
    [7, 8, 'map', { bsr: ['4ffeb'] }],
    [7, 7, 'card'],
    [7, 6, 'map', { bsr: ['50032'] }],
    [7, 5, 'task', { kind: 'roadblock', bsr: ['4d135'] }],
    [7, 4, 'map', { bsr: ['50014'] }],
    [7, 3, 'map', { bsr: ['5004a'] }],
    [6, 3, 'map', { bsr: ['4f073'] }],
    [5, 3, 'card'],
    [4, 3, 'map', { bsr: ['5009e'] }],
    [3, 3, 'skip', { kind: 'ghostScare', turns: 1 }],
    [2, 3, 'map', { bsr: ['500ae'] }],
    [1, 3, 'task', { kind: 'cat', bsr: ['20848'] }],
    [1, 4, 'map', { bsr: ['4ffb8'] }],
    [1, 5, 'map', { bsr: ['5009f'] }],
    [1, 6, 'map', { bsr: ['4bfde'] }],
    [2, 6, 'card'],
    [3, 6, 'map', { bsr: ['5013b'] }],
    [4, 6, 'map', { bsr: ['5014b'] }],
    [5, 6, 'task', { kind: 'attack', bsr: ['30155'] }],
    [5, 7, 'map', { bsr: ['50155'] }],
    [5, 8, 'move', { kind: 'ghostRun', n: 3 }],
    [4, 8, 'map', { bsr: ['50166'] }],
    [3, 8, 'map', { bsr: ['50040'] }],
    [2, 8, 'card'],
    [2, 9, 'map', { bsr: ['4fb7e'] }],
    [2, 10, 'skip', { kind: 'ghostScare', turns: 1 }]
  ];
  var RISKIER = [
    [13, 2, 'map', { bsr: ['4fde6'] }],
    [13, 3, 'card'],
    [13, 4, 'map', { bsr: ['4feec'] }],
    [13, 5, 'start', { kind: 'grave' }],
    [13, 6, 'task', { kind: 'terror', bsr: ['1f31b'] }],
    [13, 7, 'card'],
    [13, 8, 'map', { bsr: ['4ff40'] }],
    [13, 9, 'skip', { kind: 'pulledUnder', turns: 1, id: 'pulled' }],
    [13, 10, 'warp', { kind: 'swim', to: 'safe' }],
    [13, 11, 'map', { bsr: ['5009e'] }],
    [13, 12, 'task', { kind: 'roadblock', bsr: ['4cd52'] }],
    [13, 13, 'card'],
    [12, 13, 'map', { bsr: ['4ffb8'] }],
    [11, 13, 'map', { bsr: ['4bfde'] }],
    [10, 13, 'warp', { kind: 'current', to: 'pulled' }],
    [9, 13, 'safe', { kind: 'safe', id: 'safe' }],
    [8, 13, 'task', { kind: 'attack', bsr: ['34215'] }],
    [7, 13, 'map', { bsr: ['50155'] }],
    [6, 13, 'card'],
    [5, 13, 'move', { kind: 'evilGhost', n: -5 }],
    [4, 13, 'map', { bsr: ['50040'] }],
    [3, 13, 'move', { kind: 'ghostRun', n: 3 }],
    [2, 13, 'task', { kind: 'cat', bsr: ['19673'] }],
    [2, 12, 'map', { bsr: ['4bfde'] }]
  ];
  var SHARED = [
    [2, 11, 'card'],
    [1, 11, 'map', { bsr: ['501cc'] }],
    [0, 11, 'exit', { kind: 'exit' }]
  ];

  function buildBoard() {
    var spaces = {}, routes = {}, n = 0;
    function add(row, prefix) {
      var id = (row[3] && row[3].id) || (prefix + (++n));
      var sp = Object.assign({ id: id, type: row[2] }, at(row[0], row[1]), row[3] || {});
      delete sp.id; sp.id = id;
      spaces[id] = sp; return id;
    }
    var shared = SHARED.map(function (r) { return add(r, 's'); });
    n = 0; routes.longer = LONGER.map(function (r) { return add(r, 'L'); }).concat(shared);
    n = 0; routes.riskier = RISKIER.map(function (r) { return add(r, 'R'); }).concat(shared);
    return {
      id: 'chester-escape',
      title: "Chester's Escape",
      size: { w: 1000, h: 1000 },
      cell: CELL,
      spaces: spaces,
      routes: routes,
      routeInfo: {
        longer: { name: 'Longer route', blurb: 'Safer ground, more maps. ' + routes.longer.length + ' spaces to the gates.' },
        riskier: { name: 'Riskier route', blurb: 'Shorter, but the river and the graves are waiting. ' + routes.riskier.length + ' spaces.' }
      },
      starts: {
        longer: Object.assign(at(12, 1), { dir: 'left' }),
        riskier: Object.assign(at(13, 1), { dir: 'down' })
      },
      // Bonus maps: every roll that stops without a map draws one of these. All have an
      // easier difficulty than Expert+, so anyone can clear them.
      bonusMaps: ['4fdf9', '5013b', '4ffeb', '501cc', '4f073', '5004a',
        '551d8', '54b78', '53c54', '54b7e', '551b9', '54f58', '54568',
        '54b4d', '550b7', '544cc', '55036', '53a2d', '54b7a'],
      background: null       // designer can set an uploaded image (data URL); null = theme art
    };
  }

  // ---- themes ----------------------------------------------------------------
  var THEMES = {
    cemetery: {
      id: 'cemetery',
      name: 'Haunted cemetery',
      title: "Chester's Escape",
      tagline: 'Help Chester find his way out of the cemetery. If you dare.',
      goal: 'cemetery gates',
      stuck: 'grave',   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Grenze Gotisch', Georgia, serif",
      palette: { ground: '#4a6a2c', ground2: '#2f4a1d', stone: '#9aa0a3', stoneDark: '#5d6366', ink: '#2b2f31', accent: '#f2a33a', good: '#3fd04a', bad: '#8b5cf6', water: '#1d4f73' },
      card: { back: 'Chester’s Escape', treasure: 'Treasure card', trick: 'Trick card', task: 'Task card', fate: 'Fate card' },
      kinds: {
        cat:        { title: 'Chased by a cat!', icon: '🐈‍⬛' },
        roadblock:  { title: 'Road blocked!', icon: '🚧' },
        terror:     { title: "You've been terrorized!", icon: '👹' },
        attack:     { title: 'Personal attack!', icon: '😤' },
        ghostScare: { title: 'Scared by a ghost!', icon: '👻' },
        ghostRun:   { title: 'Run from the ghost!', icon: '🏃' },
        flowers:    { title: 'Flowers found!', icon: '💐' },
        evilGhost:  { title: 'Evil ghost got you!', icon: '☠️' },
        grave:      { title: 'Fell in a grave!', icon: '⚰️' },
        pulledUnder:{ title: 'Pulled under by a ghost!', icon: '🫧' },
        swim:       { title: 'Swim to safety!', icon: '🛟' },
        current:    { title: 'Taken by the current!', icon: '🌊' },
        bridge:     { title: 'Broken bridge!', icon: '🌉' },
        safe:       { title: 'Safe!', icon: '🪨' },
        exit:       { title: 'Cemetery gates', icon: '🚪' }
      },
      words: { card: ['CARD', 'DROP'], start: 'Start', longer: 'Longer route', riskier: 'Riskier route', escaped: 'You escaped!', results: 'Day {n} results' },
      routes: { longer: 'Safer ground, more maps. {n} spaces to the gates.', riskier: 'Shorter, but the river and the graves are waiting. {n} spaces.' }
    },
    christmas: {
      id: 'christmas',
      name: "Chester's Christmas",
      title: "Chester's Christmas",
      tagline: "Help Santa reach Chester's tombstone home with shiny crow gifts.",
      goal: 'tombstone home',
      stuck: 'snowgrave',   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Mountains of Christmas', Georgia, serif",
      taglineSize: 16,
      fontQuery: 'Mountains+of+Christmas:wght@700',
      hat: 'santa',
      banner: ['#d7263d', '#fff'],
      palette: { ground: '#e9f1f7', ground2: '#c9dbe8', stone: '#ffffff', stoneDark: '#9db4c6', ink: '#24384a', accent: '#d7263d', good: '#2fb35a', bad: '#3a6ea5', water: '#a9d6f0' },
      card: { back: 'Chester’s Christmas', treasure: 'Gift card', trick: 'Coal card', task: 'Carol card', fate: 'Snow globe' },
      kinds: {
        cat:        { title: 'Chased by a snowman!', icon: '⛄' },
        roadblock:  { title: 'Snowed in!', icon: '🌨️' },
        terror:     { title: 'Krampus spotted!', icon: '😈' },
        attack:     { title: 'Grumpy elf!', icon: '🧝' },
        ghostScare: { title: 'Brain freeze!', icon: '🥶' },
        ghostRun:   { title: 'Sled downhill!', icon: '🛷' },
        flowers:    { title: 'Found a candy cane!', icon: '🍬' },
        evilGhost:  { title: 'Avalanche!', icon: '🏔️' },
        grave:      { title: 'Stuck in a snowy grave!', icon: '🪦' },
        pulledUnder:{ title: 'Stuck in the slush!', icon: '🥾' },
        swim:       { title: 'Skate to safety!', icon: '⛸️' },
        current:    { title: 'Thin ice!', icon: '❄️' },
        bridge:     { title: 'Broken bridge!', icon: '🌉' },
        safe:       { title: 'Safe!', icon: '🕯️' },
        exit:       { title: "Chester's tombstone home", icon: '🪦' }
      },
      words: { card: ['GIFT', 'DROP'], start: 'Start', longer: 'Longer route', riskier: 'Riskier route', escaped: 'Gifts delivered!', results: 'Day {n} results', swim: 'Skate!' },
      routes: { longer: "Plowed paths, more maps. {n} spaces to Chester's tombstone.", riskier: 'Shorter, but the frozen river and the snowy graves are waiting. {n} spaces.' }
    },
    thanksgiving: {
      id: 'thanksgiving',
      name: 'Harvest Thanksgiving',
      title: "Chester's Thanksgiving",
      tagline: 'Help Chester reach the harvest feast before the pie is gone.',
      goal: 'feast table',
      stuck: 'mud',   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Cherry Swash', Georgia, serif",
      fontQuery: 'Cherry+Swash:wght@700',
      hat: 'pilgrim',
      titleSize: 60,
      taglineSize: 17,
      banner: ['#d9661f', '#fff4dc'],
      palette: { ground: '#e6bd6e', ground2: '#b07a34', stone: '#fff7e6', stoneDark: '#9a6a2e', ink: '#4a2a10', accent: '#d9661f', good: '#4f8a2b', bad: '#b23a1c', water: '#5f9bbd' },
      card: { back: 'Chester’s Thanksgiving', treasure: 'Harvest card', trick: 'Leftovers card', task: 'Chore card', fate: 'Wishbone card' },
      kinds: {
        cat:        { title: 'Chased by the farm cat!', icon: '🐈' },
        roadblock:  { title: 'Hay bales block the road!', icon: '🌾' },
        terror:     { title: 'The farmer saw you!', icon: '🧑‍🌾' },
        attack:     { title: 'Angry turkey!', icon: '🦃' },
        ghostScare: { title: 'Spooked by a scarecrow!', icon: '👒' },
        ghostRun:   { title: 'Ride the hay wagon!', icon: '🚜' },
        flowers:    { title: 'Found a corn cob!', icon: '🌽' },
        evilGhost:  { title: 'Cow stampede!', icon: '🐄' },
        grave:      { title: 'Fell in the mud pit!', icon: '🐖' },
        pulledUnder:{ title: 'Stuck in the cranberry bog!', icon: '🥾' },
        swim:       { title: 'Paddle to safety!', icon: '🛶' },
        current:    { title: 'Swept down the creek!', icon: '🌊' },
        bridge:     { title: 'Broken bridge!', icon: '🌉' },
        safe:       { title: 'Safe!', icon: '🍂' },
        exit:       { title: 'The feast table', icon: '🍽️' }
      },
      words: { card: ['PIE', 'DROP'], start: 'Start', longer: 'Longer route', riskier: 'Riskier route', escaped: 'Made it to the feast!', results: 'Day {n} results', swim: 'Paddle!' },
      routes: { longer: 'Through the fields, more maps. {n} spaces to the feast table.', riskier: 'Shorter, but the creek and the scarecrows are waiting. {n} spaces.' }
    },
    "taco-halloween": {
      id: "taco-halloween",
      family: 'taco',
      name: "Taco's Halloween",
      title: "Taco's Halloween",
      tagline: "Help Taco reach the haunted house.",
      goal: "haunted house",
      stuck: "grave",   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Creepster', Georgia, serif",
      fontQuery: "Creepster",
      hero: 'taco',
      hat: "witch",
      look: "halloween",
      art: "img/themes/taco-halloween.jpg?v=20261020",   // Hummingbird's board art, title included
      artHero: {"src": "img/themes/taco-halloween-taco.png?v=20261020", "x": 117.22, "y": 55.02, "w": 90.91, "h": 78.15, "move": "hop"},
      banner: ["#ff8a2b", "#2a1040"],
      palette: {"ground": "#b9a3e3", "ground2": "#7d62b8", "stone": "#fff8ef", "stoneDark": "#8a6fb0", "ink": "#3b1d4a", "accent": "#ff8a2b", "good": "#4caf50", "bad": "#8e44ad", "water": "#7d62b8"},
      card: {"back": "Taco’s Halloween", "treasure": "Treat card", "trick": "Trick card", "task": "Spell card", "fate": "Potion card"},
      kinds: {
        cat: { title: "Chased by a black cat!", icon: "🐈‍⬛" },
        roadblock: { title: "Pumpkin pileup!", icon: "🎃" },
        terror: { title: "A witch spotted you!", icon: "🧙" },
        attack: { title: "Bat swarm!", icon: "🦇" },
        ghostScare: { title: "Spooked by a ghost!", icon: "👻" },
        ghostRun: { title: "Run from the ghost!", icon: "🏃" },
        flowers: { title: "Found candy!", icon: "🍬" },
        evilGhost: { title: "Zombie chase!", icon: "🧟" },
        grave: { title: "Fell in a grave!", icon: "⚰️" },
        pulledUnder: { title: "Caught in a spider web!", icon: "🕸️" },
        swim: { title: "Broom ride to safety!", icon: "🧹" },
        current: { title: "Swept into the fog!", icon: "🌫️" },
        safe: { title: "Safe!", icon: "🕯️" },
        exit: { title: "Haunted house", icon: "🏚️" }
      },
      words: {"card": ["CANDY", "DROP"], "start": "Start", "longer": "Longer route", "riskier": "Riskier route", "escaped": "Made it to the haunted house!", "results": "Day {n} results", "swim": "Fly!"},
      routes: {"longer": "The long way around, more maps. {n} spaces to the haunted house.", "riskier": "Shorter, but the ghosts are waiting. {n} spaces."}
    },
    "taco-thanksgiving": {
      id: "taco-thanksgiving",
      family: 'taco',
      name: "Taco's Thanksgiving",
      title: "Taco's Thanksgiving",
      tagline: "Help Taco get to Thanksgiving dinner.",
      goal: "dinner table",
      stuck: "mud",   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Cherry Swash', Georgia, serif",
      fontQuery: "Cherry+Swash:wght@700",
      hero: 'taco',
      hat: "pilgrim",
      look: "thanksgiving",
      art: "img/themes/taco-thanksgiving.jpg?v=20261020",   // Hummingbird's board art, title included
      mapSet: 'taco-thanksgiving',   // Taco's Thanksgiving playlist, 50 maps
      shot: "img/boards/taco-thanksgiving.jpg?v=20261101b",   // the board with its maps, for the day-before Discord post
      artHero: {"src": "img/themes/taco-thanksgiving-taco.png?v=20261020", "x": 126.0, "y": 122.01, "w": 121.21, "h": 79.74, "move": "hop"},
      banner: ["#d9661f", "#fff4dc"],
      palette: {"ground": "#f3d27a", "ground2": "#d9a24a", "stone": "#fff7e6", "stoneDark": "#9a6a2e", "ink": "#4a2a10", "accent": "#d9661f", "good": "#4f8a2b", "bad": "#b23a1c", "water": "#5f9bbd"},
      card: {"back": "Taco’s Thanksgiving", "treasure": "Harvest card", "trick": "Leftovers card", "task": "Chore card", "fate": "Wishbone card"},
      kinds: {
        cat: { title: "Chased by the farm cat!", icon: "🐈" },
        roadblock: { title: "Hay bales block the road!", icon: "🌾" },
        terror: { title: "The farmer saw you!", icon: "🧑‍🌾" },
        attack: { title: "Angry turkey!", icon: "🦃" },
        ghostScare: { title: "Spooked by a scarecrow!", icon: "👒" },
        ghostRun: { title: "Ride the hay wagon!", icon: "🚜" },
        flowers: { title: "Found a corn cob!", icon: "🌽" },
        evilGhost: { title: "Cow stampede!", icon: "🐄" },
        grave: { title: "Fell in the mud pit!", icon: "🐖" },
        pulledUnder: { title: "Stuck in the cranberry bog!", icon: "🥾" },
        swim: { title: "Hop the stepping stones!", icon: "🪨" },
        current: { title: "Swept down the creek!", icon: "🌊" },
        safe: { title: "Safe!", icon: "🍂" },
        exit: { title: "Thanksgiving dinner", icon: "🍽️" }
      },
      words: {"card": ["PIE", "DROP"], "start": "Start", "longer": "Longer route", "riskier": "Riskier route", "escaped": "Made it to dinner!", "results": "Day {n} results", "swim": "Hop across!"},
      routes: {"longer": "Through the fields, more maps. {n} spaces to dinner.", "riskier": "Shorter, but the creek is waiting. {n} spaces."}
    },
    "taco-christmas": {
      id: "taco-christmas",
      family: 'taco',
      name: "Taco's Christmas",
      title: "Taco's Christmas",
      tagline: "Help Taco get to Santa's house.",
      goal: "door of Santa's house",   // always reads after "the", like "made it to the door of Santa's house"
      stuck: "snowdrift",   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Mountains of Christmas', Georgia, serif",
      fontQuery: "Mountains+of+Christmas:wght@700",
      hero: 'taco',
      hat: "santa",
      look: "christmas",
      art: "img/themes/taco-christmas.jpg?v=20261020",   // Hummingbird's board art, title included
      mapSet: 'taco-christmas',   // Taco's Christmas playlist, 50 maps
      shot: "img/boards/taco-christmas.jpg?v=20261126a",   // the board with its maps, for the day-before Discord post
      thumb: "img/themes/taco-christmas-thumb.png?v=20261127a",   // hummingbird's clean taco for Discord posts (the board cutout looked rough there)
      artHero: {"src": "img/themes/taco-christmas-taco.png?v=20261020", "x": 74.96, "y": 66.99, "w": 146.73, "h": 114.04, "move": "hill", "clip": "M47.0,35.1 L248.0,35.1 L248.0,190.0 L244.8,189.0 L241.6,187.9 L238.4,187.0 L235.2,186.0 L232.1,185.1 L228.9,184.2 L225.7,183.4 L222.5,182.5 L219.3,181.7 L216.1,181.0 L212.9,180.2 L209.7,179.5 L206.5,178.8 L203.3,178.2 L200.2,177.6 L197.0,177.0 L193.8,176.5 L190.6,175.9 L187.4,175.4 L184.2,175.0 L181.0,174.5 L177.8,174.1 L174.6,173.8 L171.5,173.4 L168.3,173.1 L165.1,172.8 L161.9,172.6 L158.7,172.4 L155.5,172.2 L152.3,172.0 L149.1,171.9 L145.9,171.8 L142.7,171.7 L139.6,171.7 L136.4,171.7 L133.2,171.7 L130.0,171.8 L126.8,171.9 L123.6,172.0 L120.4,172.1 L117.2,172.3 L114.0,172.5 L110.8,172.7 L107.7,173.0 L104.5,173.3 L101.3,173.6 L98.1,174.0 L94.9,174.4 L91.7,174.8 L88.5,175.2 L85.3,175.7 L82.1,176.2 L78.9,176.8 L75.8,177.3 L72.6,177.9 L69.4,178.6 L66.2,179.2 L63.0,179.9 L59.8,180.7 L56.6,181.4 L53.4,182.2 L50.2,183.0 L47.0,183.9 Z"},
      banner: ["#d7263d", "#fff"],
      palette: {"ground": "#e9f1f7", "ground2": "#c9dbe8", "stone": "#ffffff", "stoneDark": "#9db4c6", "ink": "#24384a", "accent": "#d7263d", "good": "#2fb35a", "bad": "#3a6ea5", "water": "#a9d6f0"},
      card: {"back": "Taco’s Christmas", "treasure": "Gift card", "trick": "Coal card", "task": "Carol card", "fate": "Snow globe"},
      kinds: {
        cat: { title: "Chased by a snowman!", icon: "⛄" },
        roadblock: { title: "Snowed in!", icon: "🌨️" },
        terror: { title: "Krampus spotted!", icon: "😈" },
        attack: { title: "Grumpy elf!", icon: "🧝" },
        ghostScare: { title: "Brain freeze!", icon: "🥶" },
        ghostRun: { title: "Sled downhill!", icon: "🛷" },
        flowers: { title: "Found a candy cane!", icon: "🍬" },
        evilGhost: { title: "Avalanche!", icon: "🏔️" },
        grave: { title: "Buried in a snowdrift!", icon: "🧊" },
        pulledUnder: { title: "Stuck in the slush!", icon: "🥾" },
        swim: { title: "Skate to safety!", icon: "⛸️" },
        current: { title: "Thin ice!", icon: "❄️" },
        safe: { title: "Safe!", icon: "🕯️" },
        exit: { title: "Santa's house", icon: "🏠" }
      },
      words: {"card": ["GIFT", "DROP"], "start": "Start", "longer": "Longer route", "riskier": "Riskier route", "escaped": "Made it to Santa's!", "results": "Day {n} results", "swim": "Skate!"},
      routes: {"longer": "Plowed paths, more maps. {n} spaces to Santa's house.", "riskier": "Shorter, but the frozen river is waiting. {n} spaces."}
    },
    "taco-newyear": {
      id: "taco-newyear",
      family: 'taco',
      name: "Taco's Lunar New Year",
      title: "Taco's Lunar New Year",
      tagline: "Help Taco get to the Dragon's Palace.",
      goal: "gates of the Dragon's Palace",   // always reads after "the"
      stuck: "peonies",   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Cherry Swash', Georgia, serif",
      fontQuery: "Cherry+Swash:wght@700",
      hero: 'taco',
      hat: "flower",
      look: "newyear",
      art: "img/themes/taco-newyear.jpg?v=20261222",   // Hummingbird's board art, title included. The goat above the title is for 2027, the Year of the Goat
      thumb: "img/themes/taco-newyear-thumb.png?v=20261222",   // Hummingbird's Taco for Discord posts
      artHero: {"src": "img/themes/taco-newyear-taco.webp?v=20261222", "x": 88, "y": 72, "w": 118, "h": 95.2, "move": "hop"},
      // Pieces lifted off the art so they can move: [move, turning point x, y]. The art has plain sky behind them, so they are always drawn.
      artLayers: [
        {"src": "img/themes/taco-newyear-lantern1.webp?v=20261222", "x": 15.95, "y": 58.21, "w": 74.96, "h": 112.44, "move": "swing", "at": [52.6, 58]},
        {"src": "img/themes/taco-newyear-lantern2.webp?v=20261222", "x": 893.94, "y": 50.24, "w": 77.35, "h": 120.41, "move": "swing", "at": [932.2, 60]},
        {"src": "img/themes/taco-newyear-branch1.webp?v=20261222", "x": 0, "y": 0, "w": 240.83, "h": 118.02, "move": "sway", "at": [0, 78]},
        {"src": "img/themes/taco-newyear-branch2.webp?v=20261222", "x": 0, "y": 146.73, "w": 140.35, "h": 137.16, "move": "sway", "at": [0, 238]},
        {"src": "img/themes/taco-newyear-branch3.webp?v=20261222", "x": 716.11, "y": 4.78, "w": 283.89, "h": 130.78, "move": "sway", "at": [1000, 90]},
        {"src": "img/themes/taco-newyear-branch4.webp?v=20261222", "x": 829.35, "y": 169.06, "w": 170.65, "h": 149.92, "move": "sway", "at": [1000, 290]},
        {"src": "img/themes/taco-newyear-dragon.webp?v=20261222", "x": 575.76, "y": 0, "w": 143.54, "h": 82.93, "move": "float", "at": [650, 42]}
      ],
      // This theme's own changes to the built-in board, by space id (see themeSpaces). On the plain board the Riskier route
      // won 1st place about 95% of the time with five players on each route; with these it's about 65%, and the podium is even.
      spaces: {
        L12: { n: 6 },                                      // the tangerine: ahead 6, not 2
        L23: { type: 'warp', kind: 'swim', to: 'L33' },     // the first tea stop is a boat, 10 spaces ahead
        R8: { to: 'R12' }                                   // the Riskier boat lands 3 spaces before Safe
      },
      // Dotted paths for those boats, from > to: start x, y, bend x, y, end x, y. The usual curve would run behind other spaces.
      paths: { 'L23>L33': [276, 256, 480, 330, 411, 500], 'R8>R12': [852, 692, 762, 764, 818, 848] },
      banner: ["#f2c046", "#a4142a"],
      palette: {"ground": "#3f74e8", "ground2": "#123a9a", "stone": "#fffaf0", "stoneDark": "#c9921c", "ink": "#5a0f14", "accent": "#f2c046", "good": "#35d06a", "bad": "#d7263d", "water": "#2a6bd8"},
      card: {"back": "Taco’s Lunar New Year", "treasure": "Red envelope", "trick": "Firecracker card", "task": "Drum card", "fate": "Lantern card"},
      kinds: {
        cat: { title: "Ducks in the way!", icon: "🦆" },
        roadblock: { title: "The bridge is packed!", icon: "🌉" },
        terror: { title: "The gatekeeper wants a song!", icon: "🎺" },
        attack: { title: "Tangled in kite string!", icon: "🪁" },
        ghostScare: { title: "Stopped for tea!", icon: "🍵" },
        ghostRun: { title: "Joined the lion dance!", icon: "🦁" },
        flowers: { title: "Found a tangerine!", icon: "🍊" },
        evilGhost: { title: "Swept back by the wind!", icon: "💨" },
        grave: { title: "Rolled down the hill!", icon: "⛰️" },
        pulledUnder: { title: "Stuck in the reeds!", icon: "🌾" },
        swim: { title: "Hop on a boat!", icon: "🛶" },
        current: { title: "Caught in the current!", icon: "🌊" },
        safe: { title: "Safe!", icon: "🏮" },
        exit: { title: "Dragon's Palace", icon: "🐉" }
      },
      words: {"card": ["LUCKY", "DROP"], "start": "Start", "longer": "Longer route", "riskier": "Riskier route", "escaped": "Made it to the palace!", "results": "Day {n} results", "swim": "Sail!"},
      routes: {"longer": "The long way through the blossoms, more maps. {n} spaces to the palace.", "riskier": "Shorter, but the stream is waiting. {n} spaces."}
    },
    "taco-valentine": {
      id: "taco-valentine",
      family: 'taco',
      name: "Taco's Valentine's Day",
      title: "Taco's Valentine's Day",
      tagline: "Help Taco deliver a valentine.",
      goal: "mailbox",
      stuck: "letters",   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Pacifico', Georgia, serif",
      fontQuery: "Pacifico",
      hero: 'taco',
      hat: "heart",
      look: "valentine",
      art: "img/themes/taco-valentine.jpg?v=20261020",   // Hummingbird's board art, title included
      artHero: {"src": "img/themes/taco-valentine-taco.png?v=20261020", "x": 137.16, "y": 120.41, "w": 120.41, "h": 70.18, "move": "hop"},
      banner: ["#ff4d6d", "#fff0f4"],
      palette: {"ground": "#ffd6e0", "ground2": "#f7a8bd", "stone": "#ffffff", "stoneDark": "#d68aa0", "ink": "#7a1030", "accent": "#ff4d6d", "good": "#2fb35a", "bad": "#c2185b", "water": "#f7a8bd"},
      card: {"back": "Taco’s Valentine’s Day", "treasure": "Sweetheart card", "trick": "Heartbreak card", "task": "Love note card", "fate": "Cupid card"},
      kinds: {
        cat: { title: "Chased by a kitten!", icon: "🐱" },
        roadblock: { title: "Rose bushes block the path!", icon: "🌹" },
        terror: { title: "Cupid missed!", icon: "💘" },
        attack: { title: "Jealous pigeon!", icon: "🐦" },
        ghostScare: { title: "Got shy!", icon: "😳" },
        ghostRun: { title: "Run to the mailbox!", icon: "🏃" },
        flowers: { title: "Found a bouquet!", icon: "💐" },
        evilGhost: { title: "Lost the valentine!", icon: "💔" },
        grave: { title: "Back to write a new one!", icon: "✍️" },
        pulledUnder: { title: "Stuck in the snow!", icon: "☃️" },
        swim: { title: "Hop the stones!", icon: "🪨" },
        current: { title: "Blown away by the wind!", icon: "🌬️" },
        safe: { title: "Safe!", icon: "💗" },
        exit: { title: "Valentine mailbox", icon: "📮" }
      },
      words: {"card": ["HEART", "DROP"], "start": "Start", "longer": "Longer route", "riskier": "Riskier route", "escaped": "Valentine delivered!", "results": "Day {n} results", "swim": "Hop!"},
      routes: {"longer": "The scenic way, more maps. {n} spaces to the mailbox.", "riskier": "Shorter, but the wind is waiting. {n} spaces."}
    },
    "taco-easter": {
      id: "taco-easter",
      family: 'taco',
      name: "Taco's Easter",
      title: "Taco's Easter",
      tagline: "Help Taco find the Easter basket.",
      goal: "Easter basket",
      stuck: "rabbithole",   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Sniglet', system-ui, sans-serif",
      fontQuery: "Sniglet:wght@800",
      hero: 'taco',
      hat: "bunny",
      look: "spring",
      art: "img/themes/taco-easter.jpg?v=20261020",   // Hummingbird's board art, title included
      artHero: {"src": "img/themes/taco-easter-taco.png?v=20261020", "x": 76.56, "y": 87.72, "w": 125.2, "h": 113.24, "move": "hill", "clip": "M48.6,55.8 L227.3,55.8 L227.3,181.3 L224.1,181.8 L220.9,182.3 L217.7,182.8 L214.5,183.3 L211.3,183.7 L208.1,184.2 L204.9,184.7 L201.8,185.1 L198.6,185.5 L195.4,186.0 L192.2,186.4 L189.0,186.8 L185.8,187.2 L182.6,187.6 L179.4,188.0 L176.2,188.4 L173.0,188.8 L169.9,189.1 L166.7,189.5 L163.5,189.8 L160.3,190.2 L157.1,190.5 L153.9,190.9 L150.7,191.2 L147.5,191.5 L144.3,191.8 L141.1,192.1 L138.0,192.4 L134.8,192.6 L131.6,192.9 L128.4,193.2 L125.2,193.4 L122.0,193.7 L118.8,193.9 L115.6,194.2 L112.4,194.4 L109.3,194.6 L106.1,194.8 L102.9,195.0 L99.7,195.2 L96.5,195.4 L93.3,195.6 L90.1,195.7 L86.9,195.9 L83.7,196.0 L80.5,196.2 L77.4,196.3 L74.2,196.4 L71.0,196.6 L67.8,196.7 L64.6,196.8 L61.4,196.9 L58.2,197.0 L55.0,197.0 L51.8,197.1 L48.6,197.2 Z"},
      banner: ["#e75480", "#fff"],
      palette: {"ground": "#c9e98a", "ground2": "#8cc152", "stone": "#ffffff", "stoneDark": "#8fb06a", "ink": "#2f4a1d", "accent": "#e75480", "good": "#3fa34d", "bad": "#e75480", "water": "#7fc8f8"},
      card: {"back": "Taco’s Easter", "treasure": "Egg card", "trick": "Rain card", "task": "Hunt card", "fate": "Basket card"},
      kinds: {
        cat: { title: "Chased by a puppy!", icon: "🐶" },
        roadblock: { title: "Spring shower!", icon: "🌧️" },
        terror: { title: "The gardener saw you!", icon: "🧑‍🌾" },
        attack: { title: "Angry goose!", icon: "🦆" },
        ghostScare: { title: "A bee buzzed by!", icon: "🐝" },
        ghostRun: { title: "Hop like a bunny!", icon: "🐇" },
        flowers: { title: "Found an egg!", icon: "🥚" },
        evilGhost: { title: "Lamb stampede!", icon: "🐑" },
        grave: { title: "Fell in a rabbit hole!", icon: "🕳️" },
        pulledUnder: { title: "Stuck in the mud!", icon: "🥾" },
        swim: { title: "Hop the stones!", icon: "🪨" },
        current: { title: "Swept down the stream!", icon: "🌊" },
        safe: { title: "Safe!", icon: "🌷" },
        exit: { title: "Easter basket", icon: "🧺" }
      },
      words: {"card": ["EGG", "DROP"], "start": "Start", "longer": "Longer route", "riskier": "Riskier route", "escaped": "Found the basket!", "results": "Day {n} results", "swim": "Hop!"},
      routes: {"longer": "Across the meadow, more maps. {n} spaces to the basket.", "riskier": "Shorter, but the stream is waiting. {n} spaces."}
    },
    "taco-summer": {
      id: "taco-summer",
      family: 'taco',
      name: "Taco's Summer",
      title: "Taco's Summer",
      tagline: "Help Taco reach the beach party.",
      goal: "beach party",
      stuck: "sand",   // the Stuck! reaction drawing: this theme's back-to-start spot
      font: "'Sniglet', system-ui, sans-serif",
      fontQuery: "Sniglet:wght@800",
      hero: 'taco',
      hat: "shades",
      look: "summer",
      art: "img/themes/taco-summer.jpg?v=20261020",   // Hummingbird's board art, title included
      artHero: {"src": "img/themes/taco-summer-taco.png?v=20261020", "x": 102.87, "y": 126.0, "w": 130.78, "h": 66.99, "move": "hop"},
      banner: ["#ffb703", "#0b4f6c"],
      palette: {"ground": "#f6dfae", "ground2": "#e8c27f", "stone": "#ffffff", "stoneDark": "#c9a46a", "ink": "#0b4f6c", "accent": "#ffb703", "good": "#2fb35a", "bad": "#ff7b00", "water": "#3ab0e2"},
      card: {"back": "Taco’s Summer", "treasure": "Sunshine card", "trick": "Sunburn card", "task": "Beach card", "fate": "Seashell card"},
      kinds: {
        cat: { title: "Chased by a seagull!", icon: "🐦" },
        roadblock: { title: "Sandcastle in the way!", icon: "🏰" },
        terror: { title: "Lifeguard whistle!", icon: "🛟" },
        attack: { title: "Crab pinch!", icon: "🦀" },
        ghostScare: { title: "Sunburn!", icon: "🥵" },
        ghostRun: { title: "Ride a wave!", icon: "🏄" },
        flowers: { title: "Found a seashell!", icon: "🐚" },
        evilGhost: { title: "Big wave!", icon: "🌊" },
        grave: { title: "Buried in the sand!", icon: "🏖️" },
        pulledUnder: { title: "Stuck in the sand!", icon: "🩴" },
        swim: { title: "Swim to safety!", icon: "🏊" },
        current: { title: "Rip current!", icon: "🌀" },
        safe: { title: "Safe!", icon: "🌴" },
        exit: { title: "Beach party", icon: "🎉" }
      },
      words: {"card": ["SUN", "DROP"], "start": "Start", "longer": "Longer route", "riskier": "Riskier route", "escaped": "Made it to the party!", "results": "Day {n} results", "swim": "Swim!"},
      routes: {"longer": "Down the boardwalk, more maps. {n} spaces to the party.", "riskier": "Shorter, but the waves are waiting. {n} spaces."}
    }
  };

  // Chester's Snowy Escape: LumberJack's GenX winter theme. It looks like Chester's Christmas and plays with
  // her own 10 picture cards instead of the usual 20. The art is the whole card, words included, so each
  // card's move is set here to match what it says. Five go ahead and five go back.
  var SNOWY_DECK = [
    ['s01', 1, 'candy-cane', 'Candy cane', '🍬', 'Chester found a candy cane...'],
    ['s02', 1, 'mistletoe', 'Mistletoe', '💞', 'Chester saw mistletoe and thought of Hazel...'],
    ['s03', 1, 'jingle-bells', 'Jingle bells', '🔔', 'Chester found some shiny jingle bells...'],
    ['s04', 2, 'ice-slide', 'Slides on the ice', '⛸️', 'Chester slides on the ice!!'],
    ['s05', 2, 'nice-elf', 'A nice elf', '🧝', 'A nice elf helped Chester today!!'],
    ['s06', -1, 'fruitcake', 'Fruitcake', '🍰', 'Chester found some fruitcake...'],
    ['s07', -1, 'carolers', 'Carolers', '🎶', 'Chester met some carolers...'],
    ['s08', -1, 'reindeer', 'Reindeer poop', '💩', 'Chester stepped in reindeer poop...'],
    ['s09', -2, 'ice-slip', 'Slips on the ice', '🥶', 'Chester slips on the ice!!'],
    ['s10', -2, 'grumpy-elf', 'A grumpy elf', '😠', 'A grumpy elf slowed Chester down today!!']
  ].map(function (c) {
    return { id: c[0], cls: c[1] > 0 ? 'treasure' : 'trick', title: c[3], art: c[4], text: c[5], full: 'img/cards/snowy/' + c[2] + '.webp?v=20261112', effects: [{ type: 'move', n: c[1] }] };
  });
  THEMES.snowy = (function () {
    // Plain winter, not Christmas: Chester in a knit beanie and scarf like on her cards, snowy pines and lanterns,
    // and winter names for everything. Fonts and colors come from Chester's Christmas.
    var t = JSON.parse(JSON.stringify(THEMES.christmas));
    t.id = 'snowy'; t.look = 'snowy'; t.hat = 'beanie';
    t.favBg = '#cfe6fb';   // icy blue behind Chester in the browser tab, instead of the usual orange
    t.thumb = 'img/themes/snowy-thumb.jpg?v=20261112';   // the picture on its Discord posts
    t.shot = 'img/boards/snowy-accscape.jpg?v=20261127a';   // LumberJack's board, for the day-before Discord post
    t.name = "Chester's Snowy Escape"; t.title = "Chester's Snowy Escape";
    t.tagline = 'Help Chester find his way home to his cabin before the snow gets any deeper.';
    t.goal = 'cabin';
    t.stuck = 'snowdrift';   // Stuck! shows Chester in a snowdrift, like its back-to-start space
    t.card = { back: "Chester's Snowy Escape", treasure: 'Snowflake card', trick: 'Icicle card', task: 'Snowball card', fate: 'Snow globe' };
    t.kinds = {
      cat:        { title: 'Chased by a snowman!', icon: '⛄' },
      roadblock:  { title: 'Snowed in!', icon: '🌨️' },
      terror:     { title: 'Yeti spotted!', icon: '👣' },
      attack:     { title: 'Lost a mitten!', icon: '🧤' },
      ghostScare: { title: 'Brain freeze!', icon: '🥶' },
      ghostRun:   { title: 'Sled downhill!', icon: '🛷' },
      flowers:    { title: 'Found hot cocoa!', icon: '☕' },
      evilGhost:  { title: 'Avalanche!', icon: '🏔️' },
      grave:      { title: 'Buried in a snowdrift!', icon: '🧊' },
      pulledUnder:{ title: 'Stuck in the slush!', icon: '🥾' },
      swim:       { title: 'Skate to safety!', icon: '⛸️' },
      current:    { title: 'Thin ice!', icon: '❄️' },
      bridge:     { title: 'Broken bridge!', icon: '🌉' },
      safe:       { title: 'Safe!', icon: '🔥' },
      exit:       { title: "Chester's cabin", icon: '🏡' }
    };
    t.words = { card: ['SNOW', 'DROP'], start: 'Start', longer: 'Longer route', riskier: 'Riskier route', escaped: 'Made it home!', results: 'Day {n} results', swim: 'Skate!' };
    t.routes = { longer: 'Packed snow trails, the long way around. {n} spaces to the cabin.', riskier: 'Shorter, but the frozen river and the deep drifts are waiting. {n} spaces.' };
    t.deck = SNOWY_DECK;
    t.accBoard = snowyAccScape;   // her own board, for AccSaber games (boardFor)
    return t;
  })();
  // LumberJack's board, Chester's Snowy AccScape. Its art draws the spaces. No space has a map, so only AccSaber games
  // use it; a Snowy map game plays on the built-in board. [x, y] is each space's middle on the art.
  function snowyAccScape() {
    var blank = {
        s1: [176, 750], s2: [112, 687], L7: [715, 212], L8: [716, 270], L10: [715, 386], L11: [716, 507], L12: [718, 564], L13: [657, 563],
        L14: [599, 564], L15: [540, 564], L16: [539, 501], L18: [539, 383], L19: [539, 321], L20: [539, 259], L21: [542, 199], L22: [478, 201],
        L24: [354, 200], L25: [292, 198], L26: [292, 259], L28: [294, 380], L29: [354, 379], L30: [416, 380], L31: [418, 440], L32: [418, 503],
        L33: [357, 501], L34: [296, 503], L35: [236, 502], L37: [174, 562], L38: [175, 627], R4: [900, 446], pulled: [902, 695], R8: [903, 754],
        R9: [902, 811], R11: [843, 871], R12: [786, 869], R13: [727, 871], safe: [607, 871], R15: [544, 872], R17: [418, 871], R18: [360, 871],
        R19: [300, 873], R21: [175, 872], R22: [176, 810]
      }, card = {
        L9: [717, 327], L17: [538, 440], L23: [417, 200], L27: [294, 320], L36: [175, 503], L39: [178, 688], R3: [901, 387], R5: [899, 509],
        R10: [901, 871], R16: [482, 871], R20: [239, 873], x1: [717, 446]
      }, spaces = {
        s3: { type: 'exit', kind: 'exit', x: 48, y: 687 },
        R6: { type: 'start', kind: 'evilGhost', x: 902, y: 567 },
        R7: { type: 'warp', kind: 'swim', to: 'R13', x: 904, y: 633 },
        R14: { type: 'warp', kind: 'current', to: 'pulled', x: 666, y: 872 }
      };
    Object.keys(blank).forEach(function (id) { spaces[id] = { id: id, type: 'blank', x: blank[id][0], y: blank[id][1], msg: 'Roll again after completing at least one daily AccSaber mission tomorrow.' }; });
    Object.keys(card).forEach(function (id) { spaces[id] = { id: id, type: 'card', x: card[id][0], y: card[id][1] }; });
    Object.keys(spaces).forEach(function (id) { spaces[id].id = id; });
    return {
      id: 'chester-escape', title: "Chester's Snowy AccScape", size: { w: 1000, h: 1000 }, cell: 64, spaces: spaces,
      routes: {
        longer: ['L7', 'L8', 'L9', 'L10', 'x1', 'L11', 'L12', 'L13', 'L14', 'L15', 'L16', 'L17', 'L18', 'L19', 'L20', 'L21', 'L22', 'L23', 'L24', 'L25', 'L26', 'L27', 'L28', 'L29', 'L30', 'L31', 'L32', 'L33', 'L34', 'L35', 'L36', 'L37', 'L38', 'L39', 's2', 's3'],
        riskier: ['R3', 'R4', 'R5', 'R6', 'R7', 'pulled', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'safe', 'R15', 'R16', 'R17', 'R18', 'R19', 'R20', 'R21', 'R22', 's1', 'L39', 's2', 's3']
      },
      routeInfo: {'longer': {'name': 'Longer route', 'blurb': 'Safer ground, but 10 spaces more to get home (36 spaces).'}, 'riskier': {'name': 'Riskier route', 'blurb': 'Shorter, but the avalanche and the broken bridge are waiting (26 spaces).'}},
      starts: {'longer': {'x': 776, 'y': 213, 'dir': 'left'}, 'riskier': {'x': 900, 'y': 326, 'dir': 'down'}},
      bonusMaps: [], background: 'img/themes/genx-accscape-2.webp?v=20261112', artSpaces: true
    };
  }

  // ---- cards -------------------------------------------------------------------
  // Same 20 effects in every theme, so balance stays the same. Only the words change.
  // A theme with its own deck (picture cards) uses that instead.
  var EFFECTS = [
    { id: 'c01', cls: 'treasure', effects: [{ type: 'move', n: 2 }] },
    { id: 'c02', cls: 'treasure', effects: [{ type: 'move', n: 3 }] },
    { id: 'c03', cls: 'treasure', effects: [{ type: 'toNext', kind: 'map' }] },
    { id: 'c04', cls: 'treasure', effects: [{ type: 'again' }] },
    { id: 'c05', cls: 'treasure', effects: [{ type: 'shield' }] },
    { id: 'c06', cls: 'treasure', effects: [{ type: 'move', n: 4 }] },
    { id: 'c07', cls: 'treasure', effects: [{ type: 'move', n: 1 }] },
    { id: 'c08', cls: 'treasure', effects: [{ type: 'move', n: 2 }] },
    { id: 'c09', cls: 'trick', effects: [{ type: 'move', n: -3 }] },
    { id: 'c10', cls: 'trick', effects: [{ type: 'skip', turns: 1 }] },
    { id: 'c11', cls: 'trick', effects: [{ type: 'move', n: -2 }] },
    { id: 'c12', cls: 'trick', effects: [{ type: 'skip', turns: 1 }] },
    { id: 'c13', cls: 'trick', effects: [{ type: 'move', n: -1 }] },
    { id: 'c14', cls: 'trick', effects: [{ type: 'skip', turns: 2 }] },
    { id: 'c15', cls: 'trick', effects: [{ type: 'move', n: -2 }] },
    { id: 'c16', cls: 'task', effects: [{ type: 'task' }] },
    { id: 'c17', cls: 'task', effects: [{ type: 'task' }] },
    { id: 'c18', cls: 'task', effects: [{ type: 'move', n: 1 }, { type: 'task' }] },
    { id: 'c19', cls: 'fate', effects: [] },
    { id: 'c20', cls: 'fate', effects: [{ type: 'move', n: 2 }, { type: 'skip', turns: 1 }] }
  ];

  var WORDS = {
    cemetery: {
      c01: ['Energized', '⚡', "Chester is feeling energized. He can't wait to see his girlfriend, Hazel."],
      c02: ['Tailwind', '🌬️', 'A cold gust lifts Chester over three headstones.'],
      c03: ["Hazel's whistle", '🎵', 'Hazel whistles from the gates. Chester flies straight to the next map.'],
      c04: ['Lucky wishbone', '🍀', 'Chester finds a wishbone under the cypress tree.'],
      c05: ['Garlic necklace', '🧄', 'Nothing undead will touch Chester now.'],
      c06: ['Secret crypt passage', '🗝️', 'A loose stone slides away and opens a shortcut.'],
      c07: ['Lantern light', '🏮', 'The groundskeeper lights the path for a moment.'],
      c08: ['Raven escort', '🐦‍⬛', "Chester's cousin shows him a gap in the fence."],
      c09: ['Ghosts got you', '👻', 'Two ghosts drag Chester back toward the chapel.'],
      c10: ['Tangled in cobwebs', '🕸️', 'It takes Chester all night to get free.'],
      c11: ['Black cat', '🐈‍⬛', 'A black cat crosses his path. Chester backs away slowly.'],
      c12: ['Thick fog', '🌫️', "Chester can't see his own wings. Better wait it out."],
      c13: ['Tripped on a headstone', '🪦', 'Ouch. That one was not there a minute ago.'],
      c14: ["Witch's hex", '🧙', 'A curse freezes Chester in place.'],
      c15: ['Owl ambush', '🦉', 'An owl swoops in and Chester flees the wrong way.'],
      c16: ["The organist's request", '🎹', "The ghost organist won't let Chester pass until he hears one more song."],
      c17: ['Skeleton dance-off', '💀', 'The skeletons challenge Chester to a dance. Winner walks out.'],
      c18: ['Graveyard shift', '⛏️', 'Help the groundskeeper finish his playlist. He walks you one space closer.'],
      c19: ['Moonlit rest', '🌕', 'Chester perches on a headstone and takes in the view.'],
      c20: ['Bat swarm', '🦇', 'Bats everywhere! Chester dives ahead, then hides until morning.']
    },
    christmas: {
      c01: ['Extra cocoa', '☕', 'Santa downs a mug of cocoa and picks up the pace.'],
      c02: ['Polar tailwind', '🌬️', 'A north wind pushes the sleigh over three snowy headstones.'],
      c03: ["Rudolph's nose", '🔴', 'A bright red glow lights the way straight to the next map.'],
      c04: ['Wishbone from the feast', '🍗', 'Santa gets the bigger half. Roll again today.'],
      c05: ["Chester's lookout", '🐦‍⬛', 'Chester keeps watch from his tombstone. The next setback misses you.'],
      c06: ['Sleigh shortcut', '🛷', 'The reindeer find a gap in the cemetery fence.'],
      c07: ['Lantern on the path', '🏮', 'A glowing lantern shows the next step.'],
      c08: ['Reindeer sprint', '🦌', 'The reindeer hit top speed over the snow.'],
      c09: ['Snowball ambush', '❄️', 'The snowman gang pelts the sleigh back three spaces.'],
      c10: ['Tangled in lights', '🎄', 'It takes all night to get the sleigh untangled.'],
      c11: ['Slipped on ice', '🧊', 'The sleigh spins out and slides back two spaces.'],
      c12: ['Whiteout', '🌨️', "Santa can't see past the reindeer. Better wait it out."],
      c13: ['Dropped a shiny gift', '🎁', 'A shiny present for Chester falls off the sleigh. Back one space to grab it.'],
      c14: ['Frozen runners', '🥶', 'The sleigh is frozen to the ground for a while.'],
      c15: ['Krampus on the road', '😈', 'Krampus blocks the path and the sleigh doubles back.'],
      c16: ["The ghost carolers' request", '🎶', "The graveyard carolers won't let the sleigh pass until you play one more song."],
      c17: ['Elf dance-off', '🧝', 'The elves challenge Santa to a dance. Winner keeps the sleigh.'],
      c18: ['Polish the shiny gifts', '✨', "Help polish Chester's gifts until they sparkle. The elves move you one space closer."],
      c19: ['Quiet snowfall', '🌨️', 'Snow settles on the headstones. Santa enjoys the view.'],
      c20: ['Cookie rush', '🍪', 'Too many cookies! Santa zooms ahead, then naps it off.']
    },
    thanksgiving: {
      c01: ['Pumpkin spice latte', '☕', 'Chester sips a pumpkin spice latte and picks up the pace.'],
      c02: ['Autumn gust', '🍂', 'A gust of wind blows Chester three rows down the field.'],
      c03: ['Dinner bell', '🔔', 'The dinner bell rings. Chester flies straight to the next map.'],
      c04: ['Lucky wishbone', '🍗', 'Chester gets the bigger half. Roll again today.'],
      c05: ["Grandma's quilt", '🧶', 'Chester is wrapped up warm. The next setback misses you.'],
      c06: ['Hay wagon ride', '🚜', 'Chester hops on the hay wagon and rides four spaces.'],
      c07: ['Porch light', '🕯️', 'The farmhouse porch light shows the next step.'],
      c08: ['Flock of geese', '🦆', 'Chester joins the geese flying south for two spaces.'],
      c09: ['Scarecrow standoff', '👒', 'The scarecrow flaps its arms and Chester backs off three spaces.'],
      c10: ['Food coma', '😴', 'One plate too many. Chester sleeps through the next turn.'],
      c11: ['Slipped on leaves', '🍁', 'A wet leaf pile sends Chester sliding back two spaces.'],
      c12: ['Lost in the corn maze', '🌽', 'Every row looks the same. Better wait it out.'],
      c13: ['Dropped the pie', '🥧', 'The pie slips off the windowsill. Back one space to save it.'],
      c14: ['Dish duty', '🧽', 'Somebody has to wash all those dishes. Chester is stuck for a while.'],
      c15: ['Turkey chase', '🦃', 'An angry turkey chases Chester back two spaces.'],
      c16: ["Grandma's request", '👵', 'Grandma wants one more song before anyone touches dessert.'],
      c17: ['Pie-eating contest', '🏆', 'The cousins say the last slice goes to whoever wins this map.'],
      c18: ['Set the table', '🍴', 'Chester helps set the table and hops one space closer.'],
      c19: ['Count your blessings', '🌅', 'The sun sets over the fields. Chester takes a moment to be thankful.'],
      c20: ['Seconds on stuffing', '🥘', 'Chester zooms ahead for seconds, then naps it off.']
    },
    'taco-thanksgiving': {
      c01: ['Pumpkin spice latte', '☕', 'Taco sips a pumpkin spice latte and picks up the pace.'],
      c02: ['Autumn gust', '🍂', 'A gust of wind rolls Taco three rows down the field.'],
      c03: ['Dinner bell', '🔔', 'The dinner bell rings. Taco hurries straight to the next map.'],
      c04: ['Lucky wishbone', '🍗', 'Taco gets the bigger half. Roll again today.'],
      c05: ['Tortilla blanket', '🧣', 'Taco is wrapped up snug. The next setback misses you.'],
      c06: ['Hay wagon ride', '🚜', 'Taco hops on the hay wagon and rides four spaces.'],
      c07: ['Porch light', '🕯️', 'The farmhouse porch light shows the next step.'],
      c08: ['Flock of geese', '🦆', 'The geese let Taco tag along for two spaces.'],
      c09: ['Scarecrow standoff', '👒', 'A scarecrow flaps in the wind and Taco backs off three spaces.'],
      c10: ['Food coma', '😴', 'One plate too many. Taco sleeps through the next turn.'],
      c11: ['Slipped on leaves', '🍁', 'A wet leaf pile sends Taco sliding back two spaces.'],
      c12: ['Lost in the corn maze', '🌽', 'Every row looks the same. Better wait it out.'],
      c13: ['Spilled the salsa', '🍅', 'The salsa tips over. Back one space to clean it up.'],
      c14: ['Dish duty', '🧽', 'Somebody has to wash all those dishes. Taco is stuck for a while.'],
      c15: ['Turkey chase', '🦃', 'The turkey thinks Taco is cutting in line for dinner and chases Taco back two spaces.'],
      c16: ["Grandma's request", '👵', 'Grandma wants one more song before anyone touches dessert.'],
      c17: ['Pie-eating contest', '🏆', 'The cousins say the last slice goes to whoever wins this map.'],
      c18: ['Set the table', '🍴', 'Taco helps set the table and hops one space closer.'],
      c19: ['Count your blessings', '🌅', 'The sun sets over the fields. Taco takes a moment to be thankful.'],
      c20: ['Seconds on stuffing', '🥘', 'Taco zooms ahead for seconds, then naps it off.']
    },
    'taco-christmas': {
      c01: ['Hot cocoa', '☕', 'Taco warms up with a mug of cocoa and picks up the pace.'],
      c02: ['North wind', '🌬️', 'A north wind pushes Taco three snowy steps ahead.'],
      c03: ["Rudolph's nose", '🔴', 'A bright red glow lights the way straight to the next map.'],
      c04: ['Christmas wish', '🌟', 'Taco makes a wish on the tree topper. Roll again today.'],
      c05: ['Ugly sweater', '🧶', 'Taco bundles up in an ugly sweater. The next setback misses you.'],
      c06: ['Sled ride', '🛷', 'Taco grabs a sled and zooms four spaces downhill.'],
      c07: ['String of lights', '💡', 'A string of lights shows the next step.'],
      c08: ['Reindeer lift', '🦌', 'A friendly reindeer gives Taco a lift for two spaces.'],
      c09: ['Snowball ambush', '❄️', 'The snowman gang pelts Taco back three spaces.'],
      c10: ['Tangled in lights', '🎄', 'It takes all night to get Taco untangled.'],
      c11: ['Slipped on ice', '🧊', 'Taco spins out and slides back two spaces.'],
      c12: ['Whiteout', '🌨️', "Taco can't see a thing. Better wait it out."],
      c13: ['Dropped a present', '🎁', 'A present falls in the snow. Back one space to grab it.'],
      c14: ['Frozen solid', '🥶', 'Taco is frozen to the spot for a while.'],
      c15: ['Grumpy elf', '🧝', 'A grumpy elf sends Taco back two spaces to wait in line.'],
      c16: ['Carolers at the door', '🎶', "The carolers won't let Taco pass until you play one more song."],
      c17: ['Elf dance-off', '🕺', 'The elves challenge Taco to a dance-off. Win this map to keep going.'],
      c18: ['Wrap the presents', '✨', 'Taco helps wrap presents and the elves move you one space closer.'],
      c19: ['Silent night', '🌙', 'The snow goes quiet. Taco enjoys the view.'],
      c20: ['Cookie rush', '🍪', 'Too many cookies! Taco zooms ahead, then naps it off.']
    },
    "taco-halloween": {
      c01: ["Full-size candy bar", "🍫", "Taco scores the good stuff and picks up the pace."],
      c02: ["Broom ride", "🧹", "A friendly witch gives Taco a lift three spaces."],
      c03: ["Jack-o-lantern glow", "🎃", "The pumpkin lights the way straight to the next map."],
      c04: ["Lucky black cat", "🐈‍⬛", "This one is good luck. Roll again today."],
      c05: ["Garlic necklace", "🧄", "Nothing spooky gets close. The next setback misses you."],
      c06: ["Haunted hayride", "🚜", "Taco hops on the hayride for four spaces."],
      c07: ["Candle in the window", "🕯️", "A little light shows the next step."],
      c08: ["Friendly ghost", "👻", "A friendly ghost floats Taco two spaces ahead."],
      c09: ["Wrong house", "🏠", "No candy here. Taco backs up three spaces."],
      c10: ["Candy coma", "🍭", "Too much candy. Taco sits out the next turn."],
      c11: ["Spider drop", "🕷️", "A spider lands on Taco, who jumps back two spaces."],
      c12: ["Lost in the fog", "🌫️", "Taco can't see the path. Better wait it out."],
      c13: ["Spilled the candy bag", "🛍️", "Back one space to pick it all up."],
      c14: ["Wrapped like a mummy", "🧻", "It takes a while to get Taco unwrapped."],
      c15: ["Haunted mirror", "🪞", "Taco sees something spooky and runs back two spaces."],
      c16: ["Witch's spell", "🔮", "The witch lifts the spell after you play one more song."],
      c17: ["Costume contest", "🎭", "Win this map to take home the costume prize."],
      c18: ["Hand out candy", "🍬", "Taco hands out candy at the door and hops one space closer."],
      c19: ["Full moon", "🌕", "Taco howls at the moon. Nothing happens."],
      c20: ["Sugar rush", "⚡", "Taco zooms ahead on candy, then crashes."]
    },
    "taco-newyear": {
      c01: ["Drumbeat", "🥁", "The drums start up and Taco picks up the pace."],
      c02: ["Fireworks", "🎆", "The sky lights up and Taco dashes three spaces."],
      c03: ["Palace invitation", "📜", "The scroll has a map on it. Jump ahead to the next map."],
      c04: ["Lucky coin", "🪙", "A new year, a new chance. Roll again today."],
      c05: ["New red jacket", "🧥", "A fresh outfit for a fresh start. The next setback misses you."],
      c06: ["Parade float", "🎊", "Taco hops on a float and rides four spaces."],
      c07: ["Lantern light", "🏮", "A red lantern shows the next step."],
      c08: ["Petal breeze", "🌸", "A swirl of petals carries Taco two spaces ahead."],
      c09: ["Wrong turn", "🧭", "Taco follows the wrong lantern and backs up three spaces."],
      c10: ["Too many dumplings", "🥟", "Taco is stuffed and sits out the next turn."],
      c11: ["Slippery stones", "🪨", "Taco slips back two spaces crossing the stream."],
      c12: ["Lost the flower", "🔍", "It blew away in the breeze. Taco sits out a turn to find it."],
      c13: ["Dropped the tangerines", "🍊", "Back one space to pick them up."],
      c14: ["Parade crowd", "👥", "Everyone came out to watch. Taco is stuck for a while."],
      c15: ["Loud firecracker", "🧨", "The bang startles Taco back two spaces."],
      c16: ["Palace musicians", "🎶", "The band wants one more song before Taco moves on."],
      c17: ["New Year promise", "🖌️", "Taco promised to play more maps this year. Time to start."],
      c18: ["Hang the lanterns", "🪜", "Taco helps hang the lanterns and hops one space closer."],
      c19: ["Under the blossoms", "🌺", "Taco stops to enjoy the flowers. Nothing happens."],
      c20: ["Festival rush", "🎉", "Taco races ahead to catch the show, then needs a nap."]
    },
    "taco-valentine": {
      c01: ["Chocolate box", "🍫", "One chocolate and Taco picks up the pace."],
      c02: ["Cupid's arrow", "💘", "Cupid gives Taco a lift three spaces."],
      c03: ["Love letter", "💌", "The address points straight to the next map."],
      c04: ["Two hearts", "💕", "A sweet surprise. Roll again today."],
      c05: ["Warm hug", "🤗", "Taco feels loved. The next setback misses you."],
      c06: ["Bike for two", "🚲", "Taco rides along for four spaces."],
      c07: ["Candle glow", "🕯️", "A candle shows the next step."],
      c08: ["Heart balloon", "🎈", "A heart balloon floats Taco two spaces ahead."],
      c09: ["Wrong address", "📭", "Taco has to turn back three spaces."],
      c10: ["Too many sweets", "🍬", "Taco sits out the next turn."],
      c11: ["Dropped the roses", "🥀", "Taco goes back two spaces to pick them up."],
      c12: ["Lost in thought", "💭", "Taco is daydreaming. Better wait it out."],
      c13: ["Smudged the card", "✏️", "Back one space to fix it."],
      c14: ["Line at the flower shop", "💐", "Everyone needs flowers today. Taco is stuck for a while."],
      c15: ["Heartbreak", "💔", "A sad song plays and Taco walks back two spaces."],
      c16: ["Serenade", "🎻", "Taco needs one more song to set the mood."],
      c17: ["Dance contest", "💃", "Win this map to win the dance."],
      c18: ["Write a poem", "📜", "Taco writes a sweet poem and hops one space closer."],
      c19: ["Starry night", "🌙", "Taco looks up at the stars and smiles."],
      c20: ["Candy hearts", "💝", "Taco zooms ahead on candy hearts, then naps it off."]
    },
    "taco-easter": {
      c01: ["Jelly beans", "🍬", "A handful of jelly beans and Taco picks up the pace."],
      c02: ["Spring breeze", "🌬️", "A warm breeze carries Taco three spaces."],
      c03: ["Egg trail", "🥚", "A trail of eggs leads straight to the next map."],
      c04: ["Four-leaf clover", "🍀", "Lucky find. Roll again today."],
      c05: ["Bunny ears", "🐰", "Taco hears trouble coming. The next setback misses you."],
      c06: ["Wheelbarrow ride", "🌻", "The gardener wheels Taco four spaces."],
      c07: ["Butterfly guide", "🦋", "A butterfly shows the next step."],
      c08: ["Bunny hop", "🐇", "Taco hops two spaces like a bunny."],
      c09: ["Rain shower", "🌧️", "Taco runs back three spaces to find cover."],
      c10: ["Chocolate nap", "🍫", "Too much chocolate. Taco sits out the next turn."],
      c11: ["Muddy puddle", "💦", "Taco slips back two spaces."],
      c12: ["Lost in the tall grass", "🌾", "Every way looks the same. Better wait it out."],
      c13: ["Cracked an egg", "🍳", "Oops. Back one space to clean it up."],
      c14: ["Garden duty", "🪴", "The gardener needs help planting. Taco is stuck for a while."],
      c15: ["Bee chase", "🐝", "A bee chases Taco back two spaces."],
      c16: ["Egg hunt", "🔍", "The kids say you need one more song to join the hunt."],
      c17: ["Egg painting contest", "🎨", "Win this map to take the prize for best egg."],
      c18: ["Fill the baskets", "🧺", "Taco helps fill the baskets and hops one space closer."],
      c19: ["Spring blossoms", "🌸", "The blossoms smell great. Taco stops to enjoy them."],
      c20: ["Sugar rush", "🍭", "Taco zooms ahead on candy, then naps it off."]
    },
    "taco-summer": {
      c01: ["Cold lemonade", "🍋", "A cold lemonade and Taco picks up the pace."],
      c02: ["Ocean breeze", "🌬️", "The breeze pushes Taco three spaces."],
      c03: ["Treasure map", "🗺️", "The map leads straight to the next map space."],
      c04: ["Lucky starfish", "⭐", "Lucky find. Roll again today."],
      c05: ["Sunscreen", "🧴", "Taco is covered. The next setback misses you."],
      c06: ["Surfboard ride", "🏄", "Taco catches a wave for four spaces."],
      c07: ["Tiki torch", "🔥", "A tiki torch lights the next step."],
      c08: ["Beach ball bounce", "🏐", "The beach ball bounces Taco two spaces ahead."],
      c09: ["Seagull steals a chip", "🐦", "Taco chases it back three spaces."],
      c10: ["Hammock nap", "😴", "Taco sits out the next turn."],
      c11: ["Hot sand", "🥵", "Ouch! Taco hops back two spaces."],
      c12: ["Lost a flip-flop", "🩴", "Taco has to find it. Better wait it out."],
      c13: ["Dropped the ice cream", "🍦", "Back one space to save it."],
      c14: ["Buried in the sand", "🏖️", "The kids buried Taco. Stuck for a while."],
      c15: ["Crab chase", "🦀", "A crab chases Taco back two spaces."],
      c16: ["Beach DJ", "🎧", "The DJ wants one more song before the party starts."],
      c17: ["Sandcastle contest", "🏰", "Win this map to win the sandcastle contest."],
      c18: ["Set up the umbrella", "⛱️", "Taco helps set up the umbrella and hops one space closer."],
      c19: ["Sunset", "🌅", "Taco watches the sun go down over the water."],
      c20: ["Snow cone rush", "🍧", "Taco zooms ahead for a snow cone, then naps it off."]
    }
  };

  function cardsFor(themeId) {
    var th = THEMES[themeId];
    if (th && th.deck) return JSON.parse(JSON.stringify(th.deck));
    var w = WORDS[themeId] || WORDS.cemetery;
    return EFFECTS.map(function (e) {
      var x = w[e.id];
      return { id: e.id, cls: e.cls, title: x[0], art: x[1], text: x[2], effects: JSON.parse(JSON.stringify(e.effects)) };
    });
  }

  // Plain description of what a card or space does.
  function effectText(fx) {
    switch (fx.type) {
      case 'move': return fx.n > 0 ? 'Move forward ' + fx.n + (fx.n === 1 ? ' space' : ' spaces') : 'Move back ' + (-fx.n) + (fx.n === -1 ? ' space' : ' spaces');
      case 'skip': return fx.turns > 1 ? 'Lose ' + fx.turns + ' turns' : 'Lose a turn';
      case 'again': return 'Roll again today';
      case 'shield': return 'Ignore the next thing that sets you back';
      case 'task': return 'Play a bonus map before your next roll';
      case 'toNext': return 'Jump ahead to the next map space';
      default: return 'Nothing happens';
    }
  }
  // acc: an AccSaber game, where a card's bonus map is skipped, so the line leaves it out.
  function cardEffectText(card, acc) {
    var fxs = (card.effects || []).filter(function (fx) { return !(acc && fx.type === 'task'); });
    if (!fxs.length) return 'Nothing happens';
    return fxs.map(function (fx, i) { var t = effectText(fx); return i ? t.charAt(0).toLowerCase() + t.slice(1) : t; }).join(', then ');
  }
  // What a Blank space tells the player when the host hasn't written its own message.
  var BLANK_MSG = 'Turn complete. Roll again tomorrow.';
  // acc: an AccSaber game, where map and blocker spaces have no map and just end the turn.
  function spaceEffectText(sp, acc) {
    switch (sp.type) {
      case 'map': return acc ? BLANK_MSG : sp.bsr.length > 1 ? 'Play one of these maps' : 'Play this map';
      case 'task': return acc ? BLANK_MSG : 'Play this map to continue';
      case 'card': return 'Draw a card';
      case 'move': return sp.n > 0 ? 'Move ahead ' + sp.n + (sp.n === 1 ? ' space' : ' spaces') : 'Back up ' + (-sp.n) + (sp.n === -1 ? ' space' : ' spaces');
      case 'skip': return sp.turns > 1 ? 'Lose ' + sp.turns + ' turns' : 'Lose a turn';
      case 'start': return 'Return to start';
      case 'warp': return 'Carried to another space';
      case 'safe': return 'Catch your breath';
      case 'blank': return sp.msg || BLANK_MSG;
      case 'exit': return 'The finish. First one here wins.';
      default: return '';
    }
  }

  // ---- map sets -----------------------------------------------------------------
  // Another set of songs for the same board: a map key for every map and blocker space
  // (by space id) and its own bonus maps. A theme or a clan picks one; the layout is unchanged.
  var MAP_SETS = {
    // Taco's Thanksgiving maps for the Beaters board. Swapped to hummingbird's new list on Nov 1, 2026, so
    // every map is by the mappers picked for this game and no map has resets. Spread for fairness: both
    // routes get the same average song length and density, every d4 roll reaches a similar mix, and no
    // mapper repeats back to back. The lightest songs are the bonus maps. Cha Cha Slide was dropped because it
    // wouldn't download in game.
    'taco-thanksgiving': {
      title: "Taco's Thanksgiving",
      author: 'hummingbird',
      authorUrl: 'https://beatleader.com/u/76561198786758592',
      authorBl: '76561198786758592',
      authorAvatar: 'https://cdn.assets.beatleader.com/76561198786758592R27.png',
      credit: 'Every map on this board was picked to the song rules hummingbird set for this game. The spaces were then balanced so both routes play fair.',
      playlist: 'playlists/taco-thanksgiving.bplist?v=20261101b',   // the finished playlist players download
      swap: '2026-11-01',   // a running game moves to these songs once (and players see the notice)
      spaces: {
        L1: ['47ce2'],   // Do the Dance (Jonas_0_0, 3:09)
        L2: ['4f76a'],   // Zoka no michi, Ayumeba (Hanari & Wangyufy, 3:05)
        L3: ['2e3e0'],   // Hero (Multiple mappers, 2:42)
        L5: ['4b907'],   // All Or Nothing (Miljon & Tonkie, 3:29)
        L6: ['555fa'],   // HO! (Danny, Lalahti, 3:12)
        L8: ['4556e'],   // Come Over (Jonas_0_0, 2:19)
        L9: ['4ffd0'],   // Egg Planet (Tonkie, yabje, Rashed, 3:45)
        L10: ['467c1'],   // check (Pleo, Ögö, Kassi, Steeak, Mimerss & Sine, 2:04)
        L11: ['53b36'],   // The Right Song (TheGeriatricJedi, 3:27)
        L13: ['525dd'],   // HEARTRIS (Danny, 3:02)
        L14: ['48de6'],   // r u ok? (Jonas, 2:46)
        L16: ['53bea'],   // Down To The Bone (TheGeriatricJedi, 2:54)
        L17: ['5541e'],   // Turning Around (Emi, ChrisGamesVR, 4:09)
        L18: ['540fc'],   // Fusion Machine (VIP) (Vainstains, 4:24)
        L19: ['45004'],   // Geniuses in the Universe (Cush, 2:27)
        L20: ['30c23'],   // Sugar Rush Ride (eurnkung, 3:08)
        L22: ['54179'],   // On The Floor (ImChloe & Tonkie, 3:52)
        L24: ['51827'],   // DAMIDAMI (Cush & Madchase, 3:13)
        L25: ['3e0b9'],   // Shooting Star (eurnkung, 3:06)
        L26: ['523bb'],   // Bounded Universe ~The Last Hour~ (wangyufy & Hanari, 4:18)
        L27: ['5270e'],   // L!!!!ght (Cush, 3:11)
        L28: ['3e3f7'],   // it boy (Taylor Gaming, 2:26)
        L30: ['49179'],   // I WANT IT (Jonas, Tonkie, Danny & 3ggcake, 3:07)
        L31: ['4f33e'],   // Ravings (Cush & Slayx, 1:59)
        L32: ['36cae'],   // Rogue (pleo & winteredge, 1:52)
        L33: ['53b35'],   // Rumble In The Jungle (Radio Edit) (spartplat, TaylorGaming, 2:58)
        L35: ['422bc'],   // RUNWAY (Lalahti, Jonas_0_0, 2:44)
        L36: ['48ed2'],   // Gameboy (Tonkie & 3ggcake, 3:08)
        L38: ['54b78'],   // Sky Land, Star Land (Danny, 3:41)
        R1: ['5268d'],   // Call Me Maybe (Tonkie, ChrisGamesVR, ImChloe, 3:15)
        R3: ['4812a'],   // STYLE (Danny, Jonas, 3:31)
        R5: ['39039'],   // Furina - Se mettre sur son trente-et-un ! (Cush & RealCoda, 3:03)
        R7: ['5178c'],   // Without You (ImChloe, Spartplat, 3:47)
        R9: ['5408b'],   // UNFORGIVEN Japanese ver. (Sped up) (Dark_Waffle, TheGeriatricJedi, Tonkie, lustgreed, 2:19)
        R10: ['531f8'],   // MOBIUS (Emi, 3:45)
        R12: ['47948'],   // KUNEKUNE (Wiggle Wiggle) (Pleo & Jonas, 3:38)
        R13: ['51ee8'],   // swiper no swiping! (Tonkie, 2:42)
        R15: ['47619'],   // Diamond (Danny, Lalahti, Raven, 3:05)
        R16: ['517ee'],   // Gusty Garden Galaxy (ImChloe, Jonas, yabje, Rashed, 3:29)
        R19: ['4b6fa'],   // pump it (Tonkie, 2:37)
        R21: ['51826'],   // Life Is Inexhaustible (Cush, 2:44)
        R22: ['4670e'],   // SWICY (Jonas_0_0, Danny, 3:05)
        s2: ['4e0fd']   // ASTRO+NYAUT (yabje, oegoe & wangyufy, 2:26)
      },
      bonusMaps: ['44505', '4af06', '54872', '54b7b', '4d21f', '54dd6', '547a7']
    },
    // Taco's Christmas maps for the Beaters board (Nov 26, 2026): hummingbird's 50 picks. Spread for fairness:
    // both routes get the same average song length and density, every d4 roll reaches a similar mix, and no
    // mapper repeats back to back. hummingbird asked for the Christmas songs to be spaced out, so each route
    // gets one about every 5 or 6 maps and no two sit close together on the board. The 7 lightest songs are
    // the bonus maps. Some songs have fewer than 3 difficulties (her call): none of those are bonus maps,
    // blockers, the last shared map or in the first few spaces of a route.
    'taco-christmas': {
      title: "Taco's Christmas",
      author: 'hummingbird',
      authorUrl: 'https://beatleader.com/u/76561198786758592',
      authorBl: '76561198786758592',
      authorAvatar: 'https://cdn.assets.beatleader.com/76561198786758592R27.png',
      credit: 'hummingbird picked every song on this board. The spaces were then balanced so both routes play fair, with the Christmas songs spread out.',
      playlist: 'playlists/taco-christmas.bplist?v=20261126a',   // the finished playlist players download
      spaces: {
        L1: ['426af'],   // Winter Bloom (Jonas_0_0, 3:01)
        L2: ['37f80'],   // Jingle Bells (nitronik.exe & Phoenix, 2:20) Christmas
        L3: ['36a4e'],   // Insane (Cush, 2:42)
        L5: ['48b41'],   // I want you to (Danny, Lalahti, Jonas, 3:03)
        L6: ['37737'],   // LALALALA (Bellus, 3:04)
        L8: ['5287c'],   // Space Unicorn (Dark_Waffle, Sofie, 1:44)
        L9: ['2f330'],   // Inside (Cush, 1:58)
        L10: ['4262d'],   // Awatenbou No Christmas (Ken_Monogatari, 3:37) Christmas
        L11: ['363ee'],   // Galileo (eurnkung, Jonas_0_0, 3:10)
        L13: ['4ea31'],   // NOT THE ONE (Dark_Waffle, 2:17)
        L14: ['4a900'],   // Episode X (nitronik.exe, TaylorGaming, 3:22)
        L16: ['3a847'],   // Drama (eurnkung, minsiii, 3:36)
        L17: ['53be2'],   // Disconnected Again (Simbo, 2:55)
        L18: ['4d161'],   // Carol Of The Bells (TheGeriatricJedi, 2:51) Christmas
        L19: ['41a10'],   // Drip (minsiii, 3:01)
        L20: ['492a5'],   // Super Mario Bros. 3 - Athletic Theme (Tonkie & Rashed, 2:15)
        L22: ['4b68f'],   // Snowblind (TheGeriatricJedi, 3:51)
        L24: ['42690'],   // Holy Knight (Cush & THMX, 2:15)
        L25: ['5007d'],   // Glide (Tonkie, ImChloe & Sonoluminn, ImChloe, 3:19)
        L26: ['4d06a'],   // Naughty or Nice (Jonas, 2:55) Christmas
        L27: ['48189'],   // jellyous (3ggcake, Danny, 2:44)
        L28: ['4f1de'],   // Perfect Idol (Slayx & Cush, 2:00)
        L30: ['4be71'],   // Gaja (Barnotek, ImChloe, 3:02)
        L31: ['46921'],   // Lethal Woman (Miljon & Taranchola, 2:08)
        L32: ['32c94'],   // GOT THE THRILLS (Lalahti, 2:55)
        L33: ['427ee'],   // Night Of Fire (Loloppe, 5:06) Christmas
        L35: ['3ae06'],   // Good Lookin' (Cush, 2:49)
        L36: ['41760'],   // Igloo (Jonas_0_0, 2:13)
        L38: ['4af07'],   // Rhymes of Vales (Cush, 4:04)
        R1: ['3ae05'],   // Kitai (Cush, 3:17)
        R3: ['38139'],   // Jingle Bell Rock (Jonas_0_0, 2:12) Christmas
        R5: ['4c979'],   // strangers once again (Dark_Waffle, Pashankie, Tonkie, grizlor, steeak, 3:19)
        R7: ['36712'],   // ドーナドーナのうた (Game size) (wangyufy, 1:43)
        R9: ['5077a'],   // LOOK AT ME (Danny, 2:41)
        R10: ['3e107'],   // Rockstar (Jonas_0_0, Lalahti, 2:18)
        R12: ['4ca39'],   // Dick In A Box (TheGeriatricJedi, 2:42) Christmas
        R13: ['38c7b'],   // UNTOUCHABLE (Jonas_0_0, 3:16)
        R15: ['557e1'],   // Never Forget You (TheGeriatricJedi, JammuB, 3:35)
        R16: ['3bc39'],   // Like OOH-AHH (Lalahti, Jonas_0_0, fatahkent, Danny, 3:37)
        R19: ['5270e'],   // L!!!!ght (Cush, 3:11)
        R21: ['37ade'],   // It Was A… (Masked Christmas) (Bellus, 3:01) Christmas
        R22: ['398c6'],   // Bling-Bang-Bang-Born (Cush, 2:48)
        s2: ['35adc']   // Blah Blah Blah (minsiii, Jonas_0_0, 3:07)
      },
      bonusMaps: ['42b69', '41fcf', '5178c', '36242', '36f01', '3530b', '3c376']
    }
  }; /*MAPSETS*/

  // The board with a map set's songs in it. No set (or an unknown one) gives the original songs.
  // The game's name: a designer board's own name when it has one (it's usually painted on the art,
  // like LumberJack's "Chester's AccScape"), else the theme's title.
  function gameTitle(themeId, board) {
    var th = THEMES[themeId] || {}, bt = board && board.custom && String(board.title || '').trim();
    return bt && bt !== "Chester's Escape" ? bt : th.title;
  }
  // The built-in board for a new game: a map set's songs, and the theme's own spaces when it has some.
  // acc: an AccSaber game, which plays on the theme's own board when it has one (`accBoard`). That counts as a designer
  // board everywhere (custom), and `own` says which theme it came with.
  function boardFor(setId, themeId, acc) {
    var t = THEMES[themeId], b;
    if (acc && t && t.accBoard) { b = t.accBoard(); b.custom = true; b.own = themeId; return b; }
    b = buildBoard(); themeSpaces(b, themeId); applyMapSet(b, setId); return b;
  }
  // Before the start, puts a game on the board its theme and mode call for: the theme's own board, or back to the
  // built-in one. True when it changed. A board the host brought from the designer stays, and so does a running game's.
  function fitBoard(s, setId) {
    if (!s || s.status !== 'signup' || (s.board.custom && !s.board.own)) return false;
    var want = boardFor(setId, s.themeId, s.settings.accsaber);
    if (!want.own && !s.board.own) return false;
    if (JSON.stringify(want) === JSON.stringify(s.board)) return false;
    s.board = want; s.title = gameTitle(s.themeId, want);
    return true;
  }
  // Puts a theme's `spaces` on the built-in board and everything else back to the plain board's rules, so a game in
  // sign-ups can switch themes either way. Songs, places and ids stay as they are, and map and blocker spaces never
  // change type. True when anything changed. Never call it on a running game: the spaces are rules players are using.
  var RULES = ['type', 'kind', 'n', 'turns', 'to'];
  function themeSpaces(board, themeId) {
    if (!board || !board.spaces || board.custom || board.id !== 'chester-escape') return false;
    var base = buildBoard().spaces, own = (THEMES[themeId] || {}).spaces || {}, changed = false;
    Object.keys(board.spaces).forEach(function (id) {
      if (!base[id]) return;
      var sp = board.spaces[id], o = own[id] || {}, want = o.type ? o : Object.assign({}, base[id], o);
      RULES.forEach(function (k) {
        if (sp[k] === want[k]) return;
        changed = true;
        if (want[k] === undefined) delete sp[k]; else sp[k] = want[k];
      });
    });
    return changed;
  }
  function applyMapSet(board, setId) {
    var set = MAP_SETS[setId], base = buildBoard();
    if (!board || !board.spaces) return false;
    Object.keys(board.spaces).forEach(function (id) {
      var sp = board.spaces[id], keys = set ? set.spaces[id] : base.spaces[id] && base.spaces[id].bsr;
      if ((sp.type === 'map' || sp.type === 'task') && keys) sp.bsr = keys.slice();
    });
    board.bonusMaps = (set ? set.bonusMaps : base.bonusMaps).slice();
    if (set) { board.mapSet = setId; board.mapsBy = set.author || ''; } else { delete board.mapSet; delete board.mapsBy; }
    return true;
  }

  // Finish words, one set per theme family. Chester games are an escape; Taco games are a trip, so players
  // "make it" and "finish". Shared code (app.js, the Worker) takes every word about getting out from here and
  // never writes "escape" itself: tests/playbook.test.js fails shared text that does. A new family adds its
  // own set here, and tests/themes.test.js checks every family has every word.
  var FINISH_WORDS = {
    chester: { verb: 'escape', verbs: 'escapes', did: 'escaped', Did: 'Escaped', Bang: 'Escaped!', doing: 'escaping',
      Col: 'Escapes', a: 'an escape', your: 'your escape', join: 'Join the escape', starts: 'The escape starts in' },
    taco: { verb: 'finish', verbs: 'finishes', did: 'made it', Did: 'Made it', Bang: 'Made it!', doing: 'making it',
      Col: 'Finishes', a: 'a finish', your: 'your finish', join: 'Join the game', starts: 'The game starts in' }
  };
  function finishWords(t) { return FINISH_WORDS[(t && t.family) || 'chester'] || FINISH_WORDS.chester; }

  root.CGContent = {
    CELL: CELL, PAD: PAD,
    boards: { 'chester-escape': buildBoard },
    mapSets: MAP_SETS, boardFor: boardFor, fitBoard: fitBoard, themeSpaces: themeSpaces, gameTitle: gameTitle, applyMapSet: applyMapSet,
    themes: THEMES, finishWords: finishWords, FINISH_WORDS: FINISH_WORDS,
    cardsFor: cardsFor, cardWords: WORDS,
    effectText: effectText, cardEffectText: cardEffectText, spaceEffectText: spaceEffectText, BLANK_MSG: BLANK_MSG
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CGContent;
})(typeof globalThis !== 'undefined' ? globalThis : this);
