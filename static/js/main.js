import { MODULES, store } from './store.js';
import { esc } from './ui.js';
import {
  renderOverview,
  renderRobotControl,
  renderOperatingModes,
  renderMissionSessions,
  renderEmergencySafety,
} from './views/operations.js';
import {
  renderSensorMonitoring,
  renderBatteryPower,
  renderMotorManagement,
  renderSystemHealth,
  renderMapNavigation,
} from './views/telemetry.js';
import {
  renderLiveSurveillance,
  renderAiIntelligence,
  renderAiEventTimeline,
  renderAlerts,
  renderLogs,
  renderAnalytics,
} from './views/monitoring.js';
import {
  renderDeviceManagement,
  renderNetworkConnectivity,
  renderSettings,
  renderSecurityUsers,
  renderAboutSentrix,
} from './views/system.js';

const VIEW_MAP = {
  overview: renderOverview,
  'robot-control': renderRobotControl,
  'live-surveillance': renderLiveSurveillance,
  'ai-intelligence': renderAiIntelligence,
  'operating-modes': renderOperatingModes,
  'mission-sessions': renderMissionSessions,
  'emergency-safety': renderEmergencySafety,
  'sensor-monitoring': renderSensorMonitoring,
  'battery-power': renderBatteryPower,
  'motor-management': renderMotorManagement,
  'system-health': renderSystemHealth,
  'map-navigation': renderMapNavigation,
  'ai-event-timeline': renderAiEventTimeline,
  'alerts-notifications': renderAlerts,
  'logs-events': renderLogs,
  'analytics-reports': renderAnalytics,
  'device-management': renderDeviceManagement,
  'network-connectivity': renderNetworkConnectivity,
  settings: renderSettings,
  'security-users': renderSecurityUsers,
  'about-sentrix': renderAboutSentrix,
};

let currentRouteId = 'overview';
let currentViewController = null;

function getRouteId() {
  const hash = location.hash.replace(/^#\/?/, '').trim();
  return VIEW_MAP[hash] ? hash : 'overview';
}

function buildSidebar() {
  const nav = document.getElementById('sidebar-nav');
  const groups = ['Operations', 'Telemetry & Hardware', 'Monitoring & Records', 'System & Access'];
  nav.innerHTML = groups
    .map((group) => {
      const items = MODULES.filter((m) => m.group === group);
      return `
      <div class="nav-group">
        <span class="sidebar-label nav-group-title t-mono-sm">${esc(group)}</span>
        ${items
          .map(
            (m) => `
          <a href="#/${m.id}" class="nav-link" data-nav="${m.id}" data-tooltip="${esc(m.title)}">
            <span class="material-symbols-outlined" style="font-size:16px" aria-hidden="true">${m.icon}</span>
            <span class="sidebar-label t-label-md" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.title)}</span>
          </a>`
          )
          .join('')}
      </div>`;
    })
    .join('');
}

