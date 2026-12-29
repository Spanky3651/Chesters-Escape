// node tests/seen.test.js  - the page side of "seen once" flags kept on the account (store.js): what a load takes from
// the account, what goes up, first-visit marks staying on the device, and repeat sends skipped. Runs last: it fakes
// the browser globals.
const assert = require('assert');
const mem = {};
global.localStorage = { get length() { return Object.keys(mem).length; }, key: (i) => Object.keys(mem)[i], getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
global.location = { hash: '', search: '', pathname: '/', hostname: 'beatsabergames.com', protocol: 'https:', origin: 'https://beatsabergames.com' };
global.history = { replaceState() {} };
require('../docs/js/engine.js'); require('../docs/js/content.js');
require('../docs/js/store.js');
const sent = [];
global.fetch = async (url, o) => { sent.push({ url, flags: JSON.parse(o.body).flags, o }); return { ok: true, json: async () => ({}) }; };
const S = new global.CGStore.LiveStore('https://api.test', { pid: 'd1', access: 'ok' });
S.state = { id: 'g1' };
const seen = (id, at) => JSON.stringify({ id, at, day: 2, place: 3 });
mem['cg.seen.g1'] = seen(10, 1); mem['cg.finale.g1'] = '1'; mem['cg.seenHow'] = '1';
mem['cg.token'] = 'secret'; mem['cg.seen.g0'] = seen(99, 1);            // sign-in and another game: never sent
mem['cg.rev.g1'] = '{"id":7,"imp":0}'; S.seenBase('cg.rev.g1', true);  // a first-visit mark on this device
S._takeSeen({ 'cg.seen.g1': seen(30, 5), 'cg.badges.g1.d1': '["a"]', 'cg.seen.g9': seen(1, 1) });
assert.strictEqual(JSON.parse(mem['cg.seen.g1']).id, 30, 'the account copy has seen more: taken');
assert.strictEqual(mem['cg.badges.g1.d1'], '["a"]');
assert.strictEqual(mem['cg.seen.g9'], undefined, "another game's key is left on the account");
assert.deepStrictEqual(Object.keys(S._seenOut).sort(), ['cg.finale.g1', 'cg.seenHow'], 'only what the account lacks goes up, never a first-visit mark');
S.shareSeen('cg.rev.g1'); S.shareSeen('cg.token'); S.shareSeen('cg.seen.g1', true);
assert.strictEqual(sent.length, 1);
assert(sent[0].url.endsWith('/api/seen') && sent[0].o.keepalive && sent[0].o.method === 'POST');
assert.deepStrictEqual(Object.keys(sent[0].flags).sort(), ['cg.finale.g1', 'cg.seen.g1', 'cg.seenHow']);
assert(!JSON.stringify(sent.map((x) => x.flags)).includes('secret'), 'the sign-in token is never a flag');
// a real reveal on this device: the mark is shared from then on
S.seenBase('cg.rev.g1', false); S.shareSeen('cg.rev.g1', true);
assert.deepStrictEqual(Object.keys(sent[1].flags), ['cg.rev.g1']);
// hiding the tab again with no new events doesn't send; a new event does
mem['cg.seen.g1'] = seen(30, 999); S.shareSeen('cg.seen.g1', true);
assert.strictEqual(sent.length, 2, 'nothing new: not sent again');
mem['cg.seen.g1'] = seen(31, 1000); S.shareSeen('cg.seen.g1', true);
assert.strictEqual(sent.length, 3); assert.strictEqual(JSON.parse(sent[2].flags['cg.seen.g1']).id, 31);
// junk from the account never breaks the load
assert.doesNotThrow(() => S._takeSeen({ 'cg.rev.g1': '{', 'cg.seen.g1': 5 }));
clearTimeout(S._seenT); S._seenOut = {};
console.log('seen flags page side ok');
// Discord sign-in coming back in the address: taken when this browser started it (or it's the same player), otherwise only
// if the player says yes, so a link from someone else can't quietly sign them in as that person.
(async () => {
  const tok = (id, name) => Buffer.from(JSON.stringify({ id, name, d: 14 })).toString('base64url') + '.sig', asked = [];
  let yes = false; global.confirm = (m) => { asked.push(m); return yes; };
  global.CGConfig = { api: 'https://api.test' }; global.fetch = async () => ({ ok: true, json: async () => ({ live: true, access: 'signin' }) });
  const back = async (t) => { global.location.hash = '#token=' + encodeURIComponent(t); await global.CGStore.detect(); return mem['cg.token']; };
  delete mem['cg.token']; mem['cg.login'] = String(Date.now());
  assert.strictEqual(await back(tok('1', 'Me')), tok('1', 'Me'), 'started here: signed in'); assert(!('cg.login' in mem), 'good once');
  assert.strictEqual(await back(tok('1', 'Fake')), tok('1', 'Me'), 'same player: no question, and a made-up link does not replace a good sign-in'); assert.strictEqual(asked.length, 0);
  mem['cg.token'] = Buffer.from(JSON.stringify({ id: '1', d: 14, exp: 5 })).toString('base64url') + '.sig'; yes = true;
  assert.strictEqual(await back(tok('1', 'Me')), tok('1', 'Me'), 'an expired one is replaced, after asking'); assert.strictEqual(asked.length, 1);
  mem['cg.token'] = Buffer.from(JSON.stringify({ id: '1', exp: Date.now() + 9e8 })).toString('base64url') + '.sig'; assert.strictEqual(await back(tok('1', 'Me')), tok('1', 'Me'), 'so is a 60-day one the server refuses'); asked.length = 0; yes = false;
  assert.strictEqual(await back(tok('666', 'Zoë')), tok('1', 'Me'), 'a link from someone else, turned down: still me');
  assert(asked.length === 1 && asked[0].includes('Zoë'), 'the question names the account');
  delete mem['cg.token']; assert.strictEqual(await back(tok('666', 'Them')), undefined, 'signed out: asked too');
  mem['cg.login'] = String(Date.now() - 16 * 60000); await back(tok('666', 'Them')); assert.strictEqual(asked.length, 3, 'an old start does not count');
  yes = true; assert.strictEqual(await back(tok('2', 'Phone')), tok('2', 'Phone'), 'said yes: signed in');
  assert.strictEqual(await back('junk'), tok('2', 'Phone'), 'junk is ignored');
  console.log('sign-in links page side ok');
})().catch((e) => { console.error(e); process.exit(1); });
