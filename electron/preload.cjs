// What the desktop app adds to the page: books opened from the system arrive here.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('readerHost', {
  // Call once the page can open books: `listener` gets { name, data } for each one.
  // Resolves to the number of books already waiting to open.
  onOpenBook(listener) {
    ipcRenderer.on('open-book', (event, book) => listener(book));
    return ipcRenderer.invoke('page-ready');
  },
});
