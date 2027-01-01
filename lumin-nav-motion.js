/* Shared iPad-inspired section theme, spring highlight pill, and collapsible left rail. */
(function () {
  'use strict';

  const SPRING_LINEAR = 'linear(0, 0.0646 5%, 0.207 10%, 0.3731 15%, 0.5321 20%, 0.669 25%, 0.7784 30%, 0.8608 35%, 0.9197 40%, 0.9596 45%, 0.9849 50%, 0.9998 55%, 1.0075 60%, 1.0106 65%, 1.011 70%, 1.0099 75%, 1.0082 80%, 1.0064 85%, 1.0047 90%, 1.0032 95%, 1)';
  const SPRING_FALLBACK = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const SPRING_DURATION = 460;
  const RAIL_AUTO_COLLAPSE_MS = 5000;

  const TOOTH_GLYPH_PATH = 'M 12 3.84 C 17.28 0.96, 21.12 3.84, 20.64 8.16 C 20.16 14.4, 18.72 22.08, 16.32 22.08 C 14.16 22.08, 13.44 15.84, 12 15.84 C 10.56 15.84, 9.84 22.08, 7.68 22.08 C 5.28 22.08, 3.84 14.4, 3.36 8.16 C 2.88 3.84, 6.72 0.96, 12 3.84 Z';
  const TOOTH_GLYPH_SVG = `<svg class="lumin-sf-icon lumin-tooth-glyph" data-sf-icon="patients" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
    + `<g class="lumin-sym-layer" style="--layer-i:0"><path class="lumin-sym-fill lumin-sym-fill-tooth" d="${TOOTH_GLYPH_PATH}" fill="currentColor"/></g>`
    + `<g class="lumin-sym-layer" style="--layer-i:1"><path class="lumin-sym-outline lumin-sym-keep-outline" d="${TOOTH_GLYPH_PATH}" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/><path class="lumin-sym-fill" d="M 7.6 7.4 C 8.4 6.1, 9.9 5.9, 10.7 6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.55"/></g>`
    + `</svg>`;
  const BRAND_MARK_SVG = '<svg class="lumin-brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M 6 3.6 L 6 20.4 L 19.2 20.4"/></svg>';

  /* Layered SF Symbol reproductions matching LuminPad RootSplitView.swift LuminNavIcon */
  const SF_ICONS = {
    // rectangle.grid.2x2 -> rectangle.grid.2x2.fill (hierarchical)
    dashboard: `<svg class="lumin-sf-icon" data-sf-icon="dashboard" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<rect class="lumin-sym-outline" x="3.2" y="3.2" width="7.4" height="7.4" rx="2.1" stroke="currentColor" stroke-width="1.75"/>`
      + `<rect class="lumin-sym-outline" x="13.4" y="13.4" width="7.4" height="7.4" rx="2.1" stroke="currentColor" stroke-width="1.75"/>`
      + `<rect class="lumin-sym-fill" x="2.9" y="2.9" width="8" height="8" rx="2.3" fill="currentColor"/>`
      + `<rect class="lumin-sym-fill" x="13.1" y="13.1" width="8" height="8" rx="2.3" fill="currentColor"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:1">`
      + `<rect class="lumin-sym-outline" x="13.4" y="3.2" width="7.4" height="7.4" rx="2.1" stroke="currentColor" stroke-width="1.75"/>`
      + `<rect class="lumin-sym-outline" x="3.2" y="13.4" width="7.4" height="7.4" rx="2.1" stroke="currentColor" stroke-width="1.75"/>`
      + `<rect class="lumin-sym-fill lumin-sym-fill-mid" x="13.1" y="2.9" width="8" height="8" rx="2.3" fill="currentColor"/>`
      + `<rect class="lumin-sym-fill lumin-sym-fill-mid" x="2.9" y="13.1" width="8" height="8" rx="2.3" fill="currentColor"/>`
      + `</g></svg>`,

    // tooth glyph -> filled tooth bloom (hierarchical)
    patients: TOOTH_GLYPH_SVG,

    // shippingbox -> shippingbox.fill (hierarchical)
    inventory: `<svg class="lumin-sf-icon" data-sf-icon="inventory" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<path class="lumin-sym-outline" d="M 12 3 L 20 7.5 V 16.5 L 12 21 L 4 16.5 V 7.5 L 12 3 Z" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-outline" d="M 4 7.5 L 12 12 L 20 7.5 M 12 12 V 21" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-fill lumin-sym-fill-secondary" d="M 12 2.8 L 20.3 7.5 V 16.6 L 12 21.3 Z" fill="currentColor"/>`
      + `<path class="lumin-sym-fill" d="M 12 2.8 L 3.7 7.5 V 16.6 L 12 21.3 Z" fill="currentColor"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:1">`
      + `<path class="lumin-sym-fill lumin-sym-fill-mid" d="M 12 2.6 L 20.3 7.3 L 12 12 L 3.7 7.3 Z" fill="currentColor"/>`
      + `<path class="lumin-sym-cutout" d="M 4 7.5 L 12 12 L 20 7.5 M 12 12 V 21" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-outline" d="M 8 5.2 L 16 9.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`
      + `<path class="lumin-sym-cutout" d="M 8.2 5.2 L 16.1 9.6 V 13.1" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>`
      + `</g></svg>`,

    // calendar -> calendar.badge.clock (hierarchical)
    appointments: `<svg class="lumin-sf-icon" data-sf-icon="appointments" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<rect class="lumin-sym-outline" x="3" y="4.5" width="18" height="16.5" rx="3" stroke="currentColor" stroke-width="1.75"/>`
      + `<line class="lumin-sym-outline" x1="3" y1="9.2" x2="21" y2="9.2" stroke="currentColor" stroke-width="1.6"/>`
      + `<line class="lumin-sym-outline" x1="8" y1="2.8" x2="8" y2="6.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`
      + `<line class="lumin-sym-outline" x1="16" y1="2.8" x2="16" y2="6.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`
      + `<rect class="lumin-sym-fill lumin-sym-fill-secondary" x="2.7" y="4.2" width="18.6" height="17" rx="3.2" fill="currentColor"/>`
      + `<path class="lumin-sym-fill" d="M 2.7 7.4 C 2.7 5.63, 4.13 4.2, 5.9 4.2 L 18.1 4.2 C 19.87 4.2, 21.3 5.63, 21.3 7.4 L 21.3 9.4 L 2.7 9.4 Z" fill="currentColor"/>`
      + `<line class="lumin-sym-fill" x1="8" y1="2.6" x2="8" y2="5.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`
      + `<line class="lumin-sym-fill" x1="16" y1="2.6" x2="16" y2="5.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`
      + `<circle class="lumin-sym-fill" cx="7.6" cy="13.2" r="1.25" fill="currentColor"/>`
      + `<circle class="lumin-sym-fill" cx="12" cy="13.2" r="1.25" fill="currentColor"/>`
      + `<circle class="lumin-sym-fill" cx="7.6" cy="17.2" r="1.25" fill="currentColor"/>`
      + `</g>`
      + `<g class="lumin-sym-layer lumin-sym-badge" style="--layer-i:1">`
      + `<circle cx="17.4" cy="17.4" r="5.6" fill="var(--lumin-icon-cutout)"/>`
      + `<circle cx="17.4" cy="17.4" r="4.6" fill="currentColor"/>`
      + `<path class="lumin-sym-cutout" d="M 17.4 14.8 V 17.4 L 19.1 18.5" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>`
      + `</g></svg>`,

    // bubble.left.and.bubble.right -> bubble.left.and.bubble.right.fill (hierarchical)
    whatsapp: `<svg class="lumin-sf-icon" data-sf-icon="whatsapp" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<path class="lumin-sym-outline" d="M 9.6 6.2 H 18.2 C 19.8 6.2, 21 7.4, 21 9 V 14.2 C 21 15.8, 19.8 17, 18.2 17 H 16.4 L 17.8 19.8 L 13.7 17 H 9.6 C 8 17, 6.8 15.8, 6.8 14.2 V 9 C 6.8 7.4, 8 6.2, 9.6 6.2 Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-fill lumin-sym-fill-secondary" d="M 9.6 6.2 H 18.2 C 19.9 6.2, 21.2 7.5, 21.2 9.2 V 14.2 C 21.2 15.9, 19.9 17.2, 18.2 17.2 H 16.3 L 18.1 20.3 L 13.4 17.2 H 9.6 C 7.9 17.2, 6.6 15.9, 6.6 14.2 V 9.2 C 6.6 7.5, 7.9 6.2, 9.6 6.2 Z" fill="currentColor"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:1">`
      + `<path class="lumin-sym-outline" d="M 5.4 3.4 H 13.6 C 15.1 3.4, 16.3 4.6, 16.3 6.1 V 10.7 C 16.3 12.2, 15.1 13.4, 13.6 13.4 H 9.5 L 5.2 16.4 L 6.3 13.4 H 5.4 C 3.9 13.4, 2.7 12.2, 2.7 10.7 V 6.1 C 2.7 4.6, 3.9 3.4, 5.4 3.4 Z" stroke="currentColor" stroke-width="1.7" fill="var(--lumin-icon-cutout)" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-fill" d="M 5.4 3.4 H 13.6 C 15.2 3.4, 16.5 4.7, 16.5 6.3 V 10.7 C 16.5 12.3, 15.2 13.6, 13.6 13.6 H 9.5 L 4.8 16.8 L 6.1 13.6 H 5.4 C 3.8 13.6, 2.5 12.3, 2.5 10.7 V 6.3 C 2.5 4.7, 3.8 3.4, 5.4 3.4 Z" fill="currentColor" stroke="var(--lumin-icon-cutout)" stroke-width="1.15" stroke-linejoin="round"/>`
      + `</g></svg>`,

    // chart.line.uptrend.xyaxis -> chart.line.uptrend.xyaxis.circle.fill
    'clinic-management': `<svg class="lumin-sf-icon" data-sf-icon="clinic-management" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<path class="lumin-sym-outline" d="M 3.5 4 V 19 C 3.5 19.83, 4.17 20.5, 5 20.5 H 20.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<circle class="lumin-sym-fill" cx="12" cy="12" r="9.5" fill="currentColor"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:1">`
      + `<path class="lumin-sym-cutout" d="M 7.1 15.2 L 10.6 11.7 L 13.1 14 L 16.9 9.2" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-cutout" d="M 14.2 9.1 H 17 V 11.9" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`
      + `</g></svg>`,

    // tag -> tag.fill
    prices: `<svg class="lumin-sf-icon" data-sf-icon="prices" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<path class="lumin-sym-outline" d="M 11.8 3.2 H 5.6 C 4.27 3.2, 3.2 4.27, 3.2 5.6 V 11.8 C 3.2 12.44, 3.45 13.05, 3.9 13.5 L 10.5 20.1 C 11.44 21.04, 12.96 21.04, 13.9 20.1 L 20.1 13.9 C 21.04 12.96, 21.04 11.44, 20.1 10.5 L 13.5 3.9 C 13.05 3.45, 12.44 3.2, 11.8 3.2 Z" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-fill" d="M 11.8 2.9 H 5.6 C 4.1 2.9, 2.9 4.1, 2.9 5.6 V 11.8 C 2.9 12.52, 3.19 13.21, 3.7 13.72 L 10.35 20.37 C 11.4 21.42, 13.1 21.42, 14.15 20.37 L 20.37 14.15 C 21.42 13.1, 21.42 11.4, 20.37 10.35 L 13.72 3.7 C 13.21 3.19, 12.52 2.9, 11.8 2.9 Z" fill="currentColor"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:1">`
      + `<circle class="lumin-sym-cutout-dot" cx="8.1" cy="8.1" r="1.65"/>`
      + `</g></svg>`,

    // checkmark.shield -> checkmark.shield.fill
    admin: `<svg class="lumin-sf-icon" data-sf-icon="admin" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<path class="lumin-sym-outline" d="M 12 2.8 L 4.4 5.9 V 11.4 C 4.4 16.4, 7.6 20.3, 12 21.8 C 16.4 20.3, 19.6 16.4, 19.6 11.4 V 5.9 Z" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>`
      + `<path class="lumin-sym-fill" d="M 12 2.4 L 4 5.65 V 11.4 C 4 16.65, 7.38 20.72, 12 22.2 C 16.62 20.72, 20 16.65, 20 11.4 V 5.65 Z" fill="currentColor"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:1">`
      + `<path class="lumin-sym-cutout" d="M 8.5 12.3 L 10.95 14.75 L 15.8 9.7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
      + `</g></svg>`,

    // slider.horizontal.3 (3 staggered layers)
    settings: `<svg class="lumin-sf-icon" data-sf-icon="settings" viewBox="0 0 24 24" fill="none" aria-hidden="true">`
      + `<g class="lumin-sym-layer" style="--layer-i:0">`
      + `<line class="lumin-sym-track" x1="3.5" y1="6.2" x2="20.5" y2="6.2" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"/>`
      + `<circle class="lumin-sym-knob" cx="8.6" cy="6.2" r="2.35" stroke="currentColor" stroke-width="1.75" fill="var(--lumin-icon-cutout)"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:1">`
      + `<line class="lumin-sym-track" x1="3.5" y1="12" x2="20.5" y2="12" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"/>`
      + `<circle class="lumin-sym-knob" cx="15.4" cy="12" r="2.35" stroke="currentColor" stroke-width="1.75" fill="var(--lumin-icon-cutout)"/>`
      + `</g>`
      + `<g class="lumin-sym-layer" style="--layer-i:2">`
      + `<line class="lumin-sym-track" x1="3.5" y1="17.8" x2="20.5" y2="17.8" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"/>`
      + `<circle class="lumin-sym-knob" cx="10.8" cy="17.8" r="2.35" stroke="currentColor" stroke-width="1.75" fill="var(--lumin-icon-cutout)"/>`
      + `</g></svg>`
  };

  function iconSvg(key) {
    return SF_ICONS[key] || SF_ICONS.dashboard;
  }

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
    inventory: {
      accent: '#F59E0B',
      rgb: '245, 158, 11',
      darkAccent: '#F59E0B',
      darkRgb: '245, 158, 11',
      en: 'Inventory',
      ar: 'المخزون',
      subEn: 'Clinic supplies & stock',
      subAr: 'مستلزمات العيادة والمخزون'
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
      accent: '#5856D6',
      rgb: '88, 86, 214',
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
    if (isMobile) return dark ? 0.26 : 0.20;
    if (raised) return expanded ? (dark ? 0.15 : 0.10) : (dark ? 0.22 : 0.16);
    return expanded ? (dark ? 0.18 : 0.15) : (dark ? 0.26 : 0.22);
  }

  function isArabicUi() {
    return document.documentElement.dir === 'rtl' || document.documentElement.lang === 'ar';
  }

  function bounceButtonIcon(button) {
    const icon = button?.querySelector('svg.lumin-sf-icon, svg, .lumin-tooth-glyph');
    if (!icon) return;
    icon.classList.remove('lumin-nav-icon-bouncing');
    void icon.getBoundingClientRect();
    icon.classList.add('lumin-nav-icon-bouncing');
    clearTimeout(icon._luminBounceTimer);
    icon._luminBounceTimer = setTimeout(() => {
      icon.classList.remove('lumin-nav-icon-bouncing');
    }, 650);
  }

  window.LuminNavTheme = {
    destinations,
    SF_ICONS,
    iconSvg,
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
          const slot = btn.querySelector('.lumin-nav-icon-slot');
          if (slot && SF_ICONS[key] && !slot.querySelector('svg.lumin-sf-icon')) {
            slot.innerHTML = SF_ICONS[key];
          }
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
