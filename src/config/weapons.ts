// 武器与配件数据表 — 数值全部集中在这里，方便平衡性调整

export type Rarity = 'white' | 'green' | 'blue' | 'purple' | 'gold';
export type AmmoType = '9mm' | '5.56mm' | '7.62mm' | '12口径' | '.45' | '马格南';
export type WeaponCategory = '拳头' | '手枪' | '冲锋枪' | '步枪' | '霰弹枪' | '狙击枪' | '连狙' | '轻机枪';
export type AttachSlot = 'muzzle' | 'grip' | 'mag' | 'scope' | 'stock';

export const RARITY_COLORS: Record<Rarity, string> = {
  white: '#e8e8e8',
  green: '#4acf6a',
  blue: '#4a9fff',
  purple: '#b86cff',
  gold: '#ffd23f',
};

export interface WeaponDef {
  id: string;
  name: string;
  category: WeaponCategory;
  damage: number;
  rpm: number;          // 每分钟射速（rounds per minute）
  magSize: number;      // 弹匣容量
  ammo: AmmoType;
  reloadTime: number;   // 换弹秒数
  spread: number;       // 腰射散布（弧度）
  spreadADS: number;    // 开镜散布（弧度）
  bulletSpeed: number;  // 子弹速度（单位/秒）
  range: number;        // 有效射程（单位）
  rarity: Rarity;
  pellets?: number;     // 霰弹弹丸数
  color: string;        // 渲染配色
  meleeRange?: number;  // 近战判定距离
  slots?: AttachSlot[]; // 配件槽位
  /** 后坐力等级 0~3，影响连射上飘 */
  recoil?: number;
  /** 开镜减速：开镜时移速倍率（狙击更慢） */
  adsSpeedMul?: number;
}

