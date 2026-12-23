import { Shell } from "@nextshell/native";
import config from "../../shell.config";
import { TabBar } from "../tab-bar";

export default function App() {
  return <Shell config={config} renderTabBar={(props) => <TabBar {...props} />} />;
}
