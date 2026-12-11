"use strict";
const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const api = window.CRM_API_ORIGIN ? new URL(window.CRM_API_ORIGIN).origin : null;
const authPage = api ? new URL("/auth/", api) : null;
const phoneLayout = () => !!window.matchMedia?.("(max-width:760px), (max-width:1024px) and (pointer:coarse)").matches;
const nativeAppMenu = () => /SostavAndroid\//.test(window.navigator?.userAgent || "") ? '<a class="native-app-menu secondary" href="sostav://app-menu" aria-label="Меню приложения">Меню приложения</a>' : '';
// Android uses the system document picker for authenticated downloads.
// No JavaScript bridge or bearer token is used.
function nativeDownload(path, filename) {
  if (!/SostavAndroid\//.test(window.navigator?.userAgent || "")) return false;
  if (!api || location.origin !== api || !session?.user || !/^(?:counterparties\/export|counterparties\/import\/template\?format=(?:xlsx|json)|content\/media\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/download\/)$/i.test(path)) throw new Error("Файл недоступен.");
  const link = document.createElement("a");
  link.href = api + "/api/" + path; link.download = filename || "crm-export";
  document.body.append(link); link.click(); link.remove();
  return true;
}
let inviteToken =
  new URLSearchParams(location.hash.slice(1)).get("invite") || "";
if (inviteToken)
  history.replaceState(null, "", location.pathname + location.search);
let sessionEpoch = 0;
let modalEpoch = 0;
let authEpoch = 0;
let session,
  staff,
  section,
  staffTab = "members",
  search = "";
const titles = {
  dashboard: "Дашборд",
  counterparties: "Контрагенты",
  knowledge: "База знаний",
  tasks: "Задачи",
  map: "Карта",
  assistant: "ИИ-помощник",
  reports: "Отчёты",
  staff: "Управление персоналом",
  settings: "Настройки организации",
};
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const brand =
  '<div class="brand"><span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>Состав <small>CRM</small></div>';
const avatar = (name, image = "") =>
  /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) ? '<img class="avatar avatar-image" src="' + esc(image) + '" alt="">' :
  '<span class="avatar" aria-hidden="true">' +
  esc(
    String(name || "Сотрудник")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((n) => n[0])
      .join("")
      .toUpperCase(),
  ) +
  "</span>";
const field = (label, name, type = "text", attrs = "") =>
  "<label>" +
  label +
  '<input name="' +
  name +
  '" type="' +
  type +
  '" ' +
  attrs +
  "></label>";
const btn = (label, id, cls = "btn") =>
  '<button type="button" class="' +
  cls +
  '" data-act="' +
  id +
  '">' +
  label +
  "</button>";
const submit = (label) =>
  '<p role="alert" class="error"></p><button class="btn" type="submit">' +
  label +
  "</button>";
