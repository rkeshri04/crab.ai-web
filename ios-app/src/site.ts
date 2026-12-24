import { callPlugin } from "@nextshell/native";
import { speech } from "@nextshell/speech";
import { reloadAppAsync } from "expo";
import { Alert, Settings } from "react-native";
import config, { devUrl } from "../shell.config";

/** In the app's own settings on the phone, so the choice survives closing it. */
const KEY = "usesDevSite";

const usesDevSite = devUrl !== undefined && Settings.get(KEY) === 1;

/** The site this start of the app shows. */
export const siteUrl = usesDevSite ? devUrl : config.url;

async function open(isDev: boolean) {
  // A site where nobody is signed in makes the app drop text that isn't saved yet.
  const isRecording = (await callPlugin("speech", "getSession")) !== null;
  if (isRecording || speech.kept("text").length > 0) {
    Alert.alert("Save your recording first", "Switching sites could lose it.");
    return;
  }
  Settings.set({ [KEY]: isDev ? 1 : 0 });
  // From scratch, so nothing of the other site stays in memory.
  await reloadAppAsync("Switching sites");
}

/** Asks which site to show. Undefined in an app built without a development site. */
export const chooseSite =
  devUrl === undefined
    ? undefined
    : () =>
        Alert.alert("Which site?", `Showing ${siteUrl}`, [
          { text: "Live site", onPress: () => void open(false) },
          { text: "My Mac", onPress: () => void open(true) },
          { text: "Cancel", style: "cancel" },
        ]);
