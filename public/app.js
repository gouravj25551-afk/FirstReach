import {
  describeRunError,
  emptyStateMessage,
  signalStatusBadge,
  trustScoreBadge,
} from './ui-utils.js';
import { showToast } from './toast.js';

const form = document.getElementById('search-form');
const submitBtn = form.querySelector('button[type="submit"]');
const statusEl = document.getElementById('status');
const errorEl = document.getElementById('error');
const emptyStateEl = document.getElementById('empty-state');
const loadingEl = document.getElementById('loading-skeleton');
const table = document.getElementById('results');
const tbody = table.querySelector('tbody');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError(errorEl);
  emptyStateEl.hidden = true;
  statusEl.textContent =
    'Searching — this can take a while, especially with the claude-code provider…';
  table.hidden = true;
  tbody.replaceChildren();
  loadingEl.hidden = false;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Searching…';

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
    showError(errorEl, error.message);
  } finally {
    loadingEl.hidden = true;
    submitBtn.disabled = false;
    submitBtn.textContent = 'Search';
  }
});

function renderResults(result) {
  const roleCount = result.roles.length;
  statusEl.textContent =
    `Found ${roleCount} role${roleCount === 1 ? '' : 's'}. ` +
    `Queries used: ${result.queries.join(', ')}.`;

  if (roleCount === 0) {
    table.hidden = true;
    emptyStateEl.hidden = false;
    emptyStateEl.textContent = emptyStateMessage('noSearchResults', {
      skippedCount: result.skippedPages.length,
      droppedCount: result.droppedRoleCount,
    });
    return;
  }

  for (const role of result.roles) {
    tbody.appendChild(buildRow(role));
  }
  table.hidden = false;
}

function showError(el, message) {
  const described = describeRunError(message);
  el.replaceChildren();
  el.hidden = false;
  el.className = 'error-panel';
  const text = document.createElement('span');
  text.textContent = described.message;
  el.appendChild(text);
  if (described.hint) {
    const hint = document.createElement('span');
    hint.className = 'error-hint';
    hint.textContent = described.hint;
    el.appendChild(hint);
  }
}

