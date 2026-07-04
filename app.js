/* ===========================================================
   GlowScan — scanner de codes-barres pour inventaire GlowShop
   =========================================================== */

const STORAGE_KEY = 'glowscan_items_v1';
const BARCODE_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
];

let items = [];
let html5Qrcode = null;
let scannerRunning = false;
let pendingBarcode = null;
let torchOn = false;

/* ---------- DOM refs ---------- */
const el = (id) => document.getElementById(id);
const itemsList = el('itemsList');
const emptyState = el('emptyState');
const countBadge = el('countBadge');
const totalValue = el('totalValue');
const scannerOverlay = el('scannerOverlay');
const modalBackdrop = el('modalBackdrop');
const modalBarcode = el('modalBarcode');
const nameInput = el('nameInput');
const qtyInput = el('qtyInput');
const priceInput = el('priceInput');
const modalSubtotal = el('modalSubtotal');
const toast = el('toast');

/* ---------- Persistence ---------- */
function loadItems() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    items = raw ? JSON.parse(raw) : [];
  } catch (e) {
    items = [];
  }
}
function saveItems() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

/* ---------- Formatting ---------- */
function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}
function formatMoney(n) {
  return n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' DA';
}
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('show'), 1800);
}

/* ---------- Render ---------- */
function render() {
  itemsList.innerHTML = '';
  if (items.length === 0) {
    emptyState.style.display = 'block';
  } else {
    emptyState.style.display = 'none';
  }

  let grandTotal = 0;
  items.forEach((item, idx) => {
    grandTotal += item.subtotal;
    const li = document.createElement('li');
    li.className = 'item-card';
    li.innerHTML = `
      <div class="item-info">
        ${item.name ? `<div class="item-name">${escapeHtml(item.name)}</div>` : ''}
        <div class="item-barcode">${item.barcode}</div>
        <div class="item-meta">Qté ${item.qty} × ${formatMoney(item.price)}</div>
      </div>
      <div class="item-right">
        <span class="item-subtotal">${formatMoney(item.subtotal)}</span>
        <button class="item-delete" data-idx="${idx}" aria-label="Supprimer">✕</button>
      </div>
    `;
    itemsList.appendChild(li);
  });

  countBadge.textContent = `${items.length} article${items.length > 1 ? 's' : ''}`;
  totalValue.textContent = formatMoney(grandTotal);

  itemsList.querySelectorAll('.item-delete').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx, 10);
      items.splice(idx, 1);
      saveItems();
      render();
    });
  });
}

/* ---------- Scanner ---------- */
function openScanner() {
  scannerOverlay.classList.add('active');
  startCamera();
}
function closeScanner() {
  scannerOverlay.classList.remove('active');
  stopCamera();
}
function startCamera() {
  if (scannerRunning) return;
  html5Qrcode = new Html5Qrcode('qr-reader', { formatsToSupport: BARCODE_FORMATS, verbose: false });
  html5Qrcode
    .start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: { width: 280, height: 160 }, aspectRatio: 1.7777 },
      onScanSuccess,
      () => {} /* ignore per-frame decode failures */
    )
    .then(() => { scannerRunning = true; })
    .catch((err) => {
      showToast('Impossible d’accéder à la caméra');
      console.error(err);
    });
}
function stopCamera() {
  if (html5Qrcode && scannerRunning) {
    html5Qrcode.stop().then(() => {
      html5Qrcode.clear();
      scannerRunning = false;
    }).catch(() => { scannerRunning = false; });
  }
}

function onScanSuccess(decodedText) {
  if (!scannerRunning) return;
  // Pause detection while the modal is open
  html5Qrcode.pause(true);
  if (navigator.vibrate) navigator.vibrate(60);
  openItemModal(decodedText);
}

