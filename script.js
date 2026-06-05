/**
 * SHOPEE FULFILLMENT — Executive Capacity Dashboard v2
 * script.js — mapeado para CSV real CAD PE
 *
 * Colunas usadas do CSV:
 *   Zona, Rua, Tipo Armz, Status End, Qtds Peças Real, Qtds SKU Real,
 *   Limite Peças p/Arm, Limite Sku's p/Arm, Location ID
 *
 * Status End aceito: Bloqueado | Ocupado | Disponivel
 */

"use strict";

// ============================================================
// ESTADO GLOBAL
// ============================================================
let rawData  = [];
let charts   = {};
let hmMetric = 'unit';   // 'unit' | 'sku'
let settings = {
  csvUrl:       localStorage.getItem('csvUrl')       || '',
  recoveryRate: parseFloat(localStorage.getItem('recoveryRate')) || 30,
};

// ============================================================
// INIT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  initNav();
  initSidebar();
  initCSVInput();
  initSettings();

  document.getElementById('csvUrl').value       = settings.csvUrl;
  document.getElementById('recoveryRate').value = settings.recoveryRate;

  if (settings.csvUrl) loadCSVFromUrl(settings.csvUrl);
});

// ============================================================
// NAVEGAÇÃO
// ============================================================
function initNav() {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      navigateTo(item.dataset.screen);
    });
  });
}

function navigateTo(screenId) {
  document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
  document.querySelector(`.nav-item[data-screen="${screenId}"]`)?.classList.add('active');
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(`screen-${screenId}`)?.classList.add('active');

  if (screenId === 'heatmap')   renderHeatmap();
  if (screenId === 'warehouse') renderWarehouse();
  if (screenId === 'capacity')  renderCapacityTable();
  if (screenId === 'alerts')    renderAlerts();
  if (screenId === 'trend')     renderTrendCharts();
}

// ============================================================
// SIDEBAR
// ============================================================
function initSidebar() {
  const sidebar = document.getElementById('sidebar');
  const main    = document.getElementById('mainContent');
  document.getElementById('sidebarToggle').addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
    main.classList.toggle('shifted');
  });
}

// ============================================================
// CSV
// ============================================================
function initCSVInput() {
  document.getElementById('csvInput').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => parseCSV(ev.target.result);
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  });
}

function loadCSVFromUrl(url) {
  fetch(url)
    .then(r => r.text())
    .then(text => parseCSV(text))
    .catch(err => console.warn('CSV auto-load failed:', err));
}

function parseCSV(text) {
  const result = Papa.parse(text, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
    transformHeader: h => h.trim(),
  });

  rawData = result.data.filter(r => r['Zona'] || r['Status End']);

  if (rawData.length === 0) {
    alert('Nenhum dado válido encontrado no CSV.');
    return;
  }

  document.getElementById('lastUpdate').textContent =
    new Date().toLocaleString('pt-BR');
  document.getElementById('totalLocLabel').textContent =
    rawData.length.toLocaleString('pt-BR');

  renderAll();
  saveSnapshot();
}

// ============================================================
// HELPERS DE CAMPO
// ============================================================
function parseNum(v) {
  if (v === null || v === undefined || v === '') return 0;
  return parseFloat(String(v).replace(',', '.')) || 0;
}
function fmt(n)  { return Math.round(n).toLocaleString('pt-BR'); }
function pct(v, t) { return t > 0 ? ((v / t) * 100).toFixed(1) + '%' : '0%'; }
function heatClass(p) {
  if (p >= 80) return 'hm-red';
  if (p >= 60) return 'hm-orange';
  if (p >= 30) return 'hm-yellow';
  return 'hm-green';
}
function set(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }
function destroyChart(k) { if (charts[k]) { charts[k].destroy(); delete charts[k]; } }
function fillSelect(el, vals) {
  const cur = el.value;
  el.innerHTML = '<option value="all">Todos</option>' +
    vals.map(v => `<option value="${v}">${v}</option>`).join('');
  if ([...el.options].some(o => o.value === cur)) el.value = cur;
}

