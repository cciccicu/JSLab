import device from '@system.device';
import configManager from '../core/configManager.js';
import { IS_COMMUNITY_EDITION } from '../core/buildConfig.js';
import { SCREEN } from '../core/screen.js';
import manifest from '../../manifest.json';

const MAX_SESSION_REPORTS = 5;
const MIN_REPORT_INTERVAL_MS = 10000;
const MAX_PENDING_ERRORS = 3;

let cachedInstallId = '';
let installIdPromise = null;
let cachedDeviceInfo = null;
let deviceInfoPromise = null;
let fullProfileSent = false;
let isReporting = false;
let sessionReportCount = 0;
let lastReportAt = 0;
const reportedFingerprints = {};
let errorSender = null;

export function setTelemetryErrorSender(sender) {
  errorSender = typeof sender === 'function' ? sender : null;
}

function generateInstallId() {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 16; i += 1) {
    out += chars[Math.floor(Math.random() * 16)];
  }
  return out;
}

function cleanField(value, maxLen) {
  const text = String(value == null ? '' : value).replace(/[\r\n\t]+/g, ' ').trim();
  return text.length > maxLen ? text.slice(0, maxLen) : text;
}

function sanitizeErrorText(value, maxLen) {
  const text = String(value == null ? '' : value)
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/[A-Fa-f0-9]{32,}/g, '[redacted]')
    .trim();
  return text.length > maxLen ? text.slice(0, maxLen) : text;
}

function ensureInstallId() {
  if (cachedInstallId) return Promise.resolve(cachedInstallId);
  const existing = configManager.getCached('telemetry.installId', '');
  if (typeof existing === 'string' && /^[0-9a-f]{16}$/.test(existing)) {
    cachedInstallId = existing;
    return Promise.resolve(cachedInstallId);
  }
  if (!installIdPromise) {
    installIdPromise = configManager.get('telemetry.installId', '').then((saved) => {
      if (typeof saved === 'string' && /^[0-9a-f]{16}$/.test(saved)) {
        cachedInstallId = saved;
        return cachedInstallId;
      }
      const created = generateInstallId();
      cachedInstallId = created;
      configManager.set('telemetry.installId', created).catch(() => {});
      return created;
    }).catch(() => {
      if (!cachedInstallId) cachedInstallId = generateInstallId();
      return cachedInstallId;
    }).then((id) => {
      installIdPromise = null;
      return id;
    });
  }
  return installIdPromise;
}

function readDeviceProfile() {
  if (cachedDeviceInfo) return Promise.resolve(cachedDeviceInfo);
  if (!deviceInfoPromise) {
    deviceInfoPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (info) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cachedDeviceInfo = info && typeof info === 'object' ? info : {};
        resolve(cachedDeviceInfo);
      };
      const timer = setTimeout(() => finish({}), 800);
      try { device.getInfo({ success: finish, fail: () => finish({}) }); }
      catch (error) { finish({}); }
    });
  }
  return deviceInfoPromise;
}

export function initTelemetry() {
  return Promise.all([ensureInstallId(), readDeviceProfile()]).catch(() => {});
}

