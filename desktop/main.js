'use strict';
const {app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, session, shell} = require('electron');
const path = require('path'), fs = require('fs'), {pathToFileURL} = require('url');
const smoke = process.argv.includes('--smoke-test');
const APP = path.join(__dirname, 'app'), HOME = 'app://karobar/index.html';
// Its own address inside the program, so saved data stays in one place across updates.
protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true, supportFetchAPI: true}}]);
if (smoke) app.setPath('userData', path.join(app.getPath('temp'), 'karobar-smoke-' + Date.now()));
// One window only: two copies could upload the same waiting entries at once.
if (!app.requestSingleInstanceLock()) app.quit();
let win;
app.on('second-instance', () => { if (win){ if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

function external(url){ if (/^https:\/\//.test(url)) shell.openExternal(url); }

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  protocol.handle('app', request => {
    const name = decodeURIComponent(new URL(request.url).pathname).slice(1) || 'index.html';
    const file = path.join(APP, path.basename(name));   // only files shipped with the program
    return fs.existsSync(file) ? net.fetch(pathToFileURL(file).toString()) : new Response('Not found', {status: 404});
  });
  session.defaultSession.setPermissionRequestHandler((wc, permission, allow) => allow(permission === 'clipboard-sanitized-write' || permission === 'persistent-storage'));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label: 'File', submenu: [{role: 'quit'}]},
    {label: 'Edit', submenu: [{role: 'undo'}, {role: 'redo'}, {type: 'separator'}, {role: 'cut'}, {role: 'copy'}, {role: 'paste'}, {role: 'selectAll'}]},
    {label: 'View', submenu: [{role: 'reload'}, {role: 'zoomIn'}, {role: 'zoomOut'}, {role: 'resetZoom'}, {role: 'togglefullscreen'}]}
  ]));
  win = new BrowserWindow({width: 1280, height: 800, minWidth: 800, minHeight: 600, show: !smoke, title: 'Karobar Manager',
    webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false}});
  win.webContents.setWindowOpenHandler(({url}) => { external(url); return {action: 'deny'}; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://karobar/')){ e.preventDefault(); external(url); } });
  ipcMain.on('confirm', (e, message) => {
    e.returnValue = dialog.showMessageBoxSync(win, {type: 'question', buttons: ['OK', 'Cancel'], defaultId: 0, cancelId: 1, message}) === 0;
    win.webContents.focus();
  });
  win.loadURL(HOME);
  if (smoke) return smokeTest();
  if (app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR){   // the installed program updates itself from GitHub Releases
    const {autoUpdater} = require('electron-updater');
    autoUpdater.on('error', () => {});   // offline: try again next time
    const check = () => autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    check(); setInterval(check, 4 * 3600 * 1000);
  }
});

// Used by the build: open the real program, add a product in demo mode, and report success or failure.
function smokeTest(){
  setTimeout(() => app.exit(2), 60000);
  win.webContents.once('did-finish-load', async () => {
    try {
      const result = await win.webContents.executeJavaScript(`(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const until = async (test) => { for (let i = 0; i < 100; i++){ if (test()) return; await wait(100); } throw new Error('timeout: ' + document.body.innerText.slice(0, 200)); };
        await until(() => document.querySelector('#demo'));
        document.querySelector('#demo').click();
        await until(() => document.querySelector('nav [data-p=products]'));
        document.querySelector('nav [data-p=products]').click();
        document.querySelector('[data-do=add]').click();
        const f = document.querySelector('#modal form');
        for (const [k, v] of Object.entries({name: 'Smoke Surf', sale_price: '500', cost_price: '400'})) f.elements[k].value = v;
        f.requestSubmit();
        await until(() => document.querySelector('#view').innerText.includes('Smoke Surf'));
        return typeof window.desktop.confirm;
      })()`);
      console.log('SMOKE OK', result); app.exit(result === 'function' ? 0 : 1);
    } catch (e){ console.error('SMOKE FAILED', e.message); app.exit(1); }
  });
}
