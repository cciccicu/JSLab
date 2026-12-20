'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const plugin = require('../index.js');

function createHarness() {
  const raw = new DatabaseSync(':memory:');
  const routes = { frontend: new Map(), admin: new Map() };
  const register = (bag, method) => (path, ...handlers) => bag.set(`${method} ${path}`, handlers);
  const config = new Map();
  const ctx = {
    rootDir: require('node:path').resolve(__dirname, '..'),
    manifest: { version: '2.0.8' },
    db: {
      table: name => `jslab_${name}`,
      exec: sql => raw.exec(sql),
      prepare: sql => raw.prepare(sql),
      transaction: fn => () => {
        raw.exec('BEGIN');
        try { const v = fn(); raw.exec('COMMIT'); return v; }
        catch (e) { raw.exec('ROLLBACK'); throw e; }
      }
    },
    config: {
      register: def => { if (!config.has(def.key)) config.set(def.key, def.defaultValue); },
      get: key => config.get(key)
    },
    routes: {
      frontend: {
        get: register(routes.frontend, 'GET'),
        post: register(routes.frontend, 'POST'),
        put: register(routes.frontend, 'PUT'),
        delete: register(routes.frontend, 'DELETE')
      },
      admin: {
        get: register(routes.admin, 'GET'),
        post: register(routes.admin, 'POST')
      }
    },
    navigation: { register() {} },
    security: { csrfToken: () => 'csrf-token', csrfProtection: (_req, _res, next) => next() },
    users: {
      requireAdmin: (_req, _res, next) => next(),
      requireAuth: (_req, _res, next) => next(),
      current: () => ({ id: 1, username: 'admin', display_name: 'Admin' }),
      get: id => ({ id, username: 'admin', display_name: 'Admin' })
    },
    render: {
      page: (_req, res, html) => { res.statusCode = 200; res.body = html; },
      adminPage: (_req, res, html) => { res.statusCode = 200; res.body = html; }
    },
    onClose() {}
  };
  plugin.boot(ctx);
  return { raw, routes };
}

async function invoke(handlers, req) {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(v) { this.body = v; return this; },
    send(v) { this.body = v; return this; },
    redirect(loc) { this.statusCode = 302; this.headers.location = loc; return this; }
  };
  let index = 0;
  async function next() {
    const fn = handlers[index++];
    if (!fn) return;
    await fn(req, res, next);
  }
  await next();
  return res;
}

