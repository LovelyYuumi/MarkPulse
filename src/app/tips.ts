import { human, type Entry } from "../commands/registry";

export function attachTips(mac: boolean, entries: Entry[]) {
  const tip = document.createElement("div");
  tip.id = "mp-tip";
  tip.className = "mp-tip";
  tip.setAttribute("role", "tooltip");
  const controller = new AbortController();
  const opts = { capture: true, signal: controller.signal };
  let current: HTMLElement | null = null;
  let last = -Infinity,
    timer: ReturnType<typeof setTimeout>;
  const observer = new MutationObserver(() => {
    if (!current?.isConnected) hide();
  });
  function hide() {
    observer.disconnect();
    clearTimeout(timer);
    if (tip.isConnected) last = performance.now();
    current?.removeAttribute("aria-describedby");
    current = null;
    tip.remove();
  }
  function show(node: HTMLElement) {
    if (!node.isConnected || node !== current) return;
    const label = node.dataset.tip ?? node.getAttribute("aria-label");
    if (!label) return;
    tip.replaceChildren();
    const row = document.createElement("div");
    row.textContent = label;
    const command = entries.find((e) => e.id === node.dataset.command);
    const keys = node.dataset.keys ?? (command?.keys ? human(command.keys, mac) : "");
    if (keys) {
      const kbd = document.createElement("kbd");
      kbd.textContent = keys;
      row.append(kbd);
    }
    tip.append(row);
    if (node.dataset.hint) {
      const detail = document.createElement("small");
      detail.textContent = node.dataset.hint;
      tip.append(detail);
    }
    const dialog = node.closest("dialog");
    (dialog ?? document.body).append(tip);
    node.setAttribute("aria-describedby", tip.id);
    observer.observe(document.body, { childList: true, subtree: true });
    const bounds = node.getBoundingClientRect();
    const w = tip.offsetWidth,
      h = tip.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, (bounds.left + bounds.right - w) / 2));
    const below = bounds.bottom + h + 10 < innerHeight;
    const top = below ? bounds.bottom + 8 : Math.max(6, bounds.top - h - 8);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
    tip.style.setProperty(
      "--tip-x",
      Math.max(12, Math.min(w - 12, (bounds.left + bounds.right) / 2 - left)) + "px",
    );
    tip.classList.toggle("above", !below);
  }
  function enter(e: Event) {
    if (!(e.target instanceof Element)) return;
    if (e instanceof MouseEvent && (e.buttons || ("pointerType" in e && e.pointerType === "touch")))
      return;
    const keyboard = e.type === "focusin";
    const node = e.target.closest<HTMLElement>(
      "[data-tip],button[aria-label]:not(.sample-button):not(.pdf-rail button):not(.open-row)",
    );
    if (!node || node === current || (keyboard && !node.matches(":focus-visible"))) return;
    hide();
    current = node;
    timer = setTimeout(() => show(node), keyboard ? 0 : performance.now() - last < 500 ? 50 : 180);
  }
  function leave(e: Event) {
    if (
      current &&
      e.target instanceof Node &&
      current.contains(e.target) &&
      !current.contains((e as MouseEvent).relatedTarget as Node | null)
    )
      hide();
  }
  document.addEventListener("pointerover", enter, opts);
  document.addEventListener("focusin", enter, opts);
  document.addEventListener("pointerout", leave, opts);
  document.addEventListener("focusout", leave, opts);
  for (const name of ["pointerdown", "click", "keydown", "scroll", "wheel", "pointercancel"])
    document.addEventListener(name, hide, opts);
  window.addEventListener("blur", hide, opts);
  window.addEventListener("resize", hide, opts);
  return () => {
    hide();
    controller.abort();
  };
}
