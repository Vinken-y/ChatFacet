import fs from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createSettingsStore, defaults, isPreference } from "../lib/settings.mjs";
import { bridgeFile, settingsFile } from "../lib/runtime-paths.mjs";

const source = fileURLToPath(new URL("../", import.meta.url));
const name = "scifacet-native";
const sidecar = name + "/native";
const cli = process.argv.slice(2);
const homeOption = cli.indexOf("--home");
const legacyOption = cli.indexOf("--legacy-settings");
const home = homeOption === -1 ? homedir() : path.resolve(cli[homeOption + 1]);
const configDir = path.join(home, ".gemini", "config");
const pluginDir = path.join(configDir, "plugins");
const packageDir = path.join(pluginDir, name);
const configFile = path.join(configDir, "config.json");
const settingsDir = path.join(home, ".gemini", "antigravity", "plugin_data", name);
const receipt = ".scifacet-install.json";

function readJson(file, fallback) {
  let contents;
  try { contents = fs.readFileSync(file, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return fallback; throw error; }
  const value = JSON.parse(contents.replace(/^\uFEFF/, ""));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("无效配置文件 " + path.basename(file));
  return value;
}

function atomicJson(file, content) {
  const stage = file + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(stage, JSON.stringify(content, null, 2) + "\n", { flag: "wx" });
    fs.renameSync(stage, file);
  } finally { fs.rmSync(stage, { force: true }); }
}

function checkOwned() {
  if (!fs.existsSync(packageDir)) return false;
  if (fs.lstatSync(packageDir).isSymbolicLink() ||
      readJson(path.join(packageDir, receipt), {})?.name !== name) {
    throw new Error("安装位置包含其他文件，未移动该目录");
  }
  return true;
}

function importPreferences() {
  const target = settingsFile(settingsDir);
  if (legacyOption === -1 || fs.existsSync(target)) return;
  const old = readJson(path.resolve(cli[legacyOption + 1]), {});
  const allowed = Object.entries(old).filter(([key, value]) => isPreference(key, value) && key !== "wordCopyEnabled" && key !== "translateEnabled");
  createSettingsStore(target).save({ ...defaults, ...Object.fromEntries(allowed) });
}

function updateConfig(enable) {
  const config = readJson(configFile, {});
  for (const key of ["plugins", "sidecars"]) {
    if (config[key] == null) config[key] = {};
    if (typeof config[key] !== "object" || Array.isArray(config[key])) throw new Error("AGY 配置中的 " + key + " 不是对象");
  }
  if (enable) {
    config.plugins[name] = { ...config.plugins[name], enabled: true };
    config.sidecars[sidecar] = { ...config.sidecars[sidecar], enabled: true };
  } else {
    delete config.plugins[name];
    delete config.sidecars[sidecar];
  }
  atomicJson(configFile, config);
}

function archiveLocation() {
  const folder = path.join(settingsDir, "backups");
  fs.mkdirSync(folder, { recursive: true });
  return path.join(folder, "installation-" + randomUUID());
}

function pauseRuntime() {
  if (!fs.existsSync(bridgeFile(settingsDir))) return undefined;
  const config = readJson(configFile, {});
  if (!config.sidecars || typeof config.sidecars !== "object" || Array.isArray(config.sidecars)) return undefined;
  const original = config.sidecars[sidecar];
  if (!original || original.enabled === false) return undefined;
  config.sidecars[sidecar] = { ...original, enabled: false };
  atomicJson(configFile, config);
  return original;
}

function restoreRuntime(original) {
  if (!original) return;
  const config = readJson(configFile, {});
  config.sidecars[sidecar] = { ...config.sidecars[sidecar], enabled: original.enabled ?? true };
  atomicJson(configFile, config);
}

