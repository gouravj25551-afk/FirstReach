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

  const actions = document.createElement('div');
  actions.className = 'actions';

  const saveBtn = actionButton('Save edit', editable, async () => {
    await callApi(`/api/drafts/${draftItem.id}`, 'PATCH', {
      subject: subjectInput.value,
      body: bodyTextarea.value,
    });
  });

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

  actions.append(saveBtn, approveBtn, rejectBtn, regenerateBtn);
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

loadDrafts();
