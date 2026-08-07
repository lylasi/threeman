// 入口 — 启动游戏

import { Game } from './game/game';

const game = new Game();
game.start();

// 调试钩子：暴露实例，方便自动化测试（对局状态检查 / 注入操作）
(window as unknown as { __game: Game }).__game = game;

// 全局错误捕获：记录到 __game.errors，用于定位卡死原因
window.addEventListener('error', (e) => {
  if (e.error instanceof Error) {
    game.errors.push(`[window] ${e.error.stack ?? e.error.message}`);
  } else {
    game.errors.push(`[window] ${e.message}`);
  }
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  if (r instanceof Error) game.errors.push(`[promise] ${r.stack ?? r.message}`);
  else game.errors.push(`[promise] ${String(r)}`);
});
