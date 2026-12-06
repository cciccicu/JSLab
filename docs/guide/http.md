# 网络请求与连接状态

`system.http.request()` 用来发 HTTP 请求（兼容小米的 `fetch.fetch()` 接口），`system.network` 用来查看当前网络类型。

在 JSLab 内运行脚本时，`system.http.request()` 会自动跟随 **设置 > 传输方式**：选 `fetch` 直连时走设备原生网络，选 `JSLabSync` 网络桥接时经配套端转发（`responseType` 为 `file` 或 `arraybuffer` 时仍走原生 `fetch`）。新版配套端（Android 同步器 1.0.3+ / AstroBox 插件 2.0.4+）支持任意合法 HTTP 方法、自定义请求头（含 `Cookie` 等）与完整响应头透传，单次请求与响应文本上限为 4 MiB。独立打包的 RPK 则始终使用设备原生网络。

## 发送 GET 请求

把下面示例里的 `example.com` 换成你实际要请求的接口地址：

```js
if (script.canUse('@system.fetch.fetch')) {
  system.http.request({
    url: 'https://example.com/api/status',
    method: 'GET',
    responseType: 'json',
    success: response => {
      if (response.code < 200 || response.code >= 300) {
        console.error('服务器返回异常状态', response.code);
        return;
      }
      console.log('结果', response.data);
    },
    fail: (message, code) => console.error('请求失败', code, message)
  });
}
```

收到响应后，先检查 HTTP 状态码 `response.code`（200–299 通常表示成功），再读取 `response.data`。断网或超时会进入 `fail`。

## 发送 POST（JSON）请求

提交 JSON 数据时，用 `JSON.stringify()` 把对象转成字符串，并在 `header` 里写上 `Content-Type`：

```js
if (script.canUse('@system.fetch.fetch')) {
  system.http.request({
    url: 'https://example.com/api/counter',
    method: 'POST',
    header: { 'Content-Type': 'application/json' },
    data: JSON.stringify({ count: 3 }),
    responseType: 'json',
    success: response => console.log('HTTP 状态', response.code, response.data),
    fail: (message, code) => console.error('提交失败', code, message)
  });
}
```

## 常用参数与返回字段

| 参数 | 说明 |
| --- | --- |
| `url` | 完整请求地址（必填） |
| `method` | 请求方式，默认 `'GET'`，也支持 `'POST'`、`'PUT'`、`'DELETE'` 等 |
| `header` | 请求头对象（注意是**单数** `header`） |
| `data` | 发送的数据（字符串、对象或 ArrayBuffer） |
| `responseType` | 期望返回格式：`'text'`、`'json'`、`'file'` 或 `'arraybuffer'` |
| `success` / `fail` / `complete` | 成功、失败与结束回调 |

成功回调对象包含 `code`（状态码）、`data`（响应内容）和 `headers`（响应头，注意是**复数** `headers`）。当 `responseType` 为 `'file'` 时，`data` 是一个临时文件路径。

## 查询或监听网络类型

* `system.network.getType({ success, fail })`：在 `success` 里拿到 `{ type }`（常见值有 `'wifi'`、`'bluetooth'`、`'none'` 等）。
* `system.network.subscribe({ callback, fail })`：网络切换时触发 `callback`，不用时调用 `system.network.unsubscribe()` 取消监听。

官方参考：[数据请求](https://iot.mi.com/vela/quickapp/zh/features/network/fetch.html) · [网络信息](https://iot.mi.com/vela/quickapp/zh/features/system/network.html)。
