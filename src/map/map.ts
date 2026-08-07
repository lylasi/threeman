// 地图模块 — 童趣岛（简化版，Phase 1）
// 世界坐标系：左上角 (0,0)，右下角 (width, height)

import type { AmmoType } from '../config/weapons';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  edge: string;
}

/** 可进入建筑：四面墙 + 一个门洞，内部可走动 */
export interface Building {
  x: number;
  y: number;
  w: number;
  h: number;
  door: 'top' | 'bottom' | 'left' | 'right';
  color: string;
  edge: string;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
  color: string;
  edge: string;
}

export interface Region {
  name: string;
  x: number;
  y: number;
}

export interface PickupDef {
  kind: 'weapon' | 'ammo' | 'attachment' | 'armor' | 'helmet' | 'backpack' | 'med' | 'boost';
  weaponId?: string;
  ammoType?: AmmoType;
  amount?: number;
  attachmentId?: string;
  itemId?: string;
  x: number;
  y: number;
}

const rect = (x: number, y: number, w: number, h: number, color: string, edge = 'rgba(0,0,0,0.25)'): Rect => ({ x, y, w, h, color, edge });
const cir = (x: number, y: number, r: number, color: string, edge = 'rgba(0,0,0,0.25)'): Circle => ({ x, y, r, color, edge });

export class GameMap {
  readonly width = 3000;
  readonly height = 3000;

  rects: Rect[] = [];
  circles: Circle[] = [];
  water: Circle[] = [];
  buildings: Building[] = [];
  floors: Rect[] = [];
  doors: Rect[] = [];
  regions: Region[] = [];
  spawnPoints: { x: number; y: number }[] = [];
  pickupDefs: PickupDef[] = [];

  private bg: HTMLCanvasElement;

  constructor() {
    this.build();
    this.bg = document.createElement('canvas');
    this.bg.width = this.width;
    this.bg.height = this.height;
    this.prerender();
  }

  /** 添加一栋可进入建筑：拆成四面墙 + 门洞，内部是可走动地板 */
  private addBuilding(
    x: number,
    y: number,
    w: number,
    h: number,
    door: Building['door'],
    color: string,
    edge: string,
  ): void {
    const t = 16; // 墙厚
    const doorW = 80; // 门宽（角色直径 32，留足通过空间避免卡门框）
    const doorX = x + Math.round((w - doorW) / 2);
    const doorY = y + Math.round((h - doorW) / 2);
    this.buildings.push({ x, y, w, h, door, color, edge });
    // 内部地板（可走动）
    this.floors.push(rect(x + t, y + t, w - 2 * t, h - 2 * t, color, edge));

    const wall = (wx: number, wy: number, ww: number, wh: number): void => {
      this.rects.push(rect(wx, wy, ww, wh, color, edge));
    };

    if (door === 'top') {
      wall(x, y, doorX - x, t);
      wall(doorX + doorW, y, x + w - doorX - doorW, t);
      wall(x, y + h - t, w, t);
      wall(x, y, t, h);
      wall(x + w - t, y, t, h);
      this.doors.push(rect(doorX, y, doorW, t, '#0000002e', ''));
    } else if (door === 'bottom') {
      wall(x, y, w, t);
      wall(x, y + h - t, doorX - x, t);
      wall(doorX + doorW, y + h - t, x + w - doorX - doorW, t);
      wall(x, y, t, h);
      wall(x + w - t, y, t, h);
      this.doors.push(rect(doorX, y + h - t, doorW, t, '#0000002e', ''));
    } else if (door === 'left') {
      wall(x, y, w, t);
      wall(x, y + h - t, w, t);
      wall(x, y, t, doorY - y);
      wall(x, doorY + doorW, t, y + h - doorY - doorW);
      wall(x + w - t, y, t, h);
      this.doors.push(rect(x, doorY, t, doorW, '#0000002e', ''));
    } else {
      wall(x, y, w, t);
      wall(x, y + h - t, w, t);
      wall(x, y, t, h);
      wall(x + w - t, y, t, doorY - y);
      wall(x + w - t, doorY + doorW, t, y + h - doorY - doorW);
      this.doors.push(rect(x + w - t, doorY, t, doorW, '#0000002e', ''));
    }
  }

