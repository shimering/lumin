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
const chart = html.slice(chartStart, html.indexOf('    </section>', chartStart) + 14).replace('class="hidden space-y-6"', 'class="space-y-6"');
const modals = html.slice(html.indexOf('  <div id="patient-media-upload-modal"'), html.indexOf('  <!-- Modal: Change Media Category'));
const dictionaryStart = html.indexOf('    const ARABIC_UI_TEXT = Object.freeze(');
const dictionary = html.slice(dictionaryStart, html.indexOf('\n    });', dictionaryStart) + 8);
const helpers = [
  'isPrimaryToothId', 'palmerPositionForSlot', 'palmerQuadrantForSlot', 'palmerQuadrantLabel', 'palmerNotationSVG',
  'patientMediaToothLabel', 'patientMediaDisplayName', 'patientMediaFileUrl', 'readPatientMediaDetails', 'persistPatientMediaDetails',
  'showPatientMediaUploadError', 'openPatientMediaUploadModal', 'closePatientMediaUploadModal', 'setupMediaDropzoneEvents',
  'openPatientMediaFilePicker', 'handleMediaFileSelected', 'addPatientMediaUploadFiles', 'removePatientMediaUploadFile', 'renderPatientMediaUploadQueue',
  'handlePatientMediaUploadSubmit', 'uploadPatientMediaFile',
  'createPatientMediaClipboardFile', 'pastePatientMediaFromClipboard',
  'isUiTranslationExcluded', 'arabicUiPhrase', 'translateUiTextNode', 'translateUiAttribute', 'translateUiTree',
].map(source).join('\n');

