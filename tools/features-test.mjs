#!/usr/bin/env node
// Tests for the party features added on top of the hunt: Minute to Win It games (MC, TV and phones, the
// automatic pause), the MC's schedule guide, the TV's opening video and how-to buttons, and the race screen's
// painting gallery. Demo mode only (one browser, screens linked by BroadcastChannel) with the sample hunt, so
// no real database is touched and no real clue is needed.
//
//   node tools/features-test.mjs
//
// Needs `playwright` importable from the repo (symlink a node_modules folder into the repo root; never commit
// it) and Chromium: CHROMIUM=/path/to/chrome, or Playwright's own.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import fs from 'node:fs';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEALED = join(ROOT, 'tools/fixtures/sample-hunt.sealed.js');
const PASS = 'test-passphrase';
const CODES = ['5NXEFS', 'HS9XEN', 'KPYUPH', 'RQR45W'];

let failures = 0, passes = 0;
function expect(cond, msg) {
  if (cond) passes++; else failures++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  return !!cond;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) { /* not yet */ } await wait(50); }
  return false;
}

// ---------- the site, with the sample hunt and demo mode ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.json': 'application/json' };
const configText = (await readFile(join(ROOT, 'for-unto-us/config.js'), 'utf8')).replace(/firebaseUrl:\s*'[^']*'/, "firebaseUrl: ''");
const sealedText = await readFile(SEALED, 'utf8');
const site = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/for-unto-us/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(configText); }
  if (p === '/for-unto-us/hunt.sealed.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(sealedText); }
  try {
    const f = p.endsWith('/') ? p + 'index.html' : p, b = await readFile(join(ROOT, f));
    res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(b);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => site.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${site.address().port}/for-unto-us/`;

const { chromium } = await import('playwright');
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});

async function party({ clock } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'America/Denver' });
  if (clock) await ctx.clock.install({ time: clock });
  // Nothing may leave 127.0.0.1 (YouTube is stubbed: the iframe's address is what is checked).
  await ctx.route(u => new URL(u).hostname !== '127.0.0.1', r => r.fulfill({ status: 204, body: '' }));
  ctx.on('page', p => {
    p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'CLEAR' : undefined));
    p.on('pageerror', e => expect(false, `page error on ${new URL(p.url()).pathname}: ${e.message}`));
  });
  const open = async (path, size) => { const pg = await ctx.newPage(); if (size) await pg.setViewportSize(size); await pg.goto(BASE + path); return pg; };
  const tv = await open('tv.html');
  const mc = await open('mc.html', { width: 1280, height: 900 });
  await mc.fill('#pass', PASS); await mc.click('button[type=submit]');
  await mc.waitForSelector('#sec-games', { timeout: 15000 });
  const phone = async (name, pin) => {
    const pg = await open('', { width: 390, height: 844 });
    await pg.getByRole('button', { name: 'Play solo' }).click();
    await pg.fill('input[name=name]', name); await pg.fill('input[name=pin]', pin);
    await pg.getByRole('button', { name: 'Join the hunt' }).click();
    await pg.waitForTimeout(400);
    return pg;
  };
  const meta = () => mc.evaluate(() => (StarStore.tree && StarStore.tree.meta) || {});
  return { ctx, tv, mc, phone, meta, open };
}
const text = (pg, sel) => pg.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const visible = (pg, sel) => pg.evaluate(s => { const e = document.querySelector(s); if (!e || e.hidden) return false;
  const r = e.getBoundingClientRect(), st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity > 0; }, sel);
// What a tap in the middle of the screen would land on.
const onTop = (pg, sel) => pg.evaluate(s => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!(e && e.closest(s)); }, sel);
const mcClick = (mc, name) => mc.getByRole('button', { name, exact: true }).first().click();

// =====================================================================
console.log('\n# Minute to Win It');
{
  const { ctx, tv, mc, phone, meta } = await party();
  const P = await phone('Ryan', '1111');
  await mcClick(mc, 'Start the hunt');
  expect(await until(async () => (await meta()).startedAt), 'the hunt starts');

  // The MC's rows name each game from the schedule.
  const rows = await text(mc, '#sec-games');
  expect(rows.includes('Thread Cheerios on a string') && rows.includes('Led by Ryan') && rows.includes('Rock Paper Scissors') && rows.includes('Led by Adam'),
    'MC: each host row shows its game from the schedule');

  // Announced in 2 minutes: a countdown banner, not a lock.
  await mc.locator('[data-key="game:Adam:2"]').click();
  expect(await until(async () => (await meta()).game), 'MC: "In 2 min" writes the announcement');
  expect(await until(() => visible(tv, '#v-game')), 'TV: the countdown banner shows');
  expect(!(await tv.evaluate(() => document.getElementById('v-game').classList.contains('is-full'))), 'TV: with 2 minutes to go it is a banner, not full screen');
  expect(/^[12]:[0-5]\d$/.test(await text(tv, '#gm-count')), 'TV: the countdown reads m:ss: ' + await text(tv, '#gm-count'));
  expect((await text(tv, '#gm-note')).includes('Rock Paper Scissors · Adam is leading it.'), 'TV: names the game and who leads it');
  expect(await until(() => visible(P, '#game-bar')), 'phone: the countdown bar shows');
  expect(!(await visible(P, '#game-layer')), 'phone: no lock yet, the hunt goes on during the countdown');
  expect(!(await meta()).paused, 'the hunt is not paused during the countdown');
  expect((await text(mc, '#game-line')).startsWith('Next game starts in'), 'MC: shows the countdown');

  // Started now: everyone locked, the hunt paused.
  await mcClick(mc, 'Start it now');
  expect(await until(async () => (await meta()).paused), 'the hunt pauses by itself when the game starts');
  expect(await until(() => tv.evaluate(() => document.getElementById('v-game').classList.contains('is-live'))), 'TV: full-screen game time');
  expect((await text(tv, '#gm-title')) === 'Everyone, it’s game time!', 'TV: "Everyone, it’s game time!"');
  expect(await until(() => visible(P, '#game-layer')), 'phone: the game screen covers the app');
  expect(await onTop(P, '#game-layer'), 'phone: a tap lands on the game screen, not on the hunt');
  expect((await P.locator('#game-layer button').count()) === 0, 'phone: the game screen has no button to close it');
  // A reload keeps the lock.
  await P.reload(); await P.waitForTimeout(800);
  expect(await until(() => visible(P, '#game-layer')), 'phone: still locked after a reload');
  // Typing a code under the lock does nothing.
  const solvedBefore = await mc.evaluate(() => JSON.stringify(StarStore.tree.players));
  await P.keyboard.type(CODES[0]); await P.keyboard.press('Enter'); await P.waitForTimeout(500);
  expect(await mc.evaluate(() => JSON.stringify(StarStore.tree.players)) === solvedBefore, 'phone: no progress while the game is on');

  // The schedule says when it really started.
  expect(await until(async () => /Rock Paper Scissors.*Started \d/.test(await text(mc, '#sec-plan'))), 'MC schedule: Adam’s row says when the game started');

  // Game over: everything back.
  await mcClick(mc, 'Game over: resume the hunt');
  expect(await until(async () => { const m = await meta(); return !m.game && !m.paused; }), 'Game over clears the game and resumes the hunt');
  expect(await until(async () => !(await visible(tv, '#v-game'))), 'TV: the game screen goes');
  expect(await until(async () => !(await visible(P, '#game-layer')) && !(await visible(P, '#game-bar'))), 'phone: unlocked, no bar');
  expect(Object.keys((await meta()).gameLog || {}).includes('h_Adam'), 'a game that happened stays in the log (for the schedule)');

  // The last 10 seconds of a countdown go full screen, then the game starts by itself.
  await mc.evaluate(() => StarStore.announceGame('Brent', 13000, 'Bottle flipping'));
  expect(await until(() => visible(P, '#game-bar')) && !(await visible(P, '#game-layer')), 'phone: 13 s out, just the bar');
  expect(await until(() => visible(P, '#game-layer'), 8000), 'phone: the last 10 seconds take the whole screen');
  expect(/^\d{1,2}$/.test(await text(P, '#game-layer-count')), 'phone: counts down the last seconds: ' + await text(P, '#game-layer-count'));
  expect(await until(() => tv.evaluate(() => document.getElementById('v-game').classList.contains('is-full')), 3000), 'TV: the last 10 seconds are full screen');
  expect(await until(async () => (await meta()).paused, 15000), 'when the countdown runs out, the hunt pauses by itself');

  // Resumed by hand during the game: it stays resumed (the auto-pause happens once per game).
  await mc.evaluate(() => StarStore.resume());
  await wait(2500);
  expect(!(await meta()).paused, 'a manual resume during the game is not undone');
  await mcClick(mc, 'Game over: resume the hunt');
  expect(await until(async () => !(await meta()).game), 'game cleared');

  // Cancelled during the countdown: it never happened, so it leaves no trace in the log.
  await mc.locator('[data-key="game:Mom:5"]').click();
  expect(await until(async () => (await meta()).game), 'Mom’s game announced');
  await mcClick(mc, 'Cancel');
  expect(await until(async () => { const m = await meta(); return !m.game && !Object.keys(m.gameLog || {}).includes('h_Mom'); }), 'Cancel takes it off and out of the log');
  expect(await until(async () => !(await visible(P, '#game-bar'))), 'phone: the bar goes on Cancel');

  // Clearing progress clears the games and the log too.
  await mc.locator('[data-key="game:Ryan:0"]').click();
  expect(await until(async () => (await meta()).game), 'Ryan’s game on');
  await mc.evaluate(() => StarStore.clearProgress());
  expect(await until(async () => { const m = await meta(); return !m.game && !m.gameLog && !m.startedAt; }), 'Clear progress clears the game and the game log');

  // A game left on when the hunt ends must not cover the results.
  await mcClick(mc, 'Start the hunt');
  await until(async () => (await meta()).startedAt);
  await mc.evaluate(() => StarStore.announceGame('Adam', 0, 'Rock Paper Scissors'));
  await until(async () => (await meta()).paused);
  await mc.evaluate(() => StarStore.resume());
  await until(async () => !(await meta()).paused);
  await mc.evaluate(() => StarStore.endGame());
  expect(await until(async () => (await meta()).ended), 'the hunt ends with the game still announced');
  await wait(1500);
  expect(!(await visible(P, '#game-layer')), 'phone: after the end, a left-over game no longer locks the phone');
  expect(!(await visible(tv, '#v-game')), 'TV: after the end, a left-over game no longer covers the results');
  await ctx.close();
}

// =====================================================================
console.log('\n# Tonight’s schedule (a guide only)');
{
  // The party day, 4:06 pm: the hunt starts a minute late.
  const { ctx, mc, meta } = await party({ clock: new Date('2026-12-24T16:00:00-07:00') });
  const plan = () => text(mc, '#sec-plan');
  expect((await plan()).includes('4:05') && (await plan()).includes('Introduce the theme'), 'before the start: the planned times');
  await ctx.clock.setSystemTime(new Date('2026-12-24T16:06:00-07:00'));
  await mcClick(mc, 'Start the hunt');
  expect(await until(async () => (await meta()).startedAt), 'started at 4:06');
  await ctx.clock.runFor(2000);
  expect(await until(async () => /4:06\s*PM–4:21\s*PM\s*Introduce the theme/.test(await plan())), 'the theme row moves to 4:06–4:21');
  expect(/4:36\s*PM–4:51\s*PM\s*Thread Cheerios/.test(await plan()), 'everything after it moves a minute too (Cheerios 4:36)');
  expect(!(await meta()).paused && !(await meta()).game, 'the schedule never pauses or announces anything');
  // Ryan's game really starts at 4:50, 15 minutes late: what follows it moves 15 minutes.
  await ctx.clock.setSystemTime(new Date('2026-12-24T16:50:00-07:00'));
  await mc.evaluate(() => StarStore.announceGame('Ryan', 0, 'Thread Cheerios on a string'));
  await ctx.clock.runFor(2000);
  expect(await until(async () => /4:50\s*PM–5:05\s*PM\s*Thread Cheerios/.test(await plan())), 'Ryan’s row moves to when his game really started');
  expect(/5:15\s*PM–5:30\s*PM\s*Riddle clues 3 and 4/.test(await plan()), 'the rows after it move with it (clues 3 and 4 at 5:15)');
  expect(/4:21\s*PM–4:36\s*PM\s*Riddle clues 1 and 2/.test(await plan()), 'the rows before it keep the start’s timing');
  await ctx.close();
}
{
  // A rehearsal the day before left a game in the log (no "Clear progress" afterwards).
  const { ctx, mc, meta } = await party({ clock: new Date('2026-12-23T15:00:00-07:00') });
  await mc.evaluate(() => StarStore.announceGame('Ryan', 0, 'Thread Cheerios on a string'));
  await until(async () => (await meta()).game);
  await mc.evaluate(() => StarStore.clearGame());
  await until(async () => !(await meta()).game);
  // The party: started at 4:06 the next day.
  await ctx.clock.setSystemTime(new Date('2026-12-24T16:06:00-07:00'));
  await mcClick(mc, 'Start the hunt');
  await until(async () => (await meta()).startedAt);
  await ctx.clock.runFor(2000);
  const p = await text(mc, '#sec-plan');
  expect(/4:36\s*PM–4:51\s*PM\s*Thread Cheerios/.test(p), 'a game from an earlier day does not move tonight’s schedule (Cheerios still 4:36)');
  expect(/5:01\s*PM–5:16\s*PM\s*Riddle clues 3 and 4/.test(p), 'tonight’s rows follow tonight’s start (clues 3 and 4 at 5:01)');
  await ctx.close();
}

// =====================================================================
console.log('\n# TV: videos and the painting gallery');
{
  const { ctx, tv, mc, phone, meta } = await party();
  // Opening video (O) and how to play (H) on the home screen.
  expect(await tv.evaluate(() => (window.FOR_UNTO_US_CONFIG || {}).openingVideo === 'media/opening.mp4'), 'config: the opening video is the site’s media/opening.mp4');
  await mc.locator('[data-key="tv-screen:hunt"]').click();
  await until(async () => (await tv.evaluate(() => document.getElementById('stage').dataset.view)) === 'waiting');
  const haveFile = fs.existsSync('for-unto-us/media/opening.mp4');
  if (!haveFile) {
    // Not uploaded yet: the placeholder says where it goes. Then a stand-in clip plays the way the real file will.
    await tv.keyboard.press('o');
    expect(await until(async () => (await text(tv, '#opening')).includes('media/opening.mp4')), 'no file yet: the placeholder says where it goes');
    await tv.keyboard.press('Escape');
    await until(async () => !(await visible(tv, '#opening')));
    await tv.waitForTimeout(800);
    await ctx.route(/\/media\/opening\.mp4/, r => r.fulfill({ contentType: 'video/mp4', body: fs.readFileSync('tools/fixtures/test-opening.mp4') }));
  }
  await tv.keyboard.press('o');
  expect(await until(() => visible(tv, '#opening')), 'O opens the opening video');
  expect(await until(() => tv.evaluate(() => { const v = document.querySelector('#opening video'); return !!v && /media\/opening\.mp4/.test(v.src); })), 'it plays media/opening.mp4 from the site');
  expect(await until(() => tv.evaluate(() => { const v = document.querySelector('#opening video'); return v && v.currentTime > 0.3; }), 15000), 'the opening video really plays');
  await tv.keyboard.press('Escape');
  expect(await until(async () => !(await visible(tv, '#opening'))), 'Esc closes it');
  expect(await until(() => tv.evaluate(() => !document.querySelector('#opening video')), 3000), 'closing stops the video (the player is removed)');
  await tv.keyboard.press('h');
  expect(await until(() => visible(tv, '#howto')), 'H opens How to play');
  expect(/media\/how-to-play\.(mp4|webm)/.test(await tv.evaluate(() => document.getElementById('howto-video').currentSrc || document.getElementById('howto-video').src)), 'it plays the how-to video');
  await tv.keyboard.press('Escape');
  expect(await until(async () => !(await visible(tv, '#howto'))), 'Esc closes How to play');
  expect(await tv.evaluate(() => !document.querySelector('.js-url') && !/brentcross\.github\.io/.test(document.body.innerText)), 'the home screen shows no web address, only the QR code');

  // The race screen's gallery.
  await phone('Ryan', '1111');
  await mcClick(mc, 'Start the hunt');
  await until(async () => (await meta()).startedAt);
  expect(await until(() => visible(tv, '#r-art')), 'race screen: the painting shows in the right column');
  expect(await until(() => tv.evaluate(() => { const i = document.querySelector('#r-art .tv-rail-slide.is-on img'); return i && i.complete && i.naturalWidth > 0; })), 'the painting has loaded');
  expect(/Luke 2:7/.test(await text(tv, '#r-art')), 'it starts at the Nativity, with Luke 2:7');
  const files = await tv.evaluate(() => fetch(document.querySelector('#r-art img').src).then(r => r.ok));
  expect(files, 'its file is served');
  // Every painting in the rotation is there.
  const all = ['04c3974e', 'b630017e', '122088ab', '2ce06be0', '6f9df7cd', '12499235', '2a155c5b', 'f079298c'];
  const ok = await tv.evaluate(list => Promise.all(list.map(f => fetch('art/' + f + '.jpg').then(r => r.ok))), all);
  expect(ok.every(Boolean), 'all 8 paintings in the rotation exist');
  // Two opened clues need the room: the gallery steps aside, and both codes show.
  await mc.evaluate(() => StarStore.release(2, 'open', { code: 'AAAA11', hide: 'Behind the mirror', title: 'The glass' }));
  await mc.evaluate(() => StarStore.release(3, 'open', { code: 'BBBB22', hide: 'Under the bench', title: 'Music' }));
  expect(await until(async () => { const t = await text(tv, '#r-opened'); return t.includes('AAAA11') && t.includes('BBBB22'); }), 'both opened codes show');
  expect(await until(async () => !(await visible(tv, '#r-art'))), 'the gallery steps aside for them');
  // Taken back: the gallery returns.
  await mc.evaluate(() => StarStore.unrelease ? Promise.all([StarStore.unrelease(2, 'open'), StarStore.unrelease(3, 'open')]) : null);
  if (await mc.evaluate(() => !!StarStore.unrelease)) expect(await until(() => visible(tv, '#r-art')), 'with the clues taken back, the gallery returns');
  await ctx.close();
}

// =====================================================================
console.log('\n# The MC’s TV remote');
{
  const { ctx, tv, mc } = await party();
  expect(await visible(tv, '#remote-note'), 'TV: before anyone clicks it, a reminder asks for one click (for sound)');
  await tv.mouse.click(5, 5);
  expect(await until(async () => !(await visible(tv, '#remote-note'))), 'TV: one click and the reminder goes');
  expect((await text(mc, '#sec-remote')).includes('TV remote'), 'MC: the TV remote panel is there before the start');
  await mcClick(mc, 'Play the opening video');
  expect(await until(() => visible(tv, '#opening')), 'remote: the TV plays the opening video');
  expect(await until(() => tv.evaluate(() => !!document.querySelector('#opening .tv-opening-empty, #opening video'))), 'remote: the opening video layer shows');
  await mcClick(mc, 'Play How to play');
  expect(await until(() => visible(tv, '#howto')), 'remote: the TV switches to How to play');
  expect(await until(() => tv.evaluate(() => !document.querySelector('#opening video, #opening .tv-opening-empty'))), 'remote: the opening video stops when How to play starts');
  expect(await until(() => tv.evaluate(() => { const v = document.getElementById('howto-video'); return !v.paused; })), 'remote: How to play is playing');
  await mcClick(mc, 'Stop the video');
  expect(await until(async () => !(await visible(tv, '#howto')) && !(await visible(tv, '#opening'))), 'remote: Stop closes the video');
  // A press made before the TV opened is not replayed.
  await mcClick(mc, 'Play How to play');
  await until(() => visible(tv, '#howto'));
  await tv.reload(); await tv.waitForTimeout(1500);
  expect(!(await visible(tv, '#howto')) && !(await visible(tv, '#opening')), 'remote: a reloaded TV does not replay the last press');
  await mcClick(mc, 'Play the opening video');
  expect(await until(() => visible(tv, '#opening')), 'remote: the reloaded TV still takes new presses');
  // Over the race screen and a game too.
  await mcClick(mc, 'Stop the video');
  await mcClick(mc, 'Start the hunt');
  await mc.evaluate(() => StarStore.announceGame('Adam', 0, 'Rock Paper Scissors'));
  await mcClick(mc, 'Play How to play');
  expect(await until(() => tv.evaluate(() => { const e = document.elementFromPoint(960, 540); return !!(e && e.closest('#howto')); })), 'remote: the video plays on top of the race and game screens');
  await ctx.close();
}

// =====================================================================
console.log('\n# Welcome screen, and gifts only at the very end');
{
  const { ctx, tv, mc, phone, meta } = await party({ clock: new Date('2026-12-24T15:45:00-07:00') });
  const view = () => tv.evaluate(() => document.getElementById('stage').dataset.view);
  expect(await until(async () => (await view()) === 'welcome'), 'TV: the party’s welcome shows first');
  const w = await text(tv, '#v-welcome');
  expect(w.includes('Welcome to the 35th Annual') && w.includes('Christmas Eve Party') && w.includes('For unto us a child is born') &&
    w.includes('music, games, worship and food') && ['riddle hunt', 'Cheerio threading game', 'Rock, Paper, Scissors', 'Bottle flipping game', 'Chair counting game', 'Christmas caroling'].every(x => w.includes(x)),
    'TV: the welcome has the party, the theme, the evening and every activity');
  expect((await mc.locator('[data-key="tv-screen:welcome"]').getAttribute('aria-pressed')) === 'true', 'MC: the remote shows the TV is on the welcome');
  await mc.locator('[data-key="tv-screen:hunt"]').click();
  expect(await until(async () => (await view()) === 'waiting'), 'MC remote, 2: the TV moves on to the hunt’s join screen');
  expect(await visible(tv, '[data-opening]') && await visible(tv, '[data-howto]'), 'the join screen has both video buttons');
  await tv.reload(); await ctx.clock.runFor(1500);
  expect(await until(async () => (await view()) === 'waiting'), 'a reloaded TV stays on the screen the MC chose');
  await mc.locator('[data-key="tv-screen:welcome"]').click();
  expect(await until(async () => (await view()) === 'welcome'), 'MC remote, 1: back to the welcome');
  // A gift before the start, then the hunt: the race only, with no gifts screen in between.
  const P = await phone('Ryan', '1111');
  if (!(await P.evaluate(() => document.getElementById('gift-panel').open))) await P.locator('#gift-panel summary').click();
  await P.fill('#early-gift-form input', 'Call Grandma every week'); await P.locator('#early-gift-form button').click();
  expect(await until(() => mc.evaluate(() => StarStore.allGifts(StarStore.tree).length === 1)), 'a gift is added');
  await mcClick(mc, 'Start the hunt');
  expect(await until(async () => (await view()) === 'race'), 'Start: the TV goes from the welcome to the race');
  expect(await mc.locator('[data-key="tv-screen:welcome"]').isDisabled(), 'MC: the screen switch is off once the hunt runs');
  const seen = new Set();
  for (let i = 0; i < 16; i++) { await ctx.clock.runFor(5000); seen.add(await view()); }
  expect(seen.size === 1 && seen.has('race'), 'during the hunt the TV stays on the race: no gifts screen (80 s): ' + [...seen]);
  // The very end: the reveal shows the gifts.
  await mc.evaluate(() => StarStore.endGame());
  await until(async () => (await meta()).ended);
  await mc.evaluate(() => StarStore.reveal());
  const steps = new Set();
  for (let i = 0; i < 8; i++) { await tv.keyboard.press('ArrowRight'); await ctx.clock.runFor(400); steps.add(await view()); }
  expect(steps.has('gifts') && steps.has('final'), 'the results reveal shows the gifts, then the final screen: ' + [...steps]);
  await ctx.close();
}

// =====================================================================
console.log('\n# Add someone, spectators, and the games’ random lists');
{
  const { ctx, tv, mc } = await party();
  const add = async (role, name, extra = {}) => {
    if (!(await mc.evaluate(() => document.getElementById('mc-add').open))) await mc.click('#mc-add summary');
    await mc.check(`#mc-add input[name=role][value=${role}]`);
    await mc.fill('#mc-add input[name=name]', name);
    if (extra.members) await mc.fill('#mc-add input[name=members]', extra.members);
    if (extra.team) { const v = await mc.evaluate(t => [...document.querySelectorAll('#mc-add select[name=team] option')].find(o => o.textContent.startsWith(t)).value, extra.team); await mc.selectOption('#mc-add select[name=team]', v); }
    await mc.click('#mc-add button[type=submit]');
    await until(async () => (await text(mc, '#add-fb')).includes(name));
    return text(mc, '#add-fb');
  };
  const solo = await add('solo', 'Grandpa Joe');
  const pin = (/PIN is (\d{4})/.exec(solo) || [])[1];
  expect(!!pin, 'MC: a solo player is added, with a PIN to tell them: ' + solo);
  expect(await mc.evaluate(([n, p]) => { const x = StarStore.players(StarStore.tree).find(q => q.name === n); return !!x && !x.team; }, ['Grandpa Joe', pin]), 'the solo player is in the hunt');
  await add('solo', 'Ellie');
  await add('team', 'The Wise Men', { members: 'Winter, Blake' });
  expect(await mc.evaluate(() => { const x = StarStore.players(StarStore.tree).find(q => q.name === 'The Wise Men'); return !!x && x.team && x.members.join() === 'Winter,Blake'; }), 'MC: a new team with its members');
  await add('team', 'Shepherds', { members: 'Mia, Leo' });
  const j = await add('join', 'Ollie', { team: 'Shepherds' });
  expect(j.includes('Added Ollie to Shepherds') && await mc.evaluate(() => StarStore.players(StarStore.tree).find(q => q.name === 'Shepherds').members.join() === 'Mia,Leo,Ollie'), 'MC: someone joins an existing team');
  await add('spectator', 'Grandma Rose');
  expect(await mc.evaluate(() => StarStore.spectators(StarStore.tree).map(x => x.name).join() === 'Grandma Rose') &&
    await mc.evaluate(() => !StarStore.players(StarStore.tree).some(p => p.name === 'Grandma Rose')), 'MC: a spectator is added, and is not in the hunt');
  expect((await text(mc, '#sec-players')).includes('Spectators (games only)'), 'MC: the spectators are listed');
  const people = await mc.evaluate(() => StarStore.people(StarStore.tree).map(x => x.name).sort().join(', '));
  expect(people === 'Blake, Ellie, Grandma Rose, Grandpa Joe, Leo, Mia, Ollie, Winter', 'the games’ people: each team member on their own, plus the spectators: ' + people);
  expect(!(await text(tv, '#v-waiting')).includes('Grandma Rose'), 'TV: a spectator is not on the hunt’s join list');
  // Brent: turn order. Adam: round 1 match-ups.
  await mc.click('[data-key="list-shuffle:Brent"]');
  await until(() => mc.evaluate(() => !!StarStore.lineup(StarStore.tree, 'Brent')));
  const order = await mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Brent'));
  expect(order.kind === 'knockout' && order.names.slice().sort().join(', ') === people, 'Brent’s list: everyone once, in a shuffled order: ' + order.names.join(', '));
  const orders = new Set([order.names.join()]);
  for (let i = 0; i < 4; i++) { await mc.click('[data-key="list-shuffle:Brent"]'); await mc.waitForTimeout(150); orders.add(await mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Brent').names.join())); }
  expect(orders.size >= 4, 'Reshuffle gives a new order (' + orders.size + ' different of 5)');
  await mc.click('[data-key="list-shuffle:Adam"]');
  await until(() => mc.evaluate(() => !!StarStore.lineup(StarStore.tree, 'Adam')));
  const pairs = await mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Adam'));
  expect(pairs.kind === 'pairs' && pairs.pairs.length === 4 && pairs.pairs.every(p => p[0] && p[1]) && pairs.pairs.flat().sort().join(', ') === people, 'Adam’s list: 8 people in 4 random match-ups');
  // Displayed on the game screen.
  await mc.click('[data-key="game:Brent:0"]');
  await until(() => visible(tv, '#v-game'));
  expect(await visible(mc, '[data-key="list-show:Brent:now"]'), 'MC: the game that’s on has a Display list button');
  await mc.click('[data-key="list-show:Brent:now"]');
  expect(await until(async () => await visible(tv, '#v-lineup') && (await text(tv, '#v-lineup')).includes('Bottle flipping')), 'TV: Display list puts the turn order over the game screen');
  const shown = await tv.evaluate(() => [...document.querySelectorAll('#ln-list .who')].map(e => e.textContent));
  expect(shown.join() === order.names.slice(-0).join() || shown.join() === (await mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Brent').names.join(','))).split(',').join(), 'TV: the names in the shuffled order, numbered');
  await mc.click('[data-key="list-show:Adam"]');
  expect(await until(async () => (await text(tv, '#v-lineup')).includes('Round 1 match-ups') && (await tv.locator('#ln-list li').count()) === 4), 'TV: Adam’s match-ups replace it (one list at a time)');
  await mc.click('[data-key="list-show:Adam"]');
  expect(await until(async () => !(await visible(tv, '#v-lineup'))), 'Hide list takes it off the TV; the game screen is back');
  expect(await visible(tv, '#v-game'), 'the game screen is still on');
  // Someone joins after the shuffle: the MC is told to reshuffle.
  await add('spectator', 'Baby Jude');
  expect(await until(async () => (await text(mc, '#sec-games')).includes('1 joined since this shuffle')), 'MC: a newcomer after the shuffle: “reshuffle to include everyone”');
  await mc.click('[data-key="list-shuffle:Adam"]');
  const odd = await until(() => mc.evaluate(() => { const L = StarStore.lineup(StarStore.tree, 'Adam'); return L.names.length === 9 && L.pairs.length === 5 && L.pairs[4][1] === null; }));
  expect(odd, 'with an odd number, one person sits round 1 out');
  await mc.click('[data-key="list-show:Adam"]');
  expect(await until(async () => (await text(tv, '#v-lineup')).includes('sits this round out')), 'TV: the one who sits out is shown');
  // The MC can't add a name that's already in the game.
  if (!(await mc.evaluate(() => document.getElementById('mc-add').open))) await mc.click('#mc-add summary');
  await mc.check('#mc-add input[name=role][value=spectator]');
  await mc.fill('#mc-add input[name=name]', 'winter');
  await mc.click('#mc-add button[type=submit]');
  expect(await until(async () => (await text(mc, '#add-fb')).includes('already in the game')) &&
    await mc.evaluate(() => !StarStore.spectators(StarStore.tree).some(x => x.name === 'winter')), 'MC: a name already in the game is refused');
  // Two real people with the same name (a phone's team can list anyone): both stay in the lists, told apart.
  await mc.evaluate(() => StarStore.addPlayer({ name: 'Cousins', team: true, members: ['Ellie', 'Max'], pin: '4321' }));
  expect(await until(() => mc.evaluate(() => { const n = StarStore.people(StarStore.tree).map(x => x.name); return n.includes('Ellie') && n.includes('Ellie (Cousins)') && n.includes('Max'); })),
    'two people named Ellie both stay in the game lists ("Ellie" and "Ellie (Cousins)")');
  await mc.locator('[data-key^="spec-rm:"]').first().click();

  // Bottle flipping: knockout rounds down to 1st, 2nd and 3rd.
  page_dialogs: {
    await mc.click('[data-key="list-shuffle:Brent"]');   // round 1 from everyone now
    await until(() => mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Brent').knockout.current.index === 0));
    await mc.click('[data-key="list-show:Brent"]');
    expect(await until(async () => (await text(tv, '#v-lineup')).includes('Round 1')), 'TV: knockout round 1 on the TV');
    const K = () => mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Brent').knockout);
    const mark = async keep => {
      const k = await K(), r = k.current.index;
      for (const [i, n] of k.current.names.entries()) {
        if (k.current.marks[i] === keep.includes(n)) continue;   // pressing it again would clear the mark
        await mc.click(`[data-key="flip:Brent:${r}:${i}:${keep.includes(n) ? 'y' : 'n'}"]`);
        await until(async () => (await K()).current.marks[i] === keep.includes(n));
      }
      return K();
    };
    let k = await K();
    const all = k.current.names.slice();
    expect(await mc.locator('[data-key="ko-next:Brent"]').isDisabled(), 'Next round waits until everyone in the round is marked');
    // TV shows a mark as soon as the MC presses it.
    await mc.click(`[data-key="flip:Brent:0:0:y"]`);
    expect(await until(() => tv.evaluate(() => document.querySelector('#ln-list li').classList.contains('is-made'))), 'TV: a “Made it” shows on the TV at once');
    await mc.click(`[data-key="flip:Brent:0:0:y"]`);
    expect(await until(async () => (await K()).current.marks[0] === null), 'pressing Made it again clears the mark');
    k = await mark(all.slice(0, 5));
    expect(k.needsNext && k.next.names.slice().sort().join() === all.slice(0, 5).sort().join(), 'round 1 marked: the next round is the 5 who made it');
    await mc.click('[data-key="ko-next:Brent"]');
    k = await K();
    expect(k.current.label === 'Round 2' && k.current.names.length === 5, 'Next round: round 2 with 5, in a new random order');
    expect(await until(async () => (await text(tv, '#v-lineup')).includes('Round 2 · 5 flipping')), 'TV: round 2 replaces round 1');
    k = await mark([]);
    expect(k.current.replay && (await text(mc, '#sec-games')).includes('Nobody made it: they all flip again'), 'nobody made it: the same people flip again');
    await mc.click('[data-key="ko-next:Brent"]');
    k = await mark(all.slice(0, 3));
    await mc.click('[data-key="ko-next:Brent"]');
    k = await mark([all[0]]);
    expect(k.placed[1] === all[0] && k.next.from === 2 && (await text(mc, '#sec-games')).includes('Next: the flip-off for 2nd and 3rd'), '3 flip, 1 makes it: 1st is decided, the other 2 flip off for 2nd and 3rd');
    await mc.click('[data-key="ko-next:Brent"]');
    k = await K();
    expect(k.current.label === 'Flip-off for 2nd and 3rd', 'the flip-off is labelled');
    // A wrong mark, then Back a round and play it again.
    k = await mark([all[2]]);
    expect(k.done && k.placed[2] === all[2] && k.placed[3] === all[1], 'the flip-off decides 2nd and 3rd: done');
    expect(await until(async () => (await text(tv, '#v-lineup')).includes('Our winners') && (await text(tv, '#v-lineup')).includes(all[0])), 'TV: the winners, 1st to 3rd');
    await mc.click('[data-key="ko-undo:Brent"]');
    k = await K();
    expect(!k.done && k.placed[1] === all[0] && !k.placed[2] && k.current.label.startsWith('Round'), 'Back a round takes the flip-off back');
    await mc.click('[data-key="ko-next:Brent"]');
    k = await mark([all[1]]);
    expect(k.done && k.placed[2] === all[1] && k.placed[3] === all[2], 'played again, the new result stands');
  }
  // Marks on the TV: a green check for made it, a red X for missed (seen on round 1 again after a reshuffle).
  await mc.click('[data-key="list-shuffle:Brent"]');
  await until(() => mc.evaluate(() => StarStore.lineup(StarStore.tree, 'Brent').knockout.current.index === 0));
  await mc.click('[data-key="flip:Brent:0:0:y"]'); await mc.click('[data-key="flip:Brent:0:1:n"]');
  expect(await until(() => tv.evaluate(() => {
    const li = document.querySelectorAll('#ln-list li'), c = el => getComputedStyle(el.querySelector('.mark')).color;
    return li[0].querySelector('.mark').textContent === '\u2713' && c(li[0]) === 'rgb(95, 194, 126)' && li[1].querySelector('.mark').textContent === '\u2715' && c(li[1]) === 'rgb(229, 83, 75)';
  })), 'TV: a green check for made it, a red X for missed');
  expect(await mc.evaluate(() => { const r = document.querySelectorAll('.mc-ko-row'); return r[0].querySelector('.mark').textContent === '\u2713' && r[1].querySelector('.mark').textContent === '\u2715'; }), 'MC: the same check and X on its list');
  // Game over takes the list off the TV (Brent's, and Adam's).
  await mc.click('[data-key="list-show:Brent"]');
  await until(() => visible(tv, '#v-lineup'));
  await mc.click('[data-key="game-clear"]');
  expect(await until(async () => !(await visible(tv, '#v-lineup'))) && await mc.evaluate(() => !StarStore.shownLineup(StarStore.tree)), 'Game over: the list goes off the TV too');
  await mc.evaluate(() => StarStore.announceGame('Adam', 0, 'Rock Paper Scissors'));
  await mc.evaluate(() => StarStore.showLineup('Adam'));
  expect(await until(() => visible(tv, '#v-lineup')), 'Adam’s list on the TV');
  await mc.evaluate(() => StarStore.clearGame());
  expect(await until(async () => !(await visible(tv, '#v-lineup'))), 'Game over takes Adam’s list off too');
  expect(await until(() => mc.evaluate(() => StarStore.spectators(StarStore.tree).length === 1)), 'MC: a spectator can be removed');
  await ctx.close();
}

// =====================================================================
console.log('\n# The TV and MC update themselves after the site changes');
{
  const { ctx, tv, mc } = await party({ clock: new Date('2026-12-24T16:00:00-07:00') });
  await ctx.clock.runFor(2000);
  const loads = { tv: 0, mc: 0 };
  tv.on('load', () => loads.tv++); mc.on('load', () => loads.mc++);
  await ctx.clock.runFor(61000);
  expect(loads.tv === 0 && loads.mc === 0, 'no change on the site: no reload');
  await ctx.route(/\/for-unto-us\/version\.js/, async r => { const res = await r.fetch(); r.fulfill({ response: res, body: (await res.text()).replace(/FOR_UNTO_US_BUILD = '[^']+'/, "FOR_UNTO_US_BUILD = 'NEWER'") }); });
  await mc.locator('#mc-add summary').click(); await mc.locator('#mc-add input[name=name]').focus();
  await ctx.clock.runFor(61000);
  expect(await until(() => loads.tv >= 1), 'a new build: the TV reloads itself within a minute');
  expect(loads.mc === 0, 'the MC waits while someone is typing');
  await mc.locator('#mc-add input[name=name]').blur();
  await ctx.clock.runFor(61000);
  expect(await until(() => loads.mc >= 1), 'then the MC reloads too');
  await mc.waitForSelector('#sec-games', { timeout: 15000 }).catch(() => {});
  expect(await visible(mc, '#sec-games'), 'the MC is still signed in after it reloads');
  await ctx.close();
}

await browser.close();
site.close();
console.log(`\n${failures ? 'FAILED' : 'PASSED'}: ${passes} checks passed, ${failures} failed.`);
process.exit(failures ? 1 : 0);
