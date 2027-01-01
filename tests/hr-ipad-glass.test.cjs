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
  assert.ok(start >= 0, `Missing function ${name}`);
  return html.slice(start, html.indexOf('\n    }', start) + 6);
}

test('Lumin iPad HR layout, section-tinted ambient canvas, and translucent Liquid Glass panels', { skip: !chromium && 'Playwright unavailable' }, async t => {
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
  for (const file of ['vendor/lucide.min.js', 'lumin-dates.js', 'lumin-nav-motion.js']) {
    await page.addScriptTag({ path: path.join(root, file) });
  }
  await page.addScriptTag({ content: `
    let currentUiLanguage = 'en';
    let currentSession = { user: { id: 'admin-1' } };
    let currentUserAccess = { active: true, isAdmin: true, hrCanModify: true, permissions: new Set(['patients', 'chart', 'inventory', 'finances', 'analytics', 'hr']) };
    let activeHrTeamTab = 'staff', activeHrStaffDetailsId = null, activeHrDoctorDetailsId = null, activeHrDoctorDetailTab = 'salary';
    let hrRoleFilter = 'all', hrDoctorPayrollLoadedMonth = '2027-01', hrDoctorPayrollError = false;
    let hrPayrollPeriod = { pay_month: '2027-01-01', status: 'locked' };
    const clinicAttendanceSettings = { timezone: 'Africa/Cairo', lateGraceMinutes: 15 };
    const useTwelveHourTime = true;
    const hrDirectoryUsers = [
      { userId: 's1', fullName: 'Mona Adel', loginName: 'mona', roleId: 'reception', roleName: 'Receptionist', isDoctor: false, active: true },
      { userId: 's2', fullName: 'Sara Hassan', loginName: 'sara', roleId: 'assistant', roleName: 'Assistant', isDoctor: false, active: true },
      { userId: 's3', fullName: 'Youssef Karim', loginName: 'youssef', roleId: 'reception', roleName: 'Receptionist', isDoctor: false, active: true },
      { userId: 'd1', fullName: 'Dr. Omar Nabil', loginName: 'omar', roleId: 'doctor', roleName: 'Dentist', isDoctor: true, active: true },
      { userId: 'd2', fullName: 'Dr. Lina Mansour', loginName: 'lina', roleId: 'doctor', roleName: 'Orthodontist', isDoctor: true, active: true }
    ];
    const hrAttendanceSessions = [
      { id: 'a1', user_id: 's1', work_date: '2027-01-02', check_in_at: '2027-01-02T08:00:00Z', check_out_at: '2027-01-02T16:00:00Z', planned_start: '10:00', planned_end: '18:00', source: 'mobile_geofence' }
    ];
    const hrExtraShifts = [{ id: 'e1', user_id: 's1', shift_date: '2027-01-04', shift_count: 1, rate: 250, note: 'Weekend cover' }];
    const hrPerformanceAdjustments = [{ id: 'p1', user_id: 's1', adjustment_date: '2027-01-05', kind: 'bonus', amount: 300, performance_score: 96, note: 'Great patient feedback' }];
    const hrSalaryAdvances = [{ id: 'v1', user_id: 's1', advance_date: '2027-01-06', amount: 500, note: 'Advance', payment_methods: { name: 'Cash' } }];
    function hasPageAccess() { return true; }
    function canModifyHr() { return true; }
    function escapeHtml(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
    function formatInvoiceMoney(v) { return 'EGP ' + Number(v || 0).toLocaleString('en-US'); }
    function setStableHtml(el, markup) { el.innerHTML = markup; }
    function currentHrMonth() { return document.getElementById('hr-payroll-month').value || '2027-01'; }
    function hrMonthBounds() { return { startDate: new Date(2027, 0, 1), endDate: new Date(2027, 1, 1) }; }
    function hrScheduleLabel() { return '6d/wk · 10:00–18:00'; }
    function hrUserSettings() { return { attendanceEnabled: true, regularRate: 200, extraRate: 250, schedule: { days: [0,1,2,3,4,6], start: '10:00', end: '18:00', daily: {} } }; }
    function hrUserMetrics(u) {
      if (u.userId === 's1') return { settings: hrUserSettings(), attended: 18, expected: 24, late: 2, regularAmount: 3600, extraAmount: 250, performanceAmount: 300, performanceScore: 96, performanceRows: hrPerformanceAdjustments, advanceAmount: 500, salary: 3650, paid: null };
      if (u.userId === 's2') return { settings: hrUserSettings(), attended: 22, expected: 24, late: 0, regularAmount: 4400, extraAmount: 0, performanceAmount: 0, performanceScore: null, performanceRows: [], advanceAmount: 0, salary: 4400, paid: { total_amount: 4400 } };
      return { settings: hrUserSettings(), attended: 10, expected: 24, late: 1, regularAmount: 2000, extraAmount: 0, performanceAmount: 0, performanceScore: null, performanceRows: [], advanceAmount: 2500, salary: -500, paid: null };
    }
    function hrDoctorMetrics(u) {
      return u.userId === 'd1'
        ? { attended: 14, procedureCount: 14, grossAmount: 24000, salary: 7200, payrollLines: [{}, {}, {}], payments: [{ id: 'pay1' }], paidTotal: 5000 }
        : { attended: 8, procedureCount: 8, grossAmount: 18000, salary: 5400, payrollLines: [{}, {}], payments: [], paidTotal: 0 };
    }
    function hrDoctorCompensationSummary() { return '30% universal · 2 rules'; }
    function hrProcedureQuantityLabel(n) { return n + ' procedures'; }
    function hrSalaryPaymentText(en) { return en; }
    function hrSalaryPaymentMethodLabel(m) { return m?.name || 'Cash'; }
    function refreshHrDirectory() {}
    function closeHrStaffDetails() { activeHrStaffDetailsId = null; document.getElementById('hr-staff-detail-view').classList.add('hidden'); document.getElementById('hr-directory-view').classList.remove('hidden'); }
    function closeHrDoctorDetails() { activeHrDoctorDetailsId = null; document.getElementById('hr-doctor-detail-view').classList.add('hidden'); document.getElementById('hr-directory-view').classList.remove('hidden'); }
    function openHrStaffDetails(id) {
      activeHrStaffDetailsId = id;
      document.getElementById('hr-directory-view').classList.add('hidden');
      document.getElementById('hr-staff-detail-view').classList.remove('hidden');
      renderHrStaffDetails();
    }
    ${extractFn('renderHrPeriodControls')}
    ${extractFn('renderHrRoleFilters')}
    ${extractFn('setHrRoleFilter')}
    ${extractFn('hrClinicDateValue')}
    ${extractFn('hrDateLabel')}
    ${extractFn('hrStaffDayInfo')}
    ${extractFn('hrStaffAbsentCount')}
    ${extractFn('renderHrStaffCalendar')}
    ${extractFn('renderHrStaffDetails')}
    ${extractFn('switchHrTeamTab')}
    ${extractFn('renderHrDirectory')}

    document.getElementById('auth-gate').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('app-main').querySelectorAll(':scope > section').forEach(s => s.classList.add('hidden'));
    document.getElementById('view-clinic-management').classList.remove('hidden');
    document.getElementById('view-hr').classList.remove('hidden');
    document.getElementById('nav-btn-inventory').classList.remove('hidden');
    document.getElementById('nav-btn-whatsapp').classList.remove('hidden');
    document.getElementById('nav-btn-prices').classList.remove('hidden');
    document.getElementById('nav-btn-clinic-management').classList.remove('hidden');
    document.getElementById('nav-btn-clinic-management').setAttribute('aria-current', 'page');
    document.getElementById('hr-payroll-month').value = '2027-01';
    document.dispatchEvent(new Event('DOMContentLoaded'));
    renderHrDirectory();
    if (window.lucide) lucide.createIcons();
  ` });

  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await settle();

  const shots = path.join(os.tmpdir(), 'lumin-hr-ipad-preview');
  fs.mkdirSync(shots, { recursive: true });

  // 1. Verify section-tinted ambient background updates with active navbar accent
  const bgFor = async (view) => {
    await page.evaluate(v => {
      document.querySelectorAll('#app-primary-nav > button[data-nav-view]').forEach(b => b.removeAttribute('aria-current'));
      document.getElementById('nav-btn-' + v).setAttribute('aria-current', 'page');
    }, view);
    await settle();
    return page.evaluate(() => ({
      rgb: getComputedStyle(document.documentElement).getPropertyValue('--lumin-section-accent-rgb').trim(),
      bg: getComputedStyle(document.body).backgroundImage
    }));
  };
  const clinicBg = await bgFor('clinic-management');
  const patientsBg = await bgFor('patients');
  const inventoryBg = await bgFor('inventory');
  const whatsappBg = await bgFor('whatsapp');
  const pricesBg = await bgFor('prices');
  assert.equal(clinicBg.rgb, '15, 118, 110');
  assert.equal(patientsBg.rgb, '124, 58, 237');
  assert.equal(inventoryBg.rgb, '245, 158, 11');
  assert.equal(whatsappBg.rgb, '22, 163, 74');
  assert.equal(pricesBg.rgb, '88, 86, 214');
  assert.notEqual(clinicBg.bg, patientsBg.bg, 'Ambient background shifts with active navbar accent');
  assert.notEqual(patientsBg.bg, inventoryBg.bg, 'Inventory navbar accent tints background amber');
  assert.notEqual(inventoryBg.bg, whatsappBg.bg, 'WhatsApp navbar accent tints background green');
  assert.notEqual(whatsappBg.bg, pricesBg.bg, 'Prices navbar accent tints background indigo');

  // Verify smooth @property ambient color transition under prefers-reduced-motion: no-preference
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await settle();
  const transitionProp = await page.evaluate(() => getComputedStyle(document.body).transitionProperty);
  assert.match(transitionProp, /--lumin-ambient-accent/, 'Ambient accent smoothly transitions when motion is enabled');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await settle();

  // Capture tint previews for Patients (violet) and Inventory (amber) against HR cards
  await bgFor('patients');
  await page.screenshot({ path: path.join(shots, 'ambient-patients-light.png'), fullPage: true });
  await bgFor('inventory');
  await page.screenshot({ path: path.join(shots, 'ambient-inventory-light.png'), fullPage: true });

  // Restore Clinic Management active for HR screenshots
  await bgFor('clinic-management');

  // 2. Verify translucent Liquid Glass panels
  const glassCard = await page.locator('.hr-month-bar').evaluate(el => ({
    bg: getComputedStyle(el).backgroundColor,
    blur: getComputedStyle(el).backdropFilter
  }));
  assert.match(glassCard.blur, /blur\(/, 'HR cards use translucent backdrop blur');
  assert.match(glassCard.bg, /rgba\(/, 'HR cards use translucent fill');

  // 3. Verify HR Directory structure, zero horizontal overflow, Staff & Doctors cards
  assert.equal(await page.locator('.hr-kpi-card').count(), 4);
  assert.equal(await page.locator('#hr-team-table-body tr.hr-member-row').count(), 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  await page.screenshot({ path: path.join(shots, 'hr-ipad-staff-light.png'), fullPage: true });

  // Switch to Doctors tab
  await page.locator('#hr-tab-doctors').click();
  await settle();
  assert.equal(await page.locator('#hr-team-table-body tr.hr-member-row').count(), 2);
  await page.screenshot({ path: path.join(shots, 'hr-ipad-doctors-light.png'), fullPage: true });

  // Open Staff detail view
  await page.locator('#hr-tab-staff').click();
  await settle();
  await page.locator('#hr-team-table-body tr.hr-member-row').first().click();
  await settle();
  assert.equal(await page.locator('#hr-staff-detail-view').isVisible(), true);
  assert.equal(await page.locator('#hr-staff-detail-kpis > div').count(), 8);
  await page.screenshot({ path: path.join(shots, 'hr-ipad-staff-detail.png'), fullPage: true });

  // Dark mode + HR Directory
  await page.evaluate(() => {
    closeHrStaffDetails();
    document.documentElement.classList.add('dark');
  });
  await settle();
  await page.screenshot({ path: path.join(shots, 'hr-ipad-staff-dark.png'), fullPage: true });

  // Mobile 390px overflow check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.classList.remove('dark'); });
  await settle();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'HR fits 390px phone width');
  await page.screenshot({ path: path.join(shots, 'hr-mobile.png'), fullPage: true });

  assert.deepEqual(errors, []);
});
