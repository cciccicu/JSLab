# 读写与管理文件

如果想保存一整段可导出的文本，或者读写二进制数据，可以用 `system.files`。如果只是存计数、配置这类简单键值，用 [script.data 和 script.config](script-storage.md) 会省事得多。

## 文件路径怎么写

文件地址（`uri`）通常以 `internal://files/` 开头，例如 `internal://files/my-note.txt`，这个目录里的文件会持久保存。

注意：所有脚本共用 JSLab 的应用文件目录。给自己的文件取个专属名字或建个子目录，避免和别人的文件或 JSLab 自身文件撞名。

## 读写文本文件

下面演示写入一个文本文件，写完后再读出来：

```js
if (script.canUse('@system.file.writeText') && script.canUse('@system.file.readText')) {
  const uri = 'internal://files/my-jslab-note.txt';
  const failed = (message, code) => console.error('文件操作失败', code, message);
  system.files.writeText({
    uri,
    text: '今天完成了第一个脚本。',
    success: () => system.files.readText({
      uri,
      success: result => console.log(result.text),
      fail: failed
    }),
    fail: failed
  });
}
```

* `writeText` 必填 `uri` 和 `text`（默认 UTF-8，传 `append: true` 可追加到文件末尾）。
* `readText` 必填 `uri`，成功后在 `result.text` 里拿到文本内容（可用 `encoding` 指定编码）。

## 常用文件与目录操作

| 方法 | 常用参数 | 作用 |
| --- | --- | --- |
| `list` | `uri`（目录路径） | 列出目录内容，返回 `fileList`（含 `uri`、`length`、`lastModifiedTime`） |
| `get` | `uri`、可选 `recursive` | 获取文件信息（`type`、`length` 等） |
| `access` | `uri` | 检查文件是否存在（存在走 `success`，不存在走 `fail`） |
| `mkdir` | `uri`、可选 `recursive` | 创建目录（`recursive: true` 可自动建父目录） |
| `copy` / `move` | `srcUri`、`dstUri` | 复制或移动文件 |
| `delete` | `uri` | 删除单个文件 |
| `rmdir` | `uri`、可选 `recursive` | 删除目录（`recursive: true` 会删掉里面所有内容，务必限定在自己的目录内） |

## 读写二进制文件

* `writeArrayBuffer`：传入 `uri` 和 `buffer`（`Uint8Array`），可用 `position` 指定偏移或 `append: true` 追加。
* `readArrayBuffer`：传入 `uri`，可用 `position` 和 `length` 指定读取范围，成功回调里的 `buffer` 为 `Uint8Array`。大文件建议分段读取，避免占满手环内存。

官方参考：[小米文件存储文档](https://iot.mi.com/vela/quickapp/zh/features/data/file.html)。
