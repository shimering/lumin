(function () {
  'use strict';

  const WORKFLOW_STEPS = Object.freeze([
    { value: 'Scheduled', labelEn: 'Scheduled', labelAr: 'مجدول', defaultColor: '#64748b', icon: 'calendar' },
    { value: 'Confirmed', labelEn: 'Confirmed', labelAr: 'مؤكد', defaultColor: '#2563eb', icon: 'confirmed' },
    { value: 'Checked in', labelEn: 'Checked in', labelAr: 'تم الحضور', defaultColor: '#0ea5e9', icon: 'checkedIn' },
    { value: 'In progress', labelEn: 'In chair', labelAr: 'قيد العلاج', defaultColor: '#7c3aed', icon: 'inChair' },
    { value: 'Completed', labelEn: 'Completed', labelAr: 'مكتمل', defaultColor: '#16a34a', icon: 'completed' }
  ]);

  const EXCEPTION_STATUSES = Object.freeze([
    { value: 'Cancelled', labelEn: 'Cancelled', labelAr: 'ملغي', defaultColor: '#e11d48', icon: 'cancelled', destructive: true },
    { value: 'No-show', labelEn: 'No-show', labelAr: 'لم يحضر', defaultColor: '#f59e0b', icon: 'noShow', destructive: false }
  ]);

  const EMPTY_MEDICAL_HISTORY = new Set([
    'none', 'none reported', 'n/a', 'na', 'nil', 'no', '-', '—', 'لا يوجد'
  ]);

  const ICONS = Object.freeze({
    cube: '<svg class="lumin-drawer-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 20.5 7.2v9.6L12 21.5 3.5 16.8V7.2L12 2.5Z"/><path d="M12 2.5v19M3.5 7.2 12 12l8.5-4.8M3.5 16.8 12 12l8.5 4.8" stroke-opacity="0.55"/></svg>',
    info: '<svg class="lumin-drawer-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.25"/><path d="M12 11v5.25"/><circle cx="12" cy="7.75" r="0.8" fill="currentColor" stroke="none"/></svg>',
    phone: '<svg class="lumin-drawer-icon-sm" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"/></svg>',
    message: '<svg class="lumin-drawer-icon-sm" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 5.5A3.5 3.5 0 0 1 7.5 2h9A3.5 3.5 0 0 1 20 5.5v7A3.5 3.5 0 0 1 16.5 16H11l-4.5 4v-4H7.5A3.5 3.5 0 0 1 4 12.5v-7Z"/></svg>',
    dollar: '<svg class="lumin-drawer-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm.85 13.95V18h-1.7v-1.52c-1.54-.21-2.64-1.08-2.78-2.36h1.7c.11.6.64 1.02 1.56 1.02.98 0 1.5-.42 1.5-1.03 0-.62-.43-.95-1.78-1.26-1.82-.41-2.82-1.06-2.82-2.55 0-1.26.94-2.16 2.62-2.42V6h1.7v1.83c1.38.22 2.34 1.05 2.48 2.24h-1.7c-.12-.57-.58-.92-1.3-.92-.82 0-1.32.38-1.32.94 0 .58.43.88 1.8 1.2 1.88.43 2.8 1.12 2.8 2.6 0 1.32-.98 2.26-2.76 2.56Z"/></svg>',
    doc: '<svg class="lumin-drawer-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 2.5A2.5 2.5 0 0 0 4.5 5v14A2.5 2.5 0 0 0 7 21.5h10a2.5 2.5 0 0 0 2.5-2.5V8.8a2 2 0 0 0-.59-1.41l-4.3-4.3A2 2 0 0 0 13.2 2.5H7Zm1.5 9.25h7a.75.75 0 0 1 0 1.5h-7a.75.75 0 0 1 0-1.5Zm0 3.75h7a.75.75 0 0 1 0 1.5h-7a.75.75 0 0 1 0-1.5Zm0-7.5h3.5a.75.75 0 0 1 0 1.5H8.5a.75.75 0 0 1 0-1.5Z"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 9.5h17M8 3.25v3M16 3.25v3"/></svg>',
    confirmed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.6 12.2 2.3 2.3 4.6-5"/></svg>',
    checkedIn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="7.5" r="3.5"/><path d="M3.5 19.5c.4-3.4 2.8-5.5 6-5.5 1.1 0 2.1.25 3 .7"/><circle cx="17.5" cy="16.5" r="4"/><path d="M17.5 14.5v2l1.3 1"/></svg>',
    inChair: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 4v5.5a4.5 4.5 0 0 0 9 0V4"/><path d="M5 4h3M14 4h3"/><path d="M11 14v2.5a4.5 4.5 0 0 0 9 0v-2"/><circle cx="20" cy="12.5" r="2"/></svg>',
    completed: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.25c1.1 0 2.08.56 2.66 1.44 1.04-.17 2.1.22 2.75 1.06.64.84.74 1.98.31 2.94.88.58 1.44 1.56 1.44 2.66 0 1.1-.56 2.08-1.44 2.66.43.96.33 2.1-.31 2.94-.65.84-1.71 1.23-2.75 1.06a3.19 3.19 0 0 1-5.32 0c-1.04.17-2.1-.22-2.75-1.06a3.16 3.16 0 0 1-.31-2.94 3.19 3.19 0 0 1 0-5.32 3.16 3.16 0 0 1 .31-2.94c.65-.84 1.71-1.23 2.75-1.06A3.19 3.19 0 0 1 12 2.25Zm3.82 6.84a.9.9 0 0 0-1.27 0l-3.65 3.65-1.45-1.45a.9.9 0 0 0-1.27 1.27l2.08 2.09a.9.9 0 0 0 1.28 0l4.28-4.29a.9.9 0 0 0 0-1.27Z"/></svg>',
    cancelled: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/></svg>',
    noShow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.6 21 19.4a1 1 0 0 1-.87 1.5H3.87A1 1 0 0 1 3 19.4L12 3.6Z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none"/></svg>',
    chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    medicalAlert: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.5 3.5h5A2 2 0 0 1 16.5 5.5V7H19a2.5 2.5 0 0 1 2.5 2.5v8.5A2.5 2.5 0 0 1 19 20.5H5A2.5 2.5 0 0 1 2.5 18V9.5A2.5 2.5 0 0 1 5 7h2.5V5.5A2 2 0 0 1 9.5 3.5Zm0 2V7h5V5.5h-5Zm1.75 4.75v2.5h-2.5v1.5h2.5v2.5h1.5v-2.5h2.5v-1.5h-2.5v-2.5h-1.5Z"/></svg>',
    medicalMuted: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 10h7M8.5 14h5"/></svg>',
    check: '<svg class="lumin-drawer-exc-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
  });

  const pendingStatusUpdates = new Set();
  const shellTokens = new WeakMap();
  const trackObservers = new WeakMap();
  let observedTracks = new Set();
  let exceptionMenu = null;
  let exceptionAnchor = null;
  let exceptionAppointmentId = null;
  let exceptionPosFrame = null;
  let menuSequence = 0;

  const escapeAttr = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));

  const reducedMotion = () => typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '').trim().replace(/^#/, '');
    if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(100, 116, 139, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function resolveStepColor(meta, statusColorFn) {
    if (typeof statusColorFn === 'function') {
      const candidate = String(statusColorFn(meta.value) || '').trim().toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(candidate)) {
        // Respect custom clinic colors while keeping LuminPad's calmer defaults when unchanged.
        const webDefaults = {
          scheduled: '#2563eb',
          confirmed: '#0891b2',
          'checked in': '#10b981',
          'in progress': '#7c3aed',
          completed: '#16a34a',
          cancelled: '#e11d48',
          'no-show': '#f59e0b'
        };
        if (candidate !== webDefaults[meta.value.toLowerCase()]) return candidate;
      }
    }
    return meta.defaultColor;
  }

  function canonicalStatus(raw) {
    const value = String(raw || '').trim().toLowerCase();
    if (value === 'in chair' || value === 'in-chair' || value === 'in_progress') return 'In progress';
    const match = [...WORKFLOW_STEPS, ...EXCEPTION_STATUSES].find(item => item.value.toLowerCase() === value);
    return match ? match.value : 'Scheduled';
  }

  function medicalHistoryInfo(raw) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return { text: '', notable: false };
    return {
      text: trimmed,
      notable: !EMPTY_MEDICAL_HISTORY.has(trimmed.toLowerCase())
    };
  }

  function markup({
    entry,
    isExpanded = false,
    canOpenChart = false,
    canModify = false,
    callPhone = '',
    whatsappPhone = '',
    medicalHistory = '',
    isAr = false,
    statusColorFn = null
  }) {
    if (!entry || entry.isNote) return '';
    const id = escapeAttr(entry.id);
    const patientId = escapeAttr(entry.patientId || '');
    const status = canonicalStatus(entry.status);
    const panelId = `dashboard-appointment-actions-${entry.id}`;
    const openLabel = isAr ? `عرض إجراءات موعد ${entry.patient}` : `Show appointment actions for ${entry.patient}`;
    const closeLabel = isAr ? `إخفاء إجراءات موعد ${entry.patient}` : `Hide appointment actions for ${entry.patient}`;
    const hasPhone = Boolean(callPhone || whatsappPhone);
    const canCall = Boolean(callPhone);
    const canWhatsApp = Boolean(whatsappPhone);
    const showDiagnosis = status !== 'Cancelled';
    const showBilling = Boolean(entry.patientId);
    const history = medicalHistoryInfo(medicalHistory);

    const chartLabel = isAr ? 'مخطط الأسنان ثلاثي الأبعاد' : '3D Dental Chart';
    const detailsLabel = isAr ? 'التفاصيل الكاملة' : 'Full Details';
    const contactTitle = isAr ? 'التواصل' : 'CONTACT';
    const billingTitle = isAr ? 'الفواتير' : 'BILLING';
    const visitStatusTitle = isAr ? 'حالة الزيارة' : 'VISIT STATUS';
    const callLabel = isAr ? 'اتصال' : 'Call';
    const waLabel = isAr ? 'واتساب' : 'WhatsApp';
    const waTplLabel = isAr ? `قوالب واتساب لـ ${entry.patient}` : `WhatsApp templates for ${entry.patient}`;
    const diagLabel = isAr ? 'رسوم التشخيص' : 'Diagnosis fee';
    const invoiceLabel = isAr ? 'الفاتورة' : 'Invoice';

    const primaryRow = `
      <div class="lumin-drawer-primary-row">
        ${canOpenChart ? `<button type="button" class="lumin-drawer-chart-btn" data-drawer-chart onclick="openPatientChart('${patientId}')">${ICONS.cube}<span>${escapeAttr(chartLabel)}</span></button>` : ''}
        <button type="button" class="lumin-drawer-details-btn ${canOpenChart ? '' : 'is-full'}" data-drawer-details aria-haspopup="dialog" onclick="openDashboardAppointmentDetails('${id}', this)">${ICONS.info}<span>${escapeAttr(detailsLabel)}</span></button>
      </div>`;

    const contactDock = `
      <div class="lumin-drawer-dock-group">
        <span class="lumin-drawer-overline">${escapeAttr(contactTitle)}</span>
        <div class="lumin-drawer-dock">
          ${canCall
            ? `<a href="tel:${escapeAttr(callPhone)}" class="lumin-drawer-dock-btn is-call" data-drawer-call>${ICONS.phone}<span>${escapeAttr(callLabel)}</span></a>`
            : `<button type="button" disabled class="lumin-drawer-dock-btn is-call" data-drawer-call aria-disabled="true">${ICONS.phone}<span>${escapeAttr(callLabel)}</span></button>`}
          <span class="lumin-drawer-dock-sep" aria-hidden="true"></span>
          <button type="button" class="lumin-drawer-dock-btn is-whatsapp" data-drawer-whatsapp ${canWhatsApp ? '' : 'disabled aria-disabled="true"'} onclick="openWhatsAppCustomMessage('${id}')">${ICONS.message}<span>${escapeAttr(waLabel)}</span></button>
          <span class="lumin-drawer-dock-sep is-wa" aria-hidden="true"></span>
          <button type="button" class="lumin-drawer-dock-chevron" data-whatsapp-template-toggle data-whatsapp-appointment-id="${id}" ${canWhatsApp ? '' : 'disabled aria-disabled="true"'} onclick="openWhatsAppTemplatePicker('${id}', this)" aria-haspopup="menu" aria-controls="whatsapp-template-dropdown" aria-expanded="false" aria-label="${escapeAttr(waTplLabel)}" title="${escapeAttr(waTplLabel)}">${ICONS.chevronDown}</button>
        </div>
      </div>`;

    const billingDock = showBilling ? `
      <div class="lumin-drawer-dock-group">
        <span class="lumin-drawer-overline">${escapeAttr(billingTitle)}</span>
        <div class="lumin-drawer-dock">
          ${showDiagnosis ? `<button type="button" class="lumin-drawer-dock-btn is-diagnosis" data-drawer-diagnosis onclick="openDiagnosisFeeModal('${id}')">${ICONS.dollar}<span>${escapeAttr(diagLabel)}</span></button><span class="lumin-drawer-dock-sep" aria-hidden="true"></span>` : ''}
          <button type="button" class="lumin-drawer-dock-btn is-invoice" data-drawer-invoice onclick="openPatientInvoices('${patientId}')">${ICONS.doc}<span>${escapeAttr(invoiceLabel)}</span></button>
        </div>
      </div>` : '';

    const docksRow = `<div class="lumin-drawer-docks-row ${showBilling ? '' : 'is-single'}">${contactDock}${billingDock}</div>`;

    const exceptionMeta = EXCEPTION_STATUSES.find(item => item.value === status) || null;
    const exceptionColor = exceptionMeta ? resolveStepColor(exceptionMeta, statusColorFn) : '';
    const exceptionLabel = exceptionMeta
      ? (isAr ? exceptionMeta.labelAr : exceptionMeta.labelEn)
      : (isAr ? 'إلغاء / لم يحضر' : 'Cancel / No-show');
    const currentIndex = WORKFLOW_STEPS.findIndex(item => item.value === status);
    const activeColor = currentIndex >= 0 ? resolveStepColor(WORKFLOW_STEPS[currentIndex], statusColorFn) : '#64748b';

    const visitStatusSection = canModify ? `
      <div class="lumin-drawer-status-section" data-drawer-status-section data-appointment-id="${id}" data-current-status="${escapeAttr(status)}">
        <div class="lumin-drawer-status-header">
          <span class="lumin-drawer-overline">${escapeAttr(visitStatusTitle)}</span>
          <button type="button" class="lumin-drawer-exception-btn" data-drawer-exception-trigger data-appointment-id="${id}" data-exception-active="${exceptionMeta ? 'true' : 'false'}" ${exceptionMeta ? `style="--exception-color:${exceptionColor};--exception-bg:${hexToRgba(exceptionColor, 0.14)};--exception-border:${hexToRgba(exceptionColor, 0.30)};"` : ''} aria-haspopup="menu" aria-expanded="false">
            ${exceptionMeta ? ICONS[exceptionMeta.icon] : ''}
            <span>${escapeAttr(exceptionLabel)}</span>
            <span class="lumin-drawer-exc-chevron" aria-hidden="true">${ICONS.chevronDown}</span>
          </button>
        </div>
        <div class="lumin-drawer-status-track" role="group" aria-label="${escapeAttr(visitStatusTitle)}" data-drawer-status-track data-pill-ready="false" data-has-active="${currentIndex >= 0 ? 'true' : 'false'}" style="--active-step-color:${activeColor};">
          <span class="lumin-drawer-status-pill" aria-hidden="true"></span>
          ${WORKFLOW_STEPS.map((step, index) => {
            const color = resolveStepColor(step, statusColorFn);
            const state = currentIndex === index ? 'current' : (currentIndex > index ? 'passed' : 'upcoming');
            const label = isAr ? step.labelAr : step.labelEn;
            return `<button type="button" class="lumin-drawer-status-step" data-drawer-status-step="${escapeAttr(step.value)}" data-step-index="${index}" data-step-state="${state}" data-step-color="${color}" aria-pressed="${state === 'current'}" style="--step-color:${color};--step-passed-bg:${hexToRgba(color, 0.11)};" title="${escapeAttr(label)}">${ICONS[step.icon]}<span>${escapeAttr(label)}</span></button>`;
          }).join('')}
        </div>
      </div>` : '';

    const medicalStrip = history.notable
      ? `<div class="lumin-drawer-medical-alert" data-drawer-medical-alert>
          ${ICONS.medicalAlert}
          <div class="lumin-drawer-medical-alert-body">
            <span class="lumin-drawer-medical-alert-title">${escapeAttr(isAr ? 'التاريخ الطبي' : 'MEDICAL HISTORY')}</span>
            <p class="lumin-drawer-medical-alert-text" dir="auto">${escapeAttr(history.text)}</p>
          </div>
        </div>`
      : `<div class="lumin-drawer-medical-muted" data-drawer-medical-muted>
          ${ICONS.medicalMuted}
          <span dir="auto">${escapeAttr(isAr ? `التاريخ الطبي: ${history.text || 'لا يوجد'}` : `Medical history: ${history.text || 'None reported'}`)}</span>
        </div>`;

    return `
      <button type="button" data-dashboard-appointment-actions-toggle data-open-label="${escapeAttr(openLabel)}" data-close-label="${escapeAttr(closeLabel)}" onclick="toggleDashboardAppointmentActions('${id}')" aria-expanded="${isExpanded}" aria-controls="${escapeAttr(panelId)}" aria-label="${escapeAttr(isExpanded ? closeLabel : openLabel)}">
        <span data-dashboard-appointment-actions-divider aria-hidden="true"></span>
        <span class="lumin-drawer-chevron-pill" aria-hidden="true">
          <svg data-dashboard-appointment-actions-chevron viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </span>
        <span data-dashboard-appointment-actions-divider aria-hidden="true"></span>
      </button>
      <div data-dashboard-appointment-actions-shell data-expanded="${isExpanded}" data-settled="${isExpanded}" ${isExpanded ? '' : 'hidden'}>
        <div class="lumin-drawer-clip">
          <div id="${escapeAttr(panelId)}" data-dashboard-appointment-actions ${hasPhone ? '' : 'data-no-phone="true"'} ${isExpanded ? '' : 'inert'}>
            ${primaryRow}
            ${docksRow}
            ${visitStatusSection}
            ${medicalStrip}
          </div>
        </div>
      </div>`;
  }

  function positionStatusPill(track, { animate = false } = {}) {
    if (!track?.isConnected) return;
    const pill = track.querySelector('.lumin-drawer-status-pill');
    const active = track.querySelector('[data-drawer-status-step][data-step-state="current"]');
    if (!pill) return;
    if (!active || !active.getClientRects().length) {
      track.dataset.hasActive = 'false';
      track.dataset.pillReady = 'true';
      return;
    }
    const trackRect = track.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const zoom = track.offsetWidth ? trackRect.width / track.offsetWidth : 1;
    const left = (activeRect.left - trackRect.left) / zoom - track.clientLeft;
    const width = activeRect.width / zoom;
    const height = activeRect.height / zoom;
    const color = active.dataset.stepColor || '#64748b';

    const skipTransition = !animate || reducedMotion();
    if (skipTransition) pill.style.transition = 'none';
    pill.style.width = `${width}px`;
    pill.style.height = `${height}px`;
    pill.style.transform = `translate3d(${left}px, 0, 0)`;
    track.style.setProperty('--active-step-color', color);
    track.dataset.hasActive = 'true';
    track.dataset.pillReady = 'true';
    if (skipTransition) {
      // Force layout so the positioned pill paints instantly without sliding from x=0.
      void pill.offsetWidth;
      pill.style.removeProperty('transition');
    }
  }

  function observeTrack(track) {
    if (!track || typeof ResizeObserver !== 'function' || trackObservers.has(track)) return;
    const ro = new ResizeObserver(() => {
      if (!track.isConnected) {
        ro.disconnect();
        observedTracks.delete(track);
        return;
      }
      positionStatusPill(track, { animate: false });
    });
    ro.observe(track);
    trackObservers.set(track, ro);
    observedTracks.add(track);
  }

  function paintStatusState(section, nextStatus, { animate = true } = {}) {
    if (!section) return;
    const canonical = canonicalStatus(nextStatus);
    const isAr = document.documentElement.dir === 'rtl';
    section.dataset.currentStatus = canonical;

    const currentIndex = WORKFLOW_STEPS.findIndex(item => item.value === canonical);
    const track = section.querySelector('[data-drawer-status-track]');
    if (track) {
      track.querySelectorAll('[data-drawer-status-step]').forEach(btn => {
        const idx = Number(btn.dataset.stepIndex);
        const state = currentIndex === idx ? 'current' : (currentIndex > idx ? 'passed' : 'upcoming');
        btn.dataset.stepState = state;
        btn.setAttribute('aria-pressed', String(state === 'current'));
      });
      positionStatusPill(track, { animate });
    }

    const excBtn = section.querySelector('[data-drawer-exception-trigger]');
    if (excBtn) {
      const meta = EXCEPTION_STATUSES.find(item => item.value === canonical) || null;
      excBtn.dataset.exceptionActive = meta ? 'true' : 'false';
      if (meta) {
        const color = meta.defaultColor;
        excBtn.style.setProperty('--exception-color', color);
        excBtn.style.setProperty('--exception-bg', hexToRgba(color, 0.14));
        excBtn.style.setProperty('--exception-border', hexToRgba(color, 0.3));
        excBtn.innerHTML = `${ICONS[meta.icon]}<span>${escapeAttr(isAr ? meta.labelAr : meta.labelEn)}</span><span class="lumin-drawer-exc-chevron" aria-hidden="true">${ICONS.chevronDown}</span>`;
      } else {
        excBtn.style.removeProperty('--exception-color');
        excBtn.style.removeProperty('--exception-bg');
        excBtn.style.removeProperty('--exception-border');
        excBtn.innerHTML = `<span>${escapeAttr(isAr ? 'إلغاء / لم يحضر' : 'Cancel / No-show')}</span><span class="lumin-drawer-exc-chevron" aria-hidden="true">${ICONS.chevronDown}</span>`;
      }
    }
  }

  function waitForShellTransitions(shell, panel) {
    if (reducedMotion()) return Promise.resolve();
    const anims = [
      ...(shell.getAnimations ? shell.getAnimations() : []),
      ...(panel?.getAnimations ? panel.getAnimations() : [])
    ];
    if (!anims.length) return Promise.resolve();
    return Promise.allSettled(anims.map(anim => anim.finished));
  }

  function toggle(expandedId) {
    closeExceptionMenu(false);
    document.querySelectorAll('[data-dashboard-appointment-card]').forEach(card => {
      const isExpanded = card.getAttribute('data-dashboard-appointment-card') === expandedId;
      const toggleBtn = card.querySelector('[data-dashboard-appointment-actions-toggle]');
      const shell = card.querySelector('[data-dashboard-appointment-actions-shell]');
      const panel = card.querySelector('[data-dashboard-appointment-actions]');
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', String(isExpanded));
        toggleBtn.setAttribute('aria-label', isExpanded ? toggleBtn.dataset.closeLabel : toggleBtn.dataset.openLabel);
      }
      if (!shell) return;
      const token = (shellTokens.get(shell) || 0) + 1;
      shellTokens.set(shell, token);
      if (isExpanded) {
        const wasHidden = shell.hidden || shell.dataset.expanded !== 'true';
        shell.hidden = false;
        if (panel) panel.inert = false;
        if (wasHidden) {
          shell.dataset.settled = 'false';
          shell.dataset.expanded = 'false';
          void shell.offsetHeight;
        }
        const track = panel?.querySelector('[data-drawer-status-track]');
        if (track) {
          observeTrack(track);
          positionStatusPill(track, { animate: false });
        }
        shell.dataset.expanded = 'true';
        void waitForShellTransitions(shell, panel).then(() => {
          if (shellTokens.get(shell) !== token || shell.dataset.expanded !== 'true') return;
          shell.dataset.settled = 'true';
          if (track?.isConnected) positionStatusPill(track, { animate: false });
        });
      } else {
        if (shell.hidden) return;
        shell.dataset.settled = 'false';
        shell.dataset.expanded = 'false';
        if (panel) panel.inert = true;
        void waitForShellTransitions(shell, panel).then(() => {
          if (shellTokens.get(shell) !== token || shell.dataset.expanded !== 'false') return;
          shell.hidden = true;
        });
      }
    });
  }

  async function selectStatus(appointmentId, nextStatus, trigger) {
    const id = String(appointmentId || '');
    if (!id || pendingStatusUpdates.has(id) || typeof window.changeDashboardAppointmentStatus !== 'function') return;
    const section = trigger?.closest('[data-drawer-status-section]')
      || document.querySelector(`[data-drawer-status-section][data-appointment-id="${CSS.escape ? CSS.escape(id) : id}"]`);
    const previousStatus = section?.dataset.currentStatus || 'Scheduled';
    if (canonicalStatus(nextStatus) === canonicalStatus(previousStatus)) return;

    pendingStatusUpdates.add(id);
    if (trigger) trigger.setAttribute('aria-busy', 'true');
    paintStatusState(section, nextStatus, { animate: true });

    let saved = false;
    try {
      saved = Boolean(await window.changeDashboardAppointmentStatus(id, nextStatus));
    } finally {
      pendingStatusUpdates.delete(id);
      if (trigger?.isConnected) trigger.removeAttribute('aria-busy');
      if (!saved && section?.isConnected) {
        paintStatusState(section, previousStatus, { animate: true });
      }
    }
  }

  function closeExceptionMenu(restoreFocus = false) {
    const prevMenu = exceptionMenu;
    const prevAnchor = exceptionAnchor;
    exceptionMenu = null;
    exceptionAnchor = null;
    exceptionAppointmentId = null;
    if (exceptionPosFrame !== null) {
      cancelAnimationFrame(exceptionPosFrame);
      exceptionPosFrame = null;
    }
    prevAnchor?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && prevAnchor?.isConnected) prevAnchor.focus({ preventScroll: true });
    if (!prevMenu) return;
    prevMenu.style.pointerEvents = 'none';
    prevMenu.inert = true;
    const panel = prevMenu.firstElementChild;
    if (!reducedMotion() && panel?.animate) {
      panel.animate(
        [{ opacity: 1, transform: 'translateY(0) scale(1)' }, { opacity: 0, transform: 'translateY(-4px) scale(0.96)' }],
        { duration: 130, easing: 'ease-in', fill: 'forwards' }
      ).finished.then(() => prevMenu.remove()).catch(() => prevMenu.remove());
    } else {
      prevMenu.remove();
    }
  }

  function positionExceptionMenu() {
    if (!exceptionAnchor?.isConnected || !exceptionMenu) return closeExceptionMenu(false);
    const bounds = exceptionAnchor.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewLeft = viewport?.offsetLeft || 0;
    const viewTop = viewport?.offsetTop || 0;
    const viewWidth = viewport?.width || window.innerWidth;
    const viewHeight = viewport?.height || window.innerHeight;
    if (!exceptionAnchor.getClientRects().length || bounds.bottom < viewTop || bounds.top > viewTop + viewHeight) {
      return closeExceptionMenu(false);
    }
    const scale = exceptionMenu.offsetWidth ? exceptionMenu.getBoundingClientRect().width / exceptionMenu.offsetWidth : 1;
    const margin = 12;
    const gap = 6;
    const style = getComputedStyle(exceptionMenu);
    const safeTop = parseFloat(style.getPropertyValue('--lumin-exc-safe-top')) || 0;
    const safeBottom = parseFloat(style.getPropertyValue('--lumin-exc-safe-bottom')) || 0;
    const width = Math.min(204 * scale, viewWidth - margin * 2);
    exceptionMenu.style.width = `${width / scale}px`;
    const height = exceptionMenu.offsetHeight * scale;
    const below = viewTop + viewHeight - bounds.bottom - margin - gap - safeBottom;
    const above = bounds.top - viewTop - margin - gap - safeTop;
    const openAbove = below < height && above > below;
    const rtl = document.documentElement.dir === 'rtl';
    const preferredLeft = rtl ? bounds.left : bounds.right - width;
    const left = Math.max(viewLeft + margin, Math.min(viewLeft + viewWidth - width - margin, preferredLeft));
    const top = Math.max(
      viewTop + margin + safeTop,
      Math.min(viewTop + viewHeight - height - margin - safeBottom, openAbove ? bounds.top - height - gap : bounds.bottom + gap)
    );
    exceptionMenu.style.left = `${left / scale}px`;
    exceptionMenu.style.top = `${top / scale}px`;
    exceptionMenu.dataset.side = openAbove ? 'above' : 'below';
    exceptionMenu.dir = rtl ? 'rtl' : 'ltr';
  }

  function scheduleExceptionPosition() {
    if (!exceptionMenu || exceptionPosFrame !== null) return;
    exceptionPosFrame = requestAnimationFrame(() => {
      exceptionPosFrame = null;
      positionExceptionMenu();
    });
  }

  function openExceptionMenu(trigger) {
    if (!trigger) return;
    const section = trigger.closest('[data-drawer-status-section]');
    const appointmentId = trigger.dataset.appointmentId || section?.dataset.appointmentId;
    if (!appointmentId) return;
    if (exceptionAnchor === trigger && exceptionMenu) {
      closeExceptionMenu(true);
      return;
    }
    closeExceptionMenu(false);
    const currentStatus = canonicalStatus(section?.dataset.currentStatus);
    const isAr = document.documentElement.dir === 'rtl';
    exceptionAnchor = trigger;
    exceptionAppointmentId = appointmentId;
    exceptionMenu = document.createElement('div');
    exceptionMenu.className = 'lumin-drawer-exception-menu';
    exceptionMenu.id = `lumin-drawer-exc-menu-${++menuSequence}`;
    exceptionMenu.innerHTML = `<div class="lumin-drawer-exception-panel" role="menu" aria-label="${escapeAttr(isAr ? 'إلغاء أو لم يحضر' : 'Cancel or No-show')}">${EXCEPTION_STATUSES.map(item => `
      <button type="button" class="lumin-drawer-exception-item ${item.destructive ? 'is-destructive' : ''}" role="menuitemradio" tabindex="-1" data-drawer-exception-choice="${escapeAttr(item.value)}" aria-checked="${currentStatus === item.value}">
        ${ICONS[item.icon]}
        <span>${escapeAttr(isAr ? item.labelAr : item.labelEn)}</span>
        ${ICONS.check}
      </button>`).join('')}</div>`;
    document.body.appendChild(exceptionMenu);
    trigger.setAttribute('aria-expanded', 'true');
    positionExceptionMenu();
    if (!exceptionMenu) return;
    const first = exceptionMenu.querySelector('[role="menuitemradio"][aria-checked="true"]')
      || exceptionMenu.querySelector('[role="menuitemradio"]');
    first?.focus({ preventScroll: true });
    if (!reducedMotion() && exceptionMenu.firstElementChild?.animate) {
      exceptionMenu.firstElementChild.animate(
        [{ opacity: 0, transform: `translateY(${exceptionMenu.dataset.side === 'above' ? 6 : -6}px) scale(0.95)` }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
        { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }
  }

  function syncAfterRender(list) {
    if (exceptionAnchor && !exceptionAnchor.isConnected) closeExceptionMenu(false);
    // Clean up observers for detached tracks.
    observedTracks.forEach(track => {
      if (!track.isConnected) {
        trackObservers.get(track)?.disconnect();
        observedTracks.delete(track);
      }
    });
    const root = list || document;
    root.querySelectorAll('[data-dashboard-appointment-actions-shell][data-expanded="true"] [data-drawer-status-track]').forEach(track => {
      observeTrack(track);
      positionStatusPill(track, { animate: false });
    });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', event => {
      const stepBtn = event.target.closest?.('[data-drawer-status-step]');
      if (stepBtn && stepBtn.closest('#view-dashboard')) {
        const section = stepBtn.closest('[data-drawer-status-section]');
        if (section?.dataset.appointmentId) {
          void selectStatus(section.dataset.appointmentId, stepBtn.dataset.drawerStatusStep, stepBtn);
        }
        return;
      }
      const excTrigger = event.target.closest?.('[data-drawer-exception-trigger]');
      if (excTrigger && excTrigger.closest('#view-dashboard')) {
        event.stopPropagation();
        openExceptionMenu(excTrigger);
        return;
      }
      const excChoice = event.target.closest?.('.lumin-drawer-exception-menu [data-drawer-exception-choice]');
      if (excChoice && exceptionMenu?.contains(excChoice)) {
        const id = exceptionAppointmentId;
        const choice = excChoice.dataset.drawerExceptionChoice;
        const anchor = exceptionAnchor;
        closeExceptionMenu(true);
        if (id && choice) void selectStatus(id, choice, anchor);
      }
    });

    document.addEventListener('pointerdown', event => {
      if (exceptionMenu && !exceptionMenu.contains(event.target) && !exceptionAnchor?.contains(event.target)) {
        closeExceptionMenu(false);
      }
    });

    document.addEventListener('keydown', event => {
      if (!exceptionMenu) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeExceptionMenu(true);
        return;
      }
      if (event.key === 'Tab') {
        closeExceptionMenu(true);
        return;
      }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const items = Array.from(exceptionMenu.querySelectorAll('[role="menuitemradio"]'));
        if (!items.length) return;
        let idx = items.indexOf(document.activeElement);
        if (event.key === 'Home') idx = 0;
        else if (event.key === 'End') idx = items.length - 1;
        else idx = (idx + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
        items[idx].focus({ preventScroll: true });
      }
    }, true);

    document.addEventListener('scroll', event => {
      if (exceptionMenu && !exceptionMenu.contains(event.target)) scheduleExceptionPosition();
    }, true);
    window.addEventListener('resize', scheduleExceptionPosition);
    window.visualViewport?.addEventListener('resize', scheduleExceptionPosition);
    window.visualViewport?.addEventListener('scroll', scheduleExceptionPosition);
    window.addEventListener('hashchange', () => closeExceptionMenu(false));
  }

  window.LuminDashboardDrawer = {
    markup,
    toggle,
    syncAfterRender,
    positionStatusPill,
    selectStatus,
    openExceptionMenu,
    closeExceptionMenu,
    WORKFLOW_STEPS,
    EXCEPTION_STATUSES
  };
})();