// ============================================================
// AGREGAÇÃO PRINCIPAL
// ============================================================
function aggregate(data) {
  data = data || rawData;

  let total = 0, occupied = 0, blocked = 0, available = 0;
  // por zona e por tipo
  const byZona = {}, byTipo = {};

  data.forEach(r => {
    const statusEnd = (r['Status End'] || '').trim();
    const zona      = (r['Zona']       || 'N/A').trim();
    const tipo      = (r['Tipo Armz']  || 'N/A').trim();

    total++;

    for (const key of [zona, 'TOTAL']) {
      if (!byZona[key]) byZona[key] = { t:0, occ:0, blk:0, avl:0 };
      byZona[key].t++;
    }
    if (!byTipo[tipo]) byTipo[tipo] = { t:0, occ:0, blk:0, avl:0 };
    byTipo[tipo].t++;

    if (statusEnd === 'Bloqueado') {
      blocked++;
      byZona[zona].blk++;
      if (byZona['TOTAL']) byZona['TOTAL'].blk++;
      byTipo[tipo].blk++;
    } else if (statusEnd === 'Ocupado') {
      occupied++;
      byZona[zona].occ++;
      if (byZona['TOTAL']) byZona['TOTAL'].occ++;
      byTipo[tipo].occ++;
    } else {
      available++;
      byZona[zona].avl++;
      if (byZona['TOTAL']) byZona['TOTAL'].avl++;
      byTipo[tipo].avl++;
    }
  });

  const usable      = occupied + available;
  const recoverable = Math.round(blocked * settings.recoveryRate / 100);

  return { total, occupied, blocked, available, usable, recoverable, byZona, byTipo };
}

// ============================================================
// RENDER ALL
// ============================================================
function renderAll() {
  const a = aggregate();
  renderKPIs(a);
  renderExecutiveCharts(a);
  renderTopAlerts(a);
  updateAlertBadge(a);
}

// ============================================================
// KPIs
// ============================================================
function renderKPIs(a) {
  set('kpiTotal',        fmt(a.total));
  set('kpiOccupied',     fmt(a.occupied));
  set('kpiOccupiedPct',  pct(a.occupied, a.total));
  set('kpiBlocked',      fmt(a.blocked));
  set('kpiBlockedPct',   pct(a.blocked, a.total));
  set('kpiAvailable',    fmt(a.available));
  set('kpiAvailablePct', pct(a.available, a.total));
  set('kpiUsable',       fmt(a.usable));
  set('kpiUsablePct',    pct(a.usable, a.total));
  set('kpiLoss',         fmt(a.blocked));
  set('kpiLossPct',      pct(a.blocked, a.total));
  set('kpiRecoverable',  fmt(a.recoverable));
  set('kpiRecoverableSub', `est. ${settings.recoveryRate}% dos bloqueados`);

  const availPct = a.total > 0 ? (a.available / a.total) * 100 : 0;
  let emoji, label, color;
  if (availPct > 20)       { emoji = '🟢'; label = 'Saudável';  color = 'var(--green)'; }
  else if (availPct >= 10) { emoji = '🟡'; label = 'Atenção';   color = 'var(--yellow)'; }
  else                     { emoji = '🔴'; label = 'Crítico';   color = 'var(--red)'; }

  set('kpiHealth',      emoji + ' ' + label);
  set('kpiHealthLabel', availPct.toFixed(1) + '% disponível');
  document.querySelector('[data-kpi="health"] .kpi-icon').style.color = color;
}

// ============================================================
// GRÁFICOS EXECUTIVOS
// ============================================================
function renderExecutiveCharts(a) {
  renderDonut(a);
  renderGauge(a);
  renderBarChart(a);
  renderWaterfall(a);
}

function renderDonut(a) {
  destroyChart('donut');
  const ctx = document.getElementById('chartDonut');
  if (!ctx) return;

  const availPct = a.total > 0 ? ((a.available / a.total) * 100).toFixed(1) : '0';
  document.getElementById('donutCenter').innerHTML =
    `<div style="font-size:19px;font-weight:700">${availPct}%</div>
     <div style="font-size:9.5px;color:var(--text-muted);margin-top:2px">DISPONÍVEL</div>`;

  charts.donut = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Bloqueado', 'Ocupado', 'Disponível'],
      datasets: [{
        data: [a.blocked, a.occupied, a.available],
        backgroundColor: ['rgba(239,68,68,.7)', 'rgba(59,130,246,.7)', 'rgba(34,197,94,.7)'],
        borderColor:     ['#EF4444', '#3B82F6', '#22C55E'],
        borderWidth: 2, hoverOffset: 8,
      }]
    },
    options: {
      responsive: true, cutout: '73%',
      plugins: {
        legend: { position:'bottom', labels:{ color:'#7A7F8E', font:{ size:11 } } },
        tooltip: { callbacks:{ label: c => ` ${c.label}: ${fmt(c.raw)} end.` } }
      }
    }
  });
}

