import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Exercise the shipped client with controlled network timing and a tiny DOM.
// No credentials, personal data, browser packages or external service are used.
class Element {
  constructor(tagName = "DIV") { this.isConnected = true; this.children = []; this.collections = new Map(); this.nodes = new Map(); this.listeners = new Map(); this.attributes = new Map(); this.innerHTML = ""; this.value = ""; this.dataset = {}; this.tagName = tagName; this.classList = {add(){},remove(){},toggle(){}}; }
  set innerHTML(value) { this.html = value; this.nodes.clear(); }
  get innerHTML() { return this.html; }
  querySelector(key) { if (!this.nodes.has(key)) this.nodes.set(key, new Element(key.includes("data-act") || key === ".close" || key === "button" ? "BUTTON" : "DIV")); return this.nodes.get(key); }
  querySelectorAll(selector) { if (this.collections.has(selector)) return this.collections.get(selector); return selector === "button" ? [...this.nodes.values()].flatMap(node => [...(node.tagName === "BUTTON" ? [node] : []), ...node.querySelectorAll(selector)]) : []; }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  fire(type) { return Promise.all((this.listeners.get(type) || []).map(fn => fn({currentTarget:this,preventDefault(){}}))); }
  setAttribute(key, value) { this.attributes.set(key, value); }
  removeAttribute(key) { this.attributes.delete(key); }
  insertAdjacentHTML(_, value) { this.innerHTML += value; }
  replaceChildren() { this.innerHTML = ""; }
  showModal() { this.open = true; }
  close() { this.open = false; this.fire("close"); }
  append(...nodes) { this.children.push(...nodes); }
  click() { this.clicked = true; }
  focus() {}
  reportValidity() { return true; }
  remove() { this.isConnected = false; }
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return {promise,resolve}; }
const app = new Element(), dialog = new Element();
const urls = new Set(), links = [], intervals = new Map();
let nextInterval = 0;
class TestURL extends URL {
  static createObjectURL() { const href = "blob:synthetic-" + urls.size; urls.add(href); return href; }
  static revokeObjectURL(href) { urls.delete(href); }
}
class TestFormData {
  constructor(form) { this.values = new Map(Object.entries(form?.formValues || {})); }
  append(key,value) { this.values.set(key,value); }
  get(key) { return this.values.get(key); }
  [Symbol.iterator]() { return this.values[Symbol.iterator](); }
}
const context = vm.createContext({
  URL:TestURL, URLSearchParams, Intl, setTimeout, clearTimeout, setInterval:fn => { const id = ++nextInterval; intervals.set(id,fn); return id; }, clearInterval:id => intervals.delete(id), AbortController, FormData:TestFormData,
  window:{CRM_API_ORIGIN:"https://crm.example.test"},
  location:{hash:"",pathname:"/",search:"",origin:"https://crm.example.test"},
  history:{replaceState(){}},
  document:{querySelector:key => key === "#dialog" ? dialog : key === "#app" ? app : null,body:new Element(),createElement:tag => { const node = new Element(tag.toUpperCase()); if (tag === "a") links.push(node); return node; }},
});
const source = readFileSync(new URL("../web/app.js",import.meta.url),"utf8").replace(/\nstart\(\);\s*$/, "");
vm.runInContext(source,context);
const run = code => vm.runInContext(code,context);
context.baseRequest = run("request");
const optionsA = {statuses:[],assignees:[{id:1,name:"Synthetic A"}],cities:[],can_manage:true};
const optionsB = {statuses:[],assignees:[{id:2,name:"Synthetic B"}],cities:[],can_manage:true};
const emptyPage = {items:[],total:0,page:1,page_size:50};
const tick = () => new Promise(resolve => setTimeout(resolve,0));

// Cached records and dialog content are erased immediately at a session change.
run('installSession({user:{email:"first@example.test",name:"Synthetic A",org:"A",owner:true}})');
run('cp.data={items:[{name:"Previous account record"}]}; cp.options={can_manage:true}; cp.q="previous search"; cp.selected.add(1); staff={members:[{name:"Previous staff"}]}; dialog.innerHTML="Previous personal fields";');
run('installSession({user:{email:"second@example.test",name:"Synthetic B",org:"B",owner:true}})');
assert.equal(run("cp.data"),null);
assert.equal(run("cp.options"),null);
assert.equal(run("cp.q"),"");
assert.equal(run("cp.selected.size"),0);
assert.equal(run("staff"),null);
assert.equal(dialog.innerHTML,"");

