// 网格 A* 寻路 — 给 AI 用，绕过建筑掩体
import type { GameMap } from './map';

interface Node {
  x: number;
  y: number;
  g: number;
  f: number;
  parent: Node | null;
}

const DIRS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

export class Pathfinder {
  readonly cell = 48;
  private cols: number;
  private rows: number;
  private blocked: Uint8Array;

  constructor(map: GameMap) {
    this.cols = Math.ceil(map.width / this.cell);
    this.rows = Math.ceil(map.height / this.cell);
    this.blocked = new Uint8Array(this.cols * this.rows);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const wx = c * this.cell + this.cell / 2;
        const wy = r * this.cell + this.cell / 2;
        if (map.isSolid(wx, wy)) this.blocked[r * this.cols + c] = 1;
      }
    }
  }

  private toCell(x: number, y: number): { x: number; y: number } {
    return {
      x: Math.max(0, Math.min(this.cols - 1, Math.floor(x / this.cell))),
      y: Math.max(0, Math.min(this.rows - 1, Math.floor(y / this.cell))),
    };
  }

  /** 返回世界坐标路径点（已做视线平滑），找不到路径返回 null */
  findPath(sx: number, sy: number, tx: number, ty: number, map: GameMap): { x: number; y: number }[] | null {
    const sc = this.toCell(sx, sy);
    const ec = this.toCell(tx, ty);
    if (this.blocked[sc.y * this.cols + sc.x] || this.blocked[ec.y * this.cols + ec.x]) return null;

    const h = (a: { x: number; y: number }): number => Math.abs(a.x - ec.x) + Math.abs(a.y - ec.y);

    const open: Node[] = [{ x: sc.x, y: sc.y, g: 0, f: h(sc), parent: null }];
    const visited = new Map<string, number>();
    visited.set(`${sc.x},${sc.y}`, 0);

    while (open.length > 0) {
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift()!;
      if (cur.x === ec.x && cur.y === ec.y) {
        const raw = this.reconstruct(cur);
        return this.smooth(raw, map);
      }
      for (const [dx, dy] of DIRS) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
        if (this.blocked[ny * this.cols + nx]) continue;
        const cost = dx !== 0 && dy !== 0 ? 1.41 : 1;
        const ng = cur.g + cost;
        const key = `${nx},${ny}`;
        if (ng < (visited.get(key) ?? Infinity)) {
          visited.set(key, ng);
          open.push({ x: nx, y: ny, g: ng, f: ng + h({ x: nx, y: ny }), parent: cur });
        }
      }
    }
    return null;
  }

  private reconstruct(end: Node): Node[] {
    const path: Node[] = [];
    let cur: Node | null = end;
    while (cur) {
      path.push(cur);
      cur = cur.parent;
    }
    path.reverse();
    return path;
  }

  /** 贪婪视线平滑：能直连的中间点直接跳过 */
  private smooth(path: Node[], map: GameMap): { x: number; y: number }[] {
    if (path.length <= 2) return path.map((n) => ({ x: n.x * this.cell + this.cell / 2, y: n.y * this.cell + this.cell / 2 }));
    const result: { x: number; y: number }[] = [];
    let i = 0;
    while (i < path.length - 1) {
      let j = path.length - 1;
      while (j > i + 1) {
        const a = { x: path[i].x * this.cell + this.cell / 2, y: path[i].y * this.cell + this.cell / 2 };
        const b = { x: path[j].x * this.cell + this.cell / 2, y: path[j].y * this.cell + this.cell / 2 };
        if (map.lineOfSight(a.x, a.y, b.x, b.y)) break;
        j--;
      }
      result.push({ x: path[i].x * this.cell + this.cell / 2, y: path[i].y * this.cell + this.cell / 2 });
      i = j;
    }
    const last = path[path.length - 1];
    result.push({ x: last.x * this.cell + this.cell / 2, y: last.y * this.cell + this.cell / 2 });
    return result;
  }
}
