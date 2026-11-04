import { startBackground } from './background.js';

const BASE = __INSTALL_BASE_URL__;

const OS = {
  unix: {
    command: `curl -fsSL ${BASE}/install.sh | sh`,
    prompt: '$',
    script: 'install.sh',
  },
  windows: {
    command: `irm ${BASE}/install.ps1 | iex`,
    prompt: '>',
    script: 'install.ps1',
  },
};

const $ = (sel) => document.querySelector(sel);
const tablist = $('.tabs');
const tabs = [...document.querySelectorAll('.tab')];
const panel = $('#panel');
const cmd = $('#cmd');
const prompt = $('.cmd-prompt');
const scriptLink = $('#script-link');
const copyBtn = $('#copy');
const status = $('#status');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- OS detection ----------
function detectOS() {
  const fromHash = location.hash.slice(1);
  if (fromHash in OS) return fromHash;
  const platform = navigator.userAgentData?.platform || navigator.platform || '';
  return /win/i.test(platform) || /Windows/.test(navigator.userAgent) ? 'windows' : 'unix';
}

// ---------- tabs ----------
function placePill(tab) {
  tablist.style.setProperty('--pill-x', `${tab.offsetLeft}px`);
  tablist.style.setProperty('--pill-w', `${tab.offsetWidth}px`);
}

// The shell is exactly as wide as the command, on one line. On narrow
// screens shrink the font until it fits (down to 8px; below that the shell
// scrolls sideways instead of wrapping).
function fitCommand() {
  cmd.style.fontSize = '';
  const full = cmd.scrollWidth;
  const room = cmd.clientWidth;
  if (full <= room) return;
  const base = parseFloat(getComputedStyle(cmd).fontSize);
  cmd.style.fontSize = `${Math.max(8,Math.floor(((base * room) / full) * 10) / 10)}px`;
}

const shell = $('.cmd');
let swapTimer = 0;
// After the width animation, hand the width back to CSS (max-content).
shell.addEventListener('transitionend', (e) => {
  if (e.target !== shell || e.propertyName !== 'width') return;
  shell.classList.remove('is-resizing');
  shell.style.width = '';
});

let current = null;
function select(os, { focus = false, animate = true } = {}) {
  const tab = tabs.find((t) => t.dataset.os === os);
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  }
  panel.setAttribute('aria-labelledby', tab.id);
  placePill(tab);
  if (focus) tab.focus();
  if (os === current) return;
  current = os;

  const apply = () => {
    const o = OS[os];
    cmd.textContent = o.command;
    prompt.textContent = o.prompt;
    scriptLink.href = o.script;
    resetCopy();
    fitCommand();
  };
  if (!animate || reducedMotion.matches) return apply();

  // Fade the old command out, then let the shell glide from its old width
  // to the new one while the new command fades in.
  clearTimeout(swapTimer);
  cmd.classList.add('is-swapping');
  swapTimer = setTimeout(() => {
    const from = shell.getBoundingClientRect().width;
    shell.style.width = '';
    shell.classList.remove('is-resizing');
    apply();
    const to = shell.getBoundingClientRect().width;
    shell.style.width = `${from}px`;
    void shell.offsetWidth; // commit the start width before transitioning
    shell.classList.add('is-resizing');
    shell.style.width = `${to}px`;
    cmd.classList.remove('is-swapping');
  }, 140);
}

tablist.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (tab) select(tab.dataset.os);
});

// Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern).
tablist.addEventListener('keydown', (e) => {
  const i = tabs.indexOf(document.activeElement);
  if (i === -1) return;
  let next = null;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % tabs.length;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = tabs.length - 1;
  if (next === null) return;
  e.preventDefault();
  select(tabs[next].dataset.os, { focus: true });
});

addEventListener('resize', () => {
  placePill(tabs.find((t) => t.tabIndex === 0));
  fitCommand();
});

// ---------- copy ----------
let copyTimer = 0;
function resetCopy() {
  clearTimeout(copyTimer);
  copyBtn.classList.remove('is-copied');
  copyBtn.setAttribute('aria-label', 'Copy install command');
}

async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for non-secure origins (e.g. testing over plain http on a LAN IP).
    const range = document.createRange();
    range.selectNodeContents(cmd);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    sel.removeAllRanges();
    return ok;
  }
}

copyBtn.addEventListener('click', async () => {
  const ok = await writeClipboard(cmd.textContent);
  resetCopy();
  if (!ok) {
    status.textContent = 'Copy failed. Select the command and copy it manually.';
    return;
  }
  void copyBtn.offsetWidth; // restart the animation on repeated clicks
  copyBtn.classList.add('is-copied');
  copyBtn.setAttribute('aria-label', 'Copied');
  status.textContent = 'Install command copied to clipboard.';
  copyTimer = setTimeout(resetCopy, 2000);
});

// ---------- start ----------
select(detectOS(), { animate: false });
// Enable the pill transition only after the first placement.
requestAnimationFrame(() => requestAnimationFrame(() => tablist.classList.add('is-ready')));
document.fonts?.ready.then(() => {
  placePill(tabs.find((t) => t.tabIndex === 0));
  fitCommand();
});

startBackground($('#shader'), reducedMotion);
