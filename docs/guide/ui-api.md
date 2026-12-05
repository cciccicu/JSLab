# 界面入门与状态更新

JSLab 用 `ui` 对象来画界面，你不需要写 HTML、CSS，也不用配置快应用页面模板——把组件放进数组交给 `ui.render()`，手环就能直接显示出来。

界面内容较多，按主题拆成了五篇，方便按需查阅：

* **本页（入门与状态）**：怎么显示界面、用 `ui.signal()` 让画面随数据变化、控制顶栏和滚动。
* [页面布局与屏幕适配](ui-layout.md)：竖排、横排、自由叠放，以及手环 Pro 与 REDMI Watch 的宽度适配。
* [常用组件与交互事件](ui-components.md)：文字、按钮、开关、滑块、进度条、网格、二维码，以及点击、长按和触摸事件。
* [显示图片](ui-images.md)：加载本地/网络图片，或用 Base64 直接嵌入小图标。
* [绘制画布](ui-canvas.md)：用代码画图形和像素。

## 显示你的第一个界面

把组件放进数组传给 `ui.render()`，它们就会从上到下依次排开：

```js
ui.render([
  ui.heading('喝水提醒'),
  ui.text('今天记得多喝水。'),
  ui.button('我知道了', () => script.toast('收到'))
]);
```

按钮的第二个参数是点击后要执行的函数。

## 用 `ui.signal()` 让界面随数据变化

如果界面上的文字、进度或开关状态会变化，把这份数据放进 `ui.signal()`，再给 `ui.render()` 传一个**返回组件数组的函数** `() => [...]`：

```js
const count = ui.signal(0);

ui.render(() => [
  ui.heading('计数器'),
  ui.text('当前次数：' + count.get(), { lines: 1 }),
  ui.button('加一', () => count.update(value => value + 1)),
  ui.button('清零', () => count.set(0))
]);
```

`ui.signal()` 只有三个常用方法：

* `count.get()`：读出当前的值。
* `count.set(新值)`：直接改成新值，并自动刷新界面。
* `count.update(old => 新值)`：根据旧值算出新值，并自动刷新界面。

### 使用 `signal` 时的两条规则

1. **存的是对象时，更新要返回新对象**：`signal` 是靠对比“是不是同一个对象”来判断是否变化的。只改原对象的字段（如 `obj.count++`）不会触发刷新，需要返回一个新对象：
   ```js
   const state = ui.signal({ count: 0 });
   ui.render(() => [
     ui.text('次数：' + state.get().count),
     ui.button('加一', () => state.update(old => ({ count: old.count + 1 })))
   ]);
   ```
2. **渲染函数里只负责“返回界面”**：每当数据变化，`ui.render(() => ...)` 里的函数都会重新执行一遍。所以**不要**在里面修改 `signal`、发网络请求或启动定时器，把这些动作放进按钮回调或脚本初始化里。

## 防止按钮被连点

如果按钮点击后要发网络请求或做耗时操作，可以加一个“忙碌”状态，通过 `disabled: true` 暂时禁用按钮，等操作结束后再恢复：

```js
const busy = ui.signal(false);

ui.render(() => [
  ui.button(busy.get() ? '处理中…' : '提交', () => {
    if (busy.get()) return;
    busy.set(true);
    setTimeout(() => {
      busy.set(false);
      script.toast('完成');
    }, 800);
  }, { disabled: busy.get() })
]);
```

## 控制顶栏、滚动与日志切换

除了画组件，`ui` 还提供了一组控制页面本身的方法：

| 方法 | 作用 |
| --- | --- |
| `ui.setTitle('标题')` | 修改页面顶部标题 |
| `ui.showHeader(false)` / `ui.showHeader(true)` | 隐藏或显示顶部栏（隐藏后腾出更多空间，按返回仍可看日志） |
| `ui.hide()` / `ui.show()` | 切到日志页，或从日志页恢复之前画好的界面（不会重跑脚本） |
| `ui.scrollTop()` / `ui.scrollBottom()` | 滚动到页面顶部或底部 |
| `ui.scrollTo(120)` | 滚动到指定的纵向像素位置 |
| `ui.refresh()` | 手动刷新界面（改了普通变量而不是 `signal` 时才需要调用） |

> 切到日志页再切回界面，画面里的状态都会保留；只有点右上角的重载按钮或调用 `script.reload()`，脚本才会从头重新运行。

## 下一步

继续看 [页面布局与屏幕适配](ui-layout.md)，学习怎样把组件排得更整齐；或者直接查 [常用组件与交互事件](ui-components.md)。在电脑上写代码时，可以下载 [UI 类型声明](../../types/ui-api.d.ts) 获得自动补全。
