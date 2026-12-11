import assert from "node:assert/strict";
import {readFile,mkdir} from "node:fs/promises";
import {join} from "node:path";
import {createRequire} from "node:module";

const {chromium} = createRequire(import.meta.url)("playwright");
const origin = "https://crm.example.test";
if (process.env.CRM_SCREENSHOT_DIR) await mkdir(process.env.CRM_SCREENSHOT_DIR,{recursive:true});
const browser = await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
let debugPage;
const today = new Date().toLocaleDateString("en-CA",{timeZone:"Europe/Moscow"});
const user = {id:1,name:"Тестовый сотрудник",email:"synthetic@example.test",owner:true,position:"Владелец",phone:"",age:null};
const memberships = [{org_id:10,name:"Тестовая организация с длинным названием",owner:true},{org_id:20,name:"Вторая тестовая организация",owner:true}];
const members = [{...user,membership_id:1,roles:[],managers:[],can_assign:true}];
const workOptions = {timezone:"Europe/Moscow",report_wait_hours:3,members};
const task = {id:101,title:"Тестовый визит на точку",description:"Синтетические данные",kind:"visit",priority:"normal",status_label:"В работе",start_at:today+"T09:00:00Z",end_at:today+"T10:00:00Z",deadline_at:today+"T15:00:00Z",creator_name:user.name,assignees:[{id:1,name:user.name,status_label:"В работе"}],dependency_ids:[],recurrence:{},reschedule_requests:[],can_edit:true,can_report:true,can_delete:true};
const cpOptions = {statuses:[{key:"new",label:"Контакта не было"},{key:"client",label:"Клиент"}],cities:["Тестовый город"],assignees:members,can_manage:true,can_create:true,can_edit:true,can_assign:true,can_delete:true,can_import:true,can_export:true};

