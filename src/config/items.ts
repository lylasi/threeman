// 装备物资数据表 — 护甲 / 头盔 / 背包 / 医疗品 / 能量道具

export interface ArmorDef {
  level: 1 | 2 | 3;
  name: string;
  reduction: number;  // 减伤比例
  durability: number; // 耐久
}

export const ARMORS: Record<string, ArmorDef> = {
  armor1: { level: 1, name: '1级防弹衣', reduction: 0.3, durability: 120 },
  armor2: { level: 2, name: '2级防弹衣', reduction: 0.4, durability: 180 },
  armor3: { level: 3, name: '3级防弹衣', reduction: 0.55, durability: 250 },
};

export interface HelmetDef {
  level: 1 | 2 | 3;
  name: string;
  reduction: number;  // 爆头减伤比例（0.3/0.4/0.55），仅爆头时生效
  durability: number;
}

export const HELMETS: Record<string, HelmetDef> = {
  helmet1: { level: 1, name: '1级头盔', reduction: 0.3, durability: 60 },
  helmet2: { level: 2, name: '2级头盔', reduction: 0.4, durability: 80 },
  helmet3: { level: 3, name: '3级头盔', reduction: 0.55, durability: 100 },
};

/** 背包容量（0=无背包基准容量） */
export const BASE_CAPACITY = 150;
export const BACKPACKS: Record<string, number> = {
  backpack1: 150,
  backpack2: 200,
  backpack3: 250,
};
export const BACKPACK_NAMES: Record<string, string> = {
  backpack1: '1级背包',
  backpack2: '2级背包',
  backpack3: '3级背包',
};

export interface MedDef {
  name: string;
  heal: number;
  useTime: number;
  icon: string;
  hotkey: string;
}

export const MEDS: Record<string, MedDef> = {
  bandage: { name: '绷带', heal: 10, useTime: 2, icon: '🩹', hotkey: '1' },
  firstaid: { name: '急救包', heal: 75, useTime: 5, icon: '⛑', hotkey: '2' },
  medkit: { name: '医疗箱', heal: 100, useTime: 7, icon: '🧰', hotkey: '3' },
};

export interface BoostDef {
  name: string;
  energy: number;
  useTime: number;
  icon: string;
  hotkey: string;
}

export const BOOSTS: Record<string, BoostDef> = {
  energy: { name: '能量饮料', energy: 40, useTime: 3, icon: '🥤', hotkey: '4' },
  painkiller: { name: '止痛药', energy: 60, useTime: 5, icon: '💊', hotkey: '5' },
};

/** 物品重量（弹药 1/发，药品 4/个） */
export const ITEM_WEIGHT = 4;

export const ARMOR_COLORS: Record<number, string> = { 1: '#8fdc7f', 2: '#4a9fff', 3: '#b86cff' };
