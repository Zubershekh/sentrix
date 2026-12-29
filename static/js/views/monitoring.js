import { canControl, esc, fmtDuration, fmtTimeUtc, pageHeader, renderLineChartSvg, statusPill } from '../ui.js';

export function renderLiveSurveillance(root, store) {
  const s = store.rover;
  if (!s) return;
  root.innerHTML = `
    ${pageHeader(
      'Live Surveillance',
      'Conditional on camera hardware selection (ESP32-CAM, USB, or IP camera). Isolated from motor-control loop.',
      `<span class="t-mono-sm c-warning">PRIORITY: CONDITIONAL • CAMERA HARDWARE TBD</span>`
    )}

    <section class="section-block no-border">
      <div class="section-head">
        <div style="display:flex;align-items:center;gap:10px;">
          <span class="t-mono-sm c-muted">Unavailable</span>
          <span class="t-title-md">Primary Camera Channel (TBD)</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" disabled>Start Stream</button>
          <button type="button" class="btn btn-sm" disabled>Reconnect</button>
          <button type="button" class="btn btn-sm" disabled>Screenshot</button>
          <button type="button" class="btn btn-sm" disabled>Fullscreen</button>
        </div>
      </div>

      <div class="grid-12">
        <div class="col-8">
          <div class="media-frame" style="aspect-ratio:16/9;display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;overflow:hidden;">
            <svg viewBox="0 0 640 360" style="position:absolute;inset:0;width:100%;height:100%;color:var(--outline-variant);pointer-events:none;" fill="none" aria-hidden="true">
              <path d="M24 44 V24 H44 M616 44 V24 H596 M24 316 V336 H44 M616 316 V336 H596" stroke="currentColor" stroke-width="1.5"></path>
              <line x1="320" y1="24" x2="320" y2="336" stroke="currentColor" stroke-width="1" stroke-dasharray="4 4" opacity="0.4"></line>
              <line x1="24" y1="180" x2="616" y2="180" stroke="currentColor" stroke-width="1" stroke-dasharray="4 4" opacity="0.4"></line>
            </svg>
            <div style="position:relative;z-index:2;text-align:center;max-width:440px;padding:16px;">
              <span class="material-symbols-outlined c-muted" style="font-size:40px;">videocam_off</span>
              <div class="t-title-md" style="margin-top:8px;">Camera Stream Unavailable</div>
              <p class="t-body-sm c-muted" style="margin:6px 0 0;">Camera hardware and streaming method are not yet confirmed (TBD). Video streaming runs on a separate service so it never delays motor control.</p>
            </div>
          </div>
        </div>

        <div class="col-4 panel" style="display:flex;flex-direction:column;gap:18px;">
          <h2 class="t-headline-sm" style="padding-bottom:10px;border-bottom:1px solid var(--outline-variant);">Stream Diagnostics</h2>
          <ul class="row-list">
            <li><span class="c-muted">Camera Source</span><span class="t-mono-sm c-muted">TBD (Unconfirmed)</span></li>
            <li><span class="c-muted">Stream Status</span><span class="t-label-sm c-muted">Unavailable</span></li>
            <li><span class="c-muted">Resolution</span><span class="t-mono-sm c-muted">—</span></li>
            <li><span class="c-muted">Frame Rate (FPS)</span><span class="t-mono-sm c-muted">—</span></li>
            <li><span class="c-muted">Stream Latency</span><span class="t-mono-sm c-muted">—</span></li>
            <li><span class="c-muted">Stream Uptime</span><span class="t-mono-sm c-muted">00:00:00</span></li>
            <li><span class="c-muted">Last Frame</span><span class="t-mono-sm c-muted">Never</span></li>
          </ul>
          <div class="kv-col">
            <span class="t-mono-sm c-muted">SCREENSHOT / RECORDING</span>
            <span class="t-body-sm c-muted">Enabled only if the chosen stream service and storage backend support capture.</span>
          </div>
        </div>
      </div>
    </section>
  `;
}

