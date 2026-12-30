import { useMutation } from "@tanstack/react-query";
import { useApp } from "../services/context";
import { Button } from "../components/ui/Button";
import { ErrorNotice } from "../components/ui/Feedback";
import { PageHeader } from "../components/ui/misc";

export function AccessPage() {
  const { demo, services } = useApp();
  const request = useMutation({ mutationFn: () => services.join.requestAccess("") });
  const status = request.data?.status ?? demo?.status;
  const pending = status === "pending";
  return (
    <section className="flex flex-col gap-6">
      <PageHeader index="Workspace access" title={pending ? "Request pending" : status === "rejected" ? "Request rejected" : "Request workspace access"}>
        {services.session.user.email}
      </PageHeader>
      <p className="text-body text-ink-2" role="status">
        {pending ? "The Owner has your request. Check back here for their decision."
          : "The Owner must approve your request before you can ask questions or view data."}
      </p>
      {request.error && <ErrorNotice error={request.error} />}
      <div className="flex flex-wrap gap-3">
        {!pending && <Button variant="primary" disabled={request.isPending} onClick={() => request.mutate()}>
          {status === "rejected" ? "Request again" : "Request access"}
        </Button>}
        <Button variant="secondary" disabled={request.isPending} onClick={demo?.refresh}>Refresh status</Button>
      </div>
    </section>
  );
}
