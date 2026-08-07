// 触摸控制 — 双虚拟摇杆（左移动 / 右瞄准）+ 开火 / 开镜 / 药品按钮
// 使用原生 touch 事件（全设备兼容，iOS/安卓都稳定），仅触屏设备启用

export class TouchControls {
  active = false;

  /** 移动摇杆向量（-1~1，未触摸为 0） */
  moveX = 0;
  moveY = 0;
  /** 瞄准摇杆向量；aiming=true 表示手指正在拖动 */
  aimX = 0;
  aimY = 0;
  aiming = false;
  /** 开火按钮按住 */
  firing = false;
  /** 开镜切换 */
  ads = false;
  /** 蹲伏切换（点按切换，非按住） */
  crouch = false;

  private itemPressed: string | null = null;
  private switchPressed = false;
  private vehiclePressed = false;
  private root!: HTMLDivElement;
  private moveKnob!: HTMLDivElement;
  private aimKnob!: HTMLDivElement;
  private moveId = -1;
  private aimId = -1;
  private moveBaseX = 0;
  private moveBaseY = 0;
  private aimBaseX = 0;
  private aimBaseY = 0;
  private moveJoy!: HTMLElement;
  private aimJoy!: HTMLElement;
  private fireId = -1;
  private readonly radius = 52;

