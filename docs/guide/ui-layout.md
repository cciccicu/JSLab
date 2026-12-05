# 页面布局与屏幕适配

手环屏幕窄而长，把组件排整齐最关键的就是用好三种布局容器：`ui.column()`（竖排）、`ui.row()`（横排）和 `ui.stack()`（自由叠放）。

## 竖排与横排：`column` 和 `row`

`ui.column()` 把里面的组件从上到下排，`ui.row()` 把里面的组件从左到右排。它们可以互相嵌套，也可以设置内边距、间距、背景色和圆角，做出卡片效果：

```js
ui.render(ui.column([
  ui.heading('今日任务', { color: '#7dd3fc' }),
  ui.text('读书 20 分钟', { lines: 1 }),
  ui.row([
    ui.button('完成', () => script.toast('做得好'), { background: '#176b45' }),
    ui.button('跳过', () => script.toast('明天继续'))
  ], { gap: 10 })
], { padding: 12, gap: 10, background: '#24262a', radius: 16 }));
```

### 常用布局参数

| 参数 | 作用 | 示例 |
| --- | --- | --- |
| `padding` | 容器内边距（像素），让内容别紧贴边框 | `padding: 12` |
| `gap` | 子组件之间的间距（像素） | `gap: 10` |
| `width` / `height` | 宽高。`width` 支持像素或百分比，其他尺寸用像素 | `width: '50%'`、`height: 60` |
| `flex` | 在 `row` 中按比例分配剩余宽度 | `flex: 1`、`flex: 2` |
| `align` | 交叉轴对齐方式（横排控上下、竖排控左右） | `'start'` / `'center'` / `'end'` |
| `justify` | 主轴空间分配方式 | `'start'` / `'center'` / `'end'` / `'between'` |
| `background` / `radius` | 容器背景色和圆角半径 | `background: '#24262a'`、`radius: 16` |

### 横排（`row`）的两个注意点

1. **`row` 不会自动换行**：不要在一行里硬塞太多按钮，手环屏幕放不下会被挤变形。开关和滑块建议独占一行。
2. **想要平分整行，不要手写 `width: '50%'`**：百分比是按父容器总宽算的，两项各占 `50%` 再加上 `gap` 间距就会超出整行。直接**省略 `width`**，让 `row` 自动平分剩余空间，或者用 `flex` 指定比例：

```js
ui.render(ui.row([
  ui.button('1 份宽', () => {}, { flex: 1 }),
  ui.button('2 份宽', () => {}, { flex: 2 })
], { gap: 8 }));
```

## 自由定位与叠放：`stack`

大多数页面用 `column` 和 `row` 就够了。如果你想把某个元素精确定位到指定坐标，或者让一个标签盖在另一块内容上，可以用 `ui.stack()`，并给子项指定 `x`、`y`：

```js
ui.render(ui.stack([
  ui.text('本周进度', { width: 200, lines: 1 }),
  ui.text('3 / 7', { x: 210, y: 0, width: 90, align: 'right', lines: 1 })
], { height: 48 }));
```

* `x`、`y` 是相对于这个 `stack` 内容区左上角的坐标。
* 写在后面的组件会盖在前面的组件上。
* 摆放按钮时记得留出足够的点击区域，避免按钮互相重叠。

## 适配小米手环 Pro 与 REDMI Watch

不同设备屏幕宽度不同：小米手环 Pro 扣除安全边距后的根内容宽度是 **324 像素**，REDMI Watch 则是 **372 像素**。

大多数时候你不需要自己算宽度——**省略 `width`、用 `row` 的 `flex` 或 `ui.grid()`**，界面会自动铺满当前屏幕。

如果你确实要按像素精确排版（比如算 `stack` 里的 `x` 坐标，或者动态决定画布宽度），可以调用 `ui.getWidth()`（需设备端 2.0.4+）：

```js
const contentWidth = typeof ui.getWidth === 'function' ? ui.getWidth() : 324;

ui.render([
  ui.text('当前内容区宽度：' + contentWidth + ' px')
]);
```

* 写成 `typeof ui.getWidth === 'function' ? ui.getWidth() : 324` 可以兼容旧版客户端（旧版回退到 324）。
* 如果组件放在带 `padding` 的容器里，实际可用宽度还要减去父容器的左右内边距和间距。
* 高度一般不用操心，内容超出屏幕时页面会自动支持纵向滚动。

## 布局小技巧

* **重要操作放第一屏**：把最常用的数字和按钮摆在顶部，次要信息往下放，让用户滚动查看。
* **给会增删或调换顺序的组件加上 `id`**：如果某个组件会根据条件出现或消失，给它设一个全页唯一的 `id`（1–56 个字符，不能以 `$` 开头），界面更新会更稳定。

接下来可以查看 [常用组件与交互事件](ui-components.md)，看看 JSLab 提供了哪些开箱即用的控件。
