/*
 * Chester's Escape - game server (Cloudflare Worker + one Durable Object per game).
 *
 * The page lives on GitHub Pages; this Worker holds the shared game state.
 * Each clan (a Discord server) has its own game. Sign-in records which clan servers a
 * player is in; people in more than one pick which game to open.
 *   - Discord sign-in (so a roll can only be made by its own player)
 *   - rolls on the server with crypto randomness
 *   - BeatLeader checks on the server (no relay needed here)
 *   - AccSaber sign-in for AccSaber games (proves which AccSaber player someone is)
 *   - the day turns over by itself at the cutoff, and open maps get re-checked every 15 minutes
 *   - hosts can get push notifications when someone is waiting to get in or asks for a run approval
 *
 * The rules are the exact same engine the page uses (docs/js/engine.js).
 */
import { DurableObject } from 'cloudflare:workers';
import '../../docs/js/content.js';
import '../../docs/js/engine.js';
import { sendPush } from './push.js';

const E = globalThis.CGEngine;
const C = globalThis.CGContent;
const CHECK_EVERY = 15 * 60 * 1000;
const HOUR = 3600000, DAY = 86400000;
// How long a Discord sign-in lasts. Which clan servers a player is in is read when they sign in, so this is also how
// long someone who left or was removed from a server can keep playing.
const SESSION_DAYS = 14;
// Discord posts the host can switch on: countdowns and the start/end, then game moments.
const POST_KINDS = ['signups', 'day', 'hour', 'start', 'lastcall', 'end', 'escape', 'leader', 'setback', 'big', 'gate', 'race'];
const MOMENT_CAP = 8, MOMENT_GAP = 2 * HOUR, SETBACK = 5, BIG_ACC = 0.95, UNDO_KEEP = 5;
function later(r) { return r === 'nobudget' || r === 'later'; }   // a Discord post to try again next run
function md(t) { return String(t || '').replace(/([*_~`|>\\[\]])/g, '\\$1'); }
// The board's player colors (same list as docs/js/render.js), so a clear's card matches the player's token.
const COLORS = ['#f2a33a', '#3fd04a', '#4cc9f0', '#f72585', '#b388ff', '#ffd166', '#ff6b6b', '#06d6a0', '#8ecae6', '#e9c46a', '#ff9f1c', '#c77dff'];
// A link a player typed, kept only when it's a web address (https:// is added when they left it off).
function webLink(v) { const t = String(v || '').trim().slice(0, 300), m = t.match(/https?:\/\/[^\s<>"]+/i); return m ? m[0] : /^[\w-]+(\.[\w-]+)+([\/?#][^\s]*)?$/.test(t) ? 'https://' + t : ''; }
function diffName(d, mode) { return E.diffLabel(d, mode); }
// One BeatLeader score row, cut down to what the game reads. A run's mode (Standard, Lawless, OneSaber) is its leaderboard's modeName.
function blScore(x) {
  const lb = x.leaderboard || {}, d = lb.difficulty || {};
  return { id: x.id, hash: String((lb.song || {}).hash || '').toUpperCase(), time: parseInt(x.timeset, 10) || x.timepost || 0, diff: d.difficultyName || '', mode: d.modeName || 'Standard', acc: x.accuracy || 0, mods: x.modifiers || '' };
}
function sec(ms) { return Math.round(ms / 1000); }
function plural(k, w) { return k + ' ' + w + (k === 1 ? '' : 's'); }
function ordinal(n) { const v = n % 100; return n + (v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); }
const VISIT_GAP = 10 * 60 * 1000;   // a return within this long continues the same visit
const SIGNIN_LOG_MAX = 100, SIGNIN_ALERT_GAP = 10 * 60 * 1000;   // sign-in problems kept per game; one alert per player and reason in this window
function coded(msg, code) { const e = new Error(msg); e.code = code; return e; }

// ---------------------------------------------------------------------------
// Sign-in problems, in plain words, for the host's push and the Host tools log. Every place sign-in can fail has a code:
//   the Discord step:  discord-error, discord-token, discord-profile, discord-servers, no-clan-server, server-error
//   the join checks:   no-access, signups-closed, game-over, bl-input, bl-notfound, bl-down, no-link, other-discord,
//                      bl-clan, acc-down, acc-no-profile, acc-clan, profile-taken
//   the AccSaber step: acc-error, acc-token, acc-state, acc-other, acc-mid, acc-taken
// what: a short phrase for the push and the log's headline. why: what went wrong. fix: what the player does about it ('' when only the host can help).
function signinText(code, x = {}) {
  const bl = x.blClan || 'the clan', acc = x.accClan || 'the clan', err = x.err ? ' (' + x.err + ')' : '';
  switch (code) {
    case 'discord-error': return { what: 'Discord stopped the sign-in' + err, why: 'Discord sent the player back with an error before the sign-in finished' + err + '.', fix: 'Try signing in again. If it keeps happening to different people, check the Discord app settings.' };
    case 'discord-token': return { what: 'Discord would not finish the sign-in' + err, why: 'Discord refused to trade the sign-in code for access' + err + '. This usually means the Discord page was reloaded or sat too long, so the code was already used. If it happens to everyone, the Discord app secret or redirect address is wrong.', fix: 'Go back to the game and press Sign in with Discord again, without reloading the Discord page.' };
    case 'discord-profile': return { what: 'Discord did not share the account', why: 'The sign-in worked but Discord did not return the account name and id.', fix: 'Try again in a minute.' };
    case 'discord-servers': return { what: 'Could not read their Discord servers', why: 'Discord would not list the servers the player is in, so the game could not tell which clan they belong to. They were shown the "Discord didn\'t share your servers" page with a Try again button.', fix: 'Try signing in again in a minute.' };
    case 'no-clan-server': return { what: 'Not in a clan Discord server', why: 'The player signed in but is in none of the Discord servers that have a game here.', fix: "Join the clan's Discord server, then press Check again on the site." };
    case 'server-error': return { what: 'Sign-in hit a server error' + err, why: 'Something unexpected went wrong on the game server during sign-in' + err + '.', fix: 'Try again. If it keeps happening, look at the game server logs.' };
    case 'no-access': return { what: 'Tried to join but is not allowed in yet', why: 'Who can play is set to invite-only and the host has not let this player in.', fix: '' };
    case 'signups-closed': return { what: 'Tried to join after sign-ups closed', why: 'Sign-ups are closed until the game starts.', fix: 'If they should still get in, the host can open sign-ups again in the Game tab.' };
    case 'game-over': return { what: 'Tried to join a finished game', why: 'The game is over, so nobody can join it.', fix: 'They can join the next game when its sign-ups open.' };
    case 'bl-input': return { what: 'No BeatLeader profile entered', why: 'The BeatLeader profile link or ID was empty or could not be read.', fix: 'Paste the link from their BeatLeader profile page (beatleader.com/u/...).' };
    case 'bl-notfound': return { what: 'BeatLeader profile not found', why: 'BeatLeader has no player with the profile link or ID they entered.', fix: 'Check the link or ID. It is the number at the end of their beatleader.com/u/ address.' };
    case 'bl-down': return { what: 'BeatLeader did not answer', why: 'BeatLeader could not be reached when they tried to join.', fix: 'Try again in a minute.' };
    case 'no-link': return { what: 'No Discord linked on BeatLeader', why: "Their BeatLeader profile has no Discord account linked, so the game can't tell the profile is theirs.", fix: 'Link Discord on BeatLeader (beatleader.com, Settings, Socials) and join again. Or they can press Ask the host instead, and you let them in from Needs you.' };
    case 'other-discord': return { what: 'BeatLeader is linked to a different Discord', why: 'Their BeatLeader profile is linked to a different Discord account than the one they signed in with.', fix: 'Sign in with the Discord account that is linked on BeatLeader, or link this one instead. The host cannot let them in with this profile.' };
    case 'bl-clan': return { what: 'Not in ' + bl + ' on BeatLeader', why: 'This game needs the ' + bl + ' clan on BeatLeader and their profile does not have it.', fix: 'Add ' + bl + ' as one of their clans on beatleader.com, then join again.' };
    case 'acc-down': return { what: 'AccSaber did not answer', why: 'AccSaber could not be reached when they tried to join.', fix: 'Try again in a minute.' };
    case 'acc-no-profile': return { what: 'No AccSaber profile', why: 'AccSaber has no player profile for their account yet.', fix: 'Set up their profile on accsaber.com, then join again.' };
    case 'acc-clan': return { what: 'Not in the ' + acc + ' on AccSaber', why: 'This game needs the ' + acc + ' on AccSaber and their AccSaber profile is in a different clan or none.', fix: 'Join the clan on accsaber.com, then join again.' };
    case 'profile-taken': return { what: 'BeatLeader profile already in the game', why: 'That BeatLeader profile is already signed up under another Discord account.', fix: 'Sign in with the Discord account that signed up with it. If it is a second account of theirs, remove the old sign-up in the Players tab.' };
    case 'acc-error': return { what: 'AccSaber stopped the sign-in' + err, why: 'AccSaber sent the player back with an error before the sign-in finished' + err + '.', fix: 'Press Sign in with AccSaber again. If it keeps happening to different people, check the AccSaber app settings.' };
    case 'acc-token': return { what: 'AccSaber would not finish the sign-in', why: 'AccSaber refused to trade the sign-in code. This usually means the page was reloaded, so the code was already used. If it happens to everyone, the AccSaber app ID, secret or redirect address is wrong.', fix: 'Press Sign in with AccSaber again.' };
    case 'acc-state': return { what: 'AccSaber sign-in expired', why: 'They took longer than 10 minutes on the AccSaber page, or opened an old sign-in link.', fix: 'Press Sign in with AccSaber again.' };
    case 'acc-other': return { what: 'AccSaber sign-in started by someone else', why: 'The AccSaber sign-in they finished was started from a different Discord account, so it was not linked to anyone. Someone may have sent them their own sign-in link.', fix: 'Press Sign in with AccSaber on the game page while signed in with their own Discord.' };
    case 'acc-mid': return { what: 'Tried to switch AccSaber accounts mid-game', why: 'They are already playing this game with a different AccSaber account, and switching would mix up their mission counts.', fix: 'They can switch before the next game starts.' };
    case 'acc-taken': return { what: 'AccSaber profile already in the game', why: 'That AccSaber profile is already signed up under another Discord account.', fix: 'Sign in with the Discord account that signed up with it. If it is a second account of theirs, remove the old sign-up in the Players tab.' };
    default: return { what: 'Could not sign in', why: 'The game server turned them away.', fix: '' };
  }
}
// Errors worth showing the host: plain letters and punctuation only, short, and never the OAuth code or a secret.
function plainErr(v, max, hide) {
  let t = String(v == null ? '' : v);
  for (const h of [].concat(hide || [])) if (h) t = t.split(String(h)).join('(hidden)');
  return t.replace(/[^A-Za-z0-9 _.,:;()'-]/g, '').slice(0, max || 80).trim();
}
// Text from outside (a city, a network name, what a player typed) for the host's log: no control characters, one line, short.
function cleanText(v, max) { return String(v == null ? '' : v).slice(0, (max || 60) * 4).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 60); }
// A short browser and device name from the user-agent, e.g. "Chrome on Windows" or "Quest Browser".
function deviceOf(ua) {
  ua = String(ua || '');
  if (!ua) return '';
  if (/OculusBrowser|Quest/.test(ua)) return 'Quest Browser';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /discord\//i.test(ua) ? 'Discord app' : /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return br && os ? br + ' on ' + os : br || os || 'Other browser';
}
// An IPv4 or IPv6 address as given, or '' for anything else.
function ipOf(v) { v = String(v == null ? '' : v).trim(); return /^(\d{1,3}\.){3}\d{1,3}$/.test(v) || (v.includes(':') && /^[0-9A-Fa-f:.]{2,45}$/.test(v)) ? v : ''; }
// Where a sign-in problem came from, for the host's log only (never in a push): IP, network, place and browser.
function netOf(req) {
  if (!req || !req.headers) return {};
  const cf = req.cf || {};
  return {
    ip: ipOf(req.headers.get('cf-connecting-ip')),
    isp: cleanText(cf.asOrganization, 60),
    loc: [cf.city, cf.region, cf.country].map((x) => cleanText(x, 40)).filter(Boolean).join(', '),
    dev: deviceOf(req.headers.get('user-agent'))
  };
}
// Join errors worth logging for the host: the ones the player can fix, or the host may want to know about.
const SIGNIN_JOIN_CODES = new Set(['no-access', 'signups-closed', 'game-over', 'bl-input', 'bl-notfound', 'bl-down', 'no-link', 'other-discord', 'bl-clan', 'acc-down', 'acc-no-profile', 'acc-clan', 'profile-taken', 'acc-mid', 'acc-taken']);

// ---------------------------------------------------------------------------
// helpers
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uText = (s) => b64u(enc.encode(s));
const unb64u = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))); };

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function sign(env, payload) { const body = b64uText(JSON.stringify(payload)); return body + '.' + (await hmac(env.SESSION_SECRET, body)); }
async function verify(env, token) {
  if (!token || token.indexOf('.') < 0 || !env.SESSION_SECRET) return null;
  const [body, sig] = token.split('.');
  if ((await hmac(env.SESSION_SECRET, body)) !== sig) return null;
  try { const p = JSON.parse(unb64u(body)); if (p.exp && p.exp < Date.now()) return null; return p; } catch { return null; }
}

function origins(env) { return String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean); }
function cors(env, req) {
  const o = req.headers.get('origin');
  const ok = o && origins(env).includes(o);
  return {
    'access-control-allow-origin': ok ? o : origins(env)[0] || '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin'
  };
}
function json(env, req, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors(env, req) } });
}
// A time zone name the runtime knows (e.g. America/Los_Angeles), or null.
function validZone(tz) { try { if (!tz) return null; new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }); return String(tz).slice(0, 64); } catch { return null; } }
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
function hosts(env, clan) { return [...list(env.HOSTS), ...((clan && clan.hosts) || [])]; }

// The clans, from the CLANS setting in wrangler.toml. Each one:
//   name, guild (Discord server ID, empty = anyone), game (stored game name, defaults to the id),
//   order (position on the switcher), theme (for a brand-new game), hosts (extra host IDs), webhook (name of the secret holding the
//   channel webhook), announce ("1" posts the start and end messages, or just "start" or "end"). The host can switch them in Host tools.
//   chat ("off" when players can't post in the game's channel: no "brag about it" card on the page).
// Without CLANS it falls back to one clan built from GUILD_ID, stored as the "main" game.
function clans(env) {
  let c = env.CLANS;
  if (typeof c === 'string') { try { c = JSON.parse(c); } catch { c = null; } }
  if (c && typeof c === 'object' && !Array.isArray(c)) c = Object.entries(c).map(([id, v]) => ({ id, ...v }));
  // Cloudflare may hand the table back in any key order, so "order" sets the switcher order.
  if (Array.isArray(c)) c = c.slice().sort((a, b) => (Number(a.order) || 99) - (Number(b.order) || 99));
  if (!Array.isArray(c) || !c.length) c = [{ id: 'main', name: 'Clan', guild: env.GUILD_ID || '', game: 'main' }];
  return c.map((x) => ({
    id: String(x.id), name: String(x.name || x.id), guild: String(x.guild || ''), game: String(x.game || x.id),
    theme: C.themes[x.theme] ? x.theme : (C.themes[env.THEME] ? env.THEME : 'cemetery'),
    hosts: list(x.hosts), webhook: String(x.webhook || 'DISCORD_WEBHOOK_URL'),
    announce: String(x.announce != null ? x.announce : env.ANNOUNCE_DAYS || '0'), icon: String(x.icon || ''),
    color: /^#[0-9a-f]{6}$/i.test(String(x.color || '')) ? String(x.color) : '',   // the switcher animation's color for this server
    maps: C.mapSets[x.maps] ? String(x.maps) : '',
    accClan: String(x.accClan || ''), accClanName: String(x.accClanName || x.accClan || ''),
    blClan: String(x.blClan || ''), blClanName: String(x.blClanName || x.blClan || ''),
    chat: String(x.chat || '') === 'off' ? 'off' : ''   // "off": players can't post in the game's channel, so no "brag about it" card
  }));
}
// The game page link for a clan, so notifications and Discord posts open the right game.
// Which songs a clan's board uses: the theme's own map set, else the clan's, else the original.
function mapSetFor(clan, themeId) { const t = C.themes[themeId] || {}; return (C.mapSets[t.mapSet] && t.mapSet) || (clan && clan.maps) || ''; }
// src tags the link for GoatCounter: 'discord' for bot posts, 'push' for notifications.
function pageFor(env, clan, hash, src) {
  const base = env.GAME_PAGE || '';
  if (!base) return '';
  const q = [];
  if (clans(env).length > 1 && clan) q.push('clan=' + encodeURIComponent(clan.id));
  if (src) q.push('utm_source=' + src + (src === 'discord' ? '&utm_medium=bot' : ''));
  return base + (q.length ? (base.includes('?') ? '&' : '?') + q.join('&') : '') + (hash || '');
}
function rng() { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; }

// The signed-in player and the clan game this request is for (?clan=, else their first clan).
// Sessions from before clans existed carry no clan list, so those players sign in once more.
async function userFrom(env, req, url) {
  const h = req.headers.get('authorization') || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  const u = await verify(env, tok);
  if (!u || !Array.isArray(u.clans)) return null;
  if (u.d !== SESSION_DAYS) return null;   // from when sign-ins lasted longer (60 days, no d): sign in once more
  const mine = clans(env).filter((c) => !c.guild || u.clans.includes(c.id));
  if (!mine.length) return null;
  const want = url.searchParams.get('clan');
  const clan = mine.find((c) => c.id === want) || mine[0];
  return { id: u.id, name: u.name, handle: u.un || '', avatar: u.avatar, clan, clans: mine.map((c) => ({ id: c.id, name: c.name, icon: (u.icons && u.icons[c.id]) || c.icon, color: c.color })), isHost: hosts(env, clan).includes(u.id) };
}

function gameStub(env, clan) { return env.GAME.get(env.GAME.idFromName(clan.game)); }

// ---------------------------------------------------------------------------
// Discord sign-in
async function authLogin(env, req, url) {
  const ret = url.searchParams.get('return') || env.GAME_PAGE || '';
  let retOrigin = '', back = '';
  // Without the part after #: a sign-in in there would be read before the real one.
  try { const u = new URL(ret); retOrigin = u.origin; back = u.origin + u.pathname + u.search; } catch { /* bad url */ }
  if (!origins(env).includes(retOrigin)) return new Response('That return address is not allowed.', { status: 400 });
  // The game the page was on (if it said), so a sign-in problem can be filed under the right game.
  const want = url.searchParams.get('clan') || '';
  const state = await sign(env, { r: back, n: crypto.randomUUID(), c: clans(env).some((c) => c.id === want) ? want : '', exp: Date.now() + 10 * 60 * 1000 });
  const q = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: url.origin + '/auth/callback',
    scope: clans(env).some((c) => c.guild) ? 'identify guilds' : 'identify', state, prompt: 'none'
  });
  return Response.redirect('https://discord.com/oauth2/authorize?' + q, 302);
}

// Tell the hosts about a sign-in that failed before any game was involved (the Discord step, or being in no clan server).
// The page says which game the player was heading for when it knows; otherwise every game's log gets it and a host who
// is on more than one game is pushed once. Never throws: a problem with the log must not break sign-in.
function reportSignin(env, ctx, e) {
  const run = async () => {
    try {
      const all = clans(env), hint = all.find((c) => c.id === e.clan), already = [];
      for (const c of hint ? [hint] : all) {
        try {
          const r = await gameStub(env, c).signinFail({ ...e, clan: c.id, anyGame: !hint, already });
          if (r && Array.isArray(r.pushed)) already.push(...r.pushed);
        } catch { /* one game's log failing must not stop the others */ }
      }
    } catch { /* never break sign-in */ }
  };
  if (ctx && ctx.waitUntil) { ctx.waitUntil(run()); return Promise.resolve(); }
  return run();
}

async function authCallback(env, req, url, ctx) {
  const st = await verify(env, url.searchParams.get('state') || '');
  // A sign-in link we can't verify is not logged: anyone can send one, so it can't be told from random traffic.
  if (!st) return new Response('Sign-in expired. Go back to the game and try again.', { status: 400 });
  const code = url.searchParams.get('code');
  const who = {};   // what we know about the player so far (never the code or a token)
  const fail = (c, extra) => reportSignin(env, ctx, { ...who, ...netOf(req), code: c, clan: st.c || '', ...extra });
  if (!code) {
    // Cancelling on Discord's page is the player's choice, not a failure. Any other error from Discord is.
    const de = plainErr(url.searchParams.get('error'), 40);
    if (de && de !== 'access_denied') await fail('discord-error', { err: de });
    return Response.redirect(st.r, 302);
  }
  try {
    let tok = null;
    try {
      tok = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: url.origin + '/auth/callback' })
      }).then((r) => r.json());
    } catch { tok = null; }
    if (!tok || !tok.access_token) {
      await fail('discord-token', { err: plainErr(tok && tok.error, 40) });
      return new Response('Discord sign-in failed. Go back to the game and try again.', { status: 400 });
    }
    const auth = { authorization: 'Bearer ' + tok.access_token };
    const me = await fetch('https://discord.com/api/users/@me', { headers: auth }).then((r) => r.json()).catch(() => null);
    if (!me || !me.id) {
      await fail('discord-profile');
      return new Response('Discord sign-in failed. Go back to the game and try again.', { status: 400 });
    }
    who.id = String(me.id); who.name = String(me.global_name || me.username || '').slice(0, 60); who.handle = String(me.username || '').slice(0, 40);
    // Which clan servers they are in, plus each server's icon for the game switcher.
    const all = clans(env), member = [], icons = {};
    let guilds = [], guildsFailed = false;
    if (all.some((c) => c.guild)) {
      guilds = await fetch('https://discord.com/api/users/@me/guilds', { headers: auth }).then((r) => r.json());
      if (!Array.isArray(guilds)) { guilds = []; guildsFailed = true; }
    }
    for (const c of all) {
      const g = c.guild && guilds.find((x) => x.id === c.guild);
      if (!c.guild || g) member.push(c.id);
      if (g && g.icon) icons[c.id] = `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=96`;
    }
    // No clan server found: back to the game page. #noservers if Discord would not list their servers (it offers a retry), else #noclan (their clan has no game yet).
    if (!member.length) {
      await fail(guildsFailed ? 'discord-servers' : 'no-clan-server');
      return Response.redirect(st.r.replace(/#.*$/, '') + (guildsFailed ? '#noservers' : '#noclan'), 302);
    }
    // No picture of their own: Discord's default one for that account, so nobody shows as bare initials.
    let dflt = ''; try { dflt = `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(me.id) >> 22n) % 6n)}.png`; } catch (e) {}
    const avatar = me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=128` : dflt;
    const session = await sign(env, { id: me.id, name: me.global_name || me.username, un: me.username || '', avatar, clans: member, icons, d: SESSION_DAYS, exp: Date.now() + SESSION_DAYS * DAY });
    return Response.redirect(st.r + '#token=' + encodeURIComponent(session), 302);
  } catch (e) {
    await fail('server-error', { err: plainErr(e && e.message, 120, [code, env.DISCORD_CLIENT_SECRET]) });
    throw e;
  }
}

