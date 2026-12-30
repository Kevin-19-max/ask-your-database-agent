import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { Brand, NavList, WorkspaceSwitcher } from "./SideRail";
import { PersonaSwitcher } from "./DemoControls";
import { NAV_ITEMS } from "./nav";

/** Top bar + accessible drawer for tablet and mobile widths (< lg). */
export function MobileNav() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const current = NAV_ITEMS.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));

  useEffect(() => {
    if (!open) return;
    const drawer = drawerRef.current;
    drawer?.querySelector<HTMLElement>("button, a, select")?.focus();
    const trigger = triggerRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key !== "Tab" || !drawer) return;
      const items = [...drawer.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), select")];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      trigger?.focus();
    };
  }, [open]);

  return (
    <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-ink bg-paper px-4 lg:hidden">
      <Brand compact />
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="mobile-drawer"
        className="inline-flex h-10 shrink-0 items-center gap-2 rounded-ctl border border-rule-strong bg-sheet px-3 text-compact font-medium whitespace-nowrap text-ink hover:border-ink"
      >
        <Menu className="size-4" aria-hidden="true" />
        <span>Index<span className="hidden sm:inline">{current ? ` · ${current.label}` : ""}</span></span>
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-ink/40" aria-hidden="true" onClick={() => setOpen(false)} />
            <div
              id="mobile-drawer"
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
              className="absolute inset-y-0 right-0 flex w-[min(320px,88vw)] flex-col border-l border-ink bg-paper shadow-float"
            >
              <div className="flex h-14 items-center justify-between border-b border-rule px-4">
                <span className="micro text-ink-3">Index</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex size-10 items-center justify-center rounded-ctl text-ink-2 hover:bg-well hover:text-ink"
                  aria-label="Close navigation"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              <div className="border-b border-rule px-4 py-4">
                <WorkspaceSwitcher />
              </div>
              <nav aria-label="Primary" className="flex-1 overflow-y-auto">
                <NavList onNavigate={() => setOpen(false)} />
              </nav>
              <div className="border-t border-rule px-4 py-4">
                <PersonaSwitcher compact />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
