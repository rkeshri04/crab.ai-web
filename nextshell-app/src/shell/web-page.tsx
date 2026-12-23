import {
  type NativeToWeb,
  PROTOCOL_VERSION,
  parseWebToNative,
  toInjectedScript,
  USER_AGENT_TOKEN,
  type WebToNative,
} from "./protocol";
import { type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";
import { isSameSite } from "./config";
import { Skeleton } from "./skeleton";
import type { Colors } from "./theme";
import type { Place } from "./stacks";

/**
 * Turns off zooming through the viewport tag, which WebKit enforces itself. CSS `touch-action` let
 * some pinches through. Next.js can replace the tag, so this watches for changes. Set here, so the
 * site stays zoomable in a normal browser.
 */
const DISABLE_ZOOM = `(() => {
  const limits = ", maximum-scale=1, user-scalable=no";
  const apply = () => {
    for (const tag of document.querySelectorAll('meta[name="viewport"]')) {
      if (!tag.content.endsWith(limits)) tag.content += limits;
    }
  };
  new MutationObserver(apply).observe(document, {
    childList: true,
    subtree: true,
    attributeFilter: ["content"],
  });
  apply();
})();true;`;

/**
 * Native apps don't let you select their text, except where you type. `:where` keeps these rules weak,
 * so a site can allow it again with its own `user-select: text`. An adopted style sheet leaves the
 * page's HTML alone, which React checks while hydrating.
 */
const DISABLE_TEXT_SELECTION = `(() => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(\`
    :where(html) { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    :where(input, textarea, [contenteditable]:not([contenteditable="false"])) {
      -webkit-user-select: text; user-select: text; -webkit-touch-callout: default;
    }
  \`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
})();true;`;

/** Sent by the script below as soon as a new document starts, before any of it shows. */
const DOCUMENT_STARTED = "nextshell:document-started";
const REPORT_DOCUMENT = `window.ReactNativeWebView.postMessage("${DOCUMENT_STARTED}");true;`;

/** Sent once the page has drawn something. Until then the webview is an empty box. */
const PAINTED = "nextshell:painted";
const REPORT_PAINT = `(() => {
  new PerformanceObserver((list, observer) => {
    if (!list.getEntriesByName("first-contentful-paint").length) return;
    observer.disconnect();
    window.ReactNativeWebView.postMessage("${PAINTED}");
  }).observe({ type: "paint", buffered: true });
})();true;`;

const TIMEOUT_MS = 30_000;
/** How long a server error gets to show the site's own error page, which has to hydrate first. */
const ERROR_PAGE_MS = 1000;

export type WebPageHandle = {
  /** Messages sent before the page has hydrated are queued. */
  send(message: NativeToWeb): void;
  isReady(): boolean;
  /** Goes back within the page, such as after a query change. Returns false if it can't. */
  goBack(): boolean;
  /** The address the page is on now, and how far it is scrolled. */
  place(): Required<Place>;
};

type Props = {
  ref?: Ref<WebPageHandle>;
  /** Only the first value is used. Later navigation goes through `send`. */
  initialUrl: string;
  colors: Colors;
  /** Hides the page behind a plain background. */
  isCovered?: boolean;
  onMessage(message: WebToNative): void;
  /** A new document replaced the last one, so whatever covered it is out of date. */
  onDocument(): void;
  /** The page has drawn something. */
  onPainted(): void;
  /** The page couldn't load, or took too long. */
  onFail(): void;
  /** The system ended the webview's process, usually to free memory. */
  onKilled(): void;
};

export function WebPage({
  ref,
  initialUrl,
  colors,
  isCovered = false,
  onMessage,
  onDocument,
  onPainted,
  onFail,
  onKilled,
}: Props) {
  const webView = useRef<WebView<object>>(null);
  const source = useRef({ uri: initialUrl }).current;
  const ready = useRef(false);
  const queue = useRef<NativeToWeb[]>([]);
  const location = useRef({ url: initialUrl, canGoBack: false });
  const scrollY = useRef(0);
  const errorPageTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Outside the window a webview waits before it starts to load, and that shouldn't count.
  const [firstLoad, setFirstLoad] = useState<"waiting" | "loading" | "done">("waiting");
  const [hasServerError, setHasServerError] = useState(false);
  const isBlank = isCovered || firstLoad === "loading" || hasServerError;

  const isOwnSite = (url: string) => isSameSite(source.uri, url);

  const inject = (message: NativeToWeb) =>
    webView.current?.injectJavaScript(toInjectedScript(message));

  useImperativeHandle(ref, () => ({
    send(message) {
      if (ready.current) inject(message);
      else queue.current.push(message);
    },
    isReady: () => ready.current,
    goBack() {
      const { canGoBack } = location.current;
      if (canGoBack) webView.current?.goBack();
      return canGoBack;
    },
    place: () => ({ startUrl: location.current.url, scrollY: scrollY.current }),
  }));

  const handleTimeout = useEffectEvent(onFail);
  useEffect(() => {
    if (!isBlank) return;
    const timeout = setTimeout(handleTimeout, TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [isBlank]);

  useEffect(() => () => clearTimeout(errorPageTimer.current), []);

  function handleMessage({ nativeEvent }: WebViewMessageEvent) {
    if (!isOwnSite(nativeEvent.url)) return;
    if (nativeEvent.data === DOCUMENT_STARTED) {
      ready.current = false;
      scrollY.current = 0;
      onDocument();
      return;
    }
    if (nativeEvent.data === PAINTED) {
      setFirstLoad("done");
      onPainted();
      return;
    }
    const message = parseWebToNative(nativeEvent.data);
    if (message?.type === "scroll") scrollY.current = message.y;
    if (message?.type === "ready") {
      setFirstLoad("done");
      clearTimeout(errorPageTimer.current);
      setHasServerError(false);
      ready.current = true;
      for (const queued of queue.current.splice(0)) inject(queued);
    }
    if (message) onMessage(message);
  }

  function handleNavigation({ url, canGoBack }: WebViewNavigation) {
    if (isOwnSite(url)) location.current = { url, canGoBack };
  }

  /** Below 500, such as for a missing page, the site's answer is worth showing. */
  function handleHttpError(statusCode: number) {
    if (statusCode < 500) return;
    setHasServerError(true);
    clearTimeout(errorPageTimer.current);
    errorPageTimer.current = setTimeout(onFail, ERROR_PAGE_MS);
  }

  /** Other sites open in the system browser, unless they are embedded in the page. */
  function shouldLoad({ url, isTopFrame }: { url: string; isTopFrame: boolean }) {
    if (!isTopFrame || isOwnSite(url) || url === "about:blank") return true;
    Linking.openURL(url).catch(() => console.warn(`No app can open ${url}`));
    return false;
  }

  return (
    <View style={styles.fill}>
      <WebView<object>
        ref={webView}
        source={source}
        // `shouldLoad` decides. The whitelist only compares prefixes, so it would let
        // https://shop.example.evil.example through.
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={shouldLoad}
        onNavigationStateChange={handleNavigation}
        onMessage={handleMessage}
        onLoadStart={() => setFirstLoad((state) => (state === "waiting" ? "loading" : state))}
        onError={onFail}
        onHttpError={({ nativeEvent }) => handleHttpError(nativeEvent.statusCode)}
        renderError={() => <View />}
        onContentProcessDidTerminate={onKilled}
        onRenderProcessGone={onKilled} // Android
        applicationNameForUserAgent={`${USER_AGENT_TOKEN}/${PROTOCOL_VERSION}`}
        injectedJavaScriptBeforeContentLoaded={
          REPORT_DOCUMENT + REPORT_PAINT + DISABLE_ZOOM + DISABLE_TEXT_SELECTION
        }
        setBuiltInZoomControls={false} // Android
        // The shell already keeps the page clear of the status bar and the tab bar.
        contentInsetAdjustmentBehavior="never"
        // Native apps have no bar with arrows and a ✓ above the keyboard. `NativeProvider` closes the
        // keyboard instead, on a tap outside the field or a drag down.
        hideKeyboardAccessoryView
        // Left unset, react-native-webview passes 0 to iOS and scrolling loses its momentum.
        decelerationRate="normal"
        style={[styles.fill, { backgroundColor: colors.background }]}
      />
      {(isBlank || firstLoad === "waiting") && <Skeleton colors={colors} />}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
