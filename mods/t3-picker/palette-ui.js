// Shared visual shell and row primitives for Go to and the command palette.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";

const alpha = (color, hex) => `${color.slice(0, 7)}${hex}`;
export const SECTION_H = 29;
export const LIST_H = 400;
export const chrome = (name, size) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();

export function paletteShell(t, id, focus) {
  return v_flex().id(id).track_focus(focus).relative().w_full().min_h(0)
    .rounded(12).bg(alpha(t.popover, "eb")).border_1().border_color(alpha(t.foreground, "20"))
    .overflow_hidden().text_size(13);
}

export function paletteSearch(t, input, close) {
  return h_flex().h(52).flex_none().px(14).gap(10).items_center().border_b(1).border_color(alpha(t.foreground, "1f"))
    .child(chrome("search", 17).text_color(t.muted))
    .child(Input.new(input).flex_1().min_w(0).h_full().text_size(15).text_color(t.foreground))
    .child(h_flex().id("palette-close").size(24).flex_none().rounded(12).bg(t.raised).items_center().justify_center()
      .cursor_pointer().tooltip("Close (Esc)").hover(s => s.bg(t.hover)).on_click(close)
      .child(chrome("x", 12).text_color(t.muted)));
}

export function paletteSection(t, title) {
  return h_flex().px(12).pt(4).items_center().child(
    div().px(6).py(1).rounded(3).bg(t.raised).text_size(10).font_semibold().text_color(t.muted).child(title.toUpperCase()),
  );
}

export function paletteRow(t, id, selected, click) {
  return h_flex().id(id).relative().mx(5).px(10).gap(10).items_center().rounded(6).cursor_pointer()
    .when(selected, el => el.bg(t.selected))
    .hover(s => s.bg(t.hover)).on_click(click)
    .when(selected, el => el.child(div().absolute().left(0).top(6).bottom(6).w(2).rounded(1).bg(t.accent)));
}

export function paletteTile(t, glyph) {
  return h_flex().size(32).flex_none().rounded(7).bg(t.raised).items_center().justify_center().child(glyph);
}

export function paletteReturn(t, selected) {
  return div().w(12).flex_none().text_size(13).text_color(t.muted).child(selected ? "↵" : "");
}

export function paletteKeys(t, keys) {
  return h_flex().gap(3).flex_none().items_center()
    .children(keys.map(key => div().px(5).py(1).rounded(4).bg(t.raised).text_color(t.foreground).child(key)));
}

export function paletteFooter(t, action = "open") {
  const hint = (keys, label) => h_flex().gap(5).items_center().child(paletteKeys(t, keys)).child(label);
  return h_flex().h(34).flex_none().px(14).gap(16).items_center().text_size(11).text_color(t.muted)
    .child(hint(["↑", "↓"], "navigate")).child(hint(["Enter"], action)).child(hint(["Esc"], "close"));
}

export function paletteEmpty(t, label) {
  return div().px(16).py(20).text_color(t.muted).child(label);
}
