import { canControl, esc, fmtTimeUtc, pageHeader, renderLineChartSvg, statusPill } from '../ui.js';

export function renderSensorMonitoring(root, store) {
  const s = store.rover;
  if (!s) return;
  const stale = s.data_quality === 'Stale';
  const badgeVariant = stale ? 'warning' : 'success';
  const usHistory = store.telemetryHistory.map((t) => Number(t.ultrasonic_cm || 136));

  root.innerHTML = `
    ${pageHeader(
      'Sensor Monitoring',
      'Live readings for installed prototype sensors. Absent hardware is explicitly marked Not Installed.',
      statusPill(`${s.data_quality} • Age ${s.telemetry_age_s}s (Threshold ${s.bounds.stale_threshold_s}s)`, badgeVariant)
    )}

    <section class="section-block">
      <div class="section-head">
        <h2 class="t-headline-sm">Installed &amp; Conditional Sensors</h2>
        <span class="t-mono-sm c-muted">LAST UPDATE: ${esc(fmtTimeUtc(s.last_sync))}</span>
      </div>
      <div class="grid-3">
        <div class="panel kv-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><span class="t-title-md">Ultrasonic Distance (HC-SR04)</span>${statusPill(s.data_quality, badgeVariant)}</div>
          <span class="t-headline-lg t-mono-md tabular-nums" data-bind="sm-us">${esc(s.sensors.ultrasonic_cm)} cm</span>
          <span class="t-body-sm c-muted">Warning threshold: &lt; 25 cm</span>
        </div>
        <div class="panel kv-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><span class="t-title-md">IR Obstacle Sensor</span>${statusPill(s.sensors.ir_triggered ? 'OBSTACLE' : 'CLEAR', s.sensors.ir_triggered ? 'warning' : 'success')}</div>
          <span class="t-headline-lg t-mono-md" data-bind="sm-ir">${s.sensors.ir_triggered ? 'Triggered (&lt;25 cm)' : 'Clear'}</span>
          <span class="t-body-sm c-muted">Digital proximity channel</span>
        </div>
        <div class="panel kv-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><span class="t-title-md">Controller Temperature</span>${statusPill(s.data_quality, badgeVariant)}</div>
          <span class="t-headline-lg t-mono-md tabular-nums" data-bind="sm-temp">${esc(s.sensors.board_temp_c)} °C</span>
          <span class="t-body-sm c-muted">ESP32 internal thermal proxy</span>
        </div>
        <div class="panel kv-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><span class="t-title-md">Bus Voltage Divider</span>${statusPill(s.data_quality, badgeVariant)}</div>
          <span class="t-headline-lg t-mono-md tabular-nums" data-bind="sm-volt">${esc(s.sensors.voltage_v)} V</span>
          <span class="t-body-sm c-muted">ADC channel (3S Li-Ion range)</span>
        </div>
        <div class="panel kv-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><span class="t-title-md">Ambient Humidity / Gas</span>${statusPill('NOT INSTALLED', 'neutral')}</div>
          <span class="t-headline-md c-muted">Not Installed</span>
          <span class="t-body-sm c-muted">Environmental sensor hardware required</span>
        </div>
        <div class="panel kv-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><span class="t-title-md">IMU / Gyroscope</span>${statusPill('NOT INSTALLED', 'neutral')}</div>
          <span class="t-headline-md c-muted">Not Installed</span>
          <span class="t-body-sm c-muted">Orientation hardware not fitted</span>
        </div>
      </div>
    </section>

    <section class="section-block no-border">
      <div class="section-head">
        <h2 class="t-headline-sm">Ultrasonic Distance Trend</h2>
        <span class="t-mono-sm c-muted">CENTIMETERS (cm)</span>
      </div>
      <div data-bind="sm-chart">${renderLineChartSvg(usHistory, { min: 10, max: 200, stroke: '#FFFFFF', unit: 'cm', label: 'Ultrasonic trend' })}</div>
    </section>
  `;

  return {
    onTelemetry(st) {
      const r = st.rover;
      if (!r) return;
      const set = (sel, txt) => {
        const el = root.querySelector(`[data-bind="${sel}"]`);
        if (el) el.textContent = txt;
      };
      set('sm-us', `${r.sensors.ultrasonic_cm} cm`);
      set('sm-ir', r.sensors.ir_triggered ? 'Triggered (<25 cm)' : 'Clear');
      set('sm-temp', `${r.sensors.board_temp_c} °C`);
      set('sm-volt', `${r.sensors.voltage_v} V`);
      const ch = root.querySelector('[data-bind="sm-chart"]');
      if (ch) {
        ch.innerHTML = renderLineChartSvg(
          st.telemetryHistory.map((t) => Number(t.ultrasonic_cm || 136)),
          { min: 10, max: 200, stroke: '#FFFFFF', unit: 'cm', label: 'Ultrasonic trend' }
        );
      }
    },
  };
}

