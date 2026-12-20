const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

const root = path.join(__dirname, '..');
const webhookPath = path.join(root, 'supabase', 'functions', 'whatsapp-webhook', 'index.ts');
const webhookContent = fs.readFileSync(webhookPath, 'utf8');

function loadTreatmentPriceHelpers() {
  const start = webhookContent.indexOf('const TREATMENT_PRICE_STOP_WORDS = new Set([');
  const end = webhookContent.indexOf('async function handleGeminiToolCall(', start);
  assert.ok(start >= 0 && end > start, 'treatment price helpers exist in whatsapp-webhook');
  const tsSlice = webhookContent.slice(start, end);
  const jsSlice = stripTypeScriptTypes(tsSlice);
  const sandbox = {
    Set,
    Map,
    Array,
    Math,
    Number,
    String,
    Promise,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(jsSlice, sandbox);
  return sandbox;
}

function createMockSupabase({ operations = [], specialties = [], diagnosisFeeDefault = 0 } = {}) {
  return {
    from(table) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return this;
        },
        async maybeSingle() {
          if (table === 'clinic_settings') {
            return { data: { diagnosis_fee_default: diagnosisFeeDefault }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          if (table === 'dental_operations') {
            return Promise.resolve({ data: operations, error: null }).then(resolve, reject);
          }
          if (table === 'dental_specialties') {
            return Promise.resolve({ data: specialties, error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
    },
  };
}

test('buildGeminiTools declares get_treatment_price and handleGeminiToolCall dispatches it', () => {
  assert.match(webhookContent, /name:\s*"get_treatment_price"/);
  assert.match(webhookContent, /required:\s*\["treatment_query"\]/);
  assert.match(
    webhookContent,
    /if\s*\(name\s*===\s*"get_treatment_price"\)\s*\{\s*return await queryTreatmentPriceRange\(supabase,\s*String\(args\.treatment_query\s*\|\|\s*""\)\);/
  );
});

test('systemInstruction includes TREATMENT PRICING INQUIRY RULES with min, max, and average price guidance', () => {
  assert.match(webhookContent, /TREATMENT PRICING INQUIRY RULES:/);
  assert.match(webhookContent, /ALWAYS call \\?`get_treatment_price\\?` with \\?`treatment_query\\?`/);
  assert.match(webhookContent, /min_price/);
  assert.match(webhookContent, /max_price/);
  assert.match(webhookContent, /average_price/);
});

test('queryTreatmentPriceRange returns min, max, and average price for Arabic root canal inquiry without matching composite filling', async () => {
  const { queryTreatmentPriceRange } = loadTreatmentPriceHelpers();
  const mockSupabase = createMockSupabase({
    specialties: [
      { id: 'spec-endo', name: 'Endodontics', active: true },
      { id: 'spec-rest', name: 'Restorative', active: true },
    ],
    operations: [
      { id: 'op-1', specialty_id: 'spec-endo', code: 'endo_ant', name: 'Anterior Root Canal', price: 1500, active: true },
      { id: 'op-2', specialty_id: 'spec-endo', code: 'endo_pre', name: 'Premolar Root Canal', price: 2000, active: true },
      { id: 'op-3', specialty_id: 'spec-endo', code: 'endo_mol', name: 'Molar Root Canal', price: 2500, active: true },
      { id: 'op-4', specialty_id: 'spec-rest', code: 'comp_fill', name: 'Composite Filling', price: 800, active: true },
    ],
  });

  const res = await queryTreatmentPriceRange(mockSupabase, 'سعر علاج العصب؟');
  assert.equal(res.found, true);
  assert.equal(res.currency, 'EGP');
  assert.equal(res.matched_count, 3);
  assert.equal(res.min_price, 1500);
  assert.equal(res.max_price, 2500);
  assert.equal(res.average_price, 2000);
  assert.equal(res.is_single_price, false);
  assert.ok(res.matched_operations.every((op) => op.name.includes('Root Canal')));
});

test('queryTreatmentPriceRange handles single-price match and consultation fee fallback', async () => {
  const { queryTreatmentPriceRange } = loadTreatmentPriceHelpers();
  const mockSupabase = createMockSupabase({
    specialties: [
      { id: 'spec-hyg', name: 'Hygiene', active: true },
    ],
    operations: [
      { id: 'op-clean', specialty_id: 'spec-hyg', code: 'scaling', name: 'Scaling & Polishing', price: 750, active: true },
    ],
    diagnosisFeeDefault: 300,
  });

  const cleanRes = await queryTreatmentPriceRange(mockSupabase, 'تنظيف الجير بكام؟');
  assert.equal(cleanRes.found, true);
  assert.equal(cleanRes.min_price, 750);
  assert.equal(cleanRes.max_price, 750);
  assert.equal(cleanRes.average_price, 750);
  assert.equal(cleanRes.is_single_price, true);

  const checkupRes = await queryTreatmentPriceRange(mockSupabase, 'سعر الكشف كام؟');
  assert.equal(checkupRes.found, true);
  assert.equal(checkupRes.min_price, 300);
  assert.equal(checkupRes.max_price, 300);
  assert.equal(checkupRes.average_price, 300);
});

test('queryTreatmentPriceRange returns found: false when no operations match', async () => {
  const { queryTreatmentPriceRange } = loadTreatmentPriceHelpers();
  const mockSupabase = createMockSupabase({
    specialties: [{ id: 'spec-endo', name: 'Endodontics', active: true }],
    operations: [
      { id: 'op-1', specialty_id: 'spec-endo', code: 'endo_ant', name: 'Anterior Root Canal', price: 1500, active: true },
    ],
  });

  const res = await queryTreatmentPriceRange(mockSupabase, 'laser whitening');
  assert.equal(res.found, false);
  assert.equal(res.min_price, null);
  assert.equal(res.max_price, null);
  assert.equal(res.average_price, null);
  assert.deepEqual(res.available_specialties, ['Endodontics']);
});