/* ---------- Torch ---------- */
async function toggleTorch() {
  if (!html5Qrcode) return;
  try {
    const capabilities = html5Qrcode.getRunningTrackCameraCapabilities();
    const torchFeature = capabilities.torchFeature();
    if (!torchFeature.isSupported()) {
      showToast('Flash non disponible sur cet appareil');
      return;
    }
    torchOn = !torchOn;
    await torchFeature.apply(torchOn);
  } catch (e) {
    showToast('Flash non disponible');
  }
}

/* ---------- Item modal ---------- */
function openItemModal(barcode) {
  pendingBarcode = barcode;
  modalBarcode.textContent = barcode;

  const existing = items.find((i) => i.barcode === barcode);
  nameInput.value = existing ? (existing.name || '') : '';
  qtyInput.value = existing ? existing.qty : 1;
  priceInput.value = existing ? existing.price : '';

  updateModalSubtotal();
  modalBackdrop.classList.add('active');
  setTimeout(() => nameInput.focus(), 250);
}
function closeItemModal(resumeScanning) {
  modalBackdrop.classList.remove('active');
  pendingBarcode = null;
  if (resumeScanning && html5Qrcode && scannerRunning) {
    html5Qrcode.resume();
  }
}
function updateModalSubtotal() {
  const qty = Math.max(1, parseInt(qtyInput.value, 10) || 1);
  const price = parseFloat(priceInput.value) || 0;
  modalSubtotal.textContent = formatMoney(qty * price);
}

function confirmAddItem() {
  const qty = Math.max(1, parseInt(qtyInput.value, 10) || 1);
  const price = parseFloat(priceInput.value) || 0;
  const subtotal = qty * price;

  const existingIdx = items.findIndex((i) => i.barcode === pendingBarcode);
  const entry = {
    barcode: pendingBarcode,
    name: nameInput.value.trim(),
    qty,
    price,
    subtotal,
    date: new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    items[existingIdx] = entry;
  } else {
    items.push(entry);
  }
  saveItems();
  render();
  showToast('Article ajouté');
  closeItemModal(true);
}

/* ---------- CSV export ---------- */
function exportCsv() {
  if (items.length === 0) {
    showToast('La liste est vide');
    return;
  }
  const header = ['code_barre', 'nom_article', 'quantite', 'prix_unitaire', 'prix_total', 'date_heure'];
  const rows = items.map((i) => [
    i.barcode,
    i.name || '',
    i.qty,
    i.price.toFixed(2),
    i.subtotal.toFixed(2),
    new Date(i.date).toLocaleString('fr-FR'),
  ]);
  const csvLines = [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
  const csvContent = '\uFEFF' + csvLines; // BOM for correct accents in Excel

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  a.href = url;
  a.download = `glowscan_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('CSV exporté — vérifiez vos Téléchargements');
}
function csvEscape(val) {
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

/* ---------- Events ---------- */
el('openScanBtn').addEventListener('click', openScanner);
el('closeScannerBtn').addEventListener('click', closeScanner);
el('torchBtn').addEventListener('click', toggleTorch);

el('cancelItemBtn').addEventListener('click', () => closeItemModal(true));
el('addItemBtn').addEventListener('click', confirmAddItem);
qtyInput.addEventListener('input', updateModalSubtotal);
priceInput.addEventListener('input', updateModalSubtotal);
el('qtyMinus').addEventListener('click', () => {
  qtyInput.value = Math.max(1, (parseInt(qtyInput.value, 10) || 1) - 1);
  updateModalSubtotal();
});
el('qtyPlus').addEventListener('click', () => {
  qtyInput.value = (parseInt(qtyInput.value, 10) || 1) + 1;
  updateModalSubtotal();
});

el('exportBtn').addEventListener('click', exportCsv);
el('clearBtn').addEventListener('click', () => {
  if (items.length === 0) return;
  if (confirm('Vider toute la liste des articles scannés ?')) {
    items = [];
    saveItems();
    render();
  }
});

/* ---------- Service worker (installable PWA) ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

/* ---------- Init ---------- */
loadItems();
render();
