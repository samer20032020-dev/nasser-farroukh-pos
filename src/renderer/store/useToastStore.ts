import { create } from 'zustand';
import { formatUserError, stripTechnicalErrorWrappers } from '../../shared/errorFormat';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastState {
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType, durationMs?: number) => void;
  dismissToast: (id: string) => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  showToast: (message, type = 'info', durationMs = 3500) => {
    const cleanMessage =
      type === 'error'
        ? formatUserError(message, 'تعذر إتمام العملية، يرجى المحاولة مرة أخرى')
        : /invoking remote method|^error:/i.test(message)
          ? stripTechnicalErrorWrappers(message) || message
          : message;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set({ toasts: [...get().toasts, { id, type, message: cleanMessage }] });
    if (durationMs > 0) {
      setTimeout(() => {
        get().dismissToast(id);
      }, durationMs);
    }
  },
  dismissToast: (id) => {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));
