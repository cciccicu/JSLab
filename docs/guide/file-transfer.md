# 下载与上传文件

`system.download` 和 `system.upload` 通过设备原生网络与服务器互传文件。如果你想同步 JSLab 脚本本身，请直接用 [云空间](cloud-guide.md) 或 [同步器](sync-guide.md)。

## 下载文件（分“启动”和“等待完成”两步）

`download.start()` 成功后只返回一个任务 `token`，再把 `token` 交给 `download.wait()`，等下载真正结束才能拿到文件地址 `uri`：

```js
const supported = script.canUse('@system.request.download') &&
  script.canUse('@system.request.onDownloadComplete');

if (supported) {
  const failed = (message, code) => console.error('下载失败', code, message);
  system.download.start({
    url: 'https://example.com/note.txt',
    filename: 'note.txt',
    success: task => system.download.wait({
      token: task.token,
      success: result => console.log('下载完成，文件地址', result.uri),
      fail: failed
    }),
    fail: failed
  });
} else {
  console.log('当前设备不支持下载任务。');
}
```

下载下来的文件默认存在缓存目录。如果需要长期保留，下载完成后用 [文件接口](files.md) 把它复制或移动到 `internal://files/` 下。

## 上传本地文件

```js
if (script.canUse('@system.uploadtask.uploadFile')) {
  const task = system.upload.file({
    url: 'https://example.com/upload',
    filePath: 'internal://files/my-jslab-note.txt',
    name: 'file',
    timeout: 15000,
    success: response => console.log('上传响应', response.statusCode, response.data),
    fail: (message, code) => console.error('上传失败', code, message)
  });

  ui.render([
    ui.text('上传请求已发起，请查看日志。'),
    ui.button('取消上传', () => task.abort(), { id: 'cancel-upload' })
  ]);
}
```

常用参数：`url`（必填）、`filePath`（本地文件路径）、`name`（服务端接收的表单字段名），以及可选的 `header`、`formData`、`timeout`（毫秒）。

> 注意：上传成功回调里的 HTTP 状态码字段叫 `statusCode`，和 `system.http.request` 的 `code` 不同。

## 监听进度与取消上传

`upload.file()` 会返回一个任务对象 `task`：

* `task.onProgressUpdate(cb)`：监听上传进度，回调里包含 `progress`、`totalBytesSent`、`totalBytesExpectedToSend`。
* `task.offProgressUpdate(cb)`：取消进度监听（不传参数时移除全部监听）。
* `task.abort()`：中断正在进行的上传。

官方参考：[下载任务](https://iot.mi.com/vela/quickapp/zh/features/network/request.html) · [上传任务](https://iot.mi.com/vela/quickapp/zh/features/network/uploadtask.html)。
