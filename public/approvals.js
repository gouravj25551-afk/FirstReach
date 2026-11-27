import { statusBadge } from './ui-utils.js';
import { showToast } from './toast.js';

const container = document.getElementById('drafts');
let hasLoadedOnce = false;

async function loadDrafts() {
  if (!hasLoadedOnce) {
    showLoadingSkeleton();
  }
  try {
    const response = await fetch('/api/drafts');
    const drafts = await response.json();
    if (!response.ok) {
      throw new Error(drafts.error ?? `Request failed (${response.status})`);
    }
    hasLoadedOnce = true;
    render(drafts);
  } catch (error) {
    hasLoadedOnce = true;
    renderLoadError(error.message);
    showToast(error.message, 'error');
  }
}

function showLoadingSkeleton() {
  container.replaceChildren();
  const skeleton = document.createElement('div');
  skeleton.className = 'loading-skeleton';
  for (let i = 0; i < 2; i += 1) {
    const bar = document.createElement('div');
    bar.className = 'skeleton';
    bar.style.height = '6rem';
    skeleton.appendChild(bar);
  }
  container.appendChild(skeleton);
}

function renderLoadError(message) {
  container.replaceChildren();
  const panel = document.createElement('div');
  panel.className = 'error-panel';
  panel.setAttribute('role', 'alert');
  panel.textContent = `Could not load drafts: ${message}`;
  container.appendChild(panel);
}

function render(drafts) {
  container.replaceChildren();

  if (drafts.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent =
      'No drafts yet. Go back to the search page, run a search, and click "Draft" on a role.';
    container.appendChild(empty);
    return;
  }

  for (const draftItem of drafts) {
    container.appendChild(buildCard(draftItem));
  }
}

/** Draft (what you're reviewing) on the left, source + role details you'd
 * fact-check against on the right — stacks to one column on narrow
 * screens, see .draft-card in approvals.html. */
