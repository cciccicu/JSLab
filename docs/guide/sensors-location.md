# 传感器与定位

`system.sensors` 用来读取加速度、气压和罗盘等传感器，`system.location` 用来获取当前位置。不同型号支持的硬件差异较大，调用前务必用 `script.canUse()` 检查，并且**用完一定要取消订阅**。

## 读取传感器

传感器都是持续推送数据的，下面示例演示读取一次加速度后立刻停止监听：

```js
if (script.canUse('@system.sensor.subscribeAccelerometer') &&
    script.canUse('@system.sensor.unsubscribeAccelerometer')) {
  system.sensors.subscribeAccelerometer({
    interval: 'normal',
    callback: value => {
      system.sensors.unsubscribeAccelerometer();
      console.log('加速度', value.x, value.y, value.z);
    },
    fail: (message, code) => console.error('订阅失败', code, message)
  });
}
```

`interval` 可选 `'normal'`、`'ui'`、`'game'`（频率依次升高），普通展示用 `'normal'` 就够了。

| 开始监听 | 回调常用字段 | 停止监听 |
| --- | --- | --- |
| `subscribeAccelerometer` | `x`、`y`、`z` | `unsubscribeAccelerometer()` |
| `subscribePressure` | `pressure`（气压，单位 hPa） | `unsubscribePressure()` |
| `subscribeCompass` | `direction`（弧度，北约 0、南约 π）、`accuracy` | `unsubscribeCompass()` |

## 获取位置与持续定位

```js
if (script.canUse('@system.geolocation.getLocation')) {
  system.location.getLocation({
    timeout: 15000,
    success: position => console.log('位置', position.latitude, position.longitude),
    fail: (message, code) => console.error('定位失败', code, message)
  });
} else {
  console.log('当前设备不支持定位接口。');
}
```

* `getLocation()` 的 `timeout` 单位是毫秒（默认 30000），成功回调包含经纬度 `latitude`、`longitude`，部分设备还提供 `altitude`、`speed`、`accuracy`。
* 持续监听位置用 `system.location.subscribe({ callback, fail })`，结束时调用 `system.location.unsubscribe()`。

传感器回调触发很快，不要在每次回调里刷整个界面、打印长日志或写存储——先存到普通变量里，每隔一两百毫秒或按需再刷新。

官方参考：[传感器](https://iot.mi.com/vela/quickapp/zh/features/system/sensor.html) · [地理位置](https://iot.mi.com/vela/quickapp/zh/features/system/geolocation.html)。
