// node tests/engine.test.js  - simulates full games and checks the rules hold
const assert = require('assert');
const E = require('../docs/js/engine.js');
const C = require('../docs/js/content.js');

function seeded(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function newGame(theme, rng) {
  const board = C.boards['chester-escape']();
  assert.deepStrictEqual(E.checkBoard(board), [], 'board should validate');
  return E.createGame({ board, cards: C.cardsFor(theme), themeId: theme, rng });
}

// 1. board sanity
{
  const b = C.boards['chester-escape']();
  console.log('longer', b.routes.longer.length, 'riskier', b.routes.riskier.length, 'spaces', Object.keys(b.spaces).length);
  const pos = {}; Object.values(b.spaces).forEach(s => { const k = s.x + ',' + s.y; assert(!pos[k], 'two spaces on ' + k + ' ' + s.id + ' ' + pos[k]); pos[k] = s.id; });
  assert(b.routes.riskier.includes('pulled') && b.routes.riskier.includes('safe'));
  ['cemetery', 'christmas'].forEach(t => { assert.strictEqual(C.cardsFor(t).length, 20); Object.values(b.spaces).forEach(s => { if (s.kind) assert(C.themes[t].kinds[s.kind], t + ' missing kind ' + s.kind); }); });
}

// 2. full simulated games
let days = { longer: [], riskier: [] }, cardsSeen = new Set(), types = new Set();
for (let g = 0; g < 400; g++) {
  const rng = seeded(g + 1);
  const s = newGame(g % 2 ? 'christmas' : 'cemetery', rng);
  const route = g % 2 ? 'longer' : 'riskier';
  ['a', 'b', 'c', 'd'].forEach((id, i) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, i % 2 ? 'longer' : 'riskier'); });
  let guard = 0;
  while (s.finishOrder.length < 4 && guard++ < 400) {
    for (const id of s.order) {
      const p = s.players[id];
      p.tasks.slice().forEach(t => E.completeTask(s, id, t.id, { by: 'sim' }));
      let c = E.canRoll(s, id);
      while (c.ok) {
        const r = E.roll(s, id, { rng });
        r.events.forEach(e => { types.add(e.t); if (e.t === 'card') cardsSeen.add(e.card); });
        assert(p.pos >= -1 && p.pos <= E.exitIndex(s, p));
        p.tasks.slice().forEach(t => E.completeTask(s, id, t.id, { by: 'sim' }));
        c = E.canRoll(s, id);
      }
      assert(['rolled', 'skip', 'finished', 'not-running'].includes(c.code), 'unexpected block ' + c.code);
    }
    E.advanceDay(s);
  }
  assert(guard < 400, 'game never ended');
  s.order.forEach(id => { const p = s.players[id]; days[p.route].push(p.finished.day); });
}
const avg = a => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
const med = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log('days to escape  longer avg', avg(days.longer), 'median', med(days.longer), 'max', Math.max(...days.longer));
console.log('                riskier avg', avg(days.riskier), 'median', med(days.riskier), 'min', Math.min(...days.riskier), 'max', Math.max(...days.riskier));
console.log('cards drawn', cardsSeen.size, 'event types', [...types].sort().join(' '));
assert.strictEqual(cardsSeen.size, 20);

