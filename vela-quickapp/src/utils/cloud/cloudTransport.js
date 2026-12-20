import fetch from '@system.fetch';
import app from '@system.app';
import device from '@system.device';
import configManager from '../core/configManager.js';
import { cleanDetail, createNativeError } from '../core/userError.js';
import { IS_COMMUNITY_EDITION } from '../core/buildConfig.js';
import { SCREEN } from '../core/screen.js';
import manifest from '../../manifest.json';
import { buildTelemetryQuery, flushPendingErrors, setTelemetryErrorSender } from './telemetry.js';

// app.ux binds its single Interconnect sender for all cloud clients.
let cloudProxyRequest = null;
export function setCloudProxyRequest(sender) {
  cloudProxyRequest = typeof sender === 'function' ? sender : null;
}

const OFFICIAL_ORIGIN = 'http://jslab-api.ccicc.icu';
const DEFAULT_ORIGIN = IS_COMMUNITY_EDITION ? '' : OFFICIAL_ORIGIN;
const LEGACY_DEFAULT_ORIGINS = [
  'http://192.168.3.17:3000/jslab-cloud',
  'https://ccicc.icu/jslab-cloud'
];
const PRODUCTION_ORIGIN_RE = /^https?:\/\/jslab-api\.ccicc\.icu(?:\/jslab-cloud)?$/i;

function resolveOrigin(value) {
  const origin = String(value || '').trim().replace(/\/+$/, '');
  if (!origin && IS_COMMUNITY_EDITION) throw new Error('server_not_selected');
  return !origin || PRODUCTION_ORIGIN_RE.test(origin) || LEGACY_DEFAULT_ORIGINS.indexOf(origin) !== -1
    ? OFFICIAL_ORIGIN
    : origin;
}

export function isDirectFetchSupported() {
  return !!fetch && typeof fetch.fetch === 'function';
}

function guessFetchSupport(info) {
  const value = info || {};
  const identities = [value.model, value.product, String(value.brand || '') + String(value.model || '')]
    .map(name => String(name || '').toLowerCase().replace(/[\s_-]+/g, ''));
  // This is a default-selection hint, not an API guarantee for every firmware.
  // User-requested 9 + Pro matching takes precedence over the generic band hint.
  if (identities.some(name => name.indexOf('9') !== -1 && name.indexOf('pro') !== -1)) return true;
  const supported = ['redmiwatch5', 'redmiwatch6', 'xiaomiwatchs3', 'xiaomiwatchs4', 'xiaomiwatchs5',
    'xiaomis1pro', 'xiaomiwatchs1pro'];
  if (identities.some(name => supported.indexOf(name) !== -1)) return true;
  if (String(value.deviceType || '').toLowerCase() === 'band' ||
      identities.some(name => /band|小米手环|redmiwatch4|红米手表4/.test(name))) return false;
  return null;
}

export function normalizeTransport(value, info) {
  // A saved choice always wins; capability detection only selects the default.
  if (value === 'fetch' || value === 'interconnect') return value;
  if (!isDirectFetchSupported()) return 'interconnect';
  const supported = guessFetchSupport(info);
  if (supported !== null) return supported ? 'fetch' : 'interconnect';
  try {
    if (app && typeof app.canIUse === 'function' && app.canIUse('@system.fetch.fetch') === false) {
      return 'interconnect';
    }
  } catch (error) {
    // Older runtimes may not implement capability queries. Keep their fallback.
  }
  return 'fetch';
}

let fetchDeviceInfoPromise = null;
function readFetchDeviceInfo() {
  if (!fetchDeviceInfoPromise) {
    fetchDeviceInfoPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (info) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(info || {});
      };
      const timer = setTimeout(() => finish({}), 1000);
      try { device.getInfo({ success: finish, fail: () => finish({}) }); }
      catch (error) { finish({}); }
    });
  }
  return fetchDeviceInfoPromise;
}

