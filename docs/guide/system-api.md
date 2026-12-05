# 设备接口使用说明

想让脚本读取手环信息、读写文件、联网或调用传感器，可以直接使用内置的 `system` 对象。你不需要写模块导入，也不用配置快应用权限清单，JSLab 已经把常用接口包装好了。

## 调用前先检查设备是否支持

不同型号的手环和手表硬件能力不同。调用接口前先用 `script.canUse()` 检查当前设备支不支持：参数填**小米原始接口名**，实际调用时则用 **JSLab 的 `system` 对象名**。

```js
if (script.canUse('@system.device.getInfo')) {
  system.device.getInfo({
    success: info => console.log('设备型号', info.model),
    fail: (message, code) => console.error('读取失败', code, message)
  });
} else {
  console.log('当前设备不支持读取设备信息。');
}
```

## 三种常见的返回方式

| 类型 | 怎么拿结果 | 常见例子 |
| --- | --- | --- |
| 一次性请求 | 传 `success(结果)` 和 `fail(信息, 错误码)` 回调 | 查设备信息、读写文件、发网络请求 |
| 持续监听 | 传 `callback(结果)`，每次变化都会触发 | 传感器、定位、网络状态变化 |
| 同步方法 | 直接返回结果，不需要回调 | 算摘要、Base64 编解码、获取配套端连接 |

部分一次性请求还支持 `complete`（无论成功失败都会执行）。

如果想用 `async` / `await` 来按顺序写回调式接口，可以自己包一层 `Promise`：

```js
async function main() {
  if (!script.canUse('@system.device.getInfo')) return;
  const info = await new Promise((resolve, reject) => {
    system.device.getInfo({
      success: resolve,
      fail: (message, code) => reject(new Error('读取失败：' + code + ' ' + message))
    });
  });
  console.log(info.model);
}

return main().catch(error => console.error(error.message));
```

## JSLab 名称与小米原始接口对照

| JSLab 写法 | `script.canUse()` 用的小米名 | 详细文档 |
| --- | --- | --- |
| `system.device` | `@system.device` | [设备信息与存储容量](device-info.md) |
| `system.files` | `@system.file` | [读写与管理文件](files.md) |
| `system.display` | `@system.brightness` | [屏幕、电量与振动](display-battery.md) |
| `system.battery` | `@system.battery` | [屏幕、电量与振动](display-battery.md) |
| `system.vibration` | `@system.vibrator` | [屏幕、电量与振动](display-battery.md) |
| `system.http.request` | `@system.fetch.fetch` | [网络请求与连接状态](http.md) |
| `system.network` | `@system.network` | [网络请求与连接状态](http.md) |
| `system.download.start` / `wait` | `@system.request.download` / `onDownloadComplete` | [下载与上传文件](file-transfer.md) |
| `system.upload.file` | `@system.uploadtask.uploadFile` | [下载与上传文件](file-transfer.md) |
| `system.companion` | `@system.interconnect` | [与配套应用通信](companion.md) |
| `system.sensors` | `@system.sensor` | [传感器与定位](sensors-location.md) |
| `system.location` | `@system.geolocation` | [传感器与定位](sensors-location.md) |
| `system.audio` | `@system.audio` | [音频播放与录音](media.md) |
| `system.recorder` | `@system.record` | [音频播放与录音](media.md) |
| `system.crypto` | `@system.crypto` | [摘要、编码与公共事件](crypto-events.md) |
| `system.events` | `@system.event` | [摘要、编码与公共事件](crypto-events.md) |

> 弹短提示优先用 `script.toast()`，存小数据优先用 `script.data` 和 `script.config`。

## 用完记得停止持续任务

传感器监听、定位、音频播放和录音在切到日志页后仍会继续运行。脚本不再需要时，务必调用对应的停止或取消方法，避免持续耗电或占用设备资源。
