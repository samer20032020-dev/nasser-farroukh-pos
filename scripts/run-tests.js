const esbuild = require('esbuild');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

async function main() {
  const outDir = path.resolve(__dirname, '..', 'dist-tests');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  const outfile = path.join(outDir, 'pos.test.cjs');

  await esbuild.build({
    entryPoints: [path.resolve(__dirname, '..', 'tests', 'pos.test.ts')],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    outfile,
    external: ['sql.js', 'exceljs', 'jszip'],
  });

  execFileSync(process.execPath, [outfile], { stdio: 'inherit' });
  fs.rmSync(outDir, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
