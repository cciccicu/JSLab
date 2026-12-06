function method(id, name, description, example, note) {
  return { id, name, description, example: example || '', note: note || '' };
}

function document(id, title, summary, intro, methods, note) {
  return { id, type: 'document', title, summary, intro, methods, note: note || '' };
}

function directory(id, title, summary, items) {
  return { id, type: 'directory', title, summary, items };
}

const START = [
  document('guide-home', '认识首页', '脚本列表、底部入口与设置', '首页显示保存在本机的本地脚本。点一下选中，再点一次取消选中，底部按钮会随选中状态切换。', [
    method('home-browse', '未选中文件时', '底部从左到右依次是：JS 市场、云空间、新建脚本。点右上角更多按钮进入设置。'),
    method('home-selected', '选中文件后', '底部从左到右依次是：运行、上传到云空间、编辑、删除。直接点运行会执行上次保存的代码。'),
    method('home-offline', '离线也能用', '本地新建、编辑和运行脚本完全不需要登录或激活云空间。')
  ]),
  document('guide-start', '新建与运行', '从创建脚本到看到结果', '首页未选中文件时点右下角“新建脚本”，填好文件名并选模板（没写 .js 会自动补上），随后进入编辑器。', [
    method('start-editor', '编辑与保存', '点代码区域调出输入法，收起键盘后可点底部“保存”或“运行”。点运行不会自动保存，改完记得点保存。'),
    method('start-console', '打印日志', '只需要看结果或排错时，用 console.log() 输出到日志页即可，不用画界面。', "console.log('你好，JSLab!')"),
    method('start-ui', '显示界面', '调用 ui.render() 就能在屏幕上显示文字和按钮，也可以同时打印日志。', "console.log('已启动')\nui.render([ui.heading('Hello')])")
  ]),
  document('guide-runtime', '界面与日志', '切视图、重载与退出', '界面页和日志页属于同一次运行，来回切换不会让脚本重新开始。', [
    method('runtime-views', '来回切换', '在界面页按返回会切到日志页；轻点日志区域又能回到界面。在日志页再按一次返回才会退出运行。'),
    method('runtime-reload', '重新运行与退出', '点右上角重载按钮或调用 script.reload()，会用本次打开的代码重新运行；script.exit() 直接离开运行页。', 'script.reload()')
  ])
];

const WATCH_GUIDE = [
  document('guide-files', '管理本地脚本', '备份、另存为与删除', '本地脚本只存在当前手环上，和云空间、JS 市场里的文件互相独立，不会自动同步。', [
    method('files-copy', '另存为副本', '在编辑器右上角菜单选“另存为”，输入新文件名即可留一份备份。新文件拥有独立的数据和配置。'),
    method('files-backup', '备份与重命名', '可上传到云空间，或用 Android 同步器、AstroBox 插件导出到手机和电脑。重命名需在同步器里完成，会自动迁移脚本数据。'),
    method('files-remove', '删除脚本', '首页选中文件后点删除并确认。删除会同时清空该脚本的数据和配置，重要脚本请先备份。')
  ]),
  document('guide-editor', '编辑器与设置', '字号、高亮、大文件与清数据', '点代码区打开输入法；按返回会先收起键盘或光标控制，再询问是否离开编辑器。', [
    method('editor-style', '字号与语法高亮', '在“设置 > 编辑器设置”可调字号；进入“语法高亮”可开关着色、换配色或调整阈值。阈值只控制着色范围，不限制脚本长度。'),
    method('editor-large', '编辑较大脚本', '打开超过 48 KiB 的脚本时会弹窗提醒，点“继续编辑”即可打开。长代码建议在手机或电脑上改好再传回手环。'),
    method('editor-reset', '清除数据或配置', '编辑器右上角菜单可分别清空当前脚本的 script.data 和 script.config，确认后生效，不会改动代码。')
  ]),
  document('guide-troubleshooting', '常见问题排查', '没保存、连不上网或报错', '脚本报错时，先从界面按返回看日志页的红字提示。', [
    method('trouble-save', '改了代码但还是旧的', '运行不会自动保存，编辑器里改完要点保存；网页或同步器改完后，需要主动下载或保存到设备。'),
    method('trouble-network', '云端或市场连不上', '到“设置 > 传输方式”核对直连或网络桥接。用桥接时要保持手机配套端开着且已连接；社区版还需核对服务器地址。'),
    method('trouble-pair', '配对或授权失败', '配对码过期重新生成即可。网页点确认后，要等手环显示“配对成功”再离开；撤销授权或换服后需重新配对。'),
    method('trouble-api', '接口或组件不可用', '部分新组件需要更新设备端，硬件接口因型号而异。调用系统接口前先用 script.canUse() 检查，并写好 fail 回调。')
  ])
];

