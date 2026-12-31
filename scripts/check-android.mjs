// Tries the Android app on a running emulator, over the real internet: downloads a free book and
// a voice, reads aloud with the screen off, and uses the lock screen's controls; summarises a page;
// opens books from another app, zooms, writes with a pen, and saves and restores a backup.
//   node scripts/check-android.mjs app-debug.apk [folder for screenshots]
// Given the Google Play version too, downloads the book, then installs that version over it, and
// chooses a folder and files of books in Android's own picker.
//   node scripts/check-android.mjs app-debug.apk [folder for screenshots] app-release.apk
// With PARTS set to a pattern, only the parts it matches are run: PARTS="pen|backup" node …
// The release APK has to be made with "webContentsDebuggingEnabled" on, to reach its page.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [apk, out = 'android-check', release] = process.argv.slice(2);
const APP = 'io.github.rakgowda.bookreader';
mkdirSync(out, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1 << 28, timeout: 180000 }).toString();
const shell = command => adb('shell', command);
const picture = name => writeFileSync(path.join(out, name + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));

let failed = 0;
function check(name, passed, detail) {
  if (!passed) failed++;
  console.log(passed ? 'ok   ' : 'FAIL ', name, detail === undefined ? '' : JSON.stringify(detail));
}

/* ----- The page in the app, through the web view's debugging port ----- */