// A slow options response from an old session must not overwrite new options.
const oldOptions = deferred(), newOptions = deferred(), newList = deferred();
context.oldBody = new Element(); context.newBody = new Element();
let optionRequest = 0;
context.controlledRequest = path => path === "counterparties/options" ? (++optionRequest === 1 ? oldOptions.promise : newOptions.promise) : newList.promise;
run("request = controlledRequest");
const oldRender = run("renderCounterparties(oldBody,false)");
run('installSession({user:{email:"third@example.test",name:"Synthetic C",org:"C",owner:true}})');
const newRender = run("renderCounterparties(newBody,false)");
newOptions.resolve(optionsB); await tick();
assert.equal(run("cp.options"),optionsB);
assert.equal(run("cp.data"),null);
run("cp.batch=true; renderCounterpartyRows(newBody,false)");
assert.ok(!context.newBody.innerHTML.includes("Previous account record"));
oldOptions.resolve(optionsA); await oldRender;
assert.equal(run("cp.options"),optionsB);
newList.resolve(emptyPage); await newRender;
assert.equal(run("cp.data"),emptyPage);

// A slow list response must not repopulate state after logout/login either.
const oldList = deferred(), latestList = deferred();
let listRequest = 0;
context.controlledRequest = path => path === "counterparties/options" ? Promise.resolve(optionsB) : (++listRequest === 1 ? oldList.promise : latestList.promise);
run("request = controlledRequest");
context.listBodyA = new Element(); context.listBodyB = new Element();
const listRenderA = run("renderCounterparties(listBodyA,false)");
await tick();
run('installSession({user:{email:"fourth@example.test",name:"Synthetic D",org:"D",owner:true}})');
const listRenderB = run("renderCounterparties(listBodyB,false)");
await tick();
const stalePage = {items:[{id:7,name:"Previous account record"}],total:1,page:1,page_size:50};
oldList.resolve(stalePage); await listRenderA;
assert.equal(run("cp.data"),null);
latestList.resolve(emptyPage); await listRenderB;
assert.equal(run("cp.data"),emptyPage);
assert.ok(!context.listBodyB.innerHTML.includes("Previous account record"));
// Exercise actual multipart requests: only the selected file and server token
// cross the API boundary. No client state survives dialog/account changes.
const goodPreview = {preview_token:"synthetic-preview",total:1,to_create:1,duplicates:0,empty_rows:0,error_count:0,can_import:true,errors:[],rows:[{row:1,name:"Synthetic company",address:"",status:"",result:"create",network_name:null}],networks_to_create:0};
const importOptions = {statuses:[{key:"",label:"Не задан"},{key:"new",label:"Контакта не было"}],assignees:[],cities:[],can_manage:true};
context.importBody = new Element(); context.importOptions = importOptions;
const syntheticCredential = "synthetic fixture";
const reply = data => ({ok:true,status:200,json:async () => data});
function openImport() {
  run('installSession({csrf:"synthetic",user:{email:"owner@example.test",name:"Synthetic owner",org:"A",owner:true}}); cp.options=importOptions; importDialog(importBody)');
  const state = run("importState");
  state.nodes.file.files = [{name:"synthetic.json",size:80}];
  state.nodes.file.fire("change");
  return state;
}

let active = openImport();
const delayedPreview = deferred();
let sent;
context.fetch = (_, options) => { sent = options; return delayedPreview.promise; };
context.active = active;
const oldPreviewJob = run("previewImport(active)");
assert.equal(sent.headers["X-CSRFToken"],"synthetic");
assert.equal(sent.headers["Content-Type"],undefined);
assert.equal(sent.body.get("file"),active.file);
assert.equal(active.nodes.file.disabled,true);
assert.equal(active.nodes.confirm.disabled,true);
run('installSession({user:{email:"other@example.test",name:"Synthetic other",org:"B",owner:true}})');
assert.equal(sent.signal.aborted,true);
assert.equal(active.file,null);
assert.equal(active.nodes,null);
assert.equal(dialog.innerHTML,"");
delayedPreview.resolve(reply(goodPreview)); await oldPreviewJob;
assert.equal(run("importState"),null);
assert.equal(active.preview,null);

// Closing the dialog or changing a file while an old preview is in flight
// aborts the request and cannot restore its token or old rows.
for (const transition of ["close","file","workspace","modal"]) {
  active = openImport(); context.active = active;
  const delayed = deferred();
  context.fetch = (_, options) => { sent = options; return delayed.promise; };
  const job = run("previewImport(active)");
  const oldNodes = active.nodes;
  if (transition === "close") dialog.close();
  if (transition === "file") { oldNodes.file.files = [{name:"replacement.xlsx",size:100}]; await oldNodes.file.fire("change"); }
  if (transition === "workspace") { run('section="dashboard"'); await run("workspace()"); }
  if (transition === "modal") run('modal("Другой диалог","<p>Новые данные</p>")');
  assert.equal(sent.signal.aborted,true);
  delayed.resolve(reply(goodPreview)); await job;
  assert.equal(active.preview,null);
  assert.equal(run("canConfirmImport(active)"),false);
  if (transition === "file") {
    assert.equal(active.file.name,"replacement.xlsx");
    assert.equal(active.pending,false);
    assert.equal(oldNodes.preview.innerHTML,"");
  } else assert.equal(active.file,null);
}

