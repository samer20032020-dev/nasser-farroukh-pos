const fs = require('node:fs');
const path = require('node:path');
const rcedit = require('rcedit');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const projectRoot = context.packager.projectDir;
  const iconPath = path.join(projectRoot, 'build', 'icon.ico');
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  const exeName = `${pkg.build?.executableName || 'NasserFarroukhPOS'}.exe`;
  const exePath = path.join(context.appOutDir, exeName);

  if (fs.existsSync(exePath) && fs.existsSync(iconPath)) {
    await rcedit(exePath, {
      icon: iconPath,
      'file-version': pkg.version,
      'product-version': pkg.version,
      'version-string': {
        ProductName: pkg.build?.productName || 'Nasser Farroukh Auto Parts POS',
        FileDescription: pkg.description || 'Nasser Farroukh Auto Parts POS',
        CompanyName: pkg.author || 'Nasser Farroukh Auto Parts',
      },
    });
    console.log(`Embedded official icon & metadata into ${exePath}`);
  }
};
