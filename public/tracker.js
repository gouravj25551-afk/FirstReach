import { sortRows, statusBadge } from './ui-utils.js';
import { showToast } from './toast.js';

const rowsEl = document.getElementById('rows');
const capEl = document.getElementById('cap');
const table = rowsEl.closest('table');

let allRows = [];
let sortState = { key: null, direction: 'asc' };
let hasLoadedOnce = false;

async function load() {
  if (!hasLoadedOnce) {
    showLoadingSkeleton();
  }
  try {
    const response = await fetch('/api/tracker');
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error ?? `Request failed (${response.status})`);
    }
    hasLoadedOnce = true;

    capEl.replaceChildren();
    const capBadge = document.createElement('span');
    capBadge.className =
      data.capUsedToday >= data.capLimit ? 'badge badge-warning' : 'badge badge-info';
    capBadge.textContent = `${data.capUsedToday}/${data.capLimit} sent today`;
    capEl.appendChild(capBadge);

    allRows = data.rows;
    renderRows();
  } catch (error) {
    hasLoadedOnce = true;
    renderLoadError(error.message);
    showToast(error.message, 'error');
  }
}

function showLoadingSkeleton() {
  rowsEl.replaceChildren();
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  cell.colSpan = 8;
  const bar = document.createElement('div');
  bar.className = 'skeleton';
  bar.style.height = '1.25rem';
  cell.appendChild(bar);
  row.appendChild(cell);
  rowsEl.appendChild(row);
}

function renderLoadError(message) {
  rowsEl.replaceChildren();
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  cell.colSpan = 8;
  const panel = document.createElement('div');
  panel.className = 'error-panel';
  panel.setAttribute('role', 'alert');
  panel.textContent = `Could not load the tracker: ${message}`;
  cell.appendChild(panel);
  row.appendChild(cell);
  rowsEl.appendChild(row);
}

function renderRows() {
  rowsEl.replaceChildren();

  if (allRows.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 8;
    cell.className = 'muted';
    cell.textContent = 'No companies yet — draft and send something first.';
    row.appendChild(cell);
    rowsEl.appendChild(row);
    return;
  }

  const rows = sortState.key ? sortRows(allRows, sortState.key, sortState.direction) : allRows;
  for (const row of rows) {
    rowsEl.appendChild(buildRow(row));
  }
}

function setUpSorting() {
  const headers = table.querySelectorAll('th[data-sort-key]');
  for (const header of headers) {
    header.setAttribute('tabindex', '0');
    header.setAttribute('role', 'button');
    const key = header.dataset.sortKey;
    const activate = () => {
      sortState =
        sortState.key === key
          ? { key, direction: sortState.direction === 'asc' ? 'desc' : 'asc' }
          : { key, direction: 'asc' };
      updateSortIndicators(headers);
      renderRows();
    };
    header.addEventListener('click', activate);
    header.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate();
      }
    });
  }
}

function updateSortIndicators(headers) {
  for (const header of headers) {
    header.setAttribute('aria-sort', 'none');
    const indicator = header.querySelector('.sort-indicator');
    if (indicator) indicator.textContent = '';
  }
  if (!sortState.key) return;
  const active = table.querySelector(`th[data-sort-key="${sortState.key}"]`);
  if (!active) return;
  active.setAttribute('aria-sort', sortState.direction === 'asc' ? 'ascending' : 'descending');
  const indicator = active.querySelector('.sort-indicator');
  if (indicator) indicator.textContent = sortState.direction === 'asc' ? ' ▲' : ' ▼';
}

function buildRow(row) {
  const tr = document.createElement('tr');

  tr.appendChild(textCell(row.companyName));
  tr.appendChild(textCell(row.roleTitle));

  const statusCell = document.createElement('td');
  const { label, className } = statusBadge(row.status);
  const badge = document.createElement('span');
  badge.className = `badge ${className}`;
  badge.textContent = label;
  statusCell.appendChild(badge);
  tr.appendChild(statusCell);

  tr.appendChild(textCell(row.recipientEmail ?? '—'));
  tr.appendChild(textCell(formatDate(row.sentAt)));
  tr.appendChild(textCell(formatDate(row.repliedAt)));
  tr.appendChild(textCell(row.hasFollowUp ? 'yes' : 'no'));

  const actionsCell = document.createElement('td');
  if (row.status === 'sent' && row.recipientEmail) {
    const markRepliedBtn = document.createElement('button');
    markRepliedBtn.textContent = 'Mark replied';
    markRepliedBtn.addEventListener('click', async () => {
      try {
        const response = await fetch(`/api/drafts/${row.draftId}/mark-replied`, {
          method: 'POST',
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
        showToast('Marked as replied.', 'success');
        await load();
      } catch (error) {
        showToast(error.message, 'error');
      }
    });
    actionsCell.appendChild(markRepliedBtn);
  }
  if (row.recipientEmail && row.status !== 'opted_out') {
    const optOutBtn = document.createElement('button');
    optOutBtn.className = 'btn-danger';
    optOutBtn.textContent = 'Mark opted out';
    optOutBtn.style.marginLeft = '0.3rem';
    optOutBtn.addEventListener('click', async () => {
      try {
        const response = await fetch('/api/opt-outs', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: row.recipientEmail, reason: 'manual (tracker)' }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
        showToast('Marked as opted out.', 'success');
        await load();
      } catch (error) {
        showToast(error.message, 'error');
      }
    });
    actionsCell.appendChild(optOutBtn);
  }
  tr.appendChild(actionsCell);

  return tr;
}

function textCell(text) {
  const cell = document.createElement('td');
  cell.textContent = text;
  return cell;
}

function formatDate(iso) {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

setUpSorting();
load();
