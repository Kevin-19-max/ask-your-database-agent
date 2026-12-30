import { BrowserRouter } from "react-router-dom";
import { AppProvider } from "./services/AppProvider";
import { AppRoutes } from "./AppRoutes";

function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  );
}

export default App;
