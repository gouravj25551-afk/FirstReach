// Shared toast component — a status message that appears briefly in the
// corner, for actions whose result isn't otherwise obvious on screen
// (approve, save, mark replied, etc). Not a replacement for page-level
// error panels that explain *why* something failed in detail; this is the
// "something happened" signal that's never silent.

let region = null;

function ensureRegion() {
  if (region && document.body.contains(region)) return region;
  region = document.createElement('div');
  region.className = 'toast-region';
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', 'Notifications');
  document.body.appendChild(region);
  return region;
}

/**
 * @param {string} message
 * @param {'success'|'error'|'info'} [type]
 * @param {number} [timeoutMs] set to 0 to require manual dismissal
 */
export function showToast(message, type = 'info', timeoutMs = 5000) {
  const toast = document.createElement('div');
  toast.className = type === 'info' ? 'toast' : `toast toast-${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');

  const text = document.createElement('span');
  text.textContent = message;
  toast.appendChild(text);

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'toast-dismiss';
  dismiss.textContent = '×';
  dismiss.setAttribute('aria-label', 'Dismiss notification');
  dismiss.addEventListener('click', () => toast.remove());
  toast.appendChild(dismiss);

  ensureRegion().appendChild(toast);
  if (timeoutMs > 0) {
    setTimeout(() => toast.remove(), timeoutMs);
  }
  return toast;
}
