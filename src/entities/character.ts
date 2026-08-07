// 角色基类 — 三个小孩共用（移动 / 血量 / 射击 / 换弹 / 近战）

import type { AmmoType, WeaponDef, AttachSlot, AttachmentDef } from '../config/weapons';
import { WEAPONS } from '../config/weapons';
import type { ArmorDef, HelmetDef, MedDef, BoostDef } from '../config/items';
import { MEDS, BOOSTS, BASE_CAPACITY, BACKPACKS, ITEM_WEIGHT } from '../config/items';
import { Bullet, type BulletOwner } from './bullet';
import type { GameMap } from '../map/map';
import type { Vehicle } from './vehicle';

/** 游戏世界提供给角色的能力接口（由 Game 实现，避免循环依赖） */
export interface WorldRef {
  map: GameMap;
  spawnBullet(b: Bullet): void;
  /** 近战判定：攻击者朝 angle 方向 range 距离内的敌人 */
  meleeHit(attacker: Character, angle: number, range: number): void;
  onShotFired(ch: Character): void;
  /** 返回 attacker 朝 angle 方向 cone 角度内、range 距离内最近的存活敌人（触屏自动开火用） */
  targetInCone(attacker: Character, angle: number, range: number, cone: number): Character | null;
  /** 返回指定位置最近的可乘坐载具（无人驾驶、未报废） */
  nearestVehicle(x: number, y: number): Vehicle | null;
  /** 飞机技能：朝目标点投放炸弹 */
  dropBomb(x: number, y: number, startAlt: number, owner: Character): void;
}

export interface KidConfig {
  id: string;
  name: string;
  color: string;
  accent: string;
  hp: number;
  speed: number;
  /** 伤害倍率（默认 1，可用来做角色特性/平衡） */
  damageMul?: number;
}

export class Character {
  id: string;
  name: string;
  color: string;
  accent: string;
  isPlayer = false;
  /** 伤害倍率（默认 1，可用来做角色特性/平衡） */
  damageMul = 1;
  /** 正在驾驶的载具（在车内时非空） */
  vehicle: Vehicle | null = null;
  /** 飞机导弹技能冷却（秒） */
  missileCd = 0;

  x: number;
  y: number;
  /** 是否蹲伏（降低命中半径 + 减速） */
  crouched = false;
  private _r = 16;
  /** 命中/渲染半径（蹲伏时缩小，更难被击中） */
  get r(): number {
    return this.crouched ? 11 : this._r;
  }
  hp: number;
  maxHp: number;
  speed: number;
  alive = true;
  kills = 0;
  totalDamage = 0;

  /** 武器槽位（最多 2 把：主+副），每把独立弹匣与配件 */
  private slots: {
    def: WeaponDef;
    mag: number;
    attachments: Partial<Record<AttachSlot, AttachmentDef>>;
  }[] = [{ def: WEAPONS.fists, mag: Infinity, attachments: {} }];
  private activeIndex = 0;
  reserve: Partial<Record<AmmoType, number>> = {};
  aimAngle = 0;

  get weapon(): WeaponDef {
    return this.slots[this.activeIndex]?.def ?? WEAPONS.fists;
  }

  get mag(): number {
    return this.slots[this.activeIndex]?.mag ?? 0;
  }

  set mag(v: number) {
    const s = this.slots[this.activeIndex];
    if (s) s.mag = v;
  }

  get attachments(): Partial<Record<AttachSlot, AttachmentDef>> {
    return this.slots[this.activeIndex]?.attachments ?? {};
  }

  set attachments(v: Partial<Record<AttachSlot, AttachmentDef>>) {
    const s = this.slots[this.activeIndex];
    if (s) s.attachments = v;
  }

  get weaponCount(): number {
    return this.slots.length;
  }

  get activeWeaponIndex(): number {
    return this.activeIndex;
  }

  get weapons(): WeaponDef[] {
    return this.slots.map((s) => s.def);
  }

  // ---------- 装备 ----------
  armor: { level: 1 | 2 | 3; reduction: number; durability: number; maxDurability: number } | null = null;
  helmet: { level: 1 | 2 | 3; reduction: number; durability: number; maxDurability: number } | null = null;
  backpack: 0 | 1 | 2 | 3 = 0;
  meds: Record<string, number> = {};
  boosts: Record<string, number> = {};
  energy = 0;
  /** 使用道具读条 */
  using: { kind: 'med' | 'boost'; itemId: string; endAt: number } | null = null;

  private cooldown = 0;
  reloading = false;
  private reloadEnd = 0;
  private hitFlash = 0;
  private lastHitDir = 0;

  protected world: WorldRef;