active = openImport(); context.active = active;
context.fetch = async () => reply({...goodPreview,error_count:101,can_import:false,errors:[{row:2,message:"Synthetic <error>"}],rows:[{...goodPreview.rows[0],name:"<img src=x onerror=alert(1)>",network_name:"<network>"}]});
await run("previewImport(active)");
assert.equal(run("canConfirmImport(active)"),false);
assert.ok(active.nodes.preview.innerHTML.includes("101"));
assert.ok(active.nodes.preview.innerHTML.includes("первые 1 ошибок из 101"));
assert.ok(active.nodes.preview.innerHTML.includes("&lt;img"));
assert.ok(!active.nodes.preview.innerHTML.includes("<img"));
assert.ok(active.nodes.preview.innerHTML.includes("Не задан"));

// A network failure can safely retry the exact token/file. An expired or
// rejected token is discarded and needs a fresh server preview.
active = openImport(); context.active = active;
context.fetch = async () => reply(goodPreview);
await run("previewImport(active)");
const selectedFile = active.file;
context.fetch = async (_, options) => { sent = options; throw new Error("Synthetic network failure"); };
await run("confirmImport(active)");
assert.equal(sent.body.get("file"),selectedFile);
assert.equal(sent.body.get("preview_token"),goodPreview.preview_token);
assert.equal(run("canConfirmImport(active)"),true);
context.fetch = async () => ({ok:false,status:409,json:async () => ({error:"Предпросмотр истёк"})});
await run("confirmImport(active)");
assert.equal(active.preview,null);
assert.equal(run("canConfirmImport(active)"),false);

// A successful confirmation reports only returned counts and clears the file.
context.fetch = async () => reply(goodPreview);
await run("previewImport(active)");
context.fetch = async () => reply({created:3,skipped:2,networks_created:1});
context.controlledRequest = async path => path === "counterparties/options" ? importOptions : emptyPage;
run("request=controlledRequest");
await run("confirmImport(active)");
assert.equal(active.file,null);
assert.equal(active.preview,null);
assert.equal(active.result.created,3);
assert.ok(active.nodes.result.innerHTML.includes("<b>3</b>"));
assert.equal(active.refreshed,true);

// Downloads are real server responses; closing the modal revokes its blob URL.
active = openImport(); context.active = active;
context.fetch = async () => ({ok:true,blob:async () => ({synthetic:true})});
await run('downloadImportTemplate(active,"xlsx")');
assert.equal(urls.size,1);
assert.equal(links.at(-1).download,"crm-counterparties-template.xlsx");
assert.equal(links.at(-1).clicked,true);
dialog.close();
assert.equal(urls.size,0);

// An imported blank status stays selected when another field is edited;
// manually created records still start with the existing default status.
run("cp.options=importOptions");
assert.match(run('counterpartyForm({status:""})'),/<option value="" selected>/);
assert.match(run("counterpartyForm(null)"),/<option value="new" selected>/);
// Filtering without a status is distinct from showing all statuses. Only the
// filter uses the API sentinel; edits still submit the real blank status.
context.filterBody = new Element();
await run("renderCounterparties(filterBody,false)");
assert.match(context.filterBody.innerHTML,/<option value="">Все статусы<\/option>/);
assert.match(context.filterBody.innerHTML,/<option value="unassigned"[^>]*>Не задан<\/option>/);
assert.ok(!context.filterBody.innerHTML.includes('<option value="" >Не задан'));
run('cp.status="unassigned"');
assert.equal(new URLSearchParams(run("cpQuery()")).get("status"),"unassigned");
run('cp.status=""');
assert.equal(new URLSearchParams(run("cpQuery()")).has("status"),false);
context.dashboardBody = new Element();
run("renderDashboard(dashboardBody)");
assert.ok(!context.dashboardBody.innerHTML.includes("metric-card"));
assert.ok(context.dashboardBody.innerHTML.includes("Пока пусто"));

