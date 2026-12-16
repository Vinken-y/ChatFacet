import path from "node:path";
import { homedir } from "node:os";

export const agentRoot = path.join(homedir(), ".gemini", "antigravity");
export const pluginData = path.join(agentRoot, "plugin_data", "scifacet-native");
export const bridgeFile = (directory = pluginData) => path.join(directory, "bridge.json");
export const settingsFile = (directory = pluginData) => path.join(directory, "settings.json");