const CLOUD = document('guide-cloud', '云账户与云空间', '配对、激活与上传下载', '云空间用来在网页和手环之间存脚本、传脚本。本地写脚本不需要配对或激活。', [
  method('cloud-pair', '配对设备', '进入“设置 > 云账户”，点击“生成配对二维码”，手机扫码登录并确认，也可以在网页“设备管理”输入 8 位配对码。等手环提示成功即完成。'),
  method('cloud-activate', '激活与余额', '在网页云空间的“充值与激活”兑换激活码，回手环云账户页刷新即可看到状态和余额。逛市场、下载和已配对设备的发布不需要激活。'),
  method('cloud-files', '上传与下载', '首页选中脚本点底部上传可传到云端；点首页云朵进云空间可下载到本地。两边不会自动同步，覆盖前先确认保留哪份。'),
  method('cloud-server', '社区版切换服务器', '社区版可在首次联网或“设置 > 云账户”选择官方或第三方服务器。换服后需重新配对，文件和额度不跨服迁移。')
]);

const COMPANION_GUIDE = document('guide-sync', '手机与 AstroBox 同步', '大屏写代码、管数据与网络桥接', 'Android 同步器和 AstroBox 的 JSLab Sync 插件可以直接读写手环上的脚本，不需要激活云空间。', [
  method('sync-connect', '建立连接', '先在小米运动健康或 AstroBox 里连上手环，再打开 JSLab 与配套端。连不上时保持手环 JSLab 在前台，点配套端的重试或刷新。'),
  method('sync-files', '编辑与备份', '在配套端打开、修改或导入脚本后，点保存写回设备。导出可留备份，重命名会自动带上脚本数据。'),
  method('sync-storage', '编辑脚本数据', '新版同步器支持直接查看、编辑和导出 JSON 格式的 script.data 与 script.config。若提示数据已变化，先导出修改再重新读取合并。'),
  method('sync-network', '网络桥接', '在“设置 > 传输方式”可选 fetch 直连或 JSLabSync 网络桥接。开启桥接后，JSLab 云服务和脚本里的普通 system.http 请求都会经配套端转发。')
]);

const AI_GUIDE = document('guide-ai', 'AI 生成与改写', '用中文描述需求生成脚本', '需先配对设备、在网页激活 AI 并保证额度充足，然后在编辑器右上角菜单选“AI 生成”。', [
  method('ai-mode', '新建与改写', '“新建”按需求从头写；“改写”会带上当前编辑器里的代码一起修改。结果会直接填入编辑器，动手前记得保存原代码。'),
  method('ai-prompt', '怎么描述更准', '说清用途、有哪些按钮、界面显示什么、要不要存数据或联网。例如：做一个离线喝水计数器，有加一杯和清零按钮，关闭后记住次数。'),
  method('ai-review', '检查后再保存', '生成完先看一遍代码并实际运行测试，没问题再点保存。费用按用量从 JSLab 额度扣除；服务端及上游可能留存需求与生成代码用于合规与调优，勿填密码或密钥。')
]);