let socket, calls, lastId = 0;
async function connect() {
  let page = null;
  for (let i = 0; i < 60 && !page; i++) {
    await wait(1000);
    try {
      adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${shell(`pidof ${APP}`).trim()}`);
      page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(target => target.type === 'page');
    } catch {}
  }
  if (!page) throw new Error('The app’s page never appeared');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  const waiting = calls = new Map();
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  // The app closing, or being closed, fails whatever was asked of it rather than leaving it waiting.
  socket.onclose = () => { for (const { reject } of waiting.values()) reject(new Error('The app went away')); waiting.clear(); };
  socket.onmessage = message => {
    const data = JSON.parse(message.data);
    waiting.get(data.id)?.resolve(data);
    waiting.delete(data.id);
    if (data.method === 'Runtime.exceptionThrown') check('no errors in the page', false, data.params.exceptionDetails.exception?.description);
  };
  await send('Runtime.enable');
}
const send = (method, params = {}) => new Promise((resolve, reject) => {
  if (socket.readyState !== WebSocket.OPEN) throw new Error('The app went away');
  const id = ++lastId;
  calls.set(id, { resolve, reject });
  // Behind another app for long, Android freezes it.
  setTimeout(() => { if (calls.delete(id)) reject(new Error(`No answer in a minute to ${JSON.stringify(params).slice(0, 200)}`)); }, 60000).unref();
  socket.send(JSON.stringify({ id: lastId, method, params }));
});
// What Android says about the app being closed or crashing
const endings = () => adb('logcat', '-d', '-b', 'main,system,crash').split('\n')
  .filter(line => /Killing|has died|Force stopping|FATAL|Fatal signal|lowmemorykiller|AndroidRuntime: |crashed|deathRecipient/i.test(line) && (line.includes(APP) || /webview|chromium|sandboxed_process|AndroidRuntime/i.test(line)));
async function run(code) {
  const { result } = await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function until(condition, seconds = 30) {
  for (let end = Date.now() + seconds * 1000; Date.now() < end; await wait(300)) if (await run(`return !!(${condition})`)) return true;
  return false;
}

/* ----- The checks ----- */

// One part going wrong doesn't keep the others from running.
const only = process.env.PARTS && new RegExp(process.env.PARTS, 'i');
async function part(name, checks) {
  if (only && name !== 'The app' && !only.test(name)) return;
  console.log(`\n${name}`);
  try { await checks(); } catch (err) { check(`${name}: finished`, false, String(err.stack || err).slice(0, 600)); picture(`stopped-${name.replace(/\W+/g, '-')}`); }
}
const OPEN = 'currentPath && pendingTurns === 0 && copiesReady() && paging';

await part('The app', async () => {
  adb('install', '-r', apk);
  shell(`am start -W -n ${APP}/.MainActivity`);
  const ready = async () => { await connect(); return until('document.readyState === "complete" && typeof openHomeTab === "function"'); };
  try { await ready(); } catch (err) {
    // Just after starting up, Android may still be updating things and close the app for it.
    console.log('      closed while starting:', String(err), JSON.stringify(endings().slice(-12), null, 1));
    await wait(15000);
    shell(`am start -W -n ${APP}/.MainActivity`);
    await ready();
  }
  check('the app’s plugin is there', await run('return !!androidApp'), await run('return navigator.userAgent.match(/Chrome\\/[\\d.]+/)?.[0]'));
});

await part('Free books, from Project Gutenberg', async () => {
  // Asked through the phone's own networking
  for (const url of ['https://www.gutenberg.org/ebooks/11.epub.images', 'https://www.gutenberg.org/cache/epub/11/pg11.cover.medium.jpg']) {
    const answer = await run(`try { const r = await fetch('${url}'); return [r.status, r.headers.get('content-type'), (await r.blob()).size]; } catch (err) { return [String(err)]; }`);
    check(`${url} answers`, answer[0] === 200, answer);
  }
  await run('openHomeTab("free")');
  check('the list of books', await until('free.state !== "loading"', 60) && await run('return free.books.length === FREE_PAGE'), await run('return [free.state, free.found.length, free.books.slice(0, 4).map(b => b.title)]'));
  await wait(5000);
  picture('free-books');
  check('covers load', await run('return [...document.querySelectorAll("#free-list img")].some(img => img.naturalWidth > 0)'));
  await run('free.topic = ""; free.query = "alice wonderland carroll"; findFree()');
  check('searching', await until('free.state === "ready" && free.books[0]?.id === 11', 20), await run('return free.books.slice(0, 4).map(b => [b.id, b.title, b.authors])'));
  await run('[...document.querySelectorAll("#free-list .pill")][0].click()');
  check('a free book downloads', await until('[...document.querySelectorAll("#free-list .pill")].some(b => b.textContent === "Read")', 90), await run('return [[...freeDownloads.values()], (await library.list()).map(b => [b.title, b.free])]'));
  await run('[...document.querySelectorAll("#free-list .pill")].find(b => b.textContent === "Read").click()');
  check('and opens', await until(OPEN, 60), await run('return [book?.title, book?.chapters.length, els.pageNo.textContent]'));
});

if (!release) await part('The shelves', async () => {
  await run('showLibrary(); openHomeTab("library")');
  check('the book is on its shelf, with its cover', await until('[...document.querySelectorAll("#shelves img")].some(img => img.naturalWidth > 0)', 20), await run('return [...document.querySelectorAll("#shelves h2")].map(h => h.innerText)'));
  await wait(3000);
  picture('library');
  await run('showReader()');
  check('and back to the book', await until(OPEN));
});

// The free book that's open, or one of mine when that part wasn't run
async function aBook() {
  if (await run('return !!book')) return;
  const mine = readFileSync(new URL('check-book.epub', import.meta.url)).toString('base64');
  await run(`openFile(new File([Uint8Array.from(atob('${mine}'), c => c.charCodeAt(0))], 'check-book.epub'))`);
  check('a book of my own opens', await until(OPEN), await run('return book?.title'));
}

if (!release) await part('Highlighting, the system’s voices and sharing', async () => {
  await aBook();
  await run(`for (let i = 0; i < 4; i++) { await goChapter(1); }`);
  await until('pendingTurns === 0 && copiesReady()');
  await run(`const { text } = textIn(main.doc.body), start = firstOnScreen().start, at = start + text.slice(start).search(/\\b[a-z]{5,}\\b/), word = text.slice(at).match(/^[a-z]+/)[0];
    main.doc.getSelection().addRange(rangeOf(main.doc, { start: at, end: at + word.length, text: word })); checkSelection();`);
  await wait(2500);
  picture('card');
  check('a voice for English', await run('return canHear("en")'), await run('return { hearButton: !els.hearWord.hidden, word: cardText }'));
  check('says a word', await run('return Promise.race([androidApp("speak", { text: cardText, lang: "en" }).then(() => true, e => e.message), new Promise(r => setTimeout(() => r("no answer in 20 s"), 20000))])') === true);
  await run('addHighlight("yellow"); hideDefinition(true)');
  await run('androidApp("share", { title: "Notes", text: notesAsText() })');
  await wait(2500);
  picture('share');
  check('the share sheet opens', /Chooser|ResolverActivity/.test(shell('dumpsys activity activities | grep -i -E "ResumedActivity|topResumed"')));
  shell('input keyevent KEYCODE_BACK');
  await wait(1500);
});

if (!release) await part('Summaries', async () => {
  await aBook();
  for (let i = 0; i < 6 && await run('return wordsIn(textOnScreen()) < 100'); i++) { await run('turnPage(1)'); await until(OPEN); }
  await run('hideDefinition(true); els.summaryBtn.click()');
  check('it asks what to use', await until('els.summarisers.matches(":popover-open") && els.summariserList.children.length', 10));
  await wait(600);
  picture('summary-choose');
  const pressed = Date.now();
  await run('els.summariserList.querySelector(".voice-pick").click()');
  check('the key sentences of a page', await until('summing?.done || els.summaryStatus.classList.contains("bad")', 120) && await run('return summing.done.split("\\n\\n").every(s => textOnScreen().replace(/\\s+/g, " ").includes(s))'),
    await run('return [summing.done, els.summaryStatus.textContent]'));
  await wait(400);
  picture('summary');
  let took = await run('const t = performance.now(); await summariseHere(textOnScreen()); return Math.round(performance.now() - t)');
  console.log('      downloaded and picked in', Date.now() - pressed, 'ms; picked again in', took, 'ms');
  // Claude, over the real internet, with a key that isn't one
  await run('openSummarisers(true); els.summaryKeyInput.value = "sk-ant-made-up"; saveClaudeKey()');
  check('Claude turns down a made-up key', await until('/doesn’t accept/.test(els.summaryKeyStatus.textContent)', 40), await run('return els.summaryKeyStatus.textContent'));
  picture('summary-key');
  await run('els.summarisers.hidePopover(); hideDefinition(true); await claudeKey.set("sk-ant-made-up")');
  const kept = () => { try { return shell(`run-as ${APP} cat no_backup/claude-key`); } catch { return ''; } };
  check('a key is kept, and can’t be read in its file', kept().length > 20 && !kept().includes('made-up'), kept().length);
  await run('claudeKey.value = null; await claudeKey.get()'); // read back too
  await wait(1000);
  check('nor in Android’s log', !adb('logcat', '-d').includes('sk-ant-made-up')); // it was: Capacitor logs what's asked of plugins
  shell(`am force-stop ${APP}`);
  await wait(1000);
  shell(`am start -W -n ${APP}/.MainActivity`);
  await connect();
  check('the book opens again', await until(OPEN, 40));
  check('the key is still there', await run('return await claudeKey.get()') === 'sk-ant-made-up');
  await run('await claudeKey.set("")');
  check('and can be forgotten', !kept() && await run('return (await nativeApp("secret")).value') === '');
  await run('els.summaryBtn.click()');
  check('the model is still there too', await until('summing?.done', 30), await run('return els.summaryStatus.textContent'));
  await run('hideDefinition(true)');
});

if (!release) await part('Reading aloud', async () => {
  await run('els.listenBtn.click(); [...document.querySelectorAll(".voice")].find(v => v.textContent.includes("Lessac")).querySelector(".voice-pick").click()');
  check('a voice downloads and reads', await until('say.playing && say.unit && piper.playing && piper.sound.currentTime > 0', 240), await run('return [els.sayStatus.textContent, say.unit?.key]'));
  await wait(3000);
  picture('reading');
  const session = () => shell('dumpsys media_session').split(/\n(?=\s*BookReader )/).find(part => part.trimStart().startsWith('BookReader ')) || '';
  const state = () => session().match(/state=PlaybackState \{state=(\w+)/)?.[1];
  const playing = () => /^(PLAYING|3)$/.test(state()), paused = () => /^(PAUSED|2)$/.test(state());
  check('the media session is playing', playing(), [state(), session().match(/description=.*/)?.[0]]);
  const service = shell(`dumpsys activity services ${APP}`);
  check('the service is in the foreground', /isForeground=true/.test(service), service.match(/isForeground=.*/)?.[0]);

  const notice = shell('dumpsys notification --noredact').split('NotificationRecord(').find(part => part.includes(APP)) || '';
  check('the notification has its buttons', /MediaStyle/.test(notice) && /actions=\{?/.test(notice), notice.match(/^.*(android\.title=|android\.text=|^\s*\[\d\] ").*$/gm)?.map(line => line.trim()).slice(0, 8));

  const place = () => run('return [currentIndex, ...say.unit.key.split("/").slice(1).map(Number)]');
  const later = (a, b) => b.findIndex((n, i) => n !== a[i]) >= 0 && b[b.findIndex((n, i) => n !== a[i])] > a[b.findIndex((n, i) => n !== a[i])];
  let before = await place();
  shell('input keyevent KEYCODE_SLEEP');
  await wait(45000);
  let after = await place();
  check('reads on with the screen off', later(before, after) && await run('return say.playing'), [before, after, await run('return { hidden: document.hidden, page: els.pageNo.textContent }')]);

  // The buttons on headphones, in a car or on the lock screen. Skipping is tried while it's
  // paused, when nothing else would move the place.
  const press = async (button, ms = 2500) => { shell(`cmd media_session dispatch ${button}`); await wait(ms); };
  await press('pause');
  check('the pause button pauses it', !await run('return say.playing') && await run('return piper.sound.paused'), await run('return say.playing'));
  check('and the lock screen says so', paused(), state());
  before = await place();
  await press('next');
  after = await place();
  check('the next button skips a sentence', later(before, after), [before, after]);
  await press('previous');
  check('the previous button goes back', JSON.stringify(await place()) === JSON.stringify(before), [after, await place()]);
  before = await place();
  let pressed = Date.now();
  await press('play', 0);
  check('the play button goes on', await until('say.playing && !piper.sound.paused && piper.sound.currentTime > 0.05', 30) && playing(), [`sound after ${Date.now() - pressed} ms`, state()]);
  await wait(20000);
  after = await place();
  check('and it reads on, the screen still off', later(before, after) && await run('return document.hidden'), [before, after]);
  await press('pause');
  pressed = Date.now();
  await press('play', 0);
  check('pausing and going on without skipping', await until('say.playing && !piper.sound.paused && piper.sound.currentTime > 0.05', 30), `sound after ${Date.now() - pressed} ms`);

  shell('input keyevent KEYCODE_WAKEUP');
  await wait(2000);
  picture('lock-screen');
  shell('wm dismiss-keyguard');
  shell('am start -a android.settings.SETTINGS');
  before = await place();
  await wait(20000);
  after = await place();
  check('reads on behind another app', later(before, after), [before, after]);
  shell('cmd statusbar expand-notifications');
  await wait(2500);
  picture('notification');
  shell('cmd statusbar collapse');

  shell(`am start -W -n ${APP}/.MainActivity`);
  await wait(3000);
  picture('back-in-the-app');
  await run('setSleep("chapter"); closePlayer()');
  await wait(2000);
  check('closing the player ends the service', !/isForeground=true/.test(shell(`dumpsys activity services ${APP}`)));
});

if (!release) await part('Stats', async () => {
  await run('showLibrary(); openHomeTab("stats")');
  await wait(1500);
  check('reading time was counted', await run('return today().ms > 60000'), await run('return spellTime(today().ms)'));
  picture('stats');
});

/* ----- Other apps' screens ----- */

// What's on the screen, in other apps too: a list of { text, about, x, y, w, h, class }
function screen() {
  shell('uiautomator dump /sdcard/screen.xml');
  return [...shell('cat /sdcard/screen.xml').matchAll(/<node [^>]*>/g)].map(([node]) => {
    const value = name => node.match(new RegExp(` ${name}="([^"]*)"`))?.[1].replace(/&amp;/g, '&') ?? '';
    const [x1, y1, x2, y2] = value('bounds').match(/\d+/g).map(Number);
    return { text: value('text'), about: value('content-desc'), id: value('resource-id'), x: (x1 + x2) / 2 | 0, y: (y1 + y2) / 2 | 0, w: x2 - x1, h: y2 - y1 };
  }).filter(node => node.w > 0 && node.h > 0);
}
async function find(pattern, seconds = 15) {
  for (let end = Date.now() + seconds * 1000; Date.now() < end; await wait(700)) {
    let nodes = [];
    try { nodes = screen(); } catch {}
    const node = nodes.find(n => pattern.test(n.text)) || nodes.find(n => pattern.test(n.about));
    if (node) return node;
  }
  throw new Error(`Not on the screen: ${pattern}. There was: ${screen().map(n => n.text || n.about).filter(Boolean).join(' | ').slice(0, 500)}`);
}
const tap = async (pattern, hold = 0) => { const { x, y } = await find(pattern); shell(hold ? `input swipe ${x} ${y} ${x} ${y} ${hold}` : `input tap ${x} ${y}`); await wait(1200); };

