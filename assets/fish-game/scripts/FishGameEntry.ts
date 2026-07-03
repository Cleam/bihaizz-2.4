import { DESIGN_H, DESIGN_W, PfScene } from './core/pf'
import { normalizeMode, GameMode } from './config/mode'
import { ManifestLoader } from './util/ManifestLoader'
import { stateManager } from './core/StateManager'
import { GameController } from './game/GameController'

const { ccclass, property } = cc._decorator

interface RawManifest {
  heroesByLevel: Record<string, { atk: string[] }>
  heroEnd: string[]
  heroMove: string[]
  npcWaves: Record<string, { idle: string[] }>
  boss: { frames: string[] }
  ui: Record<string, string>
}

/**
 * FishGameEntry —— bundle 对外入口组件(Cocos Creator 2.4)。
 *
 * 用法(宿主/第三方):loadBundle → bundle.load('FishGame', cc.Prefab) → cc.instantiate → 挂到 Canvas 下,
 * 设置 entry.mode('win'|'lose')、entry.onClickthrough。必须挂在 Canvas 之下。
 */
@ccclass
export default class FishGameEntry extends cc.Component {
  @property({ tooltip: '游戏模式:win 或 lose' })
  mode = 'win'

  @property({ tooltip: '加载完成后是否自动开始' })
  autoPlay = true

  @property({ tooltip: '所属 Asset Bundle 名称' })
  bundleName = 'fish-game'

  /** CTA 主按钮点击穿透回调(运行时可赋值) */
  onClickthrough: (() => void) | null = null

  private pf: PfScene | null = null
  private controller: GameController | null = null
  private gameArea: cc.Node | null = null
  private contentRoot: cc.Node | null = null
  private loadingLabel: cc.Label | null = null
  private canvasNode: cc.Node | null = null
  private loaded = false
  private starting = false
  private lastW = 0
  private lastH = 0

  onLoad(): void {
    this.setupNodes()
  }

  // 用 start()(晚 onLoad 一拍)触发自动开始,使宿主在 addChild 后设置的 mode 生效
  start(): void {
    if (this.autoPlay) this.play(this.mode)
  }

  /** 开始游戏(可指定模式) */
  play(mode?: string): void {
    if (mode) this.mode = normalizeMode(mode)
    if (this.starting) return
    this.starting = true
    if (ManifestLoader.isReady()) this.startGame()
    else this.loadAssets()
  }

  setMode(mode: string): void { this.mode = normalizeMode(mode) }

  restart(): void {
    if (!this.pf || !this.loaded) return
    this.controller?.destroy()
    this.pf.reset()
    this.controller = new GameController(this.pf, this.mode as GameMode, {
      onClickthrough: () => this.onClickthrough?.(),
      requestRestart: () => this.restart(),
    })
    this.controller.start()
  }

  // ────────────────────────────── 内部 ──────────────────────────────

  private setupNodes(): void {
    for (let p: cc.Node | null = this.node; p; p = p.parent) {
      if (p.getComponent(cc.Canvas)) { this.canvasNode = p; break }
    }

    this.gameArea = new cc.Node('FishGameArea')
    this.gameArea.setContentSize(DESIGN_W, DESIGN_H)
    this.gameArea.anchorX = 0.5
    this.gameArea.anchorY = 0.5
    const mask = this.gameArea.addComponent(cc.Mask)
    mask.type = cc.Mask.Type.RECT
    this.node.addChild(this.gameArea)
    this.gameArea.setPosition(0, 0)

    // contentRoot:锚点左上,子节点用设计坐标 (x, -y)
    this.contentRoot = new cc.Node('FishContentRoot')
    this.contentRoot.setContentSize(DESIGN_W, DESIGN_H)
    this.contentRoot.anchorX = 0
    this.contentRoot.anchorY = 1
    this.gameArea.addChild(this.contentRoot)
    this.contentRoot.setPosition(-DESIGN_W / 2, DESIGN_H / 2)

    this.createLoadingLabel()
    this.applyFit(true)
  }

  private createLoadingLabel(): void {
    const n = new cc.Node('FishLoading')
    const label = n.addComponent(cc.Label)
    label.string = '加载中 0%'
    label.fontSize = 32
    label.lineHeight = 36
    n.color = new cc.Color(170, 204, 255, 255)
    this.gameArea!.addChild(n)
    n.setPosition(0, 0)
    this.loadingLabel = label
  }

  private loadAssets(): void {
    stateManager.reset()
    stateManager.enter('loading')
    const existing = cc.assetManager.getBundle(this.bundleName)
    if (existing) { this.onBundleReady(existing); return }
    cc.assetManager.loadBundle(this.bundleName, (err: Error, bundle: cc.AssetManager.Bundle) => {
      if (err || !bundle) { cc.error('[FishGame] 加载 bundle 失败:', err); return }
      this.onBundleReady(bundle)
    })
  }

  private onBundleReady(bundle: cc.AssetManager.Bundle): void {
    bundle.load('data/manifest', cc.JsonAsset, (err: Error, asset: cc.JsonAsset) => {
      if (err || !asset) { cc.error('[FishGame] 加载 manifest 失败:', err); return }
      const json = asset.json as Record<string, unknown>
      const raw = json as unknown as RawManifest
      const keys = this.collectFrameKeys(raw)
      this.loadFrames(bundle, keys, (frames) => {
        ManifestLoader.init(json as never, frames)
        this.destroyLoadingLabel()
        this.loaded = true
        this.startGame()
      })
    })
  }

