import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../mods/t3-tabs/main.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace('export default class Tabs', 'this.Tabs = class Tabs');

function fixture(props = {}, updateReady = false) {
  const requests = [], calls = [];
  const elements = new Map();
  const space = { active: true, tabs: [] };
  const scroll = { scroll_to_item: index => requests.push(index) };
  function element() {
    const attrs = {};
    const builder = new Proxy({}, { get(_target, key) {
      if (key === 'when') return (condition, fn) => condition ? fn(builder) : builder;
      if (key === 'id') return id => { elements.set(id, attrs); return builder; };
      return arg => { attrs[key] = arg; return builder; };
    } });
    return builder;
  }
  const sandbox = {
    View: class {}, ScrollHandle: { new: () => scroll },
    h_flex: element, div: element, svg: element,
    spaces: () => [space], layout: () => ({}), theme: () => ({}), window: () => ({}),
    props: () => props, updates: () => ({ app: { ready: updateReady } }), run: (...args) => calls.push(args),
    agents: () => [], terminals: () => [], panes: () => [],
    subAgents: () => () => [], namer: () => () => '',
  };
  vm.runInNewContext(source, sandbox);
  const view = new sandbox.Tabs();
  view.init({}, { spawn() {} });
  const render = (ids, active) => {
    elements.clear();
    space.tabs = ids.map(id => ({ id, active: id === active }));
    view.render();
  };
  return { render, requests, elements, scroll, calls };
}

test('tab strip reveals the active tab on selection and reorder, not on unchanged renders', () => {
  const { render, requests, elements, scroll } = fixture();
  render([], undefined);
  render(['a', 'b', 'c'], 'a');
  render(['a', 'b', 'c'], 'c');
  render(['a', 'b', 'c'], 'c');
  render(['a', 'c', 'b'], 'c');
  render(['a', 'd', 'b'], 'd');
  render(['a', 'd', 'b'], 'a');
  assert.deepEqual(requests, [0, 2, 1, 1, 0]);
  assert.equal(elements.get('tab-scroll').track_scroll, scroll);
});

test('tab strip reveals the active tab when the viewport or an earlier tab resizes', () => {
  const { render, requests, elements } = fixture();
  let notifications = 0;
  const cx = { notify: () => notifications++ };
  render(['a', 'b', 'c'], 'b');
  for (const id of ['tab-scroll', 'tab-a', 'tab-b']) elements.get(id).on_size_change({}, cx);
  assert.equal(elements.get('tab-c').on_size_change, undefined);
  render([], undefined);
  elements.get('tab-scroll').on_size_change({}, cx);
  assert.deepEqual(requests, [1, 1, 1, 1]);
  assert.equal(notifications, 3);
});

test('worktrees puts Settings immediately before New Tab and removes the sidebar footer', () => {
  const layout = JSON.parse(readFileSync(new URL('../layouts/herdr-t3-worktrees.json', import.meta.url), 'utf8'));
  const sidebar = layout.children.find(node => node.id === 'sidebar');
  assert.deepEqual(sidebar.children.map(node => node.id), ['brand', 'sidebar-lists']);
  const tabBlock = layout.children.find(node => node.id === 'work').children.find(node => node.id === 'tabs');
  const { render, elements, calls } = fixture(tabBlock.content.props, true);
  render(['a'], 'a');
  assert.deepEqual([...elements.keys()].slice(-2), ['tab-settings', 'tab-new']);
  assert.equal(elements.get('tab-settings').accessibility_label, 'Settings');
  elements.get('tab-settings').on_click();
  assert.deepEqual(calls, [['app.settings']]);
});

test('other layouts keep their original tab controls', () => {
  const { render, elements } = fixture();
  render(['a'], 'a');
  assert.equal(elements.has('tab-settings'), false);
  assert.equal(elements.has('tab-new'), true);
});
