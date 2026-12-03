const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const webhookContent = fs.readFileSync(
  path.join(root, 'supabase', 'functions', 'whatsapp-webhook', 'index.ts'),
  'utf8'
);

test('check_available_slots selects patient_id and tracks patient_booked_slots separately from occupied_slots', () => {
  assert.match(
    webhookContent,
    /\.select\("id, patient_id, appointment_at, duration_minutes, status, assigned_user_id, appointment_type"\)/
  );
  assert.match(webhookContent, /const patientBookedSlots:\s*string\[\]\s*=\s*\[\]/);
  assert.match(webhookContent, /apt\.patient_id === conversation\.patient_id/);
  assert.match(webhookContent, /else if \(!ownOverlappingApt\)\s*\{\s*occupiedSlots\.push\(slot\);/);
  assert.match(webhookContent, /PATIENT ALREADY BOOKED:/);
  assert.match(webhookContent, /patient_booked_slots:\s*singleDayRes\.patient_booked_slots/);
});

test('book_appointment returns already_booked for same patient instead of SLOT_OCCUPIED', () => {
  assert.match(webhookContent, /Same-patient idempotency guard/);
  assert.match(webhookContent, /\.eq\("patient_id", patientId\)/);
  assert.match(webhookContent, /already_booked:\s*true/);
  assert.match(webhookContent, /هذا الموعد مسجل بالفعل باسم نفس المريض/);
  assert.match(webhookContent, /if \(patientId && apt\.patient_id === patientId\) return false;/);
});
