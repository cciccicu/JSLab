# 设备信息与存储容量

`system.device` 用来查询手环型号、屏幕尺寸和剩余存储空间。

## 读取设备信息

```js
if (script.canUse('@system.device.getInfo')) {
  system.device.getInfo({
    success: info => {
      console.log('型号', info.model);
      console.log('屏幕', info.screenWidth, info.screenHeight);
      console.log('系统', info.osVersionName);
    },
    fail: (message, code) => console.error('读取失败', code, message)
  });
}
```

常用返回字段（部分字段仅在较新系统上提供，读取前建议判空）：

| 字段 | 说明 |
| --- | --- |
| `brand`、`manufacturer`、`model`、`product` | 品牌、厂商、型号与产品代号 |
| `osType`、`osVersionName`、`osVersionCode` | 系统类型和版本 |
| `platformVersionName`、`platformVersionCode`、`APILevel` | 平台版本与接口级别 |
| `language`、`region` | 系统语言和地区 |
| `screenWidth`、`screenHeight`、`screenShape`、`deviceType` | 屏幕宽高、形状与设备类型 |

> 如果只是为了给 UI 排版算宽度，不要用 `screenWidth`，直接用已经扣掉安全边距的 `ui.getWidth()`，见 [页面布局与屏幕适配](ui-layout.md)。

## 查询存储空间

`getTotalStorage()` 和 `getAvailableStorage()` 分别返回总空间和剩余空间（单位为字节）：

```js
if (script.canUse('@system.device.getAvailableStorage')) {
  system.device.getAvailableStorage({
    success: result => {
      const mib = result.availableStorage / 1024 / 1024;
      console.log('可用空间约', mib.toFixed(1), 'MiB');
    },
    fail: (message, code) => console.error('读取容量失败', code, message)
  });
}
```

## 其他常用方法

* `getDeviceId()` / `getSerial()`：分别读取 `deviceId` 和 `serial`。受设备授权限制，普通脚本通常用不到，也不要打印到公开日志或分享出去。
* 如果只需要语言和地区，直接同步调用 `script.locale()` 即可，比请求整份设备信息更轻快。

官方参考：[小米设备信息文档](https://iot.mi.com/vela/quickapp/zh/features/basic/device.html)。
