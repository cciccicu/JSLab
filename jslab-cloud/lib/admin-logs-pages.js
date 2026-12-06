'use strict';

function registerAdminLogsPage(state, services) {
  const {
    ctx, scripts, marketScripts, devices, pairings, audit, reviews, entitlements,
    activationCodes, aiUsage, aiReservations,
    escapeHtml, formatCredit, assetsVersion
  } = state;
  const { marketSnapshot } = services.market;
  const marketDownloads = ctx.db.table('market_downloads');
  const marketLikes = ctx.db.table('market_likes');
  const rpkBuilds = ctx.db.table('rpk_builds');

  const userName = (userId) => {
    if (!userId) return '系统 / 匿名';
    const user = ctx.users.get(userId);
    return user?.display_name || user?.username || `用户 #${userId}`;
  };

  const statusLabels = {
    published: '<span class="badge text-bg-success">已发布</span>',
    pending: '<span class="badge text-bg-warning">待审核</span>',
    rejected: '<span class="badge text-bg-danger">已拒绝</span>',
    draft: '<span class="badge text-bg-secondary">草稿</span>'
  };

  const reservationLabels = {
    reserved: '<span class="badge text-bg-warning">预扣中</span>',
    settled: '<span class="badge text-bg-success">已结算</span>',
    refunded: '<span class="badge text-bg-secondary">已退款</span>'
  };

  const modeLabels = { create: '新建', rewrite: '改写' };

  const tabs = [
    { key: 'market', label: '市场作品' },
    { key: 'reviews', label: 'LLM 审核日志' },
    { key: 'ai', label: 'LLM 代码生成' },
    { key: 'billing', label: '预扣与打包' },
    { key: 'accounts', label: '账户与设备' },
    { key: 'audit', label: '系统审计' }
  ];
  const validTabKeys = new Set(tabs.map((item) => item.key));

  const renderMarketTab = (filter) => {
    const whereByFilter = {
      published: "WHERE m.status = 'published'",
      pending: "WHERE m.status = 'pending' OR m.pending_status = 'pending'",
      rejected: "WHERE m.status = 'rejected' OR m.pending_status = 'rejected'",
      pending_update: 'WHERE m.pending_status IS NOT NULL'
    };
    const whereClause = whereByFilter[filter] || '';

    const allScripts = ctx.db.prepare(`
      SELECT m.*,
        COALESCE(d.download_count, 0) AS download_count,
        (SELECT COUNT(*) FROM ${marketLikes} l WHERE l.script_id = m.id) AS like_count,
        (SELECT decision FROM ${reviews} r WHERE r.script_id = m.id ORDER BY r.id DESC LIMIT 1) AS last_decision,
        (SELECT model FROM ${reviews} r WHERE r.script_id = m.id ORDER BY r.id DESC LIMIT 1) AS last_model,
        (SELECT reason FROM ${reviews} r WHERE r.script_id = m.id ORDER BY r.id DESC LIMIT 1) AS last_reason,
        (SELECT created_at FROM ${reviews} r WHERE r.script_id = m.id ORDER BY r.id DESC LIMIT 1) AS last_reviewed_at
      FROM ${marketScripts} m
      LEFT JOIN ${marketDownloads} d ON d.script_id = m.id
      ${whereClause}
      ORDER BY m.updated_at DESC, m.id DESC
      LIMIT 100
    `).all();

    const filterLink = (key, label) => {
      const active = filter === key ? 'btn-primary' : 'btn-outline-secondary';
      return `<a class="btn btn-sm ${active}" href="/admin/jslab-cloud/logs?tab=market&status=${key}">${label}</a>`;
    };

    const scriptRows = allScripts.map((row) => {
      const snapshot = marketSnapshot(row);
      const pendingBadge = row.pending_status
        ? `<span class="ms-1">${statusLabels[row.pending_status] || escapeHtml(row.pending_status)}<small class="text-body-secondary">（更新）</small></span>`
        : '';
      const llmText = row.last_decision
        ? `<div>
             <span class="badge text-bg-${row.last_decision === 'approve' ? 'success' : 'danger'}">${row.last_decision === 'approve' ? '通过' : '拒绝'}</span>
             <small class="text-body-secondary font-monospace ms-1">${escapeHtml(row.last_model || '')}</small>
             ${row.last_reviewed_at ? `<small class="text-body-secondary ms-1">${escapeHtml(row.last_reviewed_at)}</small>` : ''}
           </div>
           ${row.last_reason ? `<div class="small text-break mt-1">${escapeHtml(row.last_reason)}</div>` : ''}`
        : '<span class="text-body-secondary">—</span>';
      return `
        <tr>
          <td>
            <a href="/admin/jslab-cloud/scripts/${row.id}"><strong>${escapeHtml(snapshot.name)}</strong></a>
            <small class="d-block text-body-secondary">#${row.id} · ${escapeHtml(userName(row.owner_user_id))}</small>
          </td>
          <td>${statusLabels[row.status] || escapeHtml(row.status)}${pendingBadge}</td>
          <td>${llmText}</td>
          <td class="text-end">${row.download_count} / ${row.like_count}</td>
          <td class="small text-body-secondary">${escapeHtml(row.updated_at)}</td>
        </tr>`;
    }).join('');

    return `
      <div class="card jslab-cloud-admin-section" id="all-market">
        <div class="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div>
            <h3 class="h5 mb-0">全部市场作品状态</h3>
            <p class="small text-body-secondary mb-0">按状态筛选最近 100 条作品，直接展示最新 LLM 审核结论与输出理由。</p>
          </div>
          <div class="d-flex flex-wrap gap-1">
            ${filterLink('all', '全部')}
            ${filterLink('published', '已发布')}
            ${filterLink('pending', '待审核')}
            ${filterLink('rejected', '已拒绝')}
            ${filterLink('pending_update', '待审更新')}
          </div>
        </div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0">
            <thead><tr><th>作品 / 作者</th><th>当前状态</th><th>最近 LLM 审核输出</th><th class="text-end">下载 / 点赞</th><th>更新时间</th></tr></thead>
            <tbody>${scriptRows || '<tr><td colspan="5" class="text-body-secondary">当前筛选下暂无市场作品。</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
  };

  const renderReviewsTab = () => {
    const reviewLogs = ctx.db.prepare(`
      SELECT r.*, m.name AS script_name
      FROM ${reviews} r
      LEFT JOIN ${marketScripts} m ON m.id = r.script_id
      ORDER BY r.id DESC
      LIMIT 50
    `).all();

    const reviewRows = reviewLogs.map((row) => `
      <tr>
        <td class="small text-body-secondary">${escapeHtml(row.created_at)}</td>
        <td><a href="/admin/jslab-cloud/scripts/${row.script_id}">${escapeHtml(row.script_name || `脚本 #${row.script_id}`)}</a></td>
        <td class="small font-monospace">${escapeHtml(row.model)}</td>
        <td><span class="badge text-bg-${row.decision === 'approve' ? 'success' : 'danger'}">${row.decision === 'approve' ? '通过' : '拒绝'}</span></td>
        <td class="small text-break">${escapeHtml(row.reason)}</td>
      </tr>`).join('');

    return `
      <div class="card jslab-cloud-admin-section" id="review-logs">
        <div class="card-header">
          <h3 class="h5 mb-0">LLM 市场审核日志</h3>
          <p class="small text-body-secondary mb-0">最近 50 条自动化审核决策与理由。</p>
        </div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0">
            <thead><tr><th>时间</th><th>作品</th><th>审核模型</th><th>结论</th><th>审核理由</th></tr></thead>
            <tbody>${reviewRows || '<tr><td colspan="5" class="text-body-secondary">暂无 LLM 审核记录。</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
  };

  const renderAiTab = () => {
    const aiLogs = ctx.db.prepare(`
      SELECT u.*, d.name AS device_name
      FROM ${aiUsage} u
      LEFT JOIN ${devices} d ON d.id = u.device_id
      ORDER BY u.id DESC
      LIMIT 50
    `).all();

    const aiRows = aiLogs.map((row) => `
      <tr>
        <td class="small text-body-secondary">${escapeHtml(row.created_at)}</td>
        <td>${escapeHtml(userName(row.user_id))}<small class="d-block text-body-secondary">${escapeHtml(row.device_name || (row.device_id ? `设备 #${row.device_id}` : '未知设备'))}</small></td>
        <td>
          <strong>${escapeHtml(row.script_name || '未记录文件名')}</strong>
          <small class="d-block text-body-secondary">${escapeHtml(modeLabels[row.mode] || row.mode)}${row.prompt_version ? ` · v${row.prompt_version}` : ''}</small>
        </td>
        <td class="small font-monospace">${escapeHtml(row.model)}</td>
        <td class="text-end small">${Number(row.input_tokens).toLocaleString()} / ${Number(row.output_tokens).toLocaleString()} / <strong>${Number(row.total_tokens).toLocaleString()}</strong></td>
        <td class="text-end">¥${formatCredit(row.charged_cents)}</td>
        <td class="text-end"><a class="btn btn-sm btn-outline-primary" href="/admin/jslab-cloud/ai-logs/${row.id}">查看内容</a></td>
      </tr>`).join('');

    return `
      <div class="card jslab-cloud-admin-section" id="ai-logs">
        <div class="card-header">
          <h3 class="h5 mb-0">LLM 代码生成日志</h3>
          <p class="small text-body-secondary mb-0">最近 50 次 AI 生成/改写计费记录（输入 / 输出 / 总 Token），点击查看完整提示词与返回代码。</p>
        </div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0">
            <thead><tr><th>时间</th><th>用户 / 设备</th><th>脚本 / 模式</th><th>模型</th><th class="text-end">Token（入/出/总）</th><th class="text-end">费用</th><th><span class="visually-hidden">详情</span></th></tr></thead>
            <tbody>${aiRows || '<tr><td colspan="7" class="text-body-secondary">暂无 AI 代码生成记录。</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
  };

  const renderBillingTab = () => {
    const reservationSummary = ctx.db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'reserved' THEN 1 ELSE 0 END), 0) AS reserved_cnt,
        COALESCE(SUM(CASE WHEN status = 'settled' THEN 1 ELSE 0 END), 0) AS settled_cnt,
        COALESCE(SUM(CASE WHEN status = 'refunded' THEN 1 ELSE 0 END), 0) AS refunded_cnt
      FROM ${aiReservations}
    `).get();

    const reservationLogs = ctx.db.prepare(`
      SELECT * FROM ${aiReservations} ORDER BY id DESC LIMIT 30
    `).all();

    const rpkLogs = ctx.db.prepare(`
      SELECT * FROM ${rpkBuilds} ORDER BY created_at DESC LIMIT 30
    `).all();

    const reservationRows = reservationLogs.map((row) => `
      <tr>
        <td class="small text-body-secondary">${escapeHtml(row.created_at)}</td>
        <td>${escapeHtml(userName(row.user_id))}</td>
        <td class="text-end">¥${formatCredit(row.reserved_cents)}</td>
        <td>${reservationLabels[row.status] || escapeHtml(row.status)}</td>
        <td class="small text-body-secondary">${escapeHtml(row.settled_at || '—')}</td>
      </tr>`).join('');

    const rpkRows = rpkLogs.map((row) => `
      <tr>
        <td class="small text-body-secondary">${escapeHtml(row.created_at)}</td>
        <td>${escapeHtml(userName(row.user_id))}</td>
        <td class="small font-monospace">${escapeHtml(row.request_id)}</td>
        <td class="text-end">¥${formatCredit(row.charged_cents)}</td>
      </tr>`).join('');

    return `
      <div class="row g-3 mb-3">
        <div class="col-md-6">
          <div class="card h-100" id="ai-reservations">
            <div class="card-header">
              <h3 class="h6 mb-0">AI 额度预扣与结算（预扣中 ${reservationSummary.reserved_cnt} · 已结算 ${reservationSummary.settled_cnt} · 已退款 ${reservationSummary.refunded_cnt}）</h3>
            </div>
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0">
                <thead><tr><th>时间</th><th>用户</th><th class="text-end">预扣</th><th>状态</th><th>结算时间</th></tr></thead>
                <tbody>${reservationRows || '<tr><td colspan="5" class="text-body-secondary">暂无预扣记录。</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="col-md-6">
          <div class="card h-100" id="rpk-logs">
            <div class="card-header">
              <h3 class="h6 mb-0">独立 RPK 打包日志（最近 30 条）</h3>
            </div>
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0">
                <thead><tr><th>时间</th><th>用户</th><th>请求 ID</th><th class="text-end">费用</th></tr></thead>
                <tbody>${rpkRows || '<tr><td colspan="4" class="text-body-secondary">暂无 RPK 打包记录。</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>`;
  };

  const renderAccountsTab = () => {
    const entitlementRows = ctx.db.prepare(`
      SELECT e.*,
        (SELECT COUNT(*) FROM ${scripts} s WHERE s.user_id = e.user_id) AS script_count
      FROM ${entitlements} e
      ORDER BY e.updated_at DESC
      LIMIT 50
    `).all();

    const deviceRows = ctx.db.prepare(`
      SELECT * FROM ${devices} ORDER BY COALESCE(last_used_at, created_at) DESC, id DESC LIMIT 50
    `).all();

    const codeBatches = ctx.db.prepare(`
      SELECT batch_id, credit_cents,
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN redeemed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS redeemed,
        MIN(created_at) AS created_at
      FROM ${activationCodes}
      GROUP BY batch_id, credit_cents
      ORDER BY created_at DESC
      LIMIT 30
    `).all();

    const pairingRows = ctx.db.prepare(`
      SELECT device_name, user_id, claimed_at, used_at, expires_at, created_at
      FROM ${pairings}
      ORDER BY created_at DESC
      LIMIT 20
    `).all();

    const entitlementItems = entitlementRows.map((row) => `
      <tr>
        <td>${escapeHtml(userName(row.user_id))}</td>
        <td>${row.cloud_enabled ? '<span class="badge text-bg-success">云空间</span>' : ''}${row.ai_enabled ? ' <span class="badge text-bg-primary">AI</span>' : ''}${!row.cloud_enabled && !row.ai_enabled ? '<span class="text-body-secondary">未激活</span>' : ''}</td>
        <td class="text-end">¥${formatCredit(row.ai_credit_cents)}</td>
        <td class="text-end">${row.script_count}</td>
        <td class="small text-body-secondary">${escapeHtml(row.activated_at || '—')}</td>
      </tr>`).join('');

    const deviceItems = deviceRows.map((row) => `
      <tr>
        <td><strong>${escapeHtml(row.name)}</strong><small class="d-block text-body-secondary">${escapeHtml(userName(row.user_id))}</small></td>
        <td>${row.revoked_at ? '<span class="badge text-bg-secondary">已撤销</span>' : '<span class="badge text-bg-success">有效</span>'}</td>
        <td class="small text-body-secondary">${escapeHtml(row.last_used_at || '尚未使用')}</td>
        <td class="small text-body-secondary">${escapeHtml(row.created_at)}</td>
      </tr>`).join('');

    const batchItems = codeBatches.map((row) => `
      <tr>
        <td class="small font-monospace">${escapeHtml(row.batch_id)}</td>
        <td class="text-end">¥${formatCredit(row.credit_cents)}</td>
        <td class="text-end">${row.redeemed} / ${row.total}</td>
        <td class="small text-body-secondary">${escapeHtml(row.created_at)}</td>
      </tr>`).join('');

    const pairingItems = pairingRows.map((row) => {
      const stateBadge = row.used_at
        ? '<span class="badge text-bg-success">已完成</span>'
        : row.claimed_at
          ? '<span class="badge text-bg-primary">已认领</span>'
          : '<span class="badge text-bg-secondary">待扫码</span>';
      return `
        <tr>
          <td>${escapeHtml(row.device_name)}<small class="d-block text-body-secondary">${escapeHtml(userName(row.user_id))}</small></td>
          <td>${stateBadge}</td>
          <td class="small text-body-secondary">${escapeHtml(row.expires_at)}</td>
        </tr>`;
    }).join('');

    return `
      <div class="row g-3 mb-3">
        <div class="col-md-6">
          <div class="card h-100" id="entitlements">
            <div class="card-header"><h3 class="h6 mb-0">账户权益与云脚本（最近 50 位）</h3></div>
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0">
                <thead><tr><th>用户</th><th>权益</th><th class="text-end">余额</th><th class="text-end">云脚本</th><th>激活时间</th></tr></thead>
                <tbody>${entitlementItems || '<tr><td colspan="5" class="text-body-secondary">暂无账户记录。</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="col-md-6">
          <div class="card h-100" id="devices">
            <div class="card-header"><h3 class="h6 mb-0">已配对设备（最近 50 台）</h3></div>
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0">
                <thead><tr><th>设备 / 用户</th><th>状态</th><th>最近活跃</th><th>配对时间</th></tr></thead>
                <tbody>${deviceItems || '<tr><td colspan="4" class="text-body-secondary">暂无配对设备。</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="col-md-6">
          <div class="card h-100" id="activation-batches">
            <div class="card-header"><h3 class="h6 mb-0">激活码批次（最近 30 批）</h3></div>
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0">
                <thead><tr><th>批次号</th><th class="text-end">面额</th><th class="text-end">已兑 / 总数</th><th>生成时间</th></tr></thead>
                <tbody>${batchItems || '<tr><td colspan="4" class="text-body-secondary">暂无激活码批次。</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="col-md-6">
          <div class="card h-100" id="pairings">
            <div class="card-header"><h3 class="h6 mb-0">最近设备配对请求（20 条）</h3></div>
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0">
                <thead><tr><th>设备 / 用户</th><th>状态</th><th>过期时间</th></tr></thead>
                <tbody>${pairingItems || '<tr><td colspan="3" class="text-body-secondary">暂无配对记录。</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>`;
  };

  const renderAuditTab = () => {
    const auditLogs = ctx.db.prepare(`
      SELECT * FROM ${audit} ORDER BY id DESC LIMIT 50
    `).all();

    const auditRows = auditLogs.map((row) => `
      <tr>
        <td class="small text-body-secondary">${escapeHtml(row.created_at)}</td>
        <td>${escapeHtml(userName(row.user_id))}</td>
        <td class="small font-monospace">${escapeHtml(row.action)}</td>
        <td class="small text-break">${escapeHtml(row.detail || '—')}</td>
      </tr>`).join('');

    return `
      <div class="card jslab-cloud-admin-section" id="audit-logs">
        <div class="card-header">
          <h3 class="h5 mb-0">系统操作审计日志</h3>
          <p class="small text-body-secondary mb-0">最近 50 条关键管理与设备事件记录。</p>
        </div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0">
            <thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>详情</th></tr></thead>
            <tbody>${auditRows || '<tr><td colspan="4" class="text-body-secondary">暂无审计记录。</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
  };

  ctx.routes.admin.get('/logs', ctx.users.requireAdmin, (req, res) => {
    const requestedTab = String(req.query?.tab || 'market');
    const activeTab = validTabKeys.has(requestedTab) ? requestedTab : 'market';
    const filter = String(req.query?.status || 'all');

    const tabNav = tabs.map((item) => {
      const active = item.key === activeTab ? ' active' : '';
      return `<li class="nav-item" role="presentation"><a class="nav-link${active}" href="/admin/jslab-cloud/logs?tab=${item.key}" role="tab" aria-selected="${item.key === activeTab}">${item.label}</a></li>`;
    }).join('');

    let panelHtml = '';
    if (activeTab === 'market') panelHtml = renderMarketTab(filter);
    else if (activeTab === 'reviews') panelHtml = renderReviewsTab();
    else if (activeTab === 'ai') panelHtml = renderAiTab();
    else if (activeTab === 'billing') panelHtml = renderBillingTab();
    else if (activeTab === 'accounts') panelHtml = renderAccountsTab();
    else if (activeTab === 'audit') panelHtml = renderAuditTab();

    const html = `
      <link rel="stylesheet" href="/jslab-cloud/assets/jslab-cloud.css?v=${assetsVersion}">
      <div class="jslab-cloud-admin">
        <div class="page-title">
          <div>
            <h2>运行与审核日志</h2>
            <p>按分类切换查看市场作品审核状态、LLM 审核与代码生成日志、预扣打包、账户设备与系统审计记录。</p>
          </div>
          <div class="plugin-actions">
            <a class="btn btn-outline-primary" href="/admin/jslab-cloud/telemetry">终端与报错统计</a>
            <a class="btn btn-outline-secondary" href="/admin/jslab-cloud">返回管理首页</a>
          </div>
        </div>
        <ul class="nav nav-tabs mb-3" role="tablist">
          ${tabNav}
        </ul>
        ${panelHtml}
      </div>`;

    ctx.render.adminPage(req, res, html, { page_title: '运行与审核日志' });
  });

  ctx.routes.admin.get('/ai-logs/:id', ctx.users.requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).send('未找到 AI 生成记录');
    const row = ctx.db.prepare(`
      SELECT u.*, d.name AS device_name
      FROM ${aiUsage} u
      LEFT JOIN ${devices} d ON d.id = u.device_id
      WHERE u.id = ?
    `).get(id);
    if (!row) return res.status(404).send('未找到 AI 生成记录');

    const sourceCard = row.source_text
      ? `<div class="card jslab-cloud-source-card mb-3">
           <div class="card-header"><h2 class="h6 mb-0">改写前原始源码</h2></div>
           <pre class="jslab-cloud-source" tabindex="0"><code>${escapeHtml(row.source_text)}</code></pre>
         </div>`
      : '';

    const html = `
      <link rel="stylesheet" href="/jslab-cloud/assets/jslab-cloud.css?v=${assetsVersion}">
      <section class="plugin-page jslab-cloud-page jslab-cloud-admin">
        <header class="plugin-page-header plugin-page-heading">
          <div>
            <h1 class="plugin-page-heading-title">AI 生成记录 #${row.id}</h1>
            <p class="plugin-page-description">${escapeHtml(row.script_name || '未记录文件名')} · ${escapeHtml(modeLabels[row.mode] || row.mode)}${row.prompt_version ? ` · 提示词 v${row.prompt_version}` : ''}</p>
            <p class="text-body-secondary mb-0">用户：${escapeHtml(userName(row.user_id))} · 设备：${escapeHtml(row.device_name || '未知设备')} · 模型：${escapeHtml(row.model)} · Token：${row.input_tokens}/${row.output_tokens}/${row.total_tokens} · 费用：¥${formatCredit(row.charged_cents)} · 时间：${escapeHtml(row.created_at)}</p>
          </div>
          <div class="plugin-actions"><a class="btn btn-outline-secondary" href="/admin/jslab-cloud/logs?tab=ai">返回日志列表</a></div>
        </header>
        <div class="card jslab-cloud-admin-section">
          <div class="card-header"><h2 class="h6 mb-0">用户需求提示词</h2></div>
          <div class="card-body"><pre class="mb-0" style="white-space:pre-wrap">${escapeHtml(row.prompt_text || '（历史记录未保存内容）')}</pre></div>
        </div>
        ${sourceCard}
        <div class="card jslab-cloud-source-card">
          <div class="card-header"><h2 class="h6 mb-0">LLM 返回源码${row.finish_reason ? `（finish_reason: ${escapeHtml(row.finish_reason)}）` : ''}</h2></div>
          <pre class="jslab-cloud-source" tabindex="0"><code>${escapeHtml(row.response_text || '（历史记录未保存内容）')}</code></pre>
        </div>
      </section>`;

    ctx.render.adminPage(req, res, html, { page_title: `AI 生成记录 #${row.id}` });
  });
}

module.exports = { registerAdminLogsPage };
