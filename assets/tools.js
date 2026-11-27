'use strict';
/* =========================================================
   Tiện ích: Cảnh báo · Ghi chú · Xuất báo cáo · Báo cáo tùy biến
   ========================================================= */
Object.assign(ui, { expPeriod: 'month', crPeriod: 'month', crGroup: 'day', crChannel: '', noteQ: '',
  crMetrics: ['orders', 'valid', 'rev', 'cogs', 'fee', 'gp', 'badRate'] });

/* ---------- Tải file CSV (mở được bằng Excel, giữ tiếng Việt nhờ BOM) ---------- */
function downloadCsv(name, rows) {
  const cell = v => v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100) : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const blob = new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]/g, '-');
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Đã tải ' + a.download);
}

/* ---------- Số liệu theo từng đơn (dùng chung cho xuất báo cáo & báo cáo tùy biến) ---------- */
function orderNums(o) {
  const ok = isRevenue(o), rev = ok ? orderTotal(o) : 0, cogs = orderCogs(o), fee = orderFee(o) + orderPiship(o), ship = orderShip(o), tax = orderSalesTax(o);
  return { orders: 1, valid: ok ? 1 : 0, cancel: o.status === 'cancelled' ? 1 : 0, ret: o.status === 'returned' ? 1 : 0, qty: o.items.reduce((s, i) => s + i.qty, 0),
    rev, cogs, fee, ship, tax, gp: rev - cogs - fee - ship - tax };
}

