/**
 * pf.ts —— Phaser-on-Cocos 兼容层(Cocos Creator 2.4 版)
 *
 * 把源 Phaser 项目常用的 `add.* / tweens / time` 与 GameObject API 桥接到 Cocos 2.4:
 * - 2.4 的 cc.Node 自带 anchorX/anchorY、width/height、opacity、color、angle、zIndex,
 *   无需 3.x 的 UITransform / UIOpacity,兼容层更简洁。
 * - 矩形/圆/圆环/线条用 cc.Graphics 绘制并做 Y 翻转;文本用 cc.Label(+cc.LabelOutline)。
 * - 自实现补间与定时器,由 PfScene.update(dtMs) 逐帧驱动,便于重试时统一清理。
 *
 * 坐标约定:沿用 Phaser 设计坐标(原点左上、Y 向下、720×1280),
 * 通过「相对父节点的局部坐标 (x, -y)」转换到 Cocos(Y 向上)。
 */

export const DESIGN_W = 720
export const DESIGN_H = 1280

/** 常用数学工具,替代 Phaser.Math */
export const Mathx = {
  Clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v
  },
  Linear(a: number, b: number, t: number): number {
    return a + (b - a) * t
  },
}

function hexToColor(hex: number, alpha = 1): cc.Color {
  const r = (hex >> 16) & 0xff
  const g = (hex >> 8) & 0xff
  const b = hex & 0xff
  return new cc.Color(r, g, b, Math.round(Mathx.Clamp(alpha, 0, 1) * 255))
}

function hexStrToColor(s: string): cc.Color {
  const h = s.replace('#', '')
  const r = parseInt(h.substring(0, 2), 16)
  const g = parseInt(h.substring(2, 4), 16)
  const b = parseInt(h.substring(4, 6), 16)
  return new cc.Color(r, g, b, 255)
}

/** SpriteFrame 解析器:根据 manifest key 返回已预加载的 SpriteFrame */
export type FrameResolver = (key: string) => cc.SpriteFrame | null

// ────────────────────────────── 基础包装对象 ──────────────────────────────

export class PfObj {
  readonly node: cc.Node
  protected _scene: PfScene
  protected _x = 0
  protected _y = 0
  protected _scaleX = 1
  protected _scaleY = 1
  protected _flipX = false
  protected _angle = 0
  protected _originX = 0.5
  protected _originY = 0.5

  constructor(scene: PfScene, node: cc.Node) {
    this._scene = scene
    this.node = node
    scene.root.addChild(node)
  }

  get scene(): PfScene | null { return this.node && this.node.isValid ? this._scene : null }
  get active(): boolean { return !!this.node && this.node.isValid }

  protected syncTransform(): void {
    // 设计坐标(左上原点、Y 向下)→ 相对父节点的局部坐标(Y 向上翻转)
    this.node.setPosition(this._x, -this._y)
    this.node.scaleX = this._scaleX * (this._flipX ? -1 : 1)
    this.node.scaleY = this._scaleY
    this.node.angle = -this._angle
  }

  protected applyAnchor(): void {
    this.node.anchorX = this._originX
    this.node.anchorY = 1 - this._originY
  }

  get x(): number { return this._x }
  set x(v: number) { this._x = v; this.syncTransform() }
  get y(): number { return this._y }
  set y(v: number) { this._y = v; this.syncTransform() }
  get scaleX(): number { return this._scaleX }
  set scaleX(v: number) { this._scaleX = v; this.syncTransform() }
  get scaleY(): number { return this._scaleY }
  set scaleY(v: number) { this._scaleY = v; this.syncTransform() }
  get flipX(): boolean { return this._flipX }
  set flipX(v: boolean) { this._flipX = v; this.syncTransform() }
  get angle(): number { return this._angle }
  set angle(v: number) { this._angle = v; this.syncTransform() }
  get alpha(): number { return this.node.opacity / 255 }
  set alpha(v: number) { this.node.opacity = Math.round(Mathx.Clamp(v, 0, 1) * 255) }

