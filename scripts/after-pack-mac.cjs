const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Ad-hoc signs macOS .app bundles (including embedded ddc-mac helper) when no
 * Apple Developer ID certificate is configured, preventing macOS from
 * reporting "App is damaged and can't be opened" due to invalidated Electron signatures.
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') {
    return;
  }

  // Skip ad-hoc signing if an Apple Developer ID certificate is configured
  if (process.env.CSC_LINK && process.env.CSC_IDENTITY_AUTO_DISCOVERY !== 'false') {
    return;
  }

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  const ddcMacPath = path.join(appPath, 'Contents', 'Resources', 'bin', 'ddc-mac');

  if (fs.existsSync(ddcMacPath)) {
    console.log(`[afterPack] Ad-hoc signing helper: ${ddcMacPath}`);
    execFileSync('codesign', ['--force', '--sign', '-', ddcMacPath], { stdio: 'inherit' });
  }

  console.log(`[afterPack] Ad-hoc signing app bundle: ${appPath}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });

  console.log(`[afterPack] Verifying app signature: ${appPath}`);
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], {
    stdio: 'inherit',
  });
};
