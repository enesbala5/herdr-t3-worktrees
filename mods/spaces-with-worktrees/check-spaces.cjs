const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const helper = readFileSync(join(__dirname, "project-icons.js"), "utf8");
const code = (helper + "\n" + readFileSync(join(__dirname, "main.js"), "utf8"))
  .replace(/^import .*;$/gm, "").replace(/^export (?:default )?/gm, "");
const { parseProjectIcons, projectIcon, Spaces } = runInNewContext(
  `${code}\n({ parseProjectIcons, projectIcon, Spaces })`,
  {
    View: class {}, spaces: () => [space], panes: () => [pane], shared: () => ({}),
    div: () => element(), h_flex: () => element(), v_flex: () => element(),
    image: (path) => element(path), svg: (path) => element(path),
  },
);
const icons = parseProjectIcons('{"Coverlttr":"coverlttr-dark.png","config":"nix.png"}');
const space = { id: "home-server/s1", machine: "home-server", name: "Daily work", folder: "/srv/config", tabs: [{ id: "t1" }] };
const pane = { tab: "t1", cwd: "/srv/config/nix" };

function element(path) {
  const state = { path, children: [] };
  const el = new Proxy(state, { get: (target, key) => target[key] ?? (() => el) });
  state.child = (child) => { state.children.push(child); return el; };
  state.size = (value) => { state.pixels = value; return el; };
  state.h = (value) => { state.height = value; return el; };
  state.when = (condition, render) => condition ? render(el) : el;
  return el;
}

function artwork(el) {
  if (typeof el === "string") return [];
  const here = typeof el.path === "string" ? [{ path: el.path, size: el.pixels }] : [];
  return here.concat(el.children.flatMap(artwork));
}

test("matches directory basenames across hosts and path styles", () => {
  assert.equal(projectIcon(icons, "/srv/git/coverlttr"), "project-icons/coverlttr-dark.png");
  assert.equal(projectIcon(icons, "/home/dev/config/"), "project-icons/nix.png");
  assert.equal(projectIcon(icons, "C:\\Users\\dev\\Coverlttr\\"), "project-icons/coverlttr-dark.png");
  assert.equal(projectIcon(icons, "/srv/my-config"), undefined);
});

test("uses repo metadata for a renamed remote space in a nested cwd", () => {
  const view = new Spaces();
  view.projectIcons = icons;
  view.shown = new Set([space.id]);
  view.wts = {};
  view.git = { [JSON.stringify([space.machine, pane.cwd])]: { name: "config", repo: "/srv/config/.git" } };
  assert.equal(view.ordered()[0].avatar, "project-icons/nix.png");
  view.git[JSON.stringify([space.machine, pane.cwd])].name = "other-repo";
  assert.equal(view.ordered()[0].avatar, undefined);
});

test("renders a full-color icon only on the matching primary row", () => {
  const view = new Spaces();
  view.pressed = null;
  view.projectIcons = icons;
  const row = { w: space, i: 0, avatar: projectIcon(icons, space.folder) };
  const primary = view.row(row, {});
  assert.equal(primary.height, 30);
  assert.deepEqual(artwork(primary), [{ path: "project-icons/nix.png", size: 22 }]);
  assert.deepEqual(artwork(view.row({ ...row, tree: "└─" }, {})), [{ path: "mods/workspace-chrome/branch.svg", size: 13 }]);
  assert.deepEqual(artwork(view.row({ ...row, avatar: undefined }, {})), []);
});

test("ships an identical helper in the separately sandboxed Inbox mod", () => {
  assert.equal(readFileSync(join(__dirname, "../t3-inbox/project-icons.js"), "utf8"), helper);
});

test("keeps worktree indicators and ignores missing or invalid maps", () => {
  assert.equal(projectIcon(icons, "/worktrees/config/patch", { name: "config", linked: true }), undefined);
  assert.equal(parseProjectIcons(null).size, 0);
  assert.equal(parseProjectIcons("broken").size, 0);
  assert.equal(parseProjectIcons('{"config":"../nix.svg","coverlttr":42}').size, 0);
});