  constructor(cfg: KidConfig, x: number, y: number, world: WorldRef) {
    this.id = cfg.id;
    this.name = cfg.name;
    this.color = cfg.color;
    this.accent = cfg.accent;
    this.maxHp = cfg.hp;
    this.hp = cfg.hp;
    this.speed = cfg.speed;
    this.damageMul = cfg.damageMul ?? 1;
    this.x = x;
    this.y = y;
    this.world = world;
    this.mag = this.weapon.magSize;
  }

  get ammoCount(): number {
    return this.reserve[this.weapon.ammo] ?? 0;
  }

  /** 携带容量 */
  get capacity(): number {
    return this.backpack > 0 ? BACKPACKS[`backpack${this.backpack}`] : BASE_CAPACITY;
  }

  /** 当前携带重量（弹药 1/发，药品 4/个） */
  get carryWeight(): number {
    let w = 0;
    for (const k in this.reserve) w += this.reserve[k as AmmoType] ?? 0;
    for (const k in this.meds) w += (this.meds[k] ?? 0) * ITEM_WEIGHT;
    for (const k in this.boosts) w += (this.boosts[k] ?? 0) * ITEM_WEIGHT;
    return w;
  }

  /** 最近是否受击（用于渲染受击闪烁） */
  get flashing(): boolean {
    return this.hitFlash > 0;
  }

  get inVehicle(): boolean {
    return this.vehicle !== null;
  }

  // ---------- 配件有效属性 ----------
  private get equiped(): AttachmentDef[] {
    return Object.values(this.attachments).filter((a): a is AttachmentDef => !!a);
  }

  get effSpread(): number {
    let m = 1;
    for (const a of this.equiped) m *= a.spreadMul ?? 1;
    return this.weapon.spread * m;
  }

  get effSpreadADS(): number {
    let m = 1;
    for (const a of this.equiped) m *= a.spreadAdsMul ?? 1;
    return this.weapon.spreadADS * m;
  }

  get effMagSize(): number {
    let bonus = 0;
    for (const a of this.equiped) bonus += a.magBonus ?? 0;
    return this.weapon.magSize + bonus;
  }

  get effReload(): number {
    let m = 1;
    for (const a of this.equiped) m *= a.reloadMul ?? 1;
    return this.weapon.reloadTime * m;
  }

  get effQuiet(): boolean {
    return this.equiped.some((a) => a.quiet);
  }

  get equippedScope(): AttachmentDef | undefined {
    return this.attachments.scope;
  }

  /** 尝试装配配件到当前武器；槽位不支持或已满返回 false */
  tryAttach(a: AttachmentDef): boolean {
    if (this.weapon.id === 'fists' || !this.weapon.slots?.includes(a.slot)) return false;
    const replaced = this.attachments[a.slot];
    if (replaced?.id === a.id) return false;
    this.attachments[a.slot] = a;
    this.cancelReload();
    // 换弹匣时当前弹药数保持不变，容量随之变化
    return true;
  }

  update(dt: number): void {
    this.cooldown -= dt;
    if (this.hitFlash > 0) this.hitFlash -= dt;
    if (this.reloading && performance.now() >= this.reloadEnd) {
      this.reloading = false;
      this.finishReload();
    }

    // 使用道具完成
    if (this.using && performance.now() >= this.using.endAt) {
      this.finishUse();
    }

    // 能量：衰减 + 高能量回血
    this.energy = Math.max(0, this.energy - 2 * dt);
    if (this.energy > 60 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + 4 * dt);
    }

