/**
 * SHOPEE FULFILLMENT — Executive Capacity Dashboard
 * script.js — 3 quadrantes: Peças | SKUs | Endereços
 *
 * Colunas CSV:
 *   Zona, Rua, Tipo Armz, Status End,
 *   Limite Peças p/Arm, Qtd Peças, Qtds Peças Real,
 *   Qtds SKU Real, Limite Sku's p/Arm
 */

"use strict";

// ──────────────────────────────────────────
// INIT
// ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('csvInput').addEventListener('change', e => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = ev => processCSV(ev.target.result);
    r.readAsText(f, 'UTF-8');
    e.target.value = '';
  });

  // Date header
  document.getElementById('headerDate').textContent =
    new Date().toLocaleDateString('pt-BR', { weekday:'long', day:'2-digit', month:'long', year:'numeric' });
});

// ──────────────────────────────────────────
// PARSE
// ──────────────────────────────────────────
function processCSV(text) {
  const result = Papa.parse(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: h => h.trim(),
  });

  const rows = result.data;
  if (!rows.length) { alert('Arquivo sem dados válidos.'); return; }

  const m = buildMetrics(rows);
  render(m);

  document.getElementById('emptyBanner').style.display  = 'none';
  document.getElementById('dashboard').style.display    = 'flex';
  document.getElementById('dashFooter').style.display   = 'flex';

  document.getElementById('footerUpdate').textContent =
    'Atualizado em ' + new Date().toLocaleString('pt-BR');

  document.getElementById('headerDate').textContent =
    new Date().toLocaleDateString('pt-BR', { weekday:'long', day:'2-digit', month:'long', year:'numeric' });
}

// ──────────────────────────────────────────
// AGREGAR MÉTRICAS
// ──────────────────────────────────────────
function buildMetrics(rows) {
  // Contadores
  const end  = { total:0, blk:0, occ:0, avl:0 };
  const pec  = { limTotal:0, limBlk:0, limOcc:0, limAvl:0, real:0 };
  const sku  = { limTotal:0, limBlk:0, limOcc:0, limAvl:0, real:0 };
  const byZona = {};

  rows.forEach(r => {
    const st   = (r['Status End'] || '').trim();
    const zona = (r['Zona']       || 'N/A').trim();

    const limPec = toNum(r['Limite Peças p/Arm']);
    const realPec = toNum(r['Qtds Peças Real']);
    const limSku = toNum(r["Limite Sku's p/Arm"]);
    const realSku = toNum(r['Qtds SKU Real']);

    // Endereços
    end.total++;
    if (st === 'Bloqueado')  end.blk++;
    else if (st === 'Ocupado')    end.occ++;
    else                     end.avl++;

    // Peças
    pec.limTotal += limPec;
    pec.real     += realPec;
    if (st === 'Bloqueado')  pec.limBlk += limPec;
    else if (st === 'Ocupado')    pec.limOcc += limPec;
    else                     pec.limAvl += limPec;

    // SKUs
    sku.limTotal += limSku;
    sku.real     += realSku;
    if (st === 'Bloqueado')  sku.limBlk += limSku;
    else if (st === 'Ocupado')    sku.limOcc += limSku;
    else                     sku.limAvl += limSku;

    // Por zona
    if (!byZona[zona]) byZona[zona] = { total:0, blk:0, occ:0, avl:0 };
    byZona[zona].total++;
    if (st === 'Bloqueado')  byZona[zona].blk++;
    else if (st === 'Ocupado')    byZona[zona].occ++;
    else                     byZona[zona].avl++;
  });

  // Utilizável = Ocupado + Disponível (sem bloqueados)
  const endUtil  = end.occ  + end.avl;
  const pecUtil  = pec.limOcc + pec.limAvl;
  const skuUtil  = sku.limOcc + sku.limAvl;

  return { end, pec, sku, endUtil, pecUtil, skuUtil, byZona };
}

// ──────────────────────────────────────────
// RENDER
// ──────────────────────────────────────────
function render(m) {
  renderHealth(m);
  renderPecas(m);
  renderSkus(m);
  renderEnderecos(m);
  renderZoneTable(m);
}