// 3. specific rules
{
  const s = newGame('cemetery', seeded(9));
  E.addPlayer(s, { id: 'x', name: 'x' }); E.chooseRoute(s, 'x', 'riskier');
  const clear = () => s.players.x.tasks.slice().forEach((t) => E.completeTask(s, 'x', t.id, { by: 'test' }));
  // land on the grave (index 3) -> back to start
  let r = E.roll(s, 'x', { forced: 4 });
  assert.strictEqual(s.players.x.pos, -1, 'grave sends to start');
  assert.strictEqual(E.canRoll(s, 'x').code, 'task', 'back to start still gets a map');
  assert(s.players.x.tasks[0].bonus, 'it is a bonus map');
  clear();
  assert.strictEqual(E.canRoll(s, 'x').code, 'rolled');
  E.advanceDay(s);
  // shield blocks the grave
  s.players.x.shield = true; r = E.roll(s, 'x', { forced: 4 });
  assert.strictEqual(s.players.x.pos, 3, 'shield blocks grave'); assert(!s.players.x.shield);
  clear(); E.advanceDay(s);
  // swim to safety warps to SAFE
  E.setPosition(s, 'x', 6); E.roll(s, 'x', { forced: 2 });
  assert.strictEqual(E.routeOf(s, s.players.x)[s.players.x.pos], 'safe', 'swim warps to safe');
  assert.strictEqual(s.players.x.tasks.length, 0, 'safe is the one stop with no map');
  E.advanceDay(s);
  // current sends back to pulled under, which costs a turn
  E.setPosition(s, 'x', 12); E.roll(s, 'x', { forced: 2 });
  assert.strictEqual(E.routeOf(s, s.players.x)[s.players.x.pos], 'pulled');
  assert.strictEqual(s.players.x.skip, 1);
  assert(s.players.x.tasks.length, 'losing a turn still gets a map today'); clear();
  E.advanceDay(s);
  assert.strictEqual(E.canRoll(s, 'x').code, 'skip', 'lost turn');
  E.advanceDay(s);
  assert(E.canRoll(s, 'x').ok);
  // card move onto a card space does not draw again
  const s2 = newGame('cemetery', seeded(3));
  E.addPlayer(s2, { id: 'y' }); E.chooseRoute(s2, 'y', 'longer');
  E.setPosition(s2, 'y', 2);       // L3, next is card at index 3
  E.hostCard(s2, 'y', 'c07');      // move +1 onto card -> rest, no draw
  assert.strictEqual(s2.players.y.pos, 3); assert.strictEqual(s2.events.filter(e => e.t === 'card').length, 1);
  // card move onto a map space makes you play it
  E.setPosition(s2, 'y', 3); E.hostCard(s2, 'y', 'c07');
  assert.strictEqual(s2.players.y.tasks.length, 1);
  // matchScores clears a task when a fresh score is found
  const t = s2.players.y.tasks[0];
  const cleared = E.matchScores(s2, 'y', [{ hash: 'ABC', time: Math.floor(Date.now() / 1000), diff: 'Expert', acc: 0.91 }], { [t.bsr[0]]: 'abc' });
  assert.strictEqual(cleared.length, 1); assert.strictEqual(s2.players.y.tasks.length, 0);
  // a Lawless run is labeled by its mode, and a Standard run never improves a Lawless clear
  assert.strictEqual(E.diffLabel('ExpertPlus', 'Lawless'), 'Lawless'); assert.strictEqual(E.diffLabel('Expert', 'Lawless'), 'Lawless Expert');
  assert.strictEqual(E.diffLabel('ExpertPlus', 'Standard'), 'Expert+'); assert.strictEqual(E.diffLabel('ExpertPlus'), 'Expert+'); assert.strictEqual(E.diffLabel('ExpertPlus', 'OneSaber'), 'Expert+'); assert.strictEqual(E.diffLabel('Hard', 'Standard'), 'Hard'); assert.strictEqual(E.diffLabel('Expert', 'Lawless'), 'Lawless Expert');
  assert.strictEqual(s2.events.filter(e => e.t === 'cleared')[0].proof.mode, 'Standard', 'new clears keep the mode');
  { const sl = newGame('cemetery', seeded(4)); E.addPlayer(sl, { id: 'q' }); E.chooseRoute(sl, 'q', 'longer'); E.setPosition(sl, 'q', 3);
    E.hostCard(sl, 'q', 'c07'); const tl = sl.players.q.tasks[0], H = { [tl.bsr[0]]: 'kit' }, now0 = Math.floor(Date.now() / 1000);
    E.matchScores(sl, 'q', [{ id: 7, hash: 'KIT', time: now0, diff: 'ExpertPlus', mode: 'Lawless', acc: 0.70 }], H);
    const ev = sl.events.filter(e => e.t === 'cleared').pop(); assert.strictEqual(ev.proof.mode, 'Lawless');
    E.improveClears(sl, 'q', [{ id: 8, hash: 'KIT', time: now0, diff: 'ExpertPlus', mode: 'Standard', acc: 0.99 }], H);
    assert.strictEqual(ev.proof.acc, 0.70, 'a Standard run does not replace the Lawless one');
    E.improveClears(sl, 'q', [{ id: 9, hash: 'KIT', time: now0, diff: 'ExpertPlus', mode: 'Lawless', acc: 0.75 }], H);
    assert.strictEqual(ev.proof.acc, 0.75);
    // clears logged before the mode was kept: found by score id, the rest called Standard
    delete ev.proof.mode; ev.proof.score = 9; assert.strictEqual(E.fillModes(sl, 'q', [], H), 1);
    assert.strictEqual(E.fillModes(sl, 'q', [{ id: 9, hash: 'KIT', diff: 'ExpertPlus', mode: 'Lawless', acc: 0.75 }], H), 0); assert.strictEqual(ev.proof.mode, 'Lawless');
    // score beaten since: every score on that map and difficulty is Lawless, so it was Lawless; a clear of unknown mode is not improved
    ev.proof.mode = undefined; ev.proof.score = 5; E.improveClears(sl, 'q', [{ id: 10, hash: 'KIT', diff: 'ExpertPlus', mode: 'Standard', acc: 0.99 }], H); assert.strictEqual(ev.proof.acc, 0.75, 'unknown mode waits');
    assert.strictEqual(E.fillModes(sl, 'q', [{ id: 11, hash: 'KIT', diff: 'ExpertPlus', mode: 'Lawless', acc: 0.8 }], H), 0); assert.strictEqual(ev.proof.mode, 'Lawless');
    ev.proof.mode = undefined; assert.strictEqual(E.fillModes(sl, 'q', [{ id: 11, hash: 'KIT', diff: 'ExpertPlus', mode: 'Lawless', acc: 0.8 }, { id: 12, hash: 'KIT', diff: 'ExpertPlus', mode: 'Standard', acc: 0.9 }], H), 1, 'mixed modes stay unknown');
    ev.proof.mode = undefined; ev.proof.score = 99; assert.strictEqual(E.fillModes(sl, 'q', [], H), 1); E.assumeStandard(sl, 'q'); assert.strictEqual(ev.proof.mode, 'Standard'); }
  // old score does not count
  E.setPosition(s2, 'y', 1, { apply: true });
  const t2 = s2.players.y.tasks[0];
  assert.strictEqual(E.matchScores(s2, 'y', [{ hash: 'DEF', time: 1000 }], { [t2.bsr[0]]: 'def' }).length, 0);
  // exact finish
  const s3 = newGame('cemetery'); s3.settings.exactFinish = true;
  E.addPlayer(s3, { id: 'z' }); E.chooseRoute(s3, 'z', 'longer'); E.setPosition(s3, 'z', E.exitIndex(s3, s3.players.z) - 2);
  E.roll(s3, 'z', { forced: 4 }); assert(!s3.players.z.finished, 'overshoot stays');
  assert(s3.players.z.tasks.length, 'overshoot still gets a map'); s3.players.z.tasks.slice().forEach((t) => E.completeTask(s3, 'z', t.id, { by: 'test' }));
  E.advanceDay(s3); E.roll(s3, 'z', { forced: 2 }); assert(s3.players.z.finished, 'exact roll escapes');
  // cutoff calc
  const nc = E.nextCutoff({ cutoffHour: 0, cutoffMinute: 59, timeZone: 'America/New_York' }, Date.UTC(2026, 9, 18, 17, 0));
  console.log('next cutoff from 2026-10-18 13:00 ET ->', new Date(nc).toISOString(), '(expect 2026-10-19T04:59Z)');
  assert.strictEqual(new Date(nc).toISOString(), '2026-10-19T04:59:00.000Z');
}
// every roll ends with a map, except on Safe, on escaping, with a bonus roll waiting, or after a lose-a-turn card
{
  let rolls = 0, bonus = 0, safe = 0, why = {};
  for (let g = 0; g < 300; g++) {
    const rng = seeded(1000 + g);
    const s = newGame(g % 2 ? 'christmas' : 'cemetery', rng);
    ['a', 'b', 'c'].forEach((id, i) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, i % 2 ? 'longer' : 'riskier'); });
    for (let d = 0; d < 80 && s.finishOrder.length < 3; d++) {
      for (const id of s.order) {
        const p = s.players[id];
        let guard = 0;
        while (E.canRoll(s, id).ok && guard++ < 5) {
          const before = s.events.length;
          E.roll(s, id, { rng });
          rolls++;
          const sp = p.pos >= 0 ? s.board.spaces[E.routeOf(s, p)[p.pos]] : null;
          const lostByCard = s.events.slice(before).some((e) => e.t === 'skip' && e.card && e.pid === id);
          if (!p.finished && !p.extraRoll && !(sp && sp.type === 'safe')) assert(p.tasks.length > 0 || lostByCard, 'roll ended without a map on ' + (sp ? sp.type : 'start'));
          if (lostByCard && !p.extraRoll) assert(!s.events.slice(before).some((e) => e.t === 'task' && e.bonus && !e.repeat), 'a lose-a-turn card gives no bonus map');
          if (sp && sp.type === 'safe' && !p.tasks.length) safe++;
          const b = s.events.slice(before).find((e) => e.t === 'task' && e.bonus);
          if (b) { bonus++; const k = sp ? sp.type : 'start'; why[k] = (why[k] || 0) + 1; }
        }
        p.tasks.slice().forEach((t) => E.completeTask(s, id, t.id, { by: 'test' }));
      }
      E.advanceDay(s);
    }
  }
  console.log('every roll has a map: ' + rolls + ' rolls, ' + bonus + ' bonus maps (' + Object.entries(why).map(([k, v]) => k + ' ' + v).join(', ') + '), ' + safe + ' safe stops');
}

// bonus map upgrade only touches boards still on the built-in list
{
  const built = C.boards['chester-escape']().bonusMaps;
  const old = { bonusMaps: built.slice(0, 6) }; assert(E.upgradeBonus(old, built)); assert.strictEqual(old.bonusMaps.length, built.length);
  const custom = { bonusMaps: ['aaaa1', built[0]] }; assert(!E.upgradeBonus(custom, built)); assert.deepStrictEqual(custom.bonusMaps, ['aaaa1', built[0]]);
  const same = { bonusMaps: built.slice() }; assert(!E.upgradeBonus(same, built));
  console.log('bonus pool ' + built.length + ' maps, upgrade ok');
}

// end of the game: ranking, end time, everyone escaped
{
  const s = newGame('cemetery', seeded(21));
  ['a', 'b', 'c', 'd'].forEach((id) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, 'longer'); });
  E.setPosition(s, 'a', 30); E.setPosition(s, 'b', 35); E.setPosition(s, 'c', 30); E.setPosition(s, 'd', E.exitIndex(s, s.players.d), { apply: true });
  assert(s.players.d.finished, 'd escaped');
  const r = E.ranking(s);
  assert.deepStrictEqual(r.map((x) => x.pid), ['d', 'b', 'a', 'c']);
  assert.deepStrictEqual(r.map((x) => x.place), [1, 2, 3, 3], 'ties share a place');
  assert(E.endGame(s, 123)); assert.strictEqual(s.status, 'finished'); assert.strictEqual(s.final[0].pid, 'd');
  assert.strictEqual(E.canRoll(s, 'a').code, 'not-running'); assert(!E.endGame(s));
  // everyone out ends it by itself
  const s2 = newGame('cemetery', seeded(22));
  ['x', 'y'].forEach((id) => { E.addPlayer(s2, { id, name: id }); E.chooseRoute(s2, id, 'riskier'); });
  E.setPosition(s2, 'x', E.exitIndex(s2, s2.players.x), { apply: true }); assert.strictEqual(s2.status, 'running');
  E.advanceDay(s2); E.setPosition(s2, 'y', E.exitIndex(s2, s2.players.y), { apply: true }); assert.strictEqual(s2.status, 'finished', 'last escape ends the game');
  console.log('end of game ok');
}

