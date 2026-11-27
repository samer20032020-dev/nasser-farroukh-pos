import { create } from 'zustand';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'primary';
}

interface ConfirmState {
  isOpen: boolean;
  options: ConfirmOptions | null;
  resolver: ((accepted: boolean) => void) | null;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  respond: (accepted: boolean) => void;
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  isOpen: false,
  options: null,
  resolver: null,

  confirm: (options) => {
    return new Promise<boolean>((resolve) => {
      const existing = get().resolver;
      if (existing) existing(false);
      set({
        isOpen: true,
        options,
        resolver: resolve,
      });
    });
  },

  respond: (accepted) => {
    const resolver = get().resolver;
    set({ isOpen: false, options: null, resolver: null });
    if (resolver) resolver(accepted);
  },
}));
