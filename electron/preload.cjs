const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("proland", {
  getState: () => ipcRenderer.invoke("state:get"),
  dispatch: (action) => ipcRenderer.send("dispatch", action),
  onState: (listener) => {
    const wrapped = (_event, state) => listener(state);
    ipcRenderer.on("state", wrapped);
    return () => ipcRenderer.removeListener("state", wrapped);
  },
  setInteractive: (interactive) => ipcRenderer.send("island:interactive", interactive),
  focusIsland: () => ipcRenderer.send("island:focus"),
  pathForFile: (file) => webUtils.getPathForFile(file),
  startDrag: (file) => ipcRenderer.send("tray:drag", file),
  onDragEnd: (listener) => {
    const wrapped = () => listener();
    ipcRenderer.on("tray:drag-end", wrapped);
    return () => ipcRenderer.removeListener("tray:drag-end", wrapped);
  },
  setDragging: (dragging) => ipcRenderer.send("island:dragging", dragging),
  releaseIsland: () => ipcRenderer.send("island:release"),
  onBlur: (listener) => {
    const wrapped = () => listener();
    ipcRenderer.on("blur", wrapped);
    return () => ipcRenderer.removeListener("blur", wrapped);
  },
});
