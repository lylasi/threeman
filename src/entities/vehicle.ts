// 载具 — 可乘坐、可碾人、可被子弹打坏

import type { GameMap } from '../map/map';
import type { Character } from './character';

export class Vehicle {
  x: number;
  y: number;
  /** 碰撞半径（近似车身） */
  r = 26;
  angle = 0;
  speed = 330;
  hp = 500;
  maxHp = 500;
  driver: Character | null = null;
  wrecked = false;
  /** 飞行载具（飞机）：无视地面障碍，只受地图边界限制 */
  flying = false;
  /** 飞行高度（px），起飞后爬升 */
  altitude = 0;
  readonly maxAltitude = 180;
  /** 碾人冷却（防止连续伤害同一目标） */
  private runCooldown = new Map<string, number>();
  private map: GameMap;

  constructor(x: number, y: number, map: GameMap) {
    this.x = x;
    this.y = y;
    this.map = map;
  }

  private get inWater(): boolean {
    return this.map.inWater(this.x, this.y);
  }

  /** 驾驶：按输入向量移动（轴分离碰撞 + 贴墙滑动；飞行载具无视地面障碍） */
  drive(mx: number, my: number, dt: number): void {
    if (mx === 0 && my === 0) return;
    const len = Math.hypot(mx, my);
    const sp = this.speed * dt;
    const nx = (mx / len) * sp;
    const ny = (my / len) * sp;

    // 飞机：直接飞，只受地图边界限制；驾驶时爬升
    if (this.flying) {
      this.x = Math.max(this.r, Math.min(this.map.width - this.r, this.x + nx));
      this.y = Math.max(this.r, Math.min(this.map.height - this.r, this.y + ny));
      this.altitude = Math.min(this.maxAltitude, this.altitude + 35 * dt);
      this.angle = Math.atan2(my, mx);
      return;
    }

    // 水里减速 20%（即 80% 速度）
    // 地面车不能进水：目标位置在水里则原地不动（飞机可飞过水面）
    if (this.map.inWater(this.x + nx, this.y + ny)) return;
    const bx = this.x;
    const by = this.y;
    const rx = this.map.resolve(this.x + nx, this.y, this.r);
    this.x = rx.x;
    const ry = this.map.resolve(this.x, this.y + ny, this.r);
    this.y = ry.y;
    // 车被挡死时：沿障碍物表面侧向滑开，避免卡在墙缝里
    if (Math.hypot(this.x - bx, this.y - by) < 0.5) {
      const perp: [number, number][] = [
        [-ny, nx], [ny, -nx], [nx, 0], [ny, 0], [0, nx], [0, ny],
      ];
      for (const [px, py] of perp) {
        if (Math.hypot(px, py) < 0.01) continue;
        const plen = Math.hypot(px, py);
        const ex = this.x;
        const ey = this.y;
        const rxs = this.map.resolve(this.x + (px / plen) * sp, this.y, this.r);
        const rys = this.map.resolve(rxs.x, this.y + (py / plen) * sp, this.r);
        this.x = rxs.x;
        this.y = rys.y;
        if (Math.hypot(this.x - ex, this.y - ey) > 0.5) break;
      }
    }
    this.angle = Math.atan2(my, mx);
  }

  update(dt: number): void {
    for (const [id, t] of this.runCooldown) {
      const nt = t - dt;
      if (nt <= 0) this.runCooldown.delete(id);
      else this.runCooldown.set(id, nt);
    }
  }

  /** 是否可以对某目标再次造成碾伤 */
  canRun(id: string): boolean {
    return !this.runCooldown.has(id);
  }

  markRun(id: string): void {
    this.runCooldown.set(id, 0.5);
  }

  takeDamage(dmg: number): void {
    if (this.wrecked) return;
    this.hp -= dmg;
    if (this.hp <= 0) {
      this.hp = 0;
      this.wrecked = true;
      this.ejectDriver(60);
    }
  }

  enter(ch: Character): void {
    if (this.driver || this.wrecked) return;
    this.driver = ch;
    ch.vehicle = this;
    ch.x = this.x;
    ch.y = this.y;
    ch.cancelUse();
  }

  ejectDriver(dist = 46): void {
    const ch = this.driver;
    if (!ch) return;
    this.driver = null;
    ch.vehicle = null;
    // 优先车头朝向，再依次试 8 个方向，找一块干净空地放下司机，避免下车卡墙
    const candidates = [this.angle];
    for (let i = 0; i < 8; i++) candidates.push((i / 8) * Math.PI * 2);
    for (const ang of candidates) {
      const px = this.x + Math.cos(ang) * dist;
      const py = this.y + Math.sin(ang) * dist;
      const r = this.map.resolve(px, py, ch.r);
      if (!this.map.isSolid(r.x, r.y) && !this.map.inWater(r.x, r.y)) {
        ch.x = r.x;
        ch.y = r.y;
        return;
      }
    }
    // 兜底：原地放置
    ch.x = this.x;
    ch.y = this.y;
  }
}
