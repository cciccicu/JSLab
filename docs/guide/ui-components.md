# 常用组件与交互事件

这一页整理了 JSLab 提供的常用界面组件、样式写法和触摸事件。图片和画布因为用法相对独立，单独放在 [显示图片](ui-images.md) 和 [绘制画布](ui-canvas.md) 中。

## 文字与标题：`heading` / `text`

```js
ui.render(ui.column([
  ui.heading('今日目标', { size: 28, color: '#7dd3fc' }),
  ui.text('读书 20 分钟', { size: 22, lines: 1 }),
  ui.text('完成后休息五分钟，活动一下眼睛。', { size: 18, lines: 2, color: '#cccccc' })
], { gap: 8 }));
```

常用参数：

* `size`：字号，支持 16–36。
* `color`：文字颜色（如 `'#ffffff'`）。
* `bold`：设为 `true` 加粗。
* `align`：对齐方式，`'left'`、`'center'` 或 `'right'`。
* `lines`：预留行数，超出部分自动显示省略号。短标签推荐 `lines: 1`，长说明可以给 2～3 行，尽量不要在小屏塞整段大文章。

## 按钮与按钮行：`button` / `buttonRow`

单个按钮用 `ui.button(文字, 点击函数, 选项)`：

```js
ui.render([
  ui.button('保存', () => script.toast('已保存'), {
    id: 'save',
    tone: 'primary'
  }),
  ui.button('删除', () => script.toast('已删除'), {
    id: 'remove',
    tone: 'danger'
  }),
  ui.button('自定义颜色', () => {}, {
    background: '#176b45',
    color: '#ffffff'
  })
]);
```

* `tone` 可以快速套用预设风格：`'primary'`（主按钮）、`'neutral'`（普通按钮）、`'danger'`（警示按钮）。
* 也可以用 `background` 和 `color` 自定义颜色，用 `disabled: true` 禁用按钮。
* 如果有一排简短按钮，可以用 `ui.buttonRow([...])` 横向排开。按钮高度建议至少 48 像素，方便手指点击。

## 开关、滑块与进度条：`switch` / `slider` / `progress`

开关的回调会收到 `true` 或 `false`，滑块的回调会收到当前数字，进度条的第二个参数是 0–100 的百分比：

```js
const enabled = ui.signal(true);
const target = ui.signal(50);

ui.render(() => [
  ui.switch('开启提醒', enabled.get(), value => enabled.set(value), {
    id: 'reminder',
    detail: enabled.get() ? '已开启' : '已关闭'
  }),
  ui.slider('目标次数', target.get(), value => target.set(value), {
    id: 'target',
    min: 30,
    max: 100,
    step: 10
  }),
  ui.progress('已完成 30 次', 30 / target.get() * 100, {
    accent: '#0d6eff'
  })
]);
```

* `switch` 支持 `detail`（副标题）、`accent`（开启色）、`thumbColor`（滑块圆点色）。
* `slider` 支持 `min`、`max`、`step`、`accent`、`trackColor`。
* `progress` 支持 `accent`、`trackColor`。
* 开关和滑块宽度至少需要 160 像素，建议独占一行。

## 网格、二维码与辅助元素：`grid` / `qrcode` / `divider` / `spacer`

```js
ui.render([
  ui.grid([
    { text: '步数\n6420' },
    { text: '电量\n82%' }
  ], { columns: 2, gap: 8 }),
  ui.divider({ color: '#444444' }),
  ui.spacer(12),
  ui.qrcode('https://ccicc.icu', { size: 180 })
]);
```

* `ui.grid(格子数组, 选项)`：`columns` 支持 2–4 列，可设 `cellHeight`、`gap`。
* `ui.qrcode(内容, 选项)`：`size` 支持 96–288 像素，建议从 160 或 180 开始，尽量传短链接并保持黑白高对比，手机更容易扫出来。
* `ui.divider(选项)` 画一条分隔线（可设 `color`、`height`）；`ui.spacer(高度)` 留出一段纵向空白。

## 点击、长按与触摸事件（2.0.9+）

从设备端 2.0.9 开始，不仅按钮能响应点击，文字、标题、图片、画布、二维码、进度条、开关、滑块、分隔线都可以直接在选项里绑定点击、长按和触摸事件：

```js
ui.render(ui.text('轻点或长按这里', {
  onClick: event => console.log('点击坐标', event.clientX, event.clientY),
  onLongPress: () => script.toast('触发了长按'),
  onTouchStart: event => console.log('按下触点数', event.touches.length),
  onTouchMove: event => console.log('移动触点数', event.touches.length),
  onTouchEnd: event => console.log('松开触点数', event.changedTouches.length)
}));
```

使用时的几条规则：

* 网格格子和按钮行里的事件写在各自子项对象里；`row`、`column`、`stack` 等布局容器和 `spacer` 不接收这些回调。
* 事件参数是 Vela 原生事件对象：点击和长按可读取 `clientX`、`clientY`；触摸事件的 `touches` 和 `changedTouches` 里包含每个触点的坐标。
* 按钮如果同时写了自带的 `onPress`（或第二个参数）和 `onClick`，会优先执行 `onPress`；禁用状态的按钮不会触发回调。开关和滑块仍通过 `onChange` 通知数值变化。

手环性能有限，单页建议控制在约 40 个组件、4 层以内嵌套、最多 2 个二维码。内容很多时分批展示并降低刷新频率。
