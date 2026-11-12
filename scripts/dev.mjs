import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function ensureElectronBinary() {
  const winExe = path.join(rootDir, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (process.platform === 'win32' && !fs.existsSync(winExe)) {
    await new Promise((resolve, reject) => {
      const inst = spawn('node', [path.join(rootDir, 'node_modules', 'electron', 'install.js')], {
        cwd: rootDir,
        stdio: 'inherit'
      });
      inst.on('exit', (code) =>
        code === 0 ? resolve(undefined) : reject(new Error(`electron install exited ${code}`))
      );
    });
  }
}

async function main() {
  await ensureElectronBinary();

  // 1. Compile Electron main & preload once
  await new Promise((resolve, reject) => {
    const tsc = spawn(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['tsc', '-p', 'tsconfig.electron.json'],
      { cwd: rootDir, stdio: 'inherit', shell: true }
    );
    tsc.on('exit', (code) =>
      code === 0 ? resolve(undefined) : reject(new Error(`tsc exited with ${code}`))
    );
  });

  // 2. Start Vite HMR server
  const server = await createServer({
    configFile: path.join(rootDir, 'vite.config.ts')
  });
  await server.listen();
  const devUrl = `http://localhost:${server.config.server.port || 5173}`;

  // 3. Launch Electron with VITE_DEV_SERVER_URL
  const electronBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'electron.cmd' : 'electron'
  );

  const child = spawn(electronBin, ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl
    }
  });

  child.on('exit', async () => {
    await server.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
