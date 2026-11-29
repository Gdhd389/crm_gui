import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Exercise the shipped client with controlled network timing and a tiny DOM.
// No credentials, personal data, browser packages or external service are used.
class Element {
  constructor() { this.isConnected = true; this.innerHTML = ""; this.value = ""; this.dataset = {}; this.nodes = new Map(); this.classList = {add(){},remove(){},toggle(){}}; }
  querySelector(key) { if (!this.nodes.has(key)) this.nodes.set(key, new Element()); return this.nodes.get(key); }
  querySelectorAll() { return []; }
  addEventListener() {}
  setAttribute() {}
  removeAttribute() {}
  insertAdjacentHTML(_, value) { this.innerHTML += value; }
  replaceChildren() { this.innerHTML = ""; }
  close() { this.open = false; }
  remove() { this.isConnected = false; }
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return {promise,resolve}; }
const app = new Element(), dialog = new Element();
const context = vm.createContext({
  URL, URLSearchParams, Intl, setTimeout, clearTimeout,
  window:{CRM_API_ORIGIN:"https://crm.example.test"},
  location:{hash:"",pathname:"/",search:"",origin:"https://crm.example.test"},
  history:{replaceState(){}},
  document:{querySelector:key => key === "#dialog" ? dialog : key === "#app" ? app : null},
});
const source = readFileSync(new URL("../web/app.js",import.meta.url),"utf8").replace(/\nstart\(\);\s*$/, "");
vm.runInContext(source,context);
const run = code => vm.runInContext(code,context);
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
console.log("PASS: session reset, stale options isolation, stale list isolation");