/* ---------- Cảnh báo ---------- */
function collectAlerts() {
  const out = [], today = todayStr(), push = (lv, title, detail, href) => out.push({ lv, title, detail, href });
  if (typeof inventoryRows === 'function') {
    const rows = inventoryRows();
    rows.filter(x => x.status === 'out').forEach(x => push('bad', `Hết hàng: ${x.sku || x.name}`, `Bán TB ${x.avg.toFixed(1).replace('.', ',')}/ngày`, '#inventory'));
    rows.filter(x => x.status === 'low').forEach(x => push('warn', `Sắp hết: ${x.sku || x.name}`, `Còn ${x.onHand} sp${x.daysLeft != null ? ` – đủ bán ~${Math.floor(x.daysLeft)} ngày` : ''}`, '#inventory'));
  }
  const noCost = productStats(periodRange('30d')).filter(x => x.qty && !x.cost);
  if (noCost.length) push('bad', `${noCost.length} mã có bán chưa có giá vốn`, noCost.slice(0, 4).map(x => x.sku || x.name).join(', ') + (noCost.length > 4 ? '…' : ''), '#products');
  const late = state.orders.filter(o => o.status === 'shipping' && daysBetween(dayOf((o.history.find(h => h.status === 'shipping') || { at: o.createdAt }).at), today) > 5);
  if (late.length) push('bad', `${late.length} đơn giao trễ quá 5 ngày`, late.slice(0, 4).map(o => o.id).join(', '), '#shipping');
  const stuck = state.orders.filter(o => ['new', 'confirmed', 'packing'].includes(o.status) && daysBetween(dayOf(o.createdAt), today) >= 2);
  if (stuck.length) push('warn', `${stuck.length} đơn chưa gửi đi sau 2 ngày`, stuck.slice(0, 4).map(o => o.id).join(', '), '#orders');
  const overdue = state.tasks.filter(t => t.status !== 'done' && t.due && t.due < today);
  if (overdue.length) push('warn', `${overdue.length} công việc quá hạn`, overdue.slice(0, 3).map(t => t.title).join(' · '), '#workflow');
  if (state.org && typeof dueList === 'function') {
    const now = new Date().toTimeString().slice(0, 5), miss = dueList(today).filter(rt => !isDone(today, rt.id) && rt.time && rt.time < now);
    if (miss.length) push('info', `${miss.length} đầu việc hôm nay đã quá giờ`, miss.slice(0, 3).map(r => r.title).join(' · '), '#workflow');
  }
  if (typeof socAlerts === 'function' && state.social) socAlerts().filter(a => a[0] === 'bad').slice(0, 3).forEach(([, msg, p]) => push('warn', `Social: ${p ? p.title : 'kế hoạch'}`, msg, '#social'));
  if (state.adAccounts.length) {
    let n = 0; for (let k = 1; k <= 7; k++) if (!adSpendDay(ymd(addDays(new Date(), -k)))) n++;
    if (n) push('info', `${n}/7 ngày gần nhất chưa nhập chi phí Ads`, 'Báo cáo lãi đang thiếu chi phí quảng cáo', '#ads');
  }
  const prevMonth = ymd(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)).slice(0, 7);
  if (new Date().getDate() >= 6) [...new Set(state.orders.filter(o => o.platform === 'Shopee' && orderDoneMonth(o) === prevMonth).map(o => o.shop || ''))]
    .filter(s => !(state.platformInvoices || []).some(inv => inv.platform === 'Shopee' && (inv.shop || '') === s && inv.month === prevMonth))
    .forEach(s => push('info', `Chưa nhập hóa đơn phí sàn tháng ${prevMonth.slice(5)}/${prevMonth.slice(0, 4)} – Shopee${s ? ' · ' + s : ''}`, 'Đang dùng PiShip ước tính', '#finance'));
  const m7 = metrics(periodRange('7d'));
  if (m7.orderRevenue && m7.profit < 0) push('bad', 'Lãi ròng 7 ngày gần nhất đang âm', money(m7.profit), '#finance');
  const lb = (state.meta || {}).lastBackup;
  if (!state.demo && (!lb || daysBetween(dayOf(lb), today) > 7)) push('warn', 'Chưa sao lưu dữ liệu quá 7 ngày', lb ? 'Lần cuối ' + fmtDay(dayOf(lb)) : 'Chưa sao lưu lần nào', '#export');
  const rank = { bad: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.lv] - rank[b.lv]);
}
function renderAlerts(el) {
  const list = collectAlerts(), lv = { bad: ['Cần xử lý ngay', '#ef4444'], warn: ['Nên xử lý', '#d97706'], info: ['Nhắc nhở', '#2563eb'] };
  el.innerHTML = `
    <div class="kpis">${Object.entries(lv).map(([k, [l]]) => kpi(l, list.filter(a => a.lv === k).length, '')).join('')}</div>
    <div class="card flush"><ul class="list alert-list">${list.map(a => `<li class="alert-${a.lv}"><span><span class="badge" style="--c:${lv[a.lv][1]}">${lv[a.lv][0]}</span> <b>${esc(a.title)}</b>
      <div class="meta">${esc(a.detail)}</div></span><a class="btn ghost sm" href="${a.href}">Xử lý →</a></li>`).join('') || '<li class="empty">Không có cảnh báo – mọi thứ đang ổn 👍</li>'}</ul></div>`;
}
function updateAlertBadge() {
  const b = $('#nav-alert-count'); if (!b) return;
  try { const n = collectAlerts().filter(a => a.lv !== 'info').length; b.textContent = n; b.hidden = !n; } catch (e) { b.hidden = true; }
}

