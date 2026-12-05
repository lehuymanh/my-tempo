// A small "⋯" menu button (WAI-ARIA menu button pattern): Enter, Space or a click opens it and
// focuses the first item; arrow keys move, Escape or Tab closes and focus returns to the button.
import { el, icon } from "./ui.js";

let openMenu = null;

function closeOpen(focusButton = false) {
  if (!openMenu) return;
  const { button, list } = openMenu;
  list.hidden = true;
  button.setAttribute("aria-expanded", "false");
  openMenu = null;
  if (focusButton) button.focus();
}

document.addEventListener("pointerdown", (event) => {
  if (openMenu && !openMenu.wrap.contains(event.target)) closeOpen();
});

/**
 * `items`: [{ label, iconName, onSelect, danger, href }]. Items with `href` are links (open a
 * page); the others are buttons. Returns the wrapper element.
 */
export function actionMenu(label, items) {
  const button = el("button", {
    type: "button",
    class: "quiet icon-only menu-button",
    "aria-label": label,
    "aria-haspopup": "menu",
    "aria-expanded": "false",
  }, icon("ellipsis", { size: 20 }));
  const entries = items.map((item) => {
    const attrs = { role: "menuitem", tabindex: "-1", class: item.danger ? "menu-item danger" : "menu-item" };
    const content = [item.iconName ? icon(item.iconName, { size: 18 }) : null, item.label];
    const node = item.href
      ? el("a", { ...attrs, href: item.href }, ...content)
      : el("button", { ...attrs, type: "button" }, ...content);
    if (!item.href) {
      node.addEventListener("click", () => {
        closeOpen(true);
        item.onSelect();
      });
    }
    return node;
  });
  const list = el("div", { class: "menu-list", role: "menu", "aria-label": label, hidden: "" }, ...entries);
  const wrap = el("div", { class: "menu" }, button, list);

  const open = (index = 0) => {
    if (openMenu && openMenu.list !== list) closeOpen();
    list.hidden = false;
    // Opens to the left of the button; on a narrow screen where that would leave the window,
    // it opens to the right instead.
    list.classList.remove("align-start");
    list.style.transform = "";
    if (list.getBoundingClientRect().left < 8) list.classList.add("align-start");
    const over = list.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
    if (over > 0) list.style.transform = `translateX(${-over}px)`;
    button.setAttribute("aria-expanded", "true");
    openMenu = { button, list, wrap };
    entries[(index + entries.length) % entries.length].focus();
  };
  button.addEventListener("click", () => (list.hidden ? open(0) : closeOpen()));
  button.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") { event.preventDefault(); open(0); }
    if (event.key === "ArrowUp") { event.preventDefault(); open(-1); }
  });
  list.addEventListener("keydown", (event) => {
    const i = entries.indexOf(document.activeElement);
    if (event.key === "ArrowDown") { event.preventDefault(); entries[(i + 1) % entries.length].focus(); }
    if (event.key === "ArrowUp") { event.preventDefault(); entries[(i - 1 + entries.length) % entries.length].focus(); }
    if (event.key === "Home") { event.preventDefault(); entries[0].focus(); }
    if (event.key === "End") { event.preventDefault(); entries[entries.length - 1].focus(); }
    if (event.key === "Escape") { event.preventDefault(); closeOpen(true); }
    if (event.key === "Tab") closeOpen();
  });
  return wrap;
}
