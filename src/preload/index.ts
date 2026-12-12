// // See the Electron documentation for details on how to use preload scripts:
// // https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import { electronAPI } from '@electron-toolkit/preload';
import { contextBridge, ipcRenderer } from 'electron';

/**
 * Calls one channel of the main process and answers what that channel answers.
 *
 * `ipcRenderer.invoke` answers a `Promise<any>`, because Electron cannot know
 * the channels an application declares. `ContextBridgeApi` in `src/index.d.ts`
 * does, and it is the one declaration of every channel's arguments and answer,
 * so `TAnswer` is read from the entry each call below fills. This is the one
 * place an answer takes its shape, which is why the rule is off for this line
 * alone.
 *
 * @param channel The channel of the main process to call.
 * @param args What that channel takes, as `ContextBridgeApi` declares it.
 */
async function invoke<TAnswer>(
  channel: string,
  ...args: unknown[]
): Promise<TAnswer> {
  // oxlint-disable-next-line typescript/no-unsafe-return -- The main process is Desktop's own and `ContextBridgeApi` declares what each channel answers, so nothing parses it here.
  return ipcRenderer.invoke(channel, ...args);
}

const ipc: ContextBridgeApi = {
  electron: {
    process: electronAPI.process,
    dialog: {
      showOpenDialog: async (...args) =>
        invoke('electron:dialog:showOpenDialog', ...args),
      showSaveDialog: async (...args) =>
        invoke('electron:dialog:showSaveDialog', ...args),
    },
    window: {
      setTheme: async (...args) =>
        invoke('electron:window:setTheme', ...args),
      setUnsavedChanges: async (...args) =>
        invoke('electron:window:setUnsavedChanges', ...args),
      answerClose: async (...args) =>
        invoke('electron:window:answerClose', ...args),
      // The one channel the main process sends on. The channel name is written
      // here rather than taken from the renderer, so the renderer can listen to
      // this one thing and to nothing else.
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
      start: async (...args) => invoke('core:api:start', ...args),
      isRunning: async (...args) =>
        invoke('core:api:isRunning', ...args),
      stop: async (...args) => invoke('core:api:stop', ...args),
    },
    logger: {
      info: async (...args) => invoke('core:logger:info', ...args),
      warn: async (...args) => invoke('core:logger:warn', ...args),
      error: async (...args) =>
        invoke('core:logger:error', ...args),
      mask: async (...args) => invoke('core:logger:mask', ...args),
    },
    user: {
      get: async (...args) => invoke('core:user:get', ...args),
      set: async (...args) => invoke('core:user:set', ...args),
    },
    cloud: {
      reports: {
        create: async (...args) =>
          invoke('core:cloud:reports:create', ...args),
      },
    },
    projects: {
      create: async (...args) =>
        invoke('core:projects:create', ...args),
      list: async (...args) =>
        invoke('core:projects:list', ...args),
      read: async (...args) =>
        invoke('core:projects:read', ...args),
      history: async (...args) =>
        invoke('core:projects:history', ...args),
      update: async (...args) =>
        invoke('core:projects:update', ...args),
      getChanges: async (...args) =>
        invoke('core:projects:getChanges', ...args),
      synchronize: async (...args) =>
        invoke('core:projects:synchronize', ...args),
      clone: async (...args) =>
        invoke('core:projects:clone', ...args),
      setRemoteOriginUrl: async (...args) =>
        invoke('core:projects:setRemoteOriginUrl', ...args),
      delete: async (...args) =>
        invoke('core:projects:delete', ...args),
    },
    releases: {
      list: async (...args) =>
        invoke('core:releases:list', ...args),
      changes: async (...args) =>
        invoke('core:releases:changes', ...args),
      prepare: async (...args) =>
        invoke('core:releases:prepare', ...args),
      create: async (...args) =>
        invoke('core:releases:create', ...args),
    },
    assets: {
      count: async (...args) =>
        invoke('core:assets:count', ...args),
      list: async (...args) => invoke('core:assets:list', ...args),
      create: async (...args) =>
        invoke('core:assets:create', ...args),
      read: async (...args) => invoke('core:assets:read', ...args),
      update: async (...args) =>
        invoke('core:assets:update', ...args),
      delete: async (...args) =>
        invoke('core:assets:delete', ...args),
      save: async (...args) => invoke('core:assets:save', ...args),
    },
    collections: {
      list: async (...args) =>
        invoke('core:collections:list', ...args),
      create: async (...args) =>
        invoke('core:collections:create', ...args),
      read: async (...args) =>
        invoke('core:collections:read', ...args),
      update: async (...args) =>
        invoke('core:collections:update', ...args),
      delete: async (...args) =>
        invoke('core:collections:delete', ...args),
    },
    components: {
      list: async (...args) =>
        invoke('core:components:list', ...args),
      count: async (...args) =>
        invoke('core:components:count', ...args),
      create: async (...args) =>
        invoke('core:components:create', ...args),
      read: async (...args) =>
        invoke('core:components:read', ...args),
      update: async (...args) =>
        invoke('core:components:update', ...args),
      delete: async (...args) =>
        invoke('core:components:delete', ...args),
    },
    destinations: {
      list: async (...args) =>
        invoke('core:destinations:list', ...args),
    },
    entries: {
      count: async (...args) =>
        invoke('core:entries:count', ...args),
      list: async (...args) => invoke('core:entries:list', ...args),
      create: async (...args) =>
        invoke('core:entries:create', ...args),
      read: async (...args) => invoke('core:entries:read', ...args),
      history: async (...args) =>
        invoke('core:entries:history', ...args),
      update: async (...args) =>
        invoke('core:entries:update', ...args),
      delete: async (...args) =>
        invoke('core:entries:delete', ...args),
    },
  },
};

contextBridge.exposeInMainWorld('ipc', ipc);
