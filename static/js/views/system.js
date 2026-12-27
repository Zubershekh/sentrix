import { canControl, esc, fmtTimeUtc, pageHeader, statusPill } from '../ui.js';

export function renderDeviceManagement(root, store) {
  const s = store.rover;
  if (!s) return;
  const hw = [
    { comp: 'Main Controller', model: 'ESP32 DevKit (Simulated Prototype)', status: 'Online (Sim)', var: 'success' },
    { comp: 'Drive Motors (x6)', model: '6-Wheel Differential Chassis', status: 'Ready (Simulated)', var: 'success' },
    { comp: 'Ultrasonic Sensor', model: 'HC-SR04 Distance Module', status: 'Active (Simulated)', var: 'success' },
    { comp: 'IR Proximity Sensor', model: 'Digital IR Obstacle Channel', status: 'Active (Simulated)', var: 'success' },
    { comp: 'Wheel Encoders', model: '—', status: 'Not Installed', var: 'neutral' },
    { comp: 'Current Sensor', model: '—', status: 'Not Installed', var: 'neutral' },
    { comp: 'GPS Receiver', model: '—', status: 'Not Installed', var: 'neutral' },
    { comp: 'Camera Module', model: 'ESP32-CAM / USB / IP (TBD)', status: 'Unavailable (TBD)', var: 'warning' },
    { comp: 'AI Processor', model: 'Laptop / Companion PC (TBD)', status: 'Offline (TBD)', var: 'neutral' },
  ];

  root.innerHTML = `
    ${pageHeader('Device Management', 'Robot identity, registered hardware inventory, firmware/software versions, and update history.', statusPill(`${s.robot_id} • ${s.firmware_version}`, 'success'))}

    <section class="section-block">
      <div class="strip-4">
        <div class="kv-col"><span class="t-label-sm c-muted">Robot Identity</span><span class="t-mono-md">${esc(s.robot_id)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Firmware Version</span><span class="t-mono-md">${esc(s.firmware_version)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Station Software</span><span class="t-mono-md">v1.0.0</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Control Transport</span><span class="t-mono-md">${esc(s.transport_mode)} WebSocket</span></div>
      </div>
    </section>

    <section class="section-block">
      <h2 class="t-headline-sm">Installed &amp; Conditional Hardware Inventory</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Component</th><th>Specification / Model</th><th>Status</th></tr></thead>
          <tbody>
            ${hw
              .map(
                (h) => `<tr>
                <td class="t-title-md">${esc(h.comp)}</td>
                <td class="t-mono-sm c-muted">${esc(h.model)}</td>
                <td>${statusPill(h.status, h.var)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="section-block no-border">
      <h2 class="t-headline-sm">Firmware Update History</h2>
      <p class="t-body-sm c-muted" style="margin:0;">OTA updates are disabled until physical ESP32 signing and safe rollback checks are implemented.</p>
      <ul class="row-list">
        <li><span><span class="t-mono-sm">v1.0.0-proto</span> — Initial TECHEXPO 2027 safety &amp; WebSocket baseline</span><span class="t-mono-sm c-muted">Active</span></li>
      </ul>
    </section>
  `;
}

export async function renderNetworkConnectivity(root, store) {
  const s = store.rover;
  if (!s) return;
  const logsData = await store.api('/api/logs?category=connection&limit=10');

  root.innerHTML = `
    ${pageHeader(
      'Network & Connectivity',
      'Wi-Fi link status, IP address, WebSocket latency, and connection-loss diagnostics.',
      `<button id="nc-ping-btn" type="button" class="btn btn-sm">Ping Controller (WS)</button>`
    )}

    <div id="nc-ping-res" class="callout-left" hidden></div>

    <section class="section-block">
      <div class="strip-5">
        <div class="kv-col"><span class="t-label-sm c-muted">Wi-Fi SSID</span><span class="t-mono-md">${esc(s.network.wifi_ssid)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Device IP</span><span class="t-mono-md">${esc(s.network.ip_address)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Signal Strength</span><span class="t-mono-md tabular-nums" data-bind="nc-rssi">${esc(s.network.rssi_dbm)} dBm</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">WebSocket Status</span><span class="t-label-md c-success">${esc(store.wsStatus)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Latency / Errors</span><span class="t-mono-md tabular-nums" data-bind="nc-lat">${esc(s.network.latency_ms)} ms • ${esc(s.network.comm_errors)} err</span></div>
      </div>
    </section>

    <section class="section-block no-border">
      <h2 class="t-headline-sm">Connection &amp; Link Event History</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Timestamp (UTC)</th><th>Source</th><th>Actor</th><th>Severity</th><th>Description</th></tr></thead>
          <tbody>
            ${(logsData.logs || [])
              .map(
                (l) => `<tr>
                <td class="t-mono-sm c-muted tabular-nums">${esc(l.timestamp)}</td>
                <td class="t-mono-sm">${esc(l.source)}</td>
                <td class="t-mono-sm c-muted">${esc(l.actor)}</td>
                <td>${statusPill(l.severity, l.severity === 'Warning' ? 'warning' : 'success')}</td>
                <td>${esc(l.description)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  root.querySelector('#nc-ping-btn')?.addEventListener('click', () => {
    const start = performance.now();
    const sent = store.sendWs('system.ping');
    const out = root.querySelector('#nc-ping-res');
    out.hidden = false;
    if (!sent) {
      out.classList.add('err');
      out.textContent = 'WebSocket is not open; ping cannot be sent.';
      return;
    }
    const rtt = Math.max(1, Math.round(performance.now() - start));
    out.classList.remove('err');
    out.textContent = `WebSocket ping dispatched at ${new Date().toISOString()} (client dispatch ${rtt} ms; rover telemetry RTT ${store.rover?.network.latency_ms} ms).`;
  });

  return {
    onTelemetry(st) {
      const r = st.rover;
      if (!r) return;
      const rssi = root.querySelector('[data-bind="nc-rssi"]');
      const lat = root.querySelector('[data-bind="nc-lat"]');
      if (rssi) rssi.textContent = `${r.network.rssi_dbm} dBm`;
      if (lat) lat.textContent = `${r.network.latency_ms} ms • ${r.network.comm_errors} err`;
    },
  };
}

export async function renderSettings(root, store) {
  const permitted = canControl(store);
  const isAdmin = store.user?.role === 'Admin';
  const data = await store.api('/api/settings');
  const cfg = data.settings || {};
  const bounds = data.firmware_bounds || {};

  root.innerHTML = `
    ${pageHeader(
      'Settings & Configuration',
      'Validated application and robot configuration. Motion bounds are enforced server-side and in firmware.',
      `<button id="st-save-btn" type="button" class="btn btn-primary" ${permitted ? '' : 'disabled'}>Save Configuration</button>`
    )}

    <div id="st-saved-banner" class="callout-left" hidden></div>

    <form id="st-form" class="section-block">
      <div class="grid-2">
        <div class="panel" style="display:flex;flex-direction:column;gap:16px;">
          <h2 class="t-headline-sm" style="padding-bottom:10px;border-bottom:1px solid var(--outline-variant);">General</h2>
          <div class="grid-2" style="gap:16px;">
            <div>
              <label class="field-label" for="cfg-name">Robot Display Name</label>
              <input id="cfg-name" name="robot_name" class="input t-mono-sm" value="${esc(cfg.robot_name || 'SENTRIX-01')}" ${permitted ? '' : 'disabled'}>
            </div>
            <div>
              <label class="field-label" for="cfg-time">Date / Time Format</label>
              <select id="cfg-time" name="time_format" class="select" ${permitted ? '' : 'disabled'}>
                <option value="ISO-8601 UTC" ${cfg.time_format === 'ISO-8601 UTC' ? 'selected' : ''}>ISO-8601 UTC</option>
                <option value="24-Hour Local" ${cfg.time_format === '24-Hour Local' ? 'selected' : ''}>24-Hour Local</option>
              </select>
            </div>
          </div>
        </div>

        <div class="panel" style="display:flex;flex-direction:column;gap:16px;">
          <div class="section-head" style="padding-bottom:10px;border-bottom:1px solid var(--outline-variant);">
            <h2 class="t-headline-sm">Control &amp; Motion Bounds</h2>
            <span class="t-mono-sm c-warning">FIRMWARE-BOUNDED</span>
          </div>
          <div class="grid-3" style="gap:16px;">
            <div>
              <label class="field-label" for="cfg-pwm">Speed Limit (${bounds.min_pwm}–${bounds.max_pwm}%)</label>
              <input id="cfg-pwm" name="speed_limit_pwm" type="number" min="${bounds.min_pwm}" max="${bounds.max_pwm}" class="input t-mono-sm" value="${esc(cfg.speed_limit_pwm || 40)}" ${permitted ? '' : 'disabled'}>
            </div>
            <div>
              <label class="field-label" for="cfg-lease">Lease (${bounds.min_lease_ms}–${bounds.max_lease_ms} ms)</label>
              <input id="cfg-lease" name="command_lease_ms" type="number" min="${bounds.min_lease_ms}" max="${bounds.max_lease_ms}" class="input t-mono-sm" value="${esc(cfg.command_lease_ms || 300)}" ${permitted ? '' : 'disabled'}>
            </div>
            <div>
              <label class="field-label" for="cfg-joy">Joystick Sensitivity</label>
              <select id="cfg-joy" name="joystick_sensitivity" class="select" ${permitted ? '' : 'disabled'}>
                <option value="Linear (1.0x)" ${cfg.joystick_sensitivity === 'Linear (1.0x)' ? 'selected' : ''}>Linear (1.0x)</option>
                <option value="Precision (0.6x)" ${cfg.joystick_sensitivity === 'Precision (0.6x)' ? 'selected' : ''}>Precision (0.6x)</option>
              </select>
            </div>
          </div>
        </div>

        <div class="panel" style="display:flex;flex-direction:column;gap:16px;">
          <h2 class="t-headline-sm" style="padding-bottom:10px;border-bottom:1px solid var(--outline-variant);">Sensors &amp; Alerts</h2>
          <div class="grid-2" style="gap:16px;">
            <div>
              <label class="field-label" for="cfg-unit">Distance Units</label>
              <select id="cfg-unit" name="distance_unit" class="select" ${permitted ? '' : 'disabled'}>
                <option value="cm" ${cfg.distance_unit === 'cm' ? 'selected' : ''}>Centimeters (cm)</option>
                <option value="m" ${cfg.distance_unit === 'm' ? 'selected' : ''}>Meters (m)</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="cfg-stale">Stale Threshold (s)</label>
              <input id="cfg-stale" name="stale_threshold_s" type="number" min="2" max="30" class="input t-mono-sm" value="${esc(cfg.stale_threshold_s || 5)}" ${permitted ? '' : 'disabled'}>
            </div>
          </div>
        </div>

        <div class="panel" style="display:flex;flex-direction:column;gap:16px;">
          <div class="section-head" style="padding-bottom:10px;border-bottom:1px solid var(--outline-variant);">
            <h2 class="t-headline-sm">Camera &amp; AI</h2>
            <span class="t-mono-sm c-muted">UNAVAILABLE (TBD)</span>
          </div>
          <p class="t-body-sm c-muted" style="margin:0;">Camera source, resolution, AI model selection, and confidence thresholds remain disabled until camera and companion AI hardware are connected.</p>
          <div>
            <label class="field-label" for="cfg-timeout">Session Timeout (Minutes • Admin Only)</label>
            <input id="cfg-timeout" name="session_timeout_min" type="number" min="5" max="480" class="input t-mono-sm" value="${esc(cfg.session_timeout_min || 60)}" ${isAdmin ? '' : 'disabled'}>
          </div>
        </div>
      </div>
    </form>

    <section class="section-block no-border">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
        <div>
          <h2 class="t-headline-sm">System &amp; Controlled Restart</h2>
          <p class="t-body-sm c-muted" style="margin:2px 0 0;">Firmware ${esc(store.rover?.firmware_version || 'v1.0.0-proto')} • Restarting never bypasses Standby startup safety.</p>
        </div>
        <div style="display:flex;gap:8px;">
          <button id="st-backup-btn" type="button" class="btn">Backup Config JSON</button>
          <button id="st-restart-btn" type="button" class="btn btn-danger-outline" ${isAdmin ? '' : 'disabled'}>Controlled Restart</button>
        </div>
      </div>
    </section>
  `;

  root.querySelector('#st-save-btn')?.addEventListener('click', async () => {
    const form = root.querySelector('#st-form');
    const payload = {};
    new FormData(form).forEach((v, k) => {
      if (k === 'session_timeout_min' && !isAdmin) return;
      payload[k] = v;
    });
    const banner = root.querySelector('#st-saved-banner');
    try {
      await store.api('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
      await store.refreshState();
      banner.hidden = false;
      banner.classList.remove('err');
      banner.textContent = 'Configuration validated and persisted. Motion bounds remain enforced in firmware.';
    } catch (err) {
      banner.hidden = false;
      banner.classList.add('err');
      banner.textContent = err.message;
    }
  });

  root.querySelector('#st-backup-btn')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sentrix-config-backup.json';
    a.click();
  });

  root.querySelector('#st-restart-btn')?.addEventListener('click', async () => {
    if (!confirm('Execute controlled restart into Standby?')) return;
    await store.api('/api/system/restart', { method: 'POST' });
    await store.refreshState();
    renderSettings(root, store);
  });
}

export async function renderSecurityUsers(root, store) {
  const isAdmin = store.user?.role === 'Admin';
  const permitted = canControl(store);
  const s = store.rover;
  const usersData = isAdmin ? await store.api('/api/users') : { users: [] };
  const secLogs = await store.api('/api/logs?category=security&limit=12');

  root.innerHTML = `
    ${pageHeader(
      'Security & User Management',
      'Authenticated sessions, role-based permissions (Admin / Operator / Viewer), single-controller locking, and access audit history.',
      statusPill(`Signed in: ${store.user?.username} (${store.user?.role})`, 'success')
    )}

    <section class="section-block">
      <div class="grid-2">
        <div class="panel" style="display:flex;flex-direction:column;gap:12px;">
          <h2 class="t-headline-sm">Active Movement Controller Lock</h2>
          <div class="t-body-sm c-muted">Current Lock Owner: <strong style="color:var(--on-surface);">${esc(s?.controller_lock.owner || 'Unclaimed')}</strong></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="su-claim" type="button" class="btn btn-sm" ${permitted ? '' : 'disabled'}>Claim Control Lock</button>
            <button id="su-release" type="button" class="btn btn-sm" ${permitted ? '' : 'disabled'}>Release Lock</button>
            <button id="su-force" type="button" class="btn btn-danger-outline btn-sm" ${isAdmin ? '' : 'disabled'}>Admin Force Handoff</button>
          </div>
        </div>

        <form id="su-pw-form" class="panel" style="display:flex;flex-direction:column;gap:12px;">
          <h2 class="t-headline-sm">Change My Password</h2>
          <div style="display:flex;gap:8px;align-items:flex-end;">
            <div style="flex:1;">
              <label class="field-label" for="su-new-pw">New Password (min 8 chars)</label>
              <input id="su-new-pw" class="input" type="password" minlength="8" required>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Update</button>
          </div>
          <div id="su-pw-msg" class="t-body-sm c-success" hidden></div>
        </form>
      </div>
    </section>

    ${
      isAdmin
        ? `<section class="section-block">
            <div class="section-head">
              <h2 class="t-headline-sm">User Accounts (Admin)</h2>
              <span class="t-mono-sm c-muted">${usersData.users.length} REGISTERED</span>
            </div>
            <form id="su-create-user" style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;">
              <div><label class="field-label">Username</label><input name="username" class="input" required></div>
              <div><label class="field-label">Display Name</label><input name="display_name" class="input" required></div>
              <div>
                <label class="field-label">Role</label>
                <select name="role" class="select"><option>Operator</option><option>Viewer</option><option>Admin</option></select>
              </div>
              <div><label class="field-label">Password</label><input name="password" type="password" minlength="8" class="input" required></div>
              <button type="submit" class="btn btn-primary btn-sm">Create User</button>
            </form>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Username</th><th>Display Name</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  ${usersData.users
                    .map(
                      (u) => `<tr>
                      <td class="t-mono-sm">${esc(u.username)}</td>
                      <td>${esc(u.display_name)}</td>
                      <td>${statusPill(u.role, u.role === 'Admin' ? 'warning' : 'neutral')}</td>
                      <td>${statusPill(u.active ? 'Active' : 'Disabled', u.active ? 'success' : 'error')}</td>
                      <td>
                        ${
                          u.username !== store.user.username
                            ? `<button type="button" class="btn btn-sm su-toggle-active" data-uid="${u.id}" data-active="${u.active ? 0 : 1}">${u.active ? 'Disable' : 'Enable'}</button>`
                            : `<span class="t-mono-sm c-muted">Current</span>`
                        }
                      </td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </section>`
        : ''
    }

    <section class="section-block no-border">
      <h2 class="t-headline-sm">Access &amp; Security Audit History</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Timestamp (UTC)</th><th>Actor</th><th>Severity</th><th>Description</th></tr></thead>
          <tbody>
            ${(secLogs.logs || [])
              .map(
                (l) => `<tr>
                <td class="t-mono-sm c-muted tabular-nums">${esc(l.timestamp)}</td>
                <td class="t-mono-sm">${esc(l.actor)}</td>
                <td>${statusPill(l.severity, l.severity === 'Warning' ? 'warning' : 'success')}</td>
                <td>${esc(l.description)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  root.querySelector('#su-claim')?.addEventListener('click', async () => {
    await store.api('/api/control/lock', { method: 'POST', body: JSON.stringify({ action: 'claim' }) });
    await store.refreshState();
    renderSecurityUsers(root, store);
  });
  root.querySelector('#su-release')?.addEventListener('click', async () => {
    await store.api('/api/control/lock', { method: 'POST', body: JSON.stringify({ action: 'release' }) });
    await store.refreshState();
    renderSecurityUsers(root, store);
  });
  root.querySelector('#su-force')?.addEventListener('click', async () => {
    await store.api('/api/control/lock', { method: 'POST', body: JSON.stringify({ action: 'claim', force: true }) });
    await store.refreshState();
    renderSecurityUsers(root, store);
  });

  root.querySelector('#su-pw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const new_password = root.querySelector('#su-new-pw').value;
    await store.api('/api/auth/password', { method: 'POST', body: JSON.stringify({ new_password }) });
    const msg = root.querySelector('#su-pw-msg');
    msg.hidden = false;
    msg.textContent = 'Password updated cleanly.';
    root.querySelector('#su-new-pw').value = '';
  });

  root.querySelector('#su-create-user')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    await store.api('/api/users', { method: 'POST', body: JSON.stringify(payload) });
    renderSecurityUsers(root, store);
  });

  root.querySelectorAll('.su-toggle-active').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await store.api(`/api/users/${btn.dataset.uid}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: btn.dataset.active === '1' }),
      });
      renderSecurityUsers(root, store);
    });
  });
}

export function renderAboutSentrix(root, store) {
  const s = store.rover;
  root.innerHTML = `
    ${pageHeader('About SENTRIX', 'TECHEXPO 2027 Rover Control Station — Architecture, Safety Principles, and Credits.', statusPill('SENTRIX v1.0.0', 'neutral'))}

    <section class="section-block">
      <h2 class="t-headline-sm">Project Overview &amp; Objectives</h2>
      <p class="t-body-md c-muted" style="margin:0;max-width:820px;">
        SENTRIX is a 6-wheel surveillance and telemetry rover platform built for TECHEXPO 2027. The control station unifies rover operation, live surveillance, AI-assisted observation, sensor and power monitoring, diagnostics, reporting, and role-based user administration.
      </p>
    </section>

    <section class="section-block">
      <h2 class="t-headline-sm">Architecture &amp; Safety Principles</h2>
      <div class="grid-2">
        <div class="panel kv-col">
          <span class="t-title-md">Firmware-Owned Safety Loop</span>
          <span class="t-body-sm c-muted">ESP32 firmware owns motor actuation, speed caps (≤ 60% PWM), 300 ms dead-man movement leases, and Standby startup/reconnect guarantees.</span>
        </div>
        <div class="panel kv-col">
          <span class="t-title-md">Hardware-Aware Telemetry</span>
          <span class="t-body-sm c-muted">Distinguishes Live, Simulated, Stale, and Unavailable/Not Installed states—never fabricating measurements for absent sensors.</span>
        </div>
      </div>
    </section>

    <section class="section-block no-border">
      <h2 class="t-headline-sm">Software &amp; Firmware Versions</h2>
      <ul class="row-list">
        <li><span class="c-muted">Station Web UI &amp; Broker</span><span class="t-mono-sm">v1.0.0 (Python aiohttp + ES Modules)</span></li>
        <li><span class="c-muted">Controller Firmware Target</span><span class="t-mono-sm">${esc(s?.firmware_version || 'v1.0.0-proto')}</span></li>
        <li><span class="c-muted">Module Scope Coverage</span><span class="t-mono-sm">21 / 21 Planned Modules Implemented</span></li>
      </ul>
    </section>
  `;
}
