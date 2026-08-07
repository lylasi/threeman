// 缩圈机制 — 安全区逐轮收缩，圈外毒雾伤害递增
// 参考《和平精英》：白圈=当前安全区，蓝圈=下一圈，毒雾在圈外
// 时间驱动：状态完全由「对局已过秒数」决定，联机各端用统一时钟，从根上消除帧率漂移

import type { Camera } from '../engine/camera';
import { mulberry32 } from '../utils/rng';

interface Round {
  radius: number;   // 缩小后的安全区半径
  interval: number; // 缩到该半径后的停留秒数
  poison: number;   // 该阶段毒圈每秒伤害
  shrink: number;   // 缩小过程秒数
}

const ROUNDS: Round[] = [
  { radius: 1250, interval: 75, poison: 2, shrink: 6 },
  { radius: 860, interval: 60, poison: 4, shrink: 6 },
  { radius: 560, interval: 60, poison: 8, shrink: 5 },
  { radius: 350, interval: 55, poison: 15, shrink: 5 },
  { radius: 200, interval: 50, poison: 15, shrink: 4 },
];

/** 时间线上的一段：等待（wait）或缩圈（shrink） */
interface TimelineEntry {
  kind: 'wait' | 'shrink';
  start: number;
  end: number;
  /** wait：结算中心；shrink：目标中心 */
  center: { x: number; y: number };
  /** wait：结算半径；shrink：目标半径 */
  radius: number;
  /** shrink 起始中心/半径 */
  fromCenter?: { x: number; y: number };
  fromRadius?: number;
  /** 该状态生效的毒圈每秒伤害 */
  poison: number;
  /** wait 状态指向的下一次缩圈目标（蓝圈） */
  nextCenter?: { x: number; y: number };
  nextRadius?: number;
}

export class Zone {
  center = { x: 1200, y: 1200 };
  radius: number;
  nextCenter = { x: 1200, y: 1200 };
  nextRadius = 0;
  /** 当前毒圈每秒伤害 */
  poisonDamage = 1;
  /** 当前阶段下标：-1 表示初始（未开始第一轮），0..4 对应各轮 */
  private phase = -1;
  private shrinking = false;
  private phaseTimer = 0;

  private worldW: number;
  private worldH: number;
  private mapCenter = { x: 0, y: 0 };
  private initialRadius: number;
  /** 种子随机：联机时各端用同一种子保证下一圈位置一致 */
  private rand: () => number;
  private timeline: TimelineEntry[] = [];
  private overlay: HTMLCanvasElement | null = null;

