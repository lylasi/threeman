// 子弹实体

export interface BulletOwner {
  id: string;
  isPlayer: boolean;
}

export class Bullet {
  x: number;
  y: number;
  px: number;   // 上一帧位置（用于碰撞）
  py: number;
  vx: number;
  vy: number;
  damage: number;
  traveled = 0;
  range: number;
  owner: BulletOwner;
  color: string;
  dead = false;

  constructor(opts: {
    x: number;
    y: number;
    angle: number;
    speed: number;
    damage: number;
    range: number;
    owner: BulletOwner;
    color: string;
  }) {
    this.x = opts.x;
    this.y = opts.y;
    this.px = opts.x;
    this.py = opts.y;
    this.vx = Math.cos(opts.angle) * opts.speed;
    this.vy = Math.sin(opts.angle) * opts.speed;
    this.damage = opts.damage;
    this.range = opts.range;
    this.owner = opts.owner;
    this.color = opts.color;
  }

  update(dt: number): void {
    this.px = this.x;
    this.py = this.y;
    // 分步移动，防止穿墙
    const steps = 3;
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.x += this.vx * sdt;
      this.y += this.vy * sdt;
      this.traveled += Math.hypot(this.vx, this.vy) * sdt;
      if (this.traveled >= this.range) {
        this.dead = true;
        break;
      }
    }
  }
}
