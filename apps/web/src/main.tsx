import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import AppLayout from "~/components/layout/AppLayout";
import { UserProvider } from "~/lib/user";
import { ToastProvider } from "~/lib/toast";
import Dashboard from "~/pages/Dashboard";
import Payments from "~/pages/Payments";
import PaymentDetail from "~/pages/PaymentDetail";
import NewPayment from "~/pages/NewPayment";
import Recon from "~/pages/Recon";
import Atm from "~/pages/Atm";
import NotFound from "~/pages/NotFound";

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, refetchOnWindowFocus: false, retry: 1 } } });

const router = createBrowserRouter([
  {
    path: "/",
    Component: AppLayout,
    children: [
      { index: true, Component: Dashboard },
      { path: "payments", Component: Payments },
      { path: "payments/new", Component: NewPayment },
      { path: "payments/:id", Component: PaymentDetail },
      { path: "recon", Component: Recon },
      { path: "atm", Component: Atm },
      { path: "*", Component: NotFound },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <UserProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </UserProvider>
    </QueryClientProvider>
  </StrictMode>,
);
