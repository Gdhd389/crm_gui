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
  features.knowledge = async function(ctx) {
    const esc = ctx.esc;
    const owner = Boolean(ctx.user.owner);
    const canAsk = can(ctx, "assistant.use");
    const formats = {text: "Текст", table: "Таблица", docx: "Word"};
    ctx.body.innerHTML = `
      <section class="knowledge-workspace">
        <div class="knowledge-search panel">
          <div class="knowledge-search-head">
            ${canAsk ? `<div class="segment" role="group" aria-label="Режим поиска">
              <button type="button" data-mode="search" aria-pressed="true">По материалам</button>
              <button type="button" data-mode="ai" aria-pressed="false">Спросить ИИ</button>
            </div>` : '<strong>Поиск по материалам</strong>'}
            ${owner ? button("Добавить информацию", "add-knowledge", "btn") : ""}
          </div>
          <form data-search class="knowledge-search-form">
            <label for="knowledge-query" class="sr-only">Поисковый запрос</label>
            <input id="knowledge-query" name="q" type="search" maxlength="500" placeholder="Название или слова из материала">
            <button type="submit" class="btn secondary">Найти</button>
            <p class="error" role="alert"></p>
          </form>
        </div>
        <section class="knowledge-answer panel" data-answer role="status" hidden></section>
        <div class="knowledge-library" data-library aria-live="polite"></div>
        <div data-legacy></div>
        ${errorBox}
      </section>`;
    const form = ctx.body.querySelector("[data-search]");
    const library = ctx.body.querySelector("[data-library]");
    const legacy = ctx.body.querySelector("[data-legacy]");
    const answer = ctx.body.querySelector("[data-answer]");
    let mode = "search", query = "", loadSequence = 0, detailSequence = 0, askSequence = 0, askTimer;
    function stopAnswer() {
      askSequence++;
      clearTimeout(askTimer);
      answer.hidden = true;
      answer.replaceChildren();
    }
    ctx.onCleanup(stopAnswer);

    async function load() {
      const sequence = ++loadSequence;
      const response = await ctx.request(`content/knowledge/?q=${encodeURIComponent(query)}`);
      if (!ctx.current() || sequence !== loadSequence) return;
      library.innerHTML = `
        <h2>${query ? "Результаты поиска" : "Материалы"}</h2>
        ${response.items.length ? `<div class="knowledge-grid">${response.items.map(item => `
          <button type="button" class="knowledge-card" data-content="material-${item.id}">
            <span class="knowledge-format">${esc(formats[item.format] || item.format)}</span>
            <strong>${esc(item.title)}</strong>
            <span class="knowledge-excerpt">${esc(item.text.slice(0, 210))}</span>
            <span class="knowledge-open">Открыть</span>
          </button>`).join("")}</div>` : `<p class="module-empty">${query ? "Нет материалов по этому запросу." : "В базе пока нет материалов."} ${!query && owner ? "Добавьте текст, таблицу или документ Word." : ""}</p>`}`;
      for (const item of response.items) wire(library, `material-${item.id}`, () => show(item.id), ctx);
      legacy.innerHTML = response.pending.length ? `<details class="panel knowledge-legacy"><summary>Предыдущие предложения (${response.pending.length})</summary>
        <div class="actions">${response.pending.map(item => button(esc(item.title), `pending-${item.id}`)).join("")}</div>
      </details>` : "";
      for (const item of response.pending) wire(legacy, `pending-${item.id}`, () => show(item.document_id, item.id), ctx);
    }

    function edit(row) {
      const format = row?.format || "text";
      const dialog = ctx.modal(row ? "Изменить материал" : "Добавить информацию", `
        <form class="stack knowledge-editor">
          <label>Название<input name="title" maxlength="200" required value="${esc(row?.title)}"></label>
          <label>Формат<select name="format">${Object.entries(formats).map(([key, label]) => `<option value="${key}" ${key === format ? "selected" : ""}>${label}</option>`).join("")}</select></label>
          <label data-format="text"><span id="knowledge-body-label">Текст</span><textarea name="body" aria-labelledby="knowledge-body-label" rows="9" maxlength="300000">${esc(format === "text" ? row?.body : "")}</textarea></label>
          <label data-format="table"><span id="knowledge-table-label">Таблица</span><textarea name="table" aria-labelledby="knowledge-table-label" rows="7" placeholder="Вставьте ячейки из таблицы">${esc(row?.table?.map(line => line.join("\t")).join("\n"))}</textarea>
            <span class="meta">Каждая строка на новой линии, ячейки разделены табуляцией.</span>
          </label>
          <label data-format="docx">Документ Word<input name="file" type="file" accept=".docx"><span class="meta">Файл .docx до 8 МиБ.</span></label>
          <p role="alert" class="error"></p>
          <button type="submit" class="btn">${row ? "Сохранить изменения" : "Опубликовать"}</button>
        </form>`);
      const editor = dialog.querySelector("form");
      function showFormat() {
        for (const field of editor.querySelectorAll("[data-format]")) {
          const selected = field.dataset.format === editor.elements.format.value;
          field.hidden = !selected;
          field.querySelector("input,textarea").required = selected;
        }
      }
      editor.elements.format.addEventListener("change", showFormat);
      showFormat();
      formWire(editor, async data => {
        const format = data.get("format");
        const payload = {
          title: data.get("title"),
          format,
          ...(row ? {document_id: row.document_id, base_revision_id: row.id} : {}),
        };
        let response;
        if (format === "docx") {
          const upload = new FormData();
          for (const [key, value] of Object.entries(payload)) upload.append(key, value);
          upload.append("file", data.get("file"));
          response = await ctx.upload("content/knowledge/", upload);
        } else {
          if (format === "table") payload.table = data.get("table").trim().split(/\r?\n/).map(line => line.split("\t"));
          else payload.body = data.get("body");
          response = await ctx.request("content/knowledge/", payload);
        }
        if (!ctx.current() || !editor.isConnected || !dialog.open) return;
        dialog.close();
        form.reset();
        query = "";
        stopAnswer();
        await load();
        ctx.toast(row ? "Изменения сохранены" : "Материал опубликован");
        await show(response.revision.document_id);
      }, ctx);
    }

    async function show(id, revision) {
      const sequence = ++detailSequence;
      const response = await ctx.request(`content/knowledge/${id}/${revision ? `?revision=${revision}` : ""}`);
      if (!ctx.current() || sequence !== detailSequence) return;
      const row = response.revision;
      const dialog = ctx.modal(row.title, `
        <article class="knowledge-material stack">
          <p class="meta">${esc(formats[row.format])}${row.status === "pending" ? " · Ожидает решения" : ""}</p>
          ${row.table?.length ? `<div class="table-wrap"><table><tbody>${row.table.map(line =>
            `<tr>${line.map(cell => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` :
            `<div class="knowledge-text">${esc(row.body)}</div>`}
          <div class="actions">
            ${row.source ? button("Скачать Word", "download") : ""}
            ${owner && row.status === "approved" ? button("Изменить", "edit") + button("В корзину", "archive") : ""}
          </div>
          ${owner && row.status === "pending" ? `<form class="stack"><label>Решение<select name="action">
            <option value="approve">Опубликовать</option><option value="reject">Отклонить</option>
            </select></label><p class="error" role="alert"></p><button class="btn" type="submit">Подтвердить</button></form>` : ""}
          ${errorBox}
        </article>`);
      const article = dialog.querySelector("article");
      wire(article, "edit", () => edit(row), ctx);
      wire(article, "download", () => ctx.download(row.source.download_url, row.source.filename), ctx);
      wire(article, "archive", async () => {
        const confirmation = ctx.modal("Переместить материал в корзину", `
          <form class="stack"><p>${esc(row.title)}</p><p class="error" role="alert"></p>
            <button class="btn danger" type="submit">Переместить в корзину</button></form>`);
        const archive = confirmation.querySelector("form");
        formWire(archive, async () => {
          await ctx.request(`content/knowledge/${id}/archive/`, {});
          if (ctx.current() && archive.isConnected && confirmation.open) {
            confirmation.close();
            await load();
            ctx.toast("Материал перемещён в корзину");
          }
        }, ctx);
      }, ctx);
      const review = article.querySelector("form");
      formWire(review, async data => {
        await ctx.request(`content/knowledge/revisions/${row.id}/approve/`, {action: data.get("action")});
        if (ctx.current() && review.isConnected && dialog.open) {
          dialog.close();
          await load();
        }
      }, ctx);
    }

    async function ask(question) {
      if (!question) throw new Error("Введите вопрос к базе знаний.");
      const sequence = ++askSequence;
      answer.hidden = false;
      answer.textContent = "Отправляем вопрос…";
      try {
        const queued = await ctx.request("assistant/knowledge/ask", {question});
        if (!ctx.current() || sequence !== askSequence) return;
        if (queued.status === "unconfigured" || queued.error) {
          answer.textContent = queued.error || "Polza.ai не настроен. Поиск по материалам доступен.";
          return;
        }
        answer.textContent = "ИИ ищет ответ в материалах организации…";
        async function poll() {
          try {
            const result = await ctx.request(`assistant/chats/${queued.chat_id}`);
            if (!ctx.current() || sequence !== askSequence) return;
            const job = result.jobs?.find(item => item.id === queued.job_id);
            const response = result.items?.findLast(item => item.role === "assistant");
            if (response) {
              answer.innerHTML = `<h2>Ответ по базе знаний</h2><p class="wrap">${esc(response.content)}</p>`;
            } else if (job && ["failed", "unconfigured", "cancelled"].includes(job.status)) {
              answer.textContent = job.error || "Запрос не выполнен.";
            } else {
              askTimer = setTimeout(poll, 3000);
            }
          } catch (error) {
            if (ctx.current() && sequence === askSequence) answer.textContent = error.message;
          }
        }
        await poll();
      } catch (error) {
        if (ctx.current() && sequence === askSequence) answer.textContent = error.message;
      }
    }

    for (const control of ctx.body.querySelectorAll("[data-mode]")) {
      control.addEventListener("click", () => {
        mode = control.dataset.mode;
        stopAnswer();
        form.querySelector("[role=alert]").textContent = "";
        for (const option of ctx.body.querySelectorAll("[data-mode]")) option.setAttribute("aria-pressed", String(option === control));
        form.elements.q.placeholder = mode === "ai" ? "Например, как оформить заказ?" : "Название или слова из материала";
        form.querySelector("button").textContent = mode === "ai" ? "Задать вопрос" : "Найти";
        form.elements.q.focus();
      });
    }
    formWire(form, async data => {
      stopAnswer();
      const value = data.get("q").trim();
      if (mode === "ai") return ask(value);
      query = value;
      await load();
    }, ctx);
    wire(ctx.body, "add-knowledge", () => edit(), ctx);
    await load();
  };
  window.CRMContent={openContacts,openCalls,uploadAudio};
})();
