const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const origin=process.env.PUBLIC_SITE||'https://ashare-cycle-observatory.pages.dev';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PUBLIC_BROWSER,headless:true});
 try{
  for(const width of [320,390,1280]){
   const context=await browser.newContext({viewport:{width,height:850},isMobile:width<670,hasTouch:width<670});
   const page=await context.newPage(),errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   await page.goto(origin+'/#'+encodeURIComponent('即将解禁'));
   await page.locator('#unlock-results h2').waitFor();
   const response=await context.request.get(origin+'/api/unlocks?days=30');
   assert.equal(response.status(),200);
   const data=await response.json(),sample=data.events.find(s=>s.code==='001239');
   assert.ok(sample?.metric?.comparable,'sample must have cloud-sourced IPO and factor data');
   assert.ok(sample.metric.pe<0,'live sample exercises negative PE display');
   await page.locator('#unlock-search').fill(sample.code);
   const result=page.locator(width<670?'.unlock-item':'.unlock-table tbody tr');
   const text=await result.first().innerText();
   for(const value of [sample.metric.close,sample.metric.pb])assert.ok(text.includes(value.toLocaleString('zh-CN',{maximumFractionDigits:2})));
   assert.match(text,/亏损/);assert.match(text,/破发/);
   if(width<670)assert.match(text,/PB（MRQ）/);
   await page.locator('[data-unlock-code="'+sample.code+'"]:visible').first().click();
   await page.locator('dialog[open]').waitFor();
   const detail=await page.locator('dialog article').innerText();
   for(const label of ['PB（MRQ）','PE（TTM）','PS（TTM）','总市值','IPO 发行价','未复权',sample.metric.date])assert.ok(detail.includes(label));
   assert.ok(await page.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollWidth<=d.clientWidth+1}),'detail must fit phone width');
   await page.locator('#close').click();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'page must fit viewport');
   if(width===390){
    await page.screenshot({path:process.env.TEMP+'/ashare-unlock-metrics-mobile.png',fullPage:true});
   }
   await page.locator('#unlock-search').fill('');
   await page.route('**/api/unlocks?*',async route=>route.fulfill({json:{...data,events:[{...sample,metric:null}]}}));
   await page.locator('#unlock-days').selectOption('7');
   await page.getByText('破发待核实',{exact:true}).filter({visible:true}).first().waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(await context.cookies(),[]);
   await context.close();
   console.log('PASS live metrics, loss PE, missing-data fallback, modal and layout at '+width+'px');
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error.message);process.exitCode=1});
