import type { WebToNative } from "./protocol";
import { type Href, router, Stack, useFocusEffect, useNavigation } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState as AppLifecycle, BackHandler, StatusBar, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenStack } from "react-native-screens";
import { Portal, PortalHost, PortalProvider } from "react-native-teleport";
import { resolveRoute, type ShellConfig } from "./config";
import { ErrorScreen } from "./error-screen";
import { playHaptic } from "./haptics";
import { PageScreen } from "./page-screen";
import {
  closePage,
  closeSheets,
  createPage,
  failPage,
  findTabByTopPage,
  killPage,
  loadNearbyPages,
  type Page,
  popToFirstPage,
  pushPage,
  type Stacks,
  unloadDistantPages,
  updatePage,
} from "./stacks";
import { TAB_BAR_HEIGHT, TabBar } from "./tab-bar";
import { type AppState, parseAppState, useDefaultTheme } from "./theme";
import { WebPage, type WebPageHandle } from "./web-page";

/** Someone waiting longer than this should see that the app is running. */
const SPLASH_TIMEOUT_MS = 5000;

// Before anything renders. Otherwise the splash screen goes away with the first empty screen.
SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 200 });

export function Shell({ config }: { config: ShellConfig }) {
  const { tabs, url } = config;
  const insets = useSafeAreaInsets();
  const defaultTheme = useDefaultTheme();
  /** What the site last said about itself, or null before it has. */
  const [site, setSite] = useState<AppState | null>(null);
  const { colors } = site ?? defaultTheme;
  const signedIn = useRef(false);
  const navigation = useNavigation();
  const webPages = useRef(new Map<number, WebPageHandle>()).current;
  const nextId = useRef(tabs.length);

  const [stacks, setStacks] = useState<Stacks>(() =>
    tabs.map(({ path, title }, i) => [
      createPage(i, title, i === 0 ? new URL(path, url).href : undefined),
    ]),
  );
  /** Always up to date, so a second message in the same moment sees what the first one did. */
  const latest = useRef(stacks);
  const latestTab = useRef(0);

  /** Where a page is now. Behind its cover, a page can still be somewhere else. */
  const placeOf = useCallback(
    (page?: Page) => (page && !page.isCovered && webPages.get(page.id)?.place()) || {},
    [webPages],
  );

  const change = useCallback(
    (update: (stacks: Stacks) => Stacks) => {
      let next = update(latest.current);
      // In the background, iOS would soon kill new webviews again.
      if (AppLifecycle.currentState !== "background") next = loadNearbyPages(next, latestTab.current);
      latest.current = unloadDistantPages(next, latestTab.current, placeOf);
      setStacks(latest.current);
    },
    [placeOf],
  );

  /** A webview that has already loaded the site, for the next page to open in. */
  const [spare, setSpareState] = useState<Page>();
  const latestSpare = useRef(spare);
  const setSpare = (page?: Page) => {
    latestSpare.current = page;
    setSpareState(page);
  };

  const [selectedIndex, setSelectedIndex] = useState(0);

  /** Loads the pages of this tab that went away while another one was showing. */
  function showTab(index: number) {
    latestTab.current = index;
    change((all) => all);
  }

  /** Goes back within the page, or closes it. Returns false on a tab's first page. */
  const goBack = useCallback(
    (tab: number) => {
      const stack = latest.current[tab] ?? [];
      const top = stack.at(-1);
      if (!top) return false;
      if (webPages.get(top.id)?.goBack()) return true;
      if (stack.length === 1) return false;
      change((all) => closePage(all, top.id));
      return true;
    },
    [change, webPages],
  );

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener("hardwareBackPress", () =>
        goBack(selectedIndex),
      );
      return () => subscription.remove();
    }, [goBack, selectedIndex]),
  );

  /** Loads a tab's first page, unless it has been loaded before. */
  function visitTab(index: number, startUrl: string) {
    const first = latest.current[index]?.[0];
    if (first && !first.startUrl) change((all) => updatePage(all, first.id, { startUrl }));
  }

  function selectTab(index: number) {
    const path = tabs[index]?.path;
    if (!path) return;
    if (index === latestTab.current) {
      // As in other apps: back to the tab's first page, or to its top.
      if ((latest.current[index]?.length ?? 0) > 1) change((all) => popToFirstPage(all, index));
      else if (webPages.get(index)?.place().startUrl !== new URL(path, url).href) openTab(index, path);
      else webPages.get(index)?.send({ type: "scroll", y: 0 });
      return;
    }
    playHaptic("selection");
    visitTab(index, new URL(path, url).href);
    showTab(index);
    setSelectedIndex(index);
  }

  /** Loads what the user is likely to open next, one page at a time: the other tabs, then the spare. */
  function loadAhead() {
    if (!signedIn.current) return;
    const next = latest.current.findIndex(([first]) => first && !first.startUrl);
    const path = tabs[next]?.path;
    if (path) visitTab(next, new URL(path, url).href);
    else prepareSpare();
  }

  /** Only what the user is looking at decides: a page loaded earlier can still be on its way in or out. */
  function handleAppState(id: number, state: AppState) {
    if (findTabByTopPage(latest.current, id) !== latestTab.current) return;
    const { fullScreen, dark } = state;
    setSite((last) => (JSON.stringify(last) === JSON.stringify(state) ? last : state));
    change((all) => updatePage(all, id, { isFullScreen: fullScreen }));
    StatusBar.setBarStyle(dark ? "light-content" : "dark-content", true);
    if (signedIn.current === state.signedIn) return;
    signedIn.current = state.signedIn;
    if (state.signedIn) loadAhead();
    else forgetPages();
  }

  /** After signing out: only the first tab stays, on the landing page. The others load again for the next user. */
  function forgetPages() {
    setSpare(undefined);
    change((all) =>
      all.map(([first], i) => {
        if (i === 0 && first) return [first];
        return [{ ...createPage(i, tabs[i]?.title ?? ""), loads: (first?.loads ?? 0) + 1 }];
      }),
    );
    showTab(0);
    setSelectedIndex(0);
  }

  /** The spare waits on the first tab's page. A link there opens the tab, so no screen needs it. */
  function prepareSpare() {
    if (latestSpare.current) return;
    setSpare(createPage(nextId.current++, "", new URL(tabs[0].path, url).href));
  }

  // Also hidden as soon as the first page is ready or has failed.
  useEffect(() => {
    const timer = setTimeout(SplashScreen.hide, SPLASH_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  /** Coming back to the app, loads what iOS killed in the meantime. */
  const handleActive = useEffectEvent(() => {
    change((all) => all);
    // Not while the app is still starting, when the first page should load alone.
    if ([...webPages.values()].some((webPage) => webPage.isReady())) loadAhead();
  });
  useEffect(() => {
    const subscription = AppLifecycle.addEventListener("change", (state) => {
      if (state === "active") handleActive();
    });
    return () => subscription.remove();
  }, []);

  /** A broken spare isn't replaced right away, because the next one would probably break too. */
  function dropSpare(id: number) {
    if (latestSpare.current?.id !== id) return false;
    setSpare(undefined);
    return true;
  }

  function handleFail(id: number) {
    if (id === 0) SplashScreen.hide();
    if (!dropSpare(id)) change((all) => failPage(all, id, placeOf(findPage(id))));
  }

  function handleKilled(id: number) {
    if (!dropSpare(id)) change((all) => killPage(all, id, placeOf(findPage(id)), Date.now()));
  }

  const findPage = (id: number) => latest.current.flat().find((page) => page.id === id);

  /** Uses the spare if it has loaded. Otherwise a new webview is faster than waiting for it. */
  function openPage(tab: number, path: string, title: string, isSheet: boolean) {
    const spare = latestSpare.current;
    const spareWebPage = spare && webPages.get(spare.id);
    if (spare && spareWebPage?.isReady()) {
      spareWebPage.send({ type: "open", path });
      setSpare(undefined);
      change((all) =>
        // Not the spare's address, in case the page has to load again before it has opened.
        pushPage(all, tab, {
          ...createPage(spare.id, title, new URL(path, url).href),
          isCovered: true,
          isSheet,
        }),
      );
    } else {
      const page = createPage(nextId.current++, title, new URL(path, url).href);
      change((all) => pushPage(all, tab, { ...page, isSheet }));
    }
  }

  function handleMessage(id: number, message: WebToNative) {
    switch (message.type) {
      case "ready": {
        // A page that was reloaded stays covered until it is back where it was.
        const y = findPage(id)?.scrollY;
        if (y !== undefined) webPages.get(id)?.send({ type: "scroll", y });
        if (id === 0) SplashScreen.hide();
        // Later spares wait until a screen has finished sliding in.
        if (id < tabs.length) loadAhead();
        return;
      }
      case "opened":
        return change((all) => updatePage(all, id, { isCovered: false, scrollY: undefined }));
      case "prefetch": {
        const webPage = latestSpare.current && webPages.get(latestSpare.current.id);
        const { path } = message;
        const { type } = resolveRoute(config, path);
        if (webPage?.isReady() && (type === "push" || type === "sheet")) {
          webPage.send({ type: "prefetch", path });
        }
        return;
      }
      case "navigate":
        return navigate(id, message.path, message.title);
      case "back": {
        const tab = findTabByTopPage(latest.current, id);
        if (tab !== -1) goBack(tab);
        return;
      }
      case "header": {
        const { title, actions } = message;
        return change((all) => updatePage(all, id, { header: { title, actions } }));
      }
      case "haptic":
        return playHaptic(message.style);
      case "broadcast": {
        if (message.name === "app-state") {
          const state = parseAppState(message.data);
          if (state) handleAppState(id, state);
          return;
        }
        // The spare too, because it has already loaded a page. Unloaded pages load afresh later.
        for (const [otherId, webPage] of webPages) if (otherId !== id) webPage.send(message);
      }
    }
  }

  /** Also happens when Next.js fell back to loading the whole page, which never reports `opened`. */
  function handleDocument(id: number) {
    const page = findPage(id);
    if (page?.isCovered && page.scrollY === undefined) {
      change((all) => updatePage(all, id, { isCovered: false }));
    }
  }

  function navigate(fromId: number, path: string, title = "") {
    const tab = findTabByTopPage(latest.current, fromId);
    // Ignores a second tap while the first one is already opening a screen.
    if (tab === -1 || !navigation.isFocused()) return;
    const destination = resolveRoute(config, path);
    if (destination.type === "sheet") return openPage(tab, path, title, true);
    change((all) => closeSheets(all, tab));
    switch (destination.type) {
      case "push":
        return openPage(tab, path, title, false);
      case "native":
        return router.push(path as Href);
      case "tab":
        return openTab(destination.index, path);
    }
  }

  /** Switches to a tab's first page, which keeps its scroll position if it is already on `path`. */
  function openTab(index: number, path: string) {
    const target = new URL(path, url).href;
    visitTab(index, target);
    const first = webPages.get(index);
    if (first && first.place().startUrl !== target) first.send({ type: "open", path });
    // Without a webview, it loads the right address when it gets one.
    const page = findPage(index);
    if (page?.isUnloaded && page.startUrl !== target) {
      change((all) => updatePage(all, index, { startUrl: target, scrollY: undefined }));
    }
    change((all) => popToFirstPage(all, index));
    showTab(index);
    setSelectedIndex(index);
  }

  const renderWebPage = (page: Page) =>
    page.startUrl &&
    !page.isUnloaded && (
      <WebPage
        key={page.loads}
        ref={(handle) => {
          if (handle) webPages.set(page.id, handle);
          return () => {
            webPages.delete(page.id);
          };
        }}
        initialUrl={page.startUrl}
        colors={colors}
        isCovered={page.isCovered}
        onMessage={(message) => handleMessage(page.id, message)}
        onDocument={() => handleDocument(page.id)}
        onPainted={() => page.id === 0 && SplashScreen.hide()}
        onFail={() => handleFail(page.id)}
        onKilled={() => handleKilled(page.id)}
      />
    );

  function renderScreenContent(page: Page, depth: number, isTop: boolean) {
    if (page.hasFailed) {
      const retry = () => change((all) => updatePage(all, page.id, { hasFailed: false }));
      return <ErrorScreen onRetry={retry} />;
    }
    if (depth === 0) return renderWebPage(page);
    // A page that loads again below another one stays behind the tabs until it is ready, because its
    // screen is outside the window and nothing would load there.
    return (isTop || !page.isCovered) && <PortalHost name={String(page.id)} style={styles.fill} />;
  }

  const openedPages = stacks.flatMap((stack) => stack.slice(1));
  // In the order they were created, so a webview keeps its place when it becomes a screen.
  const portals = (spare ? [...openedPages, spare] : openedPages).sort((a, b) => a.id - b.id);

  const hasTabBar = site?.signedIn === true && !stacks[selectedIndex]?.at(-1)?.isFullScreen;
  const bottomInset = Math.max(insets.bottom - 10, 0);
  // Without the bar, the page still ends above the home indicator.
  const bottom = hasTabBar ? TAB_BAR_HEIGHT + bottomInset : insets.bottom;

  return (
    <PortalProvider>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.fill, { backgroundColor: colors.background }]}>
        {/* The spare loads here, behind the tabs. Outside the window it wouldn't load on iOS. Once a
            screen has a host with its ID, the live webview moves there. It already has that size. */}
        <View style={[StyleSheet.absoluteFill, { top: insets.top, bottom }]} aria-hidden>
          {portals.map((page) => (
            <Portal key={page.id} hostName={String(page.id)} style={StyleSheet.absoluteFill}>
              {renderWebPage(page)}
            </Portal>
          ))}
        </View>
        {/* All tabs stay in the window, the others invisible, so that they load and switching is instant. */}
        {tabs.map(({ path }, index) => {
          const isSelected = index === selectedIndex;
          return (
            <View
              key={path}
              style={[StyleSheet.absoluteFill, { bottom, opacity: isSelected ? 1 : 0 }]}
              pointerEvents={isSelected ? "auto" : "none"}
              accessibilityElementsHidden={!isSelected}
            >
              <ScreenStack style={styles.fill} nativeContainerStyle={{ backgroundColor: colors.background }}>
                {stacks[index]?.map((page, depth, stack) => (
                  <PageScreen
                    key={page.id}
                    page={page}
                    backgroundColor={colors.background}
                    onAction={(label) => webPages.get(page.id)?.send({ type: "action", label })}
                    onAppear={depth > 0 ? prepareSpare : undefined}
                    onClose={(count) => change((all) => closePage(all, page.id, count))}
                  >
                    <View style={[styles.fill, { paddingTop: page.isSheet ? 0 : insets.top }]}>
                      {renderScreenContent(page, depth, depth === stack.length - 1)}
                    </View>
                  </PageScreen>
                ))}
              </ScreenStack>
            </View>
          );
        })}
        {hasTabBar && (
          <TabBar tabs={tabs} selected={selectedIndex} colors={colors} bottomInset={bottomInset} onSelect={selectTab} />
        )}
      </View>
    </PortalProvider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
