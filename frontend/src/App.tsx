import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthProvider, RequireAuth } from "./auth/AuthProvider.tsx";
import { Layout } from "./components/Layout.tsx";
import { AuthPage } from "./pages/AuthPage.tsx";
import { BillDetailPage } from "./pages/BillDetailPage.tsx";
import { BillFormPage } from "./pages/BillFormPage.tsx";
import { BillsPage } from "./pages/BillsPage.tsx";
import { DashboardPage } from "./pages/DashboardPage.tsx";
import { UploadPage } from "./pages/UploadPage.tsx";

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
            <Route path="/bills/new" element={<BillFormPage mode="new" />} />
            <Route path="/bills/:id" element={<BillDetailPage />} />
            <Route path="/bills/:id/review" element={<BillFormPage mode="review" />} />
            <Route path="/bills/:id/edit" element={<BillFormPage mode="edit" />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/bills" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