// ---------------------------------------------------------------------------
// AccSaber sign-in, for AccSaber games: a signed-in Discord player proves which AccSaber player they are. AccSaber's
// login uses PKCE, plus the app's secret (ACC_CLIENT_SECRET, a Worker secret) when the app has one. Steps:
//   1. The page asks /api/acc/start, as the Discord player it's signed in as, for AccSaber's address.
//   2. AccSaber sends the browser to /auth/accsaber/callback, which only hands the code back to the page.
//   3. The page sends the code to /api/acc/finish with its own Discord session. The state says who started the sign-in,
//      and it has to be the same player: someone tricked into opening another player's sign-in link never gets linked to them.
// The code is worthless without the PKCE key (made from SESSION_SECRET, never sent to the browser). The game keeps the
// player's sign-in to read their finished missions (identify and missions.read: it can't change anything). It's
// encrypted, stored apart from the game, and never sent to the page or logged (see "Own missions").
const ACC_AUTH = 'https://accsaber.com/oauth/authorize';
const accApi = (env) => env.ACC_API || 'https://api.accsaber.com';
const ACC_SCOPE = 'identify missions.read';
const accClientId = (env) => String((env && env.ACC_CLIENT_ID) || '').trim();
const accRedirect = (url) => url.origin + '/auth/accsaber/callback';
// Swaps a code or a refresh token at AccSaber. Form fields only: a JSON body gets a 500.
const accToken = (env, form) => fetch(accApi(env) + '/v1/oauth/token', { method: 'POST', headers: { 'user-agent': 'ChestersEscape', accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(25000), body: new URLSearchParams({ ...form, client_id: accClientId(env), ...(env.ACC_CLIENT_SECRET ? { client_secret: String(env.ACC_CLIENT_SECRET).trim() } : {}) }).toString() }).catch(() => null);
// What gets kept of a token answer: the access token, the refresh token and when the access token runs out (a minute early).
const accKeep = (t) => ({ at: String(t.access_token), rt: String(t.refresh_token || ''), exp: Date.now() + Math.max(60, (Number(t.expires_in) || 3600) - 60) * 1000 });
// The key saved sign-ins are encrypted with. Made from SESSION_SECRET, so changing that means signing in again.
const accKey = async (env) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(await hmac(env.SESSION_SECRET, 'accsaber-token-key|1'))), 'AES-GCM', false, ['encrypt', 'decrypt']);
const accVerifier = (env, st) => hmac(env.SESSION_SECRET, 'accsaber-pkce|' + st.d + '|' + st.n);
async function accStart(env, req, url, user, body) {
  if (!accClientId(env)) return { error: 'AccSaber sign-in is not set up yet.', code: 'acc-off' };
  if (!await gameStub(env, user.clan).accOn(user)) return { error: 'This game doesn\'t use AccSaber sign-in.', code: 'acc-off' };
  let ret = null; try { ret = new URL(String(body.ret || env.GAME_PAGE || '')); } catch { /* bad url */ }
  if (!ret || !/^https?:$/.test(ret.protocol) || !origins(env).includes(ret.origin)) return { error: 'That return address is not allowed.' };
  const st = { k: 'acc', d: user.id, c: user.clan.id, r: ret.origin + ret.pathname, n: crypto.randomUUID(), exp: Date.now() + 10 * 60 * 1000 };
  const challenge = b64u(await crypto.subtle.digest('SHA-256', enc.encode(await accVerifier(env, st))));
  const q = new URLSearchParams({ client_id: accClientId(env), redirect_uri: accRedirect(url), response_type: 'code', scope: ACC_SCOPE, state: await sign(env, st), code_challenge: challenge, code_challenge_method: 'S256' });
  return { url: ACC_AUTH + '?' + q };
}
async function accCallback(env, req, url, ctx) {
  const raw = url.searchParams.get('state') || '', st = await verify(env, raw);
  if (!st || st.k !== 'acc') return Response.redirect((env.GAME_PAGE || url.origin + '/') + '#aserr=expired', 302);
  const back = (hash) => Response.redirect(st.r + '?clan=' + encodeURIComponent(st.c) + '#' + hash, 302);
  const code = url.searchParams.get('code');
  if (code) return back('ascode=' + encodeURIComponent(code) + '&asstate=' + encodeURIComponent(raw));
  // Cancelling on AccSaber's page is the player's choice, not a failure. Any other error is.
  const ae = plainErr(url.searchParams.get('error'), 40);
  if (!ae || ae === 'access_denied') return back('aserr=cancel');
  await reportSignin(env, ctx, { ...netOf(req), id: st.d, code: 'acc-error', clan: st.c, err: ae });
  return back('aserr=error');
}
async function accFinish(env, req, url, ctx, user, body) {
  if (!accClientId(env) || !await gameStub(env, user.clan).accOn(user)) return { error: 'This game doesn\'t use AccSaber sign-in.', code: 'acc-off' };
  const fail = async (code, error, more) => { await reportSignin(env, ctx, { ...netOf(req), id: user.id, name: user.name, handle: user.handle, code, clan: user.clan.id, ...more }); return { error, code }; };
  const st = await verify(env, String(body.state || ''));
  if (!st || st.k !== 'acc' || st.c !== user.clan.id) return fail('acc-state', 'That AccSaber sign-in expired. Try again.');
  if (st.d !== user.id) return fail('acc-other', 'That AccSaber sign-in was started from a different Discord account, so nothing was linked. Start it from this page to use yours.', { from: st.d });
  const down = () => fail('acc-down', "AccSaber didn't answer. Try again in a minute.");
  const ask = (path, init) => fetch(accApi(env) + path, { ...init, headers: { 'user-agent': 'ChestersEscape', accept: 'application/json', ...init.headers } }).catch(() => null);
  const busy = (r) => !r || r.status === 429 || r.status >= 500;
  const t = await accToken(env, { grant_type: 'authorization_code', code: String(body.code || '').slice(0, 2000), redirect_uri: accRedirect(url), code_verifier: await accVerifier(env, st) });
  if (busy(t)) return down();
  const tok = t.ok ? await t.json().catch(() => null) : null;
  if (!tok || !tok.access_token) return fail('acc-token', "AccSaber wouldn't finish the sign-in. Try again.");
  const m = await ask('/v1/auth/me', { headers: { authorization: 'Bearer ' + tok.access_token } });
  if (busy(m)) return down();
  const me = m.ok ? await m.json().catch(() => null) : null, p = (me && me.player) || {}, id = p.id == null ? '' : String(p.id);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return fail(m.ok ? 'acc-no-profile' : 'acc-token', m.ok ? 'There is no AccSaber player profile for that account yet. Set one up on accsaber.com, then try again.' : "AccSaber wouldn't finish the sign-in. Try again.");
  return await gameStub(env, user.clan).accLinked(user, { id, name: cleanText(p.name, 60) }, netOf(req), tok.scope && !/missions\.read/.test(String(tok.scope)) ? null : accKeep(tok));
}

// ---------------------------------------------------------------------------
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env, req) });
    try {
      if (url.pathname.startsWith('/auth/')) {
        // Say plainly which setting is missing instead of crashing.
        const missing = ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'SESSION_SECRET'].filter((k) => !env[k]);
        if (missing.length) return new Response('Sign-in is not set up yet. Missing secret: ' + missing.join(', ') + '\nSet it with: npx wrangler secret put ' + missing[0], { status: 500 });
      }
      if (url.pathname === '/auth/login') return await authLogin(env, req, url);
      if (url.pathname === '/auth/callback') return await authCallback(env, req, url, ctx);
      if (url.pathname === '/auth/accsaber/callback') return await accCallback(env, req, url, ctx);
      if (url.pathname === '/dev/login' && env.DEV_LOGIN === '1') {
        // Local testing only: wrangler dev --var DEV_LOGIN:1
        const id = url.searchParams.get('id') || 'dev'; const name = url.searchParams.get('name') || 'Dev player';
        const member = url.searchParams.has('clans') ? list(url.searchParams.get('clans')) : clans(env).map((c) => c.id);
        return json(env, req, { token: await sign(env, { id, name, avatar: '', clans: member, icons: {}, d: SESSION_DAYS, exp: Date.now() + 86400000 }) });
      }
      if (!url.pathname.startsWith('/api/')) return new Response('Beat Saber Games game server. The game itself is at https://beatsabergames.com', { status: 200 });

      const user = await userFrom(env, req, url);
      if (url.pathname === '/api/icon' && req.method === 'GET') return await siteIcon(url);
      if (url.pathname === '/api/bl' && req.method === 'GET') { if (!user) return json(env, req, { error: 'Sign in first.' }, 401); return await blProxy(env, req, url); }
      if (url.pathname === '/api/config') {
        if (!user) return json(env, req, { live: true, access: 'signin', clans: [] });
        const r = await gameStub(env, user.clan).whoAmI(user);
        const vapidKey = env.VAPID_PUBLIC_KEY ? String(env.VAPID_PUBLIC_KEY).trim() : undefined;
        return json(env, req, { live: true, access: r.access, startsAt: r.startsAt, vapidKey, user: { id: user.id, name: user.name, avatar: user.avatar }, isHost: user.isHost, pid: r.pid, clan: user.clan.id, clans: user.clans, theme: r.theme, hidden: r.hidden, hall: r.hall });
      }
      if (url.pathname === '/api/state' && req.method === 'GET') {
        if (!user) return json(env, req, { error: 'Sign in with Discord to see the game.', code: 'no-access', access: 'signin' }, 403);
        const r = await gameStub(env, user.clan).getState(user, Number(url.searchParams.get('since') ?? -1));
        return json(env, req, r, r.error ? 403 : 200);
      }
      if (url.pathname === '/api/act' && req.method === 'POST') {
        if (!user) return json(env, req, { error: 'Sign in with Discord first.', code: 'auth' }, 401);
        const body = await req.json().catch(() => ({}));
        const r = await gameStub(env, user.clan).act(user, String(body.action || ''), body.args || {}, netOf(req));
        if (r.error && r.code === 'no-access') r.status = 403;
        return json(env, req, r, r.error ? (r.status || 400) : 200);
      }
      if (url.pathname === '/api/host/stats' && req.method === 'GET') {
        if (!user || !user.isHost) return json(env, req, { error: 'Only the host can see this.' }, 403);
        return json(env, req, await gameStub(env, user.clan).hostStats(user, url.searchParams.get('fresh') === '1'));
      }
      if (url.pathname === '/api/host/visits' && req.method === 'GET') {
        if (!user || !user.isHost) return json(env, req, { error: 'Only the host can see this.' }, 403);
        return json(env, req, await gameStub(env, user.clan).visitLog(user));
      }
      if (url.pathname === '/api/host/signins' && req.method === 'GET') {
        if (!user || !user.isHost) return json(env, req, { error: 'Only the host can see this.' }, 403);
        return json(env, req, await gameStub(env, user.clan).signinLog(user));
      }
      // AccSaber sign-in (AccSaber games): start it, then link the player it came back with.
      if ((url.pathname === '/api/acc/start' || url.pathname === '/api/acc/finish') && req.method === 'POST') {
        if (!user) return json(env, req, { error: 'Sign in with Discord first.', code: 'auth' }, 401);
        const body = await req.json().catch(() => null) || {};
        const r = url.pathname === '/api/acc/start' ? await accStart(env, req, url, user, body) : await accFinish(env, req, url, ctx, user, body);
        return json(env, req, r, r.error ? 400 : 200);
      }
      // The popups a player has already seen, kept on their account so another device doesn't show them again.
      if (url.pathname === '/api/seen' && req.method === 'POST') {
        if (!user) return json(env, req, { error: 'Sign in with Discord first.' }, 401);
        const body = await req.json().catch(() => ({}));
        return json(env, req, await gameStub(env, user.clan).saveSeen(user, body.flags));
      }
      if (url.pathname.startsWith('/api/push/') && req.method === 'POST') {
        if (!user) return json(env, req, { error: 'Sign in with Discord first.' }, 401);
        const body = await req.json().catch(() => ({}));
        const op = url.pathname.slice('/api/push/'.length);
        // Which address the page was on (the old GitHub one or beatsabergames.com), so a device's old copy can be retired.
        const from = req.headers.get('origin') || '';
        body.origin = origins(env).includes(from) ? from : '';
        const r = await gameStub(env, user.clan).pushOp(user, op, body);
        // A browser has one subscription for the whole site, so it goes to every clan this person is in.
        // Otherwise turning it on in one clan leaves a dead copy in the other.
        if (op === 'subscribe' || op === 'unsubscribe') {
          const others = clans(env).filter((c) => c.id !== user.clan.id && user.clans.some((x) => x.id === c.id));
          await Promise.all(others.map((c) => gameStub(env, c).pushOp({ ...user, clan: c, isHost: hosts(env, c).includes(user.id) }, op, body).catch(() => null)));
        }
        return json(env, req, r, r.error ? 400 : 200);
      }
      return json(env, req, { error: 'Not found' }, 404);
    } catch (e) {
      if (url.pathname.startsWith('/auth/')) return new Response('Sign-in failed: ' + (e.message || 'server error') + '\nGo back to the game and try again.', { status: 500 });
      return json(env, req, { error: e.message || 'Server error' }, 500);
    }
  }
};

// ---------------------------------------------------------------------------
// One Durable Object holds the whole game, so every action is applied in order.
// ---- GoatCounter for the host's Stats tab ----
// Read with the same GoatCounter API key as Playlist Studio's stats page, kept as a Worker secret:
// npx wrangler secret put GC_TOKEN. GC_SITE (optional) is the site code, chesters-escape by default.
// GoatCounter allows 4 API calls a second, so calls are spaced out; the results are cached for 10 minutes.
let gcLast = 0;
async function gcGet(env, path, params) {
  const site = String(env.GC_SITE || 'chesters-escape').replace(/[^a-z0-9-]/gi, '');
  const qs = new URLSearchParams();
  for (const k of Object.keys(params || {})) if (params[k] != null && params[k] !== '') qs.set(k, String(params[k]));
  for (let tries = 0; tries < 3; tries++) {
    const wait = 270 - (Date.now() - gcLast);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    gcLast = Date.now();
    const r = await fetch('https://' + site + '.goatcounter.com/api/v0' + path + (qs.toString() ? '?' + qs : ''), {
      headers: { Authorization: 'Bearer ' + String(env.GC_TOKEN).trim(), 'Content-Type': 'application/json', 'User-Agent': 'ChestersEscapeStats' } });
    if (r.status === 429) { await new Promise((x) => setTimeout(x, 1000 * Math.min(5, Number(r.headers.get('X-Rate-Limit-Reset')) || 1))); continue; }
    if (r.status === 401 || r.status === 403) throw new Error('auth');
    if (!r.ok) throw new Error('http ' + r.status);
    return r.json();
  }
  throw new Error('busy');
}
const gcIso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';
const gcList = async (env, page, start, end, limit) => {
  const j = await gcGet(env, '/stats/' + page, { start: gcIso(start), end: gcIso(end), limit });
  return ((j && j.stats) || []).map((x) => ({ id: x.id || '', name: x.name || '', count: x.count || 0, scheme: x.ref_scheme || '' })).filter((x) => x.count > 0);
};
// Visitors to the game page over the last two weeks: the total (events left out, like the GoatCounter
// dashboard), visitors per day from the page paths, where they came from and what they used.
async function gcStats(env) {
  const end = Date.now(), start = end - 14 * DAY;
  const total = await gcGet(env, '/stats/total', { start: gcIso(start), end: gcIso(end) });
  const hits = await gcGet(env, '/stats/hits', { start: gcIso(start), end: gcIso(end), limit: 100, group: 'day' });
  const days = {};
  for (const h of (hits && hits.hits) || []) if (!h.event) for (const x of h.stats || []) days[x.day] = (days[x.day] || 0) + (x.daily || 0);
  const refs = await gcList(env, 'toprefs', start, end, 20);
  const campaigns = await gcList(env, 'campaigns', start, end, 10);
  const sizes = await gcList(env, 'sizes', start, end, 6);
  const browsers = await gcList(env, 'browsers', start, end, 8);
  const systems = await gcList(env, 'systems', start, end, 8);
  const countries = await gcList(env, 'locations', start, end, 12);
  return { visitors: Math.max(0, ((total && total.total) || 0) - ((total && total.total_events) || 0)), days: Object.keys(days).sort().map((d) => [d, days[d]]), refs, campaigns, sizes, browsers, systems, countries };
}
// Small site icons and country flags for the Stats tab lists (Discord, Google, Chrome, flags...). They're public, so
// this needs no sign-in. Each one is fetched once (site icons from Google's icon service, flags from the flag-icons
// package) and kept in the Cloudflare cache for a week. Only plain host names, short https page addresses or two-letter
// country codes are accepted, and only images are passed on.
// BeatLeader moved off beatleader.xyz (Nov 2026). Links saved before that (player pictures) get the new host.
const BL_API = 'https://api.beatleader.com';
function blFix(v) {
  if (typeof v === 'string') return v.replace(/^https:\/\/(cdn\.assets|api)\.beatleader\.xyz\//, 'https://$1.beatleader.com/');
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = blFix(v[i]); return v; }
  if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = blFix(v[k]); return v; }
  return v;
}
// BeatLeader reads for the game page (it sends no CORS headers). Signed-in players only, and only
// the lookups the page makes: a player, their recent scores, a map's leaderboards, one score.
const BL_PATHS = [/^\/player\/[A-Za-z0-9_-]{1,40}$/, /^\/player\/[A-Za-z0-9_-]{1,40}\/scores$/, /^\/leaderboards\/hash\/[0-9A-Fa-f]{40}$/,
  /^\/leaderboard\/[A-Za-z0-9_-]{1,60}$/, /^\/score\/[A-Za-z0-9_-]{1,40}\/[0-9A-Fa-f]{40}\/[A-Za-z]{1,12}\/[A-Za-z0-9]{1,24}$/];