export const WEAPONS: Record<string, WeaponDef> = {
  fists: {
    id: 'fists', name: '拳头', category: '拳头', damage: 22, rpm: 150,
    magSize: Infinity, ammo: '9mm', reloadTime: 0,
    spread: 0.35, spreadADS: 0.35, bulletSpeed: 0, range: 0,
    rarity: 'white', color: '#ffd8a0', meleeRange: 70,
  },
  p92: {
    id: 'p92', name: 'P92 手枪', category: '手枪', damage: 18, rpm: 300,
    magSize: 15, ammo: '9mm', reloadTime: 1.8,
    spread: 0.09, spreadADS: 0.035, bulletSpeed: 1400, range: 900,
    rarity: 'white', color: '#c8c8d0', recoil: 1,
    slots: ['mag', 'scope'],
  },
  deagle: {
    id: 'deagle', name: '沙漠之鹰', category: '手枪', damage: 45, rpm: 150,
    magSize: 7, ammo: '.45', reloadTime: 2.2,
    spread: 0.12, spreadADS: 0.045, bulletSpeed: 1600, range: 1000,
    rarity: 'green', color: '#dcdce4', recoil: 2,
    slots: ['mag', 'scope'],
  },
  uzi: {
    id: 'uzi', name: 'UZI 冲锋枪', category: '冲锋枪', damage: 20, rpm: 1000,
    magSize: 25, ammo: '9mm', reloadTime: 2.0,
    spread: 0.14, spreadADS: 0.06, bulletSpeed: 1200, range: 700,
    rarity: 'white', color: '#7aa8ff', recoil: 1,
    slots: ['muzzle', 'mag', 'scope'],
  },
  ump9: {
    id: 'ump9', name: 'UMP9 冲锋枪', category: '冲锋枪', damage: 28, rpm: 600,
    magSize: 30, ammo: '9mm', reloadTime: 2.1,
    spread: 0.12, spreadADS: 0.05, bulletSpeed: 1400, range: 850,
    rarity: 'green', color: '#8fc7e8', recoil: 2,
    slots: ['muzzle', 'mag', 'scope'],
  },
  m416: {
    id: 'm416', name: 'M416 步枪', category: '步枪', damage: 33, rpm: 700,
    magSize: 30, ammo: '5.56mm', reloadTime: 2.2,
    spread: 0.1, spreadADS: 0.04, bulletSpeed: 1600, range: 1100,
    rarity: 'blue', color: '#4a7bff', recoil: 2,
    slots: ['muzzle', 'grip', 'mag', 'scope', 'stock'],
  },
  ak47: {
    id: 'ak47', name: 'AKM 步枪', category: '步枪', damage: 39, rpm: 600,
    magSize: 30, ammo: '7.62mm', reloadTime: 2.4,
    spread: 0.15, spreadADS: 0.06, bulletSpeed: 1500, range: 1000,
    rarity: 'blue', color: '#ff8a4a', recoil: 3,
    slots: ['muzzle', 'mag', 'scope'],
  },
  qbz95: {
    id: 'qbz95', name: 'QBZ95 步枪', category: '步枪', damage: 33, rpm: 680,
    magSize: 30, ammo: '5.56mm', reloadTime: 2.2,
    spread: 0.09, spreadADS: 0.035, bulletSpeed: 1600, range: 1100,
    rarity: 'blue', color: '#5ad8a8', recoil: 1,
    slots: ['muzzle', 'grip', 'mag', 'scope'],
  },
  s686: {
    id: 's686', name: 'S686 霰弹枪', category: '霰弹枪', damage: 24, rpm: 130,
    magSize: 2, ammo: '12口径', reloadTime: 2.8,
    spread: 0.28, spreadADS: 0.2, bulletSpeed: 1300, range: 420,
    rarity: 'green', color: '#ffb84a', pellets: 8, recoil: 3,
    slots: ['muzzle'],
  },
  s12k: {
    id: 's12k', name: 'S12K 霰弹枪', category: '霰弹枪', damage: 22, rpm: 180,
    magSize: 5, ammo: '12口径', reloadTime: 3.0,
    spread: 0.3, spreadADS: 0.22, bulletSpeed: 1300, range: 400,
    rarity: 'blue', color: '#e8a040', pellets: 8, recoil: 3,
    slots: ['muzzle', 'mag'],
  },
  kar98k: {
    id: 'kar98k', name: 'Kar98K 狙击枪', category: '狙击枪', damage: 120, rpm: 45,
    magSize: 5, ammo: '7.62mm', reloadTime: 2.6,
    spread: 0.05, spreadADS: 0.008, bulletSpeed: 2200, range: 1600,
    rarity: 'purple', color: '#b8860b', recoil: 2, adsSpeedMul: 0.5,
    slots: ['muzzle', 'scope'],
  },
  awm: {
    id: 'awm', name: 'AWM 狙击枪', category: '狙击枪', damage: 170, rpm: 45,
    magSize: 5, ammo: '马格南', reloadTime: 3.0,
    spread: 0.05, spreadADS: 0.008, bulletSpeed: 2300, range: 1800,
    rarity: 'gold', color: '#ffd23f', recoil: 2, adsSpeedMul: 0.45,
    slots: ['muzzle', 'scope'],
  },
  mini14: {
    id: 'mini14', name: 'Mini14 连狙', category: '连狙', damage: 60, rpm: 400,
    magSize: 20, ammo: '5.56mm', reloadTime: 2.2,
    spread: 0.06, spreadADS: 0.02, bulletSpeed: 1800, range: 1300,
    rarity: 'purple', color: '#7bd88a', recoil: 1, adsSpeedMul: 0.65,
    slots: ['muzzle', 'mag', 'scope'],
  },
  m249: {
    id: 'm249', name: 'M249 轻机枪', category: '轻机枪', damage: 35, rpm: 750,
    magSize: 100, ammo: '5.56mm', reloadTime: 5.0,
    spread: 0.18, spreadADS: 0.1, bulletSpeed: 1500, range: 1000,
    rarity: 'gold', color: '#ff9f4a', recoil: 3, adsSpeedMul: 0.6,
    slots: ['muzzle', 'scope'],
  },
  p90: {
    id: 'p90', name: 'P90 冲锋枪', category: '冲锋枪', damage: 24, rpm: 900,
    magSize: 50, ammo: '9mm', reloadTime: 2.0,
    spread: 0.13, spreadADS: 0.05, bulletSpeed: 1400, range: 700,
    rarity: 'gold', color: '#5ad8a0', recoil: 1,
    slots: ['muzzle', 'scope'],
  },
  amr: {
    id: 'amr', name: 'AMR 反器材狙击', category: '狙击枪', damage: 150, rpm: 40,
    magSize: 5, ammo: '马格南', reloadTime: 3.2,
    spread: 0.05, spreadADS: 0.006, bulletSpeed: 2400, range: 2000,
    rarity: 'gold', color: '#ffb03f', recoil: 3, adsSpeedMul: 0.4,
    slots: ['muzzle', 'scope'],
  },
  aug: {
    id: 'aug', name: 'AUG 突击步枪', category: '步枪', damage: 33, rpm: 720,
    magSize: 30, ammo: '5.56mm', reloadTime: 2.3,
    spread: 0.09, spreadADS: 0.035, bulletSpeed: 1600, range: 1100,
    rarity: 'gold', color: '#7ad0ff', recoil: 1, adsSpeedMul: 0.8,
    slots: ['muzzle', 'grip', 'mag', 'scope', 'stock'],
  },
  groza: {
    id: 'groza', name: 'GROZA 突击步枪', category: '步枪', damage: 41, rpm: 660,
    magSize: 30, ammo: '7.62mm', reloadTime: 2.6,
    spread: 0.13, spreadADS: 0.05, bulletSpeed: 1500, range: 1000,
    rarity: 'gold', color: '#c85ac0', recoil: 3, adsSpeedMul: 0.75,
    slots: ['muzzle', 'mag', 'scope'],
  },
};

