// What the desktop app adds to the page: books opened from the system arrive here, and the
// library can look for books on this computer and read the ones it found.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('readerHost', {
  // Call once the page can open books: `listener` gets { name, data, path } for each one.
  // Resolves to the number of books already waiting to open.
  onOpenBook(listener) {
    ipcRenderer.on('open-book', (event, book) => listener(book));
    return ipcRenderer.invoke('page-ready');
  },
  // The books in your home folder: { files: [{ path, name, size, modified }], roots: [{ path, label }] }.
  scanBooks: () => ipcRenderer.invoke('scan-books'),
  // A book's file, by its path: { name, data }.
  readBook: file => ipcRenderer.invoke('read-book', file),
  // Your API key for Claude: with no value, resolves to the one kept; with one, keeps it ('' forgets it).
  secret: value => ipcRenderer.invoke('secret', value),
});