export async function renderAiIntelligence(root, store) {
  const data = await store.api('/api/ai-events');
  const events = (data.events || []).slice(0, 2);

  root.innerHTML = `
    ${pageHeader(
      'AI Intelligence',
      'Computer-vision results from companion computer or laptop processor. Detections are observations, not proof of threat or identity.',
      `<span class="t-mono-sm c-warning">ADVANCED / CONDITIONAL • AI OUTPUT NEVER TRIGGERS MOTION</span>`
    )}

    <section class="section-block">
      <div class="strip-5">
        <div class="kv-col"><span class="t-label-sm c-muted">AI Service State</span><span class="t-label-md c-muted">Offline (TBD)</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Processing Device</span><span class="t-mono-sm">Laptop / Companion PC</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Model Name / Version</span><span class="t-mono-sm c-muted">Python + OpenCV (TBD)</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Processing FPS</span><span class="t-mono-md c-muted">—</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Inference Latency</span><span class="t-mono-md c-muted">—</span></div>
      </div>
    </section>

    <section class="grid-12">
      <div class="col-8" style="display:flex;flex-direction:column;gap:14px;">
        <div class="section-head">
          <h2 class="t-headline-sm">Detection Event History (Demo Sample)</h2>
          ${statusPill('DEMO / SIMULATED', 'warning')}
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Timestamp</th><th>Object Label</th><th>Confidence</th><th>Source</th><th>Classification</th></tr></thead>
            <tbody>
              ${events
                .map(
                  (e) => `<tr>
                  <td class="t-mono-sm c-muted tabular-nums">${esc(fmtTimeUtc(e.timestamp))}</td>
                  <td class="t-title-md">${esc(e.object_label)}</td>
                  <td class="t-mono-sm tabular-nums">${esc(e.confidence)}%</td>
                  <td class="t-mono-sm c-muted">${esc(e.source)}</td>
                  <td>${statusPill('DEMO', 'warning')}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <a href="#/ai-event-timeline" class="t-label-md c-muted">Open Full AI Event Timeline &amp; Evidence Inspector →</a>
      </div>

      <div class="col-4 panel" style="display:flex;flex-direction:column;gap:18px;">
        <h2 class="t-headline-sm" style="padding-bottom:10px;border-bottom:1px solid var(--outline-variant);">Model &amp; Threshold Configuration</h2>
        <div>
          <label class="field-label" for="ai-model-select">Supported Model</label>
          <select id="ai-model-select" class="select"><option>TBD — Select when companion PC active</option></select>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
            <label class="field-label" for="ai-conf-range" style="margin:0;">Confidence Threshold</label>
            <span id="ai-conf-val" class="t-mono-sm tabular-nums">75%</span>
          </div>
          <input id="ai-conf-range" class="range-input" type="range" min="40" max="95" value="75">
        </div>
        <label style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;">
          <span class="t-body-sm c-muted">Bounding-Box Overlay (Synced)</span>
          <input type="checkbox">
        </label>
        <div style="padding-top:14px;border-top:1px solid var(--outline-variant);">
          <span class="t-mono-sm c-muted">SAFETY BOUNDARY</span>
          <p class="t-body-sm c-muted" style="margin:4px 0 0;">Treat AI results as observations, not proof of threat or identity. AI output must never directly trigger hazardous movement.</p>
        </div>
      </div>
    </section>
  `;

  root.querySelector('#ai-conf-range')?.addEventListener('input', (e) => {
    root.querySelector('#ai-conf-val').textContent = `${e.target.value}%`;
  });
}

export async function renderAiEventTimeline(root, store) {
  const data = await store.api('/api/ai-events');
  const allEvents = data.events || [];
  let selectedId = allEvents[0]?.id || null;

  const sessions = [...new Set(allEvents.map((e) => e.session_id).filter(Boolean))];

  root.innerHTML = `
    ${pageHeader(
      'AI Event Timeline',
      'Chronological record of AI observation events, confidence scores, and associated snapshot references.',
      `<span class="t-mono-sm c-warning">DEMO / SIMULATED • OBSERVATIONS ONLY</span>`
    )}

    <section class="section-block" style="padding-bottom:18px;">
      <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;justify-content:space-between;">
        <div style="display:flex;flex-wrap:wrap;gap:14px;flex:1;">
          <div style="min-width:210px;flex:1;max-width:280px;">
            <label class="field-label" for="aet-search">Search Events</label>
            <input id="aet-search" class="input" type="text" placeholder="Filter by class or ID...">
          </div>
          <div style="min-width:160px;">
            <label class="field-label" for="aet-class">Detected Class</label>
            <select id="aet-class" class="select">
              <option value="all">All Classes</option>
              <option value="Person">Person</option>
              <option value="Obstacle">Obstacle</option>
              <option value="Motion Region">Motion Region</option>
            </select>
          </div>
          <div style="min-width:170px;">
            <label class="field-label" for="aet-session">Mission Session</label>
            <select id="aet-session" class="select">
              <option value="all">All Sessions</option>
              ${sessions.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
            </select>
          </div>
        </div>
        <span id="aet-count" class="t-mono-sm c-muted">${allEvents.length} EVENTS (DEMO)</span>
      </div>
    </section>

    <section class="grid-12">
      <div class="col-7" style="display:flex;flex-direction:column;gap:12px;">
        <div class="section-head">
          <h2 class="t-headline-sm">Chronological Detections</h2>
          <span class="t-mono-sm c-muted">NEWEST FIRST</span>
        </div>
        <div id="aet-list" style="display:flex;flex-direction:column;gap:12px;"></div>
      </div>

      <div class="col-5" style="display:flex;flex-direction:column;gap:14px;">
        <div class="section-head">
          <h2 class="t-headline-sm">Evidence Inspector</h2>
          <span id="aet-insp-id" class="t-mono-sm c-muted">${esc(selectedId || '—')}</span>
        </div>
        <div id="aet-inspector" class="panel" style="display:flex;flex-direction:column;gap:16px;"></div>
      </div>
    </section>
  `;

  const renderInspector = (ev) => {
    const insp = root.querySelector('#aet-inspector');
    const idLabel = root.querySelector('#aet-insp-id');
    if (!ev) {
      idLabel.textContent = '—';
      insp.innerHTML = `<div class="t-body-sm c-muted">Select an event to inspect its available evidence.</div>`;
      return;
    }
    idLabel.textContent = ev.id;
    insp.innerHTML = `
      <div class="media-frame" style="min-height:150px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;">
        <span class="material-symbols-outlined c-muted" style="font-size:28px;">hide_image</span>
        <div class="t-title-md">Snapshot Reference Unavailable</div>
        <div class="t-mono-sm c-muted">Unavailable (Camera Hardware TBD)</div>
      </div>
      <ul class="row-list">
        <li><span class="c-muted">Detected Class</span><span class="t-title-md">${esc(ev.object_label.replace(' (Sample)', ''))}</span></li>
        <li><span class="c-muted">Confidence Score</span><span class="t-mono-sm tabular-nums">${esc(ev.confidence)}%</span></li>
        <li><span class="c-muted">Timestamp</span><span class="t-mono-sm tabular-nums">${esc(fmtTimeUtc(ev.timestamp))}</span></li>
        <li><span class="c-muted">Mission Session</span><span class="t-mono-sm">${esc(ev.session_id || '—')}</span></li>
      </ul>
      <div>
        <span class="t-mono-sm c-muted" style="display:block;margin-bottom:4px;">INTERPRETATION RULE</span>
        <p class="t-body-sm c-muted" style="margin:0;">Detections are observations, not definitive threat assessments or identity verification.</p>
      </div>
    `;
  };

  const renderList = () => {
    const q = root.querySelector('#aet-search').value.trim().toLowerCase();
    const cls = root.querySelector('#aet-class').value;
    const ses = root.querySelector('#aet-session').value;
    const filtered = allEvents.filter(
      (e) =>
        (cls === 'all' || e.object_label.includes(cls)) &&
        (ses === 'all' || e.session_id === ses) &&
        (!q || e.object_label.toLowerCase().includes(q) || e.id.toLowerCase().includes(q))
    );
    root.querySelector('#aet-count').textContent = `${filtered.length} EVENTS (DEMO)`;
    const listEl = root.querySelector('#aet-list');
    listEl.innerHTML = filtered.length
      ? filtered
          .map(
            (e) => `
      <div class="clickable-row ${e.id === selectedId ? 'selected' : ''}" data-eid="${esc(e.id)}">
        <div style="min-width:0;">
          <div class="t-title-md"><span class="t-mono-sm c-muted">${esc(e.id)}</span> ${esc(e.object_label)}</div>
          <div class="t-mono-sm c-muted" style="margin-top:4px;">${esc(fmtTimeUtc(e.timestamp))} • ${esc(e.session_id || '—')} • ${esc(e.source)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;">
          <span class="t-mono-sm tabular-nums">${esc(e.confidence)}%</span>
          ${statusPill('DEMO', 'warning')}
        </div>
      </div>`
          )
          .join('')
      : `<div class="empty-state t-body-sm">No matching AI events. Try clearing your filters.</div>`;

    listEl.querySelectorAll('[data-eid]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedId = el.dataset.eid;
        renderList();
        renderInspector(allEvents.find((x) => x.id === selectedId));
      });
    });
    renderInspector(filtered.find((x) => x.id === selectedId) || filtered[0]);
  };

  ['#aet-search', '#aet-class', '#aet-session'].forEach((sel) => {
    root.querySelector(sel)?.addEventListener('input', renderList);
    root.querySelector(sel)?.addEventListener('change', renderList);
  });
  renderList();
}

export async function renderAlerts(root, store) {
  const permitted = canControl(store);
  const data = await store.api('/api/alerts');
  const alerts = data.alerts || [];

  root.innerHTML = `
    ${pageHeader(
      'Alerts & Notifications',
      'Severity-tagged system, safety, hardware, and connection alerts with acknowledge and resolve workflows.',
      statusPill(`${alerts.filter((a) => a.status === 'Active').length} Active Alerts`, alerts.some((a) => a.status === 'Active' && a.severity === 'Critical') ? 'error' : 'warning')
    )}

    <section class="section-block no-border">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>ID</th><th>Timestamp (UTC)</th><th>Severity</th><th>Source</th><th>Alert</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${alerts
              .map((a) => {
                const sevVar = a.severity === 'Critical' ? 'error' : a.severity === 'Warning' ? 'warning' : 'neutral';
                const stVar = a.status === 'Resolved' ? 'success' : a.status === 'Acknowledged' ? 'neutral' : 'warning';
                return `
                <tr>
                  <td class="t-mono-sm">${esc(a.id)}</td>
                  <td class="t-mono-sm c-muted tabular-nums">${esc(fmtTimeUtc(a.created_at))}</td>
                  <td>${statusPill(a.severity, sevVar)}</td>
                  <td class="t-mono-sm c-muted">${esc(a.source)}</td>
                  <td>
                    <div class="t-title-md">${esc(a.title)}</div>
                    <div class="t-body-sm c-muted">${esc(a.message)}</div>
                  </td>
                  <td>${statusPill(a.status, stVar)}</td>
                  <td>
                    <div style="display:flex;gap:6px;">
                      <button type="button" class="btn btn-sm al-act" data-id="${esc(a.id)}" data-act="ack" ${!permitted || a.status !== 'Active' ? 'disabled' : ''}>Acknowledge</button>
                      <button type="button" class="btn btn-sm al-act" data-id="${esc(a.id)}" data-act="resolve" ${!permitted || a.status === 'Resolved' ? 'disabled' : ''}>Resolve</button>
                    </div>
                  </td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  root.querySelectorAll('.al-act').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await store.api(`/api/alerts/${btn.dataset.id}/${btn.dataset.act}`, { method: 'POST' });
      await store.refreshState();
      renderAlerts(root, store);
    });
  });
}

export async function renderLogs(root, store) {
  root.innerHTML = `
    ${pageHeader(
      'Logs & History',
      'Searchable audit record of commands, mode transitions, faults, and operator actions in UTC.',
      `<span class="t-mono-sm c-muted">RETENTION: 1,000 EVENTS (LOCAL)</span>
       <a href="/api/logs/export.csv" class="btn btn-sm">Export CSV (UTC)</a>`
    )}

    <section class="section-block" style="padding-bottom:18px;">
      <div class="strip-4">
        <div>
          <label class="field-label" for="log-search">Search</label>
          <input id="log-search" class="input" type="text" placeholder="Search description, actor, source...">
        </div>
        <div>
          <label class="field-label" for="log-category">Event Type</label>
          <select id="log-category" class="select">
            <option value="all">All Types</option>
            <option value="command">Command</option>
            <option value="mode">Mode Change</option>
            <option value="connection">Connection</option>
            <option value="safety">Safety / E-Stop</option>
            <option value="security">Security / Auth</option>
            <option value="diagnostics">Diagnostics</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="log-source">Component</label>
          <select id="log-source" class="select">
            <option value="all">All Components</option>
            <option value="esp32-core">esp32-core</option>
            <option value="ws-transport">ws-transport</option>
            <option value="motor-ctrl">motor-ctrl</option>
            <option value="auth-guard">auth-guard</option>
            <option value="camera-svc">camera-svc</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="log-severity">Severity</label>
          <select id="log-severity" class="select">
            <option value="all">All Severities</option>
            <option value="Info">Info</option>
            <option value="Warning">Warning</option>
            <option value="Critical">Critical</option>
          </select>
        </div>
      </div>
    </section>

    <section class="section-block no-border">
      <div class="section-head">
        <h2 class="t-headline-sm">Event Stream</h2>
        <span class="t-mono-sm c-muted">TIMEZONE: UTC (ISO-8601)</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Timestamp (UTC)</th><th>Category</th><th>Source</th><th>Actor</th><th>Severity</th><th>Description</th></tr></thead>
          <tbody id="logs-tbody"><tr><td colspan="6" class="c-muted">Loading...</td></tr></tbody>
        </table>
      </div>
    </section>
  `;

  const loadLogs = async () => {
    const q = encodeURIComponent(root.querySelector('#log-search').value.trim());
    const cat = encodeURIComponent(root.querySelector('#log-category').value);
    const src = encodeURIComponent(root.querySelector('#log-source').value);
    const sev = encodeURIComponent(root.querySelector('#log-severity').value);
    const res = await store.api(`/api/logs?search=${q}&category=${cat}&source=${src}&severity=${sev}&limit=250`);
    const tbody = root.querySelector('#logs-tbody');
    if (!tbody) return;
    const logs = res.logs || [];
    tbody.innerHTML = logs.length
      ? logs
          .map((l) => {
            const varCls = l.severity === 'Critical' ? 'error' : l.severity === 'Warning' ? 'warning' : 'success';
            return `
        <tr>
          <td class="t-mono-sm c-muted tabular-nums" style="white-space:nowrap;">${esc(l.timestamp)}</td>
          <td class="t-mono-sm">${esc(l.category)}</td>
          <td class="t-mono-sm c-muted">${esc(l.source)}</td>
          <td class="t-mono-sm c-muted">${esc(l.actor)}</td>
          <td>${statusPill(l.severity, varCls)}</td>
          <td>${esc(l.description)}</td>
        </tr>`;
          })
          .join('')
      : `<tr><td colspan="6" class="empty-state">No matching logs found. Try adjusting search or filters.</td></tr>`;
  };

  ['#log-search', '#log-category', '#log-source', '#log-severity'].forEach((sel) => {
    root.querySelector(sel)?.addEventListener('input', loadLogs);
    root.querySelector(sel)?.addEventListener('change', loadLogs);
  });
  await loadLogs();
}

export async function renderAnalytics(root, store) {
  const data = await store.api('/api/analytics');
  const sum = data.summary || {};
  const volts = (data.telemetry || []).map((t) => Number(t.voltage));

  root.innerHTML = `
    ${pageHeader(
      'Analytics & Reports',
      'Operating time, mission duration summaries, battery voltage trends, and exportable reports.',
      `<div class="no-print" style="display:flex;gap:8px;">
         <a href="/api/logs/export.csv" class="btn btn-sm">Export Audit CSV</a>
         <button id="ar-print-btn" type="button" class="btn btn-primary btn-sm">Print / Save PDF Report</button>
       </div>`
    )}

    <section class="section-block">
      <div class="strip-5">
        <div class="kv-col"><span class="t-label-sm c-muted">Recorded Missions</span><span class="t-headline-lg t-mono-md tabular-nums">${esc(sum.mission_count)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Total Mission Time</span><span class="t-headline-lg t-mono-md tabular-nums">${esc(fmtDuration(sum.total_mission_s))}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Total Commands</span><span class="t-headline-lg t-mono-md tabular-nums">${esc(sum.total_commands)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Voltage (Min/Avg/Max)</span><span class="t-mono-md tabular-nums">${esc(sum.min_voltage)} / ${esc(sum.avg_voltage)} / ${esc(sum.max_voltage)} V</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Demo AI Events</span><span class="t-headline-lg t-mono-md tabular-nums">${esc(sum.ai_demo_events)}</span></div>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <h2 class="t-headline-sm">Battery Performance Trend</h2>
        <span class="t-mono-sm c-muted">VOLTS (V)</span>
      </div>
      ${renderLineChartSvg(volts, { min: 10.5, max: 12.6, stroke: '#FFFFFF', unit: 'V', label: 'Analytics voltage chart' })}
    </section>

    <section class="section-block no-border">
      <h2 class="t-headline-sm">Mission Session Report Summary</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>ID</th><th>Mission Name</th><th>Operator</th><th>Status</th><th>Duration</th><th>Commands</th><th>Alerts</th></tr></thead>
          <tbody>
            ${(data.missions || [])
              .map(
                (m) => `<tr>
                <td class="t-mono-sm">${esc(m.id)}</td>
                <td class="t-title-md">${esc(m.name)}</td>
                <td class="t-mono-sm c-muted">${esc(m.operator_username)}</td>
                <td>${statusPill(m.status, m.status === 'Active' ? 'success' : 'neutral')}</td>
                <td class="t-mono-sm tabular-nums">${esc(fmtDuration(m.duration_s))}</td>
                <td class="t-mono-sm tabular-nums">${esc(m.command_count)}</td>
                <td class="t-mono-sm tabular-nums">${esc(m.alert_count)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  root.querySelector('#ar-print-btn')?.addEventListener('click', () => window.print());
}