// ---------- 配件 ----------
export interface AttachmentDef {
  id: string;
  name: string;
  slot: AttachSlot;
  rarity: Rarity;
  spreadMul?: number;     // 腰射散布倍率
  spreadAdsMul?: number;  // 开镜散布倍率
  magBonus?: number;      // 弹匣容量加成
  reloadMul?: number;     // 换弹时间倍率
  recoilMul?: number;     // 后坐力倍率
  scopeZoom?: number;     // 倍镜倍率
  quiet?: boolean;        // 消音
  icon: string;           // HUD 图标字符
}

export const ATTACHMENTS: Record<string, AttachmentDef> = {
  silencer: { id: 'silencer', name: '消音器', slot: 'muzzle', rarity: 'green', quiet: true, recoilMul: 0.9, icon: '🎈' },
  compensator: { id: 'compensator', name: '补偿器', slot: 'muzzle', rarity: 'blue', spreadMul: 0.9, spreadAdsMul: 0.85, recoilMul: 0.75, icon: '🔧' },
  flashhider: { id: 'flashhider', name: '消焰器', slot: 'muzzle', rarity: 'white', spreadMul: 0.95, recoilMul: 0.85, icon: '🔥' },
  vertgrip: { id: 'vertgrip', name: '垂直握把', slot: 'grip', rarity: 'blue', spreadMul: 0.85, recoilMul: 0.8, icon: '⬇' },
  angledgrip: { id: 'angledgrip', name: '直角握把', slot: 'grip', rarity: 'blue', spreadMul: 0.9, recoilMul: 0.85, icon: '⤡' },
  extmag: { id: 'extmag', name: '扩容弹匣', slot: 'mag', rarity: 'green', magBonus: 10, icon: '📦' },
  quickmag: { id: 'quickmag', name: '快速弹匣', slot: 'mag', rarity: 'green', reloadMul: 0.8, icon: '⚡' },
  quickext: { id: 'quickext', name: '快速扩容', slot: 'mag', rarity: 'blue', magBonus: 10, reloadMul: 0.8, icon: '✨' },
  reddot: { id: 'reddot', name: '红点', slot: 'scope', rarity: 'white', scopeZoom: 1, spreadAdsMul: 0.9, icon: '◉' },
  scope2x: { id: 'scope2x', name: '2倍镜', slot: 'scope', rarity: 'green', scopeZoom: 2, spreadAdsMul: 0.85, icon: '◎' },
  scope4x: { id: 'scope4x', name: '4倍镜', slot: 'scope', rarity: 'blue', scopeZoom: 4, spreadAdsMul: 0.8, icon: '◍' },
  scope8x: { id: 'scope8x', name: '8倍镜', slot: 'scope', rarity: 'purple', scopeZoom: 8, spreadAdsMul: 0.75, icon: '❖' },
  m416stock: { id: 'm416stock', name: 'M416枪托', slot: 'stock', rarity: 'purple', spreadMul: 0.9, spreadAdsMul: 0.85, recoilMul: 0.8, icon: '🪑' },
};

export const AMMO_LABEL: Record<AmmoType, string> = {
  '9mm': '9mm 子弹',
  '5.56mm': '5.56mm 子弹',
  '7.62mm': '7.62mm 子弹',
  '12口径': '12口径 霰弹',
  '.45': '.45 子弹',
  '马格南': '马格南 子弹',
};

/** 空投可能包含的金武器（每局每个武器各掉一次，效仿《和平精英》） */
export const AIRDROP_WEAPONS: string[] = ['awm', 'm249', 'p90', 'amr', 'aug', 'groza'];