test('chart X-ray filters prefill uploads, allow multiple teeth, and save without leaving the chart', { skip: !chromium && 'Playwright is not available' }, async t => {
  const fixture = head + '<body><main id="app-main">' + chart + '</main>' + modals + '</body></html>';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end(fixture); return; }
    const target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', target.endsWith('.css') ? 'text/css' : 'application/javascript');
    res.end(fs.readFileSync(target));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ headless: true, channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/thumbnail/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="240"><rect width="300" height="240" fill="#334155"/></svg>' }));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.addScriptTag({path:path.join(root,'lumin-dates.js')});
  await page.addScriptTag({ url: `http://127.0.0.1:${server.address().port}/vendor/lucide.min.js` });
  await page.addScriptTag({ content: `
    let currentUiLanguage='en', activePatientId='patient-1', activeWorkspacePatientId='patient-1', activePatientMediaPatientId='patient-1';
    const patientMediaUploadQueue=[];
    let patientMediaPreviewUrl='', patientMediaUploadContext=null;
    let currentPatientMediaFiles=[], patientMediaDetailsError=false, canReadPatients=true, failDetails=false;
    let failUploadName='', failDetailsName='';
    const patientMediaClipboardExtensions={'image/png':'png'};
    const PRIMARY_TOOTH_BY_SLOT={4:'A',5:'B',6:'C',7:'D',8:'E',9:'F',10:'G',11:'H',12:'I',13:'J',20:'K',21:'L',22:'M',23:'N',24:'O',25:'P',26:'Q',27:'R',28:'S',29:'T'};
    const SLOT_BY_PRIMARY_TOOTH=Object.fromEntries(Object.entries(PRIMARY_TOOTH_BY_SLOT).map(([slot,id])=>[id,Number(slot)]));
    const uiTextSources=new WeakMap(), uiTextLastApplied=new WeakMap(), uiAttributeStates=new WeakMap();
    const TRANSLATABLE_ATTRIBUTES=['placeholder','title','aria-label'], PATIENTS_UI_AR={};
    function escapeHtml(value) { const node=document.createElement('span'); node.textContent=String(value); return node.innerHTML.replaceAll('"','&quot;'); }
    function hasPageAccess() { return canReadPatients; }
    function getKnownPatient(id) { return {id,name:id==='patient-1'?'Test patient':'Other patient'}; }
    async function ensureStorageMediaGrant(){}
    function storageMediaUrl(url){return url}
    function getStorageServerConfig() { return {url:location.origin,key:'test-key'}; }
    function patientWorkspaceId() { return activeWorkspacePatientId; }
    function openPatientWorkspace() { throw Error('Upload must stay on the chart'); }
    function renderPatientMedia() { window.galleryRefreshes++; }
    function openMediaLightbox() {}
    window.galleryRefreshes=0; window.uploads=[]; window.savedDetails=[]; window.mediaFiles=[];
    const db={from() { throw Error('Clinical metadata must use the local storage server'); }};
    window.XMLHttpRequest=class {
      upload={}; status=200;
      open() {} setRequestHeader() {}
      send(form) {
        const file=form.get('file');
        const category=form.get('category'), patientId=form.get('patientId'), filename='film-'+(window.uploads.length+1)+'.png';
        const relativePath=patientId+'/'+category+'/'+filename;
        window.uploads.push({category,patientId,relativePath,file:file ? {name:file.name,size:file.size,type:file.type} : null});
        if (file.name === failUploadName) {
          this.status=503; this.responseText=JSON.stringify({error:'Storage unavailable'}); queueMicrotask(()=>this.onload());
          return;
        }
        window.mediaFiles.push({filename,relativePath,category,uploadedAt:new Date().toISOString()});
        this.responseText=JSON.stringify({relativePath}); queueMicrotask(()=>this.onload());
      }
    };
    const nativeFetch=window.fetch.bind(window);
    window.fetch=async (url,options)=>{
      if(String(url).includes('/api/patient/') && String(url).endsWith('/media-details')) {
        if(failDetails)return {ok:false,json:async()=>({error:'Save failed'})};
        const patientId=decodeURIComponent(String(url).split('/api/patient/')[1].split('/')[0]);
        const payload=JSON.parse(options.body), record={patient_id:patientId,relative_path:payload.relativePath,...payload.details};
        if (record.display_name === failDetailsName) return {ok:false,json:async()=>({error:'Save failed'})};
        window.savedDetails.push(record);
        return {ok:true,json:async()=>({metadataSource:'local',details:record})};
      }
      if(String(url).includes('/api/patient/'))return {ok:true,json:async()=>({metadataSource:'local',files:window.mediaFiles.filter(file=>file.relativePath.startsWith(activePatientId+'/')).map(file=>({...file,mediaDetails:window.savedDetails.find(record=>record.relative_path===file.relativePath)||null}))})};
      return nativeFetch(url,options);
    };
    ${dictionary}
    ${helpers}
  ` });
  await page.addScriptTag({ url: `http://127.0.0.1:${server.address().port}/lumin-media-teeth.js` });
  await page.addScriptTag({ url: `http://127.0.0.1:${server.address().port}/lumin-chart-media.js` });
  await page.evaluate(async () => {
    document.getElementById('upper-arch').innerHTML=['3','4','A','5'].map(id=>'<div style="min-width:48px"><div class="chart-tooth-xray-slot" data-tooth-xray-slot="'+id+'"></div></div>').join('');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await loadChartPatientMedia();
  });
  const screenshots = process.env.LUMIN_MEDIA_SCREENSHOT_DIR || path.join(os.tmpdir(), 'lumin-chart-media-preview');
  fs.mkdirSync(screenshots, { recursive: true });
  for (const viewport of [{width:1440,height:900},{width:800,height:600},{width:834,height:1112},{width:390,height:844},{width:320,height:568}]) {
    await page.setViewportSize(viewport);
    for (const language of ['en','ar']) {
      await page.evaluate(language => {
        currentUiLanguage=language; document.documentElement.dir=language==='ar'?'rtl':'ltr';
        chartPatientMedia.filterToothIds=[]; chartPatientMedia.collapsed=true; renderChartMediaPanel(); window.scrollTo(0,0);
      }, language);
      assert.equal(await page.locator('[data-tooth-xray-slot="4"] button.is-unassigned').count(),1);
      await page.locator('[data-tooth-xray-slot="4"] button').click();
      assert.deepEqual(await page.evaluate(()=>chartPatientMedia.filterToothIds),['4']);
      assert.match(await page.locator('#chart-media-panel-body').textContent(),language==='ar'?/لا توجد أشعة/:/No X-rays assigned/);
      assert.equal(await page.locator('[data-tooth-xray-slot="4"] button').isEnabled(),true);
      await page.locator('#chart-media-filter-teeth').click();
      assert.equal(await page.locator('[data-media-tooth="4"]').getAttribute('aria-pressed'),'true');
      await page.locator('[data-media-tooth="3"]').click();
      await page.locator('[data-media-dentition="primary"]').click();
      await page.locator('[data-media-tooth="A"]').click();
      await page.locator('.media-teeth-save').click();
      assert.deepEqual(await page.evaluate(()=>chartPatientMedia.filterToothIds),['4','3','A']);
      assert.equal(await page.locator('.chart-media-filter-chip').count(),3);
      await page.locator('[data-chart-add-xray]').click();
      assert.equal(await page.locator('#upload-media-category').inputValue(),'Periapical');
      assert.equal(await page.locator('#upload-media-tooth-ids').inputValue(),'["4","3","A"]');
      assert.equal(await page.evaluate(()=>document.getElementById('view-chart').classList.contains('hidden')),false);
      assert.equal(await page.evaluate(()=>document.getElementById('chart-media-panel').inert),true);
      assert.equal(await page.locator('#upload-media-category').evaluate(node=>node===document.activeElement),true);
      const dialog=await page.locator('#patient-media-upload-modal [role="dialog"]').boundingBox();
      assert.ok(dialog.x>=0 && dialog.x+dialog.width<=viewport.width+1 && dialog.y>=0 && dialog.y+dialog.height<=viewport.height+1, JSON.stringify({viewport,language,dialog}));
      assert.ok(await page.locator('#btn-submit-media-upload').isVisible());
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.locator('#upload-media-teeth-button').click();
      await page.locator('[data-media-tooth="4"]').click();
      await page.locator('.media-teeth-save').click();
      assert.equal(await page.locator('#upload-media-tooth-ids').inputValue(),'["3","A"]');
      assert.deepEqual(await page.evaluate(()=>chartPatientMedia.filterToothIds),['4','3','A'],'Upload edits do not change the filter');
      await page.locator('#upload-media-category').selectOption('Panoramic');
      assert.equal(await page.locator('#upload-media-category').inputValue(),'Panoramic');
      await page.locator('#btn-submit-media-upload').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>document.getElementById('patient-media-upload-modal').contains(document.activeElement)),true,'Upload traps focus');
      if (viewport.width===1440 && language==='en') await page.screenshot({path:path.join(screenshots,'chart-add-xray-popup.png')});
      if (viewport.width===390 && language==='ar') await page.screenshot({path:path.join(screenshots,'chart-add-xray-popup-ar.png')});
      await page.keyboard.press('Escape');
      assert.ok(!(await page.locator('#patient-media-upload-modal').isVisible()));
      assert.equal(await page.evaluate(()=>document.getElementById('chart-media-panel').inert),false);
      assert.equal(await page.locator('[data-chart-add-xray]').evaluate(node=>node===document.activeElement),true);
      await page.locator('[data-chart-clear-filter]').click();
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>{currentUiLanguage='en';document.documentElement.dir='ltr';});
  await page.locator('[data-tooth-xray-slot="3"] button').click();
  await page.locator('[data-tooth-xray-slot="4"] button').click();
  assert.deepEqual(await page.evaluate(()=>chartPatientMedia.filterToothIds),['3','4'],'Chart icons add multiple teeth');
  await page.locator('[data-chart-add-xray]').click();
  await page.locator('#upload-media-file-input').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=','base64')});
  await page.locator('#upload-media-name').fill('Shared X-ray');
  await page.locator('#upload-media-note').fill('Review both teeth.');
  await page.evaluate(()=>{failDetails=true;});
  await page.locator('#btn-submit-media-upload').click();
  await page.waitForFunction(()=>patientMediaUploadQueue[0]?.result && !document.getElementById('btn-submit-media-upload').disabled);
  assert.match(await page.locator('#upload-media-error').textContent(),/without uploading a duplicate/);
  assert.equal(await page.locator('#upload-progress-container').isVisible(),false);
  await page.evaluate(()=>{failDetails=false; activeWorkspacePatientId='patient-2';});
  await page.locator('#btn-submit-media-upload').click();
  await page.waitForSelector('#patient-media-upload-modal',{state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.savedDetails[0].tooth_ids),['3','4']);
  assert.equal(await page.evaluate(()=>window.savedDetails[0].patient_id),'patient-1','Upload retains the patient captured when opened');
  assert.equal(await page.evaluate(()=>window.uploads.length),1,'Retry does not duplicate the image');
  assert.equal(await page.evaluate(()=>window.uploads[0].category),'Periapical');
  assert.deepEqual(await page.evaluate(()=>window.uploads[0].file),{name:'test.png',size:68,type:'image/png'},'Selected images use the shared file upload field');
  assert.equal(await page.evaluate(()=>window.galleryRefreshes),0);
  assert.equal(await page.locator('.chart-media-caption h4').textContent(),'Shared X-ray');
  assert.equal(await page.locator('.chart-media-thumbnail').count(),1,'Shared image appears once in a multiple-tooth filter');
  assert.equal(await page.locator('[data-tooth-xray-slot="3"] button.is-unassigned, [data-tooth-xray-slot="4"] button.is-unassigned').count(),0);
  await page.locator('[data-tooth-xray-slot="4"] button').click();
  assert.deepEqual(await page.evaluate(()=>chartPatientMedia.filterToothIds),['3']);
  await page.locator('.chart-media-filter-chip').click();
  assert.deepEqual(await page.evaluate(()=>chartPatientMedia.filterToothIds),[]);
  await page.locator('[data-chart-add-xray]').click();
  assert.equal(await page.locator('#upload-media-tooth-ids').inputValue(),'[]');
  assert.equal(await page.locator('#upload-media-category').inputValue(),'Periapical');
  await page.evaluate(async()=>{activePatientId='patient-2';await loadChartPatientMedia();});
  assert.ok(!(await page.locator('#patient-media-upload-modal').isVisible()),'Changing patient closes an unsaved chart upload');
  assert.deepEqual(await page.evaluate(()=>chartPatientMedia.filterToothIds),[]);
  assert.equal(await page.locator('.chart-tooth-xray-indicator:not(.is-unassigned)').count(),0);
  await page.evaluate(()=>{chartPatientMedia.collapsed=false;renderChartMediaPanel();});
  await page.locator('[data-chart-add-xray]').click();
  await page.evaluate(()=>{
    const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
    const clipboardData=new DataTransfer();
    clipboardData.items.add(new File([bytes],'image.png',{type:'image/png'}));
    document.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  });
  assert.equal(await page.locator('#upload-media-file-input').inputValue(),'','Pasted uploads retain their file independently of the file input');
  assert.match(await page.locator('#upload-media-queue li p').first().textContent(),/^clipboard-.*\.png$/);
  await page.locator('#btn-submit-media-upload').click();
  await page.waitForSelector('#patient-media-upload-modal',{state:'hidden'});
  const pasted=await page.evaluate(()=>window.uploads.at(-1));
  assert.match(pasted.file.name,/^clipboard-.*\.png$/);
  assert.equal(pasted.file.size,68);
  assert.equal(pasted.file.type,'image/png');
  assert.equal(pasted.patientId,'patient-2');

  await page.setViewportSize({width:320,height:568});
  await page.locator('[data-chart-add-xray]').click();
  const batch = ['saved.png','details-retry.png','remove.png',''].map(name => ({
    name: name || 'empty.png', mimeType: 'image/png', buffer: Buffer.from(name),
  }));
  const fileList = page.locator('#upload-media-queue');
  await page.locator('#upload-media-file-input').setInputFiles(batch);
  assert.match(await page.locator('#upload-media-error').textContent(), /empty\.png/);
  assert.equal(await fileList.locator('li').count(), 3);
  await fileList.getByRole('button',{name:'Remove remove.png'}).click();
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['image'],'upload-retry.png',{type:'image/png'}));
    dataTransfer.items.add(new File(['image'],'dropped.png',{type:'image/png'}));
    document.getElementById('media-dropzone').dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
    failUploadName='upload-retry.png'; failDetailsName='details-retry.png';
  });
  assert.equal(await fileList.locator('li').count(), 4);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('#upload-media-note').fill('Batch note.');
  await page.locator('#btn-submit-media-upload').click();
  await page.getByRole('alert').filter({hasText:'Saved 2 of 4'}).waitFor();
  assert.equal(await fileList.locator('li').count(), 2);
  assert.match(await fileList.textContent(), /without uploading a duplicate/);
  assert.match(await fileList.textContent(), /Storage unavailable/);
  await page.evaluate(()=>{failUploadName='';failDetailsName='';});
  await page.locator('#btn-submit-media-upload').click();
  await page.waitForSelector('#patient-media-upload-modal',{state:'hidden'});
  const batchResult = await page.evaluate(()=>({
    uploads:window.uploads.slice(2).map(entry=>entry.file.name),
    details:window.savedDetails.filter(entry=>entry.note==='Batch note.').map(entry=>entry.display_name),
  }));
  assert.deepEqual(batchResult.uploads,['saved.png','details-retry.png','upload-retry.png','dropped.png','upload-retry.png']);
  assert.deepEqual(batchResult.details,['saved.png','dropped.png','details-retry.png','upload-retry.png']);
  assert.deepEqual(errors,[]);
});

