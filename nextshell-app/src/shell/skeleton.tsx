import { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import type { Colors } from "./theme";

/** The outline of a page, shown until the page itself has drawn something. */
export function Skeleton({ colors }: { colors: Colors }) {
  const opacity = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const step = (toValue: number) => Animated.timing(opacity, { toValue, duration: 700, useNativeDriver: true });
    const pulse = Animated.loop(Animated.sequence([step(0.7), step(0.35)]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);

  const block = { backgroundColor: colors.border, borderRadius: 10 };
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} accessibilityLabel="Loading">
      <Animated.View style={[styles.page, { opacity }]}>
        <View style={[block, { width: "62%", height: 32 }]} />
        <View style={[block, { width: "80%", height: 16 }]} />
        <View style={styles.space} />
        {[0, 1, 2, 3].map((row) => (
          <View key={row} style={[block, styles.row]} />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  space: { height: 12 },
  row: { height: 104, borderRadius: 12 },
});
