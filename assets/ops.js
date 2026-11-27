'use strict';
/* =========================================================
   Vận hành: Kho vận · Vận chuyển · Hoàn hàng
   Kho: state.inventory = { items: { key: { base, baseDate, min } }, moves: [{ id, date, key, qty, type: 'in'|'adjust', note }] }
   Tồn hiện tại = tồn kiểm kê + nhập + điều chỉnh − bán (đơn chưa hủy / chưa hoàn, đặt từ ngày kiểm kê)
   ========================================================= */
Object.assign(ui, { invFilter: 'all', invQ: '', shipPeriod: '30d', retPeriod: '30d' });
const INV_STATUS = { out: ['Hết hàng', '#ef4444'], low: ['Sắp hết', '#d97706'], slow: ['Tồn chậm', '#a855f7'], ok: ['Ổn', '#16a34a'], unset: ['Chưa kiểm kê', '#94a3b8'] };

function inv() {
  if (!state.inventory || typeof state.inventory !== 'object') state.inventory = {};
  state.inventory.items = state.inventory.items || {}; state.inventory.moves = state.inventory.moves || [];
  return state.inventory;
}
// Đơn “giữ hàng”: mọi đơn chưa hủy và chưa hoàn (gồm cả đơn đang xử lý)
const holdsStock = o => o.status !== 'cancelled' && o.status !== 'returned';

function inventoryRows() {
  const I = inv(), today = todayStr(), d30 = ymd(addDays(new Date(), -29));
  const stats = new Map(productStats(null).map(p => [p.key, p]));
  Object.keys(I.items).forEach(k => { if (!stats.has(k)) stats.set(k, { key: k, sku: k.startsWith('sku:') ? k.slice(4) : '', name: k.startsWith('name:') ? k.slice(5) : k, variants: new Set(), cost: +state.costs[k] || 0 }); });
  // Gom số lượng bán theo key một lần
  const soldSince = {}, sold30 = {}, returnedQ = {};
  state.orders.forEach(o => {
    const day = dayOf(o.createdAt);
    o.items.forEach(i => {
      const k = itemKey(i), it = I.items[k];
      if (holdsStock(o)) {
        if (it && it.baseDate && day >= it.baseDate) soldSince[k] = (soldSince[k] || 0) + i.qty;
        if (day >= d30) sold30[k] = (sold30[k] || 0) + i.qty;
      } else if (o.status === 'returned' && it && it.baseDate && day >= it.baseDate) returnedQ[k] = (returnedQ[k] || 0) + i.qty;
    });
  });
  return [...stats.values()].map(p => {
    const it = I.items[p.key] || {}, has = !!it.baseDate;
    const mv = I.moves.filter(m => m.key === p.key && (!has || m.date >= it.baseDate));
    const inQ = mv.filter(m => m.type === 'in').reduce((s, m) => s + m.qty, 0), adj = mv.filter(m => m.type === 'adjust').reduce((s, m) => s + m.qty, 0);
    const sold = soldSince[p.key] || 0, avg = (sold30[p.key] || 0) / 30;
    const onHand = has ? (+it.base || 0) + inQ + adj - sold : null;
    const daysLeft = onHand != null && avg ? onHand / avg : null, min = +it.min || 0;
    const status = !has ? 'unset' : onHand <= 0 ? 'out' : (onHand <= min || (daysLeft != null && daysLeft < 7)) ? 'low' : (!avg && onHand > 0) ? 'slow' : 'ok';
    return { ...p, base: has ? +it.base || 0 : null, baseDate: it.baseDate || '', inQ, adj, sold, returned: returnedQ[p.key] || 0, onHand, avg, daysLeft, min, status,
      cost: +state.costs[p.key] || 0, value: onHand > 0 ? onHand * (+state.costs[p.key] || 0) : 0 };
  });
}

