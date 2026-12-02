const VIEWS = [
  ['pending', 'Needs review'],
  ['active', 'Accepted & ready'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
  ['declined', 'Declined'],
  ['all', 'All requests']
];
const STATUSES = {
  pending: 'Awaiting review', accepted: 'Accepted', ready: 'Ready',
  completed: 'Completed', declined: 'Declined', cancelled: 'Cancelled'
};
const TRANSITIONS = {
  pending: ['accepted', 'declined'],
  accepted: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled']
};
const ACTION_LABELS = {
  accepted: 'Accept request', declined: 'Decline request', ready: 'Mark ready',
  completed: 'Mark completed', cancelled: 'Cancel order'
};
const ACTION_HELP = {
  accepted: 'Items stay reserved.',
  completed: 'Items will be deducted from stock.',
  declined: 'Reserved items will return to available stock.',
  cancelled: 'Reserved items will return to available stock.'
};

function deliveryPinLink(location) {
  if (!Number.isFinite(location?.lat) || Math.abs(location.lat) > 90 ||
      !Number.isFinite(location?.lng) || Math.abs(location.lng) > 180) return '';
  return `<br><a href="https://www.google.com/maps/search/?api=1&amp;query=${location.lat},${location.lng}" target="_blank" rel="noopener noreferrer">Open delivery pin in Google Maps</a>`;
}

export function createOrderingUI(ui) {
  const {getState, commit, openModal, bindForm, formFooter, toast, money, esc, icon} = ui;
  const $ = selector => document.querySelector(selector);
  const orders = () => getState().orders || [];
  const date = new Intl.DateTimeFormat('en-PH', {dateStyle:'medium', timeStyle:'short'});
  let filter = 'pending';
  let search = '';

  const inProgress = order => ['accepted', 'ready'].includes(order.status);
  const filtered = view => orders().filter(order => view === 'all' ||
    (view === 'active' ? inProgress(order) : order.status === view));
  const pendingCount = () => filtered('pending').length;
  const countLabel = count => `${count} ${count === 1 ? 'request' : 'requests'}`;
  const matchingOrders = () => {
    const term = search.trim().toLowerCase();
    return filtered(filter).filter(order => [order.reference, order.customer.name]
      .some(value => value.toLowerCase().includes(term)));
  };

  function itemSummary(order) {
    return `<div class="order-items">${order.items.map(item => `
      <div><span>${item.quantity} × ${esc(item.name)}</span><strong>${money(item.lineTotal)}</strong></div>
    `).join('')}<div class="order-total"><span>Product total</span><strong>${money(order.total)}</strong></div></div>`;
  }

  function orderActions(order) {
    const transitions = TRANSITIONS[order.status];
    if (!transitions) return '';
    return `<div class="order-actions">${transitions.map((next, index) => `
      <button class="button ${index === 0 ? 'primary' : 'secondary'}" data-action="order-status"
        data-id="${esc(order.id)}" data-status="${next}" aria-label="${ACTION_LABELS[next]} ${esc(order.reference)}">
        ${ACTION_LABELS[next]}
      </button>`).join('')}</div>`;
  }

  function orderCards(shown) {
    if (!shown.length) {
      if (search.trim()) return '<div class="empty-state"><h2>No matching requests</h2><p>Try another name, reference, or status.</p></div>';
      return `<div class="empty-state"><h2>${filter === 'pending' ? 'No requests need review' : 'No requests in this view'}</h2></div>`;
    }
    return shown.map(order => `<article class="admin-order-card" data-order-id="${esc(order.id)}">
      <div class="order-heading">
        <div><h2>${esc(order.reference)}</h2><time datetime="${esc(order.createdAt)}">${date.format(new Date(order.createdAt))}</time></div>
        <span class="order-status status-${esc(order.status)}">${esc(STATUSES[order.status] || order.status)}</span>
      </div>
      <div class="admin-order-columns">
        <div class="order-customer">
          <h3>${esc(order.customer.name)}</h3>
          <a href="tel:${esc(order.customer.phone.replace(/[^+\d]/g, ''))}">${icon('phone')}${esc(order.customer.phone)}</a>
          <p><strong>${order.customer.fulfillment === 'pickup' ? 'Pickup' : 'Delivery requested'}</strong>
          ${order.customer.address ? `<br>${esc(order.customer.address)}` : ''}${deliveryPinLink(order.customer.location)}</p>
          ${order.customer.notes ? `<p class="customer-notes">${esc(order.customer.notes)}</p>` : ''}
        </div>
        ${itemSummary(order)}
      </div>
      ${order.adminNote ? `<p class="admin-order-note"><strong>Message to customer:</strong> ${esc(order.adminNote)}</p>` : ''}
      ${orderActions(order)}
    </article>`).join('');
  }

  function adminOrders() {
    const shown = matchingOrders();
    return `<section class="order-inbox" aria-label="Order inbox">
      <div class="orders-toolbar">
        <p class="inbox-count" id="orders-count" role="status">${countLabel(shown.length)}</p>
        <div class="order-filters admin-search-tools">
          <label for="order-search">Find an order
            <input id="order-search" type="search" value="${esc(search)}" placeholder="Reference or customer name">
          </label>
          <label for="order-filter">Filter by status
            <select id="order-filter">
              ${VIEWS.map(([value, label]) => `<option value="${value}" ${filter === value ? 'selected' : ''}>${label} (${filtered(value).length})</option>`).join('')}
            </select>
          </label>
        </div>
      </div>
      <div id="orders-list">${orderCards(shown)}</div>
      <details class="order-help"><summary>How orders affect stock</summary><p>Open requests reserve items. Completing an order deducts stock. Declining or cancelling releases it.</p></details>
    </section>`;
  }

  function wireAdmin() {
    function refreshResults() {
      const shown = matchingOrders();
      // Update results without moving focus out of the search or status control.
      $('#orders-list').innerHTML = orderCards(shown);
      $('#orders-count').textContent = countLabel(shown.length);
    }
    $('#order-filter')?.addEventListener('change', event => {
      filter = event.target.value;
      refreshResults();
    });
    $('#order-search')?.addEventListener('input', event => {
      search = event.target.value;
      refreshResults();
    });
  }

  function updateOrder(id, next) {
    const order = orders().find(order => order.id === id);
    if (!order || !TRANSITIONS[order.status]?.includes(next)) return;
    const revision = getState().revision;
    const label = ACTION_LABELS[next];
    const requiresReason = ['declined', 'cancelled'].includes(next);
    openModal(`${label} · ${order.reference}`, `<form>
      ${itemSummary(order)}
      ${ACTION_HELP[next] ? `<p class="modal-description">${ACTION_HELP[next]}</p>` : ''}
      <label>${requiresReason ? 'Reason (visible to the customer)' : 'Message to customer (optional)'}
        <textarea name="note" maxlength="500" rows="3" ${requiresReason ? 'required' : ''}>${requiresReason ? '' : esc(order.adminNote)}</textarea>
      </label>
      ${formFooter(label)}
    </form>`);
    bindForm(async data => {
      await commit({type:'updateOrder', id, status:next, actor:'admin', note:data.get('note') || ''}, revision);
      toast(`${order.reference}: ${STATUSES[next]}.`);
    });
  }

  function handleAction(action, id, element) {
    if (action === 'order-status') updateOrder(id, element.dataset.status);
  }

  return {pendingCount, adminOrders, wireAdmin, handleAction, refresh() {}};
}
