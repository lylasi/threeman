// 玩家控制器 — WASD 移动、鼠标/触摸瞄准射击

import { Character, type KidConfig, type WorldRef } from './character';
import type { Input } from '../engine/input';
import type { TouchControls } from '../engine/touch';

const ITEM_KEYS: Record<string, ['med' | 'boost', string]> = {
  '1': ['med', 'bandage'],
  '2': ['med', 'firstaid'],
  '3': ['med', 'medkit'],
  '4': ['boost', 'energy'],
  '5': ['boost', 'painkiller'],
};

export class Player extends Character {
  private input: Input;
  private touch: TouchControls | null;
  /** 鼠标在世界坐标中的位置（由 Game 每帧注入） */
  pointerX = 0;
  pointerY = 0;
  ads = false;
  private qHeld = false;
  private eHeld = false;
  private fireHeld = false;

  constructor(cfg: KidConfig, x: number, y: number, world: WorldRef, input: Input, touch: TouchControls | null) {
    super(cfg, x, y, world);
    this.isPlayer = true;
    this.input = input;
    this.touch = touch;
  }

  update(dt: number): void {
    super.update(dt);
    if (!this.alive) return;

    // 使用道具：读条期间不能移动/射击（瞄准方向跟随最近输入）
    if (this.using) {
      this.updateAim();
      return;
    }

    // 移动：键盘 WASD 或 左虚拟摇杆
    const up = this.input.down('KeyW', 'ArrowUp') ? 1 : 0;
    const down = this.input.down('KeyS', 'ArrowDown') ? 1 : 0;
    const left = this.input.down('KeyA', 'ArrowLeft') ? 1 : 0;
    const right = this.input.down('KeyD', 'ArrowRight') ? 1 : 0;
    let mx = right - left;
    let my = down - up;
    if (this.touch && this.touch.active && (this.touch.moveX !== 0 || this.touch.moveY !== 0)) {
      mx = this.touch.moveX;
      my = this.touch.moveY;
    }

    // 在载具里：驾驶载具而非角色移动
    if (this.vehicle) {
      this.vehicle.drive(mx, my, dt);
      this.x = this.vehicle.x;
      this.y = this.vehicle.y;
    } else {
      this.move(mx, my, dt);
    }

    // 上车 / 下车（E 键）
    const e = this.input.down('KeyE');
    if (e && !this.eHeld) this.toggleVehicle();
    this.eHeld = e;
    if (this.touch && this.touch.active && this.touch.consumeVehicle()) this.toggleVehicle();

    // 蹲伏：键盘按住 Ctrl 或触屏点按切换（驾驶中强制站起）
    this.crouched = !this.vehicle && (this.input.down('ControlLeft', 'ControlRight') || (this.touch?.crouch ?? false));

    // 瞄准：触摸右摇杆优先，否则用鼠标指向
    this.updateAim();

    // 开镜 & 射击（右键 或 Shift 键 或 手机 🎯 按钮）
    this.ads = this.input.rightDown || this.input.down('ShiftLeft', 'ShiftRight') || (this.touch?.ads ?? false);
    let fire = this.input.mouseDown || (this.touch?.firing ?? false);
    // 触屏瞄准即开火：右摇杆拖动时，枪口扫到敌人就自动射击（转动与射击同根手指）
    if (this.touch && this.touch.active && this.touch.aiming) {
      const def = this.weapon;
      const range = def.id === 'fists' ? (def.meleeRange ?? 70) : def.range * 0.7;
      if (this.world.targetInCone(this, this.aimAngle, range, 0.5)) fire = true;
    }
    if (fire) this.tryShoot(this.ads);

    // 换弹
    if (this.input.down('KeyR')) this.startReload();

    // 切枪（Q 键，按一下切换；触屏走按钮）
    const q = this.input.down('KeyQ');
    if (q && !this.qHeld) this.switchWeapon();
    this.qHeld = q;
    if (this.touch && this.touch.active && this.touch.consumeSwitch()) this.switchWeapon();

    // 飞机导弹技能：绑定攻击键（左键 / 🔥 开火键），按下瞬间发射，20 秒冷却
    const rawFire = this.input.mouseDown || (this.touch?.firing ?? false);
    const fireEdge = rawFire && !this.fireHeld;
    this.fireHeld = rawFire;
    if (this.vehicle?.flying && fireEdge && this.missileCd <= 0) {
      const tx = this.x + Math.cos(this.aimAngle) * 250;
      const ty = this.y + Math.sin(this.aimAngle) * 250;
      this.world.dropBomb(tx, ty, this.vehicle.altitude, this);
      this.missileCd = 20;
    }

    // 使用道具：触摸按钮（1-5 键同样适用）
    if (this.input.down('Digit1')) this.startUse('med', 'bandage');
    if (this.input.down('Digit2')) this.startUse('med', 'firstaid');
    if (this.input.down('Digit3')) this.startUse('med', 'medkit');
    if (this.input.down('Digit4')) this.startUse('boost', 'energy');
    if (this.input.down('Digit5')) this.startUse('boost', 'painkiller');
    if (this.touch && this.touch.active) {
      const k = this.touch.consumeItem();
      if (k) {
        const map = ITEM_KEYS[k];
        if (map) this.startUse(map[0], map[1]);
      }
    }
  }

  /** 上车 / 下车 */
  private toggleVehicle(): void {
    if (this.vehicle) {
      this.vehicle.ejectDriver();
      return;
    }
    const v = this.world.nearestVehicle(this.x, this.y);
    if (v) v.enter(this);
  }

  private updateAim(): void {
    const t = this.touch;
    if (t && t.active && t.aiming && (t.aimX !== 0 || t.aimY !== 0)) {
      this.aimAngle = Math.atan2(t.aimY, t.aimX);
    } else if (!(t && t.active)) {
      // 桌面端：瞄准鼠标所在世界坐标
      this.aimAngle = Math.atan2(this.pointerY - this.y, this.pointerX - this.x);
    }
    // 触屏且未拖动右摇杆：保持上次瞄准方向
  }
}
