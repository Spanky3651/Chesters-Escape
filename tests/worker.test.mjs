// node tests/worker.test.mjs  - runs the game server's AccSaber timing against a fake AccSaber and BeatLeader:
// the day's turn, the start, the end, late missions, weekly bonuses and the join checks.
import assert from 'node:assert';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent("export async function resolve(s, c, n) { if (s === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env;}}', shortCircuit: true }; return n(s, c); }"));
const R = new URL('..', import.meta.url).href.replace(/\/$/, '');
await import(R + '/docs/js/content.js'); await import(R + '/docs/js/engine.js');
const { Game } = await import(R + '/worker/src/index.js');
const E = globalThis.CGEngine, C = globalThis.CGContent;
// fake AccSaber: counts per pool
let BLDISC = { bl1: '1', bl2: '2' }, BLCLAN = {}, blUp = true;
let BLMISSING = new Set(), DISC = {};   // BeatLeader profiles that do not exist; what the fake Discord answers
let ACC = { daily: {}, weekly: {} }, accUp = true, clock = Date.UTC(2026, 10, 30, 20);
const realNow = Date.now; Date.now = () => clock;
globalThis.fetch = async (url, init) => {
  url = String(url);
  if (url.includes('discord.com')) {
    const key = url.includes('/oauth2/token') ? 'token' : url.endsWith('/guilds') ? 'guilds' : 'me';
    if (DISC[key] === 'throw') throw new Error('network down for ' + String(DISC.leak || ''));
    return { ok: true, status: 200, json: async () => DISC[key] };
  }
  if (url.includes('/player/') && BLMISSING.has(url.split('/player/')[1])) return { ok: false, status: 404, json: async () => ({}) };
  if (url.includes('/player/') && !blUp) return { ok: false, status: 503, json: async () => ({}) };
  if (url.includes('/player/')) { const id = url.split('/player/')[1]; return { ok: true, status: 200, json: async () => ({ id, name: 'N' + id, socials: BLDISC[id] ? [{ service: 'Discord', userId: BLDISC[id], user: 'dc' + BLDISC[id] }] : [], clans: (BLCLAN[id] || []).map((c) => ({ id: c, tag: c === 85 ? 'GENX' : 'X' })) }) }; }
  if (!url.includes('accsaber')) return { ok: false, status: 500, text: async () => '', json: async () => ({}) };
  if (!accUp) return { ok: false, status: 503, text: async () => '' };
  if (url.includes('/v1/users/')) return { ok: true, status: 200, json: async () => ({ clan: { slug: 'genx-clan' } }) };
  const pool = url.match(/pool=(\w+)/)[1];
  const rows = Object.entries(ACC[pool]).map(([id, n]) => `{"missionsCompleted":${n},"player":{"id":"${id}","name":"x"},"clan":{"slug":"genx-clan","id":"a28fb65d"},"missionXp":1}`);
  return { ok: true, status: 200, text: async () => `{"content":[${rows.join(',')}],"last":true}` };
};
function mk() {
  const store = new Map(); let alarm = null;
  const ctx = { storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v), getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; }, delete: async (k) => store.delete(k) }, blockConcurrencyWhile: (f) => f() };
  const g = new Game(ctx, { ACC_API: 'https://api.accsaber.com' });
  g.clan = () => ({ name: 'GenX', accClan: 'genx-clan', accClanName: 'GenX Clan', blClan: '85', blClanName: 'GENX', id: 'genx' });
  g.useClan = () => {}; g.notifyHosts = async (m) => { (g.hostMsgs = g.hostMsgs || []).push(m); };
  g.announceStart = async () => {}; g.announceEnd = async () => {}; g.discordFeed = async () => {}; g.visit = async () => {}; g.chatLink = async () => null;
  g.ctxAlarm = () => alarm;
  return g;
}
async function setup(opts = {}) {
  const g = mk();
  await new Promise((r) => setTimeout(r, 20));
  const board = C.boards['chester-escape']();
  g.state = E.createGame({ board, cards: C.cardsFor('snowy'), themeId: 'snowy', settings: { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 }, status: 'signup', startsAt: opts.startsAt });
  g.meta = { access: { mode: 'open', allowed: [], pending: [] } };
  ['1', '2'].forEach((id) => { E.addPlayer(g.state, { id: 'd' + id, discordId: id, name: 'P' + id, blId: 'bl' + id }); E.chooseRoute(g.state, 'd' + id, 'longer'); });
  return g;
}
const U = (id) => ({ id, name: 'P' + id, isHost: false });
const ok = (name) => console.log('ok  ' + name);
const DAYMS = 86400e3;

