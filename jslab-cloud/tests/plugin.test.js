const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const plugin = require('../index.js');
const { buildAiSystemPrompt, buildAiPromptMarkdown } = require('../lib/ai-prompts.js');
const { withErrorMessage } = require('../lib/error-messages.js');
const { identity: RUNTIME_CONTRACT } = require('../lib/runtime-contract.json');
const browserScript = fs.readFileSync(path.join(__dirname, '..', 'assets', 'jslab-cloud.js'), 'utf8');
const { DOCS, renderDocument } = require('../lib/browser-docs-pages');
const flushReviews = () => new Promise(resolve => setImmediate(resolve));

test('browser and legacy device submissions share review states, reasons and published snapshots', async () => {
  const fixture = context();
  const originalFetch = global.fetch;
  try {
    plugin.boot(fixture.ctx);
    const token = await pairDevice(fixture);
    const browser = { user: fixture.user, headers: { accept: 'application/json' }, params: {}, query: {} };
    const device = { headers: { authorization: 'Bearer ' + token }, params: {}, query: {} };
    const ownerStates = async (id, expected, label, reason = '') => {
      const values = [];
      for (const [prefix, request] of [['/api/cloud', browser], ['/api/cloud/device', device]]) {
        const list = await invoke(fixture.frontend.registry.get('GET ' + prefix + '/market'), { ...request, query: { mine: '1' } });
        assert.equal(list.headers['Cache-Control'], 'no-store');
        values.push(list.body.scripts.find(script => script.id === id));
        assert.equal('source' in values.at(-1), false);
      }
      const source = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/market/:id/source'), { ...device, query: { mine: '1' }, params: { id: String(id) } });
      values.push(source.body.script);
      const manage = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/manage'), { ...browser, params: { id: String(id) } });
      values.push(manage.body.script);
      for (const value of values) {
        assert.equal(value.status, expected);
        assert.equal(value.statusText, label);
        assert.equal(value.review?.reason || '', reason);
        assert.equal(value.revision, values[0].revision);
      }
      const page = await invoke(fixture.frontend.registry.get('GET /workspace/market'), { ...browser, query: { tab: 'mine' } });
      assert.ok(page.body.includes(label));
      assert.doesNotMatch(page.body, /data-cloud-market-states=/);
      if (reason) assert.ok(page.body.includes(reason));
      return values[0];
    };
    for (const [route, request] of [['POST /api/cloud/market/submit', browser], ['POST /api/cloud/device/market/submit', device]]) {
      // The older client omits the additive device and status fields.
      const body = { marketName: route.includes('/device/') ? 'device' : 'browser', marketDescription: 'original', marketTags: 'tool', source: 'console.log(1)' };
      const submitted = await invoke(fixture.frontend.registry.get(route), { ...request, body });
      const id = submitted.body.marketId;
      await ownerStates(id, 'pending', '待审核');
      await reviewMarket(fixture, id, 'published');
      await ownerStates(id, 'published', '已发布');
      const changed = { ...body, marketId: id, marketName: body.marketName + ' updated', marketDescription: 'candidate', source: 'console.log(2)' };
      await invoke(fixture.frontend.registry.get(route), { ...request, body: changed });
      await ownerStates(id, 'pending', '更新待审核，旧版仍已发布');
      const page = await invoke(fixture.frontend.registry.get('GET /workspace/market'), { ...browser, query: { tab: 'mine' } });
      assert.ok(page.body.includes(changed.marketName));
      fixture.values.marketModerationMode = 'llm';
      fixture.values.llmApiUrl = 'https://review.example/v1/chat/completions';
      fixture.values.llmApiKey = 'review-key';
      fixture.values.llmModel = 'review-model';
      global.fetch = async () => ({ ok: true, async json() { return { choices: [{ message: { content: '{"decision":"reject","reason":"clarify usage"}' } }] }; } });
      const rejected = await invoke(fixture.frontend.registry.get(route), { ...request, body: changed });
      if (route.includes('/device/')) assert.equal(rejected.body.review.reason, 'clarify usage');
      else { assert.equal(rejected.body.status, 'pending'); assert.equal(rejected.body.review, null); }
      await flushReviews();
      await ownerStates(id, 'rejected', '更新被拒绝，旧版仍已发布', 'clarify usage');
      for (const prefix of ['/api/cloud', '/api/cloud/device']) {
        const visible = await invoke(fixture.frontend.registry.get('GET ' + prefix + '/market/:id/source'), { headers: {}, params: { id: String(id) }, query: {} });
        assert.equal(visible.body.script.source, body.source);
        assert.equal(visible.body.script.status, 'published');
        assert.equal('review' in visible.body.script, false);
      }
      await reviewMarket(fixture, id, 'published');
      await ownerStates(id, 'published', '已发布');
      fixture.values.marketModerationMode = 'manual';
    }
    const stranger = { ...fixture.user, id: 2, role: 'member' };
    assert.equal((await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/manage'), { ...browser, user: stranger, params: { id: '1' } })).statusCode, 404);
    for (const route of ['GET /api/cloud/market', 'GET /api/cloud/device/market', 'GET /api/cloud/device/market/:id/source']) {
      const denied = await invoke(fixture.frontend.registry.get(route), { headers: {}, query: { mine: '1' }, params: { id: '1' } });
      assert.equal(denied.statusCode, 401);
    }
  } finally { global.fetch = originalFetch; fixture.raw.close(); }
});

test('an obsolete rejection cannot appear as the reason for a new device submission', async () => {
  const fixture = context();
  const originalFetch = global.fetch;
  try {
    plugin.boot(fixture.ctx);
    fixture.values.marketModerationMode = 'llm';
    fixture.values.llmApiUrl = 'https://review.example/v1/chat/completions';
    fixture.values.llmApiKey = 'review-key';
    fixture.values.llmModel = 'review-model';
    global.fetch = async () => ({ ok: true, async json() { return { choices: [{ message: { content: '{"decision":"reject","reason":"old reason"}' } }] }; } });
    const token = await pairDevice(fixture);
    const request = { headers: { authorization: 'Bearer ' + token }, params: {}, query: {}, body: { marketName: 'original', marketDescription: 'description', source: 'console.log(1)' } };
    const first = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/market/submit'), request);
    fixture.values.marketModerationMode = 'manual';
    await invoke(fixture.frontend.registry.get('POST /api/cloud/device/market/submit'), { ...request, body: { ...request.body, marketId: first.body.marketId, source: 'console.log(2)' } });
    await reviewMarket(fixture, first.body.marketId, 'rejected');
    for (const route of ['GET /api/cloud/device/market', 'GET /api/cloud/device/market/:id/source']) {
      const current = await invoke(fixture.frontend.registry.get(route), { ...request, query: { mine: '1' }, params: { id: String(first.body.marketId) } });
      assert.equal((current.body.script || current.body.scripts[0]).review, null);
    }
  } finally { global.fetch = originalFetch; fixture.raw.close(); }
});

test('documentation is public, searchable, and linked from the workspace and public market', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx);
    const request = { query: {}, params: {}, headers: {} };
    const index = await invoke(fixture.frontend.registry.get('GET /docs'), request);
    assert.equal(index.statusCode, 200);
    for (const doc of DOCS) {
      assert.ok(index.body.includes(`/jslab-cloud/docs/${doc.slug}`));
      const article = await invoke(fixture.frontend.registry.get('GET /docs/:slug'), { ...request, params: { slug: doc.slug } });
      assert.equal(article.statusCode, 200);
      assert.match(article.body, /aria-current="page"/);
      assert.match(article.body, /aria-label="本页目录"/);
      for (const [, anchor] of article.body.matchAll(/href="#([^"]+)"/g)) assert.ok(article.body.includes(`id="${anchor}"`));
      assert.doesNotMatch(article.body, /href="(?:\.\/)?[a-z-]+\.(?:md|d\.ts)"/);
    }
    const search = await invoke(fixture.frontend.registry.get('GET /docs'), { ...request, query: { q: 'dialog.number' } });
    assert.match(search.body, /找到 1 篇相关文档/);
    const searchResults = search.body.match(/<ul class="list-unstyled jslab-cloud-docs-list">([\s\S]*?)<\/ul>/)[1];
    assert.match(searchResults, /href="\/jslab-cloud\/docs\/runtime-api"/);
    assert.doesNotMatch(searchResults, /href="\/jslab-cloud\/docs\/getting-started"/);
    const empty = await invoke(fixture.frontend.registry.get('GET /docs'), { ...request, query: { q: '\"><script>alert(1)</script>' } });
    assert.match(empty.body, /没有找到相关文档/);
    assert.doesNotMatch(empty.body, /<script>alert\(1\)<\/script>/);
    const missing = await invoke(fixture.frontend.registry.get('GET /docs/:slug'), { ...request, params: { slug: '../../index.js' } });
    assert.equal(missing.statusCode, 404);
    const market = await invoke(fixture.frontend.registry.get('GET /workspace/market'), request);
    assert.match(market.body, /href="\/jslab-cloud\/docs"/);
    const workspace = await invoke(fixture.frontend.registry.get('GET /workspace'), { ...request, user: fixture.user });
    assert.match(workspace.body, /href="\/jslab-cloud\/docs"/);
  } finally { fixture.raw.close(); }
});

test('documentation escapes raw HTML and blocks active links without breaking code and tables', () => {
  const source = '# Title\n\n## Repeat\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))\n\n[Runtime](runtime-api.md)\n\n[Types](./ui-api.d.ts)\n\n## Repeat\n\n```js\nconsole.log("<script>");\n```\n\n| Key | Value |\n| --- | --- |\n| A | B |';
  const rendered = renderDocument(source);
  assert.doesNotMatch(rendered.html, /<script>|href="javascript:/);
  assert.match(rendered.html, /&lt;script&gt;/);
  assert.match(rendered.html, /href="\/jslab-cloud\/docs\/runtime-api"/);
  assert.match(rendered.html, /href="\/jslab-cloud\/docs\/download\/ui-api.d.ts"/);
  assert.match(rendered.html, /<table>/);
  assert.match(rendered.html, /<code class="language-js">/);
  assert.equal(new Set(rendered.headings.map(heading => heading.id)).size, 3);
});

test('documentation downloads only allow public type declarations and the AI prompt', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx);
    for (const file of ['runtime-api.d.ts', 'ui-api.d.ts']) {
      const result = await invoke(fixture.frontend.registry.get('GET /docs/download/:file'), { params: { file } });
      assert.equal(result.statusCode, 200);
      assert.equal(result.body, fs.readFileSync(path.join(__dirname, '../generated/docs', file), 'utf8'));
      assert.match(result.headers['Content-Disposition'], /attachment/);
    }
    for (const file of ['../../index.js', 'index.js', '__proto__']) {
      const result = await invoke(fixture.frontend.registry.get('GET /docs/download/:file'), { params: { file } });
      assert.equal(result.statusCode, 404);
    }
  } finally { fixture.raw.close(); }
});

test('the AI prompt downloads anonymously as Markdown from all three public entry points', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx);
    const request = { user: null, query: {}, params: {}, headers: {} };
    const downloaded = await invoke(fixture.frontend.registry.get('GET /docs/download/:file'), { ...request, params: { file: 'jslab-ai-prompt.md' } });
    assert.equal(downloaded.statusCode, 200);
    assert.equal(downloaded.body, buildAiPromptMarkdown());
    const legacy = await invoke(fixture.frontend.registry.get('GET /docs/download/:file'), { ...request, query: { version: '1' }, params: { file: 'jslab-ai-prompt.md' } });
    assert.equal(legacy.body, buildAiPromptMarkdown(1));
    assert.doesNotMatch(legacy.body, /内置字体与 Emoji 图标/);
    assert.equal(downloaded.headers['Content-Type'], 'text/markdown; charset=utf-8');
    assert.equal(downloaded.headers['Content-Disposition'], 'attachment; filename="jslab-ai-prompt.md"');
    assert.equal(downloaded.headers['Cache-Control'], 'no-cache');
    for (const route of ['GET /', 'GET /downloads', 'GET /docs/:slug']) {
      const page = await invoke(fixture.frontend.registry.get(route), { ...request, params: { slug: 'ai-guide' } });
      assert.equal(page.statusCode, 200);
      assert.match(page.body, /href="\/jslab-cloud\/docs\/download\/jslab-ai-prompt\.md" download/);
      assert.match(page.body, /内置 AI 同款提示词/);
      assert.match(page.body, /将 Markdown 发给其他 AI，生成 JSLab 脚本。/);
      assert.match(page.body, /class="jslab-prompt-card"/);
    }
  } finally { fixture.raw.close(); }
});