// replay: rewinding the event log gives the real positions at the start of each day
{
  let checked = 0;
  for (let g = 0; g < 60; g++) {
    const rng = seeded(500 + g), s = newGame('cemetery', rng), snaps = {};
    ['a', 'b', 'c', 'd'].forEach((id, i) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, i % 2 ? 'longer' : 'riskier'); });
    for (let d = 1; d < 40 && s.status === 'running'; d++) {
      snaps[s.day] = { first: s.seq + 1, pos: Object.fromEntries(s.order.map((id) => [id, s.players[id].pos])) };
      if (d === 5) { E.setPosition(s, 'a', 10); E.resetPlayer(s, 'b'); }
      for (const id of s.order) { let k = 0; while (E.canRoll(s, id).ok && k++ < 5) E.roll(s, id, { rng }); s.players[id].tasks.slice().forEach((t) => E.completeTask(s, id, t.id, { by: 't' })); }
      E.advanceDay(s);
    }
    for (const day of Object.keys(snaps)) {
      const sn = snaps[day]; if (!s.events.length || s.events[0].id > sn.first) continue;
      const got = E.positionsBefore(s, sn.first);
      for (const id of s.order) assert.strictEqual(got[id], sn.pos[id], 'game ' + g + ' day ' + day + ' player ' + id);
      checked++;
    }
  }
  console.log('replay rewind matches real positions on ' + checked + ' days');
}

// roll reminders
{
  const s = newGame('cemetery', seeded(31));
  E.addPlayer(s, { id: 'r1', name: 'r1' }); E.chooseRoute(s, 'r1', 'longer');
  E.addPlayer(s, { id: 'r2', name: 'r2' });
  assert.strictEqual(E.reminderFor(s, 'r1').title, 'Your roll is waiting');
  assert.strictEqual(E.reminderFor(s, 'r2'), null, 'no route yet, no reminder');
  E.roll(s, 'r1', { forced: 1 });
  const p = s.players.r1;
  if (p.tasks.length) { assert(/!bsr/.test(E.reminderFor(s, 'r1').body)); E.claimTask(s, 'r1', p.tasks[0].id, {}); }
  assert.strictEqual(E.reminderFor(s, 'r1'), null, 'rolled and nothing open (or waiting on the host)');
  assert.strictEqual(E.localHour(Date.UTC(2026, 9, 19, 23, 30), 'America/New_York'), 19);
  assert.strictEqual(E.remindHour({ settings: {} }), 19, 'old games get the default');
  assert.strictEqual(E.remindHour({ settings: { remindHour: null } }), null, 'off');
  assert.strictEqual(E.remindHour({ settings: { remindHour: 21 } }), 21);
  // reminders land at 7 PM in each player's own zone, or 2 hours before the cutoff when 7 PM is right at the day's start
  const cutoff = E.nextCutoff({ cutoffHour: 0, cutoffMinute: 59, timeZone: 'America/New_York' }, Date.UTC(2026, 9, 19, 14, 0));
  const fmt = (ts, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ts));
  const want = { 'America/New_York': 'Mon 7:00 PM', 'America/Chicago': 'Mon 7:00 PM', 'America/Los_Angeles': 'Mon 7:00 PM', 'Pacific/Honolulu': 'Mon 4:59 PM', 'Europe/London': 'Mon 7:00 PM', 'Asia/Kolkata': 'Mon 7:00 PM', 'Asia/Tokyo': 'Mon 7:00 PM', 'Australia/Sydney': 'Mon 7:00 PM' };
  const seen = [];
  for (const tz of Object.keys(want)) {
    const at = E.reminderTime(cutoff, 19, tz);
    assert(at < cutoff - 2 * 3600000 + 1 && at > cutoff - 24 * 3600000, tz + ' reminder inside the game day');
    assert.strictEqual(fmt(at, tz), want[tz], tz);
    seen.push(tz.split('/')[1] + ' ' + fmt(at, tz));
  }
  console.log('reminder times: ' + seen.join(', '));
  console.log('reminders ok');
}

// only one escape per day: the second player waits at the gate and walks out on the next roll
{
  const s = newGame('cemetery', seeded(41));
  ['a', 'b', 'c'].forEach((id) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, 'longer'); });
  const last = E.exitIndex(s, s.players.a);
  E.setPosition(s, 'a', last - 1); E.setPosition(s, 'b', last - 2); E.setPosition(s, 'c', last - 1);
  E.roll(s, 'a', { forced: 2 }); assert(s.players.a.finished, 'a escapes');
  E.roll(s, 'b', { forced: 4 });
  assert(!s.players.b.finished, 'b cannot escape the same day');
  assert.strictEqual(s.players.b.pos, last - 1, 'b waits one space short');
  assert(s.events.some((e) => e.t === 'gate-closed' && e.pid === 'b'));
  assert(s.players.b.tasks.length, 'b still gets a map (the space it waits on, or a bonus)');
  s.players.b.tasks.slice().forEach((t) => E.completeTask(s, 'b', t.id, { by: 't' }));
  E.advanceDay(s);
  E.roll(s, 'b', { forced: 1 }); assert(s.players.b.finished && s.players.b.finished.day === s.day, 'b walks out the next day');
  E.roll(s, 'c', { forced: 3 }); assert(!s.players.c.finished, 'still one per day');
  // the host can switch it off
  const s2 = newGame('cemetery', seeded(42)); s2.settings.oneFinishPerDay = false;
  ['x', 'y'].forEach((id) => { E.addPlayer(s2, { id, name: id }); E.chooseRoute(s2, id, 'longer'); E.setPosition(s2, id, E.exitIndex(s2, s2.players[id]) - 1); });
  E.roll(s2, 'x', { forced: 1 }); E.roll(s2, 'y', { forced: 1 }); assert(s2.players.x.finished && s2.players.y.finished, 'both escape with the rule off');
  // a game saved before the rule existed gets it
  const s3 = newGame('cemetery', seeded(43)); delete s3.settings.oneFinishPerDay;
  ['x', 'y'].forEach((id) => { E.addPlayer(s3, { id, name: id }); E.chooseRoute(s3, id, 'longer'); E.setPosition(s3, id, E.exitIndex(s3, s3.players[id]) - 1); });
  E.roll(s3, 'x', { forced: 1 }); E.roll(s3, 'y', { forced: 1 }); assert(s3.players.x.finished && !s3.players.y.finished, 'old games follow the rule');
  console.log('one escape per day ok');
}

// sign-ups before a scheduled start
{
  const board = C.boards['chester-escape']();
  const at = Date.now() + 3 * 86400000;
  const s = E.createGame({ board, cards: C.cardsFor('cemetery'), status: 'signup', startsAt: at, rng: seeded(7) });
  assert.strictEqual(s.status, 'signup'); assert.strictEqual(s.startsAt, at);
  E.addPlayer(s, { id: 'a', name: 'a' }); E.chooseRoute(s, 'a', 'longer');
  assert.strictEqual(E.canRoll(s, 'a').code, 'not-running', 'no rolls during sign-ups');
  assert(s.events.every((e) => e.pre), 'sign-up events are marked');
  assert.strictEqual(E.advanceDay(s), 1, 'days do not advance before the start');
  assert(E.startGame(s, Date.now()));
  assert.strictEqual(s.status, 'running'); assert.strictEqual(s.day, 1);
  assert(E.canRoll(s, 'a').ok, 'can roll after the start');
  assert(!E.startGame(s, Date.now()), 'start only once');
  assert.strictEqual(s.events[s.events.length - 1].t, 'begin');
  console.log('sign-up phase ok');
}

