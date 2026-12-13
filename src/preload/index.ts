// // See the Electron documentation for details on how to use preload scripts:
// // https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import { electronAPI } from '@electron-toolkit/preload';
import { contextBridge, ipcRenderer } from 'electron';

import { cloudAccountChangedChannel } from '../shared/cloudAccount.js';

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
      // One of the two channels the main process sends on, beside
      // `cloud:account:changed`. The channel name is written here rather than
      // taken from the renderer, so the renderer can listen to this one thing
      // and to nothing else.
      onAskedToClose: (listener) => {
        const handler = (): void => listener();
        ipcRenderer.on('electron:window:askBeforeClose', handler);
        return () => {
          ipcRenderer.off('electron:window:askBeforeClose', handler);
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
      mask: async (...args) => ipcRenderer.invoke('core:logger:mask', ...args),
    },
    user: {
      get: async (...args) => ipcRenderer.invoke('core:user:get', ...args),
      set: async (...args) => ipcRenderer.invoke('core:user:set', ...args),
    },
    cloud: {
      reports: {
        create: async (...args) =>
          ipcRenderer.invoke('core:cloud:reports:create', ...args),
      },
      account: {
        signUp: async (...args) =>
          ipcRenderer.invoke('core:cloud:account:signUp', ...args),
        signIn: async (...args) =>
          ipcRenderer.invoke('core:cloud:account:signIn', ...args),
        signOut: async (...args) =>
          ipcRenderer.invoke('core:cloud:account:signOut', ...args),
        read: async (...args) =>
          ipcRenderer.invoke('core:cloud:account:read', ...args),
        hasToken: async (...args) =>
          ipcRenderer.invoke('core:cloud:account:hasToken', ...args),
      },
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

const events: ContextBridgeEvents = {
  onCloudAccountChanged: (listener) => {
    // Wrapped, so the renderer never receives the IPC event object
    const handler = (): void => listener();
    ipcRenderer.on(cloudAccountChangedChannel, handler);
    return () => {
      ipcRenderer.removeListener(cloudAccountChangedChannel, handler);
    };
  },
};

contextBridge.exposeInMainWorld('ipc', ipc);
contextBridge.exposeInMainWorld('events', events);
