// 地面拾取物 — 武器 / 弹药 / 配件 / 空投

import type { AmmoType } from '../config/weapons';

export type PickupKind = 'weapon' | 'ammo' | 'attachment' | 'airdrop' | 'armor' | 'helmet' | 'backpack' | 'med' | 'boost';

export class Pickup {
  kind: PickupKind;
  weaponId?: string;
  ammoType?: AmmoType;
  amount?: number;
  attachmentId?: string;
  itemId?: string;
  /** 掉落护甲/头盔时保留当前耐久 */
  durability?: number;
  x: number;
  y: number;
  taken = false;
  /** 联机跨端一致的唯一 ID：静态刷新点=1..N，空投=1001..，死亡掉落=0（不同步） */
  uid = 0;
  bob = Math.random() * Math.PI * 2;
  /** 空投坠落进度 0~1（1 表示落地） */
  fall = 1;
  /** 该时间之前不可拾取（防"丢枪立刻又捡回"的无限循环），单位 ms */
  noPickUntil = 0;

  constructor(opts: {
    kind: PickupKind;
    weaponId?: string;
    ammoType?: AmmoType;
    amount?: number;
    attachmentId?: string;
    itemId?: string;
    durability?: number;
    x: number;
    y: number;
    fall?: number;
  }) {
    this.kind = opts.kind;
    this.weaponId = opts.weaponId;
    this.ammoType = opts.ammoType;
    this.amount = opts.amount;
    this.attachmentId = opts.attachmentId;
    this.itemId = opts.itemId;
    this.durability = opts.durability;
    this.x = opts.x;
    this.y = opts.y;
    this.fall = opts.fall ?? 1;
  }
}
