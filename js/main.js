import { loadStore, watchStorageProblems } from './store.js';
import { renderLayout } from './components/layout.js';
import { showToast } from './components/toast.js';
import { watchDeadlines } from './features/deadlineReminders.js';
import { el, qs, replaceContent } from './utils/dom.js';

const pages = {
  board: () => import('./pages/board.js'),
  'task-form': () => import('./pages/taskForm.js'),
  task: () => import('./pages/taskDetails.js'),
  team: () => import('./pages/team.js'),
};

const STORAGE_MESSAGES = {
  unavailable: 'Браузер запретил сохранять настройки — фильтры сбросятся после закрытия страницы',
  'save-failed': 'Не удалось сохранить настройки: хранилище браузера переполнено или отключено',
};

const shownProblems = new Set();

document.documentElement.classList.add('js');

watchStorageProblems((problem) => {
  if (shownProblems.has(problem) || (problem === 'save-failed' && shownProblems.has('unavailable'))) return;
  shownProblems.add(problem);
  showToast(STORAGE_MESSAGES[problem]);
});

function renderLoadError(error) {
  document.body.classList.add('page-load-failed');
  replaceContent(
    qs('.app-main'),
    el(
      'section',
      { className: 'empty-state', role: 'alert' },
      el('h1', { className: 'empty-state-title' }, 'Не удалось загрузить данные'),
      el('p', { className: 'empty-state-text' }, error.message),
      el('button', { className: 'button button-primary', type: 'button', onClick: () => window.location.reload() }, 'Попробовать снова'),
    ),
  );
}

async function start() {
  document.body.setAttribute('aria-busy', 'true');
  try {
    await loadStore();
  } catch (error) {
    renderLoadError(error);
    return;
  } finally {
    document.body.removeAttribute('aria-busy');
  }

  renderLayout();
  watchDeadlines();
  const page = await pages[document.body.dataset.page]?.();
  page?.init();
}

start();
