# 显示图片

`ui.image(source, options)` 可以在界面里显示图片（需设备端 **2.0.7+**）。你可以传本地文件路径、网络图片地址，或者把小图标转成 Base64 文字直接写进代码里。

## 显示一个 Base64 小图标

所谓 Base64，就是把图片编码成一串纯文字，适合放进脚本里当小图标，不用额外传图片文件。下面这段代码会显示一个 32×32 的橙色小方块，可以直接运行：

```js
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB' +
  'CAYAAAAfFcSJAAAADUlEQVR4AWP438DwHwAGgAJ/' +
  '4jyYEwAAAABJRU5ErkJggg==';

ui.render(ui.image(png, {
  format: 'png',
  width: 32,
  height: 32
}));
```

* 如果你传的是纯编码内容，需要用 `format` 指明格式（`'png'`、`'jpg'` 或 `'jpeg'`）。
* 如果字符串本身已经带了前缀（如 `data:image/png;base64,...` 或 `data:image/jpeg;base64,...`），直接传给 `source` 即可，不用写 `format`。
* Base64 图片目前支持 PNG 和 JPG，加载完成后会自动刷新界面，相同内容会复用缓存。

## 使用本地或网络图片

把 `source` 换成已有的本地文件路径（例如 `internal://files/icon.png`）或网络图片 URL 即可，传路径时不需要写 `format`。使用本地文件前，先确保文件已经写入设备；加载失败可以在日志页看报错。

## 设置大小与缩放模式

用 `width` 和 `height` 控制显示尺寸：

* `width` 支持像素或百分比；省略时会填满父容器宽度。
* `height` 使用像素；省略时会按显示宽度预留一块正方形区域。小图标建议明确写出宽高。

用 `fit` 控制图片比例与区域不一致时怎么缩放：

| `fit` 值 | 效果 |
| --- | --- |
| `'contain'` | 默认值。保持原比例完整显示，可能会留边 |
| `'cover'` | 保持原比例铺满整个区域，超出部分裁剪 |
| `'none'` | 不缩放，按原尺寸显示 |
| `'scale-down'` | 图比框大时缩小，图比框小时不放大 |

图片和文字一样可以放进 `row`、`column` 或 `stack`，也支持 `id`、`background`、`radius`、`x`、`y`、`flex` 等布局属性，详见 [页面布局与屏幕适配](ui-layout.md)。

如果需要自己画线条、图形或像素，继续看 [绘制画布](ui-canvas.md)。编辑器补全可下载 [UI 类型声明](../../types/ui-api.d.ts)。
