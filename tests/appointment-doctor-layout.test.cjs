const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
let chromium;
try { ({ chromium } = require('playwright')); } catch (_) {}

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function helper(name) {
  const start = html.search(new RegExp(`    (?:async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  const tail = html.slice(start);
  return tail.slice(0, tail.indexOf('\n    }') + 6);
}
function entry(id, doctor, start, duration = 60, status = 'Confirmed') {
  return { id, assignedUserId: doctor, doctor: doctor === 'a' ? 'Doctor A' : 'Doctor B',
    patient: `مريض تجريبي ${id}`, startAt: new Date(2026, 9, 13, Math.floor(start / 60), start % 60).toISOString(),
    duration, status, appointmentColor: doctor === 'a' ? '#65a30d' : '#7c3aed' };
}
const entries = [entry('a18', 'a', 1080), entry('a19', 'a', 1140), entry('a19-peer', 'a', 1140), entry('b19', 'b', 1140),
  entry('b20', 'b', 1200), entry('a20', 'a', 1200), entry('cancelled', 'a', 1200, 60, 'Cancelled'),
  entry('b21', 'b', 1260, 30), entry('b2130', 'b', 1290, 30), entry('a21', 'a', 1260)];

test('doctors retain their lane regardless of time, input order, duration or cancellation', () => {
  const context = vm.createContext({ appointmentStaff: [{ userId: 'a' }, { userId: 'b' }],
    appointmentMinuteOfDay: item => { const date = new Date(item.startAt); return date.getHours() * 60 + date.getMinutes(); } });
  vm.runInContext(helper('layoutDayAppointments') + helper('layoutDayDoctorAppointments'), context);
  for (const input of [entries, [...entries].reverse()]) {
    const layout = context.layoutDayDoctorAppointments(input);
    assert.equal(layout.length, entries.length);
    for (const item of layout) {
      assert.equal(item.column, item.entry.assignedUserId === 'a' ? 0 : 1);
      assert.equal(item.columnCount, 2);
      const overlapping = ['a19', 'a19-peer', 'a20', 'cancelled'].includes(item.entry.id);
      assert.equal(item.overlapping, overlapping);
      assert.equal(item.overlapColumnCount, overlapping ? 2 : 1);
      assert.equal(item.overlapColumn, ['a19-peer', 'cancelled'].includes(item.entry.id) ? 1 : 0);
      if (overlapping) assert.deepEqual([item.groupStart, item.groupEnd, item.groupCount], [item.start, item.start + 60, 2]);
    }
  }
  assert.ok(context.layoutDayDoctorAppointments(entries.filter(item => item.assignedUserId === 'a')).every(item => item.columnCount === 1));
  assert.equal(context.layoutDayDoctorAppointments([]).length, 0);
  assert.ok(context.layoutDayAppointments(entries.filter(item => item.id === 'b20' || item.id === 'a20')).every(item => item.columnCount === 2), 'week layout still separates overlapping appointments across doctors');
});

test('partial overlaps reuse columns and touching appointments remain separate groups', () => {
  const context = vm.createContext({ appointmentStaff: [{ userId: 'a' }, { userId: 'b' }],
    appointmentMinuteOfDay: item => { const date = new Date(item.startAt); return date.getHours() * 60 + date.getMinutes(); } });
  vm.runInContext(helper('layoutDayAppointments') + helper('layoutDayDoctorAppointments'), context);
  const mixed = [entry('long', 'a', 1140, 120), entry('short', 'a', 1155, 30),
    entry('third', 'a', 1170, 30), entry('reuse', 'a', 1185, 45), entry('touching', 'a', 1260),
    entry('other-doctor', 'b', 1140, 120), entry('unassigned', '', 1140)];
  const layout = context.layoutDayDoctorAppointments(mixed);
  const find = id => layout.find(item => item.entry.id === id);
  assert.deepEqual(['long', 'short', 'third', 'reuse'].map(id => find(id).overlapColumn), [0, 1, 2, 1]);
  assert.ok(['long', 'short', 'third', 'reuse'].every(id => find(id).overlapColumnCount === 3));
  assert.equal(find('touching').overlapColumnCount, 1);
  assert.equal(find('other-doctor').overlapColumnCount, 1, 'another doctor does not consume an overlap column');
  assert.equal(find('unassigned').column, 2);
  for (const first of layout) for (const second of layout) {
    if (first === second || first.doctorKey !== second.doctorKey || first.start >= second.end || second.start >= first.end) continue;
    assert.notEqual(first.overlapColumn, second.overlapColumn, 'appointments with intersecting times never share a column');
  }
});

async function createAppointmentCalendarPage(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.abort());
  const fixture = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<link\b[^>]*>/gi, link => {
    if (!/rel="stylesheet"/.test(link)) return '';
    const file = link.match(/href="([^"]+)"/)[1].split('?')[0];
    return `<style>${fs.readFileSync(path.join(root, file), 'utf8')}</style>`;
  });
  await page.setContent(fixture);
  await page.addScriptTag({ content: `
    let appointments = ${JSON.stringify(entries)}, appointmentStaff = [{userId:'a'}, {userId:'b'}];
    let appointmentSelectedDate = new Date(2026,9,13), appointmentDayHourHeight = 96;
    let selectedAppointmentId = null, appointmentCardPopoverId = null, currentUiLanguage = 'en', appointmentDoctorFilter = 'all';
    let appointmentDayDragGesture = null, appointmentWeekDragGesture = null, appointmentMonthDragGesture = null;
    let appointmentSwipeWheel = null, appointmentSwipePointer = null, appointmentSwipeTouch = null, appointmentSwipeSettling = null;
    let appointmentSwipeWheelTail = null;
    let appointmentRangeSelectionGesture = null, appointmentRangeSelectionActive = false;
    let appointmentDaySwipeClickGuardUntil = 0, appointmentPeriodSwipeClickGuardUntil = 0, appointmentMonthDragClickGuardUntil = 0;
    let appointmentCalendarMode = 'day', appointmentDayPinchGesture = null, appointmentWeekPinchGesture = null;
    let appointmentVisibleMonth = new Date(2026,9,1), appointmentToday = new Date(2026,9,13);
    let appointmentWeekHourHeight = 96, appointmentWeekNavigationDirection = 0;
    const APPOINTMENT_TIME_STEP = 15, APPOINTMENT_MIN_DURATION = 15, APPOINTMENT_CARD_DRAG_DELAY = 500, APPOINTMENT_RANGE_MOVE_TOLERANCE = 12;
    const APPOINTMENT_SWIPE_MIN_DISTANCE = 64, APPOINTMENT_SWIPE_AXIS_RATIO = 1.2, APPOINTMENT_WHEEL_AXIS_DISTANCE = 8;
    const APPOINTMENT_WHEEL_PAGE_IDLE_MS = 85, APPOINTMENT_WHEEL_IDLE_MS = 120, APPOINTMENT_SWIPE_SETTLE_FALLBACK_MS = 175;
    const appointmentDayFormatter = new Intl.DateTimeFormat('en', {dateStyle:'long'}), appointmentCompactDayFormatter = appointmentDayFormatter;
    const appointmentMonthFormatter = new Intl.DateTimeFormat('en', {month:'long', year:'numeric'});
    const appointmentWeekdayFormatter = new Intl.DateTimeFormat('en', {weekday:'short'});
    const appointmentWeekRangeFormatter = new Intl.DateTimeFormat('en-GB', {day:'2-digit', month:'short'});
    const appointmentTimeFormatter = new Intl.DateTimeFormat('en', {hour:'2-digit', minute:'2-digit', hour12:true});
    window.editable = true;
    function appointmentsForDate(date) { return appointments.filter(item => appointmentDateKey(new Date(item.startAt)) === appointmentDateKey(date) && (appointmentDoctorFilter === 'all' || item.assignedUserId === appointmentDoctorFilter)); }
    function appointmentDateKey(date) { return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-'); }
    function escapeAppointmentText(value) { const el = document.createElement('span'); el.textContent = String(value ?? ''); return el.innerHTML; }
    function canonicalAppointmentStatus(value) { return value; }
    function appointmentStatusVisualStyle(item) { return '--appointment-doctor-rgb:' + (item.assignedUserId === 'a' ? '101,163,13' : '124,58,237') + ';--appointment-doctor-color:' + item.appointmentColor + ';--appointment-status-color:#0891b2;color:#334155'; }
    function appointmentVisitTypeBadgeMarkup() { return '<span class="appointment-visit-type-badge px-1.5 py-0.5 text-[8px]">Check-up</span>'; }
    function appointmentTimeColumnMarkup(minutes) { return appointmentTimeFromMinutes(minutes); }
    function canModifyAppointments() { return window.editable; }
    function normaliseAppointmentDoctorFilter(value) { return value; }
    function getCalendarNonWorkingIntervalsForDate() { return []; }
    function beginAppointmentRangeSelection() {}
    function armAppointmentCardPopoverTouchGuard() {}
    function toggleAppointmentCardPopover(id) { window.openedAppointment = id; window.popoverOpenCalls = (window.popoverOpenCalls || 0) + 1; }
    function closeAppointmentCardPopover() {}
    function beginAppointmentWeekDrag() {}
    function beginAppointmentMonthDrag() {}
    function scheduleAppointmentCalendarViewportUpdate() {}
    function renderAppointments() {
      document.querySelectorAll('[data-appointment-swipe]').forEach(surface => surface.classList.toggle('hidden', surface.dataset.appointmentSwipe !== appointmentCalendarMode));
      if (appointmentCalendarMode === 'month') renderAppointmentCalendar();
      else if (appointmentCalendarMode === 'week') renderAppointmentWeekTimeline();
      else renderAppointmentDayTimeline();
    }
    function autoScrollAppointmentWeek() {}
    function persistDraggedAppointment(id, minutes) { window.savedMove = {id, minutes}; }
    function persistResizedAppointment(id, duration) { window.savedResize = {id, duration}; appointments = appointments.map(item => item.id === id ? {...item, duration} : item); renderAppointmentDayTimeline(); }
    function clampAppointmentDayHourHeight(value) { return Math.max(40, Math.min(136, value)); }
    function showAppointmentDayZoomIndicator() {}
    ${['layoutDayAppointments', 'layoutDayDoctorAppointments', 'appointmentMinuteOfDay', 'appointmentDurationLabel',
      'appointmentEndDate', 'appointmentTimeRange', 'appointmentTimeFromMinutes', 'renderAppointmentDayTimeline',
      'renderAppointmentDayTimelineContent', 'appointmentDayInitialScrollTop', 'sizeAppointmentDayTimeline',
      'beginAppointmentDrag', 'beginAppointmentResize', 'activateAppointmentCard', 'appointmentRootZoomScale', 'applyAppointmentDayHourHeight',
      'syncAppointmentDayHorizontalScroll', 'appointmentSwipeSurface', 'appointmentSwipeAnchor',
      'appointmentPeriodDateAtOffset', 'appointmentSwipeOffset', 'appointmentSwipeCanPage', 'renderAppointmentSwipePreview',
      'updateAppointmentSwipeVisual', 'queueAppointmentSwipeVisual', 'resetAppointmentSwipe', 'settleAppointmentSwipe', 'appointmentSwipeIsBusy',
      'beginAppointmentSwipe', 'trackAppointmentSwipe', 'finishAppointmentSwipe', 'finishAppointmentWheelSwipe', 'trackAppointmentWheelSwipe', 'setupAppointmentSwipeNavigation',
      'changeAppointmentPeriod', 'sameAppointmentDate', 'appointmentDayIndexFromSaturday', 'appointmentWeekStart', 'appointmentWeekDates',
      'appointmentWeekRangeLabel', 'renderAppointmentWeekTimeline', 'renderAppointmentWeekTimelineContent', 'positionAppointmentWeekScroll',
      'renderAppointmentCalendar', 'renderAppointmentMonthGrid', 'fitAppointmentMonthCards'].map(helper).join('\n')}
    document.getElementById('auth-gate').remove();
    document.getElementById('app-shell').classList.remove('hidden');
    document.querySelectorAll('section[id^="view-"]').forEach(el => el.classList.add('hidden'));
    document.getElementById('view-appointments').classList.remove('hidden');
    document.getElementById('appointments-month-view').classList.add('hidden');
    document.getElementById('appointments-day-view').classList.remove('hidden');
    setupAppointmentSwipeNavigation();
    renderAppointmentDayTimeline();
  ` });
  return { page, errors };
}

test('overlapping appointments sit side by side within stable doctor columns across responsive layouts', { skip: !chromium && 'Playwright unavailable' }, async t => {
  const browser = await chromium.launch({ headless: true, channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  const { page, errors } = await createAppointmentCalendarPage(browser);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  const card = id => page.locator('[data-timeline-appointment-id="' + id + '"]');

  for (const width of [1440, 820, 390, 320]) for (const dir of ['ltr', 'rtl']) for (const raised of [false, true]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(({ dir, raised }) => {
      document.documentElement.dir = dir;
      currentUiLanguage = dir === 'rtl' ? 'ar' : 'en';
      document.body.classList.toggle('lumin-raised', raised);
      renderAppointmentDayTimeline();
      document.getElementById('appointments-day-timeline-scroll').scrollTop = 17 * 96;
    }, { dir, raised });
    const surface = await page.locator('[data-appointment-slot-surface]').boundingBox();
    const first = await card('a18').boundingBox();
    const label = width + ' ' + dir + ' ' + raised;
    for (const id of ['a21']) {
      const box = await card(id).boundingBox();
      assert.ok(Math.abs(box.x - first.x) < 1, label + ': doctor A stays aligned');
      assert.ok(Math.abs(box.width - first.width) < 1, label + ': doctor A retains half width');
    }
    for (const [firstId, secondId] of [['a19', 'a19-peer'], ['a20', 'cancelled']]) {
      const left = await card(firstId).boundingBox(), right = await card(secondId).boundingBox();
      assert.ok(Math.abs(left.x - first.x) < 1, label + ': overlaps stay in doctor A column');
      assert.ok(Math.abs(left.width - (surface.width / 4 - 4)) < 1, label + ': overlap uses half of doctor A column');
      assert.ok(Math.abs(right.x - (surface.x + surface.width / 4 + 2)) < 1, label + ': second appointment sits beside the first');
      assert.ok(Math.abs(right.y - left.y) < 1, label + ': same start time remains aligned');
      assert.ok(Math.abs(left.height - 96) < 1 && Math.abs(right.height - 96) < 1, label + ': actual duration is preserved');
      assert.ok(left.width >= 44 && right.width >= 44, label + ': overlaps retain horizontal touch targets');
    }
    for (const id of ['b19', 'b20', 'b21', 'b2130']) {
      const box = await card(id).boundingBox();
      assert.ok(Math.abs(box.x - (surface.x + surface.width / 2 + 2)) < 1, label + ': doctor B stays aligned');
    }
    assert.equal(await card('cancelled').getAttribute('data-appointment-status'), 'Cancelled');
    assert.equal(await card('a20').locator('.appointment-visit-type-badge').evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
    assert.equal(await page.locator('[data-day-appointment-stack]').count(), 0, label + ': no vertical appointment stacks');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ': no page overflow');
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    document.documentElement.dir = 'ltr'; currentUiLanguage = 'en'; document.body.classList.remove('lumin-raised');
    renderAppointmentDayTimeline(); document.getElementById('appointments-day-timeline-scroll').scrollTop = 18 * 96;
  });
  await card('cancelled').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => window.openedAppointment), 'cancelled');

  await t.test('tablet taps open details across the whole card, including the resize strip', async st => {
    st.after(async () => {
      await page.setViewportSize({width:1440,height:900});
      await page.evaluate(() => {
        appointments = window.tabletEntries || appointments; delete window.tabletEntries;
        document.documentElement.dir = 'ltr'; currentUiLanguage = 'en'; appointmentDayHourHeight = 96;
        renderAppointmentDayTimeline(); document.getElementById('appointments-day-timeline-scroll').scrollTop = 18 * 96;
      });
    });
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.evaluate(() => {
      window.tabletEntries = appointments;
      // Isolate the short card so its visible tap area isn't covered by the
      // minimum touch height of an immediately adjacent appointment.
      appointments = appointments.filter(item => item.id === 'b2130');
    });
    for (const dir of ['ltr', 'rtl']) for (const hourHeight of [96, 40]) {
      await page.evaluate(({dir, hourHeight}) => {
        document.documentElement.dir = dir; currentUiLanguage = dir === 'rtl' ? 'ar' : 'en';
        appointmentDayHourHeight = hourHeight;
        renderAppointmentDayTimeline();
      }, {dir, hourHeight});
      const target = card('b2130');
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      for (const point of [
        {x: box.width / 2, y: 5},
        {x: box.width - 8, y: box.height / 2},
        {x: box.width / 2, y: box.height - 3}
      ]) {
        await page.evaluate(() => { window.openedAppointment = null; window.savedResize = null; window.popoverOpenCalls = 0; });
        await target.tap({position:point});
        assert.equal(await page.evaluate(() => window.openedAppointment), 'b2130', `${dir}, hour height ${hourHeight}, tap ${JSON.stringify(point)}`);
        assert.equal(await page.evaluate(() => window.popoverOpenCalls), 1, 'each tap opens the menu once');
        assert.equal(await page.evaluate(() => window.savedResize), null, 'a tap never saves a duration change');
      }
    }
    const touch = await page.context().newCDPSession(page);
    st.after(() => touch.detach());
    for (const cancelled of [false, true]) {
      const target = card('b2130');
      await target.scrollIntoViewIfNeeded();
      const handle = await target.locator('[data-appointment-resize-handle]').boundingBox();
      const point = {x:handle.x + handle.width / 2, y:handle.y + handle.height / 2};
      await page.evaluate(() => { window.openedAppointment = null; window.savedResize = null; window.popoverOpenCalls = 0; });
      await touch.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[point]});
      await touch.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:point.x + 2,y:point.y + 2}]});
      await touch.send('Input.dispatchTouchEvent', {type:cancelled?'touchCancel':'touchEnd',touchPoints:[]});
      assert.equal(await page.evaluate(() => window.openedAppointment), cancelled ? null : 'b2130', 'small finger movement remains a tap, while cancellation never opens details');
      assert.equal(await page.evaluate(() => window.savedResize), null, 'small movement or cancellation never saves a duration');
      assert.equal(await target.evaluate(node => node.classList.contains('is-resizing')), false, 'resize state is cleared');
    }
  });

  await t.test('holding an overlapping appointment preserves its booked time, then dragging snaps correctly', async () => {
    const box = await card('cancelled').boundingBox();
    await page.mouse.move(box.x + 20, box.y + 15);
    await page.mouse.down();
    await page.waitForFunction(() => appointmentDayDragGesture?.active);
    assert.equal(await page.evaluate(() => appointmentDayDragGesture.nextStart), 1200, 'display offset does not reschedule on activation');
    assert.equal(await page.locator('.appointment-day-drag-ghost').evaluate(el => getComputedStyle(el).position), 'fixed');
    await page.mouse.move(box.x + 20, box.y + 15 + 24);
    assert.equal(await page.evaluate(() => appointmentDayDragGesture.nextStart), 1215);
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => window.savedMove), { id: 'cancelled', minutes: 1215 });
  });
  await t.test('resizing and zooming preserve duration and side-by-side placement', async () => {
    const handle = await card('a20').locator('[data-appointment-resize-handle]').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 24);
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => window.savedResize), { id: 'a20', duration: 75 });
    await page.evaluate(() => applyAppointmentDayHourHeight(136));
    const resized = await card('a20').boundingBox(), peer = await card('cancelled').boundingBox();
    assert.equal(Math.round(resized.height), 170);
    assert.equal(Math.round(peer.height), 136);
    assert.ok(Math.abs(resized.y - peer.y) < 1 && (peer.x > resized.x + resized.width || resized.x > peer.x + peer.width), 'same start time remains side by side after resizing and zoom');
    await page.evaluate(() => { appointmentDoctorFilter = 'a'; renderAppointmentDayTimeline(); });
    assert.equal(await page.locator('[data-timeline-appointment-id]').count(), 6);
    assert.ok((await card('a18').boundingBox()).width > 1000, 'a single doctor uses the available width');
    assert.ok((await card('a20').boundingBox()).width > 500, 'single doctor overlaps divide that doctor column');
  });
  await t.test('dense mobile overlaps scroll inside the calendar and keep touch and keyboard access', async () => {
    await page.setViewportSize({ width: 390, height: 900 });
    for (const dir of ['ltr', 'rtl']) for (const scale of [0.8, 1, 1.25]) {
      await page.evaluate(({dir, scale}) => {
        document.documentElement.dir = dir; currentUiLanguage = dir === 'rtl' ? 'ar' : 'en';
        document.documentElement.style.zoom = scale;
        appointmentDoctorFilter = 'all'; appointmentDayHourHeight = 96;
        appointments = Array.from({length: 4}, (_, doctor) => Array.from({length: 3}, (_, overlap) => ({
          ...appointments[0], id: 'dense-' + doctor + '-' + overlap, assignedUserId: 'doctor-' + doctor,
          doctor: 'Doctor ' + doctor, startAt: new Date(2026,9,13,19).toISOString()
        }))).flat();
        renderAppointmentDayTimeline();
        document.getElementById('appointments-day-timeline-scroll').scrollTop = 18 * 96;
      }, {dir, scale});
      const scroll = page.locator('#appointments-day-timeline-scroll');
      assert.ok(await scroll.evaluate(el => el.scrollWidth > el.clientWidth), 'dense columns scroll internally');
      assert.equal(await page.locator('#appointments-day-view').evaluate(el => getComputedStyle(el).touchAction), 'pan-x pan-y');
      assert.equal(await page.locator('[data-appointment-slot-surface]').evaluate(el => getComputedStyle(el).touchAction), 'pan-x pan-y');
      for (const element of await page.locator('[data-timeline-appointment-id]').all()) assert.ok((await element.boundingBox()).width >= 44);
      if (dir === 'ltr' && scale === 1) {
        await scroll.evaluate(el => { el.scrollLeft = 0; });
        const bounds = await scroll.boundingBox();
        const session = await page.context().newCDPSession(page);
        const x = bounds.x + bounds.width * 0.75, y = bounds.y + 40;
        await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x,y}]});
        for (let step = 1; step <= 5; step++) {
          await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x - step * 20,y}]});
          await page.waitForTimeout(20);
        }
        await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
        await page.waitForFunction(() => document.getElementById('appointments-day-timeline-scroll').scrollLeft > 10, null, {timeout:3000});
        assert.equal(await page.locator('.appointment-swipe-preview').count(), 0, 'horizontal column scrolling does not preview another day');
        await session.detach();
      }
      await card('dense-3-2').focus();
      assert.ok(await scroll.evaluate(el => Math.abs(el.scrollLeft) > 0), 'keyboard focus reveals off-screen columns');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'calendar scrolling never widens the page');
    }
    await page.evaluate(entries => { appointments = entries; document.documentElement.style.zoom = ''; }, entries);
  });
  await t.test('day swipes peek before paging and short or vertical gestures keep the date', async () => {
    const source = await page.locator('#appointments-day-timeline-scroll').evaluate(el => el.dataset.dateKey);
    const panel = page.locator('#appointments-day-timeline-scroll');
    const preview = page.locator('.appointment-swipe-preview');
    const dayKey = () => panel.evaluate(el => el.dataset.dateKey);
    await page.setViewportSize({width:1440, height:900});
    await page.evaluate(() => {
      document.documentElement.dir = 'ltr';
      appointments.push({...appointments[0], id:'tomorrow', patient:'Tomorrow patient', startAt:new Date(2026,9,14,19).toISOString()});
      renderAppointmentDayTimeline();
      document.getElementById('appointments-day-timeline-scroll').scrollTop = 17 * 96;
    });
    const box = await panel.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 130);
    await page.mouse.wheel(35, 0);
    assert.equal(await preview.getAttribute('aria-hidden'), 'true');
    assert.ok(await preview.evaluate(el => el.inert && el.textContent.includes('Tomorrow patient')));
    assert.equal(await dayKey(), source);
    await preview.waitFor({state:'detached'});
    assert.equal(await dayKey(), source);
    const initialTop = await panel.evaluate(el => el.scrollTop);
    await page.mouse.wheel(0, 75);
    await page.waitForFunction(initial => document.getElementById('appointments-day-timeline-scroll').scrollTop > initial, initialTop);
    assert.equal(await preview.count(), 0);
    await page.waitForFunction(() => appointmentSwipeWheel === null);
    await page.mouse.wheel(95, 0);
    const motion = await panel.evaluate(el => new Promise(resolve => {
      const dates = [];
      const offsets = [];
      const interval = setInterval(() => {
        el.dispatchEvent(new WheelEvent('wheel', {deltaX: 20, bubbles: true, cancelable: true}));
        dates.push(el.dataset.dateKey);
        offsets.push(new DOMMatrix(getComputedStyle(el).transform).m41);
        if (dates.length === 16) {
          clearInterval(interval);
          resolve({dates, offsets});
        }
      }, 20);
    }));
    assert.ok(motion.dates.every(date => date === source), 'crossing the distance threshold keeps the page under the active swipe');
    assert.ok(motion.offsets.at(-1) < motion.offsets[0] - 80, 'continued trackpad input keeps moving the preview');
    const fadedDates = await panel.evaluate(el => new Promise(resolve => {
      const dates = [];
      const interval = setInterval(() => {
        el.dispatchEvent(new WheelEvent('wheel', {deltaX: 1, bubbles:true, cancelable:true}));
        dates.push(el.dataset.dateKey);
        if (dates.length === 16) {
          clearInterval(interval);
          resolve(dates);
        }
      }, 20);
    }));
    assert.ok(fadedDates.includes('2026-10-14'), 'fading momentum does not hold the slide open');
    assert.ok(fadedDates.every(date => date === source || date === '2026-10-14'), 'momentum moves at most one period');
    assert.equal(await card('tomorrow').count(), 1);
    assert.equal(await preview.count(), 0);

    await page.setViewportSize({width:390, height:850});
    const touchBox = await panel.boundingBox();
    const x = touchBox.x + touchBox.width / 2, y = touchBox.y + 120;
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x+45,y}]});
    await preview.waitFor({state:'attached'});
    assert.equal(await preview.getAttribute('data-offset'), '-1');
    assert.equal(await dayKey(), '2026-10-14');
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x+105,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await page.waitForFunction(expected => document.getElementById('appointments-day-timeline-scroll').dataset.dateKey === expected, source);
    await session.detach();
  });
  await t.test('week swipes preview the next week and touch paging respects horizontal grid edges', async () => {
    await page.setViewportSize({width:1440, height:900});
    await page.evaluate(() => {
      appointmentCalendarMode = 'week';
      appointments.push({...appointments[0], id:'next-week', patient:'Next week patient', startAt:new Date(2026,9,20,19).toISOString()});
      renderAppointments();
    });
    const panel = page.locator('#appointments-week-scroll');
    const preview = page.locator('.appointment-swipe-preview');
    await page.waitForFunction(() => document.getElementById('appointments-week-scroll').scrollTop > 0);
    await panel.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const box = await panel.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 130);
    await page.mouse.wheel(35, 0);
    assert.ok(await preview.evaluate(el => el.inert && el.textContent.includes('Next week patient')));
    assert.equal(await panel.getAttribute('data-week-key'), '2026-10-10');
    await preview.waitFor({state:'detached'});
    await page.mouse.wheel(100, 0);
    await page.waitForFunction(() => document.getElementById('appointments-week-scroll').dataset.weekKey === '2026-10-17');

    await page.setViewportSize({width:390, height:850});
    await panel.evaluate(el => { el.scrollLeft = 0; });
    const touchBox = await panel.boundingBox();
    const x = touchBox.x + touchBox.width / 2, y = touchBox.y + 130;
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x+42,y}]});
    await preview.waitFor({state:'attached', timeout:3000});
    assert.equal(await preview.getAttribute('data-offset'), '-1');
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x+103,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await page.waitForFunction(() => document.getElementById('appointments-week-scroll').dataset.weekKey === '2026-10-10');
    await session.detach();
  });
  await t.test('month swipes page and preview in right-to-left layouts', async () => {
    await page.setViewportSize({width:390, height:850});
    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
      appointmentCalendarMode = 'month';
      appointments.push({...appointments[0], id:'next-month', patient:'Next month patient', startAt:new Date(2026,10,12,10).toISOString()});
      renderAppointments();
    });
    const panel = page.locator('#appointments-month-scroll');
    const preview = page.locator('.appointment-swipe-preview');
    const box = await panel.boundingBox();
    const x = box.x + box.width / 2, y = box.y + 95;
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x+40,y}]});
    await preview.waitFor({state:'attached', timeout:3000});
    assert.equal(await preview.getAttribute('data-offset'), '1');
    assert.equal(await preview.getAttribute('data-side'), 'left');
    assert.ok(await preview.evaluate(el => el.inert && el.textContent.includes('November 2026') && el.textContent.includes('Next month patient')));
    assert.equal(await page.locator('#appointments-mobile-heading').textContent(), 'October 2026');
    await session.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x+100,y}]});
    await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await page.waitForFunction(() => document.getElementById('appointments-mobile-heading').textContent === 'November 2026');
    await session.detach();

    await page.setViewportSize({width:1440, height:900});
    await panel.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const desktopBox = await panel.boundingBox();
    await page.mouse.move(desktopBox.x + desktopBox.width / 2, desktopBox.y + 95);
    await page.mouse.wheel(100, 0);
    await page.waitForFunction(() => document.getElementById('appointments-month-heading').textContent === 'October 2026');
    await page.evaluate(() => { appointmentCalendarMode = 'day'; renderAppointments(); });
  });
  if (process.env.LUMIN_CALENDAR_PREVIEW_DIR) {
    fs.mkdirSync(process.env.LUMIN_CALENDAR_PREVIEW_DIR, { recursive: true });
    for (const [width, dir] of [[1440, 'ltr'], [820, 'rtl'], [390, 'rtl']]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(dir => {
        document.documentElement.dir = dir; currentUiLanguage = dir === 'rtl' ? 'ar' : 'en';
        appointmentDoctorFilter = 'all'; appointmentDayHourHeight = 96;
        renderAppointmentDayTimeline(); document.getElementById('appointments-day-timeline-scroll').scrollTop = 18 * 96 - 12;
      }, dir);
      await page.screenshot({ path: path.join(process.env.LUMIN_CALENDAR_PREVIEW_DIR, `calendar-${width}-${dir}.png`) });
    }
  }
  assert.deepEqual(errors, []);
});

test('calendar owns sideways wheel input from its first packet without stealing vertical scrolling', { skip: !chromium && 'Playwright unavailable' }, async t => {
  const engine = process.env.LUMIN_TEST_WHEEL_ENGINE || 'chromium';
  const browser = await require('playwright')[engine].launch({
    headless: true,
    channel: engine === 'chromium' ? process.env.LUMIN_TEST_BROWSER_CHANNEL || undefined : undefined
  });
  t.after(() => browser.close());
  const { page, errors } = await createAppointmentCalendarPage(browser);
  const panel = page.locator('#appointments-day-timeline-scroll');
  const preview = page.locator('.appointment-swipe-preview');
  const wheel = (target, deltaX, deltaY = 0, cancelable = true) => target.evaluate((el, options) => {
    return !el.dispatchEvent(new WheelEvent('wheel', {bubbles:true, ...options}));
  }, {deltaX, deltaY, cancelable});
  const idle = () => page.waitForFunction(() => !appointmentSwipeWheel && !appointmentSwipeSettling
    && performance.now() >= (appointmentSwipeWheelTail?.until || 0));
  await page.evaluate(() => { document.getElementById('appointments-day-timeline-scroll').scrollTop = 600; });
  assert.equal(await panel.evaluate(el => getComputedStyle(el).overscrollBehaviorX), 'none');

  const leadIn = await panel.evaluate(el => new Promise(resolve => {
    const send = (deltaX, deltaY = 0) =>
      !el.dispatchEvent(new WheelEvent('wheel', {deltaX, deltaY, bubbles:true, cancelable:true}));
    const earlyVertical = send(0, 2);
    const firstHorizontal = send(-36, 3);
    requestAnimationFrame(() => {
      const offset = document.querySelector('.appointment-swipe-preview')?.dataset.offset;
      resolve({earlyVertical, firstHorizontal, offset, commit:send(-44)});
    });
  }));
  assert.deepEqual(leadIn, {earlyVertical:true, firstHorizontal:true, offset:'-1', commit:true});
  await idle();
  assert.equal(await panel.getAttribute('data-date-key'), '2026-10-12');

  const scrollTop = await panel.evaluate(el => el.scrollTop);
  assert.equal(await wheel(panel, 12, 60), true, 'diagonal scrolling cannot reach browser Back');
  assert.equal(await panel.evaluate(el => el.scrollTop), scrollTop + 60);
  assert.equal(await preview.count(), 0);
  await idle();
  assert.equal(await wheel(panel, -90, 0, false), false);
  await idle();
  assert.equal(await panel.getAttribute('data-date-key'), '2026-10-12');
  assert.equal(await wheel(page.locator('#appointments-calendar-toolbar'), -90), false);

  await page.setViewportSize({width:390, height:850});
  await page.evaluate(() => {
    appointmentCalendarMode = 'week';
    renderAppointments();
  });
  const week = page.locator('#appointments-week-scroll');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  const lastColumn = await week.evaluate(el => {
    el.scrollLeft = el.scrollWidth - el.clientWidth - 45;
    return el.scrollWidth - el.clientWidth;
  });
  assert.ok(lastColumn > 45);
  const initialWeek = await week.getAttribute('data-week-key');
  assert.equal(await wheel(week, 75), true, 'wide calendars own horizontal grid scrolling');
  assert.equal(await week.evaluate(el => el.scrollLeft), lastColumn);
  assert.equal(await wheel(week, 90), true, 'the same gesture remains owned at the edge');
  await idle();
  assert.equal(await week.getAttribute('data-week-key'), initialWeek);
  assert.equal(await wheel(week, 90), true, 'a fresh swipe at the edge pages the calendar');
  await idle();
  assert.notEqual(await week.getAttribute('data-week-key'), initialWeek);
  assert.deepEqual(errors, []);
});
