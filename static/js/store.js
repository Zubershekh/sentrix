/**
 * Reactive state store + WebSocket client + dead-man lease manager for SENTRIX.
 */

import { SimBackend } from './sim-backend.js';

export const MODULES = [
  // Operations
  { id: 'overview', num: '01', group: 'Operations', title: 'Overview Dashboard', icon: 'dashboard' },
  { id: 'robot-control', num: '02', group: 'Operations', title: 'Robot Control', icon: 'gamepad' },
  { id: 'live-surveillance', num: '11', group: 'Operations', title: 'Live Surveillance', icon: 'videocam' },
  { id: 'ai-intelligence', num: '12', group: 'Operations', title: 'AI Intelligence', icon: 'psychology' },
  { id: 'operating-modes', num: '03', group: 'Operations', title: 'Operating Modes', icon: 'tune' },
  { id: 'mission-sessions', num: '04', group: 'Operations', title: 'Mission Sessions', icon: 'event_note' },
  { id: 'emergency-safety', num: '05', group: 'Operations', title: 'Emergency & Safety', icon: 'shield' },
  // Telemetry & Hardware
  { id: 'sensor-monitoring', num: '06', group: 'Telemetry & Hardware', title: 'Sensor Monitoring', icon: 'sensors' },
  { id: 'battery-power', num: '07', group: 'Telemetry & Hardware', title: 'Battery & Power', icon: 'battery_charging_full' },
  { id: 'motor-management', num: '08', group: 'Telemetry & Hardware', title: 'Motor Management', icon: 'settings_input_component' },
  { id: 'system-health', num: '09', group: 'Telemetry & Hardware', title: 'System Health', icon: 'monitor_heart' },
  { id: 'map-navigation', num: '14', group: 'Telemetry & Hardware', title: 'Map & Navigation', icon: 'map' },
  // Monitoring & Records
  { id: 'ai-event-timeline', num: '13', group: 'Monitoring & Records', title: 'AI Event Timeline', icon: 'timeline' },
  { id: 'alerts-notifications', num: '15', group: 'Monitoring & Records', title: 'Alerts & Notifications', icon: 'notifications_active' },
  { id: 'logs-events', num: '16', group: 'Monitoring & Records', title: 'Logs & History', icon: 'receipt_long' },
  { id: 'analytics-reports', num: '17', group: 'Monitoring & Records', title: 'Analytics & Reports', icon: 'analytics' },
  // System & Access
  { id: 'device-management', num: '18', group: 'System & Access', title: 'Device Management', icon: 'devices' },
  { id: 'network-connectivity', num: '10', group: 'System & Access', title: 'Network & Connectivity', icon: 'wifi' },
  { id: 'settings', num: '19', group: 'System & Access', title: 'Settings', icon: 'settings' },
  { id: 'security-users', num: '20', group: 'System & Access', title: 'Security & Users', icon: 'admin_panel_settings' },
  { id: 'about-sentrix', num: '21', group: 'System & Access', title: 'About SENTRIX', icon: 'info' },
];

class SentrixStore {
  constructor() {
    this.user = null;
    this.demoMode = false;
    this._sim = null;
    this.wsStatus = 'Disconnected';
    this.rover = null;
    this.telemetryHistory = [];
    this.lastAck = null;
    this.toast = null;
    this._listeners = new Set();
    this._ws = null;
    this._seq = 1;
    this._reconnectTimer = null;
    this._leaseInterval = null;
    this._activeDir = null;
    this._activeSpeed = 20;
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  notify(kind = 'state') {
    for (const fn of this._listeners) {
      try {
        fn(this, kind);
      } catch (err) {
        console.error('Store subscriber error:', err);
      }
    }
  }

  setToast(msg, level = 'info') {
    this.toast = { msg, level, ts: Date.now() };
    this.notify('toast');
  }

  _activateDemoMode() {
    if (!this._sim) {
      this._sim = new SimBackend();
    }
    this.demoMode = true;
    return this._sim;
  }

  async api(path, options = {}) {
    if (this.demoMode) {
      try {
        return await this._sim.api(path, options);
      } catch (err) {
        if (err.status === 401 && path !== '/api/auth/login') {
          this.user = null;
          this.disconnectWs();
          this.notify('auth');
        }
        throw err;
      }
    }

    let res;
    try {
      res = await fetch(path, {
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        ...options,
      });
    } catch {
      return await this._activateDemoMode().api(path, options);
    }

    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      return await this._activateDemoMode().api(path, options);
    }

    if (res.status === 401 && path !== '/api/auth/login') {
      this.user = null;
      this.disconnectWs();
      this.notify('auth');
      throw new Error('Authentication required');
    }
    const data = await res.json();
    if (!res.ok) {
      const detail = (data && (data.reason || data.message || data.error)) || res.statusText;
      throw new Error(detail);
    }
    return data;
  }