function updateChrome() {
  const mod = MODULES.find((m) => m.id === currentRouteId) || MODULES[0];
  document.title = `${mod.title} — SENTRIX`;
  document.getElementById('hdr-module-title').textContent = mod.title;

  document.querySelectorAll('.nav-link[data-nav]').forEach((el) => {
    const active = el.dataset.nav === currentRouteId;
    el.classList.toggle('active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });

  // Auth modal & user footer
  const authModal = document.getElementById('auth-modal');
  if (store.user) {
    authModal.hidden = true;
    document.getElementById('sidebar-user-name').textContent = store.user.display_name || store.user.username;
    document.getElementById('sidebar-user-role').textContent = `Role: ${store.user.role}`;
  } else {
    authModal.hidden = false;
    document.getElementById('sidebar-user-name').textContent = 'Not signed in';
    document.getElementById('sidebar-user-role').textContent = 'Role: —';
  }

  // WS badge
  const wsDot = document.getElementById('ws-dot');
  const wsLabel = document.getElementById('ws-label');
  const wsOk = store.wsStatus === 'Simulated' || store.wsStatus === 'Static Sim';
  wsDot.className = `dot ${wsOk ? 'dot-success' : store.wsStatus === 'Connecting' ? 'dot-warning' : 'dot-error'}`;
  wsLabel.textContent = `WS: ${store.wsStatus}`;

  // Rover status in topbar
  const r = store.rover;
  if (r) {
    document.getElementById('hdr-rover-status').textContent = `${r.robot_id} • ${r.estop_latched ? 'E-STOP' : 'Online'}`;
    const pill = document.getElementById('hdr-status-pill');
    pill.className = `pill ${r.estop_latched ? 'pill-error' : 'pill-success'}`;
    pill.querySelector('.dot').className = `dot dot-sm ${r.estop_latched ? 'dot-error' : 'dot-success'}`;

    document.getElementById('hdr-mode-link').textContent = `Mode: ${r.mode}`;
    document.getElementById('hdr-voltage').textContent = `${r.sensors.voltage_v}V`;
    document.getElementById('hdr-alert-count').textContent = String(r.active_alert_count || 0);
    document.getElementById('estop-banner').hidden = !r.estop_latched;

    const resetBtn = document.getElementById('estop-reset');
    const canOp = Boolean(store.user && (store.user.role === 'Admin' || store.user.role === 'Operator'));
    resetBtn.disabled = !canOp;
    document.getElementById('global-estop').disabled = !canOp;
  }
}

async function renderCurrentRoute() {
  if (currentViewController && typeof currentViewController.cleanup === 'function') {
    currentViewController.cleanup();
  }
  currentViewController = null;
  currentRouteId = getRouteId();
  updateChrome();

  const main = document.getElementById('app-main');
  const mainCol = document.querySelector('.main-col');
  if (mainCol) mainCol.scrollTop = 0;
  if (!store.user) {
    main.innerHTML = `<div class="t-body-md c-muted">Sign in to access SENTRIX Control Station.</div>`;
    return;
  }
  const renderer = VIEW_MAP[currentRouteId] || renderOverview;
  try {
    currentViewController = (await renderer(main, store)) || null;
  } catch (err) {
    main.innerHTML = `<div class="callout-left err"><div class="t-title-md c-error">Error rendering view</div><div class="t-body-sm c-muted">${esc(err.message)}</div></div>`;
  }
}

function showToast(toast) {
  const stack = document.getElementById('toast-stack');
  if (!stack || !toast) return;
  const el = document.createElement('div');
  el.className = `toast toast-${toast.level || 'info'}`;
  el.innerHTML = `
    <span>${esc(toast.msg)}</span>
    <button type="button" class="icon-btn" style="width:22px;height:22px;min-width:22px;min-height:22px;" aria-label="Dismiss notification">
      <span class="material-symbols-outlined" style="font-size:15px;" aria-hidden="true">close</span>
    </button>
  `;
  const remove = () => {
    if (el.parentNode) el.parentNode.removeChild(el);
  };
  el.querySelector('button').addEventListener('click', remove);
  stack.appendChild(el);
  while (stack.children.length > 4) {
    stack.removeChild(stack.firstChild);
  }
  setTimeout(remove, 3800);
}

function bindGlobalEvents() {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const railTip = document.createElement('div');
  railTip.className = 'rail-tooltip';
  railTip.hidden = true;
  document.body.appendChild(railTip);

  const setMobileMenu = (open) => {
    sidebar.classList.toggle('mobile-open', open);
    if (backdrop) backdrop.hidden = !open;
  };

  document.getElementById('sidebar-toggle').addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
    railTip.hidden = true;
  });
  document.getElementById('sidebar-nav').addEventListener('mouseover', (e) => {
    if (!sidebar.classList.contains('collapsed')) return;
    const link = e.target.closest('.nav-link[data-tooltip]');
    if (!link) return;
    const rect = link.getBoundingClientRect();
    railTip.textContent = link.dataset.tooltip;
    railTip.style.left = `${Math.round(rect.right + 10)}px`;
    railTip.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
    railTip.style.transform = 'translateY(-50%)';
    railTip.hidden = false;
  });
  document.getElementById('sidebar-nav').addEventListener('mouseout', (e) => {
    if (!e.target.closest('.nav-link')) return;
    railTip.hidden = true;
  });
  sidebar.addEventListener('scroll', () => { railTip.hidden = true; });
  document.getElementById('mobile-menu-btn').addEventListener('click', () => {
    setMobileMenu(!sidebar.classList.contains('mobile-open'));
  });
  document.getElementById('sidebar-close-mobile')?.addEventListener('click', () => setMobileMenu(false));
  backdrop?.addEventListener('click', () => setMobileMenu(false));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar.classList.contains('mobile-open')) {
      setMobileMenu(false);
    }
  });
  document.getElementById('sidebar-nav').addEventListener('click', (e) => {
    if (e.target.closest('a')) setMobileMenu(false);
  });

  document.getElementById('global-estop').addEventListener('click', async () => {
    try {
      await store.triggerEstop();
      store.setToast('Emergency Stop latched — all motors halted.', 'error');
    } catch (err) {
      store.setToast(err.message, 'error');
    }
  });
  document.getElementById('estop-reset').addEventListener('click', async () => {
    try {
      await store.resetEstop();
      store.setToast('Emergency Stop reset — rover returned to Standby.', 'success');
    } catch (err) {
      store.setToast(err.message, 'error');
    }
  });
  document.getElementById('sidebar-logout-btn').addEventListener('click', async () => {
    await store.logout();
    store.setToast('Signed out safely.', 'info');
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href="/api/logs/export.csv"]');
    if (!link || !store.demoMode || !store._sim) return;
    e.preventDefault();
    const csv = store._sim.exportLogsCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const tmp = document.createElement('a');
    tmp.href = URL.createObjectURL(blob);
    tmp.download = 'sentrix-logs-utc.csv';
    tmp.click();
    URL.revokeObjectURL(tmp.href);
  });

  // Auth form
  document.querySelectorAll('.demo-fill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('login-username').value = btn.dataset.u;
      document.getElementById('login-password').value = btn.dataset.p;
      document.querySelectorAll('.demo-fill').forEach((b) => b.classList.remove('btn-primary'));
      btn.classList.add('btn-primary');
    });
  });

  const pwInput = document.getElementById('login-password');
  const pwToggle = document.getElementById('toggle-login-pw');
  pwToggle?.addEventListener('click', () => {
    const show = pwInput.type === 'password';
    pwInput.type = show ? 'text' : 'password';
    pwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    pwToggle.querySelector('.material-symbols-outlined').textContent = show ? 'visibility_off' : 'visibility';
  });

  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    errEl.hidden = true;
    try {
      await store.login(
        document.getElementById('login-username').value,
        document.getElementById('login-password').value
      );
      await renderCurrentRoute();
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = err.message;
    }
  });

  // Live UTC clock
  const tickClock = () => {
    document.getElementById('live-clock').textContent = `${new Date().toISOString().substring(11, 19)} UTC`;
  };
  tickClock();
  setInterval(tickClock, 1000);

  window.addEventListener('hashchange', () => renderCurrentRoute());

  store.subscribe((st, kind) => {
    if (kind === 'toast') {
      showToast(st.toast);
      return;
    }
    updateChrome();
    if (kind === 'auth') {
      renderCurrentRoute();
    } else if (currentViewController && typeof currentViewController.onTelemetry === 'function') {
      currentViewController.onTelemetry(st);
    }
  });
}

async function init() {
  buildSidebar();
  bindGlobalEvents();
  await store.checkSession();
  await renderCurrentRoute();
}

init();
