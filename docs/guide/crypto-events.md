# 摘要、编码与公共事件

`system.crypto` 负责哈希摘要、Base64 编解码和加解密，`system.events` 用来订阅或发送应用间的公共事件。

## 计算摘要与 Base64 编解码

`hashDigest`、`btoa`、`atob` 都是**同步方法**，直接返回字符串：

```js
if (script.canUse('@system.crypto.hashDigest')) {
  const digest = system.crypto.hashDigest({ data: 'hello', algo: 'SHA256' });
  console.log('摘要', digest);
}
```

```js
if (script.canUse('@system.crypto.btoa') && script.canUse('@system.crypto.atob')) {
  const encoded = system.crypto.btoa('hello');
  console.log(encoded);
  console.log(system.crypto.atob(encoded));
}
```

* `hashDigest` 支持 `data`（字符串或 `Uint8Array`）或 `uri`（文件路径），`algo` 默认 `'SHA256'`，也支持 `'MD5'`、`'SHA1'`、`'SHA512'`。
* `btoa` / `atob` 处理的是单字节字符串，直接编解码中文前需先转成 UTF-8 字节；Base64 不是加密，敏感内容请使用加解密接口。
* 异步密码接口（通过 `success` / `fail` 回调返回）：`hmacDigest`（HMAC 摘要）、`sign` / `verify`（签名与验签）、`encrypt` / `decrypt`（RSA / AES 加解密）。详细参数见下方官方文档。

## 订阅与发送公共事件

`system.events.subscribe()` 会返回一个数字 ID（失败时返回 `undefined`）。**数字 `0` 也可能是有效 ID**，所以要用 `id !== undefined` 判断是否成功，并在不用时用这个 ID 取消订阅：

```js
if (script.canUse('@system.event.subscribe') && script.canUse('@system.event.unsubscribe')) {
  const subscriptionId = system.events.subscribe({
    eventName: 'usual.event.BATTERY_CHANGED',
    callback: event => console.log('电量事件', event.params)
  });

  if (subscriptionId !== undefined) {
    ui.render([
      ui.text('正在监听电量变化。'),
      ui.button('停止监听', () => {
        system.events.unsubscribe({ id: subscriptionId });
        script.toast('已停止监听');
      }, { id: 'stop-events' })
    ]);
  } else {
    console.error('事件订阅未成功。');
  }
}
```

发送自定义事件用 `system.events.publish({ eventName, params })`。请给自己定义的事件名加专属前缀，不要占用系统保留的 `usual.event.*`。

官方参考：[密码算法](https://iot.mi.com/vela/quickapp/zh/features/security/crypto.html) · [公共事件](https://iot.mi.com/vela/quickapp/zh/features/system/event.html)。