// Blank space: the turn ends there with no map, and the GenX (Chester) themes have the Broken bridge event
{
  const s = newGame('cemetery', seeded(41));
  E.addPlayer(s, { id: 'x', name: 'X' }); E.chooseRoute(s, 'x', 'longer');
  const r = s.board.routes.longer, id = r[2];
  s.board.spaces[id] = { id, type: 'blank', x: s.board.spaces[id].x, y: s.board.spaces[id].y, kind: 'bridge', msg: 'Turn complete. Roll again tomorrow after completing a daily mission.' };
  E.roll(s, 'x', { forced: 3 });
  assert.strictEqual(r[s.players.x.pos], id, 'landed on the blank space');
  assert.strictEqual(s.players.x.tasks.length, 0, 'blank space gives no map');
  assert.strictEqual(E.canRoll(s, 'x').code, 'rolled', 'turn is over for today');
  assert.strictEqual(C.spaceEffectText(s.board.spaces[id]), 'Turn complete. Roll again tomorrow after completing a daily mission.');
  assert.strictEqual(C.spaceEffectText({ type: 'blank' }), C.BLANK_MSG);
  assert.deepStrictEqual(E.checkBoard(s.board), []);
  Object.keys(C.themes).forEach((t) => { const ch = (C.themes[t].family || 'chester') === 'chester'; assert.strictEqual(!!C.themes[t].kinds.bridge, ch, t + (ch ? ' has no bridge event' : ' should not have the bridge event')); });
  console.log('blank space ok');
}
// Chester's Snowy Escape: LumberJack's 10 picture cards, five ahead and five back, only in the Chester (GenX) family
{
  const deck = C.cardsFor('snowy');
  assert.strictEqual(deck.length, 10);
  assert.strictEqual(deck.reduce((n, c) => n + c.effects[0].n, 0), 0, 'the deck is balanced');
  deck.forEach((c) => { assert(c.full && /^img\/cards\/snowy\//.test(c.full), c.id + ' has its picture'); assert.strictEqual(c.cls, c.effects[0].n > 0 ? 'treasure' : 'trick'); });
  assert.strictEqual((C.themes.snowy.family || 'chester'), 'chester');
  assert.strictEqual(C.cardsFor('christmas').length, 20, 'other themes keep the 20 cards');
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('christmas'), themeId: 'christmas', rng: seeded(7) });
  assert(!E.sameCards(s.cards, deck));
  E.swapCards(s, deck, seeded(8));
  assert.strictEqual(s.deck.length, 10); assert.strictEqual(s.discard.length, 0);
  assert(E.sameCards(s.cards, C.cardsFor('snowy')));
  console.log('snowy picture deck ok');
}
// AccSaber mode: no maps, a daily mission unlocks the day's roll, a weekly mission adds a saved bonus roll
{
  const settings = { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 };
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings, rng: seeded(11) });
  E.addPlayer(s, { id: 'a', name: 'a', blId: '1' }); E.addPlayer(s, { id: 'b', name: 'b', blId: '2' });
  E.chooseRoute(s, 'a', 'longer'); E.chooseRoute(s, 'b', 'riskier');
  const all = { d: true, w: true }, t0 = Date.UTC(2026, 11, 2, 5);   // a Wednesday
  E.accUpdate(s, { 1: { d: 5, w: 2 }, 2: { d: 3, w: 1 } }, t0, all, true);
  assert.strictEqual(E.canRoll(s, 'a').code, 'mission', 'no mission yet, no roll');
  E.accUpdate(s, { 1: { d: 6, w: 2 }, 2: { d: 3, w: 1 } }, t0 + 3600000, all);
  assert(E.canRoll(s, 'a').ok, 'a daily mission unlocks the roll');
  assert(s.events.some((e) => e.t === 'mission' && e.pid === 'a'));
  E.roll(s, 'a', { rng: seeded(12) });
  assert.strictEqual(s.players.a.tasks.length, 0, 'no maps in AccSaber mode');
  assert.strictEqual(E.canRoll(s, 'a').code, 'rolled');
  E.accUpdate(s, { 1: { d: 7, w: 3 }, 2: { d: 3, w: 1 } }, t0 + 7200000, all);
  assert.strictEqual(s.players.a.accBonus, 1, 'a weekly mission adds a bonus roll');
  assert(E.canRoll(s, 'a').ok);
  const r = E.roll(s, 'a', { rng: seeded(13) });
  assert(r.events[0].weekly, 'the bonus roll is marked weekly');
  assert.strictEqual(s.players.a.accBonus, 0);
  E.accUpdate(s, { 1: { d: 7, w: 4 }, 2: { d: 3, w: 1 } }, t0 + 9000000, all);
  assert.strictEqual(s.players.a.accBonus, 0, 'one weekly bonus per week');
  // b takes the weekly bonus first, then the day's roll still unlocks with a daily mission
  E.accUpdate(s, { 1: { d: 7, w: 4 }, 2: { d: 3, w: 2 } }, t0 + 9000000, all);
  E.roll(s, 'b', { rng: seeded(14) });
  assert.strictEqual(E.canRoll(s, 'b').code, 'mission', 'a used weekly bonus leaves the daily roll');
  E.accUpdate(s, { 1: { d: 7, w: 4 }, 2: { d: 4, w: 2 } }, t0 + 9600000, all);
  assert(E.canRoll(s, 'b').ok);
  // the next day starts from yesterday's count
  E.advanceDay(s);
  assert.strictEqual(E.canRoll(s, 'a').code, 'mission');
  E.accUpdate(s, { 1: { d: 8, w: 4 } }, t0 + 86400000, { d: true, w: false });
  assert(E.canRoll(s, 'a').ok);
  assert.strictEqual(s.players.b.acc.cur, 4, 'a count never goes down');
  // a new week brings a new bonus
  E.accUpdate(s, { 1: { d: 8, w: 5 } }, t0 + 6 * 86400000, all);
  assert.strictEqual(s.players.a.accBonus, 1);
  assert.notStrictEqual(E.accWeek(Date.UTC(2026, 11, 7, 3, 59)), E.accWeek(Date.UTC(2026, 11, 7, 4, 0)), 'weeks turn over Monday 4:00 AM UTC');
  assert.strictEqual(E.nextCutoff(s.settings, Date.UTC(2026, 11, 2, 3, 0)), Date.UTC(2026, 11, 2, 4, 0), 'the day turns over at 4:00 AM UTC');
  // full games: nobody ever gets a map
  for (let g = 0; g < 100; g++) {
    const rng = seeded(500 + g), q = E.createGame({ board: C.boardFor(), cards: C.cardsFor(g % 2 ? 'snowy' : 'cemetery'), themeId: 'snowy', settings, rng });
    ['x', 'y', 'z'].forEach((id, i) => { E.addPlayer(q, { id, name: id, blId: 'b' + i }); E.chooseRoute(q, id, i % 2 ? 'longer' : 'riskier'); });
    let guard = 0;
    while (q.finishOrder.length < 3 && guard++ < 300) {
      const c = {};
      ['x', 'y', 'z'].forEach((id, i) => { if (rng() < 0.7) c['b' + i] = { d: guard }; else c['b' + i] = { d: guard - 1 }; });
      E.accUpdate(q, c, Date.now(), { d: true, w: false });
      q.order.forEach((id) => { while (E.canRoll(q, id).ok) E.roll(q, id, { rng }); assert.strictEqual(q.players[id].tasks.length, 0); });
      E.advanceDay(q);
    }
    assert.strictEqual(q.finishOrder.length, 3, 'AccSaber games finish');
  }
  console.log('AccSaber mode ok');
}
// Lifeline refund: a daily after a lifeline roll gives it back the same game day only, once, and both
// dailies still earn one more when below 3 (the same as waiting for the daily and rolling after it)
{
  const settings = { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 };
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings, rng: seeded(31) });
  E.addPlayer(s, { id: 'a', name: 'a', blId: '1' }); E.chooseRoute(s, 'a', 'longer');
  const all = { d: true, w: true }, t0 = Date.UTC(2026, 11, 2, 5), a = s.players.a;
  E.accUpdate(s, { 1: { d: 5, w: 2 } }, t0, all, true);
  a.lifelines = 2;
  E.roll(s, 'a', { rng: seeded(32), lifeline: true });
  assert.strictEqual(E.lifeLeft(a), 1);
  E.accUpdate(s, { 1: { d: 7, w: 2 } }, t0 + 3600000, all);
  assert.strictEqual(E.lifeLeft(a), 3, 'refund plus the both-dailies one');
  const backs = s.events.filter((e) => e.t === 'lifeline-back' && e.pid === 'a');
  assert.deepStrictEqual(backs.map((e) => !!e.refund), [true, false], 'one read with both dailies: the refund, then the earn-back');
  // a lifeline used one day, the daily done the next day: no refund
  E.advanceDay(s); E.accUpdate(s, { 1: { d: 7, w: 2 } }, t0 + 86400000, all, true);
  E.roll(s, 'a', { rng: seeded(33), lifeline: true });
  assert.strictEqual(E.lifeLeft(a), 2);
  E.advanceDay(s); E.accUpdate(s, { 1: { d: 8, w: 2 } }, t0 + 2 * 86400000, all);
  assert.strictEqual(E.lifeLeft(a), 2, 'a daily the next game day does not refund');
  // the plain earn-back on a day with no lifeline roll: both dailies, one back, not a refund
  E.advanceDay(s); E.accUpdate(s, { 1: { d: 9, w: 2 } }, t0 + 3 * 86400000, all);
  E.roll(s, 'a', { rng: seeded(34) });
  E.accUpdate(s, { 1: { d: 10, w: 2 } }, t0 + 3 * 86400000 + 3600000, all);
  assert.strictEqual(E.lifeLeft(a), 3, 'both dailies earn one back');
  assert.strictEqual(s.events[s.events.length - 1].refund, undefined, 'earn-back is not marked as a refund');
  // a lifeline spent before the refund rule (no lifeUsed saved): no refund, nothing breaks
  E.advanceDay(s); E.accUpdate(s, { 1: { d: 10, w: 2 } }, t0 + 4 * 86400000, all);
  E.roll(s, 'a', { rng: seeded(35), lifeline: true }); delete a.acc.lifeUsed;
  const n0 = s.events.length;
  E.accUpdate(s, { 1: { d: 11, w: 2 } }, t0 + 4 * 86400000 + 3600000, all);
  assert.strictEqual(E.lifeLeft(a), 2, 'old lifeline: no refund');
  assert(!s.events.slice(n0).some((e) => e.t === 'lifeline-back'), 'old lifeline: no lifeline-back event');
  // lifeline rolls trimmed from the log still count on the player card (tally lifeUsed)
  const lifeRolls = s.events.filter((e) => e.t === 'roll' && e.lifeline && e.pid === 'a');
  assert.strictEqual(lifeRolls.length, 3, 'three lifeline rolls in this run');
  lifeRolls.forEach((e) => E.foldEvent(s, e));
  assert.strictEqual(E.tallyOf(s, 'a').lifeUsed, 3, 'folded lifeline rolls kept in the tally');
  // the real trim path: a game past 800 moments folds its lifeline rolls into the tally as they leave the log
  {
    const s2 = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings, rng: seeded(41) });
    E.addPlayer(s2, { id: 'b', name: 'b', blId: '2' }); E.chooseRoute(s2, 'b', 'longer');
    E.accUpdate(s2, { 2: { d: 1, w: 0 } }, t0, all, true);
    E.roll(s2, 'b', { rng: seeded(42), lifeline: true });
    for (let i = 0; i < 820; i++) E.advanceDay(s2);
    assert(!s2.events.some((e) => e.t === 'roll' && e.lifeline), 'the lifeline roll left the log');
    assert.strictEqual(E.tallyOf(s2, 'b').lifeUsed, 1, 'trimmed lifeline roll counted in the tally');
  }
  // a daily found while paused for leaving the clan is marked, so the thread doesn't say the roll unlocked
  {
    const s3 = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings, rng: seeded(51) });
    E.addPlayer(s3, { id: 'c', name: 'c', blId: '3' }); E.chooseRoute(s3, 'c', 'longer');
    E.accUpdate(s3, { 3: { d: 1, w: 0, c: 'genx-clan' } }, t0, all, true, 'genx-clan');
    E.accUpdate(s3, { 3: { d: 2, w: 0, c: 'other' } }, t0 + 3600000, all, false, 'genx-clan');
    const m = s3.events.filter((e) => e.t === 'mission' && e.pid === 'c').pop();
    assert(s3.players.c.paused && m && m.paused === true, 'paused daily is marked');
  }
  console.log('lifeline refund ok');
}
// Lifelines: 3 to start, one stands in for a day's mission, both dailies in a day earn one back (max 3),
// and still one roll a day
{
  const settings = { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 };
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings, rng: seeded(21) });
  E.addPlayer(s, { id: 'a', name: 'a', blId: '1' }); E.chooseRoute(s, 'a', 'longer');
  const all = { d: true, w: true }, t0 = Date.UTC(2026, 11, 2, 5);
  E.accUpdate(s, { 1: { d: 5, w: 2 } }, t0, all, true);
  const a = s.players.a;
  assert.strictEqual(E.lifeLeft(a), 3, 'everyone starts with 3');
  assert.strictEqual(E.canRoll(s, 'a').code, 'mission');
  assert(E.canLifeline(s, 'a').ok, 'no mission: a lifeline can roll');
  const r = E.roll(s, 'a', { rng: seeded(22), lifeline: true });
  assert(r.events[0].lifeline, 'the roll is marked as a lifeline');
  assert.strictEqual(E.lifeLeft(a), 2);
  assert.strictEqual(E.canRoll(s, 'a').code, 'rolled', 'still one roll a day');
  assert.strictEqual(E.canLifeline(s, 'a').ok, false, 'no second lifeline roll the same day');
  assert.throws(() => E.roll(s, 'a', { lifeline: true }));
  // a mission later the same day does not give a second roll, but gives the lifeline back
  E.accUpdate(s, { 1: { d: 6, w: 2 } }, t0 + 3600000, all);
  assert.strictEqual(E.canRoll(s, 'a').code, 'rolled');
  assert.strictEqual(E.lifeLeft(a), 3, 'a daily after the lifeline roll gives it back');
  assert(s.events.some((e) => e.t === 'lifeline-back' && e.pid === 'a' && e.refund));
  // the second daily the same day: already back at 3, nothing more
  E.accUpdate(s, { 1: { d: 7, w: 2 } }, t0 + 7200000, all);
  assert.strictEqual(E.lifeLeft(a), 3, 'never above 3');
  assert.strictEqual(s.events.filter((e) => e.t === 'lifeline-back' && e.pid === 'a').length, 1);
  E.accUpdate(s, { 1: { d: 7, w: 2 } }, t0 + 7300000, all);
  assert.strictEqual(E.lifeLeft(a), 3, 'never above 3');
  // with a mission done, no lifeline is needed
  E.advanceDay(s);
  E.accUpdate(s, { 1: { d: 8, w: 2 } }, t0 + 86400000, all);
  assert.strictEqual(E.canLifeline(s, 'a').ok, false);
  E.roll(s, 'a', { rng: seeded(23) });
  // already at 3: both dailies change nothing
  E.accUpdate(s, { 1: { d: 9, w: 2 } }, t0 + 86400000 + 3600000, all);
  assert.strictEqual(E.lifeLeft(a), 3);
  // use them all up
  for (let i = 0; i < 3; i++) { E.advanceDay(s); E.roll(s, 'a', { rng: seeded(30 + i), lifeline: true }); }
  assert.strictEqual(E.lifeLeft(a), 0);
  E.advanceDay(s);
  assert.strictEqual(E.canLifeline(s, 'a').code, 'no-lifeline', 'none left');
  // a saved weekly bonus can still be kept: the lifeline takes the day's roll, the bonus stays
  E.accUpdate(s, { 1: { d: 9, w: 3 } }, t0 + 6 * 86400000, all);
  assert.strictEqual(a.accBonus, 1);
  s.players.a.lifelines = 1;
  E.roll(s, 'a', { rng: seeded(40), lifeline: true });
  assert.strictEqual(a.accBonus, 1, 'the weekly bonus stays saved');
  assert(E.canRoll(s, 'a').ok, 'and can be used any time');
  E.roll(s, 'a', { rng: seeded(41) });
  assert.strictEqual(a.accBonus, 0);
  // not in regular games
  const g = E.createGame({ board: C.boardFor(), cards: C.cardsFor('cemetery'), themeId: 'cemetery', rng: seeded(50) });
  E.addPlayer(g, { id: 'x', name: 'x', blId: '9' }); E.chooseRoute(g, 'x', 'longer');
  assert.strictEqual(E.canLifeline(g, 'x').ok, false);
  console.log('lifelines ok');
}
// Hall of fame all-time table: ties go to the better finish, not the alphabet
{
  const hall = [{ id: 'g1', all: [{ pid: 'a', name: 'Zed', place: 1, escaped: true }, { pid: 'b', name: 'Yan', place: 2, escaped: false }, { pid: 'c', name: 'Abe', place: 17, escaped: false }, { pid: 'd', name: 'Mo', place: 6, escaped: false }] }];
  assert.deepStrictEqual(E.hallTotals(hall).map((t) => t.name), ['Zed', 'Yan', 'Mo', 'Abe']);
  console.log('hall of fame order ok');
}
// Hidden board between games: sign-ups stay shut until the reveal
{
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('cemetery'), themeId: 'cemetery', rng: seeded(60) });
  s.status = 'signup';
  assert.strictEqual(E.isHidden(s), false);
  assert(E.hide(s, true, 12345));
  assert(E.isHidden(s) && s.hidden.until === 12345);
  assert.strictEqual(E.signupsOpen(s), false, 'no joining while hidden');
  assert(E.reveal(s));
  assert.strictEqual(E.isHidden(s), false);
  assert.strictEqual(E.signupsOpen(s), true, 'the reveal opens sign-ups');
  assert.strictEqual(E.reveal(s), false, 'nothing to reveal twice');
  E.hide(s, true);
  E.startGame(s, Date.now());
  assert.strictEqual(E.isHidden(s), false, 'starting the game drops the hidden flag');
  assert.strictEqual(E.hide(s, true), false, 'a running game cannot be hidden');
  console.log('hidden board ok');
}
// Exact roll: a card or space that would reach or pass the exit stops you at the gate; only a roll gets you out
{
  const mover = C.cardsFor('cemetery').find((c) => c.effects.length === 1 && c.effects[0].type === 'move' && c.effects[0].n >= 2);
  const jumper = C.cardsFor('cemetery').find((c) => c.effects.some((fx) => fx.type === 'toNext'));
  assert(mover, 'a card that moves 2 or more');
  const s = newGame('cemetery'); s.settings.exactFinish = true;
  E.addPlayer(s, { id: 'x', name: 'x' }); E.chooseRoute(s, 'x', 'longer');
  const last = E.exitIndex(s, s.players.x);
  E.setPosition(s, 'x', last - 2);
  E.hostCard(s, 'x', mover.id);
  assert(!s.players.x.finished, 'a card does not carry you out with exact roll on');
  assert.strictEqual(s.players.x.pos, last - 1, 'it stops at the gate');
  assert(s.events.some((e) => e.t === 'overshoot' && e.held && e.need === 1 && e.pid === 'x'), 'the thread says you need a 1');
  if (jumper) {
    const before = s.players.x.pos, n = s.events.length;
    E.hostCard(s, 'x', jumper.id);
    assert.strictEqual(s.players.x.pos, before, 'at the gate a jump card has nowhere to go');
    assert(!s.players.x.finished);
    assert(!s.events.slice(n).some((e) => e.t === 'land'), 'no space is applied again');
  }
  s.players.x.tasks.slice().forEach((t) => E.completeTask(s, 'x', t.id, { by: 'test' }));
  E.advanceDay(s); E.roll(s, 'x', { forced: 1 });
  assert(s.players.x.finished, 'the exact roll still gets you out');
  // exact roll off: the same card still finishes you
  const o = newGame('cemetery'); o.settings.exactFinish = false;
  E.addPlayer(o, { id: 'y', name: 'y' }); E.chooseRoute(o, 'y', 'longer');
  E.setPosition(o, 'y', E.exitIndex(o, o.players.y) - 2);
  E.hostCard(o, 'y', mover.id);
  assert(o.players.y.finished, 'with exact roll off a card can finish you');
  console.log('exact roll with cards ok');
}
// The host gives a player this week's AccSaber bonus roll, once per week
{
  const settings = { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 };
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings, rng: seeded(21) });
  E.addPlayer(s, { id: 'a', name: 'a', blId: '1' }); E.chooseRoute(s, 'a', 'longer');
  const all = { d: true, w: true }, t = Date.now();
  E.accUpdate(s, { 1: { d: 5, w: 3 } }, t, all, true);
  assert.strictEqual(s.players.a.accBonus || 0, 0, 'a weekly done before the first read is missed');
  assert.strictEqual(E.giveWeekly(s, 'a'), null);
  assert.strictEqual(s.players.a.accBonus, 1, 'the host gives the bonus roll');
  assert(s.events.some((e) => e.t === 'weekly' && e.host));
  assert(E.giveWeekly(s, 'a'), 'only once a week');
  E.accUpdate(s, { 1: { d: 5, w: 4 } }, t + 60000, all);
  assert.strictEqual(s.players.a.accBonus, 1, 'a weekly seen later this week does not add a second');
  const m = newGame('cemetery'); E.addPlayer(m, { id: 'b', name: 'b' });
  assert(E.giveWeekly(m, 'b'), 'map games have no weekly bonus');
  assert(E.UNDOABLE.includes('giveWeekly'));
  console.log('host weekly bonus ok');
}
// AccSaber: a Roll again card on a weekly bonus roll gives the extra roll right away, with no daily mission needed
{
  const settings = { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 };
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('cemetery'), themeId: 'cemetery', settings, rng: seeded(22) });
  s.status = 'running';
  E.addPlayer(s, { id: 'a', name: 'a', blId: '1' }); E.chooseRoute(s, 'a', 'longer');
  const p = s.players.a, again = s.cards.find((c) => c.effects.length === 1 && c.effects[0].type === 'again');
  assert(again, 'the deck has a Roll again card');
  p.accBonus = 1;
  E.roll(s, 'a', { forced: 1 });
  assert.strictEqual(p.accBonus, 0, 'the weekly bonus roll was used');
  E.hostCard(s, 'a', again.id);
  assert(E.canRoll(s, 'a').ok, 'Roll again works after a weekly bonus roll');
  const r = E.roll(s, 'a', { forced: 1 });
  assert(r.events[0].bonus && !r.events[0].weekly, 'it is the bonus roll');
  assert.strictEqual(E.canRoll(s, 'a').code, 'mission', 'the day\'s roll still waits on a daily mission');
  p.acc = { d: s.day, base: 0, cur: 1 };
  assert(E.canRoll(s, 'a').ok && !E.canRoll(s, 'a').bonus, 'a daily mission unlocks the day\'s roll as usual');
  E.roll(s, 'a', { forced: 1 });
  assert.strictEqual(E.canRoll(s, 'a').code, 'rolled');
  // with the daily done first, the day's roll goes first and the card's roll is still there after it
  E.advanceDay(s); p.acc = { d: s.day, base: 0, cur: 1 }; p.accBonus = 0;
  E.roll(s, 'a', { forced: 1 }); E.hostCard(s, 'a', again.id);
  assert(E.canRoll(s, 'a').ok); E.roll(s, 'a', { forced: 1 });
  assert.strictEqual(E.canRoll(s, 'a').code, 'rolled', 'two rolls that day, no more');
  console.log('roll again after a weekly bonus roll ok');
}
// Shared words every game shows (full review, Nov 28 2026): no escape wording where Taco games see it, and
// AccSaber cards don't promise the bonus map they never hand out
{
  const fs = require('fs'), path = require('path'), read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert(!/escap/i.test(C.spaceEffectText({ type: 'exit' })), 'the exit space popover names no escape: ' + C.spaceEffectText({ type: 'exit' }));
  const both = C.cardsFor('cemetery').find((c) => c.effects.some((f) => f.type === 'task') && c.effects.some((f) => f.type !== 'task'));
  assert(both && /bonus map/.test(C.cardEffectText(both)) && !/map/.test(C.cardEffectText(both, true)), 'AccSaber card line: ' + C.cardEffectText(both, true));
  for (const m of read('docs/js/fx.js').matchAll(/desc: '([^']*)'/g)) assert(!/escap/i.test(m[1]), 'badge text is shared by every game: ' + m[1]);
  const app = read('docs/js/app.js');
  for (const bad of ['You escaped on day', 'someone already escaped today', "' spaces from the '"]) assert(!app.includes(bad), 'app.js still has "' + bad + '"');
  console.log('shared wording ok');
}
// Full review decisions (Nov 28 2026): a finisher removed mid-game moves everyone after them up a place,
// AccSaber games set aside the jump-to-the-next-map card, and a tie for 3rd keeps every tied player on the podium
{
  const s = newGame('cemetery', seeded(31)); s.status = 'running';
  ['a', 'b', 'c', 'd'].forEach((id) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, 'longer'); });
  ['a', 'b', 'c'].forEach((id) => { E.setPosition(s, id, E.exitIndex(s, s.players[id]), { apply: true }); E.advanceDay(s); });
  assert.deepStrictEqual(['a', 'b', 'c'].map((id) => s.players[id].finished && s.players[id].finished.place), [1, 2, 3], 'three finishers in order');
  E.removePlayer(s, 'a');
  assert.deepStrictEqual(['b', 'c'].map((id) => s.players[id].finished.place), [1, 2], 'everyone after the removed finisher moves up');
  assert.deepStrictEqual(E.ranking(s).map((r) => r.place), [1, 2, 3], 'no place repeats after a removal');
  E.resetPlayer(s, 'b');
  assert.strictEqual(s.players.c.finished.place, 1, 'a reset finisher moves the rest up too');
  s.status = 'finished'; const kept = s.players.c.finished.place; E.removePlayer(s, 'd');
  assert.strictEqual(s.players.c.finished.place, kept, 'final standings stay as they were once the game is over');
}
{
  const settings = { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 };
  const s = E.createGame({ board: C.boardFor(), cards: C.cardsFor('cemetery'), themeId: 'cemetery', settings, rng: seeded(32) });
  s.status = 'running'; E.addPlayer(s, { id: 'a', name: 'a', blId: '1' }); E.chooseRoute(s, 'a', 'longer');
  const jump = s.cards.find((c) => c.effects.some((f) => f.type === 'toNext' && (f.kind || 'map') === 'map'));
  assert(jump, 'the deck has a jump-to-the-next-map card');
  const route = E.routeOf(s, s.players.a), at = route.findIndex((id) => s.board.spaces[id].type === 'card');
  const calm = s.cards.find((c) => c.effects.length === 1 && c.effects[0].type === 'again');
  assert(at >= 0 && calm, 'a card space and a Roll again card');
  s.deck = [jump.id, calm.id]; s.discard = [];
  E.setPosition(s, 'a', at, { apply: true });
  const drawn = s.events.filter((e) => e.t === 'card').map((e) => e.card);
  assert.deepStrictEqual(drawn, [calm.id], 'AccSaber games set the jump-to-map card aside and draw the next one');
  assert(s.discard.includes(jump.id), 'it goes to the discard pile');
}
{
  const s = newGame('cemetery', seeded(33));
  ['a', 'b', 'c', 'd', 'e'].forEach((id) => E.addPlayer(s, { id, name: id }));
  s.status = 'finished';
  s.final = [1, 2, 3, 3, 4].map((place, i) => ({ pid: 'abcde'[i], place, escaped: true, left: 0, day: 5 }));
  const h = E.hallEntry(s);
  assert.deepStrictEqual(h.top.map((t) => t.pid), ['a', 'b', 'c', 'd'], 'a tie for 3rd keeps both tied players');
  s.final = [1, 2, 3, 4].map((place, i) => ({ pid: 'abcd'[i], place, escaped: true, left: 0, day: 5 }));
  assert.strictEqual(E.hallEntry(s).top.length, 3, 'no tie: the usual top 3');
  console.log('removal renumber, AccSaber jump card and podium ties ok');
}
// 4. the routes differ in length: passes and ahead/behind only between players on the same track
{
  const make = (seed) => {
    const s = newGame('cemetery', seeded(seed));
    [['a', 'riskier'], ['c', 'longer'], ['d', 'riskier']].forEach(([id, r]) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, r); });
    E.startGame(s);
    return s;
  };
  let s = make(1);
  const A = s.players.a, Cc = s.players.c, D = s.players.d;
  assert(!E.sameTrack(s, A, Cc), 'players on different routes do not compare');
  assert(E.sameTrack(s, A, D), 'players on the same route compare');
  A.pos = E.exitIndex(s, A) - 2; Cc.pos = E.exitIndex(s, Cc) - 1;
  assert(E.sameTrack(s, A, Cc), 'both on the stretch the routes share compare');
  A.pos = E.exitIndex(s, A) - 3;
  assert(!E.sameTrack(s, A, Cc), 'one still before the shared stretch does not');
  assert.deepStrictEqual(E.passedOver(s, { pid: 'a', over: ['c', 'd'] }), ['d'], 'an older pass drops the other route');
  assert.deepStrictEqual(E.passedOver(s, { pid: 'a', over: ['c'], same: true }), ['c'], 'a pass logged on the same track stays');
  let passedD = 0;
  for (let g = 1; g <= 40; g++) {
    s = make(g);
    s.players.a.pos = 0;                                   // riskier: 26 to go
    s.players.c.pos = E.exitIndex(s, s.players.c) - 25;    // longer: 25 to go
    s.players.d.pos = 1;                                   // riskier: 25 to go
    const r = E.roll(s, 'a', { rng: seeded(g * 7) });
    r.events.filter((e) => e.t === 'pass').forEach((e) => {
      assert(!e.over.includes('c'), 'no pass over a player on the other route');
      assert(e.same, 'new passes are marked same-track');
      if (e.over.includes('d')) passedD++;
    });
  }
  assert(passedD > 0, 'passes on the same route still happen');
  console.log('same-track passes ok');
}
console.log('all engine tests passed');
// 5. Comeback goes by share of your own route done, so the longer route never looks last
{
  const s = newGame('cemetery', seeded(3));
  [['a', 'riskier'], ['c', 'longer'], ['d', 'riskier'], ['e', 'longer']].forEach(([id, r]) => { E.addPlayer(s, { id, name: id }); E.chooseRoute(s, id, r); });
  E.startGame(s);
  const P = s.players;
  P.a.pos = 4; P.c.pos = 30; P.d.pos = 20; P.e.pos = 12;
  assert(E.remaining(s, P.e) > E.remaining(s, P.a), 'e has the most spaces left only because longer is longer');
  const day = { t: 'day', id: ++s.seq, day: s.day, at: Date.now() }; s.events.push(day);
  assert.strictEqual(E.lastAtDayStart(s, day.id), 'a', 'last is the lowest share of route done, not the most spaces left');
  const pl = E.sharePlaces(s);
  assert(pl.e < pl.a, 'the longer-route player ranks above by share done');
  P.c.pos = -1; P.d.pos = -1;
  const day2 = { t: 'day', id: ++s.seq, day: s.day, at: Date.now() }; s.events.push(day2);
  assert.strictEqual(E.lastAtDayStart(s, day2.id), null, 'a tie for last (two still at the start) gives nobody the flag');
  console.log('comeback by route share ok');
}
// "Seen once" flags kept on the account: each key keeps whichever copy has seen more, never going back.
{
  const M = E.mergeSeen;
  assert(E.seenKeyOk('cg.seen.gmhx1') && E.seenKeyOk('cg.rev.gmhx1') && E.seenKeyOk('cg.finale.gmhx1'));
  assert(E.seenKeyOk('cg.swap.gmhx1.2026-11-01') && E.seenKeyOk('cg.badges.gmhx1.d123') && E.seenKeyOk('cg.seenHow') && E.seenKeyOk('cg.seenHow.acc'));
  ['cg.token', 'cg.clan', 'cg.muted', 'cg.demo.v1', 'cg.seen.', 'cg.seenHow.map', 'cg.seen.a/b', 'x.cg.seen.g1', 7, null].forEach((k) => assert(!E.seenKeyOk(k), 'not a seen key: ' + k));
  const seen = (id, at) => JSON.stringify({ id, at, day: 2, place: 3 });
  assert.strictEqual(M('cg.seen.g', seen(40, 5), seen(50, 1)), seen(50, 1), 'the later event wins');
  assert.strictEqual(M('cg.seen.g', seen(50, 9), seen(40, 99)), seen(50, 9), 'an older device never takes it back');
  assert.strictEqual(M('cg.seen.g', seen(50, 1), seen(50, 9)), seen(50, 9), 'same event: the later look');
  assert.strictEqual(M('cg.seen.g', null, seen(1, 1)), seen(1, 1));
  assert.strictEqual(M('cg.seen.g', seen(1, 1), undefined), seen(1, 1));
  assert.strictEqual(M('cg.seen.g', 'junk', seen(3, 3)), seen(3, 3), 'a broken copy loses');
  assert.deepStrictEqual(JSON.parse(M('cg.rev.g', '{"id":9,"imp":100}', '{"id":12,"imp":50}')), { id: 12, imp: 100 }, 'score reveals: the most seen of each');
  assert.deepStrictEqual(JSON.parse(M('cg.badges.g.d1', '["a","b"]', '["b","c"]')), ['a', 'b', 'c'], 'badges: both lists');
  assert.strictEqual(M('cg.finale.g', null, '1'), '1');
  assert.strictEqual(M('cg.swap.g.s1', '1', '0'), '1', 'once seen stays seen');
  assert.strictEqual(M('cg.seenHow.acc', '', '1'), '1');
  assert.strictEqual(M('cg.seenHow', null, null), null);
  console.log('seen flags merge ok');
}
// A map space whose map this player already cleared gives a bonus map in its place (Dec 13 2026).
{
  const s = newGame('cemetery', seeded(7));
  E.addPlayer(s, { id: 'a', name: 'a' }); E.addPlayer(s, { id: 'b', name: 'b' });
  E.chooseRoute(s, 'a', 'longer'); E.chooseRoute(s, 'b', 'longer');
  E.startGame(s);
  const route = s.board.routes.longer, idx = route.findIndex((id) => s.board.spaces[id].type === 'map' && (s.board.spaces[id].bsr || []).length);
  const sp = s.board.spaces[route[idx]], pa = s.players.a, pb = s.players.b;
  const landOn = (p) => { p.tasks = []; p.claims = []; p.pos = idx - 1; E.setPosition(s, p.id, idx, { apply: true }); };
  landOn(pa);
  assert.strictEqual(pa.tasks.length, 1); assert.deepStrictEqual(pa.tasks[0].bsr, sp.bsr, 'first landing: the space map'); assert.strictEqual(pa.tasks[0].source, 'space');
  E.completeTask(s, 'a', pa.tasks[0].id, { by: 'host' });
  landOn(pa);
  const t = pa.tasks[0];
  assert.strictEqual(pa.tasks.length, 1); assert.strictEqual(t.source, 'bonus'); assert(t.bonus && t.repeat, 'second landing: a bonus map');
  assert(s.board.bonusMaps.includes(t.bsr[0]), 'from the bonus pool'); assert.strictEqual(t.space, sp.id);
  const ev = s.events.filter((e) => e.t === 'task' && e.pid === 'a').pop(); assert(ev.bonus && ev.repeat);
  landOn(pb);
  assert.deepStrictEqual(pb.tasks[0].bsr, sp.bsr, 'another player still gets the space map');
  // No bonus pool: the space's map stays.
  const keep = s.board.bonusMaps; s.board.bonusMaps = [];
  landOn(pa); assert.deepStrictEqual(pa.tasks[0].bsr, sp.bsr, 'no bonus maps: the space map stays');
  s.board.bonusMaps = keep;
  // Games already running: swapRepeats turns an open repeat into a bonus map, once, and leaves claims alone.
  pa.tasks = [{ id: 'tx', bsr: sp.bsr.slice(), space: sp.id, source: 'space', since: 1, day: s.day }];
  pb.tasks = [{ id: 'ty', bsr: sp.bsr.slice(), space: sp.id, source: 'space', since: 1, day: s.day }];
  assert.strictEqual(E.swapRepeats(s), 1, 'only the player who cleared it');
  assert.strictEqual(pa.tasks.length, 1); assert.strictEqual(pa.tasks[0].source, 'bonus'); assert.strictEqual(pa.tasks[0].space, sp.id);
  assert.deepStrictEqual(pb.tasks[0].bsr, sp.bsr);
  assert.strictEqual(E.swapRepeats(s), 0, 'runs once');
  pa.tasks = [{ id: 'tz', bsr: sp.bsr.slice(), space: sp.id, source: 'space', since: 1, day: s.day }]; pa.claims = [{ task: 'tz', at: 1 }];
  assert.strictEqual(E.swapRepeats(s), 0, 'a map sent to the host waits for the host');
  // Clears that fell out of the event log still count (p.clearedMaps).
  pa.claims = []; s.events = s.events.filter((e) => e.t !== 'cleared');
  assert(pa.clearedMaps.includes(String(sp.bsr[0]).toLowerCase()));
  landOn(pa); assert.strictEqual(pa.tasks[0].source, 'bonus', 'clears kept on the player, not just the log');
  // A board map swap that gives an open space map an already-cleared song gives a bonus map instead.
  const other = s.board.spaces[route.find((id, i) => i !== idx && s.board.spaces[id].type === 'map' && (s.board.spaces[id].bsr || []).length)];
  pa.tasks = [{ id: 'tw', bsr: other.bsr.slice(), space: other.id, source: 'space', since: 1, day: s.day }];
  const nb = JSON.parse(JSON.stringify(s.board)); nb.spaces[other.id].bsr = sp.bsr.slice();
  const ch = E.swapMaps(s, nb, 'swap-1');
  assert.strictEqual(pa.tasks[0].source, 'bonus'); assert(s.board.bonusMaps.includes(pa.tasks[0].bsr[0])); assert(ch.a[0].bonus);
  console.log('repeat map space gives a bonus map ok');
}
require('./themes.test.js');
require('./playbook.test.js');
require('./seen.test.js');