// All registrations, including invitations, require TOTP setup. Legacy login
// receives a setup challenge and never enters a workspace on password alone.
run('installSession({csrf:"synthetic",user:null}); request=baseRequest; inviteToken="synthetic-invite"; auth("register")');
let setupNode = app.querySelector("#factor").querySelector("#setup-factor");
assert.ok(setupNode.innerHTML.includes("Настроить второй фактор"));
let authCalls = [];
context.fetch = async path => { authCalls.push(path); return reply({mfa_setup:true}); };
const signupForm = app.querySelector("form");
signupForm.formValues = {email:"invite@example.test",password:syntheticCredential};
await signupForm.fire("submit");
assert.equal(authCalls.length,0);
run('auth("login")');
let loginForm = app.querySelector("form");
loginForm.formValues = {email:"legacy@example.test",password:syntheticCredential};
await loginForm.fire("submit");
assert.equal(authCalls.length,1);
assert.ok(app.querySelector("#factor").innerHTML.includes("Подтвердите почту"));
assert.equal(run("session.user"),null);
setupNode = app.querySelector("#factor").querySelector("#setup-factor");
const delayedSetup = deferred();
context.fetch = () => delayedSetup.promise;
const setupJob = setupNode.querySelector('[data-act="setup"]').fire("click");
run('auth("login")');
delayedSetup.resolve(reply({secret:syntheticCredential})); await setupJob;
assert.ok(!setupNode.innerHTML.includes(syntheticCredential));
assert.equal(run("session.user"),null);

const delayedLogin = deferred();
context.fetch = () => delayedLogin.promise;
loginForm = app.querySelector("form");
loginForm.formValues = {email:"legacy@example.test",password:syntheticCredential};
const loginJob = loginForm.fire("submit");
run('auth("register")');
delayedLogin.resolve(reply({ok:true})); await loginJob;
assert.equal(run("session.user"),null);
assert.ok(app.innerHTML.includes("Присоединиться к команде"));

console.log("PASS: session/list isolation, import lifecycle and expiry, multipart confirmation, template cleanup, blank status, empty dashboard, mandatory MFA challenges and stale auth isolation");

// Each working module is delivered before the entry point, with no placeholder
// route masquerading as a connected feature.
const html = readFileSync(new URL("../web/index.html",import.meta.url),"utf8");
for (const module of ["admin-ui.js","work-ui.js","content-ui.js","assistant-ui.js"])
  assert.ok(html.indexOf(module) < html.indexOf('src="./app.js"'));
context.moduleCtx = null; context.cleanupCount = 0;
run('window.CRMFeatures={tasks:async ctx => { moduleCtx=ctx; ctx.body.innerHTML="Working tasks"; ctx.onCleanup(() => { cleanupCount++; }); }}; installSession({csrf:"synthetic",permissions:{"tasks.view":"self"},user:{id:4,email:"module@example.test",name:"Synthetic module",org:"M",org_id:7,owner:false}}); section="tasks"');
context.controlledRequest = async () => ({notifications:[],preferences:{}});
run("request=controlledRequest");
await run("workspace()");
assert.ok(context.moduleCtx);
assert.equal(run("moduleCtx.current()"),true);
assert.equal(run('moduleCtx.can("tasks.view")'),true);
assert.equal(run('moduleCtx.can("counterparties.create")'),false);
run('section="dashboard"'); await run("workspace()");
assert.equal(context.cleanupCount,1);
assert.equal(run("moduleCtx.current()"),false);

// Create/import/delete/export visibility is independent of edit permission.
// Per-record scopes control row inputs even when global edit is granted.
const granularOptions = {...importOptions,can_manage:false,can_create:true,can_edit:false,can_import:false,can_delete:true,can_export:false,can_assign:false};
context.granularOptions = granularOptions;
context.granularBody = new Element();
context.controlledRequest = async path => path === "counterparties/options" ? granularOptions : emptyPage;
run("request=controlledRequest");
await run("renderCounterparties(granularBody,false)");
const granularHeading = app.querySelector(".heading-actions").innerHTML;
assert.ok(granularHeading.includes("create-counterparty"));
assert.ok(granularHeading.includes("trash-counterparties"));
assert.ok(!granularHeading.includes("import-counterparties"));
assert.ok(!granularHeading.includes("export-counterparties"));
context.scopedPage = {...emptyPage,items:[{id:11,name:"<Synthetic scoped>",phone:"",city:"",address:"",status:"",assignee_id:6,version:1,can_edit:false,can_delete:false,can_assign:false}],total:1};
run('cp.options={...granularOptions,can_edit:true}; cp.data=scopedPage; cp.dataContext=captureContext(); renderCounterpartyRows(granularBody)');
const scopedTable = context.granularBody.querySelector(".table-area").innerHTML;
assert.ok(scopedTable.includes("&lt;Synthetic scoped&gt;"));
assert.ok(!scopedTable.includes('data-field="name"'));
assert.ok(!scopedTable.includes('data-archive="11"'));

// Organization transitions erase the old workspace before the switch request
// completes, so old module timers and delayed data cannot repopulate it.
const orgSwitch = deferred();
context.orgSwitch = orgSwitch;
context.controlledRequest = async path => path === "organizations/switch" ? orgSwitch.promise : ({csrf:"next",permissions:{},memberships:[],user:{id:4,name:"Synthetic module",email:"module@example.test",org:"N",org_id:8,owner:false}});
run('request=controlledRequest; cp.data=scopedPage; cp.options=granularOptions');
const oldContext = run("captureContext()");
context.oldContext = oldContext;
const switching = run('changeOrganization("organizations/switch",{org_id:8})');
assert.equal(run("cp.data"),null);
assert.equal(run("cp.options"),null);
assert.equal(run("currentContext(oldContext)"),false);
assert.ok(app.textContent.includes("Обновление организации"));
orgSwitch.resolve({ok:true}); await switching;
assert.equal(run("session.user.org_id"),8);

