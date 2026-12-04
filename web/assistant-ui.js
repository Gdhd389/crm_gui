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
    const [status, chats] = await Promise.all([ctx.request('assistant/status'), ctx.request('assistant/chats')]);
    if (!ctx.current()) return;
    ctx.body.innerHTML = `<p>${status.provider.configured ? `Polza.ai · ${e(status.provider.model)}. Общий расход в пределах резерва: ${e(status.provider.global_reserved_rub)} из ${e(status.provider.global_budget_rub)} ₽; организация: ${e(status.provider.reserved_rub)} из ${e(status.provider.budget_rub)} ₽.` : e(status.provider.reason)}</p><p>Режим действий: ${e({confirm:'после подтверждения',auto:'автоматически в разрешённых пределах',disabled:'отключены'}[status.policy.mode] || status.policy.mode)}. Недельный контекст чата отчётов обновляется; история и долгосрочные цели сохраняются.</p><div class="actions"><button type="button" id="ai-new">Новый чат</button><button type="button" id="ai-reports">Закреплённый чат отчётов</button><button type="button" id="ai-plans">Планы и согласования</button><button type="button" id="ai-memory">Цели и память</button><button type="button" id="ai-norms">Недельные нормы</button></div><div class="ai-layout"><aside id="ai-chats"></aside><section id="ai-main" aria-live="polite"><p>Выберите чат или создайте новый.</p></section></div>`;
    const main = ctx.body.querySelector('#ai-main');
    const list = ctx.body.querySelector('#ai-chats');
    let activeChat = null;
    let chatSeq = 0;
    let polling = false;
    let timer = null;
    const stopPoll = () => { if (timer) clearTimeout(timer); timer = null; };
    ctx.onCleanup(stopPoll);
    function renderChats(items) {
      list.innerHTML = `<h2>Чаты</h2>${items.map(c=>`<p><button type="button" data-chat="${e(c.id)}">${c.pinned ? '📌 ' : ''}${e(c.title)}</button></p>`).join('') || '<p>История пуста.</p>'}`;
      list.querySelectorAll('[data-chat]').forEach(b=>b.addEventListener('click',()=>loadChat(Number(b.dataset.chat))));
    }
    renderChats(chats.items);
    async function reloadChats() { const result = await ctx.request('assistant/chats'); if (ctx.current()) renderChats(result.items); }
    async function loadChat(id, keep=false) {
      stopPoll();
      activeChat = id;
      const seq = ++chatSeq;
      const previousText = keep ? main.querySelector('textarea[name=content]')?.value || '' : '';
      try {
        const result = await ctx.request(`assistant/chats/${id}`);
        if (!ctx.current() || seq !== chatSeq) return;
        main.innerHTML = `<h2>${e(result.title)}</h2>${result.has_older ? '<button type="button" id="ai-older">Загрузить более ранние сообщения</button>' : ''}<div id="ai-history">${result.items.map(m=>`<article class="card"><strong>${e({user:'Вы',assistant:'ИИ',system:'Расчётная сводка'}[m.role] || m.role)}</strong><p class="wrap">${e(stringify(m.content))}</p><small>${e(new Date(m.created_at).toLocaleString('ru-RU'))}</small></article>`).join('') || '<p>Что делаем сейчас?</p>'}</div><div>${result.jobs.filter(j=>j.status!=='complete').map(j=>`<p>${e(jobLabels[j.status] || j.status)}${j.error ? ': '+e(j.error) : ''} ${['failed','unconfigured'].includes(j.status) ? `<button type="button" data-retry="${e(j.id)}">Повторить после исправления</button>` : ''}</p>`).join('')}</div><form id="ai-send"><label>Поручение или вопрос<textarea name="content" rows="4" maxlength="10000" required>${e(previousText)}</textarea></label><button type="submit">Отправить</button></form><div id="ai-chat-plans">${planCards(ctx,result.plans)}</div>`;
        main.querySelector('#ai-send').addEventListener('submit',async event=>{
          event.preventDefault();
          const form=event.currentTarget, button=form.querySelector('button');
          button.disabled=true;
          try { await ctx.request(`assistant/chats/${id}/send`,{content:form.elements.content.value}); if(ctx.current()){await reloadChats();await loadChat(id);} }
          catch(error){if(ctx.current())ctx.toast(error.message);button.disabled=false;}
        });
        main.querySelectorAll('[data-retry]').forEach(b=>b.addEventListener('click',async()=>{try{await ctx.request(`assistant/jobs/${b.dataset.retry}/retry`,{});if(ctx.current())await loadChat(id,true);}catch(error){if(ctx.current())ctx.toast(error.message);}}));
        bindPlans(ctx, main, ()=>loadChat(id,true));
        const older=main.querySelector('#ai-older');
        if(older) older.addEventListener('click',async()=>{
          older.disabled=true;
          const first=main.querySelector('#ai-history');
          let before=Number(older.dataset.before || result.items[0].id);
          try {
            const old=await ctx.request(`assistant/chats/${id}?before=${before}`);
            if(!ctx.current()||activeChat!==id)return;
            first.insertAdjacentHTML('afterbegin',old.items.map(m=>`<article class="card"><strong>${e(m.role==='user'?'Вы':m.role==='assistant'?'ИИ':'Сводка')}</strong><p class="wrap">${e(stringify(m.content))}</p></article>`).join(''));
            if(old.has_older && old.items.length){older.dataset.before=String(old.items[0].id);older.disabled=false;}else older.remove();
          }catch(error){if(ctx.current())ctx.toast(error.message);older.disabled=false;}
        });
        polling=result.jobs.some(j=>['pending','running'].includes(j.status));
        if(polling) timer=setTimeout(()=>{if(ctx.current()&&activeChat===id)loadChat(id,true);},4000);
      }catch(error){if(ctx.current())ctx.toast(error.message);}
    }
    ctx.body.querySelector('#ai-new').addEventListener('click',async()=>{
      const dialog=ctx.modal('Новый чат','<form><label>Название<input name="title" maxlength="100" required value="Новый чат"></label><button type="submit">Создать</button></form>');
      dialog.querySelector('form').addEventListener('submit',async event=>{event.preventDefault();try{const r=await ctx.request('assistant/chats/create',{title:event.currentTarget.elements.title.value});if(ctx.current()){dialog.close();await reloadChats();await loadChat(r.id);}}catch(error){if(ctx.current())ctx.toast(error.message);}});
    });
    ctx.body.querySelector('#ai-reports').addEventListener('click',async()=>{try{const r=await ctx.request('assistant/chats/create',{kind:'reports'});if(ctx.current()){await reloadChats();await loadChat(r.id);}}catch(error){if(ctx.current())ctx.toast(error.message);}});
    async function showPlans(){stopPoll();activeChat=null;const seq=++chatSeq;const result=await ctx.request('assistant/plans');if(!ctx.current()||seq!==chatSeq)return;main.innerHTML='<h2>Планы и согласования</h2>'+planCards(ctx,result.items);bindPlans(ctx,main,showPlans);}
    ctx.body.querySelector('#ai-plans').addEventListener('click',()=>showPlans().catch(error=>ctx.current()&&ctx.toast(error.message)));
    async function showMemory(){
      stopPoll();activeChat=null;const seq=++chatSeq;
      const r=await ctx.request('assistant/memories');if(!ctx.current()||seq!==chatSeq)return;
      main.innerHTML=`<h2>Постоянные цели и договорённости</h2><p>Незавершённые задачи переносятся автоматически. Их состояние меняется после одобрения отчёта.</p><button type="button" id="ai-memory-add">Добавить цель</button>${r.items.map(m=>`<article class="card"><h3>${e({goal:'Цель',agreement:'Договорённость',deadline:'Срок',unfinished:'Незавершённая задача'}[m.kind] || m.kind)} · сотрудник №${e(m.user_id)}</h3><p class="wrap">${e(m.kind==='unfinished' && typeof m.content==='object' ? m.content.title : stringify(m.content))}</p><p>${m.deadline ? e(new Date(m.deadline).toLocaleString('ru-RU')) : 'Без срока'} · ${m.completed?'Завершено':'Открыто'}</p>${m.kind!=='unfinished'?`<button type="button" data-memory="${e(m.id)}">Изменить</button>`:''}</article>`).join('') || '<p>Записей пока нет.</p>'}`;
      function editMemory(row={}){
        const dialog=ctx.modal(row.id?'Изменить цель':'Новая цель',`<form><label>Сотрудник (ID)<input name="user_id" type="number" min="1" required value="${e(row.user_id || ctx.user.id)}"></label><label>Тип<select name="kind">${[['goal','Цель'],['agreement','Договорённость'],['deadline','Срок']].map(([v,l])=>`<option value="${v}" ${row.kind===v?'selected':''}>${l}</option>`).join('')}</select></label><label>Текст<textarea name="content" maxlength="10000" required>${e(row.content || '')}</textarea></label><label>Срок (ISO с часовым поясом)<input name="deadline" placeholder="2026-12-01T18:00:00+03:00" value="${e(row.deadline || '')}"></label><label><input name="completed" type="checkbox" ${row.completed?'checked':''}> Завершено</label><button type="submit">Сохранить</button></form>`);
        dialog.querySelector('form').addEventListener('submit',async event=>{event.preventDefault();const f=event.currentTarget;try{await ctx.request('assistant/memories/save',{...(row.id?{id:row.id}:{}),user_id:Number(f.elements.user_id.value),kind:f.elements.kind.value,content:f.elements.content.value,deadline:f.elements.deadline.value||null,completed:f.elements.completed.checked});if(ctx.current()){dialog.close();await showMemory();}}catch(error){if(ctx.current())ctx.toast(error.message);}});
      }
      main.querySelector('#ai-memory-add').addEventListener('click',()=>editMemory());
      main.querySelectorAll('[data-memory]').forEach(b=>b.addEventListener('click',()=>editMemory(r.items.find(m=>m.id===Number(b.dataset.memory)))));
    }
    ctx.body.querySelector('#ai-memory').addEventListener('click',()=>showMemory().catch(error=>ctx.current()&&ctx.toast(error.message)));
    ctx.body.querySelector('#ai-norms').addEventListener('click',async()=>{
      stopPoll();activeChat=null;const seq=++chatSeq;
      try{const r=await ctx.request('assistant/norms');if(!ctx.current()||seq!==chatSeq)return;main.innerHTML=`<h2>Недельные нормы</h2><p>Снижение согласует автор нормы. Поручите ИИ установить или изменить норму; план останется доступен для проверки.</p>${r.items.map(n=>`<article class="card"><p>Норма №${e(n.id)} · сотрудник №${e(n.assignee_id)} · неделя ${e(n.week)} · ${e(n.target)} точек · автор №${e(n.creator_id)} · версия ${e(n.version)}</p></article>`).join('') || '<p>Норм пока нет.</p>'}`;}catch(error){if(ctx.current())ctx.toast(error.message);}
    });
    const initial=chats.items.find(c=>c.kind==='general') || chats.items[0];
    if(initial) await loadChat(initial.id);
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
