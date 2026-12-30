import { Outlet } from "react-router-dom";
import { usePreferences } from "../../hooks/usePreferences";
import { useApp } from "../../services/context";
import { cn } from "../../utils/cn";
import { ConnectionLine } from "./ConnectionLine";
import { MobileNav } from "./MobileNav";
import { Brand, SideRail } from "./SideRail";
import { PersonaSwitcher, SimulatedBadge } from "./DemoControls";

function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-signal focus:px-3 focus:py-2 focus:text-ink focus:outline-2 focus:outline-ink"
    >
      Skip to content
    </a>
  );
}

/** Member shell: index rail, connection line, main content. */
export function AppShell() {
  const prefs = usePreferences();
  return (
    <div className={cn("flex min-h-dvh", prefs.reduceMotion && "reduce-motion")}>
      <SkipLink />
      <SideRail />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav />
        <ConnectionLine />
        <main id="main" tabIndex={-1} className="flex-1 px-4 pt-8 pb-16 outline-none sm:px-6 lg:px-10">
          <div className="mx-auto w-full max-w-[1200px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

/** Minimal applicant shell: no workspace navigation or data. */
export function ApplicantShell() {
  const { services } = useApp();
  const prefs = usePreferences();
  return (
    <div className={cn("flex min-h-dvh flex-col", prefs.reduceMotion && "reduce-motion")}>
      <SkipLink />
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink bg-paper px-4 py-3 sm:px-8">
        <Brand />
        {services.mode === "mock" && <SimulatedBadge />}
      </header>
      <main id="main" tabIndex={-1} className="flex-1 px-4 pt-10 pb-16 outline-none sm:px-8">
        <div className="mx-auto w-full max-w-2xl">
          <Outlet />
        </div>
      </main>
      {services.mode === "mock" && (
        <footer className="border-t border-rule px-4 py-4 sm:px-8">
          <div className="mx-auto max-w-xs">
            <PersonaSwitcher compact />
          </div>
        </footer>
      )}
    </div>
  );
}
