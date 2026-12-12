// Inside `page.evaluate` the callback runs in the renderer, where `window`, the
// `window.ipc` bridge and the document exist. Specs type-check under the Node
// tsconfig, which has no DOM lib, so what they touch is declared here. The `ipc`
// shape comes from the global Window augmentation in src/index.d.ts, and the
// geometry below is what the window-size spec measures. Only what a spec uses is
// declared, so no unused DOM API quietly becomes available.
declare const window: Window & {
  innerWidth: number;
  innerHeight: number;
  requestAnimationFrame: (callback: () => void) => number;
  addEventListener(
    type: 'input',
    listener: () => void,
    capture?: boolean
  ): void;
  /**
   * What each keystroke cost the app, in milliseconds, while the typing spec
   * measures. It is kept on the window because the listeners that fill it are
   * installed in one `page.evaluate` and read back in another, and because the
   * app routes without reloading, so one pair of listeners serves a whole spec.
   * See tests/helpers/entry.ts.
   */
  keystrokeCosts?: number[];
};

/** The one element shape the specs read, with the attributes they ask for. */
interface ProbedElement {
  readonly tagName: string;
  readonly textContent: string | null;
  readonly parentElement: ProbedElement | null;
  /**
   * The element right after this one among its siblings, which a spec reads to
   * say that a section's grid follows its head.
   */
  readonly nextElementSibling: ProbedElement | null;
  /**
   * The classes the element carries. One spec reads it rather than a computed
   * color: the gradient always takes the dark mode colors, which the `dark`
   * class on the surface is what settles.
   */
  readonly classList: { contains(token: string): boolean };
  readonly clientHeight: number;
  readonly clientWidth: number;
  readonly scrollHeight: number;
  readonly scrollWidth: number;
  /**
   * How far the element is scrolled, which one spec writes to: a sidebar that
   * scrolls marks the edge it continues past, and scrolling it is how both
   * marks are driven.
   */
  scrollTop: number;
  closest(selectors: string): ProbedElement | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  getBoundingClientRect(): {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly top: number;
    readonly left: number;
    readonly right: number;
    readonly bottom: number;
  };
  matches(selectors: string): boolean;
  querySelector(selectors: string): ProbedElement | null;
  querySelectorAll(selectors: string): ArrayLike<ProbedElement>;
  /**
   * The element's own styles, which one spec writes a width into: the area a
   * field is measured against is a pane of the redesigned editor, and giving
   * this one its width is how that is driven before the editor is rebuilt.
   */
  readonly style: { width: string };
  /**
   * Where `other` sits relative to this element, as the DOM's bit mask. A spec
   * reads one bit of it, `DOCUMENT_POSITION_FOLLOWING` (4), to say that `other`
   * comes after this element in document order.
   */
  compareDocumentPosition(other: ProbedElement): number;
  /**
   * What the element runs now, transitions included, and with `subtree` what
   * everything inside it runs too. One spec waits for the Project card's to
   * end, since the card fades a control in once its check has answered.
   */
  getAnimations(options?: { subtree?: boolean }): ArrayLike<ProbedAnimation>;
  /**
   * An image's own width in pixels, which is 0 until its bytes have arrived.
   * One spec reads it to say a preview loaded over the local file protocol.
   * It stands on this shape rather than an image shape of its own, because a
   * spec asks an element for what it knows that element draws.
   */
  readonly naturalWidth: number;
  /** The document the element is in, which one spec moves the caret through. */
  readonly ownerDocument: ProbedDocument;
}

/**
 * One animation the document is running, as the loading spec reads it.
 *
 * `animationName` is what a CSS animation carries, so an animation started any
 * other way has none and counts as one the spec did not expect.
 */
interface ProbedAnimation {
  readonly animationName?: string;
  /**
   * Whether it is still to run. One that has finished stays here while it
   * fills its last frame forwards, so a wait for the screen to stand still
   * reads this rather than the list's length.
   */
  readonly playState?: string;
}

