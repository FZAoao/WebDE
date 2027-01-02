import { api } from './api.js';
import { applyPrefs, loadPrefs } from './prefs.js';
import { initDesktop } from './desktop.js';
import { initRipple } from './motion.js';
import { toast, confirmDialog } from './ui.js';
import { formatClockTime, formatClockDate, errorMessage } from './utils.js';

applyPrefs(loadPrefs());
initRipple();

const bootScreen = document.getElementById('boot-screen');
const bootStatus = bootScreen.querySelector('.boot-status');
const bootStatusHtml = bootStatus.innerHTML;

const loginScreen = document.getElementById('login-screen');
const loginCard = loginScreen.querySelector('.login-card');
const loginForm = document.getElementById('login-form');
const loginPassword = document.getElementById('login-password');
const loginToggle = document.getElementById('login-toggle-pwd');
const loginSubmit = document.getElementById('login-submit');
const loginSubmitText = loginSubmit.querySelector('.login-submit-text');
const loginSpinner = loginSubmit.querySelector('.login-spinner');
const loginError = document.getElementById('login-error');
const loginTitle = document.getElementById('login-title');
const loginSubtitle = loginScreen.querySelector('.login-sub');
const loginTimeEl = document.getElementById('login-time');
const loginDateEl = document.getElementById('login-date');
const loginHostnameEl = document.getElementById('login-hostname');
const loginHostEl = document.getElementById('login-host');
const loginUsernameEl = document.getElementById('login-username');
const loginFooterHostEl = document.getElementById('login-footer-host');
const loginAvatarEl = loginScreen.querySelector('.login-avatar');
const desktopEl = document.getElementById('desktop');

const LOGIN_MODES = {
  login: {
    title: '登录到 WebDE',
    subtitle: '请输入访问密码以进入服务器面板',
    action: '登录',
    busy: '正在登录...',
    avatar: 'person',
  },
  lock: {
    title: '会话已锁定',
    subtitle: '输入访问密码以解锁桌面',
    action: '解锁',
    busy: '正在解锁...',
    avatar: 'lock',
  },
  expired: {
    title: '会话已过期',
    subtitle: '请重新验证身份以继续使用面板',
    action: '重新登录',
    busy: '正在验证...',
    avatar: 'lock',
  },
};

let session = null;
let desktop = null;
let locked = false;
let loginMode = 'login';
let loginBusy = false;
let booting = false;

function showEl(el) {
  el.classList.remove('is-leaving');
  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
}

function hideEl(el, animate = false) {
  if (el.classList.contains('hidden')) return;
  if (!animate) {
    el.classList.remove('is-leaving');
    el.classList.add('hidden');
    el.setAttribute('aria-hidden', 'true');
    return;
  }
  el.classList.add('is-leaving');
  setTimeout(() => {
    if (!el.classList.contains('is-leaving')) return;
    el.classList.add('hidden');
    el.classList.remove('is-leaving');
    el.setAttribute('aria-hidden', 'true');
  }, 260);
}

function updateLoginClock() {
  if (document.hidden || loginScreen.classList.contains('hidden')) return;
  const now = new Date();
  loginTimeEl.textContent = formatClockTime(now);
  loginDateEl.textContent = `${now.getFullYear()}年${formatClockDate(now)}`;
}
updateLoginClock();
setInterval(updateLoginClock, 1000);

function setLoginBusy(busy) {
  loginBusy = busy;
  loginPassword.disabled = busy;
  loginToggle.disabled = busy;
  loginSubmit.disabled = busy;
  loginSpinner.hidden = !busy;
  loginSubmitText.textContent = busy ? LOGIN_MODES[loginMode].busy : LOGIN_MODES[loginMode].action;
}

function showLoginError(message) {
  loginError.textContent = message;
  loginError.hidden = !message;
}

function clearLoginError() {
  loginError.hidden = true;
  loginError.textContent = '';
}

function shakeLoginCard() {
  loginCard.classList.remove('shake');
  void loginCard.offsetWidth;
  loginCard.classList.add('shake');
}

