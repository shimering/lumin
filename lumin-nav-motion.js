/* Shared iPad-inspired section theme, spring highlight pill, and collapsible left rail. */
(function () {
  'use strict';

  const SPRING_LINEAR = 'linear(0, 0.0646 5%, 0.207 10%, 0.3731 15%, 0.5321 20%, 0.669 25%, 0.7784 30%, 0.8608 35%, 0.9197 40%, 0.9596 45%, 0.9849 50%, 0.9998 55%, 1.0075 60%, 1.0106 65%, 1.011 70%, 1.0099 75%, 1.0082 80%, 1.0064 85%, 1.0047 90%, 1.0032 95%, 1)';
  const SPRING_FALLBACK = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const SPRING_DURATION = 460;
  const RAIL_AUTO_COLLAPSE_MS = 5000;

  const TOOTH_GLYPH_PATH = 'M 12 3.84 C 17.28 0.96, 21.12 3.84, 20.64 8.16 C 20.16 14.4, 18.72 22.08, 16.32 22.08 C 14.16 22.08, 13.44 15.84, 12 15.84 C 10.56 15.84, 9.84 22.08, 7.68 22.08 C 5.28 22.08, 3.84 14.4, 3.36 8.16 C 2.88 3.84, 6.72 0.96, 12 3.84 Z';
  const TOOTH_GLYPH_SVG = `<svg class="lumin-tooth-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${TOOTH_GLYPH_PATH}"/></svg>`;
  const BRAND_MARK_SVG = '<svg class="lumin-brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M 6 3.6 L 6 20.4 L 19.2 20.4"/></svg>';

  const destinations = {
    dashboard: {
      accent: '#2563EB',
      rgb: '37, 99, 235',
      darkAccent: '#3B82F6',
      darkRgb: '59, 130, 246',
      en: 'Today',
      ar: 'اليوم',
      subEn: 'Daily queue & KPIs',
      subAr: 'القائمة اليومية والمؤشرات'
    },
    patients: {
      accent: '#7C3AED',
      rgb: '124, 58, 237',
      darkAccent: '#A78BFA',
      darkRgb: '167, 139, 250',
      en: 'Patients',
      ar: 'المرضى',
      subEn: 'Directory & 3D chart',
      subAr: 'الدليل والمخطط السني'
    },
    appointments: {
      accent: '#0EA5E9',
      rgb: '14, 165, 233',
      darkAccent: '#38BDF8',
      darkRgb: '56, 189, 248',
      en: 'Schedule',
      ar: 'المواعيد',
      subEn: 'Doctor calendar',
      subAr: 'تقويم الأطباء'
    },
    whatsapp: {
      accent: '#16A34A',
      rgb: '22, 163, 74',
      darkAccent: '#4ADE80',
      darkRgb: '74, 222, 128',
      en: 'WhatsApp',
      ar: 'واتساب',
      subEn: 'Patient messages',
      subAr: 'رسائل المرضى'
    },
    'clinic-management': {
      accent: '#0F766E',
      rgb: '15, 118, 110',
      darkAccent: '#2DD4BF',
      darkRgb: '45, 212, 191',
      en: 'Clinic',
      ar: 'العيادة',
      subEn: 'Cash & overview',
      subAr: 'الخزينة والنظرة العامة'
    },
    prices: {
      accent: '#6366F1',
      rgb: '99, 102, 241',
      darkAccent: '#818CF8',
      darkRgb: '129, 140, 248',
      en: 'Prices',
      ar: 'الأسعار',
      subEn: 'Clinic fee schedule',
      subAr: 'لائحة أسعار العيادة'
    },
    admin: {
      accent: '#0F172A',
      rgb: '15, 23, 42',
      darkAccent: '#CBD5E1',
      darkRgb: '203, 213, 225',
      en: 'Admin',
      ar: 'الإدارة',
      subEn: 'Access & clinic setup',
      subAr: 'الصلاحيات وإعداد العيادة'
    },
    settings: {
      accent: '#64748B',
      rgb: '100, 116, 139',
      darkAccent: '#94A3B8',
      darkRgb: '148, 163, 184',
      en: 'Settings',
      ar: 'الإعدادات',
      subEn: 'Theme & security',
      subAr: 'المظهر والأمان'
    }
  };

  function getSpringEasing() {
    if (window.CSS && typeof CSS.supports === 'function' && CSS.supports('animation-timing-function', 'linear(0, 1)')) {
      return SPRING_LINEAR;
    }
    return SPRING_FALLBACK;
  }

  function isDarkMode() {
    return document.documentElement.classList.contains('dark');
  }

  function getDestination(key) {
    return destinations[key] || destinations.dashboard;
  }

  function getAccent(key) {
    const meta = getDestination(key);
    const dark = isDarkMode();
    return {
      color: dark ? meta.darkAccent : meta.accent,
      rgb: dark ? meta.darkRgb : meta.rgb
    };
  }

  function resolveViewKey(button) {
    if (!button) return 'dashboard';
    const raw = button.dataset.navAccentView
      || button.dataset.navView
      || button.dataset.view
      || button.id.replace(/^(?:nav-btn|mobile-nav)-/, '');
    if (raw === 'more') return 'settings';
    return destinations[raw] ? raw : 'dashboard';
  }

  function getHighlightAlpha(container, expanded) {
    const dark = isDarkMode();
    const isMobile = Boolean(container.closest('#lumin-mobile-nav'));
    const raised = document.body.classList.contains('lumin-raised');
    if (isMobile) return dark ? 0.24 : 0.16;
    if (raised) return expanded ? (dark ? 0.16 : 0.12) : (dark ? 0.22 : 0.16);
    return expanded ? (dark ? 0.18 : 0.13) : (dark ? 0.24 : 0.18);
  }

  function isArabicUi() {
    return document.documentElement.dir === 'rtl' || document.documentElement.lang === 'ar';
  }

  function bounceButtonIcon(button) {
    const icon = button?.querySelector('svg, .lumin-tooth-glyph');
    if (!icon) return;
    icon.classList.remove('lumin-nav-icon-bouncing');
    void icon.getBoundingClientRect();
    icon.classList.add('lumin-nav-icon-bouncing');
    clearTimeout(icon._luminBounceTimer);
    icon._luminBounceTimer = setTimeout(() => {
      icon.classList.remove('lumin-nav-icon-bouncing');
    }, 520);
  }

  window.LuminNavTheme = {
    destinations,
    SPRING_LINEAR,
    SPRING_FALLBACK,
    SPRING_DURATION,
    TOOTH_GLYPH_PATH,
    TOOTH_GLYPH_SVG,
    BRAND_MARK_SVG,
    getSpringEasing,
    getDestination,
    getAccent,
    resolveViewKey
  };

  /* One persistent tinted surface travels behind the navigation icons. */
  const instances = new WeakMap();

  function create(container) {
    if (!container) return null;
    if (instances.has(container)) return instances.get(container);
    const element = document.createElement('span');
    element.className = 'lumin-nav-highlight';
    element.setAttribute('aria-hidden', 'true');
    element.hidden = true;
    container.prepend(element);
    container.classList.add('lumin-nav-motion');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let previous = null;
    let previousView = null;
    let previousTarget = null;
    let previousExpanded = null;
    let previousDark = null;
    let animation = null;
    let observedTarget = null;

    const resize = new ResizeObserver(schedule);
    resize.observe(container);

    function syncTargetObserver(target) {
      if (observedTarget === target) return;
      if (observedTarget) resize.unobserve(observedTarget);
      observedTarget = target;
      if (observedTarget) resize.observe(observedTarget);
    }

    function applyAccentTokens(viewKey) {
      const { color, rgb } = getAccent(viewKey);
      element.dataset.navAccent = viewKey;
      element.style.setProperty('--nav-accent', color);
      element.style.setProperty('--nav-accent-rgb', rgb);
      container.style.setProperty('--nav-accent', color);
      container.style.setProperty('--nav-accent-rgb', rgb);
      if (container.id === 'app-primary-nav' || container.closest('#lumin-mobile-nav')) {
        const docStyle = document.documentElement.style;
        if (docStyle.getPropertyValue('--lumin-section-accent') !== color) {
          docStyle.setProperty('--lumin-section-accent', color);
        }
        if (docStyle.getPropertyValue('--lumin-section-accent-rgb') !== rgb) {
          docStyle.setProperty('--lumin-section-accent-rgb', rgb);
        }
      }
      return { color, rgb };
    }

    function refresh() {
      const target = container.querySelector(':scope > button[aria-current="page"]:not(.hidden)');
      if (!container.isConnected || !target?.getClientRects().length || !container.getClientRects().length) {
        syncTargetObserver(null);
        animation?.cancel();
        animation = null;
        previous = null;
        previousView = null;
        previousTarget = null;
        element.hidden = true;
        return;
      }
      syncTargetObserver(target);
      if (reducedMotion.matches && animation) {
        animation.cancel();
        animation = null;
      }

      const viewKey = resolveViewKey(target);
      const header = container.closest('#app-header');
      const expanded = Boolean(header && header.classList.contains('is-rail-expanded'));
      const dark = isDarkMode();
      const { rgb } = applyAccentTokens(viewKey);
      const alpha = getHighlightAlpha(container, expanded);
      const bg = `rgba(${rgb}, ${alpha})`;
      const shadow = `0 4px 14px rgba(${rgb}, ${dark ? 0.24 : 0.16})`;

      // Offsets are local CSS pixels, so app zoom and RTL need no special cases.
      const next = [
        target.offsetLeft,
        target.offsetTop,
        target.offsetWidth,
        target.offsetHeight,
        getComputedStyle(target).borderRadius
      ];
      const boxUnchanged = previous && next.every((value, index) => value === previous[index]);
      const themeUnchanged = previousView === viewKey && previousExpanded === expanded && previousDark === dark;
      if (boxUnchanged && themeUnchanged) return;

      const from = getComputedStyle(element);
      const start = {
        transform: from.transform,
        width: from.width,
        height: from.height,
        borderRadius: from.borderRadius,
        backgroundColor: from.backgroundColor
      };
      animation?.cancel();
      animation = null;
      const finish = {
        transform: `translate3d(${next[0]}px, ${next[1]}px, 0)`,
        width: `${next[2]}px`,
        height: `${next[3]}px`,
        borderRadius: next[4],
        backgroundColor: bg
      };
      Object.assign(element.style, finish);
      element.style.boxShadow = shadow;
      element.hidden = false;

      const viewChanged = previousView !== null && (previousView !== viewKey || previousTarget !== target);
      const geometryChanged = previous && !boxUnchanged;
      if (!reducedMotion.matches && typeof element.animate === 'function' && (viewChanged || (geometryChanged && previousTarget === target && previousExpanded === expanded))) {
        const moving = element.animate([start, finish], {
          duration: SPRING_DURATION,
          easing: getSpringEasing()
        });
        animation = moving;
        moving.finished.then(() => {
          if (animation === moving) {
            animation = null;
            moving.cancel();
          }
        }).catch(() => {});
      }

      if (viewChanged && !reducedMotion.matches) {
        bounceButtonIcon(target);
      }

      previous = next;
      previousView = viewKey;
      previousTarget = target;
      previousExpanded = expanded;
      previousDark = dark;
    }

    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        refresh();
      });
    }

    const observer = new MutationObserver(schedule);
    observer.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-current', 'class', 'hidden', 'data-nav-accent-view', 'data-nav-view']
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['dir', 'class', 'style'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-ui-tint'] });
    const header = container.closest('#app-header');
    if (header) {
      observer.observe(header, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('resize', schedule, { passive: true });
    reducedMotion.addEventListener('change', schedule);
    const instance = { element, refresh };
    instances.set(container, instance);
    refresh();
    return instance;
  }

  window.LuminNavHighlight = { create };

  /* Collapsible floating left rail matching Lumin iPad RootSplitView.swift */
  let railInstance = null;

  function initRail(header) {
    if (!header) return null;
    if (railInstance) return railInstance;

    const toggleBtn = document.getElementById('rail-toggle-btn');
    const nav = document.getElementById('app-primary-nav');
    const avatarEl = document.getElementById('current-user-avatar');
    const userBtn = document.getElementById('btn-current-user');
    const userNameEl = document.getElementById('current-user-name');
    let expanded = false;
    let collapseTimer = 0;

    function isPhoneMode() {
      return Boolean(window.LuminMobileNav?.isPhone?.() || document.documentElement.classList.contains('lumin-phone-nav'));
    }

    function clearCollapseTimer() {
      if (collapseTimer) {
        clearTimeout(collapseTimer);
        collapseTimer = 0;
      }
    }

    function bumpInactivityTimer() {
      clearCollapseTimer();
      if (!expanded || isPhoneMode()) return;
      collapseTimer = setTimeout(() => {
        setExpanded(false);
      }, RAIL_AUTO_COLLAPSE_MS);
    }

    function syncAvatar() {
      if (!avatarEl || !userNameEl) return;
      const name = (userNameEl.textContent || '').trim();
      avatarEl.textContent = name ? name.charAt(0).toUpperCase() : 'L';
    }

    function syncLabels() {
      const ar = isArabicUi();
      if (toggleBtn) {
        const label = expanded
          ? (ar ? 'تصغير القائمة' : 'Compact navigation')
          : (ar ? 'توسيع القائمة' : 'Expand navigation');
        toggleBtn.setAttribute('aria-label', label);
        toggleBtn.setAttribute('title', label);
        toggleBtn.setAttribute('aria-expanded', String(expanded));
      }
      if (nav) {
        nav.querySelectorAll(':scope > button[data-nav-view]').forEach((btn) => {
          const key = btn.dataset.navView;
          const meta = destinations[key];
          if (!meta) return;
          const title = ar ? meta.ar : meta.en;
          const sub = ar ? meta.subAr : meta.subEn;
          const titleEl = btn.querySelector('.app-nav-label');
          const subEl = btn.querySelector('.app-nav-subtitle');
          if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
          if (subEl && subEl.textContent !== sub) subEl.textContent = sub;
          btn.setAttribute('aria-label', title);
          btn.setAttribute('title', title);
        });
      }
      syncAvatar();
    }

    function setExpanded(next, restoreFocus = false) {
      const shouldExpand = Boolean(next) && !isPhoneMode();
      if (expanded === shouldExpand) {
        if (shouldExpand) bumpInactivityTimer();
        return;
      }
      expanded = shouldExpand;
      header.classList.toggle('is-rail-expanded', expanded);
      document.body.classList.toggle('lumin-rail-expanded', expanded);
      syncLabels();
      if (expanded) {
        bumpInactivityTimer();
      } else {
        clearCollapseTimer();
        if (restoreFocus) toggleBtn?.focus({ preventScroll: true });
      }
      const highlight = nav ? instances.get(nav) : null;
      highlight?.refresh();
      requestAnimationFrame(() => highlight?.refresh());
    }

    function toggle() {
      setExpanded(!expanded);
    }

    toggleBtn?.addEventListener('click', (event) => {
      event.stopPropagation();
      toggle();
    });

    header.addEventListener('pointerdown', () => {
      if (expanded) bumpInactivityTimer();
    }, { passive: true });
    header.addEventListener('keydown', () => {
      if (expanded) bumpInactivityTimer();
    });
    header.addEventListener('focusin', () => {
      if (expanded) bumpInactivityTimer();
    });

    document.addEventListener('pointerdown', (event) => {
      if (!expanded) return;
      const target = event.target;
      if (header.contains(target)) return;
      if (target.closest?.('#quick-create-menu, #lumin-account-overlay, [role="dialog"]')) return;
      setExpanded(false);
    }, { passive: true });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && expanded) {
        event.preventDefault();
        setExpanded(false, header.contains(document.activeElement));
      }
    });

    window.addEventListener('resize', () => {
      if (expanded && isPhoneMode()) setExpanded(false);
    }, { passive: true });

    const observer = new MutationObserver(() => {
      syncLabels();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['dir', 'lang'] });
    if (userNameEl) {
      observer.observe(userNameEl, { childList: true, characterData: true, subtree: true });
    }
    if (userBtn) {
      observer.observe(userBtn, { attributes: true, attributeFilter: ['style', 'data-user-color'] });
    }

    syncLabels();
    railInstance = { setExpanded, toggle, isExpanded: () => expanded, syncLabels, syncAvatar };
    return railInstance;
  }

  window.LuminNavRail = { init: initRail, get instance() { return railInstance; } };

  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.getElementById('app-primary-nav');
    const header = document.getElementById('app-header');
    if (nav) create(nav);
    if (header) initRail(header);
  });
})();
