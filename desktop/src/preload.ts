import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('desk', {
  run: (action: string, data: unknown) =>
    ipcRenderer.invoke('command', action, data),
  listen: (fn: (value: unknown) => void) =>
    ipcRenderer.on('snapshot', (_, snapshot) => fn(snapshot)),
});