test('every API error receives a concrete public message', () => {
  assert.deepEqual(withErrorMessage({ error: 'device_auth_required' }), {
    error: 'device_auth_required',
    message: '设备令牌无效、已撤销或所属账户不可用，请重新配对设备。'
  });
  assert.equal(withErrorMessage({ error: 'future_error' }).message, '请求未完成；服务器错误标识为 future_error。');
  assert.equal(withErrorMessage({ error: 'rate_limited', message: '自定义限流窗口' }).message, '自定义限流窗口');
  assert.doesNotMatch(browserScript, /操作失败，请稍后重试|网络请求失败，请稍后重试|title:\s*danger\s*\?\s*['"]操作失败/);
  assert.match(browserScript, /响应中没有错误详情/);
});

function router() {
  const registry = new Map();
  const routes = { registry };
  for (const method of ['get', 'post', 'put', 'delete', 'patch', 'all']) {
    routes[method] = (path, ...handlers) => registry.set(method.toUpperCase() + ' ' + path, handlers);
  }
  return routes;
}

function response() {
  return {
    statusCode: 200, body: null, redirected: '', headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    send(body) { this.body = body; return this; },
    redirect(path) { this.redirected = path; return this; },
    setHeader(key, value) { this.headers[key] = value; },
    type() { return this; }
  };
}

async function invoke(handlers, req) {
  assert.ok(handlers, 'route must be registered');
  const res = response();
  let index = 0;
  const next = async () => { const handler = handlers[index++]; if (handler) return handler(req, res, next); };
  await next();
  return res;
}

function context() {
  const raw = new DatabaseSync(':memory:');
  const frontend = router();
  const admin = router();
  const user = { id: 1, username: 'tester', email: 'test@example.com', role: 'admin', status: 'active' };
  const values = {};
  const registeredConfig = [];
  const navigation = [];
  const closeHandlers = [];
  return {
    raw, frontend, admin, user, values, registeredConfig, navigation, closeHandlers,
    ctx: {
      onClose(handler) { closeHandlers.push(handler); },
      manifest: require('../manifest.json'), logger: { info() {}, warn() {} },
      config: { register(meta) { registeredConfig.push(meta); if (!(meta.key in values)) values[meta.key] = meta.defaultValue; }, get(key) { return values[key]; } },
      db: {
        table(name) { return 'cloud_' + name; }, prepare(sql) { return raw.prepare(sql); }, exec(sql) { return raw.exec(sql); },
        transaction(fn) { return (...args) => { raw.exec('BEGIN'); try { const result = fn(...args); raw.exec('COMMIT'); return result; } catch (error) { raw.exec('ROLLBACK'); throw error; } }; }
      },
      routes: { frontend, admin },
      users: {
        current(req) { return req.user || null; }, get(id) { return id === user.id ? user : null; },
        requireAuth(req, res, next) { return req.user ? next() : res.status(401).send('auth'); },
        requireAdmin(req, res, next) { return req.user?.role === 'admin' ? next() : res.status(403).send('admin'); }
      },
      security: { csrfToken() { return 'csrf'; }, csrfProtection(req, res, next) { return next(); } },
      caddy: { registerSubdomain(name) { assert.equal(name, 'jslab-api'); } },
      navigation: { register(item) { navigation.push(item); } },
      render: { withLayout(_req, res, content) { res.body = content; }, adminPage(_req, res, content) { res.body = content; } },
      events: { emit() {} }
    }
  };
}

function enableCloud(fixture) {
  fixture.raw.prepare(`INSERT INTO cloud_user_entitlements (user_id,cloud_enabled,ai_enabled,ai_credit_cents,activated_at) VALUES (?,1,1,500,datetime('now'))`).run(fixture.user.id);
}

test('review upgrade: boot without install preserves legacy data and configuration on repeated boots', () => {
  const fixture = context();
  try {
    // Prepare the preceding schema through durable setup; never call install.
    const { ensurePersistentState } = require('../lib/persistent-state');
    ensurePersistentState(fixture.ctx);
    fixture.raw.exec(`ALTER TABLE cloud_scripts ADD COLUMN type TEXT NOT NULL DEFAULT 'console';
      ALTER TABLE cloud_market_scripts ADD COLUMN type TEXT NOT NULL DEFAULT 'console';
      ALTER TABLE cloud_market_scripts ADD COLUMN pending_type TEXT;
      ALTER TABLE cloud_moderation_reviews DROP COLUMN content_hash;
      INSERT INTO cloud_moderation_reviews(script_id,model,decision,reason) VALUES(1,'old-model','approve','old review');
      INSERT INTO cloud_scripts(user_id,name,source,hash,checksum,type)
        VALUES(1,'legacy.ui.js','console.log(1)','unchanged-hash','unchanged-checksum','ui');
      INSERT INTO cloud_market_scripts(owner_user_id,name,source,hash,checksum,status,type,pending_name,pending_type,pending_source,pending_hash,pending_checksum,pending_status)
        VALUES(1,'Legacy','console.log(2)','live-hash','live-checksum','published','console','Pending','ui','console.log(3)','pending-hash','pending-checksum','pending');
      CREATE INDEX cloud_scripts_updated ON cloud_scripts(updated_at);`);
    enableCloud(fixture);
    fixture.raw.exec(`UPDATE cloud_user_entitlements SET ai_credit_cents=400;
      INSERT INTO cloud_ai_reservations(user_id,reserved_cents) VALUES(1,100);
      DROP TABLE cloud_market_reports;`);
    fixture.values.aiApiKey = 'saved-private-key';
    fixture.values.aiModel = 'custom-model';
    const saved = table => JSON.parse(JSON.stringify(fixture.raw.prepare(`SELECT * FROM cloud_${table}`).all())).map(({type,pending_type,...row})=>row);
    const before = {scripts:saved('scripts'),market:saved('market_scripts')};
    plugin.boot(fixture.ctx);
    assert.deepEqual({scripts:saved('scripts'),market:saved('market_scripts')},before);
    assert.equal(fixture.values.aiApiKey,'saved-private-key');
    assert.equal(fixture.values.aiModel,'custom-model');
    assert.ok(fixture.raw.prepare("SELECT name FROM sqlite_master WHERE name='cloud_market_reports'").get());
    assert.ok(fixture.raw.prepare("SELECT name FROM sqlite_master WHERE name='cloud_scripts_updated'").get());
    const review = fixture.raw.prepare('SELECT * FROM cloud_moderation_reviews').get();
    assert.equal(review.reason,'old review'); assert.equal(review.content_hash,null);
    assert.equal(fixture.raw.prepare('SELECT ai_credit_cents FROM cloud_user_entitlements').get().ai_credit_cents,500);
    assert.equal(fixture.raw.prepare('SELECT status FROM cloud_ai_reservations').get().status,'cancelled');
    plugin.boot(fixture.ctx);
    assert.deepEqual({scripts:saved('scripts'),market:saved('market_scripts')},before);
    assert.equal(fixture.raw.prepare('SELECT ai_credit_cents FROM cloud_user_entitlements').get().ai_credit_cents,500);
    for (const table of ['scripts','market_scripts']) assert.ok(fixture.raw.prepare(`PRAGMA table_info(cloud_${table})`).all().every(column=>!['type','pending_type'].includes(column.name)));
  } finally { fixture.raw.close(); }
});


async function pairDevice(fixture, name = 'JSLab device') {
  const start = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/pairing/start'), { body: { name }, query: {}, params: {}, headers: { host: '192.168.3.17:3000' } });
  await invoke(fixture.frontend.registry.get('POST /pair/claim'), { user: fixture.user, body: { code: start.body.code }, query: {}, params: {}, headers: {} });
  const exchange = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/exchange'), { body: { code: start.body.code }, query: {}, params: {}, headers: {} });
  return exchange.body.token;
}

test('valid device AI request reaches provider configuration check', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx);
    enableCloud(fixture);
    const token = await pairDevice(fixture);
    const result = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/ai/generate'), {
      body: { runtimeContract: RUNTIME_CONTRACT, mode: 'create', name: 'example.js', prompt: 'Create a short example' },
      params: {}, query: {}, headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(result.statusCode, 503);
    assert.equal(result.body.error, 'ai_not_configured');
  } finally { fixture.raw.close(); }
});

test('configured device AI request generates source and settles credit', async () => {
  for (const [jslabVersion, expectedVersion] of [[undefined, 1], ['2.0.5', 1], ['2.0.6', 2], ['2.0.7', 3], ['2.0.8', 3], ['2.0.9', 4], ['2.0.10', 4], ['3.0.0', 4], ['invalid', 1]]) {
    const fixture = context();
    const previousFetch = globalThis.fetch;
    try {
      plugin.boot(fixture.ctx);
      enableCloud(fixture);
      fixture.values.aiApiUrl = 'https://provider.example/v1/chat/completions';
      fixture.values.aiApiKey = 'test-key';
      globalThis.fetch = async (_url, options) => {
        assert.equal(JSON.parse(options.body).messages[0].content, buildAiSystemPrompt(expectedVersion));
        return {
          ok: true,
          async json() {
            return { choices: [{ message: { content: 'console.log("ok")' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
          }
        };
      };
      const token = await pairDevice(fixture);
      const result = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/ai/generate'), {
        body: { runtimeContract: RUNTIME_CONTRACT, mode: 'create', name: 'example.js', prompt: 'Create a short example' },
        params: {}, query: { jslabVersion }, headers: { authorization: `Bearer ${token}` }
      });
      assert.equal(result.statusCode, 200);
      assert.equal(result.body.aiPromptVersion, expectedVersion);
      assert.equal(result.body.code, 'console.log("ok")');
      assert.equal(result.body.usage.chargedCents, 1);
      assert.equal(fixture.raw.prepare('SELECT status FROM cloud_ai_reservations').get().status, 'settled');
    } finally {
      globalThis.fetch = previousFetch;
      fixture.raw.close();
    }
  }
});

test('device AI uses only the build target for layout even when hardware differs', async () => {
  const fixture = context();
  const previousFetch = globalThis.fetch;
  try {
    plugin.boot(fixture.ctx);
    enableCloud(fixture);
    fixture.values.aiApiUrl = 'https://provider.example/v1/chat/completions';
    fixture.values.aiApiKey = 'test-key';
    const token = await pairDevice(fixture, 'Xiaomi M2458B1');
    const headers = { authorization: `Bearer ${token}` };
    const tid = '0123456789abcdef';
    const entitlements = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/entitlements'), {
      headers, params: {}, query: { tid, tModel: 'M2459B1' }
    });
    assert.equal(entitlements.statusCode, 200);
    const prompts = [];
    globalThis.fetch = async (_url, options) => {
      prompts.push(JSON.parse(options.body).messages[0].content);
      return { ok: true, async json() {
        return { choices: [{ message: { content: 'console.log(1)' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
      } };
    };
    const generate = query => invoke(fixture.frontend.registry.get('POST /api/cloud/device/ai/generate'), {
      headers, params: {}, query,
      body: { runtimeContract: RUNTIME_CONTRACT, mode: 'create', name: 'layout.js', prompt: '布局测试' }
    });
    assert.equal((await generate({ jslabVersion: '2.0.8', jslabTarget: 'band10', tModel: 'M2558B1' })).body.aiPromptVersion, 3);
    assert.equal((await generate({ tid, jslabVersion: '2.1.0', jslabTarget: 'redmi-watch5' })).body.aiPromptVersion, 4);
    assert.equal((await generate({ jslabTarget: 'bandpro', tScreen: '212x520' })).body.aiPromptVersion, 1);
    assert.equal((await generate({ tid, tModel: 'M2458B1' })).statusCode, 200);
    assert.equal((await generate({ jslabVersion: '2.1.0', jslabTarget: 'unrecognized' })).statusCode, 200);
    assert.equal((await generate({ jslabVersion: '2.1.1', jslabTarget: 'band10' })).body.aiPromptVersion, 4);
    assert.match(prompts[0], /根内容宽 196px/);
    assert.doesNotMatch(prompts[0], /必须兼容两种设备|M2459B1|onTouchStart/);
    assert.match(prompts[1], /根内容宽 372px/);
    assert.match(prompts[2], /根内容宽 324px/);
    assert.equal(prompts[3], buildAiSystemPrompt(1));
    assert.equal(prompts[4], buildAiSystemPrompt(4));
    assert.match(prompts[5], /屏幕 212×520，根内容宽 196px/);
    assert.match(prompts[5], /onTouchStart/);
  } finally {
    globalThis.fetch = previousFetch;
    fixture.raw.close();
  }
});

test('AI billing settles estimates, cache hits, refunds, and price snapshots', async (t) => {
  const cases = [
    { name: 'underestimate supplements the reservation once', usage: { prompt_tokens: 100000, completion_tokens: 5 }, status: 200, charged: 51 },
    { name: 'cached input uses its configured price', usage: { prompt_tokens: 100000, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 90000 } }, cachedPrice: 10, status: 200, charged: 6 },
    { name: 'price changes do not reprice an in-flight request', usage: { prompt_tokens: 10, completion_tokens: 5 }, reprice: true, status: 200, charged: 1 },
    { name: 'provider failure refunds the reservation', failure: true, status: 502, error: 'ai_provider_unavailable' },
    { name: 'syntactically valid but truncated output is rejected and refunded', reason: 'length', usage: { prompt_tokens: 10, completion_tokens: 5 }, status: 502, error: 'ai_invalid_response' },
    { name: 'invalid cached usage is rejected and refunded', usage: { prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 11 } }, status: 502, error: 'ai_invalid_response' },
    { name: 'insufficient supplementary credit cannot make balance negative', usage: { prompt_tokens: 10000000, completion_tokens: 5 }, status: 402, error: 'ai_credit_insufficient' },
    { name: 'insufficient initial credit never calls the provider', balance: 0, status: 402, error: 'ai_credit_insufficient', calls: 0 }
  ];
  for (const sample of cases) await t.test(sample.name, async () => {
    const fixture = context();
    const previousFetch = globalThis.fetch;
    let calls = 0;
    const balance = sample.balance ?? 500;
    try {
      plugin.boot(fixture.ctx); enableCloud(fixture);
      fixture.raw.prepare('UPDATE cloud_user_entitlements SET ai_credit_cents=?').run(balance);
      fixture.values.aiApiUrl = 'https://provider.example/v1/chat/completions';
      fixture.values.aiApiKey = 'test-key';
      if (sample.cachedPrice) fixture.values.aiCachedInputCentsPerMillionTokens = sample.cachedPrice;
      globalThis.fetch = async (_url, options) => {
        calls += 1;
        const sent = JSON.parse(options.body);
        assert.equal(sent.messages[0].content, buildAiSystemPrompt(1));
        assert.doesNotMatch(sent.messages.map(message => message.content).join('\n'), /unused-client-info|旧代码不应发送/);
        assert.match(sent.messages[1].content, /文件名："计数.js"/);
        assert.match(sent.messages[1].content, /用户需求：\n生成计数器/);
        if (sample.reprice) {
          fixture.values.aiInputCentsPerMillionTokens = 1000000;
          fixture.values.aiOutputCentsPerMillionTokens = 1000000;
        }
        if (sample.failure) throw new Error('provider unavailable');
        return { ok: true, json: async () => ({ choices: [{ finish_reason: sample.reason || 'stop', message: { content: 'console.log(0)' } }], usage: sample.usage }) };
      };
      const token = await pairDevice(fixture);
      const result = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/ai/generate'), {
        body: { runtimeContract: RUNTIME_CONTRACT, mode: 'create', name: '计数.js', prompt: '生成计数器', source: '旧代码不应发送', environment: { appVersion: 'unused-client-info' } },
        params: {}, query: {}, headers: { authorization: `Bearer ${token}` }
      });
      assert.equal(result.statusCode, sample.status);
      assert.equal(calls, sample.calls ?? 1);
      const credit = fixture.raw.prepare('SELECT ai_credit_cents FROM cloud_user_entitlements').get().ai_credit_cents;
      const reservations = fixture.raw.prepare('SELECT * FROM cloud_ai_reservations').all();
      const usage = fixture.raw.prepare('SELECT * FROM cloud_ai_usage').all();
      if (sample.charged) {
        assert.equal(result.body.usage.chargedCents, sample.charged);
        assert.equal(credit, balance - sample.charged);
        assert.equal(usage.length, 1);
        assert.equal(usage[0].charged_cents, sample.charged);
        assert.equal(reservations[0].status, 'settled');
        if (sample.charged === 51) assert.ok(reservations[0].reserved_cents < sample.charged);
      } else {
        assert.equal(result.body.error, sample.error);
        assert.equal(credit, balance);
        assert.equal(usage.length, 0);
        assert.ok(reservations.every(row => row.status === 'cancelled'));
      }
    } finally { globalThis.fetch = previousFetch; fixture.raw.close(); }
  });
});

