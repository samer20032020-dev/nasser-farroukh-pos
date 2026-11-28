import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import type { ManagerSyncStatus, UpdateProgressEvent } from '../shared/types';

const api = {
  invoke: <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => {
    return ipcRenderer.invoke(channel, ...args);
  },
  getVersion: (): Promise<string> => ipcRenderer.invoke('system:getAppVersion'),
  focusWindow: (): Promise<void> => ipcRenderer.invoke('app:focus-window'),
  onUpdateProgress: (callback: (event: UpdateProgressEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, data: UpdateProgressEvent) => callback(data);
    ipcRenderer.on('system:updateProgress', listener);
    return () => {
      ipcRenderer.removeListener('system:updateProgress', listener);
    };
  },
  onSyncStatus: (callback: (status: ManagerSyncStatus) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, data: ManagerSyncStatus) => callback(data);
    ipcRenderer.on('sync:status-changed', listener);
    return () => {
      ipcRenderer.removeListener('sync:status-changed', listener);
    };
  },
};

contextBridge.exposeInMainWorld('posApi', api);

export type PosBridgeApi = typeof api;
