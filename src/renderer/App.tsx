import React, { Suspense, lazy, useEffect } from 'react';
import { getPosApi } from '../shared/ipcClient';
import { useAppStore } from './store/useAppStore';
import { ConfirmDialogModal } from './components/ConfirmDialogModal';
import { ToastContainer } from './components/ToastContainer';
import { PinLoginScreen } from './components/PinLoginScreen';
import { MainLayout } from './components/MainLayout';

const PosScreen = lazy(() => import('./screens/PosScreen').then((m) => ({ default: m.PosScreen })));
const InvoicesScreen = lazy(() => import('./screens/InvoicesScreen').then((m) => ({ default: m.InvoicesScreen })));
const InventoryScreen = lazy(() => import('./screens/InventoryScreen').then((m) => ({ default: m.InventoryScreen })));
const CustomersScreen = lazy(() => import('./screens/CustomersScreen').then((m) => ({ default: m.CustomersScreen })));
const SuppliersScreen = lazy(() => import('./screens/SuppliersScreen').then((m) => ({ default: m.SuppliersScreen })));
const ExpensesScreen = lazy(() => import('./screens/ExpensesScreen').then((m) => ({ default: m.ExpensesScreen })));
const ReportsScreen = lazy(() => import('./screens/ReportsScreen').then((m) => ({ default: m.ReportsScreen })));
const DashboardScreen = lazy(() => import('./screens/DashboardScreen').then((m) => ({ default: m.DashboardScreen })));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));

const ScreenFallback: React.FC = () => (
  <div className="h-full flex items-center justify-center text-slate-400 text-xs font-semibold">
    جاري تحميل الشاشة...
  </div>
);

export const App: React.FC = () => {
  const { isBootstrapped, currentUser, activeTab, bootstrap } = useAppStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Immediately sync pending day changes when the store PC connects to the internet
  useEffect(() => {
    const onOnline = () => {
      void getPosApi()
        .invoke('sync:trigger-now', true)
        .catch(() => {});
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const renderScreen = () => {
    switch (activeTab) {
      case 'pos':
        return <PosScreen />;
      case 'invoices':
        return <InvoicesScreen />;
      case 'inventory':
        return <InventoryScreen />;
      case 'customers':
        return <CustomersScreen />;
      case 'suppliers':
        return <SuppliersScreen />;
      case 'expenses':
        return <ExpensesScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'dashboard':
        return <DashboardScreen />;
      case 'settings':
        return <SettingsScreen />;
      default:
        return <PosScreen />;
    }
  };

  if (!isBootstrapped) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-950 text-white text-sm font-bold">
        جاري تهيئة نظام ناصر فروخ لقطع غيار السيارات...
      </div>
    );
  }

  return (
    <>
      {!currentUser ? (
        <PinLoginScreen />
      ) : (
        <MainLayout>
          <Suspense fallback={<ScreenFallback />}>{renderScreen()}</Suspense>
        </MainLayout>
      )}
      <ConfirmDialogModal />
      <ToastContainer />
    </>
  );
};

export default App;
