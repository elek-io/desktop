/**
 * The one way the renderer writes to Core's logger.
 *
 * Every record the renderer writes goes over `window.ipc.core.logger`, which is
 * the app's only sink (see contributing/error-handling.md). This sets the source
 * each of them carries and swallows a send that failed, so no site has to.
 *
 * A failed send is let go of rather than floated, because every caller is
 * already on a path where something went wrong: a rejection raised from here
 * would come straight back through the window's `unhandledrejection` handler,
 * which logs the same way and would fail the same way. It is also what lets a
 * mutation await its own record without a failed send failing the write that
 * succeeded.
 *
 * The attributes of an error still come from `errorLogAttributes` at the call
 * site, which is where it is known whether the error's own message may be
 * written down, see `shared/logError.ts`.
 */
export async function logToCore(
  level: 'error' | 'warn' | 'info',
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
  try {
    await window.ipc.core.logger[level]({
      source: 'desktop',
      message,
      ...(meta === undefined ? {} : { meta }),
    });
  } catch {
    // Nothing can be said about a sink that is itself broken.
  }
}
