'use strict';

// ─── Config ───────────────────────────────────────────────────────────────────

const SOURCES = [
  { key: 'revenue',   label: 'Revenue',   sub: 'Stripe',    endpoint: '/api/revenue'   },
  { key: 'support',   label: 'Support',   sub: 'Zendesk',   endpoint: '/api/support'   },
  { key: 'marketing', label: 'Marketing', sub: 'HubSpot',   endpoint: '/api/marketing' },
  { key: 'ops',       label: 'Ops',       sub: 'PagerDuty', endpoint: '/api/ops'       },
];

const VIEW_META = {
  dashboard: { title: 'Operations Dashboard',    subtitle: 'Real-time aggregated KPIs across all connected systems' },
  analytics:  { title: 'Analytics',              subtitle: 'Deeper breakdowns across all four data sources'         },
  reports:    { title: 'Reports',                subtitle: 'Generate and schedule operational reports'              },
  settings:   { title: 'Settings',               subtitle: 'Configure baseline values for each data source'         },
};

const NAVY  = '#1B3C53';
const EMBER = '#FF6233';
const ASH   = '#8FA3B1';

// ─── State ────────────────────────────────────────────────────────────────────

let prev          = {};
let latest        = {};
let syncInterval  = 30;
let countdownTimer = null;
let syncTimer     = null;

let charts = { revenue: null, support: null, funnel: null };

// ─── Router ───────────────────────────────────────────────────────────────────

function navigate(viewKey) {
  // Update views
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById('view-' + viewKey);
  if (target) target.classList.add('active');

  // Update nav
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.view === viewKey);
  });

  // Update header title
  const meta = VIEW_META[viewKey] || VIEW_META.dashboard;
  document.getElementById('pageTitle').textContent    = meta.title;
  document.getElementById('pageSubtitle').textContent = meta.subtitle;

  // If navigating to settings, load current values into the form
  if (viewKey === 'settings') loadSettingsForm();

  // If navigating to analytics and we have data, refresh the analytics view
  if (viewKey === 'analytics' && latest.rev) renderAnalytics();
}

document.querySelectorAll('.nav-item[data-view]').forEach(el => {
  el.addEventListener('click', e => {
    e.preventDefault();
    navigate(el.dataset.view);
  });
});

// ─── Formatters ───────────────────────────────────────────────────────────────

const fmt = {
  currency: v => '$' + Math.round(v).toLocaleString(),
  pct:      (v, d = 2) => parseFloat(v).toFixed(d) + '%',
  num:      v => Math.round(v).toLocaleString(),
};

function deltaBadge(cur, prvVal, formatter, invertSign = false) {
  if (prvVal === undefined || prvVal === null) return '';
  const diff = cur - prvVal;
  if (Math.abs(diff) < 0.0001) return '<span class="delta-flat">— no change</span>';
  const isGood = invertSign ? diff < 0 : diff > 0;
  const cls    = isGood ? 'delta-up' : 'delta-down';
  const arrow  = diff > 0 ? '▲' : '▼';
  return `<span class="${cls}">${arrow} ${formatter(Math.abs(diff))} vs last</span>`;
}

// ─── Sync status UI ───────────────────────────────────────────────────────────

function setSyncState(state, text) {
  const dot  = document.getElementById('syncDot');
  const txt  = document.getElementById('syncStatusText');
  const btn  = document.getElementById('syncNowBtn');
  dot.className = 'sync-dot ' + state;
  txt.textContent = text;
  btn.classList.toggle('spinning', state === 'syncing');
}

// ─── Fetch & render ───────────────────────────────────────────────────────────

