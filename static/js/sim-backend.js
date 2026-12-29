/**
 * In-browser simulated backend fallback when SENTRIX is hosted statically (e.g. Vercel)
 * without a running Python aiohttp + WebSocket server.
 */

const SESSION_KEY = 'sentrix_sim_user';

function utcNowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function fmtUptime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(total / 3600)).padStart(2, '0');
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export class SimBackend {
  constructor() {
    this.bootMs = Date.now();
    this.tick = 0;
    this.mode = 'Standby';
    this.estopLatched = false;
    this.movementLocked = false;
    this.lockOwner = null;
    this.lockSessionId = null;
    this.direction = 'STOP';
    this.pwm = 0;
    this.leftPwm = 0;
    this.rightPwm = 0;
    this.motorTests = { M1: 0, M2: 0, M3: 0, M4: 0, M5: 0, M6: 0 };
    this.leaseExpiresMs = 0;
    this.lastCommand = {
      type: 'control.stop',
      reqId: 'boot-0000',
      ack: 'ACK OK (Static Sim)',
      timestamp: utcNowIso(),
    };
    this.voltage = 11.8;
    this.batteryPct = 70;
    this.ultrasonicCm = 136.0;
    this.irTriggered = false;
    this.boardTempC = 35.2;
    this.rssiDbm = -58;
    this.latencyMs = 14;
    this.lastTelemetryTs = utcNowIso();

    this.settings = {
      robot_name: 'SENTRIX-01',
      time_format: 'ISO-8601 UTC',
      speed_limit_pwm: '40',
      command_lease_ms: '300',
      joystick_sensitivity: 'Linear (1.0x)',
      distance_unit: 'cm',
      stale_threshold_s: '5',
      session_timeout_min: '60',
      wifi_ssid: 'SENTRIX-AP-LOCAL',
    };

    this.users = [
      { id: 1, username: 'operator01', display_name: 'Operator 01', role: 'Operator', password: 'SentrixOp!2027', active: 1, created_at: utcNowIso() },
      { id: 2, username: 'admin', display_name: 'System Admin', role: 'Admin', password: 'SentrixAdmin!2027', active: 1, created_at: utcNowIso() },
      { id: 3, username: 'viewer01', display_name: 'Observer 01', role: 'Viewer', password: 'SentrixView!2027', active: 1, created_at: utcNowIso() },
    ];
    this.currentUser = null;

    this.missions = [
      {
        id: 'MSN-1001',
        name: 'TECHEXPO Bench Calibration',
        operator_username: 'operator01',
        status: 'Ended',
        started_at: utcNowIso(),
        ended_at: utcNowIso(),
        duration_s: 185,
        command_count: 14,
        alert_count: 1,
      },
    ];

    this.alerts = [
      {
        id: 'ALT-101',
        title: 'Camera Stream Unavailable',
        message: 'Camera hardware not attached (TBD); video feed disabled.',
        severity: 'Info',
        source: 'camera-svc',
        status: 'Active',
        created_at: utcNowIso(),
      },
      {
        id: 'ALT-102',
        title: 'Static Demo Fallback Mode',
        message: 'Running in-browser telemetry & safety simulation (no Python WebSocket server detected).',
        severity: 'Warning',
        source: 'ws-transport',
        status: 'Active',
        created_at: utcNowIso(),
      },
    ];

    this.logs = [
      {
        id: 1,
        timestamp: utcNowIso(),
        category: 'connection',
        source: 'ws-transport',
        actor: 'system',
        severity: 'Info',
        description: 'Initialized browser simulation mode (static hosting fallback).',
      },
      {
        id: 2,
        timestamp: utcNowIso(),
        category: 'safety',
        source: 'esp32-core',
        actor: 'boot',
        severity: 'Info',
        description: 'Booted safely into Standby mode (0% PWM).',
      },
    ];

    this.aiEvents = [
      {
        id: 'AI-201',
        timestamp: utcNowIso(),
        object_label: 'Person (Sample)',
        confidence: 86,
        source: 'companion-pc (demo)',
        session_id: 'MSN-1001',
      },
      {
        id: 'AI-202',
        timestamp: utcNowIso(),
        object_label: 'Obstacle (Sample)',
        confidence: 78,
        source: 'companion-pc (demo)',
        session_id: 'MSN-1001',
      },
    ];

    this.telemetryHistory = [];
    for (let i = 15; i >= 1; i--) {
      this.telemetryHistory.push({
        timestamp: new Date(Date.now() - i * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
        voltage: Number((11.8 + Math.sin(i * 0.4) * 0.04).toFixed(2)),
        ultrasonic_cm: Number((136 + Math.cos(i * 0.3) * 4).toFixed(1)),
        board_temp_c: 35.2,
      });
    }

    this._onUpdate = null;
    this._watchdogTimer = null;
    this._telemetryTimer = null;
  }

  startLoops(onUpdate) {
    this._onUpdate = onUpdate;
    if (this._watchdogTimer) return;
    this._watchdogTimer = setInterval(() => {
      const hasMotion = this.pwm > 0 || Object.values(this.motorTests).some((v) => v > 0);
      if (hasMotion && this.leaseExpiresMs > 0 && Date.now() > this.leaseExpiresMs) {
        this._halt('STOP (LEASE EXPIRED)');
        this._addLog('safety', 'esp32-core', 'Warning', 'watchdog', 'Movement halted automatically: dead-man lease expired.');
        this._onUpdate?.('state');
      }
    }, 50);

    this._telemetryTimer = setInterval(() => {
      this.tick += 1;
      const loadDrop = this.pwm > 0 ? (this.pwm / 60) * 0.08 : 0;
      this.voltage = Number(Math.max(10.7, Math.min(12.5, 11.82 + Math.sin(this.tick * 0.25) * 0.04 - loadDrop)).toFixed(2));
      this.batteryPct = Math.max(0, Math.min(100, Math.round(((this.voltage - 10.5) / 2.1) * 100)));
      this.ultrasonicCm = Number((136 + Math.sin(this.tick * 0.35) * 12).toFixed(1));
      this.irTriggered = this.ultrasonicCm < 25;
      this.boardTempC = Number((35.2 + Math.sin(this.tick * 0.1) * 0.4 + (this.pwm > 0 ? 0.5 : 0)).toFixed(1));
      this.rssiDbm = Math.round(-58 + Math.sin(this.tick * 0.4) * 3);
      this.latencyMs = Math.round(14 + Math.abs(Math.cos(this.tick * 0.5)) * 5);
      this.lastTelemetryTs = utcNowIso();

      const active = this._activeMission();
      if (active && active.status === 'Active') {
        active.duration_s += 1;
      }

      this.telemetryHistory = [
        ...this.telemetryHistory.slice(-59),
        {
          timestamp: this.lastTelemetryTs,
          voltage: this.voltage,
          ultrasonic_cm: this.ultrasonicCm,
          board_temp_c: this.boardTempC,
        },
      ];
      this._onUpdate?.('telemetry');
    }, 500);
  }

  stopLoops() {
    clearInterval(this._watchdogTimer);
    clearInterval(this._telemetryTimer);
    this._watchdogTimer = null;
    this._telemetryTimer = null;
  }

  _bounds() {
    return {
      speedLimit: Math.max(10, Math.min(60, Number(this.settings.speed_limit_pwm) || 40)),
      leaseMs: Math.max(150, Math.min(500, Number(this.settings.command_lease_ms) || 300)),
      staleS: Math.max(2, Math.min(30, Number(this.settings.stale_threshold_s) || 5)),
    };
  }

  _activeMission() {
    return this.missions.find((m) => m.status === 'Active' || m.status === 'Paused') || null;
  }

  _addLog(category, source, severity, actor, description) {
    this.logs.unshift({
      id: this.logs.length + 1,
      timestamp: utcNowIso(),
      category,
      source,
      actor,
      severity,
      description,
    });
    if (this.logs.length > 1000) this.logs.length = 1000;
  }

  _halt(reason = null) {
    this.direction = 'STOP';
    this.pwm = 0;
    this.leftPwm = 0;
    this.rightPwm = 0;
    Object.keys(this.motorTests).forEach((k) => {
      this.motorTests[k] = 0;
    });
    this.leaseExpiresMs = 0;
    if (reason) {
      this.lastCommand = {
        type: 'control.stop',
        reqId: `auto-${Date.now() % 100000}`,
        ack: reason,
        timestamp: utcNowIso(),
      };
    }
  }

  _requireAuth(allowed = ['Admin', 'Operator', 'Viewer']) {
    if (!this.currentUser) {
      const err = new Error('Authentication required');
      err.status = 401;
      throw err;
    }
    if (!allowed.includes(this.currentUser.role)) {
      throw new Error(`Role '${this.currentUser.role}' lacks permission for this action`);
    }
    return this.currentUser;
  }

  snapshot() {
    const { speedLimit, leaseMs, staleS } = this._bounds();
    return {
      robot_id: this.settings.robot_name || 'SENTRIX-01',
      firmware_version: 'v1.0.0-proto',
      connection_state: 'Online (Static Sim)',
      transport_mode: 'Simulated',
      data_quality: 'Simulated',
      uptime: fmtUptime(Date.now() - this.bootMs),
      last_sync: this.lastTelemetryTs,
      telemetry_age_s: 0.2,
      mode: this.mode,
      estop_latched: this.estopLatched,
      movement_locked: this.movementLocked,
      movement_enabled: !this.estopLatched && !this.movementLocked && (this.mode === 'Manual Control' || this.mode === 'Assisted'),
      controller_lock: {
        owner: this.lockOwner,
        session_id: this.lockSessionId,
      },
      bounds: {
        speed_limit_pwm: speedLimit,
        firmware_max_pwm: 60,
        lease_ms: leaseMs,
        stale_threshold_s: staleS,
      },
      motion: {
        direction: this.direction,
        pwm_pct: this.pwm,
        left_pwm: this.leftPwm,
        right_pwm: this.rightPwm,
        lease_active: Date.now() <= this.leaseExpiresMs,
        motor_tests: { ...this.motorTests },
        rpm: null,
        motor_temp_c: null,
        driver_status: this.estopLatched ? 'Inhibited (E-Stop)' : 'Ready (Simulated)',
      },
      sensors: {
        ultrasonic_cm: this.ultrasonicCm,
        ir_triggered: this.irTriggered,
        board_temp_c: this.boardTempC,
        voltage_v: this.voltage,
        battery_pct: this.batteryPct,
        current_a: null,
        power_w: null,
        charging_state: null,
        battery_health: null,
        runtime_est_min: null,
        gps_fix: false,
        latitude: null,
        longitude: null,
      },
      network: {
        wifi_ssid: this.settings.wifi_ssid || 'SENTRIX-AP-LOCAL',
        ip_address: '192.168.4.12',
        rssi_dbm: this.rssiDbm,
        latency_ms: this.latencyMs,
        comm_errors: 0,
      },
      subsystems: {
        camera: { status: 'Unavailable', detail: 'Hardware TBD' },
        ai_service: { status: 'Offline', detail: 'Companion PC TBD' },
        gps: { status: 'Unavailable', detail: 'GPS Receiver Required' },
        cpu_memory: { status: 'Unavailable', detail: 'Not exposed by ESP32' },
      },
      last_command: this.lastCommand,
      active_mission: this._activeMission(),
      active_alert_count: this.alerts.filter((a) => a.status === 'Active').length,
    };
  }

  restoreSession() {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (!saved) return null;
    const u = this.users.find((x) => x.username === saved && x.active);
    if (!u) return null;
    this.currentUser = { session_id: `sim-${u.username}`, id: u.id, username: u.username, display_name: u.display_name, role: u.role };
    return this.currentUser;
  }

  handleWs(type, payload = {}) {
    if (!this.currentUser) return false;
    const { speedLimit, leaseMs } = this._bounds();

    if (type === 'safety.estop') {
      if (!['Admin', 'Operator'].includes(this.currentUser.role)) return false;
      this.estopLatched = true;
      this.mode = 'Emergency';
      this._halt('E-STOP LATCHED');
      this._addLog('safety', 'esp32-core', 'Critical', this.currentUser.username, 'Emergency Stop latched.');
      this._onUpdate?.('state');
      return true;
    }

    if (type === 'safety.reset') {
      if (!['Admin', 'Operator'].includes(this.currentUser.role)) return false;
      this.estopLatched = false;
      this.mode = 'Standby';
      this._halt('SAFE RESET -> STANDBY');
      this._addLog('safety', 'esp32-core', 'Info', this.currentUser.username, 'Deliberate safe E-Stop reset -> Standby.');
      this._onUpdate?.('state');
      return true;
    }

    if (type === 'control.stop') {
      this._halt('ACK OK (0% PWM)');
      this._onUpdate?.('state');
      return true;
    }

    if (type === 'control.move') {
      if (!['Admin', 'Operator'].includes(this.currentUser.role)) return false;
      if (this.estopLatched || this.movementLocked || !['Manual Control', 'Assisted'].includes(this.mode)) return false;
      if (this.lockOwner && this.lockOwner !== this.currentUser.username) return false;
      if (!this.lockOwner) {
        this.lockOwner = this.currentUser.username;
        this.lockSessionId = this.currentUser.session_id;
      }
      const dir = payload.direction || 'STOP';
      const bounded = Math.max(10, Math.min(speedLimit, Number(payload.speed) || 20));
      this.direction = dir;
      this.pwm = bounded;
      this.leftPwm = dir === 'LEFT' ? Math.max(0, Math.floor(bounded / 2)) : bounded;
      this.rightPwm = dir === 'RIGHT' ? Math.max(0, Math.floor(bounded / 2)) : bounded;
      this.leaseExpiresMs = Date.now() + leaseMs;
      this.lastCommand = {
        type: 'control.move',
        reqId: `sim-${Date.now() % 100000}`,
        ack: `ACK OK (${dir} ${bounded}%)`,
        timestamp: utcNowIso(),
      };
      const active = this._activeMission();
      if (active) active.command_count += 1;
      this._onUpdate?.('state');
      return true;
    }

    if (type === 'system.ping') {
      return true;
    }
    return false;
  }

  async api(pathWithQuery, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const url = new URL(pathWithQuery, 'http://localhost');
    const path = url.pathname;
    const body = options.body ? JSON.parse(options.body) : {};

    if (path === '/api/auth/login' && method === 'POST') {
      const u = this.users.find((x) => x.username === String(body.username || '').trim() && x.password === String(body.password || '') && x.active);
      if (!u) throw new Error('Invalid username or password');
      this.currentUser = { session_id: `sim-${u.username}`, id: u.id, username: u.username, display_name: u.display_name, role: u.role };
      sessionStorage.setItem(SESSION_KEY, u.username);
      this._addLog('security', 'auth-guard', 'Info', u.username, `Static-sim session started (Role: ${u.role}).`);
      return { ok: true, user: this.currentUser };
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      if (this.currentUser && this.lockOwner === this.currentUser.username) {
        this.lockOwner = null;
        this.lockSessionId = null;
      }
      this._halt('LOGOUT -> STANDBY');
      this.mode = 'Standby';
      this.currentUser = null;
      sessionStorage.removeItem(SESSION_KEY);
      return { ok: true };
    }

    if (path === '/api/auth/me' && method === 'GET') {
      const u = this.currentUser || this.restoreSession();
      if (!u) throw new Error('Authentication required');
      return { user: u };
    }

    if (path === '/api/auth/password' && method === 'POST') {
      const u = this._requireAuth();
      const target = this.users.find((x) => x.id === u.id);
      if (String(body.new_password || '').length < 8) throw new Error('Password must be at least 8 characters');
      if (target) target.password = body.new_password;
      this._addLog('security', 'auth-guard', 'Info', u.username, 'Account password updated.');
      return { ok: true };
    }

    if (path === '/api/users' && method === 'GET') {
      this._requireAuth(['Admin']);
      return { users: this.users.map(({ password, ...rest }) => rest) };
    }

    if (path === '/api/users' && method === 'POST') {
      const admin = this._requireAuth(['Admin']);
      const username = String(body.username || '').trim();
      if (!username || String(body.password || '').length < 8) throw new Error('Provide username and password (>= 8 chars)');
      if (this.users.some((x) => x.username === username)) throw new Error('Username already exists');
      this.users.push({
        id: this.users.length + 1,
        username,
        display_name: String(body.display_name || username).trim(),
        role: body.role || 'Viewer',
        password: body.password,
        active: 1,
        created_at: utcNowIso(),
      });
      this._addLog('security', 'auth-guard', 'Info', admin.username, `Created user '${username}' (${body.role || 'Viewer'}).`);
      return { ok: true };
    }

    if (path.startsWith('/api/users/') && method === 'PATCH') {
      const admin = this._requireAuth(['Admin']);
      const uid = Number(path.split('/').pop());
      const target = this.users.find((x) => x.id === uid);
      if (target) {
        if ('active' in body) target.active = body.active ? 1 : 0;
        if ('role' in body) target.role = body.role;
        this._addLog('security', 'auth-guard', 'Info', admin.username, `Updated user ID ${uid}.`);
      }
      return { ok: true };
    }

    if (path === '/api/state' && method === 'GET') {
      this._requireAuth();
      return {
        state: this.snapshot(),
        telemetry_history: this.telemetryHistory,
        versions: { firmware: 'v1.0.0-proto', software: 'v1.0.0' },
      };
    }

    if (path === '/api/safety/estop' && method === 'POST') {
      this._requireAuth(['Admin', 'Operator']);
      this.handleWs('safety.estop');
      return { ok: true, state: this.snapshot() };
    }

    if (path === '/api/safety/reset' && method === 'POST') {
      this._requireAuth(['Admin', 'Operator']);
      this.handleWs('safety.reset');
      return { ok: true, state: this.snapshot() };
    }

    if (path === '/api/control/mode' && method === 'POST') {
      const u = this._requireAuth(['Admin', 'Operator']);
      const mode = String(body.mode || '');
      if (this.estopLatched && mode !== 'Emergency') throw new Error('Blocked: Emergency Stop is latched.');
      this._halt(`MODE -> ${mode}`);
      this.mode = mode;
      this._addLog('mode', 'esp32-core', 'Info', u.username, `Operating mode switched to ${mode}.`);
      return { ok: true, message: `Operating mode set to ${mode}.`, state: this.snapshot() };
    }

    if (path === '/api/control/lock' && method === 'POST') {
      const u = this._requireAuth(['Admin', 'Operator']);
      const action = body.action;
      if (action === 'claim') {
        if (this.lockOwner && this.lockOwner !== u.username && !(body.force && u.role === 'Admin')) {
          throw new Error(`Control lock held by '${this.lockOwner}'.`);
        }
        this.lockOwner = u.username;
        this.lockSessionId = u.session_id;
        this._addLog('security', 'auth-guard', 'Info', u.username, 'Claimed controller lock.');
      } else if (action === 'release') {
        if (this.lockOwner === u.username || u.role === 'Admin') {
          this.lockOwner = null;
          this.lockSessionId = null;
          this._halt('LOCK RELEASED');
        }
      } else if (action === 'lock_movement') {
        this.movementLocked = Boolean(body.locked);
        if (this.movementLocked) this._halt('MOVEMENT LOCKED');
      }
      return { ok: true, state: this.snapshot() };
    }

    if (path === '/api/control/motor-test' && method === 'POST') {
      const u = this._requireAuth(['Admin', 'Operator']);
      if (this.estopLatched) throw new Error('Blocked: Emergency Stop is latched.');
      if (this.mode !== 'Standby') throw new Error('Individual motor test requires Standby mode.');
      const { speedLimit, leaseMs } = this._bounds();
      const mid = String(body.motor_id || '');
      const pwm = Number(body.pwm || 0);
      const bounded = pwm <= 0 ? 0 : Math.max(10, Math.min(Math.min(speedLimit, 35), pwm));
      Object.keys(this.motorTests).forEach((k) => {
        this.motorTests[k] = 0;
      });
      if (mid in this.motorTests) this.motorTests[mid] = bounded;
      this.leaseExpiresMs = bounded > 0 ? Date.now() + leaseMs : 0;
      this._addLog('command', 'motor-ctrl', 'Info', u.username, `Bench test on ${mid}: ${bounded}% PWM.`);
      return { ok: true, state: this.snapshot() };
    }

    if (path === '/api/system/restart' && method === 'POST') {
      const u = this._requireAuth(['Admin']);
      this._halt('CONTROLLED RESTART -> STANDBY');
      this.estopLatched = false;
      this.mode = 'Standby';
      this.bootMs = Date.now();
      this.lockOwner = null;
      this.lockSessionId = null;
      this._addLog('diagnostics', 'esp32-core', 'Warning', u.username, 'Controlled restart executed -> Standby.');
      return { ok: true, state: this.snapshot() };
    }

    if (path === '/api/missions' && method === 'GET') {
      this._requireAuth();
      return { missions: this.missions };
    }

    if (path === '/api/missions/start' && method === 'POST') {
      const u = this._requireAuth(['Admin', 'Operator']);
      const name = String(body.name || '').trim() || `Session ${this.missions.length + 1}`;
      const id = `MSN-${1001 + this.missions.length}`;
      this.missions.unshift({
        id,
        name,
        operator_username: u.username,
        status: 'Active',
        started_at: utcNowIso(),
        ended_at: null,
        duration_s: 0,
        command_count: 0,
        alert_count: 0,
      });
      this._addLog('command', 'esp32-core', 'Info', u.username, `Started mission session '${name}' (${id}).`);
      return { ok: true };
    }

    if (path.startsWith('/api/missions/') && path.endsWith('/status') && method === 'POST') {
      const u = this._requireAuth(['Admin', 'Operator']);
      const id = path.split('/')[3];
      const m = this.missions.find((x) => x.id === id);
      if (m) {
        m.status = body.status;
        if (body.status === 'Ended') m.ended_at = utcNowIso();
        this._addLog('command', 'esp32-core', 'Info', u.username, `Mission ${id} marked ${body.status}.`);
      }
      return { ok: true };
    }

    if (path === '/api/alerts' && method === 'GET') {
      this._requireAuth();
      const status = url.searchParams.get('status');
      return { alerts: status ? this.alerts.filter((a) => a.status === status) : this.alerts };
    }

    if (path.startsWith('/api/alerts/') && method === 'POST') {
      const u = this._requireAuth(['Admin', 'Operator']);
      const parts = path.split('/');
      const id = parts[3];
      const action = parts[4];
      const al = this.alerts.find((a) => a.id === id);
      if (al) {
        al.status = action === 'ack' ? 'Acknowledged' : 'Resolved';
        this._addLog('diagnostics', al.source, 'Info', u.username, `Alert ${id} ${al.status.toLowerCase()}.`);
      }
      return { ok: true };
    }

    if (path === '/api/logs' && method === 'GET') {
      this._requireAuth();
      const q = (url.searchParams.get('search') || '').trim().toLowerCase();
      const cat = url.searchParams.get('category') || 'all';
      const src = url.searchParams.get('source') || 'all';
      const sev = url.searchParams.get('severity') || 'all';
      const limit = Number(url.searchParams.get('limit') || 250);
      const filtered = this.logs
        .filter(
          (l) =>
            (cat === 'all' || l.category === cat) &&
            (src === 'all' || l.source === src) &&
            (sev === 'all' || l.severity === sev) &&
            (!q ||
              l.description.toLowerCase().includes(q) ||
              l.actor.toLowerCase().includes(q) ||
              l.source.toLowerCase().includes(q))
        )
        .slice(0, limit);
      return { logs: filtered };
    }

    if (path === '/api/ai-events' && method === 'GET') {
      this._requireAuth();
      return { events: this.aiEvents };
    }

    if (path === '/api/settings' && method === 'GET') {
      this._requireAuth();
      return {
        settings: this.settings,
        firmware_bounds: { min_pwm: 10, max_pwm: 60, min_lease_ms: 150, max_lease_ms: 500 },
      };
    }

    if (path === '/api/settings' && method === 'PUT') {
      const u = this._requireAuth(['Admin', 'Operator']);
      Object.entries(body).forEach(([k, v]) => {
        if (k === 'session_timeout_min' && u.role !== 'Admin') return;
        this.settings[k] = String(v);
      });
      this._addLog('diagnostics', 'esp32-core', 'Info', u.username, 'Configuration updated.');
      return { ok: true, settings: this.settings };
    }

    if (path === '/api/analytics' && method === 'GET') {
      this._requireAuth();
      const volts = this.telemetryHistory.map((t) => Number(t.voltage));
      const avgV = volts.length ? Number((volts.reduce((a, b) => a + b, 0) / volts.length).toFixed(2)) : 0;
      const minV = volts.length ? Math.min(...volts) : 0;
      const maxV = volts.length ? Math.max(...volts) : 0;
      return {
        summary: {
          mission_count: this.missions.length,
          total_mission_s: this.missions.reduce((a, m) => a + m.duration_s, 0),
          total_commands: this.missions.reduce((a, m) => a + m.command_count, 0),
          alert_count: this.alerts.length,
          active_alerts: this.alerts.filter((a) => a.status === 'Active').length,
          ai_demo_events: this.aiEvents.length,
          avg_voltage: avgV,
          min_voltage: minV,
          max_voltage: maxV,
        },
        missions: this.missions,
        telemetry: this.telemetryHistory,
        ai_events: this.aiEvents,
      };
    }

    throw new Error(`Unsupported endpoint in static mode: ${method} ${path}`);
  }

  exportLogsCsv() {
    const header = 'timestamp_utc,category,source,actor,severity,description\n';
    const escCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = this.logs
      .map((l) => [l.timestamp, l.category, l.source, l.actor, l.severity, l.description].map(escCsv).join(','))
      .join('\n');
    return header + rows;
  }
}
