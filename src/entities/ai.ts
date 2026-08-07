// AI 控制器 — 三态行为：搜刮 → 交战 → 逃命（A* 寻路导航）

import { Character, type KidConfig, type WorldRef } from './character';
import type { Pickup } from './pickup';
import { ATTACHMENTS, type WeaponDef } from '../config/weapons';
import type { Pathfinder } from '../map/pathfinding';
import type { Zone } from '../map/zone';

type AIState = 'loot' | 'combat' | 'flee';

export class AI extends Character {
  private state: AIState = 'loot';
  private path: { x: number; y: number }[] = [];
  private pathTimer = 0;
  private pathTargetKey = '';
  private strafeDir = Math.random() < 0.5 ? 1 : -1;
  private strafeFlip = 0;
  private reaction = 0.2 + Math.random() * 0.3;
  private reactTimer = 0;
  private fleeHealth: number;
  private pathfinder: Pathfinder;
  private zone: Zone;

  constructor(cfg: KidConfig, x: number, y: number, world: WorldRef, pathfinder: Pathfinder, zone: Zone) {
    super(cfg, x, y, world);
    this.fleeHealth = cfg.hp * 0.3;
    this.pathfinder = pathfinder;
    this.zone = zone;
  }

  /** 与基类 update 区分命名，避免签名冲突 */
  updateAI(dt: number, pickups: Pickup[], players: Character[]): void {
    super.update(dt);
    if (!this.alive) return;

    // 目标 = 最近的存活对手
    let target: Character | null = null;
    let bestDist = Infinity;
    for (const p of players) {
      if (p.id === this.id || !p.alive) continue;
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < bestDist) {
        bestDist = d;
        target = p;
      }
    }

    // 毒圈外 → 进圈优先于一切
    if (this.zone.outside(this.x, this.y)) {
      if (this.using) this.cancelUse();
      this.doEnterZone(dt, target);
      return;
    }

    // 自动切到更强的武器
    if (!this.using && this.weaponCount >= 2) {
      const cur = this.weapons[this.activeWeaponIndex];
      const other = this.weapons[1 - this.activeWeaponIndex];
      const score = (w: WeaponDef): number => (w.id === 'fists' ? 0 : (w.damage * w.rpm) / 60 * (w.pellets ?? 1));
      if (score(other) > score(cur) * 1.2) this.switchWeapon();
    }

    // 自我治疗（有威胁时不打药；打药期间不移动）
    if (!this.using && this.trySelfCare(players)) {
      return;
    }

    // 交战有效距离（按武器射程缩放，霰弹近、狙击远）
    const engageRange = this.weapon.id === 'fists' ? 0 : Math.max(450, this.weapon.range * 0.8);

    // 状态决策
    if (this.hp < this.fleeHealth && target) {
      this.state = 'flee';
    } else if (engageRange > 0 && target && bestDist < engageRange) {
      this.state = 'combat';
    } else {
      this.state = 'loot';
    }

    this.pathTimer -= dt;
    this.reactTimer -= dt;
    const canAct = this.reactTimer <= 0;

