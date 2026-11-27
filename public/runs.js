import { showToast } from './toast.js';

const rowsEl = document.getElementById('rows');
const table = document.getElementById('runs-table');
const loadingEl = document.getElementById('loading-skeleton');
const errorEl = document.getElementById('error');
const emptyStateEl = document.getElementById('empty-state');

async function load() {
  try {
    const response = await fetch('/api/runs');
    const summaries = await response.json();
    if (!response.ok) throw new Error(summaries.error ?? `Request failed (${response.status})`);

    loadingEl.hidden = true;

    if (summaries.length === 0) {
      emptyStateEl.hidden = false;
      emptyStateEl.textContent = 'No runs yet — go to Search and run one.';
      return;
    }

    table.hidden = false;
    for (const summary of summaries) {
      rowsEl.appendChild(buildRow(summary));
    }

    // The most recent run (first row) is worth seeing without an extra
    // click — this page exists to answer "what did my last run do".
    const firstRow = rowsEl.querySelector('tr');
    firstRow?.click();
  } catch (error) {
    loadingEl.hidden = true;
    errorEl.hidden = false;
    errorEl.textContent = `Could not load runs: ${error.message}`;
    showToast(error.message, 'error');
  }
}

function buildRow(summary) {
  const tr = document.createElement('tr');
  tr.className = 'run-row';
  tr.tabIndex = 0;

  tr.appendChild(textCell(summary.niche));
  tr.appendChild(textCell(summary.location));
  tr.appendChild(textCell(formatDate(summary.startedAt)));
  tr.appendChild(textCell(String(summary.pagesRead)));
  tr.appendChild(textCell(String(summary.rolesFound)));
  tr.appendChild(textCell(String(summary.rolesDroppedCount)));

  const toggle = () => toggleDetail(tr, summary.runId);
  tr.addEventListener('click', toggle);
  tr.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  });

  return tr;
}

async function toggleDetail(row, runId) {
  const existing = row.nextElementSibling;
  if (existing && existing.classList.contains('run-detail')) {
    existing.remove();
    return;
  }

  const detailRow = document.createElement('tr');
  detailRow.className = 'run-detail';
  const cell = document.createElement('td');
  cell.colSpan = 6;
  const inner = document.createElement('div');
  inner.className = 'run-detail-inner';
  inner.textContent = 'Loading…';
  cell.appendChild(inner);
  detailRow.appendChild(cell);
  row.after(detailRow);

  try {
    const response = await fetch(`/api/runs/${runId}`);
    const detail = await response.json();
    if (!response.ok) throw new Error(detail.error ?? `Request failed (${response.status})`);
    inner.replaceChildren(buildDetail(detail));
  } catch (error) {
    inner.textContent = `Could not load run detail: ${error.message}`;
  }
}

function buildDetail(detail) {
  const fragment = document.createDocumentFragment();

  const queriesHeading = document.createElement('h3');
  queriesHeading.textContent = `Queries (${detail.queries.length})`;
  const queriesList = document.createElement('ul');
  for (const query of detail.queries) {
    const li = document.createElement('li');
    li.textContent = query;
    queriesList.appendChild(li);
  }
  fragment.append(queriesHeading, queriesList);

  const skippedHeading = document.createElement('h3');
  skippedHeading.textContent = `Pages skipped (${detail.pagesSkipped.length})`;
  fragment.appendChild(skippedHeading);
  if (detail.pagesSkipped.length === 0) {
    fragment.appendChild(muted('None — every candidate page was read.'));
  } else {
    const list = document.createElement('ul');
    for (const page of detail.pagesSkipped) {
      const li = document.createElement('li');
      li.textContent = `${page.url} — ${page.reason}`;
      list.appendChild(li);
    }
    fragment.appendChild(list);
  }

  const droppedHeading = document.createElement('h3');
  droppedHeading.textContent = `Roles dropped (${detail.rolesDropped.length})`;
  fragment.appendChild(droppedHeading);
  if (detail.rolesDropped.length === 0) {
    fragment.appendChild(muted('None — everything the AI extracted passed validation.'));
  } else {
    const list = document.createElement('ul');
    for (const dropped of detail.rolesDropped) {
      const li = document.createElement('li');
      li.textContent = dropped.reason;
      list.appendChild(li);
    }
    fragment.appendChild(list);
  }

  return fragment;
}

function muted(text) {
  const p = document.createElement('p');
  p.className = 'muted';
  p.textContent = text;
  return p;
}

function textCell(text) {
  const cell = document.createElement('td');
  cell.textContent = text;
  return cell;
}

function formatDate(iso) {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 19);
}

load();