async function fetchAll() {
  setSyncState('syncing', 'Syncing…');

  const results = await Promise.allSettled(
    SOURCES.map(s => fetch(s.endpoint).then(r => r.json()))
  );

  const [revRes, supRes, mktRes, opsRes] = results;
  const rev = revRes.status === 'fulfilled' ? revRes.value : null;
  const sup = supRes.status === 'fulfilled' ? supRes.value : null;
  const mkt = mktRes.status === 'fulfilled' ? mktRes.value : null;
  const ops = opsRes.status === 'fulfilled' ? opsRes.value : null;

  const ts = new Date();

  if (rev && sup && mkt && ops) {
    renderDashboard(rev, sup, mkt, ops);
    // Only re-render analytics if that view is active
    if (document.getElementById('view-analytics').classList.contains('active')) {
      renderAnalytics();
    }
    setSyncState('synced', 'Synced at ' + ts.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
  } else {
    setSyncState('error', 'Partial sync error');
  }

  updateSourceStatus(results, ts);

  // Save latest + previous
  if (rev) { prev.rev = latest.rev; latest.rev = rev; }
  if (sup) { prev.sup = latest.sup; latest.sup = sup; }
  if (mkt) { prev.mkt = latest.mkt; latest.mkt = mkt; }
  if (ops) { prev.ops = latest.ops; latest.ops = ops; }
}

// ─── Dashboard rendering ──────────────────────────────────────────────────────

function renderDashboard(rev, sup, mkt, ops) {
  const convRate = (mkt.closed / mkt.sessions) * 100;
  const prevConv = prev.mkt ? (prev.mkt.closed / prev.mkt.sessions) * 100 : null;

  // KPI tiles
  document.getElementById('mrr-val').textContent    = fmt.currency(rev.mrr);
  document.getElementById('mrr-delta').innerHTML    = deltaBadge(rev.mrr, prev.rev?.mrr, fmt.currency);

  document.getElementById('tickets-val').textContent  = fmt.num(sup.open_tickets);
  document.getElementById('tickets-delta').innerHTML  = deltaBadge(sup.open_tickets, prev.sup?.open_tickets, fmt.num, true);

  document.getElementById('conv-val').textContent   = convRate.toFixed(2) + '%';
  document.getElementById('conv-delta').innerHTML   = deltaBadge(convRate, prevConv, v => v.toFixed(2) + '%');

  document.getElementById('uptime-val').textContent = ops.uptime_pct + '%';
  document.getElementById('uptime-delta').innerHTML = deltaBadge(ops.uptime_pct, prev.ops?.uptime_pct, v => v.toFixed(3) + '%');

  // Charts
  renderRevenueChart(rev);
  renderSupportChart(sup);
  renderFunnelChart(mkt);
}

function renderRevenueChart(data) {
  const labels = data.monthly_series.map(d => d.month);
  const values = data.monthly_series.map(d => d.revenue);

  if (!charts.revenue) {
    const ctx = document.getElementById('revenueChart').getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 220);
    gradient.addColorStop(0, 'rgba(27,60,83,0.28)');
    gradient.addColorStop(1, 'rgba(27,60,83,0.00)');

    charts.revenue = new Chart(ctx, {
      type: 'line',
      data: { labels, datasets: [{ data: values, borderColor: EMBER, borderWidth: 2.5, pointRadius: 3, pointBackgroundColor: EMBER, pointBorderColor: '#fff', pointBorderWidth: 2, pointHoverRadius: 5, fill: true, backgroundColor: gradient, tension: 0.38 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: NAVY, titleColor: '#fff', bodyColor: 'rgba(255,255,255,0.75)', padding: 10, displayColors: false, callbacks: { label: c => ' ' + fmt.currency(c.parsed.y) } },
        },
        scales: {
          x: { grid: { display: false }, border: { display: false }, ticks: { color: ASH, font: { family: 'Montserrat', size: 11, weight: '500' } } },
          y: { grid: { color: 'rgba(143,163,177,0.15)' }, border: { display: false }, ticks: { color: ASH, font: { family: 'Montserrat', size: 11 }, callback: v => '$' + (v/1000).toFixed(0) + 'k' } },
        },
      },
    });
  } else {
    charts.revenue.data.labels = labels;
    charts.revenue.data.datasets[0].data = values;
    charts.revenue.update('active');
  }
}

const DONUT_COLORS = [NAVY, EMBER, ASH, '#4A7C96'];
const DONUT_LABELS = ['Billing', 'Technical', 'Onboarding', 'Other'];

function renderSupportChart(data) {
  const cat    = data.by_category;
  const values = [cat.billing, cat.technical, cat.onboarding, cat.other];
  document.getElementById('donutTotal').textContent = values.reduce((a, b) => a + b, 0);

  if (!charts.support) {
    const ctx = document.getElementById('supportChart').getContext('2d');
    charts.support = new Chart(ctx, {
      type: 'doughnut',
      data: { labels: DONUT_LABELS, datasets: [{ data: values, backgroundColor: DONUT_COLORS, borderColor: '#fff', borderWidth: 3, hoverOffset: 6 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '68%',
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: NAVY, titleColor: '#fff', bodyColor: 'rgba(255,255,255,0.75)', padding: 10, callbacks: { label: c => ` ${c.label}: ${c.parsed} tickets` } },
        },
      },
    });
  } else {
    charts.support.data.datasets[0].data = values;
    charts.support.update('active');
  }

  document.getElementById('donutLegend').innerHTML = DONUT_LABELS.map((lbl, i) =>
    `<div class="legend-item"><div class="legend-dot" style="background:${DONUT_COLORS[i]}"></div>${lbl} (${values[i]})</div>`
  ).join('');
}