  private build(): void {
    // ---------- 地形 ----------
    // 湖区（湖边小屋）：水域减速、不可射击
    this.water.push(cir(1025, 1313, 263, '#6ec8ff', '#4a9fe8'));

    // 森林：树（阻挡移动与子弹）
    const trees: [number, number, number][] = [
      [813, 375, 28], [1188, 563, 25], [1625, 313, 30],
      [750, 875, 25], [1875, 1125, 28],
      [375, 2188, 28], [875, 2500, 25], [1313, 2688, 30], [1750, 2563, 25],
      [2000, 1750, 28], [2750, 1500, 30], [2938, 1000, 25],
      [1500, 2000, 25], [2125, 2750, 28], [2813, 1875, 25], [625, 750, 23],
      [325, 1875, 25], [2125, 525, 23], [1125, 2375, 25],
    ];
    for (const [x, y, r] of trees) {
      this.circles.push(cir(x, y, r, '#3f9e4f', '#2c6e38'));
    }

    // 岩石
    const rocks: [number, number, number][] = [
      [1813, 375, 20], [1188, 1500, 19], [2938, 2938, 20],
      [2750, 2625, 19], [188, 1875, 19], [1563, 813, 20],
      [938, 1875, 18], [2063, 2063, 19],
    ];
    for (const [x, y, r] of rocks) {
      this.circles.push(cir(x, y, r, '#9aa0ab', '#6d7280'));
    }

    // ---------- 建筑（可进入：四面墙 + 门洞） ----------
    // 沙滩城堡（左上）
    this.addBuilding(225, 200, 275, 188, 'bottom', '#e8c88f', '#b89a5e');
    // 糖果工厂（右上）：三栋楼之间留足通行缝隙（≥60px，避免角色卡死）
    this.addBuilding(2250, 225, 300, 213, 'bottom', '#e88fb0', '#c26488');
    this.addBuilding(2625, 400, 250, 200, 'bottom', '#ef9dbb', '#c26488');
    this.addBuilding(2325, 500, 225, 188, 'bottom', '#e88fb0', '#c26488');
    // 玩具仓库（左中）
    this.addBuilding(200, 1313, 325, 188, 'right', '#9fb4c8', '#6d87a0');
    this.addBuilding(538, 1600, 250, 163, 'top', '#8ba7bf', '#6d87a0');
    // 中央游乐场（中心）
    this.addBuilding(1375, 1313, 250, 188, 'bottom', '#f2d35c', '#c9a83a');
    this.addBuilding(1663, 1450, 200, 175, 'left', '#f7df82', '#c9a83a');
    // 学校（右下）
    this.addBuilding(2250, 2250, 275, 188, 'top', '#d08a6a', '#a55f42');
    this.addBuilding(2550, 2413, 200, 175, 'left', '#dd9a7c', '#a55f42');
    // 雪糕车广场（下中）
    this.addBuilding(1225, 2225, 188, 150, 'top', '#9be8cf', '#5fb79a');
    this.addBuilding(1438, 2325, 175, 150, 'top', '#b2f0db', '#5fb79a');

    // 小木箱（货箱掩体）—— 均与墙/树/岩石保持 ≥40px 缝隙，避免卡人
    const crates: [number, number, number, number][] = [
      [313, 1600, 60, 60], [875, 1688, 60, 60], [775, 1000, 60, 60],
      [1100, 2075, 50, 50], [1625, 2625, 50, 50],
      [1438, 1550, 50, 50], [1563, 1625, 50, 50],
      [2063, 938, 53, 53], [2625, 875, 53, 53],
    ];
    for (const [x, y, w, h] of crates) {
      this.rects.push(rect(x, y, w, h, '#c8864a', '#93551f'));
    }

    // ---------- 区域标注 ----------
    this.regions = [
      { name: '沙滩城堡', x: 363, y: 131 },
      { name: '糖果工厂', x: 2488, y: 131 },
      { name: '玩具仓库', x: 413, y: 1244 },
      { name: '中央游乐场', x: 1500, y: 1238 },
      { name: '学校操场', x: 2500, y: 2181 },
      { name: '雪糕车广场', x: 1438, y: 2150 },
      { name: '湖边小屋', x: 1025, y: 1019 },
      { name: '森林树屋', x: 538, y: 2575 },
    ];

    // ---------- 出生点（三角分布，互相远离） ----------
    this.spawnPoints = [
      { x: 538, y: 538 },    // 左上 · 沙滩城堡附近
      { x: 2488, y: 775 },   // 右上 · 糖果工厂附近
      { x: 1500, y: 2738 },  // 下中 · 雪糕车广场附近
    ];

    // ---------- 物资刷新 ----------
    this.pickupDefs = [
      // 手枪（保证每个出生点附近都有）
      { kind: 'weapon', weaponId: 'p92', x: 438, y: 813 },
      { kind: 'weapon', weaponId: 'p92', x: 2063, y: 1063 },
      { kind: 'weapon', weaponId: 'p92', x: 1225, y: 2100 },
      // 手枪 · 沙漠之鹰（绿色，需 .45 弹药）
      { kind: 'weapon', weaponId: 'deagle', x: 1063, y: 2188 },
      { kind: 'weapon', weaponId: 'deagle', x: 200, y: 1750 },
      // 冲锋枪
      { kind: 'weapon', weaponId: 'uzi', x: 700, y: 1875 },
      { kind: 'weapon', weaponId: 'uzi', x: 1813, y: 688 },
      { kind: 'weapon', weaponId: 'ump9', x: 1400, y: 950 },
      { kind: 'weapon', weaponId: 'ump9', x: 700, y: 1563 },
      // 步枪（高资源区）
      { kind: 'weapon', weaponId: 'm416', x: 2138, y: 800 },
      { kind: 'weapon', weaponId: 'm416', x: 1875, y: 1375 },
      { kind: 'weapon', weaponId: 'ak47', x: 2300, y: 2188 },
      { kind: 'weapon', weaponId: 'qbz95', x: 2375, y: 1600 },
      { kind: 'weapon', weaponId: 'qbz95', x: 1875, y: 2000 },
      // 霰弹枪
      { kind: 'weapon', weaponId: 's686', x: 350, y: 600 },
      { kind: 'weapon', weaponId: 's12k', x: 1688, y: 1250 },
      // 狙击 / 连狙
      { kind: 'weapon', weaponId: 'kar98k', x: 875, y: 2563 },
      { kind: 'weapon', weaponId: 'mini14', x: 1250, y: 750 },
      // 配件
      { kind: 'attachment', attachmentId: 'reddot', x: 500, y: 625 },
      { kind: 'attachment', attachmentId: 'reddot', x: 1563, y: 1813 },
      { kind: 'attachment', attachmentId: 'silencer', x: 1125, y: 1000 },
      { kind: 'attachment', attachmentId: 'scope2x', x: 750, y: 1813 },
      { kind: 'attachment', attachmentId: 'vertgrip', x: 1875, y: 1563 },
      { kind: 'attachment', attachmentId: 'extmag', x: 2125, y: 750 },
      { kind: 'attachment', attachmentId: 'compensator', x: 2625, y: 813 },
      { kind: 'attachment', attachmentId: 'scope4x', x: 2688, y: 813 },
      { kind: 'attachment', attachmentId: 'm416stock', x: 1950, y: 1563 },
      { kind: 'attachment', attachmentId: 'quickext', x: 1500, y: 2625 },
      // 消焰器（白色 · 枪口）
      { kind: 'attachment', attachmentId: 'flashhider', x: 938, y: 1250 },
      { kind: 'attachment', attachmentId: 'flashhider', x: 2188, y: 1300 },
      // 直角握把（蓝色 · 握把）
      { kind: 'attachment', attachmentId: 'angledgrip', x: 163, y: 1000 },
      { kind: 'attachment', attachmentId: 'angledgrip', x: 2125, y: 1750 },
      // 快速弹匣（绿色 · 弹匣）
      { kind: 'attachment', attachmentId: 'quickmag', x: 1313, y: 1500 },
      { kind: 'attachment', attachmentId: 'quickmag', x: 700, y: 650 },
      // 弹药
      { kind: 'ammo', ammoType: '9mm', amount: 60, x: 400, y: 875 },
      { kind: 'ammo', ammoType: '9mm', amount: 60, x: 2125, y: 1188 },
      { kind: 'ammo', ammoType: '9mm', amount: 60, x: 1050, y: 2438 },
      { kind: 'ammo', ammoType: '9mm', amount: 90, x: 650, y: 1850 },
      { kind: 'ammo', ammoType: '5.56mm', amount: 90, x: 2150, y: 875 },
      { kind: 'ammo', ammoType: '5.56mm', amount: 60, x: 1775, y: 1425 },
      { kind: 'ammo', ammoType: '7.62mm', amount: 60, x: 2200, y: 2150 },
      { kind: 'ammo', ammoType: '7.62mm', amount: 60, x: 2375, y: 775 },
      { kind: 'ammo', ammoType: '12口径', amount: 20, x: 313, y: 650 },
      { kind: 'ammo', ammoType: '12口径', amount: 20, x: 1938, y: 1875 },
      { kind: 'ammo', ammoType: '马格南', amount: 20, x: 1625, y: 2063 },
      { kind: 'ammo', ammoType: '.45', amount: 30, x: 1300, y: 2200 },
      { kind: 'ammo', ammoType: '.45', amount: 30, x: 250, y: 1800 },
      // 防弹衣
      { kind: 'armor', itemId: 'armor1', x: 413, y: 750 },
      { kind: 'armor', itemId: 'armor1', x: 1813, y: 1000 },
      { kind: 'armor', itemId: 'armor2', x: 1375, y: 1813 },
      { kind: 'armor', itemId: 'armor2', x: 2438, y: 1500 },
      { kind: 'armor', itemId: 'armor3', x: 2563, y: 275 },
      // 头盔
      { kind: 'helmet', itemId: 'helmet1', x: 625, y: 938 },
      { kind: 'helmet', itemId: 'helmet1', x: 1688, y: 2000 },
      { kind: 'helmet', itemId: 'helmet2', x: 2000, y: 1250 },
      { kind: 'helmet', itemId: 'helmet3', x: 2438, y: 2313 },
      // 背包
      { kind: 'backpack', itemId: 'backpack1', x: 875, y: 625 },
      { kind: 'backpack', itemId: 'backpack1', x: 1938, y: 875 },
      { kind: 'backpack', itemId: 'backpack2', x: 1475, y: 1625 },
      { kind: 'backpack', itemId: 'backpack3', x: 2625, y: 2500 },
      // 医疗品
      { kind: 'med', itemId: 'bandage', x: 475, y: 900 },
      { kind: 'med', itemId: 'bandage', x: 1313, y: 1188 },
      { kind: 'med', itemId: 'bandage', x: 2313, y: 1813 },
      { kind: 'med', itemId: 'firstaid', x: 750, y: 1375 },
      { kind: 'med', itemId: 'firstaid', x: 2063, y: 1625 },
      { kind: 'med', itemId: 'medkit', x: 1250, y: 2125 },
      // 能量
      { kind: 'boost', itemId: 'energy', x: 625, y: 1250 },
      { kind: 'boost', itemId: 'energy', x: 2375, y: 2000 },
      { kind: 'boost', itemId: 'painkiller', x: 1125, y: 1750 },
      { kind: 'boost', itemId: 'painkiller', x: 2188, y: 2375 },
    ];
  }

