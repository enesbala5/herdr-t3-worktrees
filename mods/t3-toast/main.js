// Herdr owns notification delivery. Forward native toasts to the layout's
// top-right floating rail without focusing a popup or persisting the message.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, spaces, props, layout, shared, nextCommand, closeOverlay, run, theme } from "herdr";
import { namer } from "./name.js";

const RAIL = "notification-rail";
const DELIVER = "deliver:";
const LIMIT = 3;
const STATUS = {
  error: ["blocked", "circle-alert"],
  warning: ["working", "triangle-alert"],
  success: ["done", "check"],
  info: ["accent", "info"],
};
const AGENT_STATUS = {
  error: ["blocked", "Needs you"],
  warning: ["working", "Warning"],
  success: ["done", "Finished"],
  info: ["done", "Finished"], // Herdr sends completed turns at info level.
};
const chrome = (name, size) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_shrink_0();

function hasRail(node) {
  return node?.floating?.some(f => f.id === RAIL && !f.hidden && f.content?.mod === "t3-toast")
    || node?.children?.some(hasRail);
}

function source(note) {
  if (note.action?.name !== "agent.focus") return null;
  const addr = note.action.args?.terminal;
  if (!addr) return null;
  const listed = agents();
  const terms = new Map(terminals().map(term => [term.address, term]));
  const agent = listed.find(a => a.address === addr);
  const term = terms.get(addr);
  const program = agent?.program ?? term?.program;
  // Sub-agents can have a different program from the agent whose tab hosts them.
  let host = agent;
  const seen = new Set();
  for (let parent = terms.get(addr)?.parent; !host && parent && !seen.has(parent); parent = terms.get(parent)?.parent) {
    seen.add(parent);
    host = listed.find(a => a.address === parent);
  }
  const space = spaces().find(s => s.id === host?.space);
  const name = namer();
  const title = name(agent ?? { address: addr, program, title: term?.name || term?.title, status: note.level, tab: host?.tab });
  const fallback = program?.name ?? addr;
  return {
    program,
    title: title === fallback && host && host !== agent ? name(host)
      : title === addr ? note.title?.replace(/ (?:needs you|finished)$/, "") : title,
    space: space?.name ?? host?.space_name,
    tab: host?.tab_name,
    artwork: (shared("space.icons") ?? {})[host?.space],
    address: addr,
  };
}

function agentGlyph(note, from, t, tone, glyph) {
  if (note.icon) return image(note.icon).size(22).flex_shrink_0().rounded(4);
  const p = from?.program;
  if (p?.icon) return p.tint ? svg(p.icon).size(22).flex_shrink_0().text_color(p.color ?? t.foreground) : image(p.icon).size(22).flex_shrink_0();
  if (from) return svg("icons/agent.svg").size(22).flex_shrink_0().text_color(t.foreground);
  return svg(`mods/t3-toast/${glyph}.svg`).size(16).flex_none().text_color(tone);
}

function card(note, from, t, dismiss) {
  const [key, glyph] = STATUS[note.level] ?? STATUS.info;
  const tone = t[key] ?? t.accent;
  const [statusKey, statusLabel] = AGENT_STATUS[note.level] ?? AGENT_STATUS.info;
  const statusTone = t[statusKey] ?? t.accent;
  const title = from?.title ?? note.title;
  const activate = () => {
    dismiss();
    if (note.action?.name) run(note.action.name, note.action.args ?? {});
    else if (from?.address) run("agent.focus", { terminal: from.address });
  };
  const label = (value, size) => div().min_w(0).truncate().text_size(size).child(value ?? "");
  const context = h_flex().min_w(0).gap(7).items_center().text_color(t.muted);
  if (from?.space) {
    const art = from.artwork;
    context.child(art && art !== "branch"
      ? image(art).size(18).rounded(4).flex_shrink_0()
      : chrome(art === "branch" ? "branch" : "folder", 18))
      .child(label(from.space, 14).font_medium());
    if (from.tab && from.tab !== from.space && from.tab !== title) context.child(div().flex_none().child("·")).child(label(from.tab, 12));
  } else if (note.body) context.child(label(note.body, 12));

  return h_flex().id(`note-${note.overlay}`).mx(5).px(6).py(5).gap(9).items_center().rounded(6)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(h_flex().id(`open-${note.overlay}`).flex_1().min_w(0).gap(10).rounded(6).items_stretch()
      .when(Boolean(note.action?.name || from?.address), row => row.cursor_pointer().hover(s => s.bg(t.hover)).on_click(activate))
      .child(h_flex().w(from ? 54 : 34).min_h(from ? 52 : 32).flex_shrink_0().rounded(7).bg(t.raised).items_center().justify_center()
        .child(agentGlyph(note, from, t, tone, glyph)))
      .child(v_flex().flex_1().min_w(0).gap(3).justify_center()
        .child(h_flex().gap(6).items_center().min_w(0)
          .when(Boolean(from), line => line.child(div().flex_none().px(5).py(1).rounded(4)
            .bg(`${statusTone.slice(0, 7)}20`).text_color(statusTone).text_size(10).font_medium().child(statusLabel)))
          .child(label(title, 13).id(`title-${note.overlay}`).font_medium().line_height("17px").text_color(t.foreground)
            .when(Boolean(title), el => el.tooltip(title))))
        .when(Boolean(from?.space || note.body), col => col.child(context))))
    .child(h_flex().id(`dismiss-${note.overlay}`).size(24).flex_shrink_0().rounded(12).bg(t.raised)
      .items_center().justify_center().cursor_pointer().tooltip("Dismiss notification")
      .hover(s => s.bg(t.hover)).on_click(dismiss).child(chrome("x", 12).text_color(t.muted)));
}

export default class Toast extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.notes = [];
    this.forward = Boolean(p.overlay && hasRail(layout()));
    if (this.forward) {
      cx.spawn(async () => {
        run(`t3-toast.${DELIVER}${JSON.stringify(p)}`);
        closeOverlay(p.overlay);
      });
    } else if (p.float === RAIL) {
      cx.spawn(async (cx) => {
        for (;;) {
          const cmd = await nextCommand();
          if (!cmd.startsWith(DELIVER)) continue;
          let note;
          try { note = JSON.parse(cmd.slice(DELIVER.length)); } catch { continue; }
          if (!note?.overlay) continue;
          this.notes = [{ note, from: source(note) }, ...this.notes.filter(n => n.note.overlay !== note.overlay)].slice(0, LIMIT);
          const timeout = Math.max(0, note.timeout ?? (["error", "warning"].includes(note.level) ? 8000 : 5000));
          cx.timer.after(timeout, (cx) => this.dismiss(note.overlay, cx));
          cx.notify();
        }
      });
    }
  }

  dismiss(id, cx) {
    this.notes = this.notes.filter(n => n.note.overlay !== id);
    cx.notify();
  }

  render(cx) {
    const p = props() ?? {};
    const t = theme();
    if (p.overlay && !this.forward) return h_flex().size_full().items_center().child(card(p, source(p), t, () => closeOverlay(p.overlay)));
    if (!this.notes?.length) return div();
    return v_flex().id("notification-rail").w(368).text_size(13)
      .children(this.notes.map(({ note, from }, i) => v_flex()
        .when(i > 0, col => col.border_t(1).border_color(`${t.foreground.slice(0, 7)}1f`))
        .child(card(note, from, t, () => this.dismiss(note.overlay, cx)))));
  }
}