  setPosition(x: number, y: number): this { this._x = x; this._y = y; this.syncTransform(); return this }
  setScale(s: number, sy?: number): this { this._scaleX = s; this._scaleY = sy ?? s; this.syncTransform(); return this }
  setAlpha(a: number): this { this.alpha = a; return this }
  setFlipX(b: boolean): this { this.flipX = b; return this }
  setVisible(b: boolean): this { this.node.active = b; return this }
  get visible(): boolean { return this.node.isValid && this.node.active }
  setOrigin(ox: number, oy?: number): this { this._originX = ox; this._originY = oy ?? ox; this.applyAnchor(); return this }
  get displayWidth(): number { return this.node.width * Math.abs(this._scaleX) }
  get displayHeight(): number { return this.node.height * Math.abs(this._scaleY) }

  // 交互(Phaser setInteractive/on('pointerdown'))
  private _pointerDown?: () => void
  private _bound = false
  setInteractive(_opt?: unknown): this {
    if (!this._bound) {
      this.node.on(cc.Node.EventType.TOUCH_END, () => this._pointerDown?.(), this)
      this._bound = true
    }
    return this
  }
  disableInteractive(): this {
    this.node.off(cc.Node.EventType.TOUCH_END)
    this._bound = false
    return this
  }
  on(evt: string, cb: () => void): this {
    if (evt === 'pointerdown') this._pointerDown = cb
    return this
  }

  destroy(_recursive?: boolean): void {
    this._scene.tweens.killTweensOf(this)
    if (this.node && this.node.isValid) this.node.destroy()
  }
}

// ────────────────────────────── 容器 ──────────────────────────────

export class PfContainer extends PfObj {
  add(child: PfObj | PfObj[]): this {
    const list = Array.isArray(child) ? child : [child]
    // 2.4 的 addChild 要求子节点无父节点,否则断言报错;用 parent setter 安全重挂
    for (const c of list) c.node.parent = this.node
    return this
  }
  setDepth(d: number): this { this.node.zIndex = d; return this }
}

// ────────────────────────────── 图片 ──────────────────────────────

export class PfImage extends PfObj {
  private sprite: cc.Sprite
  private resolver: FrameResolver

  constructor(scene: PfScene, key: string, resolver: FrameResolver) {
    super(scene, new cc.Node('PfImage'))
    this.sprite = this.node.addComponent(cc.Sprite)
    this.sprite.sizeMode = cc.Sprite.SizeMode.CUSTOM
    this.sprite.trim = false
    this.resolver = resolver
    this.setTexture(key)
    this.applyAnchor()
  }

  setTexture(key: string): this {
    const sf = this.resolver(key)
    this.sprite.spriteFrame = sf
    if (sf) {
      const os = sf.getOriginalSize()
      this.node.setContentSize(os.width, os.height)
    }
    this.applyAnchor()
    return this
  }
  get texture(): cc.SpriteFrame | null { return this.sprite.spriteFrame }

  setTint(hex: number): this { this.node.color = hexToColor(hex, 1); return this }
  clearTint(): this { this.node.color = new cc.Color(255, 255, 255, 255); return this }
  /** 源项目装饰面板裁剪;此处按整图渲染(装饰性近似),保留接口 */
  setCrop(_x?: number, _y?: number, _w?: number, _h?: number): this { return this }
  get width(): number { return this.node.width }
  get height(): number { return this.node.height }
}

// ────────────────────────────── 矩形 ──────────────────────────────

export class PfRect extends PfObj {
  private g: cc.Graphics
  private _w: number
  private _h: number
  private _fill: number
  private _fillAlpha: number
  private _hasStroke = false
  private _strokeW = 1
  private _strokeColor = 0xffffff
  private _strokeAlpha = 1

  constructor(scene: PfScene, w: number, h: number, fill: number, fillAlpha = 1) {
    super(scene, new cc.Node('PfRect'))
    this.g = this.node.addComponent(cc.Graphics)
    this._w = w; this._h = h; this._fill = fill; this._fillAlpha = fillAlpha
    this.redraw()
  }

  private redraw(): void {
    const ax = this._originX
    const ay = 1 - this._originY
    // 同步节点尺寸,使触摸命中区域与绘制矩形一致(按钮点击依赖此)
    this.node.setContentSize(this._w, this._h)
    this.node.anchorX = this._originX
    this.node.anchorY = ay
    const g = this.g
    g.clear()
    g.rect(-ax * this._w, -ay * this._h, this._w, this._h)
    g.fillColor = hexToColor(this._fill, this._fillAlpha)
    g.fill()
    if (this._hasStroke) {
      g.lineWidth = this._strokeW
      g.strokeColor = hexToColor(this._strokeColor, this._strokeAlpha)
      g.rect(-ax * this._w, -ay * this._h, this._w, this._h)
      g.stroke()
    }
  }

