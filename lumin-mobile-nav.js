/* A phone-only floating Liquid Glass dock styled to match the Lumin iPad SwiftUI rail. */
(function () {
  'use strict';
  const destinations = [
    ['dashboard', 'layout-dashboard', 'Today', 'اليوم', 'Dashboard'],
    ['patients', 'tooth', 'Patients', 'المرضى', 'Patients'],
    ['appointments', 'calendar-days', 'Schedule', 'المواعيد', 'Appointments'],
    ['whatsapp', 'message-circle', 'Chats', 'المحادثات', 'WhatsApp'],
    ['inventory', 'package', 'Inventory', 'المخزون', 'Inventory'],
    ['clinic-management', 'trending-up', 'Clinic', 'العيادة', 'Clinic Management'],
    ['prices', 'tag', 'Prices', 'الأسعار', 'Prices'],
    ['admin', 'shield-check', 'Admin', 'الإدارة', 'Admin'],
    ['settings', 'sliders-horizontal', 'Settings', 'الإعدادات', 'My Settings']
  ];

  function isPhone() {
    const ua = navigator.userAgent || '';
    const ipad = /iPad/i.test(ua) || (/Macintosh|MacIntel/i.test(ua + ' ' + navigator.platform) && navigator.maxTouchPoints > 1);
    if (ipad || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return false;
    return window.matchMedia('(max-width: 767px)').matches
      || (window.matchMedia('(max-width: 1023px)').matches && /iPhone|iPod|Android.*Mobile/i.test(ua));
  }

  function iconMarkup(item) {
    const viewKey = item[0];
    const iconName = item[1];
    if (viewKey !== 'more' && viewKey !== 'new' && window.LuminNavTheme?.iconSvg) {
      return window.LuminNavTheme.iconSvg(viewKey);
    }
    if (iconName === 'tooth') {
      return window.LuminNavTheme?.TOOTH_GLYPH_SVG
        || '<svg class="lumin-sf-icon lumin-tooth-glyph" data-sf-icon="patients" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M 12 3.84 C 17.28 0.96, 21.12 3.84, 20.64 8.16 C 20.16 14.4, 18.72 22.08, 16.32 22.08 C 14.16 22.08, 13.44 15.84, 12 15.84 C 10.56 15.84, 9.84 22.08, 7.68 22.08 C 5.28 22.08, 3.84 14.4, 3.36 8.16 C 2.88 3.84, 6.72 0.96, 12 3.84 Z"/></svg>';
    }
    return '<i data-lucide="' + iconName + '" aria-hidden="true"></i>';
  }

  function create(options) {
    const root = document.documentElement;
    const dock = document.createElement('nav');
    dock.id = 'lumin-mobile-nav';
    dock.hidden = true;
    dock.innerHTML = '<div class="lumin-mobile-nav-bar"></div><div id="lumin-mobile-nav-more" class="lumin-mobile-nav-menu" hidden></div>';
    document.body.appendChild(dock);
    const bar = dock.firstElementChild;
    const menu = dock.lastElementChild;
    const highlight = window.LuminNavHighlight?.create(bar);
    menu.setAttribute('role', 'group');
    let frame = 0, snapshot = '', geometry = '', menuOpen = false, activeView = '', rendering = false;
    let keyboardBaselineWidth = innerWidth, keyboardBaselineHeight = innerHeight;

    function closeMenu(returnFocus = false) {
      menuOpen = false;
      menu.hidden = true;
      const trigger = bar.querySelector('[data-more]');
      trigger?.setAttribute('aria-expanded', 'false');
      if (returnFocus) trigger?.focus({ preventScroll: true });
    }

    function button(item, ar, active, inMenu = false) {
      const el = document.createElement('button');
      el.type = 'button';
      el.dataset.view = item[0];
      el.dataset.navView = item[0];
      el.id = 'mobile-nav-' + item[0];
      el.className = inMenu ? 'lumin-mobile-nav-menu-item' : 'lumin-mobile-nav-button';
      el.setAttribute('aria-label', ar ? item[3] : (item[4] || item[2]));
      if (active) el.setAttribute('aria-current', 'page');
      el.innerHTML = iconMarkup(item) + '<span></span>';
      el.lastElementChild.textContent = ar ? item[3] : item[2];
      return el;
    }

    function render() {
      const ar = options.getLanguage() === 'ar' || root.dir === 'rtl';
      const permitted = destinations.filter(item => {
        const source = options.source.querySelector('#nav-btn-' + item[0]);
        return source && !source.classList.contains('hidden');
      });
      const active = options.source.querySelector('[aria-current="page"]')?.id.replace('nav-btn-', '') || '';
      if (activeView !== active) { closeMenu(); activeView = active; }
      const sourceBadge = options.source.querySelector('#nav-whatsapp-unread-badge');
      const unread = sourceBadge && !sourceBadge.classList.contains('hidden') ? sourceBadge.textContent.trim() : '';
      const quickSource = options.source.querySelector('#nav-btn-quick-create');
      const quick = !!quickSource && !quickSource.classList.contains('hidden');
      const expanded = quickSource?.getAttribute('aria-expanded') === 'true';
      const next = JSON.stringify([ar, permitted.map(item => item[0]), active, unread, quick, expanded]);
      if (snapshot === next) return;
      snapshot = next;
      const focused = dock.contains(document.activeElement) ? document.activeElement.id : '';
      rendering = true;
      try {
        if (highlight) {
          while (bar.firstChild) {
            if (bar.firstChild === highlight.element) {
              if (bar.firstChild.nextSibling) bar.firstChild.nextSibling.remove();
              else break;
            } else {
              bar.firstChild.remove();
            }
          }
          if (highlight.element.parentNode !== bar) bar.prepend(highlight.element);
        } else {
          bar.replaceChildren();
        }
        menu.replaceChildren();
        dock.dir = ar ? 'rtl' : 'ltr';
        dock.setAttribute('aria-label', ar ? 'التنقل الرئيسي' : 'Main navigation');
        menu.setAttribute('aria-label', ar ? 'المزيد من الصفحات' : 'More pages');
        for (const item of permitted) {
          const inMenu = destinations.indexOf(item) >= 4;
          const el = button(item, ar, active === item[0], inMenu);
          if (item[0] === 'whatsapp' && unread) {
            const badge = document.createElement('span');
            badge.className = 'lumin-mobile-nav-badge';
            badge.textContent = unread;
            el.appendChild(badge);
            el.setAttribute('aria-label', (ar ? 'واتساب، غير مقروءة: ' : 'WhatsApp, unread: ') + unread);
          }
          (inMenu ? menu : bar).appendChild(el);
        }
        if (menu.childElementCount) {
          const overflowActive = permitted.some(item => destinations.indexOf(item) >= 4 && item[0] === active);
          const more = button(['more', 'ellipsis', 'More', 'المزيد'], ar, overflowActive);
          delete more.dataset.view;
          more.dataset.more = '';
          if (overflowActive) more.dataset.navAccentView = active;
          more.setAttribute('aria-controls', menu.id);
          more.setAttribute('aria-expanded', String(menuOpen));
          bar.appendChild(more);
        } else closeMenu();
        if (quick) {
          const add = button(['new', 'plus', 'New', 'جديد', 'Quick actions'], ar, false);
          delete add.dataset.view;
          delete add.dataset.navView;
          add.dataset.quick = '';
          add.classList.add('lumin-mobile-nav-create');
          add.setAttribute('aria-haspopup', 'menu');
          add.setAttribute('aria-expanded', String(expanded));
          bar.appendChild(add);
        }
        if (window.lucide) window.lucide.createIcons();
        if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
      } finally {
        rendering = false;
      }
    }

    function measure() {
      if (rendering) return;
      const phone = isPhone();
      root.classList.toggle('lumin-phone-nav', phone);
      const zoom = Number.parseFloat(getComputedStyle(root).zoom) || 1;
      const viewport = window.getAppViewportBounds?.() || window.visualViewport;
      const width = viewport?.width > 0 ? viewport.width : innerWidth;
      const height = viewport?.height > 0 ? viewport.height : innerHeight;
      const left = viewport?.offsetLeft || 0;
      const top = viewport?.offsetTop || 0;
      const focused = document.activeElement;
      const typing = focused?.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"]');
      if (Math.abs(innerWidth - keyboardBaselineWidth) > 80) {
        keyboardBaselineWidth = innerWidth;
        keyboardBaselineHeight = innerHeight;
      }
      if (!typing) keyboardBaselineHeight = Math.max(innerHeight, height);
      // Some Android browsers shrink innerHeight along with visualViewport on keyboard entry.
      const keyboard = phone && (document.body.classList.contains('whatsapp-keyboard-open') || (typing && Math.max(innerHeight, keyboardBaselineHeight) - height > 140));
      document.body.classList.toggle('lumin-mobile-keyboard-open', !!keyboard);
      dock.hidden = !phone || options.shell.classList.contains('hidden') || !!keyboard;
      if (dock.hidden) {
        closeMenu();
        if (geometry !== 'hidden') { geometry = 'hidden'; options.onLayout(); }
        return;
      }
      dock.style.setProperty('--lumin-mobile-nav-scale', String(zoom));
      render();
      const style = getComputedStyle(dock);
      const bottomGap = Math.max(12, Number.parseFloat(style.getPropertyValue('--nav-safe-bottom')) || 0);
      const sideGap = Math.max(12, Number.parseFloat(style.getPropertyValue('--nav-safe-left')) || 0, Number.parseFloat(style.getPropertyValue('--nav-safe-right')) || 0);
      const dockWidth = Math.min(480, width - sideGap * 2);
      dock.style.width = dockWidth / zoom + 'px';
      highlight?.refresh();
      const dockHeight = bar.getBoundingClientRect().height;
      // Explicit visible-viewport coordinates avoid standalone browser bottom/height races.
      const dockTop = Math.max(top, top + height - bottomGap - dockHeight);
      dock.style.left = (left + width / 2) / zoom + 'px';
      dock.style.top = dockTop / zoom + 'px';
      dock.style.setProperty('--nav-menu-height', Math.max(44, dockTop - top - 20) / zoom + 'px');
      const next = [dockTop, dockHeight, dockWidth, zoom].join(':');
      if (geometry !== next) { geometry = next; options.onLayout(); }
    }

    function refresh() {
      // Route entry gets an immediate measurement and a settling pass after paint.
      measure();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        measure();
        frame = requestAnimationFrame(() => { frame = 0; measure(); });
      });
    }

    dock.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      if (target.hasAttribute('data-more')) {
        options.closeQuickCreate();
        menuOpen = !menuOpen;
        menu.hidden = !menuOpen;
        target.setAttribute('aria-expanded', String(menuOpen));
        if (menuOpen) menu.querySelector('button')?.focus({ preventScroll: true });
      } else if (target.hasAttribute('data-quick')) {
        closeMenu();
        options.onQuickCreate(target);
        refresh();
      } else if (target.dataset.view) {
        closeMenu(menu.contains(target));
        // Preserve the application's permission checks and special appointment routing.
        options.source.querySelector('#nav-btn-' + target.dataset.view)?.click();
        refresh();
      }
    });
    document.addEventListener('pointerdown', event => { if (!dock.contains(event.target)) closeMenu(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && menuOpen) { event.preventDefault(); closeMenu(true); } });
    const observer = new MutationObserver(refresh);
    observer.observe(options.source, { attributes: true, attributeFilter: ['class', 'aria-current', 'aria-expanded'], childList: true, characterData: true, subtree: true });
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'style', 'dir', 'lang'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    observer.observe(options.shell, { attributes: true, attributeFilter: ['class'] });
    for (const event of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(event, refresh, { passive: true });
    window.visualViewport?.addEventListener('resize', refresh, { passive: true });
    window.visualViewport?.addEventListener('scroll', refresh, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    document.addEventListener('focusin', refresh);
    document.addEventListener('focusout', refresh);
    refresh();
    return { refresh, closeMenu };
  }
  window.LuminMobileNav = { create, isPhone };
})();
