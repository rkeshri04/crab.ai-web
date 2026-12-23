import { getBackground } from "@nextshell/native/config";
import type { ExpoConfig } from "expo/config";
import shell from "./shell.config.ts";

// Plain HTTP is only allowed when the app is built against a local http:// address.
const isLocalHttp = shell.url.startsWith("http://");
const background = getBackground(shell);
const id = "com.rishabhkeshri.crabai.nextshell";

export default {
  name: shell.name,
  slug: "crabai-nextshell",
  scheme: "crabai-nextshell",
  version: "1.0.0",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: id,
    infoPlist: {
      // The status bar follows the site's theme, which the user can set apart from the phone's.
      UIViewControllerBasedStatusBarAppearance: false,
      // iOS ends an app that asks for either without a reason.
      NSMicrophoneUsageDescription: "Records your lectures.",
      NSSpeechRecognitionUsageDescription: "Turns your lectures into text.",
      ...(isLocalHttp && {
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
        NSLocalNetworkUsageDescription: "Loads the site from your computer.",
      }),
    },
  },
  android: { package: id },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        image: "./assets/splash-icon.png",
        imageWidth: 120,
        backgroundColor: background.light,
        dark: { image: "./assets/splash-icon.png", backgroundColor: background.dark },
      },
    ],
    ["expo-build-properties", { android: { usesCleartextTraffic: isLocalHttp } }],
  ],
} satisfies ExpoConfig;
