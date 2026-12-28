const state = {
  token: localStorage.getItem('soa_jwt_token') || '',
  userName: localStorage.getItem('soa_user_name') || '',
  products: [],
  cart: [],
  reportedOrderIds: new Set(),
};

const formatVND = (n) => `${Number(n || 0).toLocaleString('vi-VN')} ₫`;

function authHeaders() {
  return state.token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` }
    : { 'Content-Type': 'application/json' };
}

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast ${type}`;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.add('hidden'), 4500);
}

function updateAuthUI() {
  const pill = document.getElementById('user-pill');
  const btnLogout = document.getElementById('btn-logout');
  const tokenBox = document.getElementById('token-box');
  const tokenPreview = document.getElementById('token-preview');

  if (state.token) {
    pill.textContent = `JWT: ${state.userName || 'user'}`;
    pill.classList.remove('hidden');
    btnLogout.classList.remove('hidden');
    tokenPreview.textContent = `${state.token.slice(0, 68)}...`;
    tokenBox.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
    btnLogout.classList.add('hidden');
    tokenBox.classList.add('hidden');
  }
}

function renderSteps(containerId, steps) {
  const el = document.getElementById(containerId);
  if (!Array.isArray(steps) || steps.length === 0) {
    el.innerHTML = '<p class="empty-text">Không có nhật ký bước gọi API.</p>';
    return;
  }
  el.innerHTML = steps
    .map(
      (s, idx) => `
      <div class="trace-item">
        <div>
          <strong>#${idx + 1} [${s.service}]</strong> ${s.step}<br />
          <code>${s.method} ${s.url}</code>
          ${s.summary ? `<div style="color:#475569;margin-top:2px">→ ${s.summary}</div>` : ''}
        </div>
        <div>
          <span class="badge ${s.status < 400 ? 'badge-up' : 'badge-down'}">HTTP ${s.status}</span>
          <span style="margin-left:6px;color:#64748b">${s.durationMs}ms</span>
        </div>
      </div>`,
    )
    .join('');
}

