import { BrowserRouter } from "react-router-dom";
import { AppProvider } from "./services/AppProvider";
import { DevIdentityRoot } from "./services/api/DevIdentityRoot";
import { AppRoutes } from "./AppRoutes";

function App() {
  const mode = import.meta.env.VITE_AYDA_SERVICE_MODE ?? "api";
  if (mode !== "mock" && (!import.meta.env.DEV || mode !== "api")) {
    return <main className="mx-auto max-w-xl p-8">Sign-in is unavailable. V1 persona selection is for local development only.</main>;
  }
  const Provider = mode === "mock" ? AppProvider : DevIdentityRoot;
  return (
    <BrowserRouter>
      <Provider>
        <AppRoutes />
      </Provider>
    </BrowserRouter>
  );
}

export default App;
