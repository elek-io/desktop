import { app } from 'electron';

/**
 * The scheme the app serves an Asset's own file over, instead of `file:`,
 * which has more privileges in Electron than in a browser.
 */
export const customFileProtocol = 'elek-io-local-file';

/**
 * The schemes of a request that reaches another computer.
 *
 * Every other scheme is served by the app itself or by Chromium: the app's own
 * documents over `file:`, an Asset over `elek-io-local-file:`, an inline font
 * or image over `data:`, and the developer tools over `devtools:`. None of
 * them is a connection, so none of them has a host to allow.
 */
const remoteSchemes: readonly string[] = ['http:', 'https:', 'ws:', 'wss:'];

/**
 * The same schemes again, as the patterns a session's filter is written in.
 *
 * Each one is named, rather than the wildcard a pattern allows in place of a
 * scheme, because that wildcard stands for `http` and `https` alone: a filter
 * written with it never sees a WebSocket, which a spec of the guard measures.
 * So the list above stays the one list of what reaches another computer.
 */
const remoteSchemePatterns: readonly string[] = remoteSchemes.map(
  (scheme) => `${scheme}//*/*`
);

/** A host elek.io Desktop may reach, and what it reaches it for. */
export interface AllowedConnection {
  /** The host, as a URL writes it, without its port */
  hostname: string;
  /** What elek.io Desktop reaches the host for */
  reason: string;
}

/**
 * The hosts elek.io Desktop may send a request to, each with its reason.
 *
 * Nothing is on the list that nobody chose, so a library that starts to send
 * somewhere reaches nothing until its host is written here with what it is
 * for. The spellchecker is why: Chromium downloads its dictionaries from a
 * host of Google's, which is why `createWindow` turns it off.
 *
 * It covers the requests of Chromium alone. git runs as a child process and
 * Core sends a report with Node's own `fetch`, so neither reaches a session of
 * Electron and no guard here sees them. git goes to the remote the editor set,
 * and a report only when the editor sends one.
 */
export function allowedConnections({
  feedUrl,
  rendererUrl,
}: {
  /** The feed this build asks for an update, or null when it asks none */
  feedUrl: string | null;
  /**
   * Where a build that is not packaged loads the renderer from, which is the
   * development server, or undefined for a packaged build
   */
  rendererUrl: string | undefined;
}): AllowedConnection[] {
  const allowed: AllowedConnection[] = [];

  if (feedUrl !== null) {
    allowed.push({
      hostname: hostOf(feedUrl),
      reason:
        'The check for a newer version and the download of the one it finds',
    });
  }

  if (rendererUrl !== undefined) {
    allowed.push({
      hostname: hostOf(rendererUrl),
      reason: 'The development server that serves the renderer',
    });
  }

  return allowed;
}

/**
 * The hosts a link may lead to. A link to one of them opens in the editor's
 * own browser rather than in a window of elek.io Desktop, and a link anywhere
 * else opens nowhere.
 */
export const allowedLinkHosts: readonly string[] = [
  customFileProtocol,
  'localhost',
  'elek.io',
  'api.elek.io',
  'github.com',
];

/**
 * The origins the window itself may navigate to.
 *
 * Matched against the origin of an address rather than its host, so the port
 * of the development server is part of it. A packaged build navigates to
 * nothing: its own documents are `file:` URLs, whose origin is on no list.
 */
export function allowedNavigationOrigins(
  /** Where a build that is not packaged loads the renderer from */
  rendererUrl: string | undefined
): string[] {
  return rendererUrl === undefined ? [] : [rendererUrl];
}

/**
 * Whether elek.io Desktop may send a request, by the host it reaches.
 *
 * A request that reaches no other computer is no connection and is sent. An
 * address nobody can read is one nobody allowed.
 */
export function isAllowedConnection(
  url: string,
  allowed: readonly AllowedConnection[]
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (remoteSchemes.includes(parsed.protocol) === false) {
    return true;
  }

  return allowed.some((connection) => connection.hostname === parsed.hostname);
}

/**
 * The host of an address, which is all of it a refusal writes down.
 *
 * An address can carry a credential, such as a link an Entry holds, and a
 * refusal reaches a log file a report can send, so the rest of it is dropped.
 * An address nobody can read keeps nothing.
 */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Refuses every request Chromium sends to a host nobody allowed, and takes the
 * spellchecker's dictionary out of every session.
 *
 * Each session is held as it is created, because the updater sends through a
 * session of its own, `electron-updater`, rather than through the default one.
 * Call it before the app is ready, so the default session is held from the
 * first request it makes.
 */
export function refuseUnallowedConnections({
  allowed,
  onRefused,
}: {
  allowed: readonly AllowedConnection[];
  /** Told the host of each refused request, which is all a log file keeps */
  onRefused: (hostname: string) => void;
}): void {
  app.on('session-created', (session) => {
    // Electron downloads a dictionary of the spellchecker from a host of
    // Google's when it creates a session, before a window exists and before
    // the guard below can see it. The list of languages is what its loader
    // reads, rather than whether the spellchecker is on, so an empty list is
    // what keeps it from asking. A no-op on macOS, which spells with the
    // system's own spellchecker and downloads nothing.
    session.setSpellCheckerLanguages([]);

    session.webRequest.onBeforeRequest(
      { urls: [...remoteSchemePatterns] },
      (details, callback) => {
        if (isAllowedConnection(details.url, allowed)) {
          callback({ cancel: false });
          return;
        }

        onRefused(hostOf(details.url));
        callback({ cancel: true });
      }
    );
  });
}