test('batch uploads preserve Safari file handles until buffered, isolate overlapping picks, and fail cleanly on unreadable files', { skip: !chromium && 'Playwright is not available' }, async t => {
  const fixture = head + '<body><main id="app-main">' + chart + '</main>' + modals + '</body></html>';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end(fixture); return; }
    const target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', target.endsWith('.css') ? 'text/css' : 'application/javascript');
    res.end(fs.readFileSync(target));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({ headless: true, channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.addScriptTag({ path: path.join(root, 'lumin-dates.js') });
  await page.addScriptTag({ url: `http://127.0.0.1:${server.address().port}/vendor/lucide.min.js` });
  await page.addScriptTag({ content: `
    let currentUiLanguage='en', activePatientId='patient-1', activeWorkspacePatientId='patient-1', activePatientMediaPatientId='patient-1';
    const patientMediaUploadQueue=[];
    let patientMediaPreviewUrl='', patientMediaUploadContext=null;
    let currentPatientMediaFiles=[], patientMediaDetailsError=false, canReadPatients=true;
    const patientMediaClipboardExtensions={'image/png':'png'};
    const PRIMARY_TOOTH_BY_SLOT={4:'A',5:'B',6:'C',7:'D',8:'E',9:'F',10:'G',11:'H',12:'I',13:'J',20:'K',21:'L',22:'M',23:'N',24:'O',25:'P',26:'Q',27:'R',28:'S',29:'T'};
    const SLOT_BY_PRIMARY_TOOTH=Object.fromEntries(Object.entries(PRIMARY_TOOTH_BY_SLOT).map(([slot,id])=>[id,Number(slot)]));
    const uiTextSources=new WeakMap(), uiTextLastApplied=new WeakMap(), uiAttributeStates=new WeakMap();
    const TRANSLATABLE_ATTRIBUTES=['placeholder','title','aria-label'], PATIENTS_UI_AR={};
    function escapeHtml(value) { const node=document.createElement('span'); node.textContent=String(value); return node.innerHTML.replaceAll('"','&quot;'); }
    function hasPageAccess() { return canReadPatients; }
    function getKnownPatient(id) { return {id,name:'Test patient'}; }
    async function ensureStorageMediaGrant(){}
    function storageMediaUrl(url){return url}
    function getStorageServerConfig() { return {url:location.origin,key:'test-key'}; }
    function patientWorkspaceId() { return activeWorkspacePatientId; }
    function renderPatientMedia() {}
    function openMediaLightbox() {}
    window.uploads=[]; window.failOnceName=''; window.clearedEvents=[];
    window.XMLHttpRequest=class {
      upload={}; status=200;
      open() {} setRequestHeader() {}
      async send(form) {
        const file=form.get('file');
        const text=await file.text();
        window.uploads.push({name:file.name,size:file.size,text,type:file.type});
        if (window.failOnceName === file.name) {
          window.failOnceName='';
          this.status=503;
          this.responseText=JSON.stringify({error:'Temporary error'});
          this.onload();
          return;
        }
        const relativePath='patient-1/Intraoral/'+file.name;
        this.responseText=JSON.stringify({relativePath});
        this.onload();
      }
    };
    const nativeFetch=window.fetch.bind(window);
    window.fetch=async (url,options)=>{
      if (String(url).includes('/media-details')) {
        const payload=JSON.parse(options.body);
        return {ok:true,json:async()=>({metadataSource:'r2',details:payload.details})};
      }
      if (String(url).includes('/api/patient/')) {
        return {ok:true,json:async()=>({metadataSource:'r2',files:[]})};
      }
      return nativeFetch(url,options);
    };
    ${dictionary}
    ${helpers}
  ` });
  await page.addScriptTag({ url: `http://127.0.0.1:${server.address().port}/lumin-media-teeth.js` });
  await page.addScriptTag({ url: `http://127.0.0.1:${server.address().port}/lumin-chart-media.js` });

  const result = await page.evaluate(async () => {
    openPatientMediaUploadModal({ patientId: 'patient-1', category: 'Intraoral' });

    function makeSafariInput(id, files) {
      let val = 'C:\\fakepath\\selected';
      const input = document.getElementById(id);
      input._valueClearedBeforeResolve = false;
      const resolvers = [];
      const wrappedFiles = files.map(f => {
        const payload = new TextEncoder().encode(f.content).buffer;
        let resolved = false;
        let resolveRead;
        const promise = new Promise(resolve => { resolveRead = resolve; });
        resolvers.push(() => {
          resolved = true;
          resolveRead(input._valueClearedBeforeResolve ? new ArrayBuffer(0) : payload);
        });
        return {
          name: f.name,
          size: payload.byteLength,
          type: f.type,
          lastModified: 123456,
          arrayBuffer() { return promise; },
          _isResolved: () => resolved,
        };
      });
      Object.defineProperty(input, 'value', {
        configurable: true,
        get() { return val; },
        set(next) {
          if (next === '' && resolvers.length && !wrappedFiles[0]._isResolved()) {
            input._valueClearedBeforeResolve = true;
          }
          val = next;
          window.clearedEvents.push({ id: input.id || 'preserved', next });
        },
      });
      Object.defineProperty(input, 'files', { configurable: true, get: () => wrappedFiles });
      return { input, releaseAll: () => resolvers.forEach(fn => fn()) };
    }

    // 1. First pick: simulate Safari invalidating file handles if input.value is cleared early.
    const batch1 = makeSafariInput('upload-media-file-input', [
      { name: 'IMG_1042.jpeg', type: 'image/jpeg', content: 'bytes-1042' },
      { name: 'IMG_1043.jpeg', type: 'image/jpeg', content: 'bytes-1043' },
    ]);
    handleMediaFileSelected(batch1.input);
    const clearedSynchronously = batch1.input._valueClearedBeforeResolve;

    // 2. While batch1 is still reading, click picker again; old input must be preserved without clearing.
    const origClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function() {};
    openPatientMediaFilePicker();
    HTMLInputElement.prototype.click = origClick;
    const preservedCount = document.getElementById('upload-media-preserved-inputs').children.length;
    const batch1StillUnclear = batch1.input.value !== '';
    const batch2Input = document.getElementById('upload-media-file-input');
    const batch2 = makeSafariInput('upload-media-file-input', [
      { name: 'IMG_1044.jpeg', type: 'image/jpeg', content: 'bytes-1044' },
    ]);
    handleMediaFileSelected(batch2.input);

    // Resolve both batches now.
    batch1.releaseAll();
    batch2.releaseAll();
    await Promise.all(patientMediaUploadQueue.map(e => e.ready));

    // Retry scenario on IMG_1043.
    window.failOnceName = 'IMG_1043.jpeg';
    await handlePatientMediaUploadSubmit({ preventDefault() {} });
    const afterFirstSubmit = {
      remaining: patientMediaUploadQueue.map(e => e.file.name),
      errorText: document.getElementById('upload-media-error').textContent,
    };
    await handlePatientMediaUploadSubmit({ preventDefault() {} });
    const afterRetry = {
      remaining: patientMediaUploadQueue.length,
      uploads: window.uploads,
      preservedAfterDone: document.getElementById('upload-media-preserved-inputs').children.length,
    };

    // 3. Unreadable file produces a clear error and sends no XHR request.
    openPatientMediaUploadModal({ patientId: 'patient-1', category: 'Intraoral' });
    const beforeBadCount = window.uploads.length;
    const badFile = new File([new Uint8Array(100)], 'bad.jpeg', { type: 'image/jpeg' });
    badFile.arrayBuffer = () => Promise.reject(new DOMException('File not readable', 'NotReadableError'));
    addPatientMediaUploadFiles([badFile]);
    await handlePatientMediaUploadSubmit({ preventDefault() {} });
    const badResult = {
      uploadsSent: window.uploads.length - beforeBadCount,
      errorText: document.getElementById('upload-media-error').textContent,
    };

    return {
      clearedSynchronously,
      preservedCount,
      batch1StillUnclear,
      batch2IsDifferent: batch2Input !== batch1.input,
      afterFirstSubmit,
      afterRetry,
      badResult,
    };
  });

  assert.equal(result.clearedSynchronously, false, 'input.value must not be cleared before arrayBuffer resolves');
  assert.equal(result.preservedCount, 1, 'active source input must be preserved during overlapping pick');
  assert.equal(result.batch1StillUnclear, true, 'preserved input value must remain intact');
  assert.equal(result.batch2IsDifferent, true, 'second pick must use a fresh file input');
  assert.deepEqual(result.afterFirstSubmit.remaining, ['IMG_1043.jpeg']);
  assert.match(result.afterFirstSubmit.errorText, /Saved 2 of 3/);
  assert.equal(result.afterRetry.remaining, 0);
  assert.equal(result.afterRetry.preservedAfterDone, 0);
  assert.deepEqual(result.afterRetry.uploads, [
    { name: 'IMG_1042.jpeg', size: 10, text: 'bytes-1042', type: 'image/jpeg' },
    { name: 'IMG_1043.jpeg', size: 10, text: 'bytes-1043', type: 'image/jpeg' },
    { name: 'IMG_1044.jpeg', size: 10, text: 'bytes-1044', type: 'image/jpeg' },
    { name: 'IMG_1043.jpeg', size: 10, text: 'bytes-1043', type: 'image/jpeg' },
  ]);
  assert.equal(result.badResult.uploadsSent, 0, 'unreadable file must not trigger an upload request');
  assert.match(result.badResult.errorText, /Could not read this file/);
  assert.deepEqual(errors, []);
});
