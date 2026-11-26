const container = document.getElementById('drafts');

async function loadDrafts() {
  const response = await fetch('/api/drafts');
  const drafts = await response.json();
  render(drafts);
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

function buildCard(draftItem) {
  const card = document.createElement('div');
  card.className = 'draft-card';
  const errorEl = document.createElement('div');
  errorEl.className = 'error';

  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = `${draftItem.companyName} — ${draftItem.roleTitle}`;
  const status = document.createElement('span');
  status.className = `status status-${draftItem.status}`;
  status.textContent = draftItem.status;
  header.append(title, status);
  if (draftItem.followUpOf) {
    const followUpTag = document.createElement('span');
    followUpTag.className = 'status';
    followUpTag.textContent = `follow-up of #${draftItem.followUpOf}`;
    header.appendChild(followUpTag);
  }
  card.appendChild(header);

  const editable = draftItem.status === 'draft';

  const subjectLabel = document.createElement('div');
  subjectLabel.className = 'subject';
  subjectLabel.textContent = 'Subject';
  const subjectInput = document.createElement('input');
  subjectInput.type = 'text';
  subjectInput.value = draftItem.subject;
  subjectInput.style.width = '100%';
  subjectInput.disabled = !editable;
  card.append(subjectLabel, subjectInput);

  const bodyLabel = document.createElement('div');
  bodyLabel.className = 'subject';
  bodyLabel.textContent = 'Body';
  const bodyTextarea = document.createElement('textarea');
  bodyTextarea.value = draftItem.body;
  bodyTextarea.disabled = !editable;
  card.append(bodyLabel, bodyTextarea);

  const links = document.createElement('div');
  links.className = 'links';
  links.append(linkTag(draftItem.sourceUrl, 'Source'), linkTag(draftItem.applyUrl, 'Apply'));
  card.appendChild(links);

  const recipientEditable = draftItem.status !== 'sent';
  const recipientLabel = document.createElement('div');
  recipientLabel.className = 'subject';
  recipientLabel.textContent = 'Recipient email';
  const recipientInput = document.createElement('input');
  recipientInput.type = 'email';
  recipientInput.placeholder = 'found on the source page, or entered here — never guessed';
  recipientInput.value = draftItem.recipientEmail ?? '';
  recipientInput.style.width = '100%';
  recipientInput.disabled = !recipientEditable;
  card.append(recipientLabel, recipientInput);

  if (draftItem.sendError) {
    const sendErrorEl = document.createElement('div');
    sendErrorEl.className = 'error';
    sendErrorEl.textContent = `Last send attempt failed: ${draftItem.sendError}`;
    card.appendChild(sendErrorEl);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';

  const saveBtn = actionButton('Save edit', editable, async () => {
    await callApi(`/api/drafts/${draftItem.id}`, 'PATCH', {
      subject: subjectInput.value,
      body: bodyTextarea.value,
    });
  });

  const saveRecipientBtn = actionButton('Save recipient', recipientEditable, async () => {
    await callApi(`/api/drafts/${draftItem.id}/recipient`, 'PATCH', {
      recipientEmail: recipientInput.value,
    });
  });

  const optOutBtn = actionButton(
    'Mark recipient opted out',
    Boolean(draftItem.recipientEmail),
    async () => {
      await callApi('/api/opt-outs', 'POST', { email: draftItem.recipientEmail, reason: 'manual' });
    },
  );

  const approveBtn = actionButton('Approve', editable, async () => {
    await callApi(`/api/drafts/${draftItem.id}/approve`, 'POST');
  });

  const rejectBtn = actionButton('Reject', editable, async () => {
    await callApi(`/api/drafts/${draftItem.id}/reject`, 'POST');
  });

  const canRegenerate = draftItem.status === 'draft' || draftItem.status === 'rejected';
  const regenerateBtn = actionButton('Regenerate', canRegenerate, async () => {
    await callApi(`/api/drafts/${draftItem.id}/regenerate`, 'POST');
  });

  actions.append(saveBtn, saveRecipientBtn, optOutBtn, approveBtn, rejectBtn, regenerateBtn);
  card.appendChild(actions);
  card.appendChild(errorEl);

  async function callApi(url, method, body) {
    errorEl.textContent = '';
    try {
      const response = await fetch(url, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? `Request failed (${response.status})`);
      await loadDrafts();
    } catch (error) {
      errorEl.textContent = error.message;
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
    const confirmBtn = document.createElement('button');
    confirmBtn.textContent = `Confirm & send ${Math.min(readyItems.length, preview.capRemainingToday)} email(s)`;
    confirmBtn.disabled = preview.capRemainingToday === 0;
    confirmBtn.addEventListener('click', async () => {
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
        await loadDrafts();
      } catch (error) {
        resultsEl.appendChild(note(error.message, true));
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