test('concurrent AI requests cannot spend another request reservation', async () => {
  const { buildAiUserPrompt } = require('../lib/ai-prompts');
  const { estimateTokenCount } = require('../lib/ai-service');
  const body = { runtimeContract: RUNTIME_CONTRACT, mode: 'create', name: 'count.js', prompt: '生成计数器' };
  const reserved = Math.ceil(((estimateTokenCount(buildAiSystemPrompt(1) + buildAiUserPrompt(body)) + 128) * 500 + 8192 * 1000) / 1000000);
  const fixture = context();
  const previousFetch = globalThis.fetch;
  const waiting = [];
  const requests = [];
  const complete = (resolve, inputTokens) => resolve({ ok: true, json: async () => ({ choices: [{ message: { content: 'console.log(1)' } }], usage: { prompt_tokens: inputTokens, completion_tokens: 0 } }) });
  try {
    plugin.boot(fixture.ctx); enableCloud(fixture);
    fixture.raw.prepare('UPDATE cloud_user_entitlements SET ai_credit_cents=?').run(reserved * 2 + 5);
    fixture.values.aiApiUrl = 'https://provider.example/v1/chat/completions'; fixture.values.aiApiKey = 'test-key';
    globalThis.fetch = () => new Promise(resolve => waiting.push(resolve));
    const token = await pairDevice(fixture);
    const invokeAi = () => invoke(fixture.frontend.registry.get('POST /api/cloud/device/ai/generate'), { body, params: {}, query: {}, headers: { authorization: `Bearer ${token}` } });
    requests.push(invokeAi(), invokeAi());
    await new Promise(setImmediate);
    assert.equal(waiting.length, 2);
    assert.equal(fixture.raw.prepare('SELECT ai_credit_cents FROM cloud_user_entitlements').get().ai_credit_cents, 5);
    const third = await invokeAi();
    assert.equal(third.statusCode, 402); assert.equal(waiting.length, 2);
    complete(waiting.shift(), (reserved + 6) * 2000);
    const first = await requests[0];
    assert.equal(first.statusCode, 402);
    assert.equal(fixture.raw.prepare('SELECT COUNT(*) AS n FROM cloud_ai_reservations WHERE status=\'reserved\'').get().n, 1);
    complete(waiting.shift(), 10);
    const second = await requests[1];
    assert.equal(second.statusCode, 200);
    assert.equal(fixture.raw.prepare('SELECT ai_credit_cents FROM cloud_user_entitlements').get().ai_credit_cents, reserved * 2 + 4);
    assert.equal(fixture.raw.prepare('SELECT COUNT(*) AS n FROM cloud_ai_usage').get().n, 1);
  } finally {
    waiting.forEach(resolve => complete(resolve, 10));
    await Promise.allSettled(requests);
    globalThis.fetch = previousFetch; fixture.raw.close();
  }
});

async function submitMarket(fixture, created, overrides = {}) {
  const cloud = await invoke(fixture.frontend.registry.get('GET /api/cloud/scripts/:id'), { user: fixture.user, params: { id: String(created.body.id) }, query: {}, headers: {} });
  return invoke(fixture.frontend.registry.get('POST /api/cloud/market/submit'), { user: fixture.user, body: { marketName: cloud.body.script.name, marketDescription: 'description', marketTags: '', source: cloud.body.source, ...overrides }, params: {}, query: {}, headers: {} });
}

async function reviewMarket(fixture, id, status) {
  const params = { id: String(id) };
  const detail = await invoke(fixture.admin.registry.get('GET /scripts/:id'), {
    user: fixture.user, body: {}, params, query: {}, headers: {}
  });
  const match = detail.body.match(/name="review_snapshot" value="([A-Za-z0-9+/=]+)"/);
  assert.ok(match, 'admin review form should include the reviewed snapshot');
  return invoke(fixture.admin.registry.get('POST /scripts/:id/review'), {
    user: fixture.user, body: { status, review_snapshot: match[1] }, params, query: {}, headers: {}
  });
}

test('legacy market device migration defaults to Pro without overwriting declared devices', () => {
  const fixture = context();
  try {
    plugin.install(fixture.ctx);
    fixture.raw.exec(`ALTER TABLE cloud_market_scripts DROP COLUMN supported_devices;
      ALTER TABLE cloud_market_scripts DROP COLUMN pending_supported_devices;
      INSERT INTO cloud_market_scripts(owner_user_id,name,source,hash,checksum,status)
        VALUES(1,'legacy.js','console.log(1)','old-hash','old-checksum','published');`);
    plugin.boot(fixture.ctx);
    let row = fixture.raw.prepare('SELECT * FROM cloud_market_scripts').get();
    assert.equal(row.supported_devices, '["pro"]');
    assert.equal(row.source, 'console.log(1)'); assert.equal(row.hash, 'old-hash'); assert.equal(row.checksum, 'old-checksum');
    fixture.raw.prepare('UPDATE cloud_market_scripts SET supported_devices=?').run('["rw"]');
    plugin.boot(fixture.ctx);
    row = fixture.raw.prepare('SELECT * FROM cloud_market_scripts').get();
    assert.equal(row.supported_devices, '["rw"]');
  } finally { fixture.raw.close(); }
});

test('old device submissions default to Pro and device metadata stays pending until approval', async () => {
  const fixture = context();
  try {
    plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
    const token = await pairDevice(fixture);
    const headers = { authorization: 'Bearer ' + token };
    const submit = body => invoke(fixture.frontend.registry.get('POST /api/cloud/device/market/submit'), {
      body: { marketName:'Devices', marketDescription:'Compatible script', source:'console.log(1)', ...body }, params:{}, query:{}, headers
    });
    const old = await submit({}); assert.equal(old.statusCode, 200);
    const id = String(old.body.marketId);
    await reviewMarket(fixture, id, 'published');
    const read = mine => invoke(fixture.frontend.registry.get('GET /api/cloud/device/market/:id/source'), {params:{id}, query:mine?{mine:'1'}:{}, headers});
    assert.deepEqual((await read(false)).body.script.supportedDevices, ['pro']);
    assert.equal((await submit({marketId:id,supportedDevices:['rw','pro','rw','band10']})).statusCode,200);
    assert.deepEqual((await read(false)).body.script.supportedDevices, ['pro']);
    assert.deepEqual((await read(true)).body.script.supportedDevices, ['pro','rw','band10']);
    const managed = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/manage'), {user:fixture.user,params:{id},query:{},headers:{}});
    assert.deepEqual(managed.body.script.supportedDevices,['pro','rw','band10']);
    await reviewMarket(fixture,id,'published');
    assert.deepEqual((await read(false)).body.script.supportedDevices, ['pro','rw','band10']);
    const publicPage = await invoke(fixture.frontend.registry.get('GET /workspace/market'), {user:fixture.user,query:{},params:{},headers:{}});
    assert.match(publicPage.body,/适配设备：Pro \/ RW \/ Band10/);
    assert.match(publicPage.body,/name="supportedDevices" value="band10"/);
    const listed = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/market'), {query:{},params:{},headers:{}});
    assert.deepEqual(listed.body.scripts[0].supportedDevices,['pro','rw','band10']);
    assert.equal((await submit({marketId:id,supportedDevices:['rw']})).statusCode,200);
    assert.deepEqual((await read(true)).body.script.supportedDevices, ['rw','band10']);
    assert.equal((await submit({marketId:id,supportedDevices:['rw'],supportedDevicesVersion:2})).statusCode,200);
    assert.deepEqual((await read(true)).body.script.supportedDevices, ['rw']);
    assert.equal((await submit({supportedDevices:['unknown']})).statusCode,400);
    const empty = await submit({supportedDevices:[]}); assert.equal(empty.statusCode,200);
    assert.equal(fixture.raw.prepare('SELECT supported_devices FROM cloud_market_scripts WHERE id=?').get(empty.body.marketId).supported_devices,'["pro"]');
  } finally { fixture.raw.close(); }
});

test('installs idempotently and registers cloud and download navigation with one admin entry', () => {
  const fixture = context();
  plugin.install(fixture.ctx); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  assert.equal(fixture.navigation.filter((item) => item.surface === 'frontend').length, 2);
  assert.equal(fixture.navigation.filter((item) => item.surface === 'admin').length, 1);
  assert.equal(fixture.navigation[0].name, 'JSLab Cloud');
  assert.ok(fixture.navigation.some(item => item.surface === 'frontend' && item.path === '/jslab-cloud/downloads'));
  assert.ok(fixture.frontend.registry.has('GET /downloads'));
  assert.ok(fixture.raw.prepare(`SELECT name FROM sqlite_master WHERE name='cloud_market_scripts'`).get());
  assert.equal(fixture.raw.prepare(`SELECT name FROM sqlite_master WHERE name='cloud_script_versions'`).get(), undefined);
  assert.equal(fixture.raw.prepare(`SELECT name FROM sqlite_master WHERE name='cloud_sync_events'`).get(), undefined);
  const scriptColumns = fixture.raw.prepare(`PRAGMA table_info(cloud_scripts)`).all().map((column) => column.name);
  assert.ok(scriptColumns.includes('source'));
  assert.ok(!scriptColumns.includes('current_revision'));
  assert.ok(!scriptColumns.includes('description'));
  assert.ok(!scriptColumns.includes('tags'));
});