const MARKET_GUIDE = document('guide-market', 'JS 市场', '下载、点赞与发布作品', '浏览和下载市场脚本无需登录或激活；点赞和发布需要手环先完成设备配对。', [
  method('market-download', '下载作品', '点进作品查看说明和代码，确认文件名后下载到本地，再去首页运行。本地已有同名文件会先询问是否覆盖。'),
  method('market-like', '点赞与收藏', '配对后可在详情页右上角点赞，再点一次取消。网页和手环共用同一账号的点赞状态。'),
  method('market-publish', '发布本地脚本', '打开市场点右上角上传，选本地脚本、填名称说明和适配设备即可提交审核，无需先传云空间。审核通过后公开。'),
  method('market-update', '更新或撤下', '市场存的是独立副本。改本地或云文件不会更新市场，需到网页“我的发布”里修改重提或删除条目。')
]);

const EXPORT_GUIDE = document('guide-rpk', '导出独立应用', '在网页把脚本打包为 RPK', '独立应用可直接从手环应用列表启动，不用先装或打开 JSLab。打包在网页云空间完成，需要已激活且额度充足。', [
  method('rpk-prepare', '准备代码', '先在手环测通脚本，再把最终代码上传到云空间，或在网页“打包脚本”里直接粘贴。'),
  method('rpk-export', '填写信息并导出', '在网页选择目标设备，填应用名、包名、版本和作者，按需设图标和签名，打包后下载 .rpk 安装即可。'),
  method('rpk-sign', '保管签名与数据', '首次在线生成的签名 ZIP 请务必下载保存，以后更新同一应用要继续用它。独立应用的数据和 JSLab 互不互通。')
]);

const SCRIPT_CORE = [
  document('api-script-core', '脚本基础与日志', '内置对象、异步写法、日志与控制', '脚本无需 import 或 require，内置了 console、script、dialog、ui、system 五个对象，直接使用即可。', [
    method('script-async', '异步写法', '需要等待对话框或存储结果时，把代码放进 async function main()，并在末尾写 return main()。', "async function main() {\n  const n = await script.data.get('n', 0)\n  console.log(n)\n}\nreturn main()"),
    method('console-output', 'console 打印与清空', 'log / info / warn / error 按级别输出到日志页，console.clear() 清空日志（最多保留最近 64 条）。', "console.log('结果', 42)"),
    method('script-info', 'script.name 与 locale()', 'script.name 返回当前文件名；script.locale() 返回设备的语言和地区。', 'console.log(script.name, script.locale())'),
    method('script-capability', 'script.canUse(能力名)', '检查当前手环是否支持某项系统接口，参数填小米原始接口名。', "if (script.canUse('@system.battery.getStatus')) {\n  console.log('支持读电量')\n}"),
    method('script-toast', 'script.toast(文字, 时长)', '底部弹出简短提示，时长可选 1500 至 10000 毫秒。', "script.toast('已保存')"),
    method('script-control', 'reload() 与 exit()', 'script.reload() 重新运行本次代码；script.exit() 离开运行页。退出前记得停掉传感器、音频等任务。', 'script.exit()')
  ]),
  document('api-script-data', '保存数据与设置', 'script.data 与 script.config', '普通变量退出就清空；用 script.data 存记录，用 script.config 存偏好设置。这些方法都是异步的，需放在 async 函数里配合 await 使用。', [
    method('script-store-get', 'get(key, 默认值)', '读取已保存的值，还没存过时返回默认值。', "async function main() {\n  const n = await script.data.get('count', 0)\n  console.log(n)\n}\nreturn main()"),
    method('script-store-set', 'set(key, 值)', '保存文字、数字、布尔值、数组或普通对象（写在 async 函数内）。', "await script.config.set('unit', 'metric')"),
    method('script-store-manage', 'delete / clear / all', '删除单项、清空全部，或一次读出所有键值（写在 async 函数内）。', "await script.data.delete('count')")
  ], '数据按脚本文件名独立保存。编辑器菜单可分别清除数据和配置；删脚本会一并清空它们。'),
  document('api-dialog', '对话框与用户输入', '提示、确认、输入与选择', '对话框会等用户点完按钮再返回 { action, value }，需放在 async 函数里用 await 调用。先判断 action === "confirm"，不要直接判 value，免得 0 或空串被当成取消。', [
    method('dialog-alert', 'dialog.alert', '弹出提示信息和确认按钮。', "async function main() {\n  await dialog.alert({ title: '完成', message: '已保存' })\n}\nreturn main()"),
    method('dialog-confirm', 'dialog.confirm', '确认框；传 secondaryText 可增加第三个按钮（返回 action: "secondary"）。', "const r = await dialog.confirm({ title: '确认清零？' })\nif (r.action === 'confirm') console.log('已清零')"),
    method('dialog-text', 'dialog.text', '输入文字，可设初始值 value、placeholder、required、maxLength（默认 64）。', "const r = await dialog.text({ title: '名字', required: true })\nif (r.action === 'confirm') console.log(r.value)"),
    method('dialog-number', 'dialog.number', '输入数字，可用 min、max 限范围，decimals 设小数位（0 为整数）。', "await dialog.number({ title: '温度', min: -20, max: 50, decimals: 1 })"),
    method('dialog-select', 'dialog.select', '单选或多选列表（最多 100 项），加 multiple: true 可多选。', "await dialog.select({ items: [\n  { label: '5 分钟', value: 5 },\n  { label: '10 分钟', value: 10 }\n] })")
  ], '以上后四段代码需写在 async function main() 内。同一时间只能开一个对话框；取消时 action 为 cancel、value 为 null。')
];