  get width(): number { return this._w }
  set width(v: number) { this._w = v; this.redraw() }
  setFillStyle(color: number, alpha = 1): this { this._fill = color; this._fillAlpha = alpha; this.redraw(); return this }
  setStrokeStyle(w: number, color: number, alpha = 1): this {
    this._hasStroke = true; this._strokeW = w; this._strokeColor = color; this._strokeAlpha = alpha; this.redraw(); return this
  }
  setOrigin(ox: number, oy?: number): this { this._originX = ox; this._originY = oy ?? ox; this.redraw(); return this }
}

// ────────────────────────────── 圆 / 圆环 ──────────────────────────────

export class PfCircle extends PfObj {
  protected g: cc.Graphics
  protected _r: number
  protected _fill: number
  protected _fillAlpha: number
  protected _hasStroke = false
  protected _strokeW = 1
  protected _strokeColor = 0xffffff
  protected _strokeAlpha = 1

  constructor(scene: PfScene, radius: number, fill: number, fillAlpha = 1) {
    super(scene, new cc.Node('PfCircle'))
    this.g = this.node.addComponent(cc.Graphics)
    this._r = radius; this._fill = fill; this._fillAlpha = fillAlpha
    this.redraw()
  }
  protected redraw(): void {
    const g = this.g
    g.clear()
    g.circle(0, 0, this._r)
    g.fillColor = hexToColor(this._fill, this._fillAlpha)
    g.fill()
    if (this._hasStroke) {
      g.lineWidth = this._strokeW
      g.strokeColor = hexToColor(this._strokeColor, this._strokeAlpha)
      g.circle(0, 0, this._r)
      g.stroke()
    }
  }
  setStrokeStyle(w: number, color: number, alpha = 1): this {
    this._hasStroke = true; this._strokeW = w; this._strokeColor = color; this._strokeAlpha = alpha; this.redraw(); return this
  }
  setFillStyle(color: number, alpha = 1): this { this._fill = color; this._fillAlpha = alpha; this.redraw(); return this }
}

/** Phaser add.arc(...,0,360,...) 仅用作整圆环,等价于带描边的圆 */
export class PfArc extends PfCircle {}

// ────────────────────────────── 通用 Graphics ──────────────────────────────

export class PfGraphics extends PfObj {
  private g: cc.Graphics
  constructor(scene: PfScene) {
    super(scene, new cc.Node('PfGraphics'))
    this.g = this.node.addComponent(cc.Graphics)
  }
  clear(): this { this.g.clear(); return this }
  lineStyle(w: number, color: number, alpha = 1): this { this.g.lineWidth = w; this.g.strokeColor = hexToColor(color, alpha); return this }
  fillStyle(color: number, alpha = 1): this { this.g.fillColor = hexToColor(color, alpha); return this }
  /** cc.Graphics 无原生渐变,取首色近似 */
  fillGradientStyle(c1: number, _c2: number, _c3: number, _c4: number, alpha = 1): this { this.g.fillColor = hexToColor(c1, alpha); return this }
  fillCircle(x: number, y: number, r: number): this { this.g.circle(x, -y, r); this.g.fill(); return this }
  fillRect(x: number, y: number, w: number, h: number): this { this.g.rect(x, -(y + h), w, h); this.g.fill(); return this }
  beginPath(): this { return this }
  moveTo(x: number, y: number): this { this.g.moveTo(x, -y); return this }
  lineTo(x: number, y: number): this { this.g.lineTo(x, -y); return this }
  strokePath(): this { this.g.stroke(); return this }
  lineBetween(x1: number, y1: number, x2: number, y2: number): this {
    this.g.moveTo(x1, -y1); this.g.lineTo(x2, -y2); this.g.stroke(); return this
  }
}

// ────────────────────────────── 文本 ──────────────────────────────

export interface TextStyle {
  fontSize?: string
  color?: string
  fontFamily?: string
  fontStyle?: string
  stroke?: string
  strokeThickness?: number
}

