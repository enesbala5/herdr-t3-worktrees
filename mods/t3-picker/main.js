// Go to: agent tabs in attention order, followed by other tabs, spaces and actions.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { agents, spaces, terminals, run, hc, theme, settings, props, closeOverlay, shared } from "herdr";
import { chrome, LIST_H, SECTION_H, paletteShell, paletteSearch, paletteSection, paletteRow, paletteTile, paletteReturn, paletteFooter, paletteEmpty } from "./palette-ui.js";

const GLYPH = { pi: "π" };
function sessionTitle(title, prog, space) {
  const names = [prog?.key, prog?.name, GLYPH[prog?.key]].filter(Boolean).map((n) => n.toLowerCase());
  const ws = String(space ?? "").toLowerCase();
  let t = String(title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  const SEP = /^(.+?)\s*(?:[·・‧|»]\s*|:\s+|\s[-—–]\s+)(.+)$/;
  for (let i = 0; i < 3; i++) {
    const m = t.match(SEP);
    if (!m) break;
    const head = m[1].trim().toLowerCase();
    if (!names.some((n) => head === n || n.startsWith(head)) && head !== ws) break;
    t = m[2].trim();
  }
  t = t.replace(/^π\s*/u, "");
  for (let i = 0; i < 3; i++) {
    const m = t.match(/^(.*?)(?:\s*[·・‧|»]\s*|\s+[-—–]\s+)([^·・‧|»—–]*)$/);
    if (!m) break;
    const tail = m[2].trim().toLowerCase();
    if (tail !== ws && !/^[~/]|^[a-z]:\\/i.test(tail)) break;
    t = m[1].trim();
  }
  if (!t || names.includes(t.toLowerCase()) || /^[~/]|^[A-Za-z]:\\/.test(t) || t.includes("@")) return null;
  return t;
}

function duration(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Explicit tab names win, just as in the Agents pane.
function tabTitle(ctx, mine, space) {
  if (ctx.named) return ctx.name;
  const titles = [...new Set(mine.map(a => sessionTitle(a.title, a.program, space)).filter(Boolean))];
  return titles.join(" · ") || ctx.name;
}

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a", ansi8: "#d4a017", ansi9: "#e06c75", ansi10: "#56b6c2", ansi11: "#98c379" };
const STATUS = { blocked: "Needs you", done: "Finished", working: "Working", idle: "Idle", unknown: "Unknown" };
const ORDER = Object.keys(STATUS);
const rank = (status) => ORDER.indexOf(status in STATUS ? status : "unknown");
const H = { head: SECTION_H, ctx: 54, workspace: 50, new: 44, space: 44 };

function spaceIcon(t, w, artwork, colors, size) {
  const art = artwork[w.id];
  if (art === "branch") return h_flex().size(size).flex_none().items_center().justify_center().child(chrome("branch", Math.max(11, size - 8)).text_color(t.dim));
  if (art) return image(art).size(size).rounded(size > 16 ? 6 : 3).flex_none();
  const color = colors[w.id] ?? "ansi6";
  const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
  return h_flex().size(size).rounded(size > 16 ? 6 : 3).flex_none().bg(fill + "10").items_center().justify_center()
    .text_size(size > 16 ? 13 : 9).font_bold().text_color(fill).child([...w.name][0]?.toUpperCase() ?? "?");
}

export default class Picker extends View {
  init(_props, cx) {
    this.filter = "";
    this.selected = null;
    this.scroll = 0;
    this.followScroll = false;
    this.machines = [];
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Go to a tab, space or agent…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.selected = null;
      this.scroll = 0;
      this.followScroll = false;
      cx.notify();
    });
    this.input.on("submit", () => this.go(this.selection(this.rows().filter(r => r.kind !== "head"))));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    cx.timer.every(30000, (cx) => cx.notify());
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter(m => m.state === "connected" && !m.temporary).map(m => m.name);
      } catch {}
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  rows() {
    const words = this.filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (...fields) => {
      const text = fields.join(" ").toLowerCase();
      return words.every(word => text.includes(word));
    };
    const byTab = new Map();
    for (const a of agents()) {
      if (!byTab.has(a.tab)) byTab.set(a.tab, []);
      byTab.get(a.tab).push(a);
    }
    const byParent = new Map();
    for (const x of terminals()) {
      if (x.state !== "live" || !x.parent) continue;
      if (!byParent.has(x.parent)) byParent.set(x.parent, []);
      byParent.get(x.parent).push(x.address);
    }
    const teamOf = (mine) => {
      const roots = mine.map(a => a.address);
      const seen = new Set(roots);
      const walk = a => {
        for (const kid of byParent.get(a) ?? []) {
          if (seen.has(kid)) continue;
          seen.add(kid);
          walk(kid);
        }
      };
      roots.forEach(walk);
      return seen.size - roots.length;
    };
    const changed = shared("agents.changed") ?? {};
    const agentTabs = [], otherTabs = [], workspaceRows = [];
    for (const w of spaces()) {
      if (matches(w.name, w.machine, w.folder, w.branch)) workspaceRows.push({ kind: "workspace", key: `workspace-${w.id}`, w, title: w.name });
      for (const ctx of w.tabs) {
        const mine = byTab.get(ctx.id) ?? [];
        const title = tabTitle(ctx, mine, w.name);
        const status = mine.length ? ctx.status ?? [...mine].sort((a, b) => rank(a.status) - rank(b.status))[0].status ?? "unknown" : null;
        if (!matches(w.name, w.machine, ctx.name, title, STATUS[status], ...mine.flatMap(a => [a.title, a.program?.name]))) continue;
        const at = Math.max(0, ...mine.map(a => changed[a.address]?.at ?? 0));
        const row = { kind: "ctx", key: `tab-${ctx.id}`, w, ctx, mine, title, status, at, team: teamOf(mine) };
        (mine.length ? agentTabs : otherTabs).push(row);
      }
    }
    agentTabs.sort((a, b) => rank(a.status) - rank(b.status) || b.at - a.at);
    const actions = [
      { kind: "new", key: "new-tab", title: "New tab" },
      { kind: "space", key: "new-space", title: "New space" },
      ...this.machines.map(machine => ({ kind: "space", key: `new-space-${machine}`, title: `New space on ${machine}`, machine })),
    ].filter(r => matches(r.title));
    return [["Agents", agentTabs], ["Tabs", otherTabs], ["Spaces", workspaceRows], ["Actions", actions]]
      .flatMap(([title, rows]) => rows.length ? [{ kind: "head", title }, ...rows] : []);
  }

  selection(pickable) {
    return pickable.find(r => r.key === this.selected) ?? pickable[0];
  }

  go(r) {
    if (!r) return;
    this.close();
    if (r.kind === "ctx") run("tab.select", { id: r.ctx.id });
    else if (r.kind === "workspace") run("space.select", { id: r.w.id });
    else if (r.kind === "new") run("tab.new");
    else if (r.kind === "space") run("space.new", { machine: r.machine ?? "" });
  }

  render() {
    const t = theme();
    const artwork = shared("space.icons") ?? {};
    const colors = shared("space.colors") ?? {};
    const now = Date.now();
    const rows = this.rows();
    const pickable = rows.filter(r => r.kind !== "head");
    const sel = this.selection(pickable);
    this.selected = sel?.key ?? null;
    const tops = [];
    let total = 0;
    for (const r of rows) {
      tops.push(total);
      total += H[r.kind];
    }
    const height = Math.min(LIST_H, this.listHeight ?? LIST_H);
    const fixed = total > height;
    const maxScroll = Math.max(0, total - height);
    const si = rows.indexOf(sel);
    const start = i => rows[i - 1]?.kind === "head" ? tops[i - 1] : tops[i];
    const end = i => tops[i] + H[rows[i].kind];
    if (si >= 0 && !this.followScroll) {
      this.scroll = Math.min(this.scroll, start(si));
      this.scroll = Math.max(this.scroll, end(si) - height);
    }
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const place = (el, i) => fixed
      ? el.absolute().left(0).right(0).top(tops[i] - this.scroll).bottom(height - end(i) + this.scroll)
      : el.flex_none().h(H[rows[i].kind]);
    const visible = i => !fixed || (end(i) > this.scroll && tops[i] < this.scroll + height);

    const draw = (r) => {
      if (r.kind === "head") return paletteSection(t, r.title);
      const program = r.mine?.[0]?.program;
      const glyph = program?.icon
        ? (program.tint ? svg(program.icon).size(16).text_color(t.foreground) : image(program.icon).size(16))
        : chrome(r.kind === "ctx" ? "terminal" : "plus", 15).text_color(t.muted);
      const leading = r.kind === "workspace" ? spaceIcon(t, r.w, artwork, colors, 24) : glyph;
      const who = [...new Set((r.mine ?? []).map(a => a.program?.name ?? "Agent"))].join(" · ");
      const detail = r.kind === "ctx" ? [r.w.name, r.w.machine, r.title !== r.ctx.name ? (r.ctx.named ? r.ctx.name : `Tab ${r.ctx.name}`) : "", who,
        r.team ? `+${r.team} sub-agent${r.team > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")
        : r.kind === "workspace" ? [r.w.machine ?? "This computer", r.w.branch].filter(Boolean).join(" · ") : "";
      const tone = t[r.status] ?? t.dim;
      const on = r === sel;
      return paletteRow(t, `pk-${r.key}`, on, () => this.go(r))
        .child(paletteTile(t, leading))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(14).text_color(t.foreground).child(r.title))
          .when(Boolean(detail), el => el.child(h_flex().gap(5).items_center().min_w(0)
            .when(r.kind === "ctx", line => line.child(spaceIcon(t, r.w, artwork, colors, 14)))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(detail)))))
        .when(Boolean(r.status), el => el.child(h_flex().gap(5).flex_none().items_center().text_size(11).text_color(tone)
          .child(r.status === "working" ? chrome("spinner", 11).text_color(tone).spin(900)
            : div().size(7).rounded(4).flex_none().when(r.status === "idle" || r.status === "unknown", dot => dot.border_1().border_color(tone))
              .when(r.status === "blocked" || r.status === "done", dot => dot.bg(tone)))
          .child(STATUS[r.status] ?? STATUS.unknown)))
        .when(Boolean(r.at), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - r.at))))
        .child(paletteReturn(t, on));
    };

    return paletteShell(t, "picker", this.handle)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down" || k === "up") {
          if (pickable.length) {
            const next = pickable.indexOf(this.selection(pickable)) + (k === "down" ? 1 : -1);
            this.selected = pickable[(next + pickable.length) % pickable.length].key;
            this.followScroll = false;
          }
        } else if (k === "d" && e.modifiers.control) {
          const target = this.selection(pickable);
          if (target?.kind !== "ctx") return;
          this.close();
          run("tab.close", { id: target.ctx.id });
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(paletteSearch(t, this.input, () => this.close()))
      .child(rows.length ? v_flex().id("pk-list").relative().h(Math.min(LIST_H, total)).min_h(0).overflow_hidden()
        .on_size_change((size, cx) => {
          const h = size.height / settings().zoom;
          if (this.listHeight !== h) {
            this.listHeight = h;
            cx.notify();
          }
        })
        .when(fixed, el => el.on_scroll_wheel((e, cx) => {
          this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
          this.followScroll = true;
          if (si >= 0 && (tops[si] < this.scroll || end(si) > this.scroll + height)) {
            const visibleRows = pickable.filter(r => {
              const i = rows.indexOf(r);
              return tops[i] >= this.scroll && end(i) <= this.scroll + height;
            });
            this.selected = (tops[si] < this.scroll ? visibleRows[0] : visibleRows.at(-1))?.key ?? sel.key;
          }
          cx.notify();
        }))
        .children(rows.flatMap((r, i) => visible(i) ? [place(draw(r), i)] : []))
        : paletteEmpty(t, "No matching agents, tabs, spaces or actions."))
      .child(paletteFooter(t));
  }
}
