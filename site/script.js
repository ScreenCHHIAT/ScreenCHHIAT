const CATALOG = [
  { hex: '0x0F', category: 'DisplayPort', name: 'DisplayPort 1', notes: 'Standard MCCS DisplayPort 1' },
  { hex: '0x10', category: 'DisplayPort', name: 'DisplayPort 2', notes: 'Standard MCCS DisplayPort 2 (or MiniDP)' },
  { hex: '0x14', category: 'DisplayPort', name: 'DisplayPort 3 / HDMI 4 (Alt)', notes: 'Alternate DP 3 or HDMI 4 on Dell / LG / ASUS' },
  { hex: '0x11', category: 'HDMI', name: 'HDMI 1', notes: 'Standard MCCS HDMI 1' },
  { hex: '0x12', category: 'HDMI', name: 'HDMI 2', notes: 'Standard MCCS HDMI 2' },
  { hex: '0x13', category: 'HDMI', name: 'HDMI 3', notes: 'Standard MCCS HDMI 3' },
  { hex: '0x1B', category: 'USB-C / Thunderbolt', name: 'USB-C (Standard)', notes: 'Dell UltraSharp, BenQ PD/EW, Lenovo, HP, Gigabyte' },
  { hex: '0x19', category: 'USB-C / Thunderbolt', name: 'USB-C / Thunderbolt (LG / Samsung)', notes: 'LG UltraFine / UltraGear & Samsung ViewFinity' },
  { hex: '0x1A', category: 'USB-C / Thunderbolt', name: 'USB-C 2 (Alt)', notes: 'Secondary USB-C / DP Alt-Mode (ASUS ROG, dual USB-C)' },
  { hex: '0x1C', category: 'USB-C / Thunderbolt', name: 'USB-C (ASUS / MSI)', notes: 'ASUS ProArt / ROG and MSI Creator monitors' },
  { hex: '0xD0', category: 'USB-C / Thunderbolt', name: 'LG USB-C 1', notes: 'LG DualUp, 27UP850, 32UN880, 38WN95C' },
  { hex: '0xD1', category: 'USB-C / Thunderbolt', name: 'LG USB-C 2', notes: 'LG secondary USB-C / Thunderbolt downstream' },
  { hex: '0xD2', category: 'USB-C / Thunderbolt', name: 'LG Thunderbolt', notes: 'LG Thunderbolt 3 / 4 upstream' },
  { hex: '0x03', category: 'DVI', name: 'DVI 1', notes: 'Standard MCCS DVI 1' },
  { hex: '0x04', category: 'DVI', name: 'DVI 2', notes: 'Standard MCCS DVI 2' },
  { hex: '0x01', category: 'VGA / Analog', name: 'VGA 1 (D-Sub)', notes: 'Standard MCCS Analog 1' },
  { hex: '0x02', category: 'VGA / Analog', name: 'VGA 2', notes: 'Standard MCCS Analog 2' },
  { hex: '0x05', category: 'Video / Legacy', name: 'Composite Video 1', notes: 'Legacy MCCS video input (0x05–0x0E also supported)' },
  { hex: '0x15', category: 'Vendor / Custom', name: 'Vendor Input 0x15', notes: 'Samsung / ASUS / Philips alternate input' },
  { hex: '0x0111', category: 'Vendor / Custom', name: 'High-Byte HDMI 1', notes: '16-bit 0x01xx firmware quirk (also 0x0112, 0x010F)' }
];

const mon1InputEl = document.getElementById('sim-mon-1-input');
const mon1HostEl = document.getElementById('sim-mon-1-host');
const mon2InputEl = document.getElementById('sim-mon-2-input');
const mon2HostEl = document.getElementById('sim-mon-2-host');
const osdEl = document.getElementById('sim-osd');
const osdTitleEl = document.getElementById('sim-osd-title');
const osdSubEl = document.getElementById('sim-osd-sub');
const osdBadgeEl = document.getElementById('sim-osd-badge');

const mon1Cycle = [
  { input: 'DisplayPort 1 (0x0F)', host: 'Source: Gaming PC', badge: '0x0F', title: 'DisplayPort 1' },
  { input: 'USB-C (0x1A)', host: 'Source: Work MacBook Pro', badge: '0x1A', title: 'USB-C' },
  { input: 'HDMI 1 (0x11)', host: 'Source: PlayStation 5', badge: '0x11', title: 'HDMI 1' },
];
let cycleIdx = 0;

