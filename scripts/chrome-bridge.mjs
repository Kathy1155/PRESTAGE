import { spawn } from 'node:child_process';

// 這個短暫程序啟動 Chrome 後結束，讓預覽視窗獨立於開發伺服器的程序樹。
const [executable, profile, url] = process.argv.slice(2);
if (!executable || !profile || url !== 'http://127.0.0.1:5173') {
  process.exitCode = 1;
} else {
  const child = spawn(
    executable,
    [
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      '--no-first-run',
      '--no-default-browser-check',
      url,
    ],
    { detached: true, stdio: 'ignore' },
  );
  child.once('spawn', () => child.unref());
  child.once('error', () => {
    process.exitCode = 1;
  });
}