export class PfText extends PfObj {
  private label: cc.Label
  constructor(scene: PfScene, str: string, style: TextStyle) {
    super(scene, new cc.Node('PfText'))
    this.label = this.node.addComponent(cc.Label)
    this.label.string = str
    this.label.fontSize = style.fontSize ? parseInt(style.fontSize, 10) : 18
    this.label.lineHeight = this.label.fontSize + 2
    this.label.enableBold = style.fontStyle === 'bold'
    this.label.overflow = cc.Label.Overflow.NONE
    // 2.4 中 Label 文本颜色取自节点 color
    if (style.color) this.node.color = hexStrToColor(style.color)
    if (style.strokeThickness && style.stroke) {
      const outline = this.node.addComponent(cc.LabelOutline)
      outline.color = hexStrToColor(style.stroke)
      outline.width = style.strokeThickness
    }
    this.setOrigin(0.5, 0.5)
  }
  setText(str: string): this { this.label.string = str; return this }
  setColor(hex: string): this { this.node.color = hexStrToColor(hex); return this }
}

// ────────────────────────────── 补间引擎 ──────────────────────────────

type Easing = (t: number) => number
const EASINGS: Record<string, Easing> = {
  'Linear': t => t,
  'Sine.easeIn': t => 1 - Math.cos((t * Math.PI) / 2),
  'Sine.easeOut': t => Math.sin((t * Math.PI) / 2),
  'Sine.easeInOut': t => -(Math.cos(Math.PI * t) - 1) / 2,
  'Back.easeOut': t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2) },
}

const TWEEN_RESERVED = new Set(['targets', 'duration', 'ease', 'yoyo', 'repeat', 'delay', 'repeatDelay', 'onUpdate', 'onComplete', 'onStart'])

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tweenable = any
export interface TweenConfig {
  targets: Tweenable | Tweenable[]
  duration: number
  ease?: string
  yoyo?: boolean
  repeat?: number
  delay?: number
  onUpdate?: () => void
  onComplete?: () => void
  onStart?: () => void
  [prop: string]: unknown
}

class TweenInstance {
  targets: Tweenable[]
  props: string[]
  toValues: Record<string, number>
  fromValues: Map<Tweenable, Record<string, number>> = new Map()
  duration: number
  ease: Easing
  yoyo: boolean
  repeat: number
  delayRemain: number
  onUpdate?: () => void
  onComplete?: () => void
  onStart?: () => void
  elapsed = 0
  started = false
  reversed = false
  repeatsDone = 0
  dead = false

  constructor(cfg: TweenConfig) {
    this.targets = Array.isArray(cfg.targets) ? cfg.targets : [cfg.targets]
    this.props = Object.keys(cfg).filter(k => !TWEEN_RESERVED.has(k))
    this.toValues = {}
    for (const p of this.props) this.toValues[p] = cfg[p] as number
    this.duration = cfg.duration
    this.ease = EASINGS[cfg.ease ?? 'Linear'] ?? EASINGS.Linear
    this.yoyo = !!cfg.yoyo
    this.repeat = cfg.repeat ?? 0
    this.delayRemain = cfg.delay ?? 0
    this.onUpdate = cfg.onUpdate
    this.onComplete = cfg.onComplete
    this.onStart = cfg.onStart
  }

  private capture(): void {
    for (const t of this.targets) {
      const rec: Record<string, number> = {}
      for (const p of this.props) rec[p] = (t[p] as number) ?? 0
      this.fromValues.set(t, rec)
    }
  }

  hasTarget(t: Tweenable): boolean { return this.targets.indexOf(t) !== -1 }

  step(dtMs: number): void {
    if (this.dead) return
    if (this.delayRemain > 0) {
      this.delayRemain -= dtMs
      if (this.delayRemain > 0) return
    }
    if (!this.started) { this.started = true; this.capture(); this.onStart?.() }

    this.elapsed += dtMs
    const raw = this.duration > 0 ? Mathx.Clamp(this.elapsed / this.duration, 0, 1) : 1
    const dir = this.reversed ? 1 - raw : raw
    const e = this.ease(dir)
    for (const t of this.targets) {
      if (t && t.node && t.node.isValid === false) continue
      const from = this.fromValues.get(t)!
      for (const p of this.props) {
        try { t[p] = Mathx.Linear(from[p], this.toValues[p], e) } catch { /* 忽略异常目标 */ }
      }
    }
    this.onUpdate?.()

    if (raw >= 1) {
      if (this.yoyo && !this.reversed) { this.reversed = true; this.elapsed = 0; return }
      if (this.repeat === -1 || this.repeatsDone < this.repeat) {
        this.repeatsDone++; this.elapsed = 0; this.reversed = false; return
      }
      this.dead = true
      this.onComplete?.()
    }
  }

