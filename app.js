"use strict";
const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const api = window.CRM_API_ORIGIN ? new URL(window.CRM_API_ORIGIN).origin : null;
const authPage = api ? new URL("/auth/", api) : null;
let inviteToken =
  new URLSearchParams(location.hash.slice(1)).get("invite") || "";
if (inviteToken)
  history.replaceState(null, "", location.pathname + location.search);
let session,
  staff,
  section,
  staffTab = "members",
  search = "";
const titles = {
  clients: "Клиенты",
  info: "Основная информация",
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
    name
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
  if (!response.ok)
    throw new Error(body.error || "Сервис временно недоступен.");
  return body;
}
function bindForm(root, fn) {
  const form = root.querySelector("form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = form.querySelector("[type=submit]");
    if (button.disabled) return;
    button.disabled = true;
    const error = form.querySelector(".error");
    error.textContent = "";
    try {
      await fn(Object.fromEntries(new FormData(form)), form);
    } catch (err) {
      error.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });
}
function modal(title, html) {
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
  const signup = mode === "register",
    creating = signup && !inviteToken;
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
    (signup
      ? '<div id="mail" class="stack">' +
        btn("Получить код на почту", "mail", "secondary") +
        field(
          "Код из письма",
          "mail_code",
          "text",
          'required inputmode="numeric" pattern="[0-9]{8}" maxlength="8"',
        ) +
        '<p class="meta" role="status"></p></div>'
      : "") +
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
  if (signup) {
    action(app, "mail", async (e) => {
      const button = e.currentTarget,
        input = app.querySelector("[name=email]"),
        message = app.querySelector("#mail [role=status]");
      if (!input.reportValidity()) return;
      button.disabled = true;
      try {
        const reply = await request("email-code", { email: input.value });
        message.textContent = reply.local_mailbox
          ? "Тестовое письмо сохранено в папке var/mail сервера."
          : "Проверьте входящие письма. Код действует 10 минут.";
      } catch (err) {
        message.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    });
  }
  if (creating) {
    factor.innerHTML =
      btn("Настроить второй фактор", "setup", "secondary") +
      '<p class="error" role="alert"></p>';
    action(factor, "setup", async (e) => {
      e.currentTarget.disabled = true;
      try {
        const result = await request("setup", {});
        factor.innerHTML =
          '<p class="meta">Добавьте ключ в приложение-аутентификатор и введите шестизначный код.</p><code class="key">' +
          esc(result.secret) +
          "</code>" +
          otp;
      } catch (err) {
        factor.querySelector(".error").textContent = err.message;
        factor.querySelector("button").disabled = false;
      }
    });
  }
  action(app, "switch", () => auth(signup ? "login" : "register"));
  bindForm(app, async (values) => {
    if (creating && !values.otp)
      throw new Error("Настройте второй фактор для аккаунта создателя.");
    const answer = await request(signup ? "register" : "login", {
      ...values,
      invite: inviteToken,
    });
    if (answer.mfa) {
      factor.innerHTML = otp;
      factor.querySelector("input").focus();
      return;
    }
    inviteToken = "";
    session = await request("state");
    if (new URL(session.frontend, location.origin).origin !== location.origin)
      location.replace(session.frontend);
    else await workspace();
  });
}
function profileDialog() {
  const u = session.user;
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
    dialog.querySelector('[name="' + key + '"]').value = u[key];
  action(dialog, "logout", async () => {
    try {
      await request("logout", {});
      inviteToken = "";
      dialog.close();
      await start(false);
    } catch (err) {
      dialog.querySelector(".error").textContent = err.message;
    }
  });
  bindForm(dialog, async (values) => {
    await request("profile", values);
    session = await request("state");
    dialog.close();
    await workspace();
  });
}
async function workspace() {
  const preview = !api;
  const u = session.user;
  if (!section || (section === "staff" && !u.owner))
    section = u.owner ? "staff" : "clients";
  const keys = u.org ? ["clients", "info", ...(u.owner ? ["staff"] : [])] : [];
  app.innerHTML =
    '<div class="shell"><aside class="sidebar">' +
    brand +
    '<div class="org"><small>Организация</small><strong>' +
    esc(u.org || "Без организации") +
    '</strong></div><nav class="nav" aria-label="Разделы">' +
    keys
      .map(
        (k) =>
          '<button data-section="' +
          k +
          '" ' +
          (section === k ? 'class="active" aria-current="page"' : "") +
          '><span class="ico" aria-hidden="true">' +
          { clients: "◎", info: "▤", staff: "▦" }[k] +
          "</span>" +
          titles[k] +
          "</button>",
      )
      .join("") +
    '</nav><button class="account" data-act="profile" title="Мой профиль">' +
    avatar(u.name) +
    "<span>" +
    esc(u.name) +
    '</span></button></aside><div class="content"><header class="top">Рабочее пространство <span aria-hidden="true">/</span> ' +
    esc(u.org || u.name) +
    '</header><main class="main"><div class="heading"><h1>' +
    esc(u.org ? titles[section] : "Мой аккаунт") +
    "</h1>" +
    (section === "staff" && u.owner
      ? btn("Пригласить сотрудника", "invite")
      : "") +
    '</div><div id="body"></div></main></div></div>';
  app.querySelectorAll("[data-section]").forEach(
    (b) =>
      (b.onclick = () => {
        section = b.dataset.section;
        workspace();
      }),
  );
  if (preview) {
    app.querySelector(".account").remove();
    app.querySelector('[data-act="invite"]')?.remove();
    app.querySelector(".top").textContent = "Предпросмотр интерфейса";
    app.querySelector(".heading").insertAdjacentHTML("beforebegin", '<p class="notice">Режим просмотра. Сервер CRM ещё не подключён.</p>');
    if (section === "staff") app.querySelector("#body").textContent = "После подключения здесь появятся сотрудники и роли организации.";
    return;
  }
  action(app, "profile", profileDialog);
  action(app, "invite", inviteDialog);
  if (!u.org) {
    app.querySelector("#body").innerHTML =
      '<p class="hint">Для вступления в организацию откройте приглашение и войдите с этим аккаунтом.</p>';
    return;
  }
  if (section === "staff" && u.owner) {
    const body = app.querySelector("#body");
    body.textContent = "Загрузка сотрудников…";
    try {
      staff = await request("staff");
      if (body.isConnected) renderStaff(body);
    } catch (err) {
      body.textContent = err.message;
    }
  }
}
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
    session = {user:{org:"Демонстрация", name:"Предпросмотр", owner:true}};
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
    session = await request("state");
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
