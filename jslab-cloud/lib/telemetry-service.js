'use strict';

function cleanText(value, maxLen) {
  const text = String(value == null ? '' : value).replace(/[\r\n\t]+/g, ' ').trim();
  return text.length > maxLen ? text.slice(0, maxLen) : text;
}

function cleanStack(value, maxLen) {
  const text = String(value == null ? '' : value).trim();
  return text.length > maxLen ? text.slice(0, maxLen) : text;
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

const BUILD_TARGET_LABELS = { bandpro: 'pro', 'redmi-watch5': 'rw', band10: 'band10' };
function telemetryTarget(buildTarget, legacyTarget) {
  if (typeof buildTarget === 'string' && Object.hasOwn(BUILD_TARGET_LABELS, buildTarget)) return BUILD_TARGET_LABELS[buildTarget];
  return legacyTarget === 'pro' || legacyTarget === 'rw' ? legacyTarget : '';
}

function createTelemetryService(state) {
  const { ctx, hash, json, consume } = state;
  const terminals = ctx.db.table('telemetry_terminals');
  const daily = ctx.db.table('telemetry_daily');
  const errors = ctx.db.table('telemetry_errors');
  let lastPrunedAt = 0;

  function maybePrune() {
    const now = Date.now();
    if (now - lastPrunedAt < 6 * 3600 * 1000) return;
    lastPrunedAt = now;
    try {
      ctx.db.prepare(`DELETE FROM ${daily} WHERE day < date('now', '-90 days')`).run();
      ctx.db.prepare(`DELETE FROM ${errors} WHERE last_seen_at < datetime('now', '-30 days')`).run();
    } catch (ignored) {}
  }

  const upsertTerminal = ctx.db.prepare(`
    INSERT INTO ${terminals} (
      tid, jslab_version, jslab_version_code, brand, model, product, device_type,
      os_type, os_version, api_level, screen, lang, edition, target, transport, paired, highlight_enabled
    ) VALUES (
      @tid, @jslab_version, @jslab_version_code, @brand, @model, @product, @device_type,
      @os_type, @os_version, @api_level, @screen, @lang, @edition, @target, @transport, @paired, @highlight_enabled
    )
    ON CONFLICT(tid) DO UPDATE SET
      last_seen_at = datetime('now'),
      request_count = request_count + 1,
      jslab_version = CASE WHEN excluded.jslab_version != '' THEN excluded.jslab_version ELSE ${terminals}.jslab_version END,
      jslab_version_code = CASE WHEN excluded.jslab_version_code > 0 THEN excluded.jslab_version_code ELSE ${terminals}.jslab_version_code END,
      brand = CASE WHEN excluded.brand != '' THEN excluded.brand ELSE ${terminals}.brand END,
      model = CASE WHEN excluded.model != '' THEN excluded.model ELSE ${terminals}.model END,
      product = CASE WHEN excluded.product != '' THEN excluded.product ELSE ${terminals}.product END,
      device_type = CASE WHEN excluded.device_type != '' THEN excluded.device_type ELSE ${terminals}.device_type END,
      os_type = CASE WHEN excluded.os_type != '' THEN excluded.os_type ELSE ${terminals}.os_type END,
      os_version = CASE WHEN excluded.os_version != '' THEN excluded.os_version ELSE ${terminals}.os_version END,
      api_level = CASE WHEN excluded.api_level != '' THEN excluded.api_level ELSE ${terminals}.api_level END,
      screen = CASE WHEN excluded.screen != '' THEN excluded.screen ELSE ${terminals}.screen END,
      lang = CASE WHEN excluded.lang != '' THEN excluded.lang ELSE ${terminals}.lang END,
      edition = CASE WHEN excluded.edition != '' THEN excluded.edition ELSE ${terminals}.edition END,
      target = CASE WHEN excluded.target != '' THEN excluded.target ELSE ${terminals}.target END,
      transport = CASE WHEN excluded.transport != '' THEN excluded.transport ELSE ${terminals}.transport END,
      paired = CASE WHEN excluded.paired >= 0 THEN excluded.paired ELSE ${terminals}.paired END,
      highlight_enabled = CASE WHEN excluded.highlight_enabled >= 0 THEN excluded.highlight_enabled ELSE ${terminals}.highlight_enabled END
  `);

  const upsertDaily = ctx.db.prepare(`
    INSERT INTO ${daily} (day, tid, request_count) VALUES (?, ?, 1)
    ON CONFLICT(day, tid) DO UPDATE SET request_count = request_count + 1
  `);

  const upsertError = ctx.db.prepare(`
    INSERT INTO ${errors} (
      fingerprint, jslab_version, model, os_version, edition, target,
      category, page, action, name, message, stack, last_tid
    ) VALUES (
      @fingerprint, @jslab_version, @model, @os_version, @edition, @target,
      @category, @page, @action, @name, @message, @stack, @last_tid
    )
    ON CONFLICT(fingerprint, jslab_version, model) DO UPDATE SET
      hit_count = hit_count + 1,
      last_seen_at = datetime('now'),
      os_version = CASE WHEN excluded.os_version != '' THEN excluded.os_version ELSE ${errors}.os_version END,
      message = excluded.message,
      stack = CASE WHEN excluded.stack != '' THEN excluded.stack ELSE ${errors}.stack END,
      last_tid = CASE WHEN excluded.last_tid != '' THEN excluded.last_tid ELSE ${errors}.last_tid END
  `);

  function recordFromRequest(req) {
    try {
      const q = req && req.query ? req.query : {};
      const tid = cleanText(q.tid, 24).toLowerCase();
      if (!/^[0-9a-f]{16}$/.test(tid)) return;
      const edition = q.tEdition === 'community' || q.tEdition === 'full' ? q.tEdition : '';
      const target = telemetryTarget(q.jslabTarget, q.tTarget);
      const transport = q.tTransport === 'fetch' || q.tTransport === 'interconnect' ? q.tTransport : '';
      const paired = q.tPaired === '1' ? 1 : q.tPaired === '0' ? 0 : -1;
      const hl = q.tHl === '1' ? 1 : q.tHl === '0' ? 0 : -1;
      upsertTerminal.run({
        tid,
        jslab_version: cleanText(q.jslabVersion, 24),
        jslab_version_code: Math.max(0, Number(q.jslabVersionCode) || 0),
        brand: cleanText(q.tBrand, 32),
        model: cleanText(q.tModel, 48),
        product: cleanText(q.tProduct, 48),
        device_type: cleanText(q.tType, 16),
        os_type: cleanText(q.tOs, 24),
        os_version: cleanText(q.tOsVer, 32),
        api_level: cleanText(q.tApi, 16),
        screen: cleanText(q.tScreen, 32),
        lang: cleanText(q.tLang, 24),
        edition,
        target,
        transport,
        paired,
        highlight_enabled: hl
      });
      upsertDaily.run(todayUtc(), tid);
      maybePrune();
    } catch (ignored) {
      // Telemetry must never break business requests.
    }
  }

  function recordError(req, res) {
    const ip = req.ip || req.headers?.['x-forwarded-for'] || 'unknown';
    if (!consume(`telemetry-err:${ip}`, 30, 60_000)) return json(res, 429, { error: 'rate_limited' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const category = cleanText(body.category || 'internal', 32) || 'internal';
    const page = cleanText(body.page, 48);
    const action = cleanText(body.action, 48);
    const name = cleanText(body.name || 'Error', 48) || 'Error';
    const message = cleanText(body.message, 256);
    if (!message) return json(res, 400, { error: 'invalid_error_report' });
    const stack = cleanStack(body.stack, 1024);
    const jslabVersion = cleanText(body.jslabVersion || req.query?.jslabVersion, 24);
    const model = cleanText(body.model, 48);
    const osVersion = cleanText(body.osVersion, 32);
    const edition = body.edition === 'community' || body.edition === 'full' ? body.edition : '';
    const target = telemetryTarget(req.query?.jslabTarget, body.target);
    const tid = cleanText(body.tid || req.query?.tid, 24).toLowerCase();
    const validTid = /^[0-9a-f]{16}$/.test(tid) ? tid : '';
    // Keep Band 10 reports separate from other builds installed on the same model.
    const buildScope = target === 'band10' ? '|band10' : '';
    const fingerprint = hash(`${category}|${page}|${name}|${message.slice(0, 64)}${buildScope}`).slice(0, 16);
    upsertError.run({
      fingerprint,
      jslab_version: jslabVersion,
      model,
      os_version: osVersion,
      edition,
      target,
      category,
      page,
      action,
      name,
      message,
      stack,
      last_tid: validTid
    });
    if (validTid) {
      try {
        upsertTerminal.run({
          tid: validTid,
          jslab_version: jslabVersion,
          jslab_version_code: Math.max(0, Number(body.jslabVersionCode || req.query?.jslabVersionCode) || 0),
          brand: '',
          model,
          product: '',
          device_type: '',
          os_type: '',
          os_version: osVersion,
          api_level: '',
          screen: '',
          lang: '',
          edition,
          target,
          transport: '',
          paired: -1,
          highlight_enabled: -1
        });
        upsertDaily.run(todayUtc(), validTid);
      } catch (ignored) {}
    }
    return json(res, 200, { ok: true });
  }

  function clearErrors() {
    ctx.db.prepare(`DELETE FROM ${errors}`).run();
  }

  function groupDistribution(column, limit = 12) {
    return ctx.db.prepare(`
      SELECT CASE WHEN ${column} = '' THEN '未知' ELSE ${column} END AS label, COUNT(*) AS count
      FROM ${terminals}
      GROUP BY label
      ORDER BY count DESC, label ASC
      LIMIT ?
    `).all(limit);
  }

  function getAdminSummary() {
    const overview = ctx.db.prepare(`
      SELECT
        COUNT(*) AS total_terminals,
        COALESCE(SUM(request_count), 0) AS total_requests,
        COALESCE(SUM(CASE WHEN paired = 1 THEN 1 ELSE 0 END), 0) AS paired_terminals,
        COALESCE(SUM(CASE WHEN last_seen_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END), 0) AS active_1d,
        COALESCE(SUM(CASE WHEN last_seen_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END), 0) AS active_7d,
        COALESCE(SUM(CASE WHEN last_seen_at >= datetime('now', '-30 days') THEN 1 ELSE 0 END), 0) AS active_30d
      FROM ${terminals}
    `).get();
    const errorOverview = ctx.db.prepare(`
      SELECT COUNT(*) AS error_groups, COALESCE(SUM(hit_count), 0) AS total_errors FROM ${errors}
    `).get();
    const byModel = ctx.db.prepare(`
      SELECT
        CASE
          WHEN model != '' THEN model
          WHEN product != '' THEN product
          ELSE '未知设备'
        END AS label,
        COUNT(*) AS count
      FROM ${terminals}
      GROUP BY label
      ORDER BY count DESC, label ASC
      LIMIT 12
    `).all();
    const dailyTrend = ctx.db.prepare(`
      SELECT day, COUNT(DISTINCT tid) AS terminals, COALESCE(SUM(request_count), 0) AS requests
      FROM ${daily}
      WHERE day >= date('now', '-13 days')
      GROUP BY day
      ORDER BY day DESC
    `).all();
    const recentErrors = ctx.db.prepare(`
      SELECT id, fingerprint, jslab_version, model, os_version, edition, target,
             category, page, action, name, message, stack, hit_count, first_seen_at, last_seen_at
      FROM ${errors}
      ORDER BY last_seen_at DESC, hit_count DESC
      LIMIT 30
    `).all();
    return {
      totalTerminals: Number(overview.total_terminals) || 0,
      totalRequests: Number(overview.total_requests) || 0,
      pairedTerminals: Number(overview.paired_terminals) || 0,
      active1d: Number(overview.active_1d) || 0,
      active7d: Number(overview.active_7d) || 0,
      active30d: Number(overview.active_30d) || 0,
      errorGroups: Number(errorOverview.error_groups) || 0,
      totalErrors: Number(errorOverview.total_errors) || 0,
      byModel,
      byVersion: groupDistribution('jslab_version', 10),
      byOsVersion: groupDistribution('os_version', 10),
      byEdition: groupDistribution('edition', 6),
      byTarget: groupDistribution('target', 6),
      byTransport: groupDistribution('transport', 6),
      dailyTrend,
      recentErrors
    };
  }

  return { recordFromRequest, recordError, clearErrors, getAdminSummary };
}

module.exports = { createTelemetryService };
