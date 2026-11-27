import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';
import { APP_CONFIG } from '../../shared/constants';
import { UpdateStatusInfo } from '../../shared/types';

export const TPKG_MAGIC = 'TPKG1';

export interface TpkgFileEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface TpkgManifest {
  format: 'TPKG1';
  version: string;
  builtAt: string;
  files: TpkgFileEntry[];
}

export interface DownloadProgress {
  percent: number;
  transferredBytes: number;
  totalBytes: number;
}

export function compareVersions(a: string, b: string): number {
  const cleanA = String(a || '')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const cleanB = String(b || '')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(cleanA.length, cleanB.length, 3);
  for (let i = 0; i < len; i += 1) {
    const diff = (cleanA[i] || 0) - (cleanB[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function fetchJson<T>(url: string, redirectsLeft = 6): Promise<T> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('http://') ? http : https;
    const req = client.get(
      url,
      {
        headers: {
          'User-Agent': 'NasserFarroukhPOS-Updater',
          Accept: 'application/vnd.github+json',
        },
        timeout: 15000,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (redirectsLeft <= 0) {
            reject(new Error('تم تجاوز الحد الأقصى للتحويلات'));
            return;
          }
          fetchJson<T>(res.headers.location, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        if (!res.statusCode || res.statusCode >= 400) {
          const err = new Error(`HTTP ${res.statusCode || 'ERR'}`) as Error & { statusCode?: number };
          err.statusCode = res.statusCode;
          reject(err);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body) as T);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال بالخادم')));
  });
}

export async function checkLatestGitHubRelease(
  repo: string,
  currentVersion: string,
  fallbackNotes = ''
): Promise<UpdateStatusInfo> {
  try {
    const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
    const release = await fetchJson<{
      tag_name?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name: string; browser_download_url: string; size?: number }>;
    }>(apiUrl);

    const latestVersion = (release.tag_name || '').replace(/^v/i, '').trim() || currentVersion;
    const assets = release.assets || [];

    const bundleAsset =
      assets.find((a) => a.name === APP_CONFIG.tpkgAssetName) ||
      assets.find((a) => a.name.endsWith('.tpkg'));

    const installerAsset =
      assets.find((a) => a.name === APP_CONFIG.installerAssetName) ||
      assets.find((a) => a.name.endsWith('-Setup.exe')) ||
      assets.find((a) => a.name.endsWith('.exe') && !a.name.includes('Portable'));

    const isNewer = compareVersions(latestVersion, currentVersion) > 0;
    const hasUploadedAsset = Boolean(bundleAsset || installerAsset);
    const hasUpdate = isNewer && hasUploadedAsset;

    return {
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseNotes: (release.body || '').trim() || fallbackNotes,
      publishedAt: release.published_at,
      bundleDownloadUrl: bundleAsset?.browser_download_url,
      bundleSize: bundleAsset?.size,
      downloadUrl: installerAsset?.browser_download_url,
      installerSize: installerAsset?.size,
    };
  } catch (err) {
    const statusErr = err as Error & { statusCode?: number };
    if (statusErr.statusCode === 404) {
      try {
        await fetchJson(`https://api.github.com/repos/${repo}`);
        // Repository exists and is public, simply no GitHub Release published yet
        return {
          currentVersion,
          latestVersion: currentVersion,
          hasUpdate: false,
        };
      } catch {
        return {
          currentVersion,
          hasUpdate: false,
          error: `المستودع (${repo}) غير موجود على GitHub أو خاص، أو لم يُنشر أي إصدار (Release) بعد.`,
        };
      }
    }
    return {
      currentVersion,
      hasUpdate: false,
      error: err instanceof Error ? err.message : 'تعذر التحقق من التحديثات',
    };
  }
}

export function downloadFileWithProgress(
  url: string,
  destPath: string,
  onProgress?: (progress: DownloadProgress) => void,
  redirectsLeft = 6
): Promise<string> {
  return new Promise((resolve, reject) => {
    const dir = path.dirname(destPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const tmpPath = `${destPath}.tmp`;
    const client = url.startsWith('http://') ? http : https;
    const req = client.get(
      url,
      {
        headers: { 'User-Agent': 'NasserFarroukhPOS-Updater' },
        timeout: 60000,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('تم تجاوز الحد الأقصى للتحويلات أثناء التنزيل'));
            return;
          }
          downloadFileWithProgress(res.headers.location, destPath, onProgress, redirectsLeft - 1).then(
            resolve,
            reject
          );
          return;
        }

        if (!res.statusCode || res.statusCode >= 400) {
          res.resume();
          reject(new Error(`فشل التنزيل: HTTP ${res.statusCode || 'ERR'}`));
          return;
        }

        const totalBytes = Number(res.headers['content-length'] || 0);
        let transferredBytes = 0;
        let lastEmit = 0;

        const fileStream = fs.createWriteStream(tmpPath);
        const cleanupTmp = () => {
          try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          } catch {
            // ignore
          }
        };

        res.on('data', (chunk: Buffer) => {
          transferredBytes += chunk.length;
          const now = Date.now();
          if (onProgress && (now - lastEmit >= 100 || (totalBytes > 0 && transferredBytes >= totalBytes))) {
            lastEmit = now;
            const percent =
              totalBytes > 0 ? Math.min(100, Math.round((transferredBytes / totalBytes) * 100)) : 0;
            onProgress({ percent, transferredBytes, totalBytes });
          }
        });

        res.on('error', (err) => {
          fileStream.close(() => {
            cleanupTmp();
            reject(err);
          });
        });

        fileStream.on('error', (err) => {
          cleanupTmp();
          reject(err);
        });

        fileStream.on('finish', () => {
          fileStream.close(() => {
            try {
              if (fs.existsSync(destPath)) {
                fs.unlinkSync(destPath);
              }
              fs.renameSync(tmpPath, destPath);
              onProgress?.({
                percent: 100,
                transferredBytes,
                totalBytes: totalBytes || transferredBytes,
              });
              resolve(destPath);
            } catch (renameErr) {
              cleanupTmp();
              reject(renameErr);
            }
          });
        });

        res.pipe(fileStream);
      }
    );

    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة تحميل التحديث')));
  });
}

