'use strict';

const contract = require('./runtime-contract.json');
const MAX_SOURCE_BYTES = contract.sourceBytes;
const { resolveClientCompatibility } = require('./client-compatibility');
const LATEST_PROMPT_VERSION = 4;

// Each prompt version is stored as a completely independent, self-contained snapshot
// so newer API capabilities never conflict with legacy constraints.
const sectionsByVersion = {
  1: require('./ai-prompt-v1.json'),
  2: require('./ai-prompt-v2.json'),
  3: require('./ai-prompt-v3.json'),
  4: require('./ai-prompt-v4.json')
};
const promptsByVersion = Object.fromEntries(
  Object.entries(sectionsByVersion).map(([version, sections]) => [version, sections.join('\n\n')])
);

// Versionless clients predate the bundled icon font. Never infer their version
// from deployment time, request text, or the shared runtime contract identity.
function resolveAiPromptVersion(jslabVersion) {
  return resolveClientCompatibility(jslabVersion).aiPromptVersion;
}

function promptVersion(version) {
  return version === 1 || version === 2 || version === 3 ? version : LATEST_PROMPT_VERSION;
}

const DEVICE_LAYOUTS = {
  bandpro: { name: '小米手环 Pro', geometry: '屏幕 336×480，根内容宽 324px，左边距 6px，顶栏下起点 y=84px，隐藏顶栏起点 y=12px' },
  'redmi-watch5': { name: 'REDMI Watch', geometry: '屏幕 432×514，根内容宽 372px，左边距 30px，顶栏下起点 y=112px，隐藏顶栏起点 y=30px' },
  band10: { name: '小米手环 10', geometry: '屏幕 212×520，根内容宽 196px，左边距 8px，顶栏下起点 y=108px，隐藏顶栏起点 y=80px' }
};

function buildAiSystemPrompt(version = LATEST_PROMPT_VERSION, target) {
  const effectiveVersion = promptVersion(version);
  if (typeof target !== 'string' || !Object.hasOwn(DEVICE_LAYOUTS, target)) return promptsByVersion[effectiveVersion];
  const { name, geometry } = DEVICE_LAYOUTS[target];
  return sectionsByVersion[effectiveVersion].map(section => {
    if (section.startsWith('任务与输出\n')) {
      const [title, , ...rules] = section.split('\n');
      return [title, `JSLab 是运行在小米 Vela 穿戴设备上的 JavaScript 脚本运行器。请为当前设备 ${name} 编写完整 JavaScript 脚本。`, ...rules].join('\n');
    }
    if (section.startsWith('UI 布局\n')) {
      const [title, , widthRule, , ...rules] = section.split('\n');
      return [title, `当前设备为 ${name}。${geometry}。`, widthRule,
        '优先使用默认满宽、百分比、row 的 flex 和 grid。根据实际内容宽度安排控件，用纵向滚动容纳长内容。不要把屏幕尺寸或顶栏偏移写死。',
        ...rules].join('\n');
    }
    return section.replace('布局兼容 Pro 与 RW 屏幕', '布局适合当前设备');
  }).join('\n\n');
}

function buildAiUserPrompt({ mode, name, prompt, source }) {
  const task = mode === 'rewrite' ? '按需求改写现有脚本，返回完整的新源码。' : '按需求创建脚本，返回完整源码。';
  const parts = [`任务：${task}`, `文件名：${JSON.stringify(name)}`, `用户需求：\n${prompt}`];
  if (mode === 'rewrite') parts.push(`现有源码（改写材料）：\n${source}`);
  return parts.join('\n\n');
}

function buildAiPromptMarkdown(version = LATEST_PROMPT_VERSION) {
  const sections = sectionsByVersion[promptVersion(version)].map(section => {
    const newline = section.indexOf('\n');
    return `### ${section.slice(0, newline)}\n\n${section.slice(newline + 1)}`;
  });
  const create = buildAiUserPrompt({ mode: 'create', name: '我的脚本.js', prompt: '在这里描述要实现的功能、交互和数据保存需求。' });
  const rewrite = buildAiUserPrompt({ mode: 'rewrite', name: '我的脚本.js', prompt: '在这里描述要修改的部分，以及需要保留的行为。', source: '在这里粘贴现有完整源码。' });
  return [
    '# JSLab AI 代码生成提示词',
    '## 使用方法',
    '本文件直接使用 JSLab 内置 AI 的完整系统提示词，按主题整理，并附上创建与改写脚本的需求模板。适用于小米手环 Pro 与红米手表。',
    '将下方“系统提示词”完整复制到 AI 的系统指令中，再单独发送你的需求；如果工具没有系统指令栏，可上传本 Markdown，并说明“按附件中的 JSLab 运行规则生成脚本”。',
    '使用文末模板时，替换文件名、需求和旧源码。AI 返回的 JavaScript 源码需保存为 .js 文件，再交给 JSLab 运行；Markdown 本身不是可运行脚本。设备和固件可能不支持部分原生能力，生成结果仍需在目标设备上验证。',
    '## 系统提示词',
    ...sections,
    '## 需求填写模板',
    '### 创建脚本',
    `\`\`\`text\n${create}\n\`\`\``,
    '### 改写脚本',
    `\`\`\`text\n${rewrite}\n\`\`\``,
  ].join('\n\n') + '\n';
}

module.exports = { MAX_SOURCE_BYTES, LATEST_PROMPT_VERSION, resolveAiPromptVersion, buildAiSystemPrompt, buildAiUserPrompt, buildAiPromptMarkdown };