function action(root, id, fn) {
  root.querySelector('[data-act="' + id + '"]')?.addEventListener("click", fn);
}
async function request(path, data, signal) {
  const epoch = sessionEpoch, workspaceAtRequest = workspaceVersion;
  const options = { credentials: "include", cache: "no-store", signal };
  if (data !== undefined)
    Object.assign(options, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": session.csrf,
      },
      body: JSON.stringify(data),
    });
  const response = await fetch(api + "/api/" + path, options);
  const body = await response.json().catch(() => ({}));
  if (epoch !== sessionEpoch) throw new Error("Сессия изменилась. Повторите действие.");
  if (workspaceAtRequest !== workspaceVersion) throw new Error("Раздел изменился. Повторите действие.");
  if (!response.ok) {
    const error = new Error(body.error || "Сервис временно недоступен.");
    error.status = response.status;
    if (response.status === 401 && session?.user) expireSession();
    else if (response.status === 403 && session?.user) recheckAccess();
    throw error;
  }
  return body;
}
let accessCheckPending = false;
function expireSession() {
  installSession({user:null}); app.textContent = "Сессия завершена. Загрузка входа…"; start(false);
}
async function recheckAccess() {
  if (accessCheckPending || !session?.user) return;
  accessCheckPending = true; const epoch = sessionEpoch, workspaceAtCheck = workspaceVersion;
  try {
    const next = await request("state"); if (epoch !== sessionEpoch || workspaceAtCheck !== workspaceVersion) return;
    if (JSON.stringify([next.user,next.permissions,next.memberships,next.org_settings]) !== JSON.stringify([session.user,session.permissions,session.memberships,session.org_settings])) {
      installSession(next); if (next.user) await workspace(); else auth("login");
    }
  } catch {} finally { accessCheckPending = false; }
}
function bindForm(root, fn) {
  const form = root.querySelector("form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = form.querySelector("[type=submit]");
    if (button.disabled) return;
    const buttons = [...form.querySelectorAll("button")];
    const previouslyDisabled = buttons.map(control => control.disabled);
    buttons.forEach(control => { control.disabled = true; });
    const error = form.querySelector(".error");
    error.textContent = "";
    try {
      await fn(Object.fromEntries(new FormData(form)), form);
    } catch (err) {
      error.textContent = err.message;
    } finally {
      buttons.forEach((control,index) => { control.disabled = previouslyDisabled[index]; });
    }
  });
}
function modal(title, html) {
  cleanupModal();
  clearImportState();
  dialog.classList.remove("import-dialog", "wide-dialog", "phone-record", "phone-menu-dialog", "phone-action-sheet");
  dialog.removeAttribute("aria-busy");
  modalEpoch++;
  dialog.innerHTML =
    '<div class="dialog-head"><h2 id="dialog-title">' +
    esc(title) +
    "</h2>" +
    btn("×", "close", "close") +
    "</div>" +
    html;
  dialog.querySelector(".close").ariaLabel = "Закрыть";
  action(dialog, "close", () => dialog.close());
  if (!dialog.open) dialog.showModal();
  return dialog;
}
function auth(mode) {
  const ownAuth = ++authEpoch, ownSession = sessionEpoch;
  const currentAuth = () => ownAuth === authEpoch && ownSession === sessionEpoch;
  const signup = mode === "register",
    creating = signup && !inviteToken;
  let needsSetup = signup;
  const mailFields = '<div id="mail" class="stack">' + btn("Получить код на почту", "mail", "secondary") +
    field("Код из письма", "mail_code", "text", 'required inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="one-time-code"') + '<p class="meta" role="status"></p></div>';
  const title = signup
    ? creating
      ? "Создать организацию"
      : "Присоединиться к команде"
    : "Вход в CRM";
  app.innerHTML =
    '<main class="auth"><aside class="cover">' +
    brand + nativeAppMenu() +
    '<div class="art" aria-hidden="true"><i></i><i></i><i></i><i></i></div><p class="cover-title">Рабочее пространство <em>команды</em></p></aside><section class="auth-pane"><div class="auth-inner"><h1>' +
    title +
    '</h1><p class="hint">' +
    (signup
      ? creating
        ? "Вы станете создателем организации."
        : "Используйте почту, для которой создано приглашение."
      : "Введите почту и пароль рабочего аккаунта.") +
    '</p><form method="post" class="stack">' +
    (creating
      ? field(
          "Название организации",
          "org",
          "text",
          'required maxlength="100" autocomplete="organization"',
        )
      : "") +
    (signup
      ? field(
          "ФИО",
          "name",
          "text",
          'required maxlength="120" autocomplete="name"',
        )
      : "") +
    field(
      "Электронная почта",
      "email",
      "email",
      'required maxlength="150" autocomplete="username"',
    ) +
    (signup ? mailFields : "") +
    field(
      "Пароль",
      "password",
      "password",
      'required maxlength="128" ' +
        (signup
          ? 'minlength="12" placeholder="От 12 символов" autocomplete="new-password"'
          : 'autocomplete="current-password"'),
    ) +
    '<div id="factor" class="stack"></div>' +
    submit(signup ? "Зарегистрироваться" : "Войти") +
    '</form><div class="foot">' +
    (signup ? "Есть аккаунт?" : "Впервые здесь?") +
    btn(
      signup
        ? "Войти"
        : inviteToken
          ? "Принять приглашение"
          : "Создать организацию",
      "switch",
      "link",
    ) +
    "</div></div></section></main>";
  const factor = app.querySelector("#factor");
  const otp = field(
    "Код из приложения",
    "otp",
    "text",
    'required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"',
  );
  function bindMail() {
    action(app, "mail", async (e) => {
      if (!currentAuth()) return;
      const button = e.currentTarget,
        input = app.querySelector("[name=email]"),
        message = app.querySelector("#mail [role=status]");
      if (!input.reportValidity()) return;
      button.disabled = true;
      try {
        const reply = await request("email-code", { email: input.value, purpose: signup ? "register" : "login" });
        if (!currentAuth()) return;
        message.textContent = reply.local_mailbox
          ? "Тестовое письмо сохранено в папке var/mail сервера."
          : "Проверьте входящие письма. Код действует 10 минут.";
      } catch (err) {
        if (currentAuth()) message.textContent = err.message;
      } finally {
        if (currentAuth()) button.disabled = false;
      }
    });
  }
  function showSetup() {
    needsSetup = true;
    factor.innerHTML = (signup ? '' : '<p class="meta">Для входа настройте второй фактор. Подтвердите почту и добавьте ключ в приложение-аутентификатор.</p>' + mailFields) + '<div id="setup-factor" class="stack"></div>';
    const setup = factor.querySelector("#setup-factor");
    setup.innerHTML =
      btn("Настроить второй фактор", "setup", "secondary") +
      '<p class="error" role="alert"></p>';
    if (!signup) bindMail();
    action(setup, "setup", async (e) => {
      if (!currentAuth()) return;
      e.currentTarget.disabled = true;
      try {
        const result = await request("setup", {});
        if (!currentAuth()) return;
        setup.innerHTML =
          '<p class="meta">Добавьте ключ в приложение-аутентификатор и введите шестизначный код.</p><code class="key">' +
          esc(result.secret) +
          "</code>" +
          otp;
      } catch (err) {
        if (currentAuth()) {
          setup.querySelector(".error").textContent = err.message;
          setup.querySelector("button").disabled = false;
        }
      }
    });
  }
  if (signup) { bindMail(); showSetup(); }
  action(app, "switch", () => auth(signup ? "login" : "register"));
  bindForm(app, async (values) => {
    if (!currentAuth()) return;
    if (needsSetup && !values.otp)
      throw new Error("Настройте второй фактор и введите код из приложения.");
    const answer = await request(signup ? "register" : "login", {
      ...values,
      invite: inviteToken,
    });
    if (!currentAuth()) return;
    if (answer.mfa_setup) {
      showSetup();
      return;
    }
    if (answer.mfa) {
      factor.innerHTML = otp;
      factor.querySelector("input").focus();
      return;
    }
    const next = await request("state");
    if (!currentAuth()) return;
    if (!next.user) throw new Error("Подтвердите вход вторым фактором.");
    inviteToken = "";
    installSession(next);
    if (new URL(session.frontend, location.origin).origin !== location.origin)
      location.replace(session.frontend);
    else await workspace();
  });
}
const iconPaths = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="11" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="18" width="7" height="3" rx="1"/>',
  counterparties: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
  knowledge: '<path d="M4 3h6a3 3 0 0 1 3 3v15a4 4 0 0 0-4-2H3V4a1 1 0 0 1 1-1ZM20 3h-4a3 3 0 0 0-3 3v15a4 4 0 0 1 4-2h4V4a1 1 0 0 0-1-1Z"/>',
  tasks: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18m-13 5 2 2 5-5"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
  assistant: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/>',
  reports: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6M8 13h8m-8 4h5"/>',
  staff: '<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2M4 8a3 3 0 0 0-1 5m17-5a3 3 0 0 1 1 5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>',
  filter: '<path d="M4 6h16M7 12h10m-7 6h4"/>',
  open: '<path d="M14 3h7v7m0-7L11 13M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5"/>',
  archive: '<rect x="3" y="3" width="18" height="4" rx="1"/><path d="M5 7v13h14V7m-10 4h6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  back: '<path d="m14 5-7 7 7 7M7 12h14"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-9 12h6"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Zm-4 9 3 3 5-6"/>',
};
const icon = (key) => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (iconPaths[key] || iconPaths.tasks) + '</svg>';
const cp = {
  page: 1, q: "", status: "", city: "", assignee: "",
  selected: new Set(), batch: false, data: null, options: null, request: 0,
};
let lastMobileCRM = "counterparties";
let workspaceVersion = 0;
let workspaceCleanups = [];
let modalCleanups = [];
function cleanupWorkspace() { for (const fn of workspaceCleanups.splice(0)) { try { fn(); } catch {} } }
function cleanupModal() { for (const fn of modalCleanups.splice(0)) { try { fn(); } catch {} } }
function can(permission) {
  if (!api || !session?.user?.org) return false;
  if (session.user.owner) return true;
  const grant = session.permissions?.[permission];
  return ["self","team","org"].includes(grant);
}
function featureContext(body, extraCurrent, cleanup = workspaceCleanups) {
  const context = captureContext();
  const current = () => currentContext(context, body) && (!extraCurrent || extraCurrent());
  const requireCurrent = () => { if (!current()) throw new Error("Раздел изменился. Повторите действие."); };
  const scopedRequest = async (path,data) => {
    requireCurrent();
    const controller = new AbortController();
    const cancel = () => controller.abort(); cleanup.push(cancel);
    try { const value = await request(path,data,controller.signal); requireCurrent(); return value; }
    finally { const index = cleanup.indexOf(cancel); if (index >= 0) cleanup.splice(index,1); }
  };
  const scopedFile = async (path,options) => {
    requireCurrent();
    const controller = new AbortController();
    const cancel = () => controller.abort(); cleanup.push(cancel);
    try { const value = await importRequest(path,{...options,signal:controller.signal}); requireCurrent(); return value; }
    finally { const index = cleanup.indexOf(cancel); if (index >= 0) cleanup.splice(index,1); }
  };
  return {body,request:scopedRequest,esc,modal:(title,html) => { requireCurrent(); return modal(title,html); },toast:(message,error) => { if (current()) toast(message,error); },current,user:session.user,permissions:session.permissions || {},state:session,
    can:permission => current() && can(permission),bindForm,btn,field,action,avatar,changeOrganization:async (path,data) => { requireCurrent(); return changeOrganization(path,data); },
    logout: async () => { await scopedRequest("logout",{}); if (!current()) return; installSession({user:null}); inviteToken = ""; await start(false); },
    navigate: key => { if (current()) { section = key; workspace(); } },
    refresh: () => current() ? workspace() : Promise.resolve(),
    refreshSession: async () => { const next = await scopedRequest("state"); if (current()) { installSession(next); if (next.user) await workspace(); else await start(false); } },
    onCleanup: fn => { if (current()) cleanup.push(fn); else fn(); },
    onModalCleanup: fn => { if (current() && dialog.open) modalCleanups.push(fn); else fn(); },
    upload: (path,form) => scopedFile(path,{form}),
    blob: path => scopedFile(path,{blob:true}),
    mediaURL: path => {
      requireCurrent();
      if (typeof path !== "string" || !/^content\/media\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/download\/$/i.test(path)) throw new Error("Файл недоступен.");
      return api + "/api/" + path;
    },
    download: async (path,filename) => {
      requireCurrent();
      if (nativeDownload(path,filename)) return;
      const blob = await scopedFile(path,{blob:true});
      const href = URL.createObjectURL(blob); const link = document.createElement("a");
      link.href = href; link.download = filename || "crm-export"; document.body.append(link); link.click(); link.remove();
      const timer = setTimeout(() => URL.revokeObjectURL(href),1000);
      cleanup.push(() => { clearTimeout(timer); URL.revokeObjectURL(href); });
    },
  };
}
async function changeOrganization(path,data) {
  const epoch = sessionEpoch;
  cleanupWorkspace(); cleanupModal(); clearImportState();
  workspaceVersion++; modalEpoch++;
  cp.request++; cp.data = cp.options = cp.dataContext = null; cp.selected.clear(); staff = null;
  if (dialog.open) dialog.close(); dialog.replaceChildren(); app.textContent = "Обновление организации…";
  let failure;
  try { await request(path,data); } catch (err) { failure = err; }
  if (epoch !== sessionEpoch) return;
  try {
    const next = await request("state"); if (epoch !== sessionEpoch) return;
    installSession(next); if (next.user) await workspace(); else await start(false);
    if (failure) toast(failure.message,true);
  } catch (err) { if (epoch === sessionEpoch) app.textContent = "Не удалось загрузить организацию. Обновите страницу."; }
}
function captureContext() { return {session:sessionEpoch, workspace:workspaceVersion}; }
function currentContext(context, body) { return !!context && context.session === sessionEpoch && context.workspace === workspaceVersion && (!body || body.isConnected); }
function installSession(next) {
  cleanupWorkspace(); cleanupModal();
  notificationSignals.clear();
  clearImportState();
  authEpoch++;
  sessionEpoch++;
  workspaceVersion++;
  session = next;
  modalEpoch++;
  if (dialog.open) dialog.close();
  dialog.replaceChildren();
  cp.request++;
  cp.data = cp.options = cp.dataContext = null;
  cp.page = 1; cp.q = cp.status = cp.city = cp.assignee = "";
  cp.selected.clear(); cp.batch = false;
  staff = null; search = ""; section = null;
  lastMobileCRM = "counterparties";
  document.querySelector("#toast")?.remove();
}
let toastTimer;
function toast(message, error = false) {
  let node = document.querySelector("#toast");
  if (!node) {
    node = document.createElement("div");
    node.id = "toast";
    node.setAttribute("role", "status");
    document.body.append(node);
  }
  clearTimeout(toastTimer);
  node.className = "toast" + (error ? " toast-error" : "");
  node.textContent = message;
  node.hidden = false;
  toastTimer = setTimeout(() => { node.hidden = true; }, error ? 8500 : 5000);
}
function orgDialog() {
  if (!api) { toast("Сервер CRM не подключён. Организации доступны в рабочей сессии."); return; }
  window.CRMAdmin?.organizations(featureContext(app));
}
function mobileMenu(body) {
  const keys=session.user.org?Object.keys(titles).filter(k=>!["counterparties","map","knowledge","tasks","reports"].includes(k)&&(k!=="staff"||can("staff.view"))&&(k!=="settings"||can("settings.manage"))):[];
  modal("Ещё",'<div class="phone-more"><p class="meta">'+esc(session.user.org||"Мой аккаунт")+'</p><div class="phone-module-grid">'+keys.map(k=>'<button class="phone-module" data-mobile-section="'+k+'">'+icon(k)+'<span>'+titles[k]+'</span></button>').join("")+'</div><div class="phone-account-actions">'+btn("Мой профиль","phone-profile","secondary")+btn("Организации","phone-organizations","secondary")+nativeAppMenu()+'</div></div>');
  dialog.classList.add("phone-menu-dialog");
  dialog.querySelectorAll("[data-mobile-section]").forEach(control=>control.onclick=()=>{section=control.dataset.mobileSection;dialog.close();window.scrollTo?.({top:0,behavior:"instant"});workspace();});
  action(dialog,"phone-profile",()=>api?window.CRMAdmin?.profile(featureContext(body)):toast("Для работы с аккаунтом подключите защищённый сервер."));
  action(dialog,"phone-organizations",orgDialog);
}
function counterpartyTools(body) {
  const tools=[["import","Импорт из Excel / JSON","import-counterparties"],["export","Экспорт CSV","export-counterparties"],["delete","Корзина","trash-counterparties"]].filter(([permission])=>cpCan(permission));
  modal("Действия с базой",'<div class="phone-action-list">'+tools.map(([,label,id])=>btn(label,"phone-"+id,"secondary")).join("")+((cpCan("edit")||cpCan("delete"))?btn(cp.batch?"Завершить выбор":"Выбрать несколько записей","phone-batch","secondary"):"")+'</div>');
  dialog.classList.add("phone-action-sheet");
  for(const [, ,id] of tools)action(dialog,"phone-"+id,()=>{dialog.close();app.querySelector('[data-act="'+id+'"]').click();});
  action(dialog,"phone-batch",()=>{dialog.close();app.querySelector('[data-act="batch"]').click();});
}
async function workspace() {
  cleanupWorkspace(); cleanupModal();
  if (dialog.open) dialog.close();
  clearImportState();
  ++workspaceVersion;
  const preview = !api;
  const u = session.user;
  const context = captureContext();
  if (!section || !titles[section] || (section === "staff" && !can("staff.view")) || (section === "settings" && !can("settings.manage"))) section = phoneLayout()&&u.org?"counterparties":"dashboard";
  const crmKeys=["counterparties","map","knowledge"], mobileGroup=crmKeys.includes(section)?"crm":["tasks","reports"].includes(section)?section:"more";
  if(mobileGroup==="crm")lastMobileCRM=section;
  const keys = u.org ? Object.keys(titles).filter(k => (k !== "staff" || preview || can("staff.view")) && (k !== "settings" || preview || can("settings.manage"))) : [];
  app.innerHTML = '<div class="shell"><header class="phone-header"><button class="phone-workspace" data-act="phone-org" aria-label="Текущая организация: '+esc(u.org||"Без организации")+'"><strong>'+esc(mobileGroup==="crm"?"CRM":({staff:"Команда",settings:"Настройки"}[section]||titles[section]))+'</strong><span><span class="phone-org-name">'+esc(u.org||"Мой аккаунт")+'</span>'+icon("chevron")+'</span></button><div class="phone-header-actions">'+(section==="counterparties"?'<button class="icon-button" data-act="phone-tools" aria-label="Действия с базой">'+icon("more")+'</button>':"")+(!preview&&u.org?'<button class="icon-button mobile-notifications" data-act="notifications" aria-label="Уведомления" aria-controls="notification-panel" aria-expanded="false">'+icon("bell")+'</button>':"")+'</div></header>'+(mobileGroup==="crm"&&u.org?'<nav class="phone-subnav" aria-label="Разделы CRM">'+crmKeys.map(k=>'<button data-section="'+k+'" '+(section===k?'class="active" aria-current="page"':"")+'>'+titles[k]+'</button>').join("")+'</nav>':"")+'<aside class="sidebar">' +
    '<div class="sidebar-top">' + brand + '<div class="mobile-header-actions">'+btn(icon("menu"), "menu", "icon-button mobile-menu") + '</div></div>' +
    '<button class="org" data-act="org" ' + '' + '><span class="org-emblem" aria-hidden="true">' + esc((u.org || "С")[0].toUpperCase()) + '</span><span><small>Организация</small><strong>' + esc(u.org || "Без организации") + '</strong></span>' + icon("chevron") + '</button>' +
    '<span class="nav-label">Рабочее пространство</span><nav id="workspace-nav" class="nav" aria-label="Разделы CRM">' +
    keys.map(k => '<button data-section="' + k + '" ' + (section === k ? 'class="active" aria-current="page"' : '') + '>' + icon(k) + '<span>' + titles[k] + '</span></button>').join("") + '</nav>' +
    '<div class="sidebar-bottom"><div class="connection"><span class="connection-dot"></span>' + (preview ? 'Предпросмотр' : 'Рабочая сессия') + '</div><button class="account" data-act="profile" title="Мой профиль">' + avatar(u.name,u.avatar) + '<span><strong>' + esc(u.name) + '</strong><small>' + esc(u.owner ? 'Владелец организации' : u.position || 'Сотрудник') + '</small></span></button></div></aside>' +
    '<div class="content"><header class="top"><span>Рабочее пространство <span class="breadcrumb-sep">/</span> <strong>' + esc(titles[section]) + '</strong></span><span class="top-date">' + esc(new Intl.DateTimeFormat("ru", {day:"numeric", month:"long", year:"numeric"}).format(new Date())) + '</span></header>' +
    '<main class="main"><div class="heading"><div><p class="eyebrow">' + (section === "counterparties" ? 'БАЗА КЛИЕНТОВ' : 'СОСТАВ · CRM') + '</p><h1>' + esc(u.org ? titles[section] : "Мой аккаунт") + '</h1><p class="heading-description">' + esc({dashboard:"Всё, что нужно для работы вашей команды.",counterparties:"Контакты, статусы и ответственные в одном месте.",knowledge:"Общие знания и ответы с опорой на документы.",tasks:"Планирование рабочего дня и задач команды.",map:"Визиты и маршруты сотрудников.",assistant:"Помощь в планировании и анализе работы.",reports:"Результаты работы и обратная связь.",staff:"Сотрудники, права и подчинение в организации.",settings:"График работы, напоминания и политика действий ИИ."}[section]) + '</p></div><div class="heading-actions">' + (section === "staff" && u.owner && !preview ? btn(icon("plus") + "Пригласить сотрудника", "invite") : '') + '</div></div><div id="body"></div></main></div>' +
    '<nav class="mobile-shortcuts" aria-label="Основные разделы">'+(u.org?'<button data-section="'+lastMobileCRM+'" '+(mobileGroup==="crm"?'class="active" aria-current="page"':"")+'>'+icon("counterparties")+'<span>CRM</span></button>'+["tasks","reports"].map(k=>'<button data-section="'+k+'" '+(mobileGroup===k?'class="active" aria-current="page"':"")+'>'+icon(k)+'<span>'+titles[k]+'</span></button>').join(""):"")+'<button data-act="more" '+(mobileGroup==="more"?'class="active"':"")+' aria-haspopup="dialog">'+icon("menu")+'<span>Ещё</span></button></nav></div>';
  app.querySelector('[data-act="menu"]').setAttribute("aria-label", "Открыть меню разделов");
  app.querySelector('[data-act="menu"]').setAttribute("aria-expanded", "false");
  app.querySelector('[data-act="menu"]').setAttribute("aria-controls", "workspace-nav");
  function toggleMenu() {
    const open = app.querySelector(".sidebar").classList.toggle("is-open");
    for (const control of app.querySelectorAll('[data-act="menu"], [data-act="more"]')) control.setAttribute("aria-expanded", String(open));
  }
  action(app, "menu", toggleMenu);
  action(app, "more", ()=>mobileMenu(app.querySelector("#body")));
  action(app, "phone-org",orgDialog);
  action(app, "phone-tools",()=>counterpartyTools(app.querySelector("#body")));
  app.querySelectorAll("[data-section]").forEach(b => { b.onclick = () => { section = b.dataset.section; window.scrollTo?.({top:0,behavior:"instant"}); workspace(); }; });
  action(app, "org", orgDialog);
  const body = app.querySelector("#body");
  if (preview) {
    action(app, "profile", () => toast("Это предпросмотр. Для работы с аккаунтом подключите защищённый сервер."));
    body.insertAdjacentHTML("beforebegin", '<div class="preview-notice">' + icon("shield") + '<p><strong>Предпросмотр интерфейса</strong><span>Сервер CRM не подключён. Клиентские данные здесь не хранятся.</span></p></div>');
  } else action(app, "profile", () => window.CRMAdmin ? window.CRMAdmin.profile(featureContext(body)) : toast("Модуль профиля не загрузился. Обновите страницу.",true));
  action(app, "invite", () => window.CRMAdmin ? window.CRMAdmin.invite(featureContext(body)) : toast("Модуль управления не загрузился. Обновите страницу.",true));
  if (!preview) {
    const accessTimer = setInterval(recheckAccess,30000);
    const check = () => { if (currentContext(context,body)) recheckAccess(); };
    window.addEventListener?.("focus",check);
    workspaceCleanups.push(() => { clearInterval(accessTimer); window.removeEventListener?.("focus",check); });
    if (u.org) startNotifications(featureContext(body));
  }
  if (!u.org) { body.innerHTML = '<section class="panel empty-state"><h2>Присоединитесь к команде</h2><p>Создайте организацию или примите приглашение.</p>' + btn("Организации", "join-org") + '</section>'; action(body,"join-org",orgDialog); return; }
  if (section === "counterparties") {
    await renderCounterparties(body, preview);
  } else if (section === "dashboard") {
    renderDashboard(body);
  } else if (section === "staff" || section === "settings") {
    if (preview) { renderDisconnected(body); return; }
    const render = window.CRMAdmin?.[section];
    if (!render) { renderError(body,"Модуль управления не загрузился. Обновите страницу.",() => workspace()); return; }
    try { await render(featureContext(body)); } catch (err) { if (currentContext(context,body)) renderError(body,err.message,() => workspace()); }
  } else if (preview) renderDisconnected(body);
  else {
    const render = window.CRMFeatures?.[section];
    if (!render) { renderError(body,"Модуль раздела не загрузился. Обновите страницу.",() => workspace()); return; }
    try { await render(featureContext(body)); } catch (err) { if (currentContext(context,body)) renderError(body,err.message,() => workspace()); }
  }
}
function renderError(body, message, retry) {
  body.innerHTML = '<div class="panel empty-state"><h2>Не удалось загрузить данные</h2><p role="alert">' + esc(message) + '</p>' + btn("Повторить", "retry", "secondary") + '</div>';
  action(body, "retry", retry);
}
function renderDashboard(body) {
  body.innerHTML = '<section class="panel empty-state"><h2>Пока пусто</h2><p>Содержимое дашборда появится позже.</p></section>';
}
function renderDisconnected(body) {
  body.innerHTML = '<section class="panel empty-state"><h2>Сервер CRM не подключён</h2><p>Это статический предпросмотр. Для работы с данными, задачами и отчётами откройте CRM на адресе защищённого сервера.</p></section>';
}
function cpQuery() {
  const params = new URLSearchParams({page:String(cp.page),page_size:"50"});
  for (const key of ["q", "status", "city", "assignee"]) if (cp[key] !== "") params.set(key, cp[key]);
  return params.toString();
}
function selectOptions(items, value, empty = "Не назначен") {
  return '<option value="">' + esc(empty) + '</option>' + items.map(i => '<option value="' + esc(i.id ?? i.key ?? i) + '" ' + (String(i.id ?? i.key ?? i) === String(value ?? "") ? 'selected' : '') + '>' + esc(i.name ?? i.label ?? i) + '</option>').join("");
}
function statusLabel(status) { return cp.options?.statuses.find(s => s.key === status)?.label || (status ? status : "Не задан"); }
function statusClass(status) { return ["new","refused","interested","competitor","client"].includes(status) ? status : "unset"; }
function cpCan(action) { return !!(api && (cp.options?.["can_" + action] ?? cp.options?.can_manage)); }
function cpRowCan(item, action) { return !!(item["can_" + action] ?? cpCan(action)); }
async function renderCounterparties(body, preview) {
  const context = captureContext();
  cp.request++;
  cp.data = cp.options = cp.dataContext = null;
  cp.selected.clear();
  if (preview) cp.options = {statuses:[{key:"new",label:"Контакта не было"},{key:"refused",label:"Отказ"},{key:"interested",label:"Заинтересован"},{key:"competitor",label:"Стоят конкуренты"},{key:"client",label:"Клиент"}],assignees:[],cities:[],can_manage:false};
  else {
    body.innerHTML = '<p class="loading" role="status">Загрузка клиентской базы…</p>';
    try { const result = await request("counterparties/options"); if (!currentContext(context, body)) return; cp.options = result; }
    catch (err) { if (currentContext(context, body)) renderError(body, err.message, () => renderCounterparties(body, false)); return; }
  }
  if (!currentContext(context, body)) return;
  const manage = cpCan("edit") && !preview;
  const batchAllowed = !preview && (manage || cpCan("delete"));
  const heading = app.querySelector(".heading-actions");
  heading.classList.add("cp-heading-actions");
  const secondaryActions = (cpCan("export") ? btn("Экспорт CSV","export-counterparties","secondary") : "") + (cpCan("delete") ? btn("Корзина","trash-counterparties","secondary") : "") + (cpCan("import") ? btn("Импорт", "import-counterparties", "secondary") : "");
  heading.innerHTML = (cpCan("create") ? btn(icon("plus") + '<span class="desktop-button-label">Добавить контрагента</span><span class="mobile-button-label">Добавить</span>', "create-counterparty") : "") + (secondaryActions ? '<button class="secondary cp-actions-toggle" data-act="cp-actions" aria-expanded="false" aria-controls="cp-secondary-actions">Действия ' + icon("chevron") + '</button><div id="cp-secondary-actions" class="cp-secondary-actions">' + secondaryActions + '</div>' : "");
  action(heading,"cp-actions",e=>{const open=heading.querySelector(".cp-secondary-actions").classList.toggle("is-expanded");e.currentTarget.setAttribute("aria-expanded",String(open));});
  heading.querySelector('[data-act="create-counterparty"]')?.setAttribute("aria-label","Добавить контрагента");
  action(heading, "create-counterparty", () => counterpartyDialog(null, body));
  action(heading, "import-counterparties", () => importDialog(body));
  action(heading, "trash-counterparties", () => trashDialog(body));
  action(heading, "export-counterparties", async e => {
    e.currentTarget.disabled = true;
    try { await featureContext(body).download("counterparties/export","crm-counterparties.csv"); if (currentContext(context,body)) toast("Экспорт получен с сервера"); }
    catch (err) { if (currentContext(context,body)) toast(err.message,true); } finally { if (currentContext(context,body)) e.currentTarget.disabled = false; }
  });
  body.innerHTML = '<div class="counterparty-toolbar"><div class="search-field">' + icon("search") + '<input type="search" id="cp-search" aria-label="Поиск контрагентов по названию или адресу" placeholder="Поиск по названию или адресу" maxlength="200"></div><div class="toolbar-buttons">' + btn(icon("filter") + 'Фильтры <span class="filter-count" hidden></span>', "filters", "secondary") + (batchAllowed ? btn("Массовые действия", "batch", "secondary") : '') + '</div></div>' +
    '<div class="filter-panel" hidden><label>Статус<select data-filter="status">' + selectOptions(cp.options.statuses.map(s => ({...s, key:s.key === "" ? "unassigned" : s.key})), cp.status, "Все статусы") + '</select></label><label>Город<select data-filter="city">' + selectOptions(cp.options.cities, cp.city, "Все города") + '</select></label><label>Ответственный<select data-filter="assignee">' + selectOptions(cp.options.assignees, cp.assignee, "Все сотрудники") + '</select></label>' + btn("Сбросить", "reset-filters", "text-button") + '</div>' +
    '<div class="bulk-bar" hidden><strong data-selected-count></strong><div class="actions">' + (manage ? btn("Изменить статус", "bulk-status", "secondary") + btn("Изменить город", "bulk-city", "secondary") : "") + (manage && cpCan("assign") ? btn("Назначить ответственного", "bulk-assignee", "secondary") : "") + (cpCan("delete") ? btn("В корзину", "bulk-archive", "text-danger") : "") + '</div></div><div class="table-card"><div class="table-caption"><span><strong>Все контрагенты</strong> <span id="cp-total" class="count-badge">…</span></span><span class="table-tip">' + (manage ? 'Редактируйте поля прямо в таблице' : 'Доступные вам записи') + '</span></div><div class="table-area" aria-live="polite"></div><div class="table-footer"></div></div>';
  const searchInput = body.querySelector("#cp-search");
  searchInput.value = cp.q;
  let debounce;
  workspaceCleanups.push(() => clearTimeout(debounce));
  searchInput.oninput = () => { clearTimeout(debounce); cp.q = searchInput.value; debounce = setTimeout(() => { if (!currentContext(context, body)) return; cp.page = 1; cp.selected.clear(); loadCounterpartyRows(body, preview); }, 300); };
  action(body, "filters", e => {
    const panel = body.querySelector(".filter-panel"); panel.hidden = !panel.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
  });
  body.querySelector('[data-act="filters"]').setAttribute("aria-expanded", "false");
  for (const select of body.querySelectorAll("[data-filter]")) select.onchange = () => {
    cp[select.dataset.filter] = select.value; cp.page = 1; cp.selected.clear(); updateFilterCount(body); loadCounterpartyRows(body, preview);
  };
  action(body, "reset-filters", () => { cp.status = cp.city = cp.assignee = ""; cp.page = 1; cp.selected.clear(); body.querySelectorAll("[data-filter]").forEach(s => { s.value = ""; }); updateFilterCount(body); loadCounterpartyRows(body, preview); });
  action(body, "batch", e => { cp.batch = !cp.batch; cp.selected.clear(); e.currentTarget.classList.toggle("selected", cp.batch); e.currentTarget.setAttribute("aria-pressed", String(cp.batch)); renderCounterpartyRows(body, preview); });
  for (const key of ["status","city","assignee","archive"]) action(body, "bulk-" + key, () => bulkDialog(key, body));
  updateFilterCount(body);
  await loadCounterpartyRows(body, preview);
}
function updateFilterCount(body) {
  const count = [cp.status, cp.city, cp.assignee].filter(Boolean).length;
  const badge = body.querySelector(".filter-count"); badge.hidden = !count; badge.textContent = String(count);
}
async function loadCounterpartyRows(body, preview = false) {
  const context = captureContext();
  if (!body.isConnected) return;
  const sequence = ++cp.request;
  if (preview) { cp.data = {items:[],total:0,page:1,page_size:50}; cp.dataContext = context; renderCounterpartyRows(body, true); return; }
  const table = body.querySelector(".table-area");
  if (!table) return;
  table.setAttribute("aria-busy", "true");
  try {
    const data = await request("counterparties?" + cpQuery());
    if (!currentContext(context, body) || sequence !== cp.request) return;
    const lastPage = Math.max(1,Math.ceil(data.total / data.page_size));
    if (data.page > lastPage) { cp.page = lastPage; return await loadCounterpartyRows(body, preview); }
    cp.data = data; cp.dataContext = context; cp.page = data.page; renderCounterpartyRows(body, false);
    return true;
  } catch (err) {
    if (!currentContext(context, body) || sequence !== cp.request) return;
    table.innerHTML = '<div class="table-error"><p role="alert">' + esc(err.message) + '</p>' + btn("Повторить", "retry", "secondary") + '</div>';
    action(table, "retry", () => loadCounterpartyRows(body));
  } finally { if (currentContext(context, body) && table.isConnected && sequence === cp.request) table.removeAttribute("aria-busy"); }
}
function renderCounterpartyRows(body, preview = false) {
  if (!cp.data || !currentContext(cp.dataContext, body)) return;
  const context = captureContext();
  const manage = cpCan("edit") && !preview;
  const removable = cpCan("delete") && !preview;
  const items = cp.data.items;
  const table = body.querySelector(".table-area");
  body.querySelector("#cp-total").textContent = String(cp.data.total);
  const col = cp.batch && (manage || removable);
  table.innerHTML = '<div class="table-scroll"><table class="counterparty-table"><thead><tr>' + (col ? '<th class="check-cell"><input type="checkbox" id="select-page" aria-label="Выбрать всех контрагентов на странице"></th>' : '') + '<th class="name-col">Название</th><th>Номер телефона</th><th>Статус</th><th>Город</th><th>Ответственный</th>' + (removable ? '<th class="row-actions"><span class="sr-only">Удаление</span></th>' : '') + '</tr></thead><tbody>' + items.map(item => {
    const edit = manage && cpRowCan(item,"edit"), assign = edit && cpRowCan(item,"assign");
    const controls = edit ? 'data-record="' + item.id + '" ' : '';
    const name = edit ? '<input class="cell-input cell-name" aria-label="Название контрагента" data-field="name" ' + controls + 'value="' + esc(item.name) + '" maxlength="200" required>' : '<button class="record-name" data-detail="' + item.id + '">' + esc(item.name) + '</button>';
    const phone = edit ? '<input class="cell-input" type="tel" aria-label="Номер телефона" data-field="phone" ' + controls + 'value="' + esc(item.phone) + '" maxlength="32" placeholder="Не указан">' : esc(item.phone || "—");
    const status = edit ? '<select class="cell-select status-select status-' + statusClass(item.status) + '" aria-label="Статус" data-field="status" ' + controls + '>' + cp.options.statuses.map(s => '<option value="' + esc(s.key) + '" ' + (s.key === item.status ? 'selected' : '') + '>' + esc(s.label) + '</option>').join("") + '</select>' : '<span class="status-tag status-' + statusClass(item.status) + '">' + esc(statusLabel(item.status)) + '</span>';
    const city = edit ? '<input class="cell-input city-input" aria-label="Город" data-field="city" ' + controls + 'value="' + esc(item.city) + '" maxlength="120" placeholder="Не указан">' : esc(item.city || "—");
    const assignee = assign ? '<select class="cell-select assignee-select" aria-label="Ответственный" data-field="assignee_id" ' + controls + '>' + selectOptions(cp.options.assignees,item.assignee_id) + '</select>' : esc(item.assignee_name || "Не назначен");
    return '<tr data-row="' + item.id + '" ' + (cp.selected.has(item.id) ? 'class="row-selected"' : '') + '>' + (col ? '<td class="check-cell" data-label="Выбрать запись"><input type="checkbox" data-select="' + item.id + '" aria-label="Выбрать ' + esc(item.name) + '" ' + (cp.selected.has(item.id) ? 'checked' : '') + '></td>' : '') + '<td class="record-primary" data-label="Название"><div class="name-cell">' + name + (edit ? '<button class="icon-button open-record" data-detail="' + item.id + '" aria-label="Открыть карточку ' + esc(item.name) + '">' + icon("open") + '</button>' : '') + '</div><span class="record-address">' + esc(item.address || "Адрес не указан") + '</span>' + (item.network ? '<span class="network-badge">Сеть: ' + esc(item.network.name) + '</span>' : '') + '</td><td data-label="Телефон">' + phone + '</td><td data-label="Статус">' + status + '</td><td data-label="Город">' + city + '</td><td data-label="Ответственный">' + assignee + '</td>' + (removable ? '<td class="row-actions" data-label="Действия">' + (cpRowCan(item,"delete") ? '<button class="icon-button archive-record" data-archive="' + item.id + '" aria-label="Переместить в корзину ' + esc(item.name) + '">' + icon("archive") + '</button>' : '') + '</td>' : '') + '</tr>';
  }).join("") + '</tbody></table></div>' + (!items.length ? '<div class="table-empty">' + icon("counterparties") + '<h2>' + (cp.q || cp.status || cp.city || cp.assignee ? "Ничего не найдено" : "Начните с первого контрагента") + '</h2><p>' + (preview ? "Подключите сервер, чтобы создавать и редактировать клиентскую базу." : cp.q || cp.status || cp.city || cp.assignee ? "Попробуйте изменить поисковый запрос или сбросить фильтры." : cpCan("create") ? "Добавьте компанию и назначьте сотрудника, который будет с ней работать." : "Здесь появятся контрагенты, которых назначит вам руководитель.") + '</p>' + (cpCan("create") && !cp.q && !cp.status && !cp.city && !cp.assignee ? btn(icon("plus") + "Добавить контрагента", "first-counterparty") : '') + '</div>' : '');
  if(phoneLayout()&&items.length) table.innerHTML=(col?'<label class="phone-select-all"><input type="checkbox" id="select-page" aria-label="Выбрать всех контрагентов на странице"> Выбрать страницу</label>':"")+'<div class="phone-counterparties">'+items.map(item=>{
    const edit=manage&&cpRowCan(item,"edit"), assign=edit&&cpRowCan(item,"assign");
    const telephone=String(item.phone||"").replace(/[^+0-9]/g,"");
    return '<article class="cp-phone-card '+(cp.selected.has(item.id)?'row-selected':"")+'" data-row="'+item.id+'"><div class="cp-phone-card-top">'+(col?'<input type="checkbox" data-select="'+item.id+'" aria-label="Выбрать '+esc(item.name)+'" '+(cp.selected.has(item.id)?'checked':"")+'>':"")+'<button class="cp-phone-title" data-detail="'+item.id+'">'+esc(item.name)+'</button><button class="icon-button" data-row-menu="'+item.id+'" aria-label="Действия: '+esc(item.name)+'">'+icon("more")+'</button></div><p class="cp-phone-address">'+esc([item.city,item.address].filter(Boolean).join(", ")||"Адрес не указан")+'</p>'+(item.network?'<span class="network-badge">Сеть: '+esc(item.network.name)+'</span>':"")+'<div class="cp-phone-fields"><div><span class="cp-field-label">Телефон</span>'+(telephone?'<a class="cp-phone-number" href="tel:'+esc(telephone)+'">'+esc(item.phone)+'</a>':'<span>Не указан</span>')+'</div><div><span class="cp-field-label">Ответственный</span>'+(assign?'<button class="cp-quick-assignee" data-quick="assignee_id" data-record="'+item.id+'">'+esc(item.assignee_name||"Не назначен")+icon("chevron")+'</button>':'<span>'+esc(item.assignee_name||"Не назначен")+'</span>')+'</div></div><div class="cp-phone-status">'+(edit?'<button class="status-tag status-'+statusClass(item.status)+'" data-quick="status" data-record="'+item.id+'">'+esc(statusLabel(item.status))+icon("chevron")+'</button>':'<span class="status-tag status-'+statusClass(item.status)+'">'+esc(statusLabel(item.status))+'</span>')+'</div></article>';
  }).join("")+'</div>';
  table.querySelectorAll("[data-row-menu]").forEach(control=>control.onclick=()=>counterpartyMenu(items.find(i=>i.id===Number(control.dataset.rowMenu)),body));
  table.querySelectorAll("[data-quick]").forEach(control=>control.onclick=()=>quickCounterparty(items.find(i=>i.id===Number(control.dataset.record)),control.dataset.quick,body));
  action(table, "first-counterparty", () => counterpartyDialog(null, body));
  if (removable) table.querySelectorAll("[data-row]").forEach(row => row.oncontextmenu = e => { const item = items.find(i => i.id === Number(row.dataset.row)); if (item && cpRowCan(item,"delete")) { e.preventDefault(); archiveDialog([item.id], body); } });
  table.querySelectorAll("[data-detail]").forEach(b => b.onclick = () => openCounterparty(Number(b.dataset.detail), body));
  table.querySelectorAll("[data-archive]").forEach(b => b.onclick = () => archiveDialog([Number(b.dataset.archive)], body));
  table.querySelectorAll("[data-field]").forEach(control => {
    control.onchange = async () => {
      if (!control.reportValidity()) return;
      const item = items.find(i => i.id === Number(control.dataset.record));
      const key = control.dataset.field;
      const oldValue = item[key];
      const value = key === "assignee_id" ? (control.value ? Number(control.value) : null) : control.value;
      if (value === oldValue) return;
      control.disabled = true;
      try {
        const result = await request("counterparties/" + item.id + "/update", { [key]:value, version:item.version });
        if (!currentContext(context, body)) return;
        Object.assign(item, result.counterparty);
        if (body.isConnected) { renderCounterpartyRows(body); toast("Изменения сохранены"); }
      } catch (err) {
        if (!currentContext(context, body)) return;
        control.value = oldValue ?? "";
        toast(err.message, true);
        if (err.status === 409 && body.isConnected) loadCounterpartyRows(body);
      } finally { if (control.isConnected) control.disabled = false; }
    };
  });
  table.querySelectorAll("[data-select]").forEach(input => input.onchange = () => {
    const id = Number(input.dataset.select); if (input.checked) cp.selected.add(id); else cp.selected.delete(id);
    input.closest("[data-row]").classList.toggle("row-selected", input.checked); updateSelection(body);
  });
  const all = table.querySelector("#select-page");
  if (all) all.onchange = () => { for (const item of items) { if (all.checked) cp.selected.add(item.id); else cp.selected.delete(item.id); } renderCounterpartyRows(body); };
  const from = cp.data.total ? (cp.data.page - 1) * cp.data.page_size + 1 : 0;
  const to = Math.min(cp.data.page * cp.data.page_size,cp.data.total);
  body.querySelector(".table-footer").innerHTML = '<span>' + from + '–' + to + ' из ' + cp.data.total + '</span><div class="pagination">' + btn("Назад", "prev", "secondary") + '<span>Страница ' + cp.data.page + '</span>' + btn("Далее", "next", "secondary") + '</div>';
  const previous = body.querySelector('[data-act="prev"]'), next = body.querySelector('[data-act="next"]');
  previous.disabled = cp.page <= 1; next.disabled = to >= cp.data.total;
  previous.onclick = () => { cp.page--; cp.selected.clear(); loadCounterpartyRows(body, preview); };
  next.onclick = () => { cp.page++; cp.selected.clear(); loadCounterpartyRows(body, preview); };
  updateSelection(body);
}
function counterpartyMenu(item,body) {
  if(!item)return;
  modal("Контрагент",'<div class="phone-action-list"><strong>'+esc(item.name)+'</strong>'+btn("Открыть карточку","phone-open-record","secondary")+(cpRowCan(item,"edit")?btn("Изменить данные","phone-edit-record","secondary"):"")+(cpRowCan(item,"delete")?btn("В корзину","phone-archive-record","text-danger"):"")+'</div>');
  dialog.classList.add("phone-action-sheet");
  action(dialog,"phone-open-record",()=>openCounterparty(item.id,body));
  action(dialog,"phone-edit-record",()=>counterpartyDialog(item,body));
  action(dialog,"phone-archive-record",()=>archiveDialog([item.id],body));
}
function quickCounterparty(item,key,body) {
  if(!item||!cpRowCan(item,"edit")||(key==="assignee_id"&&!cpRowCan(item,"assign")))return;
  const context=captureContext(), title=key==="status"?"Статус контрагента":"Ответственный";
  modal(title,'<form class="stack"><p>'+esc(item.name)+'</p><label>'+title+'<select name="value">'+(key==="status"?cp.options.statuses.map(s=>'<option value="'+esc(s.key)+'" '+(s.key===item.status?'selected':"")+'>'+esc(s.label)+'</option>').join(""):selectOptions(cp.options.assignees,item.assignee_id))+'</select></label>'+submit("Сохранить")+'</form>');
  dialog.classList.add("phone-action-sheet");const ownModal=modalEpoch;
  bindForm(dialog,async values=>{if(!currentContext(context,body)||ownModal!==modalEpoch)return;const value=key==="assignee_id"?(values.value?Number(values.value):null):values.value;const result=await request("counterparties/"+item.id+"/update",{[key]:value,version:item.version});if(!currentContext(context,body)||ownModal!==modalEpoch)return;Object.assign(item,result.counterparty);dialog.close();renderCounterpartyRows(body);toast("Изменения сохранены");});
}
function updateSelection(body) {
  const bar = body.querySelector(".bulk-bar"); bar.hidden = !cp.selected.size;
  body.querySelector("[data-selected-count]").textContent = "Выбрано: " + cp.selected.size;
  for (const key of ["status","city","assignee","archive"]) {
    const button = body.querySelector('[data-act="bulk-' + key + '"]');
    if (button) { const permission = key === "archive" ? "delete" : key === "assignee" ? "assign" : "edit"; button.disabled = !cp.selected.size || cp.data.items.some(i => cp.selected.has(i.id) && !cpRowCan(i,permission)); }
  }
  const all = body.querySelector("#select-page");
  if (all) { const count = cp.data.items.filter(i => cp.selected.has(i.id)).length; all.checked = !!cp.data.items.length && count === cp.data.items.length; all.indeterminate = count > 0 && count < cp.data.items.length; }
}
function counterpartyForm(item) {
  return '<form method="post" class="stack counterparty-form">' + field("Название *", "name", "text", 'required maxlength="200" autocomplete="organization"') + '<div class="form-grid">' + field("Телефон", "phone", "tel", 'maxlength="32" placeholder="+7 999 123-45-67" autocomplete="tel"') + field("Город", "city", "text", 'maxlength="120" autocomplete="address-level2"') + '</div>' + field("Адрес", "address", "text", 'maxlength="500" autocomplete="street-address"') + field("Сайт", "website", "url", 'maxlength="500" placeholder="https://example.com"') + '<div class="form-grid"><label>Статус<select name="status">' + cp.options.statuses.map(s => '<option value="' + esc(s.key) + '" ' + (s.key === (item?.status ?? "new") ? 'selected' : '') + '>' + esc(s.label) + '</option>').join("") + '</select></label><label>Ответственный<select name="assignee_id" ' + ((item ? cpRowCan(item,"assign") : cpCan("assign")) ? '' : 'disabled') + '>' + selectOptions(cp.options.assignees,item?.assignee_id) + '</select></label></div><p class="meta">Телефон укажите с кодом страны: + и от 8 до 15 цифр. Пробелы, скобки и дефисы допустимы.</p>' + submit(item ? "Сохранить изменения" : "Добавить контрагента") + '</form>';
}
function counterpartyDialog(item, body) {
  const context = captureContext();
  modal(item ? "Редактирование контрагента" : "Новый контрагент",counterpartyForm(item));
  dialog.classList.add("wide-dialog");
  const ownModal = modalEpoch;
  for (const key of ["name","phone","city","address","website","status"]) if (item) dialog.querySelector('[name="' + key + '"]').value = item[key] ?? "";
  bindForm(dialog, async values => {
    if (item ? cpRowCan(item,"assign") : cpCan("assign")) values.assignee_id = values.assignee_id ? Number(values.assignee_id) : null;
    else delete values.assignee_id;
    if (item) values.version = item.version;
    await request(item ? "counterparties/" + item.id + "/update" : "counterparties/create", values);
    if (!currentContext(context, body) || ownModal !== modalEpoch) return;
    dialog.close(); cp.selected.clear();
    const result = await request("counterparties/options");
    if (!currentContext(context, body)) return;
    cp.options = result;
    await loadCounterpartyRows(body);
    if (!currentContext(context, body)) return;
    toast(item ? "Контрагент обновлён" : "Контрагент добавлен");
  });
}
async function openCounterparty(id, body) {
  const context = captureContext();
  const ownModal = modalEpoch;
  try {
    const data = await request("counterparties/" + id);
    if (!currentContext(context, body) || ownModal !== modalEpoch) return;
    const item = data.counterparty;
    const manage = cpRowCan(item,"edit");
    if(phoneLayout()){await mobileCounterparty(item,body);return;}
    modal(item.name,'<div class="record-summary"><span class="status-tag status-' + statusClass(item.status) + '">' + esc(statusLabel(item.status)) + '</span><dl><div><dt>Телефон</dt><dd>' + esc(item.phone || "Не указан") + '</dd></div><div><dt>Адрес</dt><dd>' + esc([item.city,item.address].filter(Boolean).join(", ") || "Не указан") + '</dd></div><div><dt>Сайт</dt><dd id="record-website"></dd></div><div><dt>Ответственный</dt><dd>' + esc(item.assignee_name || "Не назначен") + '</dd></div></dl>' + (manage ? btn("Изменить данные", "edit-record", "secondary") : '') + '</div><div class="tabs record-tabs">' + ["contacts","conversations","location"].map((k,i) => btn(["Контакты","Разговоры","Местонахождение"][i],"record-"+k,i ? "" : "active")).join("") + '</div><div class="record-tab-body"></div>');
    dialog.classList.add("wide-dialog");
    const website = dialog.querySelector("#record-website"); website.textContent = item.website || "Не указан";
    if (item.website) {
      try { const url = new URL(item.website); if (["https:","http:"].includes(url.protocol)) { const link = document.createElement("a"); link.href = url.href; link.textContent = item.website; link.target = "_blank"; link.rel = "noopener noreferrer"; website.replaceChildren(link); } } catch { /* Keep invalid legacy URLs as plain text. */ }
    }
    action(dialog, "edit-record", () => counterpartyDialog(item, body));
    const detailModal = modalEpoch;
    let activeTab = "", tabVersion = 0, tabCleanups = [];
    const clearTab = () => { for (const cleanup of tabCleanups.splice(0)) { try { cleanup(); } catch {} } };
    modalCleanups.push(clearTab);
    async function tab(key) {
      clearTab(); activeTab = key; const version = ++tabVersion;
      dialog.querySelectorAll(".record-tabs button").forEach(b => b.classList.toggle("active", b.dataset.act === "record-"+key));
      const target = dialog.querySelector(".record-tab-body");
      const ctx = featureContext(target,() => detailModal === modalEpoch && dialog.open && activeTab === key && version === tabVersion,tabCleanups);
      if (key === "location") {
        const address = [item.city,item.address].filter(Boolean).join(", ");
        target.innerHTML = address ? '<p>' + esc(address) + '</p><p><a class="secondary map-link" target="_blank" rel="noopener noreferrer" href="https://yandex.ru/maps/?text=' + esc(encodeURIComponent(address)) + '">Открыть адрес в Яндекс Картах</a></p>' : '<p class="meta">Добавьте адрес в карточке контрагента, чтобы открыть его на карте.</p>';
        return;
      }
      const render = window.CRMContent?.[key === "contacts" ? "openContacts" : "openCalls"];
      if (!render) { target.innerHTML = '<p role="alert">Модуль данных не загрузился. Обновите страницу.</p>'; return; }
      target.innerHTML = '<p class="loading" role="status">Загрузка…</p>';
      try { await render(ctx,item); } catch (err) { if (ctx.current()) renderError(target,err.message,() => tab(key)); }
    }
    for (const key of ["contacts","conversations","location"]) action(dialog,"record-"+key,() => tab(key));
    tab("contacts");
  } catch (err) { if (currentContext(context, body)) toast(err.message,true); }
}
async function mobileCounterparty(item,body) {
  const manage=cpRowCan(item,"edit"), telephone=String(item.phone||"").replace(/[^+0-9]/g,"");
  modal(item.name,'<nav class="tabs record-tabs" aria-label="Разделы карточки">'+[["details","Детали"],["contacts","Контакты"],["conversations","Разговоры"],["location","Карта"]].map(([key,label])=>btn(label,"record-"+key,key==="details"?"active":"")).join("")+'</nav><div class="record-tab-body"></div><footer class="phone-record-footer">'+(telephone?'<a class="secondary" href="tel:'+esc(telephone)+'">Позвонить</a>':"")+(manage?btn("Изменить","phone-edit","btn"):"")+(cpRowCan(item,"delete")?btn("В корзину","phone-archive","text-danger"):"")+'</footer>');
  dialog.classList.add("phone-record");
  const back=dialog.querySelector('[data-act="close"]');back.innerHTML=icon("back");back.setAttribute("aria-label","Назад к контрагентам");
  action(dialog,"phone-edit",()=>counterpartyDialog(item,body));action(dialog,"phone-archive",()=>archiveDialog([item.id],body));
  const detailModal=modalEpoch;let active="",version=0,cleanups=[];
  const clear=()=>{for(const fn of cleanups.splice(0)){try{fn();}catch{}}};modalCleanups.push(clear);
  async function tab(key){clear();active=key;const own=++version;dialog.querySelectorAll('.record-tabs button').forEach(button=>button.classList.toggle("active",button.dataset.act==="record-"+key));const target=dialog.querySelector('.record-tab-body');const ctx=featureContext(target,()=>detailModal===modalEpoch&&dialog.open&&active===key&&own===version,cleanups);
    if(key==="details"){
      target.innerHTML='<section class="phone-record-section"><h3>О контрагенте</h3><dl><div><dt>Название</dt><dd>'+esc(item.name)+'</dd></div><div><dt>Статус</dt><dd>'+esc(statusLabel(item.status))+'</dd></div><div><dt>Ответственный</dt><dd>'+esc(item.assignee_name||"Не назначен")+'</dd></div></dl></section><section class="phone-record-section"><h3>Контактные данные</h3><dl><div><dt>Телефон</dt><dd>'+esc(item.phone||"Не указан")+'</dd></div><div><dt>Адрес</dt><dd>'+esc([item.city,item.address].filter(Boolean).join(", ")||"Не указан")+'</dd></div><div><dt>Сайт</dt><dd data-phone-website>'+esc(item.website||"Не указан")+'</dd></div></dl></section>';
      if(item.website){try{const url=new URL(item.website);if(["https:","http:"].includes(url.protocol)){const link=document.createElement("a");link.href=url.href;link.textContent=item.website;link.target="_blank";link.rel="noopener noreferrer";target.querySelector('[data-phone-website]').replaceChildren(link);}}catch{}}return;
    }
    if(key==="location"){const address=[item.city,item.address].filter(Boolean).join(", ");target.innerHTML=address?'<section class="phone-record-section"><h3>Местонахождение</h3><p>'+esc(address)+'</p><a class="secondary map-link" target="_blank" rel="noopener noreferrer" href="https://yandex.ru/maps/?text='+esc(encodeURIComponent(address))+'">Открыть в Яндекс Картах</a></section>':'<p class="meta">Адрес не указан.</p>';return;}
    target.innerHTML='<p class="loading">Загрузка…</p>';try{const render=window.CRMContent?.[key==="contacts"?"openContacts":"openCalls"];if(!render)throw new Error("Модуль данных не загрузился.");await render(ctx,item);}catch(error){if(ctx.current())renderError(target,error.message,()=>tab(key));}
  }
  for(const key of ["details","contacts","conversations","location"])action(dialog,"record-"+key,()=>tab(key));await tab("details");
}
async function trashDialog(body) {
  const context = captureContext();
  modal("Корзина контрагентов",'<div class="trash-body"><p class="loading" role="status">Загрузка…</p></div>');
  dialog.classList.add("wide-dialog");
  const ownModal = modalEpoch;
  const current = () => currentContext(context,body) && ownModal === modalEpoch && dialog.open;
  let page = 1, busy = false;
  async function load() {
    if (!current() || busy) return; busy = true;
    const target = dialog.querySelector(".trash-body");
    try {
      const data = await request("counterparties/trash?page=" + page + "&page_size=50"); if (!current()) return;
      target.innerHTML = '<p class="meta">Контрагенты хранятся в корзине 14 суток. Найдено: ' + esc(data.total) + '.</p><div class="table-scroll"><table><thead><tr><th>Название</th><th>Адрес</th><th>Удалён</th><th>Действия</th></tr></thead><tbody>' + data.items.map(item => '<tr><td>' + esc(item.name) + '</td><td>' + esc(item.address || "—") + '</td><td>' + esc(new Date(item.archived_at).toLocaleString("ru-RU")) + '</td><td>' + btn("Восстановить","restore-" + item.id,"secondary") + '</td></tr>').join("") + '</tbody></table></div>' + (!data.items.length ? '<p class="empty">Корзина пуста.</p>' : '') + '<div class="pagination">' + btn("Назад","trash-prev","secondary") + '<span>Страница ' + esc(page) + '</span>' + btn("Далее","trash-next","secondary") + '</div><p class="error" role="alert"></p>';
      const prev = target.querySelector('[data-act=trash-prev]'), next = target.querySelector('[data-act=trash-next]');
      prev.disabled = page <= 1; next.disabled = page * data.page_size >= data.total;
      prev.onclick = () => { page--; load(); }; next.onclick = () => { page++; load(); };
      for (const item of data.items) action(target,"restore-" + item.id,async e => {
        e.currentTarget.disabled = true;
        try { await request("counterparties/" + item.id + "/restore",{version:item.version}); if (!current()) return; toast("Контрагент восстановлен"); await load(); if (current()) await loadCounterpartyRows(body); }
        catch (err) { if (current()) { target.querySelector(".error").textContent = err.message; e.currentTarget.disabled = false; } }
      });
    } catch (err) { if (current()) renderError(target,err.message,load); }
    finally { busy = false; }
  }
  await load();
}
function archiveDialog(ids, body) {
  const context = captureContext();
  modal("Переместить в корзину?",'<form method="post" class="stack"><p>' + (ids.length === 1 ? 'Контрагент исчезнет из активного списка.' : 'Выбрано записей: ' + ids.length + '. Они исчезнут из активного списка.') + '</p><p class="meta">Восстановление доступно 14 суток в корзине контрагентов.</p>' + submit("Переместить в корзину") + '</form>');
  const ownModal = modalEpoch;
  bindForm(dialog, async () => { await request("counterparties/bulk", {ids,action:"archive"}); if (!currentContext(context, body) || ownModal !== modalEpoch) return; dialog.close(); cp.selected.clear(); await loadCounterpartyRows(body); if (currentContext(context, body)) toast("Контрагенты перемещены в корзину"); });
}
function bulkDialog(key, body) {
  const context = captureContext();
  const ids = [...cp.selected]; if (!ids.length) return;
  if (key === "archive") { archiveDialog(ids,body); return; }
  const names = {status:"Изменить статус",city:"Изменить город",assignee:"Назначить ответственного"};
  modal(names[key],'<form method="post" class="stack"><p class="meta">Выбрано контрагентов: ' + ids.length + '</p>' + (key === "city" ? field("Город","value","text",'maxlength="120"') : '<label>' + (key === "status" ? 'Новый статус' : 'Ответственный') + '<select name="value">' + (key === "status" ? cp.options.statuses.map(s => '<option value="' + esc(s.key) + '">' + esc(s.label) + '</option>').join("") : selectOptions(cp.options.assignees,null)) + '</select></label>') + submit("Применить") + '</form>');
  const ownModal = modalEpoch;
  bindForm(dialog, async values => { const value = key === "assignee" ? (values.value ? Number(values.value) : null) : values.value; await request("counterparties/bulk",{ids,action:key,value}); if (!currentContext(context, body) || ownModal !== modalEpoch) return; dialog.close(); cp.selected.clear(); await loadCounterpartyRows(body); if (currentContext(context, body)) toast("Изменения применены"); });
}
// Import state is memory-only and belongs to this dialog, workspace and session.
let importState = null;
function clearImportState() {
  if (!importState) return;
  const state = importState;
  importState = null;
  state.operation++;
  state.controller?.abort();
  state.controller = null;
  for (const [href, timer] of state.downloads) { clearTimeout(timer); URL.revokeObjectURL(href); }
  state.downloads.clear();
  state.file = state.preview = state.result = null;
  state.pending = false;
  if (state.nodes) state.nodes.file.value = "";
  state.nodes = null;
  if (dialog.open) dialog.close();
  dialog.replaceChildren();
  dialog.classList.remove("import-dialog", "wide-dialog", "phone-record", "phone-menu-dialog", "phone-action-sheet");
  dialog.removeAttribute("aria-busy");
}
function currentImport(state) {
  return importState === state && state.modal === modalEpoch && currentContext(state.context, state.body) && dialog.open;
}
async function importRequest(path, {form, signal, blob = false} = {}) {
  const epoch = sessionEpoch, workspaceAtRequest = workspaceVersion;
  const options = {credentials:"include",cache:"no-store",signal};
  if (form) Object.assign(options,{method:"POST",headers:{"X-CSRFToken":session.csrf},body:form});
  const response = await fetch(api + "/api/" + path,options);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (epoch !== sessionEpoch) throw new Error("Сессия изменилась. Повторите действие.");
    if (workspaceAtRequest !== workspaceVersion) throw new Error("Раздел изменился. Повторите действие.");
    const error = new Error(data.error || "Не удалось выполнить импорт. Повторите попытку.");
    error.status = response.status;
    if (response.status === 401 && session?.user) expireSession();
    else if (response.status === 403 && session?.user) recheckAccess();
    throw error;
  }
  const data = blob ? await response.blob() : await response.json();
  if (epoch !== sessionEpoch) throw new Error("Сессия изменилась. Повторите действие.");
  if (workspaceAtRequest !== workspaceVersion) throw new Error("Раздел изменился. Повторите действие.");
  return data;
}
function canConfirmImport(state) {
  return !!(currentImport(state) && !state.pending && state.file && state.preview?.can_import &&
    state.preview.error_count === 0 && state.preview.to_create > 0 &&
    typeof state.preview.preview_token === "string" && state.preview.preview_token);
}
function importDialog(body) {
  if (!cpCan("import")) return;
  const context = captureContext();
  modal("Импорт контрагентов", '<div class="import-intro"><p>Загрузите Excel или JSON, проверьте результат и подтвердите добавление. До подтверждения база не изменится.</p></div><div class="import-templates"><span>Скачать шаблон</span>' + btn("Excel .xlsx", "template-xlsx", "secondary") + btn("JSON", "template-json", "secondary") + '</div><form id="import-form" class="stack"><label>Файл .xlsx или .json<input type="file" name="file" accept=".xlsx,.json" required></label><p class="meta import-file-hint">До 5 МБ и 5000 строк. Обязательно только название. Остальные ячейки можно оставить пустыми.</p><details class="import-format"><summary>Формат и правила импорта</summary><p>Столбцы шаблона Excel: «Название», «Телефон», «Статус», «Город», «Адрес», «Сайт», «Ответственный». В Excel также принимаются английские названия полей из JSON; повтор одного поля на двух языках не допускается. JSON — массив объектов с ключами <code>name, phone, status, city, address, website, assignee_id</code>. В поле «Ответственный» укажите ID действующего сотрудника организации или оставьте его пустым. Формулы Excel и неизвестные столбцы не принимаются.</p><p>Совпали название и адрес — строка будет пропущена, в том числе если оба адреса пусты. Одинаковые названия по разным адресам объединяются в сеть. Разные названия по одному адресу остаются отдельными контрагентами.</p><p>Пустые поля останутся пустыми. Дубли из корзины также пропускаются — импорт не восстанавливает и не обновляет записи.</p></details><div class="import-file-name" role="status"></div><p class="error import-error" role="alert"></p><div class="actions">' + '<button class="btn" type="submit" data-act="import-preview">Проверить файл</button>' + '</div></form><div class="import-progress" role="status" hidden></div><div class="import-preview" hidden></div><div class="import-confirm-actions" hidden>' + btn("Подтвердить импорт", "import-confirm") + '<p class="meta">Будут добавлены только новые записи. Дубли не изменятся. Предпросмотр действует 30 минут.</p></div><div class="import-result" role="status" hidden></div>');
  dialog.classList.add("wide-dialog","import-dialog");
  const state = {context,body,modal:modalEpoch,file:null,preview:null,result:null,pending:false,stage:"file",operation:0,controller:null,downloads:new Map(),refreshed:false,nodes:{
    file:dialog.querySelector('[name="file"]'), error:dialog.querySelector(".import-error"), name:dialog.querySelector(".import-file-name"),
    preview:dialog.querySelector(".import-preview"), progress:dialog.querySelector(".import-progress"), confirm:dialog.querySelector('[data-act="import-confirm"]'),
    confirmActions:dialog.querySelector(".import-confirm-actions"), result:dialog.querySelector(".import-result"), form:dialog.querySelector("#import-form"),
  }};
  importState = state;
  state.nodes.file.addEventListener("change", () => {
    if (!currentImport(state)) return;
    state.operation++; state.controller?.abort(); state.controller = null; state.pending = false;
    state.preview = state.result = null; state.stage = "file";
    state.file = state.nodes.file.files[0] || null;
    state.nodes.error.textContent = "";
    state.nodes.name.textContent = state.file ? state.file.name : "";
    renderImportState(state);
  });
  state.nodes.form.addEventListener("submit", e => { e.preventDefault(); previewImport(state); });
  action(dialog,"import-confirm",() => confirmImport(state));
  for (const format of ["xlsx","json"]) action(dialog,"template-"+format,() => downloadImportTemplate(state,format));
  renderImportState(state);
}
function renderImportState(state) {
  if (!currentImport(state)) return;
  const nodes = state.nodes;
  for (const button of dialog.querySelectorAll("button")) button.disabled = state.pending;
  nodes.file.disabled = state.pending || !!state.result;
  nodes.form.hidden = !!state.result;
  nodes.progress.hidden = !state.pending;
  nodes.progress.textContent = state.stage === "confirming" ? "Добавляем контрагентов… Дождитесь результата." : state.stage === "template" ? "Подготавливаем шаблон…" : "Проверяем файл и ищем дубли…";
  dialog.setAttribute("aria-busy",String(state.pending));
  nodes.preview.hidden = !state.preview;
  if (!state.preview) nodes.preview.replaceChildren();
  nodes.confirmActions.hidden = !state.preview || !!state.result;
  nodes.confirm.disabled = !canConfirmImport(state);
  nodes.result.hidden = !state.result;
  if (!state.result) nodes.result.replaceChildren();
  if (state.preview) renderImportPreview(state);
  if (state.result) {
    nodes.result.innerHTML = '<div class="import-success"><strong>Импорт завершён</strong><p>Добавлено контрагентов: <b>' + esc(state.result.created) + '</b>. Пропущено дублей: <b>' + esc(state.result.skipped) + '</b>. Создано сетей: <b>' + esc(state.result.networks_created) + '</b>.</p><p class="meta">' + (state.pending ? 'Обновляем список…' : state.refreshed ? 'Список обновлён с сохранением текущих фильтров.' : 'Список не удалось обновить. Откройте раздел «Контрагенты» заново.') + '</p>' + btn("Готово", "import-done", "secondary") + '</div>';
    nodes.result.querySelector('[data-act="import-done"]').disabled = state.pending;
    action(nodes.result,"import-done",() => { if (currentImport(state)) dialog.close(); });
  }
}
function renderImportPreview(state) {
  const preview = state.preview;
  const outcome = {create:"Будет добавлен",duplicate:"Дубль · пропуск",error:"Ошибка"};
  const metrics = [["Строк в файле",preview.total],["Будет добавлено",preview.to_create],["Дубли",preview.duplicates],["Ошибки",preview.error_count]];
  state.nodes.preview.innerHTML = '<h3>Результат проверки</h3><div class="import-metrics">' + metrics.map(([label,value]) => '<div><strong>' + esc(value) + '</strong><span>' + label + '</span></div>').join("") + '</div><p class="meta">Новых сетей: ' + esc(preview.networks_to_create) + '. Пустых строк пропущено: ' + esc(preview.empty_rows) + '.</p>' +
    (preview.error_count ? '<div class="import-validation"><strong>Исправьте ошибки в файле и проверьте его заново</strong><ul>' + preview.errors.map(error => '<li>Строка ' + esc(error.row) + ': ' + esc(error.message) + '</li>').join("") + '</ul>' + (preview.error_count > preview.errors.length ? '<p>Показаны первые ' + preview.errors.length + ' ошибок из ' + esc(preview.error_count) + '.</p>' : '') + '</div>' : preview.to_create === 0 ? '<p class="notice">Новых записей нет. Импорт не изменит базу.</p>' : '') +
    '<div class="import-preview-table table-scroll"><table><thead><tr><th>Строка</th><th>Название</th><th>Адрес</th><th>Статус</th><th>Результат</th></tr></thead><tbody>' + preview.rows.map(row => '<tr><td>' + esc(row.row) + '</td><td><strong>' + esc(row.name) + '</strong>' + (row.network_name ? '<span class="network-badge">Сеть: ' + esc(row.network_name) + '</span>' : '') + '</td><td>' + esc(row.address || "—") + '</td><td>' + esc(statusLabel(row.status)) + '</td><td><span class="import-outcome outcome-' + (["create","duplicate","error"].includes(row.result) ? row.result : "error") + '">' + esc(outcome[row.result] || "Ошибка") + '</span></td></tr>').join("") + '</tbody></table></div><p class="import-preview-limit meta">Показано строк: ' + preview.rows.length + ' из ' + esc(preview.total) + '. Подтверждение применяется ко всему проверенному файлу.</p>';
}
function validImportFile(file) {
  if (!file || !/\.(xlsx|json)$/i.test(file.name)) throw new Error("Выберите файл .xlsx или .json из шаблона.");
  if (!file.size) throw new Error("Файл пуст. Выберите заполненный шаблон.");
  if (file.size > 5 * 1024 * 1024) throw new Error("Размер файла превышает 5 МБ.");
}
async function previewImport(state) {
  if (!currentImport(state) || state.pending) return;
  state.nodes.error.textContent = "";
  try { validImportFile(state.file); } catch (error) { state.nodes.error.textContent = error.message; return; }
  state.preview = state.result = null; state.pending = true; state.stage = "previewing";
  const operation = ++state.operation;
  state.controller = new AbortController();
  const form = new FormData(); form.append("file",state.file);
  renderImportState(state);
  try {
    const preview = await importRequest("counterparties/import/preview",{form,signal:state.controller.signal});
    if (!currentImport(state) || operation !== state.operation) return;
    state.preview = preview; state.stage = "preview";
  } catch (error) {
    if (!currentImport(state) || operation !== state.operation) return;
    state.nodes.error.textContent = error.message;
    state.stage = "file";
  } finally {
    if (currentImport(state) && operation === state.operation) { state.pending = false; state.controller = null; renderImportState(state); }
  }
}
async function confirmImport(state) {
  if (!canConfirmImport(state)) return;
  state.nodes.error.textContent = "";
  state.pending = true; state.stage = "confirming";
  const operation = ++state.operation;
  state.controller = new AbortController();
  const form = new FormData(); form.append("file",state.file); form.append("preview_token",state.preview.preview_token);
  renderImportState(state);
  try {
    const result = await importRequest("counterparties/import/confirm",{form,signal:state.controller.signal});
    if (!currentImport(state) || operation !== state.operation) return;
    state.result = result; state.preview = null; state.file = null; state.nodes.file.value = ""; state.stage = "complete";
    cp.selected.clear(); cp.page = 1;
    renderImportState(state);
    const options = await request("counterparties/options");
    if (!currentImport(state) || operation !== state.operation) return;
    cp.options = options;
    state.refreshed = !!(await loadCounterpartyRows(state.body));
  } catch (error) {
    if (!currentImport(state) || operation !== state.operation) return;
    state.nodes.error.textContent = error.message;
    if (state.result) state.stage = "complete";
    else if ([400,401,403,409,410,413,415].includes(error.status)) {
      state.preview = null; state.stage = "file";
      state.nodes.error.textContent += " Проверьте файл заново перед подтверждением.";
    } else state.stage = "preview";
  } finally {
    if (currentImport(state) && operation === state.operation) { state.pending = false; state.controller = null; renderImportState(state); }
  }
}
async function downloadImportTemplate(state,format) {
  if (!currentImport(state) || state.pending) return;
  state.nodes.error.textContent = "";
  state.pending = true; state.stage = "template";
  const operation = ++state.operation;
  state.controller = new AbortController();
  renderImportState(state);
  try {
    if (nativeDownload("counterparties/import/template?format=" + format,"crm-counterparties-template." + format)) return;
    const blob = await importRequest("counterparties/import/template?format=" + format,{signal:state.controller.signal,blob:true});
    if (!currentImport(state) || operation !== state.operation) return;
    const href = URL.createObjectURL(blob);
    const timer = setTimeout(() => { URL.revokeObjectURL(href); state.downloads.delete(href); },1000);
    state.downloads.set(href,timer);
    const link = document.createElement("a"); link.href = href; link.download = "crm-counterparties-template." + format;
    document.body.append(link); link.click(); link.remove();
  } catch (error) {
    if (currentImport(state) && operation === state.operation) state.nodes.error.textContent = error.message;
  } finally {
    if (currentImport(state) && operation === state.operation) { state.pending = false; state.controller = null; state.stage = state.preview ? "preview" : state.result ? "complete" : "file"; renderImportState(state); }
  }
}
dialog.addEventListener("cancel",event => { if (importState?.pending) event.preventDefault(); });
dialog.addEventListener("close",() => { if (!dialog.open) { clearImportState(); dialog.classList.remove("import-dialog"); dialog.removeAttribute("aria-busy"); } });