export function renderBatteryPower(root, store) {
  const s = store.rover;
  if (!s) return;
  const volts = store.telemetryHistory.map((p) => Number(p.voltage));
  const batVariant = s.sensors.voltage_v < 10.6 ? 'error' : s.sensors.voltage_v < 11.1 ? 'warning' : 'success';

  root.innerHTML = `
    ${pageHeader(
      'Battery & Power Management',
      'Measured voltage and defensible SoC estimate. Current/power/charging remain Unavailable until sensing hardware is attached.',
      statusPill(`${s.sensors.voltage_v} V • ${s.sensors.battery_pct}% (Est)`, batVariant)
    )}

    <section class="section-block">
      <div class="grid-3">
        <div class="panel kv-col">
          <span class="t-label-sm c-muted">Pack Voltage (${esc(s.data_quality)})</span>
          <span class="t-headline-lg t-mono-md tabular-nums" data-bind="bp-v">${esc(s.sensors.voltage_v)} V</span>
          <span class="t-body-sm c-muted">3S Li-Ion nominal: 11.1V • Max: 12.6V</span>
        </div>
        <div class="panel kv-col">
          <span class="t-label-sm c-muted">Estimated State of Charge</span>
          <span class="t-headline-lg t-mono-md tabular-nums" data-bind="bp-pct">${esc(s.sensors.battery_pct)}%</span>
          <span class="t-body-sm c-muted">Derived defensively from measured voltage</span>
        </div>
        <div class="panel kv-col">
          <span class="t-label-sm c-muted">Current Draw &amp; Power</span>
          <span class="t-headline-md c-muted">Unavailable</span>
          <span class="t-body-sm c-muted">Suitable current sensor (e.g. INA219) required</span>
        </div>
        <div class="panel kv-col">
          <span class="t-label-sm c-muted">Charging State</span>
          <span class="t-headline-md c-muted">Unavailable</span>
          <span class="t-body-sm c-muted">Charger telemetry not exposed by hardware</span>
        </div>
        <div class="panel kv-col">
          <span class="t-label-sm c-muted">Battery Health &amp; Runtime</span>
          <span class="t-headline-md c-muted">Unavailable</span>
          <span class="t-body-sm c-muted">Requires coulomb-counting / current telemetry</span>
        </div>
        <div class="panel kv-col">
          <span class="t-label-sm c-muted">Low / Critical Thresholds</span>
          <span class="t-mono-md">Low: 11.1V • Crit: 10.6V</span>
          <span class="t-body-sm c-muted">Configured in Settings</span>
        </div>
      </div>
    </section>

    <section class="section-block no-border">
      <div class="section-head">
        <h2 class="t-headline-sm">Battery Voltage History</h2>
        <span class="t-mono-sm c-muted">VOLTS (V)</span>
      </div>
      <div data-bind="bp-chart">${renderLineChartSvg(volts, { min: 10.5, max: 12.6, stroke: '#FFFFFF', unit: 'V', label: 'Battery voltage history' })}</div>
    </section>
  `;

  return {
    onTelemetry(st) {
      const r = st.rover;
      if (!r) return;
      const v = root.querySelector('[data-bind="bp-v"]');
      const p = root.querySelector('[data-bind="bp-pct"]');
      const ch = root.querySelector('[data-bind="bp-chart"]');
      if (v) v.textContent = `${r.sensors.voltage_v} V`;
      if (p) p.textContent = `${r.sensors.battery_pct}%`;
      if (ch) {
        ch.innerHTML = renderLineChartSvg(
          st.telemetryHistory.map((t) => Number(t.voltage)),
          { min: 10.5, max: 12.6, stroke: '#FFFFFF', unit: 'V', label: 'Battery voltage history' }
        );
      }
    },
  };
}