function flashMonitor(selector) {
  const screen = document.querySelector(`${selector} .sim-screen`);
  if (!screen) return;
  screen.classList.remove('flash');
  void screen.offsetWidth;
  screen.classList.add('flash');
  setTimeout(() => screen.classList.remove('flash'), 500);
}

function showSimOsd(title, subtitle, badge) {
  osdTitleEl.textContent = title;
  osdSubEl.textContent = subtitle;
  osdBadgeEl.textContent = badge;
  osdEl.classList.remove('pulse');
  void osdEl.offsetWidth;
  osdEl.classList.add('pulse');
  setTimeout(() => osdEl.classList.remove('pulse'), 300);
}

document.querySelectorAll('.sim-key').forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.getAttribute('data-action');
    if (action === 'dp1') {
      cycleIdx = 0;
      mon1InputEl.textContent = 'DisplayPort 1 (0x0F)';
      mon1HostEl.textContent = 'Source: Gaming PC';
      flashMonitor('#sim-mon-1');
      showSimOsd('DisplayPort 1', 'ASUS ROG Swift OLED PG32UCDM', '0x0F');
    } else if (action === 'usbc') {
      cycleIdx = 1;
      mon1InputEl.textContent = 'USB-C (0x1A)';
      mon1HostEl.textContent = 'Source: Work MacBook Pro';
      flashMonitor('#sim-mon-1');
      showSimOsd('USB-C', 'ASUS ROG Swift OLED PG32UCDM', '0x1A');
    } else if (action === 'cycle') {
      cycleIdx = (cycleIdx + 1) % mon1Cycle.length;
      const step = mon1Cycle[cycleIdx];
      mon1InputEl.textContent = step.input;
      mon1HostEl.textContent = step.host;
      flashMonitor('#sim-mon-1');
      showSimOsd(step.title, `ASUS ROG Swift OLED PG32UCDM · Cycle (${cycleIdx + 1}/${mon1Cycle.length})`, step.badge);
    } else if (action === 'scene-work') {
      cycleIdx = 1;
      mon1InputEl.textContent = 'USB-C (0x1A)';
      mon1HostEl.textContent = 'Source: Work MacBook Pro';
      mon2InputEl.textContent = 'USB-C (0x1B)';
      mon2HostEl.textContent = 'Source: Work MacBook Pro';
      flashMonitor('#sim-mon-1');
      flashMonitor('#sim-mon-2');
      showSimOsd('Scene: All Work', 'ASUS → USB-C · BenQ → USB-C', '2/2');
    } else if (action === 'scene-game') {
      cycleIdx = 0;
      mon1InputEl.textContent = 'DisplayPort 1 (0x0F)';
      mon1HostEl.textContent = 'Source: Gaming PC';
      mon2InputEl.textContent = 'HDMI 1 (0x11)';
      mon2HostEl.textContent = 'Source: Console / Dock';
      flashMonitor('#sim-mon-1');
      flashMonitor('#sim-mon-2');
      showSimOsd('Scene: Dual PC/Console', 'ASUS → DP 1 · BenQ → HDMI 1', '2/2');
    }
  });
});

let currentCategory = 'ALL';
const searchEl = document.getElementById('catalog-search');
const tbodyEl = document.getElementById('catalog-tbody');

function renderCatalog() {
  const q = (searchEl.value || '').trim().toLowerCase();
  const rows = CATALOG.filter((item) => {
    if (currentCategory !== 'ALL' && item.category !== currentCategory) return false;
    if (!q) return true;
    return (
      item.hex.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.notes.toLowerCase().includes(q)
    );
  });

  tbodyEl.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td><code>${r.hex}</code></td>
        <td>${r.category}</td>
        <td><strong>${r.name}</strong></td>
        <td style="color:#94a3b8">${r.notes}</td>
      </tr>`,
    )
    .join('');
}

document.querySelectorAll('#catalog-filters .pill-btn').forEach((pill) => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('#catalog-filters .pill-btn').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    currentCategory = pill.getAttribute('data-cat') || 'ALL';
    renderCatalog();
  });
});

searchEl.addEventListener('input', renderCatalog);
renderCatalog();
