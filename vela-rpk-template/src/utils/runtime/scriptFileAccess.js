const pathMethods = ['list', 'get', 'delete', 'writeText', 'writeArrayBuffer',
  'readText', 'readArrayBuffer', 'access', 'mkdir', 'rmdir'];
const transferMethods = ['move', 'copy'];
const parentSegment = /(?:^|[\/\\])\.\.(?:[\/\\]|$)/;
const blockedMessage = '已阻止高风险文件访问';

function hasParentSegment(uri) {
  if (typeof uri !== 'string') return false;
  if (parentSegment.test(uri)) return true;
  try { return parentSegment.test(decodeURIComponent(uri)); }
  catch (_) { return false; }
}

export function createScriptFileAccess(file, warnPath) {
  const files = {};
  function add(method, paths) {
    if (typeof file[method] !== 'function') return;
    files[method] = options => {
      if (!options || typeof options !== 'object') return file[method](options);
      const request = { ...options };
      for (const path of paths) {
        if (!(path in request)) request[path] = options[path];
      }
      if (!warnPath || !paths.some(path => hasParentSegment(request[path]))) return file[method](request);
      warnPath();
      // Preserve the file API's asynchronous failure and completion order.
      setTimeout(() => {
        try { if (typeof request.fail === 'function') request.fail(blockedMessage, 202); }
        finally { if (typeof request.complete === 'function') request.complete(); }
      }, 0);
    };
  }
  for (const method of pathMethods) add(method, ['uri']);
  for (const method of transferMethods) add(method, ['srcUri', 'dstUri']);
  return files;
}

export function requireScriptModule(name, warn) {
  if (name === '@system.file' || name === 'system.file') {
    warn();
    throw new Error(blockedMessage);
  }
  throw new ReferenceError('require is not defined');
}
