// Tries the Android app on a running emulator, over the real internet: downloads a free book and
// a voice, reads aloud with the screen off, and uses the lock screen's controls.
//   node scripts/check-android.mjs path/to/app-debug.apk [folder for screenshots]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [apk, out = 'android-check'] = process.argv.slice(2);
const APP = 'io.github.rakgowda.bookreader';
mkdirSync(out, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1 << 28 }).toString();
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
  calls.set(++lastId, { resolve, reject });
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
async function part(name, checks) {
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

await part('Highlighting, the system’s voices and sharing', async () => {
  if (!await run('return !!book')) {
    const mine = readFileSync(new URL('check-book.epub', import.meta.url)).toString('base64');
    await run(`openFile(new File([Uint8Array.from(atob('${mine}'), c => c.charCodeAt(0))], 'check-book.epub'))`);
    check('a book of my own opens', await until(OPEN), await run('return book?.title'));
  }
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

await part('Reading aloud', async () => {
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

await part('Stats', async () => {
  await run('showLibrary(); openHomeTab("stats")');
  await wait(1500);
  check('reading time was counted', await run('return today().ms > 60000'), await run('return spellTime(today().ms)'));
  picture('stats');
});

const crashes = adb('logcat', '-d', '-b', 'crash').split('\n').filter(line => line.includes(APP) || /FATAL|Exception/.test(line));
check('no crashes', !crashes.some(line => line.includes(APP)), crashes.slice(0, 12));
console.log('      closed or crashed, in all:', JSON.stringify(endings().slice(-20), null, 1));
writeFileSync(path.join(out, 'log.txt'), adb('logcat', '-d').split('\n').filter(line => /Capacitor|chromium|bookreader|ReadingService|ActivityManager.*FGS|AndroidRuntime/.test(line)).slice(-1500).join('\n'));
console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
