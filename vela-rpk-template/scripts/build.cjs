const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const {createStage, compileStage, removeStage} = require('../../vela-quickapp/scripts/device-build.cjs');
const {exportTemplate} = require('./export-template.cjs');
const args = process.argv.slice(2);
const templateDevices = ['bandpro', 'redmi-watch5'];
if (args.length && (args.length !== 2 || args[0] !== '--target' || !templateDevices.includes(args[1]))) {
  throw new Error('Usage: build.cjs [--target bandpro|redmi-watch5]');
}

function useSystemFont(stage) {
  const src = path.join(stage, 'src');
  for (const relative of ['pages/workspace/run/run.css', 'components/InputMethod/InputMethod.css']) {
    const file = path.join(src, relative);
    const stylesheet = fs.readFileSync(file, 'utf8')
      .replace(/@font-face\s*\{[^}]*\}/g, '')
      .replace(/font-family\s*:\s*[^;]+;/g, '');
    fs.writeFileSync(file, stylesheet);
  }
  for (const name of ['active.ttf', 'active.json', 'LICENSE.NotoEmoji', 'LICENSE.Sarasa']) {
    fs.unlinkSync(path.join(src, 'common/fonts', name));
  }
}

(async () => {
  execFileSync(process.execPath, [path.join(__dirname, 'sync-runtime.cjs')], {cwd:root, stdio:'inherit'});
  const devices = args.length ? [args[1]] : templateDevices;
  for (const device of devices) {
    for (const font of ['bundled', 'system']) {
      const context = createStage(root, device);
      try {
        if (font === 'system') useSystemFont(context.stage);
        compileStage(context, 'build', false);
        await exportTemplate(context.stage, device, font);
      } finally { removeStage(context.stage); }
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