function renderInventory(el) {
  const rows = inventoryRows(), tracked = rows.filter(x => x.status !== 'unset');
  const cnt = k => rows.filter(x => x.status === k).length;
  const q = ui.invQ.trim().toLowerCase();
  let list = rows.filter(x => ui.invFilter === 'all' || x.status === ui.invFilter);
  if (q) list = list.filter(x => (x.sku + ' ' + x.name).toLowerCase().includes(q));
  const rank = { out: 0, low: 1, unset: 2, slow: 3, ok: 4 };
  list.sort((a, b) => rank[a.status] - rank[b.status] || (b.avg - a.avg));
  el.innerHTML = `
    <div class="toolbar"><span class="grow"></span>
      <button class="btn" data-action="invMoves">Lịch sử nhập / điều chỉnh</button>
      <button class="btn" data-action="invCount">Kiểm kê (dán SKU + số lượng)</button>
      <button class="btn primary" data-action="invReceive">+ Nhập hàng</button></div>
    <div class="kpis">
      ${kpi('Mã đang theo dõi', tracked.length, `${cnt('unset')} mã chưa kiểm kê`)}
      ${kpi('Tổng tồn kho', new Intl.NumberFormat('vi-VN').format(tracked.reduce((s, x) => s + Math.max(0, x.onHand), 0)) + ' sp', 'các mã đã kiểm kê')}
      ${kpi('Giá trị tồn (giá vốn)', money(tracked.reduce((s, x) => s + x.value, 0)), tracked.some(x => x.onHand > 0 && !x.cost) ? '<span class="delta down">Có mã chưa có giá vốn</span>' : '')}
      ${kpi('Sắp hết', cnt('low'), 'dưới mức tối thiểu hoặc < 7 ngày bán')}
      ${kpi('Hết hàng', cnt('out'), '')}
      ${kpi('Tồn chậm', cnt('slow'), 'không bán trong 30 ngày')}
    </div>
    <div class="toolbar"><div class="seg">${[['all', 'Tất cả'], ['out', 'Hết hàng'], ['low', 'Sắp hết'], ['slow', 'Tồn chậm'], ['ok', 'Ổn'], ['unset', 'Chưa kiểm kê']]
      .map(([k, l]) => `<button class="${ui.invFilter === k ? 'on' : ''}" data-action="invFilter" data-f="${k}">${l}</button>`).join('')}</div>
      <input id="inv-q" type="search" placeholder="Tìm SKU, tên sản phẩm…" value="${esc(ui.invQ)}"></div>
    <div class="card flush"><div class="table-wrap"><table class="tbl static"><thead><tr><th>SKU</th><th>Sản phẩm</th><th class="num">Kiểm kê</th><th class="num">Nhập</th><th class="num">Bán</th><th class="num">Tồn hiện tại</th>
      <th class="num">Bán TB/ngày</th><th class="num">Đủ bán</th><th class="num">Tối thiểu</th><th class="num">Giá trị tồn</th><th>Trạng thái</th></tr></thead><tbody>
      ${list.slice(0, 500).map(x => `<tr><td>${x.sku ? `<b>${esc(x.sku)}</b>` : '—'}</td><td class="prod-name"><span>${esc(x.name)}</span></td>
        <td class="num">${x.base != null ? `${x.base}<div class="muted small">${fmtDay(x.baseDate).slice(0, 5)}</div>` : '—'}</td>
        <td class="num">${x.inQ || ''}${x.adj ? `<div class="muted small">ĐC ${x.adj > 0 ? '+' : ''}${x.adj}</div>` : ''}</td><td class="num">${x.base != null ? x.sold : '—'}</td>
        <td class="num"><b>${x.onHand != null ? x.onHand : '—'}</b></td><td class="num">${x.avg ? x.avg.toFixed(1).replace('.', ',') : '—'}</td>
        <td class="num">${x.daysLeft != null ? Math.floor(x.daysLeft) + ' ngày' : '—'}</td>
        <td class="num"><input class="cost-input inv-min" type="number" min="0" data-key="${esc(x.key)}" value="${x.min || ''}" placeholder="0" aria-label="Tồn tối thiểu ${esc(x.sku || x.name)}"></td>
        <td class="num">${x.value ? money(x.value) : '—'}</td><td><span class="badge" style="--c:${INV_STATUS[x.status][1]}">${INV_STATUS[x.status][0]}</span></td></tr>`).join('')
        || `<tr><td colspan="11" class="empty">${state.orders.length ? 'Không có mã phù hợp' : 'Chưa có sản phẩm – nhập đơn hàng hoặc kiểm kê trước'}</td></tr>`}
    </tbody></table></div></div>
    <p class="muted small">Cách dùng: bấm <b>Kiểm kê</b> và dán số tồn thực tế của từng SKU (từ Excel / sheet nhập hàng) → từ ngày đó app tự trừ khi có đơn, cộng khi <b>Nhập hàng</b>.
      Đơn hủy không trừ kho; đơn hoàn coi như hàng đã về kho. “Đủ bán” = tồn hiện tại ÷ số bán trung bình 30 ngày.</p>`;
  $('#inv-q').addEventListener('input', e => { ui.invQ = e.target.value; clearTimeout(renderInventory._t); renderInventory._t = setTimeout(rerender, 300); });
  el.querySelectorAll('.inv-min').forEach(i => i.addEventListener('change', e => {
    const I = inv(), k = e.target.dataset.key; I.items[k] = { ...(I.items[k] || {}), min: Math.max(0, +e.target.value || 0) }; save(); toast('Đã lưu mức tối thiểu');
  }));
}

