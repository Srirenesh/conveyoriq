const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const desktopDir = path.resolve(__dirname, '..');
const PORT = 5173;
const DEV_URL = `http://127.0.0.1:${PORT}`;

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(probe, 300);
        }
      });
    };
    probe();
  });
}

async function main() {
  const tscBin = path.join(desktopDir, 'node_modules', 'typescript', 'bin', 'tsc');
  const tsc = spawn(process.execPath, [tscBin, '-p', 'tsconfig.electron.json'], {
    cwd: desktopDir,
    stdio: 'inherit',
  });
  const tscExit = await new Promise((resolve) => tsc.on('exit', resolve));
  if (tscExit !== 0) {
    process.exit(tscExit || 1);
  }

  let viteProc = null;
  const alreadyListening = await isPortOpen(PORT);
  if (alreadyListening) {
    console.log(`[ConveyorIQ] Reusing existing renderer dev server at ${DEV_URL}`);
  } else {
    const viteBin = path.join(desktopDir, 'node_modules', 'vite', 'bin', 'vite.js');
    viteProc = spawn(process.execPath, [viteBin], {
      cwd: desktopDir,
      stdio: 'inherit',
    });
    viteProc.on('exit', (code) => {
      if (code && code !== 0) {
        console.error(`[ConveyorIQ] Vite renderer exited with code ${code}`);
      }
    });
    await waitForHttp(DEV_URL);
  }

  // Strip ELECTRON_RUN_AS_NODE if inherited from an Electron-based IDE terminal
  const electronEnv = { ...process.env, VITE_DEV_SERVER_URL: DEV_URL };
  delete electronEnv.ELECTRON_RUN_AS_NODE;

  const electronBinary = require('electron');
  const electronProc = spawn(electronBinary, ['.'], {
    cwd: desktopDir,
    stdio: 'inherit',
    env: electronEnv,
  });

  electronProc.on('exit', (code) => {
    if (viteProc && !viteProc.killed) {
      if (process.platform === 'win32' && viteProc.pid) {
        spawn('taskkill', ['/pid', String(viteProc.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        viteProc.kill('SIGTERM');
      }
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[ConveyorIQ] Dev launcher error:', err.message);
  process.exit(1);
});
