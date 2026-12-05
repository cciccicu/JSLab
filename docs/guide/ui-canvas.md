# 绘制画布

`ui.canvas()` 用来在脚本里画简单的图形、图表或像素画面（需设备端 **2.0.7+**）。创建出来的画布本身就是一个 UI 组件，可以直接放进 `ui.render()`、`row`、`column` 或 `stack`。

## 创建、绘制与显示

画布的工作流固定分三步：**画在内存里 → `await canvas.submit()` 提交 → `ui.refresh()` 显示出来**。

```js
const canvas = ui.canvas({
  pixelWidth: 160,
  pixelHeight: 96,
  width: '100%'
});

async function draw() {
  canvas.clear('#181818');
  canvas.rect(20, 20, 80, 50, { color: '#ff6600' });
  await canvas.submit();
  ui.refresh();
}

ui.render([canvas, ui.button('重新绘制', draw)]);
return draw();
```

* **在渲染函数外面创建一次 `canvas`**，之后每次重绘都复用同一个画布对象。不要把 `ui.canvas()` 写进 `ui.render(() => ...)` 里，也不要用 `{ ...canvas }` 或 `Object.assign` 复制它，否则会报画布实例无效。
* 没调用 `submit()` 的绘制不会显示到屏幕上。尽量按需重绘，不要在高频循环里疯狂提交。

## 区分“像素尺寸”和“显示尺寸”

* `pixelWidth` / `pixelHeight`：画布内部的真实分辨率（正整数，创建后不可修改），建议从 `160 × 96` 起步。
* `width` / `height`：画布在屏幕上占多大地方。`width` 支持像素或百分比，默认铺满父容器；省略 `height` 时会按像素比例自动算。

想放大或缩小画布在屏幕上的显示大小，直接改 `canvas.width`、`canvas.height` 再 `ui.refresh()` 即可，不需要重新 `submit()`。缩放模式 `fit` 的用法与 [显示图片](ui-images.md) 相同，默认 `'contain'`。

## 常用绘图方法

坐标原点 `(0, 0)` 在左上角，单位是画布像素。超出画布的部分会自动裁剪。

| 方法 | 说明 |
| --- | --- |
| `clear(color?)` | 清空画布；不传颜色时清空为透明 |
| `rect(x, y, width, height, options?)` | 画矩形（宽高不能为负） |
| `circle(x, y, radius, options?)` | 以 `(x, y)` 为圆心画圆（半径不能为负） |
| `line(x1, y1, x2, y2, options?)` | 在两点之间画直线 |
| `setPixel(x, y, color)` | 设置单个像素的颜色 |
| `getPixel(x, y)` | 读取单个像素的 `[r, g, b, a]` 数组 |
| `submit()` | 提交画面（返回 Promise），成功后再调用 `ui.refresh()` |

`rect`、`circle`、`line` 的 `options` 支持：

* `color`：颜色字符串（默认白色），支持 `#RGB`、`#RRGGBB`、`rgb(...)`、`rgba(...)`。
* `lineWidth`：线宽（默认 1 像素）。
* `fill`：矩形和圆默认 `true`（实心填充）；设为 `false` 只画空心边框。

## 读取与修改单个像素

`getPixel(x, y)` 返回 `[r, g, b, a]` 四个 0–255 的整数（第四项是透明度，0 全透明、255 不透明）。`setPixel()` 可以直接接收这个数组，也可以传颜色字符串：

```js
const canvas = ui.canvas({
  pixelWidth: 16,
  pixelHeight: 16,
  width: 160
});
canvas.setPixel(4, 4, [255, 128, 0, 255]);
canvas.setPixel(5, 4, canvas.getPixel(4, 4));
ui.render(canvas);
return canvas.submit().then(() => ui.refresh());
```

注意两点：

* 只有 `setPixel()` 接受 `[r, g, b, a]` 数组；`clear`、`rect`、`circle`、`line` 只接受颜色字符串（且 `rgba()` 字符串里的透明度仍是 0–1）。
* 颜色格式不对或读取画布外的像素会直接报错，请确保坐标在 `0` 到 `pixelWidth - 1` / `pixelHeight - 1` 范围内。

## 调整画布的外观与布局

画布支持 `id`、`background`、`radius`、`x`、`y`、`flex` 等布局属性，直接修改属性后调用 `ui.refresh()` 即可生效。其中 `background` 和 `radius` 只改变组件外观，不会改动你画在里面的像素。

回到 [界面入门与状态更新](ui-api.md) 或查看 [常用组件与交互事件](ui-components.md)。编辑器补全可下载 [UI 类型声明](../../types/ui-api.d.ts)。
