// 空投炸弹 — 从飞机上朝瞄准点投放，落地范围爆炸

import type { Character } from './character';

export class Bomb {
  x: number;
  y: number;
  /** 从飞机投下时的起始高度（视觉下落） */
  startAlt: number;
  t = 0;
  duration = 0.8;
  owner: Character | null;
  exploded = false;
  /** 爆炸半径 / 伤害 */
  radius = 95;
  damage = 65;

  constructor(x: number, y: number, startAlt: number, owner: Character | null) {
    this.x = x;
    this.y = y;
    this.startAlt = startAlt;
    this.owner = owner;
  }

  update(dt: number): void {
    this.t += dt;
    if (this.t >= this.duration) this.exploded = true;
  }
}
