import { create } from 'zustand';
import { APP_CONFIG } from '../../shared/constants';
import { getPosApi } from '../../shared/ipcClient';
import { Part, Shift, StoreSettings, User } from '../../shared/types';

export type NavTab =
  | 'pos'
  | 'invoices'
  | 'inventory'
  | 'customers'
  | 'suppliers'
  | 'expenses'
  | 'reports'
  | 'dashboard'
  | 'settings';

const THEME_STORAGE_KEY = `${APP_CONFIG.storagePrefix}theme`;

const INITIAL_SETTINGS: StoreSettings = {
  storeName: APP_CONFIG.defaultStoreName,
  storePhone: '0790000000',
  storeAddress: '',
  taxNumber: '',
  currency: APP_CONFIG.defaultCurrency,
  decimals: APP_CONFIG.defaultDecimals,
  receiptFooter: '',
  printerPaperWidth: '80mm',
  silentPrint: true,
  cashDrawerShortcut: 'F12',
  openingBalance: 0,
  theme: (localStorage.getItem(THEME_STORAGE_KEY) as 'light' | 'dark') || 'light',
  autoBackupEnabled: true,
  githubOwner: APP_CONFIG.githubOwner,
  githubRepo: APP_CONFIG.githubRepo,
};

interface AppState {
  currentUser: User | null;
  settings: StoreSettings;
  activeTab: NavTab;
  lowStockParts: Part[];
  activeShift: Shift | null;
  appVersion: string;
  isBootstrapped: boolean;
  needsSetup: boolean;
  hasUnsavedWork: boolean;

  setCurrentUser: (user: User | null) => void;
  updateCurrentUserProfile: (user: User) => void;
  setActiveTab: (tab: NavTab) => void;
  setNeedsSetup: (needs: boolean) => void;
  setHasUnsavedWork: (unsaved: boolean) => void;
  bootstrap: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  saveSettings: (partial: Partial<StoreSettings>) => Promise<void>;
  refreshLowStock: () => Promise<void>;
  refreshActiveShift: () => Promise<void>;
  toggleTheme: () => Promise<void>;
}

function applyThemeClass(theme: 'light' | 'dark'): void {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  currentUser: null,
  settings: INITIAL_SETTINGS,
  activeTab: 'pos',
  lowStockParts: [],
  activeShift: null,
  appVersion: '1.0.0',
  isBootstrapped: false,
  needsSetup: false,
  hasUnsavedWork: false,

  setNeedsSetup: (needs) => set({ needsSetup: needs }),
  setHasUnsavedWork: (unsaved) => set({ hasUnsavedWork: unsaved }),

  setCurrentUser: (user) => {
    set({ currentUser: user });
    if (user) {
      if (!user.permissions.pos && user.permissions.inventory) {
        set({ activeTab: 'inventory' });
      } else {
        set({ activeTab: 'pos' });
      }
    }
  },

  updateCurrentUserProfile: (user) => set({ currentUser: user }),

  setActiveTab: (tab) => set({ activeTab: tab }),

  bootstrap: async () => {
    const api = getPosApi();
    const [settings, lowStockParts, activeShift, version, needsSetup] = await Promise.all([
      api.invoke<StoreSettings>('settings:get'),
      api.invoke<Part[]>('parts:low-stock'),
      api.invoke<Shift | null>('shifts:active'),
      api.getVersion(),
      api.invoke<boolean>('auth:needs-setup'),
    ]);
    applyThemeClass(settings.theme);
    set({
      settings,
      lowStockParts,
      activeShift,
      appVersion: version,
      needsSetup,
      isBootstrapped: true,
    });
  },

  refreshSettings: async () => {
    const api = getPosApi();
    const settings = await api.invoke<StoreSettings>('settings:get');
    applyThemeClass(settings.theme);
    set({ settings });
  },

  saveSettings: async (partial) => {
    const api = getPosApi();
    const actor = get().currentUser?.name || 'النظام';
    const settings = await api.invoke<StoreSettings>('settings:save', partial, actor);
    applyThemeClass(settings.theme);
    set({ settings });
  },

  refreshLowStock: async () => {
    const api = getPosApi();
    const lowStockParts = await api.invoke<Part[]>('parts:low-stock');
    set({ lowStockParts });
  },

  refreshActiveShift: async () => {
    const api = getPosApi();
    const activeShift = await api.invoke<Shift | null>('shifts:active');
    set({ activeShift });
  },

  toggleTheme: async () => {
    const nextTheme = get().settings.theme === 'dark' ? 'light' : 'dark';
    await get().saveSettings({ theme: nextTheme });
  },
}));
