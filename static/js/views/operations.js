import { canControl, esc, fmtDuration, fmtTimeUtc, pageHeader, renderLineChartSvg, statusPill } from '../ui.js';

export function renderOverview(root, store) {
  const s = store.rover;
  if (!s) {
    root.innerHTML = `<div class="t-body-md c-muted">Loading telemetry...</div>`;
    return;
  }
  const volts = store.telemetryHistory.map((p) => Number(p.voltage));
  const moveText = s.estop_latched ? 'HALTED (E-STOP)' : s.movement_enabled ? 'Enabled' : 'Disabled';

  root.innerHTML = `
    ${pageHeader(
      'Overview Dashboard',
      'Operational summary for SENTRIX-01 (ESP32 DevKit + Local Wi-Fi WebSocket).',
      `<span class="t-mono-sm c-muted" data-bind="ov-freshness">${esc(s.data_quality.toUpperCase())} PROTOTYPE • ${esc(fmtTimeUtc(s.last_sync))}</span>`
    )}

    <section class="section-block" aria-label="Robot status summary">
      <div class="strip-6">
        <div class="kv-col"><span class="t-label-sm c-muted">Robot ID</span><span class="t-mono-md">${esc(s.robot_id)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Connection</span><span class="t-label-md c-success" data-bind="ov-conn">${esc(s.connection_state)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Mode</span><span class="t-label-md" data-bind="ov-mode">${esc(s.mode)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Uptime</span><span class="t-mono-md tabular-nums" data-bind="ov-uptime">${esc(s.uptime)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Last Sync</span><span class="t-mono-sm tabular-nums" data-bind="ov-sync">${esc(fmtTimeUtc(s.last_sync))}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Movement</span><span class="t-mono-sm" data-bind="ov-move">${esc(moveText)}</span></div>
      </div>
    </section>

    <section class="section-block" aria-label="Subsystem summary">
      <div class="section-head">
        <h2 class="t-headline-sm">Subsystem Status</h2>
        <span class="t-mono-sm c-muted">6 SUBSYSTEMS</span>
      </div>
      <div class="grid-3">
        <div class="kv-col">
          <div style="display:flex;justify-content:space-between;gap:8px;"><span class="t-title-md">Battery &amp; Power</span><span class="t-mono-sm c-success">Simulated</span></div>
          <span class="t-mono-md tabular-nums" style="font-size:20px;line-height:26px;" data-bind="ov-volts">${esc(s.sensors.voltage_v)} V</span>
          <span class="t-mono-sm c-muted" data-bind="ov-bat-sub">Est: ${esc(s.sensors.battery_pct)}% • Current: Unavailable</span>
        </div>
        <div class="kv-col">
          <div style="display:flex;justify-content:space-between;gap:8px;"><span class="t-title-md">Wi-Fi &amp; WebSocket</span><span class="t-mono-sm c-success">Online</span></div>
          <span class="t-mono-md tabular-nums" style="font-size:20px;line-height:26px;" data-bind="ov-rssi">${esc(s.network.rssi_dbm)} dBm</span>
          <span class="t-mono-sm c-muted" data-bind="ov-net-sub">Latency: ${esc(s.network.latency_ms)} ms • ${esc(s.network.ip_address)}</span>
        </div>
        <div class="kv-col">
          <div style="display:flex;justify-content:space-between;gap:8px;"><span class="t-title-md">Motor Subsystem</span><span class="t-mono-sm c-muted" data-bind="ov-motor-mode">${esc(s.mode)}</span></div>
          <span class="t-mono-md tabular-nums" style="font-size:20px;line-height:26px;" data-bind="ov-pwm">${esc(s.motion.pwm_pct)}% PWM</span>
          <span class="t-mono-sm c-muted">RPM: Unavailable (No Encoder)</span>
        </div>
        <div class="kv-col">
          <div style="display:flex;justify-content:space-between;gap:8px;"><span class="t-title-md">Sensor Array</span><span class="t-mono-sm c-warning">Partial</span></div>
          <span class="t-mono-md tabular-nums" style="font-size:20px;line-height:26px;" data-bind="ov-us">${esc(s.sensors.ultrasonic_cm)} cm</span>
          <span class="t-mono-sm c-muted">Ultrasonic • IR • Temp • Voltage</span>
        </div>
        <div class="kv-col">
          <div style="display:flex;justify-content:space-between;gap:8px;"><span class="t-title-md">Camera Stream</span><span class="t-mono-sm c-muted">${esc(s.subsystems.camera.status)}</span></div>
          <span class="t-mono-md c-muted">${esc(s.subsystems.camera.detail)}</span>
          <span class="t-mono-sm c-muted">Conditional on camera module</span>
        </div>
        <div class="kv-col">
          <div style="display:flex;justify-content:space-between;gap:8px;"><span class="t-title-md">AI Service</span><span class="t-mono-sm c-muted">${esc(s.subsystems.ai_service.status)}</span></div>
          <span class="t-mono-md c-muted">${esc(s.subsystems.ai_service.detail)}</span>
          <span class="t-mono-sm c-muted">Observations only (never triggers motion)</span>
        </div>
      </div>
    </section>

    <div class="grid-12">
      <div class="col-7" style="display:flex;flex-direction:column;gap:32px;">
        <section class="panel" style="display:flex;flex-direction:column;gap:16px;">
          <div class="section-head">
            <h2 class="t-headline-sm">Session Voltage Trend</h2>
            <span class="t-mono-sm c-muted">VOLTS (V) • RECENT SAMPLES</span>
          </div>
          <div data-bind="ov-chart">${renderLineChartSvg(volts, { min: 10.5, max: 12.6, stroke: '#FFFFFF', unit: 'V', label: 'Session voltage trend' })}</div>
        </section>

        <section class="panel" style="display:flex;flex-direction:column;gap:16px;">
          <h2 class="t-headline-sm">Quick Navigation</h2>
          <div class="grid-2" style="gap:16px 28px;">
            <ul class="row-list">
              <li><a href="#/robot-control" class="t-label-lg">Robot Control</a><span class="t-mono-sm c-muted">→</span></li>
              <li><a href="#/motor-management" class="t-label-lg">Motor Management</a><span class="t-mono-sm c-muted">→</span></li>
              <li><a href="#/sensor-monitoring" class="t-label-lg">Sensor Monitoring</a><span class="t-mono-sm c-muted">→</span></li>
            </ul>
            <ul class="row-list">
              <li><a href="#/alerts-notifications" class="t-label-lg">Alerts &amp; Notifications</a><span class="t-mono-sm c-muted">→</span></li>
              <li><a href="#/mission-sessions" class="t-label-lg">Mission Sessions</a><span class="t-mono-sm c-muted">→</span></li>
              <li><a href="#/operating-modes" class="t-label-lg">Operating Modes</a><span class="t-mono-sm c-muted">→</span></li>
            </ul>
          </div>
        </section>
      </div>

      <div class="col-5" style="display:flex;flex-direction:column;gap:32px;">
        <section class="panel" style="display:flex;flex-direction:column;gap:10px;">
          <div class="section-head">
            <h2 class="t-headline-sm">Last Command</h2>
            <span class="t-mono-sm c-success" data-bind="ov-ack">${esc(s.last_command.ack)}</span>
          </div>
          <span class="t-mono-sm" data-bind="ov-cmd">${esc(s.last_command.type)} • ${esc(s.last_command.reqId)} • ${esc(fmtTimeUtc(s.last_command.timestamp))}</span>
          <span class="t-body-sm c-muted">Active Mission: ${s.active_mission ? esc(s.active_mission.name) : 'None (Start in Mission Sessions)'}</span>
        </section>

        <section class="panel" style="display:flex;flex-direction:column;gap:14px;">
          <div class="section-head">
            <h2 class="t-headline-sm">Recent Activity &amp; Alerts</h2>
            <a href="#/logs-events" class="t-label-sm c-muted">View Logs →</a>
          </div>
          <ul id="ov-recent-list" class="row-list"><li class="t-body-sm c-muted">Loading recent activity...</li></ul>
        </section>
      </div>
    </div>
  `;

  Promise.all([store.api('/api/alerts?status=Active'), store.api('/api/logs?limit=4')])
    .then(([alertsRes, logsRes]) => {
      const list = root.querySelector('#ov-recent-list');
      if (!list) return;
      const items = [
        ...(alertsRes.alerts || []).slice(0, 2).map((a) => ({
          dot: a.severity === 'Critical' ? 'dot-error' : 'dot-warning',
          title: `Alert: ${a.title}`,
          desc: a.message,
          ts: fmtTimeUtc(a.created_at),
        })),
        ...(logsRes.logs || []).slice(0, 3).map((l) => ({
          dot: l.severity === 'Critical' ? 'dot-error' : l.severity === 'Warning' ? 'dot-warning' : 'dot-success',
          title: `${l.source} (${l.category})`,
          desc: l.description,
          ts: fmtTimeUtc(l.timestamp),
        })),
      ].slice(0, 5);
      list.innerHTML = items
        .map(
          (it) => `
          <li>
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <span class="dot ${it.dot}"></span>
              <div style="min-width:0;">
                <div class="t-title-md" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.title)}</div>
                <div class="t-body-sm c-muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.desc)}</div>
              </div>
            </div>
            <span class="t-mono-sm c-muted tabular-nums" style="flex-shrink:0;">${esc(it.ts)}</span>
          </li>`
        )
        .join('');
    })
    .catch(() => {});

  return {
    onTelemetry(st) {
      const r = st.rover;
      if (!r) return;
      const set = (sel, txt) => {
        const el = root.querySelector(`[data-bind="${sel}"]`);
        if (el) el.textContent = txt;
      };
      set('ov-freshness', `${r.data_quality.toUpperCase()} PROTOTYPE • ${fmtTimeUtc(r.last_sync)}`);
      set('ov-conn', r.connection_state);
      set('ov-mode', r.mode);
      set('ov-uptime', r.uptime);
      set('ov-sync', fmtTimeUtc(r.last_sync));
      set('ov-move', r.estop_latched ? 'HALTED (E-STOP)' : r.movement_enabled ? 'Enabled' : 'Disabled');
      set('ov-volts', `${r.sensors.voltage_v} V`);
      set('ov-bat-sub', `Est: ${r.sensors.battery_pct}% • Current: Unavailable`);
      set('ov-rssi', `${r.network.rssi_dbm} dBm`);
      set('ov-net-sub', `Latency: ${r.network.latency_ms} ms • ${r.network.ip_address}`);
      set('ov-motor-mode', r.mode);
      set('ov-pwm', `${r.motion.pwm_pct}% PWM`);
      set('ov-us', `${r.sensors.ultrasonic_cm} cm`);
      set('ov-ack', r.last_command.ack);
      set('ov-cmd', `${r.last_command.type} • ${r.last_command.reqId} • ${fmtTimeUtc(r.last_command.timestamp)}`);
      const chart = root.querySelector('[data-bind="ov-chart"]');
      if (chart) {
        chart.innerHTML = renderLineChartSvg(
          st.telemetryHistory.map((p) => Number(p.voltage)),
          { min: 10.5, max: 12.6, stroke: '#FFFFFF', unit: 'V', label: 'Session voltage trend' }
        );
      }
    },
  };
}

