// Desktop wrapper for the Rematch Tour web app.
const { app, BrowserWindow, shell, session } = require('electron');
const path = require('path');

// OpenStreetMap services ask apps to identify themselves; file:// pages send no Referer.
const IDENTITY = {
  Referer: 'https://mikefromrematch.github.io/Rematch-Tour/',
  'User-Agent': 'RematchTour-Desktop/' + app.getVersion() + ' (+https://github.com/mikefromrematch/Rematch-Tour)',
};
const MAP_HOSTS = [
  'https://*.tile.openstreetmap.org/*',
  'https://tile.openstreetmap.org/*',
  'https://nominatim.openstreetmap.org/*',
  'https://router.project-osrm.org/*',
  'https://photon.komoot.io/*',
];

function openOutside(url) {
  if (/^(https?|mailto|tel|sms):/i.test(url)) shell.openExternal(url);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 380,
    minHeight: 600,
    backgroundColor: '#0d0d0d',
    title: 'Rematch Tour',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  // Directions, phone, email and text links open in the system's own apps.
  win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') || url.startsWith('blob:')) return;
    e.preventDefault();
    openOutside(url);
  });
}

app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: MAP_HOSTS }, (details, cb) => {
    Object.assign(details.requestHeaders, IDENTITY);
    cb({ requestHeaders: details.requestHeaders });
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
