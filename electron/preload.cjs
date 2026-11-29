const { contextBridge, ipcRenderer } = require("electron");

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
  releaseIsland: () => ipcRenderer.send("island:release"),
  onBlur: (listener) => {
    const wrapped = () => listener();
    ipcRenderer.on("blur", wrapped);
    return () => ipcRenderer.removeListener("blur", wrapped);
  },
});
