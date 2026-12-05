import { setupArticleEditor } from './admin-editor';

type Navigation = 'select' | 'page' | 'filter' | 'history' | 'section' | 'poll' | 'save';

const editorWrites = new Set(['save-draft', 'save-archive', 'publish-post', 'unpublish-post', 'delete-post']);
const inboxWrites = new Set(['mark-message', 'star-message', 'delete-message']);
const sectionFor = (url: URL) => url.searchParams.get('section') || 'blog';
const selectionKey = (section: string) => section === 'blog' ? 'edit' : 'message';
const listKey = (url: URL) => JSON.stringify([
  sectionFor(url), url.searchParams.get('q') || '', url.searchParams.get('status') || '', Number(url.searchParams.get('page')) || 1,
]);

export function setupTextWorkspace() {
  const initial = document.querySelector<HTMLElement>('[data-admin-workspace]');
  if (!initial) return;

  let workspace = initial;
  let displayed = new URL(location.href);
  let pending: AbortController | undefined;
  let filterTimer = 0;
  let saving = false;
  let dirty = false;
  let stopPreview: (() => void) | undefined;
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => workspace.querySelector<T>(selector)!;
  const currentView = () => find('[data-admin-view]');
  const section = () => workspace.dataset.adminWorkspace!;
  const notice = (message: string) => { find('[data-admin-notice]').textContent = message; };
  const setUrl = (url: URL, replace = false) => {
    if (url.href !== location.href) {
      if (replace) history.replaceState(history.state, '', url);
      else history.pushState(null, '', url);
    }
    displayed = url;
  };
  const cancelRead = () => {
    clearTimeout(filterTimer);
    filterTimer = 0;
    pending?.abort();
    pending = undefined;
    if (!saving) workspace.removeAttribute('aria-busy');
  };
  const confirmDiscard = () => !dirty || window.confirm('Discard your unsaved article changes?');
  const updateListToggle = () => {
    const toggle = find<HTMLButtonElement>('[data-toggle-list]');
    if (!toggle) return;
    const visible = !find('#blog-index').hidden;
    toggle.hidden = false;
    toggle.setAttribute('aria-expanded', String(visible));
    toggle.title = toggle.ariaLabel = visible ? 'Hide article list' : 'Show article list';
  };
  const mountEditor = () => {
    stopPreview?.();
    dirty = false;
    const form = find<HTMLFormElement>('.editor-form');
    stopPreview = form ? setupArticleEditor(form) : undefined;
    updateListToggle();
  };
  const syncSelection = (url: URL) => {
    const selected = currentView()?.dataset.adminView;
    const filter = find<HTMLFormElement>('[data-admin-filter]');
    for (const key of ['q', 'status']) {
      const input = filter.elements.namedItem(key) as HTMLInputElement | HTMLSelectElement;
      input.value = url.searchParams.get(key) || '';
    }
    for (const link of workspace.querySelectorAll<HTMLAnchorElement>('[data-admin-select]')) {
      if (link.dataset.adminSelect === selected && link.dataset.adminSelect !== '_new') link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
    const action = new URL(url);
    action.hash = '';
    action.searchParams.delete('saved');
    action.searchParams.set('section', section());
    if (section() === 'blog') {
      const newArticle = new URL(action);
      newArticle.searchParams.set('edit', '_new');
      newArticle.hash = 'editor-heading';
      find<HTMLAnchorElement>('[data-admin-select="_new"]').href = newArticle.href;
      for (const link of workspace.querySelectorAll<HTMLAnchorElement>('[data-admin-page]')) {
        const page = new URL(link.href);
        if (selected) page.searchParams.set('edit', selected);
        else page.searchParams.delete('edit');
        link.href = page.href;
      }
    }
    if (!selected) return;
    action.searchParams.set(selectionKey(section()), selected);
    for (const form of currentView().querySelectorAll('form')) form.setAttribute('action', action.href);
  };
  const syncHeader = () => {
    const unread = workspace.dataset.unread || '0';
    const badge = document.querySelector<HTMLElement>('[data-inbox-count]')!;
    badge.hidden = unread === '0';
    badge.textContent = unread;
    badge.setAttribute('aria-label', unread + ' unread');
    for (const link of document.querySelectorAll<HTMLElement>('[data-admin-nav]')) {
      if (link.dataset.adminNav === section()) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  };
  const focusView = () => {
    const heading = currentView()?.querySelector<HTMLElement>('h2, h3');
    heading?.focus({ preventScroll: window.matchMedia('(min-width: 801px)').matches });
  };

  const showPreloaded = (url: URL, navigation: Navigation) => {
    if (listKey(url) !== listKey(displayed)) return false;
    const key = url.searchParams.get(selectionKey(section())) ||
      find('[data-admin-select]:not([data-admin-select="_new"])')?.dataset.adminSelect;
    const template = [...workspace.querySelectorAll<HTMLTemplateElement>('template[data-admin-item]')]
      .find(item => item.dataset.adminItem === key);
    if (!template || !currentView()) return false;
    cancelRead();
    if (currentView().dataset.adminView !== key) {
      currentView().replaceWith(template.content.cloneNode(true));
      mountEditor();
    }
    syncSelection(url);
    notice('');
    if (navigation === 'history') displayed = url;
    else setUrl(url);
    focusView();
    return true;
  };

  const apply = (next: HTMLElement, url: URL, navigation: Navigation) => {
    if (navigation === 'poll') {
      if (!canPoll()) return;
      const results = find('[data-inbox-results]');
      const incoming = next.querySelector<HTMLElement>('[data-inbox-results]')!;
      const currentIndex = results.querySelector('.inbox-index')!;
      const heading = currentView()?.querySelector('h3');
      const lastFocus = document.activeElement;
      if (!currentIndex.isEqualNode(incoming.querySelector('.inbox-index'))) {
        results.replaceWith(incoming);
        if (document.activeElement === document.body && lastFocus === heading) focusView();
      }
      const title = find('.admin-inbox-title');
      const incomingTitle = next.querySelector('.admin-inbox-title')!;
      if (!title.isEqualNode(incomingTitle)) title.replaceWith(incomingTitle);
      workspace.dataset.unread = next.dataset.unread;
      syncHeader();
      return;
    }

    if (section() === 'blog' && (navigation === 'filter' || navigation === 'page')) {
      if (!currentView()?.dataset.adminView) {
        currentView().replaceWith(next.querySelector('[data-admin-view]')!);
        mountEditor();
      }
      for (const selector of ['[data-article-results]', '[data-article-count]', '[data-blog-templates]']) {
        find(selector).replaceWith(next.querySelector(selector)!);
      }
      workspace.dataset.unread = next.dataset.unread;
      const count = find('[data-article-count]').textContent;
      find('[data-admin-feedback]').textContent = count === '1' ? '1 matching article' : count + ' matching articles';
      notice('');
    } else if (section() === 'inbox' && navigation === 'filter') {
      for (const selector of ['[data-inbox-results]', '.admin-inbox-title']) {
        find(selector).replaceWith(next.querySelector(selector)!);
      }
      workspace.dataset.unread = next.dataset.unread;
      notice('');
    } else {
      const indexHidden = section() === 'blog' && next.dataset.adminWorkspace === 'blog' && find('#blog-index').hidden;
      workspace.replaceWith(next);
      workspace = next;
      if (indexHidden && currentView()?.dataset.adminView) find('#blog-index').hidden = true;
      mountEditor();
    }
    if (navigation === 'history') displayed = url;
    else setUrl(url, navigation === 'filter' || navigation === 'save');
    syncSelection(url);
    syncHeader();
    if (navigation === 'page') (find('[data-page-number]') || find('[data-admin-filter] input[type="search"]')).focus();
    if (navigation === 'select' || navigation === 'history' || navigation === 'save') focusView();
  };

  const load = async (url: URL, navigation: Navigation, body?: FormData) => {
    cancelRead();
    const isWrite = navigation === 'save';
    const background = navigation === 'poll';
    saving = isWrite;
    const controller = new AbortController();
    pending = controller;
    const previous = workspace;
    const view = currentView();
    const previouslyFocused = document.activeElement as HTMLElement | null;
    if (isWrite && view) view.inert = true;
    if (!background) previous.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(url, {
        method: isWrite ? 'POST' : 'GET',
        body,
        signal: controller.signal,
        headers: { 'X-Admin-Workspace': '1' },
      });
      if (response.status === 401 || response.status === 403) {
        if (!background) notice('Your admin session may have expired. Sign in again to continue.');
        if (navigation === 'history') history.pushState(null, '', displayed);
        return;
      }
      if (isWrite && !response.redirected && response.headers.get('Content-Type')?.startsWith('text/plain')) {
        notice(await response.text());
        return;
      }
      if (!response.ok && !(response.status === 404 && !isWrite && !background)) throw new Error();
      const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (controller.signal.aborted) return;
      const next = parsed.querySelector<HTMLElement>('[data-admin-workspace]');
      if (!next || next.dataset.adminWorkspace !== sectionFor(url)) throw new Error();
      apply(next, isWrite ? new URL(response.url) : url, navigation);
    } catch {
      if (controller.signal.aborted || background) return;
      if (navigation === 'history') history.pushState(null, '', displayed);
      notice(isWrite ? 'Could not confirm the save. Check the current record before trying again.' : 'Could not load this view. Try again.');
    } finally {
      if (pending === controller) pending = undefined;
      if (isWrite) {
        saving = false;
        if (view) view.inert = false;
        if (previous === workspace) previouslyFocused?.focus();
      }
      if (!background) previous.removeAttribute('aria-busy');
    }
  };

  const filter = () => {
    const form = find<HTMLFormElement>('[data-admin-filter]');
    const url = new URL(form.getAttribute('action') || '/admin', location.href);
    const data = new FormData(form);
    const search = String(data.get('q') || '').trim();
    const status = String(data.get('status') || '');
    url.searchParams.set('section', section());
    if (search) url.searchParams.set('q', search);
    if (status) url.searchParams.set('status', status);
    const selected = currentView()?.dataset.adminView;
    if (section() === 'blog' && selected) url.searchParams.set('edit', selected);
    void load(url, 'filter');
  };
  const canPoll = () => section() === 'inbox' && !document.hidden &&
    !document.activeElement?.closest('[data-inbox-results] a, [data-inbox-results] button, [data-inbox-results] summary') &&
    !find('details[open]');
  const checkInbox = () => {
    if (pending || filterTimer || saving || !canPoll()) return;
    const url = new URL(displayed);
    url.searchParams.delete('saved');
    const selected = currentView()?.dataset.adminView;
    if (selected) url.searchParams.set('message', selected);
    void load(url, 'poll');
  };

  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-toggle-list]') && workspace.contains(event.target)) {
      find('#blog-index').hidden = !find('#blog-index').hidden;
      updateListToggle();
      return;
    }
    const link = event.target.closest<HTMLAnchorElement>('a[data-admin-select], a[data-admin-page], a[data-admin-nav]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const url = new URL(link.href);
    const target = sectionFor(url);
    if (target !== 'blog' && target !== 'inbox') return;
    event.preventDefault();
    const navigation = link.hasAttribute('data-admin-select') ? 'select' : link.hasAttribute('data-admin-page') ? 'page' : 'section';
    const changesEditor = navigation === 'section' || (navigation === 'select' && currentView()?.dataset.adminView !== link.dataset.adminSelect);
    if (saving || (changesEditor && !confirmDiscard())) return;
    if (navigation !== 'select' || !showPreloaded(url, navigation)) void load(url, navigation);
  });

  document.addEventListener('input', event => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !workspace.contains(target) || saving) return;
    if (target.closest('.editor-form')) dirty = true;
    if (target instanceof HTMLInputElement && target.type === 'search' && target.closest('[data-admin-filter]')) {
      cancelRead();
      filterTimer = window.setTimeout(filter, 250);
    }
  });
  document.addEventListener('change', event => {
    const target = event.target;
    if (target instanceof HTMLSelectElement && workspace.contains(target) && target.closest('[data-admin-filter]') && !saving) filter();
  });
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !workspace.contains(form)) return;
    if (form.hasAttribute('data-admin-filter')) {
      event.preventDefault();
      if (!saving) filter();
      return;
    }
    if (!(event.submitter instanceof HTMLButtonElement)) return;
    const actions = section() === 'blog' ? editorWrites : inboxWrites;
    if (!actions.has(event.submitter.value)) return;
    event.preventDefault();
    if (!saving) void load(new URL(form.getAttribute('action') || '/admin', location.href), 'save', new FormData(form, event.submitter));
  });

  window.addEventListener('popstate', () => {
    const url = new URL(location.href);
    if (url.pathname === displayed.pathname && url.search === displayed.search) {
      displayed = url;
      return;
    }
    if (saving || !confirmDiscard()) {
      history.pushState(null, '', displayed);
      return;
    }
    if (!showPreloaded(url, 'history')) void load(url, 'history');
  });
  window.addEventListener('beforeunload', event => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
  window.setInterval(checkInbox, 30000);
  document.addEventListener('visibilitychange', checkInbox);
  mountEditor();
}
