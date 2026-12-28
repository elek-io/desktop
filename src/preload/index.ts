// // See the Electron documentation for details on how to use preload scripts:
// // https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import { electronAPI } from '@electron-toolkit/preload';
import { contextBridge, ipcRenderer } from 'electron';

import type { UpdateState } from '../shared/updateState.js';

const ipc: ContextBridgeApi = {
  electron: {
    process: electronAPI.process,
    dialog: {
      showOpenDialog: async (...args) =>
        ipcRenderer.invoke('electron:dialog:showOpenDialog', ...args),
      showSaveDialog: async (...args) =>
        ipcRenderer.invoke('electron:dialog:showSaveDialog', ...args),
    },
    window: {
      setTheme: async (...args) =>
        ipcRenderer.invoke('electron:window:setTheme', ...args),
      setUnsavedChanges: async (...args) =>
        ipcRenderer.invoke('electron:window:setUnsavedChanges', ...args),
      answerClose: async (...args) =>
        ipcRenderer.invoke('electron:window:answerClose', ...args),
      // One of the two channels the main process sends on, with the update's
      // below. Each channel name is written here rather than taken from the
      // renderer, so the renderer can listen to these two things and to
      // nothing else.
      onAskedToClose: (listener) => {
        const handler = (): void => listener();
        ipcRenderer.on('electron:window:askBeforeClose', handler);
        return () => {
          ipcRenderer.off('electron:window:askBeforeClose', handler);
        };
      },
    },
    report: {
      saveLog: async () => ipcRenderer.invoke('electron:report:saveLog'),
      openMail: async (...args) =>
        ipcRenderer.invoke('electron:report:openMail', ...args),
      getMail: async (...args) =>
        ipcRenderer.invoke('electron:report:getMail', ...args),
      // The two that answer nothing. A drag has to start while the renderer's
      // own drag does, so it is sent rather than invoked and awaited.
      dragLog: () => {
        ipcRenderer.send('electron:report:dragLog');
      },
      showLog: () => {
        ipcRenderer.send('electron:report:showLog');
      },
    },
    update: {
      getState: async () => ipcRenderer.invoke('electron:update:getState'),
      install: async () => ipcRenderer.invoke('electron:update:install'),
      // The other channel the main process sends on, see `onAskedToClose`.
      onStateChanged: (listener) => {
        const handler = (
          _event: Electron.IpcRendererEvent,
          state: UpdateState
        ): void => listener(state);
        ipcRenderer.on('electron:update:stateChanged', handler);
        return () => {
          ipcRenderer.off('electron:update:stateChanged', handler);
        };
      },
    },
  },
  core: {
    api: {
      start: async (...args) => ipcRenderer.invoke('core:api:start', ...args),
      isRunning: async (...args) =>
        ipcRenderer.invoke('core:api:isRunning', ...args),
      stop: async (...args) => ipcRenderer.invoke('core:api:stop', ...args),
    },
    logger: {
      info: async (...args) => ipcRenderer.invoke('core:logger:info', ...args),
      warn: async (...args) => ipcRenderer.invoke('core:logger:warn', ...args),
      error: async (...args) =>
        ipcRenderer.invoke('core:logger:error', ...args),
      fileErrors: async (...args) =>
        ipcRenderer.invoke('core:logger:fileErrors', ...args),
      mask: async (...args) => ipcRenderer.invoke('core:logger:mask', ...args),
    },
    user: {
      get: async (...args) => ipcRenderer.invoke('core:user:get', ...args),
      set: async (...args) => ipcRenderer.invoke('core:user:set', ...args),
    },
    projects: {
      create: async (...args) =>
        ipcRenderer.invoke('core:projects:create', ...args),
      list: async (...args) =>
        ipcRenderer.invoke('core:projects:list', ...args),
      read: async (...args) =>
        ipcRenderer.invoke('core:projects:read', ...args),
      history: async (...args) =>
        ipcRenderer.invoke('core:projects:history', ...args),
      update: async (...args) =>
        ipcRenderer.invoke('core:projects:update', ...args),
      upgrade: async (...args) =>
        ipcRenderer.invoke('core:projects:upgrade', ...args),
      getChanges: async (...args) =>
        ipcRenderer.invoke('core:projects:getChanges', ...args),
      synchronize: async (...args) =>
        ipcRenderer.invoke('core:projects:synchronize', ...args),
      clone: async (...args) =>
        ipcRenderer.invoke('core:projects:clone', ...args),
      setRemoteOriginUrl: async (...args) =>
        ipcRenderer.invoke('core:projects:setRemoteOriginUrl', ...args),
      delete: async (...args) =>
        ipcRenderer.invoke('core:projects:delete', ...args),
    },
    releases: {
      list: async (...args) =>
        ipcRenderer.invoke('core:releases:list', ...args),
      changes: async (...args) =>
        ipcRenderer.invoke('core:releases:changes', ...args),
      prepare: async (...args) =>
        ipcRenderer.invoke('core:releases:prepare', ...args),
      create: async (...args) =>
        ipcRenderer.invoke('core:releases:create', ...args),
    },
    assets: {
      count: async (...args) =>
        ipcRenderer.invoke('core:assets:count', ...args),
      list: async (...args) => ipcRenderer.invoke('core:assets:list', ...args),
      create: async (...args) =>
        ipcRenderer.invoke('core:assets:create', ...args),
      read: async (...args) => ipcRenderer.invoke('core:assets:read', ...args),
      update: async (...args) =>
        ipcRenderer.invoke('core:assets:update', ...args),
      delete: async (...args) =>
        ipcRenderer.invoke('core:assets:delete', ...args),
      save: async (...args) => ipcRenderer.invoke('core:assets:save', ...args),
    },
    collections: {
      list: async (...args) =>
        ipcRenderer.invoke('core:collections:list', ...args),
      create: async (...args) =>
        ipcRenderer.invoke('core:collections:create', ...args),
      read: async (...args) =>
        ipcRenderer.invoke('core:collections:read', ...args),
      update: async (...args) =>
        ipcRenderer.invoke('core:collections:update', ...args),
      delete: async (...args) =>
        ipcRenderer.invoke('core:collections:delete', ...args),
    },
    components: {
      list: async (...args) =>
        ipcRenderer.invoke('core:components:list', ...args),
      count: async (...args) =>
        ipcRenderer.invoke('core:components:count', ...args),
      create: async (...args) =>
        ipcRenderer.invoke('core:components:create', ...args),
      read: async (...args) =>
        ipcRenderer.invoke('core:components:read', ...args),
      update: async (...args) =>
        ipcRenderer.invoke('core:components:update', ...args),
      delete: async (...args) =>
        ipcRenderer.invoke('core:components:delete', ...args),
    },
    destinations: {
      list: async (...args) =>
        ipcRenderer.invoke('core:destinations:list', ...args),
    },
    entries: {
      count: async (...args) =>
        ipcRenderer.invoke('core:entries:count', ...args),
      list: async (...args) => ipcRenderer.invoke('core:entries:list', ...args),
      create: async (...args) =>
        ipcRenderer.invoke('core:entries:create', ...args),
      read: async (...args) => ipcRenderer.invoke('core:entries:read', ...args),
      history: async (...args) =>
        ipcRenderer.invoke('core:entries:history', ...args),
      update: async (...args) =>
        ipcRenderer.invoke('core:entries:update', ...args),
      delete: async (...args) =>
        ipcRenderer.invoke('core:entries:delete', ...args),
    },
  },
};

contextBridge.exposeInMainWorld('ipc', ipc);
