# 脚本基础与运行控制

一个 JSLab 脚本就是一个普通的 `.js` 文件。你不需要搭建工程，也不用写 `import` 或 `require`——常用的五个对象已经提前准备好了，直接就能用。

## 五个内置对象

| 对象 | 用来做什么 | 详细说明 |
| --- | --- | --- |
| `console` | 往日志页打印内容或报错 | 见下文 |
| `script` | 读取当前文件名、弹提示、重载、退出，以及读写脚本数据 | 见下文与 [保存数据与设置](script-storage.md) |
| `dialog` | 弹出提示框、确认框、输入框和选择列表 | [对话框与用户输入](runtime-api.md) |
| `ui` | 画交互界面和响应用户操作 | [界面入门与状态更新](ui-api.md) |
| `system` | 调用手环的文件、网络、传感器、震动等硬件能力 | [设备接口使用说明](system-api.md) |

除此之外，JavaScript 自带的 `Math`、`Date`、`JSON`、数组和字符串方法都可以正常使用。

## 写需要“等待结果”的代码（`async` / `await`）

普通代码是从上到下立刻执行的。但像读写存储、弹出对话框这些操作需要等待完成，这时把代码放进 `async function main()` 里，并在脚本末尾加上 `return main()`：

```js
async function main() {
  const step = await script.config.get('step', 1);
  console.log('每次增加', step);
}

return main();
```

* `await` 的意思是“等这一步拿到结果，再往下走”，它只能写在 `async` 函数里面，不能直接放在脚本最外层。
* 末尾的 `return main()` 既负责启动函数，也让 JSLab 能在出错时把错误打印到日志页。

## 输出与查看日志

```js
const total = 12 * 3;
console.log('计算结果', total);
console.warn('这是一条提醒');
```

* `console.log()` / `console.info()` 打印普通信息，`console.warn()` 标黄提醒，`console.error()` 标红报错，`console.clear()` 清空本次日志。
* 日志只留在本次运行的内存里（最多保留最近 64 条、合计 6144 字符），不要在高频循环里疯狂打印，否则有用的报错会被挤掉。需要长期保存的记录请用 `script.data` 或文件接口。

## 切换界面、重载与退出

| 想做的事 | 代码或手环操作 | 状态变化 |
| --- | --- | --- |
| 从界面切到日志页 | `ui.hide()` 或按返回 | 界面状态保留 |
| 从日志页回到界面 | `ui.show()` 或轻点日志内容 | 恢复原界面，不重跑脚本 |
| 重新运行本次代码 | `script.reload()` 或点右上角重载 | 普通变量重置，`script.data` 保留 |
| 离开运行页 | `script.exit()` 或在日志页按返回 | 返回上一页 |

## 常用控制方法

```js
console.log('正在运行', script.name);
const locale = script.locale();
console.log('语言', locale.language, '地区', locale.countryOrRegion);
script.toast('脚本已启动');
```

* `script.name`：当前脚本的文件名。
* `script.toast(message, duration)`：在屏幕底部弹出简短提示，时长可选 1500–10000 毫秒。
* `script.locale()`：返回设备的语言（`language`）和地区（`countryOrRegion`）。
* `script.canUse(capability)`：检查当前手环是否支持某项系统接口（传入小米原始接口名，如 `'@system.battery.getStatus'`）。

## 定时器与清理

脚本支持 `setTimeout`、`setInterval` 以及对应的 `clearTimeout`、`clearInterval`。如果脚本开启了定时器、传感器监听、录音或音频播放，记得在不需要或退出前主动停掉它们，避免浪费电量或占用硬件。

## 电脑端写代码补全

如果你在电脑编辑器（如 VS Code）里写脚本，可以下载 [脚本类型声明](../../types/runtime-api.d.ts) 和 [UI 类型声明](../../types/ui-api.d.ts) 放到项目目录里，就能获得自动提示和补全。
