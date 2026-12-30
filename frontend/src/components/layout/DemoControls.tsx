import { useId } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../../services/context";
import type { Role } from "../../types/domain";
import { cn } from "../../utils/cn";

const PERSONAS: ReadonlyArray<{ id: Role; label: string }> = [
  { id: "owner", label: "Owner" },
  { id: "regular", label: "Regular" },
  { id: "applicant", label: "Applicant" },
];

export function SimulatedBadge({ className }: { readonly className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 border border-ink bg-sheet px-1.5 py-px font-mono text-micro tracking-[0.08em] text-ink uppercase",
        className,
      )}
      title="All data on this screen is simulated. No real database is contacted."
    >
      <span aria-hidden="true" className="hatch-rule inline-block size-2.5 border border-ink" />
      Simulated data
    </span>
  );
}

/** Demo persona switcher; explicitly not authentication. */
export function PersonaSwitcher({ compact = false }: { readonly compact?: boolean }) {
  const { services, persona, setPersona, demo } = useApp();
  const navigate = useNavigate();
  const id = useId();
  if (demo) return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label className="micro text-ink-3" htmlFor={id}>Demo persona / not sign-in</label>
      <select
        id={id}
        className="h-10 w-full rounded-ctl border border-rule-strong bg-sheet px-1 text-compact text-ink"
        value={services.session.user.email}
        onChange={(event) => {
          demo.select(event.target.value);
          navigate("/", { replace: true });
        }}
      >
        {demo.choices.map(({ identifier, role }) => (
          <option key={identifier} value={identifier}>
            {identifier} / {PERSONAS.find((p) => p.id === role)?.label}
          </option>
        ))}
      </select>
      <span className="text-compact text-ink-2">{PERSONAS.find((p) => p.id === persona)?.label} / Local demo</span>
    </div>
  );
  if (services.mode !== "mock") return null;

  const choose = (p: Role) => {
    if (p === persona) return;
    setPersona(p);
    navigate(p === "applicant" ? "/join/NWD-7K4P-9Q2X-DEMO" : "/");
  };

  return (
    <fieldset className={cn("flex flex-col gap-1.5", compact && "gap-1")}>
      <legend id={id} className="micro mb-1.5 text-ink-3">
        Demo persona · not sign-in
      </legend>
      <div className="grid grid-cols-3 border border-rule-strong" role="radiogroup" aria-labelledby={id}>
        {PERSONAS.map((p, i) => {
          const active = p.id === persona;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(p.id)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  const next = PERSONAS[(i + (e.key === "ArrowRight" ? 1 : PERSONAS.length - 1)) % PERSONAS.length];
                  choose(next.id);
                }
              }}
              tabIndex={active ? 0 : -1}
              className={cn(
                "h-9 px-1 font-mono text-micro tracking-[0.04em] uppercase",
                i > 0 && "border-l border-rule-strong",
                active ? "bg-ink text-sheet" : "bg-sheet text-ink-2 hover:bg-well hover:text-ink",
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <p className="text-micro leading-4 text-ink-3">
        Switching clears all cached workspace data. <a className="underline underline-offset-2 hover:text-ink" href="#demo-guide" onClick={(e) => { e.preventDefault(); navigate("/settings#demo-guide"); }}>Demo guide</a>
      </p>
    </fieldset>
  );
}