function renderGauge(a) {
  destroyChart('gauge');
  const ctx = document.getElementById('chartGauge');
  if (!ctx) return;

  const satPct = a.total > 0 ? ((a.occupied + a.blocked) / a.total) * 100 : 0;
  document.getElementById('gaugeLabel').textContent = satPct.toFixed(1) + '%';

  const color = satPct < 60 ? '#22C55E' : satPct < 85 ? '#F59E0B' : '#EF4444';

  charts.gauge = new Chart(ctx, {
    type: 'doughnut',
    data: {
      datasets: [{
        data: [satPct, 100 - satPct, 100],
        backgroundColor: [color, 'rgba(255,255,255,.05)', 'transparent'],
        borderWidth: 0, circumference: 180, rotation: -90,
      }]
    },
    options: {
      responsive: true, cutout: '75%',
      plugins: { legend:{ display:false }, tooltip:{ enabled:false } }
    }
  });
}

function renderBarChart(a) {
  destroyChart('bar');
  const ctx = document.getElementById('chartBar');
  if (!ctx) return;

  // Zonas ordenadas por total desc (excluir TOTAL)
  const zonas = Object.keys(a.byZona)
    .filter(z => z !== 'TOTAL')
    .sort((x, y) => a.byZona[y].t - a.byZona[x].t);

  charts.bar = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: zonas,
      datasets: [
        { label:'Bloqueado',  data: zonas.map(z => a.byZona[z].blk), backgroundColor:'rgba(239,68,68,.6)',  borderRadius:4 },
        { label:'Disponível', data: zonas.map(z => a.byZona[z].avl), backgroundColor:'rgba(34,197,94,.6)',  borderRadius:4 },
        { label:'Ocupado',    data: zonas.map(z => a.byZona[z].occ), backgroundColor:'rgba(59,130,246,.6)', borderRadius:4 },
      ]
    },
    options: {
      indexAxis: 'y', responsive: true,
      plugins: {
        legend: { labels:{ color:'#7A7F8E', font:{ size:11 } } },
        tooltip: { callbacks:{ label: c => ` ${c.dataset.label}: ${fmt(c.raw)}` } }
      },
      scales: {
        x: { stacked:true, ticks:{ color:'#4A4F5C', font:{ size:10 } }, grid:{ color:'rgba(255,255,255,.04)' } },
        y: { stacked:true, ticks:{ color:'#7A7F8E', font:{ size:11 } }, grid:{ display:false } },
      }
    }
  });
}

function renderWaterfall(a) {
  destroyChart('waterfall');
  const ctx = document.getElementById('chartWaterfall');
  if (!ctx) return;

  const steps = [
    { l:'Total',       v: a.total,     c:'rgba(99,102,241,.7)',  base:0 },
    { l:'-Bloqueado',  v: a.blocked,   c:'rgba(239,68,68,.7)',   base: a.total - a.blocked },
    { l:'Utilizável',  v: a.usable,    c:'rgba(245,158,11,.7)',  base:0 },
    { l:'-Ocupado',    v: a.occupied,  c:'rgba(59,130,246,.7)',  base: a.usable - a.occupied },
    { l:'Disponível',  v: a.available, c:'rgba(34,197,94,.7)',   base:0 },
  ];

  charts.waterfall = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: steps.map(s => s.l),
      datasets: [
        { label:'Base',  data: steps.map(s => s.base), backgroundColor:'transparent', borderWidth:0 },
        { label:'Valor', data: steps.map(s => s.v),    backgroundColor: steps.map(s => s.c), borderRadius:5 },
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { display:false },
        tooltip: { callbacks:{
          label: c => c.datasetIndex === 1 ? ` ${steps[c.dataIndex].l}: ${fmt(steps[c.dataIndex].v)} endereços` : null,
          filter: i => i.datasetIndex === 1,
        }}
      },
      scales: {
        x: { stacked:true, ticks:{ color:'#7A7F8E', font:{ size:11 } }, grid:{ display:false } },
        y: { stacked:true, ticks:{ color:'#4A4F5C', font:{ size:10 } }, grid:{ color:'rgba(255,255,255,.04)' } },
      }
    }
  });
}

