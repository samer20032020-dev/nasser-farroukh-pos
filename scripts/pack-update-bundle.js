const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const TPKG_MAGIC = 'TPKG1';

function collectFiles(rootDir, baseRel, outList) {
  if (!fs.existsSync(rootDir)) return;
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absPath = path.join(rootDir, entry.name);
    const relPath = `${baseRel}/${entry.name}`.replace(/\\/g, '/');
    if (entry.isDirectory()) {
      collectFiles(absPath, relPath, outList);
    } else if (entry.isFile()) {
      const data = fs.readFileSync(absPath);
      outList.push({
        path: relPath,
        size: data.length,
        sha256: crypto.createHash('sha256').update(data).digest('hex'),
        data,
      });
    }
  }
}

function packAppBundle(
  projectRoot = path.resolve(__dirname, '..'),
  outFile = path.join(projectRoot, 'release-out', 'nasserfarroukh-update.tpkg'),
  versionOverride
) {
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  const version = String(versionOverride || pkg.version).replace(/^v/i, '').trim();
  const distDir = path.join(projectRoot, 'dist');
  const distElectronDir = path.join(projectRoot, 'dist-electron');

  if (
    !fs.existsSync(path.join(distDir, 'index.html')) ||
    !fs.existsSync(path.join(distElectronDir, 'main', 'main.js'))
  ) {
    throw new Error(
      'dist/index.html or dist-electron/main/main.js is missing. Run "npm run build" first.'
    );
  }

  const collected = [];
  collectFiles(distDir, 'dist', collected);
  collectFiles(distElectronDir, 'dist-electron', collected);

  const manifest = {
    format: TPKG_MAGIC,
    version,
    builtAt: new Date().toISOString(),
    files: collected.map(({ path: filePath, size, sha256 }) => ({
      path: filePath,
      size,
      sha256,
    })),
  };

  const magicBuf = Buffer.from(TPKG_MAGIC, 'ascii');
  const metaBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(metaBuf.length, 0);

  const rawPayload = Buffer.concat([
    magicBuf,
    lenBuf,
    metaBuf,
    ...collected.map((item) => item.data),
  ]);

  const compressed = zlib.gzipSync(rawPayload, { level: 9 });

  const outDir = path.dirname(outFile);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  const tmpFile = `${outFile}.tmp`;
  fs.writeFileSync(tmpFile, compressed);
  if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
  fs.renameSync(tmpFile, outFile);

  return {
    outFile,
    version,
    fileCount: collected.length,
    sizeBytes: compressed.length,
    manifest,
  };
}

if (require.main === module) {
  try {
    const res = packAppBundle();
    const kb = (res.sizeBytes / 1024).toFixed(1);
    console.log(
      `Created ${res.outFile} (${kb} KB, ${res.fileCount} files, v${res.version}, format TPKG1)`
    );
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

module.exports = { packAppBundle };
