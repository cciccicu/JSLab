const { DEFAULT_MARKET_MODERATION_PROMPT } = require('./persistent-state');
const { scriptFilename } = require('./script-filename');
const { normalizeSupportedDevices, storedSupportedDevices } = require('./market-devices');
const { resolveClientCompatibility } = require('./client-compatibility');

const MARKET_PAGE_LIMIT = 50;

function decodeMarketCursor(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) return null;
  try {
    const cursor = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (!Array.isArray(cursor) || cursor.length !== 2) return null;
    const [updatedAt, id] = cursor;
    return typeof updatedAt === 'string' && updatedAt.length > 0 && updatedAt.length <= 64 &&
      Number.isSafeInteger(id) && id > 0 ? cursor : null;
  } catch {
    return null;
  }
}

function createMarketService(state) {
  const { ctx, marketScripts, reviews, reports, json, wantsJson, currentUser, hash, checksum, log, consume, sourceFromBody, validJavaScript, getPositiveInteger, MAX_SOURCE } = state;
  const downloads = ctx.db.table('market_downloads');
  const likes = ctx.db.table('market_likes');
  const reviewControllers = new Set();
  let closed = false;
  const close = () => {
    closed = true;
    for (const controller of reviewControllers) controller.abort();
    reviewControllers.clear();
  };
  const marketEngagement = (id, user) => {
    const result = ctx.db.prepare(`SELECT
      COALESCE((SELECT download_count FROM ${downloads} WHERE script_id=?),0) AS downloadCount,
      (SELECT COUNT(*) FROM ${likes} WHERE script_id=?) AS likeCount,
      EXISTS(SELECT 1 FROM ${likes} WHERE script_id=? AND user_id=?) AS liked`).get(id, id, id, user?.id || 0);
    return { ...result, liked: !!result.liked };
  };
  const recordMarketDownload = id => ctx.db.prepare(`INSERT INTO ${downloads} (script_id,download_count)
    SELECT id,1 FROM ${marketScripts} WHERE id=? AND status='published'
    ON CONFLICT(script_id) DO UPDATE SET download_count=download_count+1`).run(id).changes === 1;
  const downloadMarket = (req, res, user) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0 || !recordMarketDownload(id)) return json(res, 404, { error: 'not_found' });
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 200, { ...marketEngagement(id, user), downloaded: true });
  };
  const likeMarket = (req, res, user) => {
    if (!user) return json(res, 401, { error: 'auth_required' });
    const id = Number(req.params.id);
    const value = req.body?.liked;
    if (![true, false, '1', '0'].includes(value)) return json(res, 400, { error: 'invalid_like_state', message: '请指定点赞或取消点赞。' });
    const liked = value === true || value === '1';
    const result = ctx.db.transaction(() => {
      if (!Number.isSafeInteger(id) || id <= 0 || !ctx.db.prepare(`SELECT id FROM ${marketScripts} WHERE id=? AND status='published'`).get(id)) return null;
      if (liked) ctx.db.prepare(`INSERT OR IGNORE INTO ${likes} (script_id,user_id) VALUES (?,?)`).run(id, user.id);
      else ctx.db.prepare(`DELETE FROM ${likes} WHERE script_id=? AND user_id=?`).run(id, user.id);
      return marketEngagement(id, user);
    })();
    if (!result) return json(res, 404, { error: 'not_found' });
    res.setHeader('Cache-Control', 'no-store');
    if (req.body?._csrf && !wantsJson(req)) {
      const returnTo = String(req.body.returnTo || '');
      return res.redirect(/^\/jslab-cloud\/workspace\/(?:market(?:\/\d+)?|authors\/\d+)(?:\?[^\r\n]*)?$/.test(returnTo) ? returnTo : `/jslab-cloud/workspace/market/${id}`);
    }
    return json(res, 200, { ...result, marketId: id, message: liked ? '已点赞。' : '已取消点赞。' });
  };
  const marketSnapshot = row => {
    const pending = row.pending_status != null;
    return { status: row.status, pendingStatus: row.pending_status,
      name: pending ? row.pending_name : row.name, description: pending ? row.pending_description : row.description,
      tags: pending ? row.pending_tags : row.tags, hash: pending ? row.pending_hash : row.hash,
      supportedDevices: JSON.stringify(storedSupportedDevices(pending ? row.pending_supported_devices || row.supported_devices : row.supported_devices)) };
  };
  const sameMarketSnapshot = (row, snapshot) => {
    if (!row) return false;
    const current = marketSnapshot(row);
    return Object.keys(snapshot).every(key => current[key] === snapshot[key]);
  };
  const reviewContentHash = snapshot => {
    const parts = [snapshot.name, snapshot.description, snapshot.tags, snapshot.hash];
    // Preserve lookup of historical Pro-only reviews.
    if (snapshot.supportedDevices && snapshot.supportedDevices !== '["pro"]') parts.push(snapshot.supportedDevices);
    return hash(JSON.stringify(parts));
  };
  const getMarketReview = row => ctx.db.prepare(`SELECT decision,reason FROM ${reviews} WHERE script_id=? AND content_hash=? ORDER BY id DESC LIMIT 1`).get(row.id, reviewContentHash(marketSnapshot(row))) || null;
  const marketState = (row, mine = false) => {
    const pending = mine && (row.pending_status === 'pending' || row.pending_status === 'rejected');
    const status = pending ? row.pending_status : row.status;
    const labels = { pending: '待审核', published: '已发布', rejected: '已拒绝', draft: '草稿' };
    const statusText = pending && row.status === 'published'
      ? (status === 'pending' ? '更新待审核，旧版仍已发布' : '更新被拒绝，旧版仍已发布')
      : labels[status] || '状态未知';
    const review = mine && status === 'rejected' ? getMarketReview(row) : null;
    return { status, publishedStatus: row.status, pendingStatus: mine ? row.pending_status : null, statusText,
      ...(mine ? { review: review?.decision === 'reject' ? review : null, revision: reviewContentHash(marketSnapshot(row)) } : {}) };
  };
  const applyMarketDecision = (marketId, decision, snapshot) => ctx.db.transaction(() => {
    const row = ctx.db.prepare(`SELECT * FROM ${marketScripts} WHERE id=?`).get(marketId);
    if (!row) return null;
    if (snapshot && !sameMarketSnapshot(row, snapshot)) return null;
    if (row.pending_status === 'pending' || row.pending_status === 'rejected') {
      if (decision === 'approve') {
        ctx.db.prepare(`UPDATE ${marketScripts} SET supported_devices=COALESCE(pending_supported_devices,supported_devices),name=pending_name,description=pending_description,tags=pending_tags,source=pending_source,hash=pending_hash,checksum=pending_checksum,status='published',pending_name=NULL,pending_description=NULL,pending_tags=NULL,pending_source=NULL,pending_hash=NULL,pending_checksum=NULL,pending_supported_devices=NULL,pending_status=NULL,updated_at=datetime('now') WHERE id=?`).run(marketId);
      } else {
        ctx.db.prepare(`UPDATE ${marketScripts} SET pending_status='rejected',updated_at=datetime('now') WHERE id=?`).run(marketId);
      }
    } else {
      ctx.db.prepare(`UPDATE ${marketScripts} SET status=?,updated_at=datetime('now') WHERE id=?`).run(decision === 'approve' ? 'published' : 'rejected', marketId);
    }
    return ctx.db.prepare(`SELECT status,pending_status FROM ${marketScripts} WHERE id=?`).get(marketId);
  })();
  const llmReview = async (scriptId) => {
    if (closed) return null;
    const url = String(ctx.config.get('llmApiUrl') || ''); const key = String(ctx.config.get('llmApiKey') || ''); const model = String(ctx.config.get('llmModel') || '');
    const moderationPrompt = String(ctx.config.get('llmModerationPrompt') || DEFAULT_MARKET_MODERATION_PROMPT).trim() || DEFAULT_MARKET_MODERATION_PROMPT;
    if (!url || !key || !model || typeof fetch !== 'function') return null;
    const stored = ctx.db.prepare(`SELECT * FROM ${marketScripts} WHERE id=?`).get(scriptId);
    if (!stored) return null;
    const snapshot = marketSnapshot(stored);
    const row = { ...snapshot, source: stored.pending_status != null ? stored.pending_source : stored.source };
    let timeout = null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    try {
      if (controller) reviewControllers.add(controller);
      timeout = controller ? setTimeout(() => controller.abort(), getPositiveInteger('llmRequestTimeoutMs', 90_000, 300_000)) : null;
      const response = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: controller ? controller.signal : undefined, body: JSON.stringify({ model, temperature: 0, thinking: { type: 'disabled' }, messages: [{ role: 'system', content: `${moderationPrompt}\n\n当前所有 .js 脚本都具有 console、ui、dialog、script、system；文件名和旧执行类型不决定能力，合法混用日志与 UI 不属于模式错误。\n\n只返回 JSON，不要使用 Markdown：{"decision":"approve|reject","reason":"简短说明"}` }, { role: 'user', content: `Name: ${row.name}\nDescription: ${row.description}\nSource:\n${row.source}` }] }) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json(); const content = String(payload?.choices?.[0]?.message?.content || ''); const parsed = JSON.parse(content.replace(/^```json\s*|\s*```$/g, ''));
      if (closed) return null;
      if (!sameMarketSnapshot(ctx.db.prepare(`SELECT * FROM ${marketScripts} WHERE id=?`).get(scriptId), snapshot)) return null;
      if (parsed.decision !== 'approve' && parsed.decision !== 'reject') throw new Error('Invalid moderation decision');
      const decision = parsed.decision; const reason = String(parsed.reason || '').slice(0, 1000);
      ctx.db.prepare(`INSERT INTO ${reviews} (script_id,model,decision,reason,content_hash) VALUES (?, ?, ?, ?, ?)`).run(scriptId, model, decision, reason, reviewContentHash(snapshot));
      return { decision, reason, snapshot };
    } catch (error) { if (!closed) ctx.logger.warn({ scriptId, error: error.message }, 'LLM moderation failed; leaving script pending'); return null; }
    finally { if (timeout) clearTimeout(timeout); if (controller) reviewControllers.delete(controller); }
  };
  const reviewAndApply = async (scriptId) => {
    const review = await llmReview(scriptId);
    return !closed && review && applyMarketDecision(scriptId, review.decision, review.snapshot) ? review : null;
  };
  const submitMarket = async (req, res, user, browserForm = false) => {
    const llmModeration = ctx.config.get('marketModerationMode') === 'llm';
    if (llmModeration && !consume(`market-review:${user.id}`, 6, 60_000)) return json(res, 429, { error: 'rate_limited', message: '提交审核过于频繁，请稍后重试。' });
    const source = sourceFromBody(req.body);
    const rawMarketId = req.body?.marketId;
    const hasMarketId = rawMarketId != null && !(typeof rawMarketId === 'string' && !rawMarketId.trim());
    if (hasMarketId && typeof rawMarketId !== 'string' && typeof rawMarketId !== 'number') {
      return json(res, 400, { error: 'invalid_market_id', message: '市场脚本 ID 无效。' });
    }
    const marketId = hasMarketId ? Number(rawMarketId) : 0;
    if (!Number.isSafeInteger(marketId) || marketId < 0) {
      return json(res, 400, { error: 'invalid_market_id', message: '市场脚本 ID 无效。' });
    }
    const marketName = String(req.body?.marketName || '').trim().slice(0, 124);
    const marketDescription = String(req.body?.marketDescription || '').trim().slice(0, 1000);
    let supportedDevices;
    try { supportedDevices = normalizeSupportedDevices(req.body?.supportedDevices); }
    catch (_) { return json(res, 400, { error: 'invalid_supported_devices', message: '适配设备可选 Pro、RW 和 Band10，支持多选。' }); }
    if (!marketName) return json(res, 400, { error: 'name_required', message: '请填写市场名称。' });
    if (!marketDescription) return json(res, 400, { error: 'description_required', message: '请填写市场说明。' });
    if (!source || (MAX_SOURCE > 0 && Buffer.byteLength(source, 'utf8') > MAX_SOURCE)) return json(res, 400, { error: 'invalid_script', message: '代码为空或大小不符合要求。' });
    if (!validJavaScript(source)) return json(res, 400, { error: 'invalid_javascript', message: '代码存在 JavaScript 语法错误。' });
    const marketTags = JSON.stringify((Array.isArray(req.body?.marketTags) ? req.body.marketTags : String(req.body?.marketTags || '').split(',')).map(tag => String(tag).trim()).filter(Boolean));
    let submittedId;
    if (marketId) {
      const existing = ctx.db.prepare(`SELECT supported_devices,pending_supported_devices,pending_status FROM ${marketScripts} WHERE id=? AND owner_user_id=?`).get(marketId, user.id);
      if (!existing) return json(res, 404, { error: 'not_found', message: '市场脚本不存在或无权编辑。' });
      const priorDevices = storedSupportedDevices(existing.pending_status ? existing.pending_supported_devices || existing.supported_devices : existing.supported_devices);
      if (!browserForm && req.body?.supportedDevicesVersion !== 2 && priorDevices.includes('band10') && !supportedDevices.includes('band10')) {
        // Older editors discard labels they cannot display when resubmitting.
        supportedDevices.push('band10');
      }
      ctx.db.prepare(`UPDATE ${marketScripts} SET pending_name=?,pending_description=?,pending_tags=?,pending_source=?,pending_hash=?,pending_checksum=?,pending_supported_devices=?,pending_status='pending',updated_at=datetime('now') WHERE id=?`).run(marketName, marketDescription, marketTags, source, hash(source), checksum(source), JSON.stringify(supportedDevices), marketId);
      submittedId = marketId;
    } else {
      const inserted = ctx.db.prepare(`INSERT INTO ${marketScripts} (owner_user_id,name,description,tags,source,hash,checksum,supported_devices,status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`).run(user.id,marketName,marketDescription,marketTags,source,hash(source),checksum(source),JSON.stringify(supportedDevices));
      submittedId = inserted.lastInsertRowid;
    }
    log(user.id, 'market.submit', String(submittedId));
    let review = null;
    if (llmModeration) {
      if (browserForm || resolveClientCompatibility(req.query?.jslabVersion).backgroundMarketReview) {
        // llmReview captures this revision before its first await.
        reviewAndApply(submittedId).catch(error => {
          if (!closed) ctx.logger.warn({ scriptId: submittedId, error: error.message }, 'Background market moderation failed; leaving script pending');
        });
      } else {
        review = await reviewAndApply(submittedId);
      }
    }
    const current = ctx.db.prepare(`SELECT * FROM ${marketScripts} WHERE id=?`).get(submittedId);
    if (!current) return json(res, 404, { error: 'not_found' });
    const state = marketState(current, true);
    if (browserForm && req.body?._csrf && !wantsJson(req)) return res.redirect('/jslab-cloud/workspace/market?tab=mine');
    return json(res, 200, { ...state, marketId: submittedId,
      review: state.review || (review && { decision: review.decision, reason: review.reason }), message: '市场脚本已提交审核。' });
  };
  const listMarket = (req, res, userOverride, allowPaging = false) => {
    const query = `%${String(req.query?.q || '').trim()}%`;
    const mine = req.query?.mine === '1';
    if (mine && !userOverride) return json(res, 401, { error: 'device_auth_required' });
    res.setHeader('Cache-Control', 'no-store');
    const limitValue = allowPaging ? req.query?.limit : undefined;
    const cursorValue = allowPaging ? req.query?.cursor : undefined;
    const paginated = limitValue !== undefined || cursorValue !== undefined;
    const legacyDeviceRequest = allowPaging && !paginated;
    const limit = limitValue === undefined ? MARKET_PAGE_LIMIT : Number(limitValue);
    const cursor = cursorValue === undefined ? null : decodeMarketCursor(cursorValue);
    if ((limitValue !== undefined && typeof limitValue !== 'string') ||
      !Number.isInteger(limit) || limit < 1 || limit > MARKET_PAGE_LIMIT ||
      (cursorValue !== undefined && !cursor)) {
      return json(res, 400, { error: 'invalid_market_pagination', message: '市场分页参数无效。' });
    }
    const order = mine || paginated ? 'updated_at DESC,id DESC' : 'updated_at DESC';
    const window = `${cursor ? ' AND (updated_at,id) < (?,?)' : ''} ORDER BY ${order}${legacyDeviceRequest ? '' : ' LIMIT ?'}`;
    const bounds = legacyDeviceRequest ? [] : [...(cursor || []), limit + (paginated ? 1 : 0)];
    const rows = mine
      ? ctx.db.prepare(`SELECT id,owner_user_id,name,description,tags,hash,status,pending_name,pending_description,pending_tags,pending_hash,supported_devices,pending_supported_devices,pending_status,updated_at FROM ${marketScripts} WHERE owner_user_id=? AND (status!='draft' OR pending_status IS NOT NULL) AND (COALESCE(pending_name,name) LIKE ? OR COALESCE(pending_description,description) LIKE ? OR COALESCE(pending_tags,tags) LIKE ?)${window}`).all(userOverride.id, query, query, query, ...bounds)
      : ctx.db.prepare(`SELECT id,owner_user_id,name,description,tags,status,pending_name,pending_description,pending_tags,supported_devices,pending_supported_devices,pending_status,updated_at FROM ${marketScripts} WHERE status='published' AND (name LIKE ? OR description LIKE ? OR tags LIKE ?)${window}`).all(query, query, query, ...bounds);
    let nextCursor = null;
    if (paginated && rows.length > limit) {
      rows.pop();
      const last = rows.at(-1);
      nextCursor = Buffer.from(JSON.stringify([last.updated_at, last.id])).toString('base64url');
    }
    const scripts = rows.map((row) => {
      const author = ctx.users.get(row.owner_user_id);
      const pending = mine && (row.pending_status === 'pending' || row.pending_status === 'rejected');
      const name = pending ? row.pending_name || row.name : row.name;
      const description = pending ? row.pending_description || row.description : row.description;
      const tags = pending ? row.pending_tags || row.tags : row.tags;
      return { id: row.id, name, description, tags, updated_at: row.updated_at,
        ...marketEngagement(row.id, userOverride),
        ...marketState(row, mine),
        supportedDevices: storedSupportedDevices(pending ? row.pending_supported_devices || row.supported_devices : row.supported_devices),
        authorName: author?.display_name || author?.username || `用户 ${row.owner_user_id}` };
    });
    return json(res, 200, paginated ? { scripts, nextCursor } : { scripts });
  };
  const getMarketSource = (req, res, userOverride) => {
    const mine = req.query?.mine === '1';
    if (mine && !userOverride) return json(res, 401, { error: 'device_auth_required' });
    res.setHeader('Cache-Control', 'no-store');
    const row = mine
      ? ctx.db.prepare(`SELECT * FROM ${marketScripts} WHERE id=? AND owner_user_id=? AND (status!='draft' OR pending_status IS NOT NULL)`).get(Number(req.params.id), userOverride.id)
      : ctx.db.prepare(`SELECT id,owner_user_id,name,description,tags,source,hash,checksum,updated_at,status,pending_status,supported_devices FROM ${marketScripts} WHERE id=? AND status='published'`).get(Number(req.params.id));
    if (!row) return json(res, 404, { error: 'not_found' });
    const pending = mine && (row.pending_status === 'pending' || row.pending_status === 'rejected');
    const source = pending ? row.pending_source : row.source;
    const name = pending ? row.pending_name || row.name : row.name;
    const description = pending ? row.pending_description || row.description : row.description;
    if (typeof source !== 'string') return json(res, 404, { error: 'not_found' });
    const author = ctx.users.get(row.owner_user_id);
    return json(res, 200, { script: { id: row.id, owner_user_id: row.owner_user_id, name, description,
      ...marketEngagement(row.id, userOverride),
      tags: pending ? row.pending_tags || row.tags : row.tags, source,
      supportedDevices: storedSupportedDevices(pending ? row.pending_supported_devices || row.supported_devices : row.supported_devices),
      hash: pending ? row.pending_hash || hash(source) : row.hash,
      checksum: pending ? row.pending_checksum || checksum(source) : row.checksum,
      updated_at: row.updated_at, ...marketState(row, mine),
      authorName: author?.display_name || author?.username || `用户 ${row.owner_user_id}`, filename: scriptFilename(name) } });
  };
  const deleteMarket = (req, res, userOverride) => {
    if (!userOverride) return json(res, 401, { error: 'device_auth_required' });
    const marketId = Number(req.params?.id);
    if (!Number.isSafeInteger(marketId) || marketId <= 0) return json(res, 404, { error: 'not_found' });
    const deleted = ctx.db.transaction(() => {
      const row = ctx.db.prepare(`SELECT id FROM ${marketScripts} WHERE id=? AND owner_user_id=?`).get(marketId, userOverride.id);
      if (!row) return false;
      ctx.db.prepare(`DELETE FROM ${marketScripts} WHERE id=?`).run(row.id);
      return true;
    })();
    if (!deleted) return json(res, 404, { error: 'not_found', message: '市场脚本不存在或无权删除。' });
    log(userOverride.id, 'market.delete', String(marketId));
    return json(res, 200, { deleted: true, marketId });
  };
  const reportMarket = (req, res, userOverride) => {
    const user = userOverride || currentUser(req);
    if (!user) return json(res, 401, { error: 'auth_required' });
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (!reason) return json(res, 400, { error: 'reason_required' });
    const row = ctx.db.prepare(`SELECT id FROM ${marketScripts} WHERE id=? AND status='published'`).get(Number(req.params.id));
    if (!row) return json(res, 404, { error: 'not_found' });
    if (!consume(`market-report:${user.id}:${row.id}`, 3, 60_000)) return json(res, 429, { error: 'rate_limited' });
    ctx.db.prepare(`INSERT INTO ${reports} (script_id,user_id,reason) VALUES (?, ?, ?)`).run(row.id, user.id, reason);
    log(user.id, 'market.report', String(row.id));
    if (req.body?._csrf && !wantsJson(req)) return res.redirect(`/jslab-cloud/workspace/market/${row.id}`);
    return json(res, 200, { reported: true, message: '举报已提交。' });
  };
  // Report handling targets the published content, even when an update is awaiting review.
  const reportSnapshot = row => hash(JSON.stringify([marketSnapshot(row), row.name, row.description, row.tags, row.hash, row.supported_devices]));
  const resolveMarketReport = (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).send('未找到举报记录。');
    const action = req.body?.action;
    if (!['dismiss', 'takedown'].includes(action)) return res.status(400).send('请选择有效的举报处理方式。');
    const admin = currentUser(req);
    const result = ctx.db.transaction(() => {
      const report = ctx.db.prepare(`SELECT * FROM ${reports} WHERE id=?`).get(id);
      if (!report) return { status: 404, message: '未找到举报记录。' };
      if (report.status !== 'pending') return { status: 409, message: '此举报已处理，请返回列表查看结果。' };
      if (action === 'takedown') {
        const row = ctx.db.prepare(`SELECT * FROM ${marketScripts} WHERE id=?`).get(report.script_id);
        if (!row || row.status !== 'published' || req.body?.report_snapshot !== reportSnapshot(row)) {
          return { status: 409, message: '脚本内容或状态已更新，请刷新页面后重新处理。' };
        }
        // Reject the publication and its candidate together; late AI results no longer match their snapshot.
        ctx.db.prepare(`UPDATE ${marketScripts} SET status='rejected',pending_status=CASE WHEN pending_status IS NOT NULL THEN 'rejected' END,updated_at=datetime('now') WHERE id=?`).run(row.id);
      }
      ctx.db.prepare(`UPDATE ${reports} SET status=?,resolved_by=?,resolved_at=datetime('now') WHERE id=?`).run(action === 'takedown' ? 'taken_down' : 'dismissed', admin.id, id);
      log(admin.id, 'market.report.resolve', `${id}:${action}:script=${report.script_id}`);
      return null;
    })();
    if (result) return res.status(result.status).send(result.message);
    return res.redirect('/admin/jslab-cloud#market-reports');
  };
  return { close, marketSnapshot, reviewContentHash, getMarketReview, marketState, marketEngagement, recordMarketDownload, downloadMarket, likeMarket, applyMarketDecision, submitMarket, listMarket, getMarketSource, deleteMarket, reportMarket, reportSnapshot, resolveMarketReport };
}

module.exports = { createMarketService };
