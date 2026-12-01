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