// The actual administration module has forms connected to the organization
// endpoints and the three distinct old/new-mail identity proof steps.
vm.runInContext(readFileSync(new URL("../web/admin-ui.js",import.meta.url),"utf8"),context);
context.adminCalls = []; context.adminRefreshes = 0;
run('adminCtx={...featureContext(app),user:{id:4,name:"Synthetic member",email:"member@example.test",phone:"",org:"N",org_id:8,owner:false},state:{memberships:[{org_id:8,name:"<Synthetic org>",owner:false}],transfer_targets:[]},current:() => true,changeOrganization:async (path,data)=>adminCalls.push({path,data}),request:async (path,data)=>{adminCalls.push({path,data});return {};},refreshSession:async ()=>{adminRefreshes++;}}; window.CRMAdmin.organizations(adminCtx)');
assert.ok(dialog.innerHTML.includes("&lt;Synthetic org&gt;"));
await dialog.querySelector('[data-act="org-create"]').fire("click");
let adminForm = dialog.querySelector("form");
adminForm.formValues = {name:"Synthetic new organization"};
await adminForm.fire("submit");
assert.equal(context.adminCalls.at(-1).path,"organizations/create");
assert.equal(context.adminCalls.at(-1).data.name,"Synthetic new organization");
run("window.CRMAdmin.profile(adminCtx)");
await dialog.querySelector('[data-act="change-contact"]').fire("click");
adminForm = dialog.querySelector("form");
adminForm.formValues = {email:"new@example.test",phone:"+79001112233",password:syntheticCredential,otp:"000000"};
await adminForm.fire("submit");
adminForm = dialog.querySelector("form"); adminForm.formValues = {code:"00000000"};
await adminForm.fire("submit");
adminForm = dialog.querySelector("form"); adminForm.formValues = {code:"11111111"};
await adminForm.fire("submit");
assert.deepEqual(context.adminCalls.slice(-3).map(c => c.path),["profile/contact/start","profile/contact/verify-old","profile/contact/confirm"]);
assert.equal(context.adminRefreshes,1);
assert.equal(run("adminCtx.user.email"),"member@example.test");

console.log("PASS: feature dispatch and cleanup, per-action and per-record controls, immediate org isolation, organization forms and old/new email verification");

// A server-side rights change invalidates all previously mounted contexts,
// including open dialogs, cached records and module resources.
context.dynamicCleanups = 0;
run('installSession({csrf:"current",permissions:{"tasks.view":"self","tasks.create":"self"},memberships:[],org_settings:{},user:{id:4,name:"Synthetic member",email:"member@example.test",org:"N",org_id:8,owner:false}}); dynamicCtx=featureContext(app); dynamicCtx.onCleanup(()=>dynamicCleanups++); cp.data=scopedPage; modal("Old rights","<p>Private data</p>")');
context.controlledRequest = async () => ({csrf:"fresh",permissions:{"tasks.view":"self"},memberships:[],org_settings:{},user:{id:4,name:"Synthetic member",email:"member@example.test",org:"N",org_id:8,owner:false}});
run('request=controlledRequest');
await run('recheckAccess()');
assert.equal(context.dynamicCleanups,1);
assert.equal(run('dynamicCtx.current()'),false);
assert.equal(run('dynamicCtx.can("tasks.create")'),false);
assert.equal(run('can("tasks.create")'),false);
assert.equal(run('cp.data'),null);
assert.equal(dialog.open,false);
assert.ok(!dialog.innerHTML.includes('Private data'));
run('session.permissions["tasks.create"]="unexpected"');
assert.equal(run('can("tasks.create")'),false);

// Pending module JSON and multipart requests are aborted on session changes;
// old contexts cannot start writes against a newly selected organization.
for (const kind of ['json','multipart']) {
  const delayed = deferred(); let boundaryCalls = 0;
  context.fetch = (_,options) => { boundaryCalls++; sent=options; return delayed.promise; };
  run('request=baseRequest; boundCtx=featureContext(app)');
  const pending = run(kind === 'json' ? 'boundCtx.request("work/tasks",{title:"Synthetic"})' : 'boundCtx.upload("content/media/photos/",new FormData())');
  const outcome = pending.then(() => null,error => error);
  assert.equal(sent.signal.aborted,false);
  run('installSession({csrf:"changed",permissions:{},user:{id:4,name:"Synthetic member",email:"member@example.test",org:"Other",org_id:9,owner:false}})');
  assert.equal(sent.signal.aborted,true);
  delayed.resolve(reply({ok:true}));
  assert.match((await outcome).message,/Сессия изменилась|Раздел изменился/);
  await assert.rejects(run('boundCtx.request("work/tasks",{title:"Never sent"})'),/Раздел изменился/);
  assert.equal(boundaryCalls,1);
}

