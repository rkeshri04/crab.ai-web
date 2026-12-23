import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Tab } from "./config";
import type { Colors } from "./theme";

/** Without the space under it for the home indicator. */
export const TAB_BAR_HEIGHT = 52;

type Props = { tabs: Tab[]; selected: number; colors: Colors; bottomInset: number; onSelect(index: number): void };

/** A flat bar in the page's own colour. The selected tab has the filled version of its symbol. */
export function TabBar({ tabs, selected, colors, bottomInset, onSelect }: Props) {
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.bar, { height: TAB_BAR_HEIGHT + bottomInset, backgroundColor: colors.background, borderTopColor: colors.border }]}
    >
      {tabs.map(({ title, icon, path }, index) => {
        const isSelected = index === selected;
        const color = isSelected ? colors.active : colors.muted;
        return (
          <Pressable
            key={path}
            accessibilityRole="tab"
            accessibilityLabel={title}
            accessibilityState={{ selected: isSelected }}
            // On touch, not release: switching costs nothing, so there is nothing to wait for.
            onPressIn={() => onSelect(index)}
            onAccessibilityTap={() => onSelect(index)}
            style={styles.tab}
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

const styles = StyleSheet.create({
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, height: TAB_BAR_HEIGHT, alignItems: "center", justifyContent: "center", gap: 3, paddingTop: 4 },
  label: { fontSize: 10.5, fontWeight: "600", letterSpacing: 0.1 },
});
