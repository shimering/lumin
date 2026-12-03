// A selection-aware action rail. Catalog and chart writes use the existing chart workflow.
const clinicalActionsPanel = { open: false, selectionKey: '', patientId: null, query: '', specialty: '', scopeFilter: '', openedFromWholeMouthPill: false };
const CLINICAL_ACTIONS_USAGE_STORAGE_KEY = 'lumin_clinical_actions_usage_v1';
const clinicalActionsUsageSession = Object.create(null);
let clinicalActionsSheetGesture = null;
let clinicalActionsSheetEnter = null;
let clinicalActionsSheetExit = null;
let clinicalActionsPillBounce = null;
let clinicalActionsPillFlashTimer = null;
const clinicalActionsSearchViewport = { baselineHeight: window.innerHeight, active: false, frame: null, timers: [], viewport: null };

function updateClinicalActionsSearchViewport() {
  const root = document.documentElement;
  const panel = document.getElementById('action-palette-card');
  const search = document.getElementById('chart-actions-search');
  const focused = document.activeElement === search;
  const viewport = window.visualViewport;
  const bounds = typeof getAppViewportBounds === 'function' ? getAppViewportBounds() : {
    height: viewport?.height || window.innerHeight, width: viewport?.width || window.innerWidth,
    offsetTop: viewport?.offsetTop || 0, offsetLeft: viewport?.offsetLeft || 0
  };
  const keyboard = Math.max(window.innerHeight, clinicalActionsSearchViewport.baselineHeight) - bounds.height > 120;
  if (clinicalActionsIsMobile()) {
    if (typeof updateAppViewportDimensions === 'function') updateAppViewportDimensions();
    if (!clinicalActionsPanel.open || (!focused && !keyboard && !document.body.classList.contains('lumin-mobile-keyboard-open'))) {
      root.classList.remove('chart-actions-mobile-searching');
    }
  } else {
    root.classList.remove('chart-actions-mobile-searching');
  }
  const active = Boolean(panel && focused && clinicalActionsPanel.open && !clinicalActionsIsMobile() && keyboard
    && !document.getElementById('view-chart')?.classList.contains('hidden'));
  clinicalActionsSearchViewport.active = active;
  root.classList.toggle('chart-actions-tablet-search', active);
  if (!active) {
    if (!focused) clinicalActionsSearchViewport.baselineHeight = window.innerHeight;
    return;
  }
  // Reserve the visible area for search and its results. The rail heading moves
  // above it; the procedure summary and neighboring panels remain below it.
  const rail = panel.closest('.chart-side-panels').getBoundingClientRect();
  const zoom = Number.parseFloat(getComputedStyle(root).zoom) || 1;
  const width = Math.min(rail.width, bounds.width - 16);
  const left = Math.max(bounds.offsetLeft + 8, Math.min(rail.left, bounds.offsetLeft + bounds.width - width - 8));
  const heading = panel.querySelector('.chart-actions-header').offsetHeight;
  panel.style.setProperty('--chart-search-left', `${left / zoom}px`);
  panel.style.setProperty('--chart-search-top', `${(bounds.offsetTop + 8) / zoom - heading}px`);
  panel.style.setProperty('--chart-search-width', `${width / zoom}px`);
  panel.style.setProperty('--chart-search-height', `${Math.max(0, bounds.height - 16) / zoom}px`);
}

function scheduleClinicalActionsSearchViewport() {
  if (clinicalActionsSearchViewport.frame !== null) return;
  clinicalActionsSearchViewport.frame = requestAnimationFrame(() => {
    clinicalActionsSearchViewport.frame = null;
    updateClinicalActionsSearchViewport();
  });
}

function setupClinicalActionsSearchViewport() {
  const search = document.getElementById('chart-actions-search');
  if (!search || search.dataset.viewportReady) return;
  search.dataset.viewportReady = 'true';
  const bindViewport = () => {
    const viewport = window.visualViewport;
    if (clinicalActionsSearchViewport.viewport === viewport) return;
    clinicalActionsSearchViewport.viewport?.removeEventListener('resize', scheduleClinicalActionsSearchViewport);
    clinicalActionsSearchViewport.viewport?.removeEventListener('scroll', scheduleClinicalActionsSearchViewport);
    clinicalActionsSearchViewport.viewport = viewport;
    viewport?.addEventListener('resize', scheduleClinicalActionsSearchViewport, { passive: true });
    viewport?.addEventListener('scroll', scheduleClinicalActionsSearchViewport, { passive: true });
  };
  let searchTouchTap = false;
  search.addEventListener('pointerdown', event => {
    searchTouchTap = event.pointerType === 'touch';
  }, { passive: true });
  search.addEventListener('focus', () => {
    clinicalActionsSearchViewport.baselineHeight = Math.max(window.innerHeight, window.visualViewport?.height || 0);
    if (clinicalActionsIsMobile() && clinicalActionsPanel.open && searchTouchTap) {
      searchTouchTap = false;
      if (typeof updateAppViewportDimensions === 'function') updateAppViewportDimensions();
      document.documentElement.classList.add('chart-actions-mobile-searching');
      const content = document.querySelector('#action-palette-card .chart-actions-content');
      if (content) content.scrollTop = 0;
    }
    bindViewport();
    updateClinicalActionsSearchViewport();
  });
  search.addEventListener('blur', () => {
    clinicalActionsSearchViewport.timers.forEach(clearTimeout);
    scheduleClinicalActionsSearchViewport();
    clinicalActionsSearchViewport.timers = [120, 350, 600].map(delay => setTimeout(scheduleClinicalActionsSearchViewport, delay));
  });
  bindViewport();
}

