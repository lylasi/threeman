// 游戏主类 — 状态机 / 主循环 / 渲染 / 世界管理

import { GameMap } from '../map/map';
import { Pathfinder } from '../map/pathfinding';
import { Zone } from '../map/zone';
import { Input } from '../engine/input';
import { TouchControls } from '../engine/touch';
import { Camera } from '../engine/camera';
import { AudioFX } from '../engine/audio';
import { Particles } from '../engine/particles';
import { WEAPONS, ATTACHMENTS, RARITY_COLORS, AIRDROP_WEAPONS, type AmmoType } from '../config/weapons';
import { ARMORS, HELMETS, MEDS, BOOSTS, ARMOR_COLORS } from '../config/items';
import { Character, type KidConfig, type WorldRef } from '../entities/character';
import { Player } from '../entities/player';
import { AI } from '../entities/ai';
import { Bullet } from '../entities/bullet';
import { Pickup } from '../entities/pickup';
import { Vehicle } from '../entities/vehicle';
import { Bomb } from '../entities/bomb';
import { Network, type RemoteInput, type ShootData } from '../net/network';
import { mulberry32 } from '../utils/rng';
import { HUD } from '../ui/hud';

type GameState = 'menu' | 'playing' | 'gameover';

const KIDS: Record<string, KidConfig> = {
  blue: { id: 'blue', name: '小蓝', color: '#4a9fff', accent: '#225fbf', hp: 100, speed: 220 },
  red: { id: 'red', name: '小红', color: '#ff5a5a', accent: '#b63030', hp: 90, speed: 242 },
  green: { id: 'green', name: '小绿', color: '#4acf6a', accent: '#2c8a45', hp: 130, speed: 202 },
};

const KID_IDS = ['blue', 'red', 'green'];
const KID_DESC: Record<string, string> = {
  blue: '血量 100 · 移速 标准<br>万能平衡型',
  red: '血量 90 · 移速 +10%<br>游击突袭型',
  green: '血量 130 · 移速 -8%<br>正面硬刚型',
};

/** 联机角色调色板（最多 6 人，每人多色可选） */
const KID_PALETTE: KidConfig[] = [
  KIDS.blue,
  KIDS.red,
  KIDS.green,
  { id: 'purple', name: '小紫', color: '#b86cff', accent: '#7a3fd0', hp: 100, speed: 220 },
  { id: 'orange', name: '小橙', color: '#ff9f4a', accent: '#c26a2a', hp: 100, speed: 220 },
  { id: 'teal', name: '小沁', color: '#5ad8a0', accent: '#2f9a68', hp: 100, speed: 220 },
  { id: 'pink', name: '小粉', color: '#ff6fa5', accent: '#c24678', hp: 100, speed: 220 },
  { id: 'yellow', name: '小黄', color: '#ffd23f', accent: '#c79a1e', hp: 100, speed: 220 },
];

function getKidById(id: string): KidConfig {
  return KID_PALETTE.find((k) => k.id === id) ?? KIDS.blue;
}