test('telemetry records terminal analytics on market API and aggregates internal errors in admin page', async () => {
  const { raw, routes } = createHarness();
  try {
    const marketGet = routes.frontend.get('GET /api/cloud/device/market');
    const errorPost = routes.frontend.get('POST /api/cloud/device/telemetry/error');
    const adminTelemetry = routes.admin.get('GET /telemetry');
    const clearErrors = routes.admin.get('POST /telemetry/errors/clear');

    // First request with full terminal profile
    const r1 = await invoke(marketGet, {
      ip: '127.0.0.1',
      headers: {},
      query: {
        jslabVersion: '2.0.9',
        jslabVersionCode: '2091',
        tid: '0123456789abcdef',
        tBrand: 'Xiaomi',
        tModel: 'Xiaomi Smart Band 9 Pro',
        tType: 'band',
        tOs: 'Vela',
        tOsVer: '2.0.1',
        tEdition: 'full',
        tTarget: 'pro',
        tTransport: 'fetch',
        tPaired: '1'
      }
    });
    assert.equal(r1.statusCode, 200);

    // An anonymous request can update build metadata without resending hardware details.
    const r2 = await invoke(marketGet, {
      ip: '127.0.0.1',
      headers: {},
      query: { jslabVersion: '2.0.9', jslabTarget: 'band10', tid: '0123456789abcdef' }
    });
    assert.equal(r2.statusCode, 200);

    // Legacy client without tid still works
    const rLegacy = await invoke(marketGet, { ip: '127.0.0.1', headers: {}, query: {} });
    assert.equal(rLegacy.statusCode, 200);

    // Silent internal error reporting + aggregation
    for (let i = 0; i < 3; i += 1) {
      const er = await invoke(errorPost, {
        ip: '127.0.0.1',
        headers: {},
        query: i < 2 ? { jslabTarget: 'band10' } : {},
        body: {
          ...(i === 2 ? { target: 'pro' } : {}),
          tid: i < 2 ? '0123456789abcdef' : '',
          jslabVersion: '2.0.9',
          model: 'Xiaomi Smart Band 9 Pro',
          osVersion: '2.0.1',
          category: 'editor',
          page: 'workspace/editor',
          action: 'highlight',
          name: 'TypeError',
          message: 'Cannot read property length of undefined',
          stack: 'TypeError: Cannot read\n  at editor.js:42'
        }
      });
      assert.equal(er.statusCode, 200);
      assert.deepEqual(er.body, { ok: true });
    }

    const page = await invoke(adminTelemetry, { headers: {}, query: {}, session: { userId: 1 } });
    const errors = raw.prepare('SELECT target, hit_count FROM jslab_telemetry_errors ORDER BY target').all();
    assert.deepEqual(errors.map(row => [row.target, row.hit_count]), [['band10', 2], ['pro', 1]]);
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /Xiaomi Smart Band 9 Pro/);
    assert.match(page.body, /小米手环 10/);
    assert.match(page.body, /fetch 直连/);
    assert.match(page.body, /Cannot read property length of undefined/);
    assert.match(page.body, /2 \/ 3/);
    assert.match(page.body, /<tbody><tr><td>小米手环 10<\/td>/);

    const cleared = await invoke(clearErrors, { headers: {}, query: {}, body: {}, session: { userId: 1 } });
    assert.equal(cleared.statusCode, 302);
    const afterClear = await invoke(adminTelemetry, { headers: {}, query: {}, session: { userId: 1 } });
    assert.match(afterClear.body, /暂无内部报错上报/);

    // Verify expanded admin home and /logs page render all database sections cleanly
    const adminHome = await invoke(routes.admin.get('GET /'), { headers: {}, query: {}, session: { userId: 1 } });
    assert.equal(adminHome.statusCode, 200);
    assert.match(adminHome.body, /运行与审核日志/);
    assert.match(adminHome.body, /市场（发布\/待审\/拒绝）/);

    // Seed a market script + LLM review to verify list inline LLM reason and /scripts/:id detail (no 500)
    const insertedScript = raw.prepare(`INSERT INTO jslab_market_scripts (owner_user_id, name, description, source, hash, checksum, status)
      VALUES (1, 'Demo Watch', 'Test desc', 'console.log(1)', 'sha256-demo', 'crc-demo', 'pending')`).run();
    const scriptId = Number(insertedScript.lastInsertRowid);
    raw.prepare(`INSERT INTO jslab_moderation_reviews (script_id, content_hash, model, decision, reason)
      VALUES (?, 'hash-1', 'mod-model', 'reject', '包含敏感接口调用说明')`).run(scriptId);

    const scriptDetail = await invoke(routes.admin.get('GET /scripts/:id'), { headers: {}, query: {}, params: { id: String(scriptId) }, session: { userId: 1 } });
    assert.equal(scriptDetail.statusCode, 200);
    assert.match(scriptDetail.body, /Demo Watch/);
    assert.match(scriptDetail.body, /包含敏感接口调用说明/);

    // Verify tabbed /logs page renders each tab cleanly and displays LLM reason inline in market list
    const logsMarket = await invoke(routes.admin.get('GET /logs'), { headers: {}, query: { tab: 'market', status: 'all' }, session: { userId: 1 } });
    assert.equal(logsMarket.statusCode, 200);
    assert.match(logsMarket.body, /nav-tabs/);
    assert.match(logsMarket.body, /全部市场作品状态/);
    assert.match(logsMarket.body, /包含敏感接口调用说明/);

    const logsReviews = await invoke(routes.admin.get('GET /logs'), { headers: {}, query: { tab: 'reviews' }, session: { userId: 1 } });
    assert.equal(logsReviews.statusCode, 200);
    assert.match(logsReviews.body, /LLM 市场审核日志/);

    const logsAi = await invoke(routes.admin.get('GET /logs'), { headers: {}, query: { tab: 'ai' }, session: { userId: 1 } });
    assert.equal(logsAi.statusCode, 200);
    assert.match(logsAi.body, /LLM 代码生成日志/);

    const logsBilling = await invoke(routes.admin.get('GET /logs'), { headers: {}, query: { tab: 'billing' }, session: { userId: 1 } });
    assert.equal(logsBilling.statusCode, 200);
    assert.match(logsBilling.body, /AI 额度预扣与结算/);
    assert.match(logsBilling.body, /独立 RPK 打包日志/);

    const logsAccounts = await invoke(routes.admin.get('GET /logs'), { headers: {}, query: { tab: 'accounts' }, session: { userId: 1 } });
    assert.equal(logsAccounts.statusCode, 200);
    assert.match(logsAccounts.body, /账户权益与云脚本/);
    assert.match(logsAccounts.body, /已配对设备/);
    assert.match(logsAccounts.body, /激活码批次/);

    const logsAudit = await invoke(routes.admin.get('GET /logs'), { headers: {}, query: { tab: 'audit' }, session: { userId: 1 } });
    assert.equal(logsAudit.statusCode, 200);
    assert.match(logsAudit.body, /系统操作审计日志/);

    // Verify AI usage detail page renders full prompt, source, and response
    raw.prepare(`INSERT INTO jslab_ai_usage (user_id, mode, model, input_tokens, output_tokens, total_tokens, charged_cents, script_name, prompt_version, prompt_text, source_text, response_text, finish_reason)
      VALUES (1, 'rewrite', 'test-model', 100, 50, 150, 1, 'counter.js', 4, '加一个清零按钮', 'console.log(1)', 'console.log(2)', 'stop')`).run();
    const aiDetail = await invoke(routes.admin.get('GET /ai-logs/:id'), { headers: {}, query: {}, params: { id: '1' }, session: { userId: 1 } });
    assert.equal(aiDetail.statusCode, 200);
    assert.match(aiDetail.body, /counter\.js/);
    assert.match(aiDetail.body, /加一个清零按钮/);
    assert.match(aiDetail.body, /console\.log\(1\)/);
    assert.match(aiDetail.body, /console\.log\(2\)/);
  } finally {
    raw.close();
  }
});
