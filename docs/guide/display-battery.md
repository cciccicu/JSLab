# 屏幕、电量与振动

这一页汇总三个常用的硬件控制对象：`system.display`（屏幕亮度与常亮）、`system.battery`（电量）和 `system.vibration`（振动）。

## 控制屏幕亮度与常亮

```js
if (script.canUse('@system.brightness.getValue')) {
  system.display.getValue({
    success: result => console.log('当前亮度', result.value),
    fail: (message, code) => console.error('读取亮度失败', code, message)
  });
}
```

| 方法 | 说明 |
| --- | --- |
| `getValue` / `setValue` | 读取或设置亮度（`value` 为 0–255 的整数） |
| `getMode` / `setMode` | 读取或设置亮度模式（`mode: 0` 手动，`1` 自动） |
| `setKeepScreenOn` | 传 `{ keepScreenOn: true }` 开启常亮，`false` 解除 |

修改亮度或开启常亮前，最好由用户主动触发；功能用完后记得恢复原亮度或解除常亮，避免白白耗电。

## 读取电量

部分设备不支持脚本读取电量，调用前务必检查 `script.canUse()`：

```js
if (script.canUse('@system.battery.getStatus')) {
  system.battery.getStatus({
    success: result => {
      console.log('电量', Math.round(result.level * 100) + '%');
      console.log(result.charging ? '正在充电' : '未在充电');
    },
    fail: (message, code) => console.error('读取电量失败', code, message)
  });
} else {
  console.log('当前设备不支持读取电量。');
}
```

`level` 是 0 到 1 之间的小数（乘以 100 就是百分比），`charging` 表示是否正在充电。

## 振动反馈

```js
if (script.canUse('@system.vibrator.vibrate')) {
  system.vibration.vibrate({ mode: 'short' });
}
```

`mode` 支持 `'short'`（短振）或 `'long'`（长振）。适合在点击按钮或倒计时结束时提醒，不要放进频繁执行的回调里。

官方参考：[屏幕亮度](https://iot.mi.com/vela/quickapp/zh/features/system/brightness.html) · [电量](https://iot.mi.com/vela/quickapp/zh/features/system/battery.html) · [振动](https://iot.mi.com/vela/quickapp/zh/features/system/vibrator.html)。
