const rowsEl = document.getElementById('rows');
const capEl = document.getElementById('cap');

async function load() {
  const data = await fetch('/api/tracker').then((r) => r.json());
  capEl.textContent = `Today's cap: ${data.capUsedToday}/${data.capLimit} used.`;

  rowsEl.replaceChildren();
  if (data.rows.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 8;
    cell.className = 'muted';
    cell.textContent = 'No companies yet — draft and send something first.';
    row.appendChild(cell);
    rowsEl.appendChild(row);
    return;
  }

  for (const row of data.rows) {
    rowsEl.appendChild(buildRow(row));
  }
}

function buildRow(row) {
  const tr = document.createElement('tr');

  tr.appendChild(textCell(row.companyName));
  tr.appendChild(textCell(row.roleTitle));

  const statusCell = document.createElement('td');
  const badge = document.createElement('span');
  badge.className = `status status-${row.status}`;
  badge.textContent = row.status.replace('_', ' ');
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
      await fetch(`/api/drafts/${row.draftId}/mark-replied`, { method: 'POST' });
      await load();
    });
    actionsCell.appendChild(markRepliedBtn);
  }
  if (row.recipientEmail && row.status !== 'opted_out') {
    const optOutBtn = document.createElement('button');
    optOutBtn.textContent = 'Mark opted out';
    optOutBtn.style.marginLeft = '0.3rem';
    optOutBtn.addEventListener('click', async () => {
      await fetch('/api/opt-outs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: row.recipientEmail, reason: 'manual (tracker)' }),
      });
      await load();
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

load();
