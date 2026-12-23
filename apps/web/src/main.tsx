import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Outlet, Route, Routes } from "react-router";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import { NewPipelinePage } from "./pages/NewPipelinePage.tsx";
import { PipelinePage } from "./pages/PipelinePage.tsx";
import { PipelinesPage } from "./pages/PipelinesPage.tsx";
import { RunPage } from "./pages/RunPage.tsx";
import { useLiveUpdates } from "./useLiveUpdates.ts";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

function Layout() {
  const connected = useLiveUpdates();
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          Pipelines
        </Link>
        <span className="connection" data-connected={connected} role="status">
          {connected ? "Live" : "Reconnecting…"}
        </span>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}

function NotFound() {
  return (
    <div className="notice">
      <p>This page does not exist.</p>
      <Link to="/">Back to pipelines</Link>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<PipelinesPage />} />
            <Route path="pipelines/new" element={<NewPipelinePage />} />
            <Route path="pipelines/:id" element={<PipelinePage />} />
            <Route path="runs/:id" element={<RunPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
