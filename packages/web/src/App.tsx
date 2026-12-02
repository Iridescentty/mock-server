import { StoreProvider } from "./state/store.tsx";
import { Workbench } from "./components/shell/Workbench.tsx";
import { SharePage } from "./components/docs/SharePage.tsx";
import { isSharePath } from "./route.ts";

export function App() {
  if (isSharePath(location.pathname)) return <SharePage />;
  return (
    <StoreProvider>
      <Workbench />
    </StoreProvider>
  );
}