function cancelClinicalActionsSheetEnter() {
  const enter = clinicalActionsSheetEnter;
  if (!enter) return;
  clinicalActionsSheetEnter = null;
  enter.animation.cancel();
  enter.panel.classList.remove('is-sheet-morphing');
}

function cancelClinicalActionsSheetExit() {
  cancelClinicalActionsSheetEnter();
  const exit = clinicalActionsSheetExit;
  if (!exit) return;
  clinicalActionsSheetExit = null;
  exit.animation.cancel();
  exit.panel.inert = exit.inert;
  exit.panel.classList.remove('is-sheet-morphing');
  clearClinicalActionsSheetGesture();
}

function clinicalActionsPrefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function measureWholeMouthPillRect(pill) {
  if (!pill) return null;
  const wasHidden = pill.hidden;
  const prevVisibility = pill.style.visibility;
  if (wasHidden) {
    pill.style.visibility = 'hidden';
    pill.hidden = false;
  }
  const rect = pill.getBoundingClientRect();
  if (wasHidden) {
    pill.hidden = true;
    pill.style.visibility = prevVisibility;
  }
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

function flashWholeMouthPillApplied() {
  const pill = document.getElementById('chart-whole-mouth-pill');
  const label = document.getElementById('chart-whole-mouth-pill-label');
  if (!pill) return;
  clearTimeout(clinicalActionsPillFlashTimer);
  pill.classList.add('is-applied-flash');
  if (label) label.textContent = clinicalActionsText('Added', 'تمت الإضافة');
  clinicalActionsPillFlashTimer = setTimeout(() => {
    clinicalActionsPillFlashTimer = null;
    pill.classList.remove('is-applied-flash');
    if (label) label.textContent = clinicalActionsText('Whole mouth', 'كامل الفم');
  }, 1400);
}

function bounceWholeMouthPill(applied = false) {
  const pill = document.getElementById('chart-whole-mouth-pill');
  if (!pill || pill.hidden) return;
  if (applied) flashWholeMouthPillApplied();
  if (!pill.animate || clinicalActionsPrefersReducedMotion()) return;
  clinicalActionsPillBounce?.cancel();
  const keyframes = applied
    ? [
      { transform: 'scale(0.82)', offset: 0 },
      { transform: 'scale(1.18, 1.13) translateY(-5px)', offset: 0.34 },
      { transform: 'scale(0.94, 0.97) translateY(1px)', offset: 0.62 },
      { transform: 'scale(1.05, 1.03) translateY(-1px)', offset: 0.82 },
      { transform: 'scale(1, 1) translateY(0)', offset: 1 }
    ]
    : [
      { transform: 'scale(0.9)', offset: 0 },
      { transform: 'scale(1.07, 1.05) translateY(-2px)', offset: 0.45 },
      { transform: 'scale(1, 1) translateY(0)', offset: 1 }
    ];
  const animation = pill.animate(keyframes, {
    duration: applied ? 480 : 300,
    easing: 'cubic-bezier(.22, 1, .36, 1)'
  });
  clinicalActionsPillBounce = animation;
  animation.finished.then(() => {
    if (clinicalActionsPillBounce === animation) clinicalActionsPillBounce = null;
  }).catch(() => {});
}

function animateClinicalActionsExpandFromPill(pillRect) {
  const panel = document.getElementById('action-palette-card');
  if (!panel || !pillRect || !panel.animate || clinicalActionsPrefersReducedMotion()) return;
  const panelRect = panel.getBoundingClientRect();
  if (!panelRect.width || !panelRect.height) return;
  const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const dx = ((pillRect.left + pillRect.width / 2) - (panelRect.left + panelRect.width / 2)) / zoom;
  const dy = ((pillRect.top + pillRect.height / 2) - (panelRect.top + panelRect.height / 2)) / zoom;
  const sx = Math.max(0.18, Math.min(0.6, pillRect.width / panelRect.width));
  const sy = Math.max(0.1, Math.min(0.4, pillRect.height / panelRect.height));
  cancelClinicalActionsSheetEnter();
  panel.classList.add('is-sheet-morphing');
  const animation = panel.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: '999px', opacity: 0.4, offset: 0 },
    { transform: 'translate(0px, -4px) scale(1.008, 1.015)', borderRadius: '20px 20px 0 0', opacity: 1, offset: 0.72 },
    { transform: 'translate(0px, 0px) scale(1, 1)', borderRadius: '20px 20px 0 0', opacity: 1, offset: 1 }
  ], { duration: 340, easing: 'cubic-bezier(.22, 1.04, .36, 1)' });
  const enter = { animation, panel };
  clinicalActionsSheetEnter = enter;
  animation.finished.then(() => {
    if (clinicalActionsSheetEnter !== enter) return;
    clinicalActionsSheetEnter = null;
    panel.classList.remove('is-sheet-morphing');
  }).catch(() => {});
}