export function renderRobotControl(root, store) {
  const s = store.rover;
  if (!s) return;
  const permitted = canControl(store);
  const owner = s.controller_lock.owner;
  const isOwner = !owner || owner === store.user?.username;
  const canMove = permitted && !s.estop_latched && !s.movement_locked && s.mode === 'Manual Control' && isOwner;
  let speed = Math.min(20, s.bounds.speed_limit_pwm);

  root.innerHTML = `
    ${pageHeader(
      'Robot Control',
      `Authorized manual movement with dead-man lease renewal (${s.bounds.lease_ms} ms) and firmware-bounded limits.`,
      `
      <span class="t-mono-sm ${owner ? 'c-success' : 'c-muted'}" data-bind="rc-owner">OWNER: ${esc(owner || 'Unclaimed')}</span>
      <button id="rc-claim-btn" type="button" class="btn btn-sm" ${permitted ? '' : 'disabled'}>${owner === store.user?.username ? 'Release Lock' : 'Claim Control Lock'}</button>
      <button id="rc-lock-btn" type="button" class="btn btn-sm" ${permitted ? '' : 'disabled'}>Movement Lock: ${s.movement_locked ? 'LOCKED' : 'Unlocked'}</button>
      `
    )}

    <div id="rc-mode-callout" class="callout-left ${s.mode === 'Manual Control' && !s.estop_latched ? '' : 'warn'}">
      <div class="t-body-sm" data-bind="rc-gate-msg">
        ${
          !permitted
            ? 'Read-only Viewer session: movement controls are disabled.'
            : s.estop_latched
            ? 'Emergency Stop latched: movement disabled until deliberate safe reset.'
            : s.mode !== 'Manual Control'
            ? `Current mode is <strong>${esc(s.mode)}</strong>. Switch to <strong>Manual Control</strong> to enable movement.`
            : 'Manual Control active. Hold D-pad, joystick, or W/A/S/D keys to move; releasing stops motors immediately.'
        }
      </div>
      ${
        permitted && !s.estop_latched && s.mode !== 'Manual Control'
          ? `<button id="rc-enable-manual" type="button" class="btn btn-primary btn-sm" style="margin-top:8px;">Switch to Manual Control</button>`
          : ''
      }
    </div>

    <section class="grid-12">
      <div class="col-7 panel" style="display:flex;flex-direction:column;gap:28px;">
        <div class="section-head" style="padding-bottom:12px;border-bottom:1px solid var(--outline-variant);">
          <div>
            <h2 class="t-headline-sm">Dead-Man Manual Controls</h2>
            <span class="t-body-sm c-muted">Hold to move • Releasing control or losing link stops motors within ${esc(s.bounds.lease_ms)} ms.</span>
          </div>
          <span class="t-mono-sm c-muted" data-bind="rc-lease">LEASE: ${s.motion.lease_active ? 'ACTIVE' : 'IDLE'} (${esc(s.bounds.lease_ms)}ms)</span>
        </div>

        <div class="grid-2" style="align-items:center;justify-items:center;">
          <div style="display:flex;flex-direction:column;align-items:center;gap:12px;">
            <span class="t-mono-sm c-muted">DIRECTIONAL PAD (HOLD)</span>
            <div class="dpad-grid">
              <div></div>
              <button type="button" data-dir="FORWARD" class="dpad-btn" ${canMove ? '' : 'disabled'} aria-label="Forward">
                <span class="material-symbols-outlined">arrow_upward</span>
              </button>
              <div></div>
              <button type="button" data-dir="LEFT" class="dpad-btn" ${canMove ? '' : 'disabled'} aria-label="Turn left">
                <span class="material-symbols-outlined">arrow_back</span>
              </button>
              <button id="rc-stop-btn" type="button" class="dpad-btn" style="background:var(--error);border-color:var(--error);color:var(--on-error);font-weight:600;">STOP</button>
              <button type="button" data-dir="RIGHT" class="dpad-btn" ${canMove ? '' : 'disabled'} aria-label="Turn right">
                <span class="material-symbols-outlined">arrow_forward</span>
              </button>
              <div></div>
              <button type="button" data-dir="REVERSE" class="dpad-btn" ${canMove ? '' : 'disabled'} aria-label="Reverse">
                <span class="material-symbols-outlined">arrow_downward</span>
              </button>
              <div></div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;align-items:center;gap:12px;">
            <span class="t-mono-sm c-muted">VIRTUAL JOYSTICK (HOLD &amp; DRAG)</span>
            <div id="rc-joystick-zone" class="joystick-zone" style="opacity:${canMove ? '1' : '0.45'};">
              <div class="joystick-ring"></div>
              <div id="rc-joystick-knob" class="joystick-knob">
                <span class="joystick-dot"></span>
              </div>
            </div>
          </div>
        </div>

        <div style="padding-top:16px;border-top:1px solid var(--outline-variant);display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label for="rc-speed-slider" class="t-label-md">Commanded Speed Output (Configured Limit: ${esc(s.bounds.speed_limit_pwm)}% / Firmware Max: ${esc(s.bounds.firmware_max_pwm)}%)</label>
            <span id="rc-speed-readout" class="t-mono-md tabular-nums">${speed}%</span>
          </div>
          <input id="rc-speed-slider" class="range-input" type="range" min="10" max="${esc(s.bounds.speed_limit_pwm)}" value="${speed}">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="t-label-sm c-muted">Presets:</span>
            <button type="button" class="btn btn-sm rc-preset" data-preset="15">Low (15%)</button>
            <button type="button" class="btn btn-sm rc-preset" data-preset="30">Medium (30%)</button>
            <button type="button" class="btn btn-sm rc-preset" data-preset="${Math.min(50, s.bounds.speed_limit_pwm)}">High (${Math.min(50, s.bounds.speed_limit_pwm)}%)</button>
          </div>
        </div>
      </div>

      <div class="col-5 panel" style="display:flex;flex-direction:column;gap:24px;">
        <h2 class="t-headline-sm" style="padding-bottom:12px;border-bottom:1px solid var(--outline-variant);">Command &amp; Motor Feedback</h2>

        <div class="grid-2" style="padding-bottom:16px;border-bottom:1px solid var(--outline-variant);">
          <div class="kv-col"><span class="t-label-sm c-muted">Commanded Direction</span><span class="t-mono-md" data-bind="rc-dir">${esc(s.motion.direction)}</span></div>
          <div class="kv-col"><span class="t-label-sm c-muted">Commanded Output</span><span class="t-mono-md tabular-nums" data-bind="rc-pwm">${esc(s.motion.pwm_pct)}% PWM</span></div>
          <div class="kv-col"><span class="t-label-sm c-muted">Control Link</span><span class="t-label-md c-success">WebSocket ${esc(store.wsStatus)}</span></div>
          <div class="kv-col"><span class="t-label-sm c-muted">Last Acknowledgement</span><span class="t-mono-sm c-success" data-bind="rc-ack">${esc(s.last_command.ack)}</span></div>
        </div>

        <div style="padding-bottom:16px;border-bottom:1px solid var(--outline-variant);">
          <div class="section-head" style="margin-bottom:10px;">
            <span class="t-title-md">Left / Right Motor Output</span>
            <span class="t-mono-sm c-muted">RPM: Unavailable</span>
          </div>
          <div class="grid-2">
            <div class="kv-col"><span class="t-label-sm c-muted">Left Motor Group</span><span class="t-mono-md tabular-nums" data-bind="rc-left">${esc(s.motion.left_pwm)}% • ${esc(s.motion.direction)}</span></div>
            <div class="kv-col"><span class="t-label-sm c-muted">Right Motor Group</span><span class="t-mono-md tabular-nums" data-bind="rc-right">${esc(s.motion.right_pwm)}% • ${esc(s.motion.direction)}</span></div>
          </div>
        </div>

        <div class="kv-col">
          <span class="t-mono-sm c-muted">SAFETY RULE</span>
          <p class="t-body-sm c-muted" style="margin:0;">Frontend never claims motion success until ESP32 acknowledgement arrives. Disconnected, unauthorized, or Emergency-latched states disable all controls.</p>
        </div>
      </div>
    </section>
  `;

  const slider = root.querySelector('#rc-speed-slider');
  const readout = root.querySelector('#rc-speed-readout');
  const setSpeed = (val) => {
    speed = Math.max(10, Math.min(s.bounds.speed_limit_pwm, Number(val)));
    slider.value = String(speed);
    readout.textContent = `${speed}%`;
    store.updateHoldSpeed(speed);
  };
  slider?.addEventListener('input', () => setSpeed(slider.value));
  root.querySelectorAll('.rc-preset').forEach((btn) =>
    btn.addEventListener('click', () => setSpeed(btn.dataset.preset))
  );

  root.querySelector('#rc-enable-manual')?.addEventListener('click', async () => {
    try {
      await store.api('/api/control/mode', { method: 'POST', body: JSON.stringify({ mode: 'Manual Control' }) });
      await store.refreshState();
      store.setToast('Manual Control enabled.', 'success');
      renderRobotControl(root, store);
    } catch (err) {
      store.setToast(err.message, 'error');
    }
  });

  root.querySelector('#rc-claim-btn')?.addEventListener('click', async () => {
    const action = store.rover?.controller_lock.owner === store.user?.username ? 'release' : 'claim';
    try {
      await store.api('/api/control/lock', { method: 'POST', body: JSON.stringify({ action }) });
      await store.refreshState();
      store.setToast(action === 'claim' ? 'Control lock claimed.' : 'Control lock released.', 'info');
      renderRobotControl(root, store);
    } catch (err) {
      store.setToast(err.message, 'error');
    }
  });

  root.querySelector('#rc-lock-btn')?.addEventListener('click', async () => {
    try {
      const nextLocked = !store.rover?.movement_locked;
      await store.api('/api/control/lock', {
        method: 'POST',
        body: JSON.stringify({ action: 'lock_movement', locked: nextLocked }),
      });
      await store.refreshState();
      store.setToast(nextLocked ? 'Movement lock engaged.' : 'Movement lock released.', 'info');
      renderRobotControl(root, store);
    } catch (err) {
      store.setToast(err.message, 'error');
    }
  });

  root.querySelector('#rc-stop-btn')?.addEventListener('click', () => store.stopHoldMotion(true));

  root.querySelectorAll('.dpad-btn[data-dir]').forEach((btn) => {
    const dir = btn.dataset.dir;
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('pointerdown', (e) => {
      if (btn.disabled) return;
      e.preventDefault();
      btn.classList.add('pressed');
      store.startHoldMotion(dir, speed);
    });
    const release = () => {
      btn.classList.remove('pressed');
      store.stopHoldMotion(true);
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', () => {
      if (btn.classList.contains('pressed')) release();
    });
  });

  // Virtual joystick drag
  const zone = root.querySelector('#rc-joystick-zone');
  const knob = root.querySelector('#rc-joystick-knob');
  let dragging = false;
  let lastJoyDir = null;
  const resetJoy = () => {
    if (!dragging) return;
    dragging = false;
    lastJoyDir = null;
    knob.style.transform = 'translate(0px, 0px)';
    store.stopHoldMotion(true);
  };
  const updateJoy = (e) => {
    if (!dragging || !canMove) return;
    const rect = zone.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const maxR = 48;
    const dist = Math.hypot(dx, dy);
    const scale = dist > maxR ? maxR / dist : 1;
    knob.style.transform = `translate(${Math.round(dx * scale)}px, ${Math.round(dy * scale)}px)`;
    if (dist < 14) {
      if (lastJoyDir) {
        lastJoyDir = null;
        store.stopHoldMotion(true);
      }
      return;
    }
    const dir =
      Math.abs(dy) >= Math.abs(dx) ? (dy < 0 ? 'FORWARD' : 'REVERSE') : dx < 0 ? 'LEFT' : 'RIGHT';
    if (dir !== lastJoyDir) {
      lastJoyDir = dir;
      store.startHoldMotion(dir, speed);
    }
  };
  zone?.addEventListener('pointerdown', (e) => {
    if (!canMove) return;
    dragging = true;
    zone.setPointerCapture(e.pointerId);
    updateJoy(e);
  });
  zone?.addEventListener('pointermove', updateJoy);
  zone?.addEventListener('pointerup', resetJoy);
  zone?.addEventListener('pointercancel', resetJoy);

  // Keyboard WASD/Arrow support
  const keyMap = { KeyW: 'FORWARD', ArrowUp: 'FORWARD', KeyS: 'REVERSE', ArrowDown: 'REVERSE', KeyA: 'LEFT', ArrowLeft: 'LEFT', KeyD: 'RIGHT', ArrowRight: 'RIGHT' };
  let activeKey = null;
  const onKeyDown = (e) => {
    if (!canMove || e.repeat || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const dir = keyMap[e.code];
    if (dir) {
      e.preventDefault();
      activeKey = e.code;
      store.startHoldMotion(dir, speed);
    }
  };
  const onKeyUp = (e) => {
    if (e.code === activeKey) {
      activeKey = null;
      store.stopHoldMotion(true);
    }
  };
  const onBlur = () => store.stopHoldMotion(true);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return {
    cleanup() {
      store.stopHoldMotion(true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    },
    onTelemetry(st) {
      const r = st.rover;
      if (!r) return;
      const set = (sel, txt) => {
        const el = root.querySelector(`[data-bind="${sel}"]`);
        if (el) el.textContent = txt;
      };
      set('rc-owner', `OWNER: ${r.controller_lock.owner || 'Unclaimed'}`);
      set('rc-lease', `LEASE: ${r.motion.lease_active ? 'ACTIVE' : 'IDLE'} (${r.bounds.lease_ms}ms)`);
      set('rc-dir', r.motion.direction);
      set('rc-pwm', `${r.motion.pwm_pct}% PWM`);
      set('rc-ack', r.last_command.ack);
      set('rc-left', `${r.motion.left_pwm}% • ${r.motion.direction}`);
      set('rc-right', `${r.motion.right_pwm}% • ${r.motion.direction}`);
    },
  };
}

export function renderOperatingModes(root, store) {
  const s = store.rover;
  if (!s) return;
  const permitted = canControl(store);
  const modes = [
    { name: 'Standby', desc: 'Movement disabled and motors safely stopped (default boot & reconnect mode).' },
    { name: 'Manual Control', desc: 'Operator-controlled movement with active dead-man lease and firmware bounds.' },
    { name: 'Surveillance', desc: 'Camera monitoring mode (movement stopped unless explicitly permitted).' },
    { name: 'Monitoring', desc: 'Sensor and telemetry monitoring with motors safely idle.' },
    { name: 'Assisted', desc: 'Only validated assistance functions enabled; AI never triggers unsafe motion.' },
    { name: 'Emergency', desc: 'Movement stopped and controls locked until deliberate safe recovery.' },
  ];

  root.innerHTML = `
    ${pageHeader('Operating Modes', 'Clear mode status, transition feedback, and role-based permission checks.', statusPill(`Active: ${s.mode}`, s.estop_latched ? 'error' : 'success'))}

    <div id="om-feedback" class="callout-left" hidden></div>

    <section class="section-block no-border">
      <div class="grid-3">
        ${modes
          .map((m) => {
            const active = s.mode === m.name;
            const disabled = !permitted || (s.estop_latched && m.name !== 'Emergency');
            return `
            <div class="panel" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px;border-bottom:1px solid ${active ? '#ffffff' : 'var(--outline-variant)'};">
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                  <span class="t-headline-sm">${esc(m.name)}</span>
                  ${active ? statusPill('ACTIVE', m.name === 'Emergency' ? 'error' : 'success') : ''}
                </div>
                <p class="t-body-sm c-muted" style="margin:0;">${esc(m.desc)}</p>
              </div>
              <button type="button" class="btn ${active ? 'btn-primary' : ''} om-select-btn" data-mode="${esc(m.name)}" ${disabled || active ? 'disabled' : ''}>
                ${active ? 'Current Mode' : `Switch to ${esc(m.name)}`}
              </button>
            </div>`;
          })
          .join('')}
      </div>
    </section>
  `;

  root.querySelectorAll('.om-select-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const fb = root.querySelector('#om-feedback');
      try {
        const res = await store.api('/api/control/mode', {
          method: 'POST',
          body: JSON.stringify({ mode: btn.dataset.mode }),
        });
        await store.refreshState();
        renderOperatingModes(root, store);
        const newFb = root.querySelector('#om-feedback');
        if (newFb) {
          newFb.hidden = false;
          newFb.textContent = res.message;
        }
      } catch (err) {
        fb.hidden = false;
        fb.classList.add('err');
        fb.textContent = err.message;
      }
    });
  });
}

