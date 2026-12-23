type Path = `/${string}`;

export type Tab = {
  title: string;
  /** The page this tab starts on. A link to it switches to the tab. */
  path: Path;
  /** SF Symbol name. iOS only for now. */
  icon: string;
};

export type Rule = {
  /** `:name` matches one segment. `*` at the end matches everything below. */
  path: Path;
  /**
   * `push` opens the page in the current tab. `sheet` opens it over everything, such as for a form.
   * `native` opens the Expo Router screen at that path.
   */
  open: "push" | "sheet" | "native";
};

export type ShellConfig = {
  /** The app's name. */
  name: string;
  /** Where the site runs, such as `https://shop.example`. */
  url: string;
  tabs: [Tab, ...Tab[]];
  /** The first matching rule wins. Pages without a rule open with `push`. */
  rules?: Rule[];
  /** Shows until a page has drawn itself. Match the site's own, or pages flash as they open. */
  background?: Background;
};

type Background = { light: string; dark: string };

export type Destination =
  { type: "push" } | { type: "sheet" } | { type: "native" } | { type: "tab"; index: number };

/** Checks the config's types and returns it unchanged. */
export const defineShell = (config: ShellConfig): ShellConfig => config;

export const getBackground = (config: ShellConfig): Background =>
  config.background ?? { light: "#ffffff", dark: "#000000" };

const segments = (pathname: string) => pathname.split("/").filter(Boolean);

function matches(pattern: string, pathname: string): boolean {
  const expected = segments(pattern);
  const actual = segments(pathname);
  const isWildcard = expected.at(-1) === "*";
  if (isWildcard) expected.pop();
  if (isWildcard ? actual.length <= expected.length : actual.length !== expected.length) {
    return false;
  }
  return expected.every((segment, i) => segment.startsWith(":") || segment === actual[i]);
}

export const isSameSite = (siteUrl: string, url: string): boolean =>
  URL.canParse(url) && new URL(url).origin === new URL(siteUrl).origin;

/** Decides where a link to one of the site's own pages opens. */
export function resolveRoute({ url, tabs, rules = [] }: ShellConfig, path: string): Destination {
  const { pathname } = new URL(path, url);
  const index = tabs.findIndex((tab) => matches(tab.path, pathname));
  if (index !== -1) return { type: "tab", index };
  return { type: rules.find((rule) => matches(rule.path, pathname))?.open ?? "push" };
}
