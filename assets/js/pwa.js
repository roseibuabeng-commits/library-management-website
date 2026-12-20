/*
 * TSS Library - installability and offline status.
 *
 * The library is a local-first application: book records are written to
 * IndexedDB and never uploaded. This script registers the service worker,
 * exposes an honest connection/storage panel, and offers the browser install
 * prompt when the browser makes one available.
 */
(function () {
  'use strict';

  var state = {
    online: navigator.onLine !== false,
    swSupported: 'serviceWorker' in navigator,
    secureContext: window.isSecureContext === true,
    cache: 'Preparing offline copy...',
    cacheReady: false,
    updateReady: false,
    updateRequested: false,
    installed: (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true,
    installPrompt: null,
    registration: null,
    message: ''
  };

  var panel = null;
  var fallback = null;
  var liveRegion = null;
  var lastFocus = null;
  var isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function isInstallablePage() {
    return state.swSupported && state.secureContext;
  }

  function connectionLabel() {
    return state.online ? 'Online' : 'Offline';
  }

  function shortLabel() {
    if (state.online) return 'Online - saved locally';
    return state.cacheReady ? 'Offline - cached app' : 'Offline - local data';
  }

  function announce(text) {
    state.message = text;
    if (liveRegion) liveRegion.textContent = text;
    render();
  }

  function makeFallback() {
    if (fallback) return;
    fallback = document.createElement('button');
    fallback.type = 'button';
    fallback.className = 'pwa-fallback';
    fallback.setAttribute('data-pwa-fallback', '');
    fallback.setAttribute('aria-haspopup', 'dialog');
    fallback.setAttribute('aria-controls', 'tss-pwa-panel');
    fallback.setAttribute('aria-expanded', 'false');
    fallback.innerHTML = '<span class="pwa-dot" aria-hidden="true"></span><span data-pwa-fallback-label></span>';
    document.body.appendChild(fallback);
  }

  function render() {
    var online = state.online;
    var text = shortLabel();

    document.body.classList.toggle('pwa-is-offline', !online);

    document.querySelectorAll('[data-pwa-slot], [data-pwa-fallback]').forEach(function (slot) {
      if (slot.getAttribute('data-pwa-state') === (online ? 'online' : 'offline') + '|' + text) return;
      slot.setAttribute('data-pwa-state', (online ? 'online' : 'offline') + '|' + text);
      slot.setAttribute('aria-label', 'Connection: ' + connectionLabel() + '. Book records are stored locally. Open status details.');
      var dot = slot.querySelector('.pwa-dot');
      if (dot) dot.classList.toggle('is-online', online);
      var label = slot.querySelector('[data-pwa-fallback-label], [data-pwa-label]');
      if (label) label.textContent = text;
    });

    document.querySelectorAll('[data-pwa-install]').forEach(function (button) {
      var show = !state.installed && (Boolean(state.installPrompt) || (isIos && isInstallablePage()));
      button.hidden = !show;
      var label = button.querySelector('[data-pwa-install-label]');
      if (label) label.textContent = isIos && !state.installPrompt ? 'How to install' : 'Install app';
      else button.textContent = isIos && !state.installPrompt ? 'How to install' : 'Install app';
    });

    if (!panel) return;
    var connection = panel.querySelector('[data-pwa-connection]');
    var connectionDot = panel.querySelector('[data-pwa-connection-dot]');
    var cache = panel.querySelector('[data-pwa-cache]');
    var installState = panel.querySelector('[data-pwa-install-state]');
    var installButton = panel.querySelector('[data-pwa-install-btn]');
    var updateButton = panel.querySelector('[data-pwa-update-btn]');
    var message = panel.querySelector('[data-pwa-message]');

    if (connection) connection.textContent = connectionLabel();
    if (connectionDot) {
      connectionDot.classList.toggle('is-online', online);
      connectionDot.classList.toggle('is-offline', !online);
    }
    if (cache) cache.textContent = state.cache;
    if (installState) {
      if (state.installed) installState.textContent = 'Installed on this device';
      else if (!state.secureContext) installState.textContent = 'Open through HTTPS or localhost to install';
      else if (!state.swSupported) installState.textContent = 'This browser does not support installation';
      else if (isIos) installState.textContent = 'Use Safari: Share > Add to Home Screen';
      else if (state.installPrompt) installState.textContent = 'Ready to install';
      else installState.textContent = 'Use the browser menu > Install app';
    }
    if (installButton) {
      installButton.hidden = state.installed || !isInstallablePage();
      installButton.textContent = isIos && !state.installPrompt ? 'How to install' : 'Install app';
    }
    if (updateButton) updateButton.hidden = !state.updateReady;
    if (message) message.textContent = state.message;
  }

  function syncSlots() {
    var slots = document.querySelectorAll('[data-pwa-slot]');
    if (slots.length) {
      if (fallback) {
        fallback.remove();
        fallback = null;
      }
    } else if (document.body && !fallback && !document.body.hasAttribute('data-pwa-silent')) {
      makeFallback();
    }
    render();
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.className = 'pwa-panel';
    panel.id = 'tss-pwa-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'tss-pwa-title');
    panel.innerHTML = [
      '<div class="pwa-panel-head">',
      '  <div>',
      '    <div class="pwa-panel-kicker">TSS Library app</div>',
      '    <h2 id="tss-pwa-title">Connection and storage</h2>',
      '  </div>',
      '  <button type="button" class="pwa-close" data-pwa-close aria-label="Close status details">&times;</button>',
      '</div>',
      '<div class="pwa-connection-row">',
      '  <span class="pwa-dot" data-pwa-connection-dot aria-hidden="true"></span>',
      '  <strong data-pwa-connection>Checking...</strong>',
      '  <span>browser network signal</span>',
      '</div>',
      '<dl class="pwa-facts">',
      '  <div><dt>Book records</dt><dd>Saved in IndexedDB on this device</dd></div>',
      '  <div><dt>Offline pages</dt><dd data-pwa-cache>Preparing...</dd></div>',
      '  <div><dt>Pending cloud changes</dt><dd>0 - cloud sync is not configured</dd></div>',
      '  <div><dt>Synchronisation</dt><dd>Local-only. Records are never uploaded.</dd></div>',
      '  <div><dt>Installation</dt><dd data-pwa-install-state>Checking...</dd></div>',
      '</dl>',
      '<p class="pwa-note">This installation works without internet. There is no cloud account or server copy, so records are not shared between computers. Back up from Library Settings.</p>',
      '<div class="pwa-actions">',
      '  <button type="button" class="btn btn-primary btn-sm" data-pwa-install-btn hidden>Install app</button>',
      '  <button type="button" class="btn btn-teal btn-sm" data-pwa-update-btn hidden>Reload to update</button>',
      '  <button type="button" class="btn btn-secondary btn-sm" data-pwa-refresh>Check for updates</button>',
      '</div>',
      '<p class="pwa-message" data-pwa-message aria-live="polite"></p>'
    ].join('');
    document.body.appendChild(panel);

    liveRegion = document.createElement('div');
    liveRegion.className = 'visually-hidden';
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('data-pwa-live', '');
    document.body.appendChild(liveRegion);
  }

  function openPanel(trigger) {
    if (!panel) buildPanel();
    lastFocus = trigger || document.activeElement;
    panel.hidden = false;
    if (lastFocus && lastFocus.setAttribute) lastFocus.setAttribute('aria-expanded', 'true');
    render();
    var close = panel.querySelector('[data-pwa-close]');
    if (close) close.focus();
  }

  function closePanel() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    if (lastFocus && lastFocus.setAttribute) lastFocus.setAttribute('aria-expanded', 'false');
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  function install() {
    if (state.installed) {
      announce('The app is already installed on this device.');
      return;
    }
    if (state.installPrompt) {
      var prompt = state.installPrompt;
      state.installPrompt = null;
      try {
        prompt.prompt();
      } catch {
        announce('The browser could not open its install prompt. Use the browser menu instead.');
        render();
        return;
      }
      prompt.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') {
          state.installed = true;
          announce('Installation accepted. The app will open in its own window.');
        } else {
          announce('Installation was dismissed. You can install later from the browser menu.');
        }
      }).catch(function () {
        announce('The browser could not complete installation.');
      });
      render();
      return;
    }
    if (isIos) {
      announce('On iPhone or iPad, open the Share menu and choose Add to Home Screen.');
      return;
    }
    announce('Open the browser menu and choose Install app or Add to Home screen.');
  }

  async function checkForUpdates() {
    if (!state.registration) {
      announce(state.online ? 'Offline caching is not available on this page.' : 'You are offline. Reconnect before checking for updates.');
      return;
    }
    announce('Checking for an app update...');
    try {
      await state.registration.update();
      window.setTimeout(function () {
        if (!state.updateReady) announce('This installation is up to date.');
      }, 900);
    } catch {
      announce('Could not check for updates. You may be offline.');
    }
  }

  function reloadForUpdate() {
    if (!state.registration || !state.registration.waiting) {
      announce('No newer version is waiting. Reload the page to try again.');
      return;
    }
    state.updateRequested = true;
    state.registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    announce('Applying the update...');
  }

  function watchWorker(worker) {
    if (!worker) return;
    worker.addEventListener('statechange', function () {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        state.updateReady = true;
        state.cache = 'Cached - update ready';
        announce('A newer version is ready. Use Reload to update when convenient.');
      }
    });
  }

  async function registerServiceWorker() {
    if (!state.swSupported) {
      state.cache = 'Offline caching is not supported by this browser';
      render();
      return;
    }
    if (!state.secureContext) {
      state.cache = 'Open with HTTPS or localhost to cache pages';
      render();
      return;
    }
    try {
      var registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none'
      });
      state.registration = registration;
      watchWorker(registration.installing);
      if (registration.waiting) {
        state.updateReady = true;
        state.cache = 'Cached - update ready';
      }
      registration.addEventListener('updatefound', function () {
        watchWorker(registration.installing);
      });

      if (navigator.serviceWorker.controller) {
        state.cache = 'Cached for offline use';
      } else {
        state.cache = 'Caching pages for offline use...';
        await navigator.serviceWorker.ready;
        state.cache = 'Cached for offline use';
      }
      await navigator.serviceWorker.ready;
      state.cache = state.updateReady ? 'Cached - update ready' : 'Cached for offline use';
      state.cacheReady = true;
      render();

      // Check once an hour while a page remains open.
      window.setInterval(function () {
        registration.update().catch(function () {});
      }, 60 * 60 * 1000);
    } catch (error) {
      state.cache = 'Offline cache could not be installed';
      announce('The app still works, but offline page caching is unavailable.');
      if (window.console && console.warn) console.warn('[tss] service worker registration failed', error);
    }
  }

  document.addEventListener('click', function (event) {
    var trigger = event.target.closest('[data-pwa-slot], [data-pwa-fallback]');
    if (trigger) {
      event.preventDefault();
      if (panel && !panel.hidden) closePanel();
      else openPanel(trigger);
      return;
    }
    if (event.target.closest('[data-pwa-close]')) {
      closePanel();
      return;
    }
    if (event.target.closest('[data-pwa-install-btn], [data-pwa-install]')) {
      install();
      return;
    }
    if (event.target.closest('[data-pwa-update-btn]')) {
      reloadForUpdate();
      return;
    }
    if (event.target.closest('[data-pwa-refresh]')) {
      checkForUpdates();
      return;
    }
    if (panel && !panel.hidden && !panel.contains(event.target)) closePanel();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closePanel();
  });

  window.addEventListener('online', function () {
    state.online = true;
    announce('Back online. Book records remain stored on this device.');
    render();
  });

  window.addEventListener('offline', function () {
    state.online = false;
    announce('You are offline. Cached pages and locally saved records remain available.');
    render();
  });

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    state.installPrompt = event;
    render();
  });

  window.addEventListener('appinstalled', function () {
    state.installed = true;
    state.installPrompt = null;
    announce('TSS Library was installed on this device.');
    render();
  });

  document.addEventListener('tss:shell-ready', syncSlots);

  navigator.serviceWorker?.addEventListener('controllerchange', function () {
    if (state.updateRequested) {
      state.updateRequested = false;
      window.location.reload();
    }
  });

  window.TSSPwa = {
    get state() {
      return {
        online: state.online,
        cache: state.cache,
        cacheReady: state.cacheReady,
        updateReady: state.updateReady,
        installed: state.installed,
        secureContext: state.secureContext,
        serviceWorker: state.swSupported
      };
    },
    open: openPanel,
    close: closePanel,
    install: install,
    checkForUpdates: checkForUpdates
  };

  function boot() {
    buildPanel();
    syncSlots();
    registerServiceWorker();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
