'use strict';

const express = require('express');
const path    = require('path');
const fs      = require('fs');

const app       = express();
const PORT      = process.env.PORT || 3004;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(express.json());

// ─── Settings persistence ─────────────────────────────────────────────────────

const DEFAULTS = {
  mrr:                  128000,
  churn_rate:           3.2,
  new_customers:        47,
  returning_customers:  312,
  tickets_billing:      12,
  tickets_technical:    15,
  tickets_onboarding:   5,
  tickets_other:        7,
  avg_resolution_hours: 6.2,
  csat_score:           4.3,
  sessions:             8400,
  leads:                620,
  demos:                89,
  closed:               23,
  cac:                  312,
  sla_compliance_pct:   96.4,
  uptime_pct:           99.87,
  incidents_mtd:        3,
  mttr_hours:           1.8,
};

function loadSettings() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) };
    }
  } catch (_) {}
  return { ...DEFAULTS };
}

function saveSettings(incoming) {
  // Coerce all values to numbers, ignore unknown keys
  const clean = {};
  for (const key of Object.keys(DEFAULTS)) {
    if (incoming[key] !== undefined) {
      clean[key] = parseFloat(incoming[key]);
    }
  }
  const merged = { ...loadSettings(), ...clean };
  fs.writeFileSync(DATA_FILE, JSON.stringify(merged, null, 2));
  return merged;
}

// ─── helpers ──────────────────────────────────────────────────────────────────

const vary  = (base, pct = 0.075) =>
  Math.round(base * (1 + (Math.random() * 2 - 1) * pct));

const varyF = (base, pct = 0.05, dec = 2) =>
  parseFloat((base * (1 + (Math.random() * 2 - 1) * pct)).toFixed(dec));

// ─── data generators ──────────────────────────────────────────────────────────

function generateRevenue() {
  const s   = loadSettings();
  const mrr = vary(s.mrr);
  return {
    mrr,
    arr:                 mrr * 12,
    churn_rate:          varyF(s.churn_rate, 0.08, 1),
    new_customers:       vary(s.new_customers),
    returning_customers: vary(s.returning_customers),
    monthly_series:      buildMonthlySeries(s.mrr),
  };
}

function buildMonthlySeries(baseMrr) {
  const labels = ['Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec','Jan','Feb','Mar'];
  let base = baseMrr * 0.74;
  return labels.map(month => {
    base = base * (1 + Math.random() * 0.05 + 0.02);
    return { month, revenue: Math.round(base) };
  });
}

function generateSupport() {
  const s          = loadSettings();
  const billing    = vary(s.tickets_billing);
  const technical  = vary(s.tickets_technical);
  const onboarding = vary(s.tickets_onboarding);
  const other      = vary(s.tickets_other);
  return {
    open_tickets:         billing + technical + onboarding + other,
    avg_resolution_hours: varyF(s.avg_resolution_hours, 0.10, 1),
    csat_score:           varyF(s.csat_score, 0.04, 2),
    by_category:          { billing, technical, onboarding, other },
  };
}

function generateMarketing() {
  const s        = loadSettings();
  const sessions = vary(s.sessions);
  const leads    = vary(s.leads);
  const demos    = vary(s.demos);
  const closed   = vary(s.closed);
  return {
    sessions, leads, demos, closed,
    cac: vary(s.cac),
    top_sources: [
      { name: 'Organic Search', sessions: vary(Math.round(s.sessions * 0.38)) },
      { name: 'Paid Social',    sessions: vary(Math.round(s.sessions * 0.25)) },
      { name: 'Email',          sessions: vary(Math.round(s.sessions * 0.18)) },
      { name: 'Referral',       sessions: vary(Math.round(s.sessions * 0.11)) },
      { name: 'Direct',         sessions: vary(Math.round(s.sessions * 0.08)) },
    ],
  };
}

function generateOps() {
  const s = loadSettings();
  return {
    sla_compliance_pct: varyF(s.sla_compliance_pct, 0.020, 1),
    uptime_pct:         varyF(s.uptime_pct,          0.003, 3),
    incidents_mtd:      vary(s.incidents_mtd, 0.30),
    mttr_hours:         varyF(s.mttr_hours,   0.10,   1),
  };
}

// ─── API routes ───────────────────────────────────────────────────────────────

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/revenue',   (_req, res) => res.json(generateRevenue()));
app.get('/api/support',   (_req, res) => res.json(generateSupport()));
app.get('/api/marketing', (_req, res) => res.json(generateMarketing()));
app.get('/api/ops',       (_req, res) => res.json(generateOps()));

app.get('/api/settings',  (_req, res) => res.json(loadSettings()));
app.post('/api/settings', (req,  res) => {
  const saved = saveSettings(req.body);
  res.json({ ok: true, settings: saved });
});

// ─── Report route ─────────────────────────────────────────────────────────────