  constructor(worldW: number, worldH: number, seed?: number) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.mapCenter = { x: worldW / 2, y: worldH / 2 };
    // 初始安全区：覆盖全图
    this.initialRadius = Math.hypot(worldW, worldH) / 1.4;
    this.radius = this.initialRadius;
    this.rand = seed != null ? mulberry32(seed) : Math.random;
    this.buildTimeline();
    this.update(0);
  }

  /** 预计算整条缩圈时间线（含各轮下一圈中心，同 seed 跨端完全一致） */
  private buildTimeline(): void {
    let t = 0;
    let curCenter = { ...this.mapCenter };
    let curRadius = this.initialRadius;

    // 初始等待期
    this.timeline.push({
      kind: 'wait',
      start: 0,
      end: ROUNDS[0].interval,
      center: curCenter,
      radius: curRadius,
      poison: 1,
      nextCenter: this.pickNext(curCenter, curRadius, ROUNDS[0].radius),
      nextRadius: ROUNDS[0].radius,
    });
    t = ROUNDS[0].interval;

    for (let i = 0; i < ROUNDS.length; i++) {
      const toCenter = this.pickNext(curCenter, curRadius, ROUNDS[i].radius);
      const shrinkEnd = t + ROUNDS[i].shrink;
      const waitEnd = shrinkEnd + ROUNDS[i].interval;
      this.timeline.push({
        kind: 'shrink',
        start: t,
        end: shrinkEnd,
        fromCenter: curCenter,
        fromRadius: curRadius,
        center: toCenter,
        radius: ROUNDS[i].radius,
        poison: i === 0 ? 1 : ROUNDS[i - 1].poison, // 缩圈期间沿用上一阶段毒伤
      });
      this.timeline.push({
        kind: 'wait',
        start: shrinkEnd,
        end: waitEnd,
        center: toCenter,
        radius: ROUNDS[i].radius,
        poison: ROUNDS[i].poison,
        nextCenter: i + 1 < ROUNDS.length ? this.pickNext(toCenter, ROUNDS[i].radius, ROUNDS[i + 1].radius) : toCenter,
        nextRadius: i + 1 < ROUNDS.length ? ROUNDS[i + 1].radius : ROUNDS[i].radius,
      });
      curCenter = toCenter;
      curRadius = ROUNDS[i].radius;
      t = waitEnd;
    }
  }

  /** 下一圈中心：在当前圈内随机偏移，略微偏向地图中心，保证新圈完整落在图内 */
  private pickNext(from: { x: number; y: number }, fromR: number, toR: number): { x: number; y: number } {
    const maxOff = Math.max(0, fromR - toR - 60);
    const angle = this.rand() * Math.PI * 2;
    const off = this.rand() * maxOff;
    let x = from.x + Math.cos(angle) * off;
    let y = from.y + Math.sin(angle) * off;
    // 偏向地图中心，让决赛圈自然汇聚到中央
    x += (this.mapCenter.x - x) * 0.35;
    y += (this.mapCenter.y - y) * 0.35;
    const m = toR + 60;
    x = Math.max(m, Math.min(this.worldW - m, x));
    y = Math.max(m, Math.min(this.worldH - m, y));
    return { x, y };
  }

  /** 是否在安全区内 */
  contains(x: number, y: number): boolean {
    const dx = x - this.center.x;
    const dy = y - this.center.y;
    return dx * dx + dy * dy <= this.radius * this.radius;
  }

  outside(x: number, y: number): boolean {
    return !this.contains(x, y);
  }

  /** 距下一波缩圈的剩余秒数（等待期）；缩圈中返回 0 */
  get countdown(): number | null {
    if (this.shrinking) return 0;
    if (this.phase >= ROUNDS.length - 1) return null; // 决赛圈不再缩
    return Math.max(0, this.phaseTimer);
  }

  /** 当前圈序号（从 1 开始；共 ROUNDS.length 轮，决赛圈也显示最后一轮） */
  get phaseLabel(): number {
    return Math.max(1, Math.min(ROUNDS.length, this.phase + 2));
  }

  get isShrinking(): boolean {
    return this.shrinking;
  }

  /**
   * 时间驱动：elapsed = 对局已过秒数。
   * 单机由本地累计时间驱动；联机各端用服务器开赛时刻对齐的统一时钟 → 缩圈不漂移。
   */
  update(elapsed: number): void {
    for (let i = 0; i < this.timeline.length; i++) {
      const e = this.timeline[i];
      if (elapsed >= e.end) continue;
      if (e.kind === 'shrink') {
        this.shrinking = true;
        this.phase = i === 0 ? -1 : Math.floor((i - 1) / 2);
        const prog = Math.min(1, (elapsed - e.start) / (e.end - e.start));
        const ease = prog * prog * (3 - 2 * prog); // smoothstep
        const fx = e.fromCenter?.x ?? this.center.x;
        const fy = e.fromCenter?.y ?? this.center.y;
        const fr = e.fromRadius ?? this.radius;
        this.center = { x: fx + (e.center.x - fx) * ease, y: fy + (e.center.y - fy) * ease };
        this.radius = fr + (e.radius - fr) * ease;
        this.nextCenter = e.center;
        this.nextRadius = e.radius;
        this.poisonDamage = e.poison;
        this.phaseTimer = 0;
      } else {
        this.shrinking = false;
        this.phase = i === 0 ? -1 : Math.floor((i - 1) / 2);
        this.center = e.center;
        this.radius = e.radius;
        this.nextCenter = e.nextCenter ?? e.center;
        this.nextRadius = e.nextRadius ?? e.radius;
        this.poisonDamage = e.poison;
        this.phaseTimer = e.end - elapsed;
      }
      return;
    }
    // 决赛圈：时间线走完，保持最后一轮状态
    const last = this.timeline[this.timeline.length - 1];
    this.shrinking = false;
    this.phase = ROUNDS.length - 1;
    this.center = last.center;
    this.radius = last.radius;
    this.nextCenter = last.center;
    this.nextRadius = last.radius;
    this.poisonDamage = last.poison;
    this.phaseTimer = 0;
  }

  /** 渲染毒圈：紫色毒雾遮罩 + 白色安全圈 + 蓝色下一圈（屏幕空间叠加） */
  renderOverlay(ctx: CanvasRenderingContext2D, camera: Camera, viewW: number, viewH: number): void {
    if (!this.overlay || this.overlay.width !== viewW || this.overlay.height !== viewH) {
      this.overlay = document.createElement('canvas');
      this.overlay.width = viewW;
      this.overlay.height = viewH;
    }
    const o = this.overlay.getContext('2d')!;
    o.clearRect(0, 0, viewW, viewH);

    // 世界坐标 → 屏幕：需要乘摄像机缩放（小屏视野拉远时遮罩位置/半径同步）
    const sc = camera.scale;
    // 毒雾
    o.fillStyle = 'rgba(160,80,220,0.16)';
    o.fillRect(0, 0, viewW, viewH);
    o.globalCompositeOperation = 'destination-out';
    o.beginPath();
    o.arc((this.center.x - camera.x) * sc, (this.center.y - camera.y) * sc, this.radius * sc, 0, Math.PI * 2);
    o.fill();
    o.globalCompositeOperation = 'source-over';

    // 当前安全区白圈（虚线）
    o.strokeStyle = 'rgba(255,255,255,0.9)';
    o.lineWidth = 3;
    o.setLineDash([10, 8]);
    o.beginPath();
    o.arc((this.center.x - camera.x) * sc, (this.center.y - camera.y) * sc, this.radius * sc, 0, Math.PI * 2);
    o.stroke();
    o.setLineDash([]);

    // 下一圈蓝圈
    if (!this.shrinking && this.phase < ROUNDS.length - 1) {
      o.strokeStyle = 'rgba(80,160,255,0.9)';
      o.lineWidth = 3;
      o.beginPath();
      o.arc((this.nextCenter.x - camera.x) * sc, (this.nextCenter.y - camera.y) * sc, this.nextRadius * sc, 0, Math.PI * 2);
      o.stroke();
    }

    ctx.drawImage(this.overlay, 0, 0);
  }
}
