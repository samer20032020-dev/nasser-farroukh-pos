const { execSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { packAppBundle } = require('./pack-update-bundle');

function getGitHubToken() {
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim()) {
    return process.env.GITHUB_TOKEN.trim();
  }
  try {
    const res = spawnSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf8',
      timeout: 5000,
    });
    if (res.status === 0 && res.stdout) {
      const match = res.stdout.match(/^password=(.+)$/m);
      if (match && match[1]) return match[1].trim();
    }
  } catch {
    // ignore
  }
  return null;
}

function getReleaseNotes(projectRoot, version) {
  if (process.env.RELEASE_NOTES && process.env.RELEASE_NOTES.trim()) {
    return process.env.RELEASE_NOTES.trim();
  }
  const notesFile = path.join(projectRoot, 'RELEASE_NOTES.md');
  if (fs.existsSync(notesFile)) {
    const txt = fs.readFileSync(notesFile, 'utf8').trim();
    if (txt) return txt;
  }
  try {
    const log = execSync('git log -5 --pretty=format:"- %s"', {
      cwd: projectRoot,
      encoding: 'utf8',
    }).trim();
    if (log) return `تحديث v${version}:\n${log}`;
  } catch {
    // ignore
  }
  return `تحديث نظام ناصر فروخ لقطع الغيار — الإصدار v${version}`;
}

function githubRequest(method, reqPath, token, bodyObj) {
  return new Promise((resolve, reject) => {
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : null;
    const req = https.request(
      {
        hostname: 'api.github.com',
        path: reqPath,
        method,
        headers: {
          'User-Agent': 'NasserFarroukhPOS-Publisher',
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          ...(bodyStr
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(bodyStr),
              }
            : {}),
        },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          const parsed = data ? JSON.parse(data) : null;
          if (res.statusCode && res.statusCode >= 400) {
            const err = new Error(`GitHub API ${method} ${reqPath} -> ${res.statusCode}: ${data}`);
            err.statusCode = res.statusCode;
            reject(err);
            return;
          }
          resolve(parsed);
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function uploadAsset(uploadUrlTemplate, filePath, assetName, contentType, token) {
  return new Promise((resolve, reject) => {
    const cleanBase = uploadUrlTemplate.replace(/\{[^}]+\}/g, '');
    const url = new URL(`${cleanBase}?name=${encodeURIComponent(assetName)}`);
    const stat = fs.statSync(filePath);

    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'User-Agent': 'NasserFarroukhPOS-Publisher',
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'Content-Type': contentType,
          'Content-Length': stat.size,
        },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`Upload failed (${assetName}) HTTP ${res.statusCode}: ${data}`));
            return;
          }
          resolve(JSON.parse(data));
        });
      }
    );
    req.on('error', reject);
    fs.createReadStream(filePath).pipe(req);
  });
}

async function main() {
  const projectRoot = path.resolve(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  const version = pkg.version;
  const tag = `v${version}`;
  const owner = pkg.build?.publish?.owner || 'samer20032020-dev';
  const repo = pkg.build?.publish?.repo || 'nasser-farroukh-pos';
  const releaseDir = path.join(projectRoot, 'release-out');

  if (process.env.SKIP_BUILD !== '1') {
    console.log(`Building & packing v${version}...`);
    execSync('npm run build', { stdio: 'inherit', cwd: projectRoot });
  }
  const tpkgOutPath = path.join(releaseDir, 'nasserfarroukh-update.tpkg');
  const tpkg =
    process.env.SKIP_PACK === '1' && fs.existsSync(tpkgOutPath)
      ? { outFile: tpkgOutPath, sizeBytes: fs.statSync(tpkgOutPath).size }
      : packAppBundle(projectRoot, tpkgOutPath);
  console.log(
    `${process.env.SKIP_PACK === '1' ? 'Using existing' : 'Packed'} ${path.basename(tpkg.outFile)} (${(tpkg.sizeBytes / 1024).toFixed(1)} KB)`
  );

  const setupPath = path.join(releaseDir, 'NasserFarroukhPOS-Setup.exe');
  if (!fs.existsSync(setupPath)) {
    console.log('Setup exe not found yet — running build-win...');
    execSync('node scripts/build-win.js', { stdio: 'inherit', cwd: projectRoot });
  }

  const token = getGitHubToken();
  if (!token) {
    console.log(
      'No GITHUB_TOKEN or git credential found. Local Dual-Asset artifacts are ready in release-out/:'
    );
    console.log(` - ${tpkg.outFile}`);
    console.log(` - ${setupPath}`);
    return;
  }

  const notes = getReleaseNotes(projectRoot, version);
  let release;
  try {
    release = await githubRequest('GET', `/repos/${owner}/${repo}/releases/tags/${tag}`, token);
    release = await githubRequest('PATCH', `/repos/${owner}/${repo}/releases/${release.id}`, token, {
      name: `${pkg.productName} ${tag}`,
      body: notes,
    });
  } catch (err) {
    if (err.statusCode !== 404) throw err;
    release = await githubRequest('POST', `/repos/${owner}/${repo}/releases`, token, {
      tag_name: tag,
      name: `${pkg.productName} ${tag}`,
      body: notes,
      draft: false,
      prerelease: false,
    });
  }

  const assetsToUpload = [
    { path: tpkg.outFile, name: 'nasserfarroukh-update.tpkg', type: 'application/octet-stream' },
  ];
  if (fs.existsSync(setupPath)) {
    assetsToUpload.push({
      path: setupPath,
      name: 'NasserFarroukhPOS-Setup.exe',
      type: 'application/vnd.microsoft.portable-executable',
    });
  }

  for (const asset of assetsToUpload) {
    const existing = (release.assets || []).find((a) => a.name === asset.name);
    if (existing) {
      await githubRequest('DELETE', `/repos/${owner}/${repo}/releases/assets/${existing.id}`, token);
    }
    console.log(`Uploading ${asset.name}...`);
    await uploadAsset(release.upload_url, asset.path, asset.name, asset.type, token);
  }

  console.log(`Published release ${tag} to https://github.com/${owner}/${repo}/releases/tag/${tag}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
