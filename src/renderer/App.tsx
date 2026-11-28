import React, { useEffect } from 'react';
import { getPosApi } from '../shared/ipcClient';
import { useAppStore } from './store/useAppStore';
import { ConfirmDialogModal } from './components/ConfirmDialogModal';
import { ToastContainer } from './components/ToastContainer';
import { PinLoginScreen } from './components/PinLoginScreen';
import { MainLayout } from './components/MainLayout';
import { PosScreen } from './screens/PosScreen';
import { InvoicesScreen } from './screens/InvoicesScreen';
import { InventoryScreen } from './screens/InventoryScreen';
import { CustomersScreen } from './screens/CustomersScreen';
import { SuppliersScreen } from './screens/SuppliersScreen';
import { ExpensesScreen } from './screens/ExpensesScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { SettingsScreen } from './screens/SettingsScreen';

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
      {!currentUser ? <PinLoginScreen /> : <MainLayout>{renderScreen()}</MainLayout>}
      <ConfirmDialogModal />
      <ToastContainer />
    </>
  );
};

export default App;
