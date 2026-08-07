// 小地图 — 右下角显示全局视野：区域名 / 安全区 / 毒圈 / 空投 / 角色位置
// 参考《和平精英》小地图：白圈=当前安全区，蓝圈=下一圈，圈外紫色=毒雾

import type { GameMap } from '../map/map';
import type { Zone } from '../map/zone';
import type { Character } from '../entities/character';
import type { Pickup } from '../entities/pickup';

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement;
  private size: number;
  private map: GameMap;

  constructor(map: GameMap, size = 172) {
    this.map = map;
    this.size = size;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap';
    this.canvas.width = size;
    this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d')!;
    this.bg = document.createElement('canvas');
    this.bg.width = size;
    this.bg.height = size;
    this.prerender();
  }

  /** 静态层：草地底色 + 水域 + 区域名 + 边框（只需画一次） */
  private prerender(): void {
    const ctx = this.bg.getContext('2d')!;
    const s = this.size / this.map.width;

    ctx.fillStyle = '#5aa84d';
    ctx.fillRect(0, 0, this.size, this.size);

    // 水域
    for (const w of this.map.water) {
      ctx.fillStyle = '#4a9fe8';
      ctx.beginPath();
      ctx.arc(w.x * s, w.y * s, w.r * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // 区域名
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = 'bold 7px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const rg of this.map.regions) {
      ctx.fillText(rg.name, rg.x * s, rg.y * s);
    }

    // 边框
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, this.size - 2, this.size - 2);
  }

  update(player: Character, characters: Character[], zone: Zone, pickups: Pickup[]): void {
    const ctx = this.ctx;
    const s = this.size / this.map.width;
    ctx.clearRect(0, 0, this.size, this.size);
    ctx.drawImage(this.bg, 0, 0);

    // 毒圈：全图紫色，再把安全区圆内裁剪回干净地图 → 圈外即毒雾
    const cx = zone.center.x * s;
    const cy = zone.center.y * s;
    const cr = Math.max(0, zone.radius * s);
    ctx.fillStyle = 'rgba(150,80,220,0.4)';
    ctx.fillRect(0, 0, this.size, this.size);
    if (cr > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(this.bg, 0, 0);
      ctx.restore();
    }

    // 当前安全区白圈
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.stroke();

    // 下一圈蓝圈（决赛圈时与当前圈重合，跳过避免重复描边）
    const nx = zone.nextCenter.x * s;
    const ny = zone.nextCenter.y * s;
    const nr = Math.max(0, zone.nextRadius * s);
    if (Math.abs(nx - cx) > 1 || Math.abs(ny - cy) > 1 || Math.abs(nr - cr) > 1) {
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(nx, ny, nr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 空投（黄色亮点）
    for (const p of pickups) {
      if (p.kind === 'airdrop' && !p.taken) {
        ctx.fillStyle = 'rgba(255,210,63,0.95)';
        ctx.beginPath();
        ctx.arc(p.x * s, p.y * s, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // 角色点
    for (const c of characters) {
      if (!c.alive) continue;
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(c.x * s, c.y * s, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 玩家：白色方向箭头
    ctx.save();
    ctx.translate(player.x * s, player.y * s);
    ctx.rotate(player.aimAngle);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