// Private modal resources stop immediately when another modal replaces them.
context.modalDisposals = 0;
run('resourceCtx=featureContext(app); modal("First","<p>Capture</p>"); resourceCtx.onModalCleanup(()=>modalDisposals++); modal("Second","<p>Safe</p>")');
assert.equal(context.modalDisposals,1);
run('resourceCtx.onModalCleanup(()=>modalDisposals++); dialog.close()');
assert.equal(context.modalDisposals,2);

// A delegated manager can edit only their own reporting branch. The client
// sends User IDs for profiles and Membership IDs for reporting edges.
const syntheticStaff = {permission_keys:['tasks.create','reports.review'],roles:[{id:7,name:'Менеджер',permissions:{'tasks.create':'self'}}],members:[
  {id:1,membership_id:10,name:'Synthetic owner',email:'owner@example.test',owner:true,roles:[],managers:[],permissions:{}},
  {id:2,membership_id:20,name:'Synthetic head',email:'head@example.test',owner:false,roles:[7],managers:[10],permissions:{}},
  {id:3,membership_id:30,name:'Synthetic child',email:'child@example.test',owner:false,roles:[7],managers:[20],permissions:{'reports.review':'deny'}},
  {id:4,membership_id:40,name:'Synthetic sibling',email:'sibling@example.test',owner:false,roles:[7],managers:[10],permissions:{}},
]};
context.syntheticStaff = syntheticStaff; context.staffBody = new Element(); context.adminCalls=[];
run('staffCtx={...featureContext(staffBody),current:()=>true,user:{id:2,name:"Synthetic head",owner:false},permissions:{"staff.view":"org","staff.manage":"team","staff.hierarchy":"team"},request:async(path,data)=>{adminCalls.push({path,data});return syntheticStaff;},refresh:async()=>{},refreshSession:async()=>{}}');
await run('window.CRMAdmin.staff(staffCtx)');
let staffPanel = context.staffBody.querySelector('.staff-panel');
assert.ok(staffPanel.innerHTML.includes('data-act="member-3"'));
assert.ok(!staffPanel.innerHTML.includes('data-act="member-4"'));
assert.ok(!staffPanel.innerHTML.includes('data-act="member-1"'));
await staffPanel.querySelector('[data-act="member-3"]').fire('click');
assert.ok(!dialog.innerHTML.includes('member-grants'));
adminForm=dialog.querySelector('form'); adminForm.formValues={position:'Руководитель точки',timezone:''};
await adminForm.fire('submit');
assert.equal(context.adminCalls.at(-1).path,'members/3');
assert.equal(context.adminCalls.at(-1).data.action,'profile');
await staffPanel.querySelector('[data-act="member-3"]').fire('click');
await dialog.querySelector('[data-act="managers"]').fire('click');
adminForm=dialog.querySelector('form'); adminForm.collections.set('[name=manager]:checked',[{value:'20'}]);
await adminForm.fire('submit');
assert.equal(context.adminCalls.at(-1).path,'hierarchy');
assert.equal(context.adminCalls.at(-1).data.member_id,30);
assert.equal(context.adminCalls.at(-1).data.manager_ids[0],20);

// Owners can assign roles, individual scoped grants and transfer open work
// without mixing the public User IDs with the Membership IDs.
run('staffCtx.user={id:1,name:"Synthetic owner",owner:true}');
await run('window.CRMAdmin.staff(staffCtx)');
staffPanel=context.staffBody.querySelector('.staff-panel');
await staffPanel.querySelector('[data-act="member-3"]').fire('click');
await dialog.querySelector('[data-act="member-roles"]').fire('click');
adminForm=dialog.querySelector('form'); adminForm.collections.set('[name=role]:checked',[{value:'7'}]);
await adminForm.fire('submit');
assert.equal(context.adminCalls.at(-1).data.roles[0],7);
await staffPanel.querySelector('[data-act="member-3"]').fire('click');
await dialog.querySelector('[data-act="member-grants"]').fire('click');
adminForm=dialog.querySelector('form');
adminForm.collections.set('[data-permission]',[{value:'team',dataset:{permission:'tasks.create'}},{value:'deny',dataset:{permission:'reports.review'}}]);
await adminForm.fire('submit');
assert.equal(context.adminCalls.at(-1).data.permissions['tasks.create'],'team');
assert.equal(context.adminCalls.at(-1).data.permissions['reports.review'],'deny');
await staffPanel.querySelector('[data-act="member-3"]').fire('click');
await dialog.querySelector('[data-act="offboard"]').fire('click');
adminForm=dialog.querySelector('form'); adminForm.formValues={transfer_to:'2'};
await adminForm.fire('submit');
assert.equal(context.adminCalls.at(-1).path,'members/3');
assert.equal(context.adminCalls.at(-1).data.transfer_to,2);
assert.equal(context.adminCalls.at(-1).data.action,'remove');

