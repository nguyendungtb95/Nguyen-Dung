'use strict';
/* =========================================================
   CEO Dashboard – thay trang Tổng quan.
   Lọc theo kênh (ui.ceoChannel = '' | 'Shopee' | 'Shopee · Shop chính' …).
   Toàn shop: số liệu khớp đúng metrics() (lãi ròng = m.profit).
   Một kênh: chỉ tính khoản gắn được với kênh (đơn, phí sàn, ship, thuế bán hàng,
   Ads của tài khoản thuộc kênh, hóa đơn phí sàn của shop) – chi phí chung không phân bổ.
   ========================================================= */
ui.ceoChannel = ui.ceoChannel || '';

const ceoMatch = (o, f) => !f || o.channel === f || channelLabel(o) === f;
const sumBy2 = (list, fn) => list.reduce((s, x) => s + fn(x), 0);
function ceoInvoiceFees(r, f) {
  if (!f) return invoiceExtraIn(r);
  const labels = [...new Set((state.platformInvoices || []).filter(inv => invLabel(inv) === f || inv.platform === f).map(invLabel))];
  return labels.reduce((s, l) => s + invoiceExtraIn(r, l), 0);
}
function ceoData(r, f) {
  const orders = state.orders.filter(o => inRange(dayOf(o.createdAt), r) && ceoMatch(o, f));
  const valid = orders.filter(isRevenue), cancelled = orders.filter(o => o.status === 'cancelled'), returned = orders.filter(o => o.status === 'returned');
  const net = sumBy2(valid, orderTotal), cancelRev = sumBy2(cancelled, orderTotal), returnRev = sumBy2(returned, orderTotal);
  const cogs = sumBy2(valid, orderCogs), ship = sumBy2(orders, orderShip), salesTax = sumBy2(valid, orderSalesTax);
  const fees = sumBy2(orders, o => orderFee(o) + orderPiship(o)) + ceoInvoiceFees(r, f);
  const all = !f ? metrics(r) : null;
  const ads = f ? adSpendFor(r, f) : all.adSpend;
  const affiliate = f ? 0 : all.affiliate, otherOpex = f ? 0 : all.opex - all.affiliate, otherIncome = f ? 0 : all.otherIncome;
  const grossProfit = net - cogs - fees - ship - salesTax;
  const netProfit = grossProfit + otherIncome - ads - affiliate - otherOpex;
  return {
    orders, valid, cancelled, returned, net, cancelRev, returnRev, gross: net + cancelRev + returnRev, otherIncome,
    cogs, fees, ship, salesTax, ads, affiliate, otherOpex, grossProfit, netProfit,
    costNoCogs: fees + ship + salesTax + ads + affiliate + otherOpex,
    aov: valid.length ? net / valid.length : 0, badRate: orders.length ? (cancelled.length + returned.length) / orders.length : 0,
  };
}