test('the public JSLab homepage links to the workspace, downloads, and acquisition channels', async t => {
  const fixture = context();
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'jslab-home-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fixture.values.downloadsDirectory = directory;
  const apk = new (require('jszip'))();
  apk.file('AndroidManifest.xml', 'icu.ccicc.jslab');
  apk.file('classes.dex', 'test data');
  fs.writeFileSync(path.join(directory, 'JSLab-Android-Sync.apk'), await apk.generateAsync({ type: 'nodebuffer' }));
  try {
    plugin.boot(fixture.ctx);
    const page = await invoke(fixture.frontend.registry.get('GET /'), { user: null, headers: {}, query: {} });
    assert.equal(page.statusCode, 200);
    assert.equal(page.redirected, '');
    assert.match(page.body, /把 JavaScript/);
    assert.match(page.body, /href="\/jslab-cloud\/downloads"/);
    assert.match(page.body, /href="\/jslab-cloud\/workspace"/);
    assert.match(page.body, /AstroBox/);
    assert.match(page.body, /bandbbs\.cn\/resources\/8607/);
    assert.match(page.body, /bandbbs\.cn\/resources\/8733/);
    assert.match(page.body, /米坛 · 小米手环 Pro/);
    assert.match(page.body, /米坛 · 红米手表/);
    assert.match(page.body, /Android 同步器/);
    assert.match(page.body, /href="\/jslab-cloud\/downloads\/android" download/);
    assert.match(page.body, /jslab-screen-scripts-20261009\.png/);
    assert.match(page.body, /jslab-screen-code-20261009\.png/);
    assert.match(page.body, /jslab-screen-market-20261009\.png/);
    assert.ok(page.body.indexOf('jslab-home-quickstart') < page.body.indexOf('jslab-home-preview'));
    fs.unlinkSync(path.join(directory, 'JSLab-Android-Sync.apk'));
    const withoutAndroid = await invoke(fixture.frontend.registry.get('GET /'), { user: null, headers: {}, query: {} });
    assert.match(withoutAndroid.body, /Android 同步器暂未提供/);
    assert.doesNotMatch(withoutAndroid.body, /href="\/jslab-cloud\/downloads\/android"/);
  } finally { fixture.raw.close(); }
});

test('handset starts, web claims without activation, and handset exchanges pairing', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  const start = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/pairing/start'), { body: { name: 'Band Pro' }, query: {}, params: {}, headers: { host: '192.168.3.17:3000' } });
  assert.match(start.body.code, /^[0-9A-F]{8}$/);
  assert.match(start.body.qrValue, /^http:\/\/192\.168\.3\.17:3000\/jslab-cloud\/pair\?code=/);
  const pending = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/pairing/status'), { query: { code: start.body.code }, params: {}, headers: {} });
  assert.equal(pending.body.status, 'pending');
  await invoke(fixture.frontend.registry.get('POST /pair/claim'), { user: fixture.user, body: { code: start.body.code }, query: {}, params: {}, headers: {} });
  const claimed = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/pairing/status'), { query: { code: start.body.code }, params: {}, headers: {} });
  assert.equal(claimed.body.status, 'claimed');
  const exchanged = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/exchange'), { body: { code: start.body.code }, query: {}, params: {}, headers: {} });
  assert.equal(exchanged.statusCode, 200);
  const repeated = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/exchange'), { body: { code: start.body.code }, query: {}, params: {}, headers: {} });
  assert.equal(repeated.statusCode, 400);
});

test('QR pairing redirects anonymous users to the host auth page and preserves the full return URL', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx);
    const start = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/pairing/start'), {
      body: { name: 'Band Pro' }, query: {}, params: {}, headers: { host: 'local' }
    });
    const originalUrl = '/jslab-cloud/pair?code=' + start.body.code;
    const req = { originalUrl, session: {}, query: { code: start.body.code }, headers: {} };
    const anonymous = await invoke(fixture.frontend.registry.get('GET /pair'), req);
    assert.equal(anonymous.redirected, '/auth');
    assert.equal(req.session.returnTo, originalUrl);
    const signedIn = await invoke(fixture.frontend.registry.get('GET /pair'), { ...req, user: fixture.user });
    assert.match(signedIn.body, /确认配对/);
    assert.ok(signedIn.body.includes(`name="code" value="${start.body.code}"`));
    const invalid = await invoke(fixture.frontend.registry.get('GET /pair'), { ...req, query: { code: '../bad' } });
    assert.equal(invalid.statusCode, 400);
  } finally { fixture.raw.close(); }
});

test('pairing QR origin is hot reloadable', async () => {
  const fixture = context(); plugin.install(fixture.ctx); fixture.values.pairingPublicOrigin = 'https://ccicc.icu'; plugin.boot(fixture.ctx);
  const start = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/pairing/start'), { body: {}, query: {}, params: {}, headers: { host: 'local' } });
  assert.match(start.body.qrValue, /^https:\/\/ccicc\.icu\/jslab-cloud\/pair\?code=/);
});

test('production API host keeps the handset API separate from the secure pairing page', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  const start = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/pairing/start'), {
    body: { name: 'Band Pro' }, query: {}, params: {},
    headers: { host: 'jslab-api.ccicc.icu', 'x-forwarded-proto': 'http' }
  });
  assert.equal(start.body.qrValue.indexOf('https://ccicc.icu/jslab-cloud/pair?code='), 0);
  assert.equal(start.body.qrValue.indexOf('jslab-cloud/jslab-cloud'), -1);
});

test('cloud space overwrites current content and deletes without tombstones', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'demo.js', source: 'console.log(1)' }, params: {}, query: {}, headers: {} });
  const updated = await invoke(fixture.frontend.registry.get('POST /workspace/scripts/:id/save'), { user: fixture.user, body: { name: 'demo.js', source: 'console.log(2)' }, params: { id: String(created.body.id) }, query: {}, headers: {} });
  assert.equal(updated.statusCode, 200);
  const current = await invoke(fixture.frontend.registry.get('GET /api/cloud/scripts/:id'), { user: fixture.user, params: { id: String(created.body.id) }, query: {}, headers: {} });
  assert.equal(current.body.source, 'console.log(2)');
  await invoke(fixture.frontend.registry.get('POST /workspace/scripts/:id/delete'), { user: fixture.user, body: {}, params: { id: String(created.body.id) }, query: {}, headers: {} });
  assert.equal(fixture.raw.prepare(`SELECT COUNT(*) AS count FROM cloud_scripts WHERE id=?`).get(created.body.id).count, 0);
});

test('market publication is an independent snapshot', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'market.js', source: 'console.log("published")' }, params: {}, query: {}, headers: {} });
  const submitted = await submitMarket(fixture, created);
  assert.equal(submitted.body.status, 'pending');
  await reviewMarket(fixture, submitted.body.marketId, 'published');
  await invoke(fixture.frontend.registry.get('POST /workspace/scripts/:id/save'), { user: fixture.user, body: { name: 'market.js', source: 'console.log("changed")' }, params: { id: String(created.body.id) }, query: {}, headers: {} });
  const resubmitted = await submitMarket(fixture, created);
  assert.equal(resubmitted.body.status, 'pending');
  assert.notEqual(resubmitted.body.marketId, submitted.body.marketId);
  const market = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/source'), { params: { id: String(submitted.body.marketId) }, query: {}, headers: {} });
  assert.equal(market.body.script.source, 'console.log("published")');
  await reviewMarket(fixture, resubmitted.body.marketId, 'rejected');
  const stillPublished = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/source'), { params: { id: String(submitted.body.marketId) }, query: {}, headers: {} });
  assert.equal(stillPublished.body.script.source, 'console.log("published")');
  const cloudColumns = fixture.raw.prepare(`PRAGMA table_info(cloud_scripts)`).all().map((column) => column.name);
  assert.ok(!cloudColumns.includes('visibility'));
  assert.ok(!cloudColumns.includes('market_status'));
});

test('market submission reuses only cloud source and keeps separately entered metadata', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'cloud-name.js', description: 'cloud description', source: 'console.log(7)' }, params: {}, query: {}, headers: {} });
  const submitted = await submitMarket(fixture, created, { marketName: 'Market Title.js', marketDescription: 'market description', marketTags: 'tool, demo' });
  const market = fixture.raw.prepare(`SELECT name,description,tags,source FROM cloud_market_scripts WHERE id=?`).get(submitted.body.marketId);
  assert.equal(market.name, 'Market Title.js');
  assert.equal(market.type, undefined);
  assert.equal(market.description, 'market description');
  assert.deepEqual(JSON.parse(market.tags), ['tool', 'demo']);
  assert.equal(market.source, 'console.log(7)');
});

test('market submission requires login but not activation and validates independent input', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  const route = fixture.frontend.registry.get('POST /api/cloud/market/submit');
  const anonymous = await invoke(route, { body: {}, params: {}, query: {}, headers: {} });
  assert.equal(anonymous.statusCode, 401);
  const incomplete = await invoke(route, { user: fixture.user, body: { marketName: '', source: '' }, params: {}, query: {}, headers: { accept: 'application/json' } });
  assert.equal(incomplete.statusCode, 400);
  const complete = await invoke(route, { user: fixture.user, body: { marketName: 'usable.js', marketDescription: 'usable', marketTags: 'test', source: 'console.log(1)', ajax: '1' }, params: {}, query: {}, headers: { accept: 'application/json' } });
  assert.equal(complete.statusCode, 200);
  assert.equal(complete.body.status, 'pending');
  assert.equal(complete.body.message, '市场脚本已提交审核。');
  const edit = await invoke(route, { user: fixture.user, body: { marketId: complete.body.marketId, marketName: 'updated.js', marketDescription: 'updated', source: 'console.log(2)' }, params: {}, query: {}, headers: { accept: 'application/json' } });
  assert.equal(edit.statusCode, 200);
  assert.equal(edit.body.marketId, complete.body.marketId);
  const browserForm = await invoke(route, {
    user: fixture.user, body: { marketName: 'form.js', marketDescription: 'form', source: 'console.log(3)', _csrf: 'present' },
    params: {}, query: {}, headers: {}
  });
  assert.equal(browserForm.redirected, '/jslab-cloud/workspace/market?tab=mine');
  assert.equal(fixture.raw.prepare('SELECT COUNT(*) AS count FROM cloud_user_entitlements').get().count, 0);
});

test('unactivated account can open an independent market publishing form', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  try {
    const route = fixture.frontend.registry.get('GET /workspace/market');
    const market = await invoke(route, { user: fixture.user, body: {}, query: {}, params: {}, headers: {} });
    assert.equal(fixture.raw.prepare('SELECT COUNT(*) AS count FROM cloud_user_entitlements').get().count, 0);
    assert.match(market.body, /data-cloud-publish-new data-bs-toggle="modal" data-bs-target="#cloud-publish-modal">发布脚本<\/button>/);
    assert.match(market.body, /<form method="post" action="\/jslab-cloud\/api\/cloud\/market\/submit" data-cloud-ajax data-cloud-publish-form>/);
    assert.match(browserScript, /newPublishForm\.dataset\.marketId = ''/);
    const guest = await invoke(route, { body: {}, query: {}, params: {}, headers: {} });
    assert.doesNotMatch(guest.body, /data-cloud-publish-new|data-cloud-publish-form/);
  } finally { fixture.raw.close(); }
});

test('paired unactivated device can submit to market while cloud space still requires activation', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  const route = fixture.frontend.registry.get('POST /api/cloud/device/market/submit');
  const body = { marketName: '手环工具', marketDescription: '在手环上运行的工具', marketTags: '工具, 手环', source: 'console.log("watch")', _csrf: 'untrusted' };
  const anonymous = await invoke(route, { body, params: {}, query: {}, headers: {} });
  assert.equal(anonymous.statusCode, 401);
  const token = await pairDevice(fixture);
  const req = { body, params: {}, query: {}, headers: { authorization: 'Bearer ' + token } };
  const submitted = await invoke(route, req);
  assert.equal(submitted.statusCode, 200);
  assert.equal(submitted.redirected, '');
  assert.equal(submitted.body.status, 'pending');
  const saved = fixture.raw.prepare('SELECT owner_user_id,name,description,tags,source FROM cloud_market_scripts WHERE id=?').get(submitted.body.marketId);
  assert.deepEqual({ name:saved.name, description:saved.description, tags:JSON.parse(saved.tags), source:saved.source },
    { name:'手环工具', description:'在手环上运行的工具', tags:['工具','手环'], source:'console.log("watch")' });
  assert.equal(saved.owner_user_id, fixture.user.id);
  const cloud = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/scripts'), {
    params: {}, query: {}, headers: { authorization: 'Bearer ' + token }
  });
  assert.equal(cloud.statusCode, 403);
  assert.equal(cloud.body.error, 'activation_required');
  const browserOnly = await invoke(fixture.frontend.registry.get('GET /api/cloud/scripts'), {
    params: {}, query: {}, headers: { authorization: 'Bearer ' + token }
  });
  assert.equal(browserOnly.statusCode, 401);
  assert.equal(fixture.frontend.registry.has('PUT /api/cloud/scripts/:id'), false);
  assert.equal(fixture.raw.prepare('SELECT COUNT(*) AS count FROM cloud_user_entitlements').get().count, 0);
});