// Health Score (baseado em endereços disponíveis / utilizáveis)
function renderHealth(m) {
  const avlPct = m.endUtil > 0 ? (m.end.avl / m.endUtil) * 100 : 0;
  let label, cls;
  if (avlPct > 20)       { label = 'Saudável';  cls = 'green'; }
  else if (avlPct >= 10) { label = 'Atenção';   cls = 'yellow'; }
  else                   { label = 'Crítico';   cls = 'red'; }

  document.getElementById('healthLabel').textContent = label;
  const dot = document.getElementById('healthDot');
  dot.className = 'health-dot ' + cls;
}

// ── Q1: PEÇAS ────────────────────────────
function renderPecas(m) {
  const p    = m.pec;
  const util = m.pecUtil;

  // Badge
  setText('pecasBadge', `${pct(p.real, p.limTotal)} ocupado`);

  // KPIs
  const kpis = [
    { lbl:'Limite Total',    val: p.limTotal, sub: '100% capacidade',          cls: '' },
    { lbl:'Bloqueado',       val: p.limBlk,   sub: pct(p.limBlk, p.limTotal),  cls: 'kpi-blk' },
    { lbl:'Peças Armazend.', val: p.real,     sub: pct(p.real, util) + ' do utilizável', cls: 'kpi-occ' },
    { lbl:'Disponível',      val: p.limAvl,   sub: pct(p.limAvl, util) + ' do utilizável', cls: 'kpi-avl' },
  ];
  renderKpiRow('pecasKpis', kpis);

  // Barra total
  barSeg('pecasBarBlk', p.limBlk, p.limTotal);
  barSeg('pecasBarOcc',  p.real,   p.limTotal);
  barSeg('pecasBarAvl', p.limAvl, p.limTotal);
  setText('pecasCapTotal', fmtNum(p.limTotal));

  // Barra utilizável
  barSeg('pecasBarOcc2',  p.real,   util);
  barSeg('pecasBarAvl2', p.limAvl, util);
  setText('pecasCapUtil',    fmtNum(util));
  setText('pecasUtilOccPct', pct(p.real, util));
  setText('pecasUtilAvlPct', pct(p.limAvl, util));
}

// ── Q2: SKUs ─────────────────────────────
function renderSkus(m) {
  const s    = m.sku;
  const util = m.skuUtil;

  setText('skusBadge', `${pct(s.real, s.limTotal)} ocupado`);

  const kpis = [
    { lbl:'Limite Total',  val: s.limTotal, sub: '100% capacidade',          cls: '' },
    { lbl:'Bloqueado',     val: s.limBlk,   sub: pct(s.limBlk, s.limTotal),  cls: 'kpi-blk' },
    { lbl:'SKUs Ativos',   val: s.real,     sub: pct(s.real, util) + ' do utilizável', cls: 'kpi-occ' },
    { lbl:'Disponível',    val: s.limAvl,   sub: pct(s.limAvl, util) + ' do utilizável', cls: 'kpi-avl' },
  ];
  renderKpiRow('skusKpis', kpis);

  barSeg('skusBarBlk', s.limBlk, s.limTotal);
  barSeg('skusBarOcc',  s.real,   s.limTotal);
  barSeg('skusBarAvl', s.limAvl, s.limTotal);
  setText('skusCapTotal', fmtNum(s.limTotal));

  barSeg('skusBarOcc2',  s.real,   util);
  barSeg('skusBarAvl2', s.limAvl, util);
  setText('skusCapUtil',    fmtNum(util));
  setText('skusUtilOccPct', pct(s.real, util));
  setText('skusUtilAvlPct', pct(s.limAvl, util));
}

