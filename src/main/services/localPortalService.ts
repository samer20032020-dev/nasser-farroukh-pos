import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { LocalPortalStatus } from '../../shared/types';
import { DatabaseManager } from '../database/db';
import { buildManagerSnapshot } from './managerSyncService';

const DEFAULT_PORT = 4789;

export function resolvePortalDir(): string {
  const liveDir = process.env.APP_LIVE_DIR;
  const candidates = [
    liveDir ? path.join(liveDir, 'dist', 'portal') : '',
    path.join(__dirname, '..', '..', 'dist', 'portal'),
    path.join(process.cwd(), 'dist', 'portal'),
    path.join(process.cwd(), 'docs'),
  ];
  const found = candidates.find((p) => Boolean(p) && fs.existsSync(path.join(p, 'index.html')));
  if (!found) {
    throw new Error('ملفات بوابة الهاتف غير موجودة في مجلد التطبيق');
  }
  return found;
}

export function getLanIpAddresses(): string[] {
  const nets = os.networkInterfaces();
  const preferred: string[] = [];
  const fallback: string[] = [];

  for (const [ifName, entries] of Object.entries(nets)) {
    if (!entries) continue;
    const isVirtual = /vethernet|virtualbox|vmware|hyper-v|wsl|loopback|docker/i.test(ifName);
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        if (isVirtual) {
          fallback.push(info.address);
        } else {
          preferred.push(info.address);
        }
      }
    }
  }
  return [...preferred, ...fallback];
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  if (ext === '.png') return 'image/png';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.webmanifest' || ext === '.json') return 'application/manifest+json; charset=utf-8';
  return 'application/octet-stream';
}

export function exportStandaloneManagerHtml(
  db: DatabaseManager,
  appVersion: string,
  targetPath: string
): string {
  const portalDir = resolvePortalDir();
  let html = fs.readFileSync(path.join(portalDir, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(portalDir, 'app.js'), 'utf8');

  let logoDataUri = '';
  const iconFile = path.join(portalDir, 'icon-192.png');
  if (fs.existsSync(iconFile)) {
    logoDataUri = `data:image/png;base64,${fs.readFileSync(iconFile).toString('base64')}`;
  }

  const snapshot = buildManagerSnapshot(db, appVersion);
  const safeJson = JSON.stringify(snapshot).replace(/<\/script/gi, '<\\/script');

  // Remove manifest & external favicon links in standalone file, embed base64 logo
  html = html
    .replace(/<link[^>]*rel="manifest"[^>]*>\s*/gi, '')
    .replace(/<link[^>]*rel="(?:icon|apple-touch-icon)"[^>]*>\s*/gi, '');
  if (logoDataUri) {
    html = html.replace(/src="\.\/icon-192\.png"/g, `src="${logoDataUri}"`);
  }

  const safeAppJs = appJs.replace(/<\/script/gi, '<\\/script');
  const injectedScripts =
    `<script>window.__NF_EMBEDDED_SNAPSHOT__ = ${safeJson};</script>\n` +
    `<script>${safeAppJs}</script>`;

  html = html.replace(/<script\s+src="\.\/app\.js"\s*><\/script>/i, injectedScripts);

  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, html, 'utf8');
  fs.renameSync(tmpPath, targetPath);
  return targetPath;
}

export class LocalPortalService {
  private readonly db: DatabaseManager;
  private readonly appVersion: string;
  private server: http.Server | null = null;
  private activePort: number | null = null;

  constructor(db: DatabaseManager, appVersion: string) {
    this.db = db;
    this.appVersion = appVersion;
  }

  public getStatus(): LocalPortalStatus {
    const running = Boolean(this.server && this.activePort);
    const ips = getLanIpAddresses();
    const port = this.activePort;
    const urls = running && port ? ips.map((ip) => `http://${ip}:${port}`) : [];
    const url = urls[0] || (running && port ? `http://127.0.0.1:${port}` : '');
    return {
      running,
      port,
      url,
      urls,
    };
  }

  public async start(): Promise<LocalPortalStatus> {
    if (this.server && this.activePort) {
      return this.getStatus();
    }

    const portalDir = resolvePortalDir();
    const allowedFiles = new Set([
      'index.html',
      'app.js',
      'manifest.webmanifest',
      'icon-192.png',
      'icon-512.png',
      'apple-touch-icon.png',
      'favicon.png',
      'icon.svg',
    ]);

    const server = http.createServer((req, res) => {
      try {
        const reqPath = (req.url || '/').split('?')[0];

        if (reqPath === '/api/snapshot') {
          const snapshot = buildManagerSnapshot(this.db, this.appVersion);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(JSON.stringify(snapshot));
          return;
        }

        const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
        if (!allowedFiles.has(rel)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }

        const filePath = path.join(portalDir, rel);
        if (!fs.existsSync(filePath)) {
          res.writeHead(404);
          res.end('Missing asset');
          return;
        }

        if (rel === 'index.html') {
          let html = fs.readFileSync(filePath, 'utf8');
          html = html.replace(
            /<script\s+src="\.\/app\.js"\s*><\/script>/i,
            '<script>window.__NF_LOCAL_MODE__=true;</script>\n    <script src="./app.js"></script>'
          );
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(html);
          return;
        }

        const data = fs.readFileSync(filePath);
        res.writeHead(200, {
          'Content-Type': getMimeType(filePath),
          'Cache-Control': rel === 'app.js' ? 'no-store' : 'public, max-age=3600',
        });
        res.end(data);
      } catch {
        res.writeHead(500);
        res.end('Error');
      }
    });

    const listenOnPort = (port: number): Promise<number> =>
      new Promise((resolve, reject) => {
        const onErr = (err: NodeJS.ErrnoException) => {
          server.removeListener('listening', onListen);
          reject(err);
        };
        const onListen = () => {
          server.removeListener('error', onErr);
          const addr = server.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        };
        server.once('error', onErr);
        server.once('listening', onListen);
        server.listen(port, '0.0.0.0');
      });

    try {
      this.activePort = await listenOnPort(DEFAULT_PORT);
    } catch {
      this.activePort = await listenOnPort(0);
    }
    this.server = server;
    return this.getStatus();
  }

  public async stop(): Promise<LocalPortalStatus> {
    if (!this.server) {
      this.activePort = null;
      return this.getStatus();
    }
    const srv = this.server;
    this.server = null;
    this.activePort = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
    return this.getStatus();
  }
}
