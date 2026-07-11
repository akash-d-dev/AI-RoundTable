import { useEffect, useState } from "react";

const NEAR_BOTTOM_PX = 120;

export function ScrollToBottomButton({ scrollRef }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;

    function update() {
      const gap = root.scrollHeight - root.scrollTop - root.clientHeight;
      setVisible(gap > NEAR_BOTTOM_PX);
    }

    root.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(root);
    for (const child of root.children) observer.observe(child);
    update();

    return () => {
      root.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [scrollRef]);

  if (!visible) return null;

  return (
    <button
      type="button"
      aria-label="Scroll to bottom"
      title="Scroll to bottom"
      onClick={() => {
        const root = scrollRef.current;
        if (!root) return;
        root.scrollTo({ top: root.scrollHeight, behavior: "smooth" });
      }}
      className="focus-ring absolute bottom-44 right-5 z-40 grid h-10 w-10 place-items-center rounded-full border border-line bg-elevated text-secondary shadow-surface transition hover:border-line-strong hover:text-primary"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 fill-none stroke-current stroke-[1.8]">
        <path d="M10 4v10m0 0-3.5-3.5M10 14l3.5-3.5" />
        <path d="M5 16.5h10" />
      </svg>
    </button>
  );
}