// ── Q3: ENDEREÇOS ────────────────────────
function renderEnderecos(m) {
  const e    = m.end;
  const util = m.endUtil;

  setText('endBadge', `${pct(e.occ, e.total)} ocupado`);

  const kpis = [
    { lbl:'Total Endereços', val: e.total, sub: 'posições cadastradas', cls: '' },
    { lbl:'Bloqueados',      val: e.blk,  sub: pct(e.blk, e.total),    cls: 'kpi-blk' },
    { lbl:'Ocupados',        val: e.occ,  sub: pct(e.occ, util) + ' do utilizável', cls: 'kpi-occ' },
    { lbl:'Disponíveis',     val: e.avl,  sub: pct(e.avl, util) + ' do utilizável', cls: 'kpi-avl' },
  ];
  renderKpiRow('endKpis', kpis);

  barSeg('endBarBlk', e.blk, e.total);
  barSeg('endBarOcc',  e.occ, e.total);
  barSeg('endBarAvl', e.avl, e.total);
  setText('endCapTotal', fmtNum(e.total));

  barSeg('endBarOcc2', e.occ, util);
  barSeg('endBarAvl2', e.avl, util);
  setText('endCapUtil',    fmtNum(util));
  setText('endUtilOccPct', pct(e.occ, util));
  setText('endUtilAvlPct', pct(e.avl, util));
}

// ── ZONE TABLE ───────────────────────────
function renderZoneTable(m) {
  const zonas = Object.entries(m.byZona)
    .sort((a, b) => {
      const avlA = a[1].total > 0 ? a[1].avl / a[1].total : 0;
      const avlB = b[1].total > 0 ? b[1].avl / b[1].total : 0;
      return avlA - avlB;
    });

  const tbody = document.getElementById('zoneBody');
  tbody.innerHTML = zonas.map(([zona, d]) => {
    const avlPct = d.total > 0 ? (d.avl / d.total) * 100 : 0;
    const blkPct = d.total > 0 ? (d.blk / d.total) * 100 : 0;
    const occPct = d.total > 0 ? (d.occ / d.total) * 100 : 0;

    let sp, spLabel;
    if (avlPct > 20)       { sp = 'sp-ok';  spLabel = 'Saudável'; }
    else if (avlPct >= 5)  { sp = 'sp-att'; spLabel = 'Atenção'; }
    else                   { sp = 'sp-cri'; spLabel = 'Crítico'; }

    const barColor = blkPct > 60
      ? 'var(--blk)'
      : avlPct < 10 ? '#F59E0B' : 'var(--avl)';

    return `<tr>
      <td>${zona}</td>
      <td>${fmtNum(d.total)}</td>
      <td style="color:var(--blk)">${fmtNum(d.blk)} <span style="font-size:11px;color:var(--text-3)">(${blkPct.toFixed(0)}%)</span></td>
      <td style="color:var(--occ)">${fmtNum(d.occ)} <span style="font-size:11px;color:var(--text-3)">(${occPct.toFixed(0)}%)</span></td>
      <td style="color:var(--avl)">${fmtNum(d.avl)} <span style="font-size:11px;color:var(--text-3)">(${avlPct.toFixed(0)}%)</span></td>
      <td>
        <div class="mini-bar-wrap">
          <div class="mini-bar">
            <div class="mini-bar-fill" style="width:${avlPct.toFixed(0)}%;background:${barColor}"></div>
          </div>
          <span style="font-size:12px;font-weight:700;color:${barColor}">${avlPct.toFixed(1)}%</span>
        </div>
      </td>
      <td><span class="status-pill ${sp}">${spLabel}</span></td>
    </tr>`;
  }).join('');
}

// ──────────────────────────────────────────
// HELPERS UI
// ──────────────────────────────────────────
function renderKpiRow(containerId, kpis) {
  document.getElementById(containerId).innerHTML = kpis.map(k => `
    <div class="kpi-item ${k.cls}">
      <div class="kpi-lbl">${k.lbl}</div>
      <div class="kpi-val">${fmtNum(k.val)}</div>
      <div class="kpi-pct">${k.sub}</div>
    </div>
  `).join('');
}

function barSeg(id, val, total) {
  const el = document.getElementById(id);
  if (!el) return;
  const w = total > 0 ? Math.max(0, Math.min(100, (val / total) * 100)) : 0;
  el.style.width = w.toFixed(2) + '%';
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

// ──────────────────────────────────────────
// HELPERS CÁLCULO
// ──────────────────────────────────────────
function toNum(v) {
  if (v === null || v === undefined || v === '') return 0;
  return parseFloat(String(v).replace(',', '.')) || 0;
}

function fmtNum(n) {
  return Math.round(n).toLocaleString('pt-BR');
}

function pct(val, total) {
  if (!total) return '0%';
  return ((val / total) * 100).toFixed(1) + '%';
}