    switch (this.state) {
      case 'loot':
        this.doLoot(dt, pickups);
        break;
      case 'combat':
        if (target) this.doCombat(dt, target, canAct);
        else this.doLoot(dt, pickups);
        break;
      case 'flee':
        if (target) this.doFlee(dt, target);
        else this.doLoot(dt, pickups);
        break;
    }
  }

  private needAmmo(): boolean {
    return this.mag <= 0 && this.ammoCount <= 0;
  }

  /** 残血/低能量时打药，返回是否进入读条 */
  private trySelfCare(players: Character[]): boolean {
    // 附近有可见威胁 → 不打药
    for (const p of players) {
      if (p.id === this.id || !p.alive) continue;
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < 700 && this.world.map.lineOfSight(this.x, this.y, p.x, p.y)) return false;
    }
    // 残血：用最好的医疗品
    if (this.hp < 55) {
      if ((this.meds.medkit ?? 0) > 0) {
        this.startUse('med', 'medkit');
        return this.using !== null;
      }
      if ((this.meds.firstaid ?? 0) > 0) {
        this.startUse('med', 'firstaid');
        return this.using !== null;
      }
      if ((this.meds.bandage ?? 0) > 0) {
        this.startUse('med', 'bandage');
        return this.using !== null;
      }
    }
    // 低能量：补能量
    if (this.energy < 35 && this.hp > 65) {
      if ((this.boosts.painkiller ?? 0) > 0) {
        this.startUse('boost', 'painkiller');
        return this.using !== null;
      }
      if ((this.boosts.energy ?? 0) > 0) {
        this.startUse('boost', 'energy');
        return this.using !== null;
      }
    }
    return false;
  }

  // ---------- 寻路辅助 ----------
  /** 请求去往某点；同一目标路径复用 */
  private requestPath(tx: number, ty: number): void {
    const key = `${tx.toFixed(0)},${ty.toFixed(0)}`;
    if (key === this.pathTargetKey && this.path.length > 0) return;
    this.pathTargetKey = key;
    const found = this.pathfinder.findPath(this.x, this.y, tx, ty, this.world.map);
    if (found) {
      this.path = found;
      // 最后一点锚定为精确目标（触发拾取）
      this.path[this.path.length - 1] = { x: tx, y: ty };
    } else {
      // 兜底：找不到路径就直走（贴墙滑动），避免傻站
      this.path = [{ x: tx, y: ty }];
    }
    this.pathTimer = 0.6;
  }

  private moveAlongPath(dt: number): void {
    while (this.path.length > 0) {
      const wp = this.path[0];
      if (Math.hypot(wp.x - this.x, wp.y - this.y) < 22) {
        this.path.shift();
      } else {
        break;
      }
    }
    if (this.path.length === 0) return;
    const wp = this.path[0];
    this.move(wp.x - this.x, wp.y - this.y, dt);
  }

  // ---------- 进圈 ----------
  private doEnterZone(dt: number, target: Character | null): void {
    if (this.pathTimer <= 0) this.requestPath(this.zone.center.x, this.zone.center.y);
    this.moveAlongPath(dt);
    // 进圈途中若被攻击可还手
    if (target && this.weapon.id !== 'fists') {
      const d = Math.hypot(target.x - this.x, target.y - this.y);
      if (d < 500) {
        this.aimAngle = Math.atan2(target.y - this.y, target.x - this.x);
        this.tryShoot(false);
      }
    }
  }

  // ---------- 搜刮 ----------
  private doLoot(dt: number, pickups: Pickup[]): void {
    let best: Pickup | null = null;
    let bestScore = Infinity;
    for (const p of pickups) {
      if (p.taken) continue;
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      let score = d;
      // 空投：优先级最高
      if (p.kind === 'airdrop') score -= 3000;
      if (this.weapon.id === 'fists' && p.kind === 'weapon') score -= 400;
      if (this.needAmmo() && p.kind === 'ammo' && p.ammoType === this.weapon.ammo) score -= 300;
      if (p.kind === 'ammo' && p.ammoType !== this.weapon.ammo) score += 200;
      // 可用的配件
      if (
        p.kind === 'attachment' &&
        p.attachmentId &&
        this.weapon.slots?.includes(ATTACHMENTS[p.attachmentId].slot)
      ) {
        score -= 250;
      }
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (!best) {
      // 没东西可捡 → 去地图中心游荡
      this.requestPath(this.world.map.width / 2, this.world.map.height / 2);
      this.moveAlongPath(dt);
      return;
    }
    this.requestPath(best.x, best.y);
    this.moveAlongPath(dt);
  }

  // ---------- 交战 ----------
  private doCombat(dt: number, target: Character, canAct: boolean): void {
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const dist = Math.hypot(dx, dy);
    const los = this.world.map.lineOfSight(this.x, this.y, target.x, target.y);
    // 期望交战距离：按武器射程取 60%（狙击拉开、霰弹贴近）
    const desired = Math.max(180, Math.min(this.weapon.range * 0.55, 600));
    const fireRange = Math.max(300, this.weapon.range * 0.7);

    if (!los && dist > 250) {
      // 无视线：绕路接近
      if (this.pathTimer <= 0) this.requestPath(target.x, target.y);
      this.moveAlongPath(dt);
    } else {
      // 保持理想距离，横向走位
      this.strafeFlip -= dt;
      if (this.strafeFlip <= 0) {
        this.strafeFlip = 1.2 + Math.random();
        this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      }
      let mx = 0;
      let my = 0;
      const inv = dist || 1;
      if (dist > desired + 100) {
        mx = dx / inv;
        my = dy / inv;
      } else if (dist < desired - 100) {
        mx = -dx / inv;
        my = -dy / inv;
      }
      mx += (-dy / inv) * this.strafeDir * 0.7;
      my += (dx / inv) * this.strafeDir * 0.7;
      this.move(mx, my, dt);
    }

    // 瞄准 & 射击
    this.aimAngle = Math.atan2(dy, dx);
    if (canAct && dist < fireRange && los) {
      this.tryShoot(false);
      this.reactTimer = this.reaction;
    }

    // 缺弹 → 换弹
    if (this.needAmmo()) this.startReload();
  }

  // ---------- 逃命 ----------
  private doFlee(dt: number, target: Character): void {
    // 朝远离目标的方向找逃生点
    if (this.pathTimer <= 0) {
      const fx = this.x + (this.x - target.x) * 2.5;
      const fy = this.y + (this.y - target.y) * 2.5;
      this.requestPath(
        Math.max(60, Math.min(this.world.map.width - 60, fx)),
        Math.max(60, Math.min(this.world.map.height - 60, fy)),
      );
    }
    this.moveAlongPath(dt);
    const dx = this.x - target.x;
    const dy = this.y - target.y;
    this.aimAngle = Math.atan2(dy, dx);
    // 逃跑中反打
    if (this.weapon.id !== 'fists' && Math.hypot(dx, dy) < 500) this.tryShoot(false);
  }
}
