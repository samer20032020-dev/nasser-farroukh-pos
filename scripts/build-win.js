const { execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function main() {
  const projectRoot = path.resolve(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  const finalOutDir = path.join(projectRoot, 'release-out');
  if (!fs.existsSync(finalOutDir)) {
    fs.mkdirSync(finalOutDir, { recursive: true });
  }

  const tempWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-eb-'));
  const tempOutDir = path.join(tempWorkDir, 'out');
  const tempConfigPath = path.join(tempWorkDir, 'electron-builder.json');

  const buildConfig = {
    ...pkg.build,
    directories: {
      ...(pkg.build.directories || {}),
      output: tempOutDir,
    },
  };
  fs.writeFileSync(tempConfigPath, JSON.stringify(buildConfig, null, 2));

  try {
    execSync(`npx electron-builder --win --publish never --config "${tempConfigPath}"`, {
      stdio: 'inherit',
      cwd: projectRoot,
    });

    const entries = fs.readdirSync(tempOutDir);
    for (const name of entries) {
      const src = path.join(tempOutDir, name);
      if (!fs.statSync(src).isFile()) continue;
      if (
        name.endsWith('.exe') ||
        name.endsWith('.blockmap') ||
        name === 'latest.yml'
      ) {
        const dest = path.join(finalOutDir, name);
        fs.copyFileSync(src, dest);
        console.log(`Copied ${name} -> ${dest}`);
      }
    }
  } finally {
    try {
      fs.rmSync(tempWorkDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup lock
    }
  }
}

main();
