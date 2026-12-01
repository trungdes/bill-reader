import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthProvider, RequireAuth } from "./auth/AuthProvider.tsx";
import { Layout } from "./components/Layout.tsx";
import { AuthPage } from "./pages/AuthPage.tsx";
import { BillDetailPage } from "./pages/BillDetailPage.tsx";
import { BillsPage } from "./pages/BillsPage.tsx";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route path="/bills" element={<BillsPage />} />
            <Route path="/bills/:id" element={<BillDetailPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/bills" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
