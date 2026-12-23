import type { HeaderAction } from "./protocol";

export type Page = {
  id: number;
  /** The address to load. A tab's first page has none until the tab is visited. */
  startUrl?: string;
  /** Shown until the page sets its own title, and again when it stops setting one. */
  title: string;
  /** What the page asked for with `<NativeHeader>`. */
  header: { title?: string; actions: HeaderAction[] };
  /** The page asked for the whole screen, without the tabs. */
  isFullScreen?: boolean;
  /** Shown as a sheet over everything, including the tabs. */
  isSheet?: boolean;
  /** Hidden behind a plain background, because the webview isn't showing the right thing yet. */
  isCovered?: boolean;
  /** The page has no webview for now. It gets a new one when it is about to be seen. */
  isUnloaded?: boolean;
  /** The page couldn't load. It stays unloaded until the user tries again. */
  hasFailed?: boolean;
  /** Where to scroll once a new webview has loaded the page. */
  scrollY?: number;
  /** Counts the webviews this page has had. */
  loads: number;
  /** When iOS last killed the page's webview, in epoch milliseconds. */
  killedAt?: number;
};

/** Where a page was when its webview went away. */
export type Place = { startUrl?: string; scrollY?: number };

/** Every live page takes memory. Tabs' first and visible pages stay live even above this. */
export const MAX_LIVE_PAGES = 6;

/** Killed again this soon, a page would probably keep crashing. */
const CRASH_LOOP_MS = 10_000;

/** The open pages of each tab, with the visible one last. A tab's first page never closes. */
export type Stacks = Page[][];

export const createPage = (id: number, title: string, startUrl?: string): Page => ({
  id,
  title,
  startUrl,
  header: { actions: [] },
  loads: 0,
});

/** The tab where this page is on top, or -1 when it is covered or closed. */
export const findTabByTopPage = (stacks: Stacks, id: number): number =>
  stacks.findIndex((stack) => stack.at(-1)?.id === id);

export const pushPage = (stacks: Stacks, tab: number, page: Page): Stacks =>
  stacks.map((stack, i) => (i === tab ? [...stack, page] : stack));

/** Closes a page. A `count` above 1 also closes pages below it. */
export function closePage(stacks: Stacks, id: number, count = 1): Stacks {
  return stacks.map((stack) => {
    const last = stack.findIndex((page) => page.id === id);
    const first = Math.max(1, last - count + 1);
    return last < 1 ? stack : [...stack.slice(0, first), ...stack.slice(last + 1)];
  });
}

/** Closes everything above a tab's first page. */
export const popToFirstPage = (stacks: Stacks, tab: number): Stacks =>
  stacks.map((stack, i) => (i === tab ? stack.slice(0, 1) : stack));

/** Closes the sheets on top of a tab, because a page can only be pushed below them. */
export const closeSheets = (stacks: Stacks, tab: number): Stacks =>
  stacks.map((stack, i) => (i === tab ? stack.filter((page) => !page.isSheet) : stack));

const mapPage = (stacks: Stacks, id: number, update: (page: Page) => Page): Stacks =>
  stacks.map((stack) => stack.map((page) => (page.id === id ? update(page) : page)));

export const updatePage = (stacks: Stacks, id: number, changes: Partial<Page>): Stacks =>
  mapPage(stacks, id, (page) => ({ ...page, ...changes }));

const unload = (page: Page, place: Place): Page => ({
  ...page,
  ...place,
  isUnloaded: true,
  isCovered: true,
  loads: page.loads + 1,
});

/** Takes away the webview of a page that couldn't load, and shows an error instead. */
export const failPage = (stacks: Stacks, id: number, place: Place): Stacks =>
  mapPage(stacks, id, (page) => ({
    ...unload(page, place),
    hasFailed: true,
    // Its buttons have no page to act on.
    header: { ...page.header, actions: [] },
  }));

/** Handles a webview that iOS has killed. The page is loaded again, unless it keeps crashing. */
export function killPage(stacks: Stacks, id: number, place: Place, now: number): Stacks {
  const killed = mapPage(stacks, id, (page) => ({ ...unload(page, place), killedAt: now }));
  const before = stacks.flat().find((page) => page.id === id)?.killedAt;
  return before && now - before < CRASH_LOOP_MS ? failPage(killed, id, {}) : killed;
}

/** Whether the page is on top of its stack, or would be after going back once. */
const isNearTop = (stack: Page[], page: Page) => stack.indexOf(page) >= stack.length - 2;

/** Loads the pages the user can see or go back to next, so going back doesn't show them loading. */
export const loadNearbyPages = (stacks: Stacks, selectedTab: number): Stacks =>
  stacks.map((stack, tab) =>
    tab !== selectedTab
      ? stack
      : stack.map((page) =>
          page.isUnloaded && !page.hasFailed && isNearTop(stack, page)
            ? { ...page, isUnloaded: false }
            : page,
        ),
  );

/** Unloads the oldest pages above the limit, except those that can be reached in one step. */
export function unloadDistantPages(
  stacks: Stacks,
  selectedTab: number,
  getPlace: (page: Page) => Place,
  limit = MAX_LIVE_PAGES,
): Stacks {
  const excess = stacks.flat().filter((page) => page.startUrl && !page.isUnloaded).length - limit;
  if (excess <= 0) return stacks;
  const distant = stacks.flatMap((stack, tab) =>
    stack.filter(
      (page, depth) =>
        depth > 0 &&
        !page.isUnloaded &&
        page !== stack.at(-1) &&
        !(tab === selectedTab && isNearTop(stack, page)),
    ),
  );
  const oldest = distant.sort((a, b) => a.id - b.id).slice(0, excess);
  return stacks.map((stack) =>
    stack.map((page) => (oldest.includes(page) ? unload(page, getPlace(page)) : page)),
  );
}
