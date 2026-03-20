# OpsView — Multi-Source Operations Dashboard

A real-time KPI dashboard that aggregates operational data from four business systems into a single, continuously updating view. Eliminates **3–4 hours of manual reporting per week** previously spent exporting, cross-referencing, and formatting data across Stripe, Zendesk, HubSpot, and PagerDuty.

---

## Overview

Modern operations teams run across multiple SaaS platforms. Getting a coherent picture of business health means logging into four different tools, exporting CSVs, and stitching them together — often in a spreadsheet that's stale by the time it reaches leadership.

OpsView solves this with an **aggregator backend** that acts as a single data layer over all four sources. The frontend polls this layer every 30 seconds and updates charts and KPI tiles in-place, giving stakeholders a live view without any manual effort.

---

## Integrated Data Sources

| Source | System | Data Provided |
|---|---|---|
| **Stripe** | Revenue | MRR, ARR, churn rate, new vs. returning customers, 12-month revenue series |
| **Zendesk** | Support | Open tickets, avg. resolution hours, CSAT score, tickets by category |
| **HubSpot** | Marketing | Sessions, leads, demos, closed deals, CAC, top traffic sources |
| **PagerDuty** | Ops & Infra | SLA compliance %, platform uptime, incidents MTD, mean time to resolve |

---

## Architecture: The Aggregator Pattern

```
┌─────────────────────────────────────────────────────────┐
│                    Browser (frontend)                   │
│  Polls /api/* every 30s  ·  Chart.js  ·  Vanilla JS    │
└───────────────────────┬─────────────────────────────────┘
                        │ HTTP (same origin)
┌───────────────────────▼─────────────────────────────────┐
│              Aggregator Backend  (Node/Express)          │
│                                                         │
│  /api/revenue   →  Stripe adapter                       │
│  /api/support   →  Zendesk adapter                      │
│  /api/marketing →  HubSpot adapter                      │
│  /api/ops       →  PagerDuty adapter                    │
│                                                         │
│  /report        →  SSR one-pager (all 4 sources)        │
└─────────────────────────────────────────────────────────┘
```

**Why this pattern?**

- **Single source of truth** — the browser only needs to know one URL, not four different APIs with four different auth schemes.
- **Normalisation** — each adapter can transform and clean source data before it reaches the frontend. Shape changes in Stripe's API don't ripple to the dashboard.
- **Resilience** — individual source failures are isolated. If Zendesk is down, the remaining three panels still refresh correctly.
- **Report generation** — the `/report` route can pull from all four adapters server-side and render a print-ready one-pager synchronously, without relying on client-side state.

---

## Dashboard Features

- **4 KPI tiles** — MRR, Open Tickets, Conversion Rate, Platform Uptime — each with a ▲/▼ delta vs the previous fetch
- **Revenue line chart** — 12-month MRR trend with ember accent line and navy fill
- **Support donut chart** — ticket volume by category (Billing, Technical, Onboarding, Other)
- **Marketing funnel** — horizontal bar chart showing Sessions → Leads → Demos → Closed with per-stage conversion %
- **Source status panel** — sidebar shows live Connected / Error state and last-fetched timestamp for all four integrations
- **Auto-refresh** — 30-second polling with countdown indicator; charts update without a page reload
- **Export Report** — opens `/report` in a new tab: a print-optimised HTML one-pager with all current metrics and today's date

---

## Getting Started

```bash
cd ops-dashboard
npm install
node server.js
```

Open [http://localhost:3004](http://localhost:3004).

The report one-pager is at [http://localhost:3004/report](http://localhost:3004/report) — use your browser's print dialog (Cmd/Ctrl+P) to save as PDF.

---

## Stack

| Layer | Technology |
|---|---|
| Backend | Node.js · Express |
| Charts | Chart.js 4 via CDN |
| Frontend | Vanilla HTML · CSS · JS (no build step) |
| Fonts | Neue Machina (Fontshare) · Montserrat (Google Fonts) |

---

## Customising for Real Integrations

Each data generator function in `server.js` maps 1-to-1 to a real API adapter. To connect a live source:

1. Replace the `generate*()` function body with a fetch to the real API (with auth headers).
2. Map the response fields to the same output shape.
3. Add error handling so a failed request returns `null` and the aggregator skips that tile.

No frontend changes are needed.
