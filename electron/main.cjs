// The desktop app: the same reader page as the website, in its own window.
// Books opened from the system (double-clicked, "Open with", dropped on the app icon)
// or from File > Open are read here and handed to the page, and the library's scan looks
// through your home folder for books.
const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, net, protocol, safeStorage, session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const PAGE = 'app://reader/index.html';
const SITE = 'https://rakgowda.github.io/book-reader/';
const SERVED = /^\/(index\.html|books\/catalog\.bin|dictionary\/[a-z_]\.json|(ai|pdfjs|speech|translate)\/[\w.-]+(\/[\w.-]+)?)$/;
// Mozilla's translation models. Its server lets only Mozilla's own pages download them, but the
// app is no web page, so it lets the reader page download them too.
const MOZILLA_MODELS = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/*';
// Project Gutenberg's books, which the library's Free books page downloads.
const GUTENBERG = 'https://*.gutenberg.org/*';
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };

// The page is served from its own origin, so its library and settings are kept between runs.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win = null;
let pageReady = false;
const pending = []; // paths of books to open once the page is ready

const isBook = file => /\.(epub|pdf)$/i.test(file || '');

async function sendBook(file) {
  if (!win || !pageReady) { pending.push(file); return; }
  try {
    const data = await fs.readFile(file);
    win.webContents.send('open-book', { name: path.basename(file), data, path: file });
  } catch (err) {
    dialog.showErrorBox('Couldn’t open the book', `${path.basename(file)} couldn’t be read.\n\n${err.message}`);
  }
  if (win.isMinimized()) win.restore();
  win.focus();
}

async function chooseBook() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Open a book',
    properties: ['openFile'],
    filters: [{ name: 'Books', extensions: ['epub', 'pdf'] }],
  });
  if (!canceled && filePaths[0]) sendBook(filePaths[0]);
}

// The reader's API key for Claude, encrypted by the system's own store for secrets where there is
// one (some Linux desktops have none: then it's a file only you can read).
const secretFile = () => path.join(app.getPath('userData'), 'claude-key');

async function readSecret() {
  try {
    const { hidden, value } = JSON.parse(await fs.readFile(secretFile(), 'utf8'));
    return hidden ? (await safeStorage.decryptStringAsync(Buffer.from(value, 'base64'))).result : value;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('The key couldn’t be read', err.message);
    return '';
  }
}

async function keepSecret(value) {
  if (!value) { await fs.rm(secretFile(), { force: true }); return; }
  const hidden = await safeStorage.isAsyncEncryptionAvailable();
  const kept = hidden ? (await safeStorage.encryptStringAsync(value)).toString('base64') : value;
  await fs.rm(secretFile(), { force: true }); // so that the new file has this mode
  await fs.writeFile(secretFile(), JSON.stringify({ hidden, value: kept }), { mode: 0o600 });
}

// The books in your home folder and the folders in it, skipping hidden folders and apps' own.
const SKIP = new Set(['node_modules', 'Library', 'AppData', 'Applications', 'snap', '$RECYCLE.BIN', 'System Volume Information']);
const MAX_FILES = 5000, MAX_FOLDERS = 40000, MAX_DEPTH = 10;

async function scanBooks() {
  const home = app.getPath('home');
  const files = [];
  let folders = 0;
  async function walk(dir, depth) {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES || ++folders > MAX_FOLDERS) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || files.length >= MAX_FILES) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name) && !/\.(app|photoslibrary|musiclibrary|bundle|framework)$/i.test(entry.name)) await walk(full, depth + 1);
      } else if (entry.isFile() && isBook(entry.name)) {
        try {
          const stat = await fs.stat(full);
          if (stat.size > 0) files.push({ path: full, name: entry.name, size: stat.size, modified: stat.mtimeMs });
        } catch {}
      }
    }
  }
  await walk(home, 0);
  return { files, roots: [{ path: home, label: 'Home' }] };
}

function createWindow() {
  pageReady = false;
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 360,
    minHeight: 480,
    title: 'Book Reader',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17191d' : '#fcfcfa',
    icon: process.platform === 'linux' ? path.join(__dirname, 'icon.png') : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });

  // Links in books open in the browser; the window itself never leaves the reader.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('app://reader/')) event.preventDefault();
  });

  win.on('closed', () => { win = null; pageReady = false; });
  win.loadURL(PAGE);
}

function buildMenu() {
  const mac = process.platform === 'darwin';
  const template = [
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open Book…', accelerator: 'CmdOrCtrl+O', click: () => (win ? chooseBook() : createWindow()) },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [{ label: 'Book Reader on the Web', click: () => shell.openExternal(SITE) }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// One app at a time: a book opened while it's running goes to the open window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Windows and Linux pass the book on the command line; macOS sends an event, which can
  // come before the app is ready.
  pending.push(...process.argv.slice(1).filter(isBook));
  app.on('second-instance', (event, argv) => {
    const books = argv.slice(1).filter(isBook);
    if (!win) createWindow();
    books.forEach(sendBook);
    if (!books.length && win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('open-file', (event, file) => {
    event.preventDefault();
    if (app.isReady() && !win) createWindow();
    sendBook(file);
  });

  // The page asks for books once it can open them; it's told how many are on the way, so it
  // only reopens the last book you read when there are none.
  // The library: scanning for books, and reading one it found (only books, by their names).
  ipcMain.handle('scan-books', event => (event.sender === win?.webContents ? scanBooks() : null));
  ipcMain.handle('read-book', async (event, file) => {
    if (event.sender !== win?.webContents || typeof file !== 'string' || !path.isAbsolute(file) || !isBook(file)) {
      throw new Error('Only books can be read.');
    }
    return { name: path.basename(file), data: await fs.readFile(file) };
  });

  ipcMain.handle('secret', (event, value) => {
    if (event.sender !== win?.webContents || !(value === undefined || typeof value === 'string')) throw new Error('Not allowed.');
    return value === undefined ? readSecret() : keepSecret(value);
  });

  ipcMain.handle('page-ready', event => {
    if (event.sender !== win?.webContents) return 0;
    pageReady = true;
    const books = pending.splice(0);
    setImmediate(() => books.forEach(sendBook));
    return books.length;
  });

  app.whenReady().then(() => {
    session.defaultSession.webRequest.onHeadersReceived({ urls: [MOZILLA_MODELS, GUTENBERG] }, (details, callback) => {
      const headers = Object.fromEntries(Object.entries(details.responseHeaders || {}).filter(([name]) => name.toLowerCase() !== 'access-control-allow-origin'));
      callback({ responseHeaders: { ...headers, 'Access-Control-Allow-Origin': ['app://reader'] } });
    });
    // The page, the list of free books, the dictionary's files, the PDF reader's and the voice, translation and AI code;
    // nothing else of the app is served.
    protocol.handle('app', async request => {
      const { host, pathname } = new URL(request.url);
      const file = pathname === '/' ? '/index.html' : pathname;
      if (host !== 'reader' || !SERVED.test(file)) return new Response('Not found', { status: 404 });
      const response = await net.fetch(pathToFileURL(path.join(ROOT, file)).toString()).catch(() => null);
      if (!response?.ok) return new Response('Not found', { status: 404 });
      return new Response(response.body, { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' } });
    });
    buildMenu();
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