export function buildTelemetryQuery(runtimeContext) {
  const ctx = runtimeContext || {};
  return Promise.all([ensureInstallId(), readDeviceProfile()]).then((values) => {
    const tid = values[0];
    const info = values[1] || {};
    const params = [['tid', tid]];
    if (!fullProfileSent) {
      fullProfileSent = true;
      const pairs = [
        ['tBrand', cleanField(info.brand || info.manufacturer, 32)],
        ['tModel', cleanField(info.model, 48)],
        ['tProduct', cleanField(info.product, 48)],
        ['tType', cleanField(info.deviceType, 16)],
        ['tOs', cleanField(info.osType, 24)],
        ['tOsVer', cleanField(info.osVersionName, 32)],
        ['tApi', cleanField(info.APILevel != null ? info.APILevel : info.platformVersionCode, 16)],
        ['tScreen', info.screenWidth && info.screenHeight
          ? cleanField(`${info.screenWidth}x${info.screenHeight}${info.screenShape ? ':' + info.screenShape : ''}`, 32)
          : ''],
        ['tLang', cleanField([info.language, info.region].filter(Boolean).join('-'), 24)],
        ['tEdition', IS_COMMUNITY_EDITION ? 'community' : 'full'],
        ['tTarget', SCREEN && SCREEN.width >= 400 ? 'rw' : 'pro'],
        ['tTransport', cleanField(ctx.transport, 16)],
        ['tPaired', ctx.paired ? '1' : '0'],
        ['tHl', configManager.getCached('editor.highlight.enabled', true) ? '1' : '0']
      ];
      for (let i = 0; i < pairs.length; i += 1) {
        if (pairs[i][1]) params.push(pairs[i]);
      }
    }
    return params.map((pair) => pair[0] + '=' + encodeURIComponent(pair[1])).join('&');
  }).catch(() => '');
}

function queuePendingError(payload) {
  return configManager.get('telemetry.pendingErrors', []).then((list) => {
    const items = Array.isArray(list) ? list.slice(-(MAX_PENDING_ERRORS - 1)) : [];
    items.push(payload);
    return configManager.set('telemetry.pendingErrors', items);
  }).catch(() => {});
}

export function flushPendingErrors() {
  if (isReporting || !errorSender) return;
  const cached = configManager.getCached('telemetry.pendingErrors', []);
  if (!Array.isArray(cached) || !cached.length) return;
  const next = cached[0];
  const rest = cached.slice(1);
  isReporting = true;
  errorSender(next)
    .then(() => configManager.set('telemetry.pendingErrors', rest))
    .catch(() => {})
    .then(() => { isReporting = false; });
}

export function reportInternalError(category, error, context) {
  try {
    if (isReporting || !errorSender || sessionReportCount >= MAX_SESSION_REPORTS) return;
    const now = Date.now();
    if (now - lastReportAt < MIN_REPORT_INTERVAL_MS) return;
    const cat = cleanField(category || 'internal', 32) || 'internal';
    const ctx = context || {};
    const page = cleanField(ctx.page, 48);
    const action = cleanField(ctx.action, 48);
    const errObj = error && typeof error === 'object' ? error : null;
    const name = cleanField(errObj && errObj.name ? errObj.name : 'Error', 48);
    const message = sanitizeErrorText(errObj && errObj.message ? errObj.message : String(error || 'unknown_error'), 256);
    const stack = sanitizeErrorText(errObj && errObj.stack ? errObj.stack : '', 1024);
    const fingerprint = `${cat}|${page}|${name}|${message.slice(0, 64)}`;
    if (reportedFingerprints[fingerprint]) return;
    reportedFingerprints[fingerprint] = true;
    sessionReportCount += 1;
    lastReportAt = now;
    isReporting = true;

    Promise.all([ensureInstallId(), readDeviceProfile()]).then((values) => {
      const info = values[1] || {};
      const payload = {
        tid: values[0],
        jslabVersion: cleanField(manifest.versionName, 24),
        jslabVersionCode: Number(manifest.versionCode) || 0,
        edition: IS_COMMUNITY_EDITION ? 'community' : 'full',
        target: SCREEN && SCREEN.width >= 400 ? 'rw' : 'pro',
        model: cleanField(info.model || info.product, 48),
        osVersion: cleanField(info.osVersionName, 32),
        category: cat,
        page,
        action,
        name,
        message,
        stack,
        ts: now
      };
      return errorSender(payload).catch(() => queuePendingError(payload));
    }).catch(() => {}).then(() => {
      isReporting = false;
    });
  } catch (ignored) {
    isReporting = false;
  }
}

export default { initTelemetry, buildTelemetryQuery, flushPendingErrors, reportInternalError, setTelemetryErrorSender };