export function renderMotorManagement(root, store) {
  const s = store.rover;
  if (!s) return;
  const permitted = canControl(store);
  const testReady = permitted && !s.estop_latched && s.mode === 'Standby';
  const motors = [
    { id: 'M1', side: 'Left Front', group: 'Left' },
    { id: 'M2', side: 'Left Middle', group: 'Left' },
    { id: 'M3', side: 'Left Rear', group: 'Left' },
    { id: 'M4', side: 'Right Front', group: 'Right' },
    { id: 'M5', side: 'Right Middle', group: 'Right' },
    { id: 'M6', side: 'Right Rear', group: 'Right' },
  ];

  root.innerHTML = `
    ${pageHeader(
      'Motor Management',
      'Six-motor status indicators, left/right group output, safe individual bench tests, and hardware-aware feedback.',
      statusPill(`Driver: ${s.motion.driver_status}`, s.estop_latched ? 'error' : 'success')
    )}

    <section class="section-block">
      <div class="strip-4">
        <div class="kv-col"><span class="t-label-sm c-muted">Left Motor Group</span><span class="t-mono-md tabular-nums" data-bind="mm-left">${esc(s.motion.left_pwm)}% PWM • ${esc(s.motion.direction)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Right Motor Group</span><span class="t-mono-md tabular-nums" data-bind="mm-right">${esc(s.motion.right_pwm)}% PWM • ${esc(s.motion.direction)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Actual RPM / Speed</span><span class="t-mono-sm c-muted">Unavailable (No Encoder)</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Motor Temperature</span><span class="t-mono-sm c-muted">Not Installed (No Temp Sensor)</span></div>
      </div>
    </section>

    <section class="section-block no-border">
      <div class="section-head">
        <div>
          <h2 class="t-headline-sm">Six-Motor Channel Matrix &amp; Safe Bench Test</h2>
          <span class="t-body-sm c-muted">Individual motor tests are only permitted in <strong>Standby</strong> mode with E-Stop clear (capped at 35% PWM, auto-stops on lease).</span>
        </div>
        ${testReady ? statusPill('BENCH TEST READY', 'success') : statusPill(s.estop_latched ? 'BLOCKED (E-STOP)' : `REQUIRES STANDBY (NOW: ${s.mode})`, 'warning')}
      </div>

      <div class="grid-3">
        ${motors
          .map((m) => {
            const groupPwm = m.group === 'Left' ? s.motion.left_pwm : s.motion.right_pwm;
            const testPwm = s.motion.motor_tests[m.id] || 0;
            const effectivePwm = testPwm || groupPwm;
            return `
            <div class="panel" style="display:flex;flex-direction:column;gap:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <div class="t-headline-sm">${esc(m.id)} — ${esc(m.side)}</div>
                  <div class="t-mono-sm c-muted">${esc(m.group)} Driver Channel</div>
                </div>
                ${statusPill(effectivePwm > 0 ? `${effectivePwm}% PWM` : 'IDLE', effectivePwm > 0 ? 'warning' : 'neutral')}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;" class="t-body-sm c-muted">
                <div>RPM: <span class="t-mono-sm">Unavailable</span></div>
                <div>Temp: <span class="t-mono-sm">Not installed</span></div>
              </div>
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn-sm mm-test-btn" data-motor="${m.id}" data-pwm="20" ${testReady ? '' : 'disabled'}>Pulse 20%</button>
                <button type="button" class="btn btn-sm mm-test-btn" data-motor="${m.id}" data-pwm="0" ${permitted ? '' : 'disabled'}>Stop</button>
              </div>
            </div>`;
          })
          .join('')}
      </div>
    </section>
  `;

  root.querySelectorAll('.mm-test-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await store.api('/api/control/motor-test', {
          method: 'POST',
          body: JSON.stringify({ motor_id: btn.dataset.motor, pwm: Number(btn.dataset.pwm) }),
        });
        await store.refreshState();
        renderMotorManagement(root, store);
      } catch (err) {
        store.setToast(err.message, 'error');
      }
    });
  });

  return {
    onTelemetry(st) {
      const r = st.rover;
      if (!r) return;
      const l = root.querySelector('[data-bind="mm-left"]');
      const ri = root.querySelector('[data-bind="mm-right"]');
      if (l) l.textContent = `${r.motion.left_pwm}% PWM • ${r.motion.direction}`;
      if (ri) ri.textContent = `${r.motion.right_pwm}% PWM • ${r.motion.direction}`;
    },
  };
}

