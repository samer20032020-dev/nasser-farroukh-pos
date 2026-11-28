import { create } from 'zustand';
import { formatUserError } from '../../shared/errorFormat';
import { getPosApi } from '../../shared/ipcClient';
import { UpdateProgressEvent, UpdateStatusInfo } from '../../shared/types';
import { useAppStore } from './useAppStore';
import { useConfirmStore } from './useConfirmStore';
import { useToastStore } from './useToastStore';

export type UpdateFlowStatus = 'idle' | 'checking' | 'up_to_date' | 'downloading' | 'ready' | 'error';

interface UpdateState {
  status: UpdateFlowStatus;
  progress: number;
  progressStage: UpdateProgressEvent['stage'] | null;
  info: UpdateStatusInfo | null;
  errorMessage: string | null;

  checkAndAutoDownload: (silent?: boolean) => Promise<void>;
  applyAndRestart: () => Promise<void>;
}

let inFlightPromise: Promise<void> | null = null;

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: 'idle',
  progress: 0,
  progressStage: null,
  info: null,
  errorMessage: null,

  checkAndAutoDownload: async (silent = true) => {
    if (inFlightPromise) return inFlightPromise;
    const currentStatus = get().status;
    if (currentStatus === 'downloading' || currentStatus === 'ready') return;

    const run = (async () => {
      const api = getPosApi();
      const { showToast } = useToastStore.getState();

      set({ status: 'checking', errorMessage: null });

      let unsub: (() => void) | null = null;
      try {
        const info = await api.invoke<UpdateStatusInfo>('system:checkGithubUpdate');
        set({ info });

        if (info.error) {
          const cleanErr = formatUserError(info.error, 'تعذر التحقق من التحديثات');
          set({ status: 'error', errorMessage: cleanErr });
          if (!silent) showToast(cleanErr, 'warning');
          return;
        }

        if (!info.hasUpdate || !info.latestVersion) {
          set({ status: 'up_to_date', progress: 0 });
          if (!silent) showToast('أنت تستخدم أحدث إصدار من النظام', 'success');
          return;
        }

        set({ status: 'downloading', progress: 0, progressStage: 'downloading' });
        if (!silent) {
          showToast(`جاري تنزيل التحديث v${info.latestVersion} في الخلفية...`, 'info');
        }

        unsub = api.onUpdateProgress((ev) => {
          if (ev.stage === 'downloading') {
            set({ status: 'downloading', progress: ev.percent, progressStage: 'downloading' });
          } else if (ev.stage === 'verifying') {
            set({ status: 'downloading', progress: 100, progressStage: 'verifying' });
          } else if (ev.stage === 'ready') {
            set({ status: 'ready', progress: 100, progressStage: 'ready' });
          }
        });

        await api.invoke('system:downloadUpdate', {
          version: info.latestVersion,
          bundleDownloadUrl: info.bundleDownloadUrl,
          downloadUrl: info.downloadUrl,
        });

        set({ status: 'ready', progress: 100, progressStage: 'ready' });
        showToast(`تحديث v${info.latestVersion} جاهز للتطبيق بضغطة واحدة`, 'success', 6000);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'فشل تنزيل التحديث';
        set({ status: 'error', errorMessage: msg });
        if (!silent) showToast(msg, 'error');
      } finally {
        if (unsub) unsub();
        inFlightPromise = null;
      }
    })();

    inFlightPromise = run;
    return run;
  },

  applyAndRestart: async () => {
    const { hasUnsavedWork } = useAppStore.getState();
    const { confirm } = useConfirmStore.getState();
    const { showToast } = useToastStore.getState();

    if (hasUnsavedWork) {
      const proceed = await confirm({
        title: 'تأكيد إعادة التشغيل لتطبيق التحديث',
        message:
          'توجد أصناف مفتوحة داخل سلة المبيعات لم تُحفظ كفاتورة بعد.\nهل تريد تطبيق التحديث وإعادة تشغيل البرنامج الآن؟',
        confirmText: 'تطبيق التحديث الآن',
        cancelText: 'البقاء وحفظ الفاتورة',
        variant: 'warning',
      });
      if (!proceed) return;
    }

    try {
      await getPosApi().invoke('system:installUpdateAndRestart');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تطبيق التحديث', 'error');
    }
  },
}));