const ceoDelta = (cur, prev, lowerBetter = false) => {
  if (!prev) return '<span class="muted">—</span>';
  const d = (cur - prev) / Math.abs(prev), good = lowerBetter ? d <= 0 : d >= 0;
  return `<span class="delta ${good ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d * 100).toFixed(1).replace('.', ',')}%</span> so với kỳ trước`;
};
const ceoKpi = (label, value, sub, color) => `<div class="kpi ceo-kpi" style="--c:${color}"><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
const ratioPct = (a, b) => b ? pct(a / b) : '—';

function ceoChannelOptions() {
  const shops = [...new Set(state.orders.filter(o => o.shop).map(channelLabel))];
  const used = new Set(state.orders.map(o => o.channel));
  return [['', 'Tất cả kênh'], ...CHANNELS.filter(c => used.has(c)).map(c => [c, c]), ...shops.map(s => [s, '— ' + s])];
}

function renderCeo(el) {
  const f = ui.ceoChannel || '';
  const r = periodRange(ui.period);
  const cr = ui.compareMode === 'custom' ? { ...ui.compareRange } : prevRange(r);
  const d = ceoData(r, f), p = ceoData(cr, f);
  const shopRows = Object.entries(d.valid.reduce((m, o) => { const k = channelLabel(o); (m[k] = m[k] || { rev: 0, n: 0 }); m[k].rev += orderTotal(o); m[k].n++; return m; }, {}))
    .sort((a, b) => b[1].rev - a[1].rev);
  const costRows = [['Giá vốn hàng bán', d.cogs, '#64748b'], ['Phí sàn (gồm PiShip, hóa đơn)', d.fees, '#ee4d2d'], ['Vận chuyển shop trả', d.ship, '#7c3aed'],
    ['Quảng cáo Ads (gồm thuế)', d.ads, '#3b6fd8'], ['Hoa hồng Affiliate / KOC', d.affiliate, '#d97706'], ['Thuế bán hàng', d.salesTax, '#0ea5e9'], ['Chi phí vận hành khác', d.otherOpex, '#94a3b8']]
    .filter(x => x[1] || (!f && x[0] !== 'Chi phí vận hành khác'));
  // Cần xử lý
  const today = todayStr();
  const processing = state.orders.filter(o => ceoMatch(o, f) && ['new', 'confirmed', 'packing', 'shipping'].includes(o.status));
  const lateShip = processing.filter(o => o.status === 'shipping' && daysBetween((o.history.find(h => h.status === 'shipping') || { at: o.createdAt }).at.slice(0, 10), today) > 5);
  const noCost = productStats(r).filter(x => x.qty && !x.cost && (!f || state.orders.some(o => ceoMatch(o, f) && o.items.some(i => itemKey(i) === x.key)))).length;
  const adDaysMissing = state.adAccounts.length ? (() => { let n = 0; for (let x = parseDay(r.start), e = parseDay(r.end < today ? r.end : today); x <= e; x = addDays(x, 1)) if (!adSpendDay(ymd(x))) n++; return n; })() : 0;
  const lowStock = typeof inventoryRows === 'function' ? inventoryRows().filter(x => x.status === 'out' || x.status === 'low').length : 0;
  const watch = [
    ['Doanh thu hủy', money(d.cancelRev), `${d.cancelled.length} đơn`, '#returns', d.cancelRev ? 'warn' : ''],
    ['Đơn đang xử lý', processing.length, 'chưa giao xong (mọi thời điểm)', '#orders', ''],
    ['Giao trễ > 5 ngày', lateShip.length, 'đơn đang giao', '#shipping', lateShip.length ? 'bad' : ''],
    ['Tiền hàng hoàn', money(d.returnRev), `${d.returned.length} đơn`, '#returns', d.returnRev ? 'warn' : ''],
    ['SKU chưa có giá vốn', noCost, 'mã có bán trong kỳ', '#products', noCost ? 'bad' : ''],
    ['Sắp hết / hết hàng', lowStock, 'mã trong kho', '#inventory', lowStock ? 'warn' : ''],
    ...(state.adAccounts.length ? [['Ngày chưa nhập Ads', adDaysMissing, 'trong kỳ', '#ads', adDaysMissing ? 'warn' : '']] : []),
  ];

  el.innerHTML = `
    <div class="toolbar">${periodSeg(ui.period, 'setPeriod')}<span class="grow"></span>
      <select id="ceo-ch" aria-label="Lọc kênh">${ceoChannelOptions().map(([k, l]) => `<option value="${esc(k)}" ${f === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <button class="btn ghost" data-action="exportCeo" title="Tải báo cáo tổng quan dạng Excel (CSV)">Xuất báo cáo</button></div>
    <div class="toolbar compare-bar"><span class="muted">So sánh với</span>
      <select id="cmp-mode"><option value="prev" ${ui.compareMode !== 'custom' ? 'selected' : ''}>Kỳ liền trước (${rangeLabel(prevRange(r))})</option>
        <option value="custom" ${ui.compareMode === 'custom' ? 'selected' : ''}>Khoảng ngày tự chọn…</option></select>
      ${ui.compareMode === 'custom' ? rangeInputs('compareRange') : ''}
      ${f ? `<span class="chip">Đang xem: ${esc(f)} · chi phí chung (lương, mặt bằng, affiliate) không phân bổ theo kênh</span>` : ''}</div>
    <div class="ceo-kpis">
      ${ceoKpi('Tổng doanh thu', money(d.gross), ceoDelta(d.gross, p.gross), '#3b6fd8')}
      ${ceoKpi('Doanh thu thực tế', money(d.net), ceoDelta(d.net, p.net), '#16a34a')}
      ${ceoKpi('Lợi nhuận gộp', money(d.grossProfit), ceoDelta(d.grossProfit, p.grossProfit) + `<br>Biên ${ratioPct(d.grossProfit, d.net)}`, '#d97706')}
      ${ceoKpi('Lãi ròng', money(d.netProfit), ceoDelta(d.netProfit, p.netProfit) + `<br>Biên ${ratioPct(d.netProfit, d.net)}`, '#b4553b')}
      ${ceoKpi('Tổng đơn hàng', d.orders.length, ceoDelta(d.orders.length, p.orders.length) + `<br>GTĐH trung bình ${money(d.aov)}`, '#0ea5e9')}
      ${ceoKpi('Đơn thực tế', d.valid.length, `${ratioPct(d.valid.length, d.orders.length)} tổng số đơn`, '#14b8a6')}
      ${ceoKpi('Đơn hủy', d.cancelled.length, `Đơn hoàn: ${d.returned.length}`, '#ef4444')}
      ${ceoKpi('Tỷ lệ hủy & hoàn', pct(d.badRate), ceoDelta(d.badRate, p.badRate, true), '#a855f7')}
    </div>
    <div class="ceo-grid">
      <div class="card"><h3>Doanh thu theo cơ cấu</h3><div class="chart-box sm"><canvas id="ch-ceo-mix"></canvas></div></div>
      <div class="card ceo-wide"><div class="card-h"><h3>Doanh thu & số đơn theo thời gian</h3><span class="muted small">${chartRange(r) !== r ? '7 ngày đến ' + fmtDay(r.end) : ''}</span></div><div class="chart-box sm"><canvas id="ch-ceo-time"></canvas></div></div>
      <div class="card"><h3>Doanh thu theo gian hàng</h3>
        ${shopRows.map(([k, v]) => `<div class="hbar"><div class="hbar-l"><span>${esc(k)}</span><b>${shortMoney(v.rev)} · ${ratioPct(v.rev, d.net)}</b></div><div class="hbar-t"><i style="width:${d.net ? v.rev / d.net * 100 : 0}%"></i></div></div>`).join('') || '<p class="empty">Chưa có đơn trong kỳ</p>'}</div>
      <div class="card"><h3>Cơ cấu chi phí</h3><ul class="list">
        ${costRows.map(([l, v, c]) => `<li><span><span class="dot-c" style="--c:${c}"></span>${l}</span><span><b>${money(v)}</b> <span class="meta">(${ratioPct(v, d.net)})</span></span></li>`).join('')}
        <li><span><b>Tổng chi phí</b></span><b>${money(d.cogs + d.costNoCogs)}</b></li></ul></div>
      <div class="card"><h3>Đơn hàng & hủy hoàn</h3><ul class="list">
        <li><span>Tổng số đơn</span><b>${d.orders.length}</b></li>
        <li><span>Đơn thực tế</span><span><b>${d.valid.length}</b> <span class="meta">(${ratioPct(d.valid.length, d.orders.length)})</span></span></li>
        <li><span>Đơn hủy</span><span><b>${d.cancelled.length}</b> <span class="meta">(${ratioPct(d.cancelled.length, d.orders.length)})</span></span></li>
        <li><span>Đơn hoàn</span><span><b>${d.returned.length}</b> <span class="meta">(${ratioPct(d.returned.length, d.orders.length)})</span></span></li>
        <li><span>Giá trị đơn trung bình</span><b>${money(d.aov)}</b></li></ul></div>
      <div class="card ceo-wide"><h3>Theo dõi & cần xử lý</h3><div class="ceo-watch">
        ${watch.map(([l, v, s, href, lv]) => `<a class="ceo-w ${lv}" href="${href}"><span>${l}</span><b>${v}</b><small>${s}</small></a>`).join('')}</div></div>
    </div>
    <div class="ceo-ratios">
      ${[['Lợi nhuận gộp / DT thực tế', ratioPct(d.grossProfit, d.net)], ['Lãi ròng / DT thực tế', ratioPct(d.netProfit, d.net)], ['Chi phí (ngoài giá vốn) / DT', ratioPct(d.costNoCogs, d.net)],
        ['Phí sàn / DT', ratioPct(d.fees, d.net)], ['Quảng cáo / DT', ratioPct(d.ads, d.net)], ['ROAS', d.ads ? fmtRoas(d.net / d.ads) : '—'],
        ['Tỷ lệ hủy & hoàn', pct(d.badRate)], ['Affiliate / DT', ratioPct(d.affiliate, d.net)], ['Giá vốn / DT', ratioPct(d.cogs, d.net)]]
        .map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}
    </div>
    ${!f && typeof brandSummaryHtml === 'function' ? brandSummaryHtml(r) : ''}
    <div class="grid-2">
      <div class="card"><h3>Công việc hôm nay</h3>${typeof orgTodaySummary === 'function' ? orgTodaySummary() : ''}
        <ul class="list">${state.tasks.filter(t => t.status !== 'done' && t.due && t.due <= today).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6)
          .map(t => `<li class="clickable" data-action="editTask" data-id="${t.id}"><span>${esc(t.title)}</span><span class="meta ${t.due < today ? 'delta down' : ''}">${fmtDay(t.due)}</span></li>`).join('') || '<li class="empty">Không có việc đến hạn</li>'}</ul></div>
      <div class="card"><h3>Đơn cần xử lý theo trạng thái</h3><ul class="list">
        ${FLOW.slice(0, 4).map(k => `<li><span>${badge(k)}</span><a class="clickable" href="#orders" data-action="filterStatus" data-s="${k}">${processing.filter(o => o.status === k).length} đơn</a></li>`).join('')}</ul></div>
    </div>`;

  $('#ceo-ch').addEventListener('change', e => { ui.ceoChannel = e.target.value; rerender(); });
  $('#cmp-mode').addEventListener('change', e => { ui.compareMode = e.target.value; if (ui.compareMode === 'custom' && !ui.compareTouched) ui.compareRange = prevRange(r); rerender(); });

  const muted = cssVar('--muted');
  const mix = $('#ch-ceo-mix');
  if (!noChart(mix)) charts.push(new Chart(mix, {
    type: 'doughnut',
    data: { labels: ['Doanh thu thực tế', 'Doanh thu hủy', 'Tiền hàng hoàn'], datasets: [{ data: [d.net, d.cancelRev, d.returnRev], backgroundColor: ['#3b6fd8', '#f59e0b', '#a855f7'], borderColor: cssVar('--panel'), borderWidth: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '64%',
      plugins: { legend: { position: 'right', labels: { color: muted, boxWidth: 10, generateLabels: ch => ch.data.labels.map((l, i) => ({ text: `${l} ${ratioPct(ch.data.datasets[0].data[i], d.gross)}`, fillStyle: ch.data.datasets[0].backgroundColor[i], strokeStyle: 'transparent', index: i, fontColor: muted })) } },
        tooltip: { callbacks: { label: c => `${c.label}: ${money(c.raw)}` } } } },
  }));
  const tm = $('#ch-ceo-time');
  if (!noChart(tm)) {
    const cr2 = chartRange(r), days = []; for (let x = parseDay(cr2.start), e = parseDay(cr2.end); x <= e; x = addDays(x, 1)) days.push(ymd(x));
    const byDay = k => days.map(dd => state.orders.filter(o => dayOf(o.createdAt) === dd && ceoMatch(o, f)));
    const od = byDay();
    charts.push(new Chart(tm, {
      data: { labels: days.map(x => x.slice(8) + '/' + x.slice(5, 7)), datasets: [
        { type: 'bar', label: 'Doanh thu thực tế', data: od.map(l => sumBy2(l.filter(isRevenue), orderTotal)), backgroundColor: cssVar('--c-rev'), borderRadius: 3, yAxisID: 'y', order: 2 },
        { type: 'line', label: 'Số đơn', data: od.map(l => l.length), borderColor: '#f59e0b', backgroundColor: '#f59e0b', borderWidth: 2, pointRadius: 0, tension: .3, yAxisID: 'y1', order: 1 }] },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'bottom', labels: { color: muted, boxWidth: 12 } }, tooltip: { callbacks: { label: c => c.dataset.yAxisID === 'y' ? `${c.dataset.label}: ${money(c.raw)}` : `${c.dataset.label}: ${c.raw}` } } },
        scales: { x: { grid: { display: false }, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 8 } },
          y: { ticks: { color: muted, callback: v => shortMoney(v) }, grid: { color: cssVar('--line') } },
          y1: { position: 'right', ticks: { color: muted, precision: 0 }, grid: { display: false } } } },
    }));
  }
}