let cachedDefaultTransport = null;
export function getDefaultTransport() {
  if (!isDirectFetchSupported()) {
    cachedDefaultTransport = 'interconnect';
    return Promise.resolve('interconnect');
  }
  return readFetchDeviceInfo().then((info) => {
    cachedDefaultTransport = normalizeTransport('', info);
    return cachedDefaultTransport;
  });
}

export function getCachedTransport() {
  if (!isDirectFetchSupported()) return 'interconnect';
  const saved = configManager.getCached('cloud.transport', '');
  if (saved === 'fetch' || saved === 'interconnect') return saved;
  return cachedDefaultTransport;
}

export function getTransport() {
  return configManager.get('cloud.transport', '').then((value) => {
    if (value === 'fetch' || value === 'interconnect' || !isDirectFetchSupported()) return normalizeTransport(value);
    return getDefaultTransport();
  });
}

function requiresDeviceAuth(path, method) {
  // Keep this client-side gate aligned with the requireDevice routes in the cloud plugin.
  const requestPath = String(path || '');
  const queryIndex = requestPath.indexOf('?');
  const pathname = queryIndex === -1 ? requestPath : requestPath.slice(0, queryIndex);
  const query = queryIndex === -1 ? '' : requestPath.slice(queryIndex + 1);
  const verb = String(method || 'GET').toUpperCase();
  const mine = /(?:^|&)mine=1(?:&|$)/.test(query);

  if (pathname === '/api/cloud/device/scripts') return verb === 'GET' || verb === 'POST';
  if (/^\/api\/cloud\/device\/scripts\/[^/]+$/.test(pathname)) {
    return verb === 'GET' || verb === 'PUT' || verb === 'DELETE';
  }
  if (pathname === '/api/cloud/device/revoke') return verb === 'POST';
  if (pathname === '/api/cloud/device/entitlements') return verb === 'GET';
  if (pathname === '/api/cloud/device/ai/generate') return verb === 'POST';
  if (pathname === '/api/cloud/device/market') return verb === 'GET' && mine;
  if (/^\/api\/cloud\/device\/market\/[^/]+\/source$/.test(pathname)) return verb === 'GET' && mine;
  if (/^\/api\/cloud\/device\/market\/[^/]+\/(?:report|delete|like)$/.test(pathname)) return verb === 'POST';
  if (pathname === '/api/cloud/device/market/submit') return verb === 'POST';
  return false;
}

function normalizeNetworkError(error) {
  const message = String(error && error.message ? error.message : error || '');
  if (message === 'cloud_proxy_unavailable' || message === 'cloud_proxy_disconnected' || message === 'cloud_proxy_timeout') return error;
  if (/^cloud_proxy_send_/.test(message)) {
    const normalized = new Error('cloud_proxy_send_failed');
    normalized.source = 'astrobox_bridge';
    normalized.nativeCode = Number(message.slice('cloud_proxy_send_'.length));
    normalized.detail = cleanDetail(error && error.detail);
    normalized.cause = error;
    return normalized;
  }
  if (/cloud_proxy_(?:network_request_failed|response_read_failed|request_timed_out|response_timed_out)/.test(message) ||
      /cloud proxy (?:network request failed|response read failed|request timed out|response timed out)/i.test(message)) {
    const normalized = new Error(/timed_out|timed out/i.test(message) ? 'cloud_proxy_timeout' : 'cloud_proxy_network_error');
    normalized.source = 'astrobox_bridge';
    normalized.detail = cleanDetail(message);
    normalized.cause = error;
    return normalized;
  }
  return error;
}

