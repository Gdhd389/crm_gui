"use strict";
(() => {
  const Admin = window.CRMAdmin = {};
  let serial = 0;
  const permissionNames = {
    "counterparties.view":"Просмотр контрагентов","counterparties.create":"Создание контрагентов","counterparties.edit":"Изменение контрагентов","counterparties.delete":"Удаление и восстановление контрагентов","counterparties.import":"Импорт контрагентов","counterparties.assign":"Назначение ответственных","counterparties.export":"Экспорт контрагентов",
    "tasks.view":"Просмотр задач","tasks.create":"Постановка задач","tasks.edit":"Изменение задач","tasks.delete":"Удаление задач","tasks.approve":"Согласование задач",
    "reports.view":"Просмотр отчётов","reports.submit":"Отправка отчётов","reports.review":"Проверка отчётов","reports.edit":"Изменение отчётов",
    "staff.view":"Просмотр команды","staff.manage":"Управление сотрудниками","staff.roles":"Управление ролями","staff.hierarchy":"Управление подчинением",
    "knowledge.view":"Просмотр базы знаний","knowledge.propose":"Предложения в базу знаний","knowledge.approve":"Публикация знаний (владелец)",
    "calls.view":"Просмотр разговоров","calls.create":"Добавление разговоров","calls.edit":"Изменение расшифровок","calls.review":"Аудит разговоров",
    "assistant.use":"Диалоги с ИИ","assistant.act":"Действия ИИ","routes.view":"Просмотр маршрутов","routes.plan":"Построение маршрутов",
    "settings.manage":"Настройки организации","audit.view":"Просмотр журнала аудита",
  };
  const finish = label => '<p class="error" role="alert"></p><button class="btn" type="submit">' + label + '</button>';
  function open(ctx,title,html) {
    const root = ctx.modal(title,html), token = String(++serial); root.dataset.adminView = token;
    return {root,current:() => ctx.current() && root.open && root.dataset.adminView === token};
  }
  function bind(ctx,view,fn) {
    ctx.bindForm(view.root,async (values,form) => { if (view.current()) await fn(values,form); });
  }
  const input = (ctx,label,name,value = "",type = "text",attrs = "") => ctx.field(label,name,type,'value="' + ctx.esc(value) + '" ' + attrs);
  const select = (ctx,label,name,items,value,empty) => '<label>' + label + '<select name="' + name + '">' + (empty === undefined ? '' : '<option value="">' + ctx.esc(empty) + '</option>') + items.map(i => '<option value="' + ctx.esc(i.id) + '" ' + (String(i.id) === String(value) ? 'selected' : '') + '>' + ctx.esc(i.name) + '</option>').join('') + '</select></label>';
  function grants(ctx,keys,value = {}) {
    return '<div class="permission-list">' + keys.map(key => '<label><span>' + ctx.esc(permissionNames[key] || key) + '</span><select data-permission="' + ctx.esc(key) + '">' + [["","Не задано"],["deny","Запрет"],["self","Своё"],["team","Своя ветвь"],["org","Организация"]].map(([v,label]) => '<option value="' + v + '" ' + (value[key] === v || (!value[key] && !v) ? 'selected' : '') + '>' + label + '</option>').join('') + '</select></label>').join('') + '</div><p class="meta">Применимые разрешения пользователя и его ролей складываются: самое широкое разрешение действует даже при запрете. Без разрешения доступ закрыт. Владение организацией не назначается ролью.</p>';
  }
  const readGrants = form => Object.fromEntries([...form.querySelectorAll('[data-permission]')].filter(n => n.value).map(n => [n.dataset.permission,n.value]));
  Admin.organizations = ctx => {
    const {esc,btn} = ctx;
    const view = open(ctx,"Мои организации",'<div class="stack"><div class="organization-list">' + (ctx.state.memberships || []).map(m => '<div class="row"><div class="person"><strong>' + esc(m.name) + '</strong><small>' + esc(m.owner ? 'Владелец' : m.position || 'Сотрудник') + '</small></div>' + (Number(m.org_id) === Number(ctx.user.org_id) ? '<span class="tag">Текущая</span>' : btn('Открыть','org-' + m.org_id,'secondary')) + '</div>').join('') + '</div><div class="actions">' + btn("Создать организацию","org-create") + btn("Принять приглашение","org-join","secondary") + '</div><p class="error" role="alert"></p></div>');
    for (const m of ctx.state.memberships || []) ctx.action(view.root,'org-' + m.org_id,async e => {
      e.currentTarget.disabled = true;
      try { await ctx.changeOrganization("organizations/switch",{org_id:m.org_id}); }
      catch (err) { if (view.current()) { view.root.querySelector('.error').textContent = err.message; e.currentTarget.disabled = false; } }
    });
    ctx.action(view.root,"org-create",() => {
      const create = open(ctx,"Создать организацию",'<form class="stack">' + input(ctx,"Название организации","name","","text",'required maxlength="100" autocomplete="organization"') + '<p class="meta">Ваша учётная запись останется общей; данные и права каждой организации изолированы.</p>' + finish("Создать") + '</form>');
      bind(ctx,create,async values => { await ctx.changeOrganization("organizations/create",values); });
    });
    ctx.action(view.root,"org-join",() => {
      const join = open(ctx,"Принять приглашение",'<form class="stack">' + input(ctx,"Ссылка или код приглашения","invite","","text",'required maxlength="1000"') + '<p class="meta">Приглашение должно быть выдано на почту вашего аккаунта.</p>' + finish("Присоединиться") + '</form>');
      bind(ctx,join,async values => {
        let token = values.invite.trim();
        try { const url = new URL(token); token = new URLSearchParams(url.hash.slice(1)).get("invite") || ""; } catch {}
        if (!token || token.length > 128) throw new Error("Проверьте ссылку приглашения.");
        await ctx.changeOrganization("organizations/join",{invite:token});
      });
    });
  };
  Admin.invite = ctx => {
    const view = open(ctx,"Пригласить сотрудника",'<form class="stack">' + input(ctx,"Электронная почта","email","","email",'required maxlength="150" autocomplete="email"') + '<p class="meta">Ссылка действует 24 часа. Передайте её сотруднику лично. Для нового аккаунта обязательны подтверждение почты и MFA.</p>' + finish("Создать ссылку") + '</form>');
    bind(ctx,view,async values => {
      const data = await ctx.request("invites",values); if (!view.current()) return;
      const result = open(ctx,"Приглашение сотрудника",'<div class="stack">' + input(ctx,"Ссылка","url",data.url,"text","readonly") + ctx.btn("Скопировать","copy") + '<p role="status" class="meta"></p></div>');
      ctx.action(result.root,"copy",async () => {
        const field = result.root.querySelector("input");
        try { await navigator.clipboard.writeText(data.url); if (result.current()) result.root.querySelector('[role=status]').textContent = "Ссылка скопирована."; }
        catch { if (result.current()) { field.select(); result.root.querySelector('[role=status]').textContent = "Скопируйте выделенную ссылку."; } }
      });
    });
  };
  async function readAvatar(file) {
    if (!["image/png","image/jpeg"].includes(file.type) || file.size > 150 * 1024) throw new Error("Выберите PNG или JPEG размером до 150 КБ.");
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve,reject) => { const item = new Image(); item.onload = () => resolve(item); item.onerror = () => reject(new Error("Не удалось прочитать изображение.")); item.src = url; });
      const canvas = document.createElement("canvas"), ratio = Math.min(1,256 / Math.max(image.width,image.height));
      canvas.width = Math.max(1,Math.round(image.width * ratio)); canvas.height = Math.max(1,Math.round(image.height * ratio));
      canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
      for (const quality of [0.8,0.6,0.4,0.25,0.15]) { const value = canvas.toDataURL("image/jpeg",quality); if (value.length <= 12000) return value; }
      throw new Error("Выберите более простое изображение: аватар должен занимать до 9 КБ после уменьшения.");
    } finally { URL.revokeObjectURL(url); }
  }
  Admin.profile = ctx => {
    const u = ctx.user;
    const view = open(ctx,"Мой профиль",'<form class="stack">' + input(ctx,"ФИО","name",u.name,"text",'required maxlength="120" autocomplete="name"') + '<div class="form-grid">' + input(ctx,"Возраст","age",u.age,"number",'min="1" max="120" step="1"') + input(ctx,"Телефон","phone",u.phone,"tel",'maxlength="32" readonly') + '</div><label>О себе<textarea name="description" maxlength="2000" rows="3">' + ctx.esc(u.description || '') + '</textarea></label><label>Аватар (PNG или JPEG, до 150 КБ)<input type="file" name="avatar_file" accept="image/png,image/jpeg"></label><label class="check-label"><input type="checkbox" name="remove_avatar"> Удалить аватар</label><p class="meta">Почта: ' + ctx.esc(u.email) + '. Личные данные общие для всех организаций. Должность в текущей организации: ' + ctx.esc(u.position || "Не задана") + '.</p>' + finish("Сохранить профиль") + '<div class="actions">' + ctx.btn("Сменить почту или телефон","change-contact","secondary") + ctx.btn("Выйти из аккаунта","logout","text-danger") + '</div>' + (u.org ? ctx.btn("Покинуть организацию","leave-profile","text-danger") : '') + ctx.btn("Удалить аккаунт","delete-account","text-danger") + '</form>');
    bind(ctx,view,async (values,form) => {
      let avatar = u.avatar || "";
      const file = form.querySelector('[name=avatar_file]').files[0];
      if (form.querySelector('[name=remove_avatar]').checked) avatar = "";
      else if (file) {
        avatar = await readAvatar(file);
      }
      if (!view.current()) return;
      await ctx.request("profile",{name:values.name,age:values.age,phone:u.phone || "",description:values.description,avatar});
      if (view.current()) await ctx.refreshSession();
    });
    ctx.action(view.root,"change-contact",() => contactChange(ctx));
    ctx.action(view.root,"leave-profile",() => Admin.leave(ctx));
    ctx.action(view.root,"delete-account",() => {
      const remove = open(ctx,"Удалить аккаунт",'<form class="stack"><p>Сначала передайте владение и покиньте все организации. Доступ к аккаунту будет закрыт; деловые записи организации сохранятся согласно срокам хранения.</p>' + input(ctx,"Текущий пароль","password","","password",'required maxlength="128" autocomplete="current-password"') + input(ctx,"Новый код приложения-аутентификатора","otp","","text",'required pattern="[0-9]{6}" inputmode="numeric" maxlength="6" autocomplete="one-time-code"') + finish("Удалить аккаунт") + '</form>');
      bind(ctx,remove,async values => { await ctx.request("account/delete",values); if (remove.current()) await ctx.refreshSession(); });
    });
    ctx.action(view.root,"logout",async e => {
      e.currentTarget.disabled = true;
      try { await ctx.logout(); } catch (err) { if (view.current()) { view.root.querySelector('.error').textContent = err.message; e.currentTarget.disabled = false; } }
    });
  };
  function contactChange(ctx) {
    const view = open(ctx,"Смена личного контакта",'<form class="stack">' + input(ctx,"Новая почта","email",ctx.user.email,"email",'required maxlength="150" autocomplete="email"') + input(ctx,"Новый телефон","phone",ctx.user.phone,"tel",'maxlength="32" autocomplete="tel"') + input(ctx,"Текущий пароль","password","","password",'required maxlength="128" autocomplete="current-password"') + input(ctx,"Код приложения-аутентификатора","otp","","text",'required pattern="[0-9]{6}" inputmode="numeric" maxlength="6" autocomplete="one-time-code"') + '<p class="meta">Сначала подтвердите старую почту, затем новый адрес. Руководитель организации не может сменить ваш глобальный контакт.</p>' + finish("Получить код на старую почту") + '</form>');
    bind(ctx,view,async values => { await ctx.request("profile/contact/start",values); if (view.current()) verify("old"); });
    function verify(stage) {
      const next = open(ctx,stage === "old" ? "Подтвердите старую почту" : "Подтвердите новую почту",'<form class="stack"><p class="meta">Введите восьмизначный код из письма.</p>' + input(ctx,"Код из письма","code","","text",'required pattern="[0-9]{8}" inputmode="numeric" maxlength="8" autocomplete="one-time-code"') + finish("Подтвердить") + '</form>');
      bind(ctx,next,async values => {
        await ctx.request(stage === "old" ? "profile/contact/verify-old" : "profile/contact/confirm",values); if (!next.current()) return;
        if (stage === "old") verify("new"); else { ctx.toast("Личный контакт изменён"); await ctx.refreshSession(); }
      });
    }
  }
  Admin.staff = async ctx => {
    ctx.body.innerHTML = '<p class="loading" role="status">Загрузка команды…</p>';
    const data = await ctx.request("staff"); if (!ctx.current()) return;
    let tab = "members", query = "";
    const owner = ctx.user.owner, keys = (data.permission_keys || Object.keys(permissionNames)).filter(key => !["knowledge.propose", "knowledge.approve"].includes(key));
    function allowed(permission,member) {
      if (owner) return true;
      const scope = ctx.permissions[permission];
      if (scope === "org") return true;
      if (scope === "self") return member.id === ctx.user.id;
      if (scope !== "team") return false;
      const own = data.members.find(m => m.id === ctx.user.id);
      if (!own) return false;
      const reached = new Set([own.membership_id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const candidate of data.members) if (!reached.has(candidate.membership_id) && (candidate.managers || []).some(id => reached.has(id))) {
          reached.add(candidate.membership_id); changed = true;
        }
      }
      return reached.has(member.membership_id);
    }
    const manageable = member => !member.owner && (owner || allowed("staff.manage",member) || allowed("staff.hierarchy",member));
    function render() {
      if (!ctx.current()) return;
      ctx.body.innerHTML = '<div class="tabs">' + ctx.btn("Сотрудники · " + data.members.length,"members",tab === "members" ? "active" : "") + ctx.btn("Роли · " + data.roles.length,"roles",tab === "roles" ? "active" : "") + '</div><div class="section-tools">' + (tab === "members" ? '<input type="search" data-search aria-label="Поиск сотрудников" placeholder="Имя или почта" value="' + ctx.esc(query) + '">' : '<h2>Роли и права</h2>' + (owner ? ctx.btn("Создать роль","new-role","secondary") : '')) + '</div><section class="panel staff-panel"></section>';
      for (const key of ["members","roles"]) ctx.action(ctx.body,key,() => { tab = key; render(); });
      const panel = ctx.body.querySelector('.staff-panel');
      if (tab === "roles") {
        panel.innerHTML = data.roles.map(r => '<div class="row"><strong class="person">' + ctx.esc(r.name) + '</strong><span class="meta">Сотрудников: ' + data.members.filter(m => m.roles.includes(r.id)).length + '</span>' + (owner ? ctx.btn("Права","role-" + r.id,"secondary") : '') + '</div>').join('') || '<p class="empty">Роли не созданы.</p>';
        if (owner) { ctx.action(ctx.body,"new-role",() => roleDialog(null)); for (const r of data.roles) ctx.action(panel,"role-" + r.id,() => roleDialog(r)); }
      } else {
        const rows = () => {
          const members = data.members.filter(m => (m.name + " " + m.email).toLowerCase().includes(query.toLowerCase()));
          panel.innerHTML = members.map(m => '<div class="row">' + ctx.avatar(m.name) + '<div class="person"><strong>' + ctx.esc(m.name) + '</strong><small>' + ctx.esc(m.email) + '</small><small>' + ctx.esc(m.position || "Должность не задана") + '</small><small>Руководители: ' + ctx.esc((m.managers || []).map(id => data.members.find(p => p.membership_id === id)?.name || "—").join(", ") || "Не назначены") + '</small></div><div class="staff-tags">' + (m.owner ? '<span class="tag">Владелец</span>' : m.roles.map(id => '<span class="tag">' + ctx.esc(data.roles.find(r => r.id === id)?.name || "Роль") + '</span>').join('')) + '</div>' + '<div class="actions staff-actions">' + (allowed("tasks.view",m) || allowed("tasks.edit",m) ? ctx.btn("График","schedule-" + m.id,"secondary") : '') + (manageable(m) ? ctx.btn("Управлять","member-" + m.id,"secondary") : '') + '</div></div>').join('') || '<p class="empty">Совпадений нет.</p>';
          for (const m of members) {
            ctx.action(panel,"member-" + m.id,() => memberDialog(m));
            ctx.action(panel,"schedule-" + m.id,async () => {
              try { await window.CRMWork.scheduleForm(ctx,m); }
              catch (error) { if (ctx.current()) ctx.toast(error.message); }
            });
          }
        };
        const search = ctx.body.querySelector('[data-search]'); search.oninput = () => { query = search.value; rows(); }; rows();
      }
    }
    function roleDialog(role) {
      const view = open(ctx,role ? "Права роли" : "Новая роль",'<form class="stack">' + input(ctx,"Название","name",role?.name,"text",'required maxlength="64"') + grants(ctx,keys,role?.permissions) + finish("Сохранить роль") + '</form>');
      view.root.classList.add("wide-dialog");
      bind(ctx,view,async (values,form) => {
        await ctx.request("roles",{name:values.name,permissions:readGrants(form),...(role ? {id:role.id} : {})});
        if (view.current()) { view.root.close(); await ctx.refreshSession(); }
      });
    }
    function memberDialog(m) {
      const canManage = !m.owner && allowed("staff.manage",m), canHierarchy = !m.owner && allowed("staff.hierarchy",m);
      const view = open(ctx,"Сотрудник организации",'<div class="stack"><strong>' + ctx.esc(m.name) + '</strong><p class="meta">' + ctx.esc(m.email) + '</p>' + (canManage ? '<form class="stack">' + input(ctx,"Должность в организации","position",m.position,"text",'maxlength="120"') + input(ctx,"Часовой пояс (пусто — по организации)","timezone",m.timezone || "","text",'maxlength="64" placeholder="Europe/Moscow"') + finish("Сохранить должность") + '</form>' : '') + (owner && !m.owner ? '<div class="actions">' + ctx.btn("Роли","member-roles","secondary") + ctx.btn("Личные права","member-grants","secondary") + '</div>' : '') + (canHierarchy && !m.owner ? ctx.btn("Руководители","managers","secondary") : '') + (canManage ? ctx.btn(owner ? "Передать дела и исключить" : "Исключить сотрудника","offboard","text-danger") : '') + '</div>');
      if (canManage) bind(ctx,view,async values => { await ctx.request("members/" + m.id,{action:"profile",...values}); if (view.current()) { view.root.close(); await ctx.refresh(); } });
      ctx.action(view.root,"member-roles",() => {
        const roles = open(ctx,"Роли сотрудника",'<form class="stack"><p>' + ctx.esc(m.name) + '</p><div class="checks">' + data.roles.map(r => '<label class="check-label"><input type="checkbox" name="role" value="' + r.id + '" ' + (m.roles.includes(r.id) ? 'checked' : '') + '> ' + ctx.esc(r.name) + '</label>').join('') + '</div>' + finish("Сохранить роли") + '</form>');
        bind(ctx,roles,async (_,form) => { await ctx.request("members/" + m.id,{action:"roles",roles:[...form.querySelectorAll('[name=role]:checked')].map(n => Number(n.value))}); if (roles.current()) { roles.root.close(); await ctx.refreshSession(); } });
      });
      ctx.action(view.root,"member-grants",() => {
        const rights = open(ctx,"Личные права сотрудника",'<form class="stack"><p>' + ctx.esc(m.name) + '</p>' + grants(ctx,keys,m.permissions) + finish("Сохранить права") + '</form>'); rights.root.classList.add("wide-dialog");
        bind(ctx,rights,async (_,form) => { await ctx.request("members/" + m.id,{action:"permissions",permissions:readGrants(form)}); if (rights.current()) { rights.root.close(); await ctx.refreshSession(); } });
      });
      ctx.action(view.root,"managers",() => {
        const managers = open(ctx,"Руководители сотрудника",'<form class="stack"><p class="meta">Несколько руководителей разрешены. Сервер отклонит циклы подчинения.</p><div class="checks">' + data.members.filter(p => p.id !== m.id).map(p => '<label class="check-label"><input type="checkbox" name="manager" value="' + p.membership_id + '" ' + ((m.managers || []).includes(p.membership_id) ? 'checked' : '') + '> ' + ctx.esc(p.name) + '</label>').join('') + '</div>' + finish("Сохранить подчинение") + '</form>');
        bind(ctx,managers,async (_,form) => {
          const selected = [...form.querySelectorAll('[name=manager]:checked')].map(n => Number(n.value));
          await ctx.request("hierarchy",{member_id:m.membership_id,manager_ids:selected});
          if (managers.current()) { managers.root.close(); await ctx.refresh(); }
        });
      });
      ctx.action(view.root,"offboard",() => {
        const offboard = open(ctx,"Передать дела и исключить сотрудника",'<form class="stack"><p>Сотрудник ' + ctx.esc(m.name) + ' потеряет доступ к этой организации. Учётная запись в других организациях сохранится.</p>' + (owner ? select(ctx,"Кому передать незавершённые задачи и клиентов","transfer_to",data.members.filter(p => p.id !== m.id),null,"Без передачи (если открытых дел нет)") : '<p class="meta">Открытые дела передаёт владелец организации.</p>') + '<p class="meta">Сервер проверит открытые задачи и контрагентов до исключения.</p>' + finish(owner ? "Передать дела и исключить" : "Исключить сотрудника") + '</form>');
        bind(ctx,offboard,async values => { await ctx.request("members/" + m.id,{action:"remove",...(values.transfer_to ? {transfer_to:Number(values.transfer_to)} : {})}); if (offboard.current()) { offboard.root.close(); await ctx.refresh(); } });
      });
    }
    render();
  };
  Admin.settings = async ctx => {
    ctx.body.innerHTML = '<p class="loading" role="status">Загрузка настроек…</p>';
    const data = await ctx.request("settings"); if (!ctx.current()) return;
    const settings = data.settings || {}, schedule = settings.schedule || {}, ai = settings.ai || {};
    const aiActions = [["tasks.create","Постановка задач"],["counterparties.assign","Назначение контрагентов"],["workload.set","План нагрузки"],["memory.save","Сохранение договорённостей"],["routes.plan","Построение маршрутов"]];
    ctx.body.innerHTML = '<section class="panel settings-panel"><form class="stack">' + input(ctx,"Название организации","org_name",data.name || ctx.user.org,"text",'required maxlength="100"') + input(ctx,"Часовой пояс организации","timezone",settings.timezone || "Europe/Moscow","text",'required maxlength="64"') + '<fieldset><legend>Рабочая неделя</legend><div class="weekdays">' + ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map((label,i) => '<label class="check-label"><input type="checkbox" name="weekday" value="' + i + '" ' + ((schedule.weekdays || [0,1,2,3,4]).includes(i) ? 'checked' : '') + '> ' + label + '</label>').join('') + '</div></fieldset><div class="form-grid">' + input(ctx,"Начало рабочего дня","work_start",schedule.work_start || "09:00","time","required") + input(ctx,"Конец рабочего дня","work_end",schedule.work_end || "18:00","time","required") + input(ctx,"Начало окна обеда","lunch_start",schedule.lunch_start || "12:00","time","required") + input(ctx,"Конец окна обеда","lunch_end",schedule.lunch_end || "14:00","time","required") + input(ctx,"Обед, минут","lunch_minutes",schedule.lunch_minutes || 60,"number",'required min="15" max="180"') + select(ctx,"Ждёт отчёта за часов до срока","report_wait_hours",[{id:2,name:"2 часа"},{id:3,name:"3 часа"}],settings.report_wait_hours || 3) + '</div><div class="form-grid">' + input(ctx,"Начало тихих часов","quiet_start",settings.quiet_start || "21:00","time","required") + input(ctx,"Конец тихих часов","quiet_end",settings.quiet_end || "07:00","time","required") + '</div><p class="meta">Тихие часы относятся к повторным тревогам. Сводка за день в 22:00 приходит один раз отдельно. Настройки звука и собственных напоминаний доступны в блоке уведомлений.</p>' + select(ctx,"Политика действий ИИ","assistant_policy",[{id:"confirm",name:"Применять после подтверждения"},{id:"auto",name:"Разрешить автоматическое применение в пределах прав"},{id:"disabled",name:"Отключить действия ИИ"}],settings.assistant_policy || "confirm") + '<fieldset><legend>ИИ в этой организации</legend><label class="check-label"><input type="checkbox" name="ai_enabled" ' + (ai.enabled === true ? 'checked' : '') + '> Включить Polza.ai</label><div class="form-grid">' + input(ctx,"Лимит расходов, ₽","ai_budget",ai.budget_rub ?? "500","number",'required min="0" max="500" step="0.01"') + input(ctx,"Максимум токенов ответа","ai_max_tokens",ai.max_tokens || 2048,"number",'required min="128" max="8192" step="1"') + '</div><p class="meta">Суммарный серверный предел — 500 ₽; это лимит расходов, без автоматического пополнения. API-ключ, разрешённые модели и тарифный предел задаются в защищённой конфигурации сервера.</p><div class="checks">' + aiActions.map(([id,label]) => '<label class="check-label"><input type="checkbox" name="ai_action" value="' + id + '" ' + ((ai.actions || []).includes(id) ? 'checked' : '') + '> ' + label + '</label>').join('') + '</div><p class="meta">Политика и список действий не расширяют права сотрудника.</p></fieldset><label>Дополнительные роли контактов<textarea name="contact_roles" maxlength="3250" rows="3" placeholder="По одной роли в строке">' + ctx.esc((settings.contact_roles || []).join("\n")) + '</textarea></label><div class="form-grid">' + input(ctx,"Начало маршрута по умолчанию","route_start",settings.route_start,"text",'maxlength="500" placeholder="Офис или адрес"') + input(ctx,"Конец маршрута по умолчанию","route_end",settings.route_end,"text",'maxlength="500"') + '</div><fieldset><legend>Статусы контрагентов</legend><p class="meta">Ключ используется в импорте; название отображается сотрудникам. Используемый статус удалить нельзя.</p><div data-statuses class="stack"></div>' + ctx.btn("Добавить статус","add-status","secondary") + '</fieldset>' + finish("Сохранить настройки") + '</form></section><section class="panel settings-panel"><h2>Владение организацией</h2><p class="meta">Владелец передаёт организацию действующему сотруднику с MFA. После передачи роль владельца получит выбранный сотрудник.</p><div class="actions">' + ctx.btn("Передать организацию","transfer-org","secondary") + ctx.btn("Выйти из организации","leave-org","text-danger") + '</div></section>';
    let statuses = (settings.statuses || []).filter(s => s.key).map(s => ({...s}));
    if (!statuses.length) statuses = [{key:"new",label:"Контакта не было"},{key:"refused",label:"Отказ"},{key:"interested",label:"Заинтересован"},{key:"competitor",label:"Стоят конкуренты"},{key:"client",label:"Клиент"}];
    const rows = ctx.body.querySelector('[data-statuses]');
    function renderStatuses() {
      rows.innerHTML = statuses.map((s,i) => '<div class="status-editor"><label>Ключ<input data-status-key="' + i + '" value="' + ctx.esc(s.key) + '" maxlength="64" required pattern="[A-Za-z0-9_-]+"></label><label>Название<input data-status-label="' + i + '" value="' + ctx.esc(s.label) + '" maxlength="120" required></label><div class="status-actions"><button type="button" class="secondary" data-status-up="' + i + '" aria-label="Поднять статус ' + ctx.esc(s.label) + '" ' + (!i ? 'disabled' : '') + '>Выше</button><button type="button" class="secondary" data-status-down="' + i + '" aria-label="Опустить статус ' + ctx.esc(s.label) + '" ' + (i === statuses.length - 1 ? 'disabled' : '') + '>Ниже</button><button type="button" class="text-danger" data-status-remove="' + i + '" aria-label="Удалить статус ' + ctx.esc(s.label) + '">Удалить</button></div></div>').join('');
      rows.querySelectorAll('[data-status-key]').forEach(n => n.oninput = () => { statuses[Number(n.dataset.statusKey)].key = n.value; });
      rows.querySelectorAll('[data-status-label]').forEach(n => n.oninput = () => { statuses[Number(n.dataset.statusLabel)].label = n.value; });
      rows.querySelectorAll('[data-status-remove]').forEach(n => n.onclick = () => { statuses.splice(Number(n.dataset.statusRemove),1); renderStatuses(); });
      for (const [direction,offset] of [["up",-1],["down",1]]) rows.querySelectorAll('[data-status-' + direction + ']').forEach(n => n.onclick = () => {
        const index = Number(n.dataset[direction === "up" ? "statusUp" : "statusDown"]), other = index + offset;
        if (other < 0 || other >= statuses.length) return;
        [statuses[index],statuses[other]] = [statuses[other],statuses[index]]; renderStatuses();
      });
    }
    renderStatuses();
    ctx.action(ctx.body,"add-status",() => { statuses.push({key:"",label:""}); renderStatuses(); });
    ctx.bindForm(ctx.body,async (values,form) => {
      const value = {...settings,timezone:values.timezone,schedule:{...schedule,weekdays:[...form.querySelectorAll('[name=weekday]:checked')].map(n => Number(n.value)),work_start:values.work_start,work_end:values.work_end,lunch_start:values.lunch_start,lunch_end:values.lunch_end,lunch_minutes:Number(values.lunch_minutes)},report_wait_hours:Number(values.report_wait_hours),quiet_start:values.quiet_start,quiet_end:values.quiet_end,assistant_policy:values.assistant_policy,route_start:values.route_start,route_end:values.route_end,statuses,contact_roles:[...new Set((values.contact_roles || "").split(/\n/).map(s => s.trim()).filter(Boolean))],ai:{...ai,enabled:form.querySelector('[name=ai_enabled]').checked,budget_rub:values.ai_budget,max_tokens:Number(values.ai_max_tokens),actions:[...form.querySelectorAll('[name=ai_action]:checked')].map(n => n.value)}};
      await ctx.request("settings",{name:values.org_name,settings:value}); if (ctx.current()) { ctx.toast("Настройки сохранены"); await ctx.refreshSession(); }
    });
    ctx.action(ctx.body,"transfer-org",async e => {
      e.currentTarget.disabled = true;
      try {
        const staff = await ctx.request("staff"); if (!ctx.current()) return;
        const view = open(ctx,"Передать организацию",'<form class="stack">' + select(ctx,"Новый владелец","user_id",staff.members.filter(m => m.id !== ctx.user.id),null,"Выберите сотрудника") + input(ctx,"Ваш пароль","password","","password",'required maxlength="128" autocomplete="current-password"') + input(ctx,"Код приложения-аутентификатора","otp","","text",'required pattern="[0-9]{6}" inputmode="numeric" maxlength="6" autocomplete="one-time-code"') + '<p class="meta">Вы потеряете права владельца этой организации. Данные и состав команды сохранятся.</p>' + finish("Передать владение") + '</form>');
        bind(ctx,view,async values => { if (!values.user_id) throw new Error("Выберите нового владельца."); await ctx.request("organizations/transfer",{...values,user_id:Number(values.user_id)}); if (view.current()) await ctx.refreshSession(); });
      } catch (err) { if (ctx.current()) ctx.toast(err.message,true); } finally { if (ctx.current()) e.currentTarget.disabled = false; }
    });
    ctx.action(ctx.body,"leave-org",() => Admin.leave(ctx));
  };
  Admin.leave = ctx => {
    const view = open(ctx,"Выйти из организации",'<form class="stack"><p>Вы потеряете доступ к данным организации ' + ctx.esc(ctx.user.org) + '.</p>' + (ctx.user.owner ? '<p class="error">Сначала передайте владение действующему сотруднику в настройках организации.</p>' : '<p class="meta">Если у вас есть открытые задачи или контрагенты, владелец должен сначала передать их другому сотруднику через управление персоналом.</p>' + finish("Выйти из организации")) + '</form>');
    if (!ctx.user.owner) bind(ctx,view,async () => { await ctx.changeOrganization("organizations/leave",{}); });
  };
})();
