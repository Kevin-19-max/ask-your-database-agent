import { useExamples } from "../../hooks/useQueryRun";

const CONNECTION_INPUTS: ReadonlyArray<readonly [string, string]> = [
  ["Host ending in .invalid or containing “unknown”", "Host not resolved"],
  ["Host containing “unreachable” or 10.0.0.99", "Unreachable"],
  ["Host containing “slow”", "Timed out"],
  ["Host containing “tls”", "TLS failure"],
  ["localhost, 127.0.0.1, 169.254.169.254", "Destination not allowed"],
  ["Username postgres", "Superuser role refused"],
  ["Password wrong", "Authentication failed"],
  ["Database missing", "Database not found"],
  ["Username limited (or containing “writer” for read-only)", "Insufficient privileges"],
  ["Anything else", "Test passes (simulated)"],
];

/** In-app note describing the deterministic simulated scenarios. */
export function DemoGuide() {
  const examples = useExamples();
  return (
    <div className="flex flex-col gap-5 text-compact text-ink-2">
      <p className="max-w-2xl">
        This build runs entirely on simulated services. No database is contacted, no data is changed, and every change resets when the page
        reloads. Questions that are not recognised return <strong className="text-ink">Not Generated</strong> — the demo never invents results.
      </p>
      <div>
        <h3 className="micro mb-2 text-ink-3">Personas</h3>
        <ul className="flex flex-col gap-1">
          <li><strong className="text-ink">Owner</strong> — Amara Osei. Owns Northwind Trading (connected) and Acme Field Ops (no connection yet).</li>
          <li><strong className="text-ink">Regular</strong> — Jonas Weber. Read-only member of Northwind Trading; data-changing questions are denied.</li>
          <li><strong className="text-ink">Applicant</strong> — Lena Fischer. Opens the demo invitation; her request appears in the Owner’s access requests.</li>
        </ul>
      </div>
      {examples.data && (
        <div>
          <h3 className="micro mb-2 text-ink-3">Recognised questions (current workspace)</h3>
          <ul className="grid gap-x-6 gap-y-1 md:grid-cols-2">
            {examples.data.flatMap((g) => g.questions.map((q) => (
              <li key={q}><span className="micro mr-2 text-ink-3">{g.intent}</span>{q}</li>
            )))}
          </ul>
          <p className="mt-2">Owner-only write scenarios: delete customer (DELETE), add supplier (INSERT), reorder level (UPDATE), audit staging (bulk DELETE), freight surcharge (12-second expiry), draft invoices (count mismatch → rollback), archive telemetry (Outcome Unknown).</p>
        </div>
      )}
      <div>
        <h3 className="micro mb-2 text-ink-3">Connection test inputs</h3>
        <table className="w-full max-w-2xl border-collapse">
          <tbody>
            {CONNECTION_INPUTS.map(([i, r]) => (
              <tr key={i} className="border-b border-rule">
                <th scope="row" className="py-1.5 pr-4 text-left font-normal">{i}</th>
                <td className="py-1.5 font-mono text-micro text-ink uppercase">{r}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>Demo invitation key: <code className="font-mono text-ink">NWD-7K4P-9Q2X-DEMO</code> (stops working if the Owner replaces the key).</p>
    </div>
  );
}
