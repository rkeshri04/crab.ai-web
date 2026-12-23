import { Shell } from "../shell/shell";
import config from "../../shell.config";

export default function App() {
  return <Shell config={config} />;
}
