'use strict';
(() => {
  window.CRMFeatures = window.CRMFeatures || {};
  const jobLabels = {pending:'В очереди',running:'Обрабатывается',complete:'Готово',failed:'Ошибка',unconfigured:'Polza.ai не настроен'};
  const actionLabels = {'tasks.create':'Создание задачи','counterparties.assign':'Смена ответственного','workload.set':'Недельная норма','memory.save':'Постоянная память','routes.plan':'Маршрут'};
  const stringify = value => typeof value === 'string' ? value : JSON.stringify(value, null, 2);

  const when = value => value ? new Date(value).toLocaleString('ru-RU', {timeZone:'Europe/Moscow'}) + ' МСК' : 'Без срока';
  function actionDetails(ctx, action) {
    const e=ctx.esc;
    if(action.type==='tasks.create') {
      const task=action.task;
      return `<p><strong>${e(task.title)}</strong></p><p>${e(when(task.start_at))} — ${e(when(task.end_at))}</p><p>Исполнители: ${e(task.assignee_ids.map(id=>'№'+id).join(', '))}. ${task.required_photos?'Нужны фотографии.':''}</p>${task.description?`<p class="wrap">${e(task.description)}</p>`:''}`;
    }
    if(action.type==='counterparties.assign') return `<p>Контрагент №${e(action.counterparty_id)} → сотрудник №${e(action.assignee_id)}.</p>`;
    if(action.type==='workload.set') return `<p>${action.norm_id?'Изменить норму №'+e(action.norm_id):'Сотрудник №'+e(action.assignee_id)+' · неделя '+e(action.week)}: ${e(action.target)} точек.</p>`;
    if(action.type==='memory.save') return `<p>Сотрудник №${e(action.user_id || ctx.user.id)} · ${e(when(action.deadline))}</p><p class="wrap">${e(action.content)}</p>`;
    if(action.type==='routes.plan') return `<p>Сотрудник №${e(action.route.assignee_id || ctx.user.id)} · ${e(action.route.day)} · ${e(action.route.counterparty_ids.length)} точек.</p><p>${e(action.route.start.label || action.route.start.address || 'Начало')} → ${e(action.route.end.label || action.route.end.address || 'Окончание')}</p>`;
    return '';
  }
  function planCards(ctx, plans) {
    const e = ctx.esc;
    return plans.map(plan => `<article class="card" data-plan="${e(plan.id)}"><h3>План №${e(plan.id)} · ${e(plan.state === 'pending' ? 'Ожидает решения' : plan.state === 'applied' ? 'Применён' : 'Отменён')}</h3>${plan.actions.map(item => `<section><strong>${e(actionLabels[item.action.type] || item.action.type)}</strong>${actionDetails(ctx,item.action)}${item.approval_reason ? `<p>${e(item.approval_reason)} ${item.approved_by ? `Согласовал сотрудник №${e(item.approved_by)}.` : ''}</p>` : ''}${plan.state === 'pending' && item.can_approve && !item.approved_by ? `<button type="button" data-approve="${e(plan.id)}:${e(item.index)}">Согласовать это действие</button>` : ''}</section>`).join('')}${plan.state === 'pending' && plan.actor_id === ctx.user.id ? `<p><button type="button" data-apply="${e(plan.id)}">Подтвердить и применить</button> <button type="button" data-cancel="${e(plan.id)}">Отменить план</button></p>` : ''}${plan.result?.length ? `<p>Созданные записи: ${e(plan.result.map(r=>`${actionLabels[r.type] || r.type} №${r.id}`).join(', '))}</p>` : ''}</article>`).join('') || '<p>Планов пока нет. Опишите поручение в чате.</p>';
  }

  function bindPlans(ctx, root, refresh) {
    root.querySelectorAll('[data-apply],[data-approve],[data-cancel]').forEach(button => button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        if (button.dataset.apply) await ctx.request(`assistant/plans/${button.dataset.apply}/apply`, {confirm:true});
        else if (button.dataset.cancel) await ctx.request(`assistant/plans/${button.dataset.cancel}/cancel`, {});
        else {
          const [id,index] = button.dataset.approve.split(':');
          await ctx.request(`assistant/plans/${id}/approve`, {action_index:Number(index)});
        }
        if (ctx.current()) { ctx.toast('Решение сохранено.'); await refresh(); }
      } catch (error) { if (ctx.current()) ctx.toast(error.message); }
      finally { if (ctx.current()) button.disabled = false; }
    }));
  }

  CRMFeatures.assistant = async function(ctx) {
    const e = ctx.esc;
    ctx.body.innerHTML = '<p class="loading" role="status">Загружаем чаты…</p>';
    const [status, chats] = await Promise.all([ctx.request('assistant/status'), ctx.request('assistant/chats')]);
    if (!ctx.current()) return;
    const provider = status.provider;
    const modeNames = {confirm:'Действия после подтверждения', auto:'Разрешённые действия автоматически', disabled:'Действия отключены'};
    ctx.body.innerHTML = `
      <div class="agent-workspace">
        <aside class="agent-sidebar" aria-label="Чаты ИИ">
          <button type="button" class="btn agent-new" id="ai-new"><span aria-hidden="true">+</span> Новый чат</button>
          ${ctx.can('reports.view') ? '<button type="button" class="agent-reports" id="ai-reports">Закреплённый чат отчётов</button>' : ''}
          <div class="agent-chat-section"><h2>История чатов</h2><nav id="ai-chats" aria-label="История чатов"></nav></div>
        </aside>
        <div class="agent-body">
          <header class="agent-toolbar">
            <div class="agent-views" role="group" aria-label="Разделы ИИ-агента">
              <button type="button" data-view="chat" aria-pressed="true">Чат</button>
              <button type="button" data-view="plans" aria-pressed="false">Планы</button>
              <button type="button" data-view="memory" aria-pressed="false">Цели и память</button>
              <button type="button" data-view="norms" aria-pressed="false">Нормы</button>
            </div>
            <details class="agent-status">
              <summary><span class="agent-dot ${provider.configured ? 'ready' : ''}" aria-hidden="true"></span>${provider.configured ? 'Polza.ai подключён' : 'Polza.ai не настроен'}</summary>
              <div class="agent-status-popover">
                <p>${e(provider.configured ? provider.model : provider.reason)}</p>
                ${provider.configured ? `<p>Резерв организации: ${e(provider.reserved_rub)} из ${e(provider.budget_rub)} ₽. Общий резерв: ${e(provider.global_reserved_rub)} из ${e(provider.global_budget_rub)} ₽.</p>` : ''}
                <p>${e(modeNames[status.policy.mode] || status.policy.mode)}</p>
              </div>
            </details>
          </header>
          <section id="ai-main" class="agent-main" aria-label="Содержимое ИИ-агента"></section>
        </div>
      </div>`;
    const main = ctx.body.querySelector('#ai-main');
    const list = ctx.body.querySelector('#ai-chats');
    const views = ctx.body.querySelectorAll('[data-view]');
    const reports = ctx.body.querySelector('#ai-reports');
    let items = chats.items;
    let activeChat = null;
    let lastChat = null;
    let chatSeq = 0;
    let timer;
    function stopPoll() { clearTimeout(timer); }
    ctx.onCleanup(stopPoll);

    function renderChats() {
      list.innerHTML = items.filter(chat => !chat.pinned).map(chat => `
        <button type="button" class="agent-chat-link" data-chat="${e(chat.id)}" ${activeChat === chat.id ? 'aria-current="true"' : ''}>
          <span>${e(chat.title)}</span><small>${e(chat.kind === 'knowledge' ? 'База знаний' : new Date(chat.updated_at).toLocaleDateString('ru-RU'))}</small>
        </button>`).join('') || '<p class="meta">История пуста.</p>';
      for (const button of list.querySelectorAll('[data-chat]')) {
        button.addEventListener('click', () => loadChat(Number(button.dataset.chat)));
      }
      const pinned = items.find(chat => chat.pinned);
      if (reports) reports.setAttribute('aria-pressed', String(Boolean(pinned && pinned.id === activeChat)));
    }
    function selectView(view) {
      stopPoll();
      for (const button of views) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
    async function reloadChats() {
      const result = await ctx.request('assistant/chats');
      if (ctx.current()) {
        items = result.items;
        renderChats();
      }
    }
    function messageCard(message) {
      const author = {user:'Вы', assistant:'ИИ-агент', system:'Расчётная сводка'};
      return `<article class="agent-message ${message.role === 'user' ? 'from-user' : ''}">
        <header><strong>${e(author[message.role] || 'Сообщение')}</strong><time datetime="${e(message.created_at)}">${e(new Date(message.created_at).toLocaleString('ru-RU'))}</time></header>
        <p class="wrap">${e(stringify(message.content))}</p>
      </article>`;
    }
    function composer(previousText, busy = false) {
      return `<form id="ai-send" class="agent-composer">
        <label for="ai-input" class="sr-only">Поручение или вопрос</label>
        <textarea id="ai-input" name="content" rows="2" maxlength="10000" required placeholder="Напишите поручение или вопрос…"${provider.configured ? '' : ' disabled'}>${e(previousText)}</textarea>
        <div class="agent-composer-actions">
          <p data-send-status role="status">${!provider.configured ? e(provider.reason) : busy ? 'Агент обрабатывает предыдущее сообщение.' : ''}</p>
          <button type="submit" class="btn" ${provider.configured && !busy ? '' : 'disabled'}>Отправить</button>
        </div>
      </form>`;
    }
    function bindComposer(chatId) {
      const form = main.querySelector('#ai-send');
      const seq = chatSeq;
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const submit = form.querySelector('button');
        const input = form.elements.content;
        const content = input.value.trim();
        if (!content || submit.disabled) return;
        stopPoll();
        submit.disabled = true;
        input.readOnly = true;
        const feedback = form.querySelector('[data-send-status]');
        feedback.textContent = 'Отправляем…';
        try {
          if (!chatId) {
            const created = await ctx.request('assistant/chats/create', {title: Array.from(content).slice(0, 80).join('')});
            chatId = created.id;
            if (ctx.current() && seq === chatSeq) {
              activeChat = lastChat = chatId;
              void reloadChats().catch(() => {});
            }
          }
          if (!ctx.current() || seq !== chatSeq) return;
          await ctx.request(`assistant/chats/${chatId}/send`, {content});
          if (ctx.current() && seq === chatSeq) {
            await loadChat(chatId);
            void reloadChats().catch(() => {});
          }
        } catch (error) {
          if (ctx.current() && seq === chatSeq) {
            feedback.textContent = error.message;
            submit.disabled = false;
            input.readOnly = false;
            input.focus();
          }
        }
      });
    }
    function newChat(focus = false) {
      selectView('chat');
      activeChat = lastChat = null;
      chatSeq++;
      renderChats();
      main.innerHTML = `<div class="agent-empty"><h2>Что делаем сейчас?</h2>
        <p>Попросите подготовить план задач, разобрать отчёт или предложить следующий шаг.</p>
      </div>${composer('')}`;
      bindComposer(null);
      if (focus) main.querySelector('#ai-input').focus();
    }
    async function loadChat(id, refresh = false) {
      selectView('chat');
      activeChat = lastChat = id;
      const seq = ++chatSeq;
      const existing = refresh ? main.querySelector('#ai-input') : null;
      const history = main.querySelector('#ai-history');
      const stickToEnd = !refresh || !history || history.scrollHeight - history.scrollTop - history.clientHeight < 60;
      const oldScroll = history?.scrollTop || 0;
      renderChats();
      if (!refresh) main.innerHTML = '<p class="loading" role="status">Загружаем чат…</p>';
      try {
        const result = await ctx.request(`assistant/chats/${id}`);
        if (!ctx.current() || seq !== chatSeq) return;
        const text = existing?.value || '';
        const selection = document.activeElement === existing && existing ? [existing.selectionStart, existing.selectionEnd] : null;
        const busy = result.jobs.some(job => ['pending','running'].includes(job.status));
        main.innerHTML = `
          <header class="agent-thread-title"><h2>${e(result.title)}</h2></header>
          <div id="ai-history" class="agent-history">
            ${result.has_older ? '<button type="button" class="secondary" id="ai-older">Предыдущие сообщения</button>' : ''}
            <div data-messages>${result.items.map(messageCard).join('') || '<p class="module-empty">Сообщений пока нет.</p>'}</div>
            <div class="agent-jobs" aria-live="polite">${result.jobs.filter(job => job.status !== 'complete').map(job => `
              <div><p>${e(jobLabels[job.status] || job.status)}${job.error ? ': ' + e(job.error) : ''}</p>
                ${provider.configured && ['failed','unconfigured'].includes(job.status) ? `<button class="secondary" type="button" data-retry="${e(job.id)}">Повторить запрос</button>` : ''}
              </div>`).join('')}</div>
          </div>
          ${result.kind === 'knowledge' ? '<p class="agent-detail meta">Новый вопрос можно задать во вкладке «База знаний».</p>' : composer(text, busy)}
          ${result.plans.length ? `<section class="agent-chat-plans"><h3>Действия из чата</h3>${planCards(ctx, result.plans)}</section>` : ''}`;
        if (result.kind !== 'knowledge') bindComposer(id);
        const nextHistory = main.querySelector('#ai-history');
        nextHistory.scrollTop = stickToEnd ? nextHistory.scrollHeight : oldScroll;
        if (selection) {
          const input = main.querySelector('#ai-input');
          input.focus({preventScroll: true});
          input.setSelectionRange(...selection);
        }
        for (const button of main.querySelectorAll('[data-retry]')) {
          button.addEventListener('click', async () => {
            button.disabled = true;
            try {
              await ctx.request(`assistant/jobs/${button.dataset.retry}/retry`, {});
              if (ctx.current() && seq === chatSeq) await loadChat(id, true);
            } catch (error) {
              if (ctx.current() && seq === chatSeq) { ctx.toast(error.message); button.disabled = false; }
            }
          });
        }
        bindPlans(ctx, main, () => seq === chatSeq && loadChat(id, true));
        const older = main.querySelector('#ai-older');
        if (older) {
          let before = result.items[0].id;
          older.addEventListener('click', async () => {
            older.disabled = true;
            try {
              const old = await ctx.request(`assistant/chats/${id}?before=${before}`);
              if (!ctx.current() || seq !== chatSeq) return;
              nextHistory.querySelector('[data-messages]').insertAdjacentHTML('afterbegin', old.items.map(messageCard).join(''));
              if (old.has_older && old.items.length) { before = old.items[0].id; older.disabled = false; }
              else older.remove();
            } catch (error) {
              if (ctx.current() && seq === chatSeq) { ctx.toast(error.message); older.disabled = false; }
            }
          });
        }
        if (busy) timer = setTimeout(() => { if (ctx.current() && seq === chatSeq) void loadChat(id, true); }, 4000);
      } catch (error) {
        if (ctx.current() && seq === chatSeq) {
          if (!refresh) main.textContent = error.message;
          ctx.toast(error.message);
        }
      }
    }

    ctx.body.querySelector('#ai-new').addEventListener('click', () => newChat(true));
    reports?.addEventListener('click', async () => {
      const pinned = items.find(chat => chat.pinned);
      if (pinned) return loadChat(pinned.id);
      reports.disabled = true;
      const seq = chatSeq;
      try {
        const result = await ctx.request('assistant/chats/create', {kind:'reports'});
        if (ctx.current() && seq === chatSeq) {
          await loadChat(result.id);
          await reloadChats();
        }
      } catch (error) { if (ctx.current()) ctx.toast(error.message); }
      finally { reports.disabled = false; }
    });

    function openView(view) {
      selectView(view);
      activeChat = null;
      renderChats();
      main.innerHTML = '<p class="loading" role="status">Загружаем…</p>';
      return ++chatSeq;
    }
    async function showPlans() {
      const seq = openView('plans');
      const result = await ctx.request('assistant/plans');
      if (!ctx.current() || seq !== chatSeq) return;
      main.innerHTML = '<section class="agent-detail"><h2>Планы и согласования</h2>' + planCards(ctx, result.items) + '</section>';
      bindPlans(ctx, main, () => seq === chatSeq && showPlans());
    }
    async function showMemory() {
      const seq = openView('memory');
      const result = await ctx.request('assistant/memories');
      if (!ctx.current() || seq !== chatSeq) return;
      const kinds = {goal:'Цель', agreement:'Договорённость', deadline:'Срок', unfinished:'Незавершённая задача'};
      main.innerHTML = `<section class="agent-detail"><div class="section-heading">
        <h2>Цели и договорённости</h2><button class="secondary" type="button" id="ai-memory-add">Добавить цель</button>
        </div>${result.items.map(memory => `<article class="card">
          <h3>${e(kinds[memory.kind] || memory.kind)} · сотрудник №${e(memory.user_id)}</h3>
          <p class="wrap">${e(memory.kind === 'unfinished' && typeof memory.content === 'object' ? memory.content.title : stringify(memory.content))}</p>
          <p>${e(when(memory.deadline))} · ${memory.completed ? 'Завершено' : 'Открыто'}</p>
          ${memory.kind !== 'unfinished' ? `<button class="secondary" type="button" data-memory="${e(memory.id)}">Изменить</button>` : ''}
        </article>`).join('') || '<p class="module-empty">Записей пока нет.</p>'}</section>`;
      function editMemory(row = {}) {
        const dialog = ctx.modal(row.id ? 'Изменить цель' : 'Новая цель', `<form class="stack">
          <label>Сотрудник (ID)<input name="user_id" type="number" min="1" required value="${e(row.user_id || ctx.user.id)}"></label>
          <label>Тип<select name="kind">${Object.entries(kinds).filter(([id]) => id !== 'unfinished').map(([id, label]) => `<option value="${id}" ${row.kind === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
          <label>Текст<textarea name="content" maxlength="10000" required>${e(row.content || '')}</textarea></label>
          <label>Срок (ISO с часовым поясом)<input name="deadline" placeholder="2026-12-05T18:00:00+03:00" value="${e(row.deadline || '')}"></label>
          <label class="check-label"><input name="completed" type="checkbox" ${row.completed ? 'checked' : ''}> Завершено</label>
          <p class="error" role="alert"></p><button class="btn" type="submit">Сохранить</button>
        </form>`);
        const form = dialog.querySelector('form');
        form.addEventListener('submit', async event => {
          event.preventDefault();
          const fields = form.elements, button = form.querySelector('button');
          if (button.disabled) return;
          button.disabled = true;
          try {
            await ctx.request('assistant/memories/save', {
              ...(row.id ? {id:row.id} : {}), user_id:Number(fields.user_id.value), kind:fields.kind.value,
              content:fields.content.value, deadline:fields.deadline.value || null, completed:fields.completed.checked
            });
            if (ctx.current() && form.isConnected && dialog.open) { dialog.close(); await showMemory(); }
          } catch (error) { form.querySelector('[role=alert]').textContent = error.message; }
          finally { button.disabled = false; }
        });
      }
      main.querySelector('#ai-memory-add').addEventListener('click', () => editMemory());
      for (const button of main.querySelectorAll('[data-memory]')) {
        button.addEventListener('click', () => editMemory(result.items.find(row => row.id === Number(button.dataset.memory))));
      }
    }
    async function showNorms() {
      const seq = openView('norms');
      const result = await ctx.request('assistant/norms');
      if (!ctx.current() || seq !== chatSeq) return;
      main.innerHTML = `<section class="agent-detail"><h2>Недельные нормы</h2>
        ${result.items.map(norm => `<article class="card"><h3>${e(norm.target)} точек</h3>
          <p>Неделя с ${e(norm.week)} · сотрудник №${e(norm.assignee_id)}</p><p class="meta">Назначил сотрудник №${e(norm.creator_id)}</p>
        </article>`).join('') || '<p class="module-empty">Норм пока нет. Попросите агента подготовить план.</p>'}</section>`;
    }
    const panels = {chat:() => lastChat ? loadChat(lastChat) : newChat(), plans:showPlans, memory:showMemory, norms:showNorms};
    for (const button of views) button.addEventListener('click', async () => {
      try { await panels[button.dataset.view](); }
      catch (error) {
        if (ctx.current() && button.getAttribute('aria-pressed') === 'true') main.textContent = error.message;
      }
    });

    const initial = items.find(chat => chat.kind === 'general');
    if (initial) await loadChat(initial.id);
    else newChat();
  };

  CRMFeatures.map = async function(ctx) {
    const e=ctx.esc;
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'});
    ctx.body.innerHTML=`<p>Близкие точки группируются по расстоянию по прямой. Начало и окончание задаёт руководитель. Все точки средние; закреплённые ответственные сохраняются.</p><form id="route-filter"><label>Дата<input name="day" type="date" value="${e(today)}" required></label><button type="submit">Показать маршруты</button></form><button type="button" id="route-new">Построить маршрут</button><div id="route-results" aria-live="polite"></div>`;
    const results=ctx.body.querySelector('#route-results');
    let loadSeq=0;
    async function loadRoutes(){
      const seq=++loadSeq,day=ctx.body.querySelector('#route-filter').elements.day.value;
      const r=await ctx.request('assistant/routes?day='+encodeURIComponent(day));
      if(!ctx.current()||seq!==loadSeq)return;
      results.innerHTML=r.items.map(route=>`<article class="card"><h2>Маршрут №${e(route.id)} · сотрудник №${e(route.assignee_id)}</h2><p>${e(route.distance_km)} км по прямой · ${e({mixed:'Смешанный',walk:'Пешком',transit:'Общественный транспорт',driving:'Автомобиль'}[route.mode] || route.mode)}</p><ol>${route.points.map(p=>`<li>${e(p.label)}${p.address?' · '+e(p.address):''}</li>`).join('')}</ol><p>${e(route.method)}</p><a href="${e(route.yandex_url)}" target="_blank" rel="noopener noreferrer">Открыть в Яндекс Картах</a></article>`).join('') || '<p>На эту дату маршрутов нет.</p>';
    }
    ctx.body.querySelector('#route-filter').addEventListener('submit',event=>{event.preventDefault();loadRoutes().catch(error=>ctx.current()&&ctx.toast(error.message));});
    ctx.body.querySelector('#route-new').addEventListener('click',async()=>{
      try {
        const options=await ctx.request('assistant/routes/options');if(!ctx.current())return;
        const dialog=ctx.modal('Новый маршрут',`<form><label>Исполнитель<select name="assignee_id">${options.assignees.map(m=>`<option value="${e(m.id)}" ${m.id===ctx.user.id?'selected':''}>${e(m.name)}</option>`).join('')}</select></label><label>Дата<input type="date" name="day" value="${e(ctx.body.querySelector('#route-filter').elements.day.value)}" required></label><label>Способ<select name="mode"><option value="mixed">Смешанный</option><option value="walk">Пешком</option><option value="transit">Общественный транспорт</option><option value="driving">Автомобиль</option></select></label><label>Начало: адрес<input name="start_address" maxlength="500" value="${e(options.start_address)}" placeholder="Адрес офиса или дома"></label><label>Начало: широта, долгота<input name="start_coords" placeholder="55.75, 37.61"></label><label>Окончание: адрес<input name="end_address" maxlength="500" value="${e(options.end_address)}"></label><label>Окончание: широта, долгота<input name="end_coords" placeholder="55.75, 37.61"></label><p data-boundary-note></p><label>Поиск точек<input name="search" type="search" placeholder="Название или адрес"></label><fieldset><legend>Точки маршрута (до 50)</legend><div data-route-points></div></fieldset><p>Показаны первые ${e(options.limit)} доступных точек. Без координат адрес можно найти бесплатным геокодером.</p><label><input type="checkbox" name="resolve"> Разрешаю передать указанные адреса в бесплатный Nominatim для этого маршрута, если координат нет</label><p>OpenStreetMap / Nominatim, © OpenStreetMap contributors. Адреса хранятся в кеше этой организации.</p><button type="submit">Построить и сохранить</button></form>`);
        const form=dialog.querySelector('form');
        const pointList=dialog.querySelector('[data-route-points]');
        pointList.innerHTML=options.counterparties.map(c=>`<section class="card" data-cp="${e(c.id)}"><label><input type="checkbox" name="point" value="${e(c.id)}"> ${e(c.name)}${c.address?' · '+e(c.address):''}</label><label>Координаты: широта, долгота<input name="coords_${e(c.id)}" placeholder="55.75, 37.61"></label></section>`).join('') || '<p>Нет доступных контрагентов.</p>';
        function filterPoints(){
          const assignee=Number(form.elements.assignee_id.value),q=form.elements.search.value.toLocaleLowerCase('ru');
          const canChoose=options.assignees.find(m=>m.id===assignee)?.can_set_endpoints;
          form.elements.start_address.readOnly=!canChoose;form.elements.end_address.readOnly=!canChoose;
          if(!canChoose){form.elements.start_address.value=options.start_address;form.elements.end_address.value=options.end_address;}
          dialog.querySelector('[data-boundary-note]').textContent=canChoose?'Вы задаёте начало и окончание как руководитель.':'Используется начало и окончание, заданные руководителем в настройках организации.';
          for(const row of pointList.querySelectorAll('[data-cp]')){
            const cp=options.counterparties.find(c=>c.id===Number(row.dataset.cp));
            const available=!cp.assignee_id||cp.assignee_id===assignee;
            const box=row.querySelector('[name=point]');box.disabled=!available;if(!available)box.checked=false;
            row.hidden=!available||!(cp.name+' '+cp.address).toLocaleLowerCase('ru').includes(q);
          }
        }
        form.elements.assignee_id.addEventListener('change',filterPoints);form.elements.search.addEventListener('input',filterPoints);filterPoints();
        form.addEventListener('submit',async event=>{
          event.preventDefault();const button=form.querySelector('button[type=submit]');button.disabled=true;
          const coords=value=>{if(!value.trim())return null;const p=value.split(',').map(Number);if(p.length!==2||p.some(v=>!Number.isFinite(v)))throw new Error('Укажите координаты: широта, долгота.');return p;};
          try{
            const ids=[...form.querySelectorAll('[name=point]:checked')].map(b=>Number(b.value));if(!ids.length||ids.length>50)throw new Error('Выберите от 1 до 50 точек.');
            const pointCoords={};
            async function resolve(address,values,cpId){
              if(values)return values;if(!form.elements.resolve.checked)return null;
              if(!address)throw new Error('Для поиска координат нужен полный адрес.');
              const r=await ctx.request('assistant/geocode',{address,purpose:'route',...(cpId?{counterparty_id:cpId}:{})});
              if(!r.cached)await new Promise(done=>setTimeout(done,2100));
              if(!ctx.current())throw new Error('Раздел закрыт.');return r.coordinates;
            }
            const startAddress=form.elements.start_address.value,endAddress=form.elements.end_address.value;
            const start=await resolve(startAddress,coords(form.elements.start_coords.value));
            const end=await resolve(endAddress,coords(form.elements.end_coords.value));
            for(const id of ids){const cp=options.counterparties.find(c=>c.id===id);pointCoords[String(id)]=await resolve(cp.address,coords(form.elements['coords_'+id].value),id);}
            await ctx.request('assistant/routes/plan',{assignee_id:Number(form.elements.assignee_id.value),day:form.elements.day.value,mode:form.elements.mode.value,start:{label:'Начало',address:startAddress,coordinates:start},end:{label:'Окончание',address:endAddress,coordinates:end},counterparty_ids:ids,coordinates:pointCoords});
            if(ctx.current()){dialog.close();await loadRoutes();ctx.toast('Маршрут сохранён. Можно открыть его в Яндекс Картах.');}
          }catch(error){if(ctx.current()){ctx.toast(error.message);button.disabled=false;}}
        });
      }catch(error){if(ctx.current())ctx.toast(error.message);}
    });
    await loadRoutes();
  };
})();