export function request(path, options) {
  const settings = options || {};
  return Promise.all([
    configManager.get('cloud.origin', DEFAULT_ORIGIN),
    configManager.get('cloud.token', ''),
    getTransport(),
    IS_COMMUNITY_EDITION ? configManager.get('cloud.communityServerChosen', false) : Promise.resolve(true)
  ]).then((values) => {
    const hasDeviceToken = typeof values[1] === 'string' && values[1].trim().length > 0;
    if (requiresDeviceAuth(path, settings.method) && !hasDeviceToken) throw new Error('not_paired');
    if (!values[3]) throw new Error('server_not_selected');
    const headers = { 'Content-Type': 'application/json' };
    if (values[1]) headers.Authorization = 'Bearer ' + values[1];
    const origin = resolveOrigin(values[0]);
    const isOfficialOrigin = origin === OFFICIAL_ORIGIN;
    const transportMode = normalizeTransport(values[2]);
    const telemetryPromise = isOfficialOrigin && path.indexOf('/telemetry/') === -1
      ? buildTelemetryQuery({ transport: transportMode, paired: hasDeviceToken })
      : Promise.resolve('');
    return telemetryPromise.then((telemetryQuery) => {
    // Query fields also pass through older companion proxies, which only allow
    // three standard headers. Read the build manifest, not a duplicated version.
    const separator = path.indexOf('?') === -1 ? '?' : '&';
    const url = origin + path + separator +
      'jslabVersion=' + encodeURIComponent(manifest.versionName) +
      '&jslabVersionCode=' + encodeURIComponent(manifest.versionCode) +
      '&jslabTarget=' + encodeURIComponent(SCREEN.id) +
      (telemetryQuery ? '&' + telemetryQuery : '');
    const onSuccess = (body) => {
      if (isOfficialOrigin && path.indexOf('/telemetry/') === -1) flushPendingErrors();
      return body;
    };
    const handle = (status, rawBody) => {
      let body;
      try { body = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody; }
      catch (error) {
        const responseError = new Error('cloud_invalid_response');
        responseError.source = 'cloud_response';
        responseError.status = Number(status) || 0;
        responseError.detail = cleanDetail(rawBody);
        throw responseError;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        const responseError = new Error('cloud_invalid_response');
        responseError.source = 'cloud_response';
        responseError.status = Number(status) || 0;
        throw responseError;
      }
      if (status >= 200 && status < 300 && body.ok !== false) return onSuccess(body);
      const requestError = new Error(body && body.error ? body.error : 'cloud_http_' + status);
      requestError.status = status;
      requestError.body = body;
      requestError.source = 'cloud_response';
      requestError.serverMessage = body && body.message ? body.message : '';
      // 403 is also used for account entitlements (for example activation_required).
      // Only a failed device authentication means the locally stored token is stale.
      if (status === 401 && path !== '/api/cloud/device/exchange') {
        configManager.set('cloud.token', '').catch(() => {});
      }
      throw requestError;
    };
    if (transportMode === 'interconnect') {
      if (!cloudProxyRequest) return Promise.reject(new Error('cloud_proxy_unavailable'));
      return cloudProxyRequest({
        url,
        method: settings.method || 'GET',
        headers,
        body: settings.body ? JSON.stringify(settings.body) : ''
      }, settings.timeoutMs).then((response) => handle(response.status, response.body)).catch((error) => { throw normalizeNetworkError(error); });
    }
    if (!isDirectFetchSupported()) return Promise.reject(new Error('cloud_fetch_unavailable'));
    return new Promise((resolve, reject) => {
      let settled = false;
      const timeoutMs = Number(settings.timeoutMs);
      const timer = timeoutMs > 0 && Number.isFinite(timeoutMs) ? setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('cloud_fetch_deadline'));
      }, timeoutMs) : null;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        callback(value);
      };
      try { fetch.fetch({
        url,
        method: settings.method || 'GET',
        header: headers,
        data: settings.body ? JSON.stringify(settings.body) : undefined,
        responseType: 'json',
        success: (response) => {
          if (settled) return;
          try { finish(resolve, handle(response.code, response.data)); }
          catch (error) { finish(reject, error); }
        },
        fail: (data, code) => {
          if (settled) return;
          const status = Number(code);
          if (status >= 400 && status <= 599) {
            try { finish(resolve, handle(status, data)); }
            catch (error) { finish(reject, error); }
            return;
          }
          const nativeError = createNativeError('vela_fetch', data, status);
          // Code 6 can mean failed host resolution or unsupported fetch on tested devices.
          if (status === 6) nativeError.message = 'cloud_fetch_unsupported';
          else if (status === 200) nativeError.message = 'cloud_fetch_system_error';
          else if (status === 201 || status === 207) nativeError.message = 'cloud_fetch_rejected';
          else if (status === 202) nativeError.message = 'cloud_fetch_invalid_parameters';
          else if (status === 203) nativeError.message = 'cloud_fetch_unavailable';
          else if (status === 204) nativeError.message = 'cloud_fetch_timeout';
          else if (status === 205) nativeError.message = 'cloud_fetch_duplicate';
          else if (status === 300) nativeError.message = 'cloud_fetch_io_error';
          else nativeError.message = 'cloud_network_unavailable';
          finish(reject, nativeError);
        }
      }); } catch (error) { finish(reject, error); }
    });
    });
  });
}

