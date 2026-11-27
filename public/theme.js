// Loaded unmodularized, early in <head>, so the right theme is set before
// first paint (no flash of the wrong theme). Falls back to the OS/browser
// preference (handled by ui.css's prefers-color-scheme block) until the user
// picks one explicitly, which is then remembered here.
(function () {
  var STORAGE_KEY = 'niche-outreach-theme';

  function apply(theme) {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  function effectiveTheme() {
    var explicit = document.documentElement.getAttribute('data-theme');
    if (explicit === 'light' || explicit === 'dark') return explicit;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function updateButton(button, theme) {
    button.textContent = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
    button.setAttribute(
      'aria-label',
      theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
    );
  }

  function wireToggle() {
    var button = document.getElementById('theme-toggle');
    if (!button) return;
    updateButton(button, effectiveTheme());
    button.addEventListener('click', function () {
      var next = effectiveTheme() === 'dark' ? 'light' : 'dark';
      apply(next);
      localStorage.setItem(STORAGE_KEY, next);
      updateButton(button, next);
    });
  }

  try {
    apply(localStorage.getItem(STORAGE_KEY));
  } catch {
    // localStorage can throw in locked-down contexts (e.g. private
    // browsing in some browsers) — fall back to the OS preference.
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireToggle);
  } else {
    wireToggle();
  }
})();