app.get('/report', (_req, res) => {
  const rev = generateRevenue();
  const sup = generateSupport();
  const mkt = generateMarketing();
  const ops = generateOps();

  const now      = new Date();
  const date     = now.toLocaleDateString('en-US', { year:'numeric', month:'long', day:'numeric' });
  const time     = now.toLocaleTimeString('en-US', { hour:'2-digit', minute:'2-digit' });
  const convRate = ((mkt.closed / mkt.sessions) * 100).toFixed(2);
  const fmtMRR   = '$' + rev.mrr.toLocaleString();
  const fmtARR   = '$' + rev.arr.toLocaleString();

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Operations Report — ${date}</title>
  <link href="https://api.fontshare.com/v2/css?f[]=neue-machina@400,700&display=swap" rel="stylesheet">
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root { --navy: #1B3C53; --ember: #FF6233; --ash: #8FA3B1; }
    body { font-family:'Montserrat',sans-serif; font-size:13px; color:#1a1a2e; background:#fff; padding:40px 48px; max-width:960px; margin:0 auto; }
    .report-header { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:3px solid var(--navy); padding-bottom:16px; margin-bottom:28px; }
    .report-header h1 { font-family:'Neue Machina','Montserrat',sans-serif; font-size:24px; font-weight:700; color:var(--navy); letter-spacing:-0.5px; }
    .report-header .meta { color:#6b7280; font-size:12px; text-align:right; }
    .report-header .meta strong { color:var(--ember); }
    .section { margin-bottom:28px; }
    .section-title { font-family:'Neue Machina','Montserrat',sans-serif; font-size:11px; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; color:var(--ash); border-bottom:1px solid #e5e7eb; padding-bottom:6px; margin-bottom:14px; }
    .kpi-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:14px; margin-bottom:28px; }
    .kpi-box { background:#f8fafc; border:1px solid #e5e7eb; border-radius:8px; padding:14px 16px; }
    .kpi-box .val { font-family:'Neue Machina','Montserrat',sans-serif; font-size:22px; font-weight:700; color:var(--navy); line-height:1; }
    .kpi-box .lbl { font-size:11px; color:#6b7280; margin-top:4px; }
    .data-table { width:100%; border-collapse:collapse; }
    .data-table th { text-align:left; font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.8px; color:var(--ash); border-bottom:1px solid #e5e7eb; padding:6px 10px; }
    .data-table td { padding:8px 10px; border-bottom:1px solid #f3f4f6; font-size:13px; }
    .data-table tr:last-child td { border-bottom:none; }
    .badge { display:inline-block; padding:2px 8px; border-radius:4px; font-size:11px; font-weight:600; }
    .badge-green  { background:#d1fae5; color:#065f46; }
    .badge-orange { background:#fff7ed; color:#9a3412; }
    .funnel-row { display:flex; align-items:center; gap:10px; margin-bottom:8px; }
    .funnel-row .f-label { width:90px; font-size:12px; color:#374151; font-weight:500; flex-shrink:0; }
    .funnel-row .f-bar-wrap { flex:1; background:#f3f4f6; border-radius:4px; height:22px; overflow:hidden; }
    .funnel-row .f-bar { height:100%; background:var(--ember); border-radius:4px; display:flex; align-items:center; padding-left:8px; }
    .funnel-row .f-bar span { font-size:11px; font-weight:600; color:#fff; }
    .funnel-row .f-pct { width:52px; text-align:right; font-size:11px; color:#6b7280; flex-shrink:0; }
    .two-col { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
    .report-footer { margin-top:36px; padding-top:14px; border-top:1px solid #e5e7eb; display:flex; justify-content:space-between; font-size:11px; color:#9ca3af; }
    @media print { body { padding:20px 28px; } @page { margin:0.5in; } }
  </style>
</head>
<body>
  <header class="report-header">
    <div>
      <h1>Operations Report</h1>
      <div style="font-size:12px;color:#6b7280;margin-top:4px;">Aggregated across Stripe · Zendesk · HubSpot · PagerDuty</div>
    </div>
    <div class="meta">Generated <strong>${date}</strong> at ${time}<br>Confidential — Internal Use Only</div>
  </header>
  <div class="kpi-grid">
    <div class="kpi-box"><div class="val">${fmtMRR}</div><div class="lbl">Monthly Recurring Revenue</div></div>
    <div class="kpi-box"><div class="val">${sup.open_tickets}</div><div class="lbl">Open Support Tickets</div></div>
    <div class="kpi-box"><div class="val">${convRate}%</div><div class="lbl">Session → Close Rate</div></div>
    <div class="kpi-box"><div class="val">${ops.uptime_pct}%</div><div class="lbl">Platform Uptime (MTD)</div></div>
  </div>
  <div class="two-col">
    <div class="section">
      <div class="section-title">Revenue · Stripe</div>
      <table class="data-table">
        <tr><td>MRR</td><td><strong>${fmtMRR}</strong></td></tr>
        <tr><td>ARR (projected)</td><td><strong>${fmtARR}</strong></td></tr>
        <tr><td>Churn Rate</td><td>${rev.churn_rate}%</td></tr>
        <tr><td>New Customers (MTD)</td><td>${rev.new_customers}</td></tr>
        <tr><td>Returning Customers</td><td>${rev.returning_customers}</td></tr>
      </table>
    </div>
    <div class="section">
      <div class="section-title">Support · Zendesk</div>
      <table class="data-table">
        <tr><td>Open Tickets</td><td><strong>${sup.open_tickets}</strong></td></tr>
        <tr><td>Avg Resolution</td><td>${sup.avg_resolution_hours} hrs</td></tr>
        <tr><td>CSAT Score</td><td>${sup.csat_score} / 5.0 <span class="badge badge-green">Good</span></td></tr>
        <tr><td>Billing</td><td>${sup.by_category.billing}</td></tr>
        <tr><td>Technical</td><td>${sup.by_category.technical}</td></tr>
        <tr><td>Onboarding</td><td>${sup.by_category.onboarding}</td></tr>
        <tr><td>Other</td><td>${sup.by_category.other}</td></tr>
      </table>
    </div>
  </div>
  <div class="section">
    <div class="section-title">Marketing Funnel · HubSpot</div>
    ${[
      { label:'Sessions', val:mkt.sessions, pct:100 },
      { label:'Leads',    val:mkt.leads,    pct:((mkt.leads/mkt.sessions)*100).toFixed(1) },
      { label:'Demos',    val:mkt.demos,    pct:((mkt.demos/mkt.sessions)*100).toFixed(1) },
      { label:'Closed',   val:mkt.closed,   pct:((mkt.closed/mkt.sessions)*100).toFixed(1) },
    ].map(r => `
      <div class="funnel-row">
        <div class="f-label">${r.label}</div>
        <div class="f-bar-wrap"><div class="f-bar" style="width:${r.pct}%"><span>${r.val.toLocaleString()}</span></div></div>
        <div class="f-pct">${r.pct}%</div>
      </div>`).join('')}
    <table class="data-table" style="margin-top:12px">
      <tr><td>Customer Acquisition Cost</td><td><strong>$${mkt.cac}</strong></td></tr>
      <tr><td>Top Source</td><td>${mkt.top_sources[0].name} (${mkt.top_sources[0].sessions.toLocaleString()} sessions)</td></tr>
    </table>
  </div>
  <div class="section">
    <div class="section-title">Infrastructure & Ops · PagerDuty</div>
    <table class="data-table">
      <thead><tr><th>Metric</th><th>Value</th><th>Status</th></tr></thead>
      <tbody>
        <tr><td>SLA Compliance</td><td>${ops.sla_compliance_pct}%</td><td><span class="badge ${ops.sla_compliance_pct >= 95 ? 'badge-green' : 'badge-orange'}">${ops.sla_compliance_pct >= 95 ? 'On Target' : 'At Risk'}</span></td></tr>
        <tr><td>Platform Uptime (MTD)</td><td>${ops.uptime_pct}%</td><td><span class="badge badge-green">Nominal</span></td></tr>
        <tr><td>Incidents (MTD)</td><td>${ops.incidents_mtd}</td><td><span class="badge ${ops.incidents_mtd <= 4 ? 'badge-green' : 'badge-orange'}">${ops.incidents_mtd <= 4 ? 'Low' : 'Elevated'}</span></td></tr>
        <tr><td>Mean Time to Resolve</td><td>${ops.mttr_hours} hrs</td><td><span class="badge badge-green">Within SLA</span></td></tr>
      </tbody>
    </table>
  </div>
  <footer class="report-footer">
    <span>OpsView Dashboard · Auto-generated report</span>
    <span>${date} · ${time}</span>
  </footer>
</body>
</html>`);
});

// ─── start ────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`\n  OpsView Dashboard`);
  console.log(`  ─────────────────────────────────────`);
  console.log(`  Dashboard → http://localhost:${PORT}`);
  console.log(`  Report    → http://localhost:${PORT}/report\n`);

  // Keep-alive: ping self every 10 min so the host doesn't sleep the process.
  // Only runs in production (when RAILWAY_PUBLIC_DOMAIN or APP_URL is set).
  const publicUrl = process.env.APP_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`) ||
    process.env.RENDER_EXTERNAL_URL;

  if (publicUrl) {
    setInterval(() => {
      fetch(publicUrl + '/api/ops')
        .then(() => console.log('keep-alive ping sent'))
        .catch(() => {});
    }, 10 * 60 * 1000); // every 10 minutes
  }
});
