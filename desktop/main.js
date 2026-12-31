'use strict';
const {app, BrowserWindow, Menu, clipboard, ClipboardItem, nativeImage, dialog, ipcMain, net, protocol, session, shell} = require('electron');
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
    if (smoke){ e.returnValue = true; return; }
    e.returnValue = dialog.showMessageBoxSync(win, {type: 'question', buttons: ['OK', 'Cancel'], defaultId: 0, cancelId: 1, message}) === 0;
    win.webContents.focus();
  });
  ipcMain.handle('save-pdf', async (e, name) => {
    const data = await pdf();
    const {canceled, filePath} = await dialog.showSaveDialog(win, {defaultPath: path.join(app.getPath('documents'), path.basename(name)), filters: [{name: 'PDF', extensions: ['pdf']}]});
    if (canceled || !filePath) return false;
    fs.writeFileSync(filePath, data);
    shell.openPath(filePath);
    return true;
  });
  // A bill picture: keep a copy, put it on the clipboard and open WhatsApp on that number.
  ipcMain.handle('send-image', async (e, url, name, phone) => {
    const image = nativeImage.createFromDataURL(url);
    if (image.isEmpty()) throw new Error('empty picture');
    const folder = path.join(app.getPath(smoke ? 'userData' : 'pictures'), 'Karobar Bills');
    fs.mkdirSync(folder, {recursive: true});
    fs.writeFileSync(path.join(folder, path.basename(name).replace(/[<>:"/\\|?*]/g, '-')), image.toPNG());
    await clipboard.write([new ClipboardItem({'image/png': new Blob([image.toPNG()], {type: 'image/png'})})]);
    if (smoke){   // in the build, make sure the picture really is on the clipboard
      if (!(await clipboard.read()).some(i => i.types.includes('image/png'))) throw new Error('picture not copied');
      return;
    }
    const to = /^\d{11,15}$/.test(phone) ? 'phone=' + phone : '';
    if (app.getApplicationNameForProtocol('whatsapp://')) await shell.openExternal('whatsapp://send?' + to);
    else external('https://web.whatsapp.com/' + (to ? 'send?' + to : ''));
  });
  const installed = app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR;
  let updater = null;
  if (installed){   // the installed program updates itself from GitHub Releases
    updater = require('electron-updater').autoUpdater;
    const tell = info => { if (!win.isDestroyed()) win.webContents.send('update', info); };
    updater.on('update-available', () => tell({state: 'downloading', percent: 0}));
    updater.on('download-progress', p => tell({state: 'downloading', percent: Math.round(p.percent)}));
    updater.on('update-downloaded', i => tell({state: 'ready', version: i.version}));
    updater.on('update-not-available', () => tell({state: 'none'}));
    updater.on('error', () => tell({state: 'error'}));
  }
  const check = () => updater.checkForUpdates().catch(() => {});   // failures arrive as 'error'
  ipcMain.handle('check-update', () => {
    if (process.env.PORTABLE_EXECUTABLE_DIR) return 'portable';
    if (!updater) return 'development';
    check(); return 'installed';
  });
  ipcMain.on('install-update', () => { if (updater) updater.quitAndInstall(); });
  win.loadURL(HOME);
  if (smoke) return smokeTest();
  if (updater){ check(); setInterval(check, 4 * 3600 * 1000); }
});

const pdf = () => win.webContents.printToPDF({pageSize: 'A4', printBackground: true, preferCSSPageSize: true});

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
        document.querySelector('nav [data-p=sales]').click();
        document.querySelector('[data-do=add]').click();
        const sel = document.querySelector('.item select'); sel.selectedIndex = 1; sel.dispatchEvent(new Event('change'));
        document.querySelector('#modal form').requestSubmit();
        await wait(300);
        if (document.querySelector('#modal form')) document.querySelector('#modal form').requestSubmit();
        await until(() => document.querySelector('#view tr[data-id]'));
        document.querySelector('#view tr[data-id]').click();
        await until(() => document.querySelector('.sheet'));
        document.querySelector('#modal [data-do=wa]').click();
        await until(() => document.querySelector('#toast').innerText.includes('Picture copied'));
        return typeof window.desktop.savePDF;
      })()`);
      const sheet = await pdf();   // the A4 bill, exactly as it would be saved
      const pages = (sheet.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      if (process.env.SMOKE_PDF) fs.writeFileSync(process.env.SMOKE_PDF, sheet);
      console.log('SMOKE OK', result, 'bill pages:', pages); app.exit(result === 'function' && pages === 1 ? 0 : 1);
    } catch (e){ console.error('SMOKE FAILED', e.message); app.exit(1); }
  });
}