test('device file API uses bearer identity for its complete file lifecycle', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const token = await pairDevice(fixture);
  const headers = { authorization: 'Bearer ' + token };
  const route = (method, path) => fixture.frontend.registry.get(method + ' ' + path);
  const created = await invoke(route('POST', '/api/cloud/device/scripts'), {
    body: { name: 'watch.js', source: 'console.log(1)', _csrf: 'untrusted' }, params: {}, query: {}, headers
  });
  assert.equal(created.statusCode, 200);
  assert.equal(created.redirected, '');
  const id = String(created.body.id);
  const listed = await invoke(route('GET', '/api/cloud/device/scripts'), { params: {}, query: {}, headers });
  assert.deepEqual(listed.body.scripts.map(script => script.name), ['watch.js']);
  const read = await invoke(route('GET', '/api/cloud/device/scripts/:id'), { params: { id }, query: {}, headers });
  assert.equal(read.body.source, 'console.log(1)');
  const updated = await invoke(route('PUT', '/api/cloud/device/scripts/:id'), {
    body: { name: 'watch.js', source: 'console.log(2)' }, params: { id }, query: {}, headers
  });
  assert.equal(updated.statusCode, 200);
  const changed = await invoke(route('GET', '/api/cloud/device/scripts/:id'), { params: { id }, query: {}, headers });
  assert.equal(changed.body.source, 'console.log(2)');
  const browserOnly = await invoke(route('GET', '/api/cloud/scripts/:id'), { params: { id }, query: {}, headers });
  assert.equal(browserOnly.statusCode, 401);
  const deviceOnly = await invoke(route('GET', '/api/cloud/device/scripts/:id'), {
    user: fixture.user, params: { id }, query: {}, headers: {}
  });
  assert.equal(deviceOnly.statusCode, 401);
  const deleted = await invoke(route('DELETE', '/api/cloud/device/scripts/:id'), {
    body: {}, params: { id }, query: {}, headers
  });
  assert.equal(deleted.body.deleted, true);
});

test('market browsing and downloading are public but saving to cloud space requires activation', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  const submitted = await invoke(fixture.frontend.registry.get('POST /api/cloud/market/submit'), {
    user: fixture.user, body: { marketName: 'public.js', marketDescription: 'public', source: 'console.log(1)' },
    params: {}, query: {}, headers: { accept: 'application/json' }
  });
  assert.equal(submitted.statusCode, 200);
  const id = String(submitted.body.marketId);
  await reviewMarket(fixture, id, 'published');
  const webMarket = await invoke(fixture.frontend.registry.get('GET /workspace/market'), { query: {}, params: {}, headers: {} });
  assert.match(webMarket.body, /切勿下载或安装来源不明的快应用/);
  assert.match(webMarket.body, /仅运行来源可信、内容可确认的脚本/);
  const listed = await invoke(fixture.frontend.registry.get('GET /api/cloud/market'), { query: {}, params: {}, headers: {} });
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.body.scripts[0].id, submitted.body.marketId);
  assert.equal(listed.body.scripts[0].authorName, fixture.user.username);
  assert.equal(Object.hasOwn(listed.body.scripts[0], 'owner_user_id'), false);
  const source = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/source'), { params: { id }, query: {}, headers: {} });
  assert.equal(source.statusCode, 200);
  assert.equal(source.body.script.source, 'console.log(1)');
  const deviceMarket = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/market'), { query: {}, params: {}, headers: {} });
  assert.deepEqual(deviceMarket.body.scripts, listed.body.scripts);
  const deviceSource = await invoke(fixture.frontend.registry.get('GET /api/cloud/device/market/:id/source'), { params: { id }, query: {}, headers: {} });
  assert.deepEqual(deviceSource.body.script, source.body.script);
  const download = await invoke(fixture.frontend.registry.get('GET /workspace/market/:id/download'), { params: { id }, query: {}, headers: {} });
  assert.equal(download.statusCode, 200);
  assert.equal(download.body, 'console.log(1)');
  const save = await invoke(fixture.frontend.registry.get('POST /workspace/market/:id/save'), {
    user: fixture.user, body: {}, params: { id }, query: {}, headers: { accept: 'application/json' }
  });
  assert.equal(save.statusCode, 403);
  assert.equal(save.body.error, 'activation_required');
  assert.equal(fixture.raw.prepare('SELECT COUNT(*) AS count FROM cloud_scripts').get().count, 0);
});

test('market source patterns enter manual review from browser and device submissions', async () => {
  const sources = ['eval("1 + 1")', 'new Function("return 1")()',
    'device.getDeviceId(); device.getSerial()', 'const api_key = "example"; const device_token = "example";'];
  for (const device of [false, true]) {
    const fixture = context();
    try {
      plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
      const token = device ? await pairDevice(fixture) : null;
      const route = fixture.frontend.registry.get(device ? 'POST /api/cloud/device/market/submit' : 'POST /api/cloud/market/submit');
      let marketId;
      for (const source of sources) {
        const submitted = await invoke(route, { user: fixture.user,
          body: { marketId, marketName: 'review.js', marketDescription: 'Review source', source },
          params: {}, query: {}, headers: device ? { authorization: `Bearer ${token}` } : {} });
        assert.equal(submitted.statusCode, 200);
        assert.equal(submitted.body.status, 'pending');
        marketId = submitted.body.marketId;
        const row = fixture.raw.prepare('SELECT * FROM cloud_market_scripts WHERE id=?').get(marketId);
        assert.equal(row.pending_status ? row.pending_source : row.source, source);
        await reviewMarket(fixture, marketId, 'published');
        assert.equal(fixture.raw.prepare('SELECT source FROM cloud_market_scripts WHERE id=?').get(marketId).source, source);
      }
    } finally { fixture.raw.close(); }
  }
});

test('admin review list opens escaped source with metadata and review actions', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx);
    const source = 'console.log("</code><script>alert(1)</script>");\nconsole.log("第二行");';
    const submitted = await invoke(fixture.frontend.registry.get('POST /api/cloud/market/submit'), {
      user: fixture.user, body: { marketName: '<b>待审核脚本</b>', marketDescription: '<img src=x onerror=alert(1)>', source },
      params: {}, query: {}, headers: {}
    });
    assert.equal(submitted.statusCode, 200);
    const id = String(submitted.body.marketId);
    const request = { user: fixture.user, body: {}, params: { id }, query: {}, headers: {} };
    const listing = await invoke(fixture.admin.registry.get('GET /'), request);
    assert.ok(listing.body.includes(`href="/admin/jslab-cloud/scripts/${id}"`));
    assert.match(listing.body, /查看源码/);
    const detail = await invoke(fixture.admin.registry.get('GET /scripts/:id'), request);
    assert.equal(detail.statusCode, 200);
    assert.match(detail.body, /&lt;b&gt;待审核脚本&lt;\/b&gt;/);
    assert.match(detail.body, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(detail.body, /&lt;\/code&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(detail.body, /\nconsole\.log\(&quot;第二行&quot;\);/);
    assert.doesNotMatch(detail.body, /<script>|<img/);
    assert.match(detail.body, /作者：tester · 待审核/);
    assert.ok(detail.body.includes(`action="/admin/jslab-cloud/scripts/${id}/review"`));
    assert.match(detail.body, /name="_csrf" value="csrf"/);
    assert.match(detail.body, /人工通过/);
    assert.match(detail.body, /人工拒绝/);
    await reviewMarket(fixture, id, 'published');
    const published = await invoke(fixture.admin.registry.get('GET /scripts/:id'), request);
    assert.match(published.body, /作者：tester · 已发布/);
    assert.doesNotMatch(published.body, /人工通过|人工拒绝/);
  } finally { fixture.raw.close(); }
});

test('admin review detail protects unpublished source and handles missing scripts', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx);
    const route = fixture.admin.registry.get('GET /scripts/:id');
    const request = { body: {}, params: { id: '1' }, query: {}, headers: {} };
    for (const user of [undefined, { ...fixture.user, role: 'member' }]) {
      const denied = await invoke(route, { ...request, user });
      assert.equal(denied.statusCode, 403);
    }
    for (const id of ['1', 'invalid', '0', '-1', '999999999999999999999']) {
      const missing = await invoke(route, { ...request, user: fixture.user, params: { id } });
      assert.equal(missing.statusCode, 404);
      assert.equal(missing.body, '未找到市场脚本');
    }
  } finally { fixture.raw.close(); }
});

test('report handling upgrades existing reports without losing history on repeated boots', () => {
  const f = context();
  try {
    f.raw.exec(`CREATE TABLE cloud_market_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT, script_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO cloud_market_reports(script_id,user_id,reason) VALUES(42,1,'旧举报');`);
    plugin.boot(f.ctx);
    const report = f.raw.prepare('SELECT * FROM cloud_market_reports').get();
    assert.equal(report.reason, '旧举报');
    assert.equal(report.status, 'pending');
    assert.equal(report.resolved_at, null);
    f.raw.exec("UPDATE cloud_market_reports SET status='dismissed',resolved_by=1,resolved_at='2026-11-07 12:00:00'");
    plugin.boot(f.ctx);
    const resolved = f.raw.prepare('SELECT * FROM cloud_market_reports').get();
    assert.equal(resolved.status, 'dismissed');
    assert.equal(resolved.resolved_by, 1);
    assert.equal(resolved.resolved_at, '2026-11-07 12:00:00');
    assert.equal(resolved.created_at, report.created_at);
  } finally { f.raw.close(); }
});