// Organization settings expose actual AI enablement, bounded spend and action
// policy, while preserving server-selected models and separate contact roles.
context.settingsBody=new Element(); context.adminCalls=[];
run('settingsCtx={...staffCtx,body:settingsBody,user:{id:1,name:"Synthetic owner",org:"N",owner:true},request:async(path,data)=>{adminCalls.push({path,data});return {name:"N",settings:{ai:{model:"server-model",enabled:false,actions:[]}}};}}');
await run('window.CRMAdmin.settings(settingsCtx)');
assert.ok(context.settingsBody.innerHTML.includes('name="ai_enabled"'));
assert.ok(context.settingsBody.innerHTML.includes('name="contact_roles"'));
adminForm=context.settingsBody.querySelector('form');
adminForm.formValues={org_name:'N2',timezone:'Europe/Moscow',work_start:'09:00',work_end:'18:00',lunch_start:'12:00',lunch_end:'14:00',lunch_minutes:'60',report_wait_hours:'3',quiet_start:'21:00',quiet_end:'07:00',assistant_policy:'confirm',route_start:'Офис',route_end:'Дом',contact_roles:'Закупщик\nПартнёр\nЗакупщик',ai_budget:'50.00',ai_max_tokens:'1024'};
adminForm.querySelector('[name=ai_enabled]').checked=true;
adminForm.collections.set('[name=weekday]:checked',[{value:'0'},{value:'1'},{value:'2'},{value:'3'},{value:'4'}]);
adminForm.collections.set('[name=ai_action]:checked',[{value:'tasks.create'}]);
await adminForm.fire('submit');
const settingsRequest=context.adminCalls.at(-1);
assert.equal(settingsRequest.path,'settings');
assert.equal(settingsRequest.data.settings.ai.enabled,true);
assert.equal(settingsRequest.data.settings.ai.model,'server-model');
assert.equal(settingsRequest.data.settings.ai.max_tokens,1024);
assert.equal(settingsRequest.data.settings.ai.actions[0],'tasks.create');
assert.equal(settingsRequest.data.settings.contact_roles.length,2);
assert.equal(settingsRequest.data.settings.schedule.weekdays.length,5);

// Notification text is encoded, urgent acknowledgement uses the real API,
// and delayed polls cannot repaint a rail after its lifecycle ended.
context.notificationCleanups=[]; context.notificationAlive=true; context.notificationCalls=[];
const initialNotification=deferred(); context.initialNotification=initialNotification;
run('noticeCtx={current:()=>notificationAlive,onCleanup:fn=>notificationCleanups.push(fn),request:async(path,data)=>{notificationCalls.push({path,data});if(notificationCalls.length===1)return initialNotification.promise;return {notifications:[],preferences:{}};}}; startNotifications(noticeCtx)');
let rail=context.document.body.children.at(-1);
const ackButton=new Element('BUTTON'); ackButton.dataset.ack='42';
rail.collections.set('[data-ack]',[ackButton]);
initialNotification.resolve({notifications:[{id:42,title:'<Urgent task>',body:'Synthetic <body>',kind:'urgent_task',requires_ack:true,signal_sequence:1}],preferences:{sound:false}});
await tick();
assert.ok(rail.innerHTML.includes('&lt;Urgent task&gt;'));
assert.ok(!rail.innerHTML.includes('<Urgent task>'));
assert.ok(rail.innerHTML.includes('Увидел'));
await ackButton.onclick();
assert.equal(context.notificationCalls.at(-2).path,'work/notifications/42/ack');
assert.equal(context.notificationCalls.at(-2).data.action,'ack');
const timersBefore=intervals.size;
run('notificationAlive=false; notificationCleanups.forEach(fn=>fn())');
assert.equal(rail.isConnected,false);
assert.equal(intervals.size,timersBefore-1);
const delayedNotification=deferred(); context.delayedNotification=delayedNotification;
run('notificationAlive=true; notificationCleanups=[]; noticeCtx.request=async()=>delayedNotification.promise; startNotifications(noticeCtx)');
rail=context.document.body.children.at(-1);
run('notificationAlive=false; notificationCleanups.forEach(fn=>fn())');
delayedNotification.resolve({notifications:[{id:99,title:'Previous organization',body:'Private'}],preferences:{}});
await tick();
assert.equal(rail.innerHTML,'');
assert.equal(rail.isConnected,false);

