const form = document.getElementById('search-form');
const statusEl = document.getElementById('status');
const errorEl = document.getElementById('error');
const table = document.getElementById('results');
const tbody = table.querySelector('tbody');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.textContent = '';
  statusEl.textContent =
    'Running the pipeline — this can take a while, especially with the claude-code provider...';
  table.hidden = true;
  tbody.replaceChildren();

  const niche = document.getElementById('niche').value.trim();
  const location = document.getElementById('location').value.trim();

  try {
    const response = await fetch('/api/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ niche, location }),
    });
    const body = await response.json();

    if (!response.ok) {
      throw new Error(body.error ?? `Request failed with status ${response.status}`);
    }

    renderResults(body);
  } catch (error) {
    errorEl.textContent = error.message;
    statusEl.textContent = '';
  }
});

function renderResults(result) {
  const roleCount = result.roles.length;
  statusEl.textContent =
    `Found ${roleCount} role${roleCount === 1 ? '' : 's'} ` +
    `(${result.droppedRoleCount} dropped for missing/invalid data, ` +
    `${result.skippedPages.length} pages skipped). ` +
    `Queries used: ${result.queries.join(', ')}.`;

  if (roleCount === 0) {
    table.hidden = true;
    return;
  }

  for (const role of result.roles) {
    tbody.appendChild(buildRow(role));
  }
  table.hidden = false;
}

function buildRow(role) {
  const row = document.createElement('tr');

  row.appendChild(textCell(role.companyName));

  const titleCell = document.createElement('td');
  titleCell.appendChild(document.createTextNode(role.title));
  if (role.manualApply) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'apply manually';
    titleCell.appendChild(tag);
  }
  row.appendChild(titleCell);

  row.appendChild(textCell(role.location ?? '—'));
  row.appendChild(linkCell(role.applyUrl, 'Apply'));
  row.appendChild(linkCell(role.sourceUrl, 'Source'));
  row.appendChild(draftCell(role));

  return row;
}

function draftCell(role) {
  const cell = document.createElement('td');
  const button = document.createElement('button');
  button.textContent = 'Draft';
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Drafting…';
    try {
      const response = await fetch('/api/drafts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId: role.id }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
      button.textContent = 'Drafted ✓';
      const link = document.createElement('a');
      link.href = '/approvals.html';
      link.textContent = 'review in approval queue';
      link.style.marginLeft = '0.5rem';
      cell.appendChild(link);
    } catch (error) {
      button.disabled = false;
      button.textContent = 'Draft';
      errorEl.textContent = error.message;
    }
  });
  cell.appendChild(button);
  return cell;
}

function textCell(text) {
  const cell = document.createElement('td');
  cell.textContent = text;
  return cell;
}

function linkCell(url, label) {
  const cell = document.createElement('td');
  const link = document.createElement('a');
  link.href = url;
  link.textContent = label;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  cell.appendChild(link);
  return cell;
}
