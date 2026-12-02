/**
 * `{@attach anchorToast}` on a page's header (the plan chat's): the release toast (ReleaseBanner)
 * drops in just below it, centred on it, instead of over that header (phones) or over the
 * composer and the decision buttons above it (desktop). Kept in step as the header moves; cleared
 * when it goes.
 */
export function anchorToast(head: HTMLElement) {
  const root = document.documentElement;
  let raf = 0;
  const update = () => {
    raf = 0;
    const r = head.getBoundingClientRect();
    if (!r.width || !r.height) return root.classList.remove("toast-anchored");
    root.classList.add("toast-anchored");
    root.style.setProperty("--toast-x", `${Math.round(r.left + r.width / 2)}px`);
    root.style.setProperty("--toast-top", `${Math.round(r.bottom + 8)}px`);
    root.style.setProperty("--toast-max", `${Math.round(Math.max(200, r.width - 16))}px`);
  };
  const queue = () => (raf ||= requestAnimationFrame(update));
  update();
  window.addEventListener("resize", queue);
  window.addEventListener("scroll", queue, { passive: true });
  const ro = new ResizeObserver(queue);
  ro.observe(head);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", queue);
    window.removeEventListener("scroll", queue);
    ro.disconnect();
    root.classList.remove("toast-anchored");
    for (const v of ["--toast-x", "--toast-top", "--toast-max"]) root.style.removeProperty(v);
  };
}
