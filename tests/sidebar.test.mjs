import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const find = (node, id) => node.id === id ? node : node.children?.map(c => find(c, id)).find(Boolean);

function ui(asset) {
  const data = { key: null, items: [], handlers: {}, asset };
  const el = new Proxy(data, { get(target, key) {
    if (key in target) return target[key];
    return (...args) => {
      if (key === 'when') {
        if (!args[0]) return el;
        const result = args[1](el);
        assert.ok(result != null, 'when(...) must return the element');
        return result;
      }
      if (key === 'child') data.items.push(args[0]);
      if (key === 'children') data.items.push(...args[0]);
      if (key === 'id') data.key = args[0];
      if (key === 'on_click') data.handlers.click = args[0];
      if (key === 'border_t' || key === 'tooltip' || key === 'accessibility_label') data[key] = args[0];
      return el;
    };
  } });
  return el;
}

const flatten = node => [node, ...(node?.items ?? []).flatMap(flatten)];
const findUi = (node, id) => flatten(node).find(n => n?.key === id);
const agentRows = root => flatten(findUi(root, 'ag-list')).slice(1)
  .flatMap(n => n?.key?.startsWith('ag-') ? [n.key.slice(3)] : []);

function fixture() {
  const layout = JSON.parse(read('layouts/herdr-t3-worktrees.json'));
  const stack = find(layout, 'sidebar-lists');
  const rows = [
    ['worktree', 'working', 'branch'], ['idle', 'idle', 'project'],
    ['done', 'done', 'other'], ['busy', 'working', 'project'], ['blocked', 'blocked', 'other'],
  ].map(([address, status, space], seq) => ({ address, status, space, space_name: space, seq, pane: `pane-${address}` }));
  const spaces = ['project', 'branch', 'other', 'third'].map(id => ({ id, name: id, folder: `/${id}`, tabs: [] }));
  const shared = new Map(), calls = [], orders = [], overlays = [];
  const cx = { timer: { every() {} }, notify() {} };
  const repoFor = folder => folder === '/branch' ? '/project/.git' : `${folder}/.git`;
  function mount(name, commands = [], viewProps = {}) {
    const sandbox = {
      View: class {}, div: ui, h_flex: ui, v_flex: ui, image: ui, svg: ui,
      layout: () => layout, theme: () => ({}), props: () => viewProps, panes: () => [], focused: () => ({}),
      window: () => ({ active: true }), machines: () => [], projectIcon: () => undefined,
      exec: async (_program, _args, { cwd }) => ({ code: 0, stdout: `${cwd}\n${repoFor(cwd)}\n` }),
      openOverlay: opts => overlays.push(opts), closeOverlay: () => {},
      agents: () => rows, terminals: () => rows.map(a => ({ address: a.address, state: 'live' })), spaces: () => spaces,
      shared: key => shared.get(key), setShared: (key, value) => shared.set(key, value),
      setAgentOrder: order => orders.push(Array.from(order)),
      localStorage: { getItem: () => null }, run: (...args) => calls.push(args),
      nextCommand: () => commands.length ? Promise.resolve(commands.shift()) : new Promise(() => {}),
    };
    const source = read(`mods/${name}/main.js`).replace(/^import .*;\n/gm, '')
      .replace(/^export default class/m, 'globalThis.Mod = class')
      .replace(/^export function/gm, 'function');
    vm.runInNewContext(source, sandbox);
    const mod = new sandbox.Mod();
    const tasks = [];
    mod.init?.({}, { ...cx, spawn: task => tasks.push(task) });
    if (name === 'agents-list') {
      const repo = '/project/.git';
      mod.git = Object.fromEntries(spaces.map(s => [JSON.stringify([null, s.folder]),
        { repo: s.id === 'other' ? '/other/.git' : repo, linked: s.id === 'branch', name: s.name }]));
    }
    return { mod, tasks, render: () => mod.render(cx) };
  }
  return { stack, mount, shared, calls, orders, overlays };
}

test('Spaces and agents-only use the same view; Inbox remains separately accessible', () => {
  const { stack, mount, calls } = fixture();
  const normal = find(stack, 'agents');
  assert.deepEqual(normal.content, find(find(stack, 'agents-only'), 'agents-full').content);
  assert.equal(find(stack, 'attention-inbox').content.mod, 't3-inbox');
  const header = mount('layout-controls');
  for (const [from, button, to] of [
    ['lists', 'sidebar-mode', 'agents-only'], ['agents-only', 'sidebar-mode', 'lists'],
    ['agents-only', 'attention-inbox-toggle', 'attention-inbox'], ['attention-inbox', 'attention-inbox-toggle', 'agents-only'],
  ]) {
    stack.active = from;
    findUi(header.render(), button).handlers.click();
    assert.equal(calls.at(-1)[0], 'layout.select');
    assert.equal(calls.at(-1)[1].child, to);
  }
});

