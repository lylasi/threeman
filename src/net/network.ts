// 客户端网络模块 — 连接联机服务器，收发输入/子弹/事件

export interface RosterEntry {
  slot: number;
  name: string;
  kidId: string;
}

export interface RemoteInput {
  slot: number;
  mx: number;
  my: number;
  aim: number;
  fire: boolean;
  ads: boolean;
  crouch: boolean;
}

export interface ShootData {
  angle: number;
  weaponId: string;
  damage: number;
  bulletSpeed: number;
  range: number;
  pellets: number;
}

export class Network {
  ws: WebSocket | null = null;
  slot = -1;
  connected = false;
  started = false;
  seed = 0;
  roster: RosterEntry[] = [];
  code: string | null = null;
  error: string | null = null;

  onJoined: ((slot: number, roster: RosterEntry[]) => void) | null = null;
  onCreated: ((code: string) => void) | null = null;
  /** 开赛：seed=随机种子，ts=服务器开赛时刻（用于客户端对齐统一时钟） */
  onStart: ((seed: number, ts?: number) => void) | null = null;
  /** 房主变更（含自己成为新房主） */
  onHostChange: ((hostSlot: number) => void) | null = null;
  onInput: ((input: RemoteInput) => void) | null = null;
  onShoot: ((slot: number, data: ShootData) => void) | null = null;
  onEvent: ((slot: number, type: string, data: unknown) => void) | null = null;
  onLeave: ((slot: number) => void) | null = null;
  onError: ((message: string) => void) | null = null;
  /** 当前房主槽位（默认 0，房主离开后由服务器重选） */
  hostSlot = 0;
  /** 调试：收到的原始消息 */
  msgs: unknown[] = [];

  private lastInputSend = 0;

  /** 建立到服务器的连接（建房/加房前先 connect） */
  connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        reject(new Error('无法连接服务器'));
        return;
      }
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        resolve();
      };
      ws.onerror = () => {
        this.error = '连接失败，检查服务器地址';
        reject(new Error(this.error));
      };
      ws.onclose = () => {
        this.connected = false;
      };
      ws.onmessage = (ev) => {
        const raw = String(ev.data);
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw);
        } catch {
          console.warn('[net] 解析失败:', raw.slice(0, 100));
          return;
        }
        this.msgs.push(msg);
        if (this.msgs.length > 200) this.msgs.shift();
        this.handle(msg);
      };
    });
  }

  /** 主机建房 */
  createRoom(name: string, kidId: string): void {
    this.ws?.send(JSON.stringify({ type: 'create', name, kidId }));
  }

  /** 输入房间码加入 */
  joinRoom(code: string, name: string, kidId: string): void {
    this.ws?.send(JSON.stringify({ type: 'join', code, name, kidId }));
  }

  /** 房主请求开局（≥3 人） */
  requestStart(): void {
    this.ws?.send(JSON.stringify({ type: 'start' }));
  }

  private handle(msg: Record<string, unknown>): void {
    switch (msg.type) {
      case 'created': {
        this.code = msg.code as string;
        this.onCreated?.(this.code);
        break;
      }
      case 'joined': {
        this.slot = msg.slot as number;
        this.code = (msg.code as string) ?? this.code;
        this.roster = (msg.roster as RosterEntry[]) ?? [];
        this.hostSlot = (msg.host as number) ?? 0;
        this.onJoined?.(this.slot, this.roster);
        break;
      }
      case 'playerJoin': {
        if (Array.isArray(msg.roster)) this.roster = msg.roster as RosterEntry[];
        if (typeof msg.host === 'number') this.hostSlot = msg.host;
        this.onEvent?.(-1, 'playerJoin', msg);
        break;
      }
      case 'error': {
        this.error = msg.message as string;
        this.onError?.(this.error);
        break;
      }
      case 'start': {
        this.started = true;
        this.seed = msg.seed as number;
        this.onStart?.(this.seed, msg.ts as number | undefined);
        break;
      }
      case 'newHost': {
        this.hostSlot = msg.host as number;
        this.onHostChange?.(this.hostSlot);
        break;
      }
      case 'playerLeave': {
        this.onLeave?.(msg.slot as number);
        break;
      }
      case 'input': {
        this.onInput?.({
          slot: msg.slot as number,
          mx: msg.mx as number,
          my: msg.my as number,
          aim: msg.aim as number,
          fire: msg.fire as boolean,
          ads: msg.ads as boolean,
          crouch: msg.crouch === true,
        });
        break;
      }
      case 'shoot': {
        this.onShoot?.(msg.slot as number, msg.data as ShootData);
        break;
      }
      case 'event': {
        this.onEvent?.(msg.slot as number, msg.eventType as string, msg.data);
        break;
      }
      case 'roomFull': {
        this.error = '房间已满（3/3）';
        break;
      }
    }
  }

  /** 发送本机输入（限频 ~30Hz） */
  sendInput(mx: number, my: number, aim: number, fire: boolean, ads: boolean, crouch: boolean): void {
    const now = performance.now();
    if (now - this.lastInputSend < 33) return;
    this.lastInputSend = now;
    this.ws?.send(JSON.stringify({ type: 'input', mx, my, aim, fire, ads, crouch }));
  }

  sendShoot(data: ShootData): void {
    this.ws?.send(JSON.stringify({ type: 'shoot', data }));
  }

  sendEvent(eventType: string, data: unknown): void {
    this.ws?.send(JSON.stringify({ type: 'event', eventType, data }));
  }

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
    this.connected = false;
    this.started = false;
  }
}
