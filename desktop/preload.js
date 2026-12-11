// Runs before the site's own scripts. Its only job: on the first launch after updating from a
// version that ran from file://, copy that data into the site's localStorage (see main.js).
const { ipcRenderer } = require('electron');

if (location.protocol === 'https:') {
  const old = ipcRenderer.sendSync('rt-old-data');
  if (old) {
    let copied = 0;
    for (const [k, v] of Object.entries(old)) {
      if (localStorage.getItem(k) === null) { localStorage.setItem(k, v); copied++; }
    }
    ipcRenderer.send('rt-old-data-done', { keys: Object.keys(old).length, copied });
  }
}
