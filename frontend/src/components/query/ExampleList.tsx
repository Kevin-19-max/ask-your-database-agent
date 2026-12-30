import type { ExampleGroup } from "../../services/contracts/services";

/** Numbered, ruled list of example questions grouped by intent. Fills, never submits. */
export function ExampleList({ groups, onPick }: { readonly groups: readonly ExampleGroup[]; readonly onPick: (q: string) => void }) {
  const offsets = groups.map((_, gi) => groups.slice(0, gi).reduce((sum, g) => sum + g.questions.length, 0));
  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
      {groups.map((g, gi) => (
        <div key={g.intent}>
          <h3 className="micro border-b border-ink pb-1.5 text-ink-2">{g.intent}</h3>
          <ol>
            {g.questions.map((q, qi) => (
              <li key={q} className="border-b border-rule">
                <button
                  type="button"
                  onClick={() => onPick(q)}
                  className="group flex w-full items-baseline gap-3 py-2.5 text-left hover:bg-sheet"
                >
                  <span className="font-mono text-micro text-ink-3 tabular">{String(offsets[gi] + qi + 1).padStart(2, "0")}</span>
                  <span className="text-compact text-ink group-hover:underline group-hover:underline-offset-2">{q}</span>
                  <span className="sr-only">— fills the question box</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}