/* ----- Books from other apps, zooming, the pen, and backups ----- */

// A PDF of a few pages, each with its number and a paragraph.
function makePdf(count) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${4 + 2 * i} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (let i = 0; i < count; i++) {
    const text = `BT /F1 24 Tf 80 700 Td (Page number ${i + 1}) Tj /F1 12 Tf ${Array.from({ length: 20 }, () => '0 -20 Td (The lamp keeper walked along the harbour before the lamp was lit.) Tj').join(' ')} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  let file = '%PDF-1.4\n';
  const at = objects.map((object, i) => { const offset = file.length; file += `${i + 1} 0 obj\n${object}\nendobj\n`; return offset; });
  const table = file.length;
  return file + `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
}

// Hands the app a file as another app would: its address at Android's media store, and leave to read it.
function hand(name, type) {
  const id = shell(`content query --uri content://media/external/file --projection _id --where "_display_name='${name}'"`).match(/_id=(\d+)/)?.[1];
  if (!id) throw new Error(`Android’s media store doesn’t have ${name}`);
  const uri = `content://media/external/file/${id}`;
  const offered = shell(`cmd package query-activities --brief -a android.intent.action.VIEW -d ${uri} -t ${type}`);
  check(`Android offers the app for ${type}`, offered.includes(APP), offered.trim().split('\n').slice(0, 6));
  return shell(`am start -W -a android.intent.action.VIEW -d ${uri} -t ${type} --grant-read-uri-permission -p ${APP}`);
}