/* ---------- Ghi chú ---------- */
function renderNotes(el) {
  const q = ui.noteQ.trim().toLowerCase();
  const list = state.notes.filter(n => !q || (n.title + ' ' + n.body).toLowerCase().includes(q))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt.localeCompare(a.updatedAt));
  el.innerHTML = `
    <div class="toolbar"><input id="note-q" type="search" placeholder="Tìm ghi chú…" value="${esc(ui.noteQ)}"><span class="grow"></span><button class="btn primary" data-action="newNote">+ Ghi chú mới</button></div>
    <div class="notes">${list.map(n => `<div class="card note ${n.pinned ? 'pinned' : ''}" data-action="editNote" data-id="${n.id}">
      <div class="card-h"><h3>${n.pinned ? '📌 ' : ''}${esc(n.title || '(Không tiêu đề)')}</h3><span class="muted small">${fmtDay(dayOf(n.updatedAt))}</span></div>
      <p class="note-body">${esc(n.body)}</p></div>`).join('') || '<div class="card"><p class="empty">Chưa có ghi chú – lưu ý tưởng, thông tin nhà cung cấp, quy trình, việc cần nhớ…</p></div>'}</div>`;
  $('#note-q').addEventListener('input', e => { ui.noteQ = e.target.value; clearTimeout(renderNotes._t); renderNotes._t = setTimeout(rerender, 300); });
}
function noteModal(id) {
  const n = state.notes.find(x => x.id === id) || { title: '', body: '', pinned: false };
  openModal(id ? 'Sửa ghi chú' : 'Ghi chú mới', `<form class="form" id="f-note">
    <label class="full">Tiêu đề<input name="title" value="${esc(n.title)}"></label>
    <label class="full">Nội dung<textarea name="body" rows="10">${esc(n.body)}</textarea></label>
    <label class="inline-check full"><input type="checkbox" name="pinned" ${n.pinned ? 'checked' : ''}> Ghim lên đầu</label>
    <div class="form-actions">${id ? `<button type="button" class="btn ghost danger" data-action="deleteNote" data-id="${id}" style="margin-right:auto">Xóa</button>` : ''}
      <button type="button" class="btn ghost" data-action="closeModal">Hủy</button><button class="btn primary">Lưu</button></div></form>`, body => {
    $('#f-note', body).addEventListener('submit', e => {
      e.preventDefault(); const fd = new FormData(e.target), now = new Date().toISOString();
      const d = { title: fd.get('title').trim(), body: fd.get('body').trim(), pinned: !!fd.get('pinned'), updatedAt: now };
      if (!d.title && !d.body) { toast('Ghi chú đang trống'); return; }
      if (id) Object.assign(n, d); else state.notes.push({ id: nextId('GC', state.notes, 4), createdAt: now, ...d });
      save(); closeModal(); rerender();
    });
  });
}