dialog.addEventListener("close", () => { if (!dialog.open) { cleanupModal(); dialog.classList.remove("wide-dialog"); } });

async function start(useInvite = true) {
  if (!api) {
    installSession({user:{org:"Демонстрация", name:"Предпросмотр", owner:true}});
    await workspace();
    return;
  }
  // A project path on github.io shares its origin with the owner's other sites.
  // Move to the API origin before loading any account data or auth controls.
  if (location.hostname.endsWith(".github.io") && location.origin !== api) {
    if (useInvite && inviteToken) authPage.hash = "invite=" + encodeURIComponent(inviteToken);
    location.replace(authPage);
    return;
  }
  try {
    installSession(await request("state"));
    if (!session.user || (useInvite && inviteToken)) {
      if (location.origin !== api) {
        if (useInvite && inviteToken)
          authPage.hash = "invite=" + encodeURIComponent(inviteToken);
        location.replace(authPage);
        return;
      }
      auth(useInvite && inviteToken ? "register" : "login");
    } else if (location.pathname === "/auth/" && session.frontend !== "/")
      location.replace(session.frontend);
    else await workspace();
  } catch {
    app.textContent =
      "Не удалось подключиться к серверу CRM. Проверьте соединение и обновите страницу.";
  }
}
let notificationSignals = new Map();
let soundContext = null;
async function enableNotificationSound() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw new Error("Браузер не поддерживает звук уведомлений.");
  soundContext ||= new Audio();
  await soundContext.resume();
}
function signalNotification() {
  if (!soundContext || soundContext.state !== "running") return;
  const oscillator = soundContext.createOscillator(), gain = soundContext.createGain();
  oscillator.type = "sine"; oscillator.frequency.value = 740; gain.gain.value = 0.07;
  oscillator.connect(gain); gain.connect(soundContext.destination);
  oscillator.start(); gain.gain.exponentialRampToValueAtTime(0.001,soundContext.currentTime + 0.3);
  oscillator.stop(soundContext.currentTime + 0.3);
}
function startNotifications(ctx) {
  const rail = document.createElement("aside"); rail.id="notification-panel"; rail.className = "notification-rail"; rail.setAttribute("aria-label","Уведомления"); document.body.append(rail);
  const mobileToggle=app.querySelector('[data-act="notifications"]');
  let stopped = false, pending = false, preferences = {}, items = [], expanded = !window.matchMedia?.("(max-width:760px), (max-width:1024px) and (pointer:coarse)").matches;
  const current = () => !stopped && ctx.current();
  function render() {
    if (!current()) return;
    const active = items.filter(n => !n.resolved_at && (!n.read_at || (n.requires_ack && !n.acknowledged_at)));
    rail.classList.toggle("mobile-expanded",expanded);
    if(mobileToggle){mobileToggle.innerHTML=icon("bell")+'<span class="mobile-notification-count" '+(active.length?'':'hidden')+'>'+active.length+'</span>';mobileToggle.setAttribute("aria-label","Уведомления: "+active.length);mobileToggle.setAttribute("aria-expanded",String(expanded));mobileToggle.onclick=()=>{expanded=!expanded;render();};}
    rail.innerHTML = '<div class="notification-head"><button type="button" data-toggle aria-expanded="' + expanded + '">Уведомления <span class="count-badge">' + active.length + '</span></button><button type="button" class="text-button" data-prefs aria-label="Настроить уведомления">Настройки</button></div><div class="notification-items" ' + (expanded ? '' : 'hidden') + '>' + active.slice(0,8).map(n => '<article class="notification-item ' + (n.requires_ack && !n.acknowledged_at ? 'urgent' : '') + '"><strong>' + esc(n.title) + '</strong><p>' + esc(n.body) + '</p><div class="actions">' + (n.requires_ack && !n.acknowledged_at ? '<button type="button" class="btn" data-ack="' + n.id + '">Увидел</button>' : '<button type="button" class="secondary" data-read="' + n.id + '">Прочитано</button>') + (["overdue","supervisor_alert"].includes(n.kind) ? '<button type="button" class="text-button" data-stop="' + n.id + '">Остановить мои тревоги</button>' : '') + '</div></article>').join('') + (!active.length ? '<p class="meta notification-empty">Новых уведомлений нет.</p>' : '') + '</div><p class="error" data-notification-error role="status"></p>';
    rail.querySelector('[data-toggle]').onclick = () => { expanded = !expanded; render(); };
    rail.querySelector('[data-prefs]').onclick = notificationPreferences;
    for (const action of ["ack","read","stop"]) rail.querySelectorAll('[data-' + action + ']').forEach(b => b.onclick = async () => {
      if (!current()) return; b.disabled = true;
      try { await ctx.request('work/notifications/' + b.dataset[action] + '/ack',{action}); if (current()) await poll(); }
      catch (err) { if (current()) { rail.querySelector('[data-notification-error]').textContent = err.message; b.disabled = false; } }
    });
  }
  function notificationPreferences() {
    const root = modal('Уведомления','<form class="stack"><label class="check-label"><input type="checkbox" name="reminders" ' + (preferences.reminders !== false ? 'checked' : '') + '> Напоминания о задачах</label><label class="check-label"><input type="checkbox" name="sound" ' + (preferences.sound ? 'checked' : '') + '> Звук уведомлений</label>' + field('Повтор срочного уведомления, секунд','urgent_repeat_seconds','number','required min="60" max="600" value="' + esc(preferences.urgent_repeat_seconds || 60) + '"') + '<p class="meta">Срочная новая задача напоминает о себе до «Увидел». Подтверждение не завершает задачу. Браузеру требуется ваше действие для включения звука.</p>' + submit('Сохранить') + '</form>');
    const ownModal = modalEpoch;
    root.querySelector('[name=sound]').onchange = async e => {
      if (!e.target.checked) return;
      try { await enableNotificationSound(); if (current() && ownModal === modalEpoch) signalNotification(); } catch (err) { if (current() && ownModal === modalEpoch) { e.target.checked = false; root.querySelector('.error').textContent = err.message; } }
    };
    bindForm(root,async (_,form) => {
      const sound = form.querySelector('[name=sound]').checked;
      if (sound) await enableNotificationSound();
      if (!current() || ownModal !== modalEpoch || !root.open) return;
      const value = {reminders:form.querySelector('[name=reminders]').checked,sound,urgent_repeat_seconds:Number(form.querySelector('[name=urgent_repeat_seconds]').value)};
      await ctx.request('work/notifications/preferences',value);
      if (!current() || ownModal !== modalEpoch) return;
      preferences = value; root.close(); toast('Настройки уведомлений сохранены'); await poll();
    });
  }
  async function poll() {
    if (!current() || pending) return;
    pending = true;
    try {
      const data = await ctx.request('work/notifications'); if (!current()) return;
      preferences = data.preferences || {}; items = data.notifications || [];
      let play = false;
      for (const n of items) {
        const sequence = Number(n.signal_sequence || 0);
        if (!n.resolved_at && !n.acknowledged_at && (!n.read_at || n.requires_ack) && n.sound && preferences.sound && sequence > (notificationSignals.get(n.id) ?? -1)) play = true;
        notificationSignals.set(n.id,sequence);
      }
      render(); if (play) signalNotification();
    } catch (err) {
      if (current()) { if (!rail.innerHTML) render(); rail.querySelector('[data-notification-error]').textContent = 'Уведомления: ' + err.message; }
    } finally { pending = false; }
  }
  const timer = setInterval(poll,30000);
  ctx.onCleanup(() => { stopped = true; clearInterval(timer); rail.remove(); });
  poll();
}

start();
