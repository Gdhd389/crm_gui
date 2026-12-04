"use strict";
(() => {
  const features = window.CRMFeatures = window.CRMFeatures || {};
  const stateNames = {pending:"В очереди",unconfigured:"Polza.ai не настроен",running:"Обрабатывается",complete:"Готово",manual:"Исправлено вручную",failed:"Ошибка обработки"};
  const button = (label, action, cls="btn secondary") => `<button type="button" class="${cls}" data-content="${action}">${label}</button>`;
  const can = (ctx, permission) => ctx.can ? ctx.can(permission) : Boolean(ctx.permissions[permission]);
  function wire(root, action, handler, ctx) {
    root.querySelector(`[data-content="${action}"]`)?.addEventListener("click", async event => {
      const control = event.currentTarget;
      control.disabled = true;
      try { await handler(); }
      catch (error) { if(ctx.current()) { const target=root.querySelector("[data-content-error]"); if(target)target.textContent=error.message; else ctx.toast(error.message); } }
      finally { if(ctx.current())control.disabled=false; }
    });
  }
  function formWire(form, handler, ctx) {
    form?.addEventListener("submit", async event => {
      event.preventDefault();
      const controls=[...form.querySelectorAll("button")];
      if(controls.find(control=>control.type==="submit")?.disabled)return;
      controls.forEach(control=>control.disabled=true);
      const error=form.querySelector("[role=alert]"); if(error)error.textContent="";
      try {await handler(new FormData(form));}
      catch(err){if(ctx.current()&&error)error.textContent=err.message;}
      finally {if(ctx.current())controls.forEach(control=>control.disabled=false);}
    });
  }
  const errorBox='<p class="error" role="alert" data-content-error></p>';
  const dateInput = date => {const value=new Date(date); return Number.isNaN(value.getTime())?"":new Date(value.getTime()-value.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  async function openContacts(ctx, counterparty) {
    const cpId=counterparty.id, esc=ctx.esc;
    const [contacts, roles]=await Promise.all([ctx.request(`content/contacts/?counterparty=${cpId}`),ctx.request("content/contact-roles/")]);
    if(!ctx.current())return;
    const editable=counterparty.can_edit !== false && can(ctx,"counterparties.edit");
    ctx.body.innerHTML=`<div class="stack"><h3>Контакты</h3>${errorBox}<div data-contact-list>${contacts.items.length?contacts.items.map(row=>`<article class="card"><strong>${esc(row.name)}</strong><p>${esc(row.role)} · ${esc(row.phone||"Телефон не указан")}</p>${editable?button("Изменить",`edit-${row.id}`)+button("В корзину",`archive-${row.id}`):""}</article>`).join(""):"<p class=hint>Контактов пока нет.</p>"}</div>${editable?`<form class="stack" data-contact-form><h4 data-form-title>Добавить контакт</h4><label>ФИО<input name="name" maxlength="200" required></label><label>Телефон<input name="phone" type="tel" maxlength="64" placeholder="+7 900 123-45-67"></label><label>Роль<select name="role">${roles.items.map(role=>`<option>${esc(role)}</option>`).join("")}</select></label><p class="hint">ЛДПР — лицо действительно принимающее решение. ЛВР (ВЛР) — лицо влияющее на решение.</p><p role="alert" class="error"></p><button class="btn" type="submit">Сохранить контакт</button></form>`:""}${can(ctx,"counterparties.create")?`<form class="stack" data-role-form><label>Своя роль контакта<input name="label" maxlength="64" required></label><p class="error" role="alert"></p><button type="submit" class="btn secondary">Добавить роль</button></form>`:""}</div>`;
    let editing=null;
    const form=ctx.body.querySelector("[data-contact-form]");
    formWire(form,async data=>{await ctx.request(editing?`content/contacts/${editing.id}/`:"content/contacts/",{counterparty_id:cpId,name:data.get("name"),phone:data.get("phone"),role:data.get("role"),...(editing?{version:editing.version}:{})});if(ctx.current())await openContacts(ctx,counterparty);},ctx);
    formWire(ctx.body.querySelector("[data-role-form]"),async data=>{await ctx.request("content/contact-roles/",{label:data.get("label")});if(ctx.current())await openContacts(ctx,counterparty);},ctx);
    for(const row of contacts.items){
      wire(ctx.body,`edit-${row.id}`,async()=>{editing=row;form.elements.name.value=row.name;form.elements.phone.value=row.phone;form.elements.role.value=row.role;form.querySelector("[data-form-title]").textContent="Изменить контакт";form.elements.name.focus();},ctx);
      wire(ctx.body,`archive-${row.id}`,async()=>{await ctx.request(`content/contacts/${row.id}/`,{version:row.version,action:"archive"});if(ctx.current())await openContacts(ctx,counterparty);},ctx);
    }
  }
  async function uploadAudio(ctx,file,progress,purpose="call"){
    let mime=(file.type||"").split(";",1)[0].trim().toLowerCase();
    if(!mime){const extension=file.name.split(".").pop().toLowerCase();mime=({wav:"audio/wav",mp3:"audio/mpeg",ogg:"audio/ogg",webm:"audio/webm",m4a:"audio/mp4",flac:"audio/flac"})[extension]||"application/octet-stream";}
    const started=await ctx.request("content/media/audio/start/",{filename:file.name,mime_type:mime,size:file.size,purpose});
    const id=started.media.id, chunkSize=started.chunk_size;
    for(let offset=0,sequence=0;offset<file.size;offset+=chunkSize,sequence++){
      if(!ctx.current())throw new Error("Рабочее пространство изменилось. Загрузка остановлена.");
      const data=new FormData();data.append("sequence",String(sequence));data.append("chunk",file.slice(offset,offset+chunkSize),"chunk");
      await ctx.upload(`content/media/audio/${id}/chunk/`,data);
      if(!ctx.current())throw new Error("Рабочее пространство изменилось.");
      if(progress){progress.value=Math.min(file.size,offset+chunkSize);progress.max=file.size;}
    }
    await ctx.request(`content/media/audio/${id}/complete/`,{});
    return id;
  }
  async function openCalls(ctx,counterparty){
    const esc=ctx.esc, cpId=counterparty.id;
    const [result,contacts]=await Promise.all([ctx.request(`content/calls/?counterparty=${cpId}`),ctx.request(`content/contacts/?counterparty=${cpId}`)]);
    if(!ctx.current())return;
    let selectedId=null, timer=null, selection=0;
    const blobUrls=new Set(), players=new Set();
    const releaseAudio=()=>{players.forEach(player=>{player.pause();player.removeAttribute("src");player.load();});players.clear();blobUrls.forEach(url=>URL.revokeObjectURL(url));blobUrls.clear();};
    const release=()=>{if(timer)clearTimeout(timer);releaseAudio();};
    ctx.onCleanup(release);
    ctx.body.innerHTML=`<div class="stack"><h3>Разговоры</h3>${errorBox}<div data-call-list>${result.items.length?result.items.map(row=>`<article class="card"><strong>${esc(row.title)}</strong><p>${esc(new Date(row.occurred_at).toLocaleString("ru-RU"))} · ${esc(stateNames[row.transcript_status]||row.transcript_status)}</p>${button("Открыть",`call-${row.id}`)}</article>`).join(""):"<p class=hint>Разговоров пока нет.</p>"}</div><div data-call-detail></div>${can(ctx,"calls.create")?`<details><summary>Загрузить запись разговора</summary><form class="stack" data-call-create><label>Название<input name="title" maxlength="200" required></label><label>Когда был разговор<input name="occurred_at" type="datetime-local" value="${dateInput(new Date())}" required></label><label>Контакт<select name="contact_id"><option value="">По номеру телефона</option>${contacts.items.map(row=>`<option value="${row.id}">${esc(row.name)}</option>`).join("")}</select></label><label>Телефон<input name="phone" type="tel" placeholder="+7 900 123-45-67"></label><label>Комментарий<textarea name="comment" maxlength="10000"></textarea></label><label>Запись разговора<input name="audio" type="file" accept="audio/*,.webm,.m4a,.flac" required></label><p class="hint">Оригинал сохраняется в защищённом хранилище. Большие записи передаются фрагментами; расшифровка выполняется в фоне через Polza.ai.</p><label>Загрузка<progress max="1" value="0"></progress></label><p role="alert" class="error"></p><button class="btn" type="submit">Загрузить и расшифровать</button></form></details>`:""}</div>`;
    const detail=ctx.body.querySelector("[data-call-detail]");
    async function showCall(id){
      if(timer)clearTimeout(timer);
      const ownSelection=++selection; selectedId=id;
      const response=await ctx.request(`content/calls/${id}/`);
      if(!ctx.current()||ownSelection!==selection)return;
      const row=response.call;
      releaseAudio();
      detail.innerHTML=`<article class="card stack"><h4>${esc(row.title)}</h4><p>${esc(row.comment||"")}</p><p>Расшифровка: ${esc(stateNames[row.transcript_status]||row.transcript_status)}. ${esc(row.status_message)}</p><p>Аудит: ${esc(stateNames[row.review_status]||row.review_status)}</p><div class="toolbar">${button("Скачать оригинал","download-audio")}${ctx.mediaURL||ctx.blob?button("Прослушать","listen-audio"):""}</div><div data-audio></div>${can(ctx,"calls.edit")?`<form data-transcript-form class="stack"><label>Расшифровка<textarea name="transcript" rows="10" maxlength="300000">${esc(row.transcript)}</textarea></label><p role="alert" class="error"></p><button type="submit" class="btn">Сохранить ручную правку</button></form>${button("Повторить автоматическую расшифровку","retry-transcript")}`:`<pre>${esc(row.transcript||"Текст ещё не получен")}</pre>`}<div data-review>${row.review?`<h4>Оценка разговора: ${esc(row.review.score??"—")}/10</h4><p>${esc(row.review.explanation||"")}</p>${Object.entries(row.review.criteria||{}).map(([key,value])=>`<p>${esc(({objection_handling:"Отработка возражений",politeness:"Вежливость",decision_maker:"Выход на ЛПР",buyer_understanding:"Понимание покупателя",knowledge_accuracy:"Соответствие базе знаний"})[key]||key)}: ${esc(typeof value==="object"?JSON.stringify(value):value)}</p>`).join("")}<form data-appeal-form class="stack"><label>Оспорить оценку<textarea name="text" maxlength="10000" required></textarea></label><p role="alert" class="error"></p><button class="btn secondary" type="submit">Отправить на рассмотрение</button></form>`:"<p class=hint>Оценка появится после обработки расшифровки. При отсутствии конфигурации Polza.ai результат не создаётся.</p>"}${can(ctx,"calls.review")?button("Повторить аудит ИИ","retry-review"):""}</div><div><h4>Обращения</h4>${row.appeals.map(appeal=>`<article><p>${esc(appeal.text)} · ${esc(({open:"Открыто",accepted:"Принято",rejected:"Отклонено"})[appeal.state]||appeal.state)}</p><p>${esc(appeal.resolution)}</p>${appeal.state==="open"&&can(ctx,"calls.review")?`<form data-appeal-resolve="${appeal.id}" class="stack"><label>Решение<select name="state"><option value="accepted">Принять и повторить аудит</option><option value="rejected">Отклонить</option></select></label><label>Обоснование<textarea name="resolution" maxlength="10000" required></textarea></label><p role="alert" class="error"></p><button type="submit" class="btn secondary">Рассмотреть</button></form>`:""}</article>`).join("")||"<p class=hint>Обращений нет.</p>"}</div><details><summary>История правок</summary>${row.history.map(item=>`<p>${esc(({manual_transcript:"Ручная правка",automatic_transcript:"Автоматическая расшифровка"})[item.kind]||item.kind)} · ${esc(new Date(item.created_at).toLocaleString("ru-RU"))} · сотрудник ${item.actor_id}</p>`).join("")||"<p>Правок пока нет.</p>"}</details></article>`;
      let dirty=false;detail.oninput=()=>{dirty=true;};
      wire(detail,"download-audio",()=>ctx.download(row.audio.download_url,row.audio.filename),ctx);
      wire(detail,"listen-audio",async()=>{
        let source;
        if(ctx.mediaURL)source=ctx.mediaURL(row.audio.download_url);
        else{const blob=await ctx.blob(row.audio.download_url);if(!ctx.current()||selectedId!==id)return;source=URL.createObjectURL(blob);}
        if(!ctx.current()||selectedId!==id)return;
        releaseAudio();
        if(!ctx.mediaURL)blobUrls.add(source);
        const player=document.createElement("audio");player.controls=true;player.preload="metadata";
        if(ctx.mediaURL)player.crossOrigin="use-credentials";
        player.src=source;players.add(player);detail.querySelector("[data-audio]").replaceChildren(player);
      },ctx);
      formWire(detail.querySelector("[data-transcript-form]"),async data=>{await ctx.request(`content/calls/${id}/`,{version:row.version,transcript:data.get("transcript")});if(ctx.current())await showCall(id);},ctx);
      wire(detail,"retry-transcript",async()=>{await ctx.request(`content/calls/${id}/retry/`,{version:row.version});if(ctx.current())await showCall(id);},ctx);
      wire(detail,"retry-review",async()=>{await ctx.request(`content/calls/${id}/review/`,{});if(ctx.current())await showCall(id);},ctx);
      formWire(detail.querySelector("[data-appeal-form]"),async data=>{await ctx.request(`content/calls/${id}/appeal/`,{text:data.get("text")});if(ctx.current())await showCall(id);},ctx);
      detail.querySelectorAll("[data-appeal-resolve]").forEach(form=>formWire(form,async data=>{await ctx.request(`content/calls/${id}/appeals/${form.dataset.appealResolve}/resolve/`,{state:data.get("state"),resolution:data.get("resolution")});if(ctx.current())await showCall(id);},ctx));
      if(["pending","running"].includes(row.transcript_status)||["pending","running"].includes(row.review_status))timer=setTimeout(async()=>{if(ctx.current()&&selectedId===id&&!dirty&&!detail.querySelector("textarea:focus"))await showCall(id).catch(error=>{if(ctx.current())ctx.toast(error.message);});},5000);
    }
    result.items.forEach(row=>wire(ctx.body,`call-${row.id}`,()=>showCall(row.id),ctx));
    const create=ctx.body.querySelector("[data-call-create]");
    formWire(create,async data=>{const file=data.get("audio");if(!file||!file.size)throw new Error("Выберите запись разговора.");const audioId=await uploadAudio(ctx,file,create.querySelector("progress"));if(!ctx.current())return;await ctx.request("content/calls/",{counterparty_id:cpId,audio_id:audioId,title:data.get("title"),phone:data.get("phone"),comment:data.get("comment"),contact_id:data.get("contact_id")?Number(data.get("contact_id")):null,occurred_at:new Date(data.get("occurred_at")).toISOString()});if(ctx.current()){release();await openCalls(ctx,counterparty);}},ctx);
  }
  features.knowledge=async function(ctx){
    const esc=ctx.esc;
    ctx.body.innerHTML=`<div class="stack"><h2>База знаний</h2><form class="toolbar" data-search><label>Поиск по согласованным знаниям<input name="q" maxlength="500"></label><button class="btn" type="submit">Найти</button></form>${can(ctx,"assistant.use")?button("Спросить ИИ по запросу","ask-knowledge"):""}<div data-knowledge-answer aria-live="polite"></div>${errorBox}<div data-knowledge-results></div><div data-knowledge-detail></div>${can(ctx,"knowledge.propose")?button("Предложить информацию","propose-knowledge"):""}<div data-knowledge-editor></div></div>`;
    const results=ctx.body.querySelector("[data-knowledge-results]"), detail=ctx.body.querySelector("[data-knowledge-detail]"),editor=ctx.body.querySelector("[data-knowledge-editor]");
    let query="", loadSequence=0, showSequence=0, askSequence=0, askTimer=null;
    ctx.onCleanup(()=>{if(askTimer)clearTimeout(askTimer);askSequence++;});
    async function load(){
      const ownLoad=++loadSequence;
      const response=await ctx.request(`content/knowledge/?q=${encodeURIComponent(query)}`);if(!ctx.current()||ownLoad!==loadSequence)return;
      results.innerHTML=`<h3>Согласованные материалы</h3>${response.items.map(item=>`<article class="card"><h4>${esc(item.title)}</h4><p>${esc(item.text.slice(0,400))}</p>${button("Открыть",`knowledge-${item.id}`)}</article>`).join("")||"<p class=hint>Согласованных материалов по запросу нет.</p>"}<h3>Предложения на согласовании</h3>${response.pending.map(item=>`<article class="card"><strong>${esc(item.title)}</strong><p>Ожидает согласия владельца</p>${button("Просмотреть",`pending-${item.id}`)}</article>`).join("")||"<p class=hint>Открытых предложений нет.</p>"}`;
      for(const item of response.items)wire(results,`knowledge-${item.id}`,()=>show(item.id),ctx);
      for(const item of response.pending)wire(results,`pending-${item.id}`,()=>show(item.document_id,item.id),ctx);
    }
    function edit(row){
      const base=row||{};
      editor.innerHTML=`<form class="stack" data-knowledge-form><h3>${row?"Предложить изменение":"Новое предложение"}</h3><p class="hint">Публикация и изменение активных знаний требуют отдельного согласия владельца организации.</p><label>Название<input name="title" maxlength="200" required value="${esc(base.title||"")}"></label><label>Формат<select name="format"><option value="text">Текст</option><option value="table">Таблица</option><option value="docx">Word (.docx)</option></select></label><label data-text-label>Текст<textarea name="body" rows="10" maxlength="300000">${esc(base.body||"")}</textarea></label><label data-table-label hidden>Таблица (строки, ячейки через Tab)<textarea name="table" rows="8"></textarea></label><label data-file-label hidden>Word-файл<input name="file" type="file" accept=".docx"></label><p role="alert" class="error"></p><button type="submit" class="btn">Отправить владельцу на согласование</button></form>`;
      const form=editor.querySelector("form");
      form.elements.format.addEventListener("change",()=>{for(const [selector,format]of[["[data-text-label]","text"],["[data-table-label]","table"],["[data-file-label]","docx"]])form.querySelector(selector).hidden=form.elements.format.value!==format;});
      formWire(form,async data=>{const format=data.get("format");let response;if(format==="docx"){if(!data.get("file")?.size)throw new Error("Выберите Word-файл.");const upload=new FormData();upload.append("title",data.get("title"));upload.append("format","docx");upload.append("file",data.get("file"));if(base.document_id)upload.append("document_id",String(base.document_id));response=await ctx.upload("content/knowledge/",upload);}else{const body={title:data.get("title"),format,...(base.document_id?{document_id:base.document_id}:{})};if(format==="table")body.table=String(data.get("table")).trim().split(/\r?\n/).map(line=>line.split("\t"));else body.body=data.get("body");response=await ctx.request("content/knowledge/",body);}if(ctx.current()){editor.replaceChildren();await load();await show(response.revision.document_id,response.revision.id);}},ctx);
    }
    async function show(id,revision){
      const ownShow=++showSequence;
      const response=await ctx.request(`content/knowledge/${id}/${revision?`?revision=${revision}`:""}`);if(!ctx.current()||ownShow!==showSequence)return;
      const row=response.revision;
      detail.innerHTML=`<article class="card stack"><h3>${esc(row.title)}</h3><p>${row.status==="pending"?"Ожидает согласия владельца":row.status==="approved"?"Согласовано владельцем":"Отклонено"}</p>${row.table?.length?`<div class="table-wrap"><table><tbody>${row.table.map(line=>`<tr>${line.map(cell=>`<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:`<pre>${esc(row.body)}</pre>`}${row.source?button("Скачать исходный Word","download-knowledge"):""}${can(ctx,"knowledge.propose")&&row.status==="approved"?button("Предложить изменение","edit-knowledge"):""}<div data-approval></div></article>`;
      const listing=await ctx.request("content/knowledge/");if(!ctx.current()||ownShow!==showSequence)return;
      if(row.status==="approved"&&listing.can_approve){const archive=document.createElement("button");archive.type="button";archive.className="btn danger";archive.textContent="В корзину";archive.dataset.content="archive-knowledge";detail.querySelector("[data-approval]").append(archive);wire(detail,"archive-knowledge",async()=>{await ctx.request(`content/knowledge/${id}/archive/`,{});if(ctx.current()){detail.replaceChildren();await load();}},ctx);}
      if(row.status==="pending"&&listing.can_approve){detail.querySelector("[data-approval]").innerHTML=`<form data-approve-form class="stack"><label>Решение<select name="action"><option value="approve">Согласовать и опубликовать</option><option value="reject">Отклонить</option></select></label><label>Комментарий владельца<textarea name="note" maxlength="10000"></textarea></label><p role="alert" class="error"></p><button type="submit" class="btn">Подтвердить решение</button></form>`;formWire(detail.querySelector("[data-approve-form]"),async data=>{await ctx.request(`content/knowledge/revisions/${row.id}/approve/`,{action:data.get("action"),note:data.get("note")});if(ctx.current()){await load();await show(id,row.id);}},ctx);}
      wire(detail,"edit-knowledge",()=>edit(row),ctx);
      if(row.source)wire(detail,"download-knowledge",()=>ctx.download(row.source.download_url,row.source.filename),ctx);
    }
    formWire(ctx.body.querySelector("[data-search]"),async data=>{query=data.get("q");await load();},ctx);
    wire(ctx.body,"ask-knowledge",async()=>{
      const question=ctx.body.querySelector("[data-search] input").value.trim();
      if(!question)throw new Error("Введите вопрос в строке поиска.");
      const ownAsk=++askSequence;if(askTimer)clearTimeout(askTimer);
      const target=ctx.body.querySelector("[data-knowledge-answer]");
      target.textContent="Запрос отправляется в Polza.ai…";
      const queued=await ctx.request("assistant/knowledge/ask",{question});
      if(!ctx.current()||ownAsk!==askSequence)return;
      if(queued.status==="unconfigured"||queued.error){target.textContent=queued.error||"Polza.ai не настроен.";return;}
      target.textContent="ИИ анализирует согласованные знания. Ответ появится после обработки.";
      async function poll(){
        try{
          const result=await ctx.request(`assistant/chats/${queued.chat_id}`);
          if(!ctx.current()||ownAsk!==askSequence)return;
          const job=result.jobs?.find(item=>item.id===queued.job_id);
          const answer=[...(result.items||[])].reverse().find(item=>item.role==="assistant");
          if(answer){target.innerHTML=`<h3>Ответ ИИ по базе знаний</h3><pre>${esc(answer.content)}</pre>`;return;}
          if(job&&["failed","unconfigured","cancelled"].includes(job.status)){target.textContent=job.error||"Запрос не выполнен.";return;}
          askTimer=setTimeout(poll,3000);
        }catch(error){if(ctx.current()&&ownAsk===askSequence)target.textContent=error.message;}
      }
      await poll();
    },ctx);
    wire(ctx.body,"propose-knowledge",()=>edit(),ctx);
    await load();
  };
  window.CRMContent={openContacts,openCalls,uploadAudio};
})();
