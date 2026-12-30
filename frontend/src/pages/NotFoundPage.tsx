import { ButtonLink } from "../components/ui/Button";

export function NotFoundPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="border-b border-ink pb-5">
        <div className="micro mb-2 text-ink-3">404 · Not found</div>
        <h1 className="font-serif text-headline text-ink">There is no sheet at this address.</h1>
      </header>
      <p className="text-body text-ink-2">The page may have moved, or the link may be incomplete.</p>
      <div><ButtonLink to="/" variant="secondary">Return to Desk</ButtonLink></div>
    </div>
  );
}
