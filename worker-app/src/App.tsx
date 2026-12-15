import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router';
import { BOTTOM_NAV_SPACE, BottomNav } from './components/layout/BottomNav';
import { AuthProvider } from './features/auth/AuthContext';
import { RequireAuth } from './features/auth/RequireAuth';
import { ChecklistProvider } from './features/checklist/ChecklistContext';
import { SyncProvider } from './features/sync/SyncContext';
import { DashboardPage } from './pages/DashboardPage';
import { HistoryPage } from './pages/HistoryPage';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';

/** Everything behind login shares one checklist + sync state and the bottom navigation. */
function SignedInLayout() {
  return (
    <RequireAuth>
      <ChecklistProvider>
        <SyncProvider>
          <div className={BOTTOM_NAV_SPACE}>
            <Outlet />
          </div>
          <BottomNav />
        </SyncProvider>
      </ChecklistProvider>
    </RequireAuth>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          {/* Layout route: providers stay mounted while moving between signed-in screens. */}
          <Route element={<SignedInLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/tasks" element={<PlaceholderPage title="My Tasks" />} />
            <Route path="/submissions" element={<HistoryPage />} />
            <Route path="/profile" element={<PlaceholderPage title="Profile" />} />
            {/* Old link from v1. */}
            <Route path="/history" element={<Navigate to="/submissions" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
