import type { ElectronAPI } from '@electron-toolkit/preload';
import type {
  OpenDialogOptions,
  OpenDialogReturnValue,
  SaveDialogOptions,
  SaveDialogReturnValue,
} from 'electron';

import type ElekIoCore from '@elek-io/core';

import type { MailReport, ReportMail } from './shared/report.js';
import type { UpdateState } from './shared/updateState.js';
import type { WindowCloseAnswer } from './shared/windowClose.js';
import type { WindowTheme } from './shared/windowTheme.js';

/**
 * Utility type that transforms all methods in an object to return Promises.
 * This reflects the async nature of IPC communication - even if the underlying
 * method is synchronous, calling it through ipcRenderer.invoke is always async.
 *
 * @template T - The object type to transform
 */
type AsyncifyMethods<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : T[K] extends object
      ? AsyncifyMethods<T[K]>
      : T[K];
};

declare global {
  interface ContextBridgeApi {
    electron: {
      process: ElectronAPI['process'];
      dialog: {
        /**
         * Opens the system's file picker over the window that asked, and
         * answers what was picked. The options are Electron's own and cross
         * unparsed, see contributing/overview.md.
         */
        showOpenDialog: (
          options: OpenDialogOptions
        ) => Promise<OpenDialogReturnValue>;
        /** Opens the system's save panel over the window that asked. */
        showSaveDialog: (
          options: SaveDialogOptions
        ) => Promise<SaveDialogReturnValue>;
      };
      window: {
        /**
         * Tells the main process which theme the renderer resolved to, so the
         * window controls overlay follows it. See `shared/windowTheme.ts` for
         * why this is a theme name and nothing else.
         */
        setTheme: (theme: WindowTheme) => Promise<void>;
        /**
         * Tells the main process whether the window holds something nobody
         * saved, so a close is held for the question. See
         * `shared/windowClose.ts`.
         */
        setUnsavedChanges: (hasUnsavedChanges: boolean) => Promise<void>;
        /** Answers the question the main process asked for before a close. */
        answerClose: (answer: WindowCloseAnswer) => Promise<void>;
        /**
         * Listens for the main process asking the question before a close, and
         * returns the function that stops listening.
         */
        onAskedToClose: (listener: () => void) => () => void;
      };
      report: {
        /**
         * Asks where to save the log file of this machine and lets Core write
         * it there. Answers the name of the file, or `null` when the editor
         * cancelled, after which no mail opens.
         */
        saveLog: () => Promise<{ fileName: string } | null>;
        /**
         * Opens a new mail to elek.io in the editor's own mail app, filled in
         * with the versions, the system and the name of the saved log file.
         * Nothing is sent: the editor sends the mail themselves. See
         * `shared/report.ts` for what the dialog may hand over.
         */
        openMail: (report: MailReport) => Promise<void>;
        /**
         * The subject and the text of the mail this report opens, which the
         * dialog shows for the editor to copy. It opens nothing and writes
         * nothing, and it answers the mail `openMail` hands the system.
         */
        getMail: (report: MailReport) => Promise<ReportMail>;
        /**
         * Hands the saved log file to whatever the editor drags it into. Call
         * it from the renderer's own `dragstart`, which has to be prevented.
         */
        dragLog: () => void;
        /** Opens the folder the saved log file is in, with the file marked. */
        showLog: () => void;
      };
      update: {
        /**
         * Where an update of elek.io Desktop stands, which the main process
         * parsed from the feed. See `shared/updateState.ts`.
         */
        getState: () => Promise<UpdateState>;
        /**
         * Installs the downloaded update and starts the app again. While the
         * window holds something nobody saved, it first asks the question a
         * close asks, and installs nothing when the answer keeps the changes.
         */
        install: () => Promise<void>;
        /**
         * Listens for each change of where the update stands, and returns the
         * function that stops listening.
         */
        onStateChanged: (listener: (state: UpdateState) => void) => () => void;
      };
    };
    core: AsyncifyMethods<{
      api: {
        start: ElekIoCore['api']['start'];
        isRunning: ElekIoCore['api']['isRunning'];
        stop: ElekIoCore['api']['stop'];
      };
      logger: {
        info: ElekIoCore['logger']['info'];
        warn: ElekIoCore['logger']['warn'];
        error: ElekIoCore['logger']['error'];
        /**
         * What Core's own log file raised since Core started, each label once.
         * Empty while nothing failed, which is what lets Report an issue say
         * that the log file can miss what happened, see
         * `components/report-dialog.tsx`.
         */
        fileErrors: ElekIoCore['logger']['fileErrors'];
        /**
         * Masks a text with the rules Core runs over its own log tail, for text
         * Core wrote that somebody is about to read or copy. See
         * `shared/maskText.ts`.
         */
        mask: ElekIoCore['logger']['mask'];
      };
      user: {
        get: ElekIoCore['user']['get'];
        set: ElekIoCore['user']['set'];
      };
      projects: {
        create: ElekIoCore['projects']['create'];
        list: ElekIoCore['projects']['list'];
        read: ElekIoCore['projects']['read'];
        history: ElekIoCore['projects']['history'];
        update: ElekIoCore['projects']['update'];
        upgrade: ElekIoCore['projects']['upgrade'];
        getChanges: ElekIoCore['projects']['getChanges'];
        synchronize: ElekIoCore['projects']['synchronize'];
        clone: ElekIoCore['projects']['clone'];
        setRemoteOriginUrl: ElekIoCore['projects']['setRemoteOriginUrl'];
        delete: ElekIoCore['projects']['delete'];
      };
      releases: {
        list: ElekIoCore['releases']['list'];
        changes: ElekIoCore['releases']['changes'];
        prepare: ElekIoCore['releases']['prepare'];
        create: ElekIoCore['releases']['create'];
      };
      assets: {
        count: ElekIoCore['assets']['count'];
        list: ElekIoCore['assets']['list'];
        create: ElekIoCore['assets']['create'];
        read: ElekIoCore['assets']['read'];
        update: ElekIoCore['assets']['update'];
        delete: ElekIoCore['assets']['delete'];
        save: ElekIoCore['assets']['save'];
      };
      collections: {
        list: ElekIoCore['collections']['list'];
        create: ElekIoCore['collections']['create'];
        read: ElekIoCore['collections']['read'];
        update: ElekIoCore['collections']['update'];
        delete: ElekIoCore['collections']['delete'];
      };
      components: {
        list: ElekIoCore['components']['list'];
        count: ElekIoCore['components']['count'];
        create: ElekIoCore['components']['create'];
        read: ElekIoCore['components']['read'];
        update: ElekIoCore['components']['update'];
        delete: ElekIoCore['components']['delete'];
      };
      destinations: {
        /**
         * The websites of a Project, which is the one kind of Destination
         * there is. Nothing in the app adds or changes one yet, so this lists
         * them to name each by the name it was given, see
         * `renderer/components/sync-dialog.tsx`.
         */
        list: ElekIoCore['destinations']['list'];
      };
      entries: {
        count: ElekIoCore['entries']['count'];
        list: ElekIoCore['entries']['list'];
        create: ElekIoCore['entries']['create'];
        read: ElekIoCore['entries']['read'];
        history: ElekIoCore['entries']['history'];
        update: ElekIoCore['entries']['update'];
        delete: ElekIoCore['entries']['delete'];
      };
    }>;
  }
  interface Window {
    ipc: ContextBridgeApi;
  }
}
