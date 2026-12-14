const { contextBridge, ipcRenderer } = require('electron');
// Só o site do PaPum enxerga a ponte (o main.js confere de novo a origem em cada chamada).
const origin = (process.argv.find(a => a.startsWith('--papum-origin=')) || '').slice(15);
if (origin && location.origin === origin) {
  const call = (name, arg) => ipcRenderer.invoke(`papum:${name}`, arg);
  contextBridge.exposeInMainWorld('papumDesktop', {
    version: (process.argv.find(a => a.startsWith('--papum-version=')) || '').slice(16),
    settings: () => call('settings'),
    save: p => call('save', p),
    printers: () => call('printers'),
    print: job => call('print', job),
    printed: ids => call('printed', ids),
  });
}