VIEWS.dashboard = { title: 'CEO Dashboard', render: renderCeo };
Object.assign(ACTIONS, {
  // Link “Kênh bán hàng” ở menu: mở Tổng quan đã lọc theo kênh
  ceoChannel: d => { ui.ceoChannel = d.c || ''; if (location.hash !== '#dashboard') location.hash = '#dashboard'; else rerender(); },
  exportCeo: () => {
    const f = ui.ceoChannel || '', r = periodRange(ui.period), d = ceoData(r, f);
    downloadCsv(`bao-cao-tong-quan-${r.start}_${r.end}${f ? '-' + f : ''}.csv`, [
      ['Báo cáo tổng quan', f || 'Tất cả kênh', `${fmtDay(r.start)} – ${fmtDay(r.end)}`], [],
      ['Chỉ số', 'Giá trị'], ['Tổng doanh thu', d.gross], ['Doanh thu thực tế', d.net], ['Doanh thu hủy', d.cancelRev], ['Tiền hàng hoàn', d.returnRev], ['Thu khác', d.otherIncome],
      ['Giá vốn', d.cogs], ['Phí sàn', d.fees], ['Vận chuyển', d.ship], ['Thuế bán hàng', d.salesTax], ['Lợi nhuận gộp', d.grossProfit],
      ['Quảng cáo Ads', d.ads], ['Hoa hồng Affiliate', d.affiliate], ['Chi phí vận hành khác', d.otherOpex], ['Lãi ròng', d.netProfit], [],
      ['Tổng đơn', d.orders.length], ['Đơn thực tế', d.valid.length], ['Đơn hủy', d.cancelled.length], ['Đơn hoàn', d.returned.length], ['Giá trị đơn TB', Math.round(d.aov)],
    ]);
  },
});