const UI_API = [
  document('api-ui-runtime', '界面入门与状态更新', '显示界面、signal 刷新与顶栏', '把组件数组传给 ui.render() 就能画界面；把会变化的数据放进 ui.signal()，界面会自动更新。', [
    method('ui-render', 'ui.render(组件 | 函数)', '传组件数组显示静态页；传 () => [...] 函数，数据变化时自动重画。', "const count = ui.signal(0)\nui.render(() => [\n  ui.text('次数：' + count.get(), { lines: 1 }),\n  ui.button('加一', () => count.update(n => n + 1))\n])"),
    method('ui-signal', 'ui.signal(初始值)', 'get() 读取，set() 或 update() 修改。如果存的是对象，更新时要返回新对象才会触发刷新。', "const s = ui.signal({ n: 0 })\ns.update(old => ({ n: old.n + 1 }))"),
    method('ui-refresh', 'ui.refresh()', '改了普通变量而不是 signal 时，手动调用它刷新界面。', 'ui.refresh()'),
    method('ui-page', '顶栏、日志与滚动', 'setTitle 改标题，showHeader(false) 隐藏顶栏，hide/show 切日志，scrollTop/scrollBottom/scrollTo 控制滚动。', "ui.setTitle('设置')\nui.showHeader(false)")
  ], '渲染函数 () => [...] 里只负责返回组件，不要在里面改 signal、发网络请求或开定时器。'),
  document('api-ui-layout', '页面布局与屏幕适配', '竖排、横排、叠放与屏幕宽度', '用 column 竖排、row 横排，需要精确坐标叠放时用 stack。', [
    method('ui-column', 'ui.column(子项, 选项)', '从上到下排列，可设 gap、padding、background 和 radius 做卡片。', "ui.column([\n  ui.heading('标题'),\n  ui.text('内容')\n], { gap: 8, padding: 12, background: '#24262a', radius: 16 })"),
    method('ui-row', 'ui.row(子项, 选项)', '从左到右排列，不会自动换行。想平分宽度请省略 width，或用 flex 设比例。', "ui.row([\n  ui.button('1 份', () => {}, { flex: 1 }),\n  ui.button('2 份', () => {}, { flex: 2 })\n], { gap: 8 })"),
    method('ui-stack', 'ui.stack(子项, 选项)', '用 x、y 相对容器左上角自由定位，靠后的组件会盖在前面的上面。', "ui.stack([\n  ui.text('进度', { width: 180, lines: 1 }),\n  ui.text('3/7', { x: 190, y: 0, width: 80, lines: 1 })\n], { height: 48 })"),
    method('ui-width', 'ui.getWidth() 适配屏幕', '返回扣除安全边距后的内容宽（Pro 324px，RW 372px）。嵌套容器需再减去父级 padding 和 gap。', 'const w = ui.getWidth()')
  ], '横排两项不要各写 width: "50%" 再加 gap，会超宽；直接省略 width 或用 flex。'),
  document('api-ui-controls', '文字、按钮与输入控件', 'heading、button、switch 与 slider', '颜色和尺寸都写在组件最后一个参数 options 里。需要增删或重排的组件，建议设全页唯一的 id。', [
    method('ui-text', 'heading / text', '标题与正文。常用 size（16–36）、color、bold、align、lines（超出自动省略）。', "ui.text('正文', { size: 20, color: '#ffffff', lines: 2 })"),
    method('ui-button', 'button / buttonRow', '按钮支持 tone（primary/neutral/danger）、background、color、disabled；buttonRow 可横排一组短按钮。', "ui.button('保存', () => script.toast('已保存'), {\n  id: 'save', tone: 'primary'\n})"),
    method('ui-switch', 'ui.switch(标题, 状态, 回调)', '开关回调收到 true/false，可设 detail、accent、thumbColor。建议独占一行。', "ui.switch('提醒', true, v => console.log(v), { id: 'sw' })"),
    method('ui-slider', 'ui.slider(标题, 值, 回调)', '滑块回调收到数字，可设 min、max、step、accent、trackColor。建议独占一行。', "ui.slider('目标', 50, v => console.log(v), {\n  id: 'sl', min: 10, max: 100, step: 10\n})")
  ]),
  document('api-ui-display', '进度、网格、二维码与事件', '展示组件与点击、长按、触摸', '用来展示进度、多列卡片、二维码，或给普通组件绑定触摸交互。', [
    method('ui-progress-grid', 'progress / grid', 'progress 传 0–100 百分比；grid 支持 2–4 列，可设 cellHeight 和 gap。', "ui.progress('下载', 68, { accent: '#0d6eff' })\nui.grid([{ text: 'A' }, { text: 'B' }], { columns: 2 })"),
    method('ui-qr-divider', 'qrcode / divider / spacer', 'qrcode 尺寸 96–288px，建议黑白对比和短网址；divider 画分隔线，spacer 留纵向空白。', "ui.qrcode('https://ccicc.icu', { size: 180 })\nui.spacer(12)"),
    method('ui-touch-events', '点击、长按与触摸', '文字、图片、画布等组件均可在选项里写 onClick、onLongPress、onTouchStart/Move/End；布局容器和 spacer 不触发。', "ui.render(ui.text('轻点或长按', {\n  onClick: () => script.toast('点击'),\n  onLongPress: () => script.toast('长按')\n}))", '网格格子和按钮行的事件写在各自子项里；按钮同时设 onPress 和 onClick 时优先执行 onPress。')
  ], '单页建议控制在约 40 个组件、4 层以内嵌套、最多 2 个二维码，保持流畅。'),
  document('api-ui-images', '显示图片', '本地路径、网址与 Base64 图标', '用 ui.image(source, options) 显示图片。小图标可直接用 Base64 文字写进脚本。', [
    method('ui-image', 'Base64 小图标示例', '传纯 Base64 编码时需写 format（png/jpg/jpeg）；带 data:image/... 前缀时不用写。', "const png =\n  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB' +\n  'CAYAAAAfFcSJAAAADUlEQVR4AWP438DwHwAGgAJ/' +\n  '4jyYEwAAAABJRU5ErkJggg=='\nui.render(ui.image(png, {\n  format: 'png', width: 32, height: 32\n}))"),
    method('ui-image-source', '本地与网络图片', '把 source 换成 internal://files/... 或网络地址即可，无需 format。'),
    method('ui-image-size', '尺寸与缩放 fit', 'width 支持像素或百分比，height 用像素。fit 默认 contain（完整显示），还可选 cover、none、scale-down。')
  ]),
  document('api-ui-canvas', '绘制画布', '画图形、提交显示与读写像素', '用 ui.canvas() 绘制简单图形和像素。在渲染函数外创建一次并复用。', [
    method('ui-canvas', '创建、绘图与提交', '先在内存里画，await submit() 写入成功后再调用 ui.refresh() 显示。', "const c = ui.canvas({ pixelWidth: 160, pixelHeight: 96, width: '100%' })\nui.render(c)\nc.clear('#181818')\nc.rect(20, 20, 80, 50, { color: '#ff6600' })\nreturn c.submit().then(() => ui.refresh())"),
    method('ui-canvas-shapes', 'clear / rect / circle / line', '坐标从左上角开始。options 支持 color、lineWidth；rect 和 circle 默认实心，fill: false 只画边框。'),
    method('ui-canvas-size', '像素尺寸与显示尺寸', 'pixelWidth/pixelHeight 是绘图分辨率（创建后只读）；width/height 控制显示大小，改完直接 ui.refresh() 即可。'),
    method('ui-canvas-pixel', 'setPixel / getPixel', 'getPixel 返回 [r,g,b,a]（0–255 整数），setPixel 可直接传该数组或颜色字符串。', "const c = ui.canvas({ pixelWidth: 16, pixelHeight: 16, width: 160 })\nc.setPixel(4, 4, [255, 128, 0, 255])\nc.setPixel(5, 4, c.getPixel(4, 4))\nui.render(c)\nreturn c.submit().then(() => ui.refresh())", '不要用展开或 Object.assign 复制画布对象；越界读取像素会报错。')
  ])
];