function renderFunnelChart(data) {
  const stages = ['Sessions', 'Leads', 'Demos', 'Closed'];
  const values = [data.sessions, data.leads, data.demos, data.closed];
  const convLabels = stages.map((s, i) => {
    if (i === 0) return s;
    return `${s}  (${((values[i] / values[i-1]) * 100).toFixed(1)}% of prev)`;
  });
  const barColors = ['#FF6233', '#FF8057', '#FFB49A', '#FFD4C4'];

  if (!charts.funnel) {
    const ctx = document.getElementById('funnelChart').getContext('2d');
    charts.funnel = new Chart(ctx, {
      type: 'bar',
      data: { labels: convLabels, datasets: [{ data: values, backgroundColor: barColors, borderRadius: 5, borderSkipped: false, barThickness: 28 }] },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: NAVY, titleColor: '#fff', bodyColor: 'rgba(255,255,255,0.75)', padding: 10, displayColors: false, callbacks: {
            title: items => stages[items[0].dataIndex],
            label: c => ` ${c.parsed.x.toLocaleString()}  (${((c.parsed.x / values[0]) * 100).toFixed(1)}% of total)`,
          }},
        },
        scales: {
          x: { grid: { color: 'rgba(143,163,177,0.15)' }, border: { display: false }, ticks: { color: ASH, font: { family: 'Montserrat', size: 11 }, callback: v => v >= 1000 ? (v/1000).toFixed(0) + 'k' : v } },
          y: { grid: { display: false }, border: { display: false }, ticks: { color: '#445A6A', font: { family: 'Montserrat', size: 11, weight: '600' } } },
        },
      },
    });
  } else {
    charts.funnel.data.labels = convLabels;
    charts.funnel.data.datasets[0].data = values;
    charts.funnel.update('active');
  }
}

// ─── Analytics rendering ──────────────────────────────────────────────────────

function renderAnalytics() {
  const { rev, sup, mkt, ops } = latest;
  if (!rev || !sup || !mkt || !ops) return;

  // Secondary KPIs
  document.getElementById('arr-val').textContent       = fmt.currency(rev.arr);
  document.getElementById('churn-val').textContent     = rev.churn_rate + '%';
  document.getElementById('csat-val').textContent      = sup.csat_score + ' / 5';
  document.getElementById('cac-val').textContent       = fmt.currency(mkt.cac);
  document.getElementById('mttr-val').textContent      = ops.mttr_hours + ' hrs';
  document.getElementById('incidents-val').textContent = ops.incidents_mtd;

  // Top sources table
  const total = mkt.top_sources.reduce((a, s) => a + s.sessions, 0);
  document.getElementById('sourcesTableBody').innerHTML = mkt.top_sources.map((src, i) => {
    const pct = ((src.sessions / total) * 100).toFixed(1);
    return `<tr>
      <td style="font-weight:600">${src.name}</td>
      <td>${src.sessions.toLocaleString()}</td>
      <td>
        <div class="source-share-bar">
          <div class="source-share-track"><div class="source-share-fill" style="width:${pct}%"></div></div>
          <span class="source-share-pct">${pct}%</span>
        </div>
      </td>
      <td style="color:var(--text-3);font-size:11px">#${i + 1}</td>
    </tr>`;
  }).join('');

  // Support breakdown stats
  const cat = sup.by_category;
  document.getElementById('supportBreakdown').innerHTML = [
    { label: 'Billing',    value: cat.billing,    sub: 'tickets open' },
    { label: 'Technical',  value: cat.technical,  sub: 'tickets open' },
    { label: 'Onboarding', value: cat.onboarding, sub: 'tickets open' },
    { label: 'Other',      value: cat.other,      sub: 'tickets open' },
    { label: 'Avg Resolve', value: sup.avg_resolution_hours + ' hrs', sub: 'resolution time' },
    { label: 'CSAT',       value: sup.csat_score + ' / 5', sub: 'satisfaction score' },
  ].map(s => `
    <div class="stat-item">
      <div class="stat-item-label">${s.label}</div>
      <div class="stat-item-value">${s.value}</div>
      <div class="stat-item-sub">${s.sub}</div>
    </div>
  `).join('');

  // Ops breakdown stats
  document.getElementById('opsBreakdown').innerHTML = [
    { label: 'SLA Compliance', value: ops.sla_compliance_pct + '%', sub: ops.sla_compliance_pct >= 95 ? 'on target' : 'at risk' },
    { label: 'Uptime (MTD)',   value: ops.uptime_pct + '%',         sub: 'platform availability' },
    { label: 'Incidents',      value: ops.incidents_mtd,            sub: 'month to date' },
    { label: 'MTTR',           value: ops.mttr_hours + ' hrs',      sub: 'mean time to resolve' },
  ].map(s => `
    <div class="stat-item">
      <div class="stat-item-label">${s.label}</div>
      <div class="stat-item-value">${s.value}</div>
      <div class="stat-item-sub">${s.sub}</div>
    </div>
  `).join('');
}