export function renderSystemHealth(root, store) {
  const s = store.rover;
  if (!s) return;
  const isAdmin = store.user?.role === 'Admin';

  root.innerHTML = `
    ${pageHeader(
      'System Health Monitoring',
      'ESP32 controller diagnostics, component health matrix, and safety-checked recovery.',
      `<button id="sh-restart-btn" type="button" class="btn btn-danger-outline" ${isAdmin ? '' : 'disabled'}>Controlled Restart (Admin)</button>`
    )}

    <section class="section-block">
      <div class="strip-5">
        <div class="kv-col"><span class="t-label-sm c-muted">Controller Link</span><span class="t-label-md c-success">${esc(s.connection_state)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Firmware Version</span><span class="t-mono-md">${esc(s.firmware_version)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Uptime</span><span class="t-mono-md tabular-nums" data-bind="sh-up">${esc(s.uptime)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">Comm Errors</span><span class="t-mono-md tabular-nums">${esc(s.network.comm_errors)}</span></div>
        <div class="kv-col"><span class="t-label-sm c-muted">CPU / Memory</span><span class="t-mono-sm c-muted">Unavailable (Not exposed)</span></div>
      </div>
    </section>

    <section class="section-block no-border">
      <h2 class="t-headline-sm">Component Health Matrix</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Subsystem</th><th>State</th><th>Details</th></tr></thead>
          <tbody>
            <tr><td class="t-title-md">ESP32 Core Controller</td><td>${statusPill('Online (Sim)', 'success')}</td><td class="c-muted">Watchdog active (${esc(s.bounds.lease_ms)} ms lease)</td></tr>
            <tr><td class="t-title-md">Motor Drivers (L/R)</td><td>${statusPill(s.motion.driver_status, s.estop_latched ? 'error' : 'success')}</td><td class="c-muted">Hardware fault feedback conditional on driver pinout</td></tr>
            <tr><td class="t-title-md">Sensor Array</td><td>${statusPill('Partial (4 Active)', 'warning')}</td><td class="c-muted">Ultrasonic, IR, Temp, Voltage active; GPS/IMU/Env not installed</td></tr>
            <tr><td class="t-title-md">Camera Service</td><td>${statusPill(s.subsystems.camera.status, 'neutral')}</td><td class="c-muted">${esc(s.subsystems.camera.detail)}</td></tr>
            <tr><td class="t-title-md">AI Companion Service</td><td>${statusPill(s.subsystems.ai_service.status, 'neutral')}</td><td class="c-muted">${esc(s.subsystems.ai_service.detail)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  `;

  root.querySelector('#sh-restart-btn')?.addEventListener('click', async () => {
    if (!confirm('Execute controlled restart? Rover will return to safe Standby (0% PWM).')) return;
    await store.api('/api/system/restart', { method: 'POST' });
    await store.refreshState();
    renderSystemHealth(root, store);
  });

  return {
    onTelemetry(st) {
      const el = root.querySelector('[data-bind="sh-up"]');
      if (el && st.rover) el.textContent = st.rover.uptime;
    },
  };
}

export function renderMapNavigation(root, store) {
  const s = store.rover;
  if (!s) return;

  root.innerHTML = `
    ${pageHeader(
      'Map & Navigation',
      'Hardware-aware GPS position display, route visualization, and location history.',
      statusPill('GPS UNAVAILABLE / NO-FIX', 'warning')
    )}

    <div class="callout-left warn">
      <div class="t-title-md">GPS Receiver Hardware Required</div>
      <div class="t-body-sm c-muted">No GPS receiver or valid NMEA position fix is currently available on SENTRIX-01. Coordinates are not fabricated. Autonomous navigation is a future capability requiring separate design and validation.</div>
    </div>

    <section class="grid-12">
      <div class="col-8">
        <div class="media-frame" style="aspect-ratio:16/9;display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;overflow:hidden;">
          <svg viewBox="0 0 640 360" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.35;" fill="none" aria-hidden="true">
            <defs>
              <pattern id="nav-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" stroke="#303137" stroke-width="1"/>
              </pattern>
            </defs>
            <rect width="640" height="360" fill="url(#nav-grid)" />
            <circle cx="320" cy="180" r="90" stroke="#303137" stroke-dasharray="4 4"/>
            <circle cx="320" cy="180" r="150" stroke="#303137" stroke-dasharray="4 4"/>
          </svg>
          <div style="position:relative;z-index:2;text-align:center;max-width:420px;padding:16px;">
            <span class="material-symbols-outlined c-muted" style="font-size:38px;">location_off</span>
            <div class="t-headline-sm" style="margin-top:8px;">GPS Unavailable / No-Fix State</div>
            <p class="t-body-sm c-muted" style="margin:6px 0 0;">Live map markers, route paths, and position history activate automatically once a GPS module exposes a valid latitude/longitude fix.</p>
          </div>
        </div>
      </div>

      <div class="col-4 panel" style="display:flex;flex-direction:column;gap:18px;">
        <h2 class="t-headline-sm" style="padding-bottom:10px;border-bottom:1px solid var(--outline-variant);">Location Telemetry</h2>
        <ul class="row-list">
          <li><span class="c-muted">GPS Fix Status</span><span class="t-mono-sm c-warning">No Fix (Hardware Required)</span></li>
          <li><span class="c-muted">Latitude</span><span class="t-mono-sm c-muted">Unavailable</span></li>
          <li><span class="c-muted">Longitude</span><span class="t-mono-sm c-muted">Unavailable</span></li>
          <li><span class="c-muted">Heading / Speed</span><span class="t-mono-sm c-muted">Unavailable</span></li>
          <li><span class="c-muted">Recorded Waypoints</span><span class="t-mono-sm c-muted">0</span></li>
        </ul>
      </div>
    </section>
  `;
}
