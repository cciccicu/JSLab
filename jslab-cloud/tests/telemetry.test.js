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

    // Subsequent request with only tid preserves existing model/profile
    const r2 = await invoke(marketGet, {
      ip: '127.0.0.1',
      headers: {},
      query: { jslabVersion: '2.0.9', tid: '0123456789abcdef' }
    });
    assert.equal(r2.statusCode, 200);

    // Legacy client without tid still works
    const rLegacy = await invoke(marketGet, { ip: '127.0.0.1', headers: {}, query: {} });
    assert.equal(rLegacy.statusCode, 200);

    // Silent internal error reporting + aggregation
    for (let i = 0; i < 2; i += 1) {
      const er = await invoke(errorPost, {
        ip: '127.0.0.1',
        headers: {},
        query: {},
        body: {
          tid: '0123456789abcdef',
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
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /Xiaomi Smart Band 9 Pro/);
    assert.match(page.body, /fetch 直连/);
    assert.match(page.body, /Cannot read property length of undefined/);
    assert.match(page.body, /1 \/ 2/);

    const cleared = await invoke(clearErrors, { headers: {}, query: {}, body: {}, session: { userId: 1 } });
    assert.equal(cleared.statusCode, 302);
    const afterClear = await invoke(adminTelemetry, { headers: {}, query: {}, session: { userId: 1 } });
    assert.match(afterClear.body, /暂无内部报错上报/);
  } finally {
    raw.close();
  }
});