/* ---------- Xuất báo cáo ---------- */
const EXPORTS = [
  ['pl', 'Báo cáo lãi lỗ', 'Doanh thu, giá vốn, phí sàn, ship, thuế, quảng cáo, chi phí khác, lãi ròng'],
  ['orders', 'Danh sách đơn hàng', 'Từng đơn: kênh, khách, trạng thái, doanh thu, chi phí, lãi của đơn, mã vận đơn'],
  ['products', 'Lãi theo sản phẩm', 'Từng SKU: số lượng bán, doanh thu, giá vốn, lãi gộp, biên lãi'],
  ['channels', 'Kết quả theo kênh / shop', 'Đơn, doanh thu, chi phí, lãi theo từng kênh và shop'],
  ['inventory', 'Tồn kho', 'Tồn hiện tại, bán TB/ngày, đủ bán, giá trị tồn (không theo kỳ)'],
  ['ads', 'Chi phí quảng cáo theo ngày', 'Từng ngày × từng tài khoản Ads (chưa thuế và gồm thuế)'],
  ['customers', 'Danh sách khách hàng', 'Khách, số đơn, tổng chi tiêu, lần mua gần nhất (không theo kỳ)'],
  ['ledger', 'Sổ thu – chi', 'Các khoản thu chi đã ghi trong kỳ'],
];
function renderExport(el) {
  const r = periodRange(ui.expPeriod), lb = (state.meta || {}).lastBackup;
  el.innerHTML = `
    <div class="toolbar">${periodSeg(ui.expPeriod, 'setExpPeriod')}</div>
    <div class="export-grid">${EXPORTS.map(([k, t, d]) => `<div class="card"><h3>${t}</h3><p class="muted small">${d}</p><button class="btn primary sm" data-action="doExport" data-k="${k}">Tải Excel (CSV)</button></div>`).join('')}
      <div class="card"><h3>Sao lưu toàn bộ dữ liệu</h3><p class="muted small">File JSON để khôi phục hoặc chuyển sang máy khác (Dữ liệu → Nhập file JSON).<br>${lb ? 'Lần cuối: ' + fmtDay(dayOf(lb)) : '<span class="delta down">Chưa sao lưu lần nào</span>'}</p>
        <button class="btn sm" data-action="exportData">Tải file sao lưu (JSON)</button></div></div>
    <p class="muted small">File CSV mở trực tiếp bằng Excel / Google Sheets, giữ đủ tiếng Việt. Kỳ đang chọn: ${rangeLabel(r)}.</p>`;
}
function doExport(k) {
  const r = periodRange(ui.expPeriod), tag = `${r.start}_${r.end}`, inR = o => inRange(dayOf(o.createdAt), r);
  if (k === 'pl') {
    const m = metrics(r);
    return downloadCsv(`lai-lo-${tag}.csv`, [['Báo cáo lãi lỗ', rangeLabel(r)], [], ['Khoản mục', 'Số tiền'], ['Doanh thu bán hàng', m.orderRevenue], ['Thu khác', m.otherIncome], ['Giá vốn hàng bán', -m.cogs],
      ['Phí sàn (theo đơn)', -(m.platformFees - m.feeTax)], ['Thuế trên phí sàn', -m.feeTax], ['Phí sàn theo hóa đơn tháng', -m.invoiceFees], ['PiShip ước tính', -m.pishipEst], ['Phí ship shop trả', -m.shipCosts],
      ['Thuế bán hàng', -m.salesTax], ['Lãi gộp', m.grossProfit + m.otherIncome], ['Quảng cáo Ads (chưa thuế)', -(m.adSpend - m.adTax)], ['Thuế quảng cáo', -m.adTax], ['Hoa hồng Affiliate / KOC', -m.affiliate],
      ['Chi phí vận hành khác', -(m.opex - m.affiliate)], ['Lãi ròng', m.profit]]);
  }
  if (k === 'orders') return downloadCsv(`don-hang-${tag}.csv`, [['Mã đơn', 'Ngày đặt', 'Kênh', 'Shop', 'Khách', 'SĐT', 'Trạng thái', 'Sản phẩm', 'Số lượng', 'Doanh thu', 'Giá vốn', 'Phí sàn + PiShip', 'Phí ship', 'Thuế bán hàng', 'Lãi của đơn', 'Đơn vị VC', 'Mã vận đơn'],
    ...state.orders.filter(inR).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(o => { const c = custById(o.customerId) || {}, n = orderNums(o);
      return [o.id, fmtDay(dayOf(o.createdAt)), o.channel, o.shop || '', c.name || '', c.phone || '', statusOf(o.status).label, o.items.map(i => `${i.sku || i.name} x${i.qty}`).join('; '), n.qty, n.rev, n.cogs, n.fee, n.ship, n.tax, n.gp, o.carrier || '', o.trackingCode || '']; })]);
  if (k === 'products') return downloadCsv(`lai-san-pham-${tag}.csv`, [['SKU', 'Sản phẩm', 'Số lượng bán', 'Doanh thu', 'Giá vốn / sp', 'Tổng giá vốn', 'Lãi gộp', 'Biên lãi %'],
    ...productStats(r).filter(p => p.qty).sort((a, b) => b.revenue - a.revenue).map(p => [p.sku, p.name, p.qty, p.revenue, p.cost, p.cost * p.qty, p.cost ? p.revenue - p.cost * p.qty : '', p.cost && p.revenue ? Math.round((1 - p.cost * p.qty / p.revenue) * 1000) / 10 : ''])]);
  if (k === 'channels') {
    const g = {}; state.orders.filter(inR).forEach(o => { const key = channelLabel(o), n = orderNums(o); g[key] = g[key] || { orders: 0, valid: 0, rev: 0, cogs: 0, fee: 0, ship: 0, tax: 0, gp: 0 }; Object.keys(g[key]).forEach(x => g[key][x] += n[x]); });
    return downloadCsv(`ket-qua-kenh-${tag}.csv`, [['Kênh / shop', 'Đơn', 'Đơn thực tế', 'Doanh thu', 'Giá vốn', 'Phí sàn + PiShip', 'Phí ship', 'Thuế bán hàng', 'Lãi gộp', 'Chi phí Ads (gồm thuế)', 'Còn lại sau Ads'],
      ...Object.entries(g).map(([key, v]) => { const ads = adSpendFor(r, key, true); return [key, v.orders, v.valid, v.rev, v.cogs, v.fee, v.ship, v.tax, v.gp, ads, v.gp - ads]; })]);
  }
  if (k === 'inventory') return downloadCsv(`ton-kho-${todayStr()}.csv`, [['SKU', 'Sản phẩm', 'Tồn kiểm kê', 'Ngày kiểm kê', 'Nhập', 'Điều chỉnh', 'Bán', 'Tồn hiện tại', 'Bán TB/ngày', 'Đủ bán (ngày)', 'Tối thiểu', 'Giá vốn', 'Giá trị tồn', 'Trạng thái'],
    ...inventoryRows().map(x => [x.sku, x.name, x.base, x.baseDate ? fmtDay(x.baseDate) : '', x.inQ, x.adj, x.sold, x.onHand, Math.round(x.avg * 10) / 10, x.daysLeft != null ? Math.floor(x.daysLeft) : '', x.min, x.cost, x.value, INV_STATUS[x.status][0]])]);
  if (k === 'ads') {
    const rows = [['Ngày', ...state.adAccounts.flatMap(a => [a.name + ' (chưa thuế)', a.name + ' (gồm thuế)']), 'Tổng gồm thuế']];
    for (let x = parseDay(r.start), e = parseDay(r.end); x <= e; x = addDays(x, 1)) { const d = ymd(x);
      rows.push([fmtDay(d), ...state.adAccounts.flatMap(a => { const v = +((state.adSpend[d] || {})[a.id]) || 0; return [v, v * (1 + accTaxPct(a) / 100)]; }), adSpendDay(d)]); }
    return downloadCsv(`chi-phi-ads-${tag}.csv`, rows);
  }
  if (k === 'customers') { const st = customerStats();
    return downloadCsv(`khach-hang-${todayStr()}.csv`, [['Mã', 'Tên', 'SĐT', 'Địa chỉ', 'Nguồn', 'Số đơn', 'Tổng chi tiêu', 'Mua gần nhất', 'Hạng'],
      ...state.customers.map(c => { const s = st[c.id] || { count: 0, spent: 0, lastOrder: '' }; return [c.id, c.name, c.phone, c.address, c.source, s.count, s.spent, s.lastOrder ? fmtDay(s.lastOrder) : '', tierOf(s)[0]]; })]); }
  if (k === 'ledger') return downloadCsv(`so-thu-chi-${tag}.csv`, [['Ngày', 'Loại', 'Hạng mục', 'Số tiền', 'Ghi chú'],
    ...state.transactions.filter(t => inRange(t.date, r)).sort((a, b) => a.date.localeCompare(b.date)).map(t => [fmtDay(t.date), t.type === 'income' ? 'Thu' : 'Chi', t.category, t.amount, t.note])]);
}

