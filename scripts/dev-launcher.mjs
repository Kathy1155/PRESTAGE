import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { openBrowser } from './open-browser.mjs';
import { createServer } from 'node:net';

const root = fileURLToPath(new URL('../', import.meta.url));
const local = fileURLToPath(new URL('../.local-tools/package/bin/npm-cli.js', import.meta.url));
// 先確認兩個連接埠可用，避免誤把其他工作階段當成這次啟動成功。
for (const port of [5173, 3001]) {
  const available = await new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
  if (!available) {
    console.error(
      `PRESTAGE 啟動已停止：連接埠 ${port} 已被占用或無法使用，請先停止既有開發工作階段。`,
    );
    process.exit(1);
  }
}
let command, args;
if (existsSync(local)) {
  command = process.execPath;
  args = [local, 'run', 'dev'];
} else {
  // 透過一般 npm 的 CLI 啟動；避免 Windows .cmd 的 shell 引號與程序追蹤問題。
  const require = createRequire(import.meta.url);
  let cli;
  try {
    cli = require.resolve('npm/bin/npm-cli.js');
  } catch {
    const candidate = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (existsSync(candidate)) cli = candidate;
  }
  if (cli) {
    command = process.execPath;
    args = [cli, 'run', 'dev'];
  } else {
    command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    args = ['run', 'dev'];
  }
}
const child = spawn(command, args, {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
  shell: command === 'npm.cmd',
});
let ready = false;
let successfulChecks = 0;
const readyTimer = setInterval(async () => {
  if (ready || stopping) return;
  try {
    const responses = await Promise.all(
      ['http://127.0.0.1:5173', 'http://127.0.0.1:3001/api/health'].map((url) =>
        fetch(url, { signal: AbortSignal.timeout(1000) }),
      ),
    );
    if (responses.every((response) => response.ok)) {
      successfulChecks += 1;
      if (successfulChecks < 3) return;
      if (ready || stopping) return;
      ready = true;
      clearInterval(readyTimer);
      console.info('PRESTAGE_READY http://127.0.0.1:5173');
      if (process.argv.includes('--open-browser')) {
        try {
          await openBrowser(root, 'http://127.0.0.1:5173');
        } catch {
          console.error('瀏覽器開啟未完成，請手動前往 http://127.0.0.1:5173。');
        }
      }
    } else successfulChecks = 0;
  } catch {
    successfulChecks = 0;
    /* 啟動期間等待兩個服務就緒，不輸出環境資訊。 */
  }
}, 1000);
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(readyTimer);
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  } else child.kill('SIGTERM');
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
process.on('message', (message) => {
  if (message === 'stop') stop();
});
child.once('error', () => {
  console.error('啟動失敗，請確認 Node.js、npm 與相依套件已安裝。');
  process.exitCode = 1;
});
child.once('exit', (code) => {
  clearInterval(readyTimer);
  if (process.connected) process.disconnect();
  process.exitCode = stopping ? 0 : (code ?? 1);
});