if (!release) await part('Books from other apps', async () => {
  const made = path.join(out, 'Opened with.pdf');
  writeFileSync(made, makePdf(5), 'latin1');
  adb('push', new URL('check-book.epub', import.meta.url).pathname, '/sdcard/Download/Sent to me.epub');
  adb('push', made, '/sdcard/Download/Opened with.pdf');
  shell('content call --uri content://media --method scan_volume --arg external_primary');
  await wait(2000);
  // With the app closed
  shell(`am force-stop ${APP}`);
  await wait(1000);
  hand('Sent to me.epub', 'application/epub+zip');
  await connect();
  await until('document.readyState === "complete" && typeof openHomeTab === "function"');
  check('an EPUB opens the app, and in it the book', await until(OPEN + ' && book.title === "The Lamp Keeper"', 30), await run('return [book?.title]'));
  // With it open
  shell('am start -a android.settings.SETTINGS');
  await wait(1500);
  hand('Opened with.pdf', 'application/pdf');
  check('a PDF opens in the app that’s already open', await until(OPEN + ' && book instanceof PdfBook && !book.drawing', 30), await run('return [book?.title, book?.count]'));
  check('and it’s kept in the library', await run('return (await library.list()).some(b => b.format === "pdf" && b.title === book.title)'), await run('return (await library.list()).map(b => [b.title, b.format])'));
  await wait(1000);
  picture('opened-with');
});

