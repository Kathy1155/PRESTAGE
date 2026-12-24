import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';

export async function openBrowser(root, url) {
  const profile = join(root, '.local-tools', 'chrome-preview');
  mkdirSync(profile, { recursive: true });
  const discoverPort = () => {
    try {
      return Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    } catch {
      return 0;
    }
  };
  async function reuse() {
    const port = discoverPort();
    if (!port) return false;
    try {
      const base = `http://127.0.0.1:${port}`;
      const response = await fetch(`${base}/json/list`, { signal: AbortSignal.timeout(1000) });
      const tabs = await response.json();
      const tab = tabs.find(
        (t) => t.type === 'page' && t.url?.replace(/\/$/, '') === url.replace(/\/$/, ''),
      );
      if (tab) {
        await fetch(`${base}/json/activate/${encodeURIComponent(tab.id)}`);
        // 先前服務停止時可能留下錯誤頁；只修復未載入應用程式的分頁，不重載編輯中的專案。
        if (!tab.title?.startsWith('PRESTAGE') && tab.webSocketDebuggerUrl) {
          await new Promise((resolve) => {
            const socket = new WebSocket(tab.webSocketDebuggerUrl);
            const timer = setTimeout(() => {
              socket.close();
              resolve();
            }, 3000);
            socket.addEventListener('open', () =>
              socket.send(JSON.stringify({ id: 1, method: 'Page.navigate', params: { url } })),
            );
            const finish = () => {
              clearTimeout(timer);
              socket.close();
              resolve();
            };
            socket.addEventListener('message', finish, { once: true });
            socket.addEventListener('error', finish, { once: true });
          });
        }
      } else await fetch(`${base}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
      return true;
    } catch {
      return false;
    }
  }
  if (await reuse()) {
    console.info('已重用 PRESTAGE Chrome 預覽分頁。');
    return;
  }
  const candidates =
    process.platform === 'win32'
      ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
          .filter(Boolean)
          .map((base) => join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'))
      : process.platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['google-chrome', 'google-chrome-stable', 'chromium']
            .map((name) => spawnSync('which', [name], { encoding: 'utf8' }).stdout?.trim())
            .filter(Boolean);
  const chrome = candidates.find((path) => existsSync(path));
  if (chrome) {
    if (process.platform === 'win32') {
      const browserEnv = { ...process.env };
      delete browserEnv.VSCODE_INSPECTOR_OPTIONS;
      const bridge = spawn(
        process.execPath,
        [join(root, 'scripts', 'chrome-bridge.mjs'), chrome, profile, url],
        { windowsHide: true, stdio: 'ignore', env: browserEnv },
      );
      await new Promise((resolve, reject) => {
        bridge.once('error', reject);
        bridge.once('exit', (code) =>
          code === 0 ? resolve() : reject(new Error('Chrome 啟動未完成')),
        );
      });
      console.info('已啟動 Chrome 專用預覽視窗。');
      return;
    }
    const child = spawn(
      chrome,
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
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
    console.info('已啟動 Chrome 專用預覽視窗。');
    return;
  }
  // 預設瀏覽器無共通分頁控制介面；短時間重啟時避免重複送出開頁請求。
  const marker = join(profile, 'default-browser.json');
  try {
    if (Date.now() - JSON.parse(readFileSync(marker, 'utf8')).time < 60000) {
      console.info('已略過短時間內重複開頁；可手動開啟預覽網址。');
      return;
    }
  } catch {
    /* 尚無開頁紀錄。 */
  }
  const command =
    process.platform === 'win32'
      ? 'rundll32.exe'
      : process.platform === 'darwin'
        ? 'open'
        : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
  writeFileSync(marker, JSON.stringify({ time: Date.now() }));
  console.info('未找到 Chrome，已要求預設瀏覽器開啟預覽。');
}
