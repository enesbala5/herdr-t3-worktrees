import { appHome, readTextFile } from "herdr";

// Each mod has its own sandbox, so Spaces and Inbox ship the same helper.
export function parseProjectIcons(text) {
  try {
    return new Map(Object.entries(JSON.parse(text) ?? {})
      .filter(([name, file]) => name && typeof file === "string" && /^[\w-]+\.(?:png|svg)$/.test(file))
      .map(([name, file]) => [name.toLowerCase(), `project-icons/${file}`]));
  } catch {
    return new Map();
  }
}

export async function loadProjectIcons() {
  return parseProjectIcons(await readTextFile(`${appHome()}/project-icons/map.json`).catch(() => null));
}

export function projectIcon(icons, folder, git) {
  if (git?.linked) return undefined;
  const basename = (folder ?? "").replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop();
  return icons.get((git?.name || basename).toLowerCase());
}

export function repoDirectory(commonDir) {
  const path = commonDir.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (path.endsWith("/.git")) return path.slice(0, -5).split("/").pop();
  return path.split("/").pop().replace(/\.git$/, "");
}
