import { useTheme } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

/** Shown in place of a page that couldn't load. */
export function ErrorScreen({ onRetry }: { onRetry(): void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.screen}>
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        Can’t Open This Page
      </Text>
      <Text style={styles.message}>Check your internet connection and try again.</Text>
      <Pressable accessibilityRole="button" hitSlop={12} onPress={onRetry}>
        {({ pressed }) => (
          <Text style={[styles.retry, { color: colors.primary, opacity: pressed ? 0.4 : 1 }]}>
            Retry
          </Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 8 },
  title: { fontSize: 22, fontWeight: "700", textAlign: "center" },
  message: { fontSize: 17, lineHeight: 22, textAlign: "center", color: "#8e8e93" },
  retry: { fontSize: 17, marginTop: 8 },
});
