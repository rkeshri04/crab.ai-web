import { getBackground } from "@nextshell/native/config";
import type { ExpoConfig } from "expo/config";
import shell, { devUrl } from "./shell.config.ts";

// Plain HTTP is only allowed when the app is built with a local http:// address to switch to.
const isLocalHttp = devUrl !== undefined && devUrl.startsWith("http://");
const background = getBackground(shell);
const id = "com.rishabhkeshri.crabai";

export default {
  name: shell.name,
  slug: "crabai",
  scheme: "crabai",
  version: "1.0.0",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: id,
    infoPlist: {
      // The status bar follows the site's theme, which the user can set apart from the phone's.
      UIViewControllerBasedStatusBarAppearance: true,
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
    [
      "@nextshell/speech",
      {
        microphonePermission: "Records your lectures.",
        speechRecognitionPermission: "Turns your lectures into text.",
      },
    ],
    // Draws the Lock Screen and the Dynamic Island. It shares files with the app through the group.
    ["expo-widgets", { bundleIdentifier: `${id}.widgets`, groupIdentifier: `group.${id}` }],
    ["expo-build-properties", { android: { usesCleartextTraffic: isLocalHttp } }],
  ],
} satisfies ExpoConfig;
