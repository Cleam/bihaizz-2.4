const { ccclass, property } = cc._decorator

/**
 * DemoLauncher —— 自测启动器(主包内,非 fish-game bundle)。
 *
 * FishGameEntry 属于 fish-game bundle;不能直接挂到场景节点(构建后 bundle 脚本未注册会报错)。
 * 正确方式:运行时先 loadBundle 再实例化 prefab —— 与第三方接入一致。
 * 用法:demo 场景 Canvas 下新建空节点,挂本组件,设置 mode。
 */
@ccclass
export default class DemoLauncher extends cc.Component {
  @property({ tooltip: '游戏模式:win 或 lose' })
  mode = 'win'

  @property({ tooltip: 'Bundle 名(同工程自测用名即可)' })
  bundleName = 'fish-game'

  start(): void {
    cc.assetManager.loadBundle(this.bundleName, (err: Error, bundle: cc.AssetManager.Bundle) => {
      if (err || !bundle) { cc.error('[Demo] 加载 bundle 失败:', err); return }
      bundle.load('FishGame', cc.Prefab, (e: Error, prefab: cc.Prefab) => {
        if (e || !prefab) { cc.error('[Demo] 加载 FishGame 预制体失败:', e); return }
        const node = cc.instantiate(prefab)
        let canvasNode: cc.Node | null = null
        for (let p: cc.Node | null = this.node; p; p = p.parent) {
          if (p.getComponent(cc.Canvas)) { canvasNode = p; break }
        }
        canvasNode = canvasNode ?? cc.find('Canvas') ?? this.node
        canvasNode.addChild(node)
        const entry = node.getComponent('FishGameEntry') as unknown as { mode: string } | null
        if (entry) entry.mode = this.mode
      })
    })
  }
}
