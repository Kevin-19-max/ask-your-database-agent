import { useEffect, useState, type ReactNode } from "react";
import { AppProvider } from "../AppProvider";
import { errorMessage, isServiceError } from "../contracts/errors";
import { createApiServices, toRole, type ApiMe, type ApiRole } from "./apiServices";
import { createApiClient } from "./http";

interface Persona {
  sign_in_identifier: string;
  role: ApiRole;
}

const selectionKey = "ayda.demo.persona";

async function loadIdentity(signal: AbortSignal) {
  const personas = await createApiClient(null).get<Persona[]>("/dev/personas", signal);

  const saved = sessionStorage.getItem(selectionKey);
  const current = personas.find((p) => p.sign_in_identifier === saved)?.sign_in_identifier ??
    personas.find((p) => p.role === "owner")?.sign_in_identifier ?? personas[0]?.sign_in_identifier;
  if (!current) throw new Error("No demo users are configured. Run python -m app.seed first.");
  const api = createApiClient(current);
  const me = await api.get<ApiMe>("/me", signal);
  if (me.identity_mode !== "development_persona" || me.user.sign_in_identifier.toLowerCase() !== current.toLowerCase()) {
    throw new Error("The backend did not confirm the selected demo user.");
  }
  const choices = personas.map((p) => ({ identifier: p.sign_in_identifier, role: toRole(p.role) }));
  return { choices, me, services: createApiServices(api, me) };
}

/** Remount the entire data tree, including its query cache, on every identity change. */
export function DevIdentityRoot({ children }: { readonly children: ReactNode }) {
  const [generation, setGeneration] = useState(0);
  return <Identity key={generation} refresh={() => setGeneration((n) => n + 1)}>{children}</Identity>;
}

function Identity({ children, refresh }: { readonly children: ReactNode; readonly refresh: () => void }) {
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof loadIdentity>>>();
  const [failure, setFailure] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    loadIdentity(controller.signal).then(setLoaded).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setFailure(isServiceError(error) && error.status === 404
        ? "Development personas are disabled. V1 has no production sign-in."
        : errorMessage(error));
    });
    return () => controller.abort();
  }, []);

  if (!loaded) return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6">
      <div className="micro text-ink-3">Ask Your Database Agent / Local demo</div>
      <h1 className="font-serif text-headline text-ink">{failure ?? "Connecting to the backend..."}</h1>
      {failure && <button className="self-start underline" onClick={refresh}>Try again</button>}
    </main>
  );

  const { choices, me, services } = loaded;
  return (
    <AppProvider
      initialPersona={toRole(me.role)}
      initialWorkspaceId={me.workspace?.id.toString()}
      servicesFactory={() => services}
      demo={{
        choices,
        status: me.access_request?.status ?? "none",
        refresh,
        markApproved(identifier) {
          setLoaded({ ...loaded, choices: choices.map((p) =>
            p.identifier === identifier ? { ...p, role: "regular" } : p,
          ) });
        },
        select(identifier) {
          sessionStorage.setItem(selectionKey, identifier);
          refresh();
        },
      }}
    >
      {children}
    </AppProvider>
  );
}