  stop(): void { this.dead = true }
}

export class PfTweens {
  private list: TweenInstance[] = []
  add(cfg: TweenConfig): TweenInstance {
    const t = new TweenInstance(cfg)
    this.list.push(t)
    return t
  }
  killTweensOf(target: Tweenable): void {
    for (const t of this.list) if (t.hasTarget(target)) t.dead = true
    this.list = this.list.filter(t => !t.dead)
  }
  update(dtMs: number): void {
    for (const t of this.list) t.step(dtMs)
    if (this.list.some(t => t.dead)) this.list = this.list.filter(t => !t.dead)
  }
  clear(): void { this.list = [] }
}

// ────────────────────────────── 定时器 ──────────────────────────────

export class PfTimerEvent {
  remaining: number
  readonly delay: number
  readonly loop: boolean
  readonly cb: () => void
  removed = false
  constructor(delay: number, loop: boolean, cb: () => void) {
    this.remaining = delay; this.delay = delay; this.loop = loop; this.cb = cb
  }
}

export class PfTime {
  private timers: PfTimerEvent[] = []
  delayedCall(ms: number, cb: () => void): PfTimerEvent {
    const t = new PfTimerEvent(ms, false, cb)
    this.timers.push(t)
    return t
  }
  addEvent(cfg: { delay: number; loop?: boolean; callback: () => void }): PfTimerEvent {
    const t = new PfTimerEvent(cfg.delay, !!cfg.loop, cfg.callback)
    this.timers.push(t)
    return t
  }
  removeEvent(t: PfTimerEvent | null | undefined): void {
    if (t) t.removed = true
  }
  update(dtMs: number): void {
    for (const t of this.timers) {
      if (t.removed) continue
      t.remaining -= dtMs
      while (!t.removed && t.remaining <= 0) {
        t.cb()
        if (t.loop) t.remaining += t.delay
        else t.removed = true
      }
    }
    if (this.timers.some(t => t.removed)) this.timers = this.timers.filter(t => !t.removed)
  }
  clear(): void { this.timers = [] }
}

// ────────────────────────────── 场景外观 ──────────────────────────────

export class PfScene {
  readonly root: cc.Node
  readonly tweens = new PfTweens()
  readonly time = new PfTime()
  private resolver: FrameResolver

  constructor(root: cc.Node, resolver: FrameResolver) {
    this.root = root
    this.resolver = resolver
  }

  readonly add = {
    container: (x = 0, y = 0): PfContainer => {
      const c = new PfContainer(this, new cc.Node('PfContainer'))
      c.setPosition(x, y)
      return c
    },
    image: (x: number, y: number, key: string): PfImage => {
      const img = new PfImage(this, key, this.resolver)
      img.setPosition(x, y)
      return img
    },
    rectangle: (x: number, y: number, w: number, h: number, color = 0xffffff, alpha = 1): PfRect => {
      const r = new PfRect(this, w, h, color, alpha)
      r.setPosition(x, y)
      return r
    },
    circle: (x: number, y: number, radius: number, color = 0xffffff, alpha = 1): PfCircle => {
      const c = new PfCircle(this, radius, color, alpha)
      c.setPosition(x, y)
      return c
    },
    arc: (x: number, y: number, radius: number, _s: number, _e: number, _acw: boolean, color = 0xffffff, alpha = 1): PfArc => {
      const a = new PfArc(this, radius, color, alpha)
      a.setPosition(x, y)
      return a
    },
    graphics: (): PfGraphics => new PfGraphics(this),
    text: (x: number, y: number, str: string, style: TextStyle): PfText => {
      const t = new PfText(this, str, style)
      t.setPosition(x, y)
      return t
    },
  }

  /** 逐帧驱动补间与定时器(dt 单位秒) */
  update(dtSec: number): void {
    const dtMs = dtSec * 1000
    this.time.update(dtMs)
    this.tweens.update(dtMs)
  }

  /** 重试/销毁时统一清理 */
  reset(): void {
    this.tweens.clear()
    this.time.clear()
    this.root.removeAllChildren()
  }
}
