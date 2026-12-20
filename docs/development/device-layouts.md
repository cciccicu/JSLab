# 分设备静态布局

| 构建目标 | 设备 | 页面 / designWidth |
| --- | --- | --- |
| `bandpro`（默认） | 小米手环 Pro | 336×480 / 336 |
| `redmi-watch5` | REDMI Watch 5 | 432×514 / 432 |
| `band10` | 小米手环 10 | 212×520 / 212 |

安装包文件名包含版本类型、设备和版本号：

| 设备 | 完整版 | 社区版 |
| --- | --- | --- |
| Pro | `JSLab-Full-Pro-<版本>.rpk` | `JSLab-Community-Pro-<版本>.rpk` |
| RW | `JSLab-Full-RW-<版本>.rpk` | `JSLab-Community-RW-<版本>.rpk` |
| 手环 10 | `JSLab-Full-Band10-<版本>.rpk` | `JSLab-Community-Band10-<版本>.rpk` |

现有 `bandpro` 和 `redmi-watch5` 构建标识保留，兼容已有构建和云端请求。

业务代码、页面事件和脚本接口共用。默认 CSS 位于 `src/` 各页面或组件旁，
手表对应 CSS 位于 `targets/redmi-watch5/` 的相同路径。手表样式为完整独立样式表，
不依赖媒体查询、CSS 变量或安装后选择设备。字体和图标采用原生尺寸。

交互以 Pro 已正常工作的实现为准。RW5 只调整几何布局，不新增按设备隐藏控件、条件重建或操作流程分支。

`scripts/device-build.cjs` 创建隔离源码副本，覆盖所选设备的样式及
`utils/core/screen.js`，写入对应 `designWidth` 后调用官方编译器。
安装包只包含选中的布局，不修改工作区 manifest。

在 `vela-quickapp/` 目录执行：

```powershell
npm run check:devices
npm run release:bandpro
npm run release:watch5
npm run release:band10
npm run release:community
npm run release:community:watch5
npm run release:community -- --target band10
```

调试构建使用 `build:bandpro`、`build:watch5`、`build:band10`。以上命令不连接模拟器、ADB 或设备。
旧 `build` / `release` 命令仍构建默认手环布局。
新的设备入口在 `release-archive/` 输出安装包，同版本重建时覆盖旧包；编译结果按设备、发行类型和版本保存在
其 `device-builds/` 下以便检查样式，同版本重建时覆盖。

手环 10 的 CSS 位于 `targets/band10/`。共享模板为底栏按钮标记槽位，手环 10 在 `band10-chrome.css` 里为槽位指定弧形坐标。独立脚本 RPK 仍提供下文列出的两个目标。

## Watch 5 几何

- 顶栏 112px，顶部按钮 72×72，距相邻屏边 30px。
- 底部工具按钮起点 y=412，最低边 y=484，保留 30px。
- 带底栏的滚动视口延伸至 y=514，按钮在后绘制并覆盖内容；底部留白放在随内容滚动的末尾占位项中，不能用滚动容器的底部 padding 或缩短视口来预留底栏。
- 中部列表左右 18px；无顶栏脚本内容左右 30px，首项 y=30。
- 圆角采用 90px 安全设计值，官方模拟器参考值为 80px；设备验收时检查四角触摸区域。
- 键盘高 255px，末端保留 30px。横向字母区为三行 50px 按键；数字、符号、
  代码片段、候选栏使用独立尺寸。编辑器光标滚动共享同一组参数。

`check:devices` 检查每份 CSS 的目标覆盖、主应用与独立模板的全部路由页面尺寸，
直接从 UX 元素读取固定操作按钮并核查圆角边界；同时检查五种键盘模式、候选区、
多行卡片、二维码和编辑器菜单的空间预算。无法解析的固定按钮尺寸会报错。
它不替代 Vela 引擎渲染与真机交互验证；每次布局修改均应按实际影响重新验证。

## 脚本与独立 RPK

保留 `ui` 字号、显式宽高、回调和参数校验语义；只将宿主内容宽度、起点和
最小画布高度接入设备参数。原有 480 等脚本参数上限保留，不能全局替换。
现有主机回归测试覆盖历史 UI 输出、2048 示例和编辑器行为，修改设备参数时应保持这些兼容性检查通过。

在 `vela-rpk-template/` 执行 `npm run build` 同步公共源码并预编译两个模板。
云端表单选择设备，可选字段 `target` 为 `bandpro` 或 `redmi-watch5`。
缺省及显式 `bandpro` 保留旧请求哈希、模板和文件名。
Watch 5 使用专用模板、包含设备的请求哈希和下载文件名。
云端只读取模板并在内存替换资源及签名，不运行工具链或用户脚本。

设备验证应覆盖：首页、编辑器、五种键盘状态、长候选词、数字输入、
选择与确认弹窗、市场与云文件、旧脚本 UI、隐藏顶栏及四角触摸。
