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
  const start = html.search(new RegExp(`    (?:async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf('\n    }', start) + 6);
}
const navStart = html.indexOf('      // Synchronously update navigation rail');
const navUpdate = html.slice(navStart, html.indexOf('      syncNavMountLocation();', navStart));

test('iPad-style floating left rail on desktop & tablet and matching bottom dock on phone with spring color-morphing highlight', {skip: !chromium && 'Playwright unavailable'}, async t => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')); return; }
    const target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', target.endsWith('.css') ? 'text/css' : 'application/javascript'); res.end(fs.readFileSync(target));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const browser = await chromium.launch({headless: true, channel: process.env.LUMIN_TEST_BROWSER_CHANNEL || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width:1440, height:1000}, reducedMotion:'reduce'}), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for (const file of ['vendor/lucide.min.js', 'lumin-nav-motion.js', 'lumin-mobile-nav.js']) await page.addScriptTag({path:path.join(root, file)});
  await page.addScriptTag({content: `
    let currentUiLanguage='en', mobileHeaderOverlayOpen=false;
    function hasPageAccess(){return true;} function canOpenPatientsPage(){return true;}
    function closeMobileHeaderOverlay(){} function openAppointmentsView(){switchView('appointments');}
    function toggleQuickCreateMenu(){}
    function switchView(viewName) { ${navUpdate} syncNavMountLocation(); }
    ${source('isPhoneNavViewport')}
    ${source('syncNavMountLocation')}
    ${source('updateAppViewportDimensions')}
    ${source('getAppViewportBounds')}
    document.getElementById('auth-gate').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('current-user-name').textContent = 'Dr. Sara';
    document.getElementById('current-user-role').textContent = 'Dentist';
    document.getElementById('current-user-avatar').textContent = 'S';
    document.getElementById('btn-current-user').style.setProperty('--lumin-avatar-color', '#7C3AED');
    const mobileNavigation=LuminMobileNav.create({source:document.getElementById('app-primary-nav'),shell:document.getElementById('app-shell'),
      getLanguage:()=>currentUiLanguage,onQuickCreate(){},closeQuickCreate(){},onLayout(){}});
    window.addEventListener('resize',()=>{updateAppViewportDimensions();syncNavMountLocation();});
    document.dispatchEvent(new Event('DOMContentLoaded'));
    switchView('dashboard');
    if(window.lucide)lucide.createIcons();
  `});
  const screenshots = path.join(os.tmpdir(), 'lumin-nav-highlight-preview'); fs.mkdirSync(screenshots, {recursive:true});
  const frames = () => page.evaluate(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});

  for (const viewport of [{width:1440,height:1000},{width:834,height:1112},{width:390,height:844},{width:320,height:568}]) {
    await page.setViewportSize(viewport);
    for (const theme of ['flat','raised']) for (const dir of ['ltr','rtl']) for (const scale of [.8,1.25]) {
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.evaluate(({theme,dir,scale})=>{
        document.body.classList.toggle('lumin-raised',theme==='raised');
        document.body.dataset.uiTint='violet';
        document.documentElement.classList.remove('dark');
        document.documentElement.dir=dir;
        document.documentElement.lang=dir==='rtl'?'ar':'en';
        currentUiLanguage=dir==='rtl'?'ar':'en';
        document.documentElement.style.zoom=String(scale);
        document.documentElement.style.setProperty('--lumin-app-scale',String(scale));
        updateAppViewportDimensions();
        window.scrollTo(0,0);
        LuminNavRail?.instance?.setExpanded(false);
        switchView('dashboard');
      },{theme,dir,scale});
      await frames();

      const phone = viewport.width < 768;
      const selector = phone ? '#lumin-mobile-nav .lumin-mobile-nav-bar' : '#app-primary-nav';
      const ids = phone ? ['mobile-nav-dashboard','mobile-nav-whatsapp','mobile-nav-patients'] : ['nav-btn-dashboard','nav-btn-whatsapp','nav-btn-patients'];
      if (!phone) {
        assert.equal(await page.locator('#lumin-mobile-nav').isVisible(), false, 'Desktop & tablet must not show the phone bottom dock');
        assert.equal(await page.locator('#app-header').isVisible(), true, 'Desktop & tablet must show the floating left rail');
      } else {
        assert.equal(await page.locator('#lumin-mobile-nav').isVisible(), true, 'Phone must show the floating bottom dock');
      }

      // Check Patients button has custom tooth glyph on every device
      const toothCount = await page.locator(`#${ids[2]} svg.lumin-tooth-glyph`).count();
      assert.equal(toothCount, 1, `Patients destination must render custom Tooth SVG at ${viewport.width}px`);

      await page.evaluate(selector=>{window.movingHighlight=document.querySelector(selector+' > .lumin-nav-highlight');}, selector);
      const start = await page.locator(selector+' > .lumin-nav-highlight').boundingBox();
      const positions = await page.locator(selector+' > button').evaluateAll(buttons=>buttons.filter(button=>button.getClientRects().length).map(button=>({id:button.id,box:button.getBoundingClientRect().toJSON()})));
      assert.ok(start,JSON.stringify({viewport,theme,dir,scale}));
      const startAccent = await page.locator(selector+' > .lumin-nav-highlight').getAttribute('data-nav-accent');
      assert.equal(startAccent, 'dashboard');

      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.locator('#'+ids[1]).click();
      await frames();
      const movement = await page.evaluate(selector=>{
        const element=document.querySelector(selector+' > .lumin-nav-highlight'), animation=element.getAnimations()[0];
        if(!animation)return null;
        animation.pause();animation.currentTime=210;
        return {
          same:element===window.movingHighlight,
          rect:element.getBoundingClientRect().toJSON(),
          opacity:getComputedStyle(element).opacity,
          accent:element.getAttribute('data-nav-accent'),
          count:document.querySelectorAll(selector+' > .lumin-nav-highlight').length
        };
      },selector);
      assert.ok(movement,JSON.stringify({viewport,theme,dir,scale}));
      assert.equal(movement.same,true,'Mobile rerenders keep the same highlight element');
      assert.equal(movement.count,1);
      assert.equal(movement.opacity,'1','The highlight stays visible throughout the slide');
      assert.equal(movement.accent,'whatsapp','Highlight switches to WhatsApp accent');

      const destination = await page.locator('#'+ids[1]).boundingBox();
      const axis = phone ? 'x' : 'y';
      assert.ok(movement.rect[axis] > Math.min(start[axis],destination[axis])+1 && movement.rect[axis] < Math.max(start[axis],destination[axis])-1,`Highlight passes through the space between icons on ${axis} axis at ${viewport.width}px`);

      const after = await page.locator(selector+' > button').evaluateAll(buttons=>buttons.filter(button=>button.getClientRects().length).map(button=>({id:button.id,box:button.getBoundingClientRect().toJSON()})));
      for(let i=0;i<positions.length;i++)for(const key of ['x','y','width','height'])assert.ok(Math.abs(positions[i].box[key]-after[i].box[key])<.8,'Icon boxes stay stationary');

      const retarget = await page.evaluate(({selector,id})=>{
        const element=document.querySelector(selector+' > .lumin-nav-highlight'), old=element.getAnimations()[0];
        old.currentTime=90;const before=element.getBoundingClientRect().toJSON();
        document.getElementById(id).click();LuminNavHighlight.create(document.querySelector(selector)).refresh();
        const animation=element.getAnimations()[0];animation.pause();animation.currentTime=0;
        return {before,after:element.getBoundingClientRect().toJSON(),accent:element.getAttribute('data-nav-accent')};
      },{selector,id:ids[2]});
      assert.equal(retarget.accent, 'patients', 'Retarget switches accent to Patients purple');
      for(const key of ['x','y'])assert.ok(Math.abs(retarget.before[key]-retarget.after[key])<.8,'Rapid navigation continues from the visible position');
      await page.evaluate(selector=>document.querySelector(selector+' > .lumin-nav-highlight').getAnimations()[0]?.finish(),selector);
      await frames();
      const final = await page.locator(selector+' > .lumin-nav-highlight').boundingBox(), target = await page.locator('#'+ids[2]).boundingBox();
      for(const key of ['x','y','width','height'])assert.ok(Math.abs(final[key]-target[key])<1.5,JSON.stringify({viewport,theme,dir,scale,key,final,target}));

      await page.emulateMedia({reducedMotion:'reduce'});
      await page.evaluate(()=>switchView('dashboard'));await frames();
      assert.equal(await page.locator(selector+' > .lumin-nav-highlight').evaluate(node=>node.getAnimations().length),0,'Reduced motion switches immediately');
    }
  }

  // Verify expandable floating left rail overlay (zero reflow), outside-click collapse, Escape collapse, and dark mode screenshots
  await page.setViewportSize({width:1440,height:1000});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{
    document.body.classList.remove('lumin-raised');
    document.documentElement.classList.remove('dark');
    document.documentElement.dir='ltr';
    document.documentElement.lang='en';
    currentUiLanguage='en';
    document.documentElement.style.zoom='1';
    document.documentElement.style.setProperty('--lumin-app-scale','1');
    updateAppViewportDimensions();
    switchView('patients');
    LuminNavRail.instance.setExpanded(false);
  });
  await frames();
  const mainBefore = await page.locator('#app-main').boundingBox();
  const railCompact = await page.locator('#app-header').boundingBox();
  assert.ok(Math.abs(railCompact.width - 68) < 2, `Compact rail width should be ~68px, got ${railCompact.width}`);
  await page.screenshot({path:path.join(screenshots,'rail-desktop-compact.png')});

  await page.locator('#rail-toggle-btn').click();
  await frames();
  const railExpanded = await page.locator('#app-header').boundingBox();
  const mainAfter = await page.locator('#app-main').boundingBox();
  assert.ok(Math.abs(railExpanded.width - 216) < 2, `Expanded rail width should be ~216px, got ${railExpanded.width}`);
  assert.ok(Math.abs(mainBefore.x - mainAfter.x) < 1, 'Expanding the rail overlays content with zero layout reflow');
  const expandedHighlight = await page.locator('#app-primary-nav > .lumin-nav-highlight').boundingBox();
  const expandedPatients = await page.locator('#nav-btn-patients').boundingBox();
  assert.ok(expandedPatients.width > 180, `Expanded row button should fill rail width, got ${expandedPatients.width}`);
  assert.ok(Math.abs(expandedHighlight.width - expandedPatients.width) < 2, 'Highlight resizes to match expanded row pill');
  assert.equal(await page.locator('#app-primary-nav > .lumin-nav-highlight').getAttribute('data-nav-accent'), 'patients');
  await page.screenshot({path:path.join(screenshots,'rail-desktop-expanded.png')});

  // Outside click collapses rail
  await page.mouse.click(900, 300);
  await frames();
  assert.equal(await page.locator('#app-header').evaluate(el => el.classList.contains('is-rail-expanded')), false, 'Clicking outside collapses rail');

  // Escape collapses rail
  await page.locator('#rail-toggle-btn').click();
  await frames();
  assert.equal(await page.locator('#app-header').evaluate(el => el.classList.contains('is-rail-expanded')), true);
  await page.keyboard.press('Escape');
  await frames();
  assert.equal(await page.locator('#app-header').evaluate(el => el.classList.contains('is-rail-expanded')), false, 'Escape collapses rail');

  // Dark mode screenshot & RTL tablet screenshot
  await page.evaluate(()=>{ document.documentElement.classList.add('dark'); switchView('whatsapp'); LuminNavRail.instance.setExpanded(true); });
  await frames();
  await page.screenshot({path:path.join(screenshots,'rail-desktop-dark-expanded.png')});

  await page.setViewportSize({width:834,height:1112});
  await page.evaluate(()=>{ document.documentElement.classList.remove('dark'); document.documentElement.dir='rtl'; document.documentElement.lang='ar'; currentUiLanguage='ar'; switchView('appointments'); LuminNavRail.instance.setExpanded(false); });
  await frames();
  await page.screenshot({path:path.join(screenshots,'rail-tablet-rtl.png')});

  // Phone overflow "More" accent tinting + screenshot
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{
    document.documentElement.dir='ltr';
    document.documentElement.lang='en';
    currentUiLanguage='en';
    document.documentElement.style.zoom='1';
    document.documentElement.style.setProperty('--lumin-app-scale','1');
    switchView('settings');
  });
  await frames();
  assert.equal(await page.locator('#mobile-nav-more').getAttribute('aria-current'),'page');
  assert.equal(await page.locator('#mobile-nav-more').getAttribute('data-nav-accent-view'),'settings');
  assert.equal(await page.locator('.lumin-mobile-nav-bar > .lumin-nav-highlight').getAttribute('data-nav-accent'),'settings');
  const more = await page.locator('#mobile-nav-more').boundingBox(), highlight = await page.locator('.lumin-mobile-nav-bar > .lumin-nav-highlight').boundingBox();
  assert.ok(Math.abs(more.x-highlight.x)<1 && Math.abs(more.width-highlight.width)<1,'Pages inside More highlight the More box');
  await page.screenshot({path:path.join(screenshots,'dock-phone-light.png')});

  await page.evaluate(()=>{document.getElementById('nav-btn-settings').classList.add('hidden');mobileNavigation.refresh();});
  await frames();
  assert.equal(await page.locator('.lumin-mobile-nav-bar > .lumin-nav-highlight').isVisible(),false,'Restricted destinations never retain a highlight');
  assert.deepEqual(errors,[]);
});
