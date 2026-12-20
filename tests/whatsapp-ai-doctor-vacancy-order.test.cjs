const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

const root = path.join(__dirname, '..');
const webhookContent = fs.readFileSync(path.join(root, 'supabase', 'functions', 'whatsapp-webhook', 'index.ts'), 'utf8');

test('new availability includes Dr. Magdy only for an orthodontic visit', async () => {
  const source = webhookContent.replace(/^import .*$/gm, '');
  const handleTool = vm.runInNewContext(
    stripTypeScriptTypes(source) + '\nhandleGeminiToolCall;',
    { Deno: { serve() {} } },
  );
  const magdy = { user_id: 'a979c282-af10-4394-934d-c4594b016c9b', full_name: 'Mohamed Magdy' };
  const otherDoctor = { user_id: 'other', full_name: 'Other Doctor' };
  const tables = {
    user_profiles: [magdy, otherDoctor],
    hr_staff_settings: [
      { user_id: magdy.user_id, weekly_schedule: { days: [1], start: '18:00', end: '20:00' } },
      { user_id: otherDoctor.user_id, weekly_schedule: { days: [1], start: '19:00', end: '20:00' } },
    ],
    appointments: [],
  };
  const supabase = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        neq() { return this; },
        gte() { return this; },
        lte() { return this; },
        then(resolve) { return Promise.resolve({ data: tables[table] }).then(resolve); },
      };
    },
  };
  const check = (args) => handleTool(supabase, {
    name: 'check_available_slots',
    args: { date: '2099-01-05', ...args },
  }, {});

  const general = await check({ days_ahead: 7 });
  assert.deepEqual(Array.from(general.available_days[0].available_slots), ['19:00']);
  assert.deepEqual(Array.from(general.available_days[0].available_doctors_by_slot['19:00']), ['Dr. Other Doctor']);

  const nonOrtho = await check({ doctor_name: 'Mohamed Magdy', visit_type: 'Cleaning' });
  assert.equal(nonOrtho.available, false);
  assert.equal(nonOrtho.available_slots.length, 0);

  for (const visitType of ['Ortho', 'braces', 'تقويم الأسنان']) {
    const ortho = await check({ doctor_name: 'Mohamed Magdy', visit_type: visitType });
    assert.equal(ortho.doctor, 'Dr. Mohamed Magdy');
    assert.deepEqual(Array.from(ortho.available_slots), ['18:00', '19:00']);
  }
});

test('CLINIC_WEEK_ORDER is defined with Saturday (6) as the first working day', () => {
  assert.match(webhookContent, /const CLINIC_WEEK_ORDER = \[6, 0, 1, 2, 3, 4, 5\];/);
});

test('formatDoctorScheduleForPrompt sorts doctor working days with Saturday before Tuesday', () => {
  assert.match(webhookContent, /CLINIC_WEEK_ORDER\.indexOf\(a\) - CLINIC_WEEK_ORDER\.indexOf\(b\)/);

  // Simulate formatDoctorScheduleForPrompt with Dr. Abdelreheem's schedule [2, 6] (Tuesday and Saturday)
  const CLINIC_WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];
  const WEEKDAY_NAMES_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const WEEKDAY_NAMES_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

  function formatDoctorSchedule(fullName, sched) {
    const days = (sched?.days || [])
      .map(Number)
      .filter(d => d >= 0 && d <= 6)
      .sort((a, b) => CLINIC_WEEK_ORDER.indexOf(a) - CLINIC_WEEK_ORDER.indexOf(b));

    const shifts = days.map(d => `${WEEKDAY_NAMES_AR[d]} / ${WEEKDAY_NAMES_EN[d]}`);
    return `- Dr. ${fullName}:\n  * ` + shifts.join("\n  * ");
  }

  const result = formatDoctorSchedule("Abdelreheem El Sayed", { days: [2, 6] });
  const satIndex = result.indexOf("Saturday");
  const tueIndex = result.indexOf("Tuesday");

  assert.ok(satIndex !== -1, "Saturday should be present in schedule");
  assert.ok(tueIndex !== -1, "Tuesday should be present in schedule");
  assert.ok(satIndex < tueIndex, "Saturday MUST appear before Tuesday in the doctor prompt schedule");
});

test('buildGeminiTools check_available_slots supports days_ahead parameter for multi-day vacancy checks', () => {
  assert.match(webhookContent, /days_ahead:\s*\{/);
  assert.match(webhookContent, /type:\s*"INTEGER"/);
  assert.match(webhookContent, /Optional number of days to scan \(1 to 7\)/);
});

test('handleGeminiToolCall check_available_slots supports multi-day scan and mandates chronological order', () => {
  assert.match(webhookContent, /const daysAhead = Math\.min\(Math\.max\(Number\(args\.days_ahead\) \|\| 1, 1\), 7\);/);
  assert.match(webhookContent, /for \(let offset = 0; offset < daysAhead; offset\+\+\)/);
  assert.match(webhookContent, /MANDATORY CHRONOLOGICAL ORDER:/);
  assert.match(webhookContent, /NEVER skip an earlier day \(e\.g\. Saturday\) to jump to a later day \(e\.g\. Tuesday\)/);
});

test('runGeminiAgent precomputes 10-day lookahead calendar and provides Middle Eastern clinic week rules', () => {
  assert.match(webhookContent, /Precompute 10-day lookahead calendar reference/);
  assert.match(webhookContent, /Upcoming 10-Day Clinic Calendar Reference/);
  assert.match(webhookContent, /Middle Eastern Clinic Week: The working week begins on SATURDAY/);
  assert.match(webhookContent, /Offer SATURDAY first if available, followed by subsequent days/);
  assert.match(webhookContent, /NEVER skip Saturday to jump to Tuesday!/);
  assert.match(webhookContent, /check_available_slots.*days_ahead:\s*7/);
});
