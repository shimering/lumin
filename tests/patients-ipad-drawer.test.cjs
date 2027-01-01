const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

let chromium;
try { ({ chromium } = require('playwright')); } catch (_) {}

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extractFn(name) {
  const start = html.search(new RegExp(`    (?:async )?function ${name}\\(`));
  assert.ok(start >= 0, `Could not locate function ${name}`);
  return html.slice(start, html.indexOf('\n    }', start) + 6);
}

test('Lumin iPad Patients page: unified toolbar, Action Drawer, 10/50/100 pagination, and Inventory navbar promotion', { skip: !chromium && 'Playwright unavailable' }, async t => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''));
      return;
    }
    const target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('Content-Type', target.endsWith('.css') ? 'text/css' : 'application/javascript');
    res.end(fs.readFileSync(target));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));

  const browser = await chromium.launch({ headless: true, channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1194, height: 834 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for (const file of ['vendor/lucide.min.js', 'lumin-nav-motion.js', 'lumin-mobile-nav.js', 'lumin-patients.js']) {
    await page.addScriptTag({ path: path.join(root, file) });
  }
  await page.addScriptTag({ content: `
    let currentUiLanguage = 'en';
    let currentSession = { user: { id: 'u-1' } };
    let currentUserAccess = { active: true, isAdmin: true, permissions: new Set(['patients', 'chart', 'inventory', 'finances', 'analytics', 'hr', 'implants']) };
    let patientsLoaded = true, patientDirectoryLoaded = true, patientDirectoryTotal = 120;
    const PATIENT_QUERY_PAGE_SIZE = 50;
    let patientQueryPageSize = 50, patientQueryPage = 1, patientQuerySignature = '', patientQueryTimer = null, patientQueryResizeFrame = null;
    let editingPatientId = null, mergePatientPrimaryId = null, mergePatientCandidateId = null, mergePatientStandalone = false, mergePatientPreview = null, mergePatientProcedureChoices = {}, mergePatientSelectedInvoiceIds = new Set(), mergePatientPreviewRequest = 0;
    const sampleNames = [
      'جودي احمد توفيق', 'محمد اشرف عطوه', 'مصطفى صدقي', 'عمرو صدقي', 'سمر حميدو المعداوي',
      'عبدالرحمن فواد', 'اشجان علي', 'شيماء محمد', 'محمد حامد محمود', 'ليلي احمد عبد العزيز البرير',
      'زينب محمد محمد', 'سليم احمد بكر محمد', 'ممدوح زيد المجد'
    ];
    const patients = Array.from({ length: 120 }, (_, i) => ({
      id: 'p-' + (2677 - i),
      patientNumber: 2677 - i,
      name: sampleNames[i % sampleNames.length],
      phone: '0100' + String(1029388 + i).padStart(7, '0'),
      secondaryPhone: '',
      address: '',
      medicalHistory: ''
    }));
    const patientDirectoryRows = patients.slice(0, 50);
    const ARABIC_UI_TEXT = {};
    function hasPageAccess(key) {
      if (key === 'clinic-management') return ['finances', 'analytics', 'hr'].some(p => currentUserAccess.permissions.has(p));
      return currentUserAccess.isAdmin || currentUserAccess.permissions.has(key);
    }
    function escapeHtml(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
    function formatPatientNumber(p) { return '#' + p.patientNumber; }
    function normaliseCallPhone(v) { return v; }
    function normaliseWhatsAppPhone(v) { return v; }
    function patientProfilePhoneContext(id) { const p = patients.find(x => x.id === id); return p ? { rawPhone: p.phone } : null; }
    function setStableHtml(el, markup) { el.innerHTML = markup; }
    function schedulePatientQueryViewportUpdate() {}
    function updatePatientProcedureRange() {}
    function populatePatientProcedureOptions() {}
    function renderPatientProcedureResults() {}
    async function ensurePatientDirectoryPageLoaded() { return true; }
    async function ensurePatientsLoaded() { return true; }
    async function refreshImplantProgress() {}
    function openPatientWorkspace(id, tab) { window.lastAction = { type: 'workspace', id, tab }; }
    function openPatientInvoices(id) { window.lastAction = { type: 'invoices', id }; }
    function openEditPatientModal(id) { window.lastAction = { type: 'edit', id }; }
    function openPatientChart(id) { window.lastAction = { type: 'chart', id }; }
    function deletePatient(id) { window.lastAction = { type: 'delete', id }; }
    function openNewPatientModal() { window.lastAction = { type: 'new-patient' }; }
    function setMergePatientMessage(msg) { const el = document.getElementById('merge-patient-message'); if (el) { el.textContent = msg; el.classList.toggle('hidden', !msg); } }
    function resetMergePatientReview() { document.getElementById('merge-patient-review')?.classList.add('hidden'); }
    ${extractFn('patientPhoneActionsMarkup')}
    ${extractFn('mergePatientSummaryMarkup')}
    ${extractFn('mergePatientSearchValue')}
    ${extractFn('renderMergePatientCandidates')}
    ${extractFn('renderMergePrimaryPicker')}
    ${extractFn('renderMergePrimaryCandidates')}
    ${extractFn('selectMergePrimaryPatient')}
    ${extractFn('clearMergePrimaryPatient')}
    ${extractFn('openMergePatientModal')}
    ${extractFn('closeMergePatientModal')}
    ${extractFn('currentPatientQueryPageSize')}
    ${extractFn('setPatientQueryPageSize')}
    ${extractFn('changePatientQueryPage')}
    ${extractFn('renderPatientQueryPagination')}
    ${extractFn('normalisePatientSearchText')}
    ${extractFn('patientSearchTermsMatch')}
    ${extractFn('runPatientQuery')}

    document.getElementById('auth-gate').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('app-main').querySelectorAll(':scope > section').forEach(s => s.classList.add('hidden'));
    document.getElementById('view-patients').classList.remove('hidden');
    document.body.classList.add('patient-query-active');
    document.getElementById('nav-btn-inventory').classList.remove('hidden');
    document.getElementById('nav-btn-clinic-management').classList.remove('hidden');
    document.getElementById('nav-btn-prices').classList.remove('hidden');
    document.getElementById('nav-btn-settings').classList.remove('hidden');
    document.getElementById('nav-btn-patients').setAttribute('aria-current', 'page');
    document.documentElement.style.setProperty('--lumin-section-accent', '#7C3AED');
    document.documentElement.style.setProperty('--lumin-section-accent-rgb', '124, 58, 237');
    if (window.LuminMobileNav) {
      window.testMobileNav = LuminMobileNav.create({
        source: document.getElementById('app-primary-nav'),
        shell: document.getElementById('app-shell'),
        getLanguage: () => currentUiLanguage,
        onQuickCreate: () => {},
        closeQuickCreate: () => {},
        onLayout: () => {}
      });
    }
    runPatientQuery();
    if (window.lucide) lucide.createIcons();
    document.dispatchEvent(new Event('DOMContentLoaded'));
  ` });

  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await settle();

  // Verify Inventory is in navbar and absent from Clinic Management
  assert.equal(await page.locator('#nav-btn-inventory').count(), 1);
  assert.equal(await page.locator('#clinic-management-tab-inventory').count(), 0);
  assert.equal(await page.locator('#view-clinic-management #view-inventory').count(), 0);
  assert.equal(await page.locator('#app-main > #view-inventory').count(), 1);

  // Verify default pagination (50 / page) and summary
  assert.equal(await page.locator('#patients-table-body tr').count(), 50);
  assert.equal(await page.locator('#patient-query-page-summary').textContent(), '1–50 of 120');
  assert.equal(await page.locator('#patient-query-page-indicator').textContent(), 'Page 1 / 3');
  assert.equal(await page.locator('#patient-query-page-size-group [data-page-size="50"]').getAttribute('aria-pressed'), 'true');

  // Verify unified toolbar elements sit cleanly on a single row on iPad
  const ipadHeadingBox = await page.locator('.patients-toolbar-heading').boundingBox();
  const ipadSearchBox = await page.locator('#patient-query-input').boundingBox();
  const ipadTabsBox = await page.locator('#patients-tabs').boundingBox();
  const ipadNewBox = await page.locator('#patients-btn-new').boundingBox();
  assert.ok(ipadSearchBox.width >= 140, `iPad search bar must be visible with width >=140 (got ${ipadSearchBox.width})`);
  assert.ok(Math.abs((ipadHeadingBox.y + ipadHeadingBox.height / 2) - (ipadSearchBox.y + ipadSearchBox.height / 2)) < 8, 'iPad search aligns vertically with heading');
  assert.ok(Math.abs((ipadHeadingBox.y + ipadHeadingBox.height / 2) - (ipadTabsBox.y + ipadTabsBox.height / 2)) < 8, 'iPad tabs align vertically with heading');
  assert.ok(ipadSearchBox.x + ipadSearchBox.width <= ipadTabsBox.x + 2, 'iPad search sits to the left of tabs');
  assert.ok(ipadTabsBox.x + ipadTabsBox.width <= ipadNewBox.x + 2, 'iPad tabs sit to the left of New Patient button');

  // Collapsed drawer starts inert & aria-hidden="true"
  const firstRow = page.locator('#patients-table-body tr').first();
  const secondRow = page.locator('#patients-table-body tr').nth(1);
  const firstToggle = firstRow.locator('.patient-action-drawer-toggle');
  const firstDrawer = firstRow.locator('.patient-action-drawer-shell');
  assert.equal(await firstToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await firstDrawer.getAttribute('aria-hidden'), 'true');
  assert.equal(await firstDrawer.evaluate(el => el.hasAttribute('inert')), true);

  const secondContactBefore = await secondRow.locator('.patient-directory-contact').boundingBox();
  const firstContactBefore = await firstRow.locator('.patient-directory-contact').boundingBox();

  // Open row #2677 action drawer
  await firstToggle.click();
  await settle();
  assert.equal(await firstToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await firstDrawer.getAttribute('aria-hidden'), 'false');
  assert.equal(await firstDrawer.evaluate(el => el.hasAttribute('inert')), false);
  assert.equal(await firstRow.evaluate(el => el.classList.contains('is-actions-open')), true);

  // Verify zero border on Delete pill (anti-black-border check)
  const deleteBorder = await firstRow.locator('.patient-delete-button').evaluate(el => getComputedStyle(el).borderTopWidth);
  assert.equal(deleteBorder, '0px', 'Action drawer pills must be borderless');

  // Only row #2677 contact shifted left; row #2676 stayed pinned right
  const firstContactAfter = await firstRow.locator('.patient-directory-contact').boundingBox();
  const secondContactAfter = await secondRow.locator('.patient-directory-contact').boundingBox();
  assert.ok(firstContactAfter.x < firstContactBefore.x - 100, 'Expanded row contact slides left to reveal drawer');
  assert.ok(Math.abs(secondContactAfter.x - secondContactBefore.x) < 1, 'Unexpanded row contact stays anchored right');

  // Capture screenshot matching iPad layout
  const shots = path.join(os.tmpdir(), 'lumin-patients-ipad-preview');
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, 'patients-ipad-light.png') });

  // Regression check: pagination page-size buttons must never squish or overlap (including coarse/touch iPad)
  const sizeBoxes = await page.locator('#patient-query-page-size-group .patients-page-size-btn').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width, height: r.height };
  }));
  assert.equal(sizeBoxes.length, 3);
  for (let i = 0; i < sizeBoxes.length; i++) {
    assert.ok(sizeBoxes[i].width > 55, `Page-size pill ${i} must fit label without squishing (got ${sizeBoxes[i].width})`);
    if (i < sizeBoxes.length - 1) {
      assert.ok(sizeBoxes[i].right <= sizeBoxes[i + 1].left + 1, `Page-size pills ${i} and ${i + 1} must not overlap`);
    }
  }

  // Test raised (default app) theme translucency + Soft dots layered over ambient color grade
  await page.evaluate(() => {
    document.body.classList.add('lumin-raised');
    document.body.dataset.uiBackground = 'default';
  });
  await settle();
  assert.match(await page.locator('#app-header').evaluate(el => getComputedStyle(el).backdropFilter), /blur\(/, 'Raised theme rail stays translucent');
  await page.screenshot({ path: path.join(shots, 'patients-ipad-raised-default.png') });

  await page.evaluate(() => {
    document.body.dataset.uiBackground = 'dots';
  });
  await settle();
  assert.match(await page.evaluate(() => getComputedStyle(document.body).backgroundImage), /color-mix|rgba/, 'Soft dots keeps ambient color grading underneath');
  await page.screenshot({ path: path.join(shots, 'patients-ipad-raised-dots.png') });

  await page.evaluate(() => {
    document.body.classList.remove('lumin-raised');
    delete document.body.dataset.uiBackground;
  });
  await settle();

  // Clicking row 2 closes row 1 exclusively
  await secondRow.locator('.patient-action-drawer-toggle').click();
  await settle();
  assert.equal(await firstToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await secondRow.locator('.patient-action-drawer-toggle').getAttribute('aria-expanded'), 'true');

  // Escape closes open drawer and restores focus to toggle
  await page.keyboard.press('Escape');
  await settle();
  assert.equal(await secondRow.locator('.patient-action-drawer-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(await secondRow.locator('.patient-action-drawer-toggle').evaluate(el => el === document.activeElement), true);

  // Reopen & click outside closes drawer
  await firstToggle.click();
  await settle();
  await page.locator('#patients-table thead').click();
  await settle();
  assert.equal(await firstToggle.getAttribute('aria-expanded'), 'false');

  // Page size switching 10 / 100
  await page.locator('#patient-query-page-size-group [data-page-size="10"]').click();
  await settle();
  assert.equal(await page.locator('#patients-table-body tr').count(), 10);
  assert.equal(await page.locator('#patient-query-page-summary').textContent(), '1–10 of 120');
  assert.equal(await page.locator('#patient-query-page-indicator').textContent(), 'Page 1 / 12');

  await page.locator('#patient-query-next').click();
  await settle();
  assert.equal(await page.locator('#patient-query-page-summary').textContent(), '11–20 of 120');
  assert.equal(await page.locator('#patient-query-page-indicator').textContent(), 'Page 2 / 12');

  await page.locator('#patient-query-page-size-group [data-page-size="100"]').click();
  await settle();
  assert.equal(await page.locator('#patients-table-body tr').count(), 100);
  assert.equal(await page.locator('#patient-query-page-summary').textContent(), '1–100 of 120');
  assert.equal(await page.locator('#patient-query-page-indicator').textContent(), 'Page 1 / 2');

  // Standalone Merge modal opens from toolbar Merge pill and lets user pick Primary patient
  await page.locator('#patients-btn-merge').click();
  await settle();
  assert.equal(await page.locator('#modal-merge-patient').isVisible(), true);
  assert.equal(await page.locator('#merge-primary-search').isVisible(), true);
  await page.locator('#merge-primary-search').fill('2677');
  await settle();
  await page.locator('#merge-primary-results button').first().click();
  await settle();
  assert.match(await page.locator('#merge-primary-patient').textContent(), /#2677/);
  await page.evaluate(() => closeMergePatientModal());
  await settle();
  assert.equal(await page.locator('#modal-merge-patient').isVisible(), false);

  // Dark mode + RTL screenshot
  await page.evaluate(() => {
    currentUiLanguage = 'ar';
    document.documentElement.dir = 'rtl';
    document.documentElement.lang = 'ar';
    document.documentElement.classList.add('dark');
    setPatientQueryPageSize(50);
    togglePatientRowActions('p-2677');
  });
  await settle();
  await page.screenshot({ path: path.join(shots, 'patients-ipad-dark-rtl.png') });

  // Mobile 390x844 layout & frosted-glass More menu verification
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    closePatientRowActions(false);
    currentUiLanguage = 'en';
    document.documentElement.dir = 'ltr';
    document.documentElement.lang = 'en';
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('patient-query-active');
    document.body.classList.add('lumin-raised', 'patient-query-active');
    document.body.dataset.uiBackground = 'default';
    window.testMobileNav?.refresh();
    runPatientQuery();
    const view = document.getElementById('view-patients');
    const navRect = document.getElementById('lumin-mobile-nav')?.getBoundingClientRect();
    if (view && navRect && navRect.height > 0) {
      view.style.setProperty('--patient-query-viewport-height', Math.floor(navRect.top - view.getBoundingClientRect().top - 8) + 'px');
    }
  });
  await settle();

  // Verify table header columns never overlap on mobile
  const numHeaderBox = await page.locator('#patients-table thead th.patients-col-number').boundingBox();
  const nameHeaderBox = await page.locator('#patients-table thead th.patients-col-name').boundingBox();
  assert.ok(numHeaderBox.x + numHeaderBox.width <= nameHeaderBox.x + 1, `Mobile header columns must not overlap (numRight=${numHeaderBox.x + numHeaderBox.width}, nameLeft=${nameHeaderBox.x})`);
  // Verify search icon paints above input
  const iconZ = await page.locator('.patients-search-field > svg').evaluate(el => Number(getComputedStyle(el).zIndex) || 0);
  assert.ok(iconZ >= 2, 'Search icon must render above frosted input background');

  // Standard page title & icon inside header card
  assert.equal(await page.locator('.patients-toolbar-header-card .app-page-title').isVisible(), true);
  assert.equal(await page.locator('.patients-toolbar-header-card .app-page-icon').isVisible(), true);
  assert.equal(await page.locator('.patients-toolbar-header-card .app-page-title').textContent(), 'Patients');

  // Search bar sits BELOW tabs AND outside/below the header card with clear separation
  const headerCardBox = await page.locator('.patients-toolbar-header-card').boundingBox();
  const tabsBox = await page.locator('#patients-tabs').boundingBox();
  const searchBox = await page.locator('#patient-query-input').boundingBox();
  assert.ok(searchBox.y >= tabsBox.y + tabsBox.height + 4, 'Search bar must sit below tabs');
  assert.ok(searchBox.y >= headerCardBox.y + headerCardBox.height + 4, 'Search bar must be separated below the header+tabs card');

  // Expanded scroll box & unclipped shadows
  const panelBox = await page.locator('#patient-query-results-panel').boundingBox();
  assert.ok(panelBox.height >= 844 * 0.55, `Results panel should span >=55% of mobile viewport height (got ${panelBox.height})`);
  assert.equal(await page.locator('#view-patients').evaluate(el => getComputedStyle(el).overflowY), 'visible', '#view-patients must not clip card shadows on mobile');
  assert.equal(await page.locator('.patients-browse-panel').evaluate(el => getComputedStyle(el).overflowY), 'visible', '.patients-browse-panel must not clip scroll box shadows on mobile');

  await page.screenshot({ path: path.join(shots, 'patients-mobile.png') });

  // Verify frosted glass More menu in raised light mode
  await page.locator('#mobile-nav-more').click();
  await settle();
  const moreMenuLightFilter = await page.locator('#lumin-mobile-nav-more').evaluate(el => getComputedStyle(el).backdropFilter);
  const moreDockLightFilter = await page.locator('.lumin-mobile-nav-bar').evaluate(el => getComputedStyle(el).backdropFilter);
  assert.match(moreMenuLightFilter, /blur\(/, `More menu must have frosted blur in raised mode (got ${moreMenuLightFilter})`);
  assert.match(moreDockLightFilter, /blur\(/, `Mobile dock must have frosted blur in raised mode (got ${moreDockLightFilter})`);
  await page.screenshot({ path: path.join(shots, 'patients-mobile-more-light.png') });

  // Flat light mode also has frosted glass More menu
  await page.evaluate(() => document.body.classList.remove('lumin-raised'));
  await settle();
  assert.match(await page.locator('#lumin-mobile-nav-more').evaluate(el => getComputedStyle(el).backdropFilter), /blur\(/, 'More menu must have frosted blur in flat mode');

  // Dark raised mode + More menu open
  await page.evaluate(() => {
    document.body.classList.add('lumin-raised');
    document.documentElement.classList.add('dark');
  });
  await settle();
  assert.match(await page.locator('#lumin-mobile-nav-more').evaluate(el => getComputedStyle(el).backdropFilter), /blur\(/, 'More menu must have frosted blur in dark raised mode');
  await page.screenshot({ path: path.join(shots, 'patients-mobile-more-dark.png') });

  // Dark RTL mobile view without menu
  await page.locator('#mobile-nav-more').click();
  await page.evaluate(() => {
    currentUiLanguage = 'ar';
    document.documentElement.dir = 'rtl';
    document.documentElement.lang = 'ar';
    window.testMobileNav?.refresh();
    runPatientQuery();
  });
  await settle();
  await page.screenshot({ path: path.join(shots, 'patients-mobile-dark-rtl.png') });

  // Light RTL mobile view
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark');
    window.testMobileNav?.refresh();
    runPatientQuery();
  });
  await settle();
  await page.screenshot({ path: path.join(shots, 'patients-mobile-light-rtl.png') });

  assert.deepEqual(errors, []);
});
