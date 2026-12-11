// Desktop wrapper for the Rematch Tour web app.
//
// It opens the live site (https://tm.rematchtheband.com) in its own window, so the desktop app
// gets every update the moment it's pushed, and App Check (reCAPTCHA) works for the AI features,
// which it can't from file://. The site's service worker keeps it working offline once loaded.
// If the site can't be reached on a first launch, it falls back to the copy bundled in app/.
const { app, BrowserWindow, shell, session, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

// Tests point this at a throwaway folder so they never touch a real install's data.
if (process.env.RT_USER_DATA) app.setPath('userData', process.env.RT_USER_DATA);

const SITE = process.env.RT_SITE || 'https://tm.rematchtheband.com/';
const SITE_ORIGIN = new URL(SITE).origin;
const LOCAL = path.join(__dirname, 'app', 'index.html');
const MIGRATED = () => path.join(app.getPath('userData'), 'moved-to-site.json');

// OpenStreetMap services ask apps to identify themselves.
const IDENTITY = {
  Referer: 'https://tm.rematchtheband.com/',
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

/* ---------- Moving data from the old file:// app (versions before 1.7) ----------
 * Those versions kept everything in the file:// origin's localStorage. Read it once, hand it to
 * the site's origin through the preload (before the page's own scripts run), then remember it's done.
 * Firebase's own keys are left behind: signing in once more restores cloud tours. */
let pending = null;

async function readOldData() {
  if (fs.existsSync(MIGRATED())) return null;
  const page = path.join(app.getPath('userData'), 'read-old-data.html');
  fs.writeFileSync(page, '<!doctype html><title>.</title>');
  const w = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: true } });
  try {
    await w.loadFile(page);
    const data = await w.webContents.executeJavaScript(
      'Object.fromEntries(Object.keys(localStorage).filter((k) => !/^firebase/i.test(k)).map((k) => [k, localStorage.getItem(k)]))');
    return data && Object.keys(data).length ? data : null;
  } catch (e) {
    console.warn('read old data', e);
    return null;
  } finally {
    w.destroy();
    fs.rmSync(page, { force: true });
  }
}

ipcMain.on('rt-old-data', (ev) => {
  // Only the site itself gets the data, and only once.
  const ok = ev.senderFrame && new URL(ev.senderFrame.url).origin === SITE_ORIGIN;
  ev.returnValue = ok ? pending : null;
});
ipcMain.on('rt-old-data-done', (ev, info) => {
  if (!ev.senderFrame || new URL(ev.senderFrame.url).origin !== SITE_ORIGIN) return;
  pending = null;
  fs.writeFileSync(MIGRATED(), JSON.stringify({ at: new Date().toISOString(), ...info }));
});

/* ---------- Window ---------- */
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
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });

  win.loadURL(SITE);

  // No connection on a first launch (nothing cached yet): use the bundled copy.
  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (isMainFrame && url.startsWith(SITE_ORIGIN) && code !== -3 /* aborted */) win.loadFile(LOCAL);
  });

  // Directions, phone, email and text links open in the system's own apps.
  win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(SITE_ORIGIN + '/') || url.startsWith('file:') || url.startsWith('blob:')) return;
    e.preventDefault();
    openOutside(url);
  });
}

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: MAP_HOSTS }, (details, cb) => {
    Object.assign(details.requestHeaders, IDENTITY);
    cb({ requestHeaders: details.requestHeaders });
  });
  pending = await readOldData();
  if (!pending && !fs.existsSync(MIGRATED())) fs.writeFileSync(MIGRATED(), JSON.stringify({ at: new Date().toISOString(), keys: 0 }));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
