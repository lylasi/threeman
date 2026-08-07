// 联机服务器 — 三个小孩的战斗
// 房间码制：主机建房拿 4 位码，其他玩家输码加入，3 人齐开赛
// 运行：node server/index.js
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';

const PORT = process.env.PORT || 3001;
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 6;

const server = createServer();
const wss = new WebSocketServer({ server });

/** 房间：code -> { players: Map<slot, {ws,name,kidId}>, host: 房主槽位 } */
const rooms = new Map();
let codeCounter = 1000;

function makeCode() {
  const n = codeCounter++;
  return String(n).padStart(4, '0').slice(-4);
}

function broadcast(room, obj, except = null) {
  const msg = JSON.stringify(obj);
  for (const p of room.players.values()) {
    if (p.ws !== except && p.ws.readyState === 1) p.ws.send(msg);
  }
}

function tryStart(room) {
  // 至少 3 人才可开，满了自动开
  if (room.started || room.players.size < MIN_PLAYERS) return;
  room.started = true;
  const seed = Math.floor(Math.random() * 0xffffffff);
  // ts：服务器开赛时刻，客户端用它对齐统一时钟（消除各端帧率导致的缩圈/空投漂移）
  broadcast(room, { type: 'start', seed, ts: Date.now() });
  console.log(`房间 ${room.code} 开局（${room.players.size} 人），seed=${seed}`);
}

function addPlayer(room, slot, ws, name, kidId) {
  room.players.set(slot, { ws, name, kidId });
  ws.room = room;
  ws.slot = slot;
  const roster = [...room.players.entries()].map(([s, p]) => ({ slot: s, name: p.name, kidId: p.kidId }));
  ws.send(JSON.stringify({ type: 'joined', code: room.code, slot, roster, host: room.host }));
  broadcast(room, { type: 'playerJoin', slot, name, roster, host: room.host });
  if (room.players.size === MAX_PLAYERS) tryStart(room);
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'create') {
      // 主机建房
      let code = makeCode();
      while (rooms.has(code)) code = makeCode();
      const room = { code, players: new Map(), host: 0 };
      rooms.set(code, room);
      addPlayer(room, 0, ws, msg.name || '房主', msg.kidId);
      ws.send(JSON.stringify({ type: 'created', code }));
      console.log(`房间 ${code} 创建，房主 ${msg.name}（1/3）`);
      return;
    }

    if (msg.type === 'join') {
      const room = rooms.get(String(msg.code));
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', message: '房间不存在' }));
        return;
      }
      let slot = -1;
      for (let i = 0; i < MAX_PLAYERS; i++) {
        if (!room.players.has(i)) {
          slot = i;
          break;
        }
      }
      if (slot === -1) {
        ws.send(JSON.stringify({ type: 'error', message: '房间已满' }));
        return;
      }
      addPlayer(room, slot, ws, msg.name || `玩家${slot + 1}`, msg.kidId);
      console.log(`房间 ${room.code}：${msg.name} 加入槽位 ${slot}（${room.players.size}/3）`);
      return;
    }

    // 房主手动开局（≥3 人；房主槽位可能因原房主离开而重选）
    if (msg.type === 'start' && ws.room && ws.slot === ws.room.host) {
      tryStart(ws.room);
      return;
    }

    // 房间内中继
    const room = ws.room;
    const slot = ws.slot;
    if (!room || slot === undefined) return;
    if (msg.type === 'input' || msg.type === 'shoot' || msg.type === 'event') {
      broadcast(room, { ...msg, slot }, ws);
    }
  });

  ws.on('close', () => {
    const room = ws.room;
    if (room && ws.slot !== undefined) {
      room.players.delete(ws.slot);
      broadcast(room, { type: 'playerLeave', slot: ws.slot });
      console.log(`房间 ${room.code}：槽位 ${ws.slot} 离开（${room.players.size}/3）`);
      if (room.players.size === 0) {
        rooms.delete(room.code);
        console.log(`房间 ${room.code} 已销毁`);
      } else if (ws.slot === room.host) {
        // 房主离开：重新选举最小槽位为新房主，让剩余玩家仍能开局/重开
        room.host = Math.min(...room.players.keys());
        broadcast(room, { type: 'newHost', host: room.host });
        console.log(`房间 ${room.code}：新房主 = 槽位 ${room.host}`);
      }
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`联机服务器已启动 ws://0.0.0.0:${PORT}`);
});
