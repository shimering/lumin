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

const ALL_DESTINATIONS = ['dashboard', 'appointments', 'patients', 'inventory', 'whatsapp', 'clinic-management', 'prices', 'admin', 'settings'];

test('iPad-style floating left rail, layered SF Symbol icons, hierarchical color fills, bounce.byLayer, and matching phone dock', {skip: !chromium && 'Playwright unavailable'}, async t => {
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

  // Verify all 8 layered SF Symbol icons are mounted on the desktop rail
  for (const key of ALL_DESTINATIONS) {
    const info = await page.locator(`#nav-btn-${key} svg.lumin-sf-icon`).evaluate(svg => ({
      sf: svg.getAttribute('data-sf-icon'),
      layers: svg.querySelectorAll('.lumin-sym-layer').length
    }));
    assert.equal(info.sf, key, `Rail icon for ${key} must have data-sf-icon="${key}"`);
    assert.ok(info.layers >= 2, `Rail icon for ${key} must have layered bounce groups, got ${info.layers}`);
  }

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
      const toothCount = await page.locator(`#${ids[2]} svg.lumin-sf-icon.lumin-tooth-glyph`).count();
      assert.equal(toothCount, 1, `Patients destination must render layered Tooth SVG at ${viewport.width}px`);

      await page.evaluate(selector=>{window.movingHighlight=document.querySelector(selector+' > .lumin-nav-highlight');}, selector);
      const start = await page.locator(selector+' > .lumin-nav-highlight').boundingBox();
      const positions = await page.locator(selector+' > button').evaluateAll(buttons=>buttons.filter(button=>button.getClientRects().length).map(button=>({id:button.id,box:button.getBoundingClientRect().toJSON()})));
      assert.ok(start,JSON.stringify({viewport,theme,dir,scale}));
      const startAccent = await page.locator(selector+' > .lumin-nav-highlight').getAttribute('data-nav-accent');
      assert.equal(startAccent, 'dashboard');

      // Check unselected whatsapp fill opacity is 0 before clicking
      const unselectedFillOpacity = await page.locator(`#${ids[1]} .lumin-sym-fill`).first().evaluate(el => Number(getComputedStyle(el).opacity));
      assert.equal(unselectedFillOpacity, 0, 'Unselected icon fill layer must start hidden');

      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.locator('#'+ids[1]).click();
      await frames();
      const movement = await page.evaluate(({selector, activeId})=>{
        const element=document.querySelector(selector+' > .lumin-nav-highlight'), animation=element.getAnimations()[0];
        if(!animation)return null;
        animation.pause();animation.currentTime=210;
        const icon = document.querySelector(`#${activeId} svg.lumin-sf-icon`);
        const layerAnims = icon ? [...icon.querySelectorAll('.lumin-sym-layer')].reduce((sum, g) => sum + g.getAnimations().length, 0) : 0;
        return {
          same:element===window.movingHighlight,
          rect:element.getBoundingClientRect().toJSON(),
          opacity:getComputedStyle(element).opacity,
          accent:element.getAttribute('data-nav-accent'),
          count:document.querySelectorAll(selector+' > .lumin-nav-highlight').length,
          bouncing:icon?.classList.contains('lumin-nav-icon-bouncing') || false,
          layerAnims
        };
      },{selector, activeId: ids[1]});
      assert.ok(movement,JSON.stringify({viewport,theme,dir,scale}));
      assert.equal(movement.same,true,'Mobile rerenders keep the same highlight element');
      assert.equal(movement.count,1);
      assert.equal(movement.opacity,'1','The highlight stays visible throughout the slide');
      assert.equal(movement.accent,'whatsapp','Highlight switches to WhatsApp accent');
      assert.equal(movement.bouncing, true, 'Selected icon triggers bounce.byLayer class');
      assert.ok(movement.layerAnims >= 2, `Expected staggered layer animations on selected icon, got ${movement.layerAnims}`);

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
      assert.equal(await page.locator(`#${ids[0]} .lumin-sym-layer`).evaluateAll(els => els.reduce((s, el) => s + el.getAnimations().length, 0)), 0, 'Reduced motion disables icon bounce animations');
    }
  }

  // Verify every single destination icon's hierarchical fill becomes visible when selected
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
    LuminNavRail.instance.setExpanded(false);
  });
  const EXPECTED_RGB = {
    dashboard: 'rgb(37, 99, 235)',
    appointments: 'rgb(14, 165, 233)',
    patients: 'rgb(124, 58, 237)',
    inventory: 'rgb(245, 158, 11)',
    whatsapp: 'rgb(22, 163, 74)',
    'clinic-management': 'rgb(15, 118, 110)',
    prices: 'rgb(88, 86, 214)',
    admin: 'rgb(15, 23, 42)',
    settings: 'rgb(100, 116, 139)'
  };
  for (const key of ALL_DESTINATIONS) {
    await page.evaluate(k => switchView(k), key);
    await frames();
    const activeColor = await page.locator(`#nav-btn-${key}`).evaluate(el => getComputedStyle(el).color);
    assert.equal(activeColor, EXPECTED_RGB[key], `Active icon color for ${key} must match SwiftUI accent`);
    if (key === 'settings') {
      const knobFill = await page.locator('#nav-btn-settings .lumin-sym-knob').first().evaluate(el => getComputedStyle(el).fill);
      assert.equal(knobFill, activeColor, 'Settings slider knobs fill with accent color when selected');
    } else if (key === 'patients') {
      const toothFillOpacity = await page.locator('#nav-btn-patients .lumin-sym-fill-tooth').evaluate(el => Number(getComputedStyle(el).opacity));
      assert.ok(toothFillOpacity > 0.15, `Patients tooth fill bloom should be visible, got ${toothFillOpacity}`);
    } else {
      const fillOpacity = await page.locator(`#nav-btn-${key} .lumin-sym-fill`).first().evaluate(el => Number(getComputedStyle(el).opacity));
      assert.ok(fillOpacity > 0.25, `Active fill for ${key} should be visible, got ${fillOpacity}`);
    }
  }

  // Capture screenshots showcasing filled active SF Symbol icons across modes
  await page.evaluate(() => { switchView('appointments'); LuminNavRail.instance.setExpanded(false); });
  await frames();
  await page.screenshot({path:path.join(screenshots,'sf-rail-compact-schedule.png')});

  await page.evaluate(() => { switchView('whatsapp'); LuminNavRail.instance.setExpanded(false); });
  await frames();
  await page.screenshot({path:path.join(screenshots,'sf-rail-compact-whatsapp.png')});

  await page.evaluate(() => { switchView('clinic-management'); LuminNavRail.instance.setExpanded(true); });
  await frames();
  await page.screenshot({path:path.join(screenshots,'sf-rail-expanded-clinic.png')});

  await page.evaluate(() => { document.documentElement.classList.add('dark'); switchView('admin'); LuminNavRail.instance.setExpanded(true); });
  await frames();
  await page.screenshot({path:path.join(screenshots,'sf-rail-dark-expanded-admin.png')});

  await page.evaluate(() => { document.documentElement.classList.remove('dark'); switchView('patients'); LuminNavRail.instance.setExpanded(true); });
  await frames();
  const mainBefore = await page.locator('#app-main').boundingBox();
  const expandedHighlight = await page.locator('#app-primary-nav > .lumin-nav-highlight').boundingBox();
  const expandedPatients = await page.locator('#nav-btn-patients').boundingBox();
  assert.ok(expandedPatients.width > 180, `Expanded row button should fill rail width, got ${expandedPatients.width}`);
  assert.ok(Math.abs(expandedHighlight.width - expandedPatients.width) < 2, 'Highlight resizes to match expanded row pill');
  await page.screenshot({path:path.join(screenshots,'rail-desktop-expanded.png')});

  // Outside click collapses rail
  await page.mouse.click(900, 300);
  await frames();
  assert.equal(await page.locator('#app-header').evaluate(el => el.classList.contains('is-rail-expanded')), false, 'Clicking outside collapses rail');
  const mainAfter = await page.locator('#app-main').boundingBox();
  assert.ok(Math.abs(mainBefore.x - mainAfter.x) < 1, 'Expanding/collapsing the rail overlays content with zero layout reflow');

  // Escape collapses rail
  await page.locator('#rail-toggle-btn').click();
  await frames();
  assert.equal(await page.locator('#app-header').evaluate(el => el.classList.contains('is-rail-expanded')), true);
  await page.keyboard.press('Escape');
  await frames();
  assert.equal(await page.locator('#app-header').evaluate(el => el.classList.contains('is-rail-expanded')), false, 'Escape collapses rail');

  // RTL tablet screenshot with dashboard filled 2x2 grid
  await page.setViewportSize({width:834,height:1112});
  await page.evaluate(()=>{ document.documentElement.classList.remove('dark'); document.documentElement.dir='rtl'; document.documentElement.lang='ar'; currentUiLanguage='ar'; switchView('dashboard'); LuminNavRail.instance.setExpanded(false); });
  await frames();
  await page.screenshot({path:path.join(screenshots,'sf-tablet-rtl-dashboard.png')});

  // Phone dock: verify all 9 SF Symbol icons exist (4 in bar + 5 in More menu) & capture WhatsApp filled double-bubble
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{
    document.documentElement.dir='ltr';
    document.documentElement.lang='en';
    currentUiLanguage='en';
    document.documentElement.style.zoom='1';
    document.documentElement.style.setProperty('--lumin-app-scale','1');
    switchView('whatsapp');
  });
  await frames();
  for (const key of ALL_DESTINATIONS) {
    const count = await page.locator(`#mobile-nav-${key} svg.lumin-sf-icon[data-sf-icon="${key}"]`).count();
    assert.equal(count, 1, `Phone dock/More must render layered SF Symbol for ${key}`);
  }
  await page.screenshot({path:path.join(screenshots,'sf-dock-phone-whatsapp.png')});

  await page.evaluate(() => switchView('settings'));
  await frames();
  assert.equal(await page.locator('#mobile-nav-more').getAttribute('aria-current'),'page');
  assert.equal(await page.locator('#mobile-nav-more').getAttribute('data-nav-accent-view'),'settings');
  assert.equal(await page.locator('.lumin-mobile-nav-bar > .lumin-nav-highlight').getAttribute('data-nav-accent'),'settings');
  const more = await page.locator('#mobile-nav-more').boundingBox(), highlight = await page.locator('.lumin-mobile-nav-bar > .lumin-nav-highlight').boundingBox();
  assert.ok(Math.abs(more.x-highlight.x)<1 && Math.abs(more.width-highlight.width)<1,'Pages inside More highlight the More box');

  await page.evaluate(()=>{document.getElementById('nav-btn-settings').classList.add('hidden');mobileNavigation.refresh();});
  await frames();
  assert.equal(await page.locator('.lumin-mobile-nav-bar > .lumin-nav-highlight').isVisible(),false,'Restricted destinations never retain a highlight');
  assert.deepEqual(errors,[]);
});