/** 点 (cx,cy) 到线段 (x1,y1)-(x2,y2) 的距离（子弹分段碰撞防穿透用） */
function segCircleDist(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((cx - x1) * dx + (cy - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(cx - (x1 + dx * t), cy - (y1 + dy * t));
}

export class Game implements WorldRef {
  map: GameMap;
  private pathfinder: Pathfinder;
  private zone!: Zone;
  private zonePoisonTimer = 0;
  /** 下次空投投放时刻（对局已过秒数，时间驱动避免联机帧率漂移） */
  private nextAirdropAt = 60;
  /** 两次空投的间隔（秒） */
  private readonly airdropInterval = 120;
  /** 已投放的空投数 */
  private airdropDropped = 0;
  /** 每局空投次数（设计文档：中段 1~2 次，取 2 避免金武器泛滥） */
  private readonly maxAirdrops = 2;
  /** 本轮空投武器顺序（洗牌，每个金武器各掉一次） */
  private airdropQueue: string[] = [];
  /** 随机源：联机用种子保证各端一致 */
  private rng: () => number = Math.random;
  private lastFullMsg = 0;
  private lastVehicleLootMsg = 0;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private input: Input;
  private touch: TouchControls;
  private camera: Camera;
  private audio: AudioFX;
  private particles: Particles;
  private hud: HUD;

  private state: GameState = 'menu';
  /** 玩家选择的角色（菜单点击） */
  private selectedKid = 'blue';
  /** 联机网络（单机为 null） */
  network: Network | null = null;
  online = false;
  private remoteInputs = new Map<number, RemoteInput>();
  private lastStateSend = 0;
  /** 本机玩家当前所在载具下标（-1=不在车上），用于联机上车/下车广播 */
  private lastVehicleIdx = -1;
  /** 联机统一时钟：收到服务器开赛时刻的本地时间（performance.now 基准），对局已过秒数由此推算 */
  private matchStartLocalTs = 0;
  private characters: Character[] = [];
  private player!: Player;
  private bullets: Bullet[] = [];
  private pickups: Pickup[] = [];
  private vehicles: Vehicle[] = [];
  private bombs: Bomb[] = [];
  private time = 0;
  private raf = 0;
  private lastTime = 0;
  private dpr = 1;

  private menuEl: HTMLElement;
  private gameoverEl: HTMLElement;
  private goTitle: HTMLElement;
  private goStats: HTMLElement;
  private spectateBtn!: HTMLButtonElement;
  /** 玩家阵亡后选择观战 */
  private spectating = false;
  /** 运行时错误记录（调试用，防止循环被单个异常杀死） */
  errors: string[] = [];
  /** 每帧递增（判断主循环是否活着，对局结束时间冻结不影响） */
  frameCount = 0;

  constructor() {
    this.canvas = document.querySelector('#game') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.input = new Input(this.canvas);
    this.touch = new TouchControls();
    // 调试钩子：暴露触摸控制器
    (window as unknown as { __touch: TouchControls }).__touch = this.touch;
    this.map = new GameMap();
    this.pathfinder = new Pathfinder(this.map);
    this.camera = new Camera(window.innerWidth, window.innerHeight, this.map.width, this.map.height);
    this.audio = new AudioFX();
    this.particles = new Particles();
    this.hud = new HUD(this.map);
    this.hud.onRestart = () => this.restart();
    this.hud.touchMode = this.touch.active;

    this.menuEl = document.querySelector('#menu')!;
    this.gameoverEl = document.querySelector('#gameover')!;
    this.goTitle = document.createElement('div');
    this.goTitle.className = 'gameover-title';
    this.goStats = document.createElement('div');
    this.goStats.className = 'stats';
    this.buildMenu();
    this.buildOnline();
    this.buildGameover();

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  // ================= 界面 =================
  private buildMenu(): void {
    const card = (k: KidConfig): string => `
      <div class="kid-card" data-kid="${k.id}">
        <div class="dot" style="background:${k.color}"></div>
        <div class="kname">${k.name}</div>
        <div class="kstat">${KID_DESC[k.id]}</div>
        <div class="pick-tag">✅ 已选择</div>
      </div>`;
    this.menuEl.innerHTML = `
      <div class="panel">
        <div class="title">三个小孩的战斗</div>
        <div class="subtitle">1v1v1 · 最后一个站着的获胜 · 先选你的小孩！</div>
        <div class="kid-cards">
          ${card(KIDS.blue)}
          ${card(KIDS.red)}
          ${card(KIDS.green)}
        </div>
        <div class="btn-row">
          <button class="btn" id="start-btn">🎮 开始战斗</button>
          <button class="btn ghost" id="online-btn">🌐 在线联机</button>
        </div>
        <div id="online-panel" class="hidden">
          <div class="online-row"><input id="net-url" placeholder="服务器地址" /></div>
          <div class="online-row"><input id="net-name" placeholder="你的名字" maxlength="8" /></div>
          <div class="online-row" id="net-kids"></div>
          <div class="online-row">
            <button class="mini-btn" id="net-create">＋ 创建房间</button>
            <input id="net-code" placeholder="房间码" maxlength="4" />
            <button class="mini-btn" id="net-join">🚪 加入房间</button>
          </div>
          <div class="online-row">
            <button class="mini-btn" id="net-start" disabled>🎮 开始战斗（需≥3人）</button>
          </div>
          <div id="net-status" class="net-status">选个角色，然后创建房间或输码加入</div>
        </div>
        <div class="controls">
          WASD 移动 · 鼠标瞄准 · 左键射击 · 右键 / Shift 开镜 · Ctrl 蹲伏 · R 换弹 · Q 切枪 · E 上车<br>
          开飞机时按攻击键发射导弹（20 秒冷却）· 1-3 医疗品 · 4-5 能量饮料 · 淘汰另外两个小孩！
        </div>
      </div>`;

    // 角色选择：点击卡片高亮，AI 会自动用剩下两个角色
    const cards = this.menuEl.querySelectorAll<HTMLElement>('.kid-card');
    const updateHighlight = (): void => {
      cards.forEach((c) => c.classList.toggle('selected', c.dataset.kid === this.selectedKid));
    };
    cards.forEach((c) => {
      c.addEventListener('click', () => {
        if (c.dataset.kid) this.selectedKid = c.dataset.kid;
        updateHighlight();
      });
    });
    updateHighlight();

    const btn = this.menuEl.querySelector('#start-btn')!;
    btn.addEventListener('click', () => {
      this.audio.init();
      this.newMatch();
      this.menuEl.classList.add('hidden');
    });
  }

  /** 联机面板逻辑：选角 / 建房 / 加房 / 等待 */
  private buildOnline(): void {
    const panel = this.menuEl.querySelector('#online-panel') as HTMLDivElement;
    const status = panel.querySelector('#net-status') as HTMLDivElement;
    const urlInput = panel.querySelector('#net-url') as HTMLInputElement;
    const nameInput = panel.querySelector('#net-name') as HTMLInputElement;
    const codeInput = panel.querySelector('#net-code') as HTMLInputElement;
    const createBtn = panel.querySelector('#net-create') as HTMLButtonElement;
    const joinBtn = panel.querySelector('#net-join') as HTMLButtonElement;
    const startBtn = panel.querySelector('#net-start') as HTMLButtonElement;

    // 默认服务器地址：本机 IP + 3001
    urlInput.value = `ws://${location.hostname || 'localhost'}:3001`;
    nameInput.value = '玩家' + Math.floor(Math.random() * 900 + 100);

    // 动态生成角色选择（最多 6 人配色）
    const netKids = panel.querySelector('#net-kids') as HTMLDivElement;
    netKids.innerHTML = KID_PALETTE.map(
      (k) => `<button class="mini-btn kid-mini" data-kid="${k.id}" style="background:${k.color}">${k.name}</button>`,
    ).join('');
    const kidBtns = [...netKids.querySelectorAll<HTMLButtonElement>('.kid-mini')];
    let onlineKid = 'blue';
    const selectKid = (k: string): void => {
      onlineKid = k;
      kidBtns.forEach((b) => b.classList.toggle('selected', b.dataset.kid === k));
    };
    kidBtns.forEach((b) => b.addEventListener('click', () => selectKid(b.dataset.kid ?? 'blue')));
    selectKid('blue');

    // 房主手动开局
    startBtn.addEventListener('click', () => {
      if (this.network) this.network.requestStart();
    });

    this.menuEl.querySelector('#online-btn')!.addEventListener('click', () => {
      panel.classList.toggle('hidden');
    });

    const connectAnd = (create: boolean): void => {
      const net = new Network();
      this.network = net;
      this.setupNetwork(net);
      const url = urlInput.value || `ws://${location.hostname}:3001`;
      const name = nameInput.value || '玩家';
      net.connect(url)
        .then(() => {
          if (create) net.createRoom(name, onlineKid);
          else net.joinRoom(codeInput.value.trim(), name, onlineKid);
          status.textContent = '已连接，等待其他玩家…';
        })
        .catch(() => {
          status.textContent = '⚠️ ' + (net.error ?? '连接失败');
        });
    };

    createBtn.addEventListener('click', () => {
      status.textContent = '正在连接服务器…';
      connectAnd(true);
    });
    joinBtn.addEventListener('click', () => {
      if (!codeInput.value.trim()) {
        status.textContent = '请输入房间码';
        return;
      }
      status.textContent = '正在加入房间…';
      connectAnd(false);
    });
  }

  private buildGameover(): void {
    this.gameoverEl.innerHTML = '';
    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.appendChild(this.goTitle);
    panel.appendChild(this.goStats);

    const spectateBtn = document.createElement('button');
    spectateBtn.className = 'btn ghost';
    spectateBtn.textContent = '👀 继续观战';
    spectateBtn.addEventListener('click', () => {
      this.spectating = true;
      this.state = 'playing';
      this.gameoverEl.classList.add('hidden');
      this.hud.showMsg('👀 观战中… 等他们打完', 2500);
    });

    const restartBtn = document.createElement('button');
    restartBtn.className = 'btn';
    restartBtn.textContent = '🔄 重新开始';
    restartBtn.addEventListener('click', () => {
      this.restart();
    });

    const btns = document.createElement('div');
    btns.className = 'btn-row';
    btns.appendChild(spectateBtn);
    btns.appendChild(restartBtn);
    panel.appendChild(btns);
    this.gameoverEl.appendChild(panel);
    this.spectateBtn = spectateBtn;
  }

  /** 重开一局（从任意界面回到新对局） */
  private restart(): void {
    this.spectating = false;
    this.newMatch();
    this.gameoverEl.classList.add('hidden');
    this.menuEl.classList.add('hidden');
  }

  // ================= WorldRef 实现 =================
  spawnBullet(b: Bullet): void {
    this.bullets.push(b);
    // 联机：本机玩家开火 → 把确切弹道广播给其他玩家
    if (this.online && this.network?.connected && b.owner.id === this.player.id) {
      this.network.sendShoot({
        angle: Math.atan2(b.vy, b.vx),
        weaponId: this.player.weapon.id,
        damage: b.damage,
        bulletSpeed: Math.hypot(b.vx, b.vy),
        range: b.range,
        pellets: this.player.weapon.pellets ?? 1,
      });
    }
  }

  meleeHit(attacker: Character, angle: number, range: number): void {
    let best: Character | null = null;
    let bestD = range;
    for (const c of this.characters) {
      if (c === attacker || !c.alive) continue;
      const d = Math.hypot(c.x - attacker.x, c.y - attacker.y);
      if (d > range) continue;
      let diff = Math.abs(Math.atan2(c.y - attacker.y, c.x - attacker.x) - angle);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < 0.7 && d < bestD) {
        best = c;
        bestD = d;
      }
    }
    if (best) this.applyDamage(best, attacker.weapon.damage, angle, attacker);
    // 联机：本机玩家近战 → 广播让其他端同步判定
    if (this.online && this.network?.connected && attacker.id === this.player.id) {
      this.network.sendEvent('melee', { angle, range });
    }
  }

  onShotFired(ch: Character): void {
    if (ch.weapon.id === 'fists') {
      this.audio.melee();
      this.particles.spawn(ch.x + Math.cos(ch.aimAngle) * (ch.r + 8), ch.y + Math.sin(ch.aimAngle) * (ch.r + 8), '#ffd8a0', 3, 60, 0.15);
    } else {
      this.audio.shot();
      const tip = ch.r + 20;
      this.particles.spawn(
        ch.x + Math.cos(ch.aimAngle) * tip,
        ch.y + Math.sin(ch.aimAngle) * tip,
        '#ffd23f', 3, 140, 0.12, 2.5,
      );
    }
  }

  targetInCone(attacker: Character, angle: number, range: number, cone: number): Character | null {
    let best: Character | null = null;
    let bestD = range;
    for (const c of this.characters) {
      if (c === attacker || !c.alive) continue;
      const d = Math.hypot(c.x - attacker.x, c.y - attacker.y);
      if (d > range) continue;
      let diff = Math.abs(Math.atan2(c.y - attacker.y, c.x - attacker.x) - angle);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < cone && d < bestD) {
        best = c;
        bestD = d;
      }
    }
    return best;
  }

  nearestVehicle(x: number, y: number): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = 60;
    for (const v of this.vehicles) {
      if (v.driver || v.wrecked) continue;
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < bestD) {
        best = v;
        bestD = d;
      }
    }
    return best;
  }

  dropBomb(x: number, y: number, startAlt: number, owner: Character): void {
    this.bombs.push(new Bomb(x, y, startAlt, owner));
    this.audio.pickup();
  }

  /** 联机：绑定网络回调（建房/加房成功后调用） */
  setupNetwork(net: Network): void {
    this.network = net;
    this.online = true;
    const status = this.menuEl.querySelector('#net-status');

    net.onCreated = (code) => {
      if (status) status.textContent = `🎫 房间码：${code} · 把码发给另外两位玩家（1/3）`;
    };
    net.onJoined = (slot, roster) => {
      const names = roster.map((r) => `${r.slot + 1}号 ${r.name}(${getKidById(r.kidId).name})`).join('、');
      const startBtn = this.menuEl.querySelector('#net-start') as HTMLButtonElement;
      if (net.slot === net.hostSlot) {
        startBtn.disabled = roster.length < 3;
        startBtn.textContent = `🎮 开始战斗（${roster.length}/6，≥3 人可开）`;
      }
      if (status) status.textContent = `已加入（${roster.length}/6）· ${names}`;
    };
    net.onStart = (seed, ts) => {
      if (status) status.textContent = '3 人已到齐，开始战斗！';
      // 联机统一时钟：以服务器开赛时刻为 0（扣掉网络延迟），各端缩圈/空投用同一时间线
      if (ts) {
        const latency = Math.max(0, Math.min(Date.now() - ts, 1000));
        this.matchStartLocalTs = performance.now() - latency;
      } else {
        this.matchStartLocalTs = performance.now();
      }
      this.newMatch();
      this.menuEl.classList.add('hidden');
    };
    net.onHostChange = (hostSlot) => {
      // 房主离开后重选：新房里主拿到「开始战斗」权限
      const startBtn = this.menuEl.querySelector('#net-start') as HTMLButtonElement;
      if (net.slot === hostSlot && !net.started) {
        startBtn.disabled = net.roster.length < 3;
        startBtn.textContent = `🎮 开始战斗（${net.roster.length}/6，≥3 人可开）`;
        if (status) status.textContent = '你是新房主了！可以开始战斗';
      } else {
        if (status) status.textContent = `房主已离开，由 ${hostSlot + 1} 号玩家接任房主…`;
      }
    };
    net.onError = (m) => {
      if (status) status.textContent = '⚠️ ' + m;
    };

    net.onInput = (input) => {
      this.remoteInputs.set(input.slot, input);
    };

    net.onShoot = (slot, data) => {
      this.receiveRemoteShoot(slot, data);
    };

    net.onEvent = (slot, type, data) => {
      // 等待房间人数变化 → 刷新状态和房主开局按钮
      if (type === 'playerJoin') {
        const roster = net.roster;
        const startBtn = this.menuEl.querySelector('#net-start') as HTMLButtonElement;
        if (net.slot === net.hostSlot && !net.started) {
          startBtn.disabled = roster.length < 3;
          startBtn.textContent = `🎮 开始战斗（${roster.length}/6，≥3 人可开）`;
        }
        if (status) status.textContent = `已加入（${roster.length}/6）· 等待房主开局…`;
        return;
      }
      if (type === 'state') {
        this.receiveRemoteState(slot, data as Record<string, unknown>);
      } else if (type === 'melee') {
        const ch = this.characters[slot];
        const d = data as { angle: number; range: number };
        if (ch && ch.alive) this.meleeHit(ch, d.angle, d.range);
      } else if (type === 'equip') {
        const ch = this.characters[slot];
        if (ch) ch.pickupWeapon(WEAPONS[(data as { weaponId: string }).weaponId] ?? WEAPONS.fists);
      } else if (type === 'hit') {
        // 射手端裁决的命中：按角色 id 定位，强制扣血，避免被状态同步回滚
        const d = data as { targetId: string; damage: number; fromAngle: number; headshot?: boolean };
        const target = this.characters.find((x) => x.id === d.targetId);
        if (target && target.alive) this.applyDamage(target, d.damage, d.fromAngle, undefined, undefined, false, d.headshot ?? false);
      } else if (type === 'vehicle') {
        const d = data as { action: 'enter' | 'leave'; vi: number; x: number; y: number };
        const ch = this.characters[slot];
        let v: Vehicle | undefined = d.vi >= 0 ? this.vehicles[d.vi] : undefined;
        // 兜底：下标对不上（如对方飞机还没同步生成）时按坐标就近匹配空车
        if (!v && d.action === 'enter') {
          let best = 30;
          for (const cand of this.vehicles) {
            if (cand.driver || cand.wrecked) continue;
            const dd = Math.hypot(cand.x - d.x, cand.y - d.y);
            if (dd < best) {
              best = dd;
              v = cand;
            }
          }
        }
        if (d.action === 'enter' && v && ch) {
          v.enter(ch);
        } else if (d.action === 'leave') {
          if (v) v.driver = null;
          if (ch) ch.vehicle = null;
        }
      } else if (type === 'pickup') {
        // 他人拾取：按 uid 把对应拾取物标记为已取走
        const pk = this.pickups.find((p) => p.uid === (data as { uid: number }).uid);
        if (pk) pk.taken = true;
      } else if (type === 'vehicleWreck') {
        const v = this.vehicles[(data as { vi: number }).vi];
        if (v && !v.wrecked) v.takeDamage(v.hp);
      }
    };

    net.onLeave = (slot) => {
      this.remoteInputs.delete(slot);
      const ch = this.characters[slot];
      if (ch) ch.alive = false;
      this.hud.showMsg('有玩家离开了…', 2000);
    };
  }

  /** 收到远程玩家开火：按确切弹道在本端生成子弹 */
  private receiveRemoteShoot(slot: number, data: ShootData): void {
    const ch = this.characters[slot];
    if (!ch || !ch.alive) return;
    const def = WEAPONS[data.weaponId] ?? WEAPONS.p92;
    for (let i = 0; i < (data.pellets ?? 1); i++) {
      const a = data.pellets === 1 ? data.angle : data.angle + (Math.random() - 0.5) * 0.06;
      this.bullets.push(
        new Bullet({
          x: ch.x + Math.cos(a) * (ch.r + 6),
          y: ch.y + Math.sin(a) * (ch.r + 6),
          angle: a,
          speed: data.bulletSpeed,
          damage: data.damage,
          range: data.range,
          owner: { id: ch.id, isPlayer: false },
          color: def.color,
        }),
      );
    }
    this.audio.shot();
  }

  /** 收到远程玩家状态：修正血量/护甲/武器/位置漂移 */
  private receiveRemoteState(slot: number, s: Record<string, unknown>): void {
    const ch = this.characters[slot];
    if (!ch || ch === this.player) return;
    if (typeof s.hp === 'number') ch.hp = s.hp;
    if (typeof s.alive === 'boolean' && s.alive) ch.alive = true;
    if (typeof s.weapon === 'string') ch.pickupWeapon(WEAPONS[s.weapon] ?? WEAPONS.fists);
    // 位置漂移过大时修正（若对方在车里，载具位置一并校正，避免车越漂越远）
    if (typeof s.x === 'number' && typeof s.y === 'number') {
      const d = Math.hypot(ch.x - (s.x as number), ch.y - (s.y as number));
      if (d > 60) {
        ch.x = s.x as number;
        ch.y = s.y as number;
        if (ch.vehicle) {
          ch.vehicle.x = s.x as number;
          ch.vehicle.y = s.y as number;
        }
      }
    }
  }

  // ================= 对局生命周期 =================
  newMatch(): void {
    this.characters = [];
    this.bullets = [];
    this.pickups = [];
    this.vehicles = [];
    this.time = 0;

    const spawns = this.map.spawnPoints;
    this.zone = new Zone(this.map.width, this.map.height, this.online ? this.network?.seed : undefined);
    this.zonePoisonTimer = 0;
    this.nextAirdropAt = 60;
    this.airdropDropped = 0;
    this.rng = this.online && this.network ? mulberry32(this.network.seed) : Math.random;
    this.airdropQueue = [...AIRDROP_WEAPONS].sort(() => this.rng() - 0.5);
    this.remoteInputs.clear();
    this.lastVehicleIdx = -1;

    if (this.online && this.network) {
      // 联机：槽位 → 角色（按槽位排序，characters[slot] 即该槽位角色），本地玩家用 Player
      const roster = [...this.network.roster].sort((a, b) => a.slot - b.slot);
      // 为 N 个玩家生成环形分散出生点
      const n = roster.length;
      const spawnPts: { x: number; y: number }[] = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const rr = Math.min(this.map.width, this.map.height) * 0.4;
        const sp = this.map.resolve(this.map.width / 2 + Math.cos(a) * rr, this.map.height / 2 + Math.sin(a) * rr, 20);
        spawnPts.push(sp);
      }
      for (const entry of roster) {
        // 联机统一 100 血，且用「槽位」做唯一角色 ID —— 避免两人选同一配色时
        // id 重复导致同色互打不了 / 命中归错人（槽位在服务器内全局唯一）
        const kid = { ...getKidById(entry.kidId), hp: 100, id: `s${entry.slot}` };
        const sp = spawnPts[entry.slot] ?? spawnPts[0];
        if (entry.slot === this.network.slot) {
          const p = new Player(kid, sp.x, sp.y, this, this.input, this.touch);
          this.player = p;
          this.characters.push(p);
        } else {
          this.characters.push(new Character(kid, sp.x, sp.y, this));
        }
      }
    } else {
      // 单机：玩家 + 2 个 AI
      const aiIds = KID_IDS.filter((id) => id !== this.selectedKid);
      const player = new Player(KIDS[this.selectedKid], spawns[0].x, spawns[0].y, this, this.input, this.touch);
      const ai1 = new AI(KIDS[aiIds[0]], spawns[1].x, spawns[1].y, this, this.pathfinder, this.zone);
      const ai2 = new AI(KIDS[aiIds[1]], spawns[2].x, spawns[2].y, this, this.pathfinder, this.zone);
      this.player = player;
      this.characters.push(player, ai1, ai2);
    }

    this.map.pickupDefs.forEach((def, i) => {
      const p = new Pickup({
        kind: def.kind,
        weaponId: def.weaponId,
        ammoType: def.ammoType,
        amount: def.amount,
        attachmentId: def.attachmentId,
        itemId: def.itemId,
        x: def.x,
        y: def.y,
      });
      p.uid = i + 1; // 静态刷新点 uid 全局一致（联机拾取同步用）
      this.pickups.push(p);
    });

    // 生成载具（空旷点位，匹配 3000x3000 地图）
    const carSpawns: [number, number][] = [
      [1250, 1813],
      [2250, 875],
      [650, 2375],
    ];
    for (const [vx, vy] of carSpawns) {
      this.vehicles.push(new Vehicle(vx, vy, this.map));
    }

    this.state = 'playing';
    if (this.touch.active) {
      this.hud.showMsg('左摇杆移动 · 右半屏拖动瞄准 · 🔥开火 · 🦵蹲伏 · ⇄切枪 · 🚗上车', 3500);
    } else {
      this.hud.showMsg('🎒 搜刮装备！药品按 1-5 · Q 切枪 · E 上车', 3000);
    }
  }

  // ================= 主循环 =================
  start(): void {
    this.lastTime = performance.now();
    const frame = (t: number): void => {
      const dt = Math.min(0.05, (t - this.lastTime) / 1000);
      this.lastTime = t;
      this.frameCount++;
      const t0 = performance.now();
      try {
        this.update(dt);
        this.render();
      } catch (err) {
        // 记录异常并继续下一帧，避免单个错误让整个游戏卡死
        const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
        console.error('[game]', msg);
        this.errors.push(msg);
        if (this.errors.length > 100) this.errors.shift();
      }
      // 慢帧检测：某帧耗时过长视为卡顿，记录原因
      const frameMs = performance.now() - t0;
      if (frameMs > 300) {
        this.errors.push(`[慢帧] ${frameMs.toFixed(0)}ms`);
        if (this.errors.length > 100) this.errors.shift();
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private update(dt: number): void {
    if (this.state !== 'playing') return;
    this.time += dt;
    // 联机：把对局时钟对齐到统一开赛时刻（消除各端帧率导致的缩圈/空投漂移）
    if (this.online && this.network && this.matchStartLocalTs > 0) {
      this.time = (performance.now() - this.matchStartLocalTs) / 1000;
    }

    // 玩家
    const pointer = this.camera.screenToWorld(this.input.mouseX, this.input.mouseY);
    this.player.pointerX = pointer.x;
    this.player.pointerY = pointer.y;
    this.player.update(dt);

    // 联机：发送本机输入 + 应用远程输入 + 周期同步状态
    if (this.online && this.network?.connected && this.player.alive) {
      const up = this.input.down('KeyW', 'ArrowUp') ? 1 : 0;
      const down = this.input.down('KeyS', 'ArrowDown') ? 1 : 0;
      const left = this.input.down('KeyA', 'ArrowLeft') ? 1 : 0;
      const right = this.input.down('KeyD', 'ArrowRight') ? 1 : 0;
      let mx = right - left;
      let my = down - up;
      if (this.touch.active && (this.touch.moveX !== 0 || this.touch.moveY !== 0)) {
        mx = this.touch.moveX;
        my = this.touch.moveY;
      }
      const fire = this.input.mouseDown || this.touch.firing;
      this.network.sendInput(mx, my, this.player.aimAngle, fire, this.player.ads, this.player.crouched);

      // 应用远程玩家输入（移动 + 瞄准 + 蹲伏；在车里则由 applyRemote 驱动载具）
      for (const [slot, inp] of this.remoteInputs) {
        const ch = this.characters[slot];
        if (ch && ch !== this.player && ch.alive) ch.applyRemote(inp.mx, inp.my, inp.aim, dt, inp.crouch);
      }

      // 周期同步本机玩家状态（50ms，减少位置漂移导致的误判命中）
      const now = performance.now();
      if (now - this.lastStateSend > 50) {
        this.lastStateSend = now;
        this.network.sendEvent('state', {
          x: this.player.x,
          y: this.player.y,
          hp: this.player.hp,
          weapon: this.player.weapon.id,
          mag: this.player.mag,
          alive: this.player.alive,
          kills: this.player.kills,
        });
      }
    }

    // 联机：本机玩家上车/下车 → 广播（其他端把该角色放进/挪出对应载具）
    if (this.online && this.network?.connected) {
      const pv = this.player.vehicle;
      const idx = pv ? this.vehicles.indexOf(pv) : -1;
      if (idx !== this.lastVehicleIdx) {
        this.lastVehicleIdx = idx;
        this.network.sendEvent('vehicle', {
          action: idx >= 0 ? 'enter' : 'leave',
          vi: idx,
          x: pv?.x ?? this.player.x,
          y: pv?.y ?? this.player.y,
        });
      }
    }

    // AI（单机模式）
    if (!this.online) {
      for (const c of this.characters) {
        if (c instanceof AI && c.alive) c.updateAI(dt, this.pickups, this.characters);
      }
    }

    // 载具
    this.updateVehicles(dt);

    // 空投炸弹
    this.updateBombs(dt);

    // 缩圈（时间驱动：单机用本地累计时间，联机用统一时钟）
    const wasShrinking = this.zone.isShrinking;
    this.zone.update(this.time);
    if (this.zone.isShrinking && !wasShrinking) {
      this.hud.showMsg('⚠️ 安全区缩小了！', 2000);
    }
    this.updatePoison(dt);

    // 空投（同样按对局已过秒数投放，跨端一致）
    this.updateAirdrop(dt, this.time);

    // 拾取物
    this.updatePickups(dt);

    // 子弹
    this.updateBullets(dt);

    // 粒子
    this.particles.update(dt);

    // 判定胜负（玩家阵亡且未观战时保持死亡界面，等玩家选择）
    const alive = this.characters.filter((c) => c.alive);
    if (alive.length <= 1) {
      if (this.player.alive || this.spectating) {
        this.endMatch(alive[0] ?? null);
      }
      return;
    }

    // 摄像机跟随（观战时跟随最近的存活角色）
    const followTarget = this.player.alive ? this.player : this.characters.find((c) => c.alive);
    if (followTarget) this.camera.follow(followTarget.x, followTarget.y);
  }

  /** 载具更新：冷却 + 司机状态 + 碾人 */
  private updateVehicles(dt: number): void {
    for (const v of this.vehicles) {
      v.update(dt);
      // 报废冒烟
      if (v.wrecked && Math.random() < dt * 4) {
        this.particles.spawn(v.x + (Math.random() - 0.5) * 20, v.y + (Math.random() - 0.5) * 14, '#555', 1, 12, 0.6, 4);
      }
      // 司机死亡：脱离载具
      if (v.driver && !v.driver.alive) {
        v.driver.vehicle = null;
        v.driver = null;
      }
      // 碾人：只有被驾驶、未报废、非飞行的载具能碾（飞机飞在上面碾不到）
      if (!v.driver || v.wrecked || v.flying) continue;
      for (const c of this.characters) {
        if (c === v.driver || !c.alive || c.vehicle === v) continue;
        if (Math.hypot(c.x - v.x, c.y - v.y) < v.r + c.r) {
          if (v.canRun(c.id)) {
            v.markRun(c.id);
            const a = Math.atan2(c.y - v.y, c.x - v.x);
            // 击退，防止被车压住卡死
            const kb = this.map.resolve(c.x + Math.cos(a) * 28, c.y + Math.sin(a) * 28, c.r);
            c.x = kb.x;
            c.y = kb.y;
            // 一碰就压死（联机：本地司机压人 → 广播 hit 同步）
            this.applyDamage(c, 1000, a, v.driver, v.driver.id);
            if (this.online && this.network?.connected && v.driver.id === this.player.id) {
              this.network.sendEvent('hit', { targetId: c.id, damage: 1000, fromAngle: a });
            }
            this.particles.spawn(c.x, c.y, '#ffb04a', 6, 200, 0.3, 3);
          }
        }
      }
    }
  }

  /** 空投炸弹：落地爆炸，范围伤害 */
  private updateBombs(dt: number): void {
    for (const b of this.bombs) {
      if (b.exploded) continue;
      b.update(dt);
      if (b.exploded) {
        // 爆炸：范围伤害
        this.audio.boom();
        this.particles.spawn(b.x, b.y, '#ff8a3a', 14, 260, 0.5, 5);
        this.particles.spawn(b.x, b.y, '#ffd23f', 10, 160, 0.4, 3);
        for (const c of this.characters) {
          if (!c.alive) continue;
          const d = Math.hypot(c.x - b.x, c.y - b.y);
          if (d < b.radius) {
            const dmg = Math.round(b.damage * (1 - d / b.radius / 2));
            const a = Math.atan2(c.y - b.y, c.x - b.x);
            this.applyDamage(c, dmg, a, b.owner ?? undefined, b.owner?.id);
          }
        }
        // 炸毁地面载具
        for (const v of this.vehicles) {
          if (v.wrecked || v.flying) continue;
          if (Math.hypot(v.x - b.x, v.y - b.y) < b.radius + v.r) {
            v.takeDamage(b.damage);
          }
        }
      }
    }
    this.bombs = this.bombs.filter((x) => !x.exploded);
  }

  /** 空投投放：按对局已过秒数投放 2 个（60s / 180s），跨端统一；最后一次空投掉飞机 */
  private updateAirdrop(dt: number, elapsed: number): void {
    while (this.airdropDropped < this.maxAirdrops && elapsed >= this.nextAirdropAt) {
      this.dropAirdrop();
      this.nextAirdropAt += this.airdropInterval;
    }
  }

  /** 投放一次空投（金武器 + 可选飞机） */
  private dropAirdrop(): void {
    const weaponId = this.airdropQueue[this.airdropDropped] ?? AIRDROP_WEAPONS[0];
    this.airdropDropped++;
    // 固定落在湖边小屋中心（湖区北岸，湖心偏北一小段），用小偏移避免完全重叠
    const pos = this.map.resolve(1025 + (this.rng() - 0.5) * 60, 1000 + (this.rng() - 0.5) * 40, 24);
    const drop = new Pickup({
      kind: 'airdrop',
      weaponId,
      x: pos.x,
      y: pos.y,
      fall: 0,
    });
    drop.uid = 1000 + this.airdropDropped; // 空投 uid 全局一致（第几个空投就是几）
    this.pickups.push(drop);
    const w = WEAPONS[weaponId];
    // 最后一次空投掉飞机（单机也能玩到飞机）；联机模式每个空投都掉
    const dropPlane = this.online || this.airdropDropped === this.maxAirdrops;
    let msg = `🚁 空投 ${this.airdropDropped}/${this.maxAirdrops}：${w?.name ?? ''}`;
    if (dropPlane) {
      const planeSpot = this.map.resolve(pos.x + 90, pos.y, 24);
      const plane = new Vehicle(planeSpot.x, planeSpot.y, this.map);
      plane.flying = true;
      plane.speed = 430;
      plane.hp = 2000;
      plane.maxHp = 2000;
      this.vehicles.push(plane);
      msg += ' + ✈️ 飞机！';
    }
    this.hud.showMsg(msg, 3000);
    this.audio.pickup();
  }

  private updatePickups(dt: number): void {
    for (const p of this.pickups) {
      if (p.taken) continue;
      // 保护期内不可拾取（防丢枪后立刻又捡回）
      if (p.noPickUntil > performance.now()) continue;

      // 空投坠落动画
      if (p.kind === 'airdrop' && p.fall < 1) {
        p.fall = Math.min(1, p.fall + dt / 1.4);
      }

      for (const c of this.characters) {
        if (!c.alive) continue;
        // 开车时不能捡任何东西（武器/子弹/配件/药品/护甲/背包等，下车后才能捡）
        if (c.inVehicle) {
          if (c.isPlayer && performance.now() - this.lastVehicleLootMsg > 3000) {
            this.lastVehicleLootMsg = performance.now();
            this.hud.showMsg('🚗 开车时不能捡东西，下车再捡', 1500);
          }
          continue;
        }
        if (Math.hypot(p.x - c.x, p.y - c.y) < c.r + 26) {
          p.taken = true;
          this.loot(c, p);
          // 联机：本地玩家真正吃掉该拾取物（未因背包满/装备更差被吐回）→ 广播 uid，让其他端同步消失
          if (c === this.player && this.online && this.network?.connected && p.taken && p.uid > 0) {
            this.network.sendEvent('pickup', { uid: p.uid });
          }
          break;
        }
      }
    }
  }

  private loot(c: Character, p: Pickup): void {
    switch (p.kind) {
      case 'weapon': {
        if (p.weaponId) {
          const replaced = c.pickupWeapon(WEAPONS[p.weaponId]);
          if (replaced) {
            // 两槽已满：旧武器掉在脚边稍远处，带拾取保护期（防立刻捡回的无限循环）
            const da = Math.random() * Math.PI * 2;
            const dp = this.map.resolve(c.x + Math.cos(da) * 70, c.y + Math.sin(da) * 70, 10);
            const drop = new Pickup({ kind: 'weapon', weaponId: replaced.id, x: dp.x, y: dp.y });
            drop.noPickUntil = performance.now() + 900;
            this.pickups.push(drop);
          }
          this.audio.pickup();
          if (c === this.player && this.online && this.network?.connected) {
            this.network.sendEvent('equip', { weaponId: c.weapon.id });
          }
        }
        break;
      }
      case 'ammo': {
        if (!p.ammoType) break;
        const taken = c.pickupAmmo(p.ammoType, p.amount ?? 30);
        if (taken > 0) {
          if (taken < (p.amount ?? 30)) {
            // 容量不足：留下剩余的弹药在地上
            p.taken = false;
            p.amount = (p.amount ?? 30) - taken;
          }
          this.audio.pickup();
          if (c.isPlayer) this.hud.showMsg(`📦 ${p.ammoType} 子弹 +${taken}`, 1200);
        } else {
          p.taken = false; // 塞不下了
          if (c.isPlayer && performance.now() - this.lastFullMsg > 1500) {
            this.lastFullMsg = performance.now();
            this.hud.showMsg('🎒 背包满了！去捡更大背包', 1500);
          }
        }
        break;
      }
      case 'attachment': {
        const a = p.attachmentId ? ATTACHMENTS[p.attachmentId] : undefined;
        if (a) {
          if (c.tryAttach(a)) {
            this.audio.pickup();
            if (c.isPlayer) this.hud.showMsg(`🔩 已装备 ${a.name}`, 1500);
          } else {
            // 槽位不支持/已装同款：掉回地上
            p.taken = false;
          }
        }
        break;
      }
      case 'armor': {
        const def = p.itemId ? ARMORS[p.itemId] : undefined;
        if (def) {
          // 只换更好的
          if (!c.armor || def.level > c.armor.level) {
            c.pickupArmor(def, p.durability);
            this.audio.pickup();
            if (c.isPlayer) this.hud.showMsg(`🛡 已装备 ${def.name}`, 1500);
          } else {
            p.taken = false;
          }
        }
        break;
      }
      case 'helmet': {
        const def = p.itemId ? HELMETS[p.itemId] : undefined;
        if (def) {
          if (!c.helmet || def.level > c.helmet.level) {
            c.pickupHelmet(def, p.durability);
            this.audio.pickup();
            if (c.isPlayer) this.hud.showMsg(`🪖 已装备 ${def.name}`, 1500);
          } else {
            p.taken = false;
          }
        }
        break;
      }
      case 'backpack': {
        const level = p.itemId ? Number(p.itemId.replace('backpack', '')) : 0;
        if (level > c.backpack) {
          c.pickupBackpack(level);
          this.audio.pickup();
          if (c.isPlayer) this.hud.showMsg('🎒 背包升级！', 1500);
        } else {
          p.taken = false;
        }
        break;
      }
      case 'med': {
        if (p.itemId && c.pickupMed(p.itemId)) {
          this.audio.pickup();
          if (c.isPlayer) {
            const m = MEDS[p.itemId];
            this.hud.showMsg(`📦 已拾取 ${m?.name ?? ''} · 按 ${m?.hotkey} 使用`, 1800);
          }
        } else {
          p.taken = false;
        }
        break;
      }
      case 'boost': {
        if (p.itemId && c.pickupBoost(p.itemId)) {
          this.audio.pickup();
          if (c.isPlayer) {
            const b = BOOSTS[p.itemId];
            this.hud.showMsg(`📦 已拾取 ${b?.name ?? ''} · 按 ${b?.hotkey} 使用`, 1800);
          }
        } else {
          p.taken = false;
        }
        break;
      }
      case 'airdrop': {
        if (p.weaponId) {
          const w = WEAPONS[p.weaponId];
          const replaced = c.pickupWeapon(w);
          if (replaced) {
            // 被替换的旧武器掉地上，带拾取保护期
            const dp = this.map.resolve(c.x + 60, c.y + 20, 10);
            const drop = new Pickup({ kind: 'weapon', weaponId: replaced.id, x: dp.x, y: dp.y });
            drop.noPickUntil = performance.now() + 900;
            this.pickups.push(drop);
          }
          c.pickupAmmo(w.ammo, 30);
          // 自动装 8 倍镜（若武器支持倍镜槽）
          if (w.slots?.includes('scope')) c.tryAttach(ATTACHMENTS.scope8x);
          // 3 级防弹衣（已有更好的则保留）——空投标配
          if (!c.armor || c.armor.level < 3) c.pickupArmor(ARMORS.armor3);
          this.audio.pickup();
          if (c.isPlayer) this.hud.showMsg(`🎁 空投：${w.name} + 8倍镜！`, 2500);
        }
        break;
      }
    }
  }

  private updateBullets(dt: number): void {
    for (const b of this.bullets) {
      if (b.dead) continue;
      b.update(dt);
      if (b.dead) continue;

      // 障碍阻挡
      if (this.map.bulletBlocked(b.px, b.py, b.x, b.y)) {
        this.particles.spawn(b.x, b.y, '#e8e8e8', 4, 120, 0.15, 2);
        b.dead = true;
        continue;
      }

      // 命中载具（优先于角色，保护车内司机）
      let hitVehicle = false;
      for (const v of this.vehicles) {
        if (v.wrecked) continue;
        if (Math.hypot(v.x - b.x, v.y - b.y) < v.r + 3) {
          v.takeDamage(b.damage);
          // 联机：本地打爆载具 → 广播，让其他端同步报废
          if (v.wrecked && this.online && this.network?.connected && b.owner.id === this.player.id) {
            this.network.sendEvent('vehicleWreck', { vi: this.vehicles.indexOf(v) });
          }
          this.particles.spawn(b.x, b.y, '#ffb04a', 5, 160, 0.2, 2);
          b.dead = true;
          hitVehicle = true;
          break;
        }
      }
      if (hitVehicle) continue;

      // 命中角色（分段判定防穿透；联机：远程子弹由射手端裁决，本地端只等 hit 事件扣血）
      for (const c of this.characters) {
        if (c.id === b.owner.id || !c.alive) continue;
        const hitR = c.r + 3;
        const segD = segCircleDist(b.px, b.py, b.x, b.y, c.x, c.y);
        if (segD < hitR) {
          if (this.online && b.owner.id !== this.player.id) {
            // 远程子弹：不在此端结算伤害，等射手广播 hit
            b.dead = true;
            break;
          }
          const fromAngle = Math.atan2(b.py - c.y, b.px - c.x);
          // 爆头判定：弹道经过角色中心附近的内圈（约 35% 半径内）→ 2 倍伤害，奖励精准瞄准
          const headshot = segD < c.r * 0.35;
          this.applyDamage(c, b.damage, fromAngle, undefined, b.owner.id, false, headshot);
          // 本地子弹命中 → 广播 hit 事件（按角色 id 定位，避免槽位乱序打错人）
          if (this.online && this.network?.connected && b.owner.id === this.player.id) {
            this.network.sendEvent('hit', { targetId: c.id, damage: b.damage, fromAngle, headshot });
          }
          b.dead = true;
          break;
        }
      }
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
  }

  /** 毒圈伤害：每秒对圈外角色造成毒伤（无攻击者归属，无视护甲） */
  private updatePoison(dt: number): void {
    this.zonePoisonTimer -= dt;
    if (this.zonePoisonTimer > 0) return;
    this.zonePoisonTimer = 1;
    for (const c of this.characters) {
      if (!c.alive || this.zone.contains(c.x, c.y)) continue;
      const a = Math.atan2(this.zone.center.y - c.y, this.zone.center.x - c.x);
      this.applyDamage(c, this.zone.poisonDamage, a, undefined, undefined, true);
      if (c.isPlayer && c.alive) this.hud.showMsg('☠️ 你在毒圈里！', 1500);
    }
  }

  private applyDamage(
    target: Character,
    dmg: number,
    fromAngle: number,
    attacker?: Character,
    ownerId?: string,
    bypassArmor = false,
    headshot = false,
  ): void {
    target.takeDamage(dmg, fromAngle, bypassArmor, headshot);
    this.audio.hit();
    this.particles.spawn(target.x, target.y, target.color, 5, 160, 0.3, 3);
    if (headshot) {
      // 爆头：额外白色火花，攻击者是本机玩家时给反馈
      this.particles.spawn(target.x, target.y, '#ffffff', 6, 220, 0.35, 4);
    }
    if (target.isPlayer) {
      this.hud.damageFlash();
      this.audio.hurt();
    }
    // 伤害归因：记到攻击者身上（造成伤害），而不是受击方
    const killer = attacker ?? this.characters.find((c) => c.id === ownerId);
    if (killer && killer !== target) killer.totalDamage += dmg;
    if (headshot && killer === this.player) this.hud.showMsg('💥 爆头！', 800);
    if (!target.alive) {
      this.audio.death();
      this.dropLoot(target);
      if (killer && killer !== target) killer.kills++;
      if (target.isPlayer) {
        // 玩家一死立即弹出死亡界面，可马上重开或观战
        this.showDeathScreen(killer);
      } else {
        this.hud.showMsg(`${target.name} 被淘汰了！`, 1800);
      }
    }
  }

  /** 玩家阵亡：立即结束本局并弹出死亡界面 */
  private showDeathScreen(killer?: Character): void {
    if (this.state !== 'playing') return;
    this.state = 'gameover';
    const secs = Math.floor(this.time);
    this.goTitle.textContent = killer && killer !== this.player ? `💀 你被 ${killer.name} 淘汰了` : '💀 你被淘汰了';
    this.goStats.innerHTML = `
      存活时间：<b>${secs} 秒</b><br>
      击杀：<b>${this.player.kills}</b> · 造成伤害：<b>${Math.floor(this.player.totalDamage)}</b>
    `;
    this.spectateBtn.classList.remove('hidden');
    this.gameoverEl.classList.remove('hidden');
  }

  /** 死亡掉落：把身上的武器/弹药/装备/药品掉到地上，供二次拾取 */
  private dropLoot(c: Character): void {
    const x = c.x;
    const y = c.y;
    const n = this.pickups.length;
    const push = (kind: Pickup['kind'], extra: Partial<Pickup>) => {
      const ox = (Math.random() - 0.5) * 36;
      const oy = (Math.random() - 0.5) * 36;
      this.pickups.push(Object.assign(new Pickup({ kind, x: x + ox, y: y + oy }), extra) as Pickup);
    };

    if (c.weapon.id !== 'fists') {
      push('weapon', { weaponId: c.weapon.id });
    }
    for (const ammo of Object.keys(c.reserve) as AmmoType[]) {
      const amt = c.reserve[ammo] ?? 0;
      if (amt > 0) push('ammo', { ammoType: ammo, amount: amt });
    }
    if (c.armor) push('armor', { itemId: `armor${c.armor.level}`, durability: c.armor.durability });
    if (c.helmet) push('helmet', { itemId: `helmet${c.helmet.level}`, durability: c.helmet.durability });
    if (c.backpack > 0) push('backpack', { itemId: `backpack${c.backpack}` });
    for (const m of Object.keys(c.meds)) {
      const cnt = c.meds[m] ?? 0;
      for (let i = 0; i < cnt; i++) push('med', { itemId: m });
    }
    for (const b of Object.keys(c.boosts)) {
      const cnt = c.boosts[b] ?? 0;
      for (let i = 0; i < cnt; i++) push('boost', { itemId: b });
    }
    if (this.pickups.length === n) return; // 没有可掉落的
  }

  private endMatch(winner: Character | null): void {
    this.state = 'gameover';
    this.spectating = false;
    const win = winner?.isPlayer ?? false;
    this.goTitle.textContent = winner ? (win ? '🏆 你赢啦！' : '💀 你被淘汰了') : '💥 同归于尽！';
    const secs = Math.floor(this.time);
    this.goStats.innerHTML = `
      存活时间：<b>${secs} 秒</b><br>
      击杀：<b>${this.player.kills}</b> · 造成伤害：<b>${Math.floor(this.player.totalDamage)}</b><br>
      剩余：<b>${this.characters.filter((c) => c.alive).length}</b> 人
    `;
    // 比赛已结束，隐藏观战按钮
    this.spectateBtn.classList.add('hidden');
    this.gameoverEl.classList.remove('hidden');
  }

  // ================= 渲染 =================
  private resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(window.innerWidth * this.dpr);
    this.canvas.height = Math.floor(window.innerHeight * this.dpr);
    // 小屏（触屏或窄窗口）：拉远摄像机，保证看到约 1000 世界单位的高度视野
    const smallScreen = this.touch.active || window.innerWidth < 640;
    const scale = smallScreen ? Math.min(1, Math.max(0.55, window.innerHeight / 1000)) : 1;
    this.camera.resize(window.innerWidth, window.innerHeight, scale);
  }

  private render(): void {
    const ctx = this.ctx;
    const { innerWidth: w, innerHeight: h } = window;
    // 触屏控件仅在战斗中（玩家存活时）显示
    this.touch?.setVisible(this.state === 'playing' && this.player.alive);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#2a2536';
    ctx.fillRect(0, 0, w, h);

    this.camera.apply(ctx);
    this.map.draw(ctx);
    this.drawPickups(ctx);
    for (const c of this.characters) this.drawCharacter(ctx, c);
    this.drawVehicles(ctx);
    this.drawBombs(ctx);
    this.drawBullets(ctx);
    this.particles.draw(ctx);
    this.camera.restore(ctx);

    // 毒圈遮罩（屏幕空间叠加）
    if (this.zone) {
      this.zone.renderOverlay(ctx, this.camera, window.innerWidth, window.innerHeight);
    }

    // ADS 准星指示
    if (this.state === 'playing' && this.player.alive && this.player.ads) {
      const px = this.player.x + Math.cos(this.player.aimAngle) * 150;
      const py = this.player.y + Math.sin(this.player.aimAngle) * 150;
      const sx = (px - this.camera.x) * this.camera.scale;
      const sy = (py - this.camera.y) * this.camera.scale;
      ctx.fillStyle = 'rgba(255,80,80,0.9)';
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // HUD
    if (this.state === 'playing') {
      this.hud.update(
        0.016,
        this.player,
        this.characters.filter((c) => c.alive).length,
        this.zone,
        this.airdropDropped < this.maxAirdrops ? Math.max(0, this.nextAirdropAt - this.time) : null,
        this.characters,
        this.pickups,
      );
    }

    // 屏幕底部显示最近运行错误（便于排查卡死）
    if (this.errors.length > 0) {
      const last = this.errors[this.errors.length - 1];
      ctx.fillStyle = 'rgba(30,6,6,0.85)';
      ctx.fillRect(0, h - 64, w, 64);
      ctx.fillStyle = '#ff6a6a';
      ctx.font = '11px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = last.split('\n').slice(0, 3);
      lines.forEach((ln, i) => {
        ctx.fillText(`⚠️ ${ln}`, 10, h - 58 + i * 16);
      });
      ctx.fillStyle = 'rgba(255,200,200,0.8)';
      ctx.fillText(`最近错误 ${this.errors.length} 条（可在浏览器控制台输入 __game.errors 查看全部）`, 10, h - 12);
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D): void {
    for (const p of this.pickups) {
      if (p.taken) continue;
      const bob = p.kind === 'airdrop' ? 0 : Math.sin(this.time * 3 + p.bob) * 4;
      // 空投坠落：从天上落下来
      const py = p.y + bob - (1 - p.fall) * 400;
      const alpha = p.fall >= 1 ? 1 : 0.75 + 0.25 * Math.sin(this.time * 6);

      if (p.kind === 'airdrop') {
        // 光柱
        const g = ctx.createLinearGradient(p.x, py - 320, p.x, py);
        g.addColorStop(0, 'rgba(255,210,63,0)');
        g.addColorStop(1, 'rgba(255,210,63,0.35)');
        ctx.fillStyle = g;
        ctx.fillRect(p.x - 14, py - 320, 28, 320);
        // 降落伞
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        ctx.arc(p.x, py - 46, 26, Math.PI, 0);
        ctx.fill();
        // 箱子
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#b8860b';
        ctx.fillRect(p.x - 22, py - 22, 44, 44);
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = 3;
        ctx.strokeRect(p.x - 22, py - 22, 44, 44);
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x - 22, py - 22);
        ctx.lineTo(p.x + 22, py + 22);
        ctx.moveTo(p.x + 22, py - 22);
        ctx.lineTo(p.x - 22, py + 22);
        ctx.stroke();
        ctx.globalAlpha = 1;
        // 名牌
        ctx.fillStyle = '#ffd23f';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('空投', p.x, py + 26);
        continue;
      }

      if (p.kind === 'weapon' && p.weaponId) {
        const def = WEAPONS[p.weaponId];
        const rc = RARITY_COLORS[def.rarity];
        ctx.strokeStyle = rc;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(p.x, py, 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.arc(p.x, py, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(def.name.split(' ')[0], p.x, py);
      } else if (p.kind === 'ammo') {
        ctx.fillStyle = '#ffd23f';
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(p.x - 12, py - 9, 24, 18, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#3a2e4a';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.ammoType ?? '', p.x, py);
      } else if (p.kind === 'attachment' && p.attachmentId) {
        const a = ATTACHMENTS[p.attachmentId];
        const rc = RARITY_COLORS[a.rarity];
        ctx.strokeStyle = rc;
        ctx.lineWidth = 2.5;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(p.x, py, 15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#2a2536';
        ctx.beginPath();
        ctx.arc(p.x, py, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rc;
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(a.icon, p.x, py + 1);
      } else if (p.kind === 'armor' && p.itemId) {
        this.drawGearBox(ctx, p, py, ARMOR_COLORS[ARMORS[p.itemId].level], '甲');
      } else if (p.kind === 'helmet' && p.itemId) {
        // 头盔：半球形
        const level = HELMETS[p.itemId].level;
        const c = ARMOR_COLORS[level];
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(p.x, py - 2, 11, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(p.x - 4, py - 6, 4, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${level}级`, p.x, py + 11);
      } else if (p.kind === 'backpack' && p.itemId) {
        this.drawGearBox(ctx, p, py, '#d08a4a', '包');
      } else if (p.kind === 'med' && p.itemId && MEDS[p.itemId]) {
        // 医疗品：白底红十字
        ctx.fillStyle = '#f5f5f5';
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(p.x - 11, py - 11, 22, 22, 4);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#e33';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(p.x, py - 6);
        ctx.lineTo(p.x, py + 6);
        ctx.moveTo(p.x - 6, py);
        ctx.lineTo(p.x + 6, py);
        ctx.stroke();
      } else if (p.kind === 'boost' && p.itemId && BOOSTS[p.itemId]) {
        // 能量饮料：蓝色罐子
        ctx.fillStyle = '#3fa7ff';
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(p.x - 9, py - 12, 18, 24, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e8f6ff';
        ctx.fillRect(p.x - 9, py - 4, 18, 4);
      }
    }
  }

  /** 护甲/背包通用箱格 */
  private drawGearBox(ctx: CanvasRenderingContext2D, p: Pickup, py: number, color: string, label: string): void {
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(p.x - 11, py - 11, 22, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, p.x, py + 1);
    // 等级点
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const lvl = label === '甲' ? ARMORS[p.itemId!].level : Number(p.itemId!.replace('backpack', ''));
    for (let i = 0; i < lvl; i++) {
      ctx.beginPath();
      ctx.arc(p.x - 5 + i * 5, py + 16, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }


  private drawVehicles(ctx: CanvasRenderingContext2D): void {
    for (const v of this.vehicles) {
      // 机身高度（飞机升空后抬高，影子留在原地）
      const bodyY = v.y - (v.flying ? v.altitude : 0);
      // 影子（飞机飞得越高影子越小越淡）
      const altRatio = v.flying ? Math.max(0.4, 1 - v.altitude / v.maxAltitude) : 1;
      ctx.fillStyle = `rgba(0,0,0,${0.2 * altRatio})`;
      ctx.beginPath();
      ctx.ellipse(v.x, v.y + 16, 28 * altRatio, 11 * altRatio, 0, 0, Math.PI * 2);
      ctx.fill();
      // 报废烟雾
      if (v.wrecked) {
        ctx.fillStyle = '#555';
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(v.x + Math.sin(this.time * 3) * 8, bodyY - 14 + Math.cos(this.time * 2) * 4, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(v.x, bodyY);
      ctx.rotate(v.angle);
      if (v.flying) {
        // 飞机：机身 + 双翼 + 尾翼
        ctx.fillStyle = v.wrecked ? '#4a4a52' : '#8fb8ff';
        // 机身
        ctx.beginPath();
        ctx.ellipse(0, 0, 34, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 2;
        ctx.stroke();
        // 机翼
        ctx.fillStyle = v.wrecked ? '#3a3a40' : '#7aa8f0';
        ctx.fillRect(-8, -20, 20, 40);
        // 尾翼
        ctx.fillRect(26, -8, 10, 16);
        // 座舱
        ctx.fillStyle = '#cfe8ff';
        ctx.beginPath();
        ctx.ellipse(-4, 0, 10, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 车身
        ctx.fillStyle = v.wrecked ? '#4a4a52' : '#e05a4a';
        ctx.fillRect(-26, -13, 52, 26);
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-26, -13, 52, 26);
        // 驾驶舱
        ctx.fillStyle = v.wrecked ? '#333' : '#5aa0ff';
        ctx.fillRect(-11, -9, 22, 18);
        // 车轮
        ctx.fillStyle = '#222';
        ctx.fillRect(-25, -15, 10, 5);
        ctx.fillRect(15, -15, 10, 5);
        ctx.fillRect(-25, 10, 10, 5);
        ctx.fillRect(15, 10, 10, 5);
      }
      ctx.restore();

      // 血量条（受损时）
      if (v.hp < v.maxHp && !v.wrecked) {
        const pct = Math.max(0, v.hp / v.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(v.x - 24, bodyY - 24, 48, 5);
        ctx.fillStyle = pct > 0.5 ? '#4acf6a' : pct > 0.25 ? '#ffd23f' : '#ff5a5a';
        ctx.fillRect(v.x - 24, bodyY - 24, 48 * pct, 5);
      }
      // 空车提示 / 司机名
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      if (v.driver) {
        ctx.fillStyle = '#fff';
        ctx.fillText(v.driver.name, v.x, bodyY - 28);
      } else if (!v.wrecked) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillText(v.flying ? '✈️ 上飞机' : '🚗 上车', v.x, bodyY - 26);
      }
      // 飞机导弹冷却指示
      if (v.flying && v.driver) {
        const cd = Math.ceil(v.driver.missileCd);
        ctx.font = 'bold 11px sans-serif';
        ctx.fillStyle = cd > 0 ? '#ffd23f' : '#4acf6a';
        ctx.fillText(cd > 0 ? `💣 ${cd}s` : '💣 就绪', v.x, bodyY - 44);
      }
    }
  }

  private drawBombs(ctx: CanvasRenderingContext2D): void {
    for (const b of this.bombs) {
      if (b.exploded) continue;
      const prog = Math.min(1, b.t / b.duration);
      // 从飞机高度落下的炸弹
      const y = b.y - b.startAlt * (1 - prog);
      const size = 5 + prog * 3;
      // 地面瞄准圈
      ctx.strokeStyle = 'rgba(255,80,80,0.6)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(b.x, b.y, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // 炸弹本体
      ctx.fillStyle = '#333';
      ctx.beginPath();
      ctx.arc(b.x, y, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff5a5a';
      ctx.beginPath();
      ctx.arc(b.x, y, size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCharacter(ctx: CanvasRenderingContext2D, ch: Character): void {
    // 在车内：由载具绘制
    if (ch.inVehicle) return;
    // 尸体
    if (!ch.alive) {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = ch.color;
      ctx.beginPath();
      ctx.arc(ch.x, ch.y, ch.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ch.x - 8, ch.y - 8);
      ctx.lineTo(ch.x + 8, ch.y + 8);
      ctx.moveTo(ch.x + 8, ch.y - 8);
      ctx.lineTo(ch.x - 8, ch.y + 8);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }

    // 阴影
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(ch.x, ch.y + ch.r * 0.6, ch.r * 0.9, ch.r * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();

    // 枪
    ctx.save();
    ctx.translate(ch.x, ch.y);
    ctx.rotate(ch.aimAngle);
    const quiet = ch.effQuiet;
    const barrelLen = quiet ? 30 : 26;
    ctx.fillStyle = '#3a2e4a';
    ctx.fillRect(4, -3.5, barrelLen, 7);
    ctx.fillStyle = ch.weapon.color;
    ctx.fillRect(8, -3, barrelLen - 6, 6);
    // 消音器（加长枪管）
    if (quiet) {
      ctx.fillStyle = '#4a4a55';
      ctx.fillRect(barrelLen - 4, -2.4, 10, 4.8);
    }
    // 倍镜（枪身中段突起）
    if (ch.equippedScope) {
      ctx.fillStyle = '#22222c';
      ctx.fillRect(14, -6.5, 7, 13);
      ctx.fillStyle = '#6a8fff';
      ctx.fillRect(15, -5, 5, 4);
    }
    // 手
    ctx.fillStyle = '#ffd8a0';
    ctx.beginPath();
    ctx.arc(10, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 身体
    ctx.fillStyle = ch.color;
    ctx.beginPath();
    ctx.arc(ch.x, ch.y, ch.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ch.accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    // 脸（两个眼睛朝向瞄准方向）
    const ex = ch.x + Math.cos(ch.aimAngle) * 6;
    const ey = ch.y + Math.sin(ch.aimAngle) * 6;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(ex - 5, ey - 3, 3.5, 0, Math.PI * 2);
    ctx.arc(ex - 5, ey + 3, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(ex - 4, ey - 3, 1.6, 0, Math.PI * 2);
    ctx.arc(ex - 4, ey + 3, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // 受击红圈
    if (ch.flashing) {
      ctx.strokeStyle = 'rgba(255,0,0,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ch.x, ch.y, ch.r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 名字
    ctx.font = 'bold 13px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(ch.name, ch.x + 1, ch.y - ch.r - 9);
    ctx.fillStyle = '#fff';
    ctx.fillText(ch.name, ch.x, ch.y - ch.r - 10);

    // 血量条（受伤时显示）
    if (ch.hp < ch.maxHp) {
      const bw = ch.r * 2;
      const pct = Math.max(0, ch.hp / ch.maxHp);
      const by = ch.y - ch.r - 18;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(ch.x - bw / 2 - 1, by - 1, bw + 2, 6);
      ctx.fillStyle = pct > 0.5 ? '#4acf6a' : pct > 0.25 ? '#ffd23f' : '#ff5a5a';
      ctx.fillRect(ch.x - bw / 2, by, bw * pct, 4);
    }
  }

  private drawBullets(ctx: CanvasRenderingContext2D): void {
    for (const b of this.bullets) {
      if (b.dead) continue;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(b.px, b.py);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
