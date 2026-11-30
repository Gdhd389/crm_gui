"use strict";
const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const api = window.CRM_API_ORIGIN ? new URL(window.CRM_API_ORIGIN).origin : null;
const authPage = api ? new URL("/auth/", api) : null;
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
const avatar = (name) =>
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
async function request(path, data) {
  const epoch = sessionEpoch;
  const options = { credentials: "include", cache: "no-store" };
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
  if (!response.ok) {
    const error = new Error(body.error || "Сервис временно недоступен.");
    error.status = response.status;
    throw error;
  }
  return body;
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
  clearImportState();
  dialog.classList.remove("import-dialog");
  dialog.removeAttribute("aria-busy");
  modalEpoch++;
  dialog.innerHTML =
    '<div class="dialog-head"><h2 id="dialog-title">' +
    title +
    "</h2>" +
    btn("×", "close", "close") +
    "</div>" +
    html;
  dialog.querySelector(".close").ariaLabel = "Закрыть";
  action(dialog, "close", () => dialog.close());
  if (!dialog.open) dialog.showModal();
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
    brand +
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
function profileDialog() {
  const u = session.user;
  const context = captureContext();
  modal(
    "Мой профиль",
    '<form method="post" class="stack">' +
      field(
        "ФИО",
        "name",
        "text",
        'required maxlength="120" autocomplete="name"',
      ) +
      field("Возраст", "age", "number", 'min="1" max="120" step="1"') +
      field(
        "Номер телефона",
        "phone",
        "tel",
        'maxlength="32" autocomplete="tel"',
      ) +
      '<p class="meta">' +
      esc(u.email) +
      "</p>" +
      submit("Сохранить") +
      btn("Выйти из аккаунта", "logout", "secondary") +
      "</form>",
  );
  for (const key of ["name", "age", "phone"])
    dialog.querySelector('[name="' + key + '"]').value = u[key] ?? "";
  action(dialog, "logout", async () => {
    const buttons = [...dialog.querySelectorAll("form button")];
    const error = dialog.querySelector(".error");
    buttons.forEach(control => { control.disabled = true; });
    try {
      await request("logout", {});
      if (!currentContext(context)) return;
      installSession({user:null});
      app.textContent = "Загрузка…";
      inviteToken = "";
      dialog.close();
      await start(false);
    } catch (err) {
      if (currentContext(context)) { error.textContent = err.message; buttons.forEach(control => { control.disabled = false; }); }
    }
  });
  bindForm(dialog, async (values) => {
    await request("profile", values);
    if (!currentContext(context)) return;
    const result = await request("state");
    if (!currentContext(context)) return;
    installSession(result);
    dialog.close();
    await workspace();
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
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-9 12h6"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Zm-4 9 3 3 5-6"/>',
};
const icon = (key) => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (iconPaths[key] || iconPaths.tasks) + '</svg>';
const cp = {
  page: 1, q: "", status: "", city: "", assignee: "",
  selected: new Set(), batch: false, data: null, options: null, request: 0,
};
let workspaceVersion = 0;
function captureContext() { return {session:sessionEpoch, workspace:workspaceVersion}; }
function currentContext(context, body) { return !!context && context.session === sessionEpoch && context.workspace === workspaceVersion && (!body || body.isConnected); }
function installSession(next) {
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
  modal("Организация", '<div class="stack"><div class="org-choice">' + icon("shield") + '<div><strong>' + esc(session.user.org) + '</strong><p class="meta">Текущая организация</p></div><span class="tag">Активна</span></div><p class="meta">Сейчас один аккаунт состоит в одной организации. Переключение между несколькими организациями появится после согласования правил доступа.</p></div>');
}
async function workspace() {
  clearImportState();
  ++workspaceVersion;
  const preview = !api;
  const u = session.user;
  const context = captureContext();
  if (!section || !titles[section] || (section === "staff" && !u.owner)) section = "dashboard";
  const keys = u.org ? Object.keys(titles).filter(k => k !== "staff" || u.owner) : [];
  app.innerHTML = '<div class="shell"><aside class="sidebar">' +
    '<div class="sidebar-top">' + brand + btn(icon("menu"), "menu", "icon-button mobile-menu") + '</div>' +
    '<button class="org" data-act="org" ' + (!u.org ? 'disabled' : '') + '><span class="org-emblem" aria-hidden="true">' + esc((u.org || "С")[0].toUpperCase()) + '</span><span><small>Организация</small><strong>' + esc(u.org || "Без организации") + '</strong></span>' + icon("chevron") + '</button>' +
    '<span class="nav-label">Рабочее пространство</span><nav class="nav" aria-label="Разделы CRM">' +
    keys.map(k => '<button data-section="' + k + '" ' + (section === k ? 'class="active" aria-current="page"' : '') + '>' + icon(k) + '<span>' + titles[k] + '</span></button>').join("") + '</nav>' +
    '<div class="sidebar-bottom"><div class="connection"><span class="connection-dot"></span>' + (preview ? 'Предпросмотр' : 'Рабочая сессия') + '</div><button class="account" data-act="profile" title="Мой профиль">' + avatar(u.name) + '<span><strong>' + esc(u.name) + '</strong><small>' + (u.owner ? 'Владелец организации' : 'Сотрудник') + '</small></span></button></div></aside>' +
    '<div class="content"><header class="top"><span>Рабочее пространство <span class="breadcrumb-sep">/</span> <strong>' + esc(titles[section]) + '</strong></span><span class="top-date">' + esc(new Intl.DateTimeFormat("ru", {day:"numeric", month:"long", year:"numeric"}).format(new Date())) + '</span></header>' +
    '<main class="main"><div class="heading"><div><p class="eyebrow">' + (section === "counterparties" ? 'БАЗА КЛИЕНТОВ' : 'СОСТАВ · CRM') + '</p><h1>' + esc(u.org ? titles[section] : "Мой аккаунт") + '</h1><p class="heading-description">' + esc({dashboard:"Всё, что нужно для работы вашей команды.",counterparties:"Контакты, статусы и ответственные в одном месте.",knowledge:"Общие знания и ответы с опорой на документы.",tasks:"Планирование рабочего дня и задач команды.",map:"Визиты и маршруты сотрудников.",assistant:"Помощь в планировании и анализе работы.",reports:"Результаты работы и обратная связь.",staff:"Сотрудники и роли вашей организации."}[section]) + '</p></div><div class="heading-actions">' + (section === "staff" && u.owner && !preview ? btn(icon("plus") + "Пригласить сотрудника", "invite") : '') + '</div></div><div id="body"></div></main></div></div>';
  app.querySelector('[data-act="menu"]').setAttribute("aria-label", "Открыть меню разделов");
  app.querySelector('[data-act="menu"]').setAttribute("aria-expanded", "false");
  action(app, "menu", e => {
    const open = app.querySelector(".sidebar").classList.toggle("is-open");
    e.currentTarget.setAttribute("aria-expanded", String(open));
  });
  app.querySelectorAll("[data-section]").forEach(b => { b.onclick = () => { section = b.dataset.section; workspace(); }; });
  action(app, "org", orgDialog);
  const body = app.querySelector("#body");
  if (preview) {
    action(app, "profile", () => toast("Это предпросмотр. Для работы с аккаунтом подключите защищённый сервер."));
    body.insertAdjacentHTML("beforebegin", '<div class="preview-notice">' + icon("shield") + '<p><strong>Предпросмотр интерфейса</strong><span>Сервер CRM не подключён. Клиентские данные здесь не хранятся.</span></p></div>');
  } else action(app, "profile", profileDialog);
  action(app, "invite", inviteDialog);
  if (!u.org) { body.innerHTML = '<section class="panel empty-state"><h2>Присоединитесь к команде</h2><p>Откройте приглашение организации и войдите с этим аккаунтом.</p></section>'; return; }
  if (section === "counterparties") {
    await renderCounterparties(body, preview);
  } else if (section === "dashboard") {
    renderDashboard(body);
  } else if (section === "staff" && u.owner) {
    if (preview) { body.innerHTML = '<section class="panel empty-state">' + icon("staff") + '<h2>Ваша команда — в одном пространстве</h2><p>После подключения сервера здесь появятся сотрудники, приглашения и роли организации.</p></section>'; return; }
    body.innerHTML = '<p class="loading" role="status">Загрузка сотрудников…</p>';
    try { const result = await request("staff"); if (currentContext(context, body)) { staff = result; renderStaff(body); } }
    catch (err) { if (body.isConnected) renderError(body, err.message, () => workspace()); }
  } else renderUpcoming(body, section);
}
function renderError(body, message, retry) {
  body.innerHTML = '<div class="panel empty-state"><h2>Не удалось загрузить данные</h2><p role="alert">' + esc(message) + '</p>' + btn("Повторить", "retry", "secondary") + '</div>';
  action(body, "retry", retry);
}
function renderDashboard(body) {
  body.innerHTML = '<section class="panel empty-state"><h2>Пока пусто</h2><p>Содержимое дашборда появится позже.</p></section>';
}
function renderUpcoming(body, key) {
  const descriptions = {
    knowledge: ["Ответы, которые опираются на ваши знания", "Здесь будут документы организации, поиск и ответы ИИ со ссылками на источники.", ["Текст, таблицы и документы Word", "Права доступа к материалам", "Проверяемые источники ответов"]],
    tasks: ["Один план на весь рабочий день", "Здесь появятся календарь на день и неделю, список задач и напоминания.", ["Своё расписание и задачи команды", "Задачи руководителя с отдельными правами", "Напоминание за 30 минут"]],
    map: ["Продуманные маршруты для визитов", "Здесь будут маршруты по датам, точки обхода и переход в Яндекс Карты.", ["План визитов на выбранный день", "Учёт времени и размеров точек", "Согласование изменений нагрузки"]],
    assistant: ["Что делаем сегодня?", "ИИ-помощник будет помогать с планированием задач, маршрутами и анализом отчётов.", ["История диалогов", "Отдельный чат с отчётами", "Действия в пределах полномочий сотрудника"]],
    reports: ["Результаты работы — в понятном виде", "Здесь сотрудники смогут отправлять отчёты, а руководители — просматривать результаты команды.", ["Текст и расшифровка голосовых", "Фото по требованиям задачи", "Обратная связь руководителя"]],
  };
  const [title, description, features] = descriptions[key];
  body.innerHTML = '<section class="panel upcoming"><span class="feature-icon">' + icon(key) + '</span><span class="stage-label">В разработке</span><h2>' + title + '</h2><p>' + description + '</p><div class="feature-list">' + features.map(f => '<div><span class="feature-check" aria-hidden="true">·</span>' + f + '</div>').join("") + '</div><div class="upcoming-note">Правила работы этого раздела уточняются. Данные и действия здесь пока недоступны.</div></section>';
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
  const manage = cp.options.can_manage && !preview;
  const heading = app.querySelector(".heading-actions");
  if (manage) { heading.innerHTML = btn("Импорт", "import-counterparties", "secondary") + btn(icon("plus") + "Добавить контрагента", "create-counterparty"); action(heading, "create-counterparty", () => counterpartyDialog(null, body)); action(heading, "import-counterparties", () => importDialog(body)); }
  body.innerHTML = '<div class="counterparty-toolbar"><div class="search-field">' + icon("search") + '<input type="search" id="cp-search" aria-label="Поиск контрагентов по названию" placeholder="Поиск по названию" maxlength="200"></div><div class="toolbar-buttons">' + btn(icon("filter") + 'Фильтры <span class="filter-count" hidden></span>', "filters", "secondary") + (manage ? btn("Массовые действия", "batch", "secondary") : '') + '</div></div>' +
    '<div class="filter-panel" hidden><label>Статус<select data-filter="status">' + selectOptions(cp.options.statuses.map(s => ({...s, key:s.key === "" ? "unassigned" : s.key})), cp.status, "Все статусы") + '</select></label><label>Город<select data-filter="city">' + selectOptions(cp.options.cities, cp.city, "Все города") + '</select></label><label>Ответственный<select data-filter="assignee">' + selectOptions(cp.options.assignees, cp.assignee, "Все сотрудники") + '</select></label>' + btn("Сбросить", "reset-filters", "text-button") + '</div>' +
    '<div class="bulk-bar" hidden><strong data-selected-count></strong><div class="actions">' + btn("Изменить статус", "bulk-status", "secondary") + btn("Изменить город", "bulk-city", "secondary") + btn("Назначить ответственного", "bulk-assignee", "secondary") + btn("В архив", "bulk-archive", "text-danger") + '</div></div><div class="table-card"><div class="table-caption"><span><strong>Все контрагенты</strong> <span id="cp-total" class="count-badge">…</span></span><span class="table-tip">' + (manage ? 'Редактируйте поля прямо в таблице' : 'Доступные вам записи') + '</span></div><div class="table-area" aria-live="polite"></div><div class="table-footer"></div></div>';
  const searchInput = body.querySelector("#cp-search");
  searchInput.value = cp.q;
  let debounce;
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
  const manage = cp.options.can_manage && !preview;
  const items = cp.data.items;
  const table = body.querySelector(".table-area");
  body.querySelector("#cp-total").textContent = String(cp.data.total);
  const col = cp.batch && manage;
  table.innerHTML = '<div class="table-scroll"><table class="counterparty-table"><thead><tr>' + (col ? '<th class="check-cell"><input type="checkbox" id="select-page" aria-label="Выбрать всех контрагентов на странице"></th>' : '') + '<th class="name-col">Название</th><th>Номер телефона</th><th>Статус</th><th>Город</th><th>Ответственный</th>' + (manage ? '<th class="row-actions"><span class="sr-only">Действия</span></th>' : '') + '</tr></thead><tbody>' + items.map(item => {
    const controls = manage ? 'data-record="' + item.id + '" ' : '';
    const name = manage ? '<input class="cell-input cell-name" aria-label="Название контрагента" data-field="name" ' + controls + 'value="' + esc(item.name) + '" maxlength="200" required>' : '<button class="record-name" data-detail="' + item.id + '">' + esc(item.name) + '</button>';
    const phone = manage ? '<input class="cell-input" type="tel" aria-label="Номер телефона" data-field="phone" ' + controls + 'value="' + esc(item.phone) + '" maxlength="32" placeholder="Не указан">' : esc(item.phone || "—");
    const status = manage ? '<select class="cell-select status-select status-' + statusClass(item.status) + '" aria-label="Статус" data-field="status" ' + controls + '>' + cp.options.statuses.map(s => '<option value="' + esc(s.key) + '" ' + (s.key === item.status ? 'selected' : '') + '>' + esc(s.label) + '</option>').join("") + '</select>' : '<span class="status-tag status-' + statusClass(item.status) + '">' + esc(statusLabel(item.status)) + '</span>';
    const city = manage ? '<input class="cell-input city-input" aria-label="Город" data-field="city" ' + controls + 'value="' + esc(item.city) + '" maxlength="120" placeholder="Не указан">' : esc(item.city || "—");
    const assignee = manage ? '<select class="cell-select assignee-select" aria-label="Ответственный" data-field="assignee_id" ' + controls + '>' + selectOptions(cp.options.assignees,item.assignee_id) + '</select>' : esc(item.assignee_name || "Не назначен");
    return '<tr data-row="' + item.id + '" ' + (cp.selected.has(item.id) ? 'class="row-selected"' : '') + '>' + (col ? '<td class="check-cell"><input type="checkbox" data-select="' + item.id + '" aria-label="Выбрать ' + esc(item.name) + '" ' + (cp.selected.has(item.id) ? 'checked' : '') + '></td>' : '') + '<td><div class="name-cell">' + name + (manage ? '<button class="icon-button open-record" data-detail="' + item.id + '" aria-label="Открыть карточку ' + esc(item.name) + '">' + icon("open") + '</button>' : '') + '</div><span class="record-address">' + esc(item.address || "Адрес не указан") + '</span>' + (item.network ? '<span class="network-badge">Сеть: ' + esc(item.network.name) + '</span>' : '') + '</td><td>' + phone + '</td><td>' + status + '</td><td>' + city + '</td><td>' + assignee + '</td>' + (manage ? '<td class="row-actions"><button class="icon-button archive-record" data-archive="' + item.id + '" aria-label="Переместить в архив ' + esc(item.name) + '">' + icon("archive") + '</button></td>' : '') + '</tr>';
  }).join("") + '</tbody></table></div>' + (!items.length ? '<div class="table-empty">' + icon("counterparties") + '<h2>' + (cp.q || cp.status || cp.city || cp.assignee ? "Ничего не найдено" : "Начните с первого контрагента") + '</h2><p>' + (preview ? "Подключите сервер, чтобы создавать и редактировать клиентскую базу." : cp.q || cp.status || cp.city || cp.assignee ? "Попробуйте изменить поисковый запрос или сбросить фильтры." : manage ? "Добавьте компанию и назначьте сотрудника, который будет с ней работать." : "Здесь появятся контрагенты, которых назначит вам руководитель.") + '</p>' + (manage && !cp.q && !cp.status && !cp.city && !cp.assignee ? btn(icon("plus") + "Добавить контрагента", "first-counterparty") : '') + '</div>' : '');
  action(table, "first-counterparty", () => counterpartyDialog(null, body));
  if (manage) table.querySelectorAll("[data-row]").forEach(row => row.oncontextmenu = e => { e.preventDefault(); archiveDialog([Number(row.dataset.row)], body); });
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
    input.closest("tr").classList.toggle("row-selected", input.checked); updateSelection(body);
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
function updateSelection(body) {
  const bar = body.querySelector(".bulk-bar"); bar.hidden = !cp.selected.size;
  body.querySelector("[data-selected-count]").textContent = "Выбрано: " + cp.selected.size;
  const all = body.querySelector("#select-page");
  if (all) { const count = cp.data.items.filter(i => cp.selected.has(i.id)).length; all.checked = !!cp.data.items.length && count === cp.data.items.length; all.indeterminate = count > 0 && count < cp.data.items.length; }
}
function counterpartyForm(item) {
  return '<form method="post" class="stack counterparty-form">' + field("Название *", "name", "text", 'required maxlength="200" autocomplete="organization"') + '<div class="form-grid">' + field("Телефон", "phone", "tel", 'maxlength="32" placeholder="+7 999 123-45-67" autocomplete="tel"') + field("Город", "city", "text", 'maxlength="120" autocomplete="address-level2"') + '</div>' + field("Адрес", "address", "text", 'maxlength="500" autocomplete="street-address"') + field("Сайт", "website", "url", 'maxlength="500" placeholder="https://example.com"') + '<div class="form-grid"><label>Статус<select name="status">' + cp.options.statuses.map(s => '<option value="' + esc(s.key) + '" ' + (s.key === (item?.status ?? "new") ? 'selected' : '') + '>' + esc(s.label) + '</option>').join("") + '</select></label><label>Ответственный<select name="assignee_id">' + selectOptions(cp.options.assignees,item?.assignee_id) + '</select></label></div><p class="meta">Телефон укажите с кодом страны: + и от 8 до 15 цифр. Пробелы, скобки и дефисы допустимы.</p>' + submit(item ? "Сохранить изменения" : "Добавить контрагента") + '</form>';
}
function counterpartyDialog(item, body) {
  const context = captureContext();
  dialog.classList.add("wide-dialog");
  modal(item ? "Редактирование контрагента" : "Новый контрагент",counterpartyForm(item));
  const ownModal = modalEpoch;
  for (const key of ["name","phone","city","address","website","status"]) if (item) dialog.querySelector('[name="' + key + '"]').value = item[key] ?? "";
  bindForm(dialog, async values => {
    values.assignee_id = values.assignee_id ? Number(values.assignee_id) : null;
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
    const manage = cp.options.can_manage;
    dialog.classList.add("wide-dialog");
    modal(esc(item.name),'<div class="record-summary"><span class="status-tag status-' + statusClass(item.status) + '">' + esc(statusLabel(item.status)) + '</span><dl><div><dt>Телефон</dt><dd>' + esc(item.phone || "Не указан") + '</dd></div><div><dt>Адрес</dt><dd>' + esc([item.city,item.address].filter(Boolean).join(", ") || "Не указан") + '</dd></div><div><dt>Сайт</dt><dd id="record-website"></dd></div><div><dt>Ответственный</dt><dd>' + esc(item.assignee_name || "Не назначен") + '</dd></div></dl>' + (manage ? btn("Изменить данные", "edit-record", "secondary") : '') + '</div><div class="tabs record-tabs">' + ["contacts","conversations","location"].map((k,i) => btn(["Контакты","Разговоры","Местонахождение"][i],"record-"+k,i ? "" : "active")).join("") + '</div><div class="record-tab-body"></div>');
    const website = dialog.querySelector("#record-website"); website.textContent = item.website || "Не указан";
    if (item.website) {
      try { const url = new URL(item.website); if (["https:","http:"].includes(url.protocol)) { const link = document.createElement("a"); link.href = url.href; link.textContent = item.website; link.target = "_blank"; link.rel = "noopener noreferrer"; website.replaceChildren(link); } } catch { /* Keep invalid legacy URLs as plain text. */ }
    }
    action(dialog, "edit-record", () => counterpartyDialog(item, body));
    function tab(key) {
      dialog.querySelectorAll(".record-tabs button").forEach(b => b.classList.toggle("active", b.dataset.act === "record-"+key));
      dialog.querySelector(".record-tab-body").innerHTML = key === "contacts" ? '<p class="empty">Контактные лица пока не добавлены. Управление контактами появится на следующем этапе.</p>' : key === "conversations" ? '<p class="empty">История разговоров и аудит ИИ появятся после подключения модуля разговоров.</p>' : '<p class="meta">' + esc(item.address || "Добавьте адрес в карточке контрагента.") + '</p><p class="empty">Карта появится после подключения геокодирования.</p>';
    }
    for (const key of ["contacts","conversations","location"]) action(dialog,"record-"+key,() => tab(key));
    tab("contacts");
  } catch (err) { if (currentContext(context, body)) toast(err.message,true); }
}
function archiveDialog(ids, body) {
  const context = captureContext();
  modal("Переместить в архив?",'<form method="post" class="stack"><p>' + (ids.length === 1 ? 'Контрагент исчезнет из активного списка.' : 'Выбрано записей: ' + ids.length + '. Они исчезнут из активного списка.') + ' Данные сохранятся на сервере.</p><p class="meta">Интерфейс восстановления из архива появится отдельно.</p>' + submit("Переместить в архив") + '</form>');
  const ownModal = modalEpoch;
  bindForm(dialog, async () => { await request("counterparties/bulk", {ids,action:"archive"}); if (!currentContext(context, body) || ownModal !== modalEpoch) return; dialog.close(); cp.selected.clear(); await loadCounterpartyRows(body); if (currentContext(context, body)) toast("Контрагенты перемещены в архив"); });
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
  dialog.classList.remove("import-dialog", "wide-dialog");
  dialog.removeAttribute("aria-busy");
}
function currentImport(state) {
  return importState === state && state.modal === modalEpoch && currentContext(state.context, state.body) && dialog.open;
}
async function importRequest(path, {form, signal, blob = false} = {}) {
  const epoch = sessionEpoch;
  const options = {credentials:"include",cache:"no-store",signal};
  if (form) Object.assign(options,{method:"POST",headers:{"X-CSRFToken":session.csrf},body:form});
  const response = await fetch(api + "/api/" + path,options);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (epoch !== sessionEpoch) throw new Error("Сессия изменилась. Повторите действие.");
    const error = new Error(data.error || "Не удалось выполнить импорт. Повторите попытку.");
    error.status = response.status;
    throw error;
  }
  const data = blob ? await response.blob() : await response.json();
  if (epoch !== sessionEpoch) throw new Error("Сессия изменилась. Повторите действие.");
  return data;
}
function canConfirmImport(state) {
  return !!(currentImport(state) && !state.pending && state.file && state.preview?.can_import &&
    state.preview.error_count === 0 && state.preview.to_create > 0 &&
    typeof state.preview.preview_token === "string" && state.preview.preview_token);
}
function importDialog(body) {
  if (!api || !cp.options?.can_manage || !session.user?.owner) return;
  const context = captureContext();
  modal("Импорт контрагентов", '<div class="import-intro"><p>Загрузите Excel или JSON, проверьте результат и подтвердите добавление. До подтверждения база не изменится.</p></div><div class="import-templates"><span>Скачать шаблон</span>' + btn("Excel .xlsx", "template-xlsx", "secondary") + btn("JSON", "template-json", "secondary") + '</div><form id="import-form" class="stack"><label>Файл .xlsx или .json<input type="file" name="file" accept=".xlsx,.json" required></label><p class="meta import-file-hint">До 5 МБ и 5000 строк. Обязательно только название. Остальные ячейки можно оставить пустыми.</p><details class="import-format"><summary>Формат и правила импорта</summary><p>Столбцы шаблона Excel: «Название», «Телефон», «Статус», «Город», «Адрес», «Сайт», «Ответственный». В Excel также принимаются английские названия полей из JSON; повтор одного поля на двух языках не допускается. JSON — массив объектов с ключами <code>name, phone, status, city, address, website, assignee_id</code>. В поле «Ответственный» укажите ID действующего сотрудника организации или оставьте его пустым. Формулы Excel и неизвестные столбцы не принимаются.</p><p>Совпали название и адрес — строка будет пропущена, в том числе если оба адреса пусты. Одинаковые названия по разным адресам объединяются в сеть. Разные названия по одному адресу остаются отдельными контрагентами.</p><p>Пустые поля останутся пустыми. Дубли из архива также пропускаются — импорт не восстанавливает и не обновляет записи.</p></details><div class="import-file-name" role="status"></div><p class="error import-error" role="alert"></p><div class="actions">' + '<button class="btn" type="submit" data-act="import-preview">Проверить файл</button>' + '</div></form><div class="import-progress" role="status" hidden></div><div class="import-preview" hidden></div><div class="import-confirm-actions" hidden>' + btn("Подтвердить импорт", "import-confirm") + '<p class="meta">Будут добавлены только новые записи. Дубли не изменятся. Предпросмотр действует 30 минут.</p></div><div class="import-result" role="status" hidden></div>');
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

dialog.addEventListener("close", () => dialog.classList.remove("wide-dialog"));

function inviteDialog() {
  modal(
    "Пригласить сотрудника",
    '<form method="post" class="stack">' +
      field("Электронная почта", "email", "email", 'required maxlength="150"') +
      '<p class="meta">Одноразовая ссылка действует 24 часа. Передайте её сотруднику лично.</p>' +
      submit("Создать ссылку") +
      "</form>",
  );
  bindForm(dialog, async (data) => {
    const { url } = await request("invites", data);
    modal(
      "Ссылка для сотрудника",
      '<div class="stack">' +
        field("Ссылка-приглашение", "url", "text", "readonly") +
        btn("Скопировать ссылку", "copy") +
        '<p class="meta" role="status"></p></div>',
    );
    const input = dialog.querySelector("input");
    input.value = url;
    action(dialog, "copy", async () => {
      try {
        await navigator.clipboard.writeText(url);
        dialog.querySelector("[role=status]").textContent =
          "Ссылка скопирована.";
      } catch {
        input.select();
        dialog.querySelector("[role=status]").textContent =
          "Скопируйте выделенную ссылку.";
      }
    });
  });
}
function newRole() {
  modal(
    "Новая роль",
    '<form method="post" class="stack">' +
      field("Название роли", "name", "text", 'required maxlength="64"') +
      submit("Создать роль") +
      "</form>",
  );
  bindForm(dialog, async (data) => {
    await request("roles", data);
    dialog.close();
    await workspace();
  });
}
function editMember(m) {
  const choices = staff.roles
    .map(
      (r) =>
        '<label><input type="checkbox" value="' +
        r.id +
        '" ' +
        (m.roles.includes(r.id) ? "checked" : "") +
        ">" +
        esc(r.name) +
        "</label>",
    )
    .join("");
  modal(
    "Управление сотрудником",
    '<form method="post" class="stack"><strong>' +
      esc(m.name) +
      '</strong><p class="meta">' +
      esc(m.email) +
      '</p><h3>Роли</h3><div class="checks">' +
      (choices || '<p class="meta">В организации пока нет ролей.</p>') +
      "</div>" +
      submit("Сохранить роли") +
      btn("Исключить из организации", "remove", "secondary") +
      "</form>",
  );
  bindForm(dialog, async (_, form) => {
    await request("members/" + m.id, {
      action: "roles",
      roles: [...form.querySelectorAll(":checked")].map((i) => Number(i.value)),
    });
    dialog.close();
    await workspace();
  });
  action(dialog, "remove", () => {
    modal(
      "Исключить сотрудника?",
      '<form method="post" class="stack"><p>' +
        esc(m.name) +
        ' потеряет роли и доступ к организации.</p><p class="error" role="alert"></p><div class="actions">' +
        btn("Отмена", "cancel", "secondary") +
        '<button class="danger" type="submit">Исключить</button></div></form>',
    );
    action(dialog, "cancel", () => editMember(m));
    bindForm(dialog, async () => {
      await request("members/" + m.id, { action: "remove" });
      dialog.close();
      await workspace();
    });
  });
}
function renderStaff(body) {
  const members = staffTab === "members";
  body.innerHTML =
    '<div class="tabs">' +
    ["members", "roles"]
      .map((k) =>
        btn(
          k === "members"
            ? "Сотрудники · " + staff.members.length
            : "Роли · " + staff.roles.length,
          k,
          staffTab === k ? "active" : "",
        ),
      )
      .join("") +
    '</div><div class="section-tools">' +
    (members
      ? '<input type="search" aria-label="Поиск сотрудников" placeholder="Поиск по имени или почте">'
      : "<h2>Роли организации</h2>" + btn("Создать роль", "new", "secondary")) +
    '</div><section class="panel" aria-label="' +
    (members ? "Сотрудники" : "Роли") +
    '"></section>';
  for (const k of ["members", "roles"])
    action(body, k, () => {
      staffTab = k;
      renderStaff(body);
    });
  const panel = body.querySelector(".panel");
  if (!members) {
    action(body, "new", newRole);
    panel.innerHTML =
      staff.roles
        .map(
          (r) =>
            '<div class="row"><strong class="person">' +
            esc(r.name) +
            '</strong><span class="meta">Сотрудников · ' +
            staff.members.filter((m) => m.roles.includes(r.id)).length +
            "</span></div>",
        )
        .join("") || '<p class="empty">Пока нет ролей.</p>';
    return;
  }
  const input = body.querySelector("input");
  input.value = search;
  function rows() {
    const filtered = staff.members.filter((m) =>
      (m.name + " " + m.email).toLowerCase().includes(search.toLowerCase()),
    );
    panel.innerHTML =
      filtered
        .map(
          (m) =>
            '<div class="row">' +
            avatar(m.name) +
            '<div class="person"><strong>' +
            esc(m.name) +
            "</strong><small>" +
            esc(m.email) +
            "</small></div><div>" +
            (m.owner
              ? '<span class="tag">Создатель</span>'
              : staff.roles
                  .filter((r) => m.roles.includes(r.id))
                  .map((r) => '<span class="tag">' + esc(r.name) + "</span>")
                  .join("")) +
            "</div>" +
            (m.owner ? "" : btn("Управлять", "member-" + m.id, "secondary")) +
            "</div>",
        )
        .join("") || '<p class="empty">Совпадений нет.</p>';
    for (const m of filtered)
      action(panel, "member-" + m.id, () => editMember(m));
  }
  input.oninput = () => {
    search = input.value;
    rows();
  };
  rows();
}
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
start();
