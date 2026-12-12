import "./motion.css";
export function mountEffect(name: string, light: boolean) {
  const root = document.documentElement;
  const host = document.createElement("div");
  host.className = "atmosphere";
  host.setAttribute("aria-hidden", "true");
  root.dataset.effect = name;
  root.dataset.power = light ? "light" : "full";
  document.body.prepend(host);
  let alive = true;
  let dispose: (() => void) | undefined;
  if (name === "space" || name === "sakura") {
    import("./particles")
      .then(({ particles }) => {
        if (alive) dispose = particles(host, name === "space", light);
      })
      .catch(() => host.remove());
  }
  return () => {
    alive = false;
    dispose?.();
    host.remove();
    delete root.dataset.effect;
    delete root.dataset.power;
  };
}