const SYSTEM_API = [
  document('system-overview', '调用设备接口之前', '能力检查、回调与资源清理', 'JSLab 通过 system 提供手环硬件接口，不需要导入模块。调用前建议先检查设备是否支持。', [
    method('system-check', '先查 script.canUse()', '检查能力用小米原始接口名（如 @system.file.readText），实际调用用 JSLab 的 system 对象（如 system.files.readText）。'),
    method('system-callback', '三种返回方式', '一次性请求用 success/fail；持续监听用 callback；摘要、Base64 等同步方法直接返回值。'),
    method('system-cleanup', '用完停掉持续任务', '传感器、定位、录音和音频在切日志后仍会运行，不再需要时请主动取消或停止。'),
    method('system-native-network', '脚本联网与传输方式', 'system.http 会跟随“设置 > 传输方式”自动选择原生 fetch 或同步器代理（file/arraybuffer 响应仍走原生 fetch）。')
  ]),
  directory('system-device', '设备与文件', '设备信息、文件与屏幕电量', [
    document('system-device-api', '设备信息与存储容量', 'system.device', '查询型号、屏幕信息和剩余空间，不同设备返回的字段略有差异。', [
      method('system-device-info', 'getInfo', '读取 model、screenWidth、osVersionName 等信息。排 UI 宽度请用 ui.getWidth()。', "system.device.getInfo({\n  success: d => console.log(d.model, d.screenWidth),\n  fail: () => script.toast('读取失败')\n})"),
      method('system-device-storage', 'getTotalStorage / getAvailableStorage', '读取总空间或剩余空间（单位字节）。', "system.device.getAvailableStorage({\n  success: d => console.log(d.availableStorage),\n  fail: (m, c) => console.error('失败', c)\n})")
    ]),
    document('system-files-api', '读写与管理文件', 'system.files', '读写 internal://files/ 下的持久文件。所有脚本共用此目录，请给自己的文件起专属名字。', [
      method('system-files-text', 'readText / writeText', '读写文本文件，writeText 传 append: true 可追加。', "system.files.writeText({\n  uri: 'internal://files/note.txt', text: 'hello'\n})"),
      method('system-files-manage', 'list / get / access / mkdir / copy / move / delete / rmdir', '管理文件和目录，另有 readArrayBuffer / writeArrayBuffer 读写二进制。', "system.files.list({\n  uri: 'internal://files/',\n  success: d => console.log(d.fileList.length)\n})")
    ]),
    document('system-display-api', '屏幕亮度、电量与振动', 'display / battery / vibration', '控制屏幕亮度和常亮，读取电量，或触发振动提示。', [
      method('system-display', 'system.display', 'getValue/setValue（0–255）、getMode/setMode、setKeepScreenOn。用完记得恢复或解除常亮。', 'system.display.setKeepScreenOn({ keepScreenOn: true })'),
      method('system-battery', 'system.battery.getStatus', '读取电量 level（0–1）和 charging。部分设备不支持，先用 canUse 检查。', "if (script.canUse('@system.battery.getStatus')) {\n  system.battery.getStatus({\n    success: d => console.log(Math.round(d.level * 100) + '%')\n  })\n}"),
      method('system-vibrate', 'system.vibration.vibrate', 'mode 可选 short 或 long，避免在高频回调里连续振动。', "system.vibration.vibrate({ mode: 'short' })")
    ])
  ]),
  directory('system-network', '网络与通信', 'HTTP、文件传输与配套端', [
    document('system-http-api', '网络请求与连接状态', 'system.http 与 system.network', '使用设备原生网络发 HTTP 请求或查询网络类型。', [
      method('system-http-request', 'system.http.request', '先检查 res.code（200–299），再读 res.data。请求头用单数 header，响应头为复数 headers。', "system.http.request({\n  url: 'https://example.com/api',\n  responseType: 'json',\n  success: res => console.log(res.code, res.data),\n  fail: (m, c) => console.error('请求失败', c)\n})"),
      method('system-network-info', 'system.network', 'getType / subscribe / unsubscribe 查询或监听 wifi、bluetooth 等网络类型。', "if (script.canUse('@system.network.getType')) {\n  system.network.getType({\n    success: d => console.log(d.type)\n  })\n}")
    ]),
    document('system-transfer-api', '下载与上传文件', 'system.download 与 system.upload', '与服务器互传文件；同步脚本请直接用云空间或同步器。', [
      method('system-download', 'download.start / wait', '先 start 拿到 token，再 wait 等下载完成拿到文件 uri（在缓存目录）。', "system.download.start({\n  url: 'https://example.com/file',\n  success: t => system.download.wait({\n    token: t.token,\n    success: d => console.log(d.uri)\n  })\n})"),
      method('system-upload', 'upload.file', '上传本地文件，返回任务对象，可用 onProgressUpdate 监听进度、abort() 取消。', "const task = system.upload.file({\n  url: 'https://example.com/upload',\n  filePath: 'internal://files/note.txt',\n  name: 'file'\n})")
    ]),
    document('system-companion-api', '与配套应用通信', 'system.companion', '对应小米 Interconnect 接口。JSLab 自身同步共用此连接，覆盖 onmessage 会影响同步功能。', [
      method('system-companion-ops', 'instance / getReadyState / diagnosis / send', 'instance() 同步返回连接对象，getReadyState 返回 status（1 已连接，2 断开）。', "const conn = system.companion.instance()\nconn.send({ data: { type: 'hello' } })")
    ])
  ]),
  directory('system-hardware', '传感器与媒体', '传感器、定位、音频与录音', [
    document('system-sensors-api', '传感器与定位', 'system.sensors 与 system.location', '不同设备硬件不同，先检查 canUse，用完务必取消订阅。', [
      method('system-sensor', '加速度、气压与罗盘', 'subscribeAccelerometer / Pressure / Compass 监听，对应 unsubscribe 方法停止。', "if (script.canUse('@system.sensor.subscribeAccelerometer')) {\n  system.sensors.subscribeAccelerometer({\n    interval: 'normal',\n    callback: d => {\n      system.sensors.unsubscribeAccelerometer()\n      console.log(d.x, d.y, d.z)\n    }\n  })\n}"),
      method('system-location', 'location.getLocation / subscribe', '读取单次位置或持续监听，持续监听用完调 unsubscribe()。', "if (script.canUse('@system.geolocation.getLocation')) {\n  system.location.getLocation({\n    success: d => console.log(d.latitude, d.longitude)\n  })\n}")
    ]),
    document('system-media-api', '音频播放与录音', 'system.audio 与 system.recorder', '播放和录音需设备带扬声器或麦克风，结束后请停止并清理回调。', [
      method('system-audio', 'system.audio', '先设 src 再调 play()，支持 pause()、stop()、getPlayState()。结束时把 onerror 等回调置 null。', 'system.audio.stop()'),
      method('system-recorder', 'system.recorder', 'start() 建议设置 duration（毫秒）限制时长，stop() 提前结束；流式处理可用 onframerecorded。', 'system.recorder.stop()')
    ])
  ]),
  directory('system-utilities', '事件与编码', '摘要、Base64 与公共事件', [
    document('system-crypto-api', '摘要与编码', 'system.crypto', 'hashDigest、btoa、atob 为同步方法；hmacDigest、sign、verify、encrypt、decrypt 为异步回调。', [
      method('system-crypto-hash', 'hashDigest', '计算 SHA256 / MD5 / SHA1 / SHA512 摘要。', "const hash = system.crypto.hashDigest({\n  data: 'hello', algo: 'SHA256'\n})"),
      method('system-crypto-codec', 'btoa / atob', 'Base64 编解码（不是加密）。', "const s = system.crypto.btoa('hello')\nconsole.log(system.crypto.atob(s))")
    ]),
    document('system-events-api', '公共事件', 'system.events', '用于应用间事件通信。自定义事件请加自己的前缀，不要占用 usual.event.*。', [
      method('system-events', 'subscribe / unsubscribe / publish', 'subscribe 返回数字 ID（0 也有效），用 id !== undefined 判断是否成功，取消时传 { id }。', "const id = system.events.subscribe({\n  eventName: 'usual.event.BATTERY_CHANGED',\n  callback: e => console.log(e.params)\n})\nif (id !== undefined) system.events.unsubscribe({ id })")
    ])
  ])
];