/** The computed properties the specs measure. */
interface ProbedStyle {
  readonly transform: string;
  readonly animationName: string;
  readonly backgroundColor: string;
  readonly backgroundImage: string;
  readonly bottom: string;
  readonly paddingBottom: string;
  readonly paddingLeft: string;
  readonly paddingRight: string;
  readonly display: string;
  readonly opacity: string;
  readonly top: string;
  readonly width: string;
  readonly flexShrink: string;
  readonly overflowX: string;
  readonly overflowY: string;
  /** Whether a box that cuts its text off ends the cut in an ellipsis. */
  readonly textOverflow: string;
  /** Whether a box stands in the normal flow or is drawn over it. */
  readonly position: string;
  readonly borderLeftWidth: string;
  readonly borderTopColor: string;
  readonly borderTopWidth: string;
  readonly borderBottomWidth: string;
  readonly borderLeftWidth: string;
  readonly borderTopLeftRadius: string;
  readonly boxShadow: string;
  readonly color: string;
  readonly columnGap: string;
  readonly rowGap: string;
  readonly flexWrap: string;
  readonly fontFamily: string;
  readonly fontSize: string;
  readonly fontWeight: string;
  readonly gridTemplateColumns: string;
  readonly lineHeight: string;
  /** Whether a mark is struck through or underlined, rather than only colored. */
  readonly textDecorationLine: string;
  /** How long the element takes to move, which a still marker takes none of. */
  readonly transitionDuration: string;
  /** What the movement of an arriving marker is worded as, see ci's logo.md. */
  readonly animationDuration: string;
  readonly animationDelay: string;
  readonly animationTimingFunction: string;
  readonly padding: string;
  readonly outlineColor: string;
  readonly outlineOffset: string;
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  getPropertyValue(property: string): string;
}

declare const getComputedStyle: (
  element: ProbedElement,
  pseudoElement?: string
) => ProbedStyle;

/**
 * The text of one element, which a spec reads to count the lines it draws.
 *
 * A box of its own says nothing about that where the element is stretched by
 * the row it stands in, as the rules beside a field's label are.
 */
interface ProbedRange {
  selectNodeContents(node: ProbedElement): void;
  /** One box per line the text takes. */
  getClientRects(): ArrayLike<unknown>;
  /** Puts the range on one of its own ends, the last one with `false`. */
  collapse(toStart?: boolean): void;
}

/**
 * What is selected in the document, which one spec sets to put the caret at
 * the end of a markdown surface before it types into it.
 */
interface ProbedSelection {
  removeAllRanges(): void;
  addRange(range: ProbedRange): void;
}

/** The document shape the specs read, named so an element can point at it. */
interface ProbedDocument {
  body: { scrollWidth: number };
  createRange(): ProbedRange;
  getElementById(id: string): ProbedElement | null;
  readonly activeElement: ProbedElement | null;
  readonly documentElement: ProbedElement;
  getAnimations(): ArrayLike<ProbedAnimation>;
  readonly fonts: Iterable<{ family: string }> & {
    ready: Promise<unknown>;
  };
  querySelector(selectors: string): ProbedElement | null;
  querySelectorAll(selectors: string): ArrayLike<ProbedElement>;
  /** What the document selects now, which one spec waits for a change of. */
  addEventListener(
    type: 'selectionchange',
    listener: () => void,
    options?: { once?: boolean }
  ): void;
  getSelection(): ProbedSelection | null;
}

declare const document: ProbedDocument;

/**
 * What a spec touches on `navigator`.
 *
 * The window controls overlay is where the system draws the controls into the
 * document's own top bar. Windows and Linux report it, which is where the
 * window spec reads its height.
 */
declare const navigator: {
  readonly windowControlsOverlay?: {
    readonly visible: boolean;
    getTitlebarAreaRect(): { readonly height: number };
  };
  /**
   * The clipboard the renderer writes through. One spec replaces `writeText`
   * with one that rejects, which is the only way to drive a write the system
   * refuses, so the property is writable here.
   */
  readonly clipboard: { writeText(text: string): Promise<void> };
};

declare const localStorage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