// Monday weekly before the start counts for week 1; signup missions don't count as day 1's
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 10, 29, 20);            // Sunday, previous AccSaber week
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });   // Tue 04:00 UTC = Mon 11 PM ET
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 10, 30, 12);            // Monday: week turned at Mon 04:00 UTC
  ACC.weekly.bl1 = 4; ACC.daily.bl1 = 12;          // a weekly and two dailies done Monday, before the start
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 11, 1, 4);
  await g.catchUp();
  assert.strictEqual(g.state.status, 'running');
  const p1 = g.state.players.d1;
  assert.strictEqual(p1.accBonus, 1, 'Monday weekly gives the week 1 bonus');
  assert.strictEqual(E.accDaily(g.state, p1), false, 'dailies from sign-ups are not day 1');
  assert.strictEqual(g.state.players.d2.accBonus || 0, 0);
  ok('Monday weekly counts for week 1, sign-up dailies do not count for day 1');

  // late mission not seen until the turn: still counts for the day that ended (lifeline back)
  p1.lifelines = 2;
  clock += 3600e3; ACC.daily.bl1 = 13; await g.accRefresh({ force: true });   // day 1 daily seen
  assert(E.accDaily(g.state, p1));
  await g.act(U('1'), 'roll', {});
  ACC.daily.bl1 = 14;                             // second daily, late, nobody opens the page
  clock = g.meta.nextCutoff;                      // the reset
  await g.catchUp();
  assert.strictEqual(g.state.day, 2);
  assert.strictEqual(p1.lifelines, 3, 'both dailies on day 1 earn the lifeline back at the turn');
  assert.strictEqual(E.accDaily(g.state, p1), false, 'the late daily is not counted again on day 2');
  ok('late second daily earns the lifeline back at the reset');

  // late weekly on Sunday night, read only at Monday's reset: still the old week's bonus
  const day2 = g.state.day;
  while (E.accWeek(g.meta.nextCutoff) === E.accWeek(clock)) { clock = g.meta.nextCutoff; await g.catchUp(); }
  const before = g.state.players.d2.accBonus || 0;
  ACC.weekly.bl2 = 3;                             // done Sunday night, not seen
  clock = g.meta.nextCutoff; await g.catchUp();   // Monday reset
  assert.strictEqual((g.state.players.d2.accBonus || 0), before + 1, 'Sunday weekly gives that week\'s bonus');
  ACC.weekly.bl2 = 4; clock += 3600e3; await g.accRefresh({ force: true });
  assert.strictEqual((g.state.players.d2.accBonus || 0), before + 2, 'Monday weekly gives the new week\'s bonus too');
  ok('late Sunday weekly counts for its own week');

  // roll after the reset but before the alarm: it's the new day's roll
  ACC.daily.bl2 = (ACC.daily.bl2 || 0) + 1; clock += 600e3; await g.accRefresh({ force: true });
  await g.act(U('2'), 'roll', {});
  const cut = g.meta.nextCutoff;
  clock = cut + 5000;                              // 5 s after the reset, alarm hasn't run
  const d0 = g.state.day;
  const r = await g.act(U('2'), 'roll', {});
  assert.strictEqual(g.state.day, d0 + 1, 'the action turns the day first');
  assert(g.state.players.d2.accBonus > 0 || (r && r.error), 'roll either spends the bonus or is refused');
  ok('an action after the reset turns the day first');

  // roll after the end time
  g.state.endsAt = clock + 1000; clock += 2000;
  ACC.daily.bl1 += 1;
  const r2 = await g.act(U('1'), 'roll', {});
  assert.strictEqual(g.state.status, 'finished');
  assert(r2 && r2.error, 'no roll after the end');
  ok('no roll after the end time');
}
// hidden with no reveal at the start: does not start, host told once, no busy alarm
{
  clock = Date.UTC(2026, 11, 5, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 5, 4) });
  E.hide(g.state, true, null);
  clock = Date.UTC(2026, 11, 5, 4, 0, 5);
  await g.catchUp(); await g.catchUp();
  assert.strictEqual(g.state.status, 'signup');
  assert.strictEqual((g.hostMsgs || []).length, 1);
  assert(g.ctxAlarm() - clock > 60000, 'alarm not set to fire every second');
  const r = await g.act({ id: 'h', isHost: true }, 'schedule', { startsAt: clock + 3600e3 });
  assert(r && r.error, 'schedule refuses a start while hidden with no reveal');
  ok('hidden game does not start without a reveal');
}
// AccSaber down for the start: dailies done right after aren't swallowed
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 11, 7, 20);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 8, 4) });
  await g.accRefresh({ force: true });
  accUp = false; clock = Date.UTC(2026, 11, 8, 4); await g.catchUp(); assert.strictEqual(g.state.status, 'running');
  ACC.daily.bl1 = 11; clock += 3 * 3600e3; accUp = true;
  await g.accRefresh({ force: true });
  assert(E.accDaily(g.state, g.state.players.d1), 'mission after an outage at the start still counts');
  ok('AccSaber down at the start does not swallow day 1 missions');
}
// carried-over players get the AccSaber join checks
{
  clock = Date.UTC(2026, 11, 10, 20); accUp = true;
  const g = await setup({});
  g.state.status = 'finished';
  BLDISC = { bl1: '1' };                          // player 2 never linked Discord on BeatLeader
  const r = await g.act({ id: 'h', isHost: true }, 'newGame', { signup: true });
  assert(!r || !r.error, r && r.error);
  assert(g.state.players.d1 && g.state.players.d1.checked === 'acc', 'player 1 passes');
  assert(!g.state.players.d2, 'player 2 is taken off');
  assert((g.hostMsgs || []).some((m) => /taken off/.test(m.title)));
  ok('carried-over players get the join checks');
}
// GenX map game: GENX on BeatLeader and Discord linked, no AccSaber check
{
  clock = Date.UTC(2026, 11, 12, 20);
  const g = await setup({});
  g.state.settings.accsaber = false;
  g.state.order.slice().forEach((pid) => E.removePlayer(g.state, pid));
  BLDISC = { bl3: '3', bl4: '4', bl5: '9' }; BLCLAN = { bl3: [85], bl4: [12], bl5: [85] };
  let r = await g.act(U('4'), 'join', { blId: 'bl4' });
  assert(r && /GENX/.test(r.error), 'not in GENX: refused');
  r = await g.act(U('5'), 'join', { blId: 'bl5' });
  assert(r && /different Discord/.test(r.error), 'linked to a different Discord: refused');
  r = await g.act(U('3'), 'join', { blId: 'bl3' });
  assert(!r.error, r.error);
  assert.strictEqual(g.state.players.d3.checked, 'bl');
  // a sign-up that skipped the checks gets them; switching to AccSaber mode re-checks for the AccSaber clan
  E.addPlayer(g.state, { id: 'd4', discordId: '4', name: 'P4', blId: 'bl4' });
  await g.accVet();
  assert(!g.state.players.d4, 'unchecked sign-up outside GENX is taken off');
  ok('GenX map game checks GENX on BeatLeader and the Discord link');
}
// GenX map game mid-game: leaving GENX on BeatLeader pauses rolls, adding it back unpauses
{
  clock = Date.UTC(2026, 11, 14, 20);
  const g = await setup({});
  g.state.settings.accsaber = false; g.state.settings.timeZone = 'UTC';
  BLDISC = { bl1: '1', bl2: '2' }; BLCLAN = { bl1: [85], bl2: [85] };
  E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock + 1000);
  await g.blClanSweep();
  assert(!g.state.players.d1.paused && !g.state.players.d2.paused, 'everyone in GENX: nobody paused');
  BLCLAN.bl2 = [12];
  blUp = false; await g.blClanSweep(); blUp = true;
  assert(!g.state.players.d2.paused, 'BeatLeader down: nobody paused');
  await g.blClanSweep();
  assert.strictEqual(g.state.players.d2.paused, 'bl', 'left GENX: paused');
  assert.strictEqual(E.canRoll(g.state, 'd2').code, 'paused');
  assert(/BeatLeader/.test(E.canRoll(g.state, 'd2').reason));
  let r = await g.act(U('2'), 'roll', {});
  assert(r && r.error, 'paused player cannot roll');
  r = await g.act(U('1'), 'roll', {});
  assert(!r.error, 'others still roll: ' + (r && r.error));
  BLCLAN.bl2 = [85, 12];
  r = await g.act(U('2'), 'verify', {});
  assert(!r.error && !r.paused && !g.state.players.d2.paused, 'added back: check again unpauses');
  assert(g.state.events.some((e) => e.t === 'unpaused' && e.on === 'bl'));
  // host lets them play: the check leaves them alone
  BLCLAN.bl2 = [12]; await g.blClanSweep(); await g.blClanSweep();
  assert.strictEqual(g.state.players.d2.paused, 'bl');
  await g.act({ id: 'h', isHost: true }, 'unpause', { pid: 'd2' });
  await g.blClanSweep(); await g.blClanSweep();
  assert(!g.state.players.d2.paused, 'host override sticks');
  ok('GenX map game pauses a player who leaves GENX and unpauses them when they are back');
}
// AccSaber games and clans without a BeatLeader clan never do the BeatLeader clan check
{
  clock = Date.UTC(2026, 11, 16, 20);
  const g = await setup({});
  E.startGame(g.state, clock);
  BLCLAN = { bl1: [12], bl2: [12] };
  await g.blClanSweep();
  assert(!g.state.players.d1.paused, 'AccSaber game: no BeatLeader clan pause');
  const b = await setup({});
  b.clan = () => ({ id: 'beaters' });
  b.state.settings.accsaber = false; E.startGame(b.state, clock);
  await b.blClanSweep(); await b.accVet();
  assert(!b.state.players.d1.paused && b.state.players.d1, 'Beaters: no clan checks');
  ok('AccSaber and Beaters games are untouched');
}
// The sign-up post's How to join names the clan the game checks: AccSaber's in AccSaber games, BeatLeader's in map games
{
  clock = Date.UTC(2026, 11, 16, 20);
  const howTo = (g) => (g.pitch(false).fields || []).find((f) => /How to join/.test(f.name));
  const g = await setup({});
  g.state.order.slice().forEach((pid) => E.removePlayer(g.state, pid));
  let f = howTo(g);
  assert(f && /GenX Clan on AccSaber/.test(f.value) && /ask the host/.test(f.value), 'AccSaber game: AccSaber clan and the ask-the-host option');
  g.state.settings.accsaber = false;
  f = howTo(g);
  assert(f && /GENX as one of your clans on BeatLeader/.test(f.value) && /ask the host/.test(f.value), 'map game: BeatLeader clan and the ask-the-host option');
  const b = await setup({});
  b.clan = () => ({ id: 'beaters', name: 'Beaters' });
  b.state.settings.accsaber = false; b.state.order.slice().forEach((pid) => E.removePlayer(b.state, pid));
  f = howTo(b);
  assert(f && !/clan/i.test(f.value.replace(/Beaters/g, '')), 'Beaters: no clan requirement');
  ok('sign-up post names the clan check for each kind of game');
}
// The host gives a missed weekly bonus roll; players can't, and it's once per AccSaber week
{
  clock = Date.UTC(2026, 11, 16, 20);
  const g = await setup({});
  E.startGame(g.state, clock);
  let r = await g.act(U('1'), 'giveWeekly', { pid: 'd1' });
  assert(r && r.error, 'only the host gives a bonus roll');
  r = await g.act({ id: 'h', isHost: true }, 'giveWeekly', { pid: 'd1' });
  assert(!r.error, r.error);
  assert.strictEqual(g.state.players.d1.accBonus, 1);
  r = await g.act({ id: 'h', isHost: true }, 'giveWeekly', { pid: 'd1' });
  assert(r && /already/.test(r.error), 'once a week');
  ok('host gives a missed weekly bonus roll once a week');
}
// No Discord on BeatLeader: ask the host instead, who lets them in; the clan check still runs
{
  clock = Date.UTC(2026, 11, 18, 20); accUp = true;
  const g = await setup({});
  g.state.order.slice().forEach((pid) => E.removePlayer(g.state, pid));
  BLDISC = { bl6: '9', bl8: '8' }; BLCLAN = {};
  let r = await g.act(U('7'), 'join', { blId: 'bl7' });
  assert(r && r.code === 'no-link' && /Link this Discord/.test(r.error), 'no Discord on BeatLeader: no-link code');
  r = await g.act(U('7'), 'join', { blId: 'bl6' });
  assert(r && r.error && r.code !== 'no-link' && /different Discord/.test(r.error), 'profile linked to someone else: no offer to ask');
  r = await g.act(U('7'), 'askJoin', { blId: 'bl6' });
  assert(r && /different Discord/.test(r.error), 'cannot ask with a profile linked to someone else');
  r = await g.act(U('7'), 'askJoin', { blId: 'bl7' });
  assert(!r.error && r.asked === true, r.error);
  assert.strictEqual(g.joinAsks().length, 1);
  assert(!g.state.players.d7, 'not on the board yet');
  assert((g.hostMsgs || []).some((m) => /asked to join/.test(m.title)), 'host hears about it');
  r = await g.act(U('7'), 'approveJoin', { id: '7' });
  assert(r && /Only the host/.test(r.error), 'only the host approves');
  const st = await g.getState({ id: 'h', isHost: true });
  assert.strictEqual(st.joinAsks.length, 1, 'host sees the request');
  r = await g.act({ id: 'h', isHost: true }, 'approveJoin', { id: '7' });
  assert(!r.error, r.error);
  const p7 = g.state.players.d7;
  assert(p7 && p7.manual && p7.checked === 'acc' && p7.blId === 'bl7', 'let in by the host');
  assert.strictEqual(g.joinAsks().length, 0, 'request cleared');
  // the next game carries them over without dropping them for the missing link
  g.state.status = 'finished';
  r = await g.act({ id: 'h', isHost: true }, 'newGame', { signup: true });
  assert(!r || !r.error, r && r.error);
  assert(g.state.players.d7 && g.state.players.d7.manual, 'host-approved player survives the carry-over check');
  // a decline clears the request; old requests don't follow into a new game
  r = await g.act(U('5'), 'askJoin', { blId: 'bl5' });
  assert(!r.error, r.error);
  r = await g.act({ id: 'h', isHost: true }, 'declineJoin', { id: '5' });
  assert.strictEqual(g.joinAsks().length, 0, 'declined');
  ok('players without Discord on BeatLeader can ask the host, who lets them in');
}
// asking still needs the clan: map game without GENX is refused
{
  clock = Date.UTC(2026, 11, 19, 20);
  const g = await setup({});
  g.state.settings.accsaber = false;
  BLDISC = {}; BLCLAN = { bl9: [12] };
  const r = await g.act(U('9'), 'askJoin', { blId: 'bl9' });
  assert(r && /GENX/.test(r.error), 'clan check runs on asks');
  const b = await setup({});
  b.clan = () => ({ id: 'beaters' });
  b.state.settings.accsaber = false;
  const r2 = await b.act(U('9'), 'askJoin', { blId: 'bl9' });
  assert(r2 && /no join checks/.test(r2.error), 'Beaters has nothing to ask for');
  ok('asking to join still needs the clan');
}
// ---------------------------------------------------------------------------
// Sign-in failure alerts for the host: the Host tools log and the push, for the Discord step and every join check
const HOST = { id: 'h1', isHost: true };
const alerts = (g) => (g.hostMsgs || []).filter((m) => /couldn't sign in/.test(m.title));
const fresh = async (opts = {}) => { const g = await setup(opts); g.state.settings.accsaber = false; g.state.order.slice().forEach((pid) => E.removePlayer(g.state, pid)); return g; };
{
  // a failed join is logged with the reason and the fix, and the host is pushed
  clock = Date.UTC(2026, 11, 20, 20);
  const g = await fresh();
  BLDISC = { bl3: '3', bl4: '4', bl6: '9' }; BLCLAN = { bl3: [85], bl4: [12], bl6: [85] }; BLMISSING = new Set(['ghost']);
  let r = await g.act({ id: '4', name: 'Four', isHost: false }, 'join', { blId: 'https://beatleader.com/u/bl4' });
  assert(r && r.code === 'bl-clan', 'the join is still refused');
  assert.strictEqual(g.meta.signinLog.length, 1);
  const e = g.meta.signinLog[0];
  assert.deepStrictEqual([e.at, e.id, e.name, e.game, e.code, e.bl], [clock, '4', 'Four', 'GenX', 'bl-clan', 'bl4']);
  assert(/GENX/.test(e.why) && /GENX/.test(e.fix), 'reason and fix name the clan');
  assert.strictEqual(alerts(g).length, 1, 'the host is pushed');
  assert(/Four/.test(alerts(g)[0].title) && /GENX/.test(alerts(g)[0].body), 'the push names the player and the reason');
  assert.strictEqual(alerts(g)[0].tag, 'signin-4-bl-clan');
  const code = async (user, act, args) => { await g.act(user, act, args); return g.meta.signinLog[0].code; };
  assert.strictEqual(await code({ id: '7', name: 'Seven' }, 'join', { blId: 'bl6' }), 'other-discord');
  assert.strictEqual(await code({ id: '8', name: 'Eight' }, 'join', { blId: 'bl8' }), 'no-link');
  assert(/Settings, Socials/.test(g.meta.signinLog[0].fix) && /Ask the host/.test(g.meta.signinLog[0].fix), 'no-link says how to fix it');
  assert.strictEqual(await code({ id: '8', name: 'Eight' }, 'askJoin', { blId: 'bl6' }), 'other-discord', 'asking with a profile linked to someone else is logged too');
  assert.strictEqual(await code({ id: '9', name: 'Nine' }, 'join', { blId: 'ghost' }), 'bl-notfound');
  assert.strictEqual(await code({ id: '9', name: 'Nine' }, 'join', { blId: '' }), 'bl-input');
  assert(!('bl' in g.meta.signinLog[0]), 'nothing typed, nothing recorded');
  const view = await g.signinLog(HOST);
  assert.strictEqual(view.log.length, g.meta.signinLog.length); assert.strictEqual(view.max, 100);
  assert((await g.signinLog({ id: '4', isHost: false })).error, 'only the host can read it');
  ok('a failed join is logged with the reason and the fix, and the host is pushed');
}
{
  // the AccSaber checks, the closed doors, and what is not a failure
  clock = Date.UTC(2026, 11, 21, 20);
  const g = await setup({});
  g.state.order.slice().forEach((pid) => E.removePlayer(g.state, pid));
  BLDISC = { bl5: '5' }; BLCLAN = {}; BLMISSING = new Set();
  const realFetch = globalThis.fetch;
  const accAnswer = (res) => { globalThis.fetch = async (url, init) => String(url).includes('/v1/users/') ? res : realFetch(url, init); };
  const last = async () => { await g.act({ id: '5', name: 'Five' }, 'join', { blId: 'bl5' }); return g.meta.signinLog[0].code; };
  accAnswer({ ok: false, status: 404, json: async () => ({}) }); assert.strictEqual(await last(), 'acc-no-profile');
  accAnswer({ ok: true, status: 200, json: async () => ({ clan: { slug: 'other' } }) }); assert.strictEqual(await last(), 'acc-clan');
  accAnswer({ ok: false, status: 503, json: async () => ({}) }); assert.strictEqual(await last(), 'acc-down');
  globalThis.fetch = realFetch;
  blUp = false; assert.strictEqual(await last(), 'bl-down'); blUp = true;
  g.state.signupsClosed = true; assert.strictEqual(await last(), 'signups-closed'); delete g.state.signupsClosed;
  E.addPlayer(g.state, { id: 'd6', discordId: '6', name: 'Six', blId: 'bl5' });
  assert.strictEqual(await last(), 'profile-taken'); E.removePlayer(g.state, 'd6');
  const sent = alerts(g).length;
  g.meta.access = { mode: 'testers', allowed: [], pending: [] };
  assert.strictEqual(await last(), 'no-access');
  assert.strictEqual(alerts(g).length, sent, 'invite-only is logged without a second push (the waiting-list push covers it)');
  g.meta.access = { mode: 'open', allowed: [], pending: [] };
  g.state.status = 'finished'; assert.strictEqual(await last(), 'game-over');
  // a join that works, and refusals that are not failures, log nothing
  const g2 = await setup({}); g2.state.order.slice().forEach((pid) => E.removePlayer(g2.state, pid));
  const r = await g2.act({ id: '5', name: 'Five' }, 'join', { blId: 'bl5' });
  assert(!r.error, r.error);
  const again = await g2.act({ id: '5', name: 'Five' }, 'askJoin', { blId: 'bl5' });
  assert(again.error && !(g2.meta.signinLog || []).length, 'a good join and a harmless refusal are not logged');
  ok('every join check has its own logged code, and good joins are not logged');
}
{
  // a retrying player is pushed once per window; a new reason, a new player or a later try are pushed again
  clock = Date.UTC(2026, 11, 22, 20);
  const g = await fresh();
  BLDISC = { bl4: '4', bl5: '5' }; BLCLAN = { bl4: [12], bl5: [12] }; BLMISSING = new Set();
  const A = { id: '4', name: 'Four' };
  for (let i = 0; i < 4; i++) { await g.act(A, 'join', { blId: 'bl4' }); clock += 30000; }
  assert.strictEqual(g.meta.signinLog.length, 4, 'each failure still gets its own log entry');
  assert.strictEqual(alerts(g).length, 1, 'four retries, one push');
  await g.act(A, 'join', { blId: 'bl9' });
  assert.strictEqual(alerts(g).length, 2, 'a different reason for the same player is pushed');
  await g.act({ id: '5', name: 'Five' }, 'join', { blId: 'bl5' });
  assert.strictEqual(alerts(g).length, 3, 'the same reason for another player is pushed');
  clock += 11 * 60000;
  await g.act(A, 'join', { blId: 'bl4' });
  assert.strictEqual(alerts(g).length, 4, 'the same thing again after the window is pushed again');
  assert.strictEqual(g.meta.signinLog.length, 7);
  assert(Object.keys(g.meta.signinSeen).length <= 4, 'old repeat markers are dropped');
  // a failure with nobody attached (Discord never said who) is counted on one entry instead
  const h = await fresh();
  for (let i = 0; i < 3; i++) { await h.signinFail({ code: 'discord-token', clan: 'genx', anyGame: true, err: 'invalid_grant' }); clock += 1000; }
  assert.strictEqual(h.meta.signinLog.length, 1); assert.strictEqual(h.meta.signinLog[0].n, 3); assert.strictEqual(alerts(h).length, 1);
  assert(/invalid_grant/.test(h.meta.signinLog[0].why));
  ok('repeats from the same player and reason are pushed once per window');
}
{
  // the log is capped, newest first, and the host can clear it
  clock = Date.UTC(2026, 11, 23, 20);
  const g = await fresh();
  BLDISC = { bl4: '4' }; BLCLAN = { bl4: [12] };
  for (let i = 0; i < 105; i++) await g.act({ id: String(1000 + i), name: 'P' + i }, 'join', { blId: 'bl4' });
  assert.strictEqual(g.meta.signinLog.length, 100, 'capped at 100');
  assert.strictEqual(g.meta.signinLog[0].id, '1104', 'newest first');
  assert.strictEqual(g.meta.signinLog[99].id, '1005', 'the oldest five are gone');
  let r = await g.act({ id: '4', name: 'Four' }, 'clearSignins', {});
  assert(r && r.error, 'players cannot clear it'); assert.strictEqual(g.meta.signinLog.length, 100);
  r = await g.act(HOST, 'clearSignins', {});
  assert(!r.error, r.error); assert.strictEqual((await g.signinLog(HOST)).log.length, 0, 'cleared');
  ok('the sign-in log is capped at 100, newest first, and the host can clear it');
}
{
  // a sign-up taken off at the check before the start is in the log too, without a second push
  clock = Date.UTC(2026, 11, 24, 20); accUp = true;
  const g = await setup({});
  g.state.status = 'finished'; BLDISC = { bl1: '1' }; BLMISSING = new Set();
  const r = await g.act(HOST, 'newGame', { signup: true });
  assert(!r || !r.error, r && r.error);
  const e = g.meta.signinLog.find((x) => x.id === '2');
  assert(e && e.code === 'no-link' && /^Taken off the sign-up list/.test(e.why) && /Ask the host/.test(e.fix), 'logged with the fix');
  assert(e.vet === true && e.blName && !('typed' in e), 'the check before the start logs the profile it found, nothing typed');
  assert.strictEqual(alerts(g).length, 0, 'the "taken off" push already covers it');
  assert((g.hostMsgs || []).some((m) => /taken off/.test(m.title)));
  ok('players taken off at the pre-start check are in the log');
}
{
  // the log keeps what they typed, which button, what the game found and where the request came from; the page and the push never get it
  clock = Date.UTC(2026, 11, 25, 20);
  const g = await fresh();
  BLDISC = { bl6: '9', bl4: '4' }; BLCLAN = { bl6: [85], bl4: [12, 40] }; BLMISSING = new Set();
  const NET = { ip: '203.0.113.42', isp: 'Comcast', loc: 'Columbus, Ohio, US', dev: 'Chrome on Windows' };
  const r = await g.act({ id: '7', name: 'Seven', handle: 'seven.vr' }, 'join', { blId: '  https://beatleader.com/u/bl6' }, NET);
  assert(r.code === 'other-discord' && !('seen' in r) && !JSON.stringify(r).includes('Nbl6'), 'the page gets only the error');
  let e = g.meta.signinLog[0];
  assert.deepStrictEqual([e.typed, e.via, e.handle, e.blName, e.blDiscord, e.blDiscordName, e.bl], ['https://beatleader.com/u/bl6', 'join', 'seven.vr', 'Nbl6', '9', 'dc9', 'bl6']);
  assert.deepStrictEqual([e.ip, e.isp, e.loc, e.dev], [NET.ip, NET.isp, NET.loc, NET.dev]);
  assert.strictEqual(e.what, 'BeatLeader is linked to a different Discord');
  assert(!JSON.stringify(g.hostMsgs).includes('203.0.113.42') && !JSON.stringify(g.hostMsgs).includes('Comcast'), 'the push carries no IP or network');
  await g.act({ id: '4', name: 'Four' }, 'join', { blId: 'bl4' }, NET);
  e = g.meta.signinLog[0]; assert.strictEqual(e.code, 'bl-clan'); assert.deepStrictEqual(e.blClans, ['X', 'X']);
  await g.act({ id: '8', name: 'Eight' }, 'askJoin', { blId: 'bl6', typed: 'my profile bl6' });
  e = g.meta.signinLog[0]; assert.deepStrictEqual([e.via, e.typed, e.bl], ['ask', 'my profile bl6', 'bl6'], 'the page sends what was typed beside the ID'); assert(!('ip' in e), 'no request, no connection details');
  // junk in what they typed or the connection is cleaned
  await g.act({ id: '9', name: 'Nine' }, 'join', { blId: 'ghost\n\u0000' + 'x'.repeat(300) }, { ip: '1.2.3.4<b>', dev: 'a\u0007b' });
  e = g.meta.signinLog[0]; assert(e.typed.length <= 120 && !/[\u0000-\u001f]/.test(e.typed) && !('ip' in e) && e.dev === 'a b', JSON.stringify(e));
  await g.act({ id: '9', name: 'Nine' }, 'join', { blId: 'ghost' }, { ip: '2001:db8::1' }); assert.strictEqual(g.meta.signinLog[0].ip, '2001:db8::1', 'IPv6 kept');
  // already in the game: who has it
  BLDISC = { bl5: '5' }; BLCLAN = { bl5: [85] };
  E.addPlayer(g.state, { id: 'd6', discordId: '6', name: 'Six', blId: 'bl5' });
  await g.act({ id: '5', name: 'Five' }, 'join', { blId: 'bl5' });
  e = g.meta.signinLog[0]; assert.deepStrictEqual([e.code, e.takenBy, e.blName], ['profile-taken', 'Six', 'Nbl5']);
  // an anonymous repeat keeps the latest connection
  const h = await fresh();
  await h.signinFail({ code: 'discord-token', clan: 'genx', err: 'invalid_grant', ip: '198.51.100.1' });
  await h.signinFail({ code: 'discord-token', clan: 'genx', err: 'invalid_grant', ip: '198.51.100.2' });
  e = h.meta.signinLog[0]; assert.deepStrictEqual([e.n, e.ip, e.err, e.what], [2, '198.51.100.2', 'invalid_grant', 'Discord would not finish the sign-in']);
  // a failure tied to no game goes in every game's log, so it keeps the browser but not the IP, network or place
  await h.signinFail({ code: 'discord-servers', clan: 'genx', anyGame: true, ip: '198.51.100.3', isp: 'Net', loc: 'Here', dev: 'Chrome on Windows' });
  e = h.meta.signinLog[0]; assert(e.code === 'discord-servers' && !('ip' in e) && !('isp' in e) && !('loc' in e) && e.dev === 'Chrome on Windows', JSON.stringify(e));
  // asking with a profile already in the game says who has it
  await g.act({ id: '11', name: 'Eleven' }, 'askJoin', { blId: 'bl6' });
  BLDISC.bl7 = ''; BLCLAN.bl7 = [85]; E.addPlayer(g.state, { id: 'd12', discordId: '12', name: 'Twelve', blId: 'bl7' });
  await g.act({ id: '11', name: 'Eleven' }, 'askJoin', { blId: 'bl7' });
  e = g.meta.signinLog[0]; assert.deepStrictEqual([e.code, e.via, e.takenBy], ['profile-taken', 'ask', 'Twelve']);
  ok('the log keeps what was typed, what was found and the connection, and never sends them to the page or the push');
}
{
  // the AccSaber clan they are in
  clock = Date.UTC(2026, 11, 26, 20);
  const g = await setup({}); g.state.order.slice().forEach((pid) => E.removePlayer(g.state, pid));
  BLDISC = { bl5: '5' }; BLCLAN = {};
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).includes('/v1/users/') ? { ok: true, status: 200, json: async () => ({ clan: { slug: 'other' } }) } : realFetch(url, init);
  try { await g.act({ id: '5', name: 'Five' }, 'join', { blId: 'bl5' }); } finally { globalThis.fetch = realFetch; }
  const e = g.meta.signinLog[0]; assert.deepStrictEqual([e.code, e.accClan, e.blName], ['acc-clan', 'other', 'Nbl5']);
  ok('a wrong AccSaber clan is logged with the clan they are in');
}
// ---- the Discord step, through the Worker itself ----
const W = (await import(R + '/worker/src/index.js')).default;
async function world(extra = {}) {
  const games = {};
  const env = { DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'sec-xyz-123', SESSION_SECRET: 'sess-secret', ALLOWED_ORIGINS: 'https://beatsabergames.com', GAME_PAGE: 'https://beatsabergames.com/', HOSTS: 'h1',
    CLANS: { genx: { name: 'GenX', order: 1, guild: 'g-genx', game: 'main', blClan: '85', blClanName: 'GENX' }, beaters: { name: 'Beaters', order: 2, guild: 'g-beat', game: 'beaters' } },
    GAME: { idFromName: (n) => n, get: (n) => games[n] }, DEV_LOGIN: '1', ...extra };
  for (const name of ['main', 'beaters']) {
    const store = new Map(); let alarm = null;
    const ctx = { storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v), getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; }, delete: async (k) => store.delete(k) }, blockConcurrencyWhile: (f) => f() };
    const g = new Game(ctx, env);
    await new Promise((r) => setTimeout(r, 20));
    g.meta = { access: { mode: 'open', allowed: [], pending: [] }, push: [{ uid: 'h1', endpoint: 'https://push.example/1' }] };
    g.notifyHosts = async (m, only) => { (g.notified = g.notified || []).push({ m, uids: g.meta.push.filter(only || (() => true)).map((x) => x.uid) }); };
    games[name] = g;
  }
  return { env, games };
}
const state = async (w, clan) => new URL((await W.fetch(new Request('https://api.test/auth/login?return=' + encodeURIComponent('https://beatsabergames.com/') + (clan ? '&clan=' + clan : '')), w.env)).headers.get('location')).searchParams.get('state');
const callback = (w, st, qs) => W.fetch(new Request('https://api.test/auth/callback?state=' + encodeURIComponent(st) + qs), w.env);
const CODE = 'THE-OAUTH-CODE', pushes = (w) => Object.values(w.games).reduce((n, g) => n + (g.notified || []).filter((x) => x.uids.length).length, 0);
const logs = (w) => JSON.stringify(Object.values(w.games).map((g) => [g.meta.signinLog, g.notified]));
{
  // Discord refuses the code: logged in every game (no game picked), the host pushed once, no code or secret in the log
  let w = await world();
  DISC = { token: { error: 'invalid_grant' } };
  let res = await callback(w, await state(w), '&code=' + CODE);
  assert.strictEqual(res.status, 400);
  assert.strictEqual(w.games.main.meta.signinLog[0].code, 'discord-token'); assert.strictEqual(w.games.beaters.meta.signinLog[0].code, 'discord-token');
  assert.strictEqual(w.games.main.meta.signinLog[0].game, '', 'not tied to a game');
  assert(/invalid_grant/.test(w.games.main.meta.signinLog[0].why));
  assert.strictEqual(pushes(w), 1, 'a host on both games hears once');
  for (const bad of [CODE, 'sec-xyz-123', 'tok-abc']) assert(!logs(w).includes(bad), 'no ' + bad + ' anywhere');
  // the same game picked on the page: only that game's log
  w = await world(); DISC = { token: { error: 'invalid_grant' } };
  await callback(w, await state(w, 'beaters'), '&code=' + CODE);
  assert(!w.games.main.meta.signinLog, 'the other game is left alone'); assert.strictEqual(w.games.beaters.meta.signinLog[0].game, 'Beaters');
  w = await world(); await callback(w, await state(w, 'nonsense'), '&code=' + CODE);
  assert.strictEqual(w.games.main.meta.signinLog.length, 1, 'an unknown game name falls back to every game');
  // two refusals in a row are one counted entry and one push
  w = await world(); DISC = { token: { error: 'invalid_grant' } };
  for (let i = 0; i < 2; i++) await callback(w, await state(w, 'genx'), '&code=' + CODE);
  assert.strictEqual(w.games.main.meta.signinLog.length, 1); assert.strictEqual(w.games.main.meta.signinLog[0].n, 2); assert.strictEqual(pushes(w), 1);
  ok('a refused Discord code is logged and pushed, never with the code in it');
}
{
  // not in a clan server, and a server list Discord would not give
  let w = await world();
  DISC = { token: { access_token: 'tok-abc' }, me: { id: '55', username: 'fifty', global_name: 'Fifty' }, guilds: [{ id: 'elsewhere' }] };
  let res = await W.fetch(new Request('https://api.test/auth/callback?state=' + encodeURIComponent(await state(w, 'genx')) + '&code=' + CODE, { headers: { 'cf-connecting-ip': '192.0.2.88', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) OculusBrowser/35.0 Chrome/126.0' } }), w.env);
  assert.strictEqual(res.status, 302); assert(/#noclan$/.test(res.headers.get('location')), 'still sent to the no-game page');
  let e = w.games.main.meta.signinLog[0];
  assert.deepStrictEqual([e.code, e.id, e.name], ['no-clan-server', '55', 'Fifty']); assert(/Join the clan's Discord server/.test(e.fix));
  assert.deepStrictEqual([e.handle, e.ip, e.dev], ['fifty', '192.0.2.88', 'Quest Browser'], 'the Discord step logs the username and connection');
  assert(!JSON.stringify(w.games.main.notified).includes('192.0.2.88'), 'not in the push');
  assert.strictEqual(pushes(w), 1); assert(/Fifty/.test(w.games.main.notified[0].m.title));
  assert(!logs(w).includes('tok-abc'));
  w = await world(); DISC.guilds = { message: 'You are being rate limited.' };
  res = await callback(w, await state(w, 'genx'), '&code=' + CODE);
  assert(/#noservers$/.test(res.headers.get('location')), 'a server list Discord would not give gets its own page, not the no-game one'); assert.strictEqual(w.games.main.meta.signinLog[0].code, 'discord-servers');
  assert(/Discord didn't share your servers/.test(w.games.main.meta.signinLog[0].why), 'the host log names the page the player saw');
  // Discord gave no account details
  w = await world(); DISC = { token: { access_token: 'tok-abc' }, me: { message: '401: Unauthorized' } };
  res = await callback(w, await state(w, 'genx'), '&code=' + CODE);
  assert.strictEqual(res.status, 400); assert.strictEqual(w.games.main.meta.signinLog[0].code, 'discord-profile');
  ok('no clan server and Discord lookups that fail are logged');
}
{
  // a good sign-in and a cancel log nothing; a real Discord error and a crash do
  let w = await world();
  DISC = { token: { access_token: 'tok-abc' }, me: { id: '56', username: 'x' }, guilds: [{ id: 'g-genx', icon: null }] };
  let res = await callback(w, await state(w), '&code=' + CODE);
  assert(/#token=/.test(res.headers.get('location'))); assert(!w.games.main.meta.signinLog && !pushes(w), 'a good sign-in is not logged');
  res = await callback(w, await state(w), '&error=access_denied');
  assert.strictEqual(res.status, 302); assert(!w.games.main.meta.signinLog, 'cancelling is not a failure');
  res = await callback(w, await state(w, 'genx'), '&error=server_error&error_description=bad%20thing');
  assert(/server_error/.test(w.games.main.meta.signinLog[0].why) && w.games.main.meta.signinLog[0].code === 'discord-error');
  assert(!logs(w).includes('bad thing'), 'Discord\'s free text is not stored');
  res = await callback(w, 'not-a-real-state', '&code=' + CODE);
  assert.strictEqual(res.status, 400); assert.strictEqual(w.games.main.meta.signinLog.length, 1, 'a state we cannot verify is not logged');
  w = await world(); DISC = { token: { access_token: 'tok-abc' }, me: { id: '57', username: 'y' }, guilds: 'throw', leak: CODE + ' and sec-xyz-123' };
  res = await W.fetch(new Request('https://api.test/auth/callback?state=' + encodeURIComponent(await state(w, 'genx')) + '&code=' + CODE), w.env);
  assert.strictEqual(res.status, 500, 'the player still sees the error page');
  const e = w.games.main.meta.signinLog[0];
  assert(e.code === 'server-error' && e.id === '57' && /\(hidden\)/.test(e.why), 'logged with who it was, and the code scrubbed');
  for (const bad of [CODE, 'sec-xyz-123', 'tok-abc']) assert(!logs(w).includes(bad), 'no ' + bad + ' anywhere');
  ok('good sign-ins and cancels log nothing; Discord errors and crashes do');
}
{
  // the Host tools list: host only
  const w = await world();
  await w.games.main.logSignin({ id: '4', name: 'Four', code: 'no-link' });
  const tok = async (id) => (await (await W.fetch(new Request('https://api.test/dev/login?id=' + id + '&clans=genx'), w.env)).json()).token;
  const get = async (id) => W.fetch(new Request('https://api.test/api/host/signins?clan=genx', { headers: { authorization: 'Bearer ' + await tok(id) } }), w.env);
  let res = await get('h1'); assert.strictEqual(res.status, 200);
  assert.strictEqual((await res.json()).log[0].code, 'no-link');
  assert.strictEqual((await get('4')).status, 403);
  ok('only the host can read the sign-in log');
}
{
  // Switcher colors: a #rrggbb color from wrangler.toml reaches the page with the clan list, anything else is dropped
  const w = await world({ CLANS: { genx: { name: 'GenX', order: 1, guild: 'g-genx', game: 'main', color: '#f2a33a' }, beaters: { name: 'Beaters', order: 2, guild: 'g-beat', game: 'beaters', color: 'red' } } });
  const tok = (await (await W.fetch(new Request('https://api.test/dev/login?id=7&clans=genx,beaters'), w.env)).json()).token;
  const cfg = await (await W.fetch(new Request('https://api.test/api/config?clan=genx', { headers: { authorization: 'Bearer ' + tok } }), w.env)).json();
  assert.deepStrictEqual(cfg.clans.map((c) => [c.id, c.color]), [['genx', '#f2a33a'], ['beaters', '']]);
  ok('switcher colors: a #rrggbb color reaches the page, anything else is dropped');
}
{
  // /api/seen over HTTP: signed in only, the page's origin allowed, kept per clan game
  const w = await world();
  const tok = (await (await W.fetch(new Request('https://api.test/dev/login?id=7&clans=genx'), w.env)).json()).token;
  const post = (t, body) => W.fetch(new Request('https://api.test/api/seen?clan=genx', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json', origin: 'https://beatsabergames.com' }, t ? { authorization: 'Bearer ' + t } : {}), body: JSON.stringify(body) }), w.env);
  assert.strictEqual((await post('', { flags: { 'cg.seenHow': '1' } })).status, 401, 'signed out: refused');
  const res = await post(tok, { flags: { 'cg.seenHow': '1', 'cg.token': 'x' } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('access-control-allow-origin'), 'https://beatsabergames.com');
  assert.deepStrictEqual(await w.games.main.seenFlags({ id: '7' }), { 'cg.seenHow': '1' });
  assert.deepStrictEqual(await w.games.beaters.seenFlags({ id: '7' }), {}, 'the other clan game keeps its own');
  const pre = await W.fetch(new Request('https://api.test/api/seen', { method: 'OPTIONS', headers: { origin: 'https://beatsabergames.com' } }), w.env);
  assert(/content-type/.test(pre.headers.get('access-control-allow-headers')), 'the keepalive send passes its preflight');
  ok('/api/seen: signed in only, CORS, per clan game');
}
// ---------------------------------------------------------------------------
// Discord posts and roll reminders in every theme and mode (the playbook's wording checks): no other family's
// character, no maps in AccSaber games, the goal reads after "the", the theme's own picture, and reminders name the game.
{
  const DAY = 86400000;
  const GENX = { id: 'genx', name: 'GenX', accClan: 'genx-clan', accClanName: 'GenX Clan', blClan: '85', blClanName: 'GENX', webhook: 'W' };
  const BEATERS = { id: 'beaters', name: 'Beaters', webhook: 'W' };
  const runs = [];
  for (const [tid, t] of Object.entries(C.themes)) {
    if (t.family === 'taco') runs.push([tid, BEATERS, false]);   // Beaters games have no AccSaber mode
    else runs.push([tid, GENX, false], [tid, GENX, true]);
  }
  const problems = [];
  for (const [tid, clan, acc] of runs) {
    const t = C.themes[tid], where = tid + (acc ? ' (AccSaber)' : ' (maps)');
    const store = new Map();
    const ctx = { storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v), getAlarm: async () => null, setAlarm: async () => {}, delete: async (k) => store.delete(k) }, blockConcurrencyWhile: (f) => f() };
    const g = new Game(ctx, { GAME_PAGE: 'https://beatsabergames.com/', ACC_API: 'https://api.accsaber.com' });
    await new Promise((r) => setTimeout(r, 5));
    const posts = [], pushes = [];
    g.clan = () => clan; g.useClan = () => {}; g.notifyHosts = async () => {};
    g.announcing = () => true;
    g.discordPost = async (content, link, card, kind) => { posts.push({ kind, content, card: card || null }); return { ok: true, status: 200 }; };
    g.pushTo = async (subs, msg) => { pushes.push(msg); return { sent: subs.length, failed: 0 }; };
    clock = Date.UTC(2026, 11, 7, 12);
    const board = C.boardFor(t.mapSet, tid);
    g.state = E.createGame({ board, cards: C.cardsFor(tid), themeId: tid, title: C.gameTitle(tid, board), status: 'signup', startsAt: clock + 2 * DAY, endsAt: clock + 20 * DAY,
      settings: acc ? { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0, exactFinish: true } : { exactFinish: true } });
    g.meta = { access: { mode: 'open', allowed: [], pending: [] }, push: [{ uid: '2', endpoint: 'https://push.example/2', tz: 'UTC' }] };
    const s = g.state, daily = (pid) => { if (acc) s.players[pid].acc = { d: s.day, base: 0, cur: 1 }; };
    ['1', '2', '3'].forEach((id) => { E.addPlayer(s, { id: 'd' + id, discordId: id, name: 'P' + id, blId: 'bl' + id }); E.chooseRoute(s, 'd' + id, id === '2' ? 'riskier' : 'longer'); });
    await g.discordFeed();   // the first run only notes where the log is
    for (const p of [g.signupsPost(), g.dayPost(), g.hourPost()]) posts.push({ kind: 'countdown', content: p.text, card: p.card });
    clock = s.startsAt; E.startGame(s, clock); g.meta.nextCutoff = E.nextCutoff(s.settings, clock);
    await g.announceStart();
    // Two players one step from the goal (the race post), one gets out (escape), the other waits at the gate.
    const last = E.exitIndex(s, s.players.d1);
    E.setPosition(s, 'd1', last - 1); E.setPosition(s, 'd3', last - 1);
    await g.discordFeed();
    daily('d1'); daily('d3');
    E.roll(s, 'd1', { forced: 1 }); E.roll(s, 'd3', { forced: 1 });
    // A setback: back to the start from the riskier route.
    const r2 = s.board.routes.riskier, back = r2.findIndex((id) => s.board.spaces[id].type === 'start');
    if (back >= 0) E.setPosition(s, 'd2', back, { apply: true });
    await g.discordFeed();
    // The roll reminder for the player still to roll.
    clock = E.reminderTime(g.meta.nextCutoff, E.remindHour(s), 'UTC') + 1000;
    await g.remind(clock);
    E.advanceDay(s); await g.discordFeed();   // the day's recap
    const lc = g.lastCallPost(); posts.push({ kind: 'lastcall', content: lc.text, card: lc.card });
    E.endGame(s, clock); await g.announceEnd();
    const kinds = new Set(posts.map((p) => p.kind));
    for (const k of ['countdown', 'start', 'race', 'escape', 'moments', 'recap', 'lastcall', 'end']) if (!kinds.has(k)) problems.push(where + ': no ' + k + ' post was made, so its wording went unchecked');
    const text = JSON.stringify(posts);
    if (t.family === 'taco' && /\b(Chester|Hazel)\b|💀/.test(text)) problems.push(where + ': a post shows Chester wording or the cemetery skull: ' + text.match(/.{0,60}(\b(Chester|Hazel)\b|💀).{0,40}/)[0]);
    if (t.family !== 'taco' && /\bTaco\b|🌮/.test(text)) problems.push(where + ': a post shows Taco wording: ' + text.match(/.{0,60}(\bTaco\b|🌮).{0,40}/)[0]);
    if (acc && /\bmaps?\b|!bsr|BeatSaver/i.test(text)) problems.push(where + ': an AccSaber post mentions maps: ' + text.match(/.{0,60}(\bmaps?\b|!bsr|BeatSaver).{0,40}/i)[0]);
    if (!acc && !/\bmaps?\b/i.test(text)) problems.push(where + ': a map game\'s posts never mention maps (the AccSaber check proves nothing)');
    if (!text.includes('made it to the ' + t.goal + '!')) problems.push(where + ': the escape post does not say "made it to the ' + t.goal + '!"');
    // The theme's own tagline and goal may hold a "the X's" of their own ("the Dragon's Palace"), so only the words around them count.
    const odd = text.split(t.tagline).join('').split(t.goal).join('goal').match(/\bthe (the|a|an) \w+|\bthe [A-Z]\w*'s \w+/);
    if (odd) problems.push(where + ': a post reads "' + odd[0] + '" (goal always follows "the")');
    const pic = t.thumb || (t.artHero && t.artHero.src) || 'img/icon.png';
    for (const p of posts) for (const c of [].concat(p.card || [])) if (c.thumbnail && !c.thumbnail.url.endsWith(pic)) problems.push(where + ': a ' + p.kind + ' card shows ' + c.thumbnail.url + ' instead of the theme picture ' + pic);
    if (!pushes.length) problems.push(where + ': no roll reminder went out');
    for (const m of pushes) if (!m.title.includes(s.title)) problems.push(where + ': reminder "' + m.title + '" does not name the game');
    if (acc) for (const m of pushes) if (/\bmaps?\b|!bsr/i.test(m.title + ' ' + m.body)) problems.push(where + ': an AccSaber reminder mentions maps');
  }
  assert.deepStrictEqual(problems, [], 'Post wording (see the playbook):\n  ' + problems.join('\n  '));
  ok('Discord posts and reminders in every theme and mode use their own words and pictures');
}
// Post details found reading every post as a player (Nov 28 2026): plurals, the rules in the pitch (weekly bonus,
// exact roll, one finish a day), the leader line, Expert+ in the end post and the big picture only on its own board.
{
  const DAY = 86400000;
  const GENX = { id: 'genx', name: 'GenX', accClan: 'genx-clan', accClanName: 'GenX Clan', blClan: '85', blClanName: 'GENX', webhook: 'W' };
  const BEATERS = { id: 'beaters', name: 'Beaters', webhook: 'W' };
  const make = async (tid, clan, acc, designer, settings = {}) => {
    const store = new Map();
    const ctx = { storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v), getAlarm: async () => null, setAlarm: async () => {}, delete: async (k) => store.delete(k) }, blockConcurrencyWhile: (f) => f() };
    const g = new Game(ctx, { GAME_PAGE: 'https://beatsabergames.com/', ACC_API: 'https://api.accsaber.com' });
    await new Promise((r) => setTimeout(r, 5));
    g.clan = () => clan; g.useClan = () => {}; g.notifyHosts = async () => {}; g.announcing = () => true;
    g.posts = []; g.discordPost = async (content, link, card, kind) => { g.posts.push({ kind, content, card: card || null }); return { ok: true, status: 200 }; };
    g.songInfo = async (k) => ({ n: 'Song ' + k, a: 'Artist', m: 'Mapper', h: '' });
    clock = Date.UTC(2026, 11, 7, 12);
    const board = C.boardFor(C.themes[tid].mapSet, tid);
    if (designer) { board.custom = true; board.title = designer; }
    g.state = E.createGame({ board, cards: C.cardsFor(tid), themeId: tid, title: C.gameTitle(tid, board), status: 'signup', startsAt: clock + 2 * DAY, endsAt: clock + 20 * DAY,
      settings: Object.assign(acc ? { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 } : {}, settings) });
    g.meta = { access: { mode: 'open', allowed: [], pending: [] }, push: [] };
    ['1', '2', '3'].forEach((id) => { E.addPlayer(g.state, { id: 'd' + id, discordId: id, name: 'P' + id, blId: 'bl' + id }); E.chooseRoute(g.state, 'd' + id, 'longer'); });
    return g;
  };
  const all = (g) => JSON.stringify(g.posts);
  // A theme's own spaces follow a theme switch in sign-ups, both ways, and never touch a running game or a designer board
  {
    const sp = (g) => { const b = g.state.board.spaces; return [b.L12.n, b.L23.type, b.L23.to || '', b.R8.to].join(); }, plain = '2,skip,,safe', own = '6,warp,L33,R12';
    const h = await make('taco-christmas', BEATERS, false, null), seq = h.state.seq;
    assert.strictEqual(sp(h), plain);
    h.state.themeId = 'taco-newyear'; assert.strictEqual(h.syncMaps(), true); assert.strictEqual(sp(h), own, 'switching to the theme in sign-ups brings its spaces'); assert(h.state.seq > seq, 'open pages hear about it');
    assert.strictEqual(h.syncMaps(), false, 'nothing left to change');
    h.state.themeId = 'taco-christmas'; h.syncMaps(); assert.strictEqual(sp(h), plain, 'switching away puts the plain spaces back');
    h.state.status = 'running'; h.state.themeId = 'taco-newyear'; h.syncMaps(); assert.strictEqual(sp(h), plain, 'a running game keeps its spaces');
    const d = await make('taco-christmas', BEATERS, false, 'My board'); d.state.themeId = 'taco-newyear'; d.syncMaps(); assert.strictEqual(sp(d), plain, 'a designer board keeps its spaces');
    // Snowy AccSaber games play on LumberJack's own board; its map games, other themes and designer boards don't
    const GX = GENX, bn = (g) => [g.state.board.own || '', g.state.title].join('|'), her = "snowy|Chester's Snowy AccScape", built = "|Chester's Snowy Escape";
    const a = await make('snowy', GX, true, null); a.clan = () => GX;
    assert.strictEqual(bn(a), built, 'a game cleared before this, on the built-in board');
    assert.strictEqual(a.syncMaps(), true); assert.strictEqual(bn(a), her, 'gets her board in sign-ups'); assert.strictEqual(a.state.players.d1.route, 'longer', 'routes stay picked');
    assert.deepStrictEqual(E.checkBoard(a.state.board), [], 'a sound board'); assert.strictEqual(a.syncMaps(), false, 'nothing left to change'); assert.strictEqual(a.shotFits(), true, 'the Discord picture of her board fits');
    a.state.settings.accsaber = false; a.syncMaps(); assert.strictEqual(bn(a), built, 'a map game goes back to the built-in board'); assert(a.state.board.spaces.L1.bsr.length, 'with its maps');
    a.state.settings.accsaber = true; a.syncMaps(); a.state.themeId = 'christmas'; a.syncMaps(); assert.strictEqual(a.state.board.own, undefined, 'another theme does too');
    a.state.themeId = 'snowy'; a.state.status = 'running'; a.syncMaps(); assert.strictEqual(a.state.board.own, undefined, 'never a running game');
    const dz = await make('snowy', GX, true, 'My board'); dz.syncMaps(); assert.strictEqual(dz.state.title, 'My board', 'a designer board stays');
    // Clear the old game and Start the next game keep her board
    const HOST = { id: '9', name: 'Host', isHost: true, clan: GX };
    for (const [act, args] of [['clearGame', { hide: true }], ['newGame', { hide: true }]]) {
      const n = await make('snowy', GX, true, null); n.clan = () => GX; delete n.posts; n.accVet = async () => {}; n.state.status = 'finished';
      const r = await n.act(HOST, act, args); assert(!r.error, act + ': ' + r.error); assert.strictEqual(bn(n), her, act + ' keeps her board'); assert(E.isHidden(n.state));
      assert.strictEqual(n.state.order.length, act === 'clearGame' ? 0 : 3);
    }
    // A server restart leaves her board alone, so nothing moves and the host can still undo
    {
      const saved = JSON.parse(JSON.stringify(a.state)); saved.status = 'signup'; saved.settings.accsaber = true; saved.themeId = 'snowy'; C.fitBoard(saved, '');
      assert.strictEqual(saved.board.own, 'snowy'); const store = new Map([['state', saved]]);
      const w = new Game({ storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v), getAlarm: async () => null, setAlarm: async () => {}, delete: async (k) => store.delete(k) }, blockConcurrencyWhile: (f) => f() }, { GAME_PAGE: 'https://beatsabergames.com/', ACC_API: 'https://api.accsaber.com' });
      await new Promise((r) => setTimeout(r, 5)); w.clan = () => GX; const was = w.state.seq;
      assert.strictEqual(w.syncMaps(), false, 'a restart changes nothing'); assert.strictEqual(w.state.seq, was); assert.deepStrictEqual(w.state.board.bonusMaps, [], 'no maps slip onto her board');
    }
    console.log('ok  a theme with its own AccSaber board');
    // A sign-up saved on plain spaces whose start comes due with nobody on the page still starts on the theme's spaces
    const q = await make('taco-newyear', BEATERS, false, null); C.themeSpaces(q.state.board, 'taco-christmas'); assert.strictEqual(sp(q), plain);
    q.sweepVisits = async () => {}; let seenAt = null; q.catchUp = async () => { seenAt = sp(q); throw new Error('stop'); };
    await q.alarmRun().catch((e) => assert.strictEqual(e.message, 'stop')); assert.strictEqual(seenAt, own, 'the alarm brings the spaces before it starts the game');
    console.log('ok  theme spaces follow sign-ups only');
  }
  // "1 maps"
  let g = await make('taco-christmas', BEATERS, false, null);
  g.mapCount = () => 1;
  const one = JSON.stringify([g.signupsPost(), g.pitch(false)]);
  assert(!/\b1 maps\b/.test(one) && /\b1 on the board, you play about one a day\b/.test(one), 'one map reads "1 on the board": ' + one.match(/.{0,30}\b1 (maps?|on the board)\b.{0,30}/));
  // the sign-up line says what each player plays, not the board's map count, so it doesn't read like every map is required
  g.mapCount = () => 50;
  const sp = g.signupsPost().text;
  assert(!/\b50\b/.test(sp) && /One roll and one map a day for /.test(sp), 'sign-up line is per player: ' + sp);
  // the pitch states the exact roll and one finish a day only when they're on, in the family's own words
  g = await make('taco-christmas', BEATERS, false, null, { exactFinish: true });
  let d = g.pitch(false).description;
  assert(/exact roll/.test(d) && /only one player can finish a day/.test(d) && !/escape/i.test(d), 'Taco pitch: exact roll, one finish a day, no escape words: ' + d);
  g = await make('cemetery', GENX, false, null, { exactFinish: false, oneFinishPerDay: false });
  d = g.pitch(false).description;
  assert(!/exact roll|a day until/.test(d), 'pitch leaves out rules that are off: ' + d);
  // AccSaber: the weekly bonus is the first weekly each AccSaber week, saved, in the pitch and the start post
  g = await make('snowy', GENX, true, "Chester's Snowy AccScape");
  d = g.pitch(false).description;
  assert(/first weekly mission each AccSaber week saves a bonus roll/.test(d) && !/a weekly mission adds/.test(d), 'AccSaber pitch weekly rule: ' + d);
  clock = g.state.startsAt; E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock);
  await g.announceStart();
  const st = g.posts.find((p) => p.kind === 'start');
  assert(st && /first weekly mission each AccSaber week/.test(st.card.description), 'AccSaber start post names the weekly bonus: ' + (st && st.card.description));
  // the leader line: the distance belongs to the new leader and the gap counts spaces
  g = await make('snowy', GENX, false, null);
  clock = g.state.startsAt; E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock);
  await g.discordFeed();
  E.setPosition(g.state, 'd1', 5); await g.discordFeed();
  E.setPosition(g.state, 'd3', 12); await g.discordFeed();
  const lead = (all(g).match(/👑[^"]*/) || [''])[0];
  assert(/passes \*\*P1\*\* for the lead on day 1, 2\d spaces from the cabin! P1 is 7 spaces behind\./.test(lead), 'leader line: ' + lead);
  // across routes the lead changes hands without "passes" or "behind", and the recap gives no gap: the routes differ in length
  {
    const h = await make('snowy', GENX, false, null);
    h.state.players.d3.route = 'riskier';
    clock = h.state.startsAt; E.startGame(h.state, clock); h.meta.nextCutoff = E.nextCutoff(h.state.settings, clock);
    await h.discordFeed();
    E.setPosition(h.state, 'd1', 20); await h.discordFeed();
    const lx = (all(h).match(/👑[^"]*/) || [''])[0];
    assert(/takes the lead from \*\*P3\*\* on day 1, 21 spaces from the cabin!$/.test(lx), 'cross-route leader line: ' + lx);
    const mv = (pid, to) => h.state.events.push({ id: ++h.state.seq, pid, day: 1, at: clock, t: 'move', to });
    h.state.events.push({ id: ++h.state.seq, pid: 'd1', day: 1, at: clock, t: 'roll', n: 1 });
    mv('d1', 20); mv('d3', 12);
    const front = async () => JSON.stringify(await h.recapCard(1)).match(/leads, [^"]*/)[0];
    let fr = await front();
    assert(/P1 is next, 21 spaces from the cabin\./.test(fr) && !/ back\./.test(fr), 'cross-route recap: ' + fr);
    mv('d1', 35); mv('d2', 30);
    fr = await front();
    assert(/^leads, 6 spaces from the cabin\. P2 is 5 back\./.test(fr), 'same-route recap keeps the gap: ' + fr);
  }
  // the end post's best score says Expert+, like the other posts
  g.state.events.push({ id: ++g.state.seq, pid: 'd1', day: g.state.day, at: clock, t: 'cleared', bsr: ['abc'], proof: { acc: 0.97, diff: 'ExpertPlus' } });
  E.endGame(g.state, clock); await g.announceEnd();
  assert(/Expert\+/.test(all(g)) && !/ExpertPlus/.test(all(g)), 'end post says Expert+: ' + (all(g).match(/Highest accuracy[^}]*/) || [''])[0]);
  // the big picture (shot) only on the board it shows: Taco's on the built-in board, Snowy's on LumberJack's designer board
  const shotOn = async (tid, clan, acc, designer) => !!(await make(tid, clan, acc, designer)).pitch(false).image;
  assert.strictEqual(await shotOn('taco-christmas', BEATERS, false, null), true, 'Taco\'s Christmas on its board shows the shot');
  assert.strictEqual(await shotOn('taco-christmas', BEATERS, false, 'Some other board'), false, 'Taco\'s shot not on a designer board');
  assert.strictEqual(await shotOn('snowy', GENX, true, "Chester's Snowy AccScape"), true, 'Snowy AccScape shows LumberJack\'s board');
  assert.strictEqual(await shotOn('snowy', GENX, false, null), false, 'a Snowy map game on the built-in board does not show LumberJack\'s board');
  ok('post details: plurals, pitch rules, weekly bonus, leader line, Expert+, the shot on its own board');
}
// Host changes that log no event still reach open pages (they reload the game only when its seq moves), and a new game
// counts up from the old one. Found in the full review (Nov 28 2026): a rules or theme change, a removed player or a
// cleared route stayed invisible to everyone with the page open until something else happened.
{
  clock = Date.UTC(2026, 11, 10, 12);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 12, 4) });
  const H = { id: 'h', name: 'Host', isHost: true };
  const fresh = async (action, args) => {
    const seq = g.state.seq;
    const r = await g.act(H, action, args);
    assert(!r.error, action + ': ' + r.error);
    const view = await g.getState(U('2'), seq);
    assert(view.state, action + ' reaches a page that has the game at seq ' + seq);
  };
  await fresh('settings', { patch: { exactFinish: true } });
  await fresh('theme', { theme: 'cemetery' });
  await fresh('clearRoute', { pid: 'd1' });
  await fresh('removePlayer', { pid: 'd1' });
  const old = g.state.seq;
  g.state.status = 'finished';
  await g.act(H, 'newGame', { signup: true });
  assert(g.state.seq > old, 'a new game counts up from the old one');
  const u = await g.act(H, 'undo', {});
  assert(!u.error, 'undo still works after the seq moves: ' + u.error);
  ok('host changes with no event still reach open pages');
}
// Posts and pushes found reading every post in the full review: the escape post's route reads in lower case,
// and the host's test notification in an AccSaber game doesn't promise runs to approve.
{
  const store = new Map();
  const ctx = { storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v), getAlarm: async () => null, setAlarm: async () => {}, delete: async (k) => store.delete(k) }, blockConcurrencyWhile: (f) => f() };
  const g = new Game(ctx, { GAME_PAGE: 'https://beatsabergames.com/', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'y' });
  await new Promise((r) => setTimeout(r, 5));
  const posts = [], pushes = [];
  g.clan = () => ({ id: 'genx', name: 'GenX', webhook: 'W' }); g.useClan = () => {}; g.announcing = () => true;
  g.discordPost = async (content) => { posts.push(content); return { ok: true, status: 200 }; };
  g.pushTo = async (subs, msg) => { pushes.push(msg.body); return { sent: 1, failed: 0 }; };
  clock = Date.UTC(2026, 11, 14, 12);
  g.state = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings: { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 } });
  g.meta = { access: { mode: 'open', allowed: [], pending: [] }, push: [{ uid: 'h', endpoint: 'e' }] };
  E.addPlayer(g.state, { id: 'd1', name: 'P1', blId: 'bl1' }); E.chooseRoute(g.state, 'd1', 'longer');
  await g.discordFeed();
  const p = g.state.players.d1; E.setPosition(g.state, 'd1', E.exitIndex(g.state, p) - 1); p.acc = { d: g.state.day, base: 0, cur: 1 };
  E.roll(g.state, 'd1', { forced: 1 });
  await g.discordFeed();
  assert(posts.some((x) => /by the longer route\./.test(x)), 'escape post route in lower case: ' + posts.join(' / '));
  await g.pushOp({ id: 'h', name: 'H', isHost: true }, 'test', {});
  assert(pushes.length && !/run to approve/.test(pushes[0]), 'AccSaber host test push: ' + pushes[0]);
  ok('escape post route wording, host test push in AccSaber games');
}
// BeatLeader down when a player presses Check BeatLeader: a plain message instead of a network error
{
  const g = mk(); await new Promise((r) => setTimeout(r, 20));
  clock = Date.UTC(2026, 11, 16, 12);
  g.state = E.createGame({ board: C.boardFor(), cards: C.cardsFor('cemetery'), themeId: 'cemetery' });
  g.meta = { access: { mode: 'open', allowed: [], pending: [] }, hashes: { abc: 'A'.repeat(40) } };
  E.addPlayer(g.state, { id: 'd1', discordId: '1', name: 'P1', blId: 'bl1' }); E.chooseRoute(g.state, 'd1', 'longer');
  g.state.players.d1.tasks.push({ id: 't1', bsr: ['abc'], since: clock, day: 1 });
  const was = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network down'); };
  const r = await g.act(U('1'), 'verify', {});
  globalThis.fetch = was;
  assert(r.error && /BeatLeader didn't answer/.test(r.error), 'verify with BeatLeader down: ' + JSON.stringify(r.error));
  ok('BeatLeader down on Check BeatLeader says so');
}
// Mission pushes: a background read pushes the player's daily mission, weekly bonus and lifeline back;
// the player's own check, a roll already taken, the read at the day's turn and the host switch skip the daily one.
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 11, 1, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 11, 1, 4); E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock + 1000);
  g.meta.push = [{ uid: '1', endpoint: 'e1', tz: 'America/New_York' }, { uid: '2', endpoint: 'e2' }];
  const sent = []; g.pushTo = async (subs, msg) => { sent.push({ to: subs.map((x) => x.uid).join(), ...msg }); return { sent: subs.length, failed: 0 }; };
  const t = g.state.title;
  clock += 3600e3; ACC.daily.bl1 = 11; await g.accRefresh({ force: true });
  assert.deepStrictEqual(sent.map((m) => [m.to, m.title, m.body]), [['1', 'Daily mission found in ' + t, 'Your roll is unlocked. Roll before 11 PM or it\'s gone.']], 'background daily push: ' + JSON.stringify(sent));
  sent.length = 0; clock += 3600e3; ACC.daily.bl2 = 6; g.accAt = 0;
  const r = await g.act(U('2'), 'verify', {});
  assert(r.result.acc.daily && !sent.length, 'own check finds it with no push: ' + JSON.stringify(sent));
  clock += 3600e3; ACC.weekly.bl1 = 4; await g.accRefresh({ force: true });
  assert(sent.length === 1 && sent[0].to === '1' && sent[0].title === 'Weekly bonus roll saved in ' + t, 'weekly push: ' + JSON.stringify(sent));
  // a lifeline roll first, then both dailies: no daily push (already rolled), one lifeline-back push
  // (the first daily gives the lifeline back, so the both-dailies one has nothing left to earn)
  sent.length = 0; clock += 3600e3;
  const p2 = g.state.players.d2; p2.acc.base = p2.acc.cur;   // pretend d2's earlier daily was yesterday's
  E.roll(g.state, 'd2', { lifeline: true, forced: 1 });
  ACC.daily.bl2 += 2; await g.accRefresh({ force: true });
  assert.deepStrictEqual(sent.map((m) => [m.to, m.title, m.body]), [['2', 'Lifeline back in ' + t, 'You finished a daily after your lifeline roll today. You have 3 of 3 lifelines.']], 'lifeline push only: ' + JSON.stringify(sent));
  // the read at the day's turn: no daily push for the day that's over
  sent.length = 0; clock = g.meta.nextCutoff; ACC.daily.bl1 += 1;
  await g.catchUp(clock);
  assert(g.state.day === 2 && !sent.length, 'no daily push at the turn: ' + JSON.stringify(sent));
  // out of outside requests: queued, then sent by the next run
  clock += 3600e3; ACC.daily.bl2 += 1; g.budget = 2; await g.accRefresh({ force: true });
  assert(!sent.length && g.meta.accPushQ && g.meta.accPushQ.length === 1, 'queued when out of requests');
  g.budget = null; await g.accPushFlush();
  assert(sent.length === 1 && sent[0].to === '2' && !g.meta.accPushQ, 'queued push sent later: ' + JSON.stringify(sent));
  // host switch off
  sent.length = 0; await g.act({ id: 'h', name: 'H', isHost: true }, 'settings', { patch: { missionPush: false } });
  clock += DAYMS; await g.catchUp(clock); ACC.daily.bl1 += 1; clock += 3600e3; await g.accRefresh({ force: true });
  assert(g.state.settings.missionPush === false && !sent.length, 'host switch off: ' + JSON.stringify(sent));
  ok('mission pushes: daily, weekly, lifeline back, skips, queue and host switch');
}
// Finish pushes: the hosts hear about every finish with the place (not a host about their own), nothing from
// before the first run, and the host switch turns them off.
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 11, 1, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 11, 1, 4); E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock + 1000);
  g.env.HOSTS = '1,9';
  g.meta.push = [{ uid: '1', endpoint: 'e1' }, { uid: '9', endpoint: 'e9' }, { uid: '2', endpoint: 'e2' }];
  const sent = []; g.pushTo = async (subs, msg) => { sent.push({ to: subs.map((x) => x.uid).join(), ...msg }); return { sent: subs.length, failed: 0 }; };
  const old = g.state.events.length ? g.state.events[g.state.events.length - 1].id : 0;
  g.state.events.push({ id: old + 1, t: 'escaped', pid: 'd2', place: 1, day: 1 });   // a finish from before this ran
  await g.finishPushes();
  assert(!sent.length && g.meta.finPush.ev === old + 1, 'first run starts from the newest event: ' + JSON.stringify(sent));
  g.state.events.pop(); g.meta.finPush.ev = old;
  const p1 = g.state.players.d1; p1.pos = E.exitIndex(g.state, p1) - 1;
  clock += 3600e3; E.roll(g.state, 'd1', { lifeline: true, forced: 1 });
  assert(p1.finished, 'host player finished');
  await g.finishPushes();
  assert.deepStrictEqual(sent.map((m) => [m.to, m.title, m.body]), [['9', 'P1 escaped!', '1st place on day 1 in ' + g.state.title + '.']], 'other host told, not the finisher: ' + JSON.stringify(sent));
  sent.length = 0; await g.finishPushes();
  assert(!sent.length, 'each finish once');
  let last0 = g.state.events[g.state.events.length - 1].id;
  g.state.events.push({ id: last0 + 1, t: 'escaped', pid: 'd2', place: 2, day: 2 });
  await g.finishPushes('9');   // host 9 moved P2 out in Host tools: only the other host hears
  assert.deepStrictEqual(sent.map((m) => [m.to, m.title, m.body]), [['1', 'P2 escaped!', '2nd place on day 2 in ' + g.state.title + '.']], 'acting host skipped: ' + JSON.stringify(sent));
  sent.length = 0;
  await g.act({ id: 'h', name: 'H', isHost: true }, 'settings', { patch: { finishPush: false } });
  const last = g.state.events[g.state.events.length - 1].id;
  g.state.events.push({ id: last + 1, t: 'escaped', pid: 'd2', place: 3, day: 3 });
  await g.finishPushes();
  assert(g.state.settings.finishPush === false && !sent.length, 'host switch off: ' + JSON.stringify(sent));
  assert(/or is waiting to get in\.$/.test(g.pushTestBody({ id: '9', isHost: true }, null)), 'host test push without finishes');
  g.state.settings.finishPush = true;
  assert(/is waiting to get in or escapes\.$/.test(g.pushTestBody({ id: '9', isHost: true }, null)), 'host test push names escapes: ' + g.pushTestBody({ id: '9', isHost: true }, null));
  // a Taco game says "made it"; a new game (new id) starts again without pushing what came before
  g.state.themeId = 'taco-christmas';
  last0 = g.state.events[g.state.events.length - 1].id;
  g.state.events.push({ id: last0 + 1, t: 'escaped', pid: 'd2', place: 2, day: 3 });
  await g.finishPushes();
  assert(sent.length === 1 && sent[0].title === 'P2 made it!', 'taco wording: ' + JSON.stringify(sent));
  assert(/or finishes\.$/.test(g.pushTestBody({ id: '9', isHost: true }, null)), 'taco host test push says finishes');
  sent.length = 0; g.state.id = 'next-game';
  g.state.events.push({ id: last0 + 2, t: 'escaped', pid: 'd2', place: 2, day: 3 });
  await g.finishPushes();
  assert(!sent.length && g.meta.finPush.game === 'next-game', 'new game starts fresh: ' + JSON.stringify(sent));
  ok('finish pushes: hosts told with the place, not their own, once, the host switch, wording and a new game');
}
// Finish pushes through act(): the first action after a deploy that finishes someone still pushes; a host move
// that takes a player out tells the other hosts but not the host who moved them.
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 11, 1, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 11, 1, 4); E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock + 1000);
  g.env.HOSTS = '7,9';
  g.meta.push = [{ uid: '7', endpoint: 'e7' }, { uid: '9', endpoint: 'e9' }, { uid: '1', endpoint: 'e1' }];
  const sent = []; g.pushTo = async (subs, msg) => { sent.push({ to: subs.map((x) => x.uid).join(), ...msg }); return { sent: subs.length, failed: 0 }; };
  const p1 = g.state.players.d1; p1.pos = E.exitIndex(g.state, p1) - 1;
  clock += 3600e3; ACC.daily.bl1 += 1; g.accAt = 0;
  const rnd = Math.random; Math.random = () => 0;   // the d4 rolls a 1
  try { await g.act(U('1'), 'roll', { lifeline: true }); } finally { Math.random = rnd; }
  assert(p1.finished, 'P1 rolled out');
  assert.deepStrictEqual(sent.map((m) => [m.to, m.title]), [['7,9', 'P1 escaped!']], 'first action after a deploy still pushes: ' + JSON.stringify(sent));
  sent.length = 0;
  const p2 = g.state.players.d2;
  g.state.settings.oneFinishPerDay = false;
  await g.act({ id: '9', name: 'H9', isHost: true }, 'setpos', { pid: 'd2', pos: E.exitIndex(g.state, p2), apply: true });
  assert(p2.finished, 'P2 moved out by the host');
  assert.deepStrictEqual(sent.map((m) => [m.to, m.title, m.body]), [['7', 'P2 escaped!', '2nd place on day 1 in ' + g.state.title + '.']], 'acting host skipped: ' + JSON.stringify(sent));
  ok('finish pushes through act: first action after a deploy and a host move');
}
// Rolls in AccSaber games: a lifeline roll whose own check finds today's daily rolls as the daily and keeps the
// lifeline; a roll the page meant as the day's roll (noWeekly) is refused, not paid with the saved weekly bonus,
// once the day has turned over.
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 11, 1, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 11, 1, 4); E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock + 1000);
  const p1 = g.state.players.d1, p2 = g.state.players.d2;
  clock += 3600e3; ACC.daily.bl1 += 1; g.accAt = 0;
  let r = await g.act(U('1'), 'roll', { lifeline: true });
  assert(!r.error, 'lifeline roll with the daily done: ' + r.error);
  assert.strictEqual(E.lifeLeft(p1), 3, 'the lifeline stays');
  assert(g.state.events.some((e) => e.t === 'roll' && e.pid === 'd1' && !e.lifeline), 'rolled as the daily');
  // d2 holds a saved weekly bonus and no daily: a noWeekly roll from the same day (another tab already used it) is refused
  p2.accBonus = 1; clock += 3600e3; g.accAt = 0;
  r = await g.act(U('2'), 'roll', { noWeekly: true, day: g.state.day });
  assert(r.error && r.code === 'roll-used' && p2.accBonus === 1, 'noWeekly same day refused: ' + JSON.stringify(r));
  // the real case: d2 has today's daily, the page shows Ready to roll, and the reset passes before the tap arrives
  const day0 = g.state.day; ACC.daily.bl2 += 1; g.accAt = 0; await g.accRefresh({ force: true });
  assert(E.canRoll(g.state, 'd2').ok && !E.canRoll(g.state, 'd2').bonus, 'd2 has the day\'s roll');
  clock = g.meta.nextCutoff + 60e3; g.accAt = 0;
  r = await g.act(U('2'), 'roll', { noWeekly: true, day: day0 });
  assert(g.state.day === day0 + 1, 'the day turned over first');
  assert(r.error && r.code === 'turned-over' && p2.accBonus === 1, 'noWeekly after the reset refused: ' + JSON.stringify(r));
  r = await g.act(U('2'), 'roll', {});
  assert(!r.error && p2.accBonus === 0, 'the bonus button still spends it: ' + r.error);
  ok('rolls: lifeline kept when the daily is found, noWeekly never spends the weekly bonus');
}
// The chat link: a clan with chat = "off" (GenX: the game posts into a channel players can't write in) still gets
// the channel for the header button, marked post: false so the page drops the "brag about it" card.
{
  const g = mk(); await new Promise((r) => setTimeout(r, 20));
  g.chatLink = Game.prototype.chatLink; g.meta = g.meta || {};
  g.env.DISCORD_WEBHOOK_URL = 'https://discord.com/api/webhooks/123/abc';
  const was = globalThis.fetch; let asked = 0;
  globalThis.fetch = async () => { asked++; return { ok: true, status: 200, json: async () => ({ guild_id: '111', channel_id: '222' }) }; };
  g.clan = () => ({ id: 'genx', name: 'GenX', webhook: 'DISCORD_WEBHOOK_URL', chat: 'off' });
  const off = await g.chatLink();
  assert(off && off.url === 'https://discord.com/channels/111/222' && off.post === false, 'chat off: link kept, post false: ' + JSON.stringify(off));
  g.clan = () => ({ id: 'beaters', name: 'Beaters', webhook: 'DISCORD_WEBHOOK_URL', chat: '' });
  const c = await g.chatLink();
  globalThis.fetch = was;
  assert(c && c.url === 'https://discord.com/channels/111/222' && c.post === undefined && asked === 1, 'other clans: plain link, cached lookup reused: ' + JSON.stringify(c));
  ok('chat link: marked post false for a clan with chat = "off", plain otherwise');
}
// The player's own Check my missions pushes nothing: the page's toast says what it found. A weekly bonus or a
// lifeline back found that way stays silent, while the same finds from a background read still push (above).
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 11, 1, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 11, 1, 4); E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock + 1000);
  g.meta.push = [{ uid: '1', endpoint: 'e1' }, { uid: '2', endpoint: 'e2' }];
  const sent = []; g.pushTo = async (subs, msg) => { sent.push({ to: subs.map((x) => x.uid).join(), ...msg }); return { sent: subs.length, failed: 0 }; };
  clock += 3600e3; ACC.weekly.bl1 = 4; g.accAt = 0;
  let r = await g.act(U('1'), 'verify', {});
  assert(r.result.acc.bonus === 1 && !sent.length && !(g.meta.accPushQ || []).length, 'own check finds the weekly with no push: ' + JSON.stringify(sent));
  clock += 3600e3; E.roll(g.state, 'd2', { lifeline: true, forced: 1 });
  ACC.daily.bl2 += 1; g.accAt = 0;
  r = await g.act(U('2'), 'verify', {});
  assert(r.result.acc.lifelines === 3 && !sent.length && !(g.meta.accPushQ || []).length, 'own check gives the lifeline back with no push: ' + JSON.stringify(sent));
  // someone else's find in the same read still pushes to them
  clock += 3600e3; ACC.weekly.bl2 = 3; ACC.daily.bl1 += 1; g.accAt = 0;
  r = await g.act(U('1'), 'verify', {});
  assert(sent.length === 1 && sent[0].to === '2' && /^Weekly bonus roll saved/.test(sent[0].title), 'other player still pushed: ' + JSON.stringify(sent));
  ok('own check pushes nothing to the player who checked');
}
// The "last read" line under Check my missions: getState and act send when AccSaber was last read, the next
// read and since when it hasn't answered; a budget cut is not "down"; map games get none.
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } }; accUp = true;
  clock = Date.UTC(2026, 11, 1, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });
  let r = await g.getState(U('1'), -1);
  assert.strictEqual(r.acc, null, 'nothing before the first read');
  await g.accRefresh({ force: true });
  const t0 = clock; clock += 4 * 60000;
  r = await g.getState(U('1'), -1);
  assert(r.acc && r.acc.at === t0 && !r.acc.down, 'last read: ' + JSON.stringify(r.acc));
  assert(typeof r.acc.next === 'number' && r.acc.next >= t0 + 3 * 60000, 'next read set, not inside the 3-minute gap: ' + JSON.stringify(r.acc));
  r = await g.getState(U('1'), g.state.seq);
  assert(r.state === null && r.acc && r.acc.at === t0, 'a poll with no new events still carries it');
  accUp = false; clock += 2 * 60000; const t1 = clock;
  await g.accRefresh({ force: true });
  clock += 5 * 60000; await g.accRefresh({ force: true });
  r = await g.getState(U('1'), -1);
  assert(r.acc.at === t0 && r.acc.down === t1, 'down since the first miss, last good read kept: ' + JSON.stringify(r.acc));
  accUp = true; clock += 4 * 60000;   // past the 3-minute gap, so the check reads
  r = await g.act(U('1'), 'verify', {});
  assert(r.acc && r.acc.at === clock && !r.acc.down, 'a good read clears down, and act sends it: ' + JSON.stringify(r.acc));
  const budget = g.budget; g.budget = 0; clock += 5 * 60000; await g.accRefresh({ force: true }); g.budget = budget;
  const atBefore = r.acc.at;
  r = await g.getState(U('1'), -1);
  assert(!r.acc.down && r.acc.at === atBefore, 'out of request budget is not AccSaber down, and no new read: ' + JSON.stringify(r.acc));
  g.state.status = 'finished';
  r = await g.getState(U('1'), -1);
  assert.strictEqual(r.acc, null, 'finished games get none');
  g.state.status = 'signup';
  g.state.settings.accsaber = false;
  r = await g.getState(U('1'), -1);
  assert.strictEqual(r.acc, null, 'map games get none');
  ok('last AccSaber read sent to the page, down only when AccSaber failed');
}
// Lifeline refund pushes: one read with both dailies after a lifeline roll sends one push (the both-dailies
// one), and a daily caught by the read at the day's turn still gives the lifeline back for the day that ended.
{
  ACC = { daily: { bl1: 10, bl2: 5 }, weekly: { bl1: 3, bl2: 2 } };
  clock = Date.UTC(2026, 11, 1, 3);
  const g = await setup({ startsAt: Date.UTC(2026, 11, 1, 4) });
  await g.accRefresh({ force: true });
  clock = Date.UTC(2026, 11, 1, 4); E.startGame(g.state, clock); g.meta.nextCutoff = E.nextCutoff(g.state.settings, clock + 1000);
  g.meta.push = [{ uid: '1', endpoint: 'e1' }, { uid: '2', endpoint: 'e2' }];
  const sent = []; g.pushTo = async (subs, msg) => { sent.push({ to: subs.map((x) => x.uid).join(), ...msg }); return { sent: subs.length, failed: 0 }; };
  const t = g.state.title, p1 = g.state.players.d1, p2 = g.state.players.d2;
  // d1 had used one earlier, rolls with another, then both dailies show up in one read
  p1.lifelines = 2;
  clock += 3600e3; E.roll(g.state, 'd1', { lifeline: true, forced: 1 });
  ACC.daily.bl1 += 2; await g.accRefresh({ force: true });
  assert.strictEqual(E.lifeLeft(p1), 3, 'refund plus earn-back');
  assert.deepStrictEqual(sent.map((m) => [m.to, m.title, m.body]), [['1', 'Lifeline back in ' + t, 'You finished both dailies today. You have 3 of 3 lifelines.']], 'one push for both: ' + JSON.stringify(sent));
  // d2 rolls with a lifeline; the daily only shows up in the read at the day's turn
  sent.length = 0; clock += 3600e3; E.roll(g.state, 'd2', { lifeline: true, forced: 1 });
  assert.strictEqual(E.lifeLeft(p2), 2);
  clock = g.meta.nextCutoff; ACC.daily.bl2 += 1;
  await g.catchUp(clock);
  assert.strictEqual(g.state.day, 2, 'the day turned');
  assert.strictEqual(E.lifeLeft(p2), 3, 'the turn read gives the lifeline back');
  assert(g.state.events.some((e) => e.t === 'lifeline-back' && e.refund && e.pid === 'd2' && e.day === 1), 'refund counted on day 1');
  assert.deepStrictEqual(sent.map((m) => [m.to, m.body]), [['2', 'You finished a daily after your lifeline roll. You have 3 of 3 lifelines.']], 'turn read push has no "today": ' + JSON.stringify(sent));
  ok('lifeline refund pushes: one push for both dailies, refund at the day turn');
}
// The "Notifications are on" push says what this game will send
{
  const g = mk(); await new Promise((r) => setTimeout(r, 20));
  clock = Date.UTC(2026, 11, 2, 12);
  g.state = E.createGame({ board: C.boardFor(), cards: C.cardsFor('snowy'), themeId: 'snowy', settings: { accsaber: true, timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 } });
  g.meta = { access: { mode: 'open', allowed: [], pending: [] }, nextCutoff: E.nextCutoff(g.state.settings, clock) };
  const sub = { tz: 'America/New_York' };
  assert.strictEqual(g.pushTestBody(U('1'), sub), 'This device will tell you when your daily mission unlocks your roll, and nudge you at 7 PM if your roll is still waiting.');
  g.state.settings.remindHour = null;
  assert.strictEqual(g.pushTestBody(U('1'), sub), 'This device will tell you when your daily mission unlocks your roll.');
  g.state.settings.missionPush = false; g.state.settings.remindHour = 19;
  assert.strictEqual(g.pushTestBody(U('1'), sub), 'This device will remind you at 7 PM when your roll or daily mission is waiting.');
  ok('notifications-on push text follows the host switches');
}
// "Seen once" flags on the account: first load brings them, saves merge, junk is ignored, the game state is untouched
{
  const g = await setup();
  const before = JSON.stringify(g.state);
  const gid = g.state.id, k = 'cg.seen.' + gid;
  const first = await g.getState(U('1'), -1);
  assert.deepStrictEqual(first.seen, {}, 'nothing saved yet');
  await g.saveSeen(U('1'), { [k]: JSON.stringify({ id: 50, at: 1 }), 'cg.seenHow.acc': '1', 'cg.token': 'x', ['cg.badges.' + gid + '.d1']: '["a"]' });
  await g.saveSeen(U('1'), { [k]: JSON.stringify({ id: 40, at: 9 }), ['cg.badges.' + gid + '.d1']: '["b"]' });   // an older device
  const f = (await g.getState(U('1'), -1)).seen;
  assert.strictEqual(JSON.parse(f[k]).id, 50, 'an older device does not take it back');
  assert.deepStrictEqual(JSON.parse(f['cg.badges.' + gid + '.d1']), ['a', 'b']);
  assert.strictEqual(f['cg.seenHow.acc'], '1');
  assert(!('cg.token' in f), 'only seen keys are kept');
  assert.deepStrictEqual((await g.getState(U('2'), -1)).seen, {}, 'each player has their own');
  assert.strictEqual((await g.getState(U('1'), g.state.seq)).seen, undefined, 'polls do not carry them');
  assert.strictEqual((await g.getState(U('1'), 0)).seen, undefined);
  for (const bad of [null, 'x', [1], { [k]: 5 }, { [k]: 'x'.repeat(2001) }]) assert.deepStrictEqual(await g.saveSeen(U('1'), bad), bad && typeof bad === 'object' && !Array.isArray(bad) ? { ok: true } : { ok: false });
  assert.strictEqual(JSON.parse((await g.getState(U('1'), -1)).seen[k]).id, 50, 'junk changed nothing');
  const many = {}; for (let i = 0; i < 70; i++) many['cg.finale.g' + i] = '1';
  for (let i = 0; i < 70; i += 20) await g.saveSeen(U('1'), Object.fromEntries(Object.entries(many).slice(i, i + 20)));
  const kept = (await g.getState(U('1'), -1)).seen;
  assert.strictEqual(Object.keys(kept).length, 61, 'at most 60 kept, plus How to play');
  assert(kept['cg.finale.g69'] && !kept[k], 'the oldest go first');
  assert.strictEqual(kept['cg.seenHow.acc'], '1', 'How to play is never dropped');
  assert.strictEqual(JSON.stringify(g.state), before, 'the game state is untouched');
  ok('seen flags on the account');
}
// ---------------------------------------------------------------------------
// AccSaber sign-in (AccSaber games, once ACC_CLIENT_ID is set): the front door, the join, carried-over players and the start
{
  const front = (await import(R + '/worker/src/index.js')).default;
  const base = globalThis.fetch, SITE = 'https://beatsabergames.com/', SRV = 'https://chester-game.msploit.workers.dev';
  let USERS = {}, TOK = {}, REF = {}, MINE = {}, LIVE = {}, mineCalls = 0, refN = 0, blCalls = 0, accSays = null, posts = [];   // USERS: AccSaber players; TOK: code -> what it signs in as
  const res = (status, j) => ({ ok: status < 400, status, json: async () => j, text: async () => JSON.stringify(j) });
  globalThis.fetch = async (url, init) => {
    url = String(url);
    if (url.includes('beatleader')) blCalls++;
    if (accSays && url.includes('accsaber') && accSays[0].test(url)) return res(accSays[1], {});
    if (url.endsWith('/v1/oauth/token')) {
      const f = Object.fromEntries(new URLSearchParams(init.body)), t = TOK[f.code]; posts.push(f);
      const issue = (id, at) => { const rt = 'ref-' + (++refN); REF[rt] = id; LIVE[at] = id; return res(200, { access_token: at, refresh_token: rt, expires_in: 3600 }); };
      if (f.grant_type === 'refresh_token') { const id = REF[f.refresh_token]; delete REF[f.refresh_token]; if (f.client_secret !== 'app-s3cret') { REF[f.refresh_token] = id; return res(401, { message: 'Invalid client secret' }); } return id ? issue(id, 'tok-r' + (++refN)) : res(401, {}); }   // each one works once
      if (!t || t.used) return res(401, { message: 'Invalid authorization code' });
      const ch = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(f.code_verifier))).toString('base64url');
      if (ch !== t.challenge || f.client_id !== 'app1' || f.redirect_uri !== SRV + '/auth/accsaber/callback') return res(401, {});
      t.used = true; return issue(t.id, 'tok-' + f.code);
    }
    if (url.includes('/v1/users/me/missions')) {
      mineCalls++;
      const id = LIVE[String(init.headers.authorization).replace('Bearer ', '')]; if (!id) return res(401, {});
      const l = MINE[id] || [], done = /completed=true/.test(url), page = Number((url.match(/page=(\d+)/) || [])[1] || 0);
      return Array.isArray(l) ? res(200, done ? l : []) : res(200, done ? { content: l.pages[page], totalPages: l.pages.length } : []);
    }
    if (url.endsWith('/v1/auth/me')) { const c = String(init.headers.authorization).replace('Bearer tok-', ''), id = TOK[c].id; return res(200, id ? { player: { id, name: USERS[id].name } } : { player: null }); }
    const um = url.match(/\/v1\/users\/([^/?]+)$/);
    if (um) return USERS[um[1]] ? res(200, { id: um[1], ...USERS[um[1]] }) : res(404, {});
    return base(url, init);
  };
  const user = (id, clan = 'genx-clan') => ({ name: 'Acc' + id, avatarUrl: 'https://pic.test/' + id + '.png', clan: clan ? { slug: clan } : null });
  const ENV = { ACC_API: 'https://api.accsaber.com', ACC_CLIENT_ID: 'app1', ACC_CLIENT_SECRET: 'app-s3cret', SESSION_SECRET: 's3cret', DISCORD_CLIENT_ID: 'x', DISCORD_CLIENT_SECRET: 'y', GAME_PAGE: SITE, ALLOWED_ORIGINS: 'https://beatsabergames.com', HOSTS: 'h1',
    CLANS: { genx: { name: 'GenX', guild: '1', game: 'main', accClan: 'genx-clan', accClanName: 'GenX Clan', blClan: '85', blClanName: 'GENX' }, beaters: { name: 'Beaters', order: 2, guild: '2', game: 'beaters' } } };
  // A game with no players, in AccSaber mode with the sign-in on (or a map game).
  const game = async (opts = {}) => {
    const g = await setup(opts); g.env = { ...ENV, ...(opts.env || {}) };
    if (opts.map) g.state.settings.accsaber = false;
    if (!opts.keep) g.state.order.slice().forEach((pid) => E.removePlayer(g.state, pid));
    if (opts.beaters) g.clan = () => ({ name: 'Beaters', id: 'beaters', accClan: '', blClan: '' });
    return g;
  };
  const envFor = (g) => ({ ...g.env, DEV_LOGIN: '1', GAME: { idFromName: (n) => n, get: () => g } });
  const session = async (g, id, clans = 'genx') => (await (await front.fetch(new Request(SRV + '/dev/login?id=' + id + '&name=P' + id + '&clans=' + clans), envFor(g))).json()).token;
  const call = async (g, tok, path, body) => { const r = await front.fetch(new Request(SRV + path, { method: 'POST', headers: { authorization: 'Bearer ' + tok, origin: 'https://beatsabergames.com', 'cf-connecting-ip': '203.0.113.7' }, body: JSON.stringify(body || {}) }), envFor(g)); return { status: r.status, ...(await r.json()) }; };
  const begin = async (g, tok) => { const r = await call(g, tok, '/api/acc/start', { ret: SITE }); assert(r.url, r.error); return new URL(r.url).searchParams; };
  // AccSaber's page: approves as this AccSaber player and sends the browser to the callback; returns what the page gets in its address
  let codeN = 0;
  const approve = async (g, q, id) => {
    const code = 'code' + (++codeN); TOK[code] = { id, challenge: q.get('code_challenge') };
    const r = await front.fetch(new Request(q.get('redirect_uri') + '?code=' + code + '&state=' + encodeURIComponent(q.get('state'))), envFor(g));
    assert.strictEqual(r.status, 302); const to = new URL(r.headers.get('location')), h = new URLSearchParams(to.hash.slice(1));
    return { to, code: h.get('ascode'), state: h.get('asstate') };
  };
  const signIn = async (g, id, acc) => { const tok = await session(g, id), b = await approve(g, await begin(g, tok), acc); return { tok, b, r: await call(g, tok, '/api/acc/finish', { code: b.code, state: b.state }) }; };
  const quiet = (g) => (g.meta.signinLog || []).map((e) => e.code);

  clock = Date.UTC(2026, 11, 28, 20);
  {
    USERS = { a1: user('a1'), a2: user('a2') };
    const g = await game(), tok = await session(g, '21');
    assert.strictEqual((await front.fetch(new Request(SRV + '/api/acc/start', { method: 'POST', body: '{}' }), envFor(g))).status, 401, 'needs a Discord session');
    assert((await call(g, tok, '/api/acc/start', { ret: 'https://evil.test/' })).error, 'only our own pages can be returned to');
    const q = await begin(g, tok);
    assert.deepStrictEqual([q.get('client_id'), q.get('response_type'), q.get('scope'), q.get('code_challenge_method'), q.get('redirect_uri')], ['app1', 'code', 'identify missions.read', 'S256', SRV + '/auth/accsaber/callback']);
    assert.strictEqual(q.get('code_challenge').length, 43);
    assert(!('client_secret' in q) && !q.toString().includes('app-s3cret'), 'the secret never goes to the browser');
    let r = await call(g, tok, '/api/act', { action: 'join', args: {} });
    assert.strictEqual(r.code, 'acc-signin', 'no join without the AccSaber sign-in');
    r = await call(g, tok, '/api/act', { action: 'join', args: { blId: 'a1', accId: 'a1' } });
    assert(r.code === 'acc-signin' && !g.state.order.length, 'an ID sent by the page counts for nothing');
    const b = await approve(g, q, 'a1');
    assert.strictEqual(b.to.origin + b.to.pathname, SITE); assert.strictEqual(b.to.searchParams.get('clan'), 'genx', 'back to the same game');
    r = await call(g, tok, '/api/acc/finish', { code: b.code, state: b.state });
    assert(r.ok && r.name === 'Acca1', JSON.stringify(r));
    assert.strictEqual(posts.at(-1).client_secret, 'app-s3cret', 'the server proves the app to AccSaber'); assert(!JSON.stringify(r).includes('app-s3cret'));
    r = await call(g, tok, '/api/act', { action: 'join', args: {} });
    assert(!r.error, r.error);
    const p = g.state.players.d21;
    assert.deepStrictEqual([p.accId, p.blId, p.name, p.avatar, p.discordId, p.checked], ['a1', '', 'Acca1', 'https://pic.test/a1.png', '21', 'acc2']);
    assert.strictEqual(blCalls, 0, 'BeatLeader is never asked');
    assert.strictEqual(r.accLink, 'Acca1'); assert.strictEqual(r.accLogin, true);
    assert((g.hostMsgs || []).some((m) => /signed up/.test(m.title)), 'the host hears about the sign-up');
    const kept = await g.ctx.storage.get('acctok:21'), raw = Buffer.from(kept.ct).toString('latin1');
    assert(kept.id === 'a1' && !raw.includes('tok-') && !raw.includes('ref-'), 'the kept sign-in is encrypted');
    assert(!JSON.stringify([r, g.state, g.meta, g.undoList, await g.ctx.storage.get('acclink:21'), g.hostMsgs]).match(/tok-|ref-/), 'and never in the game, the log or an answer');
    r = await call(g, tok, '/api/acc/finish', { code: b.code, state: b.state });
    assert.strictEqual(r.code, 'acc-token', 'a code only works once');
    ok('AccSaber sign-in signs a player up with no BeatLeader and keeps the sign-in encrypted');
  }
  {
    // Check my missions reads the player's own missions, long before the public list has them
    const M = (id, pool = 'daily', at = clock, more = {}) => ({ id, pool, status: 'completed', completedAt: new Date(at).toISOString(), ...more });
    const start = async (n, acc, env) => {
      USERS = { [acc]: user(acc) }; ACC = { daily: { [acc]: 50 }, weekly: { [acc]: 9 } }; MINE = {};
      const g = await game(env); await signIn(g, n, acc); let r = await g.act(U(n), 'join', {}); assert(!r.error, r.error);
      await g.act(U(n), 'route', { route: 'longer' }); await g.act({ id: 'h', isHost: true }, 'startNow', {});
      return { g, p: g.state.players['d' + n], check: (args = {}) => g.act(U(n), 'verify', args), acc };
    };
    clock = Date.UTC(2026, 11, 28, 20);   // a Monday
    let { g, p, check } = await start('71', 'm1');
    MINE.m1 = [M('old', 'daily', clock - 3600e3), M('w0', 'weekly', clock - 3600e3), M('card', 'clan')];
    clock += 60e3; let n = mineCalls, r = await check({ auto: true });
    assert(mineCalls === n + 2 && !r.state && r.acc.own === 'on' && r.acc.ownAt === clock, 'a quiet check that finds nothing sends no game: ' + JSON.stringify(r).slice(0, 200));
    assert(!E.accDaily(g.state, p) && !p.accBonus, 'missions from before the start and clan cards don\'t count');
    n = mineCalls; await check({ auto: true }); assert.strictEqual(mineCalls, n, 'at most one read every 10 seconds');
    clock += 60e3; MINE.m1.push(M('d1'), M('d1'), { ...M('d9'), status: 'active' }, { ...M('d8'), completedAt: null }); clock += 20e3;
    r = await check({ auto: true }); assert(r.state && r.result.acc.daily && r.result.acc.canRoll, 'found with the public list still at 50');
    assert.strictEqual(p.acc.cur, 51, 'one mission, listed twice, counts once');
    assert.strictEqual(g.state.events.filter((e) => e.t === 'mission').length, 1);
    ACC.daily.m1 = 51; clock += 5 * 60e3; g.accAt = 0; await g.accRefresh({ force: true });
    assert(p.acc.cur === 51 && g.state.events.filter((e) => e.t === 'mission').length === 1, 'the public list catching up adds nothing');
    r = await g.act(U('71'), 'roll', { noWeekly: true, day: 1 }); assert(!r.error, r.error);
    // the weekly and the second daily, on their own
    p.lifelines = 1; MINE.m1.push(M('w1', 'weekly'), M('d2')); clock += 30e3; r = await check();
    assert(r.result.acc.bonus === 1 && r.result.acc.lifelines === 2, 'weekly bonus and both dailies: ' + JSON.stringify(r.result));
    ACC = { daily: { m1: 52 }, weekly: { m1: 10 } }; clock += 5 * 60e3; g.accAt = 0; await g.accRefresh({ force: true });
    assert(p.accBonus === 1 && p.lifelines === 2, 'nothing twice');
    // the next day: yesterday's missions don't unlock it, today's does
    clock = g.meta.nextCutoff; await g.catchUp(clock); clock += 60e3; assert.strictEqual(g.state.day, 2);
    r = await check(); assert(!r.result.acc.daily, 'yesterday\'s don\'t count today');
    MINE.m1.push(M('d3')); clock += 20e3; r = await check(); assert(r.result.acc.daily && p.acc.cur === 53);
    // a new AccSaber week, seen first by the player's own check
    p.accBonus = 0; clock = Date.UTC(2027, 0, 4, 4, 0, 0); await g.catchUp(clock); clock += 10 * 60e3; g.accAt = clock;
    MINE.m1.push(M('w2', 'weekly')); clock += 20e3; r = await check({ auto: true });
    assert.strictEqual(p.accBonus, 1, 'the new week\'s bonus'); ACC.weekly.m1 = 11; g.accAt = 0; await g.accRefresh({ force: true }); assert.strictEqual(p.accBonus, 1);
    ok('Check my missions finds a finished mission from the player\'s own list, and the public list adds nothing twice');

    // the roll itself looks too, and a lifeline is kept when the daily is there
    ({ g, p, check } = await start('72', 'm2')); clock += 60e3; MINE.m2 = [M('x1')]; clock += 5e3;
    r = await g.act(U('72'), 'roll', { lifeline: true }); assert(!r.error && E.lifeLeft(p) === 3, 'rolled as the daily, lifeline kept');
    // a tired access token: refreshed once, the new refresh token saved
    const before = (await g.accTokGet('72')).rt; clock += 2 * 3600e3; MINE.m2.push(M('x2')); clock += 5e3; p.lifelines = 2; await check();
    const t2 = await g.accTokGet('72'); assert(p.lifelines === 3 && t2.rt !== before && REF[t2.rt] === 'm2', 'refreshed and saved');
    clock += 2 * 3600e3; let k = posts.length; await Promise.all([check(), check(), check({ auto: true })]); assert.strictEqual(posts.length, k + 1, 'three checks at once refresh once');
    // AccSaber down: the sign-in stays, the public list still gets asked
    clock += 60e3; accSays = [/me\/missions/, 503]; r = await check(); assert(r.acc.own === 'on' && r.acc.ownDown === clock);
    clock += 60e3; accSays = [/me\/missions/, 403]; r = await check(); assert.strictEqual(r.acc.own, 'on', 'a block doesn\'t end the sign-in');
    clock += 2 * 3600e3; accSays = [/oauth\/token/, 503]; r = await check(); assert.strictEqual(r.acc.own, 'on', 'nor does an outage while refreshing');
    accSays = null; clock += 60e3; r = await check(); assert(r.acc.own === 'on' && !r.acc.ownDown, 'and it comes back');
    // our own mistake (a wrong app secret) doesn't cost anyone their sign-in
    clock += 2 * 3600e3; g.env.ACC_CLIENT_SECRET = 'wrong'; r = await check(); assert(r.acc.own === 'on' && r.acc.ownDown); g.env.ACC_CLIENT_SECRET = 'app-s3cret';
    clock += 60e3; r = await check(); assert(r.acc.own === 'on' && !r.acc.ownDown, 'works again once the secret is right');
    // no answer for hours while the public list works: offer a new sign-in, and recover by itself if it comes back
    accSays = [/me\/missions/, 403]; clock += 60e3; await check(); clock += 6.1 * 3600e3; assert.strictEqual((await g.accReadInfo(U('72'))).own, 'on', 'one bad read long ago is not a lost sign-in'); await check(); assert.strictEqual((await g.accReadInfo(U('72'))).own, 'lost'); accSays = null; clock += 60e3; assert.strictEqual((await check()).acc.own, 'on');
    // the standard refusal can name a client too: it still ends the sign-in
    { const keep = await g.accTokGet('72'), f0 = globalThis.fetch; await g.accTokPut('72', 'm2', { at: 'x', rt: 'y', exp: 1 }); clock += 60e3;
      globalThis.fetch = async (u, i) => (String(u).endsWith('/v1/oauth/token') ? res(400, { error: 'invalid_grant', error_description: 'issued to another client' }) : f0(u, i));
      assert.strictEqual((await check()).acc.own, 'lost'); globalThis.fetch = f0; await g.accTokPut('72', 'm2', keep); }
    // signing in again while a refresh is under way: the newer one stays
    clock += 2 * 3600e3; g.accOwnAt = {}; const slow = check({ auto: true }); await g.accTokPut('72', 'm2', { at: 'tok-new', rt: 'ref-new', exp: clock + 9e9 }); LIVE['tok-new'] = 'm2'; await slow; assert.strictEqual((await g.accTokGet('72')).at, 'tok-new');
    // access removed on AccSaber: the sign-in is dropped, the public list keeps working, and signing in again mid-game fixes it
    LIVE = {}; REF = {}; clock = g.meta.nextCutoff; await g.catchUp(clock); clock += 4 * 60e3; ACC.daily.m2 = 60; g.accAt = 0;
    r = await check(); assert(r.acc.own === 'lost' && r.result.acc.daily, 'the public list still finds it'); assert(!(await g.ctx.storage.get('acctok:72')));
    n = mineCalls; clock += 60e3; r = await check({ auto: true }); assert(mineCalls === n && !r.state, 'no more tries');
    r = (await signIn(g, '72', 'm2')).r; assert(r.ok, JSON.stringify(r)); r = await check(); assert.strictEqual(r.acc.own, 'on');
    // someone else's account mid-game is refused, and its sign-in isn't kept
    USERS.m9 = user('m9'); assert.strictEqual((await signIn(g, '72', 'm9')).r.code, 'acc-mid'); assert.strictEqual((await g.accTokGet('72')).id, 'm2');
    // a changed server key can't read it: same as signed out
    g.env.SESSION_SECRET = 'other'; clock += 60e3; r = await check(); assert.strictEqual(r.acc.own, 'lost'); g.env.SESSION_SECRET = 's3cret';
    ok('saved AccSaber sign-ins refresh once, survive outages, and end cleanly when access is removed');

    // the open page's own check still pushes (the player may be in the headset); the button's doesn't
    ({ g, p, check } = await start('75', 'm5')); let sent = []; g.pushTo = async (subs, m) => { sent.push(m.title); return { sent: 1, failed: 0 }; }; g.meta.push = [{ uid: '75', endpoint: 'e' }];
    clock += 60e3; MINE.m5 = [M('n1')]; clock += 5e3; await check({ auto: true }); assert(sent.length === 1 && /Daily mission found/.test(sent[0]), JSON.stringify(sent));
    sent = []; MINE.m5.push(M('n2', 'weekly')); clock += 20e3; r = await check(); assert(r.result.acc.bonus === 1 && !sent.length, 'told on the page, no push');
    // back in the clan with a daily done: unpaused first, then the mission, so the thread reads right
    clock = g.meta.nextCutoff; await g.catchUp(clock); clock += 5 * 60e3; p.paused = 'clan'; MINE.m5.push(M('n3')); clock += 5e3; g.accAt = 0; await check();
    const last = g.state.events.filter((e) => e.t === 'mission' || e.t === 'unpaused').slice(-2); assert.deepStrictEqual(last.map((e) => [e.t, !!e.paused]), [['unpaused', false], ['mission', false]]);

    // finished missions on several pages, oldest first
    ({ g, p, check } = await start('73', 'm3')); clock += 60e3;
    MINE.m3 = { pages: [[M('p1', 'daily', clock - 9e8), M('p2', 'daily', clock - 8e8)], [M('p3', 'daily', clock - 7e8), M('p4')]] }; clock += 5e3;
    r = await check(); assert(r.result.acc.daily && p.acc.cur === 51, 'the newest is on the last page');
    // someone joining a running game starts from their count at that moment
    USERS.m4 = user('m4'); ACC.daily.m4 = 7; ACC.weekly.m4 = 2; await signIn(g, '74', 'm4'); MINE.m4 = [M('q0', 'daily', clock - 1000)];
    r = await g.act(U('74'), 'join', {}); assert(!r.error); const q = g.state.players.d74; assert(q.acc.cur === 7 && !E.accDaily(g.state, q));
    clock += 30e3; r = await g.act(U('74'), 'verify', {}); assert(!r.result.acc.daily, 'done before joining doesn\'t count');
    MINE.m4.push(M('q1')); clock += 30e3; r = await g.act(U('74'), 'verify', {}); assert(r.result.acc.daily, 'done after joining does');
    // each player only ever sees their own; a visitor gets nothing
    assert.strictEqual((await g.accReadInfo({ id: '999' })).own, ''); assert.strictEqual((await g.accReadInfo(null)).own, '');
    ok('own missions work across pages and for players who join late');
    clock = Date.UTC(2026, 11, 28, 20);
  }
  {
    // the sign-in only counts for the Discord player who started it
    USERS = { a1: user('a1'), v1: user('v1') };
    const g = await game(), attacker = await session(g, '31'), victim = await session(g, '32');
    const b = await approve(g, await begin(g, attacker), 'v1');   // the victim opens the attacker's link and approves
    let r = await call(g, victim, '/api/acc/finish', { code: b.code, state: b.state });
    assert.strictEqual(r.code, 'acc-other');
    assert(!(await g.accLinkOf('31')) && !(await g.accLinkOf('32')), 'nobody is linked');
    // broken, expired and wrong-kind states
    const c = await approve(g, await begin(g, attacker), 'a1');
    for (const st of ['', 'junk', c.state.slice(0, -2) + 'xx', attacker]) assert.strictEqual((await call(g, attacker, '/api/acc/finish', { code: c.code, state: st })).code, 'acc-state', 'state: ' + st.slice(0, 12));
    clock += 11 * 60000;
    assert.strictEqual((await call(g, attacker, '/api/acc/finish', { code: c.code, state: c.state })).code, 'acc-state', 'expired after 10 minutes');
    // a state is no session
    assert.strictEqual((await call(g, c.state, '/api/act', { action: 'join' })).status, 401);
    // cancelled, an AccSaber error, and a link nobody signed
    const at = async (qs) => (await front.fetch(new Request(SRV + '/auth/accsaber/callback?' + qs), envFor(g))).headers.get('location');
    const s2 = encodeURIComponent((await begin(g, attacker)).get('state')), n = quiet(g).length;
    assert(/#aserr=cancel$/.test(await at('error=access_denied&state=' + s2))); assert.strictEqual(quiet(g).length, n, 'cancelling is not logged');
    assert(/#aserr=error$/.test(await at('error=server_error&state=' + s2))); await new Promise((x) => setTimeout(x, 5)); assert.strictEqual(quiet(g)[0], 'acc-error');
    assert.strictEqual(await at('code=x&state=bad'), SITE + '#aserr=expired');
    ok('an AccSaber sign-in started by someone else, expired or forged links nobody');
  }
  {
    // every way AccSaber can turn a player down has its own code in the host log
    USERS = { a1: user('a1'), out: user('out', 'other'), none: user('none', null), a3: user('a3') };
    const g = await game(), join = (id) => g.act(U(id), 'join', {});
    await signIn(g, '41', 'out'); let r = await join('41');
    assert(r.code === 'acc-clan' && /GenX Clan/.test(r.error) && !('seen' in r)); let e = g.meta.signinLog[0];
    assert.deepStrictEqual([e.code, e.acc, e.accName, e.accClan], ['acc-clan', 'out', 'Accout', 'other']);
    await signIn(g, '42', 'none'); assert.strictEqual((await join('42')).code, 'acc-clan', 'no clan at all');
    USERS.none.clan = { slug: 'genx-clan' }; assert(!(await join('42')).error, 'joined the clan, no new sign-in needed');
    await signIn(g, '43', 'a1'); assert(!(await join('43')).error);
    await signIn(g, '44', 'a1'); r = await join('44');
    assert.strictEqual(r.code, 'acc-taken'); assert.strictEqual(g.meta.signinLog[0].takenBy, 'Acca1');
    assert.strictEqual((await signIn(g, '45', null)).r.code, 'acc-no-profile');
    await signIn(g, '46', 'a3'); delete USERS.a3; assert.strictEqual((await join('46')).code, 'acc-no-profile');
    accSays = [/users/, 503]; assert.strictEqual((await join('46')).code, 'acc-down');
    accSays = [/oauth\/token/, 503]; assert.strictEqual((await signIn(g, '47', 'a1')).r.code, 'acc-down');
    accSays = [/auth\/me/, 500]; assert.strictEqual((await signIn(g, '47', 'a1')).r.code, 'acc-down');
    accSays = [/auth\/me/, 401]; assert.strictEqual((await signIn(g, '47', 'a1')).r.code, 'acc-token'); accSays = null;
    assert(!JSON.stringify(g.meta.signinLog).includes('code' + codeN) && !JSON.stringify(g.hostMsgs).includes('203.0.113.7'), 'no code in the log, no IP in the push');
    for (const x of g.meta.signinLog) assert(x.what !== 'Could not sign in' && x.fix && !/BeatLeader/.test(x.what + x.why + x.fix), x.code + ' has its own words');
    // Discord rules still apply: invite-only, closed sign-ups, hosts who don't play
    await signIn(g, '48', 'a1'); g.meta.access = { mode: 'testers', allowed: [], pending: [] };
    assert.strictEqual((await join('48')).code, 'no-access'); g.meta.access.mode = 'open';
    g.state.signupsClosed = true; assert.strictEqual((await join('48')).code, 'signups-closed');
    assert.strictEqual((await call(g, await session(g, '49', 'none'), '/api/acc/start', { ret: SITE })).status, 401, 'not in a clan server: no game, no sign-in');
    ok('AccSaber sign-in problems are logged with their own words, and the Discord rules still apply');
  }
  {
    // switching accounts: fine before the start (with fresh counts), refused once the game runs
    USERS = { a1: user('a1'), a2: user('a2') }; ACC = { daily: { a1: 50, a2: 3 }, weekly: { a1: 9, a2: 1 } };
    const g = await game();
    await signIn(g, '51', 'a1'); await g.act(U('51'), 'join', {}); await g.act(U('51'), 'route', { route: 'longer' });
    await g.accRefresh({ force: true }); assert.strictEqual(g.state.players.d51.acc.cur, 50);
    await signIn(g, '51', 'a2'); await g.act(U('51'), 'join', {});
    const p = g.state.players.d51; assert.deepStrictEqual([p.accId, p.name, p.route], ['a2', 'Acca2', 'longer']); assert(!p.acc, 'the other account\'s counts are gone');
    await g.act({ id: 'h', isHost: true }, 'startNow', {}); assert.strictEqual(p.acc.cur, 3);
    ACC.daily.a2 = 4; clock += 4 * 60000; let r = await g.act(U('51'), 'verify', {});
    assert(r.result.acc.canRoll, 'a daily on the signed-in account unlocks the roll');
    r = (await signIn(g, '51', 'a1')).r; assert.strictEqual(r.code, 'acc-mid'); assert.strictEqual((await g.accLinkOf('51')).id, 'a2', 'the link stays');
    await g.ctx.storage.put('acclink:51', { id: 'a1', name: 'x' }); assert.strictEqual((await g.act(U('51'), 'join', {})).code, 'acc-mid');
    assert.strictEqual(p.accId, 'a2');
    ok('switching AccSaber accounts works before the start and not during the game');
  }
  {
    // carried over from a BeatLeader sign-up: they keep their spot until the start, then come off unless they signed in
    USERS = { bl1: user('bl1'), bl2: user('bl2') }; ACC = { daily: { bl1: 5, bl2: 5 }, weekly: {} };
    const g = await game({ keep: true, startsAt: clock + 2 * 3600e3 });
    g.state.status = 'finished';
    let r = await g.act(HOST, 'newGame', { signup: true, startsAt: clock + 2 * 3600e3 }); assert(!r.error, r.error);
    assert(g.state.players.d1 && g.state.players.d2 && !g.state.players.d1.accId, 'both still on the list');
    assert(!(g.hostMsgs || []).some((m) => /taken off/.test(m.title)));
    assert(/P1, P2/.test(g.dayPost().text), 'the day-before post names them');
    await signIn(g, '1', 'bl1'); r = await g.act(U('1'), 'join', {}); assert(!r.error, r.error);
    assert.strictEqual(g.state.players.d1.accId, 'bl1'); assert.strictEqual(g.state.order.length, 2);
    assert(!/P1|Accbl1/.test(g.needAccLine()) && /P2/.test(g.needAccLine()));
    clock = g.state.startsAt; await g.catchUp();
    assert.strictEqual(g.state.status, 'running'); assert(g.state.players.d1 && !g.state.players.d2, 'the one who never signed in is off');
    assert(g.hostMsgs.some((m) => /1 player taken off at the start/.test(m.title) && /P2/.test(m.body)));
    await signIn(g, '2', 'bl2'); r = await g.act(U('2'), 'join', {}); assert(!r.error && g.state.players.d2, 'and can still join');
    // the next AccSaber game knows them already; someone who left the clan comes off
    g.state.status = 'finished'; USERS.bl2.clan = null;
    r = await g.act(HOST, 'newGame', { signup: true }); assert(!r.error, r.error);
    assert.strictEqual(g.state.players.d1.checked, 'acc2', 'no second sign-in'); assert(!g.state.players.d2);
    assert(g.meta.signinLog.some((e) => e.id === '2' && e.vet && e.code === 'acc-clan'));
    // a game that starts right away
    g.state.status = 'finished'; E.addPlayer(g.state, { id: 'd9', discordId: '9', name: 'P9', blId: 'bl9' });
    r = await g.act(HOST, 'newGame', {}); assert.strictEqual(g.state.status, 'running');
    assert(g.state.players.d1 && !g.state.players.d9 && !g.state.events.some((e) => e.pid === 'd9'));
    ok('carried-over players keep their spot until the start and sign in with AccSaber only once');
  }
  {
    // GenX going from an AccSaber game to a map game: the BeatLeader checks are the ones from before
    USERS = { a1: user('a1'), bl1: user('bl1') }; BLDISC = { bl1: '1', bl2: '2' }; BLCLAN = { bl1: [85], bl2: [85], bl6: [85] };
    const g = await game({ keep: true });
    await signIn(g, '1', 'bl1'); await g.act(U('1'), 'join', {}); await signIn(g, '61', 'a1'); await g.act(U('61'), 'join', {});
    let r = await g.act(HOST, 'settings', { patch: { accsaber: false } }); assert(!r.error, r.error);
    assert.strictEqual(g.state.players.d1.checked, 'bl'); assert.strictEqual(g.state.players.d2.checked, 'bl');
    assert(g.state.players.d61, 'signed in with AccSaber only: keeps the spot until the start');
    assert.strictEqual(r.accLogin, false);
    assert(/link BeatLeader on the game page to keep their spot: Acca1\./.test(g.needAccLine()), 'the posts name them');
    await g.act(HOST, 'startNow', {}); assert(!g.state.players.d61 && g.state.players.d1 && g.state.players.d2, 'a map game needs BeatLeader');
    r = await g.act(U('61'), 'join', { blId: 'bl6' }); assert.strictEqual(r.code, 'no-link', 'map join as before');
    ok('switching to a map game goes back to the BeatLeader checks');
  }
  {
    // map games ignore all of it, GenX and Beaters, with or without the AccSaber app set
    for (const id of ['app1', '']) {
      BLDISC = { bl3: '3' }; BLCLAN = { bl3: [85] };
      const g = await game({ map: true, env: { ACC_CLIENT_ID: id } }), b = await game({ map: true, beaters: true, env: { ACC_CLIENT_ID: id } });
      let r = await g.act(U('3'), 'join', {}); assert.strictEqual(r.code, 'bl-input');
      r = await g.act(U('3'), 'join', { blId: 'bl3' }); assert(!r.error, r.error);
      assert.deepStrictEqual([g.state.players.d3.blId, g.state.players.d3.checked, 'accId' in g.state.players.d3], ['bl3', 'bl', false]);
      assert.strictEqual((await g.act(U('4'), 'askJoin', { blId: 'bl4' })).code, 'bl-clan');
      r = await b.act(U('8'), 'join', { blId: 'bl8' }); assert(!r.error && !('checked' in b.state.players.d8), 'Beaters: no checks');
      for (const x of [g, b]) { await x.act(HOST, 'startNow', {}); assert.strictEqual(x.state.order.length, 1); assert(!x.needAccLine() && (await x.getState(U('3'), -1)).accLogin === false); }
      assert(/paste your BeatLeader profile/.test(b.pitch(false).fields.find((f) => /How to join/.test(f.name)).value));
    }
    // AccSaber game with no app set: the BeatLeader join, as before
    const o = await game({ env: { ACC_CLIENT_ID: '' } }); BLDISC = { bl5: '5' }; USERS.bl5 = user('bl5');
    const r = await o.act(U('5'), 'join', { blId: 'bl5' }); assert(!r.error && o.state.players.d5.checked === 'acc');
    assert.strictEqual((await call(o, await session(o, '5'), '/api/acc/start', { ret: SITE })).code, 'acc-off');
    const how = (await game()).pitch(false).fields.find((f) => /How to join/.test(f.name)).value;
    assert(/sign in with Discord, sign in with AccSaber/.test(how) && /GenX Clan on AccSaber/.test(how) && !/BeatLeader|ask the host/.test(how), how);
    ok('map games and the BeatLeader fallback are untouched');
  }
  {
    // a sign-in counts even when the join after it never came through, or sign-ups are closed
    USERS = { a1: user('a1'), bl1: user('bl1'), bl2: user('bl2'), bl3: user('bl3') }; ACC = { daily: { bl1: 5, a1: 70, bl2: 1 }, weekly: {} };
    const g = await game({ keep: true });
    await signIn(g, '1', 'a1'); await g.accRefresh({ force: true });   // P1 played as bl1 before
    g.state.signupsClosed = true; let r = (await signIn(g, '2', 'bl2')).r;
    assert(r.seated && g.state.players.d2.accId === 'bl2', 'already on the list: closed sign-ups let the sign-in through');
    await signIn(g, '3', 'bl3'); assert.strictEqual((await g.act(U('3'), 'join', {})).code, 'signups-closed', 'new players still wait');
    await g.act(HOST, 'startNow', {}); const p = g.state.players.d1;
    assert(p && p.accId === 'a1' && g.state.players.d2 && p.acc.cur === 70, 'signed in but not joined yet: keeps the spot, counted as the account they signed in with');
    ACC.daily.bl1 = 9; clock += 4 * 60000; r = await g.act(U('1'), 'verify', {}); assert(!r.result.acc.daily, 'the old profile\'s missions no longer count');
    g.state.status = 'finished'; delete p.accId; r = await g.act(HOST, 'newGame', {}); assert.deepStrictEqual([g.state.status, g.state.players.d1.accId], ['running', 'a1'], 'a game that starts right away knows them too');
    // pressing Start the next game twice while AccSaber answers starts one game
    g.state.status = 'finished'; delete g.state.players.d1.accId; const ur = g.accUser.bind(g); g.accUser = async (id) => { await new Promise((x) => setTimeout(x, 5)); return ur(id); };
    const two = await Promise.all([g.act(HOST, 'newGame', {}), g.act(HOST, 'newGame', {})]); assert.strictEqual(two.filter((x) => x.error).length, 1); g.accUser = ur;
    ok('a finished sign-in keeps the spot even without the join');
  }
  {
    // a switch to an account that can't play changes nothing, now or for the next game
    USERS = { a1: user('a1'), out: user('out', 'other') }; const g = await game();
    await signIn(g, '91', 'a1'); await g.act(U('91'), 'join', {});
    let r = (await signIn(g, '91', 'out')).r; assert(r.code === 'acc-clan' && /still signed up as Acca1/.test(r.error), r.error);
    accSays = [/users/, 503]; assert.strictEqual((await signIn(g, '91', 'out')).r.code, 'acc-down'); accSays = null;
    g.state.status = 'finished'; r = await g.act(HOST, 'newGame', { signup: true });
    assert.deepStrictEqual([g.state.players.d91.accId, g.state.players.d91.checked, (await g.accLinkOf('91')).id], ['a1', 'acc2', 'a1']);
    // closed sign-ups: a switch goes through at once, and a stale link never changes who a listed player is
    USERS.a2 = user('a2'); g.state.signupsClosed = true; r = (await signIn(g, '91', 'a2')).r;
    assert.deepStrictEqual([r.seated, g.state.players.d91.accId, g.state.players.d91.name], [true, 'a2', 'Acca2']);
    await g.ctx.storage.put('acclink:91', { id: 'out', name: 'x' }); g.state.status = 'finished'; await g.act(HOST, 'newGame', { signup: true });
    assert.strictEqual(g.state.players.d91.accId, 'a2');
    // carried over with a profile outside the clan: refused, not linked, and off at the start
    E.addPlayer(g.state, { id: 'd92', discordId: '92', name: 'P92', blId: 'bl92' }); r = (await signIn(g, '92', 'out')).r;
    assert(r.code === 'acc-clan' && !/still signed up/.test(r.error)); await g.ctx.storage.put('acclink:92', { id: 'out', name: 'x' });
    await g.act(HOST, 'startNow', {}); assert(!g.state.players.d92 && g.state.players.d91, 'a stored link outside the clan keeps no spot');
    ok('a failed account switch keeps the good one');
  }
  {
    // things that change while AccSaber answers
    USERS = { a1: user('a1'), a2: user('a2') };
    const g = await game(); await signIn(g, '71', 'a1'); await signIn(g, '72', 'a1');
    const both = await Promise.all([g.act(U('71'), 'join', {}), g.act(U('72'), 'join', {})]);
    assert.deepStrictEqual([both.filter((x) => x.error).map((x) => x.code), g.state.order.length], [['acc-taken'], 1], 'one profile, one token');
    const who = g.state.order[0].slice(1);
    const real = g.accUser.bind(g); g.accUser = async (id) => { const u = await real(id); E.startGame(g.state, clock); return u; };
    assert.strictEqual((await signIn(g, who, 'a2')).r.code, 'acc-changed', 'the start beat the switch'); assert.strictEqual((await g.accLinkOf(who)).id, 'a1'); g.accUser = real;
    assert.strictEqual(g.state.players['d' + who].accId, 'a1');
    // signing in during the check of an old link: the new sign-in stands
    for (const how of ['accVet', 'dropUnlinked']) {
      const k = await game({ keep: true }); USERS.out = user('out', how === 'accVet' ? 'other' : 'genx-clan'); USERS.a3 = user('a3');
      await k.ctx.storage.put('acclink:1', { id: 'out', name: 'x' }); const kr = k.accUser.bind(k); let once = true;
      k.accUser = async (id) => { if (id === 'out' && once) { once = false; assert((await signIn(k, '1', 'a3')).r.seated); } return kr(id); };
      await k[how](); assert(k.state.players.d1 && k.state.players.d1.accId === 'a3', how);
    }
    // running since before the sign-in: the BeatLeader player already in the game holds that profile
    const h = await game({ keep: true }); USERS.bl1 = user('bl1'); E.startGame(h.state, clock); await signIn(h, '77', 'bl1');
    assert.strictEqual((await h.act(U('77'), 'join', {})).code, 'acc-taken');
    ok('joins that race each other or the start stay one profile per token');
  }
  {
    // the finish step stays quiet in games that don't use it; the host sees who sent a link; long name lists fit in a post
    const m = await game({ map: true }), tm = await session(m, '31');
    assert.strictEqual((await call(m, tm, '/api/acc/finish', { state: 'junk' })).code, 'acc-off'); assert.strictEqual((await call(m, tm, '/api/acc/start', { ret: SITE })).code, 'acc-off');
    assert(!(m.meta.signinLog || []).length && !(m.hostMsgs || []).length);
    const g = await game(), t1 = await session(g, '31'), t2 = await session(g, '32'), b = await approve(g, await begin(g, t1), null);
    await call(g, t2, '/api/acc/finish', { code: b.code, state: b.state }); await new Promise((x) => setTimeout(x, 5));
    assert.strictEqual(g.meta.signinLog[0].from, '31'); assert((await call(g, t1, '/api/acc/start', { ret: 'blob:' + SITE })).error);
    for (let i = 0; i < 30; i++) E.addPlayer(g.state, { id: 'd8' + i, discordId: '8' + i, name: '[x](https://evil.test)' + '~'.repeat(40), blId: 'z' + i });
    g.state.startsAt = clock + 3600e3; for (const p of [g.dayPost(), g.hourPost()]) assert(p.text.length < 1500 && !/\]\(/.test(p.text) && /and \d+ more/.test(p.text));
    // requests to the host from before a mode switch wait out of sight, and a host's own join tells nobody
    g.meta.joinAsks = [{ id: '5', game: g.state.id }]; assert.strictEqual(g.joinAsks().length, 0); assert(/AccSaber/.test((await g.act(U('5'), 'askJoin', { blId: 'bl5' })).error));
    ok('no noise from map games, the sender of a bad link is logged, and posts stay short');
  }
  {
    // fixes from the review after the first GenX AccSaber game
    const HOUR = 3600e3, feedOn = (g) => { delete g.discordFeed; delete g.announceStart; g.out = []; g.announcing = () => true; g.discordPost = async (t, l, c, kind) => { g.out.push(kind + ': ' + t + JSON.stringify(c || '')); return { ok: true, status: 200 }; }; g.sendOrKeep = async (t, l, c, kind) => { g.out.push(kind + ': ' + t + JSON.stringify(c || '')); }; };
    const kinds = (g) => g.out.map((p) => p.split(':')[0]);
    clock = Date.UTC(2026, 11, 29, 18);
    // a short first day gives nobody a free roll
    USERS = { s1: user('s1') }; ACC = { daily: { s1: 5 }, weekly: {} };
    let g = await game(); await signIn(g, '81', 's1'); await g.act(U('81'), 'join', {}); await g.act(U('81'), 'route', { route: 'longer' });
    let r = await g.act(HOST, 'startNow', {}); assert(!r.error); clock = g.meta.nextCutoff; await g.alarm(); clock += 60e3; await g.alarm();
    assert(g.state.day === 2 && !g.state.players.d81.extraRoll && !E.canRoll(g.state, 'd81').ok, 'day 1 was 10 hours: no free roll');
    // the start can't be moved past the end, and Start now can't start a game that's about to end
    g = await game(); g.state.startsAt = clock + 24 * HOUR; g.state.endsAt = clock + 72 * HOUR;
    assert(/ends before/.test((await g.act(HOST, 'schedule', { startsAt: clock + 120 * HOUR })).error)); assert.strictEqual(g.state.startsAt, clock + 24 * HOUR);
    g.state.startsAt = null; g.state.endsAt = clock - HOUR; assert(/end time/.test((await g.act(HOST, 'startNow', {})).error)); assert.strictEqual(g.state.status, 'signup');
    // starting the next game right away reads the counts, starts properly and posts
    USERS = { s2: user('s2') }; ACC = { daily: { s2: 5 }, weekly: { s2: 1 } }; g = await game(); await signIn(g, '82', 's2'); await g.act(U('82'), 'join', {});
    g.state.status = 'finished'; feedOn(g); g.meta.feed = { game: g.state.id, ev: 0 }; clock += 4 * 60e3; const rf = g.accRefresh; g.accRefresh = async (o) => { await g.discordFeed(); return rf.call(g, o); };   // the alarm comes by meanwhile
    r = await g.act(HOST, 'newGame', {}); g.accRefresh = rf; assert(!r.error, r.error);
    let p = g.state.players.d82; assert(g.state.status === 'running' && p.acc.base === 5 && g.meta.nextCutoff > clock, 'counts read at the start');
    assert.deepStrictEqual(kinds(g), ['start']); assert(/1 not picked yet/.test(g.out[0]), g.out[0]);
    ACC.daily.s2 = 6; clock += 4 * 60e3; g.accAt = 0; g.accOwnAt = {}; await g.act(U('82'), 'verify', {}); assert(E.accDaily(g.state, p), 'an early daily counts');
    // one join post when the reveal is close to the start; a postponed start gets its countdown posts again
    g = await game({ startsAt: clock + 3 * HOUR }); g.meta.feed = { game: 'old' }; E.hide(g.state, true, null); feedOn(g); await g.discordFeed(); assert.deepStrictEqual(kinds(g), []);
    await g.act(HOST, 'hide', { on: false }); await g.discordFeed(); assert.deepStrictEqual(kinds(g), ['signups'], 'no second join post beside it');
    clock += 2.5 * HOUR; await g.discordFeed(); assert.deepStrictEqual(kinds(g), ['signups', 'hour']);
    r = await g.act(HOST, 'schedule', { startsAt: clock + 72 * HOUR }); assert(!r.error, r.error); clock += 50 * HOUR; await g.discordFeed(); clock += 21.5 * HOUR; await g.discordFeed();
    assert.deepStrictEqual(kinds(g), ['signups', 'hour', 'day', 'hour'], 'the new time gets its own');
    g = await game({ startsAt: clock + 20 * HOUR }); feedOn(g); g.meta.feed = null; await g.discordFeed(); await g.discordFeed(); assert.deepStrictEqual(kinds(g), ['day']);
    await g.act(HOST, 'schedule', { startsAt: clock + 72 * HOUR }); r = await g.act(HOST, 'undo', {}); assert(!r.error, r.error); await g.discordFeed(); assert.deepStrictEqual(kinds(g), ['day'], 'an undo does not post it again');
    // a start at the Monday reset that runs a moment early is already the new AccSaber week
    clock = Date.UTC(2027, 0, 3, 20); USERS = { s3: user('s3') }; ACC = { daily: { s3: 5 }, weekly: { s3: 1 } }; const mon = Date.UTC(2027, 0, 4, 4);
    g = await game({ startsAt: mon }); await signIn(g, '83', 's3'); await g.act(U('83'), 'join', {}); g.accAt = 0; await g.accRefresh({ force: true }); ACC.weekly.s3 = 2; clock = mon - 500; await g.catchUp(clock);
    assert(g.state.status === 'running' && !g.state.players.d83.accBonus, 'last week\'s weekly gives no bonus');
    // moved onto the exit by the host: finished, not stuck needing a 0
    p = g.state.players.d83; E.chooseRoute(g.state, 'd83', 'longer'); g.state.settings.exactRoll = true; r = await g.act(HOST, 'setpos', { pid: 'd83', pos: E.exitIndex(g.state, p) }); assert(p.finished && p.finished.place === 1, JSON.stringify(r.error));
    ok('starting, scheduling and host moves: no free rolls, no instant endings, no doubled posts');

    // a Discord sign-in lasts 14 days, and the 60-day ones from before are asked to sign in again
    { const env = { SESSION_SECRET: 's3cret', ALLOWED_ORIGINS: SITE, CLANS: { genx: { name: 'GenX', game: 'main' } }, GAME: { idFromName: (n) => n, get: () => ({ getState: async () => ({ mine: true }) }) } };
      const { createHmac } = await import('node:crypto'), tokenFor = (days, d = 14) => { const b = Buffer.from(JSON.stringify({ id: '7', name: 'P', clans: ['genx'], ...(d ? { d } : {}), exp: clock + days * 24 * HOUR })).toString('base64url'); return b + '.' + createHmac('sha256', 's3cret').update(b).digest('base64url'); };
      const who = async (days, d) => (await W.fetch(new Request('https://game.test/api/state?clan=genx', { headers: { authorization: 'Bearer ' + tokenFor(days, d) } }), env, { waitUntil() {} })).status;
      assert.strictEqual(await who(14), 200); assert.strictEqual(await who(50, 0), 403); assert.strictEqual(await who(3, 0), 403, 'nor in its last days'); assert.strictEqual(await who(-1), 403); }

    // notifications: size limits, and nobody can push others off the list
    g = await game(); g.pushKeys = () => ({}); const sub = (n, more = {}) => ({ subscription: { endpoint: 'https://push.test/' + n, keys: { p256dh: 'k', auth: 'a', ...more } } });
    assert(!(await g.pushOp(U('90'), 'subscribe', sub('host'))).error);
    assert((await g.pushOp(U('91'), 'subscribe', sub('x', { p256dh: 'x'.repeat(5000) }))).error && (await g.pushOp(U('91'), 'subscribe', sub('y'.repeat(3000)))).error && (await g.pushOp(U('91'), 'subscribe', sub('z', { auth: {} }))).error);
    assert.strictEqual(g.meta.push.length, 1, 'nothing oversized is kept');
    for (let i = 0; i < 120; i++) await g.pushOp(U('91'), 'subscribe', sub('n' + i));
    assert(g.meta.push.some((x) => x.uid === '90') && g.meta.push.filter((x) => x.uid === '91').length === 8 && g.meta.push.some((x) => /n119$/.test(x.endpoint)), 'eight devices each, the newest');
    // a hidden game's push doesn't show the secret theme, and an action still under way when it's hidden sends no board
    g.state.startsAt = null; await signIn(g, '92', 's3'); const slow = g.accCheck; g.accCheck = async (...x) => { E.hide(g.state, true, null); return slow.apply(g, x); };
    r = await g.act(U('92'), 'join', {}); assert(!r.state && r.code === 'hidden', JSON.stringify(Object.keys(r))); g.accCheck = slow;
    // one person's failures can't push everyone else's out of the log
    g.meta.signinLog = []; await g.logSignin({ id: '5', name: 'A', code: 'acc-clan' }); for (let i = 0; i < 130; i++) await g.logSignin({ id: '6', name: 'B', code: 'acc-state' });
    assert(g.meta.signinLog.filter((x) => x.id === '6').length === 20 && g.meta.signinLog.some((x) => x.id === '5'));
    ok('notification list, hidden boards and the sign-in log hold up against one bad player');

    // an AccSaber-only player carried into a map game can ask the host to keep their spot
    g = await game({ map: true }); g.joinRule = () => 'bl'; E.addPlayer(g.state, { id: 'd95', discordId: '95', name: 'Acc only', accId: 'a95' }); E.chooseRoute(g.state, 'd95', 'riskier');
    g.blPlayer = async () => ({ id: 'bl95', name: 'Acc only', discord: '', clans: [] }); g.clanErr = async () => null; g.state.signupsClosed = true;   // their spot is theirs, closed or not
    r = await g.act(U('95'), 'askJoin', { blId: 'bl95' }); assert(!r.error, r.error); r = await g.act(HOST, 'approveJoin', { id: '95' }); assert(!r.error, r.error);
    p = g.state.players.d95; assert(p.blId === 'bl95' && p.manual && p.route === 'riskier' && !g.unlinked(p)); assert(/already in/.test((await g.act(U('95'), 'askJoin', { blId: 'bl95' })).error));
    // only web links are kept with a run, and a name can't turn into a link in a post
    p.tasks = [{ id: 't1', bsr: ['1a'] }, { id: 't2', bsr: ['1a'] }, { id: 't3', bsr: ['1a'] }];
    await g.act(U('95'), 'claim', { task: 't1', url: 'javascript:alert(1)//https://x.y/' }); await g.act(U('95'), 'claim', { task: 't2', url: 'replay.beatleader.com?scoreId=7' }); await g.act(U('95'), 'claim', { task: 't3', url: 'here: https://replay.beatleader.com/?scoreId=1 ok' });
    assert.deepStrictEqual(p.claims.map((c) => c.url), ['https://x.y/', 'https://replay.beatleader.com?scoreId=7', 'https://replay.beatleader.com/?scoreId=1']);
    p.name = '[Free](https://evil.test)'; g.state.status = 'running'; g.state.settings.oneFinishPerDay = false; feedOn(g); g.meta.feed = null; await g.discordFeed(); p.pos = E.exitIndex(g.state, p) - 1; p.tasks = []; E.setPosition(g.state, 'd95', p.pos + 1); await g.discordFeed();
    assert(g.out.length && !g.out.some((x) => /[^\\]\]\(https/.test(x.split('{')[0])), g.out.join('\n'));
    ok('keeping a spot by asking the host, and safe links');
  }
  globalThis.fetch = base;
}
console.log('worker timing tests passed');