function showLogin(mode = 'login') {
  loginMode = mode;
  locked = true;
  const config = LOGIN_MODES[mode] || LOGIN_MODES.login;
  const hostname = session?.hostname || 'server';
  const username = session?.user || 'admin';

  loginTitle.textContent = config.title;
  loginSubtitle.textContent = `${username}@${hostname} · ${config.subtitle}`;
  loginSubmitText.textContent = config.action;
  loginAvatarEl.innerHTML = `<span class="material-symbols-rounded" aria-hidden="true">${config.avatar}</span>`;
  loginHostnameEl.textContent = hostname;
  loginHostEl.textContent = hostname;
  loginUsernameEl.textContent = username;
  loginFooterHostEl.textContent = hostname;
  loginScreen.dataset.mode = mode;

  loginPassword.value = '';
  loginPassword.type = 'password';
  loginToggle.innerHTML = '<span class="material-symbols-rounded" aria-hidden="true">visibility_off</span>';
  loginToggle.title = '显示密码';
  loginToggle.setAttribute('aria-label', '显示密码');
  clearLoginError();
  setLoginBusy(false);

  desktop?.setLocked(true);
  if (desktop) desktopEl.inert = true;
  showEl(loginScreen);
  updateLoginClock();
  setTimeout(() => loginPassword.focus({ preventScroll: true }), 80);
}

function hideLogin() {
  hideEl(loginScreen, true);
  locked = false;
  desktopEl.inert = false;
  desktop?.setLocked(false);
  loginPassword.value = '';
  clearLoginError();
}

function handleLock() {
  if (locked) return;
  showLogin('lock');
}

async function handleLogout() {
  const ok = await confirmDialog('确定要退出当前会话吗？未保存的编辑器内容将会丢失。', {
    title: '退出登录',
    icon: 3,
    okText: '退出登录',
    danger: true,
  });
  if (!ok) return;
  try {
    await api.logout();
    window.location.reload();
  } catch (error) {
    toast(errorMessage(error, '退出登录失败'), 2);
  }
}

function enterDesktop() {
  if (!desktop) {
    desktop = initDesktop({
      session,
      onLock: handleLock,
      onLogout: handleLogout,
    });
  }
}

function showBootError(message) {
  bootStatus.textContent = '';
  bootStatus.classList.add('error');
  const icon = document.createElement('span');
  icon.className = 'material-symbols-rounded';
  icon.textContent = 'cloud_off';
  icon.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.textContent = message;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'boot-retry';
  retry.textContent = '重试';
  retry.addEventListener('click', () => boot());
  bootStatus.append(icon, text, retry);
}

async function boot() {
  if (booting) return;
  booting = true;
  showEl(bootScreen);
  bootStatus.className = 'boot-status';
  bootStatus.innerHTML = bootStatusHtml;
  try {
    const info = await api.session();
    session = info;
    if (info.authenticated) {
      enterDesktop();
      hideEl(bootScreen, true);
    } else {
      showLogin('login');
      hideEl(bootScreen, true);
    }
  } catch (error) {
    showBootError(errorMessage(error, '无法连接到服务器'));
  } finally {
    booting = false;
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (loginBusy) return;
  const password = loginPassword.value;
  if (!password) {
    showLoginError('请输入访问密码');
    loginPassword.focus();
    shakeLoginCard();
    return;
  }
  clearLoginError();
  setLoginBusy(true);
  try {
    const info = await api.login(password);
    session = info;
    setLoginBusy(false);
    enterDesktop();
    hideEl(bootScreen, true);
    hideLogin();
  } catch (error) {
    setLoginBusy(false);
    showLoginError(errorMessage(error, '登录失败'));
    shakeLoginCard();
    loginPassword.select();
  }
});

loginToggle.addEventListener('click', () => {
  const showing = loginPassword.type === 'text';
  loginPassword.type = showing ? 'password' : 'text';
  loginToggle.innerHTML = `<span class="material-symbols-rounded" aria-hidden="true">${showing ? 'visibility_off' : 'visibility'}</span>`;
  const label = showing ? '显示密码' : '隐藏密码';
  loginToggle.title = label;
  loginToggle.setAttribute('aria-label', label);
  loginPassword.focus();
});

loginScreen.addEventListener('pointerdown', (event) => {
  if (event.target === loginScreen) loginPassword.focus();
});

window.addEventListener('webde:unauthorized', () => {
  if (!desktop || locked) return;
  if (!loginScreen.classList.contains('hidden')) return;
  showLogin('expired');
});

window.addEventListener('webde:lock-request', handleLock);
window.addEventListener('webde:logout-request', handleLogout);

boot();