  private collectFrameKeys(raw: RawManifest): string[] {
    const keys: string[] = []
    for (const level of Object.keys(raw.heroesByLevel)) keys.push(...raw.heroesByLevel[level].atk)
    keys.push(...raw.heroEnd, ...raw.heroMove)
    for (const wave of Object.keys(raw.npcWaves)) keys.push(...raw.npcWaves[wave].idle)
    keys.push(...raw.boss.frames)
    for (const name of Object.keys(raw.ui)) keys.push(raw.ui[name])
    return keys
  }

  private basename(key: string): string {
    const seg = key.split('/').pop() ?? key
    return seg.replace(/\.png$/i, '')
  }

  /** 优先 loadDir 一次加载;覆盖不足时回退逐帧加载 */
  private loadFrames(bundle: cc.AssetManager.Bundle, keys: string[], done: (frames: Map<string, cc.SpriteFrame>) => void): void {
    if (keys.length === 0) { done(new Map()); return }
    this.loadFramesViaDir(bundle, (map) => {
      if (map && map.size >= keys.length) { done(map); return }
      cc.warn(`[FishGame] loadDir 覆盖不足(${map ? map.size : 0}/${keys.length}),回退逐帧加载`)
      this.loadFramesIndividually(bundle, keys, done)
    })
  }

  private loadFramesViaDir(bundle: cc.AssetManager.Bundle, done: (frames: Map<string, cc.SpriteFrame> | null) => void): void {
    let infos: Array<{ uuid: string; path: string }> = []
    try { infos = bundle.getDirWithPath('textures', cc.SpriteFrame) as Array<{ uuid: string; path: string }> } catch { done(null); return }
    if (!infos || infos.length === 0) { done(null); return }
    const uuidToBase = new Map<string, string>()
    for (const info of infos) uuidToBase.set(info.uuid, this.frameBasename(info.path))

    bundle.loadDir('textures', cc.SpriteFrame,
      (finished: number, total: number) => {
        if (this.loadingLabel && total > 0) this.loadingLabel.string = `加载中 ${Math.floor((finished / total) * 100)}%`
      },
      (err: Error, frames: cc.SpriteFrame[]) => {
        if (err || !frames) { done(null); return }
        const map = new Map<string, cc.SpriteFrame>()
        for (const sf of frames) {
          const base = uuidToBase.get((sf as unknown as { _uuid: string })._uuid)
          if (base) map.set(base, sf)
        }
        done(map)
      },
    )
  }

  private loadFramesIndividually(bundle: cc.AssetManager.Bundle, keys: string[], done: (frames: Map<string, cc.SpriteFrame>) => void): void {
    const map = new Map<string, cc.SpriteFrame>()
    const total = keys.length
    let finished = 0
    for (const key of keys) {
      // 2.4:加载 SpriteFrame 直接用图片路径(不带 /spriteFrame)
      bundle.load(`textures/${key}`, cc.SpriteFrame, (err: Error, sf: cc.SpriteFrame) => {
        if (!err && sf) map.set(this.basename(key), sf)
        else cc.warn('[FishGame] 帧加载失败:', key, err)
        finished++
        if (this.loadingLabel) this.loadingLabel.string = `加载中 ${Math.floor((finished / total) * 100)}%`
        if (finished === total) done(map)
      })
    }
  }

  private frameBasename(path: string): string {
    const segs = path.split('/')
    let last = segs.pop() ?? path
    if (last === 'spriteFrame' || last === 'texture') last = segs.pop() ?? last
    return last.replace(/\.png$/i, '')
  }

  private startGame(): void {
    if (!this.pf && this.contentRoot) {
      this.pf = new PfScene(this.contentRoot, (key: string) => ManifestLoader.getSpriteFrame(key))
    }
    if (!this.pf) return
    this.controller = new GameController(this.pf, this.mode as GameMode, {
      onClickthrough: () => this.onClickthrough?.(),
      requestRestart: () => this.restart(),
    })
    this.controller.start()
  }

  private destroyLoadingLabel(): void {
    if (this.loadingLabel && this.loadingLabel.node.isValid) this.loadingLabel.node.destroy()
    this.loadingLabel = null
  }

  update(dt: number): void {
    this.applyFit(false)
    if (!this.loaded) return
    this.pf?.update(dt)
    this.controller?.update(dt * 1000)
  }

  /** 等比缩放游戏区以适配画布(SHOW_ALL) */
  private applyFit(force: boolean): void {
    if (!this.gameArea) return
    let w: number, h: number
    if (this.canvasNode) { w = this.canvasNode.width; h = this.canvasNode.height }
    else { w = cc.winSize.width; h = cc.winSize.height }
    if (!force && Math.abs(w - this.lastW) < 0.5 && Math.abs(h - this.lastH) < 0.5) return
    this.lastW = w
    this.lastH = h
    const s = Math.min(w / DESIGN_W, h / DESIGN_H)
    this.gameArea.setScale(s, s)
  }

  onDestroy(): void {
    this.controller?.destroy()
    this.pf?.reset()
  }
}