function buildCard(draftItem) {
  const card = document.createElement('div');
  card.className = 'draft-card';
  const errorEl = document.createElement('div');
  errorEl.className = 'error';

  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = `${draftItem.companyName} — ${draftItem.roleTitle}`;
  const { label, className } = statusBadge(draftItem.status);
  const status = document.createElement('span');
  status.className = `badge ${className}`;
  status.textContent = label;
  header.append(title, status);
  if (draftItem.followUpOf) {
    const followUpTag = document.createElement('span');
    followUpTag.className = 'badge badge-neutral';
    followUpTag.textContent = `follow-up of #${draftItem.followUpOf}`;
    header.appendChild(followUpTag);
  }
  card.appendChild(header);

  const columns = document.createElement('div');
  columns.className = 'draft-columns';

  const editable = draftItem.status === 'draft';

  // --- Left: the draft itself ---
  const left = document.createElement('div');
  left.className = 'draft-left';

  const subjectInput = document.createElement('input');
  subjectInput.id = `subject-${draftItem.id}`;
  subjectInput.type = 'text';
  subjectInput.value = draftItem.subject;
  subjectInput.disabled = !editable;
  left.append(labelFor(subjectInput.id, 'Subject'), subjectInput);

  const bodyTextarea = document.createElement('textarea');
  bodyTextarea.id = `body-${draftItem.id}`;
  bodyTextarea.value = draftItem.body;
  bodyTextarea.disabled = !editable;
  left.append(labelFor(bodyTextarea.id, 'Body'), bodyTextarea);

  const saveBtn = actionButton('Save edit', editable, async () => {
    await callApi(
      `/api/drafts/${draftItem.id}`,
      'PATCH',
      { subject: subjectInput.value, body: bodyTextarea.value },
      'Draft saved.',
    );
  });
  left.appendChild(saveBtn);

  // --- Right: what to fact-check the draft against ---
  const right = document.createElement('div');
  right.className = 'draft-right card';

  const detailsHeading = document.createElement('h3');
  detailsHeading.textContent = 'Check before approving';
  right.appendChild(detailsHeading);

  const sourceLink = linkTag(draftItem.sourceUrl, 'Open source page');
  sourceLink.className = 'btn source-link';
  right.appendChild(sourceLink);
  right.appendChild(linkTag(draftItem.applyUrl, 'Open apply page'));

  const recipientEditable = draftItem.status !== 'sent';
  const recipientInput = document.createElement('input');
  recipientInput.id = `recipient-${draftItem.id}`;
  recipientInput.type = 'email';
  recipientInput.placeholder = 'found on the source page, or entered here — never guessed';
  recipientInput.value = draftItem.recipientEmail ?? '';
  recipientInput.disabled = !recipientEditable;
  right.append(labelFor(recipientInput.id, 'Recipient email'), recipientInput);

  const recipientActions = document.createElement('div');
  recipientActions.className = 'actions';
  const saveRecipientBtn = actionButton('Save recipient', recipientEditable, async () => {
    await callApi(
      `/api/drafts/${draftItem.id}/recipient`,
      'PATCH',
      { recipientEmail: recipientInput.value },
      'Recipient saved.',
    );
  });
  const optOutBtn = actionButton(
    'Mark recipient opted out',
    Boolean(draftItem.recipientEmail),
    async () => {
      await callApi(
        '/api/opt-outs',
        'POST',
        { email: draftItem.recipientEmail, reason: 'manual' },
        'Recipient marked as opted out.',
      );
    },
  );
  optOutBtn.classList.add('btn-danger');
  recipientActions.append(saveRecipientBtn, optOutBtn);
  right.appendChild(recipientActions);

  if (draftItem.sendError) {
    const sendErrorEl = document.createElement('div');
    sendErrorEl.className = 'error';
    sendErrorEl.textContent = `Last send attempt failed: ${draftItem.sendError}`;
    right.appendChild(sendErrorEl);
  }

  columns.append(left, right);
  card.appendChild(columns);

  // --- Status actions: full-width, approve is the primary action ---
  const actions = document.createElement('div');
  actions.className = 'actions status-actions';

  const approveBtn = actionButton('Approve', editable, async () => {
    await callApi(`/api/drafts/${draftItem.id}/approve`, 'POST', undefined, 'Draft approved.');
  });
  approveBtn.classList.add('btn-primary');

  const rejectBtn = actionButton('Reject', editable, async () => {
    await callApi(`/api/drafts/${draftItem.id}/reject`, 'POST', undefined, 'Draft rejected.');
  });
  rejectBtn.classList.add('btn-danger');

  const canRegenerate = draftItem.status === 'draft' || draftItem.status === 'rejected';
  const regenerateBtn = actionButton('Regenerate', canRegenerate, async () => {
    await callApi(
      `/api/drafts/${draftItem.id}/regenerate`,
      'POST',
      undefined,
      'Draft regenerated — review it again before approving.',
    );
  });
  regenerateBtn.classList.add('btn-ghost');

  actions.append(approveBtn, rejectBtn, regenerateBtn);
  card.appendChild(actions);
  card.appendChild(errorEl);

  async function callApi(url, method, body, successMessage) {
    errorEl.textContent = '';
    try {
      const response = await fetch(url, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? `Request failed (${response.status})`);
      if (successMessage) showToast(successMessage, 'success');
      await loadDrafts();
    } catch (error) {
      errorEl.textContent = error.message;
      showToast(error.message, 'error');
    }
  }

  return card;
}

function actionButton(label, enabled, onClick) {
  const button = document.createElement('button');
  button.textContent = label;
  button.disabled = !enabled;
  button.addEventListener('click', () => {
    button.disabled = true;
    onClick().finally(() => {
      button.disabled = !enabled;
    });
  });
  return button;
}

