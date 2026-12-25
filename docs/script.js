(function () {
  'use strict';

  var root = document.documentElement;
  var THEME_KEY = 'briton-site-theme';
  var THEMES = ['premium', 'ember', 'royal', 'tide', 'venom'];
  var RELEASE_API = 'https://api.github.com/repos/KostyaProcrom/BritonLauncher/releases/latest';
  var FALLBACK_VERSION = 'v2.2.0';
  var FALLBACK_SIZE = '118 МБ';

  root.classList.add('js');

  function readStoredTheme() {
    try {
      var stored = window.localStorage.getItem(THEME_KEY);
      return THEMES.indexOf(stored) !== -1 ? stored : null;
    } catch (error) {
      return null;
    }
  }

  function syncThemeButtons(theme) {
    var buttons = document.querySelectorAll('[data-set-theme]');
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      var active = button.getAttribute('data-set-theme') === theme;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function applyTheme(theme, persist) {
    if (THEMES.indexOf(theme) === -1) theme = 'premium';
    root.setAttribute('data-theme', theme);
    if (persist) {
      try {
        window.localStorage.setItem(THEME_KEY, theme);
      } catch (error) {
        /* Storage can be unavailable in private mode — theming still works. */
      }
    }
    syncThemeButtons(theme);
  }

  // Apply the saved theme before first paint (this script is loaded in <head>).
  root.setAttribute('data-theme', readStoredTheme() || 'premium');

  var closeMobileNav = function () {};
  var closeLightbox = function () {};

  function focusQuietly(element) {
    if (!element || typeof element.focus !== 'function') return;
    try {
      element.focus({ preventScroll: true });
    } catch (error) {
      element.focus();
    }
  }

  function initThemeButtons() {
    syncThemeButtons(root.getAttribute('data-theme') || 'premium');
    var buttons = document.querySelectorAll('[data-set-theme]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function () {
        applyTheme(this.getAttribute('data-set-theme'), true);
      });
    }
  }

  function initHeader() {
    var header = document.getElementById('site-header');
    if (!header) return;
    var update = function () {
      var y = window.scrollY || window.pageYOffset || 0;
      header.classList.toggle('scrolled', y > 12);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
  }

  function initNav() {
    var burger = document.getElementById('burger');
    var nav = document.getElementById('nav');
    if (!burger || !nav) return;
    var header = document.getElementById('site-header');

    var setNav = function (open) {
      nav.classList.toggle('open', open);
      burger.classList.toggle('open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      burger.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
    };

    closeMobileNav = function () {
      if (nav.classList.contains('open')) setNav(false);
    };

    burger.addEventListener('click', function () {
      setNav(!nav.classList.contains('open'));
    });

    var links = nav.querySelectorAll('a');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function () {
        setNav(false);
      });
    }

    document.addEventListener('click', function (event) {
      if (!nav.classList.contains('open')) return;
      if (header && header.contains(event.target)) return;
      setNav(false);
    });

    window.addEventListener(
      'resize',
      function () {
        if (window.innerWidth > 900) setNav(false);
      },
      { passive: true },
    );
  }

  function initReveal() {
    var reveals = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
    if (!reveals.length) return;

    var reduceMotion = false;
    try {
      reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (error) {
      reduceMotion = false;
    }

    if (!('IntersectionObserver' in window) || reduceMotion) {
      for (var i = 0; i < reveals.length; i++) reveals[i].classList.add('is-visible');
      return;
    }

    root.classList.add('reveal-ready');

    var observer = new IntersectionObserver(
      function (entries, instance) {
        for (var j = 0; j < entries.length; j++) {
          if (entries[j].isIntersecting) {
            entries[j].target.classList.add('is-visible');
            instance.unobserve(entries[j].target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -36px 0px' },
    );

    for (var k = 0; k < reveals.length; k++) observer.observe(reveals[k]);

    // Safety net: never leave content hidden if an observer callback is missed.
    window.setTimeout(function () {
      for (var n = 0; n < reveals.length; n++) {
        if (!reveals[n].classList.contains('is-visible')) {
          reveals[n].classList.add('is-visible');
          observer.unobserve(reveals[n]);
        }
      }
    }, 4000);
  }

  function initTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.shot-tab[data-tab]'));
    var panels = Array.prototype.slice.call(document.querySelectorAll('[data-shot-panel]'));
    var shotTitle = document.querySelector('[data-shot-title]');
    if (!tabs.length) return;

    var activateTab = function (key, moveFocus) {
      var target = null;
      for (var i = 0; i < tabs.length; i++) {
        if (tabs[i].getAttribute('data-tab') === key) {
          target = tabs[i];
          break;
        }
      }
      if (!target) return;

      for (var j = 0; j < tabs.length; j++) {
        var on = tabs[j] === target;
        tabs[j].classList.toggle('active', on);
        tabs[j].setAttribute('aria-selected', on ? 'true' : 'false');
        tabs[j].setAttribute('tabindex', on ? '0' : '-1');
      }

      for (var k = 0; k < panels.length; k++) {
        panels[k].hidden = panels[k].getAttribute('data-shot-panel') !== key;
      }

      var label = target.querySelector('.shot-tab-text b');
      if (shotTitle && label) shotTitle.textContent = label.textContent;

      if (moveFocus) focusQuietly(target);
    };

    for (var t = 0; t < tabs.length; t++) {
      (function (index) {
        var tab = tabs[index];
        tab.addEventListener('click', function () {
          activateTab(tab.getAttribute('data-tab'), false);
        });
        tab.addEventListener('keydown', function (event) {
          var next = -1;
          switch (event.key) {
            case 'ArrowDown':
            case 'ArrowRight':
              next = (index + 1) % tabs.length;
              break;
            case 'ArrowUp':
            case 'ArrowLeft':
              next = (index - 1 + tabs.length) % tabs.length;
              break;
            case 'Home':
              next = 0;
              break;
            case 'End':
              next = tabs.length - 1;
              break;
            default:
              return;
          }
          event.preventDefault();
          activateTab(tabs[next].getAttribute('data-tab'), true);
        });
      })(t);
    }

    var initial = null;
    for (var a = 0; a < tabs.length; a++) {
      if (tabs[a].classList.contains('active')) {
        initial = tabs[a];
        break;
      }
    }
    activateTab((initial || tabs[0]).getAttribute('data-tab'), false);
  }

  function initLightbox() {
    var lightbox = document.getElementById('lightbox');
    var lightboxImg = document.getElementById('lightbox-img');
    if (!lightbox || !lightboxImg) return;
    var closeButton = lightbox.querySelector('[data-lightbox-close]');
    var triggers = document.querySelectorAll('[data-lightbox]');
    var lastTrigger = null;

    closeLightbox = function () {
      if (lightbox.hidden) return;
      lightbox.hidden = true;
      document.body.classList.remove('lightbox-open');
      var restore = lastTrigger;
      lastTrigger = null;
      focusQuietly(restore);
    };

    var openLightbox = function (trigger) {
      var panel = trigger.closest ? trigger.closest('[data-shot-panel]') : null;
      var image = panel ? panel.querySelector('img') : trigger.querySelector('img');
      if (!image) return;
      lastTrigger = trigger;
      lightboxImg.src = image.currentSrc || image.src;
      lightboxImg.alt = image.alt || 'Скриншот BritonLauncher';
      lightbox.hidden = false;
      document.body.classList.add('lightbox-open');
      focusQuietly(closeButton);
    };

    for (var i = 0; i < triggers.length; i++) {
      (function (trigger) {
        trigger.addEventListener('click', function () {
          openLightbox(trigger);
        });
      })(triggers[i]);
    }

    if (closeButton) closeButton.addEventListener('click', closeLightbox);

    lightbox.addEventListener('click', function (event) {
      if (event.target === lightbox) closeLightbox();
    });
  }

  function fallbackCopy(text) {
    var area = document.createElement('textarea');
    area.className = 'clipboard-helper';
    area.value = text;
    area.setAttribute('readonly', '');
    document.body.appendChild(area);
    area.focus();
    area.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  var toastTimer = null;

  function showToast(message) {
    var toast = document.getElementById('copy-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.hidden = true;
      toastTimer = null;
    }, 3200);
  }

  function copyToClipboard(text) {
    return new Promise(function (resolve) {
      var canUseClipboard = navigator.clipboard && typeof navigator.clipboard.writeText === 'function';
      if (canUseClipboard) {
        navigator.clipboard.writeText(text).then(
          function () {
            resolve(true);
          },
          function () {
            resolve(fallbackCopy(text));
          },
        );
      } else {
        resolve(fallbackCopy(text));
      }
    });
  }

  function initCopy() {
    var buttons = document.querySelectorAll('[data-copy]');
    for (var b = 0; b < buttons.length; b++) {
      (function (button) {
        var sourceId = button.getAttribute('data-copy');
        var source = sourceId ? document.getElementById(sourceId) : null;
        if (!source) return;
        var defaultLabel = button.textContent;
        var timer = null;

        var feedback = function (ok) {
          if (timer) window.clearTimeout(timer);
          button.textContent = ok ? 'Скопировано' : 'Не удалось';
          button.classList.toggle('copied', ok);
          if (ok) {
            var message = button.getAttribute('data-copy-toast');
            if (message) showToast(message);
          }
          timer = window.setTimeout(function () {
            button.textContent = defaultLabel;
            button.classList.remove('copied');
            timer = null;
          }, 1900);
        };

        button.addEventListener('click', function () {
          var text = source.textContent || '';
          copyToClipboard(text).then(feedback);
        });
      })(buttons[b]);
    }
  }

  function formatSize(bytes) {
    var mb = bytes / (1024 * 1024);
    if (mb >= 1024) {
      var gb = mb / 1024;
      return (gb >= 10 ? String(Math.round(gb)) : gb.toFixed(1).replace('.', ',')) + ' ГБ';
    }
    if (mb >= 10) return String(Math.round(mb)) + ' МБ';
    return mb.toFixed(1).replace('.', ',') + ' МБ';
  }

  function setText(selector, value) {
    var nodes = document.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = value;
  }

  function updateRelease(release) {
    if (!release || typeof release !== 'object') return;
    var assets = Array.isArray(release.assets) ? release.assets : [];
    var asset = null;

    for (var i = 0; i < assets.length; i++) {
      var candidate = assets[i];
      if (!candidate || typeof candidate.name !== 'string') continue;
      if (/\.exe$/i.test(candidate.name) && /setup|installer/i.test(candidate.name)) {
        asset = candidate;
        break;
      }
    }
    if (!asset) {
      for (var j = 0; j < assets.length; j++) {
        if (assets[j] && typeof assets[j].name === 'string' && /\.exe$/i.test(assets[j].name)) {
          asset = assets[j];
          break;
        }
      }
    }
    if (!asset) return;

    var url = asset.browser_download_url;
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return;

    var tag = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
    var version = tag ? (/^v/i.test(tag) ? tag : 'v' + tag) : FALLBACK_VERSION;
    var size = typeof asset.size === 'number' && asset.size > 0 ? formatSize(asset.size) : FALLBACK_SIZE;

    var links = document.querySelectorAll('[data-download]');
    for (var k = 0; k < links.length; k++) links[k].setAttribute('href', url);

    setText('[data-release-version]', version);
    setText('[data-release-size]', size);
    setText('[data-release-line]', version + ' · ' + size);
  }

  function initRelease() {
    if (typeof window.fetch !== 'function') return;
    var controller = typeof window.AbortController === 'function' ? new window.AbortController() : null;
    var options = {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    };
    var timer = null;
    if (controller) {
      options.signal = controller.signal;
      timer = window.setTimeout(function () {
        controller.abort();
      }, 8000);
    }

    try {
      window
        .fetch(RELEASE_API, options)
        .then(function (response) {
          if (!response.ok) throw new Error('GitHub API responded with ' + response.status);
          return response.json();
        })
        .then(function (release) {
          updateRelease(release);
        })
        .catch(function () {
          /* Keep the static v2.2.0 fallback baked into the page. */
        })
        .then(function () {
          if (timer) window.clearTimeout(timer);
        });
    } catch (error) {
      if (timer) window.clearTimeout(timer);
    }
  }

  function initKeyboard() {
    document.addEventListener('keydown', function (event) {
      var key = event.key;
      if (key === 'Escape' || key === 'Esc') {
        var lightbox = document.getElementById('lightbox');
        if (lightbox && !lightbox.hidden) {
          event.preventDefault();
          closeLightbox();
          return;
        }
        closeMobileNav();
        return;
      }

      var dialog = document.getElementById('lightbox');
      if (key === 'Tab' && dialog && !dialog.hidden) {
        var closeButton = dialog.querySelector('[data-lightbox-close]');
        if (closeButton) {
          event.preventDefault();
          focusQuietly(closeButton);
        }
      }
    });
  }

  function init() {
    try {
      initThemeButtons();
    } catch (error) {
      /* noop */
    }
    try {
      initHeader();
    } catch (error) {
      /* noop */
    }
    try {
      initNav();
    } catch (error) {
      /* noop */
    }
    try {
      initTabs();
    } catch (error) {
      /* noop */
    }
    try {
      initLightbox();
    } catch (error) {
      /* noop */
    }
    try {
      initCopy();
    } catch (error) {
      /* noop */
    }
    try {
      initKeyboard();
    } catch (error) {
      /* noop */
    }
    try {
      initReveal();
    } catch (error) {
      root.classList.remove('reveal-ready');
    }
    try {
      initRelease();
    } catch (error) {
      /* noop */
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
