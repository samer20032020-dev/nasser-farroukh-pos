import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { app } from 'electron';
import { APP_CONFIG } from '../shared/constants';

// Performance & stability flags for low-spec shop PCs (4GB RAM / integrated GPU)
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=256');
app.commandLine.appendSwitch('disable-site-isolation-trials');
app.setAppUserModelId(APP_CONFIG.appId);

function compareVersions(a: string, b: string): number {
  const cleanA = String(a || '').replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const cleanB = String(b || '').replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(cleanA.length, cleanB.length, 3);
  for (let i = 0; i < len; i += 1) {
    const diff = (cleanA[i] || 0) - (cleanB[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

let modulePatched = false;
function patchModuleResolveForAsar(liveDir: string): void {
  if (modulePatched) return;
  modulePatched = true;

  const modInternal = Module as unknown as {
    _resolveFilename: (
      request: string,
      parent: NodeModule | undefined,
      isMain: boolean,
      options?: unknown
    ) => string;
  };
  const originalResolve = modInternal._resolveFilename;
  const asarNodeModules = path.join(app.getAppPath(), 'node_modules');
  const normalizedLiveDir = path.resolve(liveDir).toLowerCase();

  modInternal._resolveFilename = function patchedResolve(request, parent, isMain, options) {
    try {
      return originalResolve.call(this, request, parent, isMain, options);
    } catch (err) {
      const parentFile = parent?.filename ? path.resolve(parent.filename).toLowerCase() : '';
      const isFromLiveDir = parentFile.startsWith(normalizedLiveDir);
      const isBareModule = !request.startsWith('.') && !path.isAbsolute(request);

      if (isFromLiveDir && isBareModule) {
        try {
          const fallbackPaths = [asarNodeModules];
          const nextOptions =
            options && typeof options === 'object'
              ? { ...(options as Record<string, unknown>), paths: fallbackPaths }
              : { paths: fallbackPaths };
          return originalResolve.call(this, request, parent, isMain, nextOptions);
        } catch {
          // fall through to original error
        }
      }
      throw err;
    }
  };
}

function safeRemoveDir(dirPath: string): void {
  try {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup error
  }
}

function bootBundledMain(): void {
  delete process.env.APP_LIVE_VERSION;
  delete process.env.APP_LIVE_DIR;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./main.js');
}

function tryBootLiveUpdate(): boolean {
  if (!app.isPackaged || process.env.ELECTRON_IS_DEV === '1') {
    return false;
  }

  const liveDir = path.join(app.getPath('userData'), 'live-update');
  const manifestPath = path.join(liveDir, 'manifest.json');

  if (!fs.existsSync(manifestPath)) {
    return false;
  }

  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { version?: string };
    const installedVersion = app.getVersion();

    if (!manifest.version || compareVersions(manifest.version, installedVersion) <= 0) {
      safeRemoveDir(liveDir);
      return false;
    }

    const liveMainPath = path.join(liveDir, 'dist-electron', 'main', 'main.js');
    const liveIndexPath = path.join(liveDir, 'dist', 'index.html');

    if (!fs.existsSync(liveMainPath) || !fs.existsSync(liveIndexPath)) {
      safeRemoveDir(liveDir);
      return false;
    }

    patchModuleResolveForAsar(liveDir);
    process.env.APP_LIVE_VERSION = manifest.version;
    process.env.APP_LIVE_DIR = liveDir;

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require(liveMainPath);
    return true;
  } catch (err) {
    console.error('Live update boot failed, rolling back to bundled main:', err);
    safeRemoveDir(liveDir);
    return false;
  }
}

if (!tryBootLiveUpdate()) {
  bootBundledMain();
}