/**
 * One record the app wrote to Core's logger, as the main process received it.
 *
 * The log helper replaces the `core:logger:*` handlers and keeps what they are
 * handed here, in the main process, where `electronApp.evaluate` can read it
 * back. See tests/helpers/log.ts.
 */
interface RecordedLog {
  level: string;
  source: string;
  message: string;
  meta: Record<string, unknown>;
}

// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var recordedLogs: RecordedLog[] | undefined;

/**
 * One style the main process handed the window controls overlay.
 *
 * Electron's own option shape, whose three keys the app always fills. Kept in
 * the main process, where the window is, see tests/helpers/window.ts.
 */
interface RecordedTitleBarOverlay {
  color?: string;
  symbolColor?: string;
  height?: number;
}

// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var titleBarOverlayCalls: RecordedTitleBarOverlay[] | undefined;

/**
 * Whether the calls a held Core channel takes are still waiting, kept in the
 * main process the same way. The held handler reads it on every turn, and a
 * spec flips it to let them through. See tests/helpers/ipc.ts.
 */
// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var heldCoreCalls: boolean | undefined;

/**
 * Every call a hung Core channel is still holding, kept in the main process so
 * the promise each of them waits on stays reachable. Electron's reply of a
 * call hangs off that promise alone, and a collected reply answers the call.
 * See tests/helpers/ipc.ts.
 */
// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var hangingCoreCalls: Promise<unknown>[] | undefined;

/**
 * Every address the app asked the system to open, kept in the main process the
 * same way. See tests/helpers/external.ts.
 */
// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var openedExternally: string[] | undefined;

/**
 * Every call a recorded Core channel took, by its channel name, kept in the
 * main process the same way. See tests/helpers/ipc.ts.
 */
// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var recordedCoreCalls: string[] | undefined;

/**
 * Every claim about unsaved changes the window made, in the order the main
 * process took them, kept in the main process the same way. A spec waits on it
 * before it drives a close. See tests/helpers/window.ts.
 */
// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var unsavedChangesClaims: unknown[] | undefined;

/**
 * Every file the window asked for while its first load is held and answered
 * with nothing, kept in the main process the same way. A spec reads it to tell
 * a load the hold has from one that never reached it. See
 * tests/specs/app-initialization.spec.ts.
 */
// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var heldFileRequests: string[] | undefined;

/**
 * One native box the app put on screen when it could not start, kept in the
 * main process the same way. A spec reads it because a native box is nothing a
 * test can drive or read from the window, and because the app exits right
 * after it. See tests/specs/app-initialization.spec.ts.
 */
interface RecordedErrorBox {
  title: string;
  content: string;
}

// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var shownErrorBoxes: RecordedErrorBox[] | undefined;

/**
 * One call the app made to a native file dialog, kept in the main process the
 * same way. A spec reads the last one to say what the app asked for, since no
 * test can drive the panel itself. See tests/helpers/dialog.ts.
 */
interface RecordedFileDialogCall {
  dialog: 'open' | 'save';
  options: unknown;
}

// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var fileDialogCalls: RecordedFileDialogCall[] | undefined;

/**
 * What every call of a watched Core channel was handed, kept in the main
 * process the same way. A spec reads it to say what the app asked Core for,
 * such as a save that carried no new file. See tests/helpers/ipc.ts.
 */
// oxlint-disable-next-line no-var -- A global of the process is declared with `var`, which is the one form `declare` takes here.
declare var recordedCoreCallProps: unknown[] | undefined;

/**
 * The DOM names Playwright writes its callbacks in. `evaluate` hands the
 * callback an `SVGElement | HTMLElement`, and `Element` and `Node` appear
 * where a locator takes one, so each of them stands for the element shape
 * above. Without them the DOM lib is missing, Playwright's own generic
 * resolves to nothing, and every read inside a callback is untyped, which
 * `pnpm lint` reports as unsafe rather than as the missing name it is.
 */
type Element = ProbedElement;
type HTMLElement = ProbedElement;
type SVGElement = ProbedElement;
type Node = ProbedElement;