  async checkSession() {
    try {
      const me = await this.api('/api/auth/me');
      this.user = me.user;
      await this.refreshState();
      this.connectWs();
      return true;
    } catch {
      this.user = null;
      return false;
    }
  }

  async login(username, password) {
    const data = await this.api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    this.user = data.user;
    await this.refreshState();
    this.connectWs();
    this.notify('auth');
  }

  async logout() {
    this.stopHoldMotion();
    try {
      await this.api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    this.user = null;
    this.rover = null;
    this.disconnectWs();
    this.notify('auth');
  }

  async refreshState() {
    const data = await this.api('/api/state');
    this.rover = data.state;
    this.telemetryHistory = data.telemetry_history || [];
    this.notify('state');
  }

  connectWs() {
    if (!this.user) return;
    if (this.demoMode && this._sim) {
      this.wsStatus = 'Static Sim';
      this._sim.startLoops((kind) => {
        this.rover = this._sim.snapshot();
        this.telemetryHistory = this._sim.telemetryHistory;
        this.notify(kind);
      });
      this.notify('ws');
      return;
    }
    if (this._ws && (this._ws.readyState === WebSocket.OPEN || this._ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    clearTimeout(this._reconnectTimer);
    this.wsStatus = 'Connecting';
    this.notify('ws');

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this._ws = ws;

    ws.onopen = () => {
      this.wsStatus = 'Simulated';
      this._seq = 1;
      this.notify('ws');
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.state) {
          this.rover = msg.state;
          if (msg.type === 'telemetry') {
            this.telemetryHistory = [
              ...this.telemetryHistory.slice(-59),
              {
                timestamp: msg.timestamp,
                voltage: msg.state.sensors.voltage_v,
                ultrasonic_cm: msg.state.sensors.ultrasonic_cm,
                board_temp_c: msg.state.sensors.board_temp_c,
              },
            ];
          }
        }
        if (msg.type === 'ack') {
          this.lastAck = msg;
        }
        this.notify(msg.type === 'telemetry' ? 'telemetry' : 'state');
      } catch (err) {
        console.error('WS parse error:', err);
      }
    };

    ws.onclose = () => {
      this.stopHoldMotion(false);
      this.wsStatus = 'Disconnected';
      this.notify('ws');
      if (this.user) {
        this._reconnectTimer = setTimeout(() => this.connectWs(), 1500);
      }
    };
  }

  disconnectWs() {
    clearTimeout(this._reconnectTimer);
    this.stopHoldMotion(false);
    if (this.demoMode && this._sim) {
      this._sim.stopLoops();
    }
    if (this._ws) {
      this._ws.onclose = null;
      this._ws.close();
      this._ws = null;
    }
    this.wsStatus = 'Disconnected';
  }

  sendWs(type, payload = {}) {
    if (this.demoMode && this._sim) {
      return this._sim.handleWs(type, payload);
    }
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    const reqId = `req-${Date.now().toString(36)}-${this._seq}`;
    this._ws.send(
      JSON.stringify({
        type,
        seq: this._seq++,
        reqId,
        timestamp: new Date().toISOString(),
        ...payload,
      })
    );
    return true;
  }

  // Dead-man lease renewal loop while button/joystick is held
  startHoldMotion(direction, speed) {
    this._activeDir = direction;
    this._activeSpeed = speed;
    this.sendWs('control.move', { direction, speed });
    clearInterval(this._leaseInterval);
    this._leaseInterval = setInterval(() => {
      if (this._activeDir && this._activeDir !== 'STOP') {
        this.sendWs('control.move', { direction: this._activeDir, speed: this._activeSpeed });
      }
    }, 120);
  }

  updateHoldSpeed(speed) {
    this._activeSpeed = speed;
  }

  stopHoldMotion(sendStop = true) {
    clearInterval(this._leaseInterval);
    this._leaseInterval = null;
    const hadMotion = Boolean(this._activeDir && this._activeDir !== 'STOP');
    this._activeDir = null;
    if (sendStop && hadMotion) {
      this.sendWs('control.stop', {});
    }
  }

  async triggerEstop() {
    this.stopHoldMotion(false);
    if (!this.sendWs('safety.estop')) {
      const res = await this.api('/api/safety/estop', { method: 'POST' });
      this.rover = res.state;
      this.notify('state');
    }
  }

  async resetEstop() {
    if (!this.sendWs('safety.reset')) {
      const res = await this.api('/api/safety/reset', { method: 'POST' });
      this.rover = res.state;
      this.notify('state');
    }
  }
}

export const store = new SentrixStore();