  /** 是否在水域中 */
  inWater(x: number, y: number): boolean {
    for (const w of this.water) {
      const dx = x - w.x;
      const dy = y - w.y;
      if (dx * dx + dy * dy <= w.r * w.r) return true;
    }
    return false;
  }

  private inRect(x: number, y: number, r: Rect): boolean {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  /** 点是否在实心物体内 */
  isSolid(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x > this.width || y > this.height) return true;
    for (const r of this.rects) if (this.inRect(x, y, r)) return true;
    for (const c of this.circles) {
      const dx = x - c.x;
      const dy = y - c.y;
      if (dx * dx + dy * dy <= c.r * c.r) return true;
    }
    return false;
  }

  /** 把圆从实心物体中推出来，返回修正后的坐标（迭代有上限，避免重叠障碍导致死循环） */
  resolve(x: number, y: number, r: number): { x: number; y: number } {
    let cx = Math.max(r, Math.min(this.width - r, x));
    let cy = Math.max(r, Math.min(this.height - r, y));

    for (let iter = 0; iter < 10; iter++) {
      let moved = false;

      for (const b of this.rects) {
        const nx = Math.max(b.x, Math.min(cx, b.x + b.w));
        const ny = Math.max(b.y, Math.min(cy, b.y + b.h));
        const dx = cx - nx;
        const dy = cy - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 < r * r) {
          if (d2 === 0) {
            // 圆心在矩形内部：往最近边推
            const dl = cx - b.x;
            const dr = b.x + b.w - cx;
            const dt = cy - b.y;
            const db = b.y + b.h - cy;
            const m = Math.min(dl, dr, dt, db);
            if (m === dl) cx = b.x - r;
            else if (m === dr) cx = b.x + b.w + r;
            else if (m === dt) cy = b.y - r;
            else cy = b.y + b.h + r;
          } else {
            const d = Math.sqrt(d2);
            cx += (dx / d) * (r - d);
            cy += (dy / d) * (r - d);
          }
          moved = true;
        }
      }

      for (const c of this.circles) {
        const dx = cx - c.x;
        const dy = cy - c.y;
        const d2 = dx * dx + dy * dy;
        const rr = r + c.r;
        if (d2 < rr * rr) {
          if (d2 === 0) {
            cx = c.x + rr;
          } else {
            const d = Math.sqrt(d2);
            cx += (dx / d) * (rr - d);
            cy += (dy / d) * (rr - d);
          }
          moved = true;
        }
      }

      if (!moved) break;
    }

