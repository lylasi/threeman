// HUD — 血条 / 武器弹药 / 击杀 / 缩圈 / 提示文字（DOM 实现）

import type { Character } from '../entities/character';
import type { Pickup } from '../entities/pickup';
import type { Zone } from '../map/zone';
import type { GameMap } from '../map/map';
import { MEDS, BOOSTS } from '../config/items';
import { Minimap } from './minimap';

export class HUD {
  private root: HTMLDivElement;
  private minimap: Minimap;
  private hpFill: HTMLDivElement;
  private hpLabel: HTMLDivElement;
  private armorBar: HTMLDivElement;
  private armorFill: HTMLDivElement;
  private armorLabel: HTMLDivElement;
  private energyFill: HTMLDivElement;
  private energyLabel: HTMLDivElement;
  private weaponName: HTMLDivElement;
  private ammoCount: HTMLDivElement;
  private reloadHint: HTMLDivElement;
  private kills: HTMLDivElement;
  private zoneText: HTMLDivElement;
  private attachText: HTMLDivElement;
  private airdropText: HTMLDivElement;
  private invGear: HTMLDivElement;
  private invItems: HTMLDivElement;
  private invAmmo: HTMLDivElement;
  private usingHint: HTMLDivElement;
  /** 触屏模式（提示文案不同） */
  touchMode = false;
  private centerMsg: HTMLDivElement;
  private flash: HTMLDivElement;
  private poisonVig: HTMLDivElement;
  private msgTimer = 0;
  /** 对局中随时重开的回调（由 Game 注入） */
  onRestart: (() => void) | null = null;

  constructor(map: GameMap) {
    this.root = document.querySelector('#hud') as HTMLDivElement;
    this.minimap = new Minimap(map);
    this.root.innerHTML = `
      <div class="hud-top-left">
        <div class="bar"><div class="fill hp-fill" style="width:100%"></div><div class="label"></div></div>
        <div class="bar armor-bar hidden"><div class="fill ap-fill"></div><div class="label"></div></div>
        <div class="bar energy-bar"><div class="fill en-fill" style="width:0%"></div><div class="label">能量</div></div>
      </div>
      <div class="zone-timer"></div>
      <div class="kills-top-right">
        <div>存活：<span class="alive">3</span></div>
        <div class="airdrop-timer"></div>
        <button class="hud-restart" title="重新开始">↻ 重开</button>
      </div>
      <div class="hud-bottom-right">
        <div class="weapon-name">拳头</div>
        <div class="ammo-count"></div>
        <div class="attach-line"></div>
        <div class="reload-hint"></div>
      </div>
      <div class="hud-bottom-left">
        <div class="inv-gear"></div>
        <div class="inv-items"></div>
        <div class="inv-ammo"></div>
        <div class="using-hint"></div>
      </div>
      <div class="hud-center"></div>
      <div class="damage-flash"></div>
      <div class="poison-vignette"></div>
    `;
    this.root.appendChild(this.minimap.canvas);
    this.hpFill = this.root.querySelector('.hp-fill')!;
    this.hpLabel = this.root.querySelector('.bar .label')!;
    this.armorBar = this.root.querySelector('.armor-bar')!;
    this.armorFill = this.root.querySelector('.ap-fill')!;
    this.armorLabel = this.root.querySelector('.armor-bar .label')!;
    this.energyFill = this.root.querySelector('.en-fill')!;
    this.energyLabel = this.root.querySelector('.energy-bar .label')!;
    this.weaponName = this.root.querySelector('.weapon-name')!;
    this.ammoCount = this.root.querySelector('.ammo-count')!;
    this.reloadHint = this.root.querySelector('.reload-hint')!;
    this.kills = this.root.querySelector('.alive')!;
    this.zoneText = this.root.querySelector('.zone-timer')!;
    this.attachText = this.root.querySelector('.attach-line')!;
    this.airdropText = this.root.querySelector('.airdrop-timer')!;
    this.invGear = this.root.querySelector('.inv-gear')!;
    this.invItems = this.root.querySelector('.inv-items')!;
    this.invAmmo = this.root.querySelector('.inv-ammo')!;
    this.usingHint = this.root.querySelector('.using-hint')!;
    this.centerMsg = this.root.querySelector('.hud-center')!;
    this.flash = this.root.querySelector('.damage-flash')!;
    this.poisonVig = this.root.querySelector('.poison-vignette')!;
    this.root.querySelector('.hud-restart')!.addEventListener('click', () => this.onRestart?.());
  }

