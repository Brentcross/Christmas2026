#!/usr/bin/env node
// Crowd test: many phones join at once, then all play the whole hunt at the same time, against a local stand-in
// for the Firebase Realtime Database (the family's real database is never touched). It uses the sample hunt in
// tools/fixtures, so no real codes or riddles are needed. Checks that nobody's sign-up is lost or doubled, that
// codes and tasks work for everyone at once, that a reloaded phone or a team's second phone shows its own player,
// and how many live connections the night needs.
//   node tools/crowd-test.mjs [phones]      (default 40; needs playwright, like the other tests)
import http from 'node:http';
import fs from 'node:fs';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HUNT = JSON.parse(fs.readFileSync(join(ROOT, 'tools/fixtures/sample-hunt.json'), 'utf8'));
const SEALED = fs.readFileSync(join(ROOT, 'tools/fixtures/sample-hunt.sealed.js'), 'utf8');
const ST = HUNT.stations, NST = ST.length;
const PHONES = +(process.argv[2] || 40);
const PASS = 'test-passphrase';
const GAME = 'crowd-test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.json': 'application/json' };
const site = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/for-unto-us/hunt.sealed.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(SEALED); }
  const f = p.endsWith('/') ? p + 'index.html' : p;
  fs.readFile(join(ROOT, f), (err, b) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(b); });
});
await new Promise(r => site.listen(0, '127.0.0.1', r));
const SITE = `http://127.0.0.1:${site.address().port}/for-unto-us/`;

