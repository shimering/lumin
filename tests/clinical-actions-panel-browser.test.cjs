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
function source(name) {
  const start = html.search(new RegExp('    (?:async )?function ' + name + '\\('));
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf('\n    }', start) + 6);
}
const head = html.slice(0, html.indexOf('</head>') + 7).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const chartStart = html.indexOf('    <section id="view-chart"');
const chart = html.slice(chartStart, html.indexOf('</section>', chartStart) + 10).replace('class="hidden space-y-6"', 'class="space-y-6"');
const iconRegistry = html.slice(html.indexOf('    const SPECIALTY_ICON_OPTIONS = '), html.indexOf('    const DENTAL_VISUAL_PRESETS = '));

test('clinical rail preserves selection, applies correct scopes and fits desktop, tablet and phone layouts', { skip: !chromium, timeout: 180000 }, async t => {
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(head + '<body><div id="app-header" style="height:56px"></div>' + chart
        + '<style>body{margin:0;padding:16px;background:#f8fafc}#chart-side-panels{--chart-media-sticky-top:72px}.tooth-card{min-height:120px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px}.fixture-surface{min-width:44px;min-height:44px;border-radius:12px;background:#eff6ff}</style></body>');
      return;
    }
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404).end(); return; }
    response.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : 'application/javascript');
    response.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || undefined, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.addScriptTag({ path: path.join(root, 'vendor/lucide.min.js') });
  const functions = ['escapeHtml', 'emptyChartSelection', 'chartSelectionTargets', 'setChartSelectionTargets', 'toggleSelectedChartTooth',
    'toggleSurface', 'updateSelectionUI', 'activeDentalSpecialties', 'closeChartProcedureMenu', 'renderChartSpecialtyRail',
    'renderChartProcedureMenu', 'renderClinicalActionSelectors', 'setClinicalOperationStatus', 'renderClinicalOperationStatusSelector',
    'renderChartOperationOptions', 'updateClinicalOperationPreview', 'normaliseSpecialtyIconName', 'normaliseSpecialtyAccentColor',
    'specialtyIconMarkup', 'isPrimaryToothId', 'palmerPositionForSlot', 'palmerQuadrantForSlot', 'palmerToothNotation', 'palmerQuadrantLabel', 'palmerNotationSVG', 'applySelectedDentalOperation', 'appendChartSurfaceConditions', 'applySurfaceCondition',
    'appendChartWholeOperations', 'applyToothStatus', 'applyMouthOperation', 'bindGlobalClickEvents', 'getAppViewportBounds', 'updateAppViewportDimensions'].map(source).join('\n');
  await page.addScriptTag({ content: `
    ${iconRegistry}
    let currentUiLanguage='en', activePatientId='patient-1', activeClinicalOperationStatus='P';
    let activeSelection={tooth:null,slot:null,surfaces:[],targets:[]};
    const CHART_SURFACES=['center','top','bottom','left','right'], SLOT_BY_PRIMARY_TOOTH={};
    const OPERATION_STATUSES={P:{color:'#dc2626'},In:{color:'#2563eb'},C:{color:'#16a34a'},E:{color:'#000'}};
    const chartPatientMedia={collapsed:true}, chartAppointments={collapsed:true};
    let openChartSpecialtyMenuId='', chartProcedureMenuFilter='', dentalCustomizationLoaded=true;
    let dentalSpecialties=[{id:'restoration',name:'Restoration',iconName:'dental-restorative',active:true},{id:'endo',name:'Endo',iconName:'dental-endodontics',active:true}];
    let dentalOperations=[
      {id:'composite',name:'Composite filling',specialtyId:'restoration',active:true,actionScope:'surface',code:'composite',price:500,steps:[]},
      {id:'crown',name:'Crown',specialtyId:'restoration',active:true,actionScope:'tooth',code:'crown',price:1500,steps:[]},
      {id:'root-canal',name:'Root canal',specialtyId:'endo',active:true,actionScope:'tooth',code:'root-canal',price:1200,steps:[]},
      {id:'mouth',name:'Whole-mouth examination',specialtyId:'endo',active:true,actionScope:'mouth',code:'mouth',price:200,steps:[]},
      {id:'inactive',name:'Inactive procedure',specialtyId:'endo',active:false,actionScope:'tooth',price:0}
    ];
    let patients=[{id:'patient-1',chartState:{}},{id:'patient-2',chartState:{}}], missingPatient=false;
    window.savedCharts=[]; window.alerts=[];
    function getActivePatient(){return missingPatient ? null : patients.find(patient=>patient.id===activePatientId);}
    function chartToothLabel(id){return 'UL'+id;}
    function surfaceAbbreviation(id,surface){return surface==='center'?'O':surface;}
    function renderToothVisuals(){}
    function formatInvoiceMoney(value){return value+' EGP';}
    function renderFindingsList(){document.getElementById('findings-container').textContent=JSON.stringify(getActivePatient().chartState);}
    function saveActivePatientChart(){window.savedCharts.push(JSON.parse(JSON.stringify(getActivePatient().chartState)));}
    function getOrCreateChartTooth(patient,tooth){return patient.chartState[tooth] ||= {surfaces:{},wholeOperations:[]};}
    function ensureWholeOperations(tooth){return tooth.wholeOperations ||= [];}
    function chartSurfaceFindings(value){return value||[];}
    function storeChartSurfaceFindings(tooth,surface,findings){tooth.surfaces[surface]=findings;}
    function normaliseOperationStatus(status){return status;}
    function chartFindingDefaultPrice(){return 0;}
    let nextId=0;function createChartFindingId(){return 'finding-'+(++nextId);}
    function chartFindingStorageRecord(code,status,createdAt,id,price,batchId){return {id:id||createChartFindingId(),code,status,price,batchId};}
    function createChartFindingSteps(){return [];}
    function dentalOperationByCode(code){return dentalOperations.find(operation=>operation.code===code);}
    async function syncImplantProgressFromChartOperation(){}
    function ensureChartMeta(patient){return patient.chartState._meta ||= {mouthOperations:[]};}
    function chartMouthFindings(patient){return ensureChartMeta(patient).mouthOperations;}
    function ensureMouthOperations(patient){return ensureChartMeta(patient).mouthOperations;}
    function storeMouthOperations(patient,findings){ensureChartMeta(patient).mouthOperations=findings;}
    function chartAppointmentsCanView(){return true;}
    function renderChartAppointmentsPanel(){document.getElementById('chart-appointments-body').hidden=chartAppointments.collapsed;updateChartSidePanelLayout();}
    function renderChartMediaPanel(){document.getElementById('chart-clinical-workspace').classList.toggle('is-media-collapsed',chartPatientMedia.collapsed);updateChartSidePanelLayout();}
    function alert(message){window.alerts.push(message);}
    function clearSelectedTooth(){}
    const toothDentitionLongPressSuppressClickUntil=0;
    function beginToothDentitionLongPress(){}
    function moveToothDentitionLongPress(){}
    function finishToothDentitionLongPress(){}
    function closeFindingToothEditors(){}
    ${functions}
    ${fs.readFileSync(path.join(root, 'lumin-chart-appointments.js'), 'utf8').match(/function updateChartSidePanelLayout\(\) \{[\s\S]*?\n\}/)[0]}
    document.getElementById('upper-arch').innerHTML=Array.from({length:16},(_,i)=>'<div class="tooth-card" id="tooth-card-'+(i+1)+'" data-tooth-card="'+(i+1)+'" data-slot="'+(i+1)+'" role="button" tabindex="0"><span>UL'+(i+1)+'</span><button type="button" class="fixture-surface" data-tooth="'+(i+1)+'" data-surface="center" id="tooth-'+(i+1)+'-center">O</button></div>').join('');
    document.getElementById('lower-arch').innerHTML=Array.from({length:16},(_,i)=>'<div class="tooth-card" id="tooth-card-'+(i+17)+'" data-tooth-card="'+(i+17)+'" data-slot="'+(i+17)+'" role="button" tabindex="0"><span>LL'+(i+1)+'</span><button type="button" class="fixture-surface" data-tooth="'+(i+17)+'" data-surface="center" id="tooth-'+(i+17)+'-center">O</button></div>').join('');
    bindGlobalClickEvents();
    renderClinicalActionSelectors();renderChartMediaPanel();renderChartAppointmentsPanel();
  ` });
  await page.addScriptTag({ path: path.join(root, 'lumin-mobile-nav.js') });
  await page.addScriptTag({ path: path.join(root, 'lumin-specialty-picker.js') });
  await page.addScriptTag({ path: path.join(root, 'lumin-clinical-actions.js') });
  await page.evaluate(() => { document.dispatchEvent(new Event('DOMContentLoaded')); updateSelectionUI(); });
  const screenshots = path.join(os.tmpdir(), 'lumin-clinical-actions-panel');
  fs.mkdirSync(screenshots, { recursive: true });
  for (const viewport of [{width:1440,height:900},{width:1024,height:768},{width:800,height:600},{width:768,height:1024},{width:390,height:844},{width:320,height:568}]) {
    await page.setViewportSize(viewport);
    await page.evaluate(()=>document.documentElement.classList.toggle('chart-media-landscape',matchMedia('(min-width: 768px) and (orientation: landscape)').matches));
    for (const language of ['en', 'ar']) {
      await page.evaluate(language => {
        currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
        activeSelection=emptyChartSelection();updateSelectionUI();window.scrollTo(0,0);
      }, language);
      const panel=page.locator('#action-palette-card'), toggle=page.locator('#chart-actions-toggle');
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      if(viewport.width<768)assert.equal(await panel.isVisible(),false,'The collapsed mobile panel has no floating bar');
      await page.locator('#tooth-card-1').click({position:{x:10,y:10}});
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      if(viewport.width<768){const box=await panel.boundingBox();assert.ok(Math.abs(box.height-viewport.height*.6)<2,JSON.stringify({viewport,box}));}
      assert.equal(await page.evaluate(()=>document.activeElement.tagName==='INPUT'),false,'Selecting a tooth never opens the keyboard');
      assert.equal(await page.locator('[data-clinical-operation="inactive"]').count(),0);
      await page.locator('#chart-actions-search').fill('root');
      assert.equal(await page.locator('[data-clinical-operation]').count(),1);
      await page.locator('[data-clinical-operation="root-canal"]').click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true','Choosing a procedure keeps the panel open');
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1']);
      await page.evaluate(()=>{collapseChartSidePanels();updateSelectionUI();});
      assert.equal(await toggle.getAttribute('aria-expanded'),'false','Reopening the chart stays collapsed with a retained selection');
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1']);
      assert.equal(await page.locator('#chart-operation-select').inputValue(),'root-canal','Reopening preserves the procedure draft');
      assert.equal(await page.locator('#chart-clinical-workspace').evaluate(node=>node.classList.contains('is-chart-rail-collapsed')),true);
      if(viewport.width<768){
        assert.equal(await panel.isVisible(),false);
        await page.evaluate(()=>toggleClinicalActionsPanel());
      }else await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true','The desktop panel still opens manually');
      await page.locator('#chart-operation-status-select').selectOption('In');
      assert.equal(await toggle.getAttribute('aria-expanded'),'true','Changing status keeps the panel open');
      assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),true);
      const apply=await page.locator('#chart-apply-operation-button').boundingBox();
      assert.ok(apply.width>=44&&apply.height>=44,JSON.stringify({viewport,language,apply}));
      assert.ok(apply.x>=0&&apply.x+apply.width<=viewport.width+1,JSON.stringify({viewport,language,apply}));
      assert.ok(apply.y>=0&&apply.y+apply.height<=viewport.height+1,JSON.stringify({viewport,language,apply}));
      if(viewport.width>=768){const chartBox=await page.locator('.chart-clinical-column').boundingBox(),box=await panel.boundingBox();assert.ok(box.x>=chartBox.x+chartBox.width,'Panel stays on the physical right in both languages');}
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      if(viewport.width===1440||viewport.width===320)await page.screenshot({path:path.join(screenshots,`clinical-actions-${viewport.width}-${language}.png`)});
      await toggle.click();
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1']);
      await page.locator('#tooth-card-2').click({position:{x:10,y:10}});
      assert.equal(await toggle.getAttribute('aria-expanded'),'true','Adding another tooth reopens the panel');
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1','2']);
      await page.locator('#chart-apply-operation-button').click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'false','Apply closes the panel after adding the treatment');
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets()),[],'Apply immediately clears every selected tooth and surface');
      assert.equal(await page.locator('.tooth-card.is-active-tooth').count(),0,'Applied teeth lose their selection highlight');
      assert.equal(await page.locator('#chart-operation-select').inputValue(),'','Apply clears the selected tooth procedure');
      assert.equal(await page.locator('[data-clinical-operation][aria-pressed="true"]').count(),0,'Applied procedures lose their selection highlight');
      assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),false,'Another tooth operation requires a new selection');
      assert.deepEqual(await page.evaluate(()=>['1','2'].map(id=>getActivePatient().chartState[id].wholeOperations.at(-1).status)),['In','In']);
      await page.evaluate(()=>clearClinicalActionsSelection());
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert.equal(await page.evaluate(()=>chartSelectionTargets().length),0);
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>{currentUiLanguage='en';document.documentElement.dir='ltr';activeSelection=emptyChartSelection();updateSelectionUI();toggleSelectedChartTooth('3',3);resetClinicalActionsFilters();});
  await page.locator('[data-clinical-operation="composite"]').click();
  await page.locator('#chart-operation-status-select').selectOption('C');
  await page.locator('#chart-apply-operation-button').click();
  assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'false','Surface Apply closes the panel');
  assert.equal(await page.evaluate(()=>getActivePatient().chartState['3'].surfaces.center.at(-1).status),'C');
  assert.deepEqual(await page.evaluate(()=>chartSelectionTargets()),[],'Surface Apply immediately clears the tooth and surface selection');
  assert.equal(await page.locator('#chart-operation-select').inputValue(),'','Surface Apply also clears the selected procedure');
  assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),false,'Surface procedures require surfaces after applying');
  await page.locator('#tooth-3-center').click();
  assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),false,'Selecting another surface requires choosing a new procedure');
  await page.locator('[data-clinical-operation="composite"]').click();
  assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),true);
  await page.evaluate(()=>{chartPatientMedia.collapsed=false;renderChartMediaPanel();});
  assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'false','Viewer opens without a competing clinical pane');
  assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['3']);
  await page.evaluate(()=>{chartAppointments.collapsed=false;renderChartAppointmentsPanel();collapseChartSidePanels();updateSelectionUI();});
  assert.deepEqual(await page.evaluate(()=>({media:chartPatientMedia.collapsed,appointments:chartAppointments.collapsed,actions:clinicalActionsPanel.open})),{media:true,appointments:true,actions:false},'Returning to the chart collapses every side panel');
  assert.equal(await page.locator('#chart-appointments-body').isVisible(),false);
  await page.locator('#chart-actions-toggle').click();
  assert.equal(await page.evaluate(()=>chartPatientMedia.collapsed),true);
  await page.locator('#chart-actions-clear-selection').click();
  await page.locator('#chart-actions-toggle').click();
  await page.locator('[data-clinical-operation="mouth"]').click();
  assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),true,'Mouth procedures remain available without a tooth');
  await page.locator('#chart-apply-operation-button').click();
  assert.equal(await page.evaluate(()=>chartMouthFindings(getActivePatient()).length),1);
  assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'false','Whole-mouth Apply closes the panel');
  assert.equal(await page.locator('#chart-operation-select').inputValue(),'','Whole-mouth Apply clears the selected procedure');
  await page.locator('#chart-actions-toggle').click();
  await page.locator('#chart-actions-search').fill('unmatched');
  assert.match(await page.locator('#chart-actions-operations').textContent(),/No matching procedures/);
  await page.locator('#chart-actions-operations button').click();
  assert.equal(await page.locator('[data-clinical-operation]').count(),4);
  await page.locator('#chart-actions-specialty-trigger').click();
  await page.locator('[data-clinical-specialty="endo"]').click();
  assert.equal(await page.locator('[data-clinical-operation]').count(),2);
  await page.evaluate(()=>{resetClinicalActionsFilters();toggleSelectedChartTooth('4',4);});
  await page.locator('[data-clinical-operation="crown"] svg').click();
  assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'true','Clicking a procedure icon also keeps the panel open');
  const savesBeforeFailure=await page.evaluate(()=>window.savedCharts.length);
  await page.evaluate(()=>{missingPatient=true;});
  await page.locator('#chart-apply-operation-button').click();
  assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'true','Unsuccessful Apply keeps the panel open');
  assert.equal(await page.locator('#chart-operation-select').inputValue(),'crown','Unsuccessful Apply retains the procedure for retry');
  assert.equal(await page.evaluate(()=>window.savedCharts.length),savesBeforeFailure);
  await page.evaluate(()=>{missingPatient=false;});
  await page.locator('#chart-apply-operation-button').click();
  assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'false');
  await page.evaluate(()=>{activePatientId='patient-2';activeSelection=emptyChartSelection();updateSelectionUI();});
  assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#chart-operation-select').inputValue(),'');
  assert.equal(await page.locator('#chart-actions-search').inputValue(),'');
  assert.equal(await page.locator('#chart-actions-specialty-filter').inputValue(),'');
  assert.equal(await page.evaluate(()=>Object.keys(getActivePatient().chartState).length),0,'Patient change does not carry draft work into another chart');
  await t.test('Palmer tiles remove individual teeth and retain the procedure and unaffected surfaces in both languages', async () => {
    for (const viewport of [{width:1440,height:900},{width:800,height:600},{width:390,height:844},{width:320,height:568}]) for (const language of ['en','ar']) {
      await page.setViewportSize(viewport);
      await page.evaluate(language => {
        currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';resetClinicalActionsFilters();
        setChartSelectionTargets([{tooth:'3',slot:3,surfaces:['center','top']},{tooth:'14',slot:14,surfaces:[]},{tooth:'K',slot:20,surfaces:['center']},{tooth:'30',slot:30,surfaces:[]}]);
        updateSelectionUI();chooseClinicalActionsOperation('composite');
      }, language);
      const teeth=page.locator('#chart-actions-selected-teeth');
      assert.equal(await teeth.locator('button').count(),4);
      assert.deepEqual(await teeth.locator('.palmer-value').allTextContents(),['6','6','E','6']);
      assert.deepEqual(await teeth.locator('.palmer-bracket').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d'))),['M33 4 V23 H4','M7 4 V23 H36','M7 24 V5 H36','M33 24 V5 H4'],'Palmer quadrants remain anatomically oriented in RTL');
      assert.equal(await teeth.evaluate(node=>Boolean(document.getElementById('chart-actions-operations').compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING)),true,'Selected teeth appear beneath the procedure list');
      assert.match(await page.locator('.chart-actions-procedure-badge img').getAttribute('src'),/dental-restorative.webp/);
      assert.equal(await page.locator('.chart-actions-procedure-badge strong').textContent(),'Composite filling');
      const first=teeth.locator('[data-clinical-remove-tooth="3"]');
      assert.match(await first.getAttribute('aria-label'),language==='ar'?/إلغاء تحديد UR6/:/Remove UR6 from selection/);
      const box=await first.boundingBox();
      assert.ok(box.width>=44&&box.height>=44&&box.y>=0&&box.y+box.height<=viewport.height+1,JSON.stringify({viewport,language,box}));
      assert.equal(await first.evaluate(node=>getComputedStyle(node).borderWidth),'0px');
      const saves=await page.evaluate(()=>window.savedCharts.length);
      await first.locator('.palmer-symbol').click();
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>[target.tooth,target.surfaces])),[['14',[]],['K',['center']],['30',[]]]);
      assert.equal(await page.locator('#chart-operation-select').inputValue(),'composite');
      assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),true);
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.clinicalRemoveTooth),'14');
      await teeth.locator('[data-clinical-remove-tooth="K"]').focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),false,'Removing the only surface target disables a surface procedure');
      assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'true');
      await page.evaluate(()=>chooseClinicalActionsOperation('crown'));
      assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),true,'Whole-tooth procedures use the remaining teeth');
      await teeth.locator('[data-clinical-remove-tooth="14"]').click();
      await teeth.locator('[data-clinical-remove-tooth="30"]').click();
      assert.equal(await teeth.locator('button').count(),0);
      assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),false);
      assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'false');
      assert.equal(await page.locator('#chart-operation-select').inputValue(),'crown','Removing teeth retains the procedure draft');
      assert.equal(await page.evaluate(()=>window.savedCharts.length),saves,'Removing a selection does not alter chart findings');
      if(viewport.width<768)assert.equal(await page.evaluate(()=>document.activeElement.dataset.toothCard),'30');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    await page.setViewportSize({width:320,height:568});
    const originalName=await page.evaluate(()=>{
      const operation=dentalOperations.find(item=>item.id==='crown'),name=operation.name;
      operation.name='Custom crown procedure with a very long clinical description';
      document.documentElement.style.setProperty('--lumin-app-scale','.85');document.documentElement.style.zoom='.85';updateAppViewportDimensions();
      setChartSelectionTargets(Array.from({length:32},(_,i)=>({tooth:String(i+1),slot:i+1,surfaces:[]})));
      updateSelectionUI();chooseClinicalActionsOperation('crown');
      return name;
    });
    assert.equal(await page.locator('#chart-actions-selected-teeth button').count(),32);
    for(const selector of ['.chart-actions-tooth','#chart-apply-operation-button']){
      const box=await page.locator(selector).first().boundingBox();
      assert.ok(box.y>=0&&box.y+box.height<=568,JSON.stringify({selector,box}));
      if(selector==='.chart-actions-tooth')assert.ok(box.width>=44&&box.height>=44,JSON.stringify(box));
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'All 32 teeth and a long procedure stay within the scaled mobile layout');
    await page.screenshot({path:path.join(screenshots,'palmer-selection-320-ar.png')});
    await page.evaluate(name=>{
      dentalOperations.find(item=>item.id==='crown').name=name;
      document.documentElement.style.removeProperty('zoom');document.documentElement.style.removeProperty('--lumin-app-scale');updateAppViewportDimensions();
      clearClinicalActionsSelection();
    },originalName);
  });
  await t.test('specialty icon menu supports keyboard selection and stays inside mobile and RTL bounds', async () => {
    for(const viewport of [{width:1440,height:900},{width:800,height:600},{width:390,height:844},{width:320,height:568}])for(const language of ['en','ar']){
      await page.setViewportSize(viewport);
      await page.evaluate(language=>{
        currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
        activeSelection=emptyChartSelection();resetClinicalActionsFilters();updateSelectionUI();toggleSelectedChartTooth('1',1);
      },language);
      const trigger=page.locator('#chart-actions-specialty-trigger'),menu=page.locator('#chart-actions-specialty-menu');
      await trigger.click();
      assert.equal(await trigger.getAttribute('aria-expanded'),'true');
      assert.equal(await menu.getAttribute('dir'),language==='ar'?'rtl':'ltr');
      assert.equal(await menu.locator('[role="option"] .dental-specialty-icon').count(),3);
      assert.match(await menu.locator('[data-clinical-specialty="endo"] img').getAttribute('src'),/specialties-3d\/dental-endodontics.webp/);
      assert.deepEqual(await menu.locator('img').evaluateAll(async images=>Promise.all(images.map(async img=>{img.loading='eager';await img.decode();return [img.naturalWidth,img.naturalHeight];}))),[[64,64],[64,64],[64,64]],'The menu loads the optimized generated assets');
      const box=await menu.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=viewport.width+1&&box.y>=0&&box.y+box.height<=viewport.height+1,JSON.stringify({viewport,language,box}));
      if(viewport.width<768){const sheet=await page.locator('#action-palette-card').boundingBox();assert.ok(box.y>=sheet.y&&box.y+box.height<=sheet.y+sheet.height+1,'The menu stays in the half-screen sheet');}
      const option=await menu.locator('[data-clinical-specialty="endo"]').boundingBox();
      assert.ok(option.height>=44,'Specialty choices are touch sized');
      if(viewport.width===1440||viewport.width===390)await page.screenshot({path:path.join(screenshots,`specialty-menu-${viewport.width}-${language}.png`)});
      await page.keyboard.press('End');await page.keyboard.press('Enter');
      assert.equal(await menu.isVisible(),false);
      assert.match(await trigger.textContent(),/Endo/);
      assert.match(await trigger.locator('img').getAttribute('src'),/dental-endodontics.webp/);
      assert.equal(await page.locator('[data-clinical-operation]').count(),2,'The illustrated menu filters procedures');
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1'],'Filtering preserves selected teeth');
      assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'true','Filtering keeps Clinical Actions open');
      await trigger.press('ArrowDown');
      await page.keyboard.press('Escape');
      assert.equal(await menu.isVisible(),false);
      assert.equal(await page.locator('#chart-actions-toggle').getAttribute('aria-expanded'),'true','Escape closes the specialty menu first');
      await trigger.click();
      await menu.locator('[data-clinical-specialty=""]').click();
      assert.equal(await page.locator('[data-clinical-operation]').count(),4);
      await trigger.click();
      await page.evaluate(()=>setClinicalActionsPanelOpen(false));
      assert.equal(await menu.isVisible(),false,'Closing the sheet removes the portal menu');
    }
  });
  await t.test('mobile half-screen sheet supports multiple teeth and native swipe dismissal without a floating bar', async st => {
    const touch=await page.context().newCDPSession(page);
    st.after(()=>touch.detach());
    await touch.send('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'});
    await page.evaluate(()=>{
      activePatientId='patient-1';
      dentalOperations.push(...Array.from({length:40},(_,i)=>({id:'extra-'+i,name:'Additional procedure '+i,specialtyId:'endo',active:true,actionScope:'tooth',code:'extra-'+i,price:100,steps:[]})));
    });
    const swipe=async(selector,dx,dy,cancel=false)=>{
      const box=await page.locator(selector).boundingBox();
      const x=box.x+(selector==='.chart-actions-content'?2:box.width/2),y=box.y+Math.min(10,box.height/2);
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let step=1;step<=4;step++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*step/4,y:y+dy*step/4}]});
      const transform=await page.locator('#action-palette-card').evaluate(node=>getComputedStyle(node).transform);
      await touch.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
      return transform;
    };
    for(const viewport of [{width:390,height:844},{width:320,height:568},{width:844,height:390}])for(const language of ['en','ar']){
      await page.setViewportSize(viewport);
      await page.evaluate(language=>{
        currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
        activeSelection=emptyChartSelection();resetClinicalActionsFilters();updateSelectionUI();updateAppViewportDimensions();
      },language);
      const panel=page.locator('#action-palette-card');
      assert.equal(await panel.isVisible(),false);
      await page.locator('#tooth-card-1').evaluate(node=>node.scrollIntoView({block:'start'}));
      await page.locator('#tooth-card-1').click({position:{x:10,y:10}});
      assert.equal(await panel.isVisible(),true);
      const box=await panel.boundingBox();
      const expectedHeight=viewport.height<=500?Math.min(viewport.height*.9,280):viewport.height*.6;
      assert.ok(Math.abs(box.height-expectedHeight)<2,JSON.stringify({viewport,language,box}));
      assert.ok(Math.abs(box.y-(viewport.height-expectedHeight))<2);
      assert.equal(await page.locator('.chart-clinical-column').evaluate(node=>node.inert),false,'The upper chart stays interactive for multiple selection');
      await page.locator('#tooth-card-2').click({position:{x:10,y:10}});
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1','2']);
      await page.evaluate(()=>chooseClinicalActionsOperation('root-canal'));
      const content=page.locator('.chart-actions-content');
      await content.evaluate(node=>node.scrollTop=100);
      assert.ok(await content.evaluate(node=>node.scrollTop)>0,'Procedures scroll inside the half-screen sheet');
      await swipe('.chart-actions-content',0,65);
      assert.equal(await page.evaluate(()=>clinicalActionsPanel.open),true,'A list scrolled away from the top never dismisses');
      await content.evaluate(node=>node.scrollTop=0);
      await swipe('.chart-actions-content',0,-60);
      assert.equal(await page.evaluate(()=>clinicalActionsPanel.open),true,'Upward scrolling does not dismiss');
      await swipe('.chart-actions-sheet-handle',0,20);
      assert.equal(await page.evaluate(()=>clinicalActionsPanel.open),true,'Short pulls return the sheet');
      await swipe('.chart-actions-sheet-handle',65,10);
      assert.equal(await page.evaluate(()=>clinicalActionsPanel.open),true,'Horizontal swipes do not dismiss');
      await swipe('.chart-actions-sheet-handle',0,100,true);
      assert.equal(await page.evaluate(()=>clinicalActionsPanel.open),true,'Cancelled touches do not dismiss');
      const apply=await page.locator('#chart-apply-operation-button').boundingBox();
      assert.ok(apply.width>=44&&apply.height>=44&&apply.y>=box.y&&apply.y+apply.height<=viewport.height+1,JSON.stringify({viewport,language,apply}));
      if(viewport.width===390||viewport.width===844)await page.screenshot({path:path.join(screenshots,`mobile-half-sheet-${viewport.width}-${language}.png`)});
      assert.notEqual(await swipe('.chart-actions-sheet-handle',0,140),'none','The sheet follows a downward pull');
      assert.equal(await panel.isVisible(),false,'Swiping down removes the entire panel');
      await page.evaluate(()=>updateSelectionUI());
      assert.equal(await panel.isVisible(),false,'A refresh does not reopen a dismissed sheet');
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1','2']);
      assert.equal(await page.locator('#chart-operation-select').inputValue(),'root-canal','Dismissal retains the procedure draft');
      await page.locator('#tooth-card-3').click({position:{x:10,y:10}});
      assert.equal(await panel.isVisible(),true,'Selecting another tooth reopens the sheet');
      await page.locator('#chart-apply-operation-button').click();
      assert.equal(await panel.isVisible(),false,'Apply removes the panel without a floating bar');
      assert.deepEqual(await page.evaluate(()=>chartSelectionTargets()),[],'Mobile Apply clears all selected teeth');
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.toothCard),'3','Focus returns to the applied tooth without selecting it');
    }
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>{
      document.documentElement.style.zoom='.85';updateAppViewportDimensions();
      activeSelection=emptyChartSelection();updateSelectionUI();toggleSelectedChartTooth('1',1);
    });
    assert.ok(Math.abs((await page.locator('#action-palette-card').boundingBox()).height-844*.6)<2,'The sheet stays at 60% of the visible viewport with app scaling');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#action-palette-card').isVisible(),false);
    await page.evaluate(()=>{document.documentElement.style.removeProperty('zoom');updateAppViewportDimensions();});
  });
  await t.test('swipe release continues downward until the clinical sheet leaves the viewport', async st => {
    const touch=await page.context().newCDPSession(page);
    st.after(()=>touch.detach());
    await page.emulateMedia({reducedMotion:'no-preference'});
    st.after(()=>page.emulateMedia({reducedMotion:'reduce'}));
    const panel=page.locator('#action-palette-card');
    const dismiss=async()=>{
      const handle=await page.locator('.chart-actions-sheet-handle').boundingBox();
      const x=handle.x+handle.width/2,y=handle.y+10;
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let step=1;step<=5;step++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+140*step/5}]});
      const releasedY=(await panel.boundingBox()).y;
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      return releasedY;
    };
    for(const [width,language,scale] of [[390,'en',1],[320,'ar',.85]]) {
      await page.setViewportSize({width,height:844});
      await page.evaluate(({language,scale})=>{
        currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
        document.documentElement.style.zoom=String(scale);updateAppViewportDimensions();setClinicalActionsPanelOpen(true);
      },{language,scale});
      const releasedY=await dismiss();
      const frames=await page.evaluate(()=>{
        const exit=clinicalActionsSheetExit;
        if(!exit)return null;
        exit.animation.pause();exit.animation.currentTime=0;
        const start=exit.panel.getBoundingClientRect().top;
        exit.animation.currentTime=130;
        const middle=exit.panel.getBoundingClientRect().top;
        const retained=clinicalActionsPanel.open&&exit.panel.inert;
        exit.animation.currentTime=260;
        const end=exit.panel.getBoundingClientRect().top;
        exit.animation.finish();return {start,middle,end,retained};
      });
      assert.ok(frames,'release starts a downward exit');
      assert.ok(Math.abs(frames.start-releasedY)<2,'the sheet does not jump back on release: '+JSON.stringify({releasedY,frames}));
      assert.ok(frames.middle>frames.start&&frames.end>=844,'the sheet moves below the viewport: '+JSON.stringify(frames));
      assert.equal(frames.retained,true,'the sheet stays rendered and its actions are blocked until exit completes');
      await panel.waitFor({state:'hidden'});
      await page.evaluate(()=>setClinicalActionsPanelOpen(true));
      await dismiss();
      assert.equal(await page.evaluate(()=>{
        const animation=clinicalActionsSheetExit.animation;
        setClinicalActionsPanelOpen(true);return animation.playState;
      }),'idle','reopening cancels the old animation');
      assert.equal(await panel.isVisible(),true);
      await page.evaluate(()=>setClinicalActionsPanelOpen(false));
    }
    await page.evaluate(()=>{document.documentElement.style.removeProperty('zoom');updateAppViewportDimensions();});
  });
  await t.test('catalog, pricing and previews share the standard assets, including saved legacy choices', async () => {
    await page.addScriptTag({content: `
      let selectedAdminDentalSpecialtyId='', pricesPageLanguage='en', selectedPricesCategory='all';
      function hasPageAccess(){return true;}
      function applySavedPricesSpecialtiesOrder(){}
      function initPricesCategoryDrag(){}
      function updateDentalOperationCodePreview(){}
      function renderDentalVisualPresetOptions(){}
      function dentalTranslate(value){return value;}
      ${['renderDentalSpecialtyIconOptions','updateDentalSpecialtyIconPreview','renderAdminDentalCustomization','renderPricesCategoryTabs'].map(source).join('\n')}
    `});
    await page.evaluate(() => {
      const fixture=document.createElement('section');
      fixture.id='standard-icons-fixture';
      fixture.style.cssText='padding:24px;background:#fff;max-width:100%;overflow:hidden';
      fixture.innerHTML='<h3>Standard dental icons</h3><div id="prices-category-tabs" style="display:flex;overflow-x:auto"></div><div id="admin-dental-specialties-list" style="display:flex;overflow-x:auto"></div><div id="admin-dental-selected-specialty"></div><div id="admin-dental-selected-count"></div><div id="admin-dental-operations-list"></div><select id="admin-operation-specialty" hidden></select><select id="admin-specialty-icon" hidden></select><input id="admin-specialty-accent-color" type="color" value="#2563eb" hidden><div id="admin-specialty-icon-preview" style="display:flex;align-items:center;gap:16px;padding:16px"></div>';
      document.body.append(fixture);
      dentalOperations=[];
      dentalSpecialties=SPECIALTY_ICON_OPTIONS.map((option,index)=>({id:'standard-'+index,name:option.label,iconName:option.value==='dental-pediatric'?'baby':option.value,accentColor:'#2563eb',active:true,sortOrder:index}));
    });
    const expected=JSON.parse(fs.readFileSync(path.join(root,'assets/specialties-3d/generation.json'),'utf8')).icons.map(icon=>'assets/specialties-3d/'+icon.file+'?v=2');
    for(const viewport of [{width:1440,height:900},{width:390,height:844}])for(const language of ['en','ar']){
      await page.setViewportSize(viewport);
      await page.evaluate(language=>{
        currentUiLanguage=pricesPageLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
        renderAdminDentalCustomization();renderPricesCategoryTabs();renderDentalSpecialtyIconOptions('baby');
      },language);
      const catalog=page.locator('#admin-dental-specialties-list .dental-specialty-icon');
      const pricing=page.locator('#prices-category-tabs .dental-specialty-icon');
      assert.deepEqual(await catalog.evaluateAll(images=>images.map(img=>img.getAttribute('src'))),expected);
      assert.deepEqual(await pricing.evaluateAll(images=>images.map(img=>img.getAttribute('src'))),expected);
      assert.equal(await page.locator('#admin-specialty-icon').inputValue(),'dental-pediatric','Saved legacy choices map to the matching standard asset');
      const preview=page.locator('#admin-specialty-icon-preview img');
      assert.match(await preview.getAttribute('src'),/dental-pediatric.webp/);
      assert.equal((await preview.boundingBox()).width,48);
      assert.deepEqual(await catalog.evaluateAll(async images=>Promise.all(images.map(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight];}))),expected.map(()=>[64,64]));
      assert.deepEqual(await pricing.evaluateAll(async images=>Promise.all(images.map(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight];}))),expected.map(()=>[64,64]));
      const original=await preview.getAttribute('src');
      await page.evaluate(()=>{document.getElementById('admin-specialty-accent-color').value='#e11d48';updateDentalSpecialtyIconPreview();});
      assert.equal(await preview.getAttribute('src'),original,'Accent colors do not alter the standard artwork');
      assert.equal(await page.locator('#standard-icons-fixture .dental-specialty-mark').count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Standard icons fit narrow RTL and LTR screens');
      await page.locator('#standard-icons-fixture').screenshot({path:path.join(screenshots,`standard-icons-${viewport.width}-${language}.png`)});
    }
  });
  await t.test('tablet search keeps a scrollable result list above iPad and Android keyboards', async st => {
    const touch=await page.context().newCDPSession(page);st.after(()=>touch.detach());
    const originalAgent=await page.evaluate(()=>navigator.userAgent);
    await page.evaluate(()=>{
      window.tabletOriginalViewport=window.visualViewport;
      activePatientId='patient-1';
      dentalSpecialties=[{id:'endo',name:'Endo',iconName:'dental-endodontics',active:true}];
      dentalOperations=[{id:'root-canal',name:'Root canal',specialtyId:'endo',active:true,actionScope:'tooth',code:'root-canal',price:1200,steps:[]},
        ...Array.from({length:40},(_,index)=>({id:'extra-'+index,name:'Additional procedure '+index,specialtyId:'endo',active:true,actionScope:'tooth',code:'extra-'+index,price:100,steps:[]}))];
      const viewport=Object.assign(new EventTarget(),{width:834,height:1112,offsetTop:0,offsetLeft:0});
      Object.defineProperty(window,'visualViewport',{configurable:true,value:viewport});
      viewport.addEventListener('resize',updateAppViewportDimensions);viewport.addEventListener('scroll',updateAppViewportDimensions);
    });
    const cases=[{width:834,height:1112,keyboardHeight:600,ipad:true},{width:1194,height:834,keyboardHeight:400,ipad:true},{width:1280,height:800,keyboardHeight:360,ipad:false}];
    try {
      for(const viewport of cases) {
        await touch.send('Network.setUserAgentOverride',{userAgent:viewport.ipad?'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1':'Mozilla/5.0 (Linux; Android 14; SM-X610) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'});
        for(const language of ['en','ar'])for(const scale of [.85,1,1.25])for(const shrinkLayout of [false,true]) {
          await page.setViewportSize({width:viewport.width,height:viewport.height});
          await page.evaluate(({viewport,language,scale})=>{
            document.activeElement.blur();Object.assign(window.visualViewport,{width:viewport.width,height:viewport.height,offsetTop:0});
            currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
            document.documentElement.style.zoom=String(scale);document.documentElement.style.setProperty('--lumin-app-scale',String(scale));
            activeSelection=emptyChartSelection();resetClinicalActionsFilters();updateSelectionUI();toggleSelectedChartTooth('1',1);chooseClinicalActionsOperation('root-canal');
            updateAppViewportDimensions();window.scrollTo(0,0);
          },{viewport,language,scale});
          const panel=page.locator('#action-palette-card'),search=page.locator('#chart-actions-search'),results=page.locator('#chart-actions-operations');
          await search.focus();assert.equal(await page.evaluate(()=>clinicalActionsSearchViewport.active),false,'A hardware keyboard or focus alone keeps the normal rail');
          await search.fill('Additional');
          assert.ok(await results.locator('[data-clinical-operation]').count()>=30);
          const saves=await page.evaluate(()=>window.savedCharts.length);
          if(shrinkLayout)await page.setViewportSize({width:viewport.width,height:viewport.keyboardHeight});
          for(const offset of [0,24]) {
            await page.evaluate(({height,offset})=>{Object.assign(window.visualViewport,{height,offsetTop:offset});window.visualViewport.dispatchEvent(new Event('resize'));window.visualViewport.dispatchEvent(new Event('scroll'));},{height:viewport.keyboardHeight,offset});
            await page.waitForFunction(()=>clinicalActionsSearchViewport.active);
            await page.waitForFunction(offset=>document.getElementById('action-palette-card').getBoundingClientRect().top+document.querySelector('.chart-actions-header').getBoundingClientRect().height>=offset,offset);
            const searchBox=await search.boundingBox(),listBox=await results.boundingBox();
            assert.ok(searchBox.y>=offset&&searchBox.y+searchBox.height<offset+viewport.keyboardHeight,'Search stays above the keyboard: '+JSON.stringify({viewport,scale,shrinkLayout,searchBox}));
            assert.ok(listBox.y>=searchBox.y+searchBox.height&&listBox.height>=128,'At least two complete result rows remain visible: '+JSON.stringify({viewport,scale,listBox}));
            assert.ok(listBox.y+listBox.height<=offset+viewport.keyboardHeight+1,'Results end above the keyboard');
            assert.ok(await results.evaluate(node=>node.scrollHeight>node.clientHeight),'All matching procedures remain scrollable');
            await results.evaluate(node=>{node.scrollTop=node.scrollHeight;});assert.ok(await results.evaluate(node=>node.scrollTop)>0);await results.evaluate(node=>{node.scrollTop=0;});
            assert.equal(await search.evaluate(node=>node===document.activeElement),true,'Viewport changes retain typing focus');
            assert.equal(await page.locator('#app-header').evaluate(node=>getComputedStyle(node).visibility),'hidden','Upper frozen chrome moves out of the search area');
            const footer=await panel.locator('footer').boundingBox();assert.ok(footer.y>=offset+viewport.keyboardHeight-12,'Lower controls move below the search viewport');
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
          }
          if(scale===1&&!shrinkLayout)await page.screenshot({path:path.join(screenshots,`tablet-keyboard-search-${viewport.width}-${language}.png`)});
          await results.locator('[data-clinical-operation]').first().click();
          assert.equal(await page.locator('#chart-operation-select').inputValue(),'extra-0','A result is selected with one press while the keyboard is open');
          await page.waitForFunction(()=>!clinicalActionsSearchViewport.active);
          await page.setViewportSize({width:viewport.width,height:viewport.height});
          await page.evaluate(viewport=>{Object.assign(window.visualViewport,{height:viewport.height,offsetTop:0});window.visualViewport.dispatchEvent(new Event('resize'));},viewport);
          assert.equal(await page.locator('#app-header').evaluate(node=>getComputedStyle(node).visibility),'visible');
          assert.equal(await search.inputValue(),'Additional');assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1']);
          assert.equal(await page.evaluate(()=>window.savedCharts.length),saves,'Keyboard search never applies a procedure automatically');
        }
      }
    } finally {
      await touch.send('Network.setUserAgentOverride',{userAgent:originalAgent});
      await page.setViewportSize({width:834,height:1112});
      await page.evaluate(()=>{document.activeElement.blur();Object.defineProperty(window,'visualViewport',{configurable:true,value:window.tabletOriginalViewport});document.documentElement.style.removeProperty('zoom');document.documentElement.style.removeProperty('--lumin-app-scale');updateAppViewportDimensions();updateClinicalActionsSearchViewport();});
    }
  });
  await t.test('mobile search fills the keyboard viewport, retains procedure selection and dismisses only on explicit actions', async st => {
    const touch=await page.context().newCDPSession(page);
    st.after(()=>touch.detach());
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(() => {
      dentalSpecialties=[{id:'endo',name:'Endo',iconName:'dental-endodontics',active:true}];
      dentalOperations=[{id:'root-canal',name:'Root canal',specialtyId:'endo',active:true,actionScope:'tooth',code:'root-canal',price:1200,steps:[]}];
      renderClinicalActionSelectors();
      window.clinicalOriginalViewport = window.visualViewport;
      const viewport = Object.assign(new EventTarget(), {width:390,height:844,offsetTop:0,offsetLeft:0});
      Object.defineProperty(window, 'visualViewport', {configurable:true,value:viewport});
      viewport.addEventListener('resize', updateAppViewportDimensions);
      viewport.addEventListener('scroll', updateAppViewportDimensions);
      const source=document.createElement('nav');source.hidden=true;document.body.appendChild(source);
      window.clinicalKeyboardNavigation=LuminMobileNav.create({
        source,shell:document.getElementById('view-chart'),getLanguage:()=>currentUiLanguage,
        onLayout:()=>{},onQuickCreate:()=>{},closeQuickCreate:()=>{}
      });
    });
    try {
      for(const viewport of [{width:390,height:844,keyboardHeight:480},{width:320,height:568,keyboardHeight:340}]) {
        await page.setViewportSize({width:viewport.width,height:viewport.height});
        for(const language of ['en','ar'])for(const scale of [.85,1,1.25])for(const shrinkLayout of [false,true]) {
          await page.setViewportSize({width:viewport.width,height:viewport.height});
          await page.evaluate(({viewport,language,scale})=>{
            document.activeElement.blur();
            Object.assign(window.visualViewport,{width:viewport.width,height:viewport.height,offsetTop:0});
            document.documentElement.style.zoom=String(scale);
            document.documentElement.style.setProperty('--lumin-app-scale',String(scale));
            currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
            activeSelection=emptyChartSelection();resetClinicalActionsFilters();updateSelectionUI();toggleSelectedChartTooth('1',1);
            chooseClinicalActionsOperation('root-canal');
            window.visualViewport.dispatchEvent(new Event('resize'));
            clinicalKeyboardNavigation.refresh();
          },{viewport,language,scale});
          const panel=page.locator('#action-palette-card'),search=page.locator('#chart-actions-search');
          const half=(await panel.boundingBox()).height;
          assert.ok(Math.abs(half-viewport.height*.6)<2,'Selection starts with a 60% sheet');
          await search.focus();
          assert.ok(Math.abs((await panel.boundingBox()).height-half)<2,'Focus alone never expands the sheet');
          await search.fill('root');
          assert.equal(await page.locator('[data-clinical-operation]').count(),1,'Search retains matching procedures');
          assert.equal(await page.locator('#chart-apply-operation-button').isEnabled(),true,'The selected procedure can still be applied');
          if(shrinkLayout)await page.setViewportSize({width:viewport.width,height:viewport.keyboardHeight});
          await page.evaluate(viewport=>{
            Object.assign(window.visualViewport,{height:viewport.keyboardHeight,offsetTop:0});
            window.visualViewport.dispatchEvent(new Event('resize'));
          },viewport);
          await page.waitForFunction(()=>document.body.classList.contains('lumin-mobile-keyboard-open'));
          for(const offsetTop of [0,24]) {
            if(shrinkLayout)await page.setViewportSize({width:viewport.width,height:viewport.keyboardHeight+offsetTop});
            await page.evaluate(offset=>{
              window.visualViewport.offsetTop=offset;
              window.visualViewport.dispatchEvent(new Event('scroll'));
            },offsetTop);
            const box=await panel.boundingBox();
            assert.ok(box.height>=viewport.keyboardHeight-2,JSON.stringify({viewport,language,scale,shrinkLayout,box}));
            assert.ok(box.y<=offsetTop+2,'The maximized sheet extends from the top behind the keyboard: '+JSON.stringify({viewport,scale,shrinkLayout,offsetTop,box}));
            const contentBox=await page.locator('.chart-actions-content').boundingBox();
            assert.ok(contentBox.y+contentBox.height<=offsetTop+viewport.keyboardHeight+2,'Interactive content stays strictly above the keyboard');
            const searchBounds=await search.boundingBox();
            assert.ok(searchBounds.y>=box.y&&searchBounds.y+searchBounds.height<=offsetTop+viewport.keyboardHeight+2,'Search stays above the keyboard');
            assert.equal(await page.locator('.chart-actions-footer').isVisible(),false,'Footer hides while mobile keyboard is active');
            assert.ok(await page.locator('.chart-actions-content').evaluate(node=>node.clientHeight)>0,'Procedures retain an internal scrolling area');
            assert.equal(await search.evaluate(node=>node===document.activeElement),true,'Resizing preserves search focus');
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
          }
          if(viewport.width===390&&scale===1&&!shrinkLayout)await page.screenshot({path:path.join(screenshots,`mobile-keyboard-sheet-${language}.png`)});
          await page.setViewportSize({width:viewport.width,height:viewport.height});
          await page.evaluate(viewport=>{
            Object.assign(window.visualViewport,{height:viewport.height,offsetTop:0});
            window.visualViewport.dispatchEvent(new Event('resize'));
          },viewport);
          await page.waitForFunction(()=>!document.body.classList.contains('lumin-mobile-keyboard-open'));
          const restored=await panel.boundingBox();
          assert.ok(Math.abs(restored.height-half)<2&&Math.abs(restored.y-viewport.height/2)<2,'Keyboard dismissal restores half height even while search retains focus');
          assert.equal(await search.inputValue(),'root','Keyboard dismissal retains the search');
          assert.deepEqual(await page.evaluate(()=>chartSelectionTargets().map(target=>target.tooth)),['1']);
          assert.equal(await page.locator('#chart-operation-select').inputValue(),'root-canal','Resizing retains the procedure draft');
          const beforeChoice=await page.evaluate(()=>{
            document.getElementById('chart-operation-select').value='';updateClinicalOperationPreview();
            return window.savedCharts.length;
          });
          await search.focus();
          if(shrinkLayout)await page.setViewportSize({width:viewport.width,height:viewport.keyboardHeight});
          await page.evaluate(viewport=>{
            window.visualViewport.height=viewport.keyboardHeight;
            window.visualViewport.dispatchEvent(new Event('resize'));
          },viewport);
          await page.waitForFunction(()=>document.body.classList.contains('lumin-mobile-keyboard-open'));
          const procedure=page.locator('[data-clinical-operation="root-canal"]');
          await procedure.scrollIntoViewIfNeeded();
          const choice=await procedure.boundingBox();
          const x=choice.x+choice.width/2,y=choice.y+choice.height/2;
          if(shrinkLayout) {
            await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
            await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
          } else {
            await page.mouse.move(x,y);await page.mouse.down();await page.mouse.up();
          }
          await page.waitForFunction(()=>document.getElementById('chart-operation-select').value==='root-canal',null,{timeout:2000});
          assert.equal(await page.locator('#chart-operation-select').inputValue(),'root-canal','Tapping a search result selects it while the keyboard is open: '+JSON.stringify({viewport,language,scale,shrinkLayout}));
          assert.equal(await panel.isVisible(),true,'Selecting a procedure never dismisses the panel');
          assert.equal(await page.evaluate(()=>window.savedCharts.length),beforeChoice,'Choosing a result never applies it');
          await page.setViewportSize({width:viewport.width,height:viewport.height});
          await page.evaluate(viewport=>{
            window.visualViewport.height=viewport.height;
            window.visualViewport.dispatchEvent(new Event('resize'));
          },viewport);
          assert.equal(await panel.isVisible(),true,'The panel stays open after keyboard dismissal');
          assert.ok(Math.abs((await panel.boundingBox()).height-half)<2,'The chosen procedure returns to a half-screen panel');
          if(scale===1) {
            if(shrinkLayout) {
              await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:4,y:4}]});
              await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
              assert.equal(await panel.isVisible(),false,'An actual outside tap dismisses the panel');
              assert.equal(await page.evaluate(()=>window.savedCharts.length),beforeChoice,'Outside dismissal never applies the draft');
            } else {
              await page.locator('#chart-apply-operation-button').click();
              assert.equal(await panel.isVisible(),false,'Apply dismisses the panel');
              assert.equal(await page.evaluate(()=>window.savedCharts.length),beforeChoice+1,'Only Apply writes the chosen procedure');
            }
          }
        }
      }
    } finally {
      await page.setViewportSize({width:390,height:844});
      await page.evaluate(()=>{
        document.activeElement.blur();
        Object.defineProperty(window,'visualViewport',{configurable:true,value:window.clinicalOriginalViewport});
        document.documentElement.style.removeProperty('zoom');document.documentElement.style.removeProperty('--lumin-app-scale');
        updateAppViewportDimensions();clinicalKeyboardNavigation.refresh();
      });
    }
  });
  await t.test('mobile floating circular button and 5 most-used operations bar work across devices', async () => {
    const pill = page.locator('#chart-whole-mouth-pill');
    const panel = page.locator('#action-palette-card');
    const mostUsed = page.locator('#chart-actions-most-used');
    const search = page.locator('#chart-actions-search');
    await page.evaluate(()=>{
      window.localStorage?.removeItem('lumin_clinical_actions_usage_v1');
      for (const k of Object.keys(clinicalActionsUsageSession)) delete clinicalActionsUsageSession[k];
      dentalSpecialties=[
        {id:'restoration',name:'Restoration',iconName:'dental-restorative',active:true},
        {id:'endo',name:'Endo',iconName:'dental-endodontics',active:true}
      ];
      dentalOperations=[
        {id:'composite',name:'Composite filling',specialtyId:'restoration',active:true,actionScope:'surface',code:'composite',price:500,steps:[]},
        {id:'crown',name:'Crown',specialtyId:'restoration',active:true,actionScope:'tooth',code:'crown',price:1500,steps:[]},
        {id:'root-canal',name:'Root canal',specialtyId:'endo',active:true,actionScope:'tooth',code:'root-canal',price:1200,steps:[]},
        {id:'scaling',name:'Scaling',specialtyId:'restoration',active:true,actionScope:'mouth',code:'scaling',price:600,steps:[]},
        {id:'whitening',name:'Whitening',specialtyId:'restoration',active:true,actionScope:'mouth',code:'whitening',price:2000,steps:[]},
        {id:'mouth',name:'Whole-mouth examination',specialtyId:'endo',active:true,actionScope:'mouth',code:'mouth',price:200,steps:[]}
      ];
      patients[0].chartState = {
        _meta: { mouthOperations: [{code:'mouth'},{code:'mouth'},{code:'mouth'},{code:'scaling'},{code:'scaling'}] },
        '1': { wholeOperations: [{code:'root-canal'},{code:'root-canal'},{code:'root-canal'},{code:'root-canal'}], surfaces: { center: [{code:'composite'}] } }
      };
      renderClinicalActionSelectors();
    });

    // Desktop: circular button hidden; 5 most-used operations visible under search bar and hides while typing
    await page.setViewportSize({width:1440,height:900});
    await page.evaluate(()=>{resetClinicalActionsFilters();activeSelection=emptyChartSelection();updateSelectionUI();setClinicalActionsPanelOpen(true);syncClinicalActionsPanel();});
    assert.equal(await pill.isVisible(),false,'Floating circular button stays hidden on desktop');
    assert.equal(await mostUsed.isVisible(),true,'Most-used bar is visible on desktop when search is empty');
    const desktopChips = await page.locator('[data-clinical-most-used-operation]').evaluateAll(nodes=>nodes.map(n=>n.dataset.clinicalMostUsedOperation));
    assert.equal(desktopChips.length, 5, 'Caps quick bar at 5 most-used operations');
    assert.equal(desktopChips[0], 'root-canal', 'Most frequently used operation appears first');
    assert.equal(desktopChips[1], 'mouth', 'Second most frequently used operation appears second');
    await page.locator('[data-clinical-most-used-operation="root-canal"]').click();
    assert.equal(await page.locator('#chart-operation-select').inputValue(), 'root-canal', 'Clicking a most-used chip selects that operation');
    await search.fill('c');
    assert.equal(await mostUsed.isVisible(),false,'Most-used bar disappears immediately when writing in the search bar');
    await search.fill('');
    assert.equal(await mostUsed.isVisible(),true,'Most-used bar reappears when the search bar is cleared');
    await page.evaluate(()=>{setClinicalActionsPanelOpen(false);});

    // Phone: circular translucent icon-only button visible in EN & AR, expands -> filters -> applies -> minimizes with bounce
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'no-preference'});
    try {
      for (const language of ['en','ar']) {
        await page.evaluate(language=>{
          currentUiLanguage=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
          activeSelection=emptyChartSelection();updateSelectionUI();
        }, language);
        assert.equal(await pill.isVisible(),true,`Circular action button is visible on phone (${language})`);
        const pillBox = await pill.boundingBox();
        assert.ok(pillBox && pillBox.height >= 44 && Math.abs(pillBox.width - pillBox.height) <= 1, `Button is circular and >=44px (${language})`);
        if (language === 'ar') {
          assert.ok(pillBox.x < 195, 'In RTL, inset-inline-end places the button on the left side');
        } else {
          assert.ok(pillBox.x + pillBox.width > 195, 'In LTR, inset-inline-end places the button on the right side');
        }
      }

      await page.evaluate(()=>{
        currentUiLanguage='en';document.documentElement.dir='ltr';
        activeSelection=emptyChartSelection();updateSelectionUI();
      });
      await pill.click();
      await page.waitForFunction(()=>clinicalActionsPanel.open && document.getElementById('chart-whole-mouth-pill').hidden, null, {timeout:2000});
      assert.equal(await panel.isVisible(),true,'Tapping the circular button opens Clinical Actions without selecting a tooth');
      assert.equal(await page.locator('#chart-actions-title').textContent(),'Whole mouth');
      const visibleOps = await page.locator('#chart-actions-operations [data-clinical-operation]').evaluateAll(nodes=>nodes.map(n=>n.dataset.clinicalOperation));
      assert.deepEqual(visibleOps,['scaling','whitening','mouth'],'Whole-mouth mode filters the list to mouth-scoped procedures only');
      assert.equal(await mostUsed.isVisible(),true,'Most-used bar is visible on mobile before typing');
      await search.fill('m');
      assert.equal(await mostUsed.isVisible(),false,'Most-used bar hides on mobile when typing in search');
      await search.fill('');
      assert.equal(await mostUsed.isVisible(),true,'Most-used bar returns on mobile when search is cleared');

      const beforeMouthCount = await page.evaluate(()=>chartMouthFindings(getActivePatient()).length);
      await page.locator('[data-clinical-most-used-operation="mouth"]').click();
      assert.equal(await page.locator('#chart-apply-operation-button').isDisabled(),false,'Whole-mouth procedure selected from most-used chip can be applied without tooth selection');
      await page.locator('#chart-apply-operation-button').click();

      await page.waitForFunction(()=>!clinicalActionsPanel.open && !document.getElementById('chart-whole-mouth-pill').hidden, null, {timeout:2000});
      assert.equal(await page.evaluate(()=>chartMouthFindings(getActivePatient()).length), beforeMouthCount + 1, 'Applying whole-mouth procedure saves a mouth finding');
      assert.equal(await pill.evaluate(el=>el.classList.contains('is-applied-flash')), true, 'Circular button flashes applied confirmation after minimize bounce');

      await page.locator('#tooth-card-1').click();
      assert.equal(await panel.isVisible(),true);
      assert.equal(await page.locator('#chart-actions-title').textContent(),'Clinical actions');
      const allOps = await page.locator('#chart-actions-operations [data-clinical-operation]').evaluateAll(nodes=>nodes.map(n=>n.dataset.clinicalOperation));
      assert.ok(allOps.includes('composite') && allOps.includes('mouth'), 'Tooth selection restores full procedure list');
      await page.evaluate(()=>{activeSelection=emptyChartSelection();updateSelectionUI();});
    } finally {
      await page.emulateMedia({reducedMotion:'reduce'});
    }
  });
  assert.deepEqual(await page.evaluate(()=>window.alerts),[]);
  assert.deepEqual(errors,[]);
});
