"use strict";
(() => {
  const features = window.CRMFeatures = window.CRMFeatures || {};
  const kinds = {visit:"Визит",call:"Звонок",meeting:"Встреча",custom:"Другое"};
  const priorities = {low:"Низкий",normal:"Обычный",high:"Высокий",urgent:"Срочный"};
  const weekdays = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const isoDay = value => value.toISOString().slice(0,10);
  function localValue(value,tz) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }
  function toISO(value,tz) {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) throw new Error("Укажите дату и время.");
    const intended = Date.parse(value+":00Z");
    let guess = intended;
    for (let i=0;i<3;i++) guess += intended-Date.parse(localValue(guess,tz)+":00Z");
    if (localValue(guess,tz)!==value) throw new Error("Это местное время недоступно в выбранном часовом поясе.");
    return new Date(guess).toISOString();
  }
  function dateLabel(value,tz,short=false) {
    return new Intl.DateTimeFormat("ru-RU",{timeZone:tz,day:"2-digit",month:"2-digit",...(short?{}:{year:"numeric"}),hour:"2-digit",minute:"2-digit"}).format(new Date(value));
  }
  const plusDay = (day,n) => isoDay(new Date(Date.parse(day+"T12:00:00Z")+n*86400000));
  const button = (ctx,label,id,cls="secondary") => `<button type="button" class="${cls}" data-work="${ctx.esc(id)}">${ctx.esc(label)}</button>`;
  const options = (ctx,values,selected) => Object.entries(values).map(([k,v])=>`<option value="${ctx.esc(k)}" ${k===selected?"selected":""}>${ctx.esc(v)}</option>`).join("");
  function errorBox(root,error) { const node=root.querySelector("[data-error]"); if(node)node.textContent=error.message||String(error); }
  function listen(root,id,fn) { root.querySelector(`[data-work="${id}"]`)?.addEventListener("click",fn); }
  function bind(ctx,root,fn) {
    const form=root.querySelector("form");
    const token=root.dataset.workModal;
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      if(form.dataset.busy)return;
      form.dataset.busy="1";
      const controls=[...form.querySelectorAll("button")]; controls.forEach(b=>b.disabled=true);
      const current=()=>ctx.current()&&root.open&&root.dataset.workModal===token;
      try { errorBox(root,{message:""}); await fn(new FormData(form),event.submitter?.value||"save",current); }
      catch(error){ if(current())errorBox(root,error); }
      finally { delete form.dataset.busy; controls.forEach(b=>b.disabled=false); }
    });
  }
  let modalSerial=0;
  function modal(ctx,title,html) {
    const root=ctx.modal(title,html);
    root.dataset.workModal=String(++modalSerial);
    const token=root.dataset.workModal;
    ctx.onModalCleanup?.(()=>{if(root.dataset.workModal===token)delete root.dataset.workModal;});
    return root;
  }
  const errors='<p class="error" role="alert" data-error></p>';
  function field(ctx,label,name,type,value,extra="") {
    return `<label>${ctx.esc(label)}<input type="${type}" name="${name}" value="${ctx.esc(value??"")}" ${extra}></label>`;
  }
  function taskSummary(ctx,t,tz) {
    return `<article class="record-summary"><p><span class="status-tag">${ctx.esc(t.status_label)}</span> · ${ctx.esc(kinds[t.kind])} · ${ctx.esc(priorities[t.priority])}</p><h3>${ctx.esc(t.title)}</h3><p>${ctx.esc(dateLabel(t.start_at,tz))} — ${ctx.esc(dateLabel(t.end_at,tz))}</p><p class="meta">Срок отчёта: ${ctx.esc(dateLabel(t.deadline_at,tz))}. Постановщик: ${ctx.esc(t.creator_name)}</p>${t.own_status?`<p>Мой статус: <strong>${ctx.esc(t.own_status_label)}</strong></p>`:""}<p>${ctx.esc(t.description)}</p><ul>${t.assignees.map(a=>`<li>${ctx.esc(a.name)} — ${ctx.esc(a.status_label)}${a.report_id?` <button type="button" class="link-btn" data-report="${a.report_id}">Открыть отчёт</button>`:""}</li>`).join("")}</ul>${t.required_photos?"<p>В отчёте обязательно фото.</p>":""}${t.parent_id?`<p class="meta">Родительская задача №${t.parent_id}</p>`:""}${t.dependency_ids.length?`<p class="meta">Зависит от задач: ${t.dependency_ids.map(ctx.esc).join(", ")}</p>`:""}${Object.keys(t.recurrence).length?`<p class="meta">Повторяется ${t.recurrence.frequency==="daily"?"по дням":"по неделям"}, интервал ${ctx.esc(t.recurrence.interval)}, до ${ctx.esc(t.recurrence.until)}. Ближайшие 30 дней создаются сервером.</p>`:""}</article>`;
  }
  async function openTask(ctx,id,config,reload) {
    const result=await ctx.request(`work/tasks/${id}`); if(!ctx.current())return;
    const t=result.task;
    const root=modal(ctx,t.title,taskSummary(ctx,t,config.timezone)+`<div class="actions">${t.can_edit?button(ctx,"Изменить","edit"):""}${t.can_report?button(ctx,"Мой отчёт","report","btn"):""}${t.can_reschedule?button(ctx,"Запросить перенос","reschedule"):""}${t.can_delete?button(ctx,"В корзину","delete"):""}${t.can_edit&&Object.keys(t.recurrence).length?button(ctx,"Остановить повторения","stop-series"):""}</div><div data-decisions>${t.reschedule_requests.map(r=>`<section class="record-summary"><h3>Перенос: ${ctx.esc(r.requester_name)}</h3><p>${ctx.esc(r.reason)}</p><p>${ctx.esc(dateLabel(r.start_at,config.timezone))} — ${ctx.esc(dateLabel(r.end_at,config.timezone))}</p><p>${ctx.esc({pending:"Ожидает решения",approved:"Согласован",rejected:"Отклонён",cancelled:"Отменён"}[r.state]||r.state)}</p>${r.state==="pending"&&t.can_approve_reschedule?`<button type="button" class="btn" data-decision="${r.id}" data-choice="approve">Согласовать</button> <button type="button" class="secondary" data-decision="${r.id}" data-choice="reject">Отклонить</button>`:""}</section>`).join("")}</div>${errors}`);
    root.querySelectorAll("[data-report]").forEach(b=>b.addEventListener("click",()=>safe(ctx,()=>openReport(ctx,Number(b.dataset.report),null,config,reload))));
    listen(root,"edit",()=>safe(ctx,()=>taskForm(ctx,t,config,reload)));
    listen(root,"report",()=>safe(ctx,async()=>{
      const own=t.assignees.find(a=>a.id===ctx.user.id);
      await openReport(ctx,own?.report_id||null,t,config,reload);
    }));
    listen(root,"reschedule",()=>rescheduleForm(ctx,t,config,reload));
    listen(root,"delete",()=>{
      const confirm=modal(ctx,"Переместить задачу в корзину?",`<form class="stack"><p>Восстановление доступно 14 суток. Отчёты сохраняются до очистки по политике хранения.</p>${Object.keys(t.recurrence).length?'<label><input type="checkbox" name="series"> Также убрать будущие повторения</label>':""}${errors}<button class="btn" type="submit">Переместить</button></form>`);
      bind(ctx,confirm,async(fd,_,current)=>{ await ctx.request(`work/tasks/${id}/delete`,{version:t.version,series:fd.has("series")}); if(current()){confirm.close();await reload();ctx.toast("Задача в корзине");} });
    });
    listen(root,"stop-series",()=>safe(ctx,async()=>{await ctx.request(`work/tasks/${id}/stop-recurrence`,{version:t.version});if(ctx.current()){root.close();await reload();ctx.toast("Будущие повторения остановлены");}}));
    root.querySelectorAll("[data-decision]").forEach(b=>b.addEventListener("click",()=>safe(ctx,async()=>{
      await ctx.request(`work/tasks/${id}/reschedule/decision`,{request_id:Number(b.dataset.decision),action:b.dataset.choice,note:""});
      if(ctx.current()){await openTask(ctx,id,config,reload);await reload();}
    })));
  }
  async function safe(ctx,fn) {try{await fn();}catch(e){if(ctx.current())ctx.toast(e.message);} }
  async function taskForm(ctx,t,config,reload) {
    const all=await ctx.request("work/tasks");if(!ctx.current())return;
    const tz=config.timezone;
    let first=localValue(Date.now(),tz).slice(0,10);
    const selected=t?.assignees.map(a=>a.id)||[ctx.user.id];
    const selectable=config.members.filter(m=>m.can_assign||selected.includes(m.id));
    const root=modal(ctx,t?"Изменить задачу":"Новая задача",`<form class="stack">${field(ctx,"Название","title","text",t?.title,"required maxlength=200")}<label>Описание<textarea name="description" maxlength="12000" rows="4">${ctx.esc(t?.description||"")}</textarea></label><div class="form-grid"><label>Тип<select name="kind">${options(ctx,kinds,t?.kind||"custom")}</select></label><label>Приоритет<select name="priority">${options(ctx,priorities,t?.priority||"normal")}</select></label></div><p class="meta">Время в поясе ${ctx.esc(tz)}. Задачи проверяются по графику каждого исполнителя, включая обед.</p><div class="form-grid">${field(ctx,"Начало","start_at","datetime-local",t?localValue(t.start_at,tz):first+"T09:00","required")}${field(ctx,"Окончание","end_at","datetime-local",t?localValue(t.end_at,tz):first+"T10:00","required")}${field(ctx,"Срок отчёта","deadline_at","datetime-local",t?localValue(t.deadline_at,tz):first+"T18:00","required")}</div><label>Исполнители (можно несколько)<select name="assignee_ids" multiple size="${Math.min(6,Math.max(2,selectable.length))}" required>${selectable.map(m=>`<option value="${m.id}" ${selected.includes(m.id)?"selected":""}>${ctx.esc(m.name)}${m.position?" · "+ctx.esc(m.position):""}</option>`).join("")}</select></label><label><input type="checkbox" name="required_photos" ${t?.required_photos?"checked":""}> В отчёте обязательно фото</label><label>Родительская задача<select name="parent_id"><option value="">Нет</option>${all.tasks.filter(x=>x.id!==t?.id).map(x=>`<option value="${x.id}" ${x.id===t?.parent_id?"selected":""}>№${x.id} ${ctx.esc(x.title)}</option>`).join("")}</select></label><label>Зависит от выполнения задач<select name="dependency_ids" multiple size="3">${all.tasks.filter(x=>x.id!==t?.id).map(x=>`<option value="${x.id}" ${t?.dependency_ids.includes(x.id)?"selected":""}>№${x.id} ${ctx.esc(x.title)}</option>`).join("")}</select></label><details><summary>Повторение</summary><label>Период<select name="frequency">${options(ctx,{"":"Не повторять",daily:"По дням",weekly:"По неделям"},t?.recurrence.frequency||"")}</select></label>${field(ctx,"Интервал","interval","number",t?.recurrence.interval||1,'min="1" max="52"')}${field(ctx,"Повторять до","until","date",t?.recurrence.until||plusDay(first,90))}<fieldset><legend>Дни повторения</legend>${weekdays.map((label,i)=>`<label><input type="checkbox" name="weekdays" value="${i}" ${(t?.recurrence.weekdays||[0,1,2,3,4]).includes(i)?"checked":""}> ${label}</label>`).join("")}</fieldset><p class="meta">Конфликты графика будут показаны отдельным уведомлением постановщику. Изменение текущей задачи не меняет ранее созданные повторения.</p></details>${errors}<button type="submit" class="btn">Сохранить задачу</button></form>`);
    bind(ctx,root,async(fd,_,current)=>{
      const recurrence=fd.get("frequency")?{frequency:fd.get("frequency"),interval:Number(fd.get("interval")),until:fd.get("until"),weekdays:fd.getAll("weekdays").map(Number)}:{};
      const data={title:fd.get("title"),description:fd.get("description"),kind:fd.get("kind"),priority:fd.get("priority"),start_at:toISO(fd.get("start_at"),tz),end_at:toISO(fd.get("end_at"),tz),deadline_at:toISO(fd.get("deadline_at"),tz),assignee_ids:fd.getAll("assignee_ids").map(Number),parent_id:fd.get("parent_id")?Number(fd.get("parent_id")):null,dependency_ids:fd.getAll("dependency_ids").map(Number),required_photos:fd.has("required_photos"),recurrence,...(t?{version:t.version}:{})};
      await ctx.request(t?`work/tasks/${t.id}`:"work/tasks",data);
      if(current()){root.close();await reload();ctx.toast("Задача сохранена");}
    });
  }
  function rescheduleForm(ctx,t,config,reload) {
    const tz=config.timezone;
    const root=modal(ctx,"Запросить перенос",`<form class="stack"><p>Решение принимает постановщик. До согласования действует прежний срок.</p>${field(ctx,"Начало","start_at","datetime-local",localValue(t.start_at,tz),"required")}${field(ctx,"Окончание","end_at","datetime-local",localValue(t.end_at,tz),"required")}${field(ctx,"Срок отчёта","deadline_at","datetime-local",localValue(t.deadline_at,tz),"required")}<label>Причина<textarea name="reason" rows="3" maxlength="5000" required></textarea></label>${errors}<button type="submit" class="btn">Отправить запрос</button></form>`);
    bind(ctx,root,async(fd,_,current)=>{ await ctx.request(`work/tasks/${t.id}/reschedule`,{start_at:toISO(fd.get("start_at"),tz),end_at:toISO(fd.get("end_at"),tz),deadline_at:toISO(fd.get("deadline_at"),tz),reason:fd.get("reason")});if(current()){root.close();await reload();ctx.toast("Запрос передан постановщику");} });
  }
  async function scheduleForm(ctx,config,reload) {
    const result=await ctx.request("work/schedule");if(!ctx.current())return;
    const s=result.schedule;
    const root=modal(ctx,"Мой рабочий график",`<form class="stack">${field(ctx,"Часовой пояс","timezone","text",s.timezone,"required maxlength=64")}<fieldset><legend>Рабочие дни</legend>${weekdays.map((label,i)=>`<label><input type="checkbox" name="weekdays" value="${i}" ${s.weekdays.includes(i)?"checked":""}> ${label}</label>`).join("")}</fieldset>${field(ctx,"Начало работы","work_start","time",s.work_start,"required")}${field(ctx,"Окончание работы","work_end","time",s.work_end,"required")}${field(ctx,"Начало обеда","lunch_start","time",s.lunch_start,"required")}<p class="meta">Обед ${s.lunch_minutes} минут в окне ${ctx.esc(s.lunch_window_start)}–${ctx.esc(s.lunch_window_end)}. Уже запланированные задачи проверяются перед сохранением.</p>${errors}<button class="btn" type="submit">Сохранить график</button></form>`);
    bind(ctx,root,async(fd,_,current)=>{await ctx.request("work/schedule",{timezone:fd.get("timezone"),weekdays:fd.getAll("weekdays").map(Number),work_start:fd.get("work_start"),work_end:fd.get("work_end"),lunch_start:fd.get("lunch_start"),lunch_minutes:s.lunch_minutes});if(current()){root.close();await reload();ctx.toast("График сохранён");}});
  }
  async function openReport(ctx,id,task,config,reload) {
    let r=id?(await ctx.request(`work/reports/${id}`)).report:null;if(!ctx.current())return;
    let photoItems=[...(r?.photos||[])];
    let audioItems=[...(r?.audio||[])], recording=false, audioBusy=false, recorder=null, stream=null, closed=false, recordingAttempt=0;
    let urls=[],players=[];
    const canEdit=r?r.can_edit:(ctx.can?.("reports.submit")!==false);
    const editable=canEdit?"":"disabled";
    const root=modal(ctx,r?(r.task_title||"Отчёт за день"):task?`Отчёт: ${task.title}`:"Отчёт за день",`<form class="stack"><p>${r?ctx.esc(r.state_label)+" · редакция "+r.revision:"Новый черновик"}${r?" · "+ctx.esc(r.author_name):""}</p>${r?.review_note?`<p class="error">Комментарий проверяющего: ${ctx.esc(r.review_note)}</p>`:""}${field(ctx,"Дата отчёта","day","date",r?.day||localValue(Date.now(),config.timezone).slice(0,10),r?"disabled":"required")}<label>Результат работы<textarea name="body" rows="7" maxlength="24000" ${editable}>${ctx.esc(r?.body||"")}</textarea></label><div class="form-grid">${field(ctx,"Заинтересованные клиенты","interested_clients","number",r?.metrics.interested_clients||0,`min="0" max="100000" ${editable}`)}${field(ctx,"Встречи","meetings","number",r?.metrics.meetings||0,`min="0" max="100000" ${editable}`)}${field(ctx,"Визиты","visits","number",r?.metrics.visits||0,`min="0" max="100000" ${editable}`)}</div><section><h3>Фотографии</h3><p class="meta">Заявленное время съёмки и время получения сервером различаются. Эвристические признаки дублирования — повод проверить фото, а не доказательство подделки.</p><div data-photos></div>${canEdit?`<label>Из галереи (несколько)<input type="file" name="gallery" accept="image/jpeg,image/png,image/webp" multiple></label><label>Снять камерой<input type="file" name="camera" accept="image/jpeg,image/png,image/webp" capture="environment"></label>${field(ctx,"Время съёмки, если известно","captured_at","datetime-local","")}<p class="meta">До 40 фото в отчёте. Загрузка выполняется при сохранении. Для камеры браузеру нужно разрешение.</p>`:""}</section><section><h3>Голосовой отчёт</h3><p class="meta">Оригинал сохраняется в закрытом хранилище. Расшифровка выполняется фоновым обработчиком через Polza.ai; текст можно добавить в результат и исправить перед отправкой.</p><div data-audio></div>${canEdit?'<label>Загрузить аудио<input type="file" name="voice" accept="audio/*,.wav,.mp3,.ogg,.webm,.m4a,.flac"></label><div class="actions"><button type="button" class="secondary" data-work="record-voice">Надиктовать</button><button type="button" class="secondary" data-work="stop-voice" hidden>Остановить запись</button></div><p role="status" data-audio-progress></p>':""}</section>${errors}<div class="actions">${canEdit?'<button type="submit" class="secondary" value="save">Сохранить черновик</button>':""}${(!r||r.can_submit)&&canEdit?'<button type="submit" class="btn" value="submit">Сохранить и отправить</button>':""}</div><p class="meta">Изменение отправленного или согласованного отчёта создаёт черновик новой редакции. Она требует повторного согласования.</p></form>${r?.can_review&&r.state==="submitted"?`<section class="stack"><label>Комментарий проверяющего<textarea data-review-note maxlength="5000" rows="3"></textarea></label><div class="actions">${button(ctx,"Согласовать","approve","btn")}${button(ctx,"Вернуть на доработку","return")}</div><p class="error" data-review-error role="alert"></p></section>`:""}${r?.revisions?.length?`<details><summary>Предыдущие редакции (${r.revisions.length})</summary>${r.revisions.map(v=>`<article class="record-summary"><strong>Редакция ${v.revision}</strong><p>${ctx.esc(v.body)}</p>${(v.media||[]).map(asset=>`<button type="button" class="secondary" data-revision-media="${ctx.esc(asset.id)}">Скачать: ${ctx.esc(asset.filename)}</button>`).join("")}<p class="meta">${ctx.esc(dateLabel(v.created_at,config.timezone))}</p></article>`).join("")}</details>`:""}`);
    const token=root.dataset.workModal;
    const alive=()=>!closed&&ctx.current()&&root.open&&root.dataset.workModal===token;
    // Stop microphone capture as soon as the app leaves the foreground. The
    // normal recorder stop handler finishes uploading the current draft audio.
    const stopBackgroundCapture=()=>{recordingAttempt++;if(recorder&&recorder.state!=="inactive"){audioProgress("Запись остановлена при сворачивании. Сохраняем оригинал…");recorder.stop();}stream?.getTracks().forEach(track=>track.stop());stream=null;};
    const visibilityChanged=()=>{if(document.visibilityState==="hidden")stopBackgroundCapture();};
    document.addEventListener("visibilitychange",visibilityChanged);
    window.addEventListener("sostav-app-background",stopBackgroundCapture);
    const cleanup=()=>{closed=true;recordingAttempt++;document.removeEventListener("visibilitychange",visibilityChanged);window.removeEventListener("sostav-app-background",stopBackgroundCapture);if(recorder&&recorder.state!=="inactive")recorder.stop();stream?.getTracks().forEach(track=>track.stop());stream=null;players.forEach(player=>{player.pause();player.removeAttribute("src");player.load();});players=[];urls.forEach(URL.revokeObjectURL);urls=[];clearInterval(mediaTimer);};
    const mediaTimer=setInterval(()=>{if(!alive())cleanup();else pollAudio();},3000);
    root.addEventListener("close",cleanup,{once:true});ctx.onCleanup(cleanup);ctx.onModalCleanup?.(cleanup);
    const audioStatus={pending:"Ожидает расшифровки",running:"Распознаётся",complete:"Расшифровано",manual:"Текст исправлен",unconfigured:"Распознавание не настроено",failed:"Ошибка распознавания"};
    function audioProgress(value){const node=root.querySelector("[data-audio-progress]");if(alive()&&node)node.textContent=value;}
    function renderAudio(){
      if(!alive())return;
      const area=root.querySelector("[data-audio]");
      area.innerHTML=audioItems.map((a,i)=>`<article class="record-summary"><p>${ctx.esc(a.filename||"Голосовая запись")} · ${ctx.esc(audioStatus[a.transcription?.status]||"Оригинал сохранён")}</p>${a.transcription?.error?`<p class="meta">${ctx.esc(a.transcription.error)}</p>`:""}<button type="button" class="secondary" data-listen-audio="${i}">Прослушать оригинал</button> <button type="button" class="secondary" data-download-audio="${i}">Скачать оригинал</button>${canEdit?` <button type="button" class="secondary" data-remove-audio="${i}">Убрать из отчёта</button>`:""}${canEdit&&["failed","unconfigured"].includes(a.transcription?.status)?` <button type="button" class="secondary" data-retry-audio="${i}">Повторить распознавание</button>`:""}<div data-player="${i}"></div>${a.transcription?.text?`<label>Расшифровка<textarea readonly rows="4">${ctx.esc(a.transcription.text)}</textarea></label>${canEdit?`<button type="button" class="secondary" data-insert-transcript="${i}">Добавить в результат отчёта</button>`:""}`:""}</article>`).join("")||'<p class="meta">Голосовые записи пока не приложены.</p>';
      area.querySelectorAll("[data-retry-audio]").forEach(b=>b.addEventListener("click",()=>safe(ctx,async()=>{const a=audioItems[Number(b.dataset.retryAudio)];const result=await ctx.request(`content/transcriptions/${a.transcription.id}/`,{action:"retry"});if(alive()){a.transcription=result.job;renderAudio();}})));
      area.querySelectorAll("[data-remove-audio]").forEach(b=>b.addEventListener("click",()=>{audioItems.splice(Number(b.dataset.removeAudio),1);renderAudio();}));
      area.querySelectorAll("[data-insert-transcript]").forEach(b=>b.addEventListener("click",()=>{const body=root.querySelector('[name="body"]');const text=audioItems[Number(b.dataset.insertTranscript)].transcription.text;if(body.value.length+text.length+2>24000){errorBox(root,new Error("Текст отчёта превышает 24 000 символов. Сократите его перед добавлением расшифровки."));return;}body.value=[body.value,text].filter(Boolean).join("\n\n");b.disabled=true;body.focus();}));
      area.querySelectorAll("[data-download-audio]").forEach(b=>b.addEventListener("click",()=>safe(ctx,()=>{const a=audioItems[Number(b.dataset.downloadAudio)];return ctx.download(a.download_url,a.filename);} )));
      area.querySelectorAll("[data-listen-audio]").forEach(b=>b.addEventListener("click",()=>safe(ctx,async()=>{const i=Number(b.dataset.listenAudio),a=audioItems[i];let url;if(ctx.mediaURL){url=ctx.mediaURL(a.download_url);}else{const blob=await ctx.blob(a.download_url);if(!alive())return;url=URL.createObjectURL(blob);urls.push(url);}if(!alive())return;const player=document.createElement("audio");player.controls=true;player.preload="metadata";player.crossOrigin="use-credentials";player.src=url;player.setAttribute("aria-label","Оригинал голосового отчёта");players.push(player);area.querySelector(`[data-player="${i}"]`)?.replaceChildren(player);b.hidden=true;})));
    }
    let polling=false;
    async function pollAudio(){
      if(polling||closed||!alive())return;polling=true;
      try{for(const a of audioItems){const job=a.transcription;if(!job||!["pending","running","unconfigured"].includes(job.status))continue;const result=await ctx.request(`content/transcriptions/${job.id}/`);if(!alive())return;if(JSON.stringify(result.job)!==JSON.stringify(job)){a.transcription=result.job;renderAudio();}}}
      catch(error){if(alive())audioProgress(error.message);}finally{polling=false;}
    }
    async function finishAudio(media){
      const result=await ctx.request("content/transcriptions/",{audio_id:media.id});if(!alive())return;
      audioItems.push({...media,transcription:result.job});renderAudio();audioProgress("Оригинал сохранён. Сохраните отчёт, чтобы прикрепить запись. Расшифровка появится автоматически.");
    }
    function mimeFor(file){const mime=(file.type||"").split(";")[0];if(mime)return mime;return ({wav:"audio/wav",mp3:"audio/mpeg",ogg:"audio/ogg",webm:"audio/webm",m4a:"audio/mp4",mp4:"audio/mp4",flac:"audio/flac"})[file.name.split(".").pop().toLowerCase()]||"application/octet-stream";}
    async function uploadVoice(file){
      if(audioBusy||recording)throw new Error("Сначала завершите текущую запись или загрузку.");
      if(audioItems.length>=40)throw new Error("В отчёте допустимо до 40 аудиозаписей.");
      audioBusy=true;
      try{const start=await ctx.request("content/media/audio/start/",{purpose:"report",mime_type:mimeFor(file),filename:file.name,size:file.size});if(!alive())return;
        for(let offset=0,sequence=0;offset<file.size;offset+=start.chunk_size,sequence++){if(!alive())return;const part=new FormData();part.append("sequence",String(sequence));part.append("chunk",file.slice(offset,offset+start.chunk_size),"chunk");await ctx.upload(`content/media/audio/${start.media.id}/chunk/`,part);audioProgress(`Загрузка: ${Math.min(100,Math.round((offset+start.chunk_size)/file.size*100))}%`);}
        if(!alive())return;const done=await ctx.request(`content/media/audio/${start.media.id}/complete/`,{});if(alive())await finishAudio(done.media);
      }finally{audioBusy=false;}
    }
    if(canEdit){
      root.querySelector('[name="voice"]').addEventListener("change",event=>{const file=event.target.files?.[0];if(file)safe(ctx,async()=>{try{await uploadVoice(file);}finally{if(alive())event.target.value="";}});});
      listen(root,"record-voice",()=>safe(ctx,async()=>{
        if(audioBusy||recording)throw new Error("Сначала завершите текущую загрузку.");
        if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined")throw new Error("Этот браузер не поддерживает запись. Загрузите аудиофайл.");
        if(audioItems.length>=40)throw new Error("В отчёте допустимо до 40 аудиозаписей.");
        audioBusy=true;let sequence=0,chain=Promise.resolve(),failure=null,started;const attempt=++recordingAttempt;
        try{
          stream=await navigator.mediaDevices.getUserMedia({audio:true});if(!alive()||attempt!==recordingAttempt||document.visibilityState==="hidden"){stream.getTracks().forEach(t=>t.stop());stream=null;audioBusy=false;return;}
          const mime=["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4"].find(value=>MediaRecorder.isTypeSupported(value));
          recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);
          const baseMime=recorder.mimeType.split(";")[0];
          started=await ctx.request("content/media/audio/start/",{purpose:"report",mime_type:baseMime,filename:"Голосовой отчёт."+({"audio/webm":"webm","audio/ogg":"ogg","audio/mp4":"m4a"}[baseMime]||"webm"),size:0});
          if(!alive()||attempt!==recordingAttempt||document.visibilityState==="hidden"){stream?.getTracks().forEach(t=>t.stop());stream=null;audioBusy=false;return;}
          recorder.addEventListener("dataavailable",event=>{if(!event.data.size||!alive())return;const data=event.data;chain=chain.then(async()=>{for(let offset=0;offset<data.size;offset+=started.chunk_size){if(!alive()||failure)return;const part=new FormData();part.append("sequence",String(sequence++));part.append("chunk",data.slice(offset,offset+started.chunk_size),"chunk");await ctx.upload(`content/media/audio/${started.media.id}/chunk/`,part);}}).catch(error=>{failure=error;if(recorder.state!=="inactive")recorder.stop();});});
          recorder.addEventListener("stop",async()=>{recording=false;stream?.getTracks().forEach(t=>t.stop());stream=null;try{await chain;if(!alive())return;if(failure)throw failure;const result=await ctx.request(`content/media/audio/${started.media.id}/complete/`,{});if(alive())await finishAudio(result.media);}catch(error){if(alive())errorBox(root,error);}finally{audioBusy=false;if(alive()){root.querySelector('[data-work="record-voice"]').hidden=false;root.querySelector('[data-work="stop-voice"]').hidden=true;}}},{once:true});
          recorder.start(1000);recording=true;audioProgress("Идёт запись. Нажмите «Остановить запись», затем сохраните отчёт.");root.querySelector('[data-work="record-voice"]').hidden=true;root.querySelector('[data-work="stop-voice"]').hidden=false;
        }catch(error){audioBusy=false;stream?.getTracks().forEach(t=>t.stop());stream=null;throw error;}
      }));
      listen(root,"stop-voice",()=>{if(recorder&&recorder.state!=="inactive"){audioProgress("Сохраняем оригинал записи…");recorder.stop();}});
    }
    renderAudio();
    function renderPhotos() {
      const area=root.querySelector("[data-photos]");if(!area)return;
      area.innerHTML=photoItems.length?photoItems.map((p,i)=>`<article class="record-summary"><span>${ctx.esc(p.filename||"Фото")}</span><p class="meta">${p.captured_at?"Заявлено: "+ctx.esc(dateLabel(p.captured_at,config.timezone)):"Время съёмки не указано"}${p.time_source?" · "+ctx.esc(p.time_source):""}</p>${p.flags?.length?`<p class="error">Требуется проверка: ${p.flags.map(ctx.esc).join(", ")}</p>`:""}<button type="button" class="secondary" data-view-photo="${i}">Посмотреть</button>${canEdit?` <button type="button" class="secondary" data-remove-photo="${i}">Убрать из отчёта</button>`:""}<div data-image="${i}"></div></article>`).join(""):"<p class=\"meta\">Фотографии пока не приложены.</p>";
      area.querySelectorAll("[data-remove-photo]").forEach(b=>b.addEventListener("click",()=>{photoItems.splice(Number(b.dataset.removePhoto),1);renderPhotos();}));
      area.querySelectorAll("[data-view-photo]").forEach(b=>b.addEventListener("click",()=>safe(ctx,async()=>{
        const i=Number(b.dataset.viewPhoto), p=photoItems[i];
        const blob=await ctx.blob(p.download_url);if(!alive())return;
        const url=URL.createObjectURL(blob);urls.push(url);
        const image=document.createElement("img");image.src=url;image.alt=p.filename||"Фото отчёта";image.className="report-photo";
        const target=area.querySelector(`[data-image="${i}"]`);if(target){target.replaceChildren(image);b.hidden=true;}
      })));
    }
    renderPhotos();
    root.querySelectorAll("[data-revision-media]").forEach(b=>b.addEventListener("click",()=>safe(ctx,()=>{const asset=r.revisions.flatMap(v=>v.media||[]).find(a=>a.id===b.dataset.revisionMedia);return ctx.download(asset.download_url,asset.filename);})));
    if(canEdit)bind(ctx,root,async(fd,action,current)=>{
      if(recording||audioBusy)throw new Error("Остановите запись и дождитесь завершения загрузки аудио.");
      const files=[...fd.getAll("gallery"),...fd.getAll("camera")].filter(f=>f instanceof File&&f.size);
      if(photoItems.length+files.length>40)throw new Error("В отчёте допустимо до 40 фотографий.");
      for(const file of files) {
        const upload=new FormData();upload.append("photos",file);
        if(fd.get("captured_at"))upload.append("captured_at",toISO(fd.get("captured_at"),config.timezone));
        const uploaded=await ctx.upload("content/media/photos/",upload);
        if(!current())return;
        photoItems.push(...uploaded.items);renderPhotos();
      }
      root.querySelectorAll('input[type="file"]').forEach(input=>input.value="");
      const data={day:fd.get("day")||r?.day,body:fd.get("body"),metrics:{interested_clients:Number(fd.get("interested_clients")),meetings:Number(fd.get("meetings")),visits:Number(fd.get("visits"))},photo_ids:photoItems.map(p=>p.id),audio_ids:audioItems.map(a=>a.id),...(r?{revision:r.revision}:{task_id:task?.id||null})};
      r=(await ctx.request(r?`work/reports/${r.id}`:"work/reports",data)).report;
      if(!current())return;
      if(action==="submit")r=(await ctx.request(`work/reports/${r.id}/submit`,{revision:r.revision})).report;
      if(current()){root.close();await reload();ctx.toast(action==="submit"?"Отчёт отправлен на согласование":"Черновик сохранён");}
    });
    for(const action of ["approve","return"])listen(root,action,async()=>{
      const error=root.querySelector("[data-review-error]");
      try { const note=root.querySelector("[data-review-note]").value;await ctx.request(`work/reports/${r.id}/review`,{revision:r.revision,action,note});if(alive()){root.close();await reload();ctx.toast(action==="approve"?"Отчёт согласован":"Отчёт возвращён");} }
      catch(e){if(alive())error.textContent=e.message;}
    });
  }
  features.tasks=async ctx=>{
    ctx.body.innerHTML='<p role="status">Загружаем задачи…</p>';
    const config=await ctx.request("work/options");if(!ctx.current())return;
    let selectedDay=localValue(Date.now(),config.timezone).slice(0,10),mode=window.matchMedia?.("(max-width:760px), (max-width:1024px) and (pointer:coarse)").matches?"day":"week",user="",status="",revision=0;
    async function reload() {
      const own=++revision;
      const count=mode==="week"?7:mode==="day"?1:30;
      const monday=mode==="week"?plusDay(selectedDay,-((new Date(selectedDay+"T12:00:00Z").getUTCDay()+6)%7)):selectedDay;
      const from=toISO(monday+"T00:00",config.timezone),to=toISO(plusDay(monday,count)+"T00:00",config.timezone);
      const result=await ctx.request(`work/tasks?${mode==="trash"?"trash=1":`from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`}${user?"&user_id="+user:""}${status?"&status="+status:""}`);
      if(!ctx.current()||own!==revision)return;
      ctx.body.innerHTML=`<nav class="phone-module-tabs" aria-label="Вид задач">${Object.entries({day:"День",week:"Неделя",list:"Список"}).map(([key,label])=>`<button data-work-mode="${key}" class="${mode===key?"active":""}">${label}</button>`).join("")}</nav><div class="section-toolbar"><div class="actions">${ctx.can?.("tasks.create")!==false?button(ctx,"Новая задача","new","btn"):""}${ctx.can?.("tasks.edit")!==false?button(ctx,"Мой график","schedule"):""}${button(ctx,"Обновить","refresh")}</div><p class="meta">${ctx.esc(config.timezone)} · «Ждёт отчёта» за ${ctx.esc(config.report_wait_hours)} ч до срока; черновик не считается отправкой.</p></div><button class="secondary phone-filter-button" data-work="filters">Дата и фильтры · ${ctx.esc(selectedDay.slice(5).split("-").reverse().join("."))}</button><div class="filter-bar phone-work-filters"><label>Дата<input type="date" data-day value="${selectedDay}"></label><label>Вид<select data-mode>${options(ctx,{day:"День",week:"Неделя",list:"Список на 30 дней",...(ctx.can?.("tasks.delete")!==false?{trash:"Корзина (14 суток)"}:{})},mode)}</select></label><label>Исполнитель<select data-user><option value="">Все доступные</option>${config.members.map(m=>`<option value="${m.id}" ${String(m.id)===user?"selected":""}>${ctx.esc(m.name)}</option>`).join("")}</select></label><label>Состояние<select data-status><option value="">Все</option>${options(ctx,{planned:"В работе",waitreport:"Ждёт отчёта",waitapproval:"Ждёт одобрения",complete:"Выполнена",overdue:"Просрочена"},status)}</select></label></div>${errors}<div data-task-view></div>${result.truncated?"<p class=\"error\">Показаны первые 500 задач. Выберите более короткий период или исполнителя.</p>":""}`;
      const area=ctx.body.querySelector("[data-task-view]");
      const taskCard=t=>`<button type="button" class="record-summary work-task-card" data-task="${t.id}"><strong>${ctx.esc(t.title)}</strong><p>${ctx.esc(dateLabel(t.start_at,config.timezone,true))} · ${ctx.esc(t.status_label)}</p><p class="meta">${t.assignees.map(a=>ctx.esc(a.name)).join(", ")}${t.own_status?" · Мой: "+ctx.esc(t.own_status_label):""}</p></button>`;
      if(mode==="week")area.innerHTML=`<div class="table-scroll"><table class="work-week-table"><thead><tr>${Array.from({length:7},(_,i)=>`<th>${weekdays[i]} ${ctx.esc(plusDay(monday,i).slice(5))}</th>`).join("")}</tr></thead><tbody><tr>${Array.from({length:7},(_,i)=>`<td class="work-week-cell" data-day="${weekdays[i]} ${ctx.esc(plusDay(monday,i).slice(5))}">${result.tasks.filter(t=>localValue(t.start_at,config.timezone).startsWith(plusDay(monday,i))).map(taskCard).join("")||'<p class="meta">Нет задач</p>'}</td>`).join("")}</tr></tbody></table></div>`;
      else if(mode==="trash")area.innerHTML=result.tasks.map(t=>`<article class="record-summary"><strong>${ctx.esc(t.title)}</strong><p>${ctx.esc(dateLabel(t.start_at,config.timezone))} · удалена ${ctx.esc(dateLabel(t.deleted_at,config.timezone))}</p><button type="button" class="secondary" data-restore-task="${t.id}">Восстановить задачу</button></article>`).join("")||'<p class="meta">В корзине нет доступных задач.</p>';
      else area.innerHTML=result.tasks.map(taskCard).join("")||'<div class="empty"><p>На выбранный период задач нет.</p></div>';
      area.querySelectorAll("[data-restore-task]").forEach(b=>b.addEventListener("click",()=>safe(ctx,async()=>{const t=result.tasks.find(t=>t.id===Number(b.dataset.restoreTask));await ctx.request(`work/tasks/${t.id}/restore`,{version:t.version});if(ctx.current()){await reload();ctx.toast("Задача восстановлена");}})));
      area.querySelectorAll("[data-task]").forEach(b=>b.addEventListener("click",()=>safe(ctx,()=>openTask(ctx,Number(b.dataset.task),config,reload))));
      ctx.body.querySelectorAll("[data-work-mode]").forEach(button=>button.onclick=()=>{mode=button.dataset.workMode;safe(ctx,reload);});listen(ctx.body,"filters",()=>ctx.body.querySelector(".phone-work-filters").classList.toggle("is-open"));
      listen(ctx.body,"new",()=>safe(ctx,()=>taskForm(ctx,null,config,reload)));listen(ctx.body,"schedule",()=>safe(ctx,()=>scheduleForm(ctx,config,reload)));listen(ctx.body,"refresh",()=>safe(ctx,reload));
      for(const [selector,change] of [["[data-day]",v=>selectedDay=v],["[data-mode]",v=>mode=v],["[data-user]",v=>user=v],["[data-status]",v=>status=v]])ctx.body.querySelector(selector).addEventListener("change",e=>{change(e.target.value);safe(ctx,reload);});
    }
    await reload();
    const timer=setInterval(()=>safe(ctx,reload),60000);ctx.onCleanup(()=>{clearInterval(timer);revision++;});
  };
  features.reports=async ctx=>{
    ctx.body.innerHTML='<p role="status">Загружаем отчёты…</p>';
    const config=await ctx.request("work/options");if(!ctx.current())return;
    let day=localValue(Date.now(),config.timezone).slice(0,10),state="",author="",revision=0;
    async function reload() {
      const own=++revision;
      const result=await ctx.request(`work/reports?${day?"day="+day:""}${state?"&state="+state:""}${author?"&author_id="+author:""}`);
      if(!ctx.current()||own!==revision)return;
      ctx.body.innerHTML=`<nav class="phone-module-tabs" aria-label="Вид отчётов">${[["all","Все доступные"],["mine","Мои отчёты"],["review","На согласовании"]].map(([key,label])=>`<button data-report-mode="${key}" class="${(key==="mine"&&author===String(ctx.user.id)||key==="review"&&state==="submitted"||key==="all"&&!author&&!state)?"active":""}">${label}</button>`).join("")}</nav><div class="section-toolbar"><div class="actions">${ctx.can?.("reports.submit")!==false?button(ctx,"Отчёт за день","new","btn"):""}${button(ctx,"Показатели дня","metrics")}${button(ctx,"Обновить","refresh")}</div><p class="meta">Согласование ведётся отдельно по каждому исполнителю. После редактирования требуется новое согласование.</p></div><button class="secondary phone-filter-button" data-work="filters">Дата и фильтры</button><div class="filter-bar phone-work-filters"><label>Дата (пусто — все)<input type="date" data-day value="${day}"></label><label>Состояние<select data-state>${options(ctx,{"":"Все",draft:"Черновик",submitted:"Отправлен",approved:"Согласован",returned:"На доработке"},state)}</select></label><label>Автор<select data-author><option value="">Все доступные</option>${config.members.map(m=>`<option value="${m.id}" ${String(m.id)===author?"selected":""}>${ctx.esc(m.name)}</option>`).join("")}</select></label></div>${errors}<div class="table-scroll"><table class="report-table responsive-records"><thead><tr><th>Дата</th><th>Автор</th><th>Отчёт</th><th>Состояние</th><th>Редакция</th></tr></thead><tbody>${result.reports.map(r=>`<tr><td data-label="Дата">${ctx.esc(r.day)}</td><td data-label="Автор">${ctx.esc(r.author_name)}</td><td class="record-primary" data-label="Отчёт"><button type="button" class="link-btn" data-report="${r.id}">${ctx.esc(r.task_title||"За день")}</button></td><td data-label="Состояние">${ctx.esc(r.state_label)}</td><td data-label="Редакция">${r.revision}</td></tr>`).join("")||'<tr><td colspan="5">Отчётов по выбранным условиям нет.</td></tr>'}</tbody></table></div>${result.truncated?'<p class="error">Показаны первые 250 отчётов. Уточните дату или автора.</p>':""}`;
      ctx.body.querySelectorAll("[data-report]").forEach(b=>b.addEventListener("click",()=>safe(ctx,()=>openReport(ctx,Number(b.dataset.report),null,config,reload))));
      ctx.body.querySelectorAll("[data-report-mode]").forEach(button=>button.onclick=()=>{author=button.dataset.reportMode==="mine"?String(ctx.user.id):"";state=button.dataset.reportMode==="review"?"submitted":"";safe(ctx,reload);});listen(ctx.body,"filters",()=>ctx.body.querySelector(".phone-work-filters").classList.toggle("is-open"));
      listen(ctx.body,"new",()=>safe(ctx,()=>openReport(ctx,null,null,config,reload)));listen(ctx.body,"refresh",()=>safe(ctx,reload));
      listen(ctx.body,"metrics",()=>safe(ctx,async()=>{
        const m=await ctx.request(`work/metrics?day=${day||localValue(Date.now(),config.timezone).slice(0,10)}${author?"&user_id="+author:""}`);if(!ctx.current())return;
        modal(ctx,"Показатели рабочего дня",`<div class="record-summary"><p>${ctx.esc(m.day)}</p><dl><dt>Заинтересованные клиенты</dt><dd>${m.interested_clients}</dd><dt>Встречи</dt><dd>${m.meetings} (план ${m.meetings_planned})</dd><dt>Визиты</dt><dd>${m.visits} (план ${m.visits_planned})</dd><dt>Задачи согласованы</dt><dd>${m.tasks_completed} из ${m.tasks_planned}</dd></dl><p>${ctx.esc(m.calculation)}</p><p class="meta">Источники: ${m.source_report_ids.map(ctx.esc).join(", ")||"согласованных отчётов нет"}. На зарплату не влияет.</p></div>`);
      }));
      for(const [selector,change] of [["[data-day]",v=>day=v],["[data-state]",v=>state=v],["[data-author]",v=>author=v]])ctx.body.querySelector(selector).addEventListener("change",e=>{change(e.target.value);safe(ctx,reload);});
    }
    await reload();ctx.onCleanup(()=>{revision++;});
  };
})();