test('both modes show and select agents in the same priority or grouped order', async () => {
  const { stack, mount, shared, orders, calls } = fixture();
  const states = [
    ['priority', ['blocked', 'done', 'busy', 'worktree', 'idle'], ['Needs you', 'Done', 'Working', 'Idle']],
    ['grouped', ['idle', 'busy', 'worktree', 'done', 'blocked'], ['project', 'other']],
  ];
  for (const [sort, expected, groups] of states) {
    shared.set('agents.sort', sort);
    for (const mode of ['lists', 'agents-only']) {
      stack.active = mode;
      const slot = find(stack, mode === 'lists' ? 'agents' : 'agents-full');
      const view = mount(slot.content.mod, ['select:1', 'select:3', 'select:9']);
      const root = view.render();
      const headers = flatten(root).filter(n => /^(sec|sp)-/.test(n?.key)).map(n => n.items[1].items[0]);
      assert.deepEqual(headers, groups);
      assert.deepEqual(agentRows(root), expected);
      assert.deepEqual(orders.at(-1), expected);
      void view.tasks[0]();
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(calls.splice(0).map(([command, args]) => [command, args.pane]), [
        ['pane.focus', `pane-${expected[0]}`], ['pane.focus', `pane-${expected[2]}`],
      ]);
    }
  }
});

test('status groups show icons and toggle in either sidebar without consuming shortcut numbers', () => {
  const { stack, mount, orders } = fixture();
  const lists = mount('agents-list');
  const standalone = mount('agents-list');
  lists.mod.setPins(['idle']);
  const header = findUi(lists.render(), 'sec-4');
  assert.equal(header.accessibility_label, 'Collapse Needs you');
  assert.ok(flatten(header).includes('!'));
  assert.ok(flatten(header).some(el => el?.asset?.endsWith('/chevron-down.svg')));
  assert.ok(flatten(findUi(lists.render(), 'sec-3')).some(el => el?.asset?.endsWith('/circle-check.svg')));
  header.handlers.click(null, { notify() {} });

  stack.active = 'agents-only';
  const folded = findUi(standalone.render(), 'sec-4');
  assert.equal(folded.accessibility_label, 'Expand Needs you');
  assert.ok(flatten(folded).some(el => el?.asset?.endsWith('/chevron-right.svg')));
  assert.deepEqual(agentRows(standalone.render()), ['idle', 'done', 'busy', 'worktree']);
  assert.deepEqual(orders.at(-1), ['idle', 'done', 'busy', 'worktree']);
  folded.handlers.click(null, { notify() {} });
  assert.deepEqual(agentRows(standalone.render()), ['idle', 'blocked', 'done', 'busy', 'worktree']);
});

test('agents-only keeps the sort menu in the brand bar without a second header or border', () => {
  const { stack, mount, overlays } = fixture();
  const header = mount('layout-controls');
  const list = mount('agents-list');
  assert.equal(findUi(header.render(), 'ag-sort'), undefined);
  assert.equal(list.render().border_t, 1);
  assert.ok(findUi(list.render(), 'ag-sort'));

  stack.active = 'agents-only';
  const brand = header.render();
  assert.ok(brand.items.findIndex(n => n.key === 'ag-sort') < brand.items.findIndex(n => n.key === 'attention-inbox-toggle'));
  const listView = list.render();
  assert.notEqual(listView.border_t, 1);
  assert.equal(findUi(listView, 'ag-sort'), undefined);

  findUi(brand, 'ag-sort').handlers.click();
  assert.equal(overlays.at(-1).mod, 'agents-list');
  const menu = mount('agents-list', [], overlays.at(-1).props);
  findUi(menu.render(), 'sort-grouped').handlers.click();
  assert.equal(findUi(header.render(), 'ag-sort').tooltip, 'Sort agents: Grouped by space');
});

test('agents-only routes the workspace bindings to the same selector, skipping linked worktrees', async () => {
  const { stack, mount, calls } = fixture();
  stack.active = 'agents-only';
  const mode = find(stack, stack.active);
  const slot = find(mode, 'workspace-shortcuts');
  const keys = JSON.parse(read('keys.json'))['layout:herdr-t3-worktrees'];
  const commands = [1, 2, 3, 4].map(n => {
    const [target, command] = keys[`ctrl-${n}`].split('.');
    assert.equal(slot.content.mod, target);
    assert.equal(find(stack, 'spaces').content.mod, target);
    return command;
  });
  assert.equal(slot.size.px, 0);
  const view = mount(slot.content.mod, commands, slot.content.props);
  assert.deepEqual(view.render().items, []);
  void view.tasks[0]({ notify() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls.map(([command, args]) => [command, args.id]), [
    ['space.select', 'project'], ['space.select', 'other'], ['space.select', 'third'],
  ]);
});

