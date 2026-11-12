import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function ensureElectronBinary() {
  const installScript = path.join(rootDir, 'node_modules', 'electron', 'install.js');
  if (!fs.existsSync(installScript)) {
    return;
  }

  const winExe = path.join(rootDir, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (process.platform === 'win32' && !fs.existsSync(winExe)) {
    console.log('[QALAM] Downloading Electron Windows binary...');
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [installScript], {
        cwd: rootDir,
        stdio: 'inherit'
      });
      child.on('exit', (code) =>
        code === 0
          ? resolve(undefined)
          : reject(new Error(`Electron binary install exited with code ${code}`))
      );
    });
  }
}

ensureElectronBinary().catch((err) => {
  console.error('[QALAM] Failed to verify Electron binary:', err);
  process.exit(1);
});