function minimizeClinicalActionsToPill({ applied = false, preferredTooth = null } = {}) {
  const panel = document.getElementById('action-palette-card');
  const pill = document.getElementById('chart-whole-mouth-pill');
  if (clinicalActionsSheetExit) return;
  const finishClose = () => {
    clinicalActionsPanel.scopeFilter = '';
    clinicalActionsPanel.openedFromWholeMouthPill = false;
    clearClinicalActionsSheetGesture();
    setClinicalActionsPanelOpen(false);
    bounceWholeMouthPill(applied);
    if (preferredTooth) focusClinicalActionsTrigger(preferredTooth);
    else pill?.focus({ preventScroll: true });
  };
  if (!panel?.animate || !pill || !clinicalActionsIsMobile() || clinicalActionsPrefersReducedMotion()) {
    finishClose();
    return;
  }
  const panelRect = panel.getBoundingClientRect();
  const pillRect = measureWholeMouthPillRect(pill);
  if (!panelRect.width || !panelRect.height || !pillRect) {
    finishClose();
    return;
  }
  const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const dx = ((pillRect.left + pillRect.width / 2) - (panelRect.left + panelRect.width / 2)) / zoom;
  const dy = ((pillRect.top + pillRect.height / 2) - (panelRect.top + panelRect.height / 2)) / zoom;
  const sx = Math.max(0.18, Math.min(0.6, pillRect.width / panelRect.width));
  const sy = Math.max(0.1, Math.min(0.4, pillRect.height / panelRect.height));
  cancelClinicalActionsSheetEnter();
  panel.classList.add('is-sheet-morphing');
  const animation = panel.animate([
    { transform: 'translate(0px, 0px) scale(1, 1)', borderRadius: '20px 20px 0 0', opacity: 1 },
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: '999px', opacity: 0.12 }
  ], { duration: 260, easing: 'cubic-bezier(.32, 0, .67, 0)', fill: 'forwards' });
  const exit = { animation, panel, inert: panel.inert };
  clinicalActionsSheetExit = exit;
  clinicalActionsSheetGesture = null;
  panel.inert = true;
  animation.finished.then(() => {
    if (clinicalActionsSheetExit !== exit) return;
    clinicalActionsSheetExit = null;
    panel.inert = exit.inert;
    panel.classList.remove('is-sheet-morphing');
    animation.cancel();
    finishClose();
  }).catch(() => {});
}

function openMobileWholeMouthActions() {
  if (!clinicalActionsIsMobile()) return;
  const pill = document.getElementById('chart-whole-mouth-pill');
  const pillRect = measureWholeMouthPillRect(pill);
  clearTimeout(clinicalActionsPillFlashTimer);
  clinicalActionsPillFlashTimer = null;
  pill?.classList.remove('is-applied-flash');
  clinicalActionsPanel.scopeFilter = 'mouth';
  clinicalActionsPanel.openedFromWholeMouthPill = true;
  clinicalActionsPanel.query = '';
  clinicalActionsPanel.specialty = '';
  const search = document.getElementById('chart-actions-search');
  if (search) search.value = '';
  setClinicalActionsPanelOpen(true);
  syncClinicalActionsPanel();
  animateClinicalActionsExpandFromPill(pillRect);
}

function completeClinicalActionsApply(preferredTooth = null, operation = null) {
  recordClinicalActionUsage(operation);
  if (clinicalActionsIsMobile() && (operation?.actionScope === 'mouth' || clinicalActionsPanel.openedFromWholeMouthPill)) {
    minimizeClinicalActionsToPill({ applied: true, preferredTooth });
    return;
  }
  clinicalActionsPanel.scopeFilter = '';
  clinicalActionsPanel.openedFromWholeMouthPill = false;
  setClinicalActionsPanelOpen(false);
  focusClinicalActionsTrigger(preferredTooth);
}