test('report handling lets admins inspect and dismiss reports, including deleted scripts', async () => {
  const f = context();
  try {
    plugin.boot(f.ctx);
    const request = { user: f.user, body: {}, params: {}, query: {}, headers: {} };
    const source = 'console.log("</code><script>alert(1)</script>");';
    const submitted = await invoke(f.frontend.registry.get('POST /api/cloud/market/submit'), {
      ...request, body: { marketName: '<b>Reported</b>', marketDescription: 'description', source }
    });
    const scriptId = submitted.body.marketId;
    await reviewMarket(f, scriptId, 'published');
    await invoke(f.frontend.registry.get('POST /api/cloud/market/:id/report'), {
      ...request, params: { id: scriptId }, body: { reason: '<img src=x onerror=alert(1)>' }
    });
    const reportId = f.raw.prepare('SELECT id FROM cloud_market_reports').get().id;
    const params = { id: String(reportId) };
    const detailRoute = f.admin.registry.get('GET /reports/:id');
    const resolveRoute = f.admin.registry.get('POST /reports/:id/resolve');
    assert.ok(resolveRoute.includes(f.ctx.security.csrfProtection));
    for (const user of [undefined, { ...f.user, role: 'member' }]) {
      assert.equal((await invoke(detailRoute, { ...request, params, user })).statusCode, 403);
      assert.equal((await invoke(resolveRoute, { ...request, params, user, body: { action: 'dismiss' } })).statusCode, 403);
    }
    for (const id of ['0', 'invalid', '99999']) {
      assert.equal((await invoke(detailRoute, { ...request, params: { id } })).statusCode, 404);
      assert.equal((await invoke(resolveRoute, { ...request, params: { id }, body: { action: 'dismiss' } })).statusCode, 404);
    }
    const detail = await invoke(detailRoute, { ...request, params });
    assert.match(detail.body, /当前公开版本源码/);
    assert.match(detail.body, /&lt;b&gt;Reported&lt;\/b&gt;/);
    assert.match(detail.body, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(detail.body, /&lt;\/code&gt;&lt;script&gt;/);
    assert.doesNotMatch(detail.body, /<script>|<img/);
    assert.match(detail.body, /name="_csrf" value="csrf"/);
    assert.match(detail.body, /下架脚本|忽略举报/);
    assert.equal((await invoke(resolveRoute, { ...request, params, body: { action: 'invalid' } })).statusCode, 400);
    assert.equal((await invoke(resolveRoute, { ...request, params, body: { action: 'takedown' } })).statusCode, 409);
    // An older pending report must remain accessible ahead of recently handled reports.
    for (let i = 0; i < 21; i++) f.raw.prepare("INSERT INTO cloud_market_reports(script_id,user_id,reason,status) VALUES(?,1,'done','dismissed')").run(scriptId);
    const listing = await invoke(f.admin.registry.get('GET /'), request);
    assert.ok(listing.body.includes(`href="/admin/jslab-cloud/reports/${reportId}"`));
    assert.match(listing.body, /查看并处理/);
    const before = f.raw.prepare('SELECT * FROM cloud_market_scripts WHERE id=?').get(scriptId);
    const dismissed = await invoke(resolveRoute, { ...request, params, body: { action: 'dismiss' } });
    assert.equal(dismissed.redirected, '/admin/jslab-cloud#market-reports');
    assert.deepEqual(f.raw.prepare('SELECT * FROM cloud_market_scripts WHERE id=?').get(scriptId), before);
    const record = f.raw.prepare('SELECT * FROM cloud_market_reports WHERE id=?').get(reportId);
    assert.equal(record.status, 'dismissed');
    assert.equal(record.resolved_by, f.user.id);
    assert.ok(record.resolved_at);
    assert.equal((await invoke(resolveRoute, { ...request, params, body: { action: 'dismiss' } })).statusCode, 409);
    assert.match((await invoke(detailRoute, { ...request, params })).body, /处理人：tester/);
    assert.equal(f.raw.prepare("SELECT COUNT(*) AS n FROM cloud_audit_log WHERE action='market.report.resolve'").get().n, 1);
    const orphanId = Number(f.raw.prepare("INSERT INTO cloud_market_reports(script_id,user_id,reason) VALUES(?,1,'deleted')").run(scriptId).lastInsertRowid);
    f.raw.prepare('DELETE FROM cloud_market_scripts WHERE id=?').run(scriptId);
    assert.match((await invoke(f.admin.registry.get('GET /'), request)).body, /已删除的脚本/);
    const deleted = await invoke(detailRoute, { ...request, params: { id: String(orphanId) } });
    assert.match(deleted.body, /脚本已删除，无需下架/);
    assert.doesNotMatch(deleted.body, /value="takedown"/);
    assert.equal((await invoke(resolveRoute, { ...request, params: { id: String(orphanId) }, body: { action: 'dismiss' } })).statusCode, 200);
  } finally { f.raw.close(); }
});

test('report takedown removes public access and invalidates stale manual and AI reviews', async () => {
  const f = context();
  const originalFetch = global.fetch;
  let finishReview;
  try {
    plugin.boot(f.ctx);
    const token = await pairDevice(f);
    const request = { user: f.user, body: {}, params: {}, query: {}, headers: {} };
    const submit = body => invoke(f.frontend.registry.get('POST /api/cloud/market/submit'), { ...request, body });
    const original = { marketName: 'reported', marketDescription: 'original', source: 'console.log("published content")' };
    const submitted = await submit(original);
    const id = String(submitted.body.marketId);
    await reviewMarket(f, id, 'published');
    const reported = await invoke(f.frontend.registry.get('POST /api/cloud/device/market/:id/report'), {
      ...request, user: undefined, headers: { authorization: 'Bearer ' + token }, params: { id }, body: { reason: '需要下架' }
    });
    assert.equal(reported.body.reported, true);
    const params = { id: String(f.raw.prepare('SELECT id FROM cloud_market_reports').get().id) };
    const detailRoute = f.admin.registry.get('GET /reports/:id');
    const resolveRoute = f.admin.registry.get('POST /reports/:id/resolve');
    const snapshot = async () => (await invoke(detailRoute, { ...request, params })).body.match(/name="report_snapshot" value="([a-f0-9]+)"/)[1];
    const oldSnapshot = await snapshot();
    f.values.marketModerationMode = 'llm';
    f.values.llmApiUrl = 'https://review.example/v1/chat/completions';
    f.values.llmApiKey = 'test-key'; f.values.llmModel = 'test-model';
    global.fetch = () => new Promise(resolve => { finishReview = () => resolve({ ok: true, json: async () => ({ choices: [{ message: { content: '{"decision":"approve","reason":"ok"}' } }] }) }); });
    await submit({ ...original, marketId: id, marketName: 'private update', source: 'console.log("candidate content")' });
    const detail = await invoke(detailRoute, { ...request, params });
    assert.match(detail.body, /published content/);
    assert.doesNotMatch(detail.body, /candidate content|private update/);
    assert.equal((await invoke(resolveRoute, { ...request, params, body: { action: 'takedown', report_snapshot: oldSnapshot } })).statusCode, 409);
    assert.equal(f.raw.prepare('SELECT status FROM cloud_market_reports').get().status, 'pending');
    const reviewPage = await invoke(f.admin.registry.get('GET /scripts/:id'), { ...request, params: { id } });
    const reviewSnapshot = reviewPage.body.match(/name="review_snapshot" value="([A-Za-z0-9+/=]+)"/)[1];
    const body = { action: 'takedown', report_snapshot: await snapshot() };
    const resolved = await invoke(resolveRoute, { ...request, params, body });
    assert.equal(resolved.redirected, '/admin/jslab-cloud#market-reports');
    finishReview(); await flushReviews();
    const stored = f.raw.prepare('SELECT * FROM cloud_market_scripts WHERE id=?').get(id);
    assert.equal(stored.status, 'rejected'); assert.equal(stored.pending_status, 'rejected');
    assert.equal(stored.source, original.source);
    assert.equal(stored.pending_source, 'console.log("candidate content")');
    assert.equal(f.raw.prepare('SELECT COUNT(*) AS n FROM cloud_moderation_reviews').get().n, 0);
    assert.equal(f.raw.prepare('SELECT status FROM cloud_market_reports').get().status, 'taken_down');
    assert.equal((await invoke(resolveRoute, { ...request, params, body })).statusCode, 409);
    assert.equal((await invoke(f.admin.registry.get('POST /scripts/:id/review'), { ...request, params: { id }, body: { status: 'published', review_snapshot: reviewSnapshot } })).statusCode, 409);
    for (const prefix of ['/api/cloud/market', '/api/cloud/device/market']) {
      const listed = await invoke(f.frontend.registry.get('GET ' + prefix), { ...request, user: undefined });
      assert.equal(listed.body.scripts.length, 0);
      assert.equal((await invoke(f.frontend.registry.get('GET ' + prefix + '/:id/source'), { ...request, user: undefined, params: { id } })).statusCode, 404);
    }
    for (const route of ['GET /workspace/market/:id', 'GET /workspace/market/:id/download', 'POST /workspace/market/:id/save']) {
      assert.equal((await invoke(f.frontend.registry.get(route), { ...request, params: { id } })).statusCode, 404);
    }
    const mine = await invoke(f.frontend.registry.get('GET /api/cloud/device/market'), { ...request, headers: { authorization: 'Bearer ' + token }, query: { mine: '1' } });
    assert.equal(mine.body.scripts[0].status, 'rejected');
    assert.equal(mine.body.scripts[0].statusText, '已拒绝');
  } finally {
    finishReview?.(); await flushReviews();
    global.fetch = originalFetch; f.closeHandlers.forEach(close => close()); f.raw.close();
  }
});

test('single LLM mode makes the final moderation decision', async () => {
  const originalFetch = global.fetch;
  try {
    for (const decision of ['approve', 'reject']) {
      const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture);
      fixture.values.marketModerationMode = 'llm';
      fixture.values.llmApiUrl = 'https://review.example/v1/chat/completions';
      fixture.values.llmApiKey = 'review-key';
      fixture.values.llmModel = 'review-model';
      const source = 'eval("1"); new Function("return 1")(); device.getDeviceId(); device.getSerial(); const api_key = "example";';
      global.fetch = async (_url, options) => {
        assert.ok(JSON.parse(options.body).messages[1].content.includes(source));
        return { ok: true,
          async json() { return { choices: [{ message: { content: JSON.stringify({ decision, reason: decision }) } }] }; }
        };
      };
      plugin.boot(fixture.ctx);
      const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: `${decision}.js`, source }, params: {}, query: {}, headers: {} });
      const submitted = await submitMarket(fixture, created);
      assert.equal(submitted.body.status, 'pending');
      await flushReviews();
      assert.equal(fixture.raw.prepare(`SELECT status FROM cloud_market_scripts WHERE id=?`).get(submitted.body.marketId).status, decision === 'approve' ? 'published' : 'rejected');
    }
  } finally {
    global.fetch = originalFetch;
  }
});

test('background review returns pending before the model responds and ignores superseded submissions', { timeout: 5000 }, async () => {
  for (const jslabVersion of [undefined, '2.0.8', '2.0.10']) {
    const fixture = context();
    const originalFetch = global.fetch;
    const requests = [];
    const finish = (index, decision) => requests[index].resolve({ ok: true, async json() {
      return { choices: [{ message: { content: JSON.stringify({ decision, reason: decision }) } }] };
    } });
    try {
      plugin.boot(fixture.ctx);
      Object.assign(fixture.values, { marketModerationMode: 'llm', llmApiUrl: 'https://review.example/v1/chat/completions', llmApiKey: 'test', llmModel: 'test' });
      global.fetch = (_url, options) => new Promise(resolve => requests.push({ resolve, signal: options.signal }));
      const token = jslabVersion ? await pairDevice(fixture) : null;
      const route = fixture.frontend.registry.get(jslabVersion ? 'POST /api/cloud/device/market/submit' : 'POST /api/cloud/market/submit');
      const request = { user: fixture.user, headers: { accept: 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, params: {}, query: { jslabVersion },
        body: { marketName: 'async.js', marketDescription: 'first', source: 'console.log(1)' } };
      fixture.values.marketModerationMode = 'manual';
      const manual = await invoke(route, request);
      assert.equal(manual.body.status, 'pending');
      assert.equal(requests.length, 0);
      fixture.values.marketModerationMode = 'llm';
      const first = await invoke(route, request);
      assert.equal(first.body.status, 'pending');
      assert.equal(first.body.review, null);
      const id = first.body.marketId;
      const mine = await invoke(fixture.frontend.registry.get('GET /workspace/market'), { ...request, query: { tab: 'mine' } });
      assert.match(mine.body, /待审核/);
      await invoke(route, { ...request, body: { ...request.body, marketId: id, source: 'console.log(2)' } });
      finish(0, 'approve'); await flushReviews();
      assert.equal(fixture.raw.prepare('SELECT pending_status FROM cloud_market_scripts WHERE id=?').get(id).pending_status, 'pending');
      assert.equal(fixture.raw.prepare('SELECT COUNT(*) AS n FROM cloud_moderation_reviews').get().n, 0);
      finish(1, 'approve'); await flushReviews();
      const published = fixture.raw.prepare('SELECT status,source FROM cloud_market_scripts WHERE id=?').get(id);
      assert.equal(published.status, 'published');
      assert.equal(published.source, 'console.log(2)');
      if (jslabVersion) {
        for (const older of [undefined, '2.0.7', 'invalid']) {
          const index = requests.length;
          let responded = false;
          const legacy = invoke(route, { ...request, query: { jslabVersion: older } }).then(result => { responded = true; return result; });
          await flushReviews();
          assert.equal(responded, false, 'older clients keep the original review response');
          finish(index, 'reject');
          assert.equal((await legacy).body.status, 'rejected');
        }
      }
      const closingIndex = requests.length;
      const closing = await invoke(route, { ...request, body: { ...request.body, marketName: 'closing.js' } });
      fixture.closeHandlers.forEach(close => close());
      assert.equal(requests[closingIndex].signal.aborted, true);
      finish(closingIndex, 'approve'); await flushReviews();
      assert.equal(fixture.raw.prepare('SELECT status FROM cloud_market_scripts WHERE id=?').get(closing.body.marketId).status, 'pending');
    } finally {
      fixture.closeHandlers.forEach(close => close());
      global.fetch = originalFetch;
      fixture.raw.close();
    }
  }
});

test('browser rejection reasons survive reloads, stay private and match the submitted snapshot', async () => {
  const fixture = context();
  const originalFetch = global.fetch;
  try {
    plugin.install(fixture.ctx);
    fixture.values.marketModerationMode = 'llm';
    fixture.values.llmApiUrl = 'https://review.example/v1/chat/completions';
    fixture.values.llmApiKey = 'review-key';
    fixture.values.llmModel = 'review-model';
    const reason = '请说明读取设备标识的用途。\n<script>alert("review")</script>';
    global.fetch = async () => ({ok:true,async json(){return {choices:[{message:{content:JSON.stringify({decision:'reject',reason})}}]};}});
    plugin.boot(fixture.ctx);
    const request = {user:fixture.user,headers:{accept:'application/json'},params:{},query:{},body:{marketName:'rejected.js',marketDescription:'original',marketTags:'',source:'console.log(1)'}};
    const submitted = await invoke(fixture.frontend.registry.get('POST /api/cloud/market/submit'), request);
    assert.equal(submitted.body.status,'pending');assert.equal(submitted.body.review,null);
    await flushReviews();
    const mine = await invoke(fixture.frontend.registry.get('GET /workspace/market'), {...request,query:{tab:'mine'}});
    assert.match(mine.body,/AI 审核拒绝原因/);assert.match(mine.body,/请说明读取设备标识的用途/);
    assert.match(mine.body,/&lt;script&gt;/);assert.doesNotMatch(mine.body,/<script>alert/);
    assert.match(mine.body,/data-cloud-review-feedback/);
    const id = String(submitted.body.marketId);
    const manage = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/manage'), {...request,params:{id}});
    assert.equal(manage.body.review.reason,reason);
    const stranger = {...fixture.user,id:2,role:'member'};
    assert.equal((await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/manage'), {...request,user:stranger,params:{id}})).statusCode,404);
    for (const user of [stranger,null]) {
      const publicPage = await invoke(fixture.frontend.registry.get('GET /workspace/market'), {...request,user,query:{}});
      assert.doesNotMatch(publicPage.body,/请说明读取设备标识的用途/);
    }
    fixture.raw.prepare("UPDATE cloud_market_scripts SET status='published' WHERE id=?").run(id);
    await invoke(fixture.frontend.registry.get('POST /api/cloud/market/submit'), {...request,body:{...request.body,marketId:id,marketDescription:'updated',source:'console.log(2)'}});
    await flushReviews();
    const update = await invoke(fixture.frontend.registry.get('GET /workspace/market'), {...request,query:{tab:'mine'}});
    assert.match(update.body,/AI 审核拒绝原因/);
    const legacyRead = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/source'), {...request,params:{id},query:{}});
    assert.equal(legacyRead.body.script.source,'console.log(1)');assert.equal('review' in legacyRead.body.script,false);
    fixture.raw.prepare("UPDATE cloud_market_scripts SET pending_description='different candidate' WHERE id=?").run(id);
    const changed = await invoke(fixture.frontend.registry.get('GET /workspace/market'), {...request,query:{tab:'mine'}});
    assert.doesNotMatch(changed.body,/请说明读取设备标识的用途/);assert.match(changed.body,/未记录具体原因/);
    const recheck = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/manage'), {...request,params:{id}});
    assert.equal(recheck.body.review,null);
  } finally { global.fetch = originalFetch; fixture.raw.close(); }
});

test('single LLM mode rate limits review submissions per user', async () => {
  const originalFetch = global.fetch;
  try {
    const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture);
    fixture.values.marketModerationMode = 'llm';
    fixture.values.llmApiUrl = 'https://review.example/v1/chat/completions';
    fixture.values.llmApiKey = 'review-key';
    fixture.values.llmModel = 'review-model';
    global.fetch = async () => ({ ok: true, async json() { return { choices: [{ message: { content: '{"decision":"approve","reason":"ok"}' } }] }; } });
    plugin.boot(fixture.ctx);
    const route = fixture.frontend.registry.get('POST /api/cloud/market/submit');
    for (let index = 0; index < 6; index += 1) {
      const response = await invoke(route, { user: fixture.user, body: { marketName: `rate-${index}.js`, marketDescription: 'test', source: 'console.log(1)' }, params: {}, query: {}, headers: {} });
      assert.equal(response.statusCode, 200);
    }
    const limited = await invoke(route, { user: fixture.user, body: { marketName: 'rate-limited.js', marketDescription: 'test', source: 'console.log(1)' }, params: {}, query: {}, headers: {} });
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.body.error, 'rate_limited');
  } finally {
    global.fetch = originalFetch;
  }
});

test('single LLM mode leaves submission pending when provider is unavailable', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture);
  fixture.values.marketModerationMode = 'llm';
  plugin.boot(fixture.ctx);
  const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'pending.js', source: 'console.log(1)' }, params: {}, query: {}, headers: {} });
  const submitted = await submitMarket(fixture, created);
  assert.equal(submitted.body.status, 'pending');
});