async function setup(context) {
  let org = 10;
  const record = {id:7,name:"Тестовый контрагент с длинным названием",phone:"+79990000001",city:"Тестовый город",address:"Тестовая улица, дом 1",website:"",status:"new",assignee_id:1,assignee_name:user.name,version:1,can_edit:true,can_assign:true,can_delete:true};
  const calls = [];
  await context.route(origin+"/**",async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (path === "/config.js") return route.fulfill({contentType:"text/javascript",body:`window.CRM_API_ORIGIN=${JSON.stringify(origin)};`});
    if (!path.startsWith("/api/")) {
      const name = path === "/" ? "index.html" : path.slice(1);
      assert.ok(["index.html","app.js","style.css","admin-ui.js","work-ui.js","content-ui.js","assistant-ui.js"].includes(name),"Unexpected asset "+name);
      return route.fulfill({contentType:name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":"text/html",body:await readFile(new URL("../web/"+name,import.meta.url),"utf8")});
    }
    const api = path.slice(5).replace(/\/$/,"");
    const data = request.method() === "POST" && request.headers()["content-type"]?.includes("application/json") ? request.postDataJSON() : undefined;
    calls.push({api,data});
    if (data) assert.equal(request.headers()["x-csrftoken"],"synthetic-csrf");
    let response;
    if (api === "state") response = {csrf:"synthetic-csrf",frontend:"/",user:{...user,org_id:org,org:memberships.find(m=>m.org_id===org).name},memberships,permissions:{},org_settings:{}};
    else if (api === "organizations/switch") {org=data.org_id;response={ok:true};}
    else if (api === "work/notifications") response={notifications:[],preferences:{}};
    else if (api === "counterparties/options") response=cpOptions;
    else if (api === "counterparties") response={items:org===10?[record,{...record,id:9,name:"Кофейня «Точка вкуса»",address:"Проспект, 24",status:"client"},{...record,id:11,name:"Тестовая сеть магазинов",address:"Улица Садовая, 12"}]:[{...record,id:8,name:"Контрагент второй организации"}],total:org===10?3:1,page:1,page_size:50};
    else if (api === "counterparties/7/update") {Object.assign(record,data,{version:record.version+1});response={counterparty:record};}
    else if (api === "counterparties/7") response={counterparty:record};
    else if (api === "counterparties/create") response={ok:true};
    else if (api === "work/options") response=workOptions;
    else if (api === "work/tasks") response={tasks:[task]};
    else if (api === "work/tasks/101") response={task};
    else if (api === "work/reports") response={reports:[{id:201,day:today,author_name:user.name,task_title:task.title,state_label:"Черновик",revision:1}]};
    else if (api === "staff") response={members,roles:[],permission_keys:["counterparties.view","tasks.create"]};
    else if (api === "settings") response={name:memberships[0].name,settings:{}};
    else if (api === "content/contacts") response={items:[]};
    else if (api === "content/calls") response={items:[]};
    else if (api === "content/contact-roles") response={items:["ЛПР"]};
    else if (api === "content/media/audio/start") response={media:{id:"12345678-1234-1234-1234-123456789abc"},chunk_size:1024};
    else if (api === "content/media/audio/12345678-1234-1234-1234-123456789abc/chunk") response={ok:true};
    else if (api === "content/media/audio/12345678-1234-1234-1234-123456789abc/complete") response={media:{id:"12345678-1234-1234-1234-123456789abc",filename:"Тестовая запись.webm",download_url:"content/media/12345678-1234-1234-1234-123456789abc/download/"}};
    else if (api === "content/transcriptions") response={job:{id:5,status:"complete",text:"Синтетическая расшифровка"}};
    else if (api === "content/knowledge") response={items:[],pending:[],can_approve:true};
    else if (api === "assistant/status") response={provider:{configured:false,reason:"Тестовый провайдер не настроен"},policy:{mode:"confirm"}};
    else if (api === "assistant/chats") response={items:[]};
    else if (api === "assistant/routes") response={items:[]};
    else throw new Error("Unmocked API "+api);
    return route.fulfill({contentType:"application/json",body:JSON.stringify(response)});
  });
  return calls;
}
async function fits(page, label) {
  const metrics = await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
  assert.ok(metrics.scroll <= metrics.width+1,`${label}: viewport overflow ${JSON.stringify(metrics)}`);
}
async function tapTarget(locator) {
  const box = await locator.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44,"Touch target too small: "+JSON.stringify(box));
}
async function menuSection(page,key) {
  if (["counterparties","map","knowledge"].includes(key)) {
    await page.locator('.mobile-shortcuts button').first().click();
    await page.locator('.phone-subnav [data-section="'+key+'"]').click();
  } else {
    await page.locator('[data-act="more"]').click();
    await page.locator('[data-mobile-section="'+key+'"]').click();
  }
}
try {
  for (const [width,height] of [[320,740],[360,800],[412,892],[740,360],[892,412]]) {
    const context = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
    const calls = await setup(context), page = await context.newPage(), errors=[];
    debugPage=page;
    page.on("pageerror",error=>errors.push(error.message));
    await page.goto(origin);
    await page.locator('.mobile-shortcuts [data-section="counterparties"]').click();
    await page.locator('[data-row="7"]').waitFor();
    await fits(page,"counterparties "+width);
    assert.equal(await page.locator('.notification-rail').isVisible(),false);
    assert.equal(await page.locator('[data-act="import-counterparties"]').isVisible(),false);
    if (height > width) {
      const firstName=await page.locator('[data-row="7"] .cp-phone-title').boundingBox();
      assert.ok(firstName && firstName.y+firstName.height < height-68,"The first counterparty must be visible above navigation");
    }
    await tapTarget(page.locator('[data-act="notifications"]'));
    await page.locator('[data-act="notifications"]').click();
    assert.equal(await page.locator('.notification-rail').isVisible(),true);
    await page.locator('[data-act="notifications"]').click();
    if (process.env.CRM_SCREENSHOT_DIR && [320,360].includes(width)) await page.screenshot({path:join(process.env.CRM_SCREENSHOT_DIR,`mobile-counterparties-${width}.png`)});
    assert.equal(await page.locator(".cp-phone-card input:not([type=checkbox])").count(),0);
    await tapTarget(page.locator('[data-detail="7"]'));
    await tapTarget(page.locator('[data-row="7"] [data-quick="status"]'));
    await page.locator('[data-row="7"] [data-quick="status"]').click();
    await page.locator('#dialog select[name="value"]').selectOption("client");
    await page.locator('#dialog button[type="submit"]').click();
    await page.locator('#dialog').waitFor({state:"hidden"});
    assert.ok(calls.some(c=>c.api==="counterparties/7/update"&&c.data.status==="client"));
    await page.locator('[data-detail="7"]').click();
    await page.locator('.phone-record').waitFor();
    assert.equal(await page.locator('[data-act="record-details"]').isVisible(),true);
    await fits(page,"record details "+width);
    if(process.env.CRM_SCREENSHOT_DIR&&width===360)await page.screenshot({path:join(process.env.CRM_SCREENSHOT_DIR,"mobile-record-details.png")});
    for(const key of ["contacts","conversations","location","details"]){await page.locator('[data-act="record-'+key+'"]').click();await fits(page,"record tab "+key+width);}
    await page.locator('#dialog [data-act="close"]').click();
    await page.locator('[data-act="phone-tools"]').click();
    await page.locator('[data-act="phone-batch"]').click();
    await page.locator('[data-select="7"]').check();
    assert.equal(await page.locator('[data-selected-count]').textContent(),"Выбрано: 1");
    await page.locator('[data-act="create-counterparty"]').click();
    assert.ok(await page.locator('#dialog').evaluate(el=>el.clientWidth>=innerWidth-1));
    await page.getByLabel("Название *",{exact:true}).fill("Тестовое создание");
    await fits(page,"create dialog "+width);
    await page.locator('#dialog [data-act="close"]').click();
    await page.locator('[data-act="phone-tools"]').click();
    await page.locator('[data-act="phone-import-counterparties"]').click();
    await page.locator('#import-form input[type="file"]').setInputFiles({name:"synthetic.json",mimeType:"application/json",buffer:Buffer.from('[{"name":"Synthetic"}]')});
    assert.ok((await page.locator('.import-file-name').textContent()).includes("synthetic.json"));
    await fits(page,"import dialog "+width);
    await page.locator('#dialog [data-act="close"]').click();
    await page.locator('.mobile-shortcuts [data-section="tasks"]').click();
    await page.locator('[data-task="101"]').waitFor();
    assert.equal(await page.locator('[data-mode]').inputValue(),"day");
    await page.locator('[data-work-mode="week"]').click();
    await page.locator('.work-week-cell').first().waitFor();
    assert.equal(await page.locator('.work-week-cell').count(),7);
    await fits(page,"week "+width);
    await page.locator('[data-work="new"]').click();
    await page.getByLabel("Название",{exact:true}).fill("Тестовая задача");
    await fits(page,"task form "+width);
    await page.locator('#dialog [data-act="close"]').click();
    await page.locator('.mobile-shortcuts [data-section="reports"]').click();
    await page.locator('[data-report="201"]').waitFor();
    await fits(page,"reports "+width);
    await page.locator('[data-work="new"]').click();
    await page.getByLabel("Результат работы",{exact:true}).fill("Тестовый отчёт");
    assert.equal(await page.locator('input[name="camera"]').getAttribute("capture"),"environment");
    await fits(page,"report form "+width);
    if (process.env.CRM_SCREENSHOT_DIR && width === 360) await page.screenshot({path:join(process.env.CRM_SCREENSHOT_DIR,"mobile-report.png")});
    if (width === 360) {
      // Exercise foreground loss with synthetic audio: no microphone hardware
      // or paid provider is used. Already captured audio must remain attachable.
      await page.evaluate(()=>{
        window.testTrackStops=0;window.testRecorderStarts=0;
        window.syntheticStream=()=>({getTracks:()=>[{stop(){window.testTrackStops++;}}]});
        navigator.mediaDevices.getUserMedia=async()=>window.syntheticStream();
        window.MediaRecorder=class extends EventTarget {
          static isTypeSupported(){return true;}
          constructor(_,options){super();this.mimeType=options?.mimeType||"audio/webm";this.state="inactive";}
          start(){this.state="recording";window.testRecorderStarts++;}
          stop(){this.state="inactive";const data=new Event("dataavailable");data.data=new Blob(["synthetic audio"],{type:"audio/webm"});this.dispatchEvent(data);this.dispatchEvent(new Event("stop"));}
        };
      });
      await page.locator('[data-work="record-voice"]').click();
      await page.locator('[data-work="stop-voice"]').waitFor({state:"visible"});
      await page.evaluate(()=>window.dispatchEvent(new Event("sostav-app-background")));
      await page.locator('[data-download-audio="0"]').waitFor();
      assert.ok(await page.evaluate(()=>window.testTrackStops>=1));
      assert.ok(calls.some(c=>c.api.endsWith("/complete")));
      await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{window.resolveSyntheticCapture=()=>resolve(window.syntheticStream());});});
      await page.locator('[data-work="record-voice"]').click();
      await page.waitForFunction(()=>typeof window.resolveSyntheticCapture==="function");
      await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});document.dispatchEvent(new Event("visibilitychange"));Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});window.resolveSyntheticCapture();});
      await page.waitForFunction(()=>window.testTrackStops>=2);
      assert.equal(await page.evaluate(()=>window.testRecorderStarts),1);
      assert.equal(await page.locator('[data-work="stop-voice"]').isVisible(),false);
      console.log("PASS: background stops microphone and retains audio; late permission cannot restart recording");
    }
    await page.locator('#dialog [data-act="close"]').click();
    await page.locator('[data-act="more"]').click();
    if(process.env.CRM_SCREENSHOT_DIR&&width===360)await page.screenshot({path:join(process.env.CRM_SCREENSHOT_DIR,"mobile-more.png")});
    await page.locator('[data-mobile-section="staff"]').click();
    await page.locator('.staff-panel').waitFor();
    await fits(page,"staff "+width);
    await menuSection(page,"settings");
    await page.locator('.settings-panel').first().waitFor();
    await fits(page,"settings "+width);
    for (const key of ["knowledge","assistant","map"]) {await menuSection(page,key);await fits(page,key+" "+width);}
    await page.locator('[data-act="phone-org"]').click();
    await page.locator('[data-act="org-20"]').click();
    await page.waitForFunction(()=>document.querySelector('.phone-workspace > span')?.textContent.includes("Вторая тестовая организация"));
    await menuSection(page,"counterparties");
    await page.locator('[data-row="8"]').waitFor();
    assert.equal(await page.locator('[data-row="7"]').count(),0);
    assert.ok(!await page.locator('.table-area').textContent().then(s=>s.includes("Тестовый контрагент")));
    assert.deepEqual(errors,[]);
    console.log(`PASS: ${width}×${height} touch navigation, card edit/bulk, import, full-screen forms, day/week, reports, staff/settings, organizations`);
    await context.close();
  }
  const desktop = await browser.newContext({viewport:{width:1280,height:900}});
  await setup(desktop);const page=await desktop.newPage();await page.goto(origin);
  await page.locator('#workspace-nav [data-section="counterparties"]').click();
  await page.locator('[data-row="7"]').waitFor();
  assert.equal(await page.locator('.counterparty-table').evaluate(el=>getComputedStyle(el).display),"table");
  assert.equal(await page.locator('.mobile-shortcuts').isVisible(),false);
  await fits(page,"desktop");
  await desktop.close();
  console.log("PASS: desktop table and navigation retained");
} catch(error) {
  if(debugPage&&!debugPage.isClosed())console.error(await debugPage.evaluate(()=>({width:innerWidth,client:document.documentElement.clientWidth,overflow:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>document.documentElement.clientWidth+1).slice(0,12).map(el=>({tag:el.tagName,cls:el.className,text:el.textContent.slice(0,50),width:el.getBoundingClientRect().width}))})));
  if(process.env.CRM_SCREENSHOT_DIR&&debugPage&&!debugPage.isClosed())await debugPage.screenshot({path:join(process.env.CRM_SCREENSHOT_DIR,"failure.png")});
  throw error;
} finally {
  await browser.close();
}
