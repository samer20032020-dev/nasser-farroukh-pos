import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { DatabaseManager } from '../database/db';
import { BackupEntry } from '../../shared/types';
import { toLocalDateString } from '../../shared/dateUtils';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const INITIAL_DELAY_MS = 30 * 1000;
const MAX_AUTO_BACKUPS = 30;

export class BackupService {
  private readonly db: DatabaseManager;
  private readonly backupDir: string;
  private readonly wasmPath?: string;
  private startupTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;

  constructor(db: DatabaseManager, backupDir: string, wasmPath?: string) {
    this.db = db;
    this.backupDir = backupDir;
    this.wasmPath = wasmPath;
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
    }
  }

  public startAutoBackupScheduler(): void {
    this.stopScheduler();

    this.startupTimer = setTimeout(() => {
      void this.runAutoBackupIfDue();
      this.intervalTimer = setInterval(() => {
        void this.runAutoBackupIfDue();
      }, ONE_HOUR_MS);
      this.intervalTimer.unref();
    }, INITIAL_DELAY_MS);
    this.startupTimer.unref();
  }

  public stopScheduler(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  public async runAutoBackupIfDue(force = false): Promise<BackupEntry | null> {
    const settings = this.db.getAllSettings();
    if (!force && !settings.autoBackupEnabled) {
      return null;
    }

    const lastStr = this.db.getSetting('lastAutoBackupAt');
    if (!force && lastStr) {
      const lastMs = Date.parse(lastStr);
      if (Number.isFinite(lastMs) && Date.now() - lastMs < TWENTY_FOUR_HOURS_MS) {
        return null;
      }
    }

    const entry = await this.createCompressedAutoBackup();
    this.db.setSetting('lastAutoBackupAt', new Date().toISOString(), true);
    this.pruneOldAutoBackups();
    return entry;
  }

  public async createCompressedAutoBackup(): Promise<BackupEntry> {
    this.db.save();
    const rawBuffer = fs.readFileSync(this.db.dbPath);
    const compressed = await gzipAsync(rawBuffer, { level: 6 });

    const now = new Date();
    const stamp = `${toLocalDateString(now)}_${String(now.getHours()).padStart(2, '0')}-${String(
      now.getMinutes()
    ).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
    const filename = `auto-backup-${stamp}.sqlite.gz`;
    const fullPath = path.join(this.backupDir, filename);
    const tmpPath = `${fullPath}.tmp`;

    await fs.promises.writeFile(tmpPath, compressed);
    await fs.promises.rename(tmpPath, fullPath);

    const stat = await fs.promises.stat(fullPath);
    return {
      filename,
      fullPath,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
      isAuto: true,
      isCompressed: true,
    };
  }

  public createManualBackup(destinationPath: string): BackupEntry {
    this.db.save();
    const rawBuffer = fs.readFileSync(this.db.dbPath);
    const dir = path.dirname(destinationPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${destinationPath}.tmp`;
    fs.writeFileSync(tmpPath, rawBuffer);
    fs.renameSync(tmpPath, destinationPath);
    const stat = fs.statSync(destinationPath);
    return {
      filename: path.basename(destinationPath),
      fullPath: destinationPath,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
      isAuto: false,
      isCompressed: false,
    };
  }

  public listBackups(): BackupEntry[] {
    if (!fs.existsSync(this.backupDir)) return [];
    const files = fs.readdirSync(this.backupDir);
    const entries: BackupEntry[] = [];
    for (const filename of files) {
      if (!filename.endsWith('.sqlite') && !filename.endsWith('.sqlite.gz') && !filename.endsWith('.db')) {
        continue;
      }
      const fullPath = path.join(this.backupDir, filename);
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      entries.push({
        filename,
        fullPath,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        isAuto: filename.startsWith('auto-backup-'),
        isCompressed: filename.endsWith('.gz'),
      });
    }
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public pruneOldAutoBackups(keepCount = MAX_AUTO_BACKUPS): number {
    const autoBackups = this.listBackups().filter((b) => b.isAuto);
    let deleted = 0;
    if (autoBackups.length <= keepCount) return 0;
    const toDelete = autoBackups.slice(keepCount);
    for (const item of toDelete) {
      try {
        fs.unlinkSync(item.fullPath);
        deleted += 1;
      } catch {
        // ignore deletion failure
      }
    }
    return deleted;
  }

  public async restoreBackup(sourcePath: string): Promise<void> {
    if (!fs.existsSync(sourcePath)) {
      throw new Error('ملف النسخة الاحتياطية غير موجود');
    }
    const raw = await fs.promises.readFile(sourcePath);
    const sqliteBuffer = sourcePath.endsWith('.gz') ? await gunzipAsync(raw) : raw;

    const valid = await DatabaseManager.verifySqliteFile(sqliteBuffer, this.wasmPath);
    if (!valid) {
      throw new Error('فشل التحقق من سلامة قاعدة البيانات (PRAGMA quick_check)');
    }

    // Save a safety backup before replacing
    await this.createCompressedAutoBackup();
    await this.db.replaceFromBuffer(sqliteBuffer);
  }
}