    // 技能冷却
    this.missileCd = Math.max(0, this.missileCd - dt);
  }

  // ---------- 移动 ----------
  protected move(dx: number, dy: number, dt: number): void {
    if (dx === 0 && dy === 0) return;
    const len = Math.hypot(dx, dy);
    const sp = this.speed * dt;
    // 水里减速 20%（即 80% 速度）；蹲伏再减速 45%
    const speedFactor = (this.world.map.inWater(this.x, this.y) ? 0.8 : 1) * (this.crouched ? 0.55 : 1);
    const nx = (dx / len) * sp * speedFactor;
    const ny = (dy / len) * sp * speedFactor;
    const bx = this.x;
    const by = this.y;

    // 轴分离移动：X 轴移动后再沿 X 滑动 Y，实现贴墙滑行
    const rx = this.world.map.resolve(this.x + nx, this.y, this.r);
    this.x = rx.x;
    const ry = this.world.map.resolve(this.x, this.y + ny, this.r);
    this.y = ry.y;

    // 贴墙滑动辅助：主方向完全被挡时，尝试沿障碍物表面侧向滑开，避免卡住
    if (Math.hypot(this.x - bx, this.y - by) < 0.5) {
      const perp: [number, number][] = [
        [-ny, nx], [ny, -nx], [nx, 0], [ny, 0], [0, nx], [0, ny],
      ];
      for (const [px, py] of perp) {
        if (Math.hypot(px, py) < 0.01) continue;
        const plen = Math.hypot(px, py);
        const ex = this.x;
        const ey = this.y;
        const rxs = this.world.map.resolve(this.x + (px / plen) * sp, this.y, this.r);
        const rys = this.world.map.resolve(rxs.x, this.y + (py / plen) * sp, this.r);
        this.x = rxs.x;
        this.y = rys.y;
        if (Math.hypot(this.x - ex, this.y - ey) > 0.5) break;
      }
    }
  }

  // ---------- 射击 ----------
  /** 尝试开火；返回是否实际开火。fists 走近战逻辑。 */
  tryShoot(ads: boolean): boolean {
    if (!this.alive || this.reloading || this.using) return false;
    // 水域里无法射击（设计 §3.2：减速 + 不能射击）
    if (this.world.map.inWater(this.x, this.y)) return false;

    const def = this.weapon;
    if (def.id === 'fists') {
      if (this.cooldown > 0) return false;
      this.cooldown = 60 / def.rpm;
      this.world.meleeHit(this, this.aimAngle, def.meleeRange ?? 70);
      this.world.onShotFired(this);
      return true;
    }

    if (this.cooldown > 0) return false;
    if (this.mag <= 0) {
      this.startReload();
      return false;
    }

    this.cooldown = 60 / def.rpm;
    this.mag--;

    const spread = ads ? this.effSpreadADS : this.effSpread;
    const angle = this.aimAngle + (Math.random() - 0.5) * 2 * spread;
    const pellets = def.pellets ?? 1;
    for (let i = 0; i < pellets; i++) {
      const a = pellets === 1 ? angle : angle + (Math.random() - 0.5) * 0.06;
      const bullet = new Bullet({
        x: this.x + Math.cos(a) * (this.r + 6),
        y: this.y + Math.sin(a) * (this.r + 6),
        angle: a,
        speed: def.bulletSpeed,
        damage: def.damage * (this.damageMul ?? 1),
        range: def.range,
        owner: { id: this.id, isPlayer: this.isPlayer },
        color: def.color,
      });
      this.world.spawnBullet(bullet);
    }
    this.world.onShotFired(this);
    if (this.mag <= 0) this.startReload();
    return true;
  }

  startReload(): void {
    if (this.reloading || this.mag >= this.effMagSize || this.ammoCount <= 0) return;
    this.reloading = true;
    this.reloadEnd = performance.now() + this.effReload * 1000;
  }

  private finishReload(): void {
    const def = this.weapon;
    if (def.id === 'fists') return;
    const need = this.effMagSize - this.mag;
    const take = Math.min(need, this.reserve[def.ammo] ?? 0);
    this.reserve[def.ammo] = (this.reserve[def.ammo] ?? 0) - take;
    this.mag += take;
  }

  cancelReload(): void {
    this.reloading = false;
  }

  // ---------- 拾取 / 切枪 ----------
  /** 拾取武器：优先替换拳头槽；有空槽则放入并切过去；两槽都是真武器则替换当前并返回旧武器（供掉落） */
  pickupWeapon(w: WeaponDef): WeaponDef | null {
    // 拳头不算武器，优先替换
    const fistIdx = this.slots.findIndex((s) => s.def.id === 'fists');
    if (fistIdx >= 0) {
      this.slots[fistIdx] = { def: w, mag: w.magSize, attachments: {} };
      this.activeIndex = fistIdx;
      this.cancelReload();
      return null;
    }
    if (this.slots.length < 2) {
      this.slots.push({ def: w, mag: w.magSize, attachments: {} });
      this.activeIndex = this.slots.length - 1;
      this.cancelReload();
      return null;
    }
    const replaced = this.slots[this.activeIndex].def;
    this.slots[this.activeIndex] = { def: w, mag: w.magSize, attachments: {} };
    this.cancelReload();
    return replaced;
  }

  /** 主副武器切换（Q） */
  switchWeapon(): void {
    if (this.slots.length < 2) return;
    this.activeIndex = this.activeIndex === 0 ? 1 : 0;
    this.cancelReload();
  }

  /** 拾取弹药（受容量限制），返回实际拾取数量 */
  pickupAmmo(ammo: AmmoType, amount: number): number {
    const room = this.capacity - this.carryWeight;
    if (room <= 0) return 0;
    const take = Math.min(amount, room);
    this.reserve[ammo] = (this.reserve[ammo] ?? 0) + take;
    return take;
  }

  pickupArmor(def: ArmorDef, durability?: number): void {
    this.armor = {
      level: def.level,
      reduction: def.reduction,
      durability: durability ?? def.durability,
      maxDurability: def.durability,
    };
  }

  pickupHelmet(def: HelmetDef, durability?: number): void {
    this.helmet = {
      level: def.level,
      reduction: def.reduction,
      durability: durability ?? def.durability,
      maxDurability: def.durability,
    };
  }

  pickupBackpack(level: number): void {
    this.backpack = Math.max(this.backpack, level) as 0 | 1 | 2 | 3;
  }

  pickupMed(id: string): boolean {
    if (this.carryWeight + ITEM_WEIGHT > this.capacity) return false;
    this.meds[id] = (this.meds[id] ?? 0) + 1;
    return true;
  }

  pickupBoost(id: string): boolean {
    if (this.carryWeight + ITEM_WEIGHT > this.capacity) return false;
    this.boosts[id] = (this.boosts[id] ?? 0) + 1;
    return true;
  }

  // ---------- 使用道具 ----------
  startUse(kind: 'med' | 'boost', itemId: string): void {
    if (!this.alive || this.using || this.reloading) return;
    const def: MedDef | BoostDef | undefined = kind === 'med' ? MEDS[itemId] : BOOSTS[itemId];
    if (!def) return;
    const count = kind === 'med' ? this.meds[itemId] ?? 0 : this.boosts[itemId] ?? 0;
    if (count <= 0) return;
    this.using = { kind, itemId, endAt: performance.now() + def.useTime * 1000 };
    this.cancelReload();
  }

  private finishUse(): void {
    const u = this.using;
    this.using = null;
    if (!u) return;
    if (u.kind === 'med') {
      const item = MEDS[u.itemId];
      if (item && this.meds[u.itemId] > 0) {
        this.meds[u.itemId]--;
        this.hp = Math.min(this.maxHp, this.hp + item.heal);
      }
    } else {
      const item = BOOSTS[u.itemId];
      if (item && this.boosts[u.itemId] > 0) {
        this.boosts[u.itemId]--;
        this.energy = Math.min(100, this.energy + item.energy);
      }
    }
  }

  cancelUse(): void {
    this.using = null;
  }

  /** 联机：应用远程玩家的移动/瞄准输入（射击由 shoot 事件驱动，不在本地开火） */
  applyRemote(mx: number, my: number, aim: number, dt: number, crouch = false): void {
    if (!this.alive) return;
    this.aimAngle = aim;
    if (this.vehicle) {
      // 远程玩家在车里：驾驶载具而不是步行（跨端同一套物理，位置由状态同步校正）
      this.vehicle.drive(mx, my, dt);
      this.x = this.vehicle.x;
      this.y = this.vehicle.y;
    } else {
      this.crouched = crouch;
      this.move(mx, my, dt);
    }
  }

  // ---------- 受击 ----------
  /** 结算伤害；bypassArmor=true 时无视护甲/头盔（毒圈）；headshot 时 2 倍伤害且只受头盔减伤 */
  takeDamage(dmg: number, fromAngle: number, bypassArmor = false, headshot = false): void {
    if (!this.alive) return;
    let d = headshot ? dmg * 2 : dmg;

    if (!bypassArmor) {
      if (headshot) {
        // 爆头：只受头盔百分比减伤（消耗耐久），防弹衣不生效
        if (this.helmet && this.helmet.durability > 0) {
          const absorbed = Math.min(d * this.helmet.reduction, this.helmet.durability);
          this.helmet.durability -= absorbed;
          d -= absorbed;
          if (this.helmet.durability <= 0) this.helmet = null;
        }
      } else {
        // 身体：防弹衣按比例吸收（消耗耐久）
        if (this.armor && this.armor.durability > 0) {
          const absorbed = Math.min(d * this.armor.reduction, this.armor.durability);
          this.armor.durability -= absorbed;
          d -= absorbed;
          if (this.armor.durability <= 0) this.armor = null;
        }
      }
      d = Math.max(1, Math.round(d));
    }

    this.hp -= d;
    this.hitFlash = 0.12;
    this.lastHitDir = fromAngle;
    // 受击打断使用道具
    if (this.using) this.cancelUse();
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
  }

  /** 屏幕红闪方向（0=无, 1=上, 2=下, 3=左, 4=右）。lastHitDir 是从受害者指向攻击者的角度。 */
  getHitDir(): number {
    if (this.hitFlash <= 0) return 0;
    const deg = ((this.lastHitDir * 180) / Math.PI + 360) % 360;
    if (deg < 45 || deg >= 315) return 4; // 攻击者在右
    if (deg < 135) return 2;              // 攻击者在下方
    if (deg < 225) return 3;              // 攻击者在左
    return 1;                             // 攻击者在上
  }
}
