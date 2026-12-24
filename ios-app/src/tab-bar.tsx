import type { TabBarProps } from "@nextshell/native";
import { selectionAsync } from "expo-haptics";
import { useTheme } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chooseSite } from "./site";

/** Without the space under it for the home indicator. */
const HEIGHT = 52;

/** A flat bar in the page's own colour. The selected tab has the filled version of its symbol. */
export function TabBar({ tabs, selectedIndex, onSelect }: TabBarProps) {
  const { colors } = useTheme();
  const bottomInset = Math.max(useSafeAreaInsets().bottom - 10, 0);

  const select = (index: number) => {
    if (index !== selectedIndex) void selectionAsync();
    onSelect(index);
  };

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.bar, { height: HEIGHT + bottomInset, backgroundColor: colors.background }]}
    >
      <View style={[styles.line, { backgroundColor: colors.text }]} />
      {tabs.map(({ title, icon, path }, index) => {
        const isSelected = index === selectedIndex;
        const color = isSelected ? colors.primary : colors.text;
        return (
          <Pressable
            key={path}
            accessibilityRole="tab"
            accessibilityLabel={title}
            accessibilityState={{ selected: isSelected }}
            // On touch, not release: switching costs nothing, so there is nothing to wait for.
            onPressIn={() => select(index)}
            onAccessibilityTap={() => select(index)}
            onLongPress={path === "/settings" ? chooseSite : undefined}
            style={[styles.tab, !isSelected && styles.muted]}
          >
            <SymbolView
              name={(isSelected ? `${icon}.fill` : icon) as SymbolViewProps["name"]}
              tintColor={color}
              size={23}
              weight="medium"
              resizeMode="scaleAspectFit"
            />
            <Text allowFontScaling={false} style={[styles.label, { color }]}>
              {title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// The site reports no colours for a border or for muted text, so both are its text colour, fainter.
const styles = StyleSheet.create({
  bar: { flexDirection: "row" },
  line: { position: "absolute", top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, opacity: 0.15 },
  tab: { flex: 1, height: HEIGHT, alignItems: "center", justifyContent: "center", gap: 3, paddingTop: 4 },
  muted: { opacity: 0.7 },
  label: { fontSize: 10.5, fontWeight: "600", letterSpacing: 0.1 },
});