function readStoredClinicalActionUsage() {
  try {
    const raw = window.localStorage?.getItem(CLINICAL_ACTIONS_USAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function recordClinicalActionUsage(operation) {
  const key = operation?.code || operation?.id;
  if (!key) return;
  clinicalActionsUsageSession[key] = (clinicalActionsUsageSession[key] || 0) + 1;
  try {
    const stored = readStoredClinicalActionUsage();
    stored[key] = (Number(stored[key]) || 0) + 1;
    window.localStorage?.setItem(CLINICAL_ACTIONS_USAGE_STORAGE_KEY, JSON.stringify(stored));
  } catch (_) {}
}

function computeClinicalActionUsageCounts() {
  const counts = Object.create(null);
  const bump = code => {
    if (!code || code === 'none') return;
    counts[code] = (counts[code] || 0) + 1;
  };
  const stored = readStoredClinicalActionUsage();
  for (const [code, value] of Object.entries(stored)) {
    const num = Number(value);
    if (Number.isFinite(num) && num > 0) counts[code] = (counts[code] || 0) + num;
  }
  for (const [code, value] of Object.entries(clinicalActionsUsageSession)) {
    if (value > 0) counts[code] = (counts[code] || 0) + value;
  }
  if (typeof patients !== 'undefined' && Array.isArray(patients)) {
    for (const patient of patients) {
      const chart = patient?.chartState;
      if (!chart || typeof chart !== 'object') continue;
      const mouthOps = chart._meta?.mouthOperations;
      if (Array.isArray(mouthOps)) {
        for (const item of mouthOps) bump(typeof item === 'string' ? item : item?.code);
      }
      for (const [toothKey, toothData] of Object.entries(chart)) {
        if (toothKey === '_meta' || !toothData || typeof toothData !== 'object') continue;
        if (Array.isArray(toothData.wholeOperations)) {
          for (const item of toothData.wholeOperations) bump(typeof item === 'string' ? item : item?.code);
        }
        if (toothData.surfaces && typeof toothData.surfaces === 'object') {
          for (const surfaceVal of Object.values(toothData.surfaces)) {
            if (Array.isArray(surfaceVal)) {
              for (const item of surfaceVal) bump(typeof item === 'string' ? item : item?.code);
            } else if (surfaceVal && typeof surfaceVal === 'object') {
              bump(surfaceVal.code);
            } else if (typeof surfaceVal === 'string') {
              bump(surfaceVal);
            }
          }
        }
      }
    }
  }
  return counts;
}

function renderClinicalActionsMostUsed(activeOperations, selectedId) {
  const container = document.getElementById('chart-actions-most-used');
  if (!container) return;
  const searchInput = document.getElementById('chart-actions-search');
  const hasSearchText = Boolean(clinicalActionsPanel.query.length > 0 || (searchInput && searchInput.value.length > 0));
  if (hasSearchText || !activeOperations.length) {
    container.hidden = true;
    return;
  }
  const counts = computeClinicalActionUsageCounts();
  const topFive = activeOperations
    .map((operation, index) => ({
      operation,
      index,
      count: (counts[operation.code] || 0) + (operation.id !== operation.code ? (counts[operation.id] || 0) : 0)
    }))
    .sort((a, b) => (b.count - a.count) || (a.index - b.index))
    .slice(0, 5)
    .map(item => item.operation);
  const heading = clinicalActionsText('Most used', 'الأكثر استخداماً');
  const specialties = typeof activeDentalSpecialties === 'function' ? activeDentalSpecialties() : [];
  const specialtyById = new Map(specialties.map(s => [s.id, s]));
  const signature = JSON.stringify([
    topFive.map(op => [op.id, op.name, specialtyById.get(op.specialtyId)?.iconName || '']),
    selectedId,
    heading
  ]);
  container.hidden = false;
  container.setAttribute('aria-label', clinicalActionsText('Most used procedures', 'الإجراءات الأكثر استخداماً'));
  if (container.dataset.signature === signature) return;
  container.dataset.signature = signature;
  container.innerHTML = `<span class="chart-actions-most-used-label">${escapeHtml(heading)}</span><div class="chart-actions-most-used-chips">${topFive.map(operation => {
    const selected = selectedId === operation.id;
    const specialty = specialtyById.get(operation.specialtyId);
    const iconHtml = typeof clinicalSpecialtyIconMarkup === 'function'
      ? clinicalSpecialtyIconMarkup(specialty, false)
      : (typeof specialtyIconMarkup === 'function' ? specialtyIconMarkup(specialty?.iconName, null, 'compact', false) : '');
    return `<button type="button" class="chart-actions-most-used-chip" data-clinical-most-used-operation="${escapeHtml(operation.id)}" aria-pressed="${selected}" title="${escapeHtml(operation.name)}">${iconHtml}<span>${escapeHtml(operation.name)}</span></button>`;
  }).join('')}</div>`;
}

function updateWholeMouthPillState(mobile, mediaOpen, appointmentsOpen) {
  const pill = document.getElementById('chart-whole-mouth-pill');
  if (!pill) return;
  const chartHidden = Boolean(document.getElementById('view-chart')?.classList.contains('hidden'));
  const show = Boolean(mobile && !chartHidden && !clinicalActionsPanel.open && !mediaOpen && !appointmentsOpen);
  pill.hidden = !show;
  pill.dir = clinicalActionsText('ltr', 'rtl');
  pill.lang = clinicalActionsText('en', 'ar');
  pill.setAttribute('aria-expanded', String(Boolean(clinicalActionsPanel.open && clinicalActionsPanel.openedFromWholeMouthPill)));
  const labelText = pill.classList.contains('is-applied-flash')
    ? clinicalActionsText('Added', 'تمت الإضافة')
    : clinicalActionsText('Whole mouth', 'كامل الفم');
  const label = document.getElementById('chart-whole-mouth-pill-label');
  if (label) label.textContent = labelText;
  pill.setAttribute('aria-label', clinicalActionsText('Add whole mouth procedure', 'إضافة إجراء لكامل الفم'));
}

function dismissClinicalActionsSheet() {
  const panel = document.getElementById('action-palette-card');
  if (clinicalActionsSheetExit) return;
  if (!panel?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    clearClinicalActionsSheetGesture();
    setClinicalActionsPanelOpen(false);
    focusClinicalActionsTrigger();
    return;
  }
  const animation = panel.animate([
    { transform: getComputedStyle(panel).transform },
    { transform: `translateY(${panel.offsetHeight + 24}px)` }
  ], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' });
  const exit = { animation, panel, inert: panel.inert };
  clinicalActionsSheetExit = exit;
  clinicalActionsSheetGesture = null;
  panel.inert = true;
  animation.finished.then(() => {
    if (clinicalActionsSheetExit !== exit) return;
    clinicalActionsSheetExit = null;
    panel.inert = exit.inert;
    clinicalActionsPanel.scopeFilter = '';
    clinicalActionsPanel.openedFromWholeMouthPill = false;
    setClinicalActionsPanelOpen(false);
    focusClinicalActionsTrigger();
    animation.cancel();
  }).catch(() => {});
}

function clinicalActionsIsMobile() {
  return window.matchMedia('(max-width: 767px)').matches || Boolean(window.LuminMobileNav?.isPhone());
}

function clinicalActionsText(english, arabic) {
  return (typeof currentUiLanguage !== 'undefined' && currentUiLanguage === 'ar') ? arabic : english;
}

function clinicalActionsScopeText(scope) {
  return scope === 'mouth' ? clinicalActionsText('Whole mouth', 'الفم كاملاً')
    : scope === 'surface' ? clinicalActionsText('Selected surfaces', 'الأسطح المحددة')
      : clinicalActionsText('Whole tooth', 'السن كاملاً');
}

function updateClinicalActionsRailLayout() {
  const workspace = document.getElementById('chart-clinical-workspace');
  const panel = document.getElementById('action-palette-card');
  const body = document.getElementById('chart-actions-body');
  const toggle = document.getElementById('chart-actions-toggle');
  if (!workspace || !panel || !body || !toggle) return;
  const mobile = clinicalActionsIsMobile();
  document.documentElement.classList.toggle('chart-actions-mobile', mobile);
  const mediaOpen = typeof chartPatientMedia !== 'undefined' && !chartPatientMedia.collapsed;
  const appointmentsOpen = workspace.classList.contains('has-chart-appointments')
    && typeof chartAppointments !== 'undefined' && !chartAppointments.collapsed;
  // Opening an existing viewer keeps the shared rail usable on a short tablet screen.
  if (mediaOpen || appointmentsOpen) clinicalActionsPanel.open = false;
  workspace.classList.add('has-clinical-actions-panel');
  workspace.classList.toggle('is-clinical-actions-open', clinicalActionsPanel.open);
  workspace.classList.toggle('is-chart-rail-collapsed', !clinicalActionsPanel.open && !mediaOpen && !appointmentsOpen);
  panel.classList.toggle('is-collapsed', !clinicalActionsPanel.open);
  if (!clinicalActionsPanel.open && typeof closeClinicalSpecialtyPicker === 'function') closeClinicalSpecialtyPicker();
  if (!clinicalActionsPanel.open) document.documentElement.classList.remove('chart-actions-mobile-searching');
  if (!mobile || !clinicalActionsPanel.open) cancelClinicalActionsSheetExit();
  panel.inert = Boolean(clinicalActionsSheetExit) || (mobile && !clinicalActionsPanel.open);
  if (mobile && clinicalActionsPanel.open) panel.setAttribute('role', 'dialog');
  else panel.removeAttribute('role');
  if (!mobile || !clinicalActionsPanel.open) clearClinicalActionsSheetGesture();
  body.hidden = !clinicalActionsPanel.open;
  body.inert = !clinicalActionsPanel.open;
  toggle.setAttribute('aria-expanded', String(clinicalActionsPanel.open));
  toggle.setAttribute('aria-label', clinicalActionsPanel.open
    ? mobile ? clinicalActionsText('Close clinical actions', 'إغلاق الإجراءات السريرية') : clinicalActionsText('Collapse clinical actions', 'طي الإجراءات السريرية')
    : clinicalActionsText('Expand clinical actions', 'توسيع الإجراءات السريرية'));
  const iconName = mobile && clinicalActionsPanel.open ? 'x' : clinicalActionsPanel.open ? 'panel-right-close' : 'panel-right-open';
  if (toggle.dataset.icon !== iconName) {
    toggle.dataset.icon = iconName;
    toggle.innerHTML = `<i data-lucide="${iconName}" aria-hidden="true"></i>`;
    if (window.lucide) lucide.createIcons();
  }
  updateWholeMouthPillState(mobile, mediaOpen, appointmentsOpen);
  updateClinicalActionsSearchViewport();
}

function setClinicalActionsPanelOpen(open) {
  cancelClinicalActionsSheetExit();
  clinicalActionsPanel.open = Boolean(open);
  if (open) {
    if (typeof chartPatientMedia !== 'undefined' && !chartPatientMedia.collapsed) {
      chartPatientMedia.collapsed = true;
      if (typeof renderChartMediaPanel === 'function') renderChartMediaPanel();
    }
    if (typeof chartAppointments !== 'undefined' && !chartAppointments.collapsed) {
      chartAppointments.collapsed = true;
      if (typeof renderChartAppointmentsPanel === 'function') renderChartAppointmentsPanel();
    }
    // The other panels can notify layout while closing; apply the requested state last.
    clinicalActionsPanel.open = true;
  }
  updateClinicalActionsRailLayout();
  if (!open && typeof restoreIdleChartAppointments === 'function') restoreIdleChartAppointments();
}

function toggleClinicalActionsPanel() {
  if (clinicalActionsPanel.open && clinicalActionsIsMobile() && clinicalActionsPanel.openedFromWholeMouthPill) {
    minimizeClinicalActionsToPill({ applied: false });
    return;
  }
  if (clinicalActionsPanel.open) {
    clinicalActionsPanel.scopeFilter = '';
    clinicalActionsPanel.openedFromWholeMouthPill = false;
  }
  setClinicalActionsPanelOpen(!clinicalActionsPanel.open);
  focusClinicalActionsTrigger();
}

function focusClinicalActionsTrigger(preferredTooth = null) {
  const tooth = preferredTooth || chartSelectionTargets().at(-1)?.tooth;
  const pill = document.getElementById('chart-whole-mouth-pill');
  const trigger = clinicalActionsIsMobile() && !clinicalActionsPanel.open
    ? (tooth ? document.querySelector(`[data-tooth-card="${CSS.escape(tooth)}"]`) : (!pill?.hidden ? pill : null))
    : document.getElementById('chart-actions-toggle');
  trigger?.focus({ preventScroll: true });
}

function clearClinicalActionsSheetGesture() {
  clinicalActionsSheetGesture = null;
  const panel = document.getElementById('action-palette-card');
  panel?.style.removeProperty('transform');
  panel?.classList.remove('is-sheet-dragging');
}

function setupClinicalActionsSheetSwipe() {
  const panel = document.getElementById('action-palette-card');
  if (!panel || panel.dataset.swipeReady) return;
  panel.dataset.swipeReady = 'true';
  panel.addEventListener('touchstart', event => {
    if (clinicalActionsSheetExit) return;
    clearClinicalActionsSheetGesture();
    if (event.touches.length !== 1 || !clinicalActionsIsMobile() || !clinicalActionsPanel.open
      || event.target.closest('button, a, input, textarea, select, [contenteditable]')) return;
    // Preserve native scrolling until every scroll box under the touch is at its top.
    for (let node = event.target; node && node !== panel; node = node.parentElement) {
      if (node.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return;
    }
    const touch = event.touches[0];
    clinicalActionsSheetGesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: event.timeStamp, distance: 0, dragging: false };
  }, { passive: true });
  panel.addEventListener('touchmove', event => {
    const gesture = clinicalActionsSheetGesture;
    if (!gesture) return;
    if (event.touches.length !== 1) { clearClinicalActionsSheetGesture(); return; }
    const touch = [...event.touches].find(touch => touch.identifier === gesture.id);
    if (!touch) return;
    const dx = touch.clientX - gesture.x, dy = touch.clientY - gesture.y;
    if (!gesture.dragging) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      if (dy <= 0 || Math.abs(dx) > dy * .8) { clinicalActionsSheetGesture = null; return; }
      gesture.dragging = true;
      panel.classList.add('is-sheet-dragging');
    }
    if (event.cancelable) event.preventDefault();
    gesture.distance = Math.max(0, dy);
    const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    panel.style.transform = `translateY(${gesture.distance / zoom}px)`;
  }, { passive: false });
  const finish = event => {
    const gesture = clinicalActionsSheetGesture;
    if (!gesture) return;
    const close = gesture.dragging && event.type !== 'touchcancel'
      && (gesture.distance >= Math.min(120, panel.getBoundingClientRect().height * .22)
        || (gesture.distance >= 40 && gesture.distance / Math.max(1, event.timeStamp - gesture.time) > .55));
    if (gesture.dragging && event.cancelable) event.preventDefault();
    if (close) dismissClinicalActionsSheet();
    else clearClinicalActionsSheetGesture();
  };
  panel.addEventListener('touchend', finish, { passive: false });
  panel.addEventListener('touchcancel', finish, { passive: false });
}

function collapseChartSidePanels({ preserveAppointments = false } = {}) {
  // Record the retained selection so chart refreshes do not reopen the rail.
  syncClinicalActionsPanel();
  clinicalActionsPanel.open = false;
  clinicalActionsPanel.scopeFilter = '';
  clinicalActionsPanel.openedFromWholeMouthPill = false;
  if (typeof chartPatientMedia !== 'undefined') chartPatientMedia.collapsed = true;
  if (!preserveAppointments && typeof chartAppointments !== 'undefined') chartAppointments.collapsed = true;
  if (typeof renderChartMediaPanel === 'function') renderChartMediaPanel();
  if (typeof renderChartAppointmentsPanel === 'function') renderChartAppointmentsPanel();
  updateClinicalActionsRailLayout();
}

function clearClinicalActionsSelection() {
  activeSelection = emptyChartSelection();
  updateSelectionUI();
}

function renderClinicalActionsSelectedTeeth(targets = chartSelectionTargets()) {
  const list = document.getElementById('chart-actions-selected-teeth');
  if (!list) return;
  list.setAttribute('aria-label', clinicalActionsText('Selected teeth · press to remove', 'الأسنان المحددة · اضغط لإلغاء التحديد'));
  const signature = JSON.stringify([targets, clinicalActionsText('en', 'ar')]);
  if (list.dataset.signature === signature) return;
  list.dataset.signature = signature;
  list.innerHTML = targets.length ? targets.map(target => {
    const label = palmerQuadrantLabel(target.tooth, target.slot);
    const remove = clinicalActionsText(`Remove ${label} from selection`, `إلغاء تحديد ${label}`);
    const surfaces = target.surfaces.map(surface => surfaceAbbreviation(target.tooth, surface)).join(' · ');
    return `<button type="button" class="chart-actions-tooth" data-clinical-remove-tooth="${escapeHtml(target.tooth)}" aria-label="${escapeHtml(remove)}" title="${escapeHtml(remove + (surfaces ? ` · ${surfaces}` : ''))}">
      ${palmerNotationSVG(target.tooth, target.slot)}<i data-lucide="x" aria-hidden="true"></i>
    </button>`;
  }).join('') : `<span class="chart-actions-selection-empty">${clinicalActionsText('Select teeth on the chart', 'حدد الأسنان من المخطط')}</span>`;
  if (window.lucide) lucide.createIcons();
}

function removeClinicalActionsTooth(toothId) {
  const targets = chartSelectionTargets();
  const index = targets.findIndex(target => target.tooth === toothId);
  if (index < 0) return;
  targets.splice(index, 1);
  setChartSelectionTargets(targets);
  updateSelectionUI();
  const next = targets[Math.min(index, targets.length - 1)];
  if (next) document.querySelector(`[data-clinical-remove-tooth="${CSS.escape(next.tooth)}"]`)?.focus({ preventScroll: true });
  else if (clinicalActionsIsMobile()) document.querySelector(`[data-tooth-card="${CSS.escape(toothId)}"]`)?.focus({ preventScroll: true });
  else focusClinicalActionsTrigger();
}

function renderClinicalActionsOperationList() {
  const list = document.getElementById('chart-actions-operations');
  if (!list || typeof dentalOperations === 'undefined' || typeof dentalSpecialties === 'undefined') return;
  const selectedId = document.getElementById('chart-operation-select')?.value;
  const specialties = activeDentalSpecialties();
  const activeIds = new Set(specialties.map(specialty => specialty.id));
  const query = clinicalActionsPanel.query.trim().toLocaleLowerCase();
  const baseOperations = dentalOperations.filter(operation => operation.active && activeIds.has(operation.specialtyId)
    && (!clinicalActionsPanel.scopeFilter || operation.actionScope === clinicalActionsPanel.scopeFilter)
    && (!clinicalActionsPanel.specialty || operation.specialtyId === clinicalActionsPanel.specialty));
  renderClinicalActionsMostUsed(baseOperations, selectedId);
  const matchesQuery = operation => !query
    || `${operation.name} ${operation.code} ${specialties.find(specialty => specialty.id === operation.specialtyId)?.name || ''}`.toLocaleLowerCase().includes(query);
  const operations = baseOperations.filter(matchesQuery);
  const toothScopeOperations = clinicalActionsPanel.scopeFilter === 'mouth' && query
    ? dentalOperations.filter(operation => operation.active && activeIds.has(operation.specialtyId)
        && operation.actionScope !== 'mouth'
        && (!clinicalActionsPanel.specialty || operation.specialtyId === clinicalActionsPanel.specialty)
        && matchesQuery(operation))
    : [];
  const signature = JSON.stringify([operations.map(operation => [operation.id, operation.name, operation.price, operation.actionScope, operation.specialtyId]),
    toothScopeOperations.map(operation => [operation.id, operation.name, operation.price, operation.actionScope, operation.specialtyId]),
    specialties.map(specialty => [specialty.id, specialty.name]), selectedId, query, clinicalActionsPanel.scopeFilter,
    typeof dentalCustomizationLoaded !== 'undefined' && dentalCustomizationLoaded, clinicalActionsText('en', 'ar')]);
  if (list.dataset.signature === signature) return;
  list.dataset.signature = signature;
  const renderOperationButton = operation => {
    const specialty = specialties.find(item => item.id === operation.specialtyId);
    const selected = selectedId === operation.id;
    return `<button type="button" class="chart-actions-operation" data-clinical-operation="${escapeHtml(operation.id)}" aria-pressed="${selected}">
      <span class="chart-actions-operation-symbol"><i data-lucide="${selected ? 'check' : 'plus'}" aria-hidden="true"></i></span>
      <span class="chart-actions-operation-copy"><strong>${escapeHtml(operation.name)}</strong><small>${escapeHtml(specialty?.name || '')} · ${clinicalActionsScopeText(operation.actionScope)}</small></span>
      <span class="chart-actions-price">${escapeHtml(formatInvoiceMoney(operation.price))}</span>
    </button>`;
  };
  if (!operations.length && !toothScopeOperations.length) {
    const loading = typeof dentalCustomizationLoaded !== 'undefined' && !dentalCustomizationLoaded;
    list.innerHTML = loading
      ? `<div class="chart-actions-loading" role="status">${clinicalActionsText('Loading procedures…', 'جارٍ تحميل الإجراءات…')}<span></span><span></span><span></span></div>`
      : `<div class="chart-actions-empty"><span><i data-lucide="search-x" aria-hidden="true"></i></span><strong>${clinicalActionsText('No matching procedures', 'لا توجد إجراءات مطابقة')}</strong><p>${clinicalActionsText('Try another search or specialty.', 'جرّب بحثاً أو تخصصاً آخر.')}</p><button type="button" class="chart-actions-button" onclick="resetClinicalActionsFilters()">${clinicalActionsText('Show all procedures', 'عرض كل الإجراءات')}</button></div>`;
  } else {
    const scopeHint = toothScopeOperations.length
      ? `<div class="chart-actions-scope-hint" role="note"><i data-lucide="mouse-pointer-click" aria-hidden="true"></i><span>${clinicalActionsText('Select a tooth or surface on the chart for these procedures', 'حدد سناً أو سطحاً من المخطط لهذه الإجراءات')}</span></div>`
      : '';
    list.innerHTML = operations.map(renderOperationButton).join('') + scopeHint + toothScopeOperations.map(renderOperationButton).join('');
  }
  if (window.lucide) lucide.createIcons();
}

function filterClinicalActionsOperations(value) {
  clinicalActionsPanel.query = String(value || '');
  renderClinicalActionsOperationList();
}

function filterClinicalActionsSpecialty(value) {
  clinicalActionsPanel.specialty = String(value || '');
  renderClinicalSpecialtyPicker();
  renderClinicalActionsOperationList();
}

function resetClinicalActionsFilters() {
  clinicalActionsPanel.query = '';
  clinicalActionsPanel.specialty = '';
  clinicalActionsPanel.scopeFilter = '';
  document.getElementById('chart-actions-search').value = '';
  document.getElementById('chart-actions-title').textContent = clinicalActionsText('Clinical actions', 'الإجراءات السريرية');
  renderClinicalSpecialtyPicker();
  renderClinicalActionsOperationList();
}

function chooseClinicalActionsOperation(operationId) {
  const operation = dentalOperations.find(item => item.id === operationId && item.active);
  if (!operation || !activeDentalSpecialties().some(specialty => specialty.id === operation.specialtyId)) return;
  const specialtySelect = document.getElementById('chart-specialty-select');
  const operationSelect = document.getElementById('chart-operation-select');
  specialtySelect.value = operation.specialtyId;
  renderChartOperationOptions();
  operationSelect.value = operation.id;
  updateClinicalOperationPreview();
  const search = document.getElementById('chart-actions-search');
  if (search && document.activeElement === search) search.blur();
  document.querySelector(`[data-clinical-operation="${CSS.escape(operation.id)}"]`)?.focus({ preventScroll: true });
}

function syncClinicalActionsPanel() {
  const panel = document.getElementById('action-palette-card');
  if (!panel || typeof chartSelectionTargets !== 'function') return;
  panel.hidden = false;
  const patientId = typeof activePatientId !== 'undefined' ? activePatientId : null;
  if (clinicalActionsPanel.patientId !== patientId) {
    clinicalActionsPanel.patientId = patientId;
    clinicalActionsPanel.selectionKey = '';
    clinicalActionsPanel.open = false;
    clinicalActionsPanel.query = '';
    clinicalActionsPanel.specialty = '';
    clinicalActionsPanel.scopeFilter = '';
    clinicalActionsPanel.openedFromWholeMouthPill = false;
    const operationSelect = document.getElementById('chart-operation-select');
    if (operationSelect) operationSelect.value = '';
    const search = document.getElementById('chart-actions-search');
    if (search) search.value = '';
  }
  const targets = chartSelectionTargets();
  renderClinicalActionsSelectedTeeth(targets);
  const selectionKey = JSON.stringify(targets.map(target => [target.tooth, [...target.surfaces].sort()]));
  if (selectionKey !== clinicalActionsPanel.selectionKey) {
    clinicalActionsPanel.selectionKey = selectionKey;
    if (targets.length) {
      clinicalActionsPanel.scopeFilter = '';
      clinicalActionsPanel.openedFromWholeMouthPill = false;
    }
    setClinicalActionsPanelOpen(Boolean(targets.length));
  }
  panel.dir = clinicalActionsText('ltr', 'rtl');
  panel.lang = clinicalActionsText('en', 'ar');
  document.getElementById('chart-actions-title').textContent = clinicalActionsPanel.scopeFilter === 'mouth'
    ? clinicalActionsText('Whole mouth', 'الفم كاملاً')
    : clinicalActionsText('Clinical actions', 'الإجراءات السريرية');
  const search = document.getElementById('chart-actions-search');
  search.placeholder = clinicalActionsText('Search procedures', 'ابحث عن إجراء');
  search.setAttribute('aria-label', search.placeholder);
  document.getElementById('chart-actions-status-label').textContent = clinicalActionsText('Operation status', 'حالة الإجراء');
  const statusSelect = document.getElementById('chart-operation-status-select');
  statusSelect.setAttribute('aria-label', clinicalActionsText('Operation status', 'حالة الإجراء'));
  const statuses = [['P', 'Planned', 'مخطط'], ['In', 'In progress', 'قيد التنفيذ'], ['C', 'Completed', 'مكتمل'], ['E', 'Existed', 'موجود سابقاً']];
  statusSelect.innerHTML = statuses.map(([value, english, arabic]) => `<option value="${value}">${clinicalActionsText(english, arabic)}</option>`).join('');
  statusSelect.value = activeClinicalOperationStatus;
  statusSelect.dataset.status = activeClinicalOperationStatus;
  document.getElementById('chart-actions-operations').setAttribute('aria-label', clinicalActionsText('Dental procedures', 'إجراءات الأسنان'));
  const specialties = activeDentalSpecialties();
  renderClinicalSpecialtyPicker(specialties);
  const clear = document.getElementById('chart-actions-clear-selection');
  clear.disabled = !targets.length;
  clear.setAttribute('aria-label', clinicalActionsText('Clear tooth selection', 'إلغاء تحديد الأسنان'));
  const clearFindings = document.getElementById('chart-actions-clear-findings');
  clearFindings.disabled = !targets.length;
  clearFindings.setAttribute('aria-label', clinicalActionsText('Clear selected tooth findings', 'مسح نتائج الأسنان المحددة'));
  renderClinicalActionsOperationList();
  updateClinicalActionsRailLayout();
}

document.addEventListener('DOMContentLoaded', () => {
  const panel = document.getElementById('action-palette-card');
  if (!panel) return;
  panel.addEventListener('pointerdown', event => {
    if ((!clinicalActionsIsMobile() && !clinicalActionsSearchViewport.active) || !clinicalActionsPanel.open || event.button !== 0 || !event.isPrimary
      || document.activeElement !== document.getElementById('chart-actions-search') || !event.target.closest('button')) return;
    // Keep the keyboard from moving the tapped button before its click completes.
    // Procedure selection moves focus after the click, allowing the keyboard to close safely.
    event.preventDefault();
  });
  panel.addEventListener('click', event => {
    const tooth = event.target.closest('[data-clinical-remove-tooth]');
    if (tooth) { removeClinicalActionsTooth(tooth.dataset.clinicalRemoveTooth); return; }
    const operation = event.target.closest('[data-clinical-operation], [data-clinical-most-used-operation]');
    if (operation) chooseClinicalActionsOperation(operation.dataset.clinicalOperation || operation.dataset.clinicalMostUsedOperation);
  });
  setupClinicalActionsSheetSwipe();
  setupClinicalActionsSearchViewport();
  syncClinicalActionsPanel();
});

window.addEventListener('resize', () => {
  cancelClinicalActionsSheetExit();
  clearClinicalActionsSheetGesture();
  updateClinicalActionsRailLayout();
}, { passive: true });

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !clinicalActionsIsMobile() || !clinicalActionsPanel.open
    || document.getElementById('view-chart')?.classList.contains('hidden')) return;
  event.preventDefault();
  if (clinicalActionsPanel.openedFromWholeMouthPill) {
    minimizeClinicalActionsToPill({ applied: false });
    return;
  }
  setClinicalActionsPanelOpen(false);
  focusClinicalActionsTrigger();
});