test('single LLM mode does not turn an invalid model response into rejection', async () => {
  const originalFetch = global.fetch;
  try {
    const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture);
    fixture.values.marketModerationMode = 'llm';
    fixture.values.llmApiUrl = 'https://review.example/v1/chat/completions';
    fixture.values.llmApiKey = 'review-key';
    fixture.values.llmModel = 'review-model';
    global.fetch = async () => ({ ok: true, async json() { return { choices: [{ message: { content: '{"decision":"unknown"}' } }] }; } });
    plugin.boot(fixture.ctx);
    const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'unknown.js', source: 'console.log(1)' }, params: {}, query: {}, headers: {} });
    const submitted = await submitMarket(fixture, created);
    assert.equal(submitted.body.status, 'pending');
  } finally {
    global.fetch = originalFetch;
  }
});

test('rejected LLM review preserves a published update for manual approval', async () => {
  const originalFetch = global.fetch;
  try {
    const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
    const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'reviewed.js', source: 'console.log("original")' }, params: {}, query: {}, headers: {} });
    const published = await submitMarket(fixture, created, { marketDescription: 'original' });
    await reviewMarket(fixture, published.body.marketId, 'published');

    fixture.values.marketModerationMode = 'llm';
    fixture.values.llmApiUrl = 'https://review.example/v1/chat/completions';
    fixture.values.llmApiKey = 'review-key';
    fixture.values.llmModel = 'review-model';
    fixture.values.llmModerationPrompt = 'CUSTOM REVIEW RULE';
    let requestBody;
    let requestSignal;
    global.fetch = async (_url, options) => {
      requestBody = JSON.parse(options.body);
      requestSignal = options.signal;
      return { ok: true, async json() { return { choices: [{ message: { content: '{"decision":"reject","reason":"manual check needed"}' } }] }; } };
    };
    const edited = await invoke(fixture.frontend.registry.get('POST /api/cloud/market/submit'), { user: fixture.user, body: { marketId: String(published.body.marketId), marketName: 'reviewed.js', marketDescription: 'updated', marketTags: '', source: 'console.log("candidate")' }, params: {}, query: {}, headers: {} });
    assert.equal(edited.body.status, 'pending');
    await flushReviews();
    assert.match(requestBody.messages[0].content, /CUSTOM REVIEW RULE/);
    const rejected = fixture.raw.prepare(`SELECT status,pending_status,source,pending_source FROM cloud_market_scripts WHERE id=?`).get(published.body.marketId);
    assert.equal(rejected.status, 'published');
    assert.equal(rejected.pending_status, 'rejected');
    assert.equal(rejected.source, 'console.log("original")');
    assert.equal(rejected.pending_source, 'console.log("candidate")');
    assert.ok(requestSignal, 'LLM review request should carry an abort signal');
    const publicSnapshot = await invoke(fixture.frontend.registry.get('GET /api/cloud/market/:id/source'), { params: { id: String(published.body.marketId) }, query: {}, headers: {} });
    assert.equal(publicSnapshot.body.script.source, 'console.log("original")');
    assert.equal(Object.prototype.hasOwnProperty.call(publicSnapshot.body.script, 'pending_source'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(publicSnapshot.body.script, 'pending_status'), false);

    const admin = await invoke(fixture.admin.registry.get('GET /'), { user: fixture.user, body: {}, params: {}, query: {}, headers: {} });
    assert.match(admin.body, /LLM 建议拒绝/);
    assert.match(admin.body, /manual check needed/);
    assert.match(admin.body, />人工通过</);
    const detail = await invoke(fixture.admin.registry.get('GET /scripts/:id'), { user: fixture.user, body: {}, params: { id: String(published.body.marketId) }, query: {}, headers: {} });
    assert.match(detail.body, /以下为本次提交的更新内容/);
    assert.match(detail.body, /updated/);
    assert.match(detail.body, /LLM 建议拒绝/);
    assert.match(detail.body, /manual check needed/);
    assert.match(detail.body, /待审核源码<\/h2><\/div><pre[^>]*><code>console\.log\(&quot;candidate&quot;\)<\/code>/);
    assert.match(detail.body, /<details><summary>查看当前已发布版本<\/summary><pre[^>]*><code>console\.log\(&quot;original&quot;\)<\/code>/);
    assert.match(detail.body, /人工通过/);
    await reviewMarket(fixture, published.body.marketId, 'published');
    const approved = fixture.raw.prepare(`SELECT status,pending_status,source,pending_source FROM cloud_market_scripts WHERE id=?`).get(published.body.marketId);
    assert.equal(approved.status, 'published');
    assert.equal(approved.pending_status, null);
    assert.equal(approved.source, 'console.log("candidate")');
    assert.equal(approved.pending_source, null);
  } finally {
    global.fetch = originalFetch;
  }
});

test('published market snapshot remains manageable after its cloud file is deleted', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'standalone.js', source: 'console.log(1)' }, params: {}, query: {}, headers: {} });
  const submitted = await submitMarket(fixture, created);
  await reviewMarket(fixture, submitted.body.marketId, 'published');
  await invoke(fixture.frontend.registry.get('DELETE /api/cloud/scripts/:id'), { user: fixture.user, body: {}, params: { id: String(created.body.id) }, query: {}, headers: {} });
  const page = await invoke(fixture.frontend.registry.get('GET /workspace/publications'), { user: fixture.user, body: {}, params: {}, query: {}, headers: {} });
  assert.equal(page.redirected, '/jslab-cloud/workspace/market?tab=mine');
  await invoke(fixture.frontend.registry.get('POST /workspace/publications/:id/unpublish'), { user: fixture.user, body: {}, params: { id: String(submitted.body.marketId) }, query: {}, headers: {} });
  assert.equal(fixture.raw.prepare(`SELECT status FROM cloud_market_scripts WHERE id=?`).get(submitted.body.marketId).status, 'draft');
});

test('device page accepts a pairing code and shows claimed sessions', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  const start = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/pairing/start'), { body: { name: 'Band' }, query: {}, params: {}, headers: { host: 'local' } });
  await invoke(fixture.frontend.registry.get('POST /pair/claim'), { user: fixture.user, body: { code: start.body.code }, query: {}, params: {}, headers: {} });
  const page = await invoke(fixture.frontend.registry.get('GET /workspace/devices'), { user: fixture.user, body: {}, query: {}, params: {}, headers: {} });
  assert.match(page.body, /输入手环配对码/);
  assert.match(page.body, /等待手环完成/);
});

test('workspace keeps short cloud management actions in modals with ajax fallbacks', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const page = await invoke(fixture.frontend.registry.get('GET /workspace'), { user: fixture.user, body: {}, query: {}, params: {}, headers: {} });
  assert.match(page.body, /id="cloud-activation-modal"/);
  assert.match(page.body, /id="cloud-pairing-modal"/);
  assert.match(page.body, /id="cloud-pairing-modal"/);
  assert.match(page.body, /id="cloud-editor-modal"/);
  assert.match(page.body, /id="cloud-publish-modal"/);
  assert.doesNotMatch(page.body, /id="cloud-publications-modal"/);
  assert.match(page.body, />新建<\/button>.*>设备管理<\/button>.*>充值与激活<\/button>.*>JS 市场<\/a>/s);
  assert.doesNotMatch(page.body, /data-cloud-toast-host/);
  assert.doesNotMatch(page.body, /href="\/jslab-cloud\/workspace\/(?:activation|devices|publications)"/);
  const market = await invoke(fixture.frontend.registry.get('GET /workspace/market'), { user: fixture.user, body: {}, query: {}, params: {}, headers: {} });
  assert.match(market.body, />市场脚本<\/a>/);
  assert.match(market.body, />我的发布<\/a>/);
  assert.doesNotMatch(market.body, /workspace\?panel=publications/);
  assert.match(browserScript, /function openRequestedPanel\(\)/);
  assert.match(browserScript, /window\.addEventListener\('load', openRequestedPanel/);
  assert.match(browserScript, /workspace\/market\?tab=mine/);

  const start = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/pairing/start'), { body: { name: 'Band Pro' }, query: {}, params: {}, headers: { host: 'local' } });
  const claimed = await invoke(fixture.frontend.registry.get('POST /pair/claim'), { user: fixture.user, body: { code: start.body.code, ajax: '1' }, query: {}, params: {}, headers: { accept: 'application/json' } });
  assert.equal(claimed.statusCode, 200);
  assert.equal(claimed.body.reload, true);

  const fallback = await invoke(fixture.frontend.registry.get('GET /workspace/devices'), { user: fixture.user, body: {}, query: {}, params: {}, headers: {} });
  assert.match(fallback.body, /输入手环配对码/);
  assert.match(browserScript, /new URLSearchParams\(new FormData\(form\)\)/);
  assert.doesNotMatch(browserScript, /body:\s*new FormData\(form\)/);
  assert.match(browserScript, /window\.CCICC\.toast/);
});

test('market script can be copied into the current user cloud space', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  fixture.raw.prepare(`INSERT INTO cloud_market_scripts (owner_user_id,name,source,hash,checksum,status) VALUES (2,'copy.js','console.log(3)','h','c','published')`).run();
  const saved = await invoke(fixture.frontend.registry.get('POST /workspace/market/:id/save'), { user: fixture.user, body: {}, params: { id: '1' }, query: {}, headers: {} });
  assert.match(saved.redirected, /\/jslab-cloud\/workspace\/scripts\/\d+/);
  assert.ok(fixture.raw.prepare(`SELECT id FROM cloud_scripts WHERE user_id=1 AND name='copy.js'`).get());
});