console.log('PASS: dynamic rights refresh, aborted module requests, modal resource cleanup, scoped staff administration, role/user grants, hierarchy IDs, offboarding, organization AI/contact settings and notification lifecycle');

// A state refresh started before an organization switch must not reinstall
// its old organization while the switch itself is still in flight.
const staleAccessState=deferred(), delayedSwitch=deferred();
let accessReads=0;
context.controlledRequest=async path => {
  if(path==='organizations/switch')return delayedSwitch.promise;
  if(path==='state')return ++accessReads===1?staleAccessState.promise:{csrf:'new',permissions:{},memberships:[],org_settings:{},user:{id:4,name:'Synthetic member',email:'member@example.test',org:'Fresh org',org_id:11,owner:false}};
  return {notifications:[],preferences:{}};
};
run('request=controlledRequest');
const checking=run('recheckAccess()');
const moving=run('changeOrganization("organizations/switch",{org_id:11})');
staleAccessState.resolve({csrf:'old',permissions:{'tasks.create':'org'},user:{id:4,name:'Synthetic member',email:'member@example.test',org:'Previous org',org_id:9,owner:false}});
await checking;
assert.ok(app.textContent.includes('Обновление организации'));
assert.equal(run('cp.data'),null);
delayedSwitch.resolve({ok:true});await moving;
assert.equal(run('session.user.org_id'),11);
assert.equal(run('can("tasks.create")'),false);
console.log('PASS: stale access refresh cannot undo an in-flight organization switch');

// Native audio streaming is restricted to authenticated media on the fixed
// API origin; a server record cannot redirect the player to another service.
run('streamCtx=featureContext(app)');
const mediaPath='content/media/12345678-1234-1234-1234-123456789abc/download/';
context.mediaPath=mediaPath;
assert.equal(run('streamCtx.mediaURL(mediaPath)'),'https://crm.example.test/api/'+mediaPath);
for (const path of ['https://other.example.test/recording','content/media/../../logout','content/media/12345678-1234-1234-1234-123456789abc/download/?redirect=elsewhere','assistant/status']) {
  context.badMediaPath=path;
  assert.throws(()=>run('streamCtx.mediaURL(badMediaPath)'),/Файл недоступен/);
}
run('installSession({user:null})');
assert.throws(()=>run('streamCtx.mediaURL(mediaPath)'),/Раздел изменился/);
console.log('PASS: native audio URL origin/path and session guards');

// The Android shell can save only fixed same-origin HTTPS downloads. It gets
// no token or blob URL, and an obsolete workspace cannot start a download.
run('installSession({user:{id:4,name:"Synthetic member",org:"Synthetic org"}}); window.navigator={userAgent:"Synthetic SostavAndroid/1.0"}; androidCtx=featureContext(app)');
const androidLinksBefore=links.length;
await run('androidCtx.download("counterparties/export","synthetic.csv")');
assert.equal(links.length,androidLinksBefore+1);
assert.equal(links.at(-1).href,'https://crm.example.test/api/counterparties/export');
assert.equal(links.at(-1).download,'synthetic.csv');
assert.equal(links.at(-1).clicked,true);
for (const path of ['https://other.example.test/file','../logout','counterparties/export?token=synthetic','content/media/12345678-1234-1234-1234-123456789abc/download/?redirect=elsewhere']) {
  context.badDownload=path;
  await assert.rejects(run('androidCtx.download(badDownload,"file")'),/Файл недоступен/);
}
run('location.origin="https://other.example.test"');
await assert.rejects(run('androidCtx.download("counterparties/export","file")'),/Файл недоступен/);
run('location.origin="https://crm.example.test"; installSession({user:null})');
await assert.rejects(run('androidCtx.download("counterparties/export","file")'),/Раздел изменился/);
assert.equal(links.length,androidLinksBefore+1);
console.log('PASS: Android direct download origin/path and stale-session guards');

// Replaced quick-action sheets must not send a stale submit into a new
// organization, even before the server performs its own isolation checks.
context.quickCalls=[];
run('installSession({user:{id:4,name:"Synthetic member",org:"A",owner:true}});cp.options={can_manage:true,statuses:[{key:"new",label:"New"}]};request=async(path,data)=>{quickCalls.push({path,data});return {};};quickCounterparty({id:9,name:"Synthetic record",status:"new",version:1,can_edit:true},"status",app)');
const obsoleteQuickForm=dialog.querySelector('form');obsoleteQuickForm.formValues={value:'new'};
run('installSession({user:{id:4,name:"Synthetic member",org:"B",owner:true}})');
await obsoleteQuickForm.fire('submit');
assert.equal(context.quickCalls.length,0);
console.log('PASS: replaced phone quick-action form cannot submit into a new organization');
