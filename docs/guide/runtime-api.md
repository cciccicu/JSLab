# 对话框与用户输入

想让用户在手环上输入名字、填一个数字、从列表里选一项，或者在敏感操作前弹个确认框，直接用内置的 `dialog` 对象即可。

所有对话框方法都需要等用户点完按钮才会返回结果，所以要放在 `async` 函数里配合 `await` 使用。

## 输入文字：`dialog.text`

```js
async function main() {
  const answer = await dialog.text({
    title: '怎么称呼你？',
    placeholder: '输入名字',
    required: true
  });

  if (answer.action === 'confirm') {
    console.log('你好，' + answer.value + '！');
  } else {
    console.log('这次没有输入名字。');
  }
}

return main();
```

对话框返回的对象主要有两个字段：

* `action`：用户点了什么。确认是 `'confirm'`，取消或按返回是 `'cancel'`。
* `value`：用户输入的内容（取消时为 `null`）。

判断是否确认请始终写 `answer.action === 'confirm'`，不要写 `if (answer.value)`——否则用户输入数字 `0` 或空字符串时会被误判成取消。

`dialog.text` 默认最多输入 64 个字符，可用 `minLength`、`maxLength`（整数最大 8000）调整。传入 `maxLength: null` 可取消输入长度上限。用 `language: 'cn'` 或 `'en'` 指定默认输入法语言。结果会保留首尾空格，需要时调用 `answer.value.trim()`。

## 输入数字：`dialog.number`

适合输入金额、次数、温度等数值，支持限制范围和小数位数（`decimals: 0` 表示只允许整数，`min` 可以填负数）：

```js
async function main() {
  const answer = await dialog.number({
    title: '账单金额',
    value: 0,
    required: true,
    min: 0,
    max: 10000,
    decimals: 2
  });

  if (answer.action !== 'confirm') return;
  console.log('每人应付：¥' + (answer.value / 3).toFixed(2));
}

return main();
```

## 单选与多选：`dialog.select`

```js
async function main() {
  const answer = await dialog.select({
    title: '休息多久？',
    items: [
      { label: '5 分钟', value: 5 },
      { label: '10 分钟', value: 10 },
      { label: '15 分钟', value: 15 }
    ],
    value: 10
  });

  if (answer.action === 'confirm') {
    console.log('你选择了 ' + answer.value + ' 分钟。');
  }
}

return main();
```

* `label` 是屏幕上显示的文字，`value` 是选中后返回给代码的值（每项的 `value` 不能重复，最多 100 项）。
* 想支持多选，加上 `multiple: true`，初始值 `value` 改成数组（如 `[5, 10]`），还可以用 `minSelected`、`maxSelected` 限制选几项，或给某项加 `disabled: true` 禁用它。

## 确认框与提示框：`dialog.confirm` / `dialog.alert`

```js
async function main() {
  const answer = await dialog.confirm({
    title: '开始新的一局？',
    message: '本局分数会清零。',
    confirmText: '开始',
    cancelText: '继续本局'
  });

  if (answer.action === 'confirm') {
    console.log('新的一局开始了。');
  }
}

return main();
```

如果需要三个按钮（比如“保存 / 不保存 / 取消”），在 `dialog.confirm()` 里加上 `secondaryText`，用户点它时会返回 `action: 'secondary'`。如果只想弹一句提示让用户点“知道了”，用 `dialog.alert()` 即可。

## 使用规则

* 所有对话框都支持自定义 `title`、`message`、`confirmText`、`cancelText`。
* **同一时间只能开一个对话框**：要连续问几个问题，用 `await` 一个一个来。
* **取消不会报错，传错参数才会报错**：用户点取消会正常返回 `{ action: 'cancel', value: null }`；只有参数不合法（如初始值超出范围）、重复打开（`DIALOG_BUSY`）或脚本已退出（`DIALOG_INACTIVE`）时才会抛出异常。

拿到用户输入后，可以用 [保存数据与设置](script-storage.md) 存下来，或用 [界面入门与状态更新](ui-api.md) 展示在页面上。