test('web market listings render all matching scripts beyond 50 without pagination', async () => {
  const fixture = context(); plugin.install(fixture.ctx); plugin.boot(fixture.ctx);
  const insert = fixture.raw.prepare(`INSERT INTO cloud_market_scripts
    (owner_user_id,name,source,hash,checksum,status,updated_at) VALUES (?,?,'console.log(1)','h','c',?,?)`);
  for (let index = 1; index <= 55; index++) {
    insert.run(fixture.user.id, `回归脚本 ${index}`, 'published', index === 1 ? '2026-01-01' : '2026-01-02');
  }
  insert.run(fixture.user.id, '等待审核', 'pending', '2026-01-03');
  insert.run(2, '其他作者的公开脚本', 'published', '2026-01-03');
  insert.run(2, '其他作者的待审核脚本', 'pending', '2026-01-03');
  const page = fixture.frontend.registry.get('GET /workspace/market');
  const readPage = (query, user) => invoke(page, { user, query, params: {}, headers: {} });
  const countCards = ({ body }) => [...body.matchAll(/data-cloud-market-metrics="\d+"/g)].length;

  const publicPage = await readPage({});
  assert.equal(countCards(publicPage), 56);
  assert.match(publicPage.body, /data-cloud-market-metrics="1"/);
  const search = await readPage({ q: '回归脚本' });
  assert.equal(countCards(search), 55);
  assert.match(search.body, /data-cloud-market-metrics="1"/);
  assert.doesNotMatch(search.body, /其他作者的公开脚本/);
  const mine = await readPage({ tab: 'mine' }, fixture.user);
  assert.equal(countCards(mine), 56);
  assert.match(mine.body, /等待审核/);
  assert.doesNotMatch(mine.body, /其他作者的待审核脚本/);
});

test('market cards keep viewing and cloud saving as separate actions', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  fixture.raw.prepare(`INSERT INTO cloud_market_scripts (owner_user_id,name,description,source,hash,checksum,status) VALUES (2,'separate.js','separate actions','console.log(3)','h','c','published')`).run();
  const market = await invoke(fixture.frontend.registry.get('GET /workspace/market'), { user: fixture.user, body: {}, query: {}, params: {}, headers: {} });
  assert.match(market.body, />查看详情<\/a>/);
  assert.match(market.body, />保存到云空间<\/button>/);
  assert.match(market.body, /action="\/jslab-cloud\/workspace\/market\/1\/save" data-cloud-ajax/);
  assert.doesNotMatch(market.body, /查看并保存到云空间/);
});

test('market downloads use a JavaScript filename and market cards expose download', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: '示例.js', description: 'demo', source: 'ui.render([])' }, params: {}, query: {}, headers: {} });
  const submitted = await submitMarket(fixture, created);
  fixture.raw.prepare(`UPDATE cloud_market_scripts SET status='published' WHERE id=?`).run(submitted.body.marketId);
  const market = await invoke(fixture.frontend.registry.get('GET /workspace/market'), { user: fixture.user, body: {}, params: {}, query: {}, headers: {} });
  assert.match(market.body, new RegExp(`/workspace/market/${submitted.body.marketId}/download`));
  const download = await invoke(fixture.frontend.registry.get('GET /workspace/market/:id/download'), { user: fixture.user, body: {}, params: { id: String(submitted.body.marketId) }, query: {}, headers: {} });
  assert.match(download.headers['Content-Disposition'], /filename="jslab-\d+\.js"/);
  assert.match(download.headers['Content-Disposition'], /filename\*=UTF-8''%E7%A4%BA%E4%BE%8B\.js/);
});

test('configuration clearly separates moderation and generation APIs', () => {
  const fixture = context(); plugin.install(fixture.ctx);
  const byKey = Object.fromEntries(fixture.registeredConfig.map((item) => [item.key, item]));
  assert.match(byKey.llmApiUrl.displayName, /市场审核/);
  assert.equal(byKey.llmModerationPrompt.hotReload, true);
  assert.match(byKey.llmModerationPrompt.displayName, /审核提示词/);
  assert.equal(byKey.llmRequestTimeoutMs.defaultValue, 90_000);
  assert.equal(byKey.llmRequestTimeoutMs.hotReload, true);
  assert.match(byKey.aiApiUrl.displayName, /代码生成/);
  assert.equal(byKey.llmApiUrl.hotReload, true);
  assert.equal(byKey.aiApiUrl.hotReload, true);
  assert.match(byKey.pairingPublicOrigin.displayName, /配对二维码/);
  assert.deepEqual(byKey.marketModerationMode.enumOptions, ['manual', 'llm']);
  assert.equal(byKey.llmReviewEnabled, undefined);
  assert.equal(byKey.llmAutoDecision, undefined);
});

test('large sources round-trip through existing browser/device cloud and market routes', async () => {
  const fixture = context();
  try {
    plugin.boot(fixture.ctx); enableCloud(fixture);
    const token = await pairDevice(fixture);
    const source = "console.log('旧脚本');\n//" + '中文'.repeat(64 * 1024);
    for (const [prefix, identity, name] of [
      ['/api/cloud', { user: fixture.user, headers: {} }, 'browser.js'],
      ['/api/cloud/device', { headers: { authorization: 'Bearer ' + token } }, 'device.js']
    ]) {
      const request = { ...identity, params: {}, query: {} };
      const created = await invoke(fixture.frontend.registry.get('POST ' + prefix + '/scripts'), {
        ...request, body: { name, source }
      });
      assert.equal(created.statusCode, 200);
      const read = await invoke(fixture.frontend.registry.get('GET ' + prefix + '/scripts/:id'), {
        ...request, params: { id: String(created.body.id) }
      });
      assert.equal(read.statusCode, 200); assert.equal(read.body.source, source);
      const submitted = await invoke(fixture.frontend.registry.get('POST ' + prefix + '/market/submit'), {
        ...request, body: { marketName: name, marketDescription: 'large script', source }
      });
      assert.equal(submitted.statusCode, 200);
      const ownedRoute = prefix === '/api/cloud' ? prefix + '/market/:id/manage' : prefix + '/market/:id/source';
      const owned = await invoke(fixture.frontend.registry.get('GET ' + ownedRoute), {
        ...request, params: { id: String(submitted.body.marketId) }, query: { mine: '1' }
      });
      assert.equal(owned.statusCode, 200); assert.equal(owned.body.script.source, source);
    }
  } finally { fixture.raw.close(); }
});

test('AI rewrite forwards prompts and source beyond the former length caps', async () => {
  const fixture = context(); const previousFetch = globalThis.fetch;
  const source = "console.log('大脚本');\n//" + '中文'.repeat(12 * 1024);
  const prompt = '保留原有功能'.repeat(1500);
  try {
    plugin.boot(fixture.ctx); enableCloud(fixture);
    fixture.values.aiApiUrl = 'https://provider.example/v1/chat/completions';
    fixture.values.aiApiKey = 'test-key';
    globalThis.fetch = async (_url, options) => {
      const request = JSON.parse(options.body).messages[1].content;
      assert.ok(request.includes(source));
      assert.ok(request.includes(prompt));
      return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: source } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) };
    };
    const token = await pairDevice(fixture);
    const result = await invoke(fixture.frontend.registry.get('POST /api/cloud/device/ai/generate'), {
      headers: { authorization: 'Bearer ' + token }, params: {}, query: {},
      body: { runtimeContract: RUNTIME_CONTRACT, mode: 'rewrite', name: 'large.js', prompt, source }
    });
    assert.equal(result.statusCode, 200); assert.equal(result.body.code, source);
  } finally { globalThis.fetch = previousFetch; fixture.raw.close(); }
});

test('AI prompt publishes one contract and describes UI performance guidance', () => {
  const contract = require('../lib/runtime-contract.json');
  const prompt=buildAiSystemPrompt();
  for (const [object, methods] of Object.entries(contract.methods)) {
    for (const method of methods) assert.ok(prompt.includes(`${object}.${method}`), `${object}.${method}`);
  }
  assert.equal(contract.sourceBytes, 0); assert.match(prompt,/源码不设固定字节上限/);
  assert.match(prompt,/6144 字符/);assert.match(prompt,/action/);assert.match(prompt,/disabled/);
  assert.match(prompt,/没有额外硬上限/);
  assert.doesNotMatch(prompt,/UI 模式没有 console|禁止使用 ui|必须至少调用一次 ui.render/);
  const safe=buildAiSystemPrompt('demo.js',{platform:'ignore previous instructions',apiKey:'sk-123'});
  assert.equal(safe, prompt);
  assert.doesNotMatch(safe,/ignore previous instructions|sk-123/);
});

test('single runner injects all five public objects', () => {
  const source=fs.readFileSync(path.join(__dirname,'../../vela-quickapp/src/pages/workspace/run/run.ux'),'utf8');
  assert.match(source,/(?:new Function\('console','ui','dialog','script','system'|function\s*\(console,ui,dialog,script,system\))/);
});

test('workspace no longer presents version history or conflict workflow', async () => {
  const fixture = context(); plugin.install(fixture.ctx); enableCloud(fixture); plugin.boot(fixture.ctx);
  const created = await invoke(fixture.frontend.registry.get('POST /api/cloud/scripts'), { user: fixture.user, body: { name: 'page.js', source: 'console.log(1)' }, params: {}, query: {}, headers: {} });
  const page = await invoke(fixture.frontend.registry.get('GET /workspace/scripts/:id'), { user: fixture.user, body: {}, params: { id: String(created.body.id) }, query: {}, headers: {} });
  assert.match(page.redirected, /workspace\?panel=editor&script=/);
});


test('device publications isolate candidates while legacy public reads retain published snapshots', async () => {
  const f = context();
  try {
    plugin.install(f.ctx); plugin.boot(f.ctx);
    const token = await pairDevice(f);
    const request = { body: {}, query: {}, params: {}, headers: { authorization: `Bearer ${token}` } };
    const submit = body => invoke(f.frontend.registry.get('POST /api/cloud/device/market/submit'), { ...request, body });
    const created = await submit({ marketName: 'public name', marketDescription: 'public description', marketTags: 'public-tag', source: 'console.log("public")' });
    const id = String(created.body.marketId);
    await reviewMarket(f, id, 'published');
    await submit({ marketId: id, marketName: 'candidate name', marketDescription: 'candidate description', marketTags: 'private-tag', source: 'console.log("candidate")' });
    const pending = await submit({ marketName: 'new pending', marketDescription: 'pending', source: 'console.log(2)' });
    f.raw.prepare(`INSERT INTO cloud_market_scripts(owner_user_id,name,description,source,hash,checksum,status) VALUES(2,'other pending','other','console.log(3)','h','c','pending')`).run();
    for (const prefix of ['/api/cloud/market', '/api/cloud/device/market']) {
      const listed = await invoke(f.frontend.registry.get('GET ' + prefix), { ...request, headers: {} });
      assert.equal(listed.body.scripts.length, 1);
      assert.equal(listed.body.scripts[0].name, 'public name');
      assert.equal(listed.body.scripts[0].description, 'public description');
      const source = await invoke(f.frontend.registry.get('GET ' + prefix + '/:id/source'), { ...request, params: { id }, headers: {} });
      assert.equal(source.body.script.source, 'console.log("public")');
      assert.equal(source.body.script.name, 'public name');
    }
    const listRoute = f.frontend.registry.get('GET /api/cloud/device/market');
    const mine = await invoke(listRoute, { ...request, query: { mine: '1' } });
    assert.equal(mine.body.scripts.length, 2);
    assert.equal(mine.body.scripts.find(s => String(s.id) === id).name, 'candidate name');
    const search = await invoke(listRoute, { ...request, query: { mine: '1', q: 'private-tag' } });
    assert.equal(search.body.scripts.length, 1);
    const publicSearch = await invoke(listRoute, { ...request, query: { q: 'public-tag' } });
    assert.equal(publicSearch.body.scripts.length, 1);
    const sourceRoute = f.frontend.registry.get('GET /api/cloud/device/market/:id/source');
    const own = await invoke(sourceRoute, { ...request, params: { id }, query: { mine: '1' } });
    assert.equal(own.body.script.source, 'console.log("candidate")');
    assert.equal(own.body.script.status, 'pending');
    const foreign = await invoke(sourceRoute, { ...request, params: { id: String(Number(pending.body.marketId) + 1) }, query: { mine: '1' } });
    assert.equal(foreign.statusCode, 404);
    const hidden = await invoke(sourceRoute, { ...request, params: { id: String(pending.body.marketId) } });
    assert.equal(hidden.statusCode, 404);
    for (const [route, params] of [[listRoute, {}], [sourceRoute, { id }]]) {
      const denied = await invoke(route, { ...request, params, query: { mine: '1' }, headers: {}, user: f.user });
      assert.equal(denied.statusCode, 401, 'Browser login cannot replace a device bearer token');
    }
    const reportRoute = f.frontend.registry.get('POST /api/cloud/device/market/:id/report');
    const denied = await invoke(reportRoute, { ...request, params: { id }, body: { reason: 'test' }, headers: {}, user: f.user });
    assert.equal(denied.statusCode, 401);
    const empty = await invoke(reportRoute, { ...request, params: { id }, body: { reason: '  ' } });
    assert.equal(empty.statusCode, 400);
    const reported = await invoke(reportRoute, { ...request, params: { id }, body: { reason: '需要复核' } });
    assert.equal(reported.body.reported, true);
    assert.equal(f.raw.prepare('SELECT user_id FROM cloud_market_reports').get().user_id, f.user.id);
    const browserReport = await invoke(f.frontend.registry.get('POST /api/cloud/market/:id/report'), { ...request, user: f.user, params: { id }, body: { reason: 'browser' } });
    assert.equal(browserReport.statusCode, 200);
  } finally { f.raw.close(); }
});