let failed = 0, passed = 0;
const fails = [];
function expect(ok, what) { if (ok) passed++; else { failed++; fails.push(what); console.log('FAIL ' + what); } return ok; }
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- stand-in database (REST + EventSource, like Firebase) ----------
let db = {}; const listeners = new Set();
const parts = p => p.split('/').filter(Boolean).map(decodeURIComponent);
function clean(v) {
  if (v && typeof v === 'object') { const out = Array.isArray(v) ? {} : {}; let any = false;
    for (const k of Object.keys(v)) { const c = clean(v[k]); if (c !== null) { out[k] = c; any = true; } } return any ? out : null; }
  return v === undefined ? null : v;
}
const stamp = v => JSON.parse(JSON.stringify(v), (k, x) => (x && typeof x === 'object' && x['.sv'] === 'timestamp' ? Date.now() : x));
function getAt(ps) { let n = db; for (const k of ps) { if (!n || typeof n !== 'object') return null; n = n[k]; } return n ?? null; }
function setAt(ps, v) {
  if (!ps.length) { db = clean(v) || {}; return; }
  let n = db; for (const k of ps.slice(0, -1)) { if (!n[k] || typeof n[k] !== 'object') n[k] = {}; n = n[k]; }
  const c = clean(v); if (c === null) delete n[ps.at(-1)]; else n[ps.at(-1)] = c; db = clean(db) || {};
}
const send = (res, ev, data) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
function broadcast(ps, kind, body) {
  for (const l of listeners) {
    const under = ps.length >= l.ps.length && l.ps.every((k, i) => ps[i] === k), above = l.ps.length > ps.length && ps.every((k, i) => l.ps[i] === k);
    if (under) { const rel = '/' + ps.slice(l.ps.length).join('/'); kind === 'patch' ? send(l.res, 'patch', { path: rel, data: body }) : send(l.res, 'put', { path: rel, data: getAt(ps) }); }
    else if (above) send(l.res, 'put', { path: '/', data: getAt(l.ps) });
  }
}
let writes = 0, streams = 0, maxStreams = 0;
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,PATCH,DELETE,OPTIONS'); res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') return res.end();
  const ps = parts(new URL(req.url, 'http://x').pathname.replace(/\.json$/, ''));
  if (req.method === 'GET') {
    if ((req.headers.accept || '').includes('text/event-stream')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const l = { ps, res }; listeners.add(l); streams = listeners.size; maxStreams = Math.max(maxStreams, streams);
      send(res, 'put', { path: '/', data: getAt(ps) }); res.on('close', () => listeners.delete(l)); return;
    }
    return res.end(JSON.stringify(getAt(ps)));
  }
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => {
    writes++;
    const v = body ? stamp(JSON.parse(body)) : null;
    if (req.method === 'PUT') { setAt(ps, v); broadcast(ps, 'put'); }
    if (req.method === 'DELETE') { setAt(ps, null); broadcast(ps, 'put'); }
    if (req.method === 'PATCH') { for (const k of Object.keys(v)) setAt(ps.concat(parts(k)), v[k]); const r = {}; for (const k of Object.keys(v)) r[k] = getAt(ps.concat(parts(k))); broadcast(ps, 'patch', r); }
    res.end(JSON.stringify(v));
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const DB = 'http://127.0.0.1:' + server.address().port;
const game = () => getAt(['games', GAME]) || {};
const run = v => { const out = []; if (v && typeof v === 'object') for (let i = 0; v[i] != null; i++) out.push(v[i]); return out; };

// ---------- devices ----------
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const pageErrors = [];
async function device(name, path, size) {
  const ctx = await browser.newContext(size || { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1:'), r => r.abort());
  await ctx.route(u => /\/for-unto-us\/config\.js/.test(u.pathname), r => r.fulfill({ contentType: 'text/javascript',
    body: `window.FOR_UNTO_US_CONFIG = { firebaseUrl: '${DB}', gameId: '${GAME}', gameHosts: ['Brent', 'Adam'], gameLists: { Brent: 'order', Adam: 'pairs' } };` }));
  const page = await ctx.newPage(); page.devName = name; page.ctx = ctx;
  page.on('pageerror', e => pageErrors.push(name + ': ' + e.message));
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'CLEAR' : undefined));
  await page.goto(SITE + path);
  return page;
}
const N = s => String(s || '').replace(/\s+/g, ' ').replace(/[\u2018\u2019]/g, "'").trim();
const txt = async p => N(await p.evaluate(() => document.body.textContent));
async function until(p, s, ms = 20000) {
  const want = N(s);
  try { await p.waitForFunction(w => { const t = document.body.textContent.replace(/\s+/g, ' ').replace(/[\u2018\u2019]/g, "'"); return t.includes(w); }, want, { timeout: ms, polling: 150 }); return true; } catch { return false; }
}

// ---------- the night ----------
const t0 = Date.now();
const mc = await device('MC', 'mc.html', { viewport: { width: 1440, height: 900 } });
await mc.getByLabel('MC passphrase').fill(PASS);
await mc.getByRole('button', { name: 'Go', exact: true }).click();
expect(await until(mc, 'Ready when you are', 20000), 'MC unlocks');
const tv = await device('TV', 'tv.html', { viewport: { width: 1920, height: 1080 } });

// The crowd: every third one is a team of two, the rest play solo.
const people = [];
for (let i = 0; i < PHONES; i++) people.push(i % 3 === 2 ? { name: `Team ${i}`, members: `Kid ${i}a, Kid ${i}b`, pin: String(1000 + i) } : { name: `Player ${i}`, pin: String(1000 + i) });
console.log(`Opening ${PHONES} phones...`);
const phones = [];
for (let i = 0; i < PHONES; i += 8) phones.push(...await Promise.all(people.slice(i, i + 8).map(p => device(p.name, ''))));
console.log(`... open (${Math.round((Date.now() - t0) / 1000)} s). Everyone joins at once.`);

async function register(page, { name, pin, members }) {
  const team = members != null;
  await page.getByRole('button', { name: team ? 'Make a team' : 'Play solo', exact: true }).click();
  await page.getByLabel(team ? 'Team name' : 'Your name').fill(name);
  if (team) await page.getByLabel('Who’s on the team?').fill(members);
  await page.getByLabel(/Choose a 4-digit PIN/).fill(pin);
  await page.getByRole('button', { name: team ? 'Make our team' : 'Join the hunt', exact: true }).click();
}
await Promise.all(phones.map((p, i) => register(p, people[i]).catch(e => expect(false, `${p.devName}: sign-up failed: ${e.message.split('\n')[0]}`))));
const joined = await Promise.all(phones.map(p => until(p, 'You’re in', 30000)));
expect(joined.every(Boolean), `all ${PHONES} phones joined at once (${joined.filter(Boolean).length} saw "You’re in")`);
await sleep(1500);
const recs = Object.values(game().players || {});
expect(recs.length === PHONES, `the database has ${recs.length} players (want ${PHONES}): no sign-up lost or doubled`);
expect(people.every(p => recs.some(r => r.name === p.name)), 'every name is in the database');
expect(await until(mc, `${PHONES} joined`, 15000), `MC: "${PHONES} joined"`);
for (const [i, p] of phones.entries()) if (!(await txt(p)).includes(people[i].name)) expect(false, `${p.devName}: shows its own name while waiting`);
expect(true, 'each waiting phone shows its own name');

// The same name twice: refused or kept apart, never merged into someone else's player.
{
  const dup = await device('Duplicate', '');
  await register(dup, { name: 'Player 0', pin: '9999' });
  await sleep(2500);
  const t = await txt(dup), n = Object.values(game().players || {}).filter(r => r.name === 'Player 0').length;
  expect(n === 1 && t.includes('Someone already has that name'), 'the same name again is refused (“Someone already has that name”), and no one is taken over');
  const id = Object.entries(game().players || {}).find(([, r]) => r.name === 'Player 0' && r.pinHash && n === 2 && r.createdAt === Math.max(...Object.values(game().players).filter(x => x.name === 'Player 0').map(x => x.createdAt)));
  if (n === 2 && id) { setAt(['games', GAME, 'players', id[0]], null); broadcast(['games', GAME, 'players', id[0]], 'put'); }
  await dup.ctx.close();
}

// A second phone for three of the teams, signed in with the team's PIN.
const teamIdx = people.map((p, i) => (p.members ? i : -1)).filter(i => i >= 0).slice(0, 3);
const seconds = [];
for (const i of teamIdx) {
  const s = await device(people[i].name + ' (2nd phone)', '');
  await s.getByRole('button', { name: 'Already signed up? Sign in' }).click().catch(() => {});
  await s.getByRole('button', { name: new RegExp('^' + people[i].name + '\\b') }).first().click();
  await s.getByLabel('PIN', { exact: true }).fill(people[i].pin);
  await s.getByRole('button', { name: 'Go', exact: true }).click();
  expect(await until(s, 'You’re in') && (await txt(s)).includes(people[i].name), `${people[i].name}: a second phone signs in with the team PIN and sees the team`);
  seconds.push({ page: s, i });
}

// Start.
await mc.getByRole('button', { name: 'Start the hunt', exact: true }).click();
const all = phones.concat(seconds.map(s => s.page));
const gotClue = await Promise.all(all.map(p => until(p, N(ST[0].clue).slice(0, 60), 30000)));
expect(gotClue.every(Boolean), `Start: clue 1 reaches every phone (${gotClue.filter(Boolean).length} of ${all.length})`);

// Everyone plays the whole hunt at once. Odd phones type codes, even phones "scan" them (the camera link).
async function solveTask(page, k) {
  const c = ST[k].challenge;
  if (!c) return true;
  if (c.type === 'together') { await page.getByRole('button', { name: c.button || 'We did it', exact: true }).click(); return until(page, 'Thank you.'); }
  if (c.type === 'word') { await page.getByRole('textbox', { name: 'Your answer' }).fill(c.answers[0]); await page.getByRole('button', { name: 'Check', exact: true }).click(); return until(page, 'Yes.'); }
  if (c.type === 'order') { for (const it of c.items) await page.getByRole('button', { name: it, exact: true }).click(); return until(page, 'That’s it.'); }
  if (c.type === 'gifts') {
    await page.getByRole('textbox', { name: 'Your gift' }).fill('Kindness from ' + page.devName);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await until(page, 'Kindness from ' + page.devName);
    await page.getByRole('button', { name: 'We’ve added our gifts', exact: true }).click();
    return until(page, 'He will treasure them.');
  }
  return true;
}
const timings = [], HALF = Math.max(0, Math.floor(NST / 2) - 1);
async function play(page, i) {
  const t = Date.now();
  for (let k = 0; k < NST; k++) {
    const step = `${page.devName} station ${k + 1}`;
    try {
      if (i % 2) { await page.getByRole('textbox', { name: 'Card code' }).fill(ST[k].code); await page.getByRole('button', { name: 'Open', exact: true }).click(); }
      else await page.evaluate(c => { location.hash = 's=' + c; }, ST[k].code);
      if (!await until(page, ST[k].title)) return expect(false, `${step}: the card didn’t open`);
      if (!await solveTask(page, k)) return expect(false, `${step}: the task wasn’t accepted`);
      const last = k === NST - 1;
      await page.getByRole('button', { name: last ? 'Finish' : 'Show the next clue', exact: true }).click();
      if (!last && !await until(page, N(ST[k + 1].clue).slice(0, 60))) return expect(false, `${step}: clue ${k + 2} didn’t show`);
      // Every fifth phone reloads halfway: it must come back to its own place.
      if (k === HALF && i % 5 === 0) {
        await page.reload();
        if (!await until(page, N(ST[HALF + 1].clue).slice(0, 60), 20000)) return expect(false, `${page.devName}: after a reload, not back at clue ${HALF + 2}`);
        if (!(await txt(page)).includes(people[i].name)) return expect(false, `${page.devName}: after a reload, not its own profile`);
      }
    } catch (e) { return expect(false, `${step}: ${e.message.split('\n')[0]}`); }
  }
  timings.push((Date.now() - t) / 1000);
  return expect(await until(page, 'You finished', 20000), `${page.devName}: finished, and the phone says so`);
}
console.log(`Everyone plays (${all.length} phones)...`);
const tPlay = Date.now();
// The teams' second phones wait, then must catch up with what the first phone did.
await Promise.all(phones.map((p, i) => play(p, i)));
console.log(`... done in ${Math.round((Date.now() - tPlay) / 1000)} s (each phone ${Math.min(...timings).toFixed(0)}–${Math.max(...timings).toFixed(0)} s)`);
for (const s of seconds) expect(await until(s.page, 'You finished', 20000), `${people[s.i].name} (2nd phone): followed the team to the end`);

await sleep(2000);
const ps = Object.values(game().players || {});
const done = ps.filter(r => r.finishedAt && run(r.solved).length === NST);
expect(done.length === PHONES, `the database: ${done.length} of ${PHONES} finished with all ${NST} stations solved`);
expect(ps.every(r => run(r.found).every((c, k) => c === ST[k].code)), 'the database: every found card is in its right slot');
expect(await until(mc, `${PHONES} joined`) && (await txt(mc)).split('At the manger').length - 1 >= PHONES, 'MC: everyone at the manger');
expect((await txt(tv)).length > 0, 'TV still running');
// Profiles: each phone shows only its own name in its verse credit.
let own = 0;
for (const [i, p] of phones.entries()) { const t = await txt(p); if (t.includes(people[i].name) && !(people[(i + 1) % PHONES].name !== people[i].name && t.includes('Written by ' + people[(i + 1) % PHONES].name))) own++; }
expect(own === PHONES, `each phone shows its own player at the end (${own} of ${PHONES})`);
// Games: the list has everyone, team members one by one.
await mc.evaluate(() => StarStore.shuffleLineup('Brent', 'order'));
await sleep(800);
const L = await mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Brent'));
const wantPeople = people.flatMap(p => (p.members ? p.members.split(',').map(s => s.trim()) : [p.name]));
expect(L && L.names.length === wantPeople.length, `Brent’s list has ${L && L.names.length} people (want ${wantPeople.length}: team members on their own)`);
expect(!pageErrors.length, 'no page errors' + (pageErrors.length ? ': ' + [...new Set(pageErrors)].slice(0, 5).join(' | ') : ''));

console.log(`\nlive connections at most: ${maxStreams} · database writes: ${writes} · ${Math.round((Date.now() - t0) / 1000)} s`);
console.log(failed ? `FAILED: ${passed} passed, ${failed} failed` : `PASSED: ${passed} checks passed, 0 failed.`);
await browser.close(); server.close(); site.close();
process.exit(failed ? 1 : 0);
