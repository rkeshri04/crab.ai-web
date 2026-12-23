import type { HapticStyle } from "./protocol";
import {
  ImpactFeedbackStyle,
  impactAsync,
  NotificationFeedbackType,
  notificationAsync,
  selectionAsync,
} from "expo-haptics";

const play: Record<HapticStyle, () => Promise<void>> = {
  selection: selectionAsync,
  light: () => impactAsync(ImpactFeedbackStyle.Light),
  medium: () => impactAsync(ImpactFeedbackStyle.Medium),
  heavy: () => impactAsync(ImpactFeedbackStyle.Heavy),
  success: () => notificationAsync(NotificationFeedbackType.Success),
  warning: () => notificationAsync(NotificationFeedbackType.Warning),
  error: () => notificationAsync(NotificationFeedbackType.Error),
};

/** Does nothing on a device that can't vibrate. */
export const playHaptic = (style: HapticStyle) => play[style]().catch(() => {});
