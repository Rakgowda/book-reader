// The desktop app: the same reader page as the website, in its own window.
// Books opened from the system (double-clicked, "Open with", dropped on the app icon)
// or from File > Open are read here and handed to the page.
const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, net, protocol, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const PAGE = 'app://reader/index.html';
const SITE = 'https://rakgowda.github.io/book-reader/';

// The page is served from its own origin, so its library and settings are kept between runs.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win = null;
let pageReady = false;
const pending = []; // paths of books to open once the page is ready

const isBook = file => /\.epub$/i.test(file || '');

async function sendBook(file) {
  if (!win || !pageReady) { pending.push(file); return; }
  try {
    const data = await fs.readFile(file);
    win.webContents.send('open-book', { name: path.basename(file), data });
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
    filters: [{ name: 'EPUB books', extensions: ['epub'] }],
  });
  if (!canceled && filePaths[0]) sendBook(filePaths[0]);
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
  ipcMain.handle('page-ready', event => {
    if (event.sender !== win?.webContents) return 0;
    pageReady = true;
    const books = pending.splice(0);
    setImmediate(() => books.forEach(sendBook));
    return books.length;
  });

  app.whenReady().then(() => {
    // The page, and the dictionary's files; nothing else of the app is served.
    protocol.handle('app', request => {
      const { host, pathname } = new URL(request.url);
      const file = pathname === '/' ? '/index.html' : pathname;
      if (host !== 'reader' || !/^\/(index\.html|dictionary\/[a-z_]\.json)$/.test(file)) {
        return new Response('Not found', { status: 404 });
      }
      return net.fetch(pathToFileURL(path.join(ROOT, file)).toString());
    });
    buildMenu();
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