function clearError(el) {
  el.hidden = true;
  el.replaceChildren();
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
  row.appendChild(trustCell(role));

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
      showToast('Draft created.', 'success');
    } catch (error) {
      button.disabled = false;
      button.textContent = 'Draft';
      showError(errorEl, error.message);
      showToast(error.message, 'error');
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

function trustCell(role) {
  const cell = document.createElement('td');
  const button = document.createElement('button');
  button.textContent = 'Trust';
  button.addEventListener('click', () => toggleTrustCard(button, role));
  cell.appendChild(button);
  return cell;
}

async function toggleTrustCard(button, role) {
  const row = button.closest('tr');
  const existing = row.nextElementSibling;
  // This row's trust-card sibling (if any) is always for this same role's
  // company — the button's companyId never changes between clicks on it.
  if (existing && existing.classList.contains('trust-row')) {
    existing.remove();
    return;
  }

  const trustRow = document.createElement('tr');
  trustRow.className = 'trust-row';
  const cell = document.createElement('td');
  cell.colSpan = 7;
  cell.textContent = 'Loading…';
  trustRow.appendChild(cell);
  row.after(trustRow);

  await loadTrustCard(cell, role);
}

async function loadTrustCard(cell, role) {
  try {
    const response = await fetch(`/api/companies/${role.companyId}/trust`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
    cell.replaceChildren(buildCompanyTrustCard(data, cell, role));
  } catch (error) {
    cell.textContent = `Could not load trust info: ${error.message}`;
  }
}

/** Name and role first, the score as one number+label, breakdown behind a
 * details toggle, manual-check links always visible either way. */
function buildCompanyTrustCard(data, cell, role) {
  const card = document.createElement('div');
  card.className = 'company-card';

  const header = document.createElement('header');
  const titleGroup = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = data.company.name;
  titleGroup.appendChild(name);
  if (role?.title) {
    const roleTitle = document.createElement('div');
    roleTitle.className = 'muted';
    roleTitle.textContent = role.title;
    titleGroup.appendChild(roleTitle);
  }
  const scoreBadge = trustScoreBadge(data.trust.score);
  const score = document.createElement('span');
  score.className = `badge ${scoreBadge.className}`;
  score.textContent = `Trust: ${scoreBadge.label}`;
  header.append(titleGroup, score);
  card.appendChild(header);

  if (data.trust.breakdown.length === 0) {
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = 'Not checked yet.';
    card.appendChild(note);
  } else {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = `Details (${data.trust.breakdown.length} signals)`;
    details.append(summary, buildBreakdownList(data.trust.breakdown));
    card.appendChild(details);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';

  const checkBtn = document.createElement('button');
  checkBtn.textContent =
    data.trust.breakdown.length === 0 ? 'Check trust signals' : 'Re-check trust signals';
  checkBtn.addEventListener('click', async () => {
    checkBtn.disabled = true;
    checkBtn.textContent = 'Checking…';
    try {
      const response = await fetch(`/api/companies/${role.companyId}/trust/check`, {
        method: 'POST',
      });
      const refreshed = await response.json();
      if (!response.ok) throw new Error(refreshed.error ?? `Request failed (${response.status})`);
      cell.replaceChildren(buildCompanyTrustCard(refreshed, cell, role));
      showToast('Trust signals updated.', 'success');
    } catch (error) {
      checkBtn.disabled = false;
      checkBtn.textContent = 'Check trust signals';
      showToast(error.message, 'error');
      const errNote = document.createElement('div');
      errNote.className = 'error';
      errNote.textContent = error.message;
      card.appendChild(errNote);
    }
  });
  actions.appendChild(checkBtn);

  const contactsResultEl = document.createElement('div');
  contactsResultEl.className = 'contacts-result';

  const contactsBtn = document.createElement('button');
  contactsBtn.textContent = 'Find contacts';
  contactsBtn.addEventListener('click', async () => {
    contactsBtn.disabled = true;
    contactsBtn.textContent = 'Finding…';
    try {
      const response = await fetch(`/api/companies/${role.companyId}/contacts/check`, {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
      contactsResultEl.replaceChildren(buildContactsResult(data.contacts));
      showToast('Contact lookup finished.', 'success');
    } catch (error) {
      showToast(error.message, 'error');
      contactsResultEl.replaceChildren(muted(error.message));
    } finally {
      contactsBtn.disabled = false;
      contactsBtn.textContent = 'Find contacts';
    }
  });
  actions.appendChild(contactsBtn);

  // Manual-check links: always present, regardless of what the automated
  // check found — the point is letting the user confirm anything the tool
  // couldn't (missing key, dead fetch, robots.txt, or just never run yet),
  // not only showing a link when the tool already succeeded.
  const bySignal = Object.fromEntries(data.trust.breakdown.map((item) => [item.signalType, item]));

  actions.appendChild(
    buildManualLink('Open DPIIT', bySignal.dpiit?.sourceUrl ?? 'https://www.startupindia.gov.in/'),
  );
  actions.appendChild(buildManualLink('Open website', `https://${data.company.domain}`));
  actions.appendChild(
    buildManualLink(
      'Open funding search',
      bySignal.funding?.status === 'found' && bySignal.funding.sourceUrl
        ? bySignal.funding.sourceUrl
        : `https://www.google.com/search?q=${encodeURIComponent(`${data.company.name} funding`)}`,
    ),
  );

  card.appendChild(actions);
  card.appendChild(contactsResultEl);
  card.appendChild(buildCareerPageSection(role));
  return card;
}

/** "Add a key to .env" is shown only when every provider was skipped for
 * that reason — if even one actually ran, show its real result instead. */
function buildContactsResult(contacts) {
  if (contacts.length > 0 && contacts.every((c) => c.status === 'skipped_no_key')) {
    return muted('Add HUNTER_API_KEY or APOLLO_API_KEY to .env to enable contact lookup.');
  }

  const list = document.createElement('ul');
  list.className = 'trust-breakdown';
  for (const contact of contacts) {
    const li = document.createElement('li');
    const statusBadge = signalStatusBadge(contact.status);
    const badge = document.createElement('span');
    badge.className = `badge ${statusBadge.className}`;
    badge.textContent = statusBadge.label;
    li.appendChild(badge);

    const providerLabel = contact.provider === 'hunter' ? 'Hunter' : 'Apollo';
    if (contact.status === 'found') {
      const bits = [contact.email];
      if (contact.name) bits.push(contact.name);
      if (contact.title) bits.push(contact.title);
      if (contact.confidence !== null) bits.push(`${contact.confidence}% confidence`);
      bits.push(`checked ${formatDate(contact.fetchedAt)}`);
      li.appendChild(document.createTextNode(` ${providerLabel}: ${bits.join(', ')}`));
    } else {
      li.appendChild(document.createTextNode(` ${providerLabel}: ${contact.detail}`));
    }
    list.appendChild(li);
  }
  return list;
}

function buildCareerPageSection(role) {
  const section = document.createElement('div');
  section.className = 'career-page-section';

  const inputId = `career-url-${role.companyId}`;
  const label = document.createElement('label');
  label.htmlFor = inputId;
  label.textContent = "Company's careers page URL";

  const input = document.createElement('input');
  input.type = 'url';
  input.id = inputId;
  input.placeholder = 'https://company.example.com/careers';

  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.textContent = 'Read page';

  const resultEl = document.createElement('div');

  submitBtn.addEventListener('click', async () => {
    const url = input.value.trim();
    if (!url) return;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Reading…';
    resultEl.replaceChildren();
    try {
      const response = await fetch(`/api/companies/${role.companyId}/career-page`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
      resultEl.replaceChildren(buildCareerPageResult(data));
      showToast(
        data.status === 'ok'
          ? `Found ${data.roles.length} role(s) on the page.`
          : `Could not read the page: ${data.detail}`,
        data.status === 'ok' ? 'success' : 'error',
      );
    } catch (error) {
      showToast(error.message, 'error');
      resultEl.replaceChildren(muted(error.message));
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Read page';
    }
  });

  section.append(label, input, submitBtn, resultEl);
  return section;
}

function buildCareerPageResult(data) {
  if (data.status !== 'ok') {
    return muted(data.detail);
  }
  if (data.roles.length === 0) {
    return muted('Page read, but no roles were found on it.');
  }

  const list = document.createElement('ul');
  list.className = 'trust-breakdown';
  for (const role of data.roles) {
    const li = document.createElement('li');
    li.appendChild(document.createTextNode(`${role.title} — `));
    li.appendChild(linkTag(role.sourceUrl, 'source'));
    list.appendChild(li);
  }
  return list;
}

function linkTag(url, label) {
  const link = document.createElement('a');
  link.href = url;
  link.textContent = label;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function muted(text) {
  const p = document.createElement('p');
  p.className = 'muted';
  p.textContent = text;
  return p;
}

function formatDate(iso) {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

function buildBreakdownList(breakdown) {
  const list = document.createElement('ul');
  list.className = 'trust-breakdown';
  for (const item of breakdown) {
    const li = document.createElement('li');
    const statusBadge = signalStatusBadge(item.status);
    const badge = document.createElement('span');
    badge.className = `badge ${statusBadge.className}`;
    badge.textContent = statusBadge.label;
    li.append(badge, document.createTextNode(`${signalLabel(item.signalType)}: ${item.detail} `));
    if (item.sourceUrl) {
      const link = document.createElement('a');
      link.href = item.sourceUrl;
      link.textContent = 'source';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      li.appendChild(link);
    }
    list.appendChild(li);
  }
  return list;
}

function buildManualLink(label, url) {
  const link = document.createElement('a');
  link.href = url;
  link.textContent = label;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function signalLabel(signalType) {
  return (
    {
      website_https: 'Website',
      dpiit: 'DPIIT',
      funding: 'Funding',
      yc_presence: 'YC directory',
    }[signalType] ?? signalType
  );
}

// --- Browse & filter stored companies/roles — every filter is applied in
// SQL via GET /api/roles, not fetched-then-filtered here. ---

const filterForm = document.getElementById('filter-form');
const filterSubmitBtn = filterForm.querySelector('button[type="submit"]');
const filterErrorEl = document.getElementById('filter-error');
const filteredEmptyEl = document.getElementById('filtered-empty');
const filteredTable = document.getElementById('filtered-results');
const filteredTbody = filteredTable.querySelector('tbody');

filterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadFilteredRoles();
});

async function loadFilteredRoles() {
  clearError(filterErrorEl);
  filteredEmptyEl.hidden = true;
  filterSubmitBtn.disabled = true;
  filterSubmitBtn.textContent = 'Loading…';

  const params = new URLSearchParams();
  const hiringStatus = document.getElementById('filter-hiringStatus').value;
  const source = document.getElementById('filter-source').value;
  const trustMin = document.getElementById('filter-trustMin').value;
  const trustMax = document.getElementById('filter-trustMax').value;
  const location = document.getElementById('filter-location').value.trim();
  const hasDraft = document.getElementById('filter-hasDraft').value;

  if (hiringStatus) params.set('hiringStatus', hiringStatus);
  if (source) params.set('source', source);
  if (trustMin) params.set('trustMin', trustMin);
  if (trustMax) params.set('trustMax', trustMax);
  if (location) params.set('location', location);
  if (hasDraft) params.set('hasDraft', hasDraft);

  try {
    const response = await fetch(`/api/roles?${params.toString()}`);
    const roles = await response.json();
    if (!response.ok) throw new Error(roles.error ?? `Request failed (${response.status})`);
    filteredTbody.replaceChildren();
    if (roles.length === 0) {
      filteredEmptyEl.hidden = false;
      filteredEmptyEl.textContent = emptyStateMessage('noFilteredResults');
    } else {
      for (const role of roles) {
        filteredTbody.appendChild(buildFilteredRow(role));
      }
    }
  } catch (error) {
    showError(filterErrorEl, error.message);
  } finally {
    filterSubmitBtn.disabled = false;
    filterSubmitBtn.textContent = 'Apply filters';
  }
}

function buildFilteredRow(role) {
  const row = document.createElement('tr');
  if (role.hasRole === false) row.className = 'no-role-row';
  row.appendChild(textCell(role.companyName));
  row.appendChild(textCell(role.title));
  row.appendChild(textCell(role.location ?? '—'));
  row.appendChild(textCell(role.source ?? '—'));
  row.appendChild(role.applyUrl ? linkCell(role.applyUrl, 'Apply') : textCell('—'));
  row.appendChild(textCell(role.hasDraft ? 'Yes' : 'No'));
  row.appendChild(trustCell(role));
  return row;
}

loadFilteredRoles();
