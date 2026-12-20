'use strict';

const { defaultDownloadsDirectory, DEFAULT_ASTROBOX_RESOURCE_URL } = require('./release-downloads');

const DEFAULT_AI_MODEL = 'deepseek-ai/DeepSeek-V4-Flash';
const DEFAULT_MARKET_MODERATION_PROMPT = '审核 JSLab 市场脚本是否包含恶意行为、凭据窃取、破坏性操作或与说明明显不符的行为。正常使用 JSLab API 的脚本应通过审核。';
const RPK_PRICE_KEY = 'rpkBuildPriceCents';
const isRpkPriceCents = (value) => Number.isSafeInteger(value) && value >= 0;

// Shared durable setup also runs when an update calls boot without install.
// Register metadata/defaults without overwriting saved configuration values.
function ensurePersistentState(ctx) {
    ctx.config.register({ key: RPK_PRICE_KEY, displayName: 'RPK 打包价格（分/次）', description: '每次成功打包扣除的 JSLab 额度。请填写非负整数，填 0 可免费打包。', valueType: 'number', defaultValue: 10, hotReload: true });
    ctx.config.register({ key: 'downloadsBannerEnabled', displayName: '下载横幅：显示开关', description: '在云空间首页显示 Android 同步器及 Pro、RW、Band10 完整版与社区版下载链接。独立下载页不受此开关影响。', valueType: 'boolean', defaultValue: true, hotReload: true });
    ctx.config.register({ key: 'astroboxResourceUrl', displayName: '下载横幅：AstroBox 资源链接', description: '“从 AstroBox 获取”徽标的目标链接，可在安装包下载页面修改。留空恢复官方源 JSLab 社区版链接。', valueType: 'string', defaultValue: DEFAULT_ASTROBOX_RESOURCE_URL, hotReload: true });
    ctx.config.register({ key: 'downloadsDirectory', displayName: '下载横幅：安装包目录', description: '独立保存正式安装包，可在 JSLab Cloud 管理的“安装包下载”中上传替换。插件更新不会覆盖此目录。', valueType: 'filepath', defaultValue: defaultDownloadsDirectory(ctx.rootDir), hotReload: true });
    ctx.config.register({ key: 'marketModerationMode', displayName: '市场审核方式', description: '人工审核由管理员决定；单 LLM 审核使用下方审核模型直接给出结论。保存后立即生效。', valueType: 'string', defaultValue: 'manual', enumOptions: ['manual', 'llm'], controlType: 'select', hotReload: true });
    ctx.config.register({ key: 'pairingPublicOrigin', displayName: '配对二维码：网页地址', description: '手机扫描二维码后打开的网页地址；生产环境留空时使用 https://ccicc.icu，本地开发时根据当前请求生成。保存后立即生效。', valueType: 'string', defaultValue: '', hotReload: true });
    ctx.config.register({ key: 'llmApiUrl', displayName: '市场审核 LLM：API 地址', description: '仅在审核方式为“单 LLM”时使用，不用于代码生成。', valueType: 'string', defaultValue: '', hotReload: true });
    ctx.config.register({ key: 'llmApiKey', displayName: '市场审核 LLM：API 密钥', description: '仅发送给市场审核服务。', valueType: 'string', defaultValue: '', hotReload: true });
    ctx.config.register({ key: 'llmModel', displayName: '市场审核 LLM：模型', description: '审核服务使用的模型标识。', valueType: 'string', defaultValue: '', hotReload: true });
    ctx.config.register({ key: 'llmModerationPrompt', displayName: '市场审核 LLM：审核提示词', description: '用于定义审核标准；系统会自动追加统一运行能力说明和 JSON 输出格式。保存后立即生效。', valueType: 'string', controlType: 'textarea', defaultValue: DEFAULT_MARKET_MODERATION_PROMPT, hotReload: true });
    ctx.config.register({ key: 'llmRequestTimeoutMs', displayName: '市场审核 LLM：请求超时（毫秒）', description: '有效范围 1-300000，默认 90000。', valueType: 'number', defaultValue: 90_000, hotReload: true });
    ctx.config.register({ key: 'aiApiUrl', displayName: '代码生成 AI：API 地址', description: '仅用于设备端 AI 代码生成，不用于市场审核。', valueType: 'string', defaultValue: '', hotReload: true });
    ctx.config.register({ key: 'aiApiKey', displayName: '代码生成 AI：API 密钥', description: '仅发送给代码生成服务。', valueType: 'string', defaultValue: '', hotReload: true });
    ctx.config.register({ key: 'aiModel', displayName: '代码生成 AI：模型', description: '代码生成服务使用的模型标识。', valueType: 'string', defaultValue: DEFAULT_AI_MODEL, hotReload: true });
    ctx.config.register({ key: 'aiInputCentsPerMillionTokens', displayName: '代码生成 AI：输入价格（分/M Token）', description: '按 1,000,000 Token 计价；当前为硅基流动 DeepSeek V4 Flash 的 ¥0.005/千 Token 输入价。', valueType: 'number', defaultValue: 500, hotReload: true });
    ctx.config.register({ key: 'aiCachedInputCentsPerMillionTokens', displayName: '代码生成 AI：缓存命中输入价格（分/M Token）', description: '服务商未单列缓存价时与普通输入同价；按 1,000,000 Token 计价。', valueType: 'number', defaultValue: 500, hotReload: true });
    ctx.config.register({ key: 'aiOutputCentsPerMillionTokens', displayName: '代码生成 AI：输出价格（分/M Token）', description: '按 1,000,000 Token 计价；当前为硅基流动 DeepSeek V4 Flash 的 ¥0.01/千 Token 输出价。', valueType: 'number', defaultValue: 1000, hotReload: true });
    ctx.config.register({ key: 'aiMaxOutputTokens', displayName: '代码生成 AI：最大输出 Token 数', description: '有效范围 1-16384，默认 8192。', valueType: 'number', defaultValue: 8192, hotReload: true });
    ctx.config.register({ key: 'aiRequestTimeoutMs', displayName: '代码生成 AI：请求超时（毫秒）', description: '有效范围 1-300000，默认 90000。', valueType: 'number', defaultValue: 90_000, hotReload: true });
    const t = (name) => ctx.db.table(name);
    ctx.db.exec(`
      CREATE TABLE IF NOT EXISTS ${t('rpk_builds')} (
        user_id INTEGER NOT NULL, request_id TEXT NOT NULL, request_hash TEXT NOT NULL,
        charged_cents INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY(user_id,request_id)
      );
      CREATE TABLE IF NOT EXISTS ${t('scripts')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL,
        source TEXT NOT NULL, hash TEXT NOT NULL, checksum TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(user_id, name)
      );
      CREATE TABLE IF NOT EXISTS ${t('market_scripts')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, owner_user_id INTEGER NOT NULL,
        name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
        source TEXT NOT NULL, hash TEXT NOT NULL, checksum TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
        pending_name TEXT, pending_description TEXT, pending_tags TEXT,
        pending_source TEXT, pending_hash TEXT, pending_checksum TEXT, pending_status TEXT,
        supported_devices TEXT NOT NULL DEFAULT '["pro"]', pending_supported_devices TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('market_downloads')} (
        script_id INTEGER PRIMARY KEY REFERENCES ${t('market_scripts')}(id) ON DELETE CASCADE,
        download_count INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS ${t('market_likes')} (
        script_id INTEGER NOT NULL REFERENCES ${t('market_scripts')}(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY(script_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS ${t('devices')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL,
        token_hash TEXT UNIQUE, revoked_at TEXT, last_used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('pairing_codes')} (
        code_hash TEXT PRIMARY KEY, user_id INTEGER, device_name TEXT NOT NULL DEFAULT 'JSLab device',
        expires_at TEXT NOT NULL, claimed_at TEXT, used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('audit_log')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('moderation_reviews')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, script_id INTEGER NOT NULL, model TEXT NOT NULL,
        decision TEXT NOT NULL, reason TEXT NOT NULL, content_hash TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('market_reports')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, script_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
        reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        status TEXT NOT NULL DEFAULT 'pending', resolved_by INTEGER, resolved_at TEXT
      );
      CREATE TABLE IF NOT EXISTS ${t('user_entitlements')} (
        user_id INTEGER PRIMARY KEY, cloud_enabled INTEGER NOT NULL DEFAULT 0, ai_enabled INTEGER NOT NULL DEFAULT 0,
        ai_credit_cents INTEGER NOT NULL DEFAULT 0, activated_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('activation_codes')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, code_hash TEXT NOT NULL UNIQUE, credit_cents INTEGER NOT NULL DEFAULT 300,
        batch_id TEXT NOT NULL, created_by INTEGER, redeemed_by INTEGER, redeemed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('ai_usage')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, device_id INTEGER,
        mode TEXT NOT NULL, model TEXT NOT NULL, input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL,
        total_tokens INTEGER NOT NULL, charged_cents INTEGER NOT NULL,
        script_name TEXT NOT NULL DEFAULT '', prompt_version INTEGER NOT NULL DEFAULT 0,
        prompt_text TEXT NOT NULL DEFAULT '', source_text TEXT NOT NULL DEFAULT '',
        response_text TEXT NOT NULL DEFAULT '', finish_reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS ${t('ai_reservations')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, reserved_cents INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'reserved', created_at TEXT NOT NULL DEFAULT (datetime('now')), settled_at TEXT
      );
      CREATE TABLE IF NOT EXISTS ${t('telemetry_terminals')} (
        tid TEXT PRIMARY KEY,
        first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        request_count INTEGER NOT NULL DEFAULT 1,
        jslab_version TEXT NOT NULL DEFAULT '',
        jslab_version_code INTEGER NOT NULL DEFAULT 0,
        brand TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        product TEXT NOT NULL DEFAULT '',
        device_type TEXT NOT NULL DEFAULT '',
        os_type TEXT NOT NULL DEFAULT '',
        os_version TEXT NOT NULL DEFAULT '',
        api_level TEXT NOT NULL DEFAULT '',
        screen TEXT NOT NULL DEFAULT '',
        lang TEXT NOT NULL DEFAULT '',
        edition TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL DEFAULT '',
        transport TEXT NOT NULL DEFAULT '',
        paired INTEGER NOT NULL DEFAULT 0,
        highlight_enabled INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS ${t('telemetry_daily')} (
        day TEXT NOT NULL,
        tid TEXT NOT NULL,
        request_count INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (day, tid)
      );
      CREATE TABLE IF NOT EXISTS ${t('telemetry_errors')} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fingerprint TEXT NOT NULL,
        jslab_version TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        os_version TEXT NOT NULL DEFAULT '',
        edition TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        page TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL DEFAULT '',
        stack TEXT NOT NULL DEFAULT '',
        hit_count INTEGER NOT NULL DEFAULT 1,
        last_tid TEXT NOT NULL DEFAULT '',
        first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (fingerprint, jslab_version, model)
      );
    `);
    const reportColumns = ctx.db.prepare(`PRAGMA table_info(${t('market_reports')})`).all();
    for (const [name, definition] of Object.entries({ status: "TEXT NOT NULL DEFAULT 'pending'", resolved_by: 'INTEGER', resolved_at: 'TEXT' })) {
      if (!reportColumns.some(column => column.name === name)) ctx.db.exec(`ALTER TABLE ${t('market_reports')} ADD COLUMN ${name} ${definition}`);
    }
    const aiUsageColumns = ctx.db.prepare(`PRAGMA table_info(${t('ai_usage')})`).all();
    for (const [name, definition] of Object.entries({
      script_name: "TEXT NOT NULL DEFAULT ''",
      prompt_version: 'INTEGER NOT NULL DEFAULT 0',
      prompt_text: "TEXT NOT NULL DEFAULT ''",
      source_text: "TEXT NOT NULL DEFAULT ''",
      response_text: "TEXT NOT NULL DEFAULT ''",
      finish_reason: "TEXT NOT NULL DEFAULT ''"
    })) {
      if (!aiUsageColumns.some(column => column.name === name)) ctx.db.exec(`ALTER TABLE ${t('ai_usage')} ADD COLUMN ${name} ${definition}`);
    }
}
module.exports = { ensurePersistentState, DEFAULT_AI_MODEL, DEFAULT_MARKET_MODERATION_PROMPT, RPK_PRICE_KEY, isRpkPriceCents };
