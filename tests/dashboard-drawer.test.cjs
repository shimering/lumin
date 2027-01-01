const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

let playwright;
try { playwright = require('playwright'); } catch (_) { /* Optional when Playwright is unavailable. */ }

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const fixture = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');

function helper(name) {
  const start = source.search(new RegExp(`    (?:async )?function ${name}\\(`));
  assert.ok(start >= 0, `Missing helper: ${name}`);
  const rest = source.slice(start);
  const end = rest.slice(1).search(/\n    (?:async )?function /);
  return end >= 0 ? rest.slice(0, end + 1) : rest;
}

const initialization = source.slice(
  source.indexOf('    const dashboardStatusPicker ='),
  source.indexOf('    async function changeDashboardAppointmentStatus(')
);

test('dashboard appointment drawer matches iPad layout, spring animations, and workflows', { skip: !playwright && 'Playwright is unavailable' }, async t => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(fixture);
      return;
    }
    const target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader(
      'Content-Type',
      target.endsWith('.css') ? 'text/css' : target.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'
    );
    res.end(fs.readFileSync(target));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));

  const engine = process.env.LUMIN_TEST_BROWSER_ENGINE || 'chromium';
  const browser = await playwright[engine].launch({
    headless: true,
    executablePath: process.env.LUMIN_TEST_BROWSER_EXECUTABLE || undefined,
    channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || undefined
  });
  t.after(() => browser.close());

  const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  const url = `http://127.0.0.1:${server.address().port}`;
  await page.goto(url);
  await page.addScriptTag({ url: `${url}/vendor/lucide.min.js` });
  await page.addScriptTag({ url: `${url}/lumin-appointment-status.js?v=2` });
  await page.addScriptTag({ url: `${url}/lumin-dashboard-drawer.js?v=1` });
  await page.addScriptTag({ url: `${url}/lumin-appointment-details.js?v=4` });
  await page.addScriptTag({ content: `
    ${source.match(/    const APPOINTMENT_STATUSES = [^\n]+/)[0]}
    ${source.slice(source.indexOf('    const DEFAULT_APPOINTMENT_STATUS_COLORS ='), source.indexOf('    const APPOINTMENT_SELECT_FIELDS ='))}
    let currentUiLanguage = 'en', expandedDashboardAppointmentId = null, dashboardInvoiceRenderToken = 0;
    let currentSession = { user: { id: 'u1' } };
    let allowed = true, appointmentsLoaded = true, isDoctor = true;
    let appointmentCalendarMode = 'month', selectedAppointmentId = null, appointmentCardPopoverId = null;
    let whatsappTemplatePickerAnchor = null, whatsappTemplatePickerScope = null;
    const currentUserAccess = { isDoctor: true };
    const dashboardDayCache = new Map(), recentLocalAppointmentChanges = new Map();
    const appointmentToday = new Date(2026, 9, 4), dashboardSelectedDate = appointmentToday;
    const appointmentDayFormatter = new Intl.DateTimeFormat('en', { dateStyle: 'long' });
    const appointmentShortDateFormatter = appointmentDayFormatter;
    const appointmentVisitTypes = [{ id: 'vt1', name: 'Check-up', active: true, color: '#2563eb' }];
    const patients = [
      { id: 'p1', name: 'Mohamed Test', age: 40, phone: '+201003810066', medicalHistory: 'None reported' },
      { id: 'p2', name: 'دينا نبيل', age: 48, phone: '', medicalHistory: 'Penicillin allergy' },
      { id: 'p3', name: 'Cancelled Case', age: 30, phone: '+201000119096', medicalHistory: '' }
    ];
    let appointments = [
      { id: 'a1', patientId: 'p1', patient: 'Mohamed Test', doctor: 'Mohamed gazzar', status: 'Scheduled', time: '10:00 AM', duration: 90, startAt: '2026-10-04T10:00:00Z', appointmentColor: '#6d28d9', visitTypeId: 'vt1', patientPhone: '+201003810066', patientMedicalHistory: 'None reported' },
      { id: 'a2', patientId: 'p2', patient: 'دينا نبيل', doctor: 'Mohamed gazzar', status: 'Confirmed', time: '11:30 AM', duration: 30, startAt: '2026-10-04T11:30:00Z', appointmentColor: '#2563eb', visitTypeId: 'vt1', patientPhone: '', patientMedicalHistory: 'Penicillin allergy' },
      { id: 'a3', patientId: 'p3', patient: 'Cancelled Case', doctor: 'Mohamed gazzar', status: 'Cancelled', time: '01:00 PM', duration: 30, startAt: '2026-10-04T13:00:00Z', appointmentColor: '#e11d48', visitTypeId: 'vt1', patientPhone: '+201000119096', patientMedicalHistory: '' }
    ];
    const translations = { Scheduled: 'مجدول', Confirmed: 'مؤكد', 'Checked in': 'تم الحضور', 'In progress': 'قيد العلاج', Completed: 'مكتمل', Cancelled: 'ملغي', 'No-show': 'لم يحضر' };
    window.statusWrites = [];
    window.popoverOpenedFor = null;
    function arabicUiPhrase(status) { return translations[status] || status; }
    function escapeHtml(value) { const el = document.createElement('span'); el.textContent = String(value ?? ''); return el.innerHTML; }
    function canModifyAppointments() { return allowed; }
    function refreshMyAttendanceState() {}
    function ensureDashboardAppointmentsLoaded() {}
    function canViewDashboardInvoices() { return false; }
    function syncDashboardMobileTabs() {}
    function renderDashboardDoctorFilter() { return { label: 'Mohamed gazzar' }; }
    function dashboardAppointmentsForDate() { return appointments; }
    function dashboardDayContext() { return 'fixture'; }
    function sameAppointmentDate() { return true; }
    function patientAgeLabel(p) { return p?.age ? p.age + ' yrs' : 'N/A'; }
    function normaliseCallPhone(v) { return String(v || '').replace(/[^\\d+]/g, ''); }
    function normaliseWhatsAppPhone(v) { return String(v || '').replace(/[^\\d]/g, ''); }
    function hasPageAccess() { return true; }
    function appointmentColorRgba() { return '#eff6ff'; }
    function appointmentTextColor() { return '#1d4ed8'; }
    function appointmentDurationLabel(m) { return m + ' min'; }
    function checkedInWaitIndicatorMarkup() { return ''; }
    function appointmentVisitTypeBadgeMarkup() { return '<span class="appointment-visit-type-badge">Check-up</span>'; }
    function dashboardMobileContactActionsMarkup() { return ''; }
    function refreshWhatsAppTemplatePickerAnchor() {}
    function ensureAppointmentWaitIndicatorTimer() {}
    function closeWhatsAppTemplatePicker() {}
    function markLocalAppointmentChange(id) { recentLocalAppointmentChanges.set(id, true); }
    function appointmentVisitTypeForEntry(entry) { return appointmentVisitTypes.find(t => t.id === entry.visitTypeId) || appointmentVisitTypes[0]; }
    function appointmentTimeRange(entry) { return entry.time; }
    function appointmentPopoverText(en, ar) { return currentUiLanguage === 'ar' ? ar : en; }
    function appointmentPopoverAnchor() { return null; }
    function whatsAppSplitControlMarkup() { return '<button type="button">WA</button>'; }
    function openPatientChart(id) { window.chartOpened = id; }
    function openPatientInvoices(id) { window.invoiceOpened = id; }
    function openDiagnosisFeeModal(id) { window.diagnosisOpened = id; }
    function openWhatsAppCustomMessage(id) { window.waOpened = id; }
    function openWhatsAppTemplatePicker(id) { window.waTplOpened = id; }
    async function updateAppointmentRecordWithRetry(id, values) {
      window.statusWrites.push({ id, values });
      return { data: { ...appointments.find(a => a.id === id), ...values } };
    }
    function replaceAppointmentRecord(data) {
      appointments = appointments.map(a => a.id === data.id ? data : a);
      return data;
    }
    function queueAppointmentPushNotification() {}
    function renderAppointments() {}
    window.alert = msg => window.lastAlert = msg;
    ${helper('escapeAppointmentText')}
    ${helper('setStableHtml')}
    ${helper('canonicalAppointmentStatus')}
    ${helper('appointmentStatusColor')}
    ${helper('openDashboardPatientProfile')}
    ${helper('openDashboardAppointmentDetails')}
    ${helper('positionAppointmentCardPopover')}
    ${helper('closeAppointmentCardPopover')}
    ${helper('openAppointmentCardPopover')}
    ${helper('changeDashboardAppointmentStatus')}
    ${initialization}
    ${helper('renderDashboard')}
    document.getElementById('auth-gate').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('view-dashboard').classList.remove('hidden');
    document.body.classList.add('lumin-raised');
    renderDashboard();
  ` });

  const settle = (ms = 360) => page.waitForTimeout(ms);

  await t.test('toggle bar and drawer span full card width with zero overflow across viewports', async () => {
    for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => {
        document.documentElement.classList.toggle('is-laptop-device', innerWidth >= 1024);
        document.documentElement.dir = 'ltr';
        currentUiLanguage = 'en';
        renderDashboard();
      });
      const card1 = page.locator('[data-dashboard-appointment-card="a1"]');
      const toggle1 = card1.locator('[data-dashboard-appointment-actions-toggle]');
      const shell1 = card1.locator('[data-dashboard-appointment-actions-shell]');
      await toggle1.click();
      await settle(380);
      assert.equal(await toggle1.getAttribute('aria-expanded'), 'true');
      assert.equal(await shell1.getAttribute('data-expanded'), 'true');
      assert.equal(await shell1.isVisible(), true);

      const geom = await page.evaluate(() => {
        const card = document.querySelector('[data-dashboard-appointment-card="a1"]');
        const toggle = card.querySelector('[data-dashboard-appointment-actions-toggle]');
        const panel = card.querySelector('[data-dashboard-appointment-actions]');
        const pill = card.querySelector('.lumin-drawer-status-pill');
        const activeStep = card.querySelector('[data-drawer-status-step][data-step-state="current"]');
        const cRect = card.getBoundingClientRect();
        const tRect = toggle.getBoundingClientRect();
        const pRect = panel.getBoundingClientRect();
        const pillRect = pill.getBoundingClientRect();
        const stepRect = activeStep.getBoundingClientRect();
        return {
          widthDiffToggle: Math.abs((cRect.width - parseFloat(getComputedStyle(card).paddingLeft) - parseFloat(getComputedStyle(card).paddingRight)) - tRect.width),
          widthDiffPanel: Math.abs(tRect.width - pRect.width),
          pillDeltaX: Math.abs(pillRect.left - stepRect.left),
          pillDeltaW: Math.abs(pillRect.width - stepRect.width),
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1
        };
      });
      assert.ok(geom.widthDiffToggle < 6, `Toggle should span full card width: ${JSON.stringify({ width, geom })}`);
      assert.ok(geom.widthDiffPanel < 6, `Panel should span full toggle width: ${JSON.stringify({ width, geom })}`);
      assert.ok(geom.pillDeltaX < 2, `Status pill should align with active step: ${JSON.stringify({ width, geom })}`);
      assert.ok(geom.pillDeltaW < 2, `Status pill width should match active step: ${JSON.stringify({ width, geom })}`);
      assert.equal(geom.overflow, false, `No horizontal overflow at ${width}px`);

      // Collapse again for clean next iteration
      await toggle1.click();
      await settle(320);
      assert.equal(await shell1.getAttribute('data-expanded'), 'false');
      assert.equal(await shell1.evaluate(el => el.hidden), true);
    }
  });

  await t.test('exclusive toggle, animations, andFull Details popover in month mode', async () => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const card1 = page.locator('[data-dashboard-appointment-card="a1"]');
    const card2 = page.locator('[data-dashboard-appointment-card="a2"]');
    await card1.locator('[data-dashboard-appointment-actions-toggle]').click();
    await settle(380);
    assert.equal(await card1.locator('[data-dashboard-appointment-actions-shell]').getAttribute('data-expanded'), 'true');
    assert.equal(await card1.locator('[data-drawer-medical-muted]').isVisible(), true);
    assert.equal(await card1.locator('[data-drawer-chart]').isVisible(), true);
    assert.equal(await card1.locator('[data-drawer-diagnosis]').isVisible(), true);
    assert.equal(await card1.locator('[data-drawer-invoice]').isVisible(), true);

    // Open card2 — card1 must collapse automatically
    await card2.locator('[data-dashboard-appointment-actions-toggle]').click();
    await settle(380);
    assert.equal(await card1.locator('[data-dashboard-appointment-actions-shell]').getAttribute('data-expanded'), 'false');
    assert.equal(await card1.locator('[data-dashboard-appointment-actions-shell]').evaluate(el => el.hidden), true);
    assert.equal(await card2.locator('[data-dashboard-appointment-actions-shell]').getAttribute('data-expanded'), 'true');

    // Card2 has notable medical history + missing phone
    assert.equal(await card2.locator('[data-drawer-medical-alert]').isVisible(), true);
    assert.match(await card2.locator('[data-drawer-medical-alert]').textContent(), /Penicillin allergy/);
    assert.equal(await card2.locator('[data-drawer-whatsapp]').isDisabled(), true);

    // Full Details opens #appointment-card-popover even when appointmentCalendarMode === 'month'
    await card2.locator('[data-drawer-details]').click();
    await page.waitForTimeout(80);
    assert.equal(await page.locator('#appointment-card-popover').isVisible(), true);
    await page.locator('#appointment-card-popover [data-close-appointment-popover]').click();
  });

  await t.test('non-doctor sees full-width Full Details, cancelled hides Diagnosis fee', async () => {
    await page.evaluate(() => {
      currentUserAccess.isDoctor = false;
      renderDashboard();
    });
    const card2 = page.locator('[data-dashboard-appointment-card="a2"]');
    assert.equal(await card2.locator('[data-drawer-chart]').count(), 0);
    assert.equal(await card2.locator('[data-drawer-details]').evaluate(el => el.classList.contains('is-full')), true);

    const card3 = page.locator('[data-dashboard-appointment-card="a3"]');
    await card3.locator('[data-dashboard-appointment-actions-toggle]').click();
    await settle(360);
    assert.equal(await card3.locator('[data-drawer-diagnosis]').count(), 0);
    assert.equal(await card3.locator('[data-drawer-invoice]').isVisible(), true);
    assert.equal(await card3.locator('[data-drawer-exception-trigger]').getAttribute('data-exception-active'), 'true');
    assert.equal(await card3.locator('[data-drawer-status-track]').getAttribute('data-has-active'), 'false');

    await page.evaluate(() => { currentUserAccess.isDoctor = true; renderDashboard(); });
  });

  await t.test('5-step workflow bar saves In progress for In chair and exception menu saves No-show', async () => {
    const card1 = page.locator('[data-dashboard-appointment-card="a1"]');
    await card1.locator('[data-dashboard-appointment-actions-toggle]').click();
    await settle(360);

    // Click "In chair"
    await card1.locator('[data-drawer-status-step="In progress"]').click();
    await settle(360);
    const lastWrite = await page.evaluate(() => window.statusWrites.at(-1));
    assert.deepEqual(lastWrite, { id: 'a1', values: { status: 'In progress' } });
    assert.equal(await card1.locator('[data-drawer-status-step="In progress"]').getAttribute('data-step-state'), 'current');
    assert.equal(await card1.locator('[data-drawer-status-step="Scheduled"]').getAttribute('data-step-state'), 'passed');
    assert.equal(await card1.locator('[data-drawer-status-step="Completed"]').getAttribute('data-step-state'), 'upcoming');

    // Open Cancel / No-show menu and verify bounds + selection
    await card1.locator('[data-drawer-exception-trigger]').click();
    await page.waitForTimeout(200);
    const menuBox = await page.locator('.lumin-drawer-exception-menu').boundingBox();
    assert.ok(menuBox && menuBox.x >= 8 && menuBox.x + menuBox.width <= 812, `Exception menu fits horizontally: ${JSON.stringify(menuBox)}`);
    assert.ok(menuBox && menuBox.y >= 8 && menuBox.y + menuBox.height <= 1172, `Exception menu fits vertically: ${JSON.stringify(menuBox)}`);
    await page.locator('.lumin-drawer-exception-menu [data-drawer-exception-choice="No-show"]').click();
    await settle(300);
    const excWrite = await page.evaluate(() => window.statusWrites.at(-1));
    assert.deepEqual(excWrite, { id: 'a1', values: { status: 'No-show' } });
    assert.equal(await card1.locator('[data-drawer-exception-trigger]').getAttribute('data-exception-active'), 'true');
    assert.equal(await card1.locator('[data-drawer-status-track]').getAttribute('data-has-active'), 'false');
  });

  await t.test('Arabic RTL and reduced motion + flat theme work cleanly', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
      document.body.classList.remove('lumin-raised');
      currentUiLanguage = 'ar';
      renderDashboard();
    });
    const card1 = page.locator('[data-dashboard-appointment-card="a1"]');
    assert.equal(await card1.locator('[data-dashboard-appointment-actions-shell]').getAttribute('data-expanded'), 'true');
    assert.match(await card1.locator('[data-drawer-details]').textContent(), /التفاصيل الكاملة/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);

    // Re-rendering retains the status trigger DOM node
    await page.evaluate(() => { window.origStatusTrigger = document.querySelector('[data-appointment-id="a1"][data-appointment-status-trigger]'); renderDashboard(); });
    assert.equal(await page.evaluate(() => document.querySelector('[data-appointment-id="a1"][data-appointment-status-trigger]') === window.origStatusTrigger), true);
  });

  assert.deepEqual(errors, [], 'no runtime page errors');
});