async function moveAfterRelease(from, to) {
  const deadline = Date.now() + 12_000;
  for (;;) {
    try { fs.renameSync(from, to); return; }
    catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(error.code) || Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

function overlayFiles(sourceDir, destinationDir) {
  fs.mkdirSync(destinationDir, { recursive: true });
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(sourceDir, entry.name);
    const to = path.join(destinationDir, entry.name);
    if (entry.isDirectory()) {
      overlayFiles(from, to);
      continue;
    }
    if (!entry.isFile()) continue;
    if (fs.existsSync(to) && fs.readFileSync(from).equals(fs.readFileSync(to))) continue;
    const temporary = to + "." + randomUUID() + ".tmp";
    try {
      fs.copyFileSync(from, temporary, fs.constants.COPYFILE_EXCL);
      fs.renameSync(temporary, to);
    } finally { fs.rmSync(temporary, { force: true }); }
  }
}

async function install() {
  const hasPrevious = checkOwned();
  const manifest = readJson(path.join(source, "plugin.json"));
  if (!fs.existsSync(path.join(source, "node_modules", "jsdom", "package.json"))) {
    throw new Error("请先运行 npm ci");
  }
  fs.mkdirSync(settingsDir, { recursive: true });
  const stagingRoot = fs.realpathSync(settingsDir);
  const stage = fs.mkdtempSync(path.join(stagingRoot, ".scifacet-native-stage-"));
  let archived;
  let activated = false;
  let inPlace = false;
  try {
    for (const file of ["plugin.json", "package.json", "package-lock.json", "README.md", "THIRD-PARTY-POWERTOOLS-LICENSE.txt", "assets", "core", "lib", "sidecars", "ui", "node_modules"]) {
      fs.cpSync(path.join(source, file), path.join(stage, file), { recursive: true });
    }
    const mcp = { mcpServers: { [name]: { command: process.execPath, args: [path.join(packageDir, "lib", "mcp.mjs")] } } };
    atomicJson(path.join(stage, "mcp_config.json"), mcp);
    const sidecarConfigFile = path.join(stage, "sidecars", "native", "sidecar.json");
    const sidecarConfig = readJson(sidecarConfigFile);
    atomicJson(sidecarConfigFile, { ...sidecarConfig, command: process.execPath });
    atomicJson(path.join(stage, receipt), { name, version: manifest.version });
    importPreferences();
    if (hasPrevious) {
      archived = archiveLocation();
      try { fs.renameSync(packageDir, archived); }
      catch (error) {
        if (!["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
        fs.cpSync(packageDir, archived, { recursive: true, errorOnExist: true });
        inPlace = true;
        overlayFiles(stage, packageDir);
      }
    }
    if (!inPlace) {
      fs.renameSync(stage, packageDir);
      activated = true;
    }
    updateConfig(true);
    return { installed: packageDir, version: manifest.version, previousInstallation: archived, inPlace };
  } catch (error) {
    if (activated) fs.renameSync(packageDir, stage);
    if (archived && fs.existsSync(archived)) {
      if (inPlace) overlayFiles(archived, packageDir);
      else fs.renameSync(archived, packageDir);
    }
    throw error;
  } finally {
    const stageRelative = path.relative(stagingRoot, stage);
    if (/^\.scifacet-native-stage-[\w-]+$/.test(stageRelative) && fs.existsSync(stage) && !fs.lstatSync(stage).isSymbolicLink()) {
      fs.rmSync(stage, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
    }
  }
}

async function uninstall() {
  if (!checkOwned()) return { uninstalled: false };
  const archive = archiveLocation();
  const paused = pauseRuntime();
  try {
    await moveAfterRelease(packageDir, archive);
    updateConfig(false);
  } catch (error) {
    if (fs.existsSync(archive)) fs.renameSync(archive, packageDir);
    restoreRuntime(paused);
    throw error;
  }
  return { uninstalled: true, archive, settingsPreserved: settingsDir };
}

fs.mkdirSync(pluginDir, { recursive: true });
const lockPath = path.join(pluginDir, ".scifacet-native-install.lock");
const lock = fs.openSync(lockPath, "wx");
try {
  const result = await (cli.includes("--uninstall") ? uninstall() : install());
  console.log(JSON.stringify(result, null, 2));
} finally {
  fs.closeSync(lock);
  fs.rmSync(lockPath, { force: true });
}