  constructor() {
    this.active = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    if (!this.active) return;
    document.body.classList.add('touch');
    this.root = document.createElement('div');
    this.root.id = 'touch-controls';
    this.root.innerHTML = `
      <div class="tz tz-move"></div>
      <div class="tz tz-aim"></div>
      <div class="joy joy-move"><div class="joy-knob"></div></div>
      <div class="joy joy-aim"><div class="joy-knob"></div></div>
      <div class="t-btn t-fire">🔥<span class="t-cap">开火</span></div>
      <div class="t-btn t-ads">🎯<span class="t-cap">开镜</span></div>
      <div class="t-btn t-crouch">🦵<span class="t-cap">蹲</span></div>
      <div class="t-btn t-switch">⇄<span class="t-cap">切枪</span></div>
      <div class="t-btn t-vehicle">🚗<span class="t-cap">上车</span></div>
      <div class="t-items">
        <button class="t-item" data-k="1">🩹</button>
        <button class="t-item" data-k="2">⛑</button>
        <button class="t-item" data-k="3">🧰</button>
        <button class="t-item" data-k="4">🥤</button>
        <button class="t-item" data-k="5">💊</button>
      </div>
    `;
    document.querySelector('#app')!.appendChild(this.root);
    this.moveKnob = this.root.querySelector('.joy-move .joy-knob') as HTMLDivElement;
    this.aimKnob = this.root.querySelector('.joy-aim .joy-knob') as HTMLDivElement;
    this.moveJoy = this.root.querySelector('.joy-move') as HTMLElement;
    this.aimJoy = this.root.querySelector('.joy-aim') as HTMLElement;
    this.bindZones();
    this.bindButtons();
    this.setVisible(false);
    // 页面失焦/切后台：重置触摸状态，避免指针卡死
    window.addEventListener('blur', () => this.resetAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.resetAll();
    });
    // 全局手指释放监听：手指在任意位置抬起/被取消都能正确松开摇杆
    // （比超时可靠——不会误判"按住摇杆不动"为卡死）
    const onPointerRelease = (e: PointerEvent): void => {
      this.releasePointer(e.pointerId);
    };
    document.addEventListener('pointerup', onPointerRelease);
    document.addEventListener('pointercancel', onPointerRelease);
    const onTouchRelease = (e: TouchEvent): void => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        this.releasePointer(e.changedTouches[i].identifier);
      }
    };
    document.addEventListener('touchend', onTouchRelease);
    document.addEventListener('touchcancel', onTouchRelease);
  }

  /** 按指针 id 释放对应的摇杆/开火状态（幂等，重复调用无副作用） */
  private releasePointer(id: number): void {
    if (id === this.moveId) {
      this.moveId = -1;
      this.moveX = 0;
      this.moveY = 0;
      this.hideJoy(this.moveKnob, this.moveJoy);
    }
    if (id === this.aimId) {
      this.aimId = -1;
      this.aiming = false;
      this.hideJoy(this.aimKnob, this.aimJoy);
    }
    if (id === this.fireId) {
      this.fireId = -1;
      this.firing = false;
    }
  }

  private resetAll(): void {
    this.moveId = -1;
    this.aimId = -1;
    this.moveX = 0;
    this.moveY = 0;
    this.aiming = false;
    this.firing = false;
    // 页面失焦/切后台：解除蹲伏，避免回来时还蹲着
    this.crouch = false;
    if (this.root) {
      this.hideJoy(this.moveKnob, this.moveJoy);
      this.hideJoy(this.aimKnob, this.aimJoy);
      this.root.querySelector('.t-crouch')?.classList.remove('on');
    }
  }

  setVisible(v: boolean): void {
    if (this.root) this.root.style.display = v ? 'block' : 'none';
  }

  /** 消费一次物品按键（玩家每帧读取后清空） */
  consumeItem(): string | null {
    const k = this.itemPressed;
    this.itemPressed = null;
    return k;
  }

  /** 消费一次切枪请求 */
  consumeSwitch(): boolean {
    const s = this.switchPressed;
    this.switchPressed = false;
    return s;
  }

  /** 消费一次上车/下车请求 */
  consumeVehicle(): boolean {
    const v = this.vehiclePressed;
    this.vehiclePressed = false;
    return v;
  }

  // ---------- 摇杆视觉 ----------
  private showJoy(knob: HTMLDivElement, joy: HTMLElement, x: number, y: number): void {
    joy.style.left = `${x}px`;
    joy.style.top = `${y}px`;
    joy.style.display = 'block';
    knob.style.transform = 'translate(-50%, -50%)';
  }

  private updateJoy(knob: HTMLDivElement, dx: number, dy: number): void {
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  private hideJoy(knob: HTMLDivElement, joy: HTMLElement): void {
    joy.style.display = 'none';
    knob.style.transform = 'translate(-50%, -50%)';
  }

  private touch(id: number, e: TouchEvent): Touch | null {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === id) return e.changedTouches[i];
    }
    return null;
  }

  // ---------- 摇杆 ----------
  private bindZones(): void {
    const moveZone = this.root.querySelector('.tz-move') as HTMLElement;
    const aimZone = this.root.querySelector('.tz-aim') as HTMLElement;

    const onMoveStart = (e: TouchEvent): void => {
      e.preventDefault();
      if (this.moveId !== -1) return;
      const t = e.changedTouches[0];
      this.moveId = t.identifier;
      this.moveBaseX = t.clientX;
      this.moveBaseY = t.clientY;
      this.showJoy(this.moveKnob, this.moveJoy, t.clientX, t.clientY);
      this.setMove(t.clientX, t.clientY);
    };
    const onMove = (e: TouchEvent): void => {
      e.preventDefault();
      const t = this.touch(this.moveId, e);
      if (t) this.setMove(t.clientX, t.clientY);
    };
    const onMoveEnd = (e: TouchEvent): void => {
      e.preventDefault();
      const t = this.touch(this.moveId, e);
      if (t) {
        this.moveId = -1;
        this.moveX = 0;
        this.moveY = 0;
        this.hideJoy(this.moveKnob, this.moveJoy);
      }
    };
    moveZone.addEventListener('touchstart', onMoveStart, { passive: false });
    moveZone.addEventListener('touchmove', onMove, { passive: false });
    moveZone.addEventListener('touchend', onMoveEnd, { passive: false });
    moveZone.addEventListener('touchcancel', onMoveEnd, { passive: false });

    const onAimStart = (e: TouchEvent): void => {
      e.preventDefault();
      if (this.aimId !== -1) return;
      const t = e.changedTouches[0];
      this.aimId = t.identifier;
      this.aimBaseX = t.clientX;
      this.aimBaseY = t.clientY;
      this.showJoy(this.aimKnob, this.aimJoy, t.clientX, t.clientY);
      this.setAim(t.clientX, t.clientY);
    };
    const onAim = (e: TouchEvent): void => {
      e.preventDefault();
      const t = this.touch(this.aimId, e);
      if (t) this.setAim(t.clientX, t.clientY);
    };
    const onAimEnd = (e: TouchEvent): void => {
      e.preventDefault();
      const t = this.touch(this.aimId, e);
      if (t) {
        this.aimId = -1;
        this.aiming = false;
        // 松手后保持最后瞄准方向（双摇杆标准手感）
        this.hideJoy(this.aimKnob, this.aimJoy);
      }
    };
    aimZone.addEventListener('touchstart', onAimStart, { passive: false });
    aimZone.addEventListener('touchmove', onAim, { passive: false });
    aimZone.addEventListener('touchend', onAimEnd, { passive: false });
    aimZone.addEventListener('touchcancel', onAimEnd, { passive: false });
  }

  private setMove(x: number, y: number): void {
    const dx = x - this.moveBaseX;
    const dy = y - this.moveBaseY;
    const d = Math.hypot(dx, dy);
    const clamp = Math.min(1, d / this.radius);
    const nx = d > 0 ? (dx / d) * clamp : 0;
    const ny = d > 0 ? (dy / d) * clamp : 0;
    this.moveX = nx;
    this.moveY = ny;
    this.updateJoy(this.moveKnob, nx * this.radius, ny * this.radius);
  }

  private setAim(x: number, y: number): void {
    const dx = x - this.aimBaseX;
    const dy = y - this.aimBaseY;
    const d = Math.hypot(dx, dy);
    const clamp = Math.min(1, d / this.radius);
    const nx = d > 0 ? (dx / d) * clamp : 0;
    const ny = d > 0 ? (dy / d) * clamp : 0;
    this.aimX = nx;
    this.aimY = ny;
    this.aiming = d > 5;
    this.updateJoy(this.aimKnob, nx * this.radius, ny * this.radius);
  }

  // ---------- 按钮 ----------
  private bindButtons(): void {
    const fire = this.root.querySelector('.t-fire') as HTMLElement;
    const ads = this.root.querySelector('.t-ads') as HTMLElement;
    const crouch = this.root.querySelector('.t-crouch') as HTMLElement;
    const sw = this.root.querySelector('.t-switch') as HTMLElement;
    const vh = this.root.querySelector('.t-vehicle') as HTMLElement;
    const items = this.root.querySelectorAll<HTMLElement>('.t-item');

    fire.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.fireId = e.changedTouches[0].identifier;
      this.firing = true;
    }, { passive: false });
    const fireOff = (e: TouchEvent): void => {
      e.preventDefault();
      this.fireId = -1;
      this.firing = false;
    };
    fire.addEventListener('touchend', fireOff, { passive: false });
    fire.addEventListener('touchcancel', fireOff, { passive: false });

    ads.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.ads = !this.ads;
      ads.classList.toggle('on', this.ads);
    }, { passive: false });

    crouch.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.crouch = !this.crouch;
      crouch.classList.toggle('on', this.crouch);
    }, { passive: false });

    sw.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.switchPressed = true;
    }, { passive: false });

    vh.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.vehiclePressed = true;
    }, { passive: false });

    for (const b of items) {
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        this.itemPressed = b.dataset.k ?? null;
      }, { passive: false });
    }
  }
}