function linkTag(url, label) {
  const link = document.createElement('a');
  link.href = url;
  link.textContent = label;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function labelFor(inputId, text) {
  const label = document.createElement('label');
  label.htmlFor = inputId;
  label.textContent = text;
  return label;
}

const previewBtn = document.getElementById('preview-send-btn');
const capEl = document.getElementById('send-cap');
const previewListEl = document.getElementById('send-preview-list');
const resultsEl = document.getElementById('send-results');

previewBtn.addEventListener('click', async () => {
  resultsEl.replaceChildren();
  previewListEl.replaceChildren();
  capEl.textContent = 'Loading…';

  const preview = await fetch('/api/send/preview').then((r) => r.json());
  capEl.textContent = `Today's cap: ${preview.capUsedToday}/${preview.capLimit} used, ${preview.capRemainingToday} remaining.`;

  const readyItems = preview.items.filter((item) => item.ready);
  if (preview.items.length === 0) {
    previewListEl.appendChild(note('No approved drafts.'));
    return;
  }

  for (const item of preview.items) {
    previewListEl.appendChild(buildPreviewRow(item));
  }

  if (readyItems.length > 0) {
    const sendCount = Math.min(readyItems.length, preview.capRemainingToday);
    const confirmBtn = document.createElement('button');
    confirmBtn.className = 'btn-primary';
    confirmBtn.textContent = `Confirm & send ${sendCount} email(s)`;
    confirmBtn.disabled = preview.capRemainingToday === 0;
    confirmBtn.addEventListener('click', async () => {
      // This sends real email to real people and cannot be undone — the
      // preview above already showed exactly what will go out, so this is
      // the one deliberate "are you sure" gate before it does.
      const confirmed = window.confirm(`Send ${sendCount} email(s) now? This cannot be undone.`);
      if (!confirmed) return;

      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Sending… this can take a while (30-60s between each email)';
      const draftIds = readyItems.slice(0, preview.capRemainingToday).map((item) => item.draftId);
      try {
        const response = await fetch('/api/send/confirm', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ draftIds }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
        renderSendResults(body.results);
        const failedCount = body.results.filter((r) => !r.ok).length;
        const sentCount = body.results.length - failedCount;
        if (failedCount === 0) {
          showToast(`Sent ${sentCount} email(s).`, 'success');
        } else {
          showToast(`Sent ${sentCount}, ${failedCount} failed — see details below.`, 'error');
        }
        await loadDrafts();
      } catch (error) {
        resultsEl.appendChild(note(error.message, true));
        showToast(error.message, 'error');
      } finally {
        confirmBtn.disabled = preview.capRemainingToday === 0;
        confirmBtn.textContent = `Confirm & send ${sendCount} email(s)`;
      }
    });
    previewListEl.appendChild(confirmBtn);
  }
});

function buildPreviewRow(item) {
  const row = document.createElement('div');
  row.className = item.ready ? 'send-item' : 'send-item blocked';

  const line = document.createElement('div');
  line.textContent = `[${item.draftId}] ${item.companyName} — ${item.roleTitle} → ${item.recipientEmail ?? '(no recipient)'}`;
  row.appendChild(line);

  if (item.ready) {
    const pre = document.createElement('pre');
    pre.textContent = `Subject: ${item.subject}\n\n${item.composedText}`;
    row.appendChild(pre);
  } else {
    const reason = document.createElement('div');
    reason.textContent = `Not ready: ${item.blockedReason}`;
    row.appendChild(reason);
  }

  return row;
}

function renderSendResults(results) {
  resultsEl.replaceChildren();
  for (const result of results) {
    const line = document.createElement('div');
    line.textContent = result.ok
      ? `[${result.draftId}] sent (message id: ${result.messageId})`
      : `[${result.draftId}] FAILED: ${result.error}`;
    resultsEl.appendChild(line);
  }
}

function note(text, isError = false) {
  const el = document.createElement('div');
  el.className = isError ? 'error' : 'muted';
  el.textContent = text;
  return el;
}

loadDrafts();