export const HELP_ROOT = [
  directory('getting-started', '快速上手', '认识首页、新建并运行第一个脚本', START),
  directory('watch-guide', '手环日常使用', '管理文件、编辑器设置与常见问题', WATCH_GUIDE),
  directory('tools-support', '云端、同步与 AI', '连接云空间、同步器与 AI 写代码', [CLOUD, COMPANION_GUIDE, AI_GUIDE]),
  directory('sharing', '市场与独立应用', '逛 JS 市场与把脚本打包成独立应用', [MARKET_GUIDE, EXPORT_GUIDE]),
  directory('script-api', '编写脚本', '脚本基础、存数据、对话框与制作界面', SCRIPT_CORE.concat([
    directory('ui-api', '制作界面', '状态更新、布局适配、组件、图片与画布', UI_API)
  ])),
  directory('system-api', '设备接口参考', '文件、网络、传感器、媒体等系统能力', SYSTEM_API)
];

export function findHelpNode(id, nodes) {
  const list = nodes || HELP_ROOT;
  for (let index = 0; index < list.length; index += 1) {
    const node = list[index];
    if (node.id === id) return node;
    if (node.type === 'directory') {
      const child = findHelpNode(id, node.items);
      if (child) return child;
    }
  }
  return null;
}

export function getDirectoryItems(id) {
  if (!id) return HELP_ROOT;
  const node = findHelpNode(id);
  return node && node.type === 'directory' ? node.items : HELP_ROOT;
}