// ============================================================
// ALERTAS
// ============================================================
function buildAlerts(a) {
  const alerts = [];
  const avlPct = a.total > 0 ? (a.available / a.total) * 100 : 0;
  const blkPct = a.total > 0 ? (a.blocked   / a.total) * 100 : 0;
  const satPct = a.total > 0 ? ((a.occupied + a.blocked) / a.total) * 100 : 0;
  const occPct = a.usable > 0 ? (a.occupied / a.usable) * 100 : 0;

  if (avlPct < 10) alerts.push({ level:'al-critical', cls:'critical', label:'CRÍTICO',
    message: `Disponibilidade geral em ${avlPct.toFixed(1)}% — abaixo de 10%`,
    action:  'Iniciar desbloqueio emergencial e redistribuição de estoque' });

  if (blkPct > 60) alerts.push({ level:'al-critical', cls:'critical', label:'CAPACIDADE',
    message: `${blkPct.toFixed(1)}% dos endereços bloqueados (${fmt(a.blocked)} end.)`,
    action:  'Revisar causa dos bloqueios — priorizar liberação' });

  if (satPct > 85) alerts.push({ level:'al-critical', cls:'critical', label:'SATURAÇÃO',
    message: `Saturação do CD em ${satPct.toFixed(1)}%`,
    action:  'Acionar plano de redistribuição e recusa de inbounds' });

  if (avlPct >= 10 && avlPct < 20) alerts.push({ level:'al-warning', cls:'warning', label:'ATENÇÃO',
    message: `Disponibilidade em ${avlPct.toFixed(1)}% — monitorar tendência`,
    action:  'Planejar liberação preventiva de posições' });

  if (occPct > 90) alerts.push({ level:'al-warning', cls:'warning', label:'OCUPAÇÃO',
    message: `Capacidade utilizável com ${occPct.toFixed(1)}% ocupada`,
    action:  'Avaliar movimentação de produtos de baixo giro' });

  // Alertas por zona
  Object.entries(a.byZona).forEach(([zona, d]) => {
    if (zona === 'TOTAL') return;
    const tavl = d.t > 0 ? (d.avl / d.t) * 100 : 0;
    const tblk = d.t > 0 ? (d.blk / d.t) * 100 : 0;
    if (tavl < 5 && d.t > 100)
      alerts.push({ level:'al-critical', cls:'critical', label:`ZONA ${zona}`,
        message: `Zona ${zona}: apenas ${tavl.toFixed(1)}% disponível`,
        action:  'Desbloqueio prioritário nesta zona' });
    else if (tblk > 80 && d.t > 100)
      alerts.push({ level:'al-warning', cls:'warning', label:`ZONA ${zona}`,
        message: `Zona ${zona}: ${tblk.toFixed(1)}% dos endereços bloqueados`,
        action:  'Revisar motivo de bloqueio em massa' });
  });

  return alerts;
}

function renderTopAlerts(a) {
  const alerts = buildAlerts(a);
  const el = document.getElementById('topAlertsTable');
  if (!el) return;
  if (!alerts.length) { el.innerHTML = '<div class="empty-state">✅ Nenhum alerta ativo</div>'; return; }
  el.innerHTML = alerts.slice(0, 5).map(al =>
    `<div class="top-alert-row ${al.level}">
       <span class="al-tag">${al.label}</span>
       <span class="al-msg">${al.message}</span>
     </div>`
  ).join('');
}