function validateSafeRelativeBundlePath(relPath: string): string {
  const normalized = String(relPath || '').replace(/\\/g, '/').trim();
  if (!normalized) {
    throw new Error('مسار ملف فارغ داخل حزمة التحديث');
  }
  if (
    normalized.startsWith('/') ||
    normalized.includes('..') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.includes('\0')
  ) {
    throw new Error(`مسار غير آمن مرفوض: ${relPath}`);
  }
  if (!normalized.startsWith('dist/') && !normalized.startsWith('dist-electron/')) {
    throw new Error(`مسار خارج النطاق المسموح (dist/ و dist-electron/): ${relPath}`);
  }
  return normalized;
}

export function extractAndVerifyTpkg(
  tpkgPath: string,
  stagingDir: string,
  expectedVersion: string
): TpkgManifest {
  if (!fs.existsSync(tpkgPath)) {
    throw new Error('ملف الحزمة المضغوط غير موجود');
  }

  const compressed = fs.readFileSync(tpkgPath);
  const raw = zlib.gunzipSync(compressed);

  if (raw.length < 9) {
    throw new Error('حزمة التحديث تالفة (حجم أصغر من الترويسة)');
  }

  const magic = raw.subarray(0, 5).toString('ascii');
  if (magic !== TPKG_MAGIC) {
    throw new Error(`ترويسة حزمة التحديث غير صالحة: ${magic}`);
  }

  const metaLen = raw.readUInt32BE(5);
  const payloadStart = 9 + metaLen;
  if (metaLen <= 0 || payloadStart > raw.length) {
    throw new Error('بيانات الحزمة الوصفية (metadata) غير صالحة');
  }

  const manifest = JSON.parse(raw.subarray(9, payloadStart).toString('utf8')) as TpkgManifest;
  const cleanExpected = expectedVersion.replace(/^v/i, '').trim();
  const cleanActual = String(manifest.version || '').replace(/^v/i, '').trim();

  if (!cleanActual || compareVersions(cleanActual, cleanExpected) !== 0) {
    throw new Error(`إصدار الحزمة (${cleanActual}) لا يطابق الإصدار المطلوب (${cleanExpected})`);
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('الحزمة لا تحتوي على ملفات');
  }

  // Prepare clean staging temp directory before swapping into stagingDir
  const tempExtractDir = `${stagingDir}.extracting`;
  if (fs.existsSync(tempExtractDir)) {
    fs.rmSync(tempExtractDir, { recursive: true, force: true });
  }
  fs.mkdirSync(tempExtractDir, { recursive: true });

  try {
    let offset = payloadStart;
    for (const fileEntry of manifest.files) {
      const safeRel = validateSafeRelativeBundlePath(fileEntry.path);
      const size = Number(fileEntry.size);
      if (!Number.isFinite(size) || size < 0 || offset + size > raw.length) {
        throw new Error(`بيانات الملف مبتورة داخل الحزمة: ${safeRel}`);
      }

      const fileBytes = raw.subarray(offset, offset + size);
      offset += size;

      const actualSha = crypto.createHash('sha256').update(fileBytes).digest('hex');
      if (actualSha !== fileEntry.sha256) {
        throw new Error(`فشل التحقق من SHA-256 للملف: ${safeRel}`);
      }

      const destFile = path.resolve(tempExtractDir, safeRel);
      const normalizedRoot = path.resolve(tempExtractDir) + path.sep;
      if (!destFile.startsWith(normalizedRoot)) {
        throw new Error(`تجاوز المسار المسموح: ${safeRel}`);
      }

      fs.mkdirSync(path.dirname(destFile), { recursive: true });
      fs.writeFileSync(destFile, fileBytes);
    }

    const indexHtml = path.join(tempExtractDir, 'dist', 'index.html');
    const mainJs = path.join(tempExtractDir, 'dist-electron', 'main', 'main.js');
    if (!fs.existsSync(indexHtml) || !fs.existsSync(mainJs)) {
      throw new Error('الحزمة تفتقد الملفات الأساسية (dist/index.html أو dist-electron/main/main.js)');
    }

    fs.writeFileSync(path.join(tempExtractDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

    if (fs.existsSync(stagingDir)) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }
    fs.renameSync(tempExtractDir, stagingDir);
    return manifest;
  } catch (err) {
    if (fs.existsSync(tempExtractDir)) {
      fs.rmSync(tempExtractDir, { recursive: true, force: true });
    }
    throw err;
  }
}

export function isStagingReadyForVersion(stagingDir: string, expectedVersion: string): boolean {
  try {
    const manifestPath = path.join(stagingDir, 'manifest.json');
    const indexHtml = path.join(stagingDir, 'dist', 'index.html');
    const mainJs = path.join(stagingDir, 'dist-electron', 'main', 'main.js');
    if (!fs.existsSync(manifestPath) || !fs.existsSync(indexHtml) || !fs.existsSync(mainJs)) {
      return false;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as TpkgManifest;
    return compareVersions(manifest.version, expectedVersion) === 0;
  } catch {
    return false;
  }
}

export function promoteStagingToLive(userDataDir: string): void {
  const stagingDir = path.join(userDataDir, 'live-update-staging');
  const liveDir = path.join(userDataDir, 'live-update');
  const prevDir = path.join(userDataDir, 'live-update-prev');

  if (!fs.existsSync(path.join(stagingDir, 'manifest.json'))) {
    throw new Error('مجلد التحديث المرحلي غير جاهز');
  }

  if (fs.existsSync(prevDir)) {
    fs.rmSync(prevDir, { recursive: true, force: true });
  }

  let movedExistingToPrev = false;
  if (fs.existsSync(liveDir)) {
    fs.renameSync(liveDir, prevDir);
    movedExistingToPrev = true;
  }

  try {
    fs.renameSync(stagingDir, liveDir);
  } catch (err) {
    // Immediate rollback if promoting staging fails
    if (movedExistingToPrev && fs.existsSync(prevDir) && !fs.existsSync(liveDir)) {
      try {
        fs.renameSync(prevDir, liveDir);
      } catch {
        // ignore rollback failure
      }
    }
    throw err;
  }

  if (movedExistingToPrev && fs.existsSync(prevDir)) {
    try {
      fs.rmSync(prevDir, { recursive: true, force: true });
    } catch {
      // non-fatal cleanup failure
    }
  }
}
