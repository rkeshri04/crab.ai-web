import { liveActivity } from "@nextshell/live-activity";
import { Shell } from "@nextshell/native";
import { speech } from "@nextshell/speech";
import config from "../../shell.config";
import { TabBar } from "../tab-bar";

const PLUGINS = [speech, liveActivity];

export default function App() {
  return <Shell config={config} plugins={PLUGINS} renderTabBar={(props) => <TabBar {...props} />} />;
}
