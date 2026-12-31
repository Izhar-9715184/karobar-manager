const {contextBridge, ipcRenderer} = require('electron');
// Native yes/no box: the browser's own confirm() can leave text boxes stuck on Windows.
contextBridge.exposeInMainWorld('desktop', {
  confirm: message => ipcRenderer.sendSync('confirm', String(message)),
  sendImage: (png, name, phone) => ipcRenderer.invoke('send-image', String(png), String(name), String(phone)),
  savePDF: name => ipcRenderer.invoke('save-pdf', String(name)),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  installUpdate: () => ipcRenderer.send('install-update'),
  onUpdate: fn => ipcRenderer.on('update', (e, info) => fn(info))
});
