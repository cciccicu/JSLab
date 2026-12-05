export const SHORTCUTS_CONFIG_KEY = 'editor.snippets';
export const MAX_SHORTCUTS = 48;
export const MAX_SHORTCUT_LENGTH = 32;
export const DEFAULT_SHORTCUT_WIDTH = 1340;

export const DEFAULT_SHORTCUT_ROWS = [
  [
    { label: 'const', value: 'const ', width: 76 },
    { label: 'let', value: 'let ', width: 54 },
    { label: 'if (', value: 'if (', width: 54 },
    { label: 'for (', value: 'for (', width: 64 },
    { label: 'function', value: 'function ', width: 104 },
    { label: 'return', value: 'return ', width: 86 },
    { label: '=>', value: '=> ', width: 54 },
    { label: 'async', value: 'async ', width: 80 },
    { label: 'await', value: 'await ', width: 80 },
    { label: 'console.log(', value: 'console.log(', width: 138 },
    { label: 'try {', value: 'try {', width: 64 },
    { label: '.map(', value: '.map(', width: 84 },
    { label: 'setTimeout(', value: 'setTimeout(', width: 126 }
  ],
  [
    { label: 'ui.render(', value: 'ui.render(', width: 112 },
    { label: 'ui.text(', value: 'ui.text(', width: 96 },
    { label: 'ui.button(', value: 'ui.button(', width: 112 },
    { label: 'ui.signal(', value: 'ui.signal(', width: 108 },
    { label: 'ui.column(', value: 'ui.column(', width: 120 },
    { label: 'ui.row(', value: 'ui.row(', width: 90 },
    { label: 'ui.image(', value: 'ui.image(', width: 110 },
    { label: 'ui.canvas(', value: 'ui.canvas(', width: 120 },
    { label: 'ui.refresh()', value: 'ui.refresh()', width: 128 },
    { label: 'ui.getWidth()', value: 'ui.getWidth()', width: 144 }
  ],
  [
    { label: 'script.toast(', value: 'script.toast(', width: 138 },
    { label: 'dialog.text(', value: 'dialog.text(', width: 124 },
    { label: 'dialog.confirm(', value: 'dialog.confirm(', width: 154 },
    { label: 'dialog.alert(', value: 'dialog.alert(', width: 132 },
    { label: 'dialog.number(', value: 'dialog.number(', width: 158 },
    { label: 'dialog.select(', value: 'dialog.select(', width: 142 },
    { label: 'data.get(', value: 'script.data.get(', width: 106 },
    { label: 'data.set(', value: 'script.data.set(', width: 106 },
    { label: 'config.get(', value: 'script.config.get(', width: 122 },
    { label: 'HTTP', value: 'system.http.request(', width: 76 }
  ]
];

const defaultKeys = [].concat(...DEFAULT_SHORTCUT_ROWS);

export function getDefaultShortcuts() {
  return defaultKeys.map(key => key.value);
}

export function isValidShortcut(value) {
  return typeof value === 'string' && value.length <= MAX_SHORTCUT_LENGTH &&
    value.trim().length > 0 && !/[\r\n\u2028\u2029]/.test(value);
}

export function layoutShortcuts(shortcuts) {
  const rows = [[], [], []];
  const rowSize = Math.ceil(shortcuts.length / rows.length);
  const rowWidths = [0, 0, 0];
  shortcuts.forEach((value, index) => {
    const row = Math.floor(index / rowSize);
    const defaultKey = defaultKeys.find(key => key.value === value);
    const label = defaultKey ? defaultKey.label : value.trim();
    const width = defaultKey ? defaultKey.width : Math.max(54, Math.min(220,
      Array.from(label).reduce((size, character) => size + (character.charCodeAt(0) < 128 ? 11 : 18), 24)));
    rows[row].push({ label, value, width });
    rowWidths[row] += width + 6;
  });
  return { rows, width: Math.max(...rowWidths) };
}