// Khớp SKU / tên sản phẩm gõ vào với key sản phẩm
function invResolveKey(token) {
  const stats = productStats(null), t = String(token || '').normalize('NFC').trim();
  const s = stats.find(p => p.sku && p.sku.toUpperCase() === t.toUpperCase()) || stats.find(p => p.name.normalize('NFC').trim().toLowerCase() === t.toLowerCase());
  return s ? s.key : (/\s/.test(t) ? 'name:' + t.toLowerCase() : 'sku:' + t.toUpperCase());
}
function invCountModal() {
  openModal('Kiểm kê tồn kho', `
    <p class="muted">Dán 2 cột từ Excel: <b>SKU</b> (hoặc tên sản phẩm) và <b>số lượng tồn thực tế</b>. Các mã được đặt tồn kiểm kê vào ngày chọn, từ đó app tự trừ theo đơn.</p>
    <div class="form"><label>Ngày kiểm kê<input id="ic-date" type="date" value="${todayStr()}" max="${todayStr()}"></label></div>
    <textarea id="ic-text" style="width:100%;min-height:200px;font-family:ui-monospace,monospace" placeholder="DA1134K&#9;25&#10;DA199DTN&#9;12"></textarea>
    <p class="muted small" id="ic-prev"></p>
    <div class="row-actions"><span style="flex:1"></span><button class="btn ghost" data-action="closeModal">Hủy</button><button class="btn primary" id="ic-do">Lưu kiểm kê</button></div>`, body => {
    const parse = () => $('#ic-text', body).value.split(/\r?\n/).map(l => {
      const parts = l.split(/\t|;/).map(s => s.trim()); if (parts.length < 2 || !parts[0]) return null;
      const n = parseInt(String(parts[parts.length - 1]).replace(/[^\d-]/g, ''), 10); return isNaN(n) ? null : { key: invResolveKey(parts[0]), qty: n };
    }).filter(Boolean);
    $('#ic-text', body).addEventListener('input', () => { const r = parse(); $('#ic-prev', body).textContent = r.length ? `${r.length} mã hợp lệ · tổng ${r.reduce((s, x) => s + x.qty, 0)} sp` : ''; });
    $('#ic-do', body).addEventListener('click', () => {
      const r = parse(), day = $('#ic-date', body).value || todayStr(); if (!r.length) { toast('Chưa có dòng hợp lệ (SKU + số lượng)'); return; }
      const I = inv(); r.forEach(x => { I.items[x.key] = { ...(I.items[x.key] || {}), base: x.qty, baseDate: day }; });
      save(); closeModal(); toast(`Đã kiểm kê ${r.length} mã`); ui.invFilter = 'all'; rerender();
    });
  });
}
function invReceiveModal() {
  const stats = productStats(null);
  openModal('Nhập hàng vào kho', `
    <form class="form" id="f-rcv">
      <label>Ngày nhập<input name="date" type="date" value="${todayStr()}"></label>
      <label>Loại<select name="type"><option value="in">Nhập hàng (+)</option><option value="adjust">Điều chỉnh (+/−: hỏng, mất, quà tặng…)</option></select></label>
      <div class="section-t">Sản phẩm <span class="muted small">(gõ SKU hoặc tên; điều chỉnh giảm thì nhập số âm)</span></div>
      <div class="full" id="rcv-rows">${[0, 1, 2].map(() => `<div class="item-row rcv-row"><input name="sku" list="rcv-list" placeholder="SKU / tên sản phẩm"><input name="qty" type="number" placeholder="SL"></div>`).join('')}</div>
      <div class="full"><button type="button" class="btn sm" id="rcv-add">+ Thêm dòng</button></div>
      <label>Ghi chú<input name="note" placeholder="VD: Lô nhập 1688 ngày…"></label>
      <label>Tiền hàng (ghi vào Thu – Chi, tùy chọn)<input name="amount" inputmode="numeric" placeholder="0"></label>
      <div class="form-actions"><button type="button" class="btn ghost" data-action="closeModal">Hủy</button><button class="btn primary">Lưu</button></div>
    </form><datalist id="rcv-list">${stats.slice(0, 300).map(p => `<option value="${esc(p.sku || p.name)}">${esc(p.name)}</option>`).join('')}</datalist>`, body => {
    const f = $('#f-rcv', body);
    $('#rcv-add', body).addEventListener('click', () => $('#rcv-rows', body).insertAdjacentHTML('beforeend', `<div class="item-row rcv-row"><input name="sku" list="rcv-list" placeholder="SKU / tên sản phẩm"><input name="qty" type="number" placeholder="SL"></div>`));
    f.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(f), skus = fd.getAll('sku'), qtys = fd.getAll('qty'), I = inv(), type = fd.get('type'), date = fd.get('date') || todayStr();
      const lines = skus.map((s, i) => ({ s: s.trim(), q: Math.round(+qtys[i] || 0) })).filter(x => x.s && x.q);
      if (!lines.length) { toast('Thêm ít nhất 1 dòng SKU + số lượng'); return; }
      lines.forEach(x => I.moves.push({ id: nextId('NK', I.moves, 4), date, key: invResolveKey(x.s), qty: type === 'in' ? Math.abs(x.q) : x.q, type, note: fd.get('note').trim() }));
      const amount = Math.round(parseMoney(fd.get('amount')));
      if (amount > 0) state.transactions.push({ id: nextId('GD', state.transactions), type: 'expense', category: 'Nhập hàng', amount, date, note: fd.get('note').trim() || 'Nhập hàng vào kho' });
      save(); closeModal(); toast(`Đã ghi ${lines.length} dòng ${type === 'in' ? 'nhập hàng' : 'điều chỉnh'}`); rerender();
    });
  });
}
function invMovesModal() {
  const I = inv(), names = new Map(productStats(null).map(p => [p.key, p.sku || p.name]));
  const list = I.moves.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 200);
  openModal('Lịch sử nhập / điều chỉnh kho', `<div class="table-wrap"><table class="tbl static"><thead><tr><th>Ngày</th><th>Mã</th><th>Loại</th><th class="num">SL</th><th>Ghi chú</th><th></th></tr></thead><tbody>
    ${list.map(m => `<tr><td>${fmtDay(m.date)}</td><td>${esc(names.get(m.key) || m.key.replace(/^(sku|name):/, ''))}</td><td>${m.type === 'in' ? 'Nhập' : 'Điều chỉnh'}</td><td class="num">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="muted">${esc(m.note)}</td>
      <td><button class="btn ghost sm danger" data-action="invDelMove" data-id="${m.id}">Xóa</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Chưa có phiếu nhập / điều chỉnh</td></tr>'}
  </tbody></table></div>`);
}

/* ---------- Vận chuyển ---------- */
function shipTimes(o) {
  const s = (o.history || []).find(h => h.status === 'shipping'), d = [...(o.history || [])].reverse().find(h => h.status === 'delivered');
  return { s: s ? s.at : null, d: d ? d.at : null };
}
function renderShipping(el) {
  const r = periodRange(ui.shipPeriod), today = todayStr();
  const sent = state.orders.filter(o => inRange(dayOf(o.createdAt), r) && o.status !== 'cancelled' && (o.history || []).some(h => ['shipping', 'delivered', 'returned'].includes(h.status)));
  const late = state.orders.filter(o => o.status === 'shipping' && daysBetween(dayOf(shipTimes(o).s || o.createdAt), today) > 5).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const dur = o => { const t = shipTimes(o); return t.s && t.d ? (new Date(t.d) - new Date(t.s)) / 864e5 : null; };
  const avgOf = l => { const v = l.map(dur).filter(x => x != null && x >= 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const groups = Object.entries(sent.reduce((m, o) => { const k = o.carrier || 'Chưa rõ'; (m[k] = m[k] || []).push(o); return m; }, {})).sort((a, b) => b[1].length - a[1].length);
  const days = v => v == null ? '—' : v.toFixed(1).replace('.', ',') + ' ngày';
  const shipCost = sent.reduce((s, o) => s + orderShip(o), 0);
  el.innerHTML = `
    <div class="toolbar">${periodSeg(ui.shipPeriod, 'setShipPeriod')}</div>
    <div class="kpis">
      ${kpi('Đơn đã gửi đi', sent.length, 'trong kỳ (theo ngày đặt)')}
      ${kpi('Đã giao', sent.filter(o => o.status === 'delivered').length, pct(sent.length ? sent.filter(o => o.status === 'delivered').length / sent.length : 0))}
      ${kpi('Đang giao', sent.filter(o => o.status === 'shipping').length, '')}
      ${kpi('Hoàn về', sent.filter(o => o.status === 'returned').length, pct(sent.length ? sent.filter(o => o.status === 'returned').length / sent.length : 0))}
      ${kpi('Thời gian giao TB', days(avgOf(sent)), 'từ lúc gửi đến lúc giao')}
      ${kpi('Phí ship shop trả', money(shipCost), sent.length ? money(shipCost / sent.length) + ' / đơn' : '')}
    </div>
    <div class="card flush"><div class="card-h" style="padding:14px 16px 0"><h3>Theo đơn vị vận chuyển</h3></div>
      <div class="table-wrap"><table class="tbl static"><thead><tr><th>Đơn vị</th><th class="num">Đơn gửi</th><th class="num">Đã giao</th><th class="num">Đang giao</th><th class="num">Hoàn</th><th class="num">Tỷ lệ hoàn</th><th class="num">Giao TB</th><th class="num">Phí ship shop trả</th><th class="num">Phí / đơn</th></tr></thead><tbody>
      ${groups.map(([k, l]) => { const ret = l.filter(o => o.status === 'returned').length, sc = l.reduce((s, o) => s + orderShip(o), 0);
        return `<tr><td><b>${esc(k)}</b></td><td class="num">${l.length}</td><td class="num">${l.filter(o => o.status === 'delivered').length}</td><td class="num">${l.filter(o => o.status === 'shipping').length}</td>
          <td class="num">${ret}</td><td class="num ${l.length && ret / l.length > .1 ? 'delta down' : ''}">${pct(l.length ? ret / l.length : 0)}</td><td class="num">${days(avgOf(l))}</td><td class="num">${sc ? money(sc) : '—'}</td><td class="num">${sc ? money(sc / l.length) : '—'}</td></tr>`; }).join('')
        || '<tr><td colspan="9" class="empty">Chưa có đơn đã gửi trong kỳ</td></tr>'}
      </tbody></table></div></div>
    <div class="card flush"><div class="card-h" style="padding:14px 16px 0"><h3>Đơn giao trễ (đang giao quá 5 ngày) · ${late.length}</h3></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Mã đơn</th><th>Kênh</th><th>Khách</th><th>Đơn vị · Mã vận đơn</th><th class="num">Số ngày</th><th></th></tr></thead><tbody>
      ${late.slice(0, 100).map(o => `<tr data-action="viewOrder" data-id="${o.id}"><td><b>${esc(o.id)}</b></td><td>${esc(channelLabel(o))}</td><td>${esc((custById(o.customerId) || {}).name || '')}</td>
        <td>${esc(o.carrier || '')}<div class="muted small">${esc(o.trackingCode || '—')}</div></td><td class="num delta down">${daysBetween(dayOf(shipTimes(o).s || o.createdAt), today)}</td>
        <td>${o.carrier === 'SPX Express' && o.trackingCode ? `<a class="btn ghost sm" href="https://spx.vn/track?${encodeURIComponent(o.trackingCode)}" target="_blank" rel="noopener">Tra cứu ↗</a>` : ''}</td></tr>`).join('')
        || '<tr><td colspan="6" class="empty">Không có đơn giao trễ</td></tr>'}
      </tbody></table></div></div>`;
}

/* ---------- Hoàn hàng ---------- */
function renderReturns(el) {
  const r = periodRange(ui.retPeriod);
  const orders = state.orders.filter(o => inRange(dayOf(o.createdAt), r));
  const ret = orders.filter(o => o.status === 'returned'), can = orders.filter(o => o.status === 'cancelled');
  const reasonOf = (o, st) => { const h = [...(o.history || [])].reverse().find(x => x.status === st); return (h && h.note && h.note.trim()) || 'Không ghi lý do'; };
  const groupCount = (l, fn) => Object.entries(l.reduce((m, o) => { const k = fn(o); m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
  const sold = {}, back = {};
  orders.forEach(o => o.items.forEach(i => { const k = itemKey(i); if (o.status !== 'cancelled') sold[k] = (sold[k] || { name: i.sku || i.name, q: 0 }), sold[k].q += i.qty; if (o.status === 'returned') back[k] = (back[k] || 0) + i.qty; }));
  const prodRows = Object.entries(back).map(([k, q]) => ({ name: sold[k].name, q, rate: q / sold[k].q, sold: sold[k].q })).sort((a, b) => b.q - a.q).slice(0, 10);
  const chRows = groupCount(orders, channelLabel).map(([k, n]) => ({ k, n, ret: ret.filter(o => channelLabel(o) === k).length, can: can.filter(o => channelLabel(o) === k).length }));
  const lost = ret.reduce((s, o) => s + orderShip(o) + orderFee(o) + orderPiship(o), 0);
  const bars = (pairs, total) => pairs.map(([l, n]) => `<div class="hbar"><div class="hbar-l"><span>${esc(l)}</span><b>${n} đơn · ${pct(total ? n / total : 0)}</b></div><div class="hbar-t exp"><i style="width:${total ? n / total * 100 : 0}%"></i></div></div>`).join('') || '<p class="empty">Không có</p>';
  el.innerHTML = `
    <div class="toolbar">${periodSeg(ui.retPeriod, 'setRetPeriod')}</div>
    <div class="kpis">
      ${kpi('Đơn hoàn', ret.length, `Tỷ lệ ${pct(orders.length ? ret.length / orders.length : 0)}`)}
      ${kpi('Tiền hàng hoàn', money(ret.reduce((s, o) => s + orderTotal(o), 0)), '')}
      ${kpi('Chi phí mất do hoàn', money(lost), 'phí ship + phí sàn + PiShip của đơn hoàn')}
      ${kpi('Đơn hủy', can.length, `Tỷ lệ ${pct(orders.length ? can.length / orders.length : 0)}`)}
      ${kpi('Doanh thu hủy', money(can.reduce((s, o) => s + orderTotal(o), 0)), '')}
    </div>
    <div class="grid-2">
      <div class="card"><h3>Lý do hoàn hàng</h3>${bars(groupCount(ret, o => reasonOf(o, 'returned')), ret.length)}</div>
      <div class="card"><h3>Lý do hủy đơn</h3>${bars(groupCount(can, o => reasonOf(o, 'cancelled')), can.length)}</div>
      <div class="card flush"><div class="card-h" style="padding:14px 16px 0"><h3>Sản phẩm bị hoàn nhiều</h3></div><div class="table-wrap"><table class="tbl static"><thead><tr><th>Sản phẩm</th><th class="num">SL hoàn</th><th class="num">SL bán</th><th class="num">Tỷ lệ</th></tr></thead><tbody>
        ${prodRows.map(x => `<tr><td class="prod-name"><span>${esc(x.name)}</span></td><td class="num">${x.q}</td><td class="num">${x.sold}</td><td class="num ${x.rate > .15 ? 'delta down' : ''}">${pct(x.rate)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Không có hàng hoàn</td></tr>'}</tbody></table></div></div>
      <div class="card flush"><div class="card-h" style="padding:14px 16px 0"><h3>Theo kênh / shop</h3></div><div class="table-wrap"><table class="tbl static"><thead><tr><th>Kênh</th><th class="num">Đơn</th><th class="num">Hoàn</th><th class="num">Hủy</th><th class="num">Tỷ lệ hủy + hoàn</th></tr></thead><tbody>
        ${chRows.map(x => `<tr><td><b>${esc(x.k)}</b></td><td class="num">${x.n}</td><td class="num">${x.ret}</td><td class="num">${x.can}</td><td class="num">${pct(x.n ? (x.ret + x.can) / x.n : 0)}</td></tr>`).join('')}</tbody></table></div></div>
    </div>
    <div class="card flush"><div class="card-h" style="padding:14px 16px 0"><h3>Danh sách đơn hoàn & hủy</h3></div><div class="table-wrap"><table class="tbl"><thead><tr><th>Mã đơn</th><th>Ngày</th><th>Kênh</th><th>Trạng thái</th><th>Lý do</th><th class="num">Giá trị</th></tr></thead><tbody>
      ${[...ret, ...can].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100).map(o => `<tr data-action="viewOrder" data-id="${o.id}"><td><b>${esc(o.id)}</b></td><td>${fmtDay(dayOf(o.createdAt))}</td><td>${esc(channelLabel(o))}</td>
        <td>${badge(o.status)}</td><td class="muted">${esc(reasonOf(o, o.status))}</td><td class="num">${money(orderTotal(o))}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Không có đơn hoàn / hủy trong kỳ</td></tr>'}
    </tbody></table></div></div>`;
}

Object.assign(VIEWS, {
  inventory: { title: 'Kho vận', render: renderInventory },
  shipping: { title: 'Vận chuyển', render: renderShipping },
  returns: { title: 'Hoàn hàng & hủy đơn', render: renderReturns },
});
Object.assign(ACTIONS, {
  invFilter: d => { ui.invFilter = d.f; rerender(); },
  invCount: () => invCountModal(),
  invReceive: () => invReceiveModal(),
  invMoves: () => invMovesModal(),
  invDelMove: d => { if (!confirm('Xóa dòng nhập / điều chỉnh này?')) return; inv().moves = inv().moves.filter(m => m.id !== d.id); save(); closeModal(); rerender(); invMovesModal(); },
  setShipPeriod: d => { ui.shipPeriod = d.p; rerender(); },
  setRetPeriod: d => { ui.retPeriod = d.p; rerender(); },
});
