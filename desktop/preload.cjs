const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('galileo', {
  invoke: async (op, data) => {
    const result = await ipcRenderer.invoke('companion', op, data)
    if (result?.error) throw Error(result.error)
    return result
  },
  subscribe: (fn) => {
    const listener = (_, data) => fn(data)
    ipcRenderer.on('update', listener)
    return () => ipcRenderer.removeListener('update', listener)
  },
})
