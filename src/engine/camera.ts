// 摄像机 — 跟随目标，并限制在世界范围内

export class Camera {
  x = 0;
  y = 0;
  viewW: number;
  viewH: number;
  worldW: number;
  worldH: number;
  /** 渲染缩放（<1 = 视野拉远，小屏手机上看到更大范围） */
  scale = 1;

  constructor(viewW: number, viewH: number, worldW: number, worldH: number) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.worldW = worldW;
    this.worldH = worldH;
  }

  resize(viewW: number, viewH: number, scale = 1): void {
    this.viewW = viewW;
    this.viewH = viewH;
    this.scale = scale;
  }

  follow(tx: number, ty: number): void {
    // 视野尺寸 = 屏幕尺寸 / 缩放（缩小后能看到的世界更大）
    const halfW = this.viewW / 2 / this.scale;
    const halfH = this.viewH / 2 / this.scale;
    this.x = tx - halfW;
    this.y = ty - halfH;
    this.x = Math.max(0, Math.min(this.worldW - this.viewW / this.scale, this.x));
    this.y = Math.max(0, Math.min(this.worldH - this.viewH / this.scale, this.y));
  }

  /** 屏幕坐标 → 世界坐标（先除以缩放再平移） */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: sx / this.scale + this.x, y: sy / this.scale + this.y };
  }

  /** 应用世界变换：先缩放到屏幕，再平移跟随 */
  apply(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.x, -this.y);
  }

  restore(ctx: CanvasRenderingContext2D): void {
    ctx.restore();
  }
}