// ─── Source status panel ──────────────────────────────────────────────────────

function updateSourceStatus(results, ts) {
  const timeStr = ts.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  document.getElementById('sourceStatusList').innerHTML = SOURCES.map((src, i) => {
    const ok    = results[i].status === 'fulfilled';
    const state = ok ? 'connected' : 'error';
    const badge = ok ? 'Connected' : 'Error';
    const time  = ok ? timeStr : 'Failed';
    return `<div class="source-row">
      <div class="source-dot ${state}"></div>
      <div class="source-info">
        <span class="source-name">${src.label} · ${src.sub}</span>
        <span class="source-ts">${time}</span>
      </div>
      <span class="source-badge ${state}">${badge}</span>
    </div>`;
  }).join('');
}

// ─── Settings form ────────────────────────────────────────────────────────────

async function loadSettingsForm() {
  try {
    const data = await fetch('/api/settings').then(r => r.json());
    const fieldMap = {
      'mrr': 's-mrr', 'churn_rate': 's-churn', 'new_customers': 's-new-cust',
      'returning_customers': 's-ret-cust', 'tickets_billing': 's-t-billing',
      'tickets_technical': 's-t-tech', 'tickets_onboarding': 's-t-onboard',
      'tickets_other': 's-t-other', 'avg_resolution_hours': 's-resolution',
      'csat_score': 's-csat', 'sessions': 's-sessions', 'leads': 's-leads',
      'demos': 's-demos', 'closed': 's-closed', 'cac': 's-cac',
      'sla_compliance_pct': 's-sla', 'uptime_pct': 's-uptime',
      'incidents_mtd': 's-incidents', 'mttr_hours': 's-mttr',
    };
    for (const [key, id] of Object.entries(fieldMap)) {
      const el = document.getElementById(id);
      if (el && data[key] !== undefined) el.value = data[key];
    }
  } catch (_) {}
}

async function saveSettings(e) {
  e.preventDefault();
  const hint = document.getElementById('settingsSaveHint');
  const btn  = document.getElementById('saveBtn');

  const body = {};
  document.querySelectorAll('#settingsForm input[name]').forEach(input => {
    if (input.value !== '') body[input.name] = parseFloat(input.value);
  });

  btn.disabled = true;
  btn.textContent = 'Saving…';

  try {
    const res = await fetch('/api/settings', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    });
    const json = await res.json();
    if (json.ok) {
      hint.textContent = '✓ Saved — changes apply on next sync';
      hint.className   = 'settings-save-hint success';
    } else {
      throw new Error('Server error');
    }
  } catch (_) {
    hint.textContent = '✗ Save failed — check the console';
    hint.className   = 'settings-save-hint error';
  }

  btn.disabled    = false;
  btn.textContent = 'Save Changes';
  setTimeout(() => { hint.textContent = ''; hint.className = 'settings-save-hint'; }, 4000);
}

// ─── Sync timer ───────────────────────────────────────────────────────────────

function startSyncTimer() {
  clearTimeout(syncTimer);
  if (syncInterval <= 0) return; // manual mode
  syncTimer = setTimeout(async () => {
    await fetchAll();
    startSyncTimer(); // reschedule
  }, syncInterval * 1000);
}

document.getElementById('syncIntervalSelect').addEventListener('change', e => {
  syncInterval = parseInt(e.target.value, 10);
  clearTimeout(syncTimer);
  if (syncInterval > 0) startSyncTimer();
});

document.getElementById('syncNowBtn').addEventListener('click', async () => {
  clearTimeout(syncTimer);
  await fetchAll();
  startSyncTimer();
});

// ─── Bootstrap ────────────────────────────────────────────────────────────────

(async () => {
  await fetchAll();
  startSyncTimer();
})();