export async function renderMissionSessions(root, store) {
  const permitted = canControl(store);
  const data = await store.api('/api/missions');
  const missions = data.missions || [];
  const active = missions.find((m) => m.status === 'Active' || m.status === 'Paused');

  root.innerHTML = `
    ${pageHeader(
      'Mission Session Manager',
      'Start, pause, and end operating sessions; associate commands, alerts, and telemetry with a mission record.',
      active ? statusPill(`${active.status}: ${active.id}`, 'success') : statusPill('No Active Session', 'neutral')
    )}

    <section class="section-block">
      <div class="section-head">
        <h2 class="t-headline-sm">Session Controls</h2>
        <span class="t-mono-sm c-muted">OPERATOR: ${esc(store.user?.username || '—')}</span>
      </div>
      ${
        active
          ? `<div class="panel" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;">
              <div>
                <div class="t-headline-sm">${esc(active.name)} <span class="t-mono-sm c-muted">(${esc(active.id)})</span></div>
                <div class="t-body-sm c-muted">Started ${esc(fmtTimeUtc(active.started_at))} • Commands: ${esc(active.command_count)} • Alerts: ${esc(active.alert_count)}</div>
              </div>
              <div style="display:flex;gap:8px;">
                ${
                  active.status === 'Active'
                    ? `<button id="ms-pause" type="button" class="btn btn-sm" ${permitted ? '' : 'disabled'}>Pause Session</button>`
                    : `<button id="ms-resume" type="button" class="btn btn-sm" ${permitted ? '' : 'disabled'}>Resume Session</button>`
                }
                <button id="ms-end" type="button" class="btn btn-danger-outline btn-sm" ${permitted ? '' : 'disabled'}>End Session</button>
              </div>
            </div>`
          : `<form id="ms-start-form" style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;">
              <div style="flex:1;min-width:240px;">
                <label class="field-label" for="ms-name">New Mission Session Name</label>
                <input id="ms-name" class="input" type="text" placeholder="e.g., TechExpo Perimeter Run #5" required ${permitted ? '' : 'disabled'}>
              </div>
              <button type="submit" class="btn btn-primary" ${permitted ? '' : 'disabled'}>Start Operating Session</button>
            </form>`
      }
    </section>

    <section class="section-block no-border">
      <div class="section-head">
        <h2 class="t-headline-sm">Session History &amp; Summaries</h2>
        <span class="t-mono-sm c-muted">${missions.length} SESSIONS RECORDED</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Session ID</th>
              <th>Name</th>
              <th>Operator</th>
              <th>Status</th>
              <th>Started (UTC)</th>
              <th>Duration</th>
              <th>Commands</th>
              <th>Alerts</th>
            </tr>
          </thead>
          <tbody>
            ${missions
              .map(
                (m) => `
              <tr>
                <td class="t-mono-sm">${esc(m.id)}</td>
                <td class="t-title-md">${esc(m.name)}</td>
                <td class="t-mono-sm c-muted">${esc(m.operator_username)}</td>
                <td>${statusPill(m.status, m.status === 'Active' ? 'success' : m.status === 'Paused' ? 'warning' : 'neutral')}</td>
                <td class="t-mono-sm c-muted tabular-nums">${esc(fmtTimeUtc(m.started_at))}</td>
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

  root.querySelector('#ms-start-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = root.querySelector('#ms-name').value.trim();
    await store.api('/api/missions/start', { method: 'POST', body: JSON.stringify({ name }) });
    await store.refreshState();
    renderMissionSessions(root, store);
  });

  const setStatus = async (status) => {
    await store.api(`/api/missions/${active.id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
    await store.refreshState();
    renderMissionSessions(root, store);
  };
  root.querySelector('#ms-pause')?.addEventListener('click', () => setStatus('Paused'));
  root.querySelector('#ms-resume')?.addEventListener('click', () => setStatus('Active'));
  root.querySelector('#ms-end')?.addEventListener('click', () => setStatus('Ended'));
}

export async function renderEmergencySafety(root, store) {
  const s = store.rover;
  if (!s) return;
  const permitted = canControl(store);
  const logsData = await store.api('/api/logs?category=safety&limit=12');

  root.innerHTML = `
    ${pageHeader(
      'Emergency Stop & Safety',
      'Firmware-independent safety gates, dead-man lease watchdog, startup safe-state checks, and deliberate recovery.',
      s.estop_latched ? statusPill('E-STOP LATCHED', 'error') : statusPill('SAFETY CLEAR (STANDBY/GUARDED)', 'success')
    )}

    <section class="section-block">
      <div class="strip-4">
        <div class="kv-col"><span class="t-label-sm c-muted">E-Stop Latch</span><span class="t-mono-md ${s.estop_latched ? 'c-error' : 'c-success'}">${s.estop_latched ? 'LATCHED' : 'Clear'}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Dead-Man Lease</span><span class="t-mono-md tabular-nums">${esc(s.bounds.lease_ms)} ms</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Firmware PWM Cap</span><span class="t-mono-md tabular-nums">${esc(s.bounds.firmware_max_pwm)}% (Configured: ${esc(s.bounds.speed_limit_pwm)}%)</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Active Controller</span><span class="t-mono-md">${esc(s.controller_lock.owner || 'None')}</span></div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;">
        <button id="es-trigger" type="button" class="btn btn-danger" ${permitted ? '' : 'disabled'}>Latch Emergency Stop</button>
        <button id="es-reset" type="button" class="btn btn-success" ${permitted && s.estop_latched ? '' : 'disabled'}>Execute Deliberate Safe Reset</button>
      </div>
    </section>

    <section class="section-block">
      <h2 class="t-headline-sm">Safety &amp; Reliability Checklist (PDF §5)</h2>
      <ul class="row-list">
        <li><span>Firmware halts motors on expired lease (${esc(s.bounds.lease_ms)} ms) or WebSocket loss</span>${statusPill('ENFORCED', 'success')}</li>
        <li><span>Safe stopped state (Standby, 0% PWM) on boot, reset, and reconnect</span>${statusPill('ENFORCED', 'success')}</li>
        <li><span>No replay of queued/old movement sequence numbers after reconnect</span>${statusPill('ENFORCED', 'success')}</li>
        <li><span>Physical E-Stop loop (hardware kill switch)</span>${statusPill('HARDWARE CHECK ON BUILD', 'warning')}</li>
      </ul>
    </section>

    <section class="section-block no-border">
      <h2 class="t-headline-sm">Recent Safety Events</h2>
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
                <td>${statusPill(l.severity, l.severity === 'Critical' ? 'error' : l.severity === 'Warning' ? 'warning' : 'success')}</td>
                <td>${esc(l.description)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  root.querySelector('#es-trigger')?.addEventListener('click', async () => {
    await store.triggerEstop();
    await store.refreshState();
    renderEmergencySafety(root, store);
  });
  root.querySelector('#es-reset')?.addEventListener('click', async () => {
    await store.resetEstop();
    await store.refreshState();
    renderEmergencySafety(root, store);
  });
}
