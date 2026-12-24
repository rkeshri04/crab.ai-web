import { liveActivity } from "@nextshell/live-activity";
import { Shell } from "@nextshell/native";
import { speech } from "@nextshell/speech";
import shell from "../../shell.config";
import { siteUrl } from "../site";
import { TabBar } from "../tab-bar";

const config = { ...shell, url: siteUrl };
const PLUGINS = [speech, liveActivity];

export default function App() {
  return <Shell config={config} plugins={PLUGINS} renderTabBar={(props) => <TabBar {...props} />} />;
}
