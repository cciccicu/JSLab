# 音频播放与录音

`system.audio` 控制音频播放，`system.recorder` 负责录音。不是所有手环都带扬声器或麦克风，调用前先检查设备支持，用完记得停止并清理回调。

## 播放音频

先给 `system.audio.src` 填好音频路径，再调用 `system.audio.play()`（需要提前准备好本地音频文件）：

```js
if (script.canUse('@system.audio.play') && script.canUse('@system.audio.stop')) {
  system.audio.src = 'internal://files/sample.wav';
  system.audio.loop = false;
  system.audio.onerror = error => console.error('播放失败', error);

  ui.render([
    ui.button('播放', () => system.audio.play(), { id: 'play-audio' }),
    ui.button('停止并释放回调', () => {
      system.audio.stop();
      system.audio.onerror = null;
    }, { id: 'stop-audio' })
  ]);
} else {
  console.log('当前设备不支持音频播放。');
}
```

常用属性与方法：`play()`、`pause()`、`stop()`、`getPlayState({ success, fail })`，以及 `src`、`currentTime`（秒）、`duration`（秒）、`autoplay`、`loop`、`muted`、`volume`（0–1）。事件回调支持 `onplay`、`onpause`、`onstop`、`onended`、`onerror`，脚本结束时请置为 `null`。

## 录音

下面演示录制最长 5 秒的音频，并把结果路径打印出来：

```js
if (script.canUse('@system.record.start') && script.canUse('@system.record.stop')) {
  system.recorder.start({
    duration: 5000,
    sampleRate: 8000,
    numberOfChannels: 1,
    format: 'wav',
    success: result => console.log('录音文件', result.uri),
    fail: (message, code) => console.error('录音失败', code, message)
  });
  ui.render([
    ui.text('正在录音，最长 5 秒。'),
    ui.button('提前停止', () => system.recorder.stop(), { id: 'stop-recording' })
  ]);
} else {
  console.log('当前设备不支持录音。');
}
```

* `duration` 单位为毫秒，建议一定设置上限（填 `0` 会一直录到手动停止）。
* `format` 支持 `'pcm'`、`'opus'`、`'wav'`。录音文件默认在缓存目录，要长期保存请用 [文件接口](files.md) 转移。
* 如果需要边录边拿原始音频帧，可以传 `frameSize` 并监听 `system.recorder.onframerecorded`（回调包含 `frameBuffer` 和 `isLastFrame`，帧模式下 `success` 不返回文件 `uri`）。结束时同样要停止录音并清空回调。

官方参考：[音频](https://iot.mi.com/vela/quickapp/zh/features/other/audio.html) · [录音](https://iot.mi.com/vela/quickapp/zh/features/system/record.html)。
