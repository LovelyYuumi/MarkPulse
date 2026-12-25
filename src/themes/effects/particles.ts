export function particles(host: HTMLElement, space: boolean, light: boolean) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  host.append(canvas);
  let width = 0,
    height = 0,
    frame = 0,
    last = 0,
    time = 0,
    scroll = 0;
  let density = light ? 0.4 : 1;
  const dots = Array.from({ length: space ? 350 : 62 }, () => ({
    x: Math.random(),
    y: Math.random(),
    z: Math.random(),
    a: Math.random() * Math.PI * 2,
  }));
  function resize() {
    width = host.clientWidth;
    height = host.clientHeight;
    const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(2300000 / Math.max(1, width * height)));
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx!.setTransform(scale, 0, 0, scale, 0, 0);
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  let slow = 0;
  function paint(now: number) {
    frame = requestAnimationFrame(paint);
    const dt = now - last;
    if (dt < 1000 / (light ? 15 : 30) - 1) return;
    last = now;
    if (dt > 95 && ++slow > 12) {
      density = Math.max(0.22, density * 0.7);
      slow = 0;
    }
    time += Math.min(dt, 90) / 1000;
    const c = ctx!;
    c.clearRect(0, 0, width, height);
    const n = Math.min(1, (width * height) / 950000) * density * dots.length;
    for (let i = 0; i < n; i++) {
      const { x, y, z, a } = dots[i];
      const phase = time * (0.4 + z) + a;
      const py =
        ((((y * height + time * (space ? 1 + z * 3 : 12 + z * 29) - scroll * z * 0.055) %
          (height + 40)) +
          height +
          40) %
          (height + 40)) -
        20;
      if (space) {
        c.globalAlpha = 0.45 + 0.3 * Math.sin(phase);
        c.fillStyle = z > 0.7 ? "#c2c8ff" : "#ffffff";
        c.beginPath();
        c.arc((x * width + time * z * 2) % width, py, 0.4 + z * 1.35, 0, Math.PI * 2);
        c.fill();
      } else {
        const cssWidth = parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--width"),
        );
        const contentWidth = Number.isFinite(cssWidth) ? cssWidth : 760;
        const isSplit = !!document.querySelector(".document.split");
        const edge = isSplit
          ? Math.max(12, Math.min(72, width * 0.06))
          : Math.max(12, (width - contentWidth - 80) / 2);
        const left = x * edge * 0.9 + Math.sin(phase) * 9;
        c.save();
        c.translate(i % 2 ? left : width - left, py);
        c.rotate(phase);
        c.scale(0.55 + z, 0.5 + z);
        c.globalAlpha = 0.35 + 0.24 * z;
        c.fillStyle = i % 3 ? "#e8789e" : "#fff";
        c.beginPath();
        c.moveTo(0, 6);
        c.bezierCurveTo(-7, -2, -4, -8, 0, -5);
        c.bezierCurveTo(4, -8, 7, -2, 0, 6);
        c.fill();
        c.restore();
      }
    }
  }
  function onScroll(e: Event) {
    if (e.target instanceof HTMLElement && e.target.matches(".reader,.cm-scroller"))
      scroll = e.target.scrollTop;
  }
  if (space) document.addEventListener("scroll", onScroll, true);
  frame = requestAnimationFrame(paint);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener("scroll", onScroll, true);
    canvas.width = canvas.height = 0;
    canvas.remove();
  };
}
