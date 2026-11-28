const esbuild = require('esbuild');
const path = require('node:path');
const fs = require('node:fs');

async function buildMain() {
  const outDir = path.resolve(__dirname, '..', 'dist-electron', 'main');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const common = {
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    sourcemap: false,
    minify: true,
    external: ['electron', 'sql.js'],
  };

  await Promise.all([
    esbuild.build({
      ...common,
      external: ['electron', 'sql.js', './main.js'],
      entryPoints: [path.resolve(__dirname, '..', 'src', 'main', 'bootstrap.ts')],
      outfile: path.join(outDir, 'bootstrap.js'),
    }),
    esbuild.build({
      ...common,
      entryPoints: [path.resolve(__dirname, '..', 'src', 'main', 'main.ts')],
      outfile: path.join(outDir, 'main.js'),
    }),
    esbuild.build({
      ...common,
      entryPoints: [path.resolve(__dirname, '..', 'src', 'main', 'preload.ts')],
      outfile: path.join(outDir, 'preload.js'),
    }),
  ]);

  console.log('Built dist-electron/main bundles successfully.');
}

buildMain().catch((err) => {
  console.error(err);
  process.exit(1);
});
