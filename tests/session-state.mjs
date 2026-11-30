import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Exercise the shipped client with controlled network timing and a tiny DOM.
// No credentials, personal data, browser packages or external service are used.
class Element {
  constructor(tagName = "DIV") { this.isConnected = true; this.nodes = new Map(); this.listeners = new Map(); this.attributes = new Map(); this.innerHTML = ""; this.value = ""; this.dataset = {}; this.tagName = tagName; this.classList = {add(){},remove(){},toggle(){}}; }
  set innerHTML(value) { this.html = value; this.nodes.clear(); }
  get innerHTML() { return this.html; }
  querySelector(key) { if (!this.nodes.has(key)) this.nodes.set(key, new Element(key.includes("data-act") || key === ".close" || key === "button" ? "BUTTON" : "DIV")); return this.nodes.get(key); }
  querySelectorAll(selector) { return selector === "button" ? [...this.nodes.values()].flatMap(node => [...(node.tagName === "BUTTON" ? [node] : []), ...node.querySelectorAll(selector)]) : []; }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  fire(type) { return Promise.all((this.listeners.get(type) || []).map(fn => fn({currentTarget:this,preventDefault(){}}))); }
  setAttribute(key, value) { this.attributes.set(key, value); }
  removeAttribute(key) { this.attributes.delete(key); }
  insertAdjacentHTML(_, value) { this.innerHTML += value; }
  replaceChildren() { this.innerHTML = ""; }
  showModal() { this.open = true; }
  close() { this.open = false; this.fire("close"); }
  append() {}
  click() { this.clicked = true; }
  focus() {}
  reportValidity() { return true; }
  remove() { this.isConnected = false; }
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return {promise,resolve}; }
const app = new Element(), dialog = new Element();
const urls = new Set(), links = [];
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
  URL:TestURL, URLSearchParams, Intl, setTimeout, clearTimeout, AbortController, FormData:TestFormData,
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