function renderAlerts() {
  if (!rawData.length) return;
  const a = aggregate();
  const alerts = buildAlerts(a);
  const grid = document.getElementById('alertsGrid');
  if (!alerts.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1">✅ Nenhum alerta ativo — operação dentro dos parâmetros.</div>';
    return;
  }
  grid.innerHTML = alerts.map(al =>
    `<div class="alert-card ${al.cls}">
       <div class="alert-card-header">
         <span class="alert-type-badge">${al.label}</span>
         <span class="alert-title">${al.message}</span>
       </div>
       <div class="alert-detail">Detectado automaticamente com base nos dados importados.</div>
       <div class="alert-action"><strong>Ação recomendada:</strong> ${al.action}</div>
     </div>`
  ).join('');
}

function updateAlertBadge(a) {
  const n = buildAlerts(a).length;
  const badge = document.getElementById('alertBadge');
  badge.textContent = n;
  badge.style.display = n > 0 ? '' : 'none';
}

// ============================================================
// HEAT MAP
// ============================================================
function renderHeatmap() {
  if (!rawData.length) return;

  const zonas  = [...new Set(rawData.map(r => r['Zona']      || ''))].filter(Boolean).sort();
  const tipos  = [...new Set(rawData.map(r => r['Tipo Armz'] || ''))].filter(Boolean).sort();
  const ruas   = [...new Set(rawData.map(r => r['Rua']       || ''))].filter(Boolean).sort();
  const status = [...new Set(rawData.map(r => r['Status End']|| ''))].filter(Boolean).sort();

  fillSelect(document.getElementById('hmFilterZona'),   zonas);
  fillSelect(document.getElementById('hmFilterTipo'),   tipos);
  fillSelect(document.getElementById('hmFilterRua'),    ruas);
  fillSelect(document.getElementById('hmFilterStatus'), status);

  document.getElementById('hmApply').onclick = buildHeatmapGrid;
  document.getElementById('hmReset').onclick = () => {
    ['hmFilterZona','hmFilterTipo','hmFilterRua','hmFilterStatus'].forEach(id => {
      document.getElementById(id).value = 'all';
    });
    buildHeatmapGrid();
  };

  // Toggle métrica
  document.getElementById('togUnit').addEventListener('click', () => {
    hmMetric = 'unit';
    document.getElementById('togUnit').classList.add('active');
    document.getElementById('togSku').classList.remove('active');
    buildHeatmapGrid();
  });
  document.getElementById('togSku').addEventListener('click', () => {
    hmMetric = 'sku';
    document.getElementById('togSku').classList.add('active');
    document.getElementById('togUnit').classList.remove('active');
    buildHeatmapGrid();
  });

  buildHeatmapGrid();
}

