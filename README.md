# 海底进化战斗 (fish-game) — Cocos Creator 2.4

竖屏(720×1280)海底进化战斗试玩,基于 **Cocos Creator 2.4.13**,以 **Asset Bundle** 形式对外提供,
供其他 2.4.x 项目加载后展示。由 3.8 版本移植而来(接入方为 2.4.13)。

- `win`:进化 → 鱼王 Boss 战 → 胜利结算弹窗 → CTA
- `lose`:进化 → 最终对抗(体力条 / 吞噬时间)→ 失败弹窗(重新挑战 / 退出挑战)

游戏内容全部由代码驱动;帧动画、UI、特效在运行时构建。

## 环境要求

- Cocos Creator **2.4.13**(接入方需为 2.4.x)
- 3.x 的 bundle 与 2.4 不兼容,交付 2.4 接入方必须用本工程构建的 2.4 版 bundle。

## 目录结构

```text
assets/
├── DemoLauncher.ts               # 自测启动器(主包,非 bundle)
└── fish-game/                    # Asset Bundle(名称 fish-game)
    ├── data/manifest.json        # 帧清单 + trim/锚点(JsonAsset)
    ├── textures/                 # hero / npc / boss / ui 帧图
    └── scripts/
        ├── FishGameEntry.ts      # 对外入口组件
        ├── core/pf.ts            # Phaser→Cocos2.4 兼容层
        ├── core/StateManager.ts
        ├── config/ util/ game/ effects/ ui/
```

## 快速开始(编辑器内)

1. 用 2.4.13 打开本工程,等待导入完成(PNG 默认导入类型为 `sprite-frame`,`.json` 为 `JsonAsset`)。
2. **配置 Bundle**:资源管理器选中 `assets/fish-game` 文件夹 → 属性检查器勾选 **「配置为 Bundle」**,
   Bundle 名称 = `fish-game` → 点「应用」。
3. **生成 FishGame 预制体**:
   - 层级面板 `Canvas` 下新建空节点,重命名 `FishGame`;
   - 选中它 → 添加组件 → `FishGameEntry`;
   - 把该节点拖回 `assets/fish-game` 文件夹生成 **`FishGame` 预制体**;删除场景里的该节点。
4. **建 demo 场景自测**:
   - 新建并打开一个场景(自带 Canvas);建议设计分辨率 720×1280;
   - `Canvas` 下新建空节点 → 添加组件 **`DemoLauncher`** → 设置 `Mode`(win/lose);
   - 运行预览。`DemoLauncher` 会运行时加载 `fish-game` bundle 并实例化 `FishGame` 预制体。

> ⚠️ 不要把 `FishGameEntry` 直接挂在场景节点上;它属于 bundle,构建后主包加载场景时脚本未注册会报错。统一用 `DemoLauncher`。

## 构建并交付给 2.4 接入方

1. 选中 `assets/fish-game`,如需远程加载则勾选「配置为远程包」。
2. 「项目 → 构建发布」,选择目标平台(与接入方一致,如 Web Mobile / 字节小游戏),
   远程包填「资源服务器地址」;构建。
3. 将产物中的 `fish-game`(或 `remote/fish-game`)目录上传 CDN,把 URL 交给接入方。

## 第三方(2.4.x)项目引入

前提:接入方为 Cocos Creator 2.4.x,场景内已有 Canvas。

```typescript
const { ccclass } = cc._decorator

@ccclass
export default class FishGameLauncher extends cc.Component {
  start() {
    cc.assetManager.loadBundle('https://your-cdn.com/fish-game', (err, bundle) => {
      if (err) { cc.error(err); return }
      bundle.load('FishGame', cc.Prefab, (e, prefab: cc.Prefab) => {
        if (e) { cc.error(e); return }
        const node = cc.instantiate(prefab)
        cc.find('Canvas').addChild(node)              // 必须挂在 Canvas 之下
        const entry: any = node.getComponent('FishGameEntry')
        entry.mode = 'win'                            // 'win' | 'lose'
        entry.onClickthrough = () => { /* CTA 点击穿透:跳转下载 / 商店 */ }
      })
    })
  }
}
```

`FishGameEntry` API:

| 成员 | 类型 | 说明 |
| --- | --- | --- |
| `mode` | `'win' \| 'lose'` | 运行模式,默认 `win` |
| `autoPlay` | `boolean` | 加载完成后自动开始,默认 `true` |
| `bundleName` | `string` | 所属 Bundle 名,默认 `fish-game` |
| `play(mode?)` / `setMode(mode)` / `restart()` | 方法 | 开始 / 切换模式 / 重置重播 |
| `onClickthrough` | `() => void` | CTA 主按钮点击穿透回调 |

## 实现说明

- **兼容层**:`core/pf.ts` 把 Phaser 风格的 `add / tweens / time` 与显示对象桥接到 Cocos 2.4
  的 `cc.Node/cc.Sprite/cc.Graphics/cc.Label`(用 Node 原生 anchor/size/opacity/color,裁剪用 `cc.Mask.Type.RECT`)。
- **资源**:进入时预载全部帧为 SpriteFrame(带进度);帧清单与 trim/锚点来自 `data/manifest.json`。
- **自适应**:游戏区按 `min(画布宽/720, 画布高/1280)` 等比缩放并裁剪。
- 图片资源已做瘦身(裁留白 + 量化压缩),`textures/` 约 12MB。
