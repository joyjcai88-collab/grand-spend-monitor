// ===== State =====
let grants = JSON.parse(localStorage.getItem('gsm_grants') || '[]');
let editingGrantId = null;

// ===== DOM Refs =====
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const emptyState = $('#empty-state');
const grantsGrid = $('#grants-grid');
const ctaBanner = $('#cta-banner');
const modalOverlay = $('#modal-overlay');
const grantForm = $('#grant-form');
const lineItemsBody = $('#line-items-body');
const csvModalOverlay = $('#csv-modal-overlay');
const detailModalOverlay = $('#detail-modal-overlay');

// ===== Helpers =====
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function fmt(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n);
}

function fmtPct(n) { return Math.round(n) + '%'; }

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const diff = (new Date(dateStr) - new Date()) / (1000 * 60 * 60 * 24);
  return Math.ceil(diff);
}

function persist() {
  localStorage.setItem('gsm_grants', JSON.stringify(grants));
}

// ===== Compliance Engine =====
function analyzeGrant(grant) {
  const items = grant.lineItems || [];
  const totalBudget = items.reduce((s, i) => s + (i.budgeted || 0), 0);
  const totalSpent = items.reduce((s, i) => s + (i.actual || 0), 0);
  const overallPct = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;

  const alerts = [];
  let score = 100;

  items.forEach(item => {
    const pct = item.budgeted > 0 ? (item.actual / item.budgeted) * 100 : 0;

    // Over budget
    if (pct > 100) {
      const overAmt = item.actual - item.budgeted;
      alerts.push({
        type: 'danger',
        message: `"${item.category}" is over budget by ${fmt(overAmt)} (${fmtPct(pct)} spent)`,
        item: item.category
      });
      score -= Math.min(25, (pct - 100) * 0.5);
    }
    // Approaching limit (>85%)
    else if (pct > 85) {
      alerts.push({
        type: 'warning',
        message: `"${item.category}" is at ${fmtPct(pct)} of budget — ${fmt(item.budgeted - item.actual)} remaining`,
        item: item.category
      });
      score -= Math.min(10, (pct - 85) * 0.5);
    }

    // Restricted fund alert
    if (item.restricted && pct > 100) {
      alerts.push({
        type: 'restricted',
        message: `Restricted funds in "${item.category}" may be covering unallowable costs — overspent by ${fmt(item.actual - item.budgeted)}`,
        item: item.category
      });
      score -= 15;
    } else if (item.restricted && pct > 90) {
      alerts.push({
        type: 'restricted',
        message: `Restricted line "${item.category}" at ${fmtPct(pct)} — review for allowability before further spend`,
        item: item.category
      });
      score -= 5;
    }
  });

  // Deadline pressure
  const daysLeft = daysUntil(grant.endDate);
  if (daysLeft !== null && daysLeft < 30 && daysLeft > 0 && overallPct < 50) {
    alerts.push({
      type: 'warning',
      message: `Only ${daysLeft} days until deadline with ${fmtPct(overallPct)} spent — potential underspend risk`
    });
    score -= 5;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let healthLevel = 'good';
  if (score < 50) healthLevel = 'danger';
  else if (score < 70) healthLevel = 'over';
  else if (score < 85) healthLevel = 'warning';

  return { totalBudget, totalSpent, overallPct, alerts, score, healthLevel, daysLeft };
}

// ===== Rendering =====
function render() {
  const hasGrants = grants.length > 0;
  emptyState.style.display = hasGrants ? 'none' : '';
  grantsGrid.style.display = hasGrants ? 'grid' : 'none';
  ctaBanner.style.display = hasGrants ? '' : 'none';

  // Summary
  let totalBudget = 0, totalSpent = 0, totalAlerts = 0, scoreSum = 0;
  const analyses = grants.map(g => {
    const a = analyzeGrant(g);
    totalBudget += a.totalBudget;
    totalSpent += a.totalSpent;
    totalAlerts += a.alerts.length;
    scoreSum += a.score;
    return { grant: g, analysis: a };
  });

  $('#total-grants').textContent = grants.length;
  $('#total-budget').textContent = fmt(totalBudget);
  $('#total-spent').textContent = fmt(totalSpent);
  $('#avg-health').textContent = grants.length ? Math.round(scoreSum / grants.length) : '—';
  $('#total-alerts').textContent = totalAlerts;

  // Cards
  grantsGrid.innerHTML = analyses.map(({ grant: g, analysis: a }) => {
    const pctClamped = Math.min(a.overallPct, 100);
    const progressColor = a.healthLevel === 'good' ? 'green' : a.healthLevel === 'warning' ? 'yellow' : a.healthLevel === 'danger' ? 'red' : 'orange';

    const deadlineHtml = a.daysLeft !== null
      ? `<span class="grant-deadline ${a.daysLeft <= 30 ? 'grant-deadline-soon' : ''}">${a.daysLeft <= 0 ? 'Past deadline' : a.daysLeft + ' days left'}</span>`
      : '';

    const alertsHtml = a.alerts.slice(0, 3).map(al => `
      <div class="alert-pill alert-${al.type}">
        <span class="alert-pill-icon">${al.type === 'danger' ? '!' : al.type === 'restricted' ? 'R' : '!'}</span>
        <span>${al.message}</span>
      </div>
    `).join('');

    return `
      <div class="grant-card" data-id="${g.id}" onclick="openDetail('${g.id}')">
        <div class="grant-card-header">
          <div>
            <div class="grant-card-title">${esc(g.name)}</div>
            ${g.funder ? `<div class="grant-card-funder">${esc(g.funder)}</div>` : ''}
          </div>
          <div class="grant-card-actions" onclick="event.stopPropagation()">
            <button class="btn-icon" title="Edit" onclick="openEditGrant('${g.id}')">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
            </button>
            <button class="btn-icon btn-danger" title="Delete" onclick="deleteGrant('${g.id}')">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
            </button>
          </div>
        </div>
        <div class="grant-card-body">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <span class="health-badge health-${a.healthLevel}">
              <span class="health-badge-score">${a.score}</span> / 100
            </span>
            ${deadlineHtml}
          </div>
          <div class="grant-progress-section">
            <div class="grant-progress-header">
              <span class="grant-progress-label">${fmt(a.totalSpent)} of ${fmt(a.totalBudget)}</span>
              <span class="grant-progress-pct">${fmtPct(a.overallPct)}</span>
            </div>
            <div class="progress-bar">
              <div class="progress-fill progress-${progressColor}" style="width:${pctClamped}%"></div>
            </div>
          </div>
          ${a.alerts.length ? `<div class="grant-alerts">${alertsHtml}</div>` : ''}
        </div>
        <div class="grant-card-footer">
          <span>${g.lineItems.length} line item${g.lineItems.length !== 1 ? 's' : ''}</span>
          <span>${g.lineItems.filter(i => i.restricted).length} restricted</span>
        </div>
      </div>
    `;
  }).join('');

  persist();
}

function esc(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

// ===== Grant Form =====
function openAddGrant() {
  editingGrantId = null;
  $('#modal-title').textContent = 'Add Grant';
  grantForm.reset();
  $('#grant-id').value = '';
  lineItemsBody.innerHTML = '';
  addLineItemRow();
  addLineItemRow();
  addLineItemRow();
  modalOverlay.classList.add('open');
}

function openEditGrant(id) {
  const g = grants.find(gr => gr.id === id);
  if (!g) return;
  editingGrantId = id;
  $('#modal-title').textContent = 'Edit Grant';
  $('#grant-id').value = id;
  $('#grant-name').value = g.name;
  $('#grant-funder').value = g.funder || '';
  $('#grant-start').value = g.startDate || '';
  $('#grant-end').value = g.endDate || '';
  lineItemsBody.innerHTML = '';
  g.lineItems.forEach(item => addLineItemRow(item));
  if (g.lineItems.length === 0) addLineItemRow();
  modalOverlay.classList.add('open');
}

function closeModal() { modalOverlay.classList.remove('open'); }

function addLineItemRow(data) {
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td class="col-category"><input type="text" placeholder="e.g., Personnel" value="${data ? esc(data.category) : ''}" /></td>
    <td class="col-budget"><input type="number" placeholder="0" min="0" step="1" value="${data ? data.budgeted : ''}" /></td>
    <td class="col-actual"><input type="number" placeholder="0" min="0" step="1" value="${data ? data.actual : ''}" /></td>
    <td class="col-restricted">
      <select>
        <option value="no" ${data && data.restricted ? '' : 'selected'}>No</option>
        <option value="yes" ${data && data.restricted ? 'selected' : ''}>Yes</option>
      </select>
    </td>
    <td class="col-actions">
      <button class="btn-icon btn-danger" onclick="this.closest('tr').remove()" title="Remove">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
      </button>
    </td>
  `;
  lineItemsBody.appendChild(tr);
}

function saveGrant(e) {
  e.preventDefault();
  const name = $('#grant-name').value.trim();
  if (!name) return;

  const lineItems = [];
  lineItemsBody.querySelectorAll('tr').forEach(tr => {
    const inputs = tr.querySelectorAll('input');
    const select = tr.querySelector('select');
    const category = inputs[0].value.trim();
    if (!category) return;
    lineItems.push({
      id: uid(),
      category,
      budgeted: parseFloat(inputs[1].value) || 0,
      actual: parseFloat(inputs[2].value) || 0,
      restricted: select.value === 'yes'
    });
  });

  if (editingGrantId) {
    const idx = grants.findIndex(g => g.id === editingGrantId);
    if (idx >= 0) {
      grants[idx] = {
        ...grants[idx],
        name,
        funder: $('#grant-funder').value.trim(),
        startDate: $('#grant-start').value,
        endDate: $('#grant-end').value,
        lineItems
      };
    }
  } else {
    grants.push({
      id: uid(),
      name,
      funder: $('#grant-funder').value.trim(),
      startDate: $('#grant-start').value,
      endDate: $('#grant-end').value,
      lineItems
    });
  }

  closeModal();
  render();
}

function deleteGrant(id) {
  if (!confirm('Delete this grant? This cannot be undone.')) return;
  grants = grants.filter(g => g.id !== id);
  render();
}

// ===== Detail View =====
function openDetail(id) {
  const g = grants.find(gr => gr.id === id);
  if (!g) return;
  const a = analyzeGrant(g);

  const rows = g.lineItems.map(item => {
    const pct = item.budgeted > 0 ? (item.actual / item.budgeted) * 100 : 0;
    const isOver = pct > 100;
    const isWarning = pct > 85 && !isOver;
    const isRestrictedAlert = item.restricted && pct > 90;
    const rowClass = isOver ? 'row-over' : isRestrictedAlert ? 'row-restricted-alert' : isWarning ? 'row-warning' : '';
    const barColor = isOver ? 'var(--red)' : isWarning ? 'var(--yellow)' : 'var(--green)';
    const remaining = item.budgeted - item.actual;

    return `
      <tr class="${rowClass}">
        <td><strong>${esc(item.category)}</strong>${item.restricted ? ' <span style="color:var(--orange);font-size:0.75rem;">RESTRICTED</span>' : ''}</td>
        <td>${fmt(item.budgeted)}</td>
        <td>${fmt(item.actual)}</td>
        <td style="color:${remaining < 0 ? 'var(--red)' : 'inherit'}">${fmt(remaining)}</td>
        <td>${fmtPct(pct)}</td>
        <td class="detail-bar-cell">
          <div class="detail-bar-wrap">
            <div class="detail-bar-fill" style="width:${Math.min(pct, 100)}%;background:${barColor}"></div>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const healthColor = a.healthLevel === 'good' ? 'var(--green)' : a.healthLevel === 'warning' ? 'var(--yellow)' : a.healthLevel === 'danger' ? 'var(--red)' : 'var(--orange)';

  const alertsHtml = a.alerts.length ? a.alerts.map(al => `
    <div class="alert-pill alert-${al.type}">
      <span class="alert-pill-icon">${al.type === 'danger' ? '!' : al.type === 'restricted' ? 'R' : '!'}</span>
      <span>${al.message}</span>
    </div>
  `).join('') : '<p style="color:var(--text-muted);font-size:0.87rem;">No alerts — this grant is in good standing.</p>';

  $('#detail-modal-title').textContent = g.name;
  $('#detail-modal-body').innerHTML = `
    <div class="detail-meta">
      <div class="detail-meta-item">
        <div class="detail-meta-label">Health Score</div>
        <div class="detail-meta-value" style="color:${healthColor}">${a.score} / 100</div>
      </div>
      <div class="detail-meta-item">
        <div class="detail-meta-label">Total Spent</div>
        <div class="detail-meta-value">${fmt(a.totalSpent)} <span style="font-size:0.8rem;color:var(--text-muted);font-weight:400;">of ${fmt(a.totalBudget)}</span></div>
      </div>
      <div class="detail-meta-item">
        <div class="detail-meta-label">Remaining</div>
        <div class="detail-meta-value" style="color:${a.totalBudget - a.totalSpent < 0 ? 'var(--red)' : 'inherit'}">${fmt(a.totalBudget - a.totalSpent)}</div>
      </div>
    </div>
    ${g.funder ? `<p style="font-size:0.87rem;color:var(--text-muted);margin-bottom:16px;">Funder: ${esc(g.funder)}${g.startDate ? ' &middot; ' + g.startDate : ''}${g.endDate ? ' — ' + g.endDate : ''}${a.daysLeft !== null ? ' &middot; ' + (a.daysLeft <= 0 ? 'Past deadline' : a.daysLeft + ' days remaining') : ''}</p>` : ''}
    <div class="detail-section">
      <h3>Compliance Alerts</h3>
      <div class="grant-alerts">${alertsHtml}</div>
    </div>
    <div class="detail-section">
      <h3>Line Item Breakdown</h3>
      <table class="detail-table">
        <thead>
          <tr>
            <th>Category</th>
            <th>Budget</th>
            <th>Spent</th>
            <th>Remaining</th>
            <th>% Used</th>
            <th>Progress</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;

  detailModalOverlay.classList.add('open');
}

// ===== CSV Import/Export =====
function openCsvModal() { csvModalOverlay.classList.add('open'); }
function closeCsvModal() { csvModalOverlay.classList.remove('open'); }

function handleCsvFile(file) {
  const reader = new FileReader();
  reader.onload = function(e) {
    const text = e.target.result;
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return alert('CSV must have a header row and at least one data row.');

    // Parse header
    const header = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/[^a-z ]/g, ''));

    const grantMap = {};
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCSVLine(lines[i]);
      const grantName = cols[0]?.trim();
      if (!grantName) continue;

      if (!grantMap[grantName]) {
        grantMap[grantName] = {
          id: uid(),
          name: grantName,
          funder: cols[1]?.trim() || '',
          startDate: cols[2]?.trim() || '',
          endDate: cols[3]?.trim() || '',
          lineItems: []
        };
      }

      const category = cols[4]?.trim();
      if (category) {
        grantMap[grantName].lineItems.push({
          id: uid(),
          category,
          budgeted: parseFloat(cols[5]) || 0,
          actual: parseFloat(cols[6]) || 0,
          restricted: (cols[7]?.trim().toLowerCase() === 'yes' || cols[7]?.trim() === '1')
        });
      }
    }

    const imported = Object.values(grantMap);
    if (imported.length === 0) return alert('No valid grants found in CSV.');
    grants.push(...imported);
    closeCsvModal();
    render();
  };
  reader.readAsText(file);
}

function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { inQuotes = !inQuotes; }
    else if (ch === ',' && !inQuotes) { result.push(current); current = ''; }
    else { current += ch; }
  }
  result.push(current);
  return result;
}

function exportReport() {
  let csv = 'Grant Name,Funder,Start Date,End Date,Health Score,Category,Budgeted,Actual Spent,% Used,Remaining,Restricted,Status\n';
  grants.forEach(g => {
    const a = analyzeGrant(g);
    g.lineItems.forEach(item => {
      const pct = item.budgeted > 0 ? (item.actual / item.budgeted * 100).toFixed(1) : '0';
      const remaining = item.budgeted - item.actual;
      const status = pct > 100 ? 'OVER BUDGET' : pct > 85 ? 'WARNING' : 'OK';
      csv += `"${g.name}","${g.funder}","${g.startDate}","${g.endDate}",${a.score},"${item.category}",${item.budgeted},${item.actual},${pct}%,${remaining},${item.restricted ? 'Yes' : 'No'},${status}\n`;
    });
  });

  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'grant-spend-report.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function downloadTemplate() {
  const csv = `Grant Name,Funder,Start Date,End Date,Category,Budgeted,Actual Spent,Restricted
"Ford Foundation - Community Health","Ford Foundation","2025-01-01","2025-12-31","Personnel",150000,92000,No
"Ford Foundation - Community Health","Ford Foundation","2025-01-01","2025-12-31","Travel",25000,18500,No
"Ford Foundation - Community Health","Ford Foundation","2025-01-01","2025-12-31","Equipment",40000,41200,Yes
`;
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'grant-import-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

// ===== Demo Data =====
function loadDemoData() {
  grants = [
    {
      id: uid(),
      name: 'Ford Foundation — Community Health Initiative',
      funder: 'Ford Foundation',
      startDate: '2025-07-01',
      endDate: '2026-06-30',
      lineItems: [
        { id: uid(), category: 'Personnel & Salaries', budgeted: 185000, actual: 112000, restricted: false },
        { id: uid(), category: 'Travel & Conferences', budgeted: 25000, actual: 22800, restricted: false },
        { id: uid(), category: 'Equipment (Restricted)', budgeted: 40000, actual: 41200, restricted: true },
        { id: uid(), category: 'Indirect Costs', budgeted: 30000, actual: 18500, restricted: false },
        { id: uid(), category: 'Subcontractors', budgeted: 60000, actual: 35000, restricted: false }
      ]
    },
    {
      id: uid(),
      name: 'RWJF — Youth Mental Health Program',
      funder: 'Robert Wood Johnson Foundation',
      startDate: '2025-10-01',
      endDate: '2026-09-30',
      lineItems: [
        { id: uid(), category: 'Program Staff', budgeted: 220000, actual: 98000, restricted: false },
        { id: uid(), category: 'Training Materials', budgeted: 15000, actual: 14200, restricted: true },
        { id: uid(), category: 'Outreach & Marketing', budgeted: 30000, actual: 12000, restricted: false },
        { id: uid(), category: 'Evaluation', budgeted: 50000, actual: 28000, restricted: true },
        { id: uid(), category: 'Supplies', budgeted: 10000, actual: 4500, restricted: false }
      ]
    },
    {
      id: uid(),
      name: 'City of Oakland — Workforce Dev Grant',
      funder: 'City of Oakland',
      startDate: '2025-04-01',
      endDate: '2026-03-31',
      lineItems: [
        { id: uid(), category: 'Job Training Instructors', budgeted: 95000, actual: 91000, restricted: true },
        { id: uid(), category: 'Participant Stipends', budgeted: 60000, actual: 62500, restricted: true },
        { id: uid(), category: 'Facilities Rental', budgeted: 24000, actual: 24000, restricted: false },
        { id: uid(), category: 'Admin & Overhead', budgeted: 18000, actual: 17800, restricted: false }
      ]
    },
    {
      id: uid(),
      name: 'Gates Foundation — EdTech Pilot',
      funder: 'Bill & Melinda Gates Foundation',
      startDate: '2026-01-15',
      endDate: '2026-07-15',
      lineItems: [
        { id: uid(), category: 'Software Licensing', budgeted: 45000, actual: 12000, restricted: true },
        { id: uid(), category: 'Research Consultants', budgeted: 80000, actual: 25000, restricted: false },
        { id: uid(), category: 'Data Collection', budgeted: 30000, actual: 8500, restricted: false },
        { id: uid(), category: 'Report & Publication', budgeted: 15000, actual: 0, restricted: false }
      ]
    }
  ];
  render();
}

// ===== Event Bindings =====
$('#btn-add-grant').addEventListener('click', openAddGrant);
$('#btn-add-first').addEventListener('click', openAddGrant);
$('#btn-load-demo').addEventListener('click', loadDemoData);
$('#modal-close').addEventListener('click', closeModal);
$('#btn-cancel').addEventListener('click', closeModal);
$('#btn-add-line').addEventListener('click', () => addLineItemRow());
grantForm.addEventListener('submit', saveGrant);

$('#btn-import').addEventListener('click', openCsvModal);
$('#csv-modal-close').addEventListener('click', closeCsvModal);
$('#btn-export').addEventListener('click', exportReport);
$('#btn-download-template').addEventListener('click', downloadTemplate);

$('#csv-file').addEventListener('change', function() {
  if (this.files[0]) handleCsvFile(this.files[0]);
});

const fileDrop = $('#file-drop');
fileDrop.addEventListener('dragover', (e) => { e.preventDefault(); fileDrop.classList.add('drag-over'); });
fileDrop.addEventListener('dragleave', () => fileDrop.classList.remove('drag-over'));
fileDrop.addEventListener('drop', (e) => {
  e.preventDefault();
  fileDrop.classList.remove('drag-over');
  if (e.dataTransfer.files[0]) handleCsvFile(e.dataTransfer.files[0]);
});

$('#detail-modal-close').addEventListener('click', () => detailModalOverlay.classList.remove('open'));

// Close modals on overlay click
[modalOverlay, csvModalOverlay, detailModalOverlay].forEach(overlay => {
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.classList.remove('open');
  });
});

// Close modals on Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $$('.modal-overlay.open').forEach(m => m.classList.remove('open'));
  }
});

// Make functions available globally for inline handlers
window.openEditGrant = openEditGrant;
window.deleteGrant = deleteGrant;
window.openDetail = openDetail;

// ===== Init =====
render();