function buildHeatmapGrid() {
  const fZona   = document.getElementById('hmFilterZona').value;
  const fTipo   = document.getElementById('hmFilterTipo').value;
  const fRua    = document.getElementById('hmFilterRua').value;
  const fStatus = document.getElementById('hmFilterStatus').value;

  let data = rawData.filter(r =>
    (fZona   === 'all' || r['Zona']       === fZona)   &&
    (fTipo   === 'all' || r['Tipo Armz']  === fTipo)   &&
    (fRua    === 'all' || r['Rua']        === fRua)    &&
    (fStatus === 'all' || r['Status End'] === fStatus)
  );

  if (!data.length) {
    document.getElementById('heatmapGrid').innerHTML = '<div class="empty-state">Nenhum dado para os filtros selecionados.</div>';
    return;
  }

  // Linhas = Zona, Colunas = Tipo Armz
  const zonas = [...new Set(data.map(r => r['Zona'] || ''))].filter(Boolean).sort();
  const tipos = [...new Set(data.map(r => r['Tipo Armz'] || ''))].filter(Boolean).sort();

  // Agregar por zona × tipo
  const cellMap = {};
  data.forEach(r => {
    const key = `${r['Zona']}|${r['Tipo Armz']}`;
    if (!cellMap[key]) cellMap[key] = { total:0, occ:0, blk:0, avl:0, skuOcc:0, skuLim:0, pecasOcc:0, pecasLim:0, rows:[] };
    const c = cellMap[key];
    c.total++;
    const st = (r['Status End'] || '').trim();
    if (st === 'Bloqueado')  c.blk++;
    else if (st === 'Ocupado')    c.occ++;
    else                     c.avl++;
    c.skuOcc   += parseNum(r["Qtds SKU Real"]);
    c.skuLim   += parseNum(r["Limite Sku's p/Arm"]);
    c.pecasOcc += parseNum(r["Qtds Peças Real"]);
    c.pecasLim += parseNum(r["Limite Peças p/Arm"]);
    c.rows.push(r);
  });

  let html = '<table class="hm-table"><thead><tr><th>Zona</th>';
  tipos.forEach(t => html += `<th>${t}</th>`);
  html += '</tr></thead><tbody>';

  zonas.forEach(zona => {
    html += `<tr><td class="hm-row-label">${zona}</td>`;
    tipos.forEach(tipo => {
      const key  = `${zona}|${tipo}`;
      const cell = cellMap[key];
      if (!cell) { html += `<td><div class="hm-cell hm-empty">—</div></td>`; return; }

      let mainPct, sub1, sub2;
      if (hmMetric === 'unit') {
        mainPct = cell.total > 0 ? (cell.occ / cell.total) * 100 : 0;
        sub1    = `${cell.occ}/${cell.total} end.`;
        sub2    = `${pct(cell.blk, cell.total)} blq.`;
      } else {
        mainPct = cell.skuLim > 0 ? (cell.skuOcc / cell.skuLim) * 100 : 0;
        sub1    = `${fmt(cell.skuOcc)} SKUs`;
        sub2    = `lim. ${fmt(cell.skuLim)}`;
      }

      const cls = heatClass(mainPct);
      html += `<td data-key="${key}">
        <div class="hm-cell ${cls}">
          <span class="hm-cell-pct">${mainPct.toFixed(0)}%</span>
          <span class="hm-cell-sub">${sub1}</span>
          <span class="hm-cell-label">${sub2}</span>
        </div>
      </td>`;
    });
    html += '</tr>';
  });

  html += '</tbody></table>';
  document.getElementById('heatmapGrid').innerHTML = html;

  // Click → modal
  document.querySelectorAll('#heatmapGrid td[data-key]').forEach(td => {
    td.addEventListener('click', () => {
      const key  = td.dataset.key;
      const cell = cellMap[key];
      if (!cell) return;
      const [zona, tipo] = key.split('|');
      const occPct = cell.total > 0 ? (cell.occ / cell.total) * 100 : 0;
      const blkPct = cell.total > 0 ? (cell.blk / cell.total) * 100 : 0;
      const avlPct = cell.total > 0 ? (cell.avl / cell.total) * 100 : 0;
      const skuPct = cell.skuLim > 0 ? (cell.skuOcc / cell.skuLim) * 100 : 0;

      document.getElementById('hmModalTitle').textContent = `Zona ${zona} — ${tipo}`;
      document.getElementById('hmModalBody').innerHTML = [
        ['Total de Endereços', fmt(cell.total)],
        ['Ocupados',           `${fmt(cell.occ)} (${occPct.toFixed(1)}%)`],
        ['Bloqueados',         `${fmt(cell.blk)} (${blkPct.toFixed(1)}%)`],
        ['Disponíveis',        `${fmt(cell.avl)} (${avlPct.toFixed(1)}%)`],
        ['Peças armazenadas',  fmt(cell.pecasOcc)],
        ['Limite de peças',    fmt(cell.pecasLim)],
        ['SKUs únicos',        fmt(cell.skuOcc)],
        ['Limite SKUs',        fmt(cell.skuLim)],
        ['% Ocupação SKU',     `${skuPct.toFixed(1)}%`],
      ].map(([k, v]) => `<div class="modal-stat-row"><span>${k}</span><span>${v}</span></div>`).join('');

      document.getElementById('hmModal').classList.add('open');
    });
  });

  const closeModal = () => document.getElementById('hmModal').classList.remove('open');
  document.getElementById('hmModalClose').onclick = closeModal;
  document.getElementById('hmModal').onclick = e => {
    if (e.target === document.getElementById('hmModal')) closeModal();
  };
}