const BL_QUERY = ['sortBy', 'order', 'count', 'page', 'stats'];
async function blProxy(env, req, url) {
  const path = String(url.searchParams.get('p') || '');
  const [pth, qs] = path.split('?');
  if (!BL_PATHS.some((r) => r.test(pth))) return json(env, req, { error: 'Not a BeatLeader lookup the game makes.' }, 400);
  const q = new URLSearchParams(qs || ''), out = new URLSearchParams();
  for (const k of BL_QUERY) { const v = q.get(k); if (v != null && /^[A-Za-z0-9]{1,12}$/.test(v)) out.set(k, v); }
  const target = (env.BL_API || BL_API) + pth + (String(out) ? '?' + out : '');
  let r = null; try { r = await fetch(target, { headers: { 'user-agent': 'ChestersEscape' } }); } catch (e) {}
  if (!r) return json(env, req, { error: "Couldn't reach BeatLeader." }, 502);
  return new Response(await r.text(), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(env, req) } });
}
const ICON_FLAGS = 'https://cdn.jsdelivr.net/npm/flag-icons@7.5.0/flags/4x3/';
async function siteIcon(url) {
  const d = String(url.searchParams.get('d') || '').toLowerCase(), u = String(url.searchParams.get('u') || ''), f = String(url.searchParams.get('f') || '').toLowerCase();
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const none = (age) => new Response('', { status: 404, headers: { 'Cache-Control': 'public, max-age=' + age } });
  if (/^[a-z]{2}$/.test(f)) {
    const key = new Request('https://chester-icons.invalid/flag/' + f);
    let r = cache ? await cache.match(key) : null;
    if (r) return r;
    let g = null; try { g = await fetch(ICON_FLAGS + f + '.svg'); } catch (e) {}
    const body = g && g.ok ? await g.text() : '';
    if (!/^\s*<svg[\s>]/.test(body) || /<script|on[a-z]+\s*=|javascript:|<foreignObject/i.test(body) || body.length > 200000) return none(86400);
    // An SVG opened on its own could run script on this origin, so it's served locked down.
    r = new Response(body, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
    if (cache) await cache.put(key, r.clone());
    return r;
  }
  let q = '';
  if (d.length <= 100 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) q = 'domain=' + encodeURIComponent(d);
  else if (u.length <= 200 && /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(\/[a-z0-9._~\/-]*)?$/i.test(u)) q = 'domain_url=' + encodeURIComponent(u);
  else return new Response('', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  const key = new Request('https://chester-icons.invalid/' + q);
  let r = cache ? await cache.match(key) : null;
  if (r) return r;
  let g = null; try { g = await fetch('https://www.google.com/s2/favicons?sz=64&' + q); } catch (e) {}
  const type = (g && g.headers.get('Content-Type')) || '';
  if (!g || !g.ok || !/^image\/(png|x-icon|vnd\.microsoft\.icon|gif|webp|jpeg)$/.test(type)) return none(86400);
  r = new Response(await g.arrayBuffer(), { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' } });
  if (cache) await cache.put(key, r.clone());
  return r;
}

export class Game extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.state = null;
    ctx.blockConcurrencyWhile(async () => {
      this.state = (await ctx.storage.get('state')) || null;
      // A game already running picks up new built-in bonus maps.
      if (this.state && !this.state.board.mapSet && !this.state.board.own) E.upgradeBonus(this.state.board, C.boards['chester-escape']().bonusMaps);
      this.meta = (await ctx.storage.get('meta')) || {};
      this.visits = (await ctx.storage.get('visits')) || [];
      this.undoList = (await ctx.storage.get('undoList')) || [];
      // A game already running: an open map the player already cleared becomes a bonus map (Dec 13 2026).
      // The host's last undo still works afterwards (its seq moves along with the swap).
      if (this.state) {
        const pre = this.state.seq, top = this.undoList[this.undoList.length - 1];
        if (E.swapRepeats(this.state)) {
          await ctx.storage.put('state', this.state);
          if (top && top.post === pre) { top.post = this.state.seq; await ctx.storage.put('undoList', this.undoList); }
        }
      }
      const was = JSON.stringify([this.state, this.meta, this.visits]);
      // Hall of fame rows from before pictures were kept there get them from the finished game.
      await this.fillHallPics();
      // Player pictures saved with BeatLeader's old .xyz address (dead since Nov 2026) move to .com.
      blFix(this.state); blFix(this.meta); blFix(this.visits);
      if (JSON.stringify([this.state, this.meta, this.visits]) !== was) {
        if (this.state) await ctx.storage.put('state', this.state);
        await ctx.storage.put('meta', this.meta);
        await ctx.storage.put('visits', this.visits);
      }
      // A game that ended before the hall of fame existed still gets its place in it.
      if (this.state && this.state.status === 'finished') this.recordHall();
    });
  }

  // Which clan this game belongs to. Each call from the front door says so; the alarm uses
  // the last one seen. A game from before clans existed is the "main" game.
  useClan(user) {
    if (user && user.clan && this.meta.clanId !== user.clan.id) this.meta.clanId = user.clan.id;
    this.syncMaps();
  }
  // Before the first roll, keep the board's songs in step with the theme and clan (a game made
  // before its map set existed, or before the set's songs changed, picks them up here). Once the
  // game runs, the songs stay put.
  // A running game only changes songs when its map set carries a new swap id: then the whole
  // board and every open map move to the new list once (see E.swapMaps), and clears stay.
  syncMaps() {
    const s = this.state;
    if (C.fitBoard(s, mapSetFor(this.clan(), s && s.themeId))) { s.seq++; this.dirty = true; return true; }   // a theme with its own AccSaber board
    if (!s || s.board.custom || s.board.id !== 'chester-escape') return false;
    const want = mapSetFor(this.clan(), s.themeId);
    // Same set but its songs changed since this game was made: pick up the new songs too.
    const songs = (b) => JSON.stringify([Object.keys(b.spaces).sort().map((id) => b.spaces[id].bsr || null), b.bonusMaps || []]);
    if (s.status === 'running') {
      const set = C.mapSets[want], fresh = set && set.swap && s.board.mapSet === want && C.boardFor(want);
      if (!fresh || (s.mapSwap && s.mapSwap.id === set.swap) || songs(s.board) === songs(fresh)) return false;
      E.swapMaps(s, fresh, set.swap, rng); this.dirty = true;
      return true;
    }
    if (s.status !== 'signup') return false;
    const moved = C.themeSpaces(s.board, s.themeId);   // the theme's own spaces, or back to the plain board's
    if ((s.board.mapSet || '') !== want || songs(s.board) !== songs(C.boardFor(want))) C.applyMapSet(s.board, want);
    else if (!moved) return false;
    s.seq++; this.dirty = true;
    return true;
  }
  clan() {
    const all = clans(this.env);
    return all.find((c) => c.id === this.meta.clanId) || all.find((c) => c.game === 'main') || all[0];
  }
  page(hash, src) { return pageFor(this.env, this.clan(), hash, src); }
  webhook() { return this.env[this.clan().webhook] || ''; }
  // Which automatic Discord posts this game makes. The host switches each one in Host tools; until
  // then the clan's announce setting decides ("1" turns everything on, or a list like "start,end").
  posts() {
    if (!this.meta.posts) {
      const a = String(this.clan().announce || '0'), all = a === '1', l = a.split(',').map((x) => x.trim());
      this.meta.posts = {};
      for (const k of POST_KINDS) this.meta.posts[k] = all || l.includes(k);
    }
    // The day-before post came later: games set up before it follow their one-hour post setting.
    if (this.meta.posts.day === undefined) this.meta.posts.day = !!this.meta.posts.hour;
    // The race post came later too: games set up before it follow their wait-at-the-gate setting.
    if (this.meta.posts.race === undefined) this.meta.posts.race = !!this.meta.posts.gate;
    return this.meta.posts;
  }
  // Hall of fame rows saved before pictures were kept there: take each player's picture from the
  // finished game, either the current one or the copy saved for undo when the host cleared it.
  async fillHallPics() {
    const hall = this.meta.hall || [];
    const out = { snaps: 0, games: [], filled: 0, missing: 0 };
    if (!hall.some((g) => (g.all || []).some((r) => !r.avatar))) return out;
    const games = this.state ? [this.state] : [];
    for (const u of this.undoList || []) {
      try { const raw = await this.ctx.storage.get('undo:' + u.id); if (raw) { out.snaps++; games.push(typeof raw === 'string' ? JSON.parse(raw) : raw); } } catch (e) {}
    }
    out.games = games.map((x) => (x && x.id) || '');
    for (const g of hall) {
      // Every saved copy of this game, newest first: older copies can be from before some players joined.
      const srcs = games.filter((x) => x && x.id === g.id && x.players).reverse();
      const tops = Object.fromEntries((g.top || []).map((t) => [t.pid, t.avatar]));
      for (const r of g.all || []) {
        if (r.avatar) continue;
        const hit = srcs.find((x) => x.players[r.pid] && x.players[r.pid].avatar);
        const a = (hit && hit.players[r.pid].avatar) || tops[r.pid] || '';
        if (a) { r.avatar = blFix(a); out.filled++; } else out.missing++;
      }
    }
    return out;
  }
  recordHall() { if ((this.meta.hallHidden || []).includes(this.state.id)) return; E.addToHall(this.meta.hall = this.meta.hall || [], this.state); }
  // The last few host changes, newest last. Each keeps the game as it was before the change.
  async pushUndo(snap, user) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await this.ctx.storage.put('undo:' + id, snap.state);
    this.undoList.push({ id, label: snap.label, at: Date.now(), by: user.name || '', pre: snap.pre, post: this.state.seq, cut: snap.cut });
    while (this.undoList.length > UNDO_KEEP) { const old = this.undoList.shift(); await this.ctx.storage.delete('undo:' + old.id); }
    await this.ctx.storage.put('undoList', this.undoList);
  }
  undoInfo() {
    const l = this.undoList, top = l[l.length - 1];
    return { ok: !!top && (top.post === (this.state && this.state.seq) || this.clearUndoable(top)), list: l.slice().reverse().map((x) => ({ label: x.label, at: x.at, by: x.by })) };
  }
  // A cleared game can always come back while the fresh one is still in sign-ups: nobody has
  // rolled there, so only sign-ups would be lost.
  clearUndoable(top) { return !!top && top.label === 'Cleared the old game' && !!this.state && this.state.status === 'signup' && !this.state.events.some((e) => e.t !== 'join' && e.t !== 'route'); }
  // Hosts who run this clan's game without playing in it. They get an Admin card instead of Join.
  // Player ids of hosts running this game without playing, so the page can mark their name "admin".
  admins() { return (this.meta.hostOut || []).map((id) => 'd' + id); }
  hostOut(user) { return !!user && (this.meta.hostOut || []).includes(String(user.id)); }
  // A host can hide from the online dots and count. Only hosts, and only in this clan's game.
  invisible(user) { return !!user && !!user.isHost && (this.meta.invisible || []).includes(String(user.id)); }
  // The game's Discord channel, worked out from the webhook it posts with (Discord tells the webhook
  // owner its server and channel), so the chat button lands where the game's posts are. Cached per
  // webhook; a failed lookup tries again after an hour.
  // A clan whose game channel players can't post in (chat = "off" in wrangler.toml) still gets the link, for the
  // header button to read the game's posts, but marked post: false so the page drops the "brag about it" card.
  async chatLink() {
    const hook = this.webhook(), m = /\/webhooks\/(\d+)\//.exec(hook);
    if (!m) return null;
    const c = this.meta.chat, name = this.clan().name || '', ro = this.clan().chat === 'off' ? { post: false } : {};
    if (c && c.hook === m[1] && (c.url || Date.now() - (c.at || 0) < HOUR)) return c.url ? { url: c.url, name, ...ro } : null;
    if (!this.take(1)) return null;
    const r = await fetch(hook.split('?')[0], { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
    const j = r && r.ok ? await r.json().catch(() => ({})) : {};
    // A webhook that posts into a thread (?thread_id=) links to that thread instead of its channel.
    const thread = (/[?&]thread_id=(\d+)/.exec(hook) || [])[1], ch = thread || j.channel_id || '';
    const url = /^\d+$/.test(j.guild_id || '') && /^\d+$/.test(ch) ? `https://discord.com/channels/${j.guild_id}/${ch}` : '';
    this.meta.chat = { hook: m[1], url, at: Date.now() }; this.dirty = true;
    return url ? { url, name, ...ro } : null;
  }
  discordInfo() {
    const p = this.posts(), out = { hooked: !!this.webhook() }; for (const k of POST_KINDS) out[k] = !!p[k];
    // How the feed is doing, for Host tools: the last post, the last problem, what's waiting.
    const log = this.meta.dcLog || {}, f = this.meta.feed || {};
    out.health = { ok: log.ok || null, err: log.err || null, fails: log.fails || 0, waitUntil: this.meta.dcWait || 0, queued: (f.q || []).length, outbox: (this.meta.outbox || []).length, nextAt: f.nextAt || 0, today: f.n || 0, cap: MOMENT_CAP, gapH: MOMENT_GAP / HOUR, bigAcc: BIG_ACC, setback: SETBACK };
    return out;
  }
  announcing(kind) { return !!this.webhook() && !!this.posts()[kind]; }
  // A post, optionally with a card linking to the game. The card is built here (not left to
  // Discord's link preview) so each game shows its own art: the taco boards get the taco.
  // Outside requests per wake-up. Cloudflare caps how many one run can make (50 on the free
  // plan), so the 15-minute check keeps a budget: Discord posts and reminders first, BeatLeader
  // checks with what's left, and anything that didn't fit runs a minute later.
  take(n) { if (this.budget == null) return true; if (this.budget < n) { this.later = true; return false; } this.budget -= n; return true; }
  // Sends one post. Returns the Response when Discord answered, or a reason to try again later:
  // 'nobudget' (out of requests this run) or 'later' (Discord was down, didn't answer, or asked us
  // to slow down; posts pause until it says we can go again). Every answer is logged so Host tools
  // can show when the last post went out and the last problem, if any.
  async discordPost(content, link, card, kind) {
    const m = this.meta, now = Date.now(), log = (m.dcLog = m.dcLog || {});
    if (m.dcWait && now < m.dcWait) return 'later';
    if (!this.take(1)) return 'nobudget';
    const body = { content, allowed_mentions: { parse: [] } };
    if (Array.isArray(card)) { if (card.length) body.embeds = card.slice(0, 10); }
    else if (card && this.page()) body.embeds = [card];
    else if (link && this.page()) body.embeds = [this.gameCard()];
    const r = await fetch(this.webhook(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    this.dirty = true;
    if (r && r.ok) { log.ok = { at: now, kind: kind || 'post' }; log.fails = 0; m.dcWait = 0; return r; }
    const status = r ? r.status : 0, msg = r ? (await r.text().catch(() => '')).slice(0, 200) : 'no answer from Discord';
    log.err = { at: now, kind: kind || 'post', status, msg }; log.fails = (log.fails || 0) + 1;
    if (status === 429) { let wait = 5; try { wait = Number(JSON.parse(msg).retry_after) || 5; } catch (e) {} m.dcWait = now + Math.ceil(wait * 1000) + 500; return 'later'; }
    if (!r || status >= 500) { m.dcWait = now + Math.min(15 * 60000, 60000 * Math.pow(2, Math.min(4, log.fails - 1))); return 'later'; }
    return r;   // Discord refused this post (4xx): sending the same thing again won't help
  }
  // A one-off post (the start, the end, sign-ups opening) that goes into an outbox when Discord
  // can't take it right now, so the next check sends it instead of it being lost.
  async sendOrKeep(content, link, card, kind) {
    const r = await this.discordPost(content, link, card, kind);
    if (later(r)) { const ob = (this.meta.outbox = this.meta.outbox || []); if (ob.length < 10) ob.push({ content, link, card: card || null, kind }); this.dirty = true; }
    return r;
  }
  gameCard() {
    const s = this.state, t = C.themes[s.themeId] || {}, base = this.env.GAME_PAGE || '';
    const pic = t.thumb || (t.artHero && t.artHero.src) || 'img/icon.png', hex = String((t.palette || {}).accent || '#f2a33a').replace('#', '');
    return { title: s.title, url: this.page('', 'discord'), description: t.tagline || (E.isAcc(s) ? 'Finish an AccSaber daily mission, roll the d4 and race the clan to the finish.' : 'Roll the d4 once a day and play the map on the space you land on.'), color: parseInt(hex, 16) || 0xf2a33a, thumbnail: { url: base.replace(/\/?$/, '/') + pic } };
  }
  // ---- Discord post pieces ----
  theme() { return C.themes[this.state.themeId] || {}; }
  card(title, extra) {
    const t = this.theme(), base = (this.env.GAME_PAGE || '').replace(/\/?$/, '/');
    const hex = String((t.palette || {}).accent || '#f2a33a').replace('#', '');
    return { title, url: this.page('', 'discord'), color: parseInt(hex, 16) || 0xf2a33a, thumbnail: { url: base + (t.thumb || (t.artHero && t.artHero.src) || 'img/icon.png') }, ...extra };
  }
  mapCount() {
    const s = this.state, maps = new Set();
    for (const sp of Object.values(s.board.spaces)) for (const k of sp.bsr || []) maps.add(k);
    for (const k of s.board.bonusMaps || []) maps.add(k);
    return maps.size;
  }
  span() {
    const s = this.state; if (!s.endsAt || !s.startsAt) return '';
    const d = Math.round((s.endsAt - s.startsAt) / DAY);
    return d % 7 === 0 ? plural(d / 7, 'week') : plural(d, 'day');
  }
  routeName(key) { const i = (this.state.board.routeInfo || {})[key]; return (i && i.name) || key; }
  // How many players are on each route, in board order, plus anyone who hasn't picked one.
  // The sign-up post names the start too, so one that goes out within a day (or an hour) of it stands in for that
  // countdown post instead of doubling it.
  postedNear(posted) { const s = this.state, left = posted && s.status === 'signup' && s.startsAt ? s.startsAt - Date.now() : Infinity; return { day: left <= DAY, hour: left <= HOUR }; }
  routeSplit() {
    const s = this.state, out = Object.keys(s.board.routes).map((k) => ({ key: k, name: this.routeName(k), n: 0 }));
    let none = 0;
    for (const pid of s.order) { const r = out.find((x) => x.key === s.players[pid].route); if (r) r.n++; else none++; }
    return { routes: out, none };
  }
  routeIcon(i) { return ['🛤️', '🌊', '🧭', '🗺️'][i] || '🧭'; }
  who(n) {
    const clan = String(this.clan().name || '');
    return n === 1 ? '1 player is' : n + ' ' + (/s$/i.test(clan) ? md(clan) : 'players') + ' are';
  }
  // The full pitch card: what the game is, when it runs, and either how to join or who's in.
  pitch(list) {
    const s = this.state, t = this.theme(), n = s.order.length, maps = this.mapCount(), span = this.span();
    const fields = [];
    if (s.startsAt) fields.push({ name: '🎲 Starts', value: `<t:${sec(s.startsAt)}:F>` + (list ? '' : ` (<t:${sec(s.startsAt)}:R>)`), inline: true });
    if (span) fields.push({ name: '⏳ Runs', value: span + `, ends <t:${sec(s.endsAt)}:D>`, inline: true });
    if (E.isAcc(s)) fields.push({ name: '✅ Missions', value: `One AccSaber daily mission a day, plus ${E.LIFELINES} lifelines for hard days`, inline: true });
    else fields.push({ name: '🎵 Maps', value: (maps ? maps + ' on the board, you play ' : '') + 'about one a day', inline: true });
    if (list) {
      // Everyone who's in, in sign-up order. Discord caps a field at 1024 characters.
      let names = '';
      const all = s.order.map((pid) => md(s.players[pid].name));
      for (let i = 0; i < all.length; i++) {
        const next = (names ? names + ', ' : '') + all[i];
        if (next.length > 980) { names += ' and ' + (all.length - i) + ' more'; break; }
        names = next;
      }
      fields.push({ name: (t.family === 'taco' ? '🌮' : '🎟️') + ` Signed up (${n})`, value: names || 'Nobody yet. Be the first!', inline: false });
    } else {
      const r = this.routeSplit().routes.map((x) => x.name.replace(/ route$/i, '')).join(' or ');
      const rule = this.joinRule(), ask = ' Rather not link it? The join screen lets you ask the host instead.';
      const accIn = rule === 'acc2', accClan = accIn && this.clan().accClan ? ` You need to be in the ${this.clan().accClanName} on AccSaber.` : '';
      const need = accIn ? accClan : rule === 'acc' ? ` You need to be in the ${this.clan().accClanName} on AccSaber, with this Discord linked on BeatLeader.` + ask
        : rule === 'bl' ? ` You need ${this.clan().blClanName} as one of your clans on BeatLeader, with this Discord linked there.` + ask : '';
      fields.push({ name: '📝 How to join', value: `Open the game, sign in with Discord, ${accIn ? 'sign in with AccSaber' : 'paste your BeatLeader profile'} and pick the ${r} route.` + need, inline: false });
    }
    const card = this.card('Join ' + s.title, {
      description: (t.tagline ? t.tagline + ' ' : '') + (E.isAcc(s) ? `Finish an AccSaber daily mission to unlock your d4 roll each day. Your first weekly mission each AccSaber week saves a bonus roll you can use on any day you're not sitting out. Dailies too hard? Everyone gets ${E.LIFELINES} lifelines to roll without one.` : 'Roll a d4 once a day and play the map you land on.') + ' Cards, shortcuts and setbacks along the way. First three to the ' + (t.goal || 'exit') + ' take the podium' + (s.settings.oneFinishPerDay !== false ? `, and only one player can ${C.finishWords(t).verb} a day until it fills.` : '.') + (s.settings.exactFinish ? ' You need the exact roll to get out.' : ''),
      fields
    });
    if (this.shotFits()) card.image = { url: (this.env.GAME_PAGE || '').replace(/\/?$/, '/') + t.shot };
    return card;
  }
  // A theme's shot is a picture of one board. With a map set it's the built-in board with those songs; without one
  // it's the designer board the theme was made for (Snowy's is LumberJack's AccScape board). Either way it only goes
  // on a game played on that kind of board, so a Snowy map game on the built-in board doesn't show her board.
  shotFits() { const t = this.theme(), custom = !!(this.state.board && this.state.board.custom); return !!t.shot && (t.mapSet ? !custom : custom); }
  icon() { return { thanksgiving: '🦃', halloween: '🎃', christmas: '🎄', snowy: '❄️', newyear: '🧧', valentine: '💘', spring: '🐣', summer: '☀️' }[this.theme().look] || '📅'; }
  // Sign-ups open.
  signupsPost() {
    const s = this.state, span = this.span();
    // AccSaber games play missions, not maps (the board can still carry maps from the board it was made from).
    // Say how much each player plays, not the board's map count, so it doesn't read like every map is required.
    const what = E.isAcc(s) ? (span ? span + ' of AccSaber missions. ' : '') : 'One roll and one map a day' + (span ? ' for ' + span : '') + '. ';
    return { text: `📣 **Sign-ups are open for ${md(s.title)}!** ${what}Sign up any time before the first roll.` + (this.postedNear(true).day ? this.needAccLine() : ''), card: this.pitch(false) };
  }
  // The post a day before the start: what the game is, when it runs and everyone who's in so far.
  dayPost() {
    const s = this.state, n = s.order.length;
    const call = this.theme().look === 'thanksgiving' ? 'Grab a seat at the table before the first roll.' : 'Join and pick your route before the first roll.';
    return { text: `${this.icon()} **${md(s.title)} starts <t:${sec(s.startsAt)}:R>!** ` + (n ? this.who(n) + ' already in. ' : '') + call + this.needAccLine(), card: this.pitch(true) };
  }
  // Who is on the list (carried over from a game of the other kind) without this game's sign-in: AccSaber, or BeatLeader
  // for someone who only ever signed in with AccSaber. They
  // come off at the start, so the day-before and one-hour posts name them.
  needAccLine() {
    const s = this.state, w = s.order.filter((id) => this.unlinked(s.players[id])).map((id) => md(String(s.players[id].name).replace(/[[\]()]/g, '')));
    if (!w.length) return '';
    // Discord turns down posts over 2,000 characters, so a long list is cut.
    let k = 0, names = '';
    while (k < w.length && (names + w[k]).length < 800) names += (k ? ', ' : '') + w[k++];
    if (k < w.length) names += ' and ' + (w.length - k) + ' more';
    return `\n⚠️ Still need to ${this.accSignin() ? 'sign in with AccSaber' : 'link BeatLeader'} on the game page to keep their spot: ${names}.`;
  }
  // An hour before: last call, and how the routes split.
  hourPost() {
    const s = this.state, n = s.order.length, sp = this.routeSplit();
    const fields = sp.routes.map((r, i) => ({ name: this.routeIcon(i) + ' ' + r.name, value: plural(r.n, 'player'), inline: true }));
    if (sp.none) fields.push({ name: '🤔 No route yet', value: plural(sp.none, 'player'), inline: true });
    return {
      text: `⏰ **${md(s.title)} starts <t:${sec(s.startsAt)}:R>!** ` + (n ? this.who(n) + ' in. Last call to sign up.' : 'Nobody has signed up yet. Be the first!') + this.needAccLine(),
      card: this.card('Join ' + s.title, { description: `The first roll unlocks at <t:${sec(s.startsAt)}:t>.`, fields })
    };
  }
  // A day before the end: the podium so far and who can still reach it.
  lastCallPost() {
    const s = this.state, t = this.theme(), goal = t.goal || 'exit', r = E.ranking(s), medal = ['🥇', '🥈', '🥉'];
    const out = r.filter((x) => x.escaped && x.place <= 3), open = 3 - out.length, chasing = r.filter((x) => !x.escaped);
    const fields = out.map((x) => ({ name: medal[x.place - 1] + ' ' + md(s.players[x.pid].name), value: 'Made it, day ' + x.day, inline: true }));
    for (let i = out.length; i < 3 && chasing.length; i++) {
      const c = chasing[i - out.length];
      fields.push({ name: medal[i] + ' Open spot', value: c ? `${md(s.players[c.pid].name)} is ${plural(c.left, 'space')} away` : 'Anyone', inline: true });
    }
    const rest = chasing.slice(open > 0 ? open : 0, (open > 0 ? open : 0) + 5);
    if (rest.length) fields.push({ name: 'Chasing', value: rest.map((x) => `**${md(s.players[x.pid].name)}** ${x.left} to go`).join(' · '), inline: false });
    const head = open > 0 ? `${open === 1 ? 'One spot' : open + ' spots'} left on the podium. Every roll counts now.` : `The podium is set, but every place still counts. Get to the ${goal}!`;
    return { text: `⏳ **${md(s.title)} ends <t:${sec(s.endsAt)}:R>!** ` + head, card: this.card('Standings', { fields }) };
  }
  // The game's totals, counting moments that have aged out of the log.
  totals() {
    const s = this.state, T = (s.tally && s.tally.p) || {};
    let clears = 0, missions = 0, best = null;
    for (const pid of Object.keys(T)) { clears += T[pid].clears || 0; missions += T[pid].missions || 0; if (T[pid].best && (!best || T[pid].best.acc > best.acc)) best = { pid, ...T[pid].best }; }
    for (const e of s.events) {
      if (e.t === 'mission') missions++;
      if (e.t !== 'cleared') continue;
      clears++;
      if (e.proof && e.proof.acc && (!best || e.proof.acc > best.acc)) best = { pid: e.pid, acc: e.proof.acc, key: (e.bsr || [])[0], diff: e.proof.diff || '', mode: e.proof.mode };
    }
    return { clears, missions, best };
  }
  // Game moments for the channel, read from the event log so nothing posts twice. The first run
  // after an update only notes where the log is. Moments are capped per game day so a busy day
  // can't flood the channel; escapes, the game start, end and countdowns don't count toward the cap.
  async discordFeed() {
    const s = this.state, m = this.meta, now = Date.now();
    const last = s.events.length ? s.events[s.events.length - 1].id : 0;
    const bigNow = () => s.events.filter((e) => e.t === 'cleared' && e.proof && e.proof.acc >= BIG_ACC).map((e) => e.id + ':' + Math.round(e.proof.acc * 10000));
    if (!m.feed || m.feed.game !== s.id) {
      const fresh = !!m.feed;
      m.feed = { game: s.id, ev: last, big: bigNow(), leader: this.leaderNow(), open: E.signupsOpen(s) && s.status === 'signup', ...this.postedNear(false), lastcall: false, capDay: null, n: 0, leadDay: null, q: [], nextAt: 0, recapDay: s.day };
      if (fresh && m.feed.open && this.announcing('signups')) { Object.assign(m.feed, this.postedNear(true)); const p = this.signupsPost(); await this.sendOrKeep(p.text, true, p.card, 'signups'); }
      return;
    }
    // posts that couldn't go out earlier go first
    while (m.outbox && m.outbox.length) { const o = m.outbox[0], r = await this.discordPost(o.content, o.link, o.card, o.kind); if (later(r)) return; m.outbox.shift(); this.dirty = true; }
    const f = m.feed, t = C.themes[s.themeId] || {}, goal = t.goal || 'exit';
    const name = (pid) => md((s.players[pid] || {}).name || 'Someone');
    // Moments wait in a queue and go out together, at most one post every 2 hours and 8 a game day
    // (escapes post right away and don't count). Whatever misses the day's posts is in the nightly
    // recap. A false from postNow means out of requests for this run: pick up from here next time.
    f.q = f.q || [];
    const queue = (kind, day, line, group, card) => { if (this.announcing(kind)) f.q.push({ kind, day, line, group: group || null, card: card || null }); return true; };
    const postNow = async (kind, text) => !this.announcing(kind) || !later(await this.discordPost(text, false, null, kind));
    // countdowns
    // Back at a start time whose countdown posts already went out (an undo, or moved back): not again.
    for (const w of f.was || []) if (s.status === 'signup' && s.startsAt && w.at === s.startsAt) { f.day = f.day || w.day; f.hour = f.hour || w.hour; }
    const open = s.status === 'signup' && E.signupsOpen(s);
    if (open && !f.open && this.announcing('signups')) { const p = this.signupsPost(); if (later(await this.discordPost(p.text, true, p.card, 'signups'))) return; Object.assign(f, this.postedNear(true)); }
    f.open = open;
    if (s.status === 'signup' && s.startsAt && !f.day && !E.isHidden(s) && now >= s.startsAt - DAY && now < s.startsAt - HOUR) {
      const d = this.dayPost();
      if (this.announcing('day') && later(await this.discordPost(d.text, true, d.card, 'day'))) return;
      f.day = true;
    }
    if (s.status === 'signup' && s.startsAt && !f.hour && !E.isHidden(s) && now >= s.startsAt - HOUR && now < s.startsAt) {
      if (this.announcing('hour')) { const p = this.hourPost(); if (later(await this.discordPost(p.text, true, p.card, 'hour'))) return; }
      f.hour = true;
    }
    if (s.status === 'running' && s.endsAt && !f.lastcall && now >= s.endsAt - DAY && now < s.endsAt) {
      if (this.announcing('lastcall')) { const p = this.lastCallPost(); if (later(await this.discordPost(p.text, true, p.card, 'lastcall'))) return; }
      f.lastcall = true;
    }
    // moments since last time
    const fresh = s.events.filter((e) => e.id > f.ev);
    for (const e of fresh) {
      const kd = e.space && s.board.spaces[e.space] && t.kinds ? t.kinds[s.board.spaces[e.space].kind] : null;
      const card = e.card ? (s.cards || []).find((c) => c.id === e.card) : null;
      const why = kd ? `*${kd.title}* ` : card ? `*${card.title || card.name || 'A card'}* ` : '';
      // Setbacks lead with the space's or card's own icon, so a taco game doesn't get the cemetery skull.
      const what = kd ? kd.title : card ? card.title || card.name : '', art = (kd && kd.icon) || (card && card.art) || (t.family === 'taco' ? '😬' : '💀');
      // "is now N spaces from the goal" counts from where this moment left them, not where they are
      // by the time the feed runs (a card back then a current on the same roll are two lines, two counts).
      const ow = (pid, at) => { const pl = s.players[pid], r = pl && pl.route ? s.board.routes[pl.route] : null; return r && at != null && at >= 0 && at < r.length - 1 ? ` and is now ${plural(r.length - 1 - at, 'space')} from the ${goal}` : ''; };
      const hit = (pid, did, at) => `${art} ${what ? `*${/[!?.]$/.test(what) ? what : what + '!'}* ` : ''}**${name(pid)}** ${did}${ow(pid, at)}.`;
      let ok = true;
      if (e.t === 'escaped') {
        const p = s.players[e.pid], medal = ['🥇 ', '🥈 ', '🥉 '][e.place - 1] || '', left = 3 - e.place;
        const tail = e.place > 3 ? '' : left > 0 ? ` ${left === 1 ? '1 podium spot' : left + ' podium spots'} left.` : ' The podium is full.';
        ok = await postNow('escape', `🏁 ${why}**${name(e.pid)}** made it to the ${goal}! ${medal}**${ordinal(e.place)} place** on day ${e.day}` + (p && p.route ? `, by the ${this.routeName(p.route).toLowerCase()}.` : '.') + tail);
      } else if (e.t === 'gate-closed') {
        const first = s.finishOrder.find((pid) => s.players[pid] && s.players[pid].finished && s.players[pid].finished.day === e.day);
        const when = this.meta.nextCutoff ? `<t:${sec(this.meta.nextCutoff)}:R>` : 'tomorrow';
        ok = queue('gate', e.day, `🚪 **${name(e.pid)}** reached the ${goal}, but ${first ? `**${name(first)}**` : 'someone'} already got out today. ${name(e.pid)} waits one space short and can roll for it again ${when}${E.isAcc(s) ? ' after a daily mission' : ''}${s.settings.exactFinish ? ', needing exactly a 1' : ''}.`);
      }
      else if (e.t === 'start') ok = queue('setback', e.day, hit(e.pid, 'is sent back to the start').replace(/ and is now [^.]*/, ''), { key: 'start:' + art + what, art, what, pid: e.pid });
      else if (e.t === 'move' && e.n <= -SETBACK) ok = queue('setback', e.day, hit(e.pid, `goes back ${-e.n} spaces`, e.to));
      else if (e.t === 'warp') {
        const p = s.players[e.pid], r = p && p.route ? s.board.routes[p.route] : [], back = r.indexOf(e.space) - r.indexOf(e.to);
        if (back >= SETBACK && r.indexOf(e.to) >= 0) ok = queue('setback', e.day, hit(e.pid, `gets swept back ${back} spaces`, r.indexOf(e.to)));
      }
      if (!ok) return;   // out of requests: this moment and the rest go next run
      f.ev = e.id;
    }
    f.ev = last;
    // big scores, including old clears improved past the line
    const big = bigNow(), seen = new Set(f.big);
    for (const k of big) {
      if (seen.has(k)) continue;
      const id = Number(k.split(':')[0]), e = s.events.find((x) => x.id === id);
      const before = f.big.some((x) => x.split(':')[0] === String(id));
      if (e && !before) {
        const key = (e.bsr || [])[0], info = key ? await this.songInfo(key) : null;
        // The best on this map and difficulty this game, counting every clear still in the log.
        const dk = (e.proof.diff || '') + '|' + (e.proof.mode || 'Standard');
        const top = s.events.filter((x) => x.t === 'cleared' && x.proof && x.proof.acc && (x.bsr || [])[0] === key && ((x.proof.diff || '') + '|' + (x.proof.mode || 'Standard')) === dk).every((x) => x.proof.acc <= e.proof.acc);
        const c = this.clearCard(e, info, top);
        if (!queue('big', e.day, c.line, null, c.card)) return;
      }
      f.big.push(k);
    }
    f.big = big;
    // a new leader, at most once a game day
    const lead = this.leaderNow();
    if (lead && f.leader && lead !== f.leader && s.status === 'running' && !s.players[lead].finished && f.leadDay !== s.day) {
      const r = E.ranking(s)[0];
      f.leadDay = s.day;
      // "passes" and "N spaces behind" only between players on the same track: the routes differ in length.
      const was = E.ranking(s).find((x) => x.pid === f.leader), same = E.sameTrack(s, s.players[lead], s.players[f.leader]);
      const gap = same && r && was && !was.escaped ? was.left - r.left : 0;
      if (!queue('leader', s.day, `👑 **${name(lead)}** ${same ? 'passes' : 'takes the lead from'} **${name(f.leader)}**${same ? ' for the lead' : ''} on day ${s.day}` + (r ? `, ${plural(r.left, 'space')} from the ${goal}` : '') + '!' + (r && gap > 0 ? ` ${name(f.leader)} is ${plural(gap, 'space')} behind.` : ''))) { f.leadDay = null; return; }
    }
    if (lead) f.leader = lead;
    // A race for the exit: two or more players within one roll while the podium still lets one out a day.
    // Posts right away (the timing is the point) and again only when someone new joins the race.
    if (s.status === 'running' && s.settings.oneFinishPerDay !== false && s.finishOrder.length < 3) {
      const sides = s.settings.dieSides || 4;
      const near = Object.keys(s.players).map((pid) => {
        const pl = s.players[pid]; if (!pl.route || pl.finished || pl.pos < 0) return null;
        const l = E.exitIndex(s, pl) - pl.pos; return l >= 1 && l <= sides ? { pid, left: l } : null;
      }).filter(Boolean).sort((a, b) => a.left - b.left);
      f.raced = f.raced || [];
      if (near.length >= 2 && near.some((x) => !f.raced.includes(x.pid))) {
        const list = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
        const shown = near.slice(0, 5), who = list(shown.map((x) => `**${name(x.pid)}** (${x.left} away)`)) + (near.length > 5 ? ` and ${near.length - 5} more` : '');
        const next = this.meta.nextCutoff ? ` The next day starts <t:${sec(this.meta.nextCutoff)}:t>.` : '';
        let text = `🏁 **Race to the ${goal}!** ${who} can ${near.length === 2 ? 'both' : 'all'} get out with one roll, but only one player can ${C.finishWords(t).verb} a day. The first one out takes the spot, so ${E.isAcc(s) ? 'finish a daily mission and roll early' : 'roll early'}.${next}`;
        if (s.settings.exactFinish) text += '\n🎯 Exact rolls only: ' + shown.map((x) => `${name(x.pid)} needs a **${x.left}**`).join(', ') + '.';
        if (!(await postNow('race', text))) return;
        near.forEach((x) => { if (!f.raced.includes(x.pid)) f.raced.push(x.pid); });
      }
    }
    // a new game day: one recap of the day that just ended, then that day's waiting moments are done
    if (f.recapDay == null) f.recapDay = s.day;
    if (s.day > f.recapDay) {
      if (['setback', 'big', 'leader', 'escape', 'gate'].some((k) => this.announcing(k))) {
        const card = await this.recapCard(f.recapDay);
        if (card && later(await this.discordPost('', true, card, 'recap'))) return;
      }
      f.recapDay = s.day;
    }
    if (f.capDay !== s.day) { f.capDay = s.day; f.n = 0; }
    f.q = f.q.filter((x) => x.day >= s.day);
    if (f.q.length && f.n < MOMENT_CAP && now >= (f.nextAt || 0)) {
      const g = this.groupMoments(f.q);
      let r = await this.discordPost(g.text, false, g.cards, 'moments');
      // Discord refused the cards: send the same moments as plain lines so they aren't lost
      if (r && r.status === 400 && g.cards.length) r = await this.discordPost(g.plain, false, null, 'moments');
      if (later(r)) return;
      f.q = []; f.n++; f.nextAt = now + MOMENT_GAP;
    }
    if (f.n >= MOMENT_CAP) f.q = [];   // the rest of today goes in tonight's recap
  }
  // Waiting moments as one post: everyone sent back to the start by the same space or card shares a line.
  groupMoments(q) {
    const s = this.state, out = [], seen = {};
    const name = (pid) => '**' + md((s.players[pid] || {}).name || 'Someone') + '**';
    const list = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
    const cards = [], cardLines = [];
    q.forEach((x) => {
      if (x.card && cards.length < 10) { cards.push(x.card); cardLines.push(x.line); return; }   // a clear gets its own card (Discord allows 10 a post)
      if (!x.group) { out.push(x.line); return; }
      if (seen[x.group.key]) { if (seen[x.group.key].pids.indexOf(x.group.pid) < 0) seen[x.group.key].pids.push(x.group.pid); return; }
      seen[x.group.key] = { g: x.group, pids: [x.group.pid], at: out.length }; out.push(null);
    });
    Object.keys(seen).forEach((k) => {
      const v = seen[k], g = v.g, what = g.what ? `*${/[!?.]$/.test(g.what) ? g.what : g.what + '!'}* ` : '';
      out[v.at] = `${g.art} ${what}${list(v.pids.map(name))} ${v.pids.length === 1 ? 'is sent back to the start' : 'are back at the start'}.`;
    });
    let text = '';
    for (const line of out) { if ((text + '\n' + line).length > 1900) { text += '\n…and more in tonight\'s recap.'; break; } text += (text ? '\n' : '') + line; }
    const plain = (text ? text + '\n' : '') + cardLines.join('\n');
    return { text, cards, plain: plain.slice(0, 1990) };
  }
  // A big clear as a Discord card: the song links to its BeatSaver page, the cover sits on the
  // right and the stripe is the player's board color. The line is the text version, used when a
  // post already holds 10 cards.
  clearCard(e, info, top) {
    const s = this.state, p = s.players[e.pid] || {}, key = (e.bsr || [])[0] || '', url = key ? 'https://beatsaver.com/maps/' + key : '';
    const who = md(p.name || 'Someone'), pct = (e.proof.acc * 100).toFixed(2) + '%', diff = diffName(e.proof.diff, e.proof.mode), song = info && info.n;
    const col = p.color || COLORS[Math.max(0, s.order.indexOf(e.pid)) % COLORS.length];
    const card = {
      title: song || (key ? 'Map ' + key : 'A map'), color: parseInt(String(col).replace('#', ''), 16) || 0xf2a33a,
      description: `✨ **${who}** cleared it at **${pct}**.` + (top ? '\n🏆 Best on this difficulty this game.' : ''),
    };
    if (url) card.url = url;
    if (info && info.h) card.thumbnail = { url: 'https://cdn.beatsaver.com/' + info.h + '.jpg' };
    const foot = [diff, info && info.a, info && info.m ? 'mapped by ' + info.m : ''].filter(Boolean).join(' · ');
    if (foot) card.footer = { text: foot.slice(0, 200) };
    const name = song ? (url ? `[**${md(song)}**](<${url}>)` : `**${md(song)}**`) : (key ? `\`!bsr ${key}\`` : 'a map');
    const line = `✨ **${who}** cleared ${name}` + (diff ? ` (${diff})` : '') + ` at **${pct}**` + (top ? ', the best on that map this game.' : '.');
    return { card, line };
  }
  // The nightly recap of one game day: rolls and clears, every setback, the big scores, who got
  // out and who's in front. Null when nobody did anything that day.
  async recapCard(day) {
    const s = this.state, t = this.theme(), goal = t.goal || 'exit', evs = s.events.filter((e) => e.day === day);
    const rolls = evs.filter((e) => e.t === 'roll').length, clears = evs.filter((e) => e.t === 'cleared').length;
    if (!rolls && !clears) return null;
    const name = (pid) => md((s.players[pid] || {}).name || 'Someone');
    const list = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
    const clip = (v) => (v.length > 1000 ? v.slice(0, 997) + '…' : v);
    const fields = [], hits = {};
    evs.forEach((e) => {
      const sp = e.space && s.board.spaces[e.space], kd = sp && t.kinds ? t.kinds[sp.kind] : null, card = e.card ? (s.cards || []).find((c) => c.id === e.card) : null;
      let label = null;
      if (e.t === 'start') label = kd ? kd.title : 'Back to the start';
      else if (e.t === 'move' && e.n <= -SETBACK) label = kd ? kd.title : card ? card.title : 'Pushed back';
      else if (e.t === 'warp') {
        const p = s.players[e.pid], r = p && p.route ? s.board.routes[p.route] : [];
        if (r.indexOf(e.space) - r.indexOf(e.to) >= SETBACK && r.indexOf(e.to) >= 0) label = kd ? kd.title : 'Swept back';
      }
      if (!label) return;
      const k = ((kd && kd.icon) || (card && card.art) || '💥') + ' ' + String(label).replace(/!+$/, '');
      const h = (hits[k] = hits[k] || { n: 0, who: {} }); h.n++; h.who[e.pid] = (h.who[e.pid] || 0) + 1;
    });
    Object.keys(hits).forEach((k) => {
      const h = hits[k], who = Object.keys(h.who).map((pid) => name(pid) + (h.who[pid] > 1 ? ' (' + h.who[pid] + ')' : ''));
      fields.push({ name: k, value: clip(plural(h.n, 'time') + ': ' + list(who)), inline: false });
    });
    const big = evs.filter((e) => e.t === 'cleared' && e.proof && e.proof.acc >= BIG_ACC).sort((a, b) => b.proof.acc - a.proof.acc);
    if (big.length) {
      const lines = [];
      for (const e of big.slice(0, 6)) {
        const key = (e.bsr || [])[0], song = key ? await this.songName(key) : '';
        lines.push(`**${name(e.pid)}** ${song ? md(song) : '!bsr ' + key}${e.proof.diff ? ' (' + diffName(e.proof.diff, e.proof.mode) + ')' : ''} ${(e.proof.acc * 100).toFixed(2)}%`);
      }
      if (big.length > 6) lines.push(`and ${big.length - 6} more`);
      fields.push({ name: '✨ Big scores', value: clip(lines.join('\n')), inline: false });
    }
    const out = evs.filter((e) => e.t === 'escaped');
    if (out.length) fields.push({ name: '🏁 Made it out', value: clip(list(out.map((e) => `**${name(e.pid)}** (${ordinal(e.place)})`))), inline: false });
    const racing = this.standingsAt(day);   // as the day ended, not after any early rolls the next day
    if (racing.length && s.status === 'running') {
      const a = racing[0], tied = racing.filter((r) => r.left === a.left), next = racing.find((r) => r.left > a.left);
      const head = tied.length > 1 ? `${list(tied.map((r) => '**' + name(r.pid) + '**'))} are tied for the lead` : `**${name(a.pid)}** leads`;
      // "N back" only when the next players walk the same spaces as the leader; another route is a different length.
      const nx = next ? racing.filter((r) => r.left === next.left) : [], route = (pid) => s.players[pid].route;
      const close = nx.length && nx.every((r) => tied.every((t) => E.sameTrackLeft(s, route(t.pid), t.left, route(r.pid), r.left)));
      const after = !nx.length ? '' : ` ${list(nx.map((r) => name(r.pid)))} ${nx.length > 1 ? 'are' : 'is'} ` + (close ? `${next.left - a.left} back.` : `next, ${plural(next.left, 'space')} from the ${goal}.`);
      fields.push({ name: '👑 Out front', value: clip(`${head}, ${plural(a.left, 'space')} from the ${goal}.` + after), inline: false });
    }
    const missions = evs.filter((e) => e.t === 'mission').length;
    const desc = (E.isAcc(s) ? `${plural(rolls, 'roll')} on day ${day}, and ${plural(missions, 'player')} finished a daily mission.` : `${plural(rolls, 'roll')} and ${plural(clears, 'map')} cleared on day ${day}.`) + (s.status === 'running' ? (E.isAcc(s) ? ` Day ${s.day} is open: finish a daily mission and roll your d4!` : ` Day ${s.day} is open, roll your d4!`) : '');
    return this.card('📰 Day ' + day + ' recap', { description: desc, fields: fields.slice(0, 10) });
  }
  // Who was still racing at the end of a game day and how far each had to go, read back from the
  // event log (the recap can post a few minutes into the next day, after someone has already rolled).
  standingsAt(day) {
    const s = this.state, out = [];
    for (const pid of s.order) {
      const p = s.players[pid], r = p && p.route ? s.board.routes[p.route] : null; if (!r) continue;
      let at = -1, gone = false;
      for (const e of s.events) {
        if (e.pid !== pid || e.day > day) continue;
        if (e.t === 'escaped') gone = true;
        else if (e.t === 'land' && e.space) at = r.indexOf(e.space);
        else if (e.t === 'move' && e.to != null) at = e.to;
        else if (e.t === 'warp' && e.to) at = r.indexOf(e.to);
        else if (e.t === 'start') at = -1;
      }
      // a player whose early moves have left the log: fall back to where they are now
      if (!gone && at === -1 && !s.events.some((e) => e.pid === pid && e.day <= day && /^(land|move|warp|start)$/.test(e.t))) { if (p.finished) gone = p.finished.day <= day; else at = p.pos; }
      if (!gone) out.push({ pid, left: r.length - 1 - at });
    }
    return out.sort((a, b) => a.left - b.left || s.order.indexOf(a.pid) - s.order.indexOf(b.pid));
  }
  // The one player out in front (nobody when it's a tie).
  leaderNow() {
    const s = this.state; if (!s || s.status !== 'running') return null;
    const r = E.ranking(s); if (!r.length) return null;
    if (r[1] && r[1].place === r[0].place) return null;
    return r[0].pid;
  }
  // Song name, artist, mapper and cover hash from BeatSaver, cached by key. Older cache entries
  // were just the name; those are looked up again once to pick up the rest.
  async songInfo(key) {
    const m = (this.meta.songs = this.meta.songs || {}); key = String(key).toLowerCase();
    if (m[key] && typeof m[key] === 'object') return m[key];
    const old = typeof m[key] === 'string' ? { n: m[key] } : null;
    if (!this.take(1)) return old;
    const r = await fetch((this.env.BS_API || 'https://api.beatsaver.com') + '/maps/id/' + key, { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
    if (!r || !r.ok) return old;
    const j = await r.json().catch(() => ({})), md0 = j.metadata || {}, v = (j.versions || [])[0] || {};
    const info = { n: String(md0.songName || j.name || '').slice(0, 80), a: String(md0.songAuthorName || '').slice(0, 60), m: String(md0.levelAuthorName || '').slice(0, 60), h: /^[0-9a-f]{40}$/i.test(v.hash || '') ? v.hash.toLowerCase() : '' };
    if (!info.n) return old;
    delete m[key]; m[key] = info;
    const ks = Object.keys(m); if (ks.length > 200) delete m[ks[0]];
    return info;
  }
  async songName(key) { const i = await this.songInfo(key); return (i && i.n) || ''; }


  game() {
    if (!this.state) {
      const themeId = this.clan().theme;
      this.dirty = true;
      this.state = E.createGame({ board: C.boardFor(mapSetFor(this.clan(), themeId), themeId), cards: C.cardsFor(themeId), themeId, title: C.themes[themeId].title, rng });
      this.meta = Object.assign(this.meta || {}, { nextCutoff: E.nextCutoff(this.state.settings) });
    }
    return this.state;
  }

  // Who can play. 'testers' (default): only the host and people the host lets in.
  // 'open': anyone who signs in (sign-in is still limited to the clan's Discord server).
  access() {
    if (!this.meta.access) {
      const seed = String(this.env.TESTERS || '').split(',').map((x) => x.trim()).filter(Boolean);
      this.meta.access = { mode: 'testers', allowed: seed, pending: [] };
    }
    return this.meta.access;
  }
  canUse(user) {
    if (!user) return false;
    const a = this.access();
    return !!user.isHost || a.mode === 'open' || a.allowed.includes(user.id);
  }
  accessFor(user) { return !user ? 'signin' : this.canUse(user) ? 'ok' : 'pending'; }
  async save() {
    this.countDays();
    await this.ctx.storage.put('state', this.state);
    await this.ctx.storage.put('meta', this.meta);
    const s = this.state;
    let next = !s ? null : s.status === 'signup' ? Math.min(s.startsAt && !(E.isHidden(s) && this.meta.hiddenStartWarned === s.startsAt) ? s.startsAt : Infinity, (s.hidden && s.hidden.until) || Infinity) : s.status === 'running' ? Math.min(this.meta.nextCutoff || Infinity, s.endsAt || Infinity) : null;
    // wake up for the day-before, one-hour and last-day posts too
    const f = this.meta.feed || {}, soon = [s && s.status === 'signup' && s.startsAt && !f.day ? s.startsAt - DAY : 0, s && s.status === 'signup' && s.startsAt && !f.hour ? s.startsAt - HOUR : 0, s && s.status === 'running' && s.endsAt && !f.lastcall ? s.endsAt - DAY : 0].filter((x) => x > Date.now());
    if (soon.length) next = Math.min(next || Infinity, ...soon);
    let want = Math.max(Date.now() + 1000, Math.min(next && isFinite(next) ? next : Date.now() + CHECK_EVERY, Date.now() + CHECK_EVERY));
    if (this.later) { want = Math.min(want, Date.now() + 60000); this.later = false; }
    const cur = await this.ctx.storage.getAlarm();
    if (!cur || cur > want) await this.ctx.storage.setAlarm(want);
  }
  pidFor(user) { return user ? 'd' + user.id : null; }

  async whoAmI(user) {
    this.useClan(user);
    const s = this.game(); const pid = this.pidFor(user);
    await this.catchUp();
    const status = this.accessFor(user);
    if (status === 'pending') {
      // Put them on the host's waiting list (once).
      const a = this.access();
      if (!a.pending.some((x) => x.id === user.id)) {
        a.pending.push({ id: user.id, name: String(user.name || '').slice(0, 60), avatar: user.avatar || '', at: Date.now() });
        if (a.pending.length > 100) a.pending.shift();
        s.seq++;
        await this.notifyHosts({ title: (user.name || 'Someone') + ' is waiting to get in', body: 'Open Host tools to let them in.', tag: 'wait-' + user.id });
        await this.save();
      }
    }
    await this.visit(user);
    if (this.dirty) { this.dirty = false; await this.save(); }
    if (E.isHidden(s) && !user.isHost) return { pid: null, access: status, startsAt: null, theme: null, hidden: this.hiddenInfo(), hall: this.meta.hall || [] };
    return { pid: status === 'ok' && pid && s.players[pid] ? pid : null, access: status, startsAt: s.status === 'signup' ? s.startsAt || null : null, theme: s.themeId };
  }
  // What a player may know about a hidden game: when it reveals, and whether it's an AccSaber game (for How it works).
  hiddenInfo() {
    const s = this.state;
    return { until: (s.hidden && s.hidden.until) || null, acc: E.isAcc(s) };
  }

  async getState(user, since) {
    this.useClan(user);
    const s = this.game(); const pid = this.pidFor(user);
    await this.catchUp();
    // Anyone signed in can watch. Only approved players can join and play (checked in act()).
    if (!user) return { error: 'Sign in with Discord to see the game.', code: 'no-access', access: 'signin' };
    const canPlay = this.canUse(user);
    // The next board is a secret until the reveal: an open page reloads into the between-games page.
    if (E.isHidden(s) && !user.isHost) return { hidden: this.hiddenInfo(), hall: this.meta.hall || [] };
    const me = canPlay && pid && s.players[pid] ? pid : null;
    if (me && !this.invisible(user)) this.seen(me);
    await this.visit(user);
    const chat = await this.chatLink();
    if (this.dirty) { this.dirty = false; await this.save(); }
    const acc = await this.accReadInfo(user);
    if (since === s.seq) return { state: null, me, canPlay, online: this.onlineNow(), chat, acc };
    // The first load also brings the popups this player has seen on their other devices.
    const seen = since === -1 ? await this.seenFlags(user) : undefined;
    const out = { state: E.publicState(s), me, canPlay, isHost: !!user.isHost, user: { id: user.id, name: user.name, avatar: user.avatar }, online: this.onlineNow(), hall: this.meta.hall || [], admins: this.admins(), chat };
    out.accClan = this.accClanWant() ? this.clan().accClanName : '';
    out.accClanSlug = this.accClanWant();   // the Missions button opens this clan's missions tab
    out.accLogin = this.accSignin(); out.accLink = await this.accLinkName(user);   // the join panel's Sign in with AccSaber
    out.acc = acc;
    out.asked = this.joinAsks().some((x) => x.id === String(user.id));
    if (seen) out.seen = seen;
    if (user && user.isHost) { out.joinAsks = this.joinAsks(); out.access = this.access(); out.discord = this.discordInfo(); out.undo = this.undoInfo(); out.hostOut = this.hostOut(user); out.invisible = this.invisible(user); }
    return out;
  }

  // AccSaber games: when the game last read AccSaber, when the next background read is due (the alarm, not
  // before the 3-minute gap accRead keeps) and since when AccSaber hasn't answered. The page's line under
  // Check my missions. null for map games, or before the first read.
  async accReadInfo(user) {
    const s = this.state;
    if (!E.isAcc(s) || s.status === 'finished' || (!this.meta.accLast && !this.meta.accDown)) return null;
    let next = null;
    try { next = await this.ctx.storage.getAlarm(); } catch { next = null; }
    // An alarm inside accRead's 3-minute gap skips the read (the day's turn is forced, so that one reads), and the
    // read comes one CHECK_EVERY later.
    if (next && this.accAt && next < this.accAt + 3 * 60000 && next !== this.meta.nextCutoff) next += CHECK_EVERY;
    // own: this player's AccSaber sign-in reads their missions directly ('on'), or it's gone ('lost': sign in again).
    // ownAt: its last good read. ownDown: since when it gets no answer.
    const o = (user && (this.accOwnAt || {})[user.id]) || {};
    return { at: this.meta.accLast || null, next: next || null, down: this.meta.accDown || null, own: await this.accOwnState(user), ownAt: o.ok || null, ownDown: o.down || null };
  }

  // "Seen once" flags per Discord account (How to play, While you were away, score reveals, badges, the map swap
  // notice, the finale). Kept apart from the game state: nothing here changes the game. A device sends what it
  // marked; each key keeps whichever value has seen more (E.mergeSeen), so two devices never undo each other.
  // (Not the same as seen(pid) and seenAt below, which track who is online.)
  async seenFlags(user) {
    try { const f = await this.ctx.storage.get('seen:' + user.id); return f && typeof f === 'object' ? f : {}; } catch { return {}; }
  }
  async saveSeen(user, flags) {
    if (!flags || typeof flags !== 'object' || Array.isArray(flags)) return { ok: false };
    const keys = Object.keys(flags).filter((k) => E.seenKeyOk(k) && typeof flags[k] === 'string' && flags[k].length <= 2000).slice(0, 20);
    if (!keys.length) return { ok: true };
    const cur = await this.seenFlags(user);
    let changed = false;
    for (const k of keys) {
      const v = E.mergeSeen(k, cur[k], flags[k]);
      if (v !== cur[k]) { delete cur[k]; cur[k] = v; changed = true; }
    }
    if (!changed) return { ok: true };
    // Old games' keys pile up: keep the 60 most recently changed. How to play is for every game, so it stays.
    const all = Object.keys(cur).filter((k) => !/^cg\.seenHow/.test(k));
    for (const k of all.slice(0, Math.max(0, all.length - 60))) delete cur[k];
    await this.ctx.storage.put('seen:' + user.id, cur);
    return { ok: true };
  }

  // Every action goes through here so a join that gets turned away is logged for the host (Host tools, Today, Sign-in problems).
  // net: where the request came from (netOf), for the log only.
  async act(user, action, a, net) {
    const r = await this.actRun(user, action, a);
    // What a refused join found (the BeatLeader profile and so on) is for the host's log, never sent back to the page.
    const seen = r && r.seen; if (seen) delete r.seen;
    if (r && r.error && (action === 'join' || action === 'askJoin') && SIGNIN_JOIN_CODES.has(r.code)) {
      try {
        // What they typed in the box (the page sends it as typed beside the ID it read from it); the ID itself is bl.
        const raw = String((a && (a.typed != null ? a.typed : a.blId)) || ''), typed = String((a && a.blId) || '').match(/[A-Za-z0-9_-]+$/);
        // The invite-only case already sent the host a "waiting to get in" push, so it is logged without a second one.
        await this.logSignin({ ...(net || {}), ...(seen || {}), id: user.id, name: user.name, handle: user.handle, code: r.code, via: action, typed: raw, bl: typed ? typed[0].slice(0, 40) : '' }, { quiet: r.code === 'no-access' });
      } catch { /* the log never breaks a join */ }
    }
    return r;
  }

  async actRun(user, action, a) {
    this.useClan(user);
    const s = this.game(); const pid = this.pidFor(user);
    await this.catchUp();
    this.finishStart();   // so a finish on the first action after a deploy or a new game is still pushed
    if (!this.canUse(user)) return { error: 'This game is invite-only right now.', code: 'no-access' };
    const hostOnly = ['advance', 'approve', 'reject', 'setpos', 'card', 'unpause', 'giveWeekly', 'resetPlayer', 'removePlayer', 'clearPlayers', 'signups', 'clearRoute', 'settings', 'theme', 'newGame', 'clearGame', 'schedule', 'startNow', 'setEnd', 'endNow', 'accessMode', 'letIn', 'dismiss', 'removeAccess', 'discordPosts', 'discordTest', 'undo', 'hallRemove', 'hostPlays', 'invisible', 'hide', 'hallPics', 'approveJoin', 'declineJoin', 'clearSignins'];
    if (hostOnly.includes(action) && !user.isHost) return { error: 'Only the host can do that.', status: 403 };
    if (E.isHidden(s) && !user.isHost) return { error: 'The next game is still a secret. Watch your clan Discord for the reveal.', code: 'hidden' };
    if (s.status === 'finished' && ['join', 'askJoin', 'route', 'roll', 'verify', 'claim'].includes(action)) return { error: 'The game is over.', code: 'game-over' };
    const wasRunning = s.status === 'running';
    // Host changes keep a snapshot so the host can take the last few back.
    const snap = user.isHost && E.UNDOABLE.includes(action) ? { state: JSON.stringify(s), cut: this.meta.nextCutoff == null ? null : this.meta.nextCutoff, pre: s.seq, label: E.hostLabel(s, action, a) } : null;
    let result = {};
    try {
      switch (action) {
        case 'join': {
          if (user.isHost && this.hostOut(user)) return { error: "You're hosting this game, not playing. Switch that off in Host tools to join." };
          // Closed sign-ups don't stop someone already on the list from adding the sign-in this game needs.
          if (!E.signupsOpen(s) && !(s.players[pid] && this.unlinked(s.players[pid]))) return { error: 'Sign-ups are closed until the game starts.', code: 'signups-closed' };
          if (this.accSignin()) { result = await this.accJoin(user, pid); if (result.error) return result; break; }   // AccSaber games: no BeatLeader
          const bl = await this.blPlayer(a.blId);
          // A game with join checks: the BeatLeader profile must carry this Discord account, and pass the clan check.
          if (this.joinRule()) { const bad = this.linkErr(bl, user) || await this.clanErr(bl); if (bad) return { ...bad, seen: { ...bad.seen, profile: bl } }; }
          const taken = s.order.find((id) => id !== pid && s.players[id].blId === bl.id);
          if (taken) return { error: 'That BeatLeader profile is already in the game.', code: 'profile-taken', seen: { profile: bl, takenBy: s.players[taken].name } };
          const isNew = !s.players[pid];
          E.addPlayer(s, { id: pid, discordId: user.id, name: bl.name || user.name, avatar: bl.avatar || user.avatar, blId: bl.id });
          if (this.joinRule()) s.players[pid].checked = this.joinRule();   // which game's join checks they passed
          result = { pid };
          if (this.meta.joinAsks) this.meta.joinAsks = this.meta.joinAsks.filter((x) => x.id !== String(user.id));   // linked after all
          // Hosts hear about each new sign-up (not their own, and not someone just relinking a profile).
          if (isNew && !user.isHost) await this.tellSignup(pid);
          break;
        }
        // No Discord on their BeatLeader profile and they'd rather not add it: the host checks it's them and lets them in.
        // The clan check still runs. A profile linked to a different Discord account can't ask.
        case 'askJoin': {
          if (this.accSignin()) return { error: 'This game uses AccSaber sign-in now. Press Sign in with AccSaber to join.' };
          if (!this.joinRule()) return { error: 'This game has no join checks, so you can just join.' };
          if (!E.signupsOpen(s) && !s.players[pid]) return { error: 'Sign-ups are closed until the game starts.', code: 'signups-closed' };
          // On the list from an AccSaber game with no BeatLeader profile yet: they can ask too, to keep their spot.
          if (s.players[pid] && !this.unlinked(s.players[pid])) return { error: "You're already in this game." };
          const bl = await this.blPlayer(a.blId);
          if (bl.discord === String(user.id)) return { error: 'Your Discord is linked on BeatLeader now, so you can just join.' };
          if (bl.discord) return { error: "That BeatLeader profile is linked to a different Discord account, so the host can't let you in with it.", code: 'other-discord', seen: { profile: bl } };
          const bad = await this.clanErr(bl); if (bad) return { ...bad, seen: { ...bad.seen, profile: bl } };
          const taken = s.order.find((id) => s.players[id].blId === bl.id);
          if (taken) return { error: 'That BeatLeader profile is already in the game.', code: 'profile-taken', seen: { profile: bl, takenBy: s.players[taken].name } };
          const asks = (this.meta.joinAsks || []).filter((x) => x.id !== String(user.id) && x.game === s.id);
          asks.push({ id: String(user.id), name: String(user.name || '').slice(0, 60), avatar: user.avatar || '', blId: bl.id, blName: String(bl.name || '').slice(0, 60), game: s.id, at: Date.now() });
          this.meta.joinAsks = asks.slice(-50); s.seq++;
          await this.notifyHosts({ title: (user.name || 'Someone') + ' asked to join', body: (bl.name || 'Their BeatLeader profile') + " has no Discord linked on BeatLeader. Check it's them in Host tools.", tag: 'ask-' + user.id });
          result = { asked: true };
          break;
        }
        case 'approveJoin': {
          const id = String(a.id || ''), w = this.joinAsks().find((x) => x.id === id), dpid = 'd' + id;
          if (!w) return { error: 'That request is gone.' };
          if (!E.signupsOpen(s) && !s.players[dpid]) return { error: 'Sign-ups are closed until the game starts.', code: 'signups-closed' };
          if (s.players[dpid] && !this.unlinked(s.players[dpid])) return { error: "They're already in the game. Decline the request to clear it." };
          if (s.order.some((x) => s.players[x].blId === w.blId)) return { error: 'That BeatLeader profile is already in the game.' };
          const bl = await this.blPlayer(w.blId);
          if (bl.discord && bl.discord !== id) return { error: 'That BeatLeader profile is linked to a different Discord account now.' };
          const bad = await this.clanErr(bl); if (bad) return bad;
          E.addPlayer(s, { id: dpid, discordId: id, name: bl.name || w.name, avatar: bl.avatar || w.avatar, blId: bl.id });
          s.players[dpid].checked = this.joinRule(); s.players[dpid].manual = true;   // let in by the host without the Discord link
          this.meta.joinAsks = this.meta.joinAsks.filter((x) => x.id !== id); s.seq++;
          break;
        }
        case 'clearSignins': this.meta.signinLog = []; break;
        case 'declineJoin': { this.meta.joinAsks = (this.meta.joinAsks || []).filter((x) => x.id !== String(a.id)); s.seq++; break; }
        case 'route': result = this.mine(s, pid) && E.chooseRoute(s, pid, a.route); break;
        case 'react': result = E.react(s, pid, a.id, a.emoji, s.players[pid] ? null : { name: user.name, avatar: user.avatar }); break;
        case 'roll': {
          this.mine(s, pid);
          // AccSaber mode: a roll still locked looks for a newly finished mission first.
          if (E.isAcc(s) && (a.lifeline || ['mission', 'paused'].includes(E.canRoll(s, pid).code))) await this.accLook(pid, { by: pid });
          // Map game: a player paused for leaving the BeatLeader clan may have added it back.
          if (s.players[pid] && s.players[pid].paused === 'bl') await this.blClanCheck([pid]);
          // A lifeline roll whose check just found today's daily rolls as the daily instead: the lifeline stays.
          let life = !!a.lifeline;
          if (life && E.isAcc(s) && s.players[pid] && s.players[pid].rolledDay !== s.day && E.accDaily(s, s.players[pid])) life = false;
          // noWeekly: the page meant the day's roll (or a Roll again card). If the day turned over before it got here, only
          // the saved weekly bonus would be left, so refuse instead of quietly spending it.
          if (a.noWeekly && !life && E.isAcc(s)) {
            const c = E.canRoll(s, pid);
            // The page sends the day it saw: a new day means the reset took the roll; the same day means it was already
            // used (another tab or device, or a double tap).
            if (c.ok && c.bonus) return a.day != null && Number(a.day) === s.day
              ? { error: 'That roll was already used. Your weekly bonus roll is still saved.', code: 'roll-used' }
              : { error: 'The day turned over, so that roll is gone. Your weekly bonus roll is still saved.', code: 'turned-over' };
          }
          result = E.roll(s, pid, { rng, lifeline: life }); delete result.player; break;
        }
        case 'verify':
          this.mine(s, pid);
          if (E.isAcc(s)) {
            // auto: the open page's quiet check, own missions only. One that finds nothing changes nothing, so nothing is
            // saved or sent. One that finds something still pushes: the page may be open with the player in the headset.
            if (a && a.auto) { if (!(await this.accOwn(pid)).found) return { result: {}, acc: await this.accReadInfo(user) }; }
            else await this.accLook(pid, { by: pid, told: true });
            const p = s.players[pid]; result = { acc: { daily: E.accDaily(s, p), bonus: p.accBonus || 0, lifelines: E.lifeLeft(p), canRoll: E.canRoll(s, pid).ok, paused: !!p.paused } }; break;
          }
          if (s.players[pid] && s.players[pid].paused === 'bl') await this.blClanCheck([pid]);
          result = { cleared: await this.check(pid), paused: !!(s.players[pid] && s.players[pid].paused) }; break;
        case 'claim': {
          this.mine(s, pid); result = E.claimTask(s, pid, a.task, { url: webLink(a.url) });
          const p = s.players[pid], t = p.tasks.find((x) => x.id === a.task);
          await this.notifyHosts({ title: p.name + ' played a map', body: 'Says they played !bsr ' + (t ? t.bsr.join(' or ') : '?') + '. Approve it in Host tools.', tag: 'claim-' + pid + '-' + a.task });
          break;
        }
        // host
        case 'advance': if (s.status !== 'running') return { error: 'The game has not started yet.' }; if (E.isAcc(s)) await this.accRefresh({ force: true, cutoff: true }).catch(() => false); E.advanceDay(s); this.meta.nextCutoff = E.nextCutoff(s.settings); result = { day: s.day }; break;
        case 'approve': result = E.completeTask(s, a.pid, a.task, { by: 'host' }); break;
        case 'reject': E.rejectClaim(s, a.pid, a.task); break;
        case 'setpos': E.setPosition(s, a.pid, Number(a.pos), { apply: !!a.apply }); break;
        case 'card': E.hostCard(s, a.pid, a.card); break;
        case 'resetPlayer': E.resetPlayer(s, a.pid); break;
        case 'unpause': if (!E.unpause(s, a.pid)) return { error: 'No such player.' }; break;
        case 'giveWeekly': { const gw = E.giveWeekly(s, a.pid); if (gw) return { error: gw }; break; }
        case 'removePlayer': E.removePlayer(s, a.pid); break;
        case 'clearPlayers': if (!E.clearPlayers(s)) return { error: 'You can only clear sign-ups before the game starts.' }; break;
        case 'hide': {
          if (s.status !== 'signup') return { error: 'Only a game that has not started can be hidden.' };
          const until = a.until == null ? null : Number(a.until);
          if (a.on && until != null) {
            if (!(until > Date.now() + 60000)) return { error: 'Pick a reveal time in the future.' };
            if (s.startsAt && until >= s.startsAt) return { error: 'The reveal has to come before the start time.' };
          }
          if (a.on) E.hide(s, true, until); else E.reveal(s);
          break;
        }
        case 'signups': if (s.status !== 'signup') return { error: 'The game has already started.' }; if (a.closed) s.signupsClosed = true; else delete s.signupsClosed; s.seq++; break;
        case 'clearRoute': { const p = s.players[a.pid]; if (!p) return { error: 'That player is no longer in the game.' }; p.route = null; p.pos = -1; p.tasks = []; break; }
        case 'settings': {
          // AccSaber mode is locked in once the game starts: the rules can't switch mid-game.
          if (a.patch && 'accsaber' in a.patch && s.status === 'running' && !!a.patch.accsaber !== !!s.settings.accsaber) return { error: "AccSaber mode can't change while the game is running. Set it before the start or for the next game." };
          const allowed = ['exactFinish', 'oneFinishPerDay', 'oneRollPerDay', 'cutoffHour', 'cutoffMinute', 'timeZone', 'remindHour', 'accsaber', 'missionPush', 'finishPush'];
          for (const k of Object.keys(a.patch || {})) if (allowed.includes(k)) s.settings[k] = a.patch[k];
          // AccSaber mode follows AccSaber's day: it turns over at their daily reset, 4:00 AM UTC.
          if (a.patch && 'accsaber' in a.patch) {
            if (s.settings.accsaber) Object.assign(s.settings, { timeZone: 'UTC', cutoffHour: 4, cutoffMinute: 0 });
            else Object.assign(s.settings, { timeZone: E.DEFAULTS.timeZone, cutoffHour: E.DEFAULTS.cutoffHour, cutoffMinute: E.DEFAULTS.cutoffMinute });
            this.syncMaps();   // a theme with its own AccSaber board comes and goes with the mode
            await this.accVet();   // switching AccSaber mode changes the join checks: whoever hasn't passed this game's gets them now
          }
          this.meta.nextCutoff = E.nextCutoff(s.settings); result = s.settings; break;
        }
        case 'theme': {
          if (!C.themes[a.theme]) return { error: 'Unknown theme.' };
          s.themeId = a.theme; s.title = C.gameTitle(a.theme, s.board);
          const fresh = C.cardsFor(a.theme), words = Object.fromEntries(fresh.map((c) => [c.id, c]));
          // A theme with its own deck brings its cards before the game starts; once it's running, cards keep their effects and only take the new words.
          if (!E.sameCards(s.cards, fresh) && s.status !== 'running') E.swapCards(s, fresh);
          else s.cards = s.cards.map((c) => (words[c.id] ? { ...c, title: words[c.id].title, art: words[c.id].art, text: words[c.id].text, full: words[c.id].full } : c));
          this.syncMaps();
          break;
        }
        case 'newGame': {
          if (s.status === 'running') return { error: 'End this game first, then start the next one.' };
          if (s.status === 'signup' && !a.signup) return { error: 'This game is still in sign-ups.' };
          delete this.meta.accDown;   // a new game's "AccSaber isn't answering" starts from its own first read
          const themeId = C.themes[a.theme] ? a.theme : s.themeId;
          const board = a.board ? { ...a.board, custom: true } : C.boardFor(mapSetFor(this.clan(), themeId), themeId, s.settings.accsaber);
          const probs = E.checkBoard(board);
          if (probs.length) return { error: probs[0] };
          let keep = s.order.map((id) => s.players[id]);
          const startsAt = Number(a.startsAt) > Date.now() + 60000 ? Number(a.startsAt) : null;
          const endsAt = Number(a.endsAt) > (startsAt || Date.now()) + 3600000 ? Number(a.endsAt) : null;
          const revealAt = a.hide && Number(a.revealAt) > Date.now() + 60000 ? Number(a.revealAt) : null, now = !(startsAt || a.signup || a.hide);
          if (revealAt && startsAt && revealAt >= startsAt) return { error: 'The reveal has to come before the start time.' };
          if (now) await this.adoptLinks(keep);   // starts right away: who signed in with AccSaber before
          if (this.state !== s) return { error: 'The next game was already set up.' };   // pressed twice while AccSaber answered
          this.state = E.createGame({ board, cards: C.cardsFor(themeId), themeId, title: C.gameTitle(themeId, board), settings: s.settings, rng, status: 'signup', startsAt, endsAt });
          const g = this.state;
          if (a.hide) E.hide(this.state, true, revealAt);
          // A game that starts right away has no sign-ups left to wait for: whoever lacks its sign-in isn't carried over.
          let out = [];
          if (now) { out = keep.filter((p) => this.unlinked(p)); keep = keep.filter((p) => !out.includes(p)); }
          keep.forEach((p) => { E.addPlayer(this.state, { id: p.id, discordId: p.discordId, name: p.name, avatar: p.avatar, blId: p.blId, ...(p.accId ? { accId: p.accId } : {}) }); if (p.manual) this.state.players[p.id].manual = true; });
          this.meta.nextCutoff = null;
          if (this.meta.feed) this.meta.feed.game = null;   // a new game: its sign-up post can go out
          await this.tellUnlinked(out);
          if (!now) await this.accVet();   // carried-over players get this game's join checks
          else if (this.state === g) { g.signupsClosed = true; await this.startIt(); }   // no join or sign-ups post while AccSaber answers
          break;
        }
        // Wipe a game that's over: a fresh sign-up board with nobody on it and an empty thread.
        // A running game can't be cleared. Rules, who can play, Discord settings and the hall of fame stay.
        case 'clearGame': {
          if (s.status === 'running') return { error: 'This game is still running. End it first, then clear it.' };
          delete this.meta.accDown;
          const themeId = C.themes[a.theme] ? a.theme : s.themeId;
          const board = C.boardFor(mapSetFor(this.clan(), themeId), themeId, s.settings.accsaber);
          const startsAt = Number(a.startsAt) > Date.now() + 60000 ? Number(a.startsAt) : null;
          const endsAt = Number(a.endsAt) > (startsAt || Date.now()) + 3600000 ? Number(a.endsAt) : null;
          this.state = E.createGame({ board, cards: C.cardsFor(themeId), themeId, title: C.gameTitle(themeId, board), settings: s.settings, rng, status: 'signup', startsAt, endsAt });
          if (a.hide) E.hide(this.state, true, a.hide && Number(a.revealAt) > Date.now() + 60000 && (!startsAt || Number(a.revealAt) < startsAt) ? Number(a.revealAt) : null);
          this.state.seq = (s.seq || 0) + 1;   // keep counting up so open pages pick up the change
          this.meta.nextCutoff = null;
          if (this.meta.feed) this.meta.feed.game = null;   // a new game: its sign-up post can go out
          break;
        }
        case 'schedule': {
          if (s.status !== 'signup') return { error: 'The game has already started.' };
          if (a.startsAt == null) { s.startsAt = null; s.seq++; break; }
          const at = Number(a.startsAt);
          if (!(at > Date.now() + 60000)) return { error: 'Pick a start time in the future.' };
          if (E.isHidden(s) && (!s.hidden.until || s.hidden.until >= at)) return { error: s.hidden.until ? 'The start has to come after the reveal time.' : 'The board is hidden with no reveal time. Set a reveal time before the start first, or the game would start with nobody signed up.' };
          if (s.endsAt && s.endsAt < at + HOUR) return { error: 'The game ends before that. Move the end time first.' };
          // Moved away again: its countdown posts go out for the new time.
          const f = this.meta.feed;
          if (f && f.game === s.id) { (f.was = (f.was || []).slice(-9)).push({ at: s.startsAt, day: f.day, hour: f.hour }); if (at - Date.now() > DAY) f.day = false; if (at - Date.now() > HOUR) f.hour = false; }
          s.startsAt = at; s.seq++; break;
        }
        case 'setEnd': {
          if (s.status === 'finished') return { error: 'The game is already over.' };
          if (a.endsAt == null) { s.endsAt = null; s.seq++; break; }
          const at = Number(a.endsAt);
          if (!(at > Date.now() + 60000) || (s.startsAt && s.status === 'signup' && at <= s.startsAt)) return { error: 'Pick an end time in the future, after the start.' };
          s.endsAt = at; s.seq++; break;
        }
        case 'endNow': {
          if (!E.endGame(s, Date.now())) return { error: 'The game is not running.' };
          this.recordHall();
          await this.announceEnd();
          break;
        }
        case 'startNow': {
          if (s.status !== 'signup') return { error: 'The game has already started.' };
          if (s.endsAt && s.endsAt < Date.now() + HOUR) return { error: 'The end time is too close or already past. Move it or clear it first.' };
          await this.dropUnlinked();
          if (!(await this.startIt())) return { error: 'The game has already started.' };
          break;
        }
        // who can play
        case 'accessMode': { const ac = this.access(); if (a.mode !== 'open' && a.mode !== 'testers') return { error: 'Unknown mode.' }; ac.mode = a.mode; s.seq++; break; }
        case 'letIn': {
          const ac = this.access(), id = String(a.id || '');
          if (!/^\d{5,25}$/.test(id)) return { error: 'That is not a Discord user ID.' };
          if (!ac.allowed.includes(id)) ac.allowed.push(id);
          const w = ac.pending.find((x) => x.id === id);
          ac.names = ac.names || {}; if (w) ac.names[id] = w.name; else if (a.name) ac.names[id] = String(a.name).slice(0, 60);
          ac.pending = ac.pending.filter((x) => x.id !== id); s.seq++; break;
        }
        case 'hallPics': result = await this.fillHallPics(); break;
        case 'hallRemove': {
          const id = String(a.id || ''), hall = this.meta.hall || [];
          if (!hall.some((h) => h.id === id)) return { error: 'That game is not in the hall of fame.' };
          this.meta.hall = hall.filter((h) => h.id !== id);
          (this.meta.hallHidden = this.meta.hallHidden || []).push(id);   // so it never comes back on its own
          if (this.meta.hallHidden.length > 100) this.meta.hallHidden.shift();
          s.seq++; break;
        }
        case 'undo': {
          const top = this.undoList[this.undoList.length - 1];
          if (!top) return { error: 'There is nothing to undo.' };
          if (top.post !== s.seq && !this.clearUndoable(top)) return { error: 'Players have done things since then, so undoing it would wipe their moves too.' };
          const raw = await this.ctx.storage.get('undo:' + top.id);
          if (!raw) return { error: 'That change can no longer be undone.' };
          const old = blFix(JSON.parse(raw));
          old.seq = Math.max(old.seq || 0, s.seq) + 1;   // keep counting up so pages and event ids stay in order
          this.state = old; this.meta.nextCutoff = top.cut;
          E.swapRepeats(old);   // the state undone to may still hold a map the player has since cleared
          this.undoList.pop(); await this.ctx.storage.delete('undo:' + top.id);
          const below = this.undoList[this.undoList.length - 1];
          if (below && below.post === top.pre) below.post = old.seq;
          await this.ctx.storage.put('undoList', this.undoList);
          if (old.status !== 'finished' && this.meta.hall) this.meta.hall = this.meta.hall.filter((h) => h.id !== old.id);
          if (this.meta.feed && this.meta.feed.game !== old.id) delete this.meta.feed;   // don't re-announce a game we went back to
          result = { undone: top.label };
          break;
        }
        case 'invisible': {
          const id = String(user.id), l = (this.meta.invisible || []).filter((x) => x !== id);
          if (a.on) { l.push(id); if (this.seenAt && pid) delete this.seenAt[pid]; }
          this.meta.invisible = l; break;
        }
        case 'hostPlays': {
          const id = String(user.id), l = (this.meta.hostOut = this.meta.hostOut || []).filter((x) => x !== id);
          if (!a.plays) { if (s.players[pid]) return { error: 'You are signed up for this game. Take yourself off it in the Players tab first.' }; l.push(id); }
          this.meta.hostOut = l; s.seq++; break;
        }
        case 'discordPosts': {
          if (!POST_KINDS.includes(a.kind)) return { error: 'Unknown post.' };
          this.posts()[a.kind] = !!a.on; s.seq++; break;
        }
        case 'discordTest': {
          if (!this.webhook()) return { error: 'No Discord webhook is set up for this game yet.' };
          const r = await this.discordPost(`Test post from **${md(s.title)}**. Game posts will show up in this channel.`, true, null, 'test');
          if (!r || !r.ok) return { error: 'Discord did not accept the post' + (r && r.status ? ' (' + r.status + ').' : later(r) ? '. Discord asked to wait a moment; try again shortly.' : '.') };
          break;
        }
        case 'dismiss': { const ac = this.access(); ac.pending = ac.pending.filter((x) => x.id !== String(a.id)); s.seq++; break; }
        case 'removeAccess': { const ac = this.access(); ac.allowed = ac.allowed.filter((x) => x !== String(a.id)); s.seq++; break; }
        default: return { error: 'Unknown action.' };
      }
    } catch (e) {
      return { error: e.message || 'That did not work.', code: e.code };
    }
    // A host change that logged no event (the rules, the theme, a removed player, a cleared route) still has to reach
    // open pages: they only pick the game up again when its seq moves. A new game keeps counting up from the old one.
    if (snap && this.state === s && s.seq === snap.pre) s.seq++;
    else if (snap && this.state !== s && !(this.state.seq > s.seq)) this.state.seq = (s.seq || 0) + 1;
    await this.discordFeed();
    await this.finishPushes(user && user.isHost ? String(user.id) : null);   // a host who moved someone out already knows
    if (wasRunning && this.state.status === 'finished' && action !== 'endNow') { this.recordHall(); await this.announceEnd(); }
    if (snap) await this.pushUndo(snap, user);
    await this.save();
    if (this.state.players[pid] && !this.invisible(user)) this.seen(pid);
    // Hidden while this was under way: the board stays a secret.
    if (E.isHidden(this.state) && !user.isHost) return { error: 'The next game is still a secret. Watch your clan Discord for the reveal.', code: 'hidden' };
    const out = { result, state: E.publicState(this.state), me: this.state.players[pid] ? pid : null, canPlay: true, online: this.onlineNow(), hall: this.meta.hall || [], admins: this.admins(), asked: this.joinAsks().some((x) => x.id === String(user.id)), accLogin: this.accSignin(), accLink: await this.accLinkName(user), acc: await this.accReadInfo(user) };
    if (user.isHost) { out.joinAsks = this.joinAsks(); out.access = this.access(); out.discord = this.discordInfo(); out.undo = this.undoInfo(); out.hostOut = this.hostOut(user); out.invisible = this.invisible(user); }
    return out;
  }
  // Who has the game open right now. Open pages check in every 20 seconds while visible, so
  // anyone heard from in the last 50 seconds counts as online. Kept in memory only: no storage
  // writes per check-in, and if the game server restarts everyone simply shows up again on their next check.
  seen(pid) { (this.seenAt = this.seenAt || {})[pid] = Date.now(); }
  onlineNow() {
    const s = this.state, at = this.seenAt || {}, cut = Date.now() - 50000;
    return Object.keys(at).filter((pid) => at[pid] >= cut && s && s.players[pid]);
  }

  // Sessions for the host: when each signed-in person opened the game and when they left. An open
  // page checks in every 20 seconds while it's in front of them. Coming back within 10 minutes of
  // the last check-in continues the same visit, so a quick app switch (or the game server being
  // unloaded between check-ins) never splits one visit into many. Two weeks are kept.
  async visit(user) {
    if (!user || !user.id || user.isHost) return;   // hosts aren't logged
    const now = Date.now(), live = (this.visitLive = this.visitLive || {}), log = this.visits || (this.visits = []);
    await this.sweepVisits(now);
    const cur = live[user.id];
    if (cur && now - cur.last < VISIT_GAP) {
      cur.last = now;
      if (now - cur.saved > 120000) { cur.saved = now; cur.entry.last = now; await this.ctx.storage.put('visits', log); }
      return;
    }
    // Their latest visit, if it ended (or was last heard from) less than 10 minutes ago, carries on.
    let prev = null;
    for (let i = log.length - 1; i >= 0; i--) if (log[i].id === user.id) { prev = log[i]; break; }
    if (prev && now - (prev.end || prev.last) < VISIT_GAP) {
      const wasOpen = prev.end == null, quiet = now - prev.last;
      live[user.id] = { entry: prev, last: now, saved: wasOpen && quiet < 120000 ? prev.last : now };
      prev.end = null;
      if (user.name) prev.name = String(user.name).slice(0, 60);
      if (user.avatar) prev.avatar = String(user.avatar).slice(0, 300);
      // Save when it reopens or the saved check-in is getting old; otherwise memory is enough for now.
      if (!wasOpen || quiet >= 120000) { prev.last = now; await this.ctx.storage.put('visits', log); }
      return;
    }
    const entry = { id: user.id, name: String(user.name || '').slice(0, 60), avatar: String(user.avatar || '').slice(0, 300), start: now, last: now, end: null };
    log.push(entry);
    const cut = now - 14 * 86400000;
    while (log.length && (log.length > 1500 || (log[0].end || log[0].last) < cut)) log.shift();
    live[user.id] = { entry, last: now, saved: now };
    await this.ctx.storage.put('visits', log);
  }
  async sweepVisits(now) {
    const live = this.visitLive || {}, log = this.visits || [];
    let changed = false;
    // Gone quiet for 10 minutes: the visit ends at their last check-in.
    Object.keys(live).forEach((id) => { const v = live[id]; if (now - v.last >= VISIT_GAP) { v.entry.end = v.last; v.entry.last = v.last; delete live[id]; changed = true; } });
    // Nobody in memory (the server was unloaded): an open visit not heard from for 10 minutes ends at its last saved check-in.
    log.forEach((e) => { if (e.end == null && !live[e.id] && now - e.last >= VISIT_GAP) { e.end = e.last; changed = true; } });
    if (this.compactVisits()) changed = true;
    if (changed) await this.ctx.storage.put('visits', log);
  }
  // Joins any visits by the same person less than 10 minutes apart (also fixes logs split up before this rule).
  compactVisits() {
    const log = this.visits || [], live = this.visitLive || {}, keep = [], lastBy = {};
    let changed = false;
    log.forEach((e) => {
      const p = lastBy[e.id];
      if (p && e.start - (p.end != null ? p.end : p.last) < VISIT_GAP) {
        p.last = Math.max(p.last, e.last);
        p.end = p.end == null || e.end == null ? null : Math.max(p.end, e.end);
        if (live[e.id] && live[e.id].entry === e) live[e.id].entry = p;
        changed = true;
        return;
      }
      keep.push(e); lastBy[e.id] = e;
    });
    if (changed) { log.length = 0; keep.forEach((e) => log.push(e)); }
    return changed;
  }
  async visitLog(user) {
    if (!user || !user.isHost) return { error: 'Only the host can see this.' };
    const now = Date.now();
    await this.sweepVisits(now);
    const s = this.game(), live = this.visitLive || {};
    // "On now" means heard from in the last minute; within the 10-minute window but quiet is "away".
    return { now, visits: (this.visits || []).slice(-400).reverse().map((e) => {
      const lv = live[e.id] && live[e.id].entry === e ? live[e.id].last : null, last = lv || e.last;
      // Their Discord picture (visits logged before pictures were kept borrow one from a reaction).
      const avatar = e.avatar || ((s.fans || {})['d' + e.id] || {}).avatar || '';
      return { id: e.id, name: e.name, avatar, start: e.start, end: e.end, last, open: e.end == null && now - last < 60000, player: !!s.players['d' + e.id] };
    }) };
  }

  // Rolls and clears per game day, and rolls by hour (UTC), counted as moments happen and kept with the
  // game's meta. The thread only keeps the latest 800 moments, so the early days of a busy game would
  // otherwise fall off the Stats tab.
  countDays() {
    const s = this.state; if (!s) return;
    let t = this.meta.daily;
    if (!t || t.game !== s.id) t = this.meta.daily = { game: s.id, mark: 0, days: {}, hours: Array(24).fill(0) };
    for (const e of s.events) {
      if (e.id <= t.mark) continue;
      if (e.t !== 'roll' && e.t !== 'cleared' && e.t !== 'mission') continue;   // a mission counts as the day's clear in AccSaber games
      const d = t.days[e.day] || (t.days[e.day] = [0, 0]);
      if (e.t === 'roll') { d[0]++; t.hours[new Date(e.at || Date.now()).getUTCHours()]++; } else d[1]++;
    }
    if (s.events.length) t.mark = Math.max(t.mark, s.events[s.events.length - 1].id);
  }
  // The host's Stats tab: the daily tally, who has notifications on, people who signed in but never
  // joined, and GoatCounter's visitors and sources.
  async hostStats(user, fresh) {
    if (!user || !user.isHost) return { error: 'Only the host can see this.' };
    this.useClan(user);
    const s = this.game(), now = Date.now(), hostIds = hosts(this.env, this.clan()), a = this.access();
    await this.sweepVisits(now);
    this.countDays();
    const subs = this.meta.push || [], uids = new Set(subs.map((x) => x.uid));
    const uid = (pid) => (s.players[pid] && s.players[pid].discordId) || String(pid).replace(/^d/, '');
    const notify = { on: s.order.filter((pid) => uids.has(uid(pid))), devices: subs.filter((x) => !hostIds.includes(x.uid)).length };
    // Signed in but not on the board: the visit log, the waiting list, people let in and anyone who reacted.
    const out = {};
    const add = (id, name, avatar, last) => {
      id = String(id || ''); if (!id || s.players['d' + id] || hostIds.includes(id)) return null;
      const o = out[id] || (out[id] = { id, name: '', avatar: '', last: 0, visits: 0, reacted: false });
      if (name && !o.name) o.name = String(name); if (avatar && !o.avatar) o.avatar = String(avatar); if (last > o.last) o.last = last;
      return o;
    };
    for (const v of this.visits || []) { const o = add(v.id, v.name, v.avatar, v.end || v.last || v.start); if (o) o.visits++; }
    for (const w of a.pending) add(w.id, w.name, w.avatar, w.at);
    for (const id of a.allowed) add(id, (a.names || {})[id], '', 0);
    for (const f of Object.values(s.fans || {})) { const o = add(String(f.id).replace(/^d/, ''), f.name, f.avatar, 0); if (o) o.reacted = true; }
    const lurkers = Object.values(out).filter((o) => o.name).map((o) => ({ ...o, why: a.pending.some((w) => w.id === o.id) ? 'waiting' : a.mode === 'open' || a.allowed.includes(o.id) ? 'can-join' : 'looking' }))
      .sort((x, y) => y.last - x.last).slice(0, 100);
    // GoatCounter, cached for 10 minutes (Refresh skips the cache after a minute)
    let gc;
    if (!this.env.GC_TOKEN) gc = { error: 'no-key' };
    else {
      const c = this.gcCache, age = c ? now - c.at : Infinity;
      if (c && (age < (fresh ? 60000 : 600000))) gc = c.data;
      else { try { gc = await gcStats(this.env); this.gcCache = { at: now, data: gc }; } catch (e) { gc = c ? c.data : { error: e.message === 'auth' ? 'auth' : 'down' }; } }
    }
    const d = this.meta.daily || {};
    return { now, daily: { days: d.days || {}, hours: d.hours || [] }, notify, lurkers, gc };
  }

  // --- sign-in problems for the host ---
  // One log entry per failure, newest first, the last SIGNIN_LOG_MAX kept. Only plain facts go in: the player's Discord name, id
  // and username, the game, the error code and the reason, what they typed and which button, what the game found on BeatLeader
  // or AccSaber, and where the request came from (IP, network, place, browser). Never a token or the OAuth code. The IP and
  // the rest of netOf stay in this host-only log: pushes never carry them.
  // The host gets a push, but a player retrying the same thing inside SIGNIN_ALERT_GAP is only pushed for the first one.
  // A failure with no player attached (Discord never said who) that repeats in that window is counted on its entry.
  // opts.quiet: log only (the host already heard another way). opts.save: false when the caller saves afterwards.
  async logSignin(e, opts = {}) {
    const now = Date.now(), clan = this.clan();
    const t = signinText(e.code, { blClan: clan.blClanName, accClan: clan.accClanName, err: e.err });
    const what = signinText(e.code, { blClan: clan.blClanName, accClan: clan.accClanName }).what;
    const entry = { at: now, id: e.id ? String(e.id).slice(0, 30) : '', name: String(e.name || '').slice(0, 60), game: e.anyGame ? '' : String(clan.name || ''), code: String(e.code || 'unknown'), what, why: (e.vet ? 'Taken off the sign-up list at the check before the start. ' : '') + t.why, fix: t.fix };
    if (e.bl) entry.bl = String(e.bl).slice(0, 40);
    if (e.vet) entry.vet = true;
    if (e.handle) entry.handle = cleanText(e.handle, 40);
    if (e.err) entry.err = plainErr(e.err, 40);
    if (e.typed && cleanText(e.typed, 120)) entry.typed = cleanText(e.typed, 120);
    if (e.via === 'join' || e.via === 'askJoin') entry.via = e.via === 'askJoin' ? 'ask' : 'join';
    const pf = e.profile;
    if (pf && pf.id) {
      entry.blName = cleanText(pf.name, 60);
      entry.bl = String(pf.id).slice(0, 40);   // the profile BeatLeader resolved, which can differ from the ID typed
      if (pf.discord) { entry.blDiscord = String(pf.discord).replace(/\D/g, '').slice(0, 30); if (pf.discordName) entry.blDiscordName = cleanText(pf.discordName, 40); }
      if (Array.isArray(pf.clanTags)) entry.blClans = pf.clanTags.slice(0, 12).map((x) => cleanText(x, 16)).filter(Boolean);
    }
    if (e.acc && e.acc.id) { entry.acc = String(e.acc.id).slice(0, 40); entry.accName = cleanText(e.acc.name, 60) || entry.acc; }   // the AccSaber player they signed in as
    if (typeof e.accClan === 'string') entry.accClan = cleanText(e.accClan, 40);
    if (e.from) entry.from = String(e.from).replace(/\D/g, '').slice(0, 30);   // the Discord account that started someone else's AccSaber sign-in
    if (e.takenBy) entry.takenBy = cleanText(e.takenBy, 60);
    // A failure no game can be tied to goes into every game's log, so its IP, network and place stay out: other clans' hosts
    // should not see them.
    const net = e.anyGame ? { dev: e.dev } : e;
    if (ipOf(net.ip)) entry.ip = ipOf(net.ip);
    for (const k of ['isp', 'loc', 'dev']) if (net[k]) entry[k] = cleanText(net[k], 80);
    const log = this.meta.signinLog = Array.isArray(this.meta.signinLog) ? this.meta.signinLog : [];
    const same = !entry.id && log.find((x) => !x.id && x.code === entry.code && x.game === entry.game && now - x.at < SIGNIN_ALERT_GAP);
    // A repeat keeps the latest connection details (the IP can change between tries).
    if (same) { same.n = (same.n || 1) + 1; same.at = now; for (const k of ['ip', 'isp', 'loc', 'dev', 'err']) { if (entry[k]) same[k] = entry[k]; else delete same[k]; } log.splice(log.indexOf(same), 1); log.unshift(same); } else log.unshift(entry);
    // One person can't fill the log: past 20 of theirs, their oldest goes.
    const own = entry.id ? log.filter((x) => x.id === entry.id) : [];
    if (own.length > 20) log.splice(log.lastIndexOf(own[own.length - 1]), 1);
    if (log.length > SIGNIN_LOG_MAX) log.length = SIGNIN_LOG_MAX;
    let pushed = [];
    const seen = this.meta.signinSeen = this.meta.signinSeen || {};
    for (const k of Object.keys(seen)) if (now - seen[k] >= SIGNIN_ALERT_GAP) delete seen[k];
    const key = (entry.id || 'anon') + '|' + entry.code + '|' + entry.game;
    if (!opts.quiet && !seen[key]) {
      seen[key] = now;
      const hostIds = hosts(this.env, clan), skip = new Set(e.already || []);
      const mine = (x) => hostIds.includes(x.uid) && !skip.has(x.uid);
      pushed = [...new Set((this.meta.push || []).filter(mine).map((x) => x.uid))];
      const who = entry.name || (entry.id ? 'Discord ' + entry.id : 'Someone');
      await this.notifyHosts({ title: who + " couldn't sign in", body: t.what + (entry.game ? ' (' + entry.game + ').' : '.'), tag: 'signin-' + (entry.id || 'anon') + '-' + entry.code }, mine);
    }
    if (opts.save !== false) await this.save();
    return { pushed };
  }
  // The Worker's way in for a failure before any game was involved (see reportSignin).
  async signinFail(e) {
    this.useClan({ clan: { id: String(e.clan || '') } });
    this.game();
    return this.logSignin(e);
  }
  async signinLog(user) {
    if (!user || !user.isHost) return { error: 'Only the host can see this.' };
    this.useClan(user);
    return { now: Date.now(), max: SIGNIN_LOG_MAX, log: Array.isArray(this.meta.signinLog) ? this.meta.signinLog : [] };
  }

  // --- push notifications for hosts ---
  pushKeys() {
    const pub = String(this.env.VAPID_PUBLIC_KEY || '').trim(), priv = String(this.env.VAPID_PRIVATE_KEY || '').trim();
    return pub && priv ? { publicKey: pub, privateKey: priv, subject: this.env.GAME_PAGE || 'https://beatsabergames.com/' } : null;
  }
  async notifyHosts(msg, only) {
    const hostIds = hosts(this.env, this.clan());
    return this.pushTo((this.meta.push || []).filter((x) => (only ? only(x) : hostIds.includes(x.uid))), { ...msg, url: this.page('#host', 'push') });
  }
  // Hosts hear about every finish: "P1 escaped!" (Taco games "P1 made it!", from C.finishWords), "1st place on day 8 in <game>."
  // Host switch: settings.finishPush, on unless set to false. It keeps its own place in the event log, so it
  // never waits on the Discord feed; a new game, a first run or an undo that took events back starts again
  // from the newest event, so nothing from before is pushed. A host who finishes isn't told about their own,
  // and a host whose own action finished someone (a move in Host tools) isn't told either; the other hosts are.
  finishStart() {
    const s = this.state, m = this.meta, last = s.events.length ? s.events[s.events.length - 1].id : 0;
    if (!m.finPush || m.finPush.game !== s.id) { m.finPush = { game: s.id, ev: last }; this.dirty = true; }
  }
  async finishPushes(skip) {
    const s = this.state, m = this.meta, last = s.events.length ? s.events[s.events.length - 1].id : 0;
    if (!m.finPush || m.finPush.game !== s.id || last < m.finPush.ev) { m.finPush = { game: s.id, ev: last }; this.dirty = true; return; }
    if (last === m.finPush.ev) return;
    const fresh = s.events.filter((e) => e.id > m.finPush.ev && e.t === 'escaped');
    m.finPush.ev = last; this.dirty = true;
    if (s.settings.finishPush === false || !fresh.length) return;
    const did = C.finishWords(C.themes[s.themeId]).did, hostIds = hosts(this.env, this.clan());
    for (const e of fresh) {
      const p = s.players[e.pid]; if (!p) continue;
      const own = /^d\d+$/.test(e.pid) ? e.pid.slice(1) : null;
      const subs = (m.push || []).filter((x) => hostIds.includes(x.uid) && x.uid !== own && x.uid !== skip);
      await this.pushTo(subs, { title: (p.name || 'Someone') + ' ' + did + '!', body: ordinal(e.place) + ' place on day ' + e.day + ' in ' + s.title + '.', tag: 'finish-' + e.pid });
    }
  }
  async pushTo(subs, msg) {
    const keys = this.pushKeys();
    if (!keys || !subs.length) return { sent: 0, failed: 0 };
    // Every theme shows its own character on the notification (docs/img/push/<theme>.png); a game with no theme, or a
    // hidden one, keeps the logo.
    const tid = this.state && this.state.themeId, th = C.themes[tid] || {};
    const payload = { title: msg.title, body: msg.body || '', tag: (this.clan().id + '-') + (msg.tag || 'chester'), url: msg.url || this.page('', 'push'), icon: C.themes[tid] && !E.isHidden(this.state) ? 'img/push/' + tid + '.png' : '' };
    const gone = new Set(); let sent = 0, failed = 0;
    await Promise.all(subs.map(async (sub) => {
      try {
        const st = await sendPush(sub, payload, keys);
        if (st === 404 || st === 410) gone.add(sub.endpoint);
        if (st >= 200 && st < 300) sent++; else failed++;
      } catch { failed++; }
    }));
    if (gone.size) this.meta.push = (this.meta.push || []).filter((x) => !gone.has(x.endpoint));
    return { sent, failed };
  }
  // What the "Notifications are on" push says this device will get. Players hear about mission pushes
  // (AccSaber games, unless the host turned them off) and the roll reminder at their own time, if it's on.
  pushTestBody(user, sub) {
    const s = this.state, acc = E.isAcc(s), mp = acc && s.settings.missionPush !== false, h = E.remindHour(s);
    let at = '';
    if (h != null && this.meta.nextCutoff) {
      const tz = validZone(sub && sub.tz) || (acc ? E.DEFAULTS.timeZone : s.settings.timeZone);
      try { at = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(E.reminderTime(this.meta.nextCutoff, h, tz))).replace(':00', ''); } catch { at = ''; }
    }
    const mission = 'tell you when your daily mission unlocks your roll';
    if (user.isHost) {
      const fin = s.settings.finishPush !== false ? C.finishWords(C.themes[s.themeId]).verbs : '';
      const host = acc ? 'This device will hear when someone signs up, asks to join' + (fin ? ', is waiting to get in or ' + fin + '.' : ' or is waiting to get in.') : 'This device will hear when someone signs up, is waiting to get in' + (fin ? ', has a run to approve or ' + fin + '.' : ' or has a run to approve.');
      return host + (mp && s.players[this.pidFor(user)] ? ' It will also ' + mission + '.' : '');
    }
    if (mp) return 'This device will ' + mission + (at ? ', and nudge you at ' + at + ' if your roll is still waiting.' : '.');
    if (at) return 'This device will remind you at ' + at + ' when your roll or ' + (acc ? 'daily mission' : 'map') + ' is waiting.';
    return 'This device is set up. The host has turned off reminders for this game.';
  }
  async pushOp(user, op, body) {
    this.useClan(user);
    this.game();
    if (!this.pushKeys()) return { error: 'Notifications are not set up on the server yet.' };
    if (!this.canUse(user)) return { error: 'The host has to let you in first.' };
    const list = (this.meta.push = this.meta.push || []);
    const sub = body && body.subscription;
    if (op === 'subscribe') {
      if (!sub || !/^https:\/\//.test(sub.endpoint || '') || !sub.keys || !sub.keys.p256dh || !sub.keys.auth
        || [[sub.endpoint, 1500], [sub.keys.p256dh, 200], [sub.keys.auth, 100]].some(([v, n]) => typeof v !== 'string' || v.length > n)) return { error: 'That device did not give a usable subscription.' };
      const label = String(body.label || 'Device').slice(0, 60), origin = String(body.origin || '');
      // The same device turning the bell on at the other address (old GitHub page vs beatsabergames.com) replaces its
      // copy from there, so nobody gets every notification twice. Copies saved before addresses were kept count as the first one.
      const first = origins(this.env)[0] || '';
      this.meta.push = list.filter((x) => x.endpoint !== sub.endpoint && !(origin && x.uid === user.id && x.label === label && (x.origin || first) !== origin));
      this.meta.push.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, uid: user.id, name: user.name, label, origin, tz: validZone(body.tz), at: Date.now() });
      // At most 8 devices each (their oldest goes first), so one person can't push everyone else off the list.
      const own = this.meta.push.filter((x) => x.uid === user.id);
      if (own.length > 8) this.meta.push = this.meta.push.filter((x) => x !== own[0]);
      if (this.meta.push.length > 200) this.meta.push.shift();
      await this.save();
      return { ok: true, devices: this.meta.push.filter((x) => x.uid === user.id).length };
    }
    if (op === 'unsubscribe') {
      this.meta.push = list.filter((x) => x.endpoint !== String(body && body.endpoint || ''));
      await this.save();
      return { ok: true };
    }
    if (op === 'test') {
      const ep = String(body && body.endpoint || '');
      const subs = (this.meta.push || []).filter((x) => x.uid === user.id && (!ep || x.endpoint === ep));
      const r = await this.pushTo(subs, { title: 'Notifications are on', body: this.pushTestBody(user, subs[0]), tag: 'test' });
      await this.save();
      if (r.sent) return { ok: true, sent: r.sent };
      return { error: r.failed ? 'The push did not go through. Turn notifications off and on again on this device.' : 'Turn on notifications on this device first.' };
    }
    return { error: 'Unknown notification action.' };
  }

  mine(s, pid) { if (!s.players[pid]) { const e = new Error('Join the game first.'); e.code = 'no-player'; throw e; } return true; }

  // --- BeatSaver / BeatLeader from the server ---
  async bs(key) {
    this.meta.hashes = this.meta.hashes || {};
    if (this.meta.hashes[key]) return this.meta.hashes[key];
    if (!this.take(1)) return '';
    const r = await fetch((this.env.BS_API || 'https://api.beatsaver.com') + '/maps/id/' + key, { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
    if (!r || !r.ok) return '';
    const j = await r.json().catch(() => ({}));
    const h = String(((j.versions || [])[0] || {}).hash || '').toUpperCase();
    if (h) this.meta.hashes[key] = h;
    return h;
  }
  async blPlayer(input) {
    const id = String(input || '').match(/[A-Za-z0-9_-]+$/);
    if (!id) throw coded('Enter your BeatLeader profile link or ID.', 'bl-input');
    const r = await fetch((this.env.BL_API || BL_API) + '/player/' + id[0], { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
    if (!r || r.status === 429 || r.status >= 500) throw coded("BeatLeader didn't answer. Try again in a minute.", 'bl-down');
    if (!r.ok) throw coded('No BeatLeader player found for that ID.', 'bl-notfound');
    const p = await r.json();
    const dc = (p.socials || []).find((x) => x.service === 'Discord');
    return { id: String(p.id), name: p.name, avatar: p.avatar || '', discord: dc ? String(dc.userId || '') : '', discordName: dc ? String(dc.user || '') : '', clans: (p.clans || []).map((c) => String(c.id)), clanTags: (p.clans || []).map((c) => String(c.tag || c.id)) };
  }
  // AccSaber mode: mission counts from AccSaber's public "Most missions done" leaderboards (daily and
  // weekly). There's no per-player lookup, so the pages are read until every player is found. Each
  // row is matched as text (no full parse) to keep the work small. Read at most every 3 minutes;
  // AccSaber itself refreshes the list about every 10.
  // AccSaber mode with a clan set for this server (wrangler.toml accClan): the clan players must be in.
  accClanWant() { const c = this.clan(); return E.isAcc(this.state) && c.accClan ? c.accClan : ''; }
  // A map game with a BeatLeader clan set for this server (wrangler.toml blClan): players must be in it.
  blClanWant() { const c = this.clan(); return !E.isAcc(this.state) && c.blClan ? c.blClan : ''; }
  // Map game with a BeatLeader clan: look at these players' BeatLeader clans and pause anyone who left it.
  // A player BeatLeader doesn't answer for is left alone (never paused on a failed lookup).
  async blClanCheck(pids) {
    const s = this.state, want = this.blClanWant();
    if (!want || s.status !== 'running') return;
    for (const pid of pids) {
      const p = s.players[pid];
      if (!p || !p.blId || p.finished || p.clanOk) continue;
      if (!this.take(1)) break;
      let bl; try { bl = await this.blPlayer(p.blId); } catch { continue; }
      if (E.blClanSeen(s, pid, bl.clans.includes(want))) this.dirty = true;
    }
  }
  // A few players each alarm, taking turns, so everyone is looked at about every hour or two.
  async blClanSweep() {
    const s = this.state;
    if (!this.blClanWant() || s.status !== 'running') return;
    const ids = s.order.filter((id) => s.players[id].blId && !s.players[id].finished && !s.players[id].clanOk);
    if (!ids.length) return;
    const off = (this.meta.blClanOff || 0) % ids.length, batch = ids.slice(off).concat(ids.slice(0, off)).slice(0, 5);
    this.meta.blClanOff = off + batch.length;
    await this.blClanCheck(batch);
  }
  // AccSaber games sign players up with their AccSaber login once the AccSaber app is set (ACC_CLIENT_ID in
  // wrangler.toml). Left empty, they go back to the BeatLeader join. Map games never use it.
  accSignin() { return E.isAcc(this.state) && !!accClientId(this.env); }
  // Which join checks this game has: 'acc2' (AccSaber sign-in, plus the AccSaber clan if one is set), 'acc' (AccSaber
  // clan through the BeatLeader join), 'bl' (BeatLeader clan) or '' (none).
  joinRule() { return this.accSignin() ? 'acc2' : this.accClanWant() ? 'acc' : this.blClanWant() ? 'bl' : ''; }
  // The join check's Discord half: the BeatLeader profile must carry this Discord account. null when it does.
  // A profile with no Discord on it gets code 'no-link', so the page can offer to ask the host instead.
  linkErr(bl, user) {
    if (bl.discord === String(user.id)) return null;
    if (!bl.discord) return { error: 'Link this Discord account on your BeatLeader profile first (beatleader.com, Settings, Socials), then sign up.', code: 'no-link' };
    return { error: 'That BeatLeader profile is linked to a different Discord account. Sign in with that one, or link this one on BeatLeader.', code: 'other-discord' };
  }
  // The join check's clan half: the AccSaber clan in AccSaber games, the BeatLeader clan in map games. null when it passes.
  async clanErr(bl) {
    const want = this.accClanWant(), blWant = this.blClanWant();
    if (blWant && !bl.clans.includes(blWant)) return { error: 'This game is for ' + this.clan().blClanName + ' on BeatLeader. Add ' + this.clan().blClanName + ' as one of your clans on beatleader.com, then sign up.', code: 'bl-clan' };
    if (want) {
      const au = await this.accUser(bl.id);
      if (au === undefined) return { error: "AccSaber didn't answer. Try again in a minute.", code: 'acc-down' };
      if (!au) return { error: 'There is no AccSaber profile for that BeatLeader account yet. Set one up on accsaber.com, then sign up.', code: 'acc-no-profile' };
      if (au.clan !== want) return { error: 'This game is for the ' + this.clan().accClanName + ' on AccSaber. Join the clan on accsaber.com, then sign up.', code: 'acc-clan', seen: { accClan: au.clan || '' } };
    }
    return null;
  }
  // People asking to join this game without the Discord link, waiting on the host.
  // AccSaber sign-in has nothing to ask for, so requests from before a mode switch wait out of sight.
  joinAsks() { if (this.accSignin()) return []; const id = this.state && this.state.id; return (this.meta.joinAsks || []).filter((x) => x.game === id); }
  // One player's AccSaber profile: { clan: slug or null, name, avatar }, null with no profile, undefined if AccSaber didn't answer.
  async accUser(id) {
    const r = await fetch((this.env.ACC_API || 'https://api.accsaber.com') + '/v1/users/' + encodeURIComponent(id), { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
    if (r && r.status === 404) return null;
    if (!r || !r.ok) return undefined;
    const u = await r.json().catch(() => null);
    if (!u) return undefined;
    const pic = [u.avatarUrl, u.cdnAvatarUrl].find((x) => /^https:\/\/\S+$/.test(String(x || '')));
    return { clan: u.clan && u.clan.slug ? String(u.clan.slug) : null, name: cleanText(u.name, 60), avatar: pic ? String(pic).slice(0, 300) : '' };
  }
  // --- AccSaber sign-in (AccSaber games) ---
  // Which AccSaber player a Discord account proved to be: { id, name, at }, kept beside the game (not in its state), so
  // the next AccSaber game doesn't ask again. The sign-in itself is kept separately, encrypted (Own missions, below).
  async accLinkOf(uid) { try { const l = await this.ctx.storage.get('acclink:' + uid); return l && l.id ? l : null; } catch { return null; } }
  // The page may start an AccSaber sign-in: only in an AccSaber game with the app set.
  async accOn(user) { this.useClan(user); this.game(); return this.accSignin(); }
  async accLinkName(user) { if (!user || !this.accSignin()) return ''; const l = await this.accLinkOf(user.id); return l ? l.name || l.id : ''; }
  // Someone finished AccSaber's sign-in (accFinish checked it's the same player who started it).
  async accLinked(user, who, net, tok) {
    this.useClan(user);
    const s = this.game(), p = s.players[this.pidFor(user)], was = E.accIdOf(p);
    if (E.isAcc(s) && s.status === 'running' && was && was !== who.id) {
      await this.logSignin({ ...(net || {}), id: user.id, name: user.name, handle: user.handle, code: 'acc-mid', acc: who });
      return { error: 'You\'re already playing this game with a different AccSaber account. You can switch before the next game starts.', code: 'acc-mid' };
    }
    // Already on the list: the sign-in and the spot go together. The profile has to pass the checks, or nothing changes (a
    // player switching accounts keeps the old one). No separate join, so closed sign-ups don't get in the way.
    if (E.isAcc(s) && s.status === 'signup' && p) {
      const c = await this.accCheck(who, p.id), fresh = this.state === s && s.status === 'signup' && s.players[p.id] === p;
      if (!fresh) return { error: 'The game changed while you were signing in. Try again.', code: 'acc-changed' };
      const bad = !c ? { code: 'acc-down', error: "AccSaber didn't answer. Try again in a minute.", seen: { acc: who } } : c.ok ? this.accTaken(who, p.id, who) : c;
      if (bad) {
        await this.logSignin({ ...(net || {}), id: user.id, name: user.name, handle: user.handle, code: bad.code, ...bad.seen });
        return { error: bad.error + (p.accId ? ' You\'re still signed up as ' + p.name + '.' : ''), code: bad.code };
      }
      this.accSeat(p.id, user, who, c.au);
      await this.ctx.storage.put('acclink:' + user.id, { id: who.id, name: who.name, at: Date.now() });
      await this.accTokPut(user.id, who.id, tok);
      await this.save();
      return { ok: true, name: who.name || who.id, seated: true };
    }
    await this.ctx.storage.put('acclink:' + user.id, { id: who.id, name: who.name, at: Date.now() });
    await this.accTokPut(user.id, who.id, tok);
    return { ok: true, name: who.name || who.id };
  }
  // --- Own missions ---
  // Each player's AccSaber sign-in, encrypted, at 'acctok:<discord id>': { id, iv, ct }, id being the AccSaber player it
  // belongs to. With it the game reads that player's own missions, which show a finished one long before the public list.
  // AccSaber swaps the refresh token on every use, so the new one is saved before anything else happens with it.
  // gen: a refresh passes the count it started from (accTokGen, one up for every sign-in). If the player signed in again
  // since, even in the moment this takes to encrypt, that one stays and this isn't saved.
  async accTokPut(uid, accId, tok, gen) {
    const G = (this.accTokGen = this.accTokGen || {});
    if (gen === undefined) G[uid] = (G[uid] || 0) + 1;
    delete (this.accOwnAt || {})[uid];
    if (!tok || !tok.at) { await this.ctx.storage.delete('acctok:' + uid); return; }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(uid + '|' + accId) }, await accKey(this.env), enc.encode(JSON.stringify(tok)));
    if (gen === undefined) G[uid]++;   // again as it's saved: a refresh that began while this was encrypting gives way too
    else if ((G[uid] || 0) !== gen) return false;
    await this.ctx.storage.put('acctok:' + uid, { id: accId, iv, ct: new Uint8Array(ct) });
    return String(iv);
  }
  async accTokGet(uid) {
    const v = await this.ctx.storage.get('acctok:' + uid); if (!v || !v.ct) return null;
    try { return { id: v.id, tag: String(v.iv), ...JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.iv, additionalData: enc.encode(uid + '|' + v.id) }, await accKey(this.env), v.ct))) }; } catch { return { id: v.id, tag: String(v.iv) }; }
  }
  // The sign-in is over (access removed on AccSaber, say). Not if the player signed in again while AccSaber answered.
  async accTokDrop(uid, tag) { const v = await this.ctx.storage.get('acctok:' + uid); if (v && String(v.iv) === tag) await this.accTokPut(uid, v.id, null); }
  async accOwnState(user) {
    if (!user || !this.accSignin()) return '';
    const l = await this.accLinkOf(user.id); if (!l) return '';
    const v = await this.ctx.storage.get('acctok:' + user.id).catch(() => null), p = this.state.players[this.pidFor(user)], o = (this.accOwnAt || {})[user.id] || {};
    // Still no answer after 6 hours of trying while the public list works: something is wrong with this sign-in, so offer a new one.
    const stuck = o.down && !this.meta.accDown && o.at - o.down > 6 * HOUR;
    return v && v.id === ((p && E.accIdOf(p)) || l.id) && !stuck ? 'on' : 'lost';
  }
  // A player's check: their own missions, then the public list when those showed nothing new. Paused for the clan: the
  // public list first, since it's the one that knows they're back.
  async accLook(pid, opts) {
    const p = this.state.players[pid], paused = !!(p && p.paused);
    if (paused) await this.accRefresh(opts);
    if (!(await this.accOwn(pid, opts)).found && !paused) await this.accRefresh(opts);
  }
  // Reads one player's own missions and counts them. { found }: something new. One read per player at a time (a refresh
  // token only works once), and at most one every 10 seconds.
  accOwn(pid, opts = {}) {
    const s = this.state, p = s.players[pid], at = (this.accOwnAt = this.accOwnAt || {}), busy = (this.accOwnBusy = this.accOwnBusy || {});
    const uid = p && p.discordId;
    if (!uid || !E.isAcc(s) || s.status !== 'running' || p.finished || !this.accSignin()) return Promise.resolve({ found: false });
    if (busy[uid]) return busy[uid];
    if (at[uid] && Date.now() - at[uid].at < 10000) return Promise.resolve({ found: false });
    return (busy[uid] = this.accOwnRead(uid, pid, opts).catch(() => ({ found: false })).finally(() => { delete busy[uid]; }));
  }
  async accOwnRead(uid, pid, opts) {
    const gen = (this.accTokGen || {})[uid] || 0;
    let tok = await this.accTokGet(uid);
    if (!tok || tok.id !== E.accIdOf(this.state.players[pid])) return { found: false };
    const now = Date.now(), o = (this.accOwnAt[uid] = { ...(this.accOwnAt[uid] || {}), at: now });
    const down = () => { o.down = o.down || now; return { found: false }; };
    let list = tok.at && now < tok.exp ? await this.accMine(tok.at) : 401;
    if (list === 401) {
      if (!tok.rt) { await this.accTokDrop(uid, tok.tag); return { found: false }; }
      const r = await accToken(this.env, { grant_type: 'refresh_token', refresh_token: tok.rt });
      // Refused: the sign-in is over. Unless AccSaber is refusing the app itself (a wrong secret), which isn't the player's.
      if (r && (r.status === 400 || r.status === 401)) { const why = await r.text().catch(() => ''); if (/client/i.test(why) && !/invalid_grant/i.test(why)) return down(); await this.accTokDrop(uid, tok.tag); return { found: false }; }
      const t = r && r.ok ? await r.json().catch(() => null) : null;
      if (!t || !t.access_token) return down();
      const next = { ...accKeep(t), rt: String(t.refresh_token || tok.rt) }, cur = await this.accTokGet(uid);
      if (!cur || cur.tag !== tok.tag) return { found: false };   // signed in again meanwhile: that one is newer
      const tag = await this.accTokPut(uid, tok.id, next, gen); if (!tag) return { found: false };
      this.accOwnAt[uid] = o; tok = { ...next, id: tok.id, tag };
      list = await this.accMine(next.at);
      if (list === 401) { await this.accTokDrop(uid, tok.tag); return { found: false }; }
    }
    if (!list) return down();
    o.ok = Date.now(); delete o.down;
    // The game can change while AccSaber answers: another player, another game, a new day (accOwn counts from its start).
    const s = this.state, p = s.players[pid];
    if (!p || E.accIdOf(p) !== tok.id) return { found: false };
    const seq0 = s.seq, found = E.accOwn(s, pid, list, Date.now());
    if (found) { this.dirty = true; this.accPushQueue(s.events.filter((e) => e.id > seq0), opts); await this.accPushFlush(); }
    return { found };
  }
  // The player's missions: the open list (it can still hold the ones just finished) plus the finished ones. An array, 401
  // when the sign-in isn't good any more, or null when AccSaber didn't answer (a 403 too: a block isn't the player's doing).
  async accMine(at) {
    const get = (q) => fetch(accApi(this.env) + '/v1/users/me/missions' + q, { headers: { 'user-agent': 'ChestersEscape', accept: 'application/json', authorization: 'Bearer ' + at }, signal: AbortSignal.timeout(10000) }).then(async (r) => (r.status === 401 ? 401 : r.ok ? await r.json() : null)).catch(() => null);
    const rows = (j) => (Array.isArray(j) ? j : (j && Array.isArray(j.content) && j.content) || []), t = (m) => Date.parse(m && m.completedAt) || 0;
    const [open, done] = await Promise.all([get(''), get('?completed=true')]);
    if (open === 401 || done === 401) return 401;
    if (!open && !done) return null;
    const l = rows(done), pages = Number((done && (done.totalPages || (done.page && done.page.totalPages))) || 1);
    // Several pages with the oldest first: the new ones are on the last page.
    const more = pages > 1 && l.length > 1 && t(l[0]) < t(l[l.length - 1]) ? await get('?completed=true&page=' + (pages - 1)) : null;
    return rows(open).concat(l, more && more !== 401 ? rows(more) : []);
  }
  // The AccSaber half of a join: the profile must exist, be in the clan (when one is set) and not be in the game already.
  // null when it passes; undefined when AccSaber didn't answer.
  async accCheck(link, pid) {
    const s = this.state, want = this.accClanWant(), au = await this.accUser(link.id), acc = { id: link.id, name: (au && au.name) || link.name };
    if (au === undefined) return undefined;
    if (!au) return { why: 'no AccSaber profile', code: 'acc-no-profile', error: 'AccSaber has no player profile for that account. Set one up on accsaber.com, then try again.', seen: { acc } };
    if (want && au.clan !== want) return { why: 'not in the ' + this.clan().accClanName + ' on AccSaber', code: 'acc-clan', error: 'This game is for the ' + this.clan().accClanName + ' on AccSaber. Join the clan on accsaber.com, then try again.', seen: { acc, accClan: au.clan || '' } };
    return this.accTaken(link, pid, acc) || { ok: true, au };
  }
  // Someone else in the game already plays as this AccSaber player. Before the start only a proven sign-in counts, so a
  // carried-over player can't hold on to somebody else's profile. While the game runs, everyone in it counts.
  accTaken(link, pid, acc) {
    const s = this.state, id = s.order.find((x) => x !== pid && (s.status === 'running' ? E.accIdOf(s.players[x]) : s.players[x].accId) === link.id);
    return id ? { why: 'AccSaber profile already in the game', code: 'acc-taken', error: 'That AccSaber profile is already in the game.', seen: { acc, takenBy: s.players[id].name } } : null;
  }
  async accJoin(user, pid) {
    const s = this.state, link = await this.accLinkOf(user.id);
    if (!link) return { error: 'Sign in with AccSaber to join.', code: 'acc-signin' };
    const mid = () => { const w = E.accIdOf(s.players[pid]); return s.status === 'running' && w && w !== link.id ? { error: 'You\'re already playing this game with a different AccSaber account. You can switch before the next game starts.', code: 'acc-mid', seen: { acc: link } } : null; };
    if (mid()) return mid();
    let c = await this.accCheck(link, pid);
    if (!c) return { error: "AccSaber didn't answer. Try again in a minute.", code: 'acc-down', seen: { acc: link } };
    // The game can change while AccSaber answers: it starts, ends, or someone else joins with the same profile.
    if (this.state !== s || s.status === 'finished') return { error: 'The game changed while you were joining. Try again.', code: 'game-over' };
    if (mid()) return mid();
    if (c.ok) c = this.accTaken(link, pid, { id: link.id, name: c.au.name || link.name }) || c;
    if (!c.ok) return { error: c.error, code: c.code, seen: c.seen };
    const isNew = !s.players[pid];
    this.accSeat(pid, user, link, c.au);
    if (isNew && !user.isHost) await this.tellSignup(pid);
    // Joining a running game: their count starts now, so a mission they finish next is found (the next background read is
    // up to 15 minutes away, and would take it as already done).
    if (s.status === 'running' && !(s.players[pid].acc && s.players[pid].acc.cur != null)) await this.accRefresh({ force: true, by: pid }).catch(() => false);
    return { pid };
  }
  // Put a checked AccSaber player on the list, or change who a listed player plays as.
  accSeat(pid, user, link, au) {
    const s = this.state, p0 = s.players[pid];
    if (p0 && E.accIdOf(p0) !== link.id) delete p0.acc;   // another account's mission counts
    E.addPlayer(s, { id: pid, discordId: user.id, name: au.name || link.name || user.name, avatar: au.avatar || user.avatar, accId: link.id });
    s.players[pid].checked = 'acc2'; s.seq++;
  }
  async tellSignup(pid) {
    const s = this.state, n = s.order.length, who = s.players[pid].name;
    await this.notifyHosts({ title: who + ' signed up', body: n + (n === 1 ? ' player is' : ' players are') + ' in ' + s.title + (s.status === 'signup' ? ' so far.' : ' now.'), tag: 'join-' + pid });
  }
  // On the list without this game's sign-in: an AccSaber game needs an AccSaber ID from the sign-in, and a map game needs a
  // BeatLeader profile (someone who only ever signed in with AccSaber has none). They keep their spot until the start.
  unlinked(p) { return this.accSignin() ? !p.accId : !E.isAcc(this.state) && !!p.accId && !p.blId; }
  // Listed players who signed in with AccSaber for an earlier game keep their spot, as long as the profile is still in the
  // clan (an AccSaber outage lets them through; the clan check pauses them later). The first one with a profile has it.
  async adoptLinks(list) {
    if (!this.accSignin()) return;
    for (const p of list) {
      if (p.accId || !p.discordId) continue;
      const link = await this.accLinkOf(p.discordId);
      if (!link || list.some((q) => q !== p && q.accId === link.id)) continue;
      const want = this.accClanWant(), au = this.take(1) ? await this.accUser(link.id) : undefined;
      if (p.accId) continue;   // they signed in themselves while AccSaber answered
      if (au === null || (au && want && au.clan !== want) || list.some((q) => q !== p && q.accId === link.id)) continue;
      if (E.accIdOf(p) !== link.id) delete p.acc;
      p.accId = link.id;
    }
  }
  async dropUnlinked() {
    await this.adoptLinks(this.state.order.map((id) => this.state.players[id]));
    const s = this.state, out = s.order.map((id) => s.players[id]).filter((p) => this.unlinked(p));
    if (!out.length) return;
    out.forEach((p) => E.removePlayer(s, p.id));
    s.seq++; this.dirty = true;
    await this.tellUnlinked(out);
  }
  async tellUnlinked(out) {
    if (!out.length) return;
    const what = this.accSignin() ? 'sign in with AccSaber' : 'link a BeatLeader profile';
    await this.notifyHosts({ title: plural(out.length, 'player') + ' taken off at the start', body: 'They didn\'t ' + what + ': ' + out.slice(0, 20).map((p) => p.name).join(', ') + (out.length > 20 ? ' and ' + (out.length - 20) + ' more' : '') + '. They can still join.', tag: 'unlinked' });
  }
  // accVet for AccSaber sign-in: carried-over players who linked AccSaber before get the clan check now. Anyone who
  // hasn't keeps their spot until the start (dropUnlinked).
  async accVetSignin() {
    const s = this.state, out = [];
    for (const pid of s.order.filter((id) => s.players[id].checked !== 'acc2')) {
      const p = s.players[pid];
      if (!p) continue;
      const link = p.accId ? { id: p.accId, name: p.name } : p.discordId && await this.accLinkOf(p.discordId);
      if (!link) continue;
      if (E.accIdOf(p) !== link.id) delete p.acc;
      if (p.accId !== link.id && !this.accTaken(link, pid)) { p.accId = link.id; s.seq++; this.dirty = true; }
      if (!this.take(1)) break;
      const c = await this.accCheck(link, pid);
      // No answer, or while waiting for it they came off the list, signed in themselves, or the game moved on.
      if (!c || this.state !== s || s.status !== 'signup' || s.players[pid] !== p || p.checked === 'acc2') continue;
      if (c.ok) p.checked = 'acc2';
      else {
        out.push(p.name + ' (' + c.why + ')'); E.removePlayer(s, pid);
        await this.logSignin({ id: p.discordId, name: p.name, code: c.code, ...c.seen, vet: true }, { quiet: true, save: false }).catch(() => null);
      }
      s.seq++; this.dirty = true;
    }
    await this.tellVet(out);
  }
  async tellVet(out) {
    if (out.length) await this.notifyHosts({ title: (out.length === 1 ? 'A sign-up was' : out.length + ' sign-ups were') + ' taken off', body: 'They didn\'t pass this game\'s join checks: ' + out.join(', ') + '. They can join again once that\'s fixed.', tag: 'acc-vet' });
  }
  // A game with join checks (an AccSaber clan, or a BeatLeader clan for map games): players who got in without
  // this game's checks (carried over from the last game, or signed up before AccSaber mode was switched) are
  // checked before the start. Anyone who fails is taken off the sign-up list and can join again once it's
  // fixed; the host hears who. If BeatLeader or AccSaber doesn't answer, that player is tried again next pass.
  async accVet() {
    const s = this.state, rule = this.joinRule(), want = this.accClanWant(), blWant = this.blClanWant();
    if (!rule || s.status !== 'signup') return;
    if (rule === 'acc2') return this.accVetSignin();
    const out = [];
    const passed = (p) => p.checked === rule || (rule === 'acc' && p.accOk);   // accOk: AccSaber checks, before 'checked'
    for (const pid of s.order.filter((id) => !passed(s.players[id]))) {
      const p = s.players[pid];
      if (!p.blId || !p.discordId) continue;
      if (!this.take(2)) break;
      let why, wcode, vb = null, va;
      try {
        const bl = vb = await this.blPlayer(p.blId);
        if (bl.discord !== String(p.discordId) && !(p.manual && !bl.discord)) { why = 'Discord not linked on BeatLeader'; wcode = bl.discord ? 'other-discord' : 'no-link'; }
        else if (rule === 'bl') { why = bl.clans.includes(blWant) ? '' : 'not in ' + this.clan().blClanName + ' on BeatLeader'; wcode = 'bl-clan'; }
        else {
          const au = await this.accUser(bl.id);
          if (au === undefined) continue;
          why = !au ? 'no AccSaber profile' : au.clan !== want ? 'not in the ' + this.clan().accClanName + ' on AccSaber' : '';
          wcode = !au ? 'acc-no-profile' : 'acc-clan'; if (au) va = au.clan || '';
        }
      } catch { continue; }
      if (why) {
        out.push(p.name + ' (' + why + ')'); E.removePlayer(s, pid);
        // Also in the sign-in log with the fix; no second push, the "taken off" one below covers it.
        await this.logSignin({ id: p.discordId, name: p.name, code: wcode, bl: p.blId, profile: vb, accClan: va, vet: true }, { quiet: true, save: false }).catch(() => null);
      } else p.checked = rule;
      s.seq++; this.dirty = true;
    }
    await this.tellVet(out);
  }
  async accScan(ids) {
    const api = this.env.ACC_API || 'https://api.accsaber.com', counts = {}, known = { d: true, w: true };
    for (const pool of ['daily', 'weekly']) {
      const left = new Set(ids), k = pool[0];
      for (let page = 0; page < 20 && left.size; page++) {
        if (!this.take(1)) { known[k] = false; break; }
        const r = await fetch(`${api}/v1/statistics/missions/leaderboards/most-completed?pool=${pool}&page=${page}&size=600`, { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
        if (!r || !r.ok) { known[k] = false; if (k === 'd') known.down = true; break; }   // down: AccSaber itself failed, not our request budget
        const t = await r.text();
        for (const id of [...left]) {
          const i = t.indexOf('"player":{"id":"' + id + '"'); if (i < 0) continue;
          const j = t.lastIndexOf('"missionsCompleted":', i); if (j < 0) continue;
          const n = parseInt(t.slice(j + 20, j + 32), 10);
          if (isNaN(n)) continue;
          const c = (counts[id] = counts[id] || {}); c[k] = n; left.delete(id);
          // The row's clan, for the clan check: no "clan" key means no clan.
          let end = t.indexOf('"missionXp":', i); if (end < 0) end = t.length;
          const row = t.slice(i, end), ck = row.indexOf('"clan":');
          if (c.c === undefined) { if (ck < 0 || row.startsWith('null', ck + 7)) c.c = null; else { const m = row.slice(ck).match(/"slug":"([^"]*)"/); if (m) c.c = m[1]; } }
        }
        if (t.indexOf('"last":true') >= 0) break;
        if (t.indexOf('"last":false') < 0) { known[k] = false; break; }   // not the list we expect
      }
    }
    return { counts, known };
  }
  // AccSaber mode: a push to each player when a read finds their daily mission, a weekly bonus roll or a
  // lifeline back (host switch: settings.missionPush, on unless set to false). Skipped: the daily push from
  // the read at the day's turn (that day is over) or from the player's own check (the page already said so),
  // and for a player who already rolled today or can't roll. The player's own Check my missions (opts.told)
  // pushes nothing at all: the page's toast already says what it found (a weekly bonus, a lifeline back).
  // Queued so a run that is out of outside requests sends the rest on the next one; anything older than
  // two hours is dropped.
  accPushQueue(evs, opts = {}) {
    const s = this.state;
    if (!E.isAcc(s) || s.status !== 'running' || s.settings.missionPush === false || !evs.length) return;
    const q = (this.meta.accPushQ = this.meta.accPushQ || []), at = Date.now();
    for (const e of evs) {
      const p = e.pid && s.players[e.pid];
      if (!p || p.finished || !/^d\d+$/.test(e.pid)) continue;
      if (opts.told && e.pid === opts.by) continue;
      let msg = null;
      if (e.t === 'mission') {
        if (opts.cutoff || e.pid === opts.by || p.rolledDay === s.day || !E.canRoll(s, e.pid).ok) continue;
        msg = { title: 'Daily mission found', body: 'Your roll is unlocked. Roll before the day turns over or it\'s gone.', tag: 'mission-' + e.day, cut: this.meta.nextCutoff };
      } else if (e.t === 'weekly' && !e.host) {
        msg = { title: 'Weekly bonus roll saved', body: 'You finished a weekly mission. Use the bonus roll any day you\'re not sitting out.', tag: 'weekly-' + E.accWeek(e.at) };
      } else if (e.t === 'lifeline-back') {
        // One read that sees both dailies after a lifeline roll gives two back: one push, the both-dailies one.
        if (e.refund && evs.some((x) => x.t === 'lifeline-back' && !x.refund && x.pid === e.pid && x.day === e.day)) continue;
        msg = { title: 'Lifeline back', body: (e.refund ? 'You finished a daily after your lifeline roll' : 'You finished both dailies') + (opts.cutoff ? '' : ' today') + '. You have ' + E.lifeLeft(p) + ' of ' + E.LIFELINES + ' lifelines.', tag: 'life-' + e.day };
      }
      if (msg) { q.push({ uid: e.pid.slice(1), at, ...msg, title: msg.title + ' in ' + s.title }); this.dirty = true; }
    }
  }
  async accPushFlush() {
    const q = this.meta.accPushQ;
    if (!q || !q.length) return;
    const now = Date.now(), left = [];
    for (const m of q) {
      if (now - m.at > 2 * HOUR) continue;
      const subs = (this.meta.push || []).filter((x) => x.uid === m.uid);
      if (!subs.length) continue;
      if (left.length || !this.take(subs.length)) { left.push(m); continue; }
      if (!m.cut) { await this.pushTo(subs, { title: m.title, body: m.body, tag: m.tag }); continue; }
      // The daily push names the reset in each device's own time ("Roll before 11 PM or it's gone.").
      const byTz = {};
      for (const x of subs) (byTz[validZone(x.tz) || E.DEFAULTS.timeZone] = byTz[validZone(x.tz) || E.DEFAULTS.timeZone] || []).push(x);
      for (const tz of Object.keys(byTz)) {
        let at = ''; try { at = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(m.cut)).replace(':00', ''); } catch { at = ''; }
        await this.pushTo(byTz[tz], { title: m.title, body: at ? 'Your roll is unlocked. Roll before ' + at + ' or it\'s gone.' : m.body, tag: m.tag });
      }
    }
    if (left.length) this.meta.accPushQ = left; else delete this.meta.accPushQ;
    this.dirty = true;
  }
  // One AccSaber read at a time: a check that comes in while one is running waits for it and uses
  // its result, instead of getting "no mission yet" from counts that are about to change.
  accRefresh(opts = {}) {
    if (this.accBusy) return this.accBusy.then((r) => (opts.force ? this.accRefresh(opts) : r));
    this.accBusy = this.accRead(opts).finally(() => { this.accBusy = null; });
    return this.accBusy;
  }
  async accRead(opts = {}) {
    const s = this.state, now = Date.now();
    if (!E.isAcc(s) || s.status === 'finished') return false;
    if (!opts.force && this.accAt && now - this.accAt < 3 * 60000) return false;
    const ids = [...new Set(s.order.map((id) => E.accIdOf(s.players[id])).filter(Boolean))];
    if (!ids.length) return false;
    this.accAt = now;
    const { counts, known } = await this.accScan(ids);
    // For the page's "last read" line: the last good daily read, and since when AccSaber hasn't answered.
    if (known.d) { this.meta.accLast = now; delete this.meta.accDown; this.dirty = true; }
    else if (known.down && !this.meta.accDown) { this.meta.accDown = now; this.dirty = true; }
    if (!known.d && !Object.keys(counts).length) return false;   // AccSaber didn't answer
    const want = this.accClanWant();
    // Not on the missions list yet (no missions ever): look up their clan one by one, a few at a time.
    // Taking turns, so everyone gets checked over a few reads, not just the same first five.
    const unseen = ids.filter((x) => !counts[x] || counts[x].c === undefined), off = (this.meta.accUserOff || 0) % (unseen.length || 1);
    if (want && unseen.length) this.meta.accUserOff = off + Math.min(5, unseen.length);
    if (want) for (const id of unseen.slice(off).concat(unseen.slice(0, off)).slice(0, 5)) {
      if (!this.take(1)) break;
      const u = await this.accUser(id);
      if (u) (counts[id] = counts[id] || {}).c = u.clan;
    }
    // Nobody in the game shows up in the clan: AccSaber probably renamed it (or the setting is wrong), so
    // don't pause everyone. The host hears about it once.
    let clanWant = want;
    const seen = ids.filter((x) => counts[x] && counts[x].c !== undefined);
    if (want && seen.length >= 3 && !seen.some((x) => counts[x].c === want)) {
      clanWant = '';
      if (!this.meta.clanWarned) { this.meta.clanWarned = Date.now(); await this.notifyHosts({ title: 'Clan check is off', body: 'Nobody in the game shows up in the ' + this.clan().accClanName + ' on AccSaber, so nobody was paused. The clan may have a new name on AccSaber.', tag: 'clan-off' }); }
    } else if (this.meta.clanWarned) delete this.meta.clanWarned;
    const seq0 = s.seq;
    if (E.accUpdate(s, counts, opts.at || now, known, !!opts.rebase && known.d, clanWant)) this.dirty = true;
    this.accPushQueue(s.events.filter((e) => e.id > seq0), opts);
    await this.accPushFlush();
    return known.d;
  }
  async check(pid) {
    const s = this.state, p = s.players[pid];
    if (!p || !p.blId) return [];
    // Open maps to clear, plus maps already cleared on BeatLeader in case they beat that score since.
    const done = s.events.filter((e) => e.t === 'cleared' && e.pid === pid && e.proof && e.proof.by === 'beatleader' && e.proof.diff);
    const tb = E.tallyOf(s, pid), tallyOpen = !!(tb && tb.best && tb.best.mode === undefined);
    const unknown = s.events.some((e) => e.t === 'cleared' && e.pid === pid && e.proof && e.proof.by === 'beatleader' && e.proof.mode === undefined) || tallyOpen;
    if (!p.tasks.length && !done.length && !unknown) return [];
    const keys = [...new Set(p.tasks.flatMap((t) => (t.bsr || []).concat(t.was || [])).concat(done.flatMap((e) => e.bsr || [])).concat(tallyOpen && tb.best.key ? [tb.best.key] : []))];
    const hashes = {};
    for (const k of keys) hashes[String(k).toLowerCase()] = await this.bs(String(k).toLowerCase());
    if (Object.values(hashes).some((h) => !h) && this.budget != null && this.later) { this.cutShort = true; return []; }
    if (!this.take(1)) { this.cutShort = true; return []; }
    const r = await fetch((this.env.BL_API || BL_API) + '/player/' + encodeURIComponent(p.blId) + '/scores?sortBy=date&order=desc&count=50', { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
    // BeatLeader down: a player who pressed Check BeatLeader hears so (the 15-minute sweep just tries again later).
    if (!r || r.status === 429 || r.status >= 500) { if (this.budget == null) throw coded("BeatLeader didn't answer. Try again in a minute.", 'bl-down'); return []; }
    if (!r.ok) return [];
    const j = await r.json().catch(() => ({}));
    const scores = (j.data || []).map(blScore);
    // Clears from before the mode was kept (Lawless looks like Expert+) get it from BeatLeader first, so
    // nothing below mixes a Lawless run up with a Standard one.
    if (unknown) { this.dirty = true; if (E.fillModes(s, pid, scores, hashes)) await this.backfillModes(pid, hashes); }
    const cleared = p.tasks.length ? E.matchScores(s, pid, scores, hashes) : [];
    E.improveClears(s, pid, scores, hashes);
    return cleared;
  }
  // The newest 50 scores didn't cover every old clear: page back through the player's scores (100 at a time,
  // at most 8 pages), then call whatever is still unknown Standard. Runs once per player; a page the
  // request budget can't pay for waits for the next run.
  async backfillModes(pid, hashes) {
    const s = this.state, p = s.players[pid], done = (this.meta.modeFill = this.meta.modeFill || {});
    if (!p || !p.blId) return;
    const key = s.id + ':' + pid, st = done[key] || (done[key] = { page: 1, fails: 0 });
    if (st.done) { E.assumeStandard(s, pid); return; }   // came back after the sweep finished (a restored backup): call them Standard
    for (; st.page <= 8; st.page++) {
      // keep some requests for Discord, same as the sweep between players
      if (this.budget != null && this.budget < 6) { this.later = true; this.cutShort = true; return; }
      if (!this.take(1)) { this.cutShort = true; return; }
      const r = await fetch((this.env.BL_API || BL_API) + '/player/' + encodeURIComponent(p.blId) + '/scores?sortBy=date&order=desc&count=100&page=' + st.page, { headers: { 'user-agent': 'ChestersEscape' } }).catch(() => null);
      const j = r && r.ok ? await r.json().catch(() => null) : null, rows = j && j.data;
      if (!rows) { if (++st.fails >= 3) break; return; }   // try again next run; after 3 failed runs give up
      if (!E.fillModes(s, pid, rows.map(blScore), hashes) || rows.length < 100) break;
    }
    if (E.fillModes(s, pid, [], hashes)) E.assumeStandard(s, pid);
    st.done = 1; this.dirty = true;
  }

  // Day rollover at the cutoff, plus a BeatLeader sweep for everyone still on a map.
  // Starts the game now, from sign-ups. AccSaber mode: day 1 counts from the missions read here.
  async startIt() {
    const s = this.state;
    if (E.isAcc(s)) await this.accRefresh({ force: true }).catch(() => false);
    if (this.state !== s || !E.startGame(s, Date.now())) return false;
    this.meta.nextCutoff = E.nextCutoff(s.settings);
    await this.announceStart();
    return true;
  }
  async announceStart() {
    if (!this.announcing('start')) return;
    const s = this.state, n = s.order.length, sp = this.routeSplit(), fields = [{ name: '👥 Players', value: String(n), inline: true }];
    if (sp.routes.length) fields.push({ name: '🛤️ Routes', value: sp.routes.map((r) => r.n + ' ' + r.name.replace(/ route$/i, '')).join(', ') + (sp.none ? `, ${sp.none} not picked yet` : ''), inline: true });
    if (s.endsAt) fields.push({ name: '🏁 Ends', value: `<t:${sec(s.endsAt)}:D>`, inline: true });
    const weekly = ' One roll a day, plus a saved bonus roll for your first weekly mission each AccSaber week.';
    const reset = E.isAcc(s) ? weekly + (this.meta.nextCutoff ? ` The daily roll resets with AccSaber's missions at <t:${sec(this.meta.nextCutoff)}:t> each day.` : '')
      : this.meta.nextCutoff ? ` One roll a day, and the roll resets at <t:${sec(this.meta.nextCutoff)}:t> each day.` : ' One roll a day.';
    await this.sendOrKeep(`🎲 **${md(s.title)} has started!** Day 1 is open: ` + (E.isAcc(s) ? `finish an AccSaber daily mission and roll your d4. Dailies too hard? Use one of your ${E.LIFELINES} lifelines. Finish a daily later that day and you get it back, and both dailies in a day earn one back.` : 'roll your d4 and play the map you land on.'), true,
      this.card('Play ' + s.title, { description: (n ? `${plural(n, 'player')} ${n === 1 ? 'is' : 'are'} off.` : 'Sign up and roll your first d4.') + reset, fields }), 'start');
  }

  // Once a game day per device, at the reminder hour in that device's own time zone: nudge
  // players who still have a roll or an open map. Runs from the alarm, so it lands within
  // 15 minutes of the time. Devices from before time zones were sent use the game's zone.
  async remind(now) {
    const s = this.state, h = E.remindHour(s), cutoff = this.meta.nextCutoff;
    if (s.status !== 'running' || h == null || !cutoff) return;
    const done = (this.meta.reminded = this.meta.reminded || {});
    const due = (this.meta.push || []).filter((sub) => done[sub.endpoint] !== s.day && now >= E.reminderTime(cutoff, h, sub.tz || s.settings.timeZone));
    if (!due.length) return;
    // keep a few requests for Discord and BeatLeader; the rest of the reminders go a minute later
    const room = this.budget == null ? due.length : Math.max(0, this.budget - 10);
    const now2 = due.slice(0, room);
    if (now2.length < due.length) this.later = true;
    this.take(now2.length);
    const byUid = {};
    for (const sub of now2) { done[sub.endpoint] = s.day; (byUid[sub.uid] = byUid[sub.uid] || []).push(sub); }
    for (const uid of Object.keys(byUid)) {
      const msg = E.reminderFor(s, 'd' + uid);
      if (msg) await this.pushTo(byUid[uid], { ...msg, title: `${msg.title} in ${s.title}`, tag: 'remind-' + s.day });
    }
    const live = new Set((this.meta.push || []).map((x) => x.endpoint));
    for (const k of Object.keys(done)) if (!live.has(k)) delete done[k];
  }

  async announceEnd() {
    const s = this.state;
    if (!this.announcing('end') || !s.final || !s.final.length) return;   // nobody played: nothing to announce
    // Medals follow the place, so players tied on spaces share one (two golds, then a silver).
    const medal = ['🥇', '🥈', '🥉'];
    const goal = this.theme().goal || 'exit', tot = this.totals(), out = s.final.filter((r) => r.escaped).length;
    const fields = s.final.filter((r) => r.place <= 3).slice(0, 6).map((r) => ({ name: `${medal[r.place - 1]} ${md(s.players[r.pid].name)}`, value: r.escaped ? `Day ${r.day}` : `${r.left} to go`, inline: true }));
    const done = E.isAcc(s) ? plural(tot.missions, 'player-day') + ' with a daily mission' : plural(tot.clears, 'map') + ' cleared';
    fields.push({ name: '📊 By the numbers', value: `${plural(s.final.length, 'player')} · ${done} · ${out} made it to the ${goal}`, inline: false });
    if (tot.best && s.players[tot.best.pid]) {
      const song = tot.best.key ? await this.songName(tot.best.key) : '';
      fields.push({ name: '✨ Highest accuracy', value: `**${md(s.players[tot.best.pid].name)}**, ${song ? md(song) : 'a map'}` + (tot.best.diff ? ` (${diffName(tot.best.diff, tot.best.mode)})` : '') + ` at ${(tot.best.acc * 100).toFixed(2)}%`, inline: false });
    }
    await this.sendOrKeep(`🏁 **${md(s.title)} is over!** Congrats to everyone who played.`, true, this.card('Final results', { fields }), 'end');
  }

  // Time-based changes that are due: the end, the reveal, the start and the day's turn. The alarm runs
  // these, and so does every page load and action, so a roll a second after the end or the reset
  // can't slip in before the alarm fires. One at a time: a second caller waits for the first.
  due(s, now) {
    if (!s) return false;
    if (s.status === 'running' && s.endsAt && now >= s.endsAt - 1000) return true;
    if (E.isHidden(s) && s.hidden.until && now >= s.hidden.until - 1000) return true;
    if (s.status === 'signup' && s.startsAt && now >= s.startsAt - 1000 && !(E.isHidden(s) && this.meta.hiddenStartWarned === s.startsAt)) return true;
    return s.status === 'running' && !!this.meta.nextCutoff && now >= this.meta.nextCutoff - 1000;
  }
  catchUp(now = Date.now()) {
    if (this.turning) return this.turning;
    if (!this.due(this.state, now)) return null;
    // Saved right away, so a post that went out is never sent again after a restart.
    this.turning = this.turn(now).then(() => { this.dirty = false; return this.save(); }).finally(() => { this.turning = null; });
    return this.turning;
  }
  async turn(now) {
    const s = this.state;
    if (s.status === 'running' && s.endsAt && now >= s.endsAt - 1000) {
      E.endGame(s, now); this.recordHall(); this.dirty = true;
      await this.announceEnd();
      return;
    }
    // Reveal time: the board shows and sign-ups open (the sign-up post goes out from discordFeed).
    if (E.isHidden(s) && s.hidden.until && now >= s.hidden.until - 1000) { E.reveal(s); this.dirty = true; this.later = true; }
    if (s.status === 'signup' && s.startsAt && now >= s.startsAt - 1000) {
      // Still hidden at the start (no reveal time, or it was cleared): don't start a game nobody could
      // sign up for. Tell the host once; it starts as soon as they reveal it.
      if (E.isHidden(s)) {
        if (this.meta.hiddenStartWarned !== s.startsAt) {
          this.meta.hiddenStartWarned = s.startsAt; this.dirty = true;
          await this.notifyHosts({ title: 'The game didn\'t start', body: 'It is still hidden, so nobody could sign up. Reveal it in Host tools and it starts right away.', tag: 'hidden-start' });
        }
        return;
      }
      await this.dropUnlinked();
      // AccSaber mode: the last mission counts before the start, so day 1 starts from them.
      if (E.isAcc(s)) await this.accRefresh({ force: true, at: s.startsAt - 1000 }).catch(() => false);
      if (!E.startGame(s, Math.max(now, s.startsAt))) return;   // it can run a second early, which at the Monday reset is still last week
      this.meta.nextCutoff = E.nextCutoff(s.settings, now + 1000); this.dirty = true;
      await this.announceStart();
    } else if (s.status === 'running' && this.meta.nextCutoff && now >= this.meta.nextCutoff - 1000) {
      // AccSaber mode: the day's last read, credited to the day that's ending, so a mission finished
      // late (and not seen yet because nobody had the page open) still counts for that day and week.
      // AccSaber's list lags about 10 minutes, so a mission in the last minutes counts for the new day.
      const cut = this.meta.nextCutoff;
      if (E.isAcc(s)) await this.accRefresh({ force: true, at: cut - 1000, cutoff: true }).catch(() => false);
      if (s.status !== 'running' || this.meta.nextCutoff !== cut) return;
      E.advanceDay(s);
      this.meta.nextCutoff = E.nextCutoff(s.settings, now + 1000); this.dirty = true;
    }
  }

  async alarm() {
    this.budget = Number(this.env.OUT_BUDGET) || 45; this.later = false;
    try { await this.alarmRun(); } finally { this.budget = null; }
  }
  async alarmRun() {
    const s = this.game();
    const now = Date.now();
    await this.sweepVisits(now);
    if (this.meta.accRebase) delete this.meta.accRebase;   // the old after-the-reset read, replaced by the day's last read in turn()
    if (s.status === 'signup') this.syncMaps();   // before a due start: the game starts on its theme's songs and spaces
    await this.catchUp(now);
    // AccSaber mode: keep everyone's mission counts fresh even when nobody has the page open, so the
    // reminders, the thread and the day's last read work from current counts.
    if (E.isAcc(s) && (s.status === 'running' || s.status === 'signup') && (this.budget == null || this.budget >= 20)) await this.accRefresh().catch(() => false);
    if (E.isAcc(s)) await this.accPushFlush().catch(() => {});   // pushes a busy run couldn't send
    if (s.status === 'signup' && (this.budget == null || this.budget >= 20)) await this.accVet().catch(() => {});
    if (s.status === 'running' && (this.budget == null || this.budget >= 20)) await this.blClanSweep().catch(() => {});
    // A new map list for a running game: swap it in even if nobody has opened the page yet.
    this.syncMaps();
    await this.remind(now);
    await this.discordFeed();
    if (s.status === 'running') {
      // Everyone on a map first, then a rotating batch of the rest (they may have beaten an old
      // clear). Kept small so a sweep stays well under the Worker's outside-request limit.
      const linked = s.order.filter((id) => s.players[id].blId);
      const busy = linked.filter((id) => s.players[id].tasks.length);
      const hasClears = new Set(s.events.filter((e) => e.t === 'cleared' && e.proof && e.proof.by === 'beatleader').map((e) => e.pid));
      const idle = linked.filter((id) => !s.players[id].tasks.length && hasClears.has(id));
      const off = (this.meta.sweepOff || 0) % (idle.length || 1);
      const take = Math.max(0, 30 - busy.length);
      const batch = idle.slice(off).concat(idle.slice(0, off)).slice(0, take);
      this.meta.sweepOff = off + batch.length;
      // more than 30 on a map: take turns, so nobody past the 30th waits forever
      const boff = (this.meta.busyOff || 0) % (busy.length || 1);
      const turn = busy.slice(boff).concat(busy.slice(0, boff)).slice(0, 30);
      let checked = 0;
      for (const pid of turn.concat(batch)) {
        if (this.budget != null && this.budget < 6) { this.later = true; break; }   // leave room for Discord posts
        this.cutShort = false;
        try { await this.check(pid); } catch { /* try again next sweep */ }
        if (this.cutShort) break;   // ran out partway: this player goes first next time
        checked++;
      }
      this.meta.busyOff = boff + Math.min(checked, turn.length);
    }
    await this.discordFeed();
    await this.finishPushes();
    await this.save();
  }
}
