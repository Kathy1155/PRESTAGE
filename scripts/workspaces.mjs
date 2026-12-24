import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 沿用啟動此 script 的 npm CLI，避免多套 Node/npm 混用；不修改全域環境。
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('請透過 npm run 啟動工作區指令。');
const root = fileURLToPath(new URL('../', import.meta.url));
const children = new Set();
function run(workspace, script) {
  const childEnv = { ...process.env };
  // Vite 與型別監看不需 Node 中斷點，避免 VS Code 自動附加卡住啟動。
  // 僅移除這兩個子程序的偵錯繼承，保留後端與所有使用者環境設定。
  if (workspace === 'frontend' || workspace === 'shared') delete childEnv.VSCODE_INSPECTOR_OPTIONS;
  const child = spawn(process.execPath, [npmCli, 'run', script, '-w', workspace], {
    cwd: root,
    env: childEnv,
    stdio: 'inherit',
    windowsHide: true,
  });
  children.add(child);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      children.delete(child);
      if (code === 0) resolve();
      else reject(new Error(`${workspace} ${script} 結束（${code ?? signal}）`));
    });
  });
}
function stop() {
  for (const child of children) {
    if (process.platform === 'win32') {
      // 只終止此啟動器建立的程序樹，避免 Windows 遺留 Vite/tsx 子程序。
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else child.kill('SIGTERM');
  }
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  const action = process.argv[2];
  if (action?.startsWith('db:')) await run('backend', action);
  else {
    await run('shared', 'build');
    if (action === 'dev')
      await Promise.all(['shared', 'backend', 'frontend'].map((name) => run(name, 'dev')));
    else if (action === 'build') {
      await run('backend', 'build');
      await run('frontend', 'build');
    } else if (action === 'typecheck') {
      for (const name of ['shared', 'backend', 'frontend']) await run(name, 'typecheck');
    } else if (action !== 'prepare') throw new Error('未知的工作區指令。');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : '工作區指令失敗。');
  stop();
  process.exitCode = 1;
}