// ============================================================
// OCUPAÇÃO POR ZONA
// ============================================================
function renderWarehouse() {
  if (!rawData.length) return;
  const a = aggregate();
  const grid = document.getElementById('warehouseGrid');

  const zonas = Object.keys(a.byZona).filter(z => z !== 'TOTAL').sort();
  if (!zonas.length) { grid.innerHTML = '<div class="empty-state">Sem dados</div>'; return; }

  grid.innerHTML = zonas.map(zona => {
    const d      = a.byZona[zona];
    const occPct = d.t > 0 ? (d.occ / d.t) * 100 : 0;
    const blkPct = d.t > 0 ? (d.blk / d.t) * 100 : 0;
    const avlPct = d.t > 0 ? (d.avl / d.t) * 100 : 0;
    const barColor = blkPct > 60 ? 'var(--red)' : occPct > 75 ? 'var(--yellow)' : 'var(--shopee)';

    return `<div class="wh-card">
      <div class="wh-card-header">
        <div class="wh-card-title">Zona ${zona}</div>
        <div class="wh-card-badge">${fmt(d.t)} endereços</div>
      </div>
      <div class="wh-stats">
        <div class="wh-stat-item">
          <div class="wh-stat-val" style="color:var(--blue)">${fmt(d.occ)}</div>
          <div class="wh-stat-lbl">Ocupados</div>
        </div>
        <div class="wh-stat-item">
          <div class="wh-stat-val" style="color:var(--green)">${fmt(d.avl)}</div>
          <div class="wh-stat-lbl">Disponíveis</div>
        </div>
        <div class="wh-stat-item">
          <div class="wh-stat-val" style="color:var(--red)">${fmt(d.blk)}</div>
          <div class="wh-stat-lbl">Bloqueados</div>
        </div>
        <div class="wh-stat-item">
          <div class="wh-stat-val">${avlPct.toFixed(1)}%</div>
          <div class="wh-stat-lbl">Disponível</div>
        </div>
      </div>
      <div class="wh-bar-wrap">
        <div class="wh-bar" style="width:${Math.min(blkPct,100).toFixed(1)}%;background:${barColor}"></div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-muted);margin-top:3px">
        <span>Ocupação: ${occPct.toFixed(1)}%</span>
        <span>Bloqueado: ${blkPct.toFixed(1)}%</span>
      </div>
    </div>`;
  }).join('');
}

// ============================================================
// TABELA DE CAPACIDADE
// ============================================================
function renderCapacityTable() {
  if (!rawData.length) return;
  const a    = aggregate();
  const tbody = document.getElementById('capacityBody');

  // Linhas: Zona × Tipo Armz, ordenado por % disponível asc
  const rows = [];
  rawData.forEach(r => {/* sem-op; usamos byZona e byTipo via aggregate */});

  // Re-agregar por zona × tipo
  const matMap = {};
  rawData.forEach(r => {
    const zona  = (r['Zona']       || 'N/A').trim();
    const tipo  = (r['Tipo Armz']  || 'N/A').trim();
    const st    = (r['Status End'] || '').trim();
    const key   = `${zona}||${tipo}`;
    if (!matMap[key]) matMap[key] = { zona, tipo, t:0, occ:0, blk:0, avl:0 };
    matMap[key].t++;
    if (st === 'Bloqueado') matMap[key].blk++;
    else if (st === 'Ocupado') matMap[key].occ++;
    else matMap[key].avl++;
  });

  const sorted = Object.values(matMap).sort((a, b) => {
    const aAvl = a.t > 0 ? a.avl / a.t : 0;
    const bAvl = b.t > 0 ? b.avl / b.t : 0;
    return aAvl - bAvl;
  });

  tbody.innerHTML = sorted.map(d => {
    const avlPct = d.t > 0 ? (d.avl / d.t) * 100 : 0;
    const blkPct = d.t > 0 ? (d.blk / d.t) * 100 : 0;
    let sc, st;
    if (avlPct > 20)       { sc = 'status-ok';       st = '● Saudável'; }
    else if (avlPct >= 10) { sc = 'status-warning';  st = '● Atenção'; }
    else                   { sc = 'status-critical'; st = '● Crítico'; }
    return `<tr>
      <td>${d.zona}</td>
      <td>${d.tipo}</td>
      <td>${fmt(d.t)}</td>
      <td style="color:var(--red)">${fmt(d.blk)}</td>
      <td style="color:var(--green)">${fmt(d.avl)}</td>
      <td style="color:var(--blue)">${fmt(d.occ)}</td>
      <td>${avlPct.toFixed(1)}%</td>
      <td>${blkPct.toFixed(1)}%</td>
      <td><span class="status-badge ${sc}">${st}</span></td>
    </tr>`;
  }).join('');
}

