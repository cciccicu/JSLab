# 与配套应用通信

`system.companion` 对应小米的 Interconnect 互联接口，用来让手环端与匹配的手机配套应用收发消息。如果你只是想同步脚本或开启网络桥接，直接看 [手机与 AstroBox 同步](sync-guide.md) 即可，不需要自己调这个接口。

## 获取连接并查询状态

```js
if (script.canUse('@system.interconnect.instance')) {
  const connection = system.companion.instance();
  connection.getReadyState({
    success: result => {
      console.log(result.status === 1 ? '配套端已连接' : '配套端未连接');
    },
    fail: (message, code) => console.error('查询连接失败', code, message)
  });
}
```

`instance()` 同步返回连接对象；`getReadyState()` 在 `success` 里返回 `status`（`1` 已连接，`2` 已断开）。

## 诊断与发送消息

| 方法 | 说明 |
| --- | --- |
| `connection.diagnosis({ timeout, success, fail })` | 诊断连接状态（默认超时 10000 毫秒），`status: 0` 表示正常 |
| `connection.send({ data, success, fail })` | 向对端发送消息对象 `data` |

## 共享连接的注意事项

* **在 JSLab 内运行时**：JSLab 自己也共用这个连接对象来做文件同步和网络桥接。如果你直接覆盖 `connection.onmessage`、`onopen`、`onclose` 或 `onerror`，会把 JSLab 原有的同步监听顶掉。
* **打包成独立应用后**：独立应用使用自己的包名和签名与手机端互联，手机端和手环端需要保持包名与签名匹配，见 [导出为独立应用](rpk-guide.md)。

官方参考：[小米设备通信文档](https://iot.mi.com/vela/quickapp/zh/features/network/interconnect.html)。
