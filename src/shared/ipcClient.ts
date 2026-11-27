import type { PosBridgeApi } from '../main/preload';

declare global {
  interface Window {
    posApi?: PosBridgeApi;
  }
}

export function getPosApi(): PosBridgeApi {
  if (!window.posApi) {
    throw new Error('واجهة Electron IPC غير متوفرة. تأكد من تشغيل التطبيق داخل Electron.');
  }
  return window.posApi;
}