setTelemetryErrorSender((payload) => {
  const savedOrigin = configManager.getCached('cloud.origin', DEFAULT_ORIGIN);
  const origin = resolveOrigin(savedOrigin);
  if (origin !== OFFICIAL_ORIGIN) return Promise.resolve();
  return request('/api/cloud/device/telemetry/error', { method: 'POST', body: payload, timeoutMs: 5000 });
});

function encodeFormBody(data) {
  return Object.keys(data).map((key) => {
    const value = data[key];
    return encodeURIComponent(key) + '=' + encodeURIComponent(value == null ? '' : String(value));
  }).join('&');
}

function serializeScriptBody(data, headers) {
  if (data == null || data === '') return '';
  if (typeof data === 'string') return data;
  if (typeof data === 'object') {
    const ctKey = Object.keys(headers).find((key) => key.toLowerCase() === 'content-type');
    const contentType = ctKey ? String(headers[ctKey]).toLowerCase() : '';
    if (contentType.indexOf('application/json') !== -1) return JSON.stringify(data);
    if (!ctKey) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    return encodeFormBody(data);
  }
  return String(data);
}

export function requestScriptHttp(options) {
  const settings = options || {};
  const responseType = String(settings.responseType || 'text').toLowerCase();
  const runWithTransport = (transport) => {
    if (transport !== 'interconnect' || !cloudProxyRequest || responseType === 'file' || responseType === 'arraybuffer') {
      return fetch.fetch(settings);
    }
    const headers = {};
    if (settings.header && typeof settings.header === 'object') {
      Object.keys(settings.header).forEach((key) => {
        if (settings.header[key] !== undefined && settings.header[key] !== null) {
          headers[key] = String(settings.header[key]);
        }
      });
    }
    const method = String(settings.method || 'GET').toUpperCase();
    const body = method === 'GET' || method === 'HEAD' ? '' : serializeScriptBody(settings.data, headers);
    cloudProxyRequest({
      url: String(settings.url || ''),
      method,
      headers,
      body
    }).then((response) => {
      let data = response.body;
      if (responseType === 'json' && typeof data === 'string') {
        try { data = JSON.parse(data); } catch (error) { /* keep raw text on invalid JSON */ }
      }
      if (typeof settings.success === 'function') {
        settings.success({ code: Number(response.status) || 0, data, headers: response.headers || {} });
      }
      if (typeof settings.complete === 'function') settings.complete();
    }).catch((error) => {
      const message = error && error.message ? String(error.message) : 'proxy_request_failed';
      if (typeof settings.fail === 'function') settings.fail(message, 300);
      if (typeof settings.complete === 'function') settings.complete();
    });
  };
  const cached = getCachedTransport();
  if (cached) {
    runWithTransport(cached);
    return;
  }
  getTransport().then(runWithTransport).catch(() => fetch.fetch(settings));
}