  showMsg(text: string, ms = 2000): void {
    this.centerMsg.textContent = text;
    this.centerMsg.classList.add('show');
    this.msgTimer = ms;
  }

  damageFlash(): void {
    this.flash.classList.remove('show');
    // 触发重排以重启动画
    void this.flash.offsetWidth;
    this.flash.classList.add('show');
  }

  update(
    dt: number,
    player: Character,
    aliveCount: number,
    zone?: Zone,
    airdropCountdown?: number | null,
    characters: Character[] = [],
    pickups: Pickup[] = [],
  ): void {
    const dead = !player.alive;

    if (dead) {
      // 阵亡 / 观战
      this.hpFill.style.width = '0%';
      this.hpLabel.textContent = '💀 阵亡';
      this.weaponName.textContent = '👀 观战中';
      this.ammoCount.textContent = '';
      this.reloadHint.textContent = '';
      this.attachText.textContent = '';
      this.armorBar.classList.add('hidden');
      this.energyFill.style.width = '0%';
      this.energyLabel.textContent = '⚡ 0';
      this.invGear.textContent = '';
      this.invItems.textContent = '';
      this.usingHint.textContent = '';
      this.poisonVig.classList.remove('show');
    } else {
      // 血条
      const pct = Math.max(0, Math.round((player.hp / player.maxHp) * 100));
      this.hpFill.style.width = `${pct}%`;
      this.hpFill.style.background = pct > 50 ? 'linear-gradient(90deg,#4acf6a,#7ad86a)' : pct > 25 ? 'linear-gradient(90deg,#ffd23f,#ffb03f)' : 'linear-gradient(90deg,#ff5a5a,#ff8a5a)';
      this.hpLabel.textContent = `${player.name}  ${player.hp}/${player.maxHp}`;

      // 武器弹药（双武器显示 ①②）
      this.weaponName.textContent =
        player.weaponCount >= 2 ? `${player.activeWeaponIndex === 0 ? '①' : '②'} ${player.weapon.name}` : player.weapon.name;
      if (player.weapon.id === 'fists') {
        this.ammoCount.textContent = '';
      } else {
        this.ammoCount.textContent = `${player.mag} / ${player.ammoCount}`;
      }
      if (player.reloading) {
        this.reloadHint.textContent = '换弹中…';
      } else if (player.mag === 0 && player.ammoCount > 0) {
        this.reloadHint.textContent = '[R] 换弹';
      } else if (player.mag === 0 && player.ammoCount === 0 && player.weapon.id !== 'fists') {
        this.reloadHint.textContent = '弹药耗尽，去捡子弹！';
      } else if (player.weaponCount >= 2) {
        const other = player.weapons[1 - player.activeWeaponIndex];
        this.reloadHint.textContent = this.touchMode ? '⇄ 切换武器' : `[Q] 切换 ${other.name}`;
      } else {
        this.reloadHint.textContent = '';
      }

      // 配件
      const atts = Object.values(player.attachments).filter((a) => !!a);
      this.attachText.textContent = atts.length
        ? atts.map((a) => `${a.icon} ${a.name}`).join('  ')
        : player.weapon.id !== 'fists'
          ? '（暂无配件）'
          : '';

      // 护甲条
      if (player.armor) {
        this.armorBar.classList.remove('hidden');
        const apct = Math.max(0, Math.round((player.armor.durability / player.armor.maxDurability) * 100));
        this.armorFill.style.width = `${apct}%`;
        this.armorLabel.textContent = `🛡 ${player.armor.level}级防弹衣 ${apct}%`;
      } else {
        this.armorBar.classList.add('hidden');
      }

      // 能量条
      const en = Math.round(player.energy);
      this.energyFill.style.width = `${en}%`;
      this.energyLabel.textContent = `⚡ ${en}${player.energy > 60 ? ' · 回血中' : ''}`;
      this.energyFill.style.background =
        player.energy > 60 ? 'linear-gradient(90deg,#ffd23f,#7ad86a)' : 'linear-gradient(90deg,#ffd23f,#ffb03f)';

      // 装备栏
      const gear: string[] = [];
      if (player.armor) gear.push(`🛡 ${player.armor.level}级甲`);
      if (player.helmet) gear.push(`🪖 ${player.helmet.level}级盔`);
      gear.push(`🎒 ${player.carryWeight}/${player.capacity}`);
      this.invGear.textContent = gear.join('  ·  ');

      // 物品栏
      const itemLine = Object.keys(MEDS)
        .map((id) => `${MEDS[id].hotkey}:${MEDS[id].icon}×${player.meds[id] ?? 0}`)
        .join(' ');
      const boostLine = Object.keys(BOOSTS)
        .map((id) => `${BOOSTS[id].hotkey}:${BOOSTS[id].icon}×${player.boosts[id] ?? 0}`)
        .join(' ');
      this.invItems.textContent = `${itemLine}  |  ${boostLine}`;

      // 全部弹药储备（当前武器弹药高亮）
      const AMMO_TYPES = ['9mm', '5.56mm', '7.62mm', '12口径', '.45', '马格南'];
      const ammoLine = AMMO_TYPES.filter((t) => (player.reserve[t as keyof typeof player.reserve] ?? 0) > 0 || t === player.weapon.ammo)
        .map((t) => (t === player.weapon.ammo ? `<b>${t} ×${player.reserve[t as keyof typeof player.reserve] ?? 0}</b>` : `${t} ×${player.reserve[t as keyof typeof player.reserve] ?? 0}`))
        .join(' · ');
      this.invAmmo.innerHTML = ammoLine;

      // 使用中提示 / 低血量提醒
      if (player.using) {
        const def = player.using.kind === 'med' ? MEDS[player.using.itemId] : BOOSTS[player.using.itemId];
        this.usingHint.textContent = `⏳ 正在使用 ${def?.name ?? ''}…`;
      } else if (player.hp < 60) {
        const medId = ['medkit', 'firstaid', 'bandage'].find((id) => (player.meds[id] ?? 0) > 0);
        if (medId) {
          const m = MEDS[medId];
          this.usingHint.textContent = this.touchMode
            ? `💊 低血量！点下方 ${m.icon} 使用 ${m.name}`
            : `💊 低血量！按 ${m.hotkey} 使用 ${m.name}`;
        } else {
          this.usingHint.textContent = '';
        }
      } else {
        this.usingHint.textContent = '';
      }
    }

    // 存活数
    this.kills.textContent = String(aliveCount);

    // 空投倒计时
    this.airdropText.textContent = airdropCountdown != null ? `🚁 空投 ${Math.ceil(airdropCountdown)}s` : '';

    // 缩圈倒计时 + 毒圈红晕
    if (zone) {
      if (zone.isShrinking) {
        this.zoneText.textContent = '🔄 毒圈扩散中！';
      } else {
        const cd = zone.countdown;
        this.zoneText.textContent = cd == null ? '⚡ 决赛圈' : `⏱ 第 ${zone.phaseLabel}/5 圈 · 缩圈 ${Math.ceil(cd)}s`;
      }
      this.poisonVig.classList.toggle('show', !dead && zone.outside(player.x, player.y));
      // 小地图（阵亡观战时也更新）
      this.minimap.update(player, characters, zone, pickups);
    }

    // 居中提示自动消失
    if (this.msgTimer > 0) {
      this.msgTimer -= dt * 1000;
      if (this.msgTimer <= 0) {
        this.centerMsg.classList.remove('show');
      }
    }
  }
}