    cx = Math.max(r, Math.min(this.width - r, cx));
    cy = Math.max(r, Math.min(this.height - r, cy));
    return { x: cx, y: cy };
  }

  /** 视线检测：从 (x1,y1) 到 (x2,y2) 是否通畅（不被实心物体遮挡） */
  lineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.ceil(dist / 12);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.isSolid(x1 + dx * t, y1 + dy * t)) return false;
    }
    return true;
  }

  /** 子弹是否被阻挡（线段 vs 实心物体） */
  bulletBlocked(x1: number, y1: number, x2: number, y2: number): boolean {
    return !this.lineOfSight(x1, y1, x2, y2);
  }

  private prerender(): void {
    const ctx = this.bg.getContext('2d')!;
    const W = this.width;
    const H = this.height;

    // 草地底色（带随机色块增加层次）
    ctx.fillStyle = '#7cc06a';
    ctx.fillRect(0, 0, W, H);
    const patchCount = 160;
    for (let i = 0; i < patchCount; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      const r = 40 + Math.random() * 90;
      const shade = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.7, Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // 水域
    for (const w of this.water) {
      const g = ctx.createRadialGradient(w.x, w.y, w.r * 0.4, w.x, w.y, w.r);
      g.addColorStop(0, '#7ed0ff');
      g.addColorStop(1, '#4a9fe8');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // 树冠阴影
    for (const c of this.circles) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + c.r * 0.5, c.r * 1.1, c.r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 建筑地板（内部可走动）
    for (const f of this.floors) {
      ctx.fillStyle = f.color;
      ctx.fillRect(f.x, f.y, f.w, f.h);
      ctx.strokeStyle = f.edge;
      ctx.lineWidth = 2;
      ctx.strokeRect(f.x, f.y, f.w, f.h);
      // 地面纹理
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1;
      for (let yy = f.y + 12; yy < f.y + f.h; yy += 16) {
        ctx.beginPath();
        ctx.moveTo(f.x, yy);
        ctx.lineTo(f.x + f.w, yy);
        ctx.stroke();
      }
    }
    // 门洞（加深显示入口）
    for (const d of this.doors) {
      ctx.fillStyle = d.color;
      ctx.fillRect(d.x, d.y, d.w, d.h);
    }

    // 建筑墙体
    for (const r of this.rects) {
      ctx.fillStyle = r.color;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = r.edge;
      ctx.lineWidth = 3;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      // 屋顶高光
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(r.x, r.y, r.w, 6);
      // 屋顶十字纹理（模拟砖块/屋顶）
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1;
      for (let yy = r.y + 10; yy < r.y + r.h; yy += 16) {
        ctx.beginPath();
        ctx.moveTo(r.x, yy);
        ctx.lineTo(r.x + r.w, yy);
        ctx.stroke();
      }
    }

    // 树
    for (const c of this.circles) {
      ctx.fillStyle = c.edge;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r * 0.82, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(c.x - c.r * 0.3, c.y - c.r * 0.3, c.r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }

    // 区域名
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const rg of this.regions) {
      ctx.font = 'bold 30px "PingFang SC", sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillText(rg.name, rg.x + 2, rg.y + 2);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillText(rg.name, rg.x, rg.y);
    }

    // 边界
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, W, H);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.drawImage(this.bg, 0, 0);
  }
}