const ratio = () => run('return devicePixelRatio');

// Two fingers moving apart, on the emulator's own touch screen: `adb shell input` only has one.
function pinch(x, y, from, to) {
  const screens = shell('su 0 getevent -pl').split(/add device \d+: /).filter(text => /ABS_MT_POSITION_X/.test(text));
  const about = screens.find(text => /multi_touch_1"/.test(text)) || screens[0]; // the others are for more displays
  if (!about) throw new Error('The emulator has no touch screen');
  const device = about.split('\n')[0].trim();
  const most = axis => Number(about.match(new RegExp(`ABS_MT_POSITION_${axis}.*?max (\\d+)`))[1]);
  const [width, height] = shell('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
  const lines = [], put = (type, code, value) => lines.push(`sendevent ${device} ${type} ${code} ${Math.round(value)}`);
  const place = apart => { for (const slot of [0, 1]) { put(3, 47, slot); put(3, 53, (x + (slot ? apart : -apart)) / width * most('X')); put(3, 54, y / height * most('Y')); } };
  for (const slot of [0, 1]) { put(3, 47, slot); put(3, 57, slot + 1); put(3, 53, (x + (slot ? from : -from)) / width * most('X')); put(3, 54, y / height * most('Y')); put(3, 58, 50); }
  put(1, 330, 1);
  put(0, 0, 0);
  for (let i = 1; i <= 12; i++) { place(from + (to - from) * i / 12); put(0, 0, 0); }
  for (const slot of [0, 1]) { put(3, 47, slot); put(3, 57, -1); }
  put(1, 330, 0);
  put(0, 0, 0);
  writeFileSync(path.join(out, 'pinch.sh'), lines.join('\n') + '\n');
  adb('push', path.join(out, 'pinch.sh'), '/data/local/tmp/pinch.sh');
  shell('su 0 sh /data/local/tmp/pinch.sh');
}
// A place on the page, as fractions of it, in the screen's pixels
async function spot(x, y) {
  const [left, top, width, height] = await run('const r = els.flip.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]'), scale = await ratio();
  return [Math.round((left + width * x) * scale), Math.round((top + height * y) * scale)];
}

if (!release) await part('Zooming, and keeping the page', async () => {
  await run('turnPage(1)');
  await until(OPEN + ' && currentPage === 1');
  await run('showLibrary()');
  await wait(800);
  await run('showReader()');
  await wait(800);
  check('the page is kept through the library', await run('return currentPage === 1 && main.doc.scrollingElement.scrollLeft > 0'), await run('return [currentPage, main.doc.scrollingElement.scrollLeft]'));
  const [x, y] = await run('const r = els.flip.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * .3]');
  await run('window.seen = []; for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) main.doc.addEventListener(type, e => seen.push([type, e.touches.length, e.cancelable, ...[...e.touches].map(t => Math.round(t.clientX))].join(" ")), true)');
  const scale = await ratio();
  pinch(x * scale, y * scale, 60 * scale, 150 * scale);
  await wait(1500);
  check('a pinch zooms in', await run('return zoom.scale > 1.8'), await run('return { zoom, page: [visualViewport.scale, innerWidth], seen: [seen.length, ...seen.slice(0, 5), ...seen.slice(-3)] }'));
  picture('zoomed');
  await run('setZoom(1, 0, 0)');
  await run('document.querySelector("[name=crop][value=crop]").click()');
  check('the margins are cropped', await until('book.common && parseFloat(main.doc.querySelector(".reader-pdf-sheet").style.getPropertyValue("--cw")) < 1', 15), await run('return main.doc.querySelector(".reader-pdf-sheet").style.cssText'));
  await wait(1000);
  picture('cropped');
});

if (!release) await part('Writing with a pen', async () => {
  await run('window.pens = []; for (const type of ["pointerdown", "pointerup"]) main.doc.addEventListener(type, e => pens.push([e.pointerType, Math.round(e.clientX), Math.round(e.clientY), e.pressure]), true)');
  const [x0, y0] = await spot(.25, .5), [x1, y1] = await spot(.6, .55), page = await run('return currentPage');
  shell(`input stylus swipe ${x0} ${y0} ${x1} ${y1} 600`);
  await wait(700);
  check('Android’s pen is a pen to the page', await run('return pens[0]?.[0] === "pen"'), await run('return pens'));
  check('it writes', await run('return ink.list.length === 1 && ink.list[0].strokes[0].points.length > 6'), await run('return ink.list.map(i => i.strokes.map(s => s.points.length / 3))'));
  const { drawn, down, up, more } = await run(`const box = el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    const svg = main.ink.get(ink.list[0].id), full = svg.parentNode;
    return { drawn: box(svg.querySelector('g')), down: pens[0].slice(1, 3), up: pens[1].slice(1, 3), more: { svg: box(svg), full: box(full), sheet: box(full.parentNode), points: ink.list[0].strokes[0].points.slice(0, 3), zoom, viewBox: svg.getAttribute('viewBox') } }`);
  check('where it was put', [...down, ...up].every((v, i) => Math.abs(v - drawn[i]) < 12), { drawn, down, up, more });
  check('and doesn’t turn the page', await run('return currentPage') === page && await run('return penOpen'));
  picture('pen');
  await wait(600);
  const [a, b] = await spot(.8, .4), [c] = await spot(.2, .4);
  shell(`input swipe ${a} ${b} ${c} ${b} 150`);
  check('a finger still turns the page', await until(OPEN + ` && currentPage === ${page + 1}`, 5), await run('return [currentPage, ink.list.length]'));
  // Quickly, one after the other: back, on, and on again with a tap at the edge
  const [d] = await spot(.96, .4);
  shell(`input swipe ${c} ${b} ${a} ${b} 120; input swipe ${a} ${b} ${c} ${b} 120; input tap ${d} ${b}`);
  check('so do quick swipes and a tap', await until(OPEN + ` && currentPage === ${page + 2}`, 6), await run('return [currentPage, ink.list.length]'));
  await run(`turnPage(-1); turnPage(-1)`);
  await until(OPEN + ` && currentPage === ${page}`);
  await run('pressPen(); setToc(true)');
  await run('document.querySelector("[data-panel=notes]").click()');
  await wait(1000);
  picture('pen-notes');
  check('it’s in the notes', await run('return document.querySelectorAll(".place-ink").length === 1'));
  await run('setToc(false)');
  await wait(1000);
});

if (!release) await part('A backup, and restoring it', async () => {
  const summary = () => run('return { books: (await library.list()).map(b => b.title).sort(), ink: (await store(["ink"], "readonly", s => s.getAll())).length, marks: (await store(["marks"], "readonly", s => s.getAll())).flatMap(m => m.items).length }');
  await run('showLibrary(); openHomeTab("library"); $("backup-btn").click()');
  await wait(600);
  picture('backup');
  const before = await summary();
  await run('els.backupMain.click()');
  await tap(/^save$/i);
  check('it’s saved where Android was told', await until('/^Saved/.test(els.backupStatus.textContent)', 60), await run('return [els.backupStatus.textContent, els.backupText.textContent]'));
  const saved = shell('ls -l /sdcard/Download /sdcard/Documents').split('\n').filter(line => /Book Reader backup/.test(line));
  check('as one file', saved.length === 1, saved);
  picture('backup-saved');
  // As on another phone: nothing in the app
  check('the app is emptied', /Success/.test(shell(`pm clear ${APP}`)));
  await wait(1500);
  shell(`am start -W -n ${APP}/.MainActivity`);
  await connect();
  await until('document.readyState === "complete" && typeof openHomeTab === "function"');
  await wait(1500);
  picture('first-start');
  check('there’s nothing in it', (await summary()).books.length === 0);
  await run('$("restore-first").click()');
  await wait(2500);
  picture('restore-picker');
  await tap(/^Book Reader backup/);
  await wait(1500);
  const front = () => shell('dumpsys activity activities | grep -i -E "topResumed"').trim();
  if (!front().includes(APP)) {
    console.log('      still choosing:', front(), screen().map(n => `${n.text || n.about} ${n.x},${n.y}`).filter(line => /^\S/.test(line)).join(' | ').slice(0, 1500));
    await tap(/^Book Reader backup/);
  }
  check('it’s read', await until('/has \\d+ books?/.test(els.backupText.textContent)', 30), await run('return els.backupText.textContent'));
  await run('els.backupMain.click()');
  check('it’s restored', await until('/^Restored/.test(els.backupText.textContent)', 60), await run('return els.backupText.textContent'));
  picture('restored');
  const after = await summary();
  check('with all there was', before.books.length > 1 && before.ink === 1 && JSON.stringify(after) === JSON.stringify(before), [before, after]);
});

/* ----- The Google Play version ----- */

const shelves = () => run('return [...document.querySelectorAll("#shelves h2")].map(h => h.innerText.replace(/\\s+/g, " "))');

if (release) await part('The Google Play version', async () => {
  const mine = new URL('check-book.epub', import.meta.url).pathname;
  shell('mkdir -p /sdcard/Documents/Novels/Old');
  for (const to of ['Documents/Novels/In a folder.epub', 'Documents/Novels/Old/Deeper.epub', 'Download/First download.epub', 'Download/Second download.epub']) adb('push', mine, '/sdcard/' + to);
  shell('content call --uri content://media --method scan_volume --arg external_primary');
  const kept = () => run('return (await library.list()).map(b => b.title).sort()');
  const before = await kept();
  adb('install', '-r', release);
  const about = shell(`dumpsys package ${APP}`);
  check('it can’t ask to see every file', !/EXTERNAL_STORAGE/.test(about), about.match(/android\.permission\.\w+/g)?.filter((p, i, all) => all.indexOf(p) === i));
  check('it isn’t a debug build', !/flags=\[[^\]]*DEBUGGABLE/.test(about), about.match(/version(Code|Name)=\S+/g));
  shell(`am start -W -n ${APP}/.MainActivity`);
  await connect();
  await until('document.readyState === "complete" && typeof openHomeTab === "function"');
  check('the books are still there after the update', before.length > 0 && JSON.stringify(await kept()) === JSON.stringify(before), await kept());

  await until('!busy');
  await run('showLibrary(); openHomeTab("library"); document.querySelector("#scan-btn").click()');
  check('it asks where to look', await until('!els.scanChoose.hidden && els.scanAsk.hidden', 10));
  await wait(800);
  picture('choose');
  await run('$("scan-folder").click()');
  await tap(/^Novels$/);
  picture('choose-folder');
  await tap(/^use this folder$/i);
  await tap(/^allow$/i);
  check('the folder’s books are on the shelves', await until('document.querySelectorAll("#shelves .shelf, #shelves section").length && [...document.querySelectorAll("#shelves h2")].some(h => h.innerText.includes("Novels"))', 20), await shelves());

  await run('document.querySelector("#scan-btn").click()');
  await until('!els.scanChoose.hidden', 10);
  await run('$("scan-files").click()');
  await tap(/^First download/, 1200);
  await tap(/^Second download/);
  picture('choose-files');
  await tap(/^(select|open)$/i);
  check('and the files chosen in Downloads', await until('[...document.querySelectorAll("#shelves h2")].some(h => h.innerText.includes("Files you chose"))', 20), await shelves());
  await wait(1500);
  picture('shelves');

  // Read them after starting again, without choosing again
  shell(`am force-stop ${APP}`);
  await wait(1000);
  shell(`am start -W -n ${APP}/.MainActivity`);
  await connect();
  await until('document.readyState === "complete" && typeof openHomeTab === "function"');
  for (const [name, where] of [['Deeper.epub', 'a folder in the folder'], ['Second download.epub', 'Downloads']]) {
    await run(`const item = (await library.found()).find(i => i.name === ${JSON.stringify(name)}); await openFound(item)`);
    check(`a book in ${where} opens after starting again`, await until(OPEN + ' && book.title === "The Lamp Keeper"', 20), await run('return book?.title'));
  }
  await run('showLibrary(); openHomeTab("library"); document.querySelector("#scan-btn").click()');
  await until('!els.scanChoose.hidden', 10);
  check('what was chosen is listed', await run('return els.scanChosen.children.length === 2'), await run('return [...els.scanChosen.children].map(li => li.innerText)'));
  await run('els.scanChosen.querySelector("button").click()');
  check('and a folder can be removed', await until('els.scanChosen.children.length === 1 && ![...document.querySelectorAll("#shelves h2")].some(h => h.innerText.includes("Novels"))', 20), await shelves());

  await run('$("scan-close").click(); await openFound((await library.found())[0])');
  await until(OPEN);
  await run('els.listenBtn.click(); [...document.querySelectorAll(".voice")].find(v => v.textContent.includes("Lessac")).querySelector(".voice-pick").click()');
  check('it reads aloud', await until('say.playing && piper.playing && piper.sound.currentTime > 0', 240), await run('return els.sayStatus.textContent'));
  await wait(2000);
  check('with the service running', /isForeground=true/.test(shell(`dumpsys activity services ${APP}`)));
  await run('closePlayer()');
});

const crashes = adb('logcat', '-d', '-b', 'crash').split('\n').filter(line => line.includes(APP) || /FATAL|Exception/.test(line));
check('no crashes', !crashes.some(line => line.includes(APP)), crashes.slice(0, 12));
console.log('      closed or crashed, in all:', JSON.stringify(endings().slice(-20), null, 1));
writeFileSync(path.join(out, 'log.txt'), adb('logcat', '-d').split('\n').filter(line => /Capacitor|chromium|bookreader|ReadingService|ActivityManager.*FGS|AndroidRuntime/.test(line)).slice(-1500).join('\n'));
console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
