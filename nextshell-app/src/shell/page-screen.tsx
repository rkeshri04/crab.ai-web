import type { HeaderAction } from "./protocol";
import { useTheme } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text } from "react-native";
import { ScreenStackHeaderRightView, ScreenStackItem } from "react-native-screens";
import type { Page } from "./stacks";

type ScreenProps = ComponentProps<typeof ScreenStackItem>;
type HeaderConfig = NonNullable<ScreenProps["headerConfig"]>;
type HeaderButton = NonNullable<HeaderConfig["headerRightBarButtonItems"]>[number];
type SymbolIcon = Extract<Extract<HeaderButton, { type: "button" }>["icon"], { type: "sfSymbol" }>;

type Props = {
  page: Page;
  backgroundColor: string;
  onAction(label: string): void;
  /** The screen has finished sliding in, or is showing again. */
  onAppear?(): void;
  /** The user went back, by `count` screens. */
  onClose(count: number): void;
  children: ReactNode;
};

/** One web page as a native screen, with its own header. Must be a child of `ScreenStack`. */
export function PageScreen({
  page,
  backgroundColor,
  onAction,
  onAppear,
  onClose,
  children,
}: Props) {
  const { colors, dark } = useTheme();
  const { title = page.title, actions } = page.header;

  const headerConfig: HeaderConfig = {
    // Only a sheet has a header, to close it. The site's pages have their own titles and back buttons.
    hidden: !page.isSheet,
    title,
    titleColor: colors.text,
    color: Platform.OS === "ios" ? colors.primary : colors.text,
    // An opaque header, so the page starts below it and not underneath.
    backgroundColor: colors.card,
    translucent: false,
    // Without the previous page's name, which iOS squeezes while the screen slides in.
    backButtonDisplayMode: "minimal",
    experimental_userInterfaceStyle: dark ? "dark" : "light",
    // Swiping down closes a sheet too, but not everyone finds that.
    headerLeftBarButtonItems: page.isSheet ? [closeButton(() => onClose(1))] : undefined,
    // iOS lays these out from the right edge.
    headerRightBarButtonItems: actions.map((action) => iosButton(action, onAction)).reverse(),
    children: Platform.OS === "android" && actions.length > 0 && (
      <ScreenStackHeaderRightView>
        {actions.map(({ label }) => (
          <Pressable key={label} accessibilityRole="button" onPress={() => onAction(label)}>
            <Text style={[styles.androidButton, { color: colors.text }]}>{label}</Text>
          </Pressable>
        ))}
      </ScreenStackHeaderRightView>
    ),
  };

  return (
    <ScreenStackItem
      screenId={String(page.id)}
      activityState={2}
      stackPresentation={page.isSheet ? "pageSheet" : "push"}
      style={StyleSheet.absoluteFill}
      contentStyle={{ backgroundColor }}
      headerConfig={headerConfig}
      onAppear={onAppear}
      onDismissed={({ nativeEvent }) => onClose(nativeEvent.dismissCount)}
      onHeaderBackButtonClicked={() => onClose(1)} // Android
    >
      {children}
    </ScreenStackItem>
  );
}

const closeButton = (onPress: () => void): HeaderButton => ({
  type: "button",
  icon: { type: "sfSymbol", name: "xmark" },
  accessibilityLabel: "Close",
  onPress,
});

const iosButton = ({ label, icon }: HeaderAction, onAction: Props["onAction"]): HeaderButton => ({
  type: "button",
  title: icon ? undefined : label,
  icon: icon ? { type: "sfSymbol", name: icon as SymbolIcon["name"] } : undefined,
  accessibilityLabel: label,
  onPress: () => onAction(label),
});

const styles = StyleSheet.create({ androidButton: { padding: 12, fontSize: 16 } });