// ============================================================================
// TAB SWITCHING
// ============================================================================
function switchTab(tab) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tab}`);
  });

  if (tab === 'auth') loadHealth();
  if (tab === 'shop') loadProducts();
  if (tab === 'orders') loadOrders();
  if (tab === 'reports') loadReports();
  if (tab === 'history') loadHistory();
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ============================================================================
// TAB 0: JWT AUTH & HEALTH
// ============================================================================
async function loadHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    const list = document.getElementById('health-list');

    list.innerHTML = (data.services || [])
      .map(
        (s) => `
        <div class="health-item">
          <div class="health-item-top">
            <strong>${s.name}</strong>
            <span class="badge ${s.online ? 'badge-up' : 'badge-down'}">${s.online ? 'ONLINE' : 'OFFLINE'}</span>
          </div>
          <div style="font-size:0.8rem;color:#475569">
            Cổng: <code>${s.port}</code> ${s.responseTimeMs !== undefined ? `• ${s.responseTimeMs}ms` : ''}<br />
            Circuit Breaker: <strong>${s.circuitBreaker.state}</strong> (Calls: ${s.circuitBreaker.totalCalls}, Errors: ${s.circuitBreaker.totalFailures})<br />
            <a href="${s.swaggerUrl}" target="_blank" rel="noopener">Swagger :${s.port} →</a>
          </div>
        </div>`,
      )
      .join('');
  } catch (err) {
    showToast(`Không thể kiểm tra sức khỏe hệ thống: ${err.message}`, 'error');
  }
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const userName = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Đăng nhập thất bại');

    state.token = data.access_token;
    state.userName = userName;
    localStorage.setItem('soa_jwt_token', state.token);
    localStorage.setItem('soa_user_name', state.userName);
    updateAuthUI();
    showToast(`Đăng nhập thành công với tài khoản "${userName}"! Đã lưu JWT token.`, 'success');
    loadHealth();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('btn-test-no-token').addEventListener('click', async () => {
  const res = await fetch('/workflow/products');
  const data = await res.json();
  showToast(`Kiểm thử không token → HTTP ${res.status}: ${data.message}`, res.status === 401 ? 'success' : 'error');
});

document.getElementById('btn-logout').addEventListener('click', () => {
  state.token = '';
  state.userName = '';
  localStorage.removeItem('soa_jwt_token');
  localStorage.removeItem('soa_user_name');
  updateAuthUI();
  showToast('Đã đăng xuất và xóa JWT token.', 'success');
});

document.getElementById('btn-refresh-health').addEventListener('click', loadHealth);

// ============================================================================
// TAB 1: PRODUCTS & CHECKOUT
// ============================================================================
async function loadProducts() {
  if (!state.token) {
    document.getElementById('product-grid').innerHTML =
      '<p class="empty-text">Vui lòng đăng nhập JWT ở Tab 0 trước khi gọi API sản phẩm.</p>';
    return;
  }

  const search = document.getElementById('search-input').value.trim();
  const category = document.getElementById('category-select').value;
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (category) params.set('category', category);

  try {
    const res = await fetch(`/workflow/products?${params.toString()}`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Không thể tải danh sách sản phẩm');

    state.products = data;
    const select = document.getElementById('category-select');
    if (select.options.length <= 1) {
      [...new Set(data.map((p) => p.category).filter(Boolean))].forEach((cat) => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        select.appendChild(opt);
      });
    }

    const grid = document.getElementById('product-grid');
    grid.innerHTML = data
      .map(
        (p) => `
        <div class="product-card">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="product-category">${p.category}</span>
              <span class="badge badge-${p.stockStatus}">${p.stockStatus === 'in_stock' ? 'Còn hàng' : p.stockStatus === 'low_stock' ? 'Sắp hết' : 'Hết hàng'}</span>
            </div>
            <h3>${p.name}</h3>
            <p class="product-desc">${p.description || ''}</p>
          </div>
          <div>
            <div class="product-meta">
              <span class="product-price">${formatVND(p.price)}</span>
              <span class="product-stock">Kho: <strong>${p.quantity}</strong></span>
            </div>
            <button class="btn btn-primary full-width" style="margin-top:8px" ${p.quantity <= 0 ? 'disabled' : ''} onclick="addToCart(${p.id})">
              + Thêm vào giỏ hàng
            </button>
          </div>
        </div>`,
      )
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

window.addToCart = function addToCart(productId) {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return;
  const existing = state.cart.find((c) => c.product_id === productId);
  if (existing) {
    if (existing.quantity >= product.quantity) {
      showToast(`Vượt quá tồn kho (${product.quantity})`, 'error');
      return;
    }
    existing.quantity += 1;
  } else {
    state.cart.push({
      product_id: product.id,
      name: product.name,
      price: product.price,
      stock: product.quantity,
      quantity: 1,
    });
  }
  renderCart();
};

window.changeCartQty = function changeCartQty(productId, delta) {
  const idx = state.cart.findIndex((c) => c.product_id === productId);
  if (idx === -1) return;
  const next = state.cart[idx].quantity + delta;
  if (next <= 0) state.cart.splice(idx, 1);
  else if (next <= state.cart[idx].stock) state.cart[idx].quantity = next;
  renderCart();
};

function renderCart() {
  const container = document.getElementById('cart-items');
  const totalEl = document.getElementById('cart-total');

  if (state.cart.length === 0) {
    container.innerHTML = '<p class="empty-text">Chưa có sản phẩm trong giỏ hàng.</p>';
    totalEl.textContent = '0 ₫';
    return;
  }

  let total = 0;
  container.innerHTML = state.cart
    .map((item) => {
      const sub = item.price * item.quantity;
      total += sub;
      return `
        <div class="cart-item">
          <div>
            <strong>${item.name}</strong><br />
            <span style="color:#64748b">${formatVND(item.price)} × ${item.quantity} = ${formatVND(sub)}</span>
          </div>
          <div class="qty-controls">
            <button class="btn btn-secondary btn-sm" onclick="changeCartQty(${item.product_id}, -1)">-</button>
            <span>${item.quantity}</span>
            <button class="btn btn-secondary btn-sm" onclick="changeCartQty(${item.product_id}, 1)">+</button>
          </div>
        </div>`;
    })
    .join('');
  totalEl.textContent = formatVND(total);
}

async function submitCheckout(endpoint, title) {
  if (!state.token) {
    showToast('Vui lòng đăng nhập JWT trước khi đặt hàng', 'error');
    return;
  }
  if (state.cart.length === 0) {
    showToast('Giỏ hàng đang trống', 'error');
    return;
  }

  const payload = {
    customer_name: document.getElementById('customer-name').value.trim(),
    customer_email: document.getElementById('customer-email').value.trim(),
    payment_method: document.getElementById('payment-method').value,
    shipping_provider: document.getElementById('shipping-provider').value,
    items: state.cart.map((c) => ({ product_id: c.product_id, quantity: c.quantity })),
  };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Thao tác thất bại');

    document.getElementById('live-trace-title').textContent = title;
    document.getElementById('live-trace-count').textContent = `${(data.steps || []).length} bước HTTP SOA`;
    renderSteps('live-trace-list', data.steps);
    document.getElementById('live-trace-box').classList.remove('hidden');

    showToast(data.message, 'success');
    state.cart = [];
    renderCart();
    await loadProducts();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.getElementById('checkout-form').addEventListener('submit', (e) => {
  e.preventDefault();
  submitCheckout('/workflow/orders', 'Live SOA Trace — Bước 2: Tạo đơn hàng, order_items & trừ tồn kho');
});

document.getElementById('btn-full-purchase').addEventListener('click', () => {
  submitCheckout('/workflow/purchase', 'Live SOA Trace — Quy trình trọn gói 1-Click (Bước 1 → 4)');
});

document.getElementById('search-input').addEventListener('input', loadProducts);
document.getElementById('category-select').addEventListener('change', loadProducts);
document.getElementById('btn-refresh-products').addEventListener('click', loadProducts);

// ============================================================================
// TAB 2: ORDERS
// ============================================================================
async function loadOrders() {
  if (!state.token) return;
  const status = document.getElementById('order-status-filter').value;
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';

  try {
    const [ordersRes, summaryRes] = await Promise.all([
      fetch(`/workflow/orders${qs}`, { headers: authHeaders() }),
      fetch('/workflow/reports/summary', { headers: authHeaders() }),
    ]);
    const orders = await ordersRes.json();
    const summary = summaryRes.ok ? await summaryRes.json() : { reportedOrderIds: [] };
    state.reportedOrderIds = new Set(summary.reportedOrderIds || []);

    const tbody = document.getElementById('orders-tbody');
    if (!orders.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-text">Chưa có đơn hàng nào.</td></tr>';
      return;
    }

    tbody.innerHTML = orders
      .map((o) => {
        const itemsHtml = (o.items || [])
          .map((i) => `<div>• ${i.product_name || `SP #${i.product_id}`} (×${i.quantity} — ${formatVND(i.unit_price)})</div>`)
          .join('');
        const isReported = state.reportedOrderIds.has(o.id);

        return `
          <tr>
            <td><strong>#${o.id}</strong><br /><small style="color:#64748b">${o.created_at}</small></td>
            <td><strong>${o.customer_name}</strong><br /><small>${o.customer_email}</small></td>
            <td>${itemsHtml || '<em>Trống</em>'}</td>
            <td><strong>${formatVND(o.total_amount)}</strong></td>
            <td>
              <span class="badge badge-${o.status}">${o.status}</span>
              ${isReported ? '<br /><span class="badge badge-reported" style="margin-top:4px">đã báo cáo</span>' : ''}
            </td>
            <td>
              <div class="btn-row">
                ${o.status === 'pending' ? `<button class="btn btn-primary btn-sm" onclick="setOrderStatus(${o.id}, 'completed')">Bước 3: Hoàn tất</button>` : ''}
                ${o.status === 'pending' ? `<button class="btn btn-danger btn-sm" onclick="setOrderStatus(${o.id}, 'cancelled')">Hủy & Hoàn kho</button>` : ''}
                ${o.status === 'completed' && !isReported ? `<button class="btn btn-success btn-sm" onclick="createOrderReport(${o.id})">Bước 4: Tạo báo cáo</button>` : ''}
              </div>
            </td>
          </tr>`;
      })
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

window.setOrderStatus = async function setOrderStatus(orderId, status) {
  try {
    const res = await fetch(`/workflow/orders/${orderId}/status`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Cập nhật thất bại');

    renderSteps('order-trace-list', data.steps);
    document.getElementById('order-trace-box').classList.remove('hidden');
    showToast(data.message, 'success');
    loadOrders();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.createOrderReport = async function createOrderReport(orderId) {
  try {
    const res = await fetch(`/workflow/orders/${orderId}/reports`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Tạo báo cáo thất bại');

    renderSteps('order-trace-list', data.steps);
    document.getElementById('order-trace-box').classList.remove('hidden');
    showToast(data.message, 'success');
    loadOrders();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

document.getElementById('order-status-filter').addEventListener('change', loadOrders);
document.getElementById('btn-refresh-orders').addEventListener('click', loadOrders);

// ============================================================================
// TAB 3: REPORTS & CHARTS
// ============================================================================
async function loadReports() {
  if (!state.token) return;
  try {
    const [sumRes, ordRepRes, prodRepRes] = await Promise.all([
      fetch('/workflow/reports/summary', { headers: authHeaders() }),
      fetch('/workflow/reports/orders', { headers: authHeaders() }),
      fetch('/workflow/reports/products', { headers: authHeaders() }),
    ]);
    const summary = await sumRes.json();
    const orderReports = await ordRepRes.json();
    const productReports = await prodRepRes.json();

    const ov = summary.overview || {};
    document.getElementById('kpi-reported-orders').textContent = ov.reportedOrders || 0;
    document.getElementById('kpi-units-sold').textContent = ov.totalUnitsSold || 0;
    document.getElementById('kpi-revenue').textContent = formatVND(ov.totalRevenue || 0);
    document.getElementById('kpi-cost').textContent = formatVND(ov.totalCost || 0);
    document.getElementById('kpi-profit').textContent = formatVND(ov.totalProfit || 0);
    document.getElementById('kpi-margin').textContent = `${ov.profitMarginPercent || 0}%`;

    // Vẽ biểu đồ ngang doanh thu / giá vốn / lợi nhuận theo sản phẩm
    const top = summary.topProducts || [];
    const chartEl = document.getElementById('product-chart');
    if (top.length === 0) {
      chartEl.innerHTML = '<p class="empty-text">Chưa có dữ liệu biểu đồ bán hàng.</p>';
    } else {
      const maxRev = Math.max(...top.map((p) => Number(p.total_revenue || 0)), 1);
      chartEl.innerHTML = top
        .map((p) => {
          const revPct = Math.round((Number(p.total_revenue) / maxRev) * 100);
          const costPct = Math.round((Number(p.total_cost) / maxRev) * 100);
          const profitPct = Math.round((Number(p.total_profit) / maxRev) * 100);
          return `
            <div class="chart-row">
              <div class="chart-row-head">
                <strong>${p.product_name || `SP #${p.product_id}`} (SL: ${p.total_sold})</strong>
                <span>DT: <strong>${formatVND(p.total_revenue)}</strong> • Vốn: ${formatVND(p.total_cost)} • LN: <strong class="text-green">${formatVND(p.total_profit)}</strong></span>
              </div>
              <div class="chart-bars">
                <div class="bar-track"><div class="bar-fill bar-revenue" style="width:${revPct}%"></div></div>
                <div class="bar-track"><div class="bar-fill bar-cost" style="width:${costPct}%"></div></div>
                <div class="bar-track"><div class="bar-fill bar-profit" style="width:${profitPct}%"></div></div>
              </div>
            </div>`;
        })
        .join('');
    }

    const orderTbody = document.getElementById('order-reports-tbody');
    orderTbody.innerHTML = (orderReports.data || []).length
      ? orderReports.data
          .map(
            (r) => `
            <tr>
              <td>#${r.id}</td>
              <td>Đơn #${r.order_id}</td>
              <td>${r.customer_name || '—'}</td>
              <td>${r.total_items}</td>
              <td>${formatVND(r.total_revenue)}</td>
              <td class="text-green"><strong>${formatVND(r.total_profit)}</strong></td>
              <td><button class="btn btn-secondary btn-sm" onclick="viewReportDetail('orders', ${r.id})">Xem</button></td>
            </tr>`,
          )
          .join('')
      : '<tr><td colspan="7" class="empty-text">Chưa có báo cáo đơn hàng.</td></tr>';

    const prodTbody = document.getElementById('product-reports-tbody');
    prodTbody.innerHTML = (productReports.by_product || []).length
      ? productReports.by_product
          .map(
            (p) => `
            <tr>
              <td>#${p.product_id}</td>
              <td>${p.product_name || `SP #${p.product_id}`}</td>
              <td><strong>${p.total_sold}</strong></td>
              <td>${formatVND(p.total_revenue)}</td>
              <td class="text-green"><strong>${formatVND(p.total_profit)}</strong></td>
              <td><button class="btn btn-secondary btn-sm" onclick="viewReportDetail('products', ${p.product_id})">Xem</button></td>
            </tr>`,
          )
          .join('')
      : '<tr><td colspan="6" class="empty-text">Chưa có báo cáo sản phẩm.</td></tr>';
  } catch (err) {
    showToast(err.message, 'error');
  }
}

window.viewReportDetail = async function viewReportDetail(type, id) {
  const url =
    type === 'products'
      ? `/workflow/reports/products/${id}?by=product_id`
      : `/workflow/reports/orders/${id}`;
  const res = await fetch(url, { headers: authHeaders() });
  const data = await res.json();
  document.getElementById('report-detail-title').textContent =
    type === 'orders'
      ? `Chi tiết báo cáo đơn hàng (GET /workflow/reports/orders/${id})`
      : `Chi tiết báo cáo sản phẩm (GET /workflow/reports/products/${id})`;
  document.getElementById('report-detail-json').textContent = JSON.stringify(data, null, 2);
  document.getElementById('report-detail-box').classList.remove('hidden');
};

document.getElementById('btn-close-detail').addEventListener('click', () => {
  document.getElementById('report-detail-box').classList.add('hidden');
});
document.getElementById('btn-refresh-reports').addEventListener('click', loadReports);

// ============================================================================
// TAB 4: WORKFLOW_DB HISTORY
// ============================================================================
async function loadHistory() {
  if (!state.token) return;
  const res = await fetch('/workflow/history', { headers: authHeaders() });
  const rows = await res.json();
  const tbody = document.getElementById('history-tbody');

  if (!Array.isArray(rows) || rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-text">Chưa có bản ghi nào trong workflow_db.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td>#${r.id}</td>
        <td>Đơn #${r.orderId || '—'}</td>
        <td>${r.orderReportId ? `BC #${r.orderReportId}` : '—'}</td>
        <td><strong>${r.customerName}</strong><br /><small>${r.customerEmail}</small></td>
        <td><small>${r.paymentMethod || '—'}<br />${r.shippingProvider || '—'}</small></td>
        <td><strong>${formatVND(r.totalAmount)}</strong></td>
        <td><span class="badge badge-${r.status}">${r.status}</span></td>
        <td>${(r.stepsLog || []).length} bước</td>
        <td><button class="btn btn-secondary btn-sm" onclick="viewHistoryDetail(${r.id})">Chi tiết</button></td>
      </tr>`,
    )
    .join('');
}

window.viewHistoryDetail = async function viewHistoryDetail(id) {
  const res = await fetch(`/workflow/history/${id}`, { headers: authHeaders() });
  const rec = await res.json();
  document.getElementById('history-detail-title').textContent =
    `Chi tiết workflow_executions #${rec.id} (Đơn #${rec.orderId} — ${rec.status})`;
  renderSteps('history-detail-steps', rec.stepsLog || []);
  document.getElementById('history-detail-box').classList.remove('hidden');
};

document.getElementById('btn-close-history-detail').addEventListener('click', () => {
  document.getElementById('history-detail-box').classList.add('hidden');
});
document.getElementById('btn-refresh-history').addEventListener('click', loadHistory);

// Khởi chạy ban đầu
updateAuthUI();
loadHealth();