// ============================================================
// TENDÊNCIA — LocalStorage
// ============================================================
function saveSnapshot() {
  const a = aggregate();
  const history = JSON.parse(localStorage.getItem('shopeeCapacityHistory') || '[]');
  const entry = { ts: new Date().toISOString(), total:a.total, occupied:a.occupied, blocked:a.blocked, available:a.available, usable:a.usable };
  const today = entry.ts.slice(0,10);
  const idx   = history.findIndex(h => h.ts.slice(0,10) === today);
  if (idx >= 0) history[idx] = entry; else history.push(entry);
  if (history.length > 90) history.shift();
  localStorage.setItem('shopeeCapacityHistory', JSON.stringify(history));
}

function renderTrendCharts() {
  const history = JSON.parse(localStorage.getItem('shopeeCapacityHistory') || '[]');

  const shared = {
    responsive: true,
    interaction: { mode:'index', intersect:false },
    plugins: { legend: { labels:{ color:'#7A7F8E', font:{ size:11 } } } },
    scales: {
      x: { ticks:{ color:'#4A4F5C', font:{ size:10 } }, grid:{ color:'rgba(255,255,255,.04)' } },
      y: { ticks:{ color:'#4A4F5C', font:{ size:10 } }, grid:{ color:'rgba(255,255,255,.04)' } },
    }
  };

  if (!history.length) {
    document.getElementById('chartTrend').parentElement.innerHTML +=
      '<p style="text-align:center;color:var(--text-dim);font-size:12px;margin-top:-8px">Importe um CSV para registrar o primeiro snapshot.</p>';
    return;
  }

  destroyChart('trend');
  destroyChart('trendUsable');

  const labels = history.map(h => new Date(h.ts).toLocaleDateString('pt-BR'));

  charts.trend = new Chart(document.getElementById('chartTrend'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label:'Ocupados',    data: history.map(h => h.occupied),  borderColor:'#3B82F6', backgroundColor:'rgba(59,130,246,.1)',  fill:true, tension:.4, pointRadius:3 },
        { label:'Disponíveis', data: history.map(h => h.available), borderColor:'#22C55E', backgroundColor:'rgba(34,197,94,.1)',   fill:true, tension:.4, pointRadius:3 },
        { label:'Bloqueados',  data: history.map(h => h.blocked),   borderColor:'#EF4444', backgroundColor:'rgba(239,68,68,.1)',   fill:true, tension:.4, pointRadius:3 },
      ]
    }, options: shared,
  });

  charts.trendUsable = new Chart(document.getElementById('chartTrendUsable'), {
    type: 'line',
    data: {
      labels,
      datasets: [{ label:'Capacidade Utilizável', data: history.map(h => h.usable), borderColor:'#EE4D2D', backgroundColor:'rgba(238,77,45,.12)', fill:true, tension:.4, pointRadius:3 }]
    }, options: shared,
  });

  document.getElementById('btnClearHistory').onclick = () => {
    if (confirm('Limpar todo o histórico de tendências?')) {
      localStorage.removeItem('shopeeCapacityHistory');
      destroyChart('trend');
      destroyChart('trendUsable');
    }
  };
}

// ============================================================
// SETTINGS
// ============================================================
function initSettings() {
  document.getElementById('btnSaveCsvUrl').addEventListener('click', () => {
    settings.csvUrl = document.getElementById('csvUrl').value.trim();
    localStorage.setItem('csvUrl', settings.csvUrl);
    alert('URL salva. Recarregue o dashboard para aplicar.');
  });
  document.getElementById('btnSaveRecovery').addEventListener('click', () => {
    const r = parseFloat(document.getElementById('recoveryRate').value) || 30;
    settings.recoveryRate = r;
    localStorage.setItem('recoveryRate', r);
    if (rawData.length) renderAll();
    alert(`Taxa de recuperação definida para ${r}%.`);
  });
}