/* ---------- Báo cáo tùy biến ---------- */
const CR_GROUPS = [['day', 'Ngày'], ['week', 'Tuần'], ['month', 'Tháng'], ['channel', 'Kênh / shop'], ['product', 'Sản phẩm (SKU)'], ['customer', 'Khách hàng'], ['status', 'Trạng thái đơn']];
const CR_METRICS = [['orders', 'Số đơn', 'n'], ['valid', 'Đơn thực tế', 'n'], ['cancel', 'Đơn hủy', 'n'], ['ret', 'Đơn hoàn', 'n'], ['badRate', 'Tỷ lệ hủy + hoàn', '%'], ['qty', 'SL sản phẩm', 'n'],
  ['rev', 'Doanh thu', '₫'], ['aov', 'Giá trị đơn TB', '₫'], ['cogs', 'Giá vốn', '₫'], ['fee', 'Phí sàn + PiShip', '₫'], ['ship', 'Phí ship', '₫'], ['tax', 'Thuế bán hàng', '₫'], ['gp', 'Lãi gộp', '₫'], ['gpm', 'Biên lãi gộp', '%']];
const weekStart = day => { const d = parseDay(day); return ymd(addDays(d, -((d.getDay() + 6) % 7))); };
function crData() {
  const r = periodRange(ui.crPeriod), f = ui.crChannel, g = {};
  const add = (key, n) => { const x = g[key] = g[key] || { orders: 0, valid: 0, cancel: 0, ret: 0, qty: 0, rev: 0, cogs: 0, fee: 0, ship: 0, tax: 0, gp: 0 }; Object.keys(x).forEach(k => x[k] += n[k] || 0); };
  state.orders.filter(o => inRange(dayOf(o.createdAt), r) && (!f || o.channel === f || channelLabel(o) === f)).forEach(o => {
    const day = dayOf(o.createdAt);
    if (ui.crGroup === 'product') {   // theo sản phẩm: chỉ số theo dòng hàng (không phân bổ phí đơn)
      o.items.forEach(i => { const ok = isRevenue(o), rev = ok ? i.qty * i.price : 0, cogs = ok ? i.qty * itemCost(i) : 0;
        add(i.sku || i.name, { orders: 1, valid: ok ? 1 : 0, cancel: o.status === 'cancelled' ? 1 : 0, ret: o.status === 'returned' ? 1 : 0, qty: i.qty, rev, cogs, gp: rev - cogs }); });
      return;
    }
    const key = { day, week: weekStart(day), month: day.slice(0, 7), channel: channelLabel(o), customer: (custById(o.customerId) || {}).name || '(không rõ)', status: statusOf(o.status).label }[ui.crGroup];
    add(key, orderNums(o));
  });
  Object.values(g).forEach(x => { x.badRate = x.orders ? (x.cancel + x.ret) / x.orders : 0; x.aov = x.valid ? x.rev / x.valid : 0; x.gpm = x.rev ? x.gp / x.rev : 0; });
  const rows = Object.entries(g);
  if (['day', 'week', 'month'].includes(ui.crGroup)) rows.sort((a, b) => a[0].localeCompare(b[0])); else rows.sort((a, b) => b[1].rev - a[1].rev);
  return { r, rows };
}
const crLabel = k => ui.crGroup === 'day' ? fmtDay(k) : ui.crGroup === 'week' ? 'Tuần ' + fmtDay(k).slice(0, 5) : ui.crGroup === 'month' ? k.slice(5) + '/' + k.slice(0, 4) : k;
const crFmt = (v, t) => t === '%' ? pct(v) : t === '₫' ? money(v) : new Intl.NumberFormat('vi-VN').format(v);
function renderCustom(el) {
  const { r, rows } = crData(), ms = CR_METRICS.filter(m => ui.crMetrics.includes(m[0]));
  const tot = rows.reduce((t, [, x]) => { Object.keys(x).forEach(k => t[k] = (t[k] || 0) + x[k]); return t; }, {});
  tot.badRate = tot.orders ? (tot.cancel + tot.ret) / tot.orders : 0; tot.aov = tot.valid ? tot.rev / tot.valid : 0; tot.gpm = tot.rev ? tot.gp / tot.rev : 0;
  const chOpts = typeof ceoChannelOptions === 'function' ? ceoChannelOptions() : [['', 'Tất cả kênh']];
  el.innerHTML = `
    <div class="toolbar">${periodSeg(ui.crPeriod, 'setCrPeriod')}</div>
    <div class="card"><div class="form cr-form">
      <label>Nhóm theo<select id="cr-group">${CR_GROUPS.map(([k, l]) => `<option value="${k}" ${ui.crGroup === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Kênh<select id="cr-ch">${chOpts.map(([k, l]) => `<option value="${esc(k)}" ${ui.crChannel === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <div class="full"><span class="muted small">Chỉ số hiển thị:</span><div class="tax-ch">${CR_METRICS.map(([k, l]) => `<label class="inline-check"><input type="checkbox" class="cr-m" value="${k}" ${ui.crMetrics.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
    </div>${ui.crGroup === 'product' ? '<p class="muted small">Theo sản phẩm: doanh thu = tiền hàng từng dòng (chưa trừ giảm giá đơn); phí sàn, ship, thuế không phân bổ.</p>' : ''}</div>
    <div class="toolbar"><b>${rows.length} dòng · ${rangeLabel(r)}</b><span class="grow"></span><button class="btn primary" data-action="exportCustom">Tải Excel (CSV)</button></div>
    <div class="card flush"><div class="table-wrap"><table class="tbl static"><thead><tr><th>${CR_GROUPS.find(g => g[0] === ui.crGroup)[1]}</th>${ms.map(m => `<th class="num">${m[1]}</th>`).join('')}</tr></thead><tbody>
      ${rows.slice(0, 1000).map(([k, x]) => `<tr><td class="prod-name"><span>${esc(crLabel(k))}</span></td>${ms.map(m => `<td class="num">${crFmt(x[m[0]], m[2])}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${ms.length + 1}" class="empty">Không có dữ liệu</td></tr>`}
      ${rows.length ? `<tr class="cr-total"><td><b>Tổng</b></td>${ms.map(m => `<td class="num"><b>${crFmt(tot[m[0]], m[2])}</b></td>`).join('')}</tr>` : ''}
    </tbody></table></div></div>`;
  $('#cr-group').addEventListener('change', e => { ui.crGroup = e.target.value; rerender(); });
  $('#cr-ch').addEventListener('change', e => { ui.crChannel = e.target.value; rerender(); });
  el.querySelectorAll('.cr-m').forEach(c => c.addEventListener('change', () => { ui.crMetrics = [...el.querySelectorAll('.cr-m:checked')].map(x => x.value); rerender(); }));
}

Object.assign(VIEWS, {
  alerts: { title: 'Cảnh báo', render: renderAlerts },
  notes: { title: 'Ghi chú', render: renderNotes },
  export: { title: 'Xuất báo cáo', render: renderExport },
  custom: { title: 'Báo cáo tùy biến', render: renderCustom },
});
Object.assign(ACTIONS, {
  newNote: () => noteModal(), editNote: d => noteModal(d.id),
  deleteNote: d => { if (!confirm('Xóa ghi chú này?')) return; state.notes = state.notes.filter(n => n.id !== d.id); save(); closeModal(); rerender(); },
  setExpPeriod: d => { ui.expPeriod = d.p; rerender(); },
  doExport: d => doExport(d.k),
  setCrPeriod: d => { ui.crPeriod = d.p; rerender(); },
  exportCustom: () => { const { r, rows } = crData(), ms = CR_METRICS.filter(m => ui.crMetrics.includes(m[0]));
    downloadCsv(`bao-cao-tuy-bien-${ui.crGroup}-${r.start}_${r.end}.csv`, [[CR_GROUPS.find(g => g[0] === ui.crGroup)[1], ...ms.map(m => m[1])],
      ...rows.map(([k, x]) => [crLabel(k), ...ms.map(m => m[2] === '%' ? Math.round(x[m[0]] * 1000) / 10 : x[m[0]])])]); },
});
// Cập nhật số cảnh báo trên menu mỗi khi trang vẽ lại
new MutationObserver(() => { clearTimeout(updateAlertBadge._t); updateAlertBadge._t = setTimeout(updateAlertBadge, 400); }).observe($('#view'), { childList: true });
