import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { AssetDetail } from './pages/AssetDetail';
import { AuditPage } from './pages/Audit';
import { Lookup } from './pages/Lookup';
import { RegisterPage } from './pages/Register';
import { Settings } from './pages/Settings';
import { SyncIssues } from './pages/SyncIssues';
import { WorkOrders } from './pages/WorkOrders';

const NAV: NavItem[] = [
  { to: '/', label: 'Assets' },
  { to: '/work', label: 'Work orders' },
  { to: '/audit', label: 'Audit' },
  { to: '/register', label: 'Register' },
  { to: '/sync', label: 'Sync' },
  { to: '/settings', label: 'Settings' },
];

export function App() {
  return (
    <Layout title="AssetReg" nav={NAV}>
      <Routes>
        <Route path="/" element={<Lookup />} />
        <Route path="/assets/:id" element={<AssetDetail />} />
        <Route path="/work" element={<WorkOrders />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/sync" element={<SyncIssues />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
