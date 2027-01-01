// ============================================================================
// HELPERS DE SECCIONES JERÁRQUICAS (3 NIVELES) E IMÁGENES EN STORAGE
// ============================================================================
function getLeySecciones(leyId) {
  return db.ley_secciones
    .filter(s => s.ley_id === leyId)
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre));
}

function getLeySeccionTree(leyId) {
  const all = getLeySecciones(leyId);
  return all.filter(s => s.nivel === 1).map(l1 => ({
    ...l1,
    children: all.filter(s => s.nivel === 2 && s.parent_id === l1.id).map(l2 => ({
      ...l2,
      children: all.filter(s => s.nivel === 3 && s.parent_id === l2.id)
    }))
  }));
}

function getSeccionDescendantIds(secId) {
  if (!secId) return [];
  const result = [secId];
  const children = db.ley_secciones.filter(s => s.parent_id === secId);
  children.forEach(ch => {
    result.push(...getSeccionDescendantIds(ch.id));
  });
  return result;
}

function getSeccionPath(secId) {
  if (!secId) return { l1Id: '', l2Id: '', l3Id: '', label: '' };
  const sec = db.ley_secciones.find(s => s.id === secId);
  if (!sec) return { l1Id: '', l2Id: '', l3Id: '', label: '' };

  if (sec.nivel === 3 && sec.parent_id) {
    const l2 = db.ley_secciones.find(s => s.id === sec.parent_id);
    const l1 = l2?.parent_id ? db.ley_secciones.find(s => s.id === l2.parent_id) : null;
    const parts = [l1?.nombre, l2?.nombre, sec.nombre].filter(Boolean);
    return { l1Id: l1?.id || '', l2Id: l2?.id || '', l3Id: sec.id, label: parts.join(' · ') };
  }
  if (sec.nivel === 2 && sec.parent_id) {
    const l1 = db.ley_secciones.find(s => s.id === sec.parent_id);
    const parts = [l1?.nombre, sec.nombre].filter(Boolean);
    return { l1Id: l1?.id || '', l2Id: sec.id, l3Id: '', label: parts.join(' · ') };
  }
  return { l1Id: sec.id, l2Id: '', l3Id: '', label: sec.nombre };
}

function renderSeccionSelectOptions(leyId, selectedId = '') {
  const tree = getLeySeccionTree(leyId);
  let html = '<option value="">Sin sección</option>';
  tree.forEach(l1 => {
    html += `<option value="${l1.id}" ${selectedId === l1.id ? 'selected' : ''}>${esc(l1.nombre)}</option>`;
    l1.children.forEach(l2 => {
      html += `<option value="${l2.id}" ${selectedId === l2.id ? 'selected' : ''}>&nbsp;&nbsp;↳ ${esc(l2.nombre)}</option>`;
      l2.children.forEach(l3 => {
        html += `<option value="${l3.id}" ${selectedId === l3.id ? 'selected' : ''}>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ ${esc(l3.nombre)}</option>`;
      });
    });
  });
  return html;
}

async function getSignedImageUrl(path) {
  if (!path) return '';
  if (signedUrlCache.has(path)) return signedUrlCache.get(path);
  const { data, error } = await sb.storage.from(STORAGE_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return '';
  signedUrlCache.set(path, data.signedUrl);
  return data.signedUrl;
}

// ============================================================================
// CUADRÍCULAS DE ARTÍCULOS (SOLO NÚMEROS) Y VINCULACIÓN EN "ESTUDIAR"
// ============================================================================
function renderArticleButtonsGrid(arts, clickFnName, extraArg, { unlinkMode = false, deleteMode = false } = {}) {
  const isDanger = unlinkMode || deleteMode;
  return `
    <div class="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
      ${arts.map(a => {
        const action = unlinkMode
          ? `unlinkSingleArticuloFromSubtema('${extraArg}', '${a.id}')`
          : deleteMode
            ? `confirmDeleteSingleArticle('${a.id}')`
            : `${clickFnName}('${a.id}', '${extraArg}')`;
        const title = unlinkMode
          ? `Clic para quitar artículo ${esc(a.numero)} de este subtema`
          : deleteMode
            ? `Clic para ELIMINAR artículo ${esc(a.numero)} de la biblioteca`
            : esc(a.titulo_articulo || 'Artículo ' + a.numero);
        return `
          <button onclick="${action}"
            class="relative py-2 px-1 rounded-xl border text-xs sm:text-sm font-semibold text-center transition hover:scale-105 ${
              isDanger
                ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-200 border-rose-300 dark:border-rose-700'
                : (STATE_META[a.estado] || STATE_META.sin_tocar).cell
            }"
            title="${title}">
            ${esc(a.numero)}
            ${isDanger ? `<span class="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] leading-none flex items-center justify-center shadow-xs">×</span>` : ''}
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function renderGroupedEstudiarArticles(leyId, arts, subtemaId, unlinkMode) {
  const tree = getLeySeccionTree(leyId);
  if (!tree.length) {
    return renderArticleButtonsGrid(arts, 'openArticleFromEstudiar', subtemaId, { unlinkMode });
  }

  const placed = new Set();
  let html = '';

  tree.forEach(l1 => {
    const l1Direct = arts.filter(a => a.seccion_id === l1.id);
    const l2Html = l1.children.map(l2 => {
      const l2Direct = arts.filter(a => a.seccion_id === l2.id);
      const l3Html = l2.children.map(l3 => {
        const l3Arts = arts.filter(a => a.seccion_id === l3.id);
        if (!l3Arts.length) return '';
        l3Arts.forEach(a => placed.add(a.id));
        return `
          <div class="mt-2.5 pl-3 border-l-2 border-slate-200/80 dark:border-slate-700/80">
            <div class="text-[11px] font-semibold text-slate-400 mb-1.5">${esc(l3.nombre)} (${l3Arts.length})</div>
            ${renderArticleButtonsGrid(l3Arts, 'openArticleFromEstudiar', subtemaId, { unlinkMode })}
          </div>
        `;
      }).join('');

      if (!l2Direct.length && !l3Html) return '';
      l2Direct.forEach(a => placed.add(a.id));
      return `
        <div class="mt-3 pl-3 border-l-2 border-slate-200 dark:border-slate-700">
          <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">${esc(l2.nombre)}</div>
          ${l2Direct.length ? renderArticleButtonsGrid(l2Direct, 'openArticleFromEstudiar', subtemaId, { unlinkMode }) : ''}
          ${l3Html}
        </div>
      `;
    }).join('');

    if (l1Direct.length || l2Html) {
      l1Direct.forEach(a => placed.add(a.id));
      html += `
        <div class="mt-4 first:mt-0">
          <div class="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">${esc(l1.nombre)}</div>
          ${l1Direct.length ? renderArticleButtonsGrid(l1Direct, 'openArticleFromEstudiar', subtemaId, { unlinkMode }) : ''}
          ${l2Html}
        </div>
      `;
    }
  });

  const rest = arts.filter(a => !placed.has(a.id));
  if (rest.length) {
    html += `
      <div class="${html ? 'mt-4 pt-3 border-t border-slate-100 dark:border-slate-800' : ''}">
        ${html ? `<div class="text-xs font-semibold text-slate-400 mb-2">Sin sección (${rest.length})</div>` : ''}
        ${renderArticleButtonsGrid(rest, 'openArticleFromEstudiar', subtemaId, { unlinkMode })}
      </div>
    `;
  }
  return html;
}

function openArticleFromEstudiar(articuloId, subtemaId) {
  const navContext = getSubtemaArticles(subtemaId).map(a => a.id);
  navigate('articulo', { articuloId, navContext, returnView: 'estudiar' });
}

async function unlinkSingleArticuloFromSubtema(subtemaId, articuloId) {
  const rel = db.subtema_articulos.find(sa => sa.subtema_id === subtemaId && sa.articulo_id === articuloId);
  if (!rel) return;
  try {
    await dbDelete('subtema_articulos', rel.id);
    const art = db.articulos.find(a => a.id === articuloId);
    showToast(`Artículo ${art ? art.numero : ''} quitado del subtema`, 'info');
    render();
  } catch (_) {}
}

function openAddLeyArticulosModal(subtemaId, preselectedLeyId = '') {
  const initLeyId = preselectedLeyId || db.leyes[0]?.id || '__new__';
  openModal('Vincular Ley y artículos', `
    <form onsubmit="saveAddLeyArticulos(event, '${subtemaId}')" class="space-y-4">
      <div>
        <label class="block text-xs font-semibold mb-1">Ley de tu biblioteca</label>
        <select id="add-art-ley-select" onchange="onChangeAddArtLey(this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
          ${db.leyes.map(l => `<option value="${l.id}" ${l.id === initLeyId ? 'selected' : ''}>${esc(l.nombre_corto || l.nombre)}</option>`).join('')}
          <option value="__new__" ${initLeyId === '__new__' ? 'selected' : ''}>+ Crear nueva ley ahora...</option>
        </select>
      </div>
      <div id="new-ley-inline" class="${initLeyId === '__new__' ? '' : 'hidden'} p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 space-y-2.5 border border-slate-200 dark:border-slate-700">
        <div class="text-xs font-bold">Nueva ley</div>
        <input id="new-ley-nombre" placeholder="Nombre completo" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        <input id="new-ley-corto" placeholder="Nombre corto (ej. Ley 39/2015)" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        <input id="new-ley-url" type="url" placeholder="URL del BOE (opcional)" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div id="add-art-sec-wrap" class="${initLeyId === '__new__' ? 'hidden' : ''}">
        <label class="block text-xs font-semibold mb-1">Vincular una sección entera (opcional)</label>
        <select id="add-art-sec-select" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"></select>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Y/o rangos de artículos</label>
        <input id="add-art-ranges" placeholder="Ej. 1-55  o  1, 14-29, 53" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        <p class="text-[11px] text-slate-400 mt-1">Los artículos que no existan aún se crearán automáticamente en tu Biblioteca.</p>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Vincular</button>
      </div>
    </form>
  `, 'max-w-lg');
  if (initLeyId !== '__new__') onChangeAddArtLey(initLeyId);
}

function onChangeAddArtLey(leyId) {
  const isNew = leyId === '__new__';
  document.getElementById('new-ley-inline').classList.toggle('hidden', !isNew);
  const secWrap = document.getElementById('add-art-sec-wrap');
  const secSel = document.getElementById('add-art-sec-select');
  if (!isNew && secSel) {
    const secs = getLeySecciones(leyId);
    secWrap.classList.toggle('hidden', secs.length === 0);
    secSel.innerHTML = `<option value="">— No seleccionar sección —</option>` +
      renderSeccionSelectOptions(leyId).replace('<option value="">Sin sección</option>', '');
  } else if (secWrap) {
    secWrap.classList.add('hidden');
  }
}

async function saveAddLeyArticulos(e, subtemaId) {
  e.preventDefault();
  let leyId = document.getElementById('add-art-ley-select').value;
  if (leyId === '__new__') {
    const nombre = document.getElementById('new-ley-nombre').value.trim();
    if (!nombre) { showToast('Escribe el nombre de la nueva ley', 'warn'); return; }
    const [created] = await dbInsert('leyes', {
      nombre,
      nombre_corto: document.getElementById('new-ley-corto').value.trim() || nombre,
      codigo_boe: null,
      url_boe: document.getElementById('new-ley-url').value.trim(),
      color: '#fbbf24'
    });
    leyId = created.id;
  }

  const selectedSecId = document.getElementById('add-art-sec-select')?.value || '';
  const nums = parseRangeInput(document.getElementById('add-art-ranges').value);
  if (!selectedSecId && !nums.length) {
    showToast('Selecciona una sección o introduce un rango de artículos', 'warn');
    return;
  }

  const targetArtIds = new Set();

  if (selectedSecId) {
    const validSecs = new Set(getSeccionDescendantIds(selectedSecId));
    db.articulos
      .filter(a => a.ley_id === leyId && validSecs.has(a.seccion_id))
      .forEach(a => targetArtIds.add(a.id));
  }

  if (nums.length) {
    const existingMap = new Map(db.articulos.filter(a => a.ley_id === leyId).map(a => [a.numero, a]));
    const toCreate = nums.filter(n => !existingMap.has(n)).map(n => ({
      ley_id: leyId, numero: n, numero_orden: parseArticleOrder(n), estado: 'sin_tocar'
    }));
    if (toCreate.length) {
      const createdArts = await dbInsert('articulos', toCreate);
      createdArts.forEach(a => existingMap.set(a.numero, a));
    }
    nums.forEach(n => {
      const a = existingMap.get(n);
      if (a) targetArtIds.add(a.id);
    });
  }

  const alreadyLinked = new Set(db.subtema_articulos.filter(sa => sa.subtema_id === subtemaId).map(sa => sa.articulo_id));
  const linksToCreate = [...targetArtIds]
    .filter(id => !alreadyLinked.has(id))
    .map(id => ({ subtema_id: subtemaId, articulo_id: id }));

  if (linksToCreate.length) {
    await dbInsert('subtema_articulos', linksToCreate);
    showToast(`${linksToCreate.length} artículo(s) vinculado(s)`, 'success');
  } else {
    showToast('No había artículos nuevos que vincular', 'info');
  }
  closeModal();
  render();
}

function confirmUnlinkLeyFromSubtema(subtemaId, leyId) {
  confirmDialog('Desvincular ley', 'Se quitarán los artículos de esta ley de este subtema (seguirán en tu Biblioteca).', async () => {
    const leyArtIds = new Set(db.articulos.filter(a => a.ley_id === leyId).map(a => a.id));
    const toRemove = db.subtema_articulos.filter(sa => sa.subtema_id === subtemaId && leyArtIds.has(sa.articulo_id));
    for (const sa of toRemove) await dbDelete('subtema_articulos', sa.id);
    ui.unlinkLeyId = null;
    showToast('Ley desvinculada del subtema', 'info');
    render();
  });
}

// ============================================================================
// FICHA DE ARTÍCULO (2 COLUMNAS, SIN UBICACIÓN NI VUELTAS, CON DESCARGA Y BORRADO)
// ============================================================================
function renderArticuloView(container) {
  const a = db.articulos.find(x => x.id === ui.currentArticuloId);
  if (!a) { navigate('leyes'); return; }
  const ley = db.leyes.find(l => l.id === a.ley_id) || { nombre: 'Ley' };

  const idx = ui.articleNavContext.indexOf(a.id);
  const hasPrev = idx > 0;
  const hasNext = idx >= 0 && idx < ui.articleNavContext.length - 1;

  const links = db.articulo_vinculos
    .filter(v => v.articulo_origen_id === a.id || v.articulo_destino_id === a.id)
    .map(v => {
      const otherId = v.articulo_origen_id === a.id ? v.articulo_destino_id : v.articulo_origen_id;
      const otherArt = db.articulos.find(x => x.id === otherId);
      const otherLey = otherArt ? db.leyes.find(l => l.id === otherArt.ley_id) : null;
      return { linkId: v.id, otherArt, otherLey };
    }).filter(x => x.otherArt);

  const artQuestions = db.preguntas_test.filter(q => q.articulo_id === a.id);
  const secPath = getSeccionPath(a.seccion_id);
  const hasImage = Boolean(a.imagen_path || a.imagen_url);
  const cachedStorageSrc = a.imagen_path ? (signedUrlCache.get(a.imagen_path) || '') : '';
  const immediateSrc = a.imagen_path ? cachedStorageSrc : (a.imagen_url || '');

  const backAction = ui.articleReturnView === 'ley_detalle'
    ? `navigate('ley_detalle', { leyId: '${a.ley_id}' })`
    : `navigate('estudiar', { subtemaId: '${ui.currentSubtemaId}' })`;

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <button onclick="editingOfficialText=false; ${backAction}" class="text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">← Volver</button>
      <div class="flex items-center gap-2">
        <button onclick="navigateArticleStep(-1)" ${!hasPrev ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-35 hover:bg-slate-100 dark:hover:bg-slate-800">← Anterior</button>
        <button onclick="navigateArticleStep(1)" ${!hasNext ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-35 hover:bg-slate-100 dark:hover:bg-slate-800">Siguiente →</button>
      </div>
    </div>

    <!-- Contexto + Estados -->
    <div class="mb-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 space-y-3">
      <div class="px-3.5 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm font-semibold text-emerald-950 dark:text-emerald-100 flex flex-wrap items-center gap-2">
        <span class="px-2.5 py-0.5 rounded-lg text-xs font-bold" style="${getLeyBadgeStyle(ley)}">${esc(ley.nombre_corto || ley.nombre)}</span>
        <span>${secPath.label ? esc(secPath.label) + ' — ' : ''}<strong>Artículo ${esc(a.numero)}</strong>${a.titulo_articulo ? ` · ${esc(a.titulo_articulo)}` : ''}</span>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-1.5">
          ${Object.entries(STATE_META).map(([k, v]) => `
            <button onclick="setArticuloEstado('${a.id}', '${k}')" class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
              a.estado === k ? 'ring-2 ring-slate-900 dark:ring-white ' + v.cell : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
            }">${v.label}</button>
          `).join('')}
        </div>
        <span class="text-xs text-slate-400">${a.ultimo_repaso ? 'Último repaso: ' + new Date(a.ultimo_repaso).toLocaleDateString('es-ES') : 'Sin repasar'}</span>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      <!-- IZQUIERDA -->
      <div class="space-y-6">
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
          <div class="px-4 py-2.5 bg-amber-400 text-slate-950 flex items-center justify-between">
            <span class="font-bold text-sm">Artículo ${esc(a.numero)}</span>
            <button onclick="editingOfficialText=!editingOfficialText; render()" class="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-950/10 hover:bg-slate-950/20">
              ${editingOfficialText ? 'Cancelar' : 'Editar'}
            </button>
          </div>
          <div class="p-5">
            ${editingOfficialText ? `
              <div class="space-y-2.5 mb-3">
                <div class="grid grid-cols-3 gap-2.5">
                  <div>
                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">Número</label>
                    <input id="art-num-inp" value="${esc(a.numero || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
                  </div>
                  <div class="col-span-2">
                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">Sección de la ley</label>
                    <select id="art-sec-sel" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                      ${renderSeccionSelectOptions(a.ley_id, a.seccion_id || '')}
                    </select>
                  </div>
                </div>
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500 mb-1">Título del artículo (rúbrica oficial, opcional)</label>
                  <input id="art-tit-inp" value="${esc(a.titulo_articulo || '')}" placeholder="Ej. Igualdad ante la ley" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
                </div>
                <textarea id="art-official-ta" rows="10" placeholder="Texto oficial del artículo..." class="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm leading-relaxed">${esc(a.texto_oficial || '')}</textarea>
              </div>
              <div class="flex items-center justify-between gap-2 pt-2">
                <button onclick="confirmDeleteSingleArticle('${a.id}', true)" class="text-xs font-semibold text-rose-600 hover:underline">Eliminar artículo</button>
                <button onclick="saveOfficialFields('${a.id}')" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">Guardar artículo</button>
              </div>
            ` : `
              <div class="text-sm leading-relaxed whitespace-pre-line text-slate-800 dark:text-slate-200">
                ${a.texto_oficial ? esc(a.texto_oficial) : '<span class="text-slate-400 italic">Sin texto oficial todavía. Pulsa "Editar" para pegarlo.</span>'}
              </div>
            `}
          </div>
        </div>

        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
          <div class="px-4 py-2.5 bg-amber-400 text-slate-950 flex items-center justify-between">
            <span class="font-bold text-sm">Vinculaciones con otros artículos</span>
            <button onclick="openLinkArticuloModal('${a.id}')" class="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-950/10 hover:bg-slate-950/20">+ Vincular</button>
          </div>
          <div class="p-4 space-y-2">
            ${links.length === 0 ? `<p class="text-xs text-slate-400 italic">Sin vinculaciones todavía.</p>` : links.map(lk => `
              <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <button onclick="editingOfficialText=false; navigate('articulo', { articuloId: '${lk.otherArt.id}' })" class="text-left text-xs sm:text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                  ${esc(lk.otherLey?.nombre_corto || lk.otherLey?.nombre || 'Ley')} — Artículo ${esc(lk.otherArt.numero)}
                </button>
                <button onclick="removeArticuloLink('${lk.linkId}')" class="text-slate-400 hover:text-rose-600 px-1.5 text-sm">×</button>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <!-- DERECHA -->
      <div class="space-y-6">
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
          <div class="px-4 py-2.5 bg-amber-400 text-slate-950 flex items-center justify-between">
            <span class="font-bold text-sm">Explicación</span>
            <span id="explicacion-save-badge" class="text-[11px] font-semibold opacity-80">Cmd/Ctrl+S para guardar</span>
          </div>
          <div class="p-4">
            <textarea id="art-explicacion-ta" rows="10"
              oninput="document.getElementById('explicacion-save-badge').textContent='Sin guardar...'"
              placeholder="Escribe aquí tu explicación con tus palabras, trucos o trampas de examen..."
              class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 text-sm leading-relaxed focus:ring-2 focus:ring-blue-500 outline-none">${esc(a.explicacion || '')}</textarea>
            <div class="flex justify-end mt-2">
              <button onclick="saveExplicacion('${a.id}')" class="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">Guardar</button>
            </div>
          </div>
        </div>

        <!-- Imagen / Esquema (Supabase Storage + Descarga + Enlace externo) -->
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-xs space-y-3">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-sm">Imagen / Esquema</span>
            ${hasImage ? `
              <div class="flex items-center gap-3">
                <button onclick="downloadArticuloImage('${a.id}')" class="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">⬇ Descargar</button>
                <button onclick="clearArticuloImage('${a.id}')" class="text-xs font-semibold text-rose-600 hover:underline">Borrar imagen</button>
              </div>
            ` : ''}
          </div>
          <div id="art-image-display-wrap">
            ${immediateSrc ? `
              <div class="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-zoom-in bg-slate-100 dark:bg-slate-800" onclick="openLightbox('${esc(immediateSrc)}')">
                <img src="${esc(immediateSrc)}" alt="Esquema" class="w-full max-h-72 object-contain mx-auto" />
              </div>
            ` : (a.imagen_path ? `<div class="py-6 text-center text-xs text-slate-400">Cargando imagen privada...</div>` : '')}
          </div>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="art-img-url" type="url" placeholder="Pegar enlace externo de imagen..." class="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
            <button onclick="saveArticuloImageUrl('${a.id}')" class="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-semibold">Usar enlace</button>
          </div>
          <label class="block text-center py-2.5 px-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 cursor-pointer text-xs font-semibold text-slate-600 dark:text-slate-300">
            📷 Subir imagen privada (comprimida automáticamente ≤ 1400px)
            <input type="file" accept="image/*" class="hidden" onchange="compressAndSaveArticuloImage(event, '${a.id}')" />
          </label>
        </div>

        <!-- Preguntas de Test de este artículo -->
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="font-bold text-sm">Preguntas de Test de este artículo</div>
            <div class="text-xs text-slate-500">${artQuestions.length} pregunta(s) vinculada(s)</div>
          </div>
          <div class="flex gap-2">
            ${artQuestions.length > 0 ? `
              <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${a.ley_id}', articuloId: '${a.id}' })" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Practicar</button>
            ` : ''}
            <button onclick="openQuestionModal(null, { leyId: '${a.ley_id}', seccionId: '${a.seccion_id || ''}', articuloId: '${a.id}' })" class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold">+ Añadir pregunta</button>
          </div>
        </div>
      </div>
    </div>
  `;

  if (a.imagen_path && !cachedStorageSrc) {
    getSignedImageUrl(a.imagen_path).then(url => {
      if (!url || ui.view !== 'articulo' || ui.currentArticuloId !== a.id) return;
      const wrap = document.getElementById('art-image-display-wrap');
      if (wrap) {
        wrap.innerHTML = `
          <div class="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-zoom-in bg-slate-100 dark:bg-slate-800" onclick="openLightbox('${esc(url)}')">
            <img src="${esc(url)}" alt="Esquema" class="w-full max-h-72 object-contain mx-auto" />
          </div>
        `;
      }
    });
  }
}

function navigateArticleStep(delta) {
  const idx = ui.articleNavContext.indexOf(ui.currentArticuloId);
  const nextIdx = idx + delta;
  if (nextIdx >= 0 && nextIdx < ui.articleNavContext.length) {
    editingOfficialText = false;
    navigate('articulo', { articuloId: ui.articleNavContext[nextIdx] });
  }
}

async function setArticuloEstado(artId, estado) {
  try {
    await dbUpdate('articulos', artId, { estado, ultimo_repaso: new Date().toISOString(), updated_at: new Date().toISOString() });
    render();
  } catch (_) {}
}

async function saveOfficialFields(artId) {
  const numVal = document.getElementById('art-num-inp')?.value.trim();
  if (!numVal) { showToast('El número de artículo es obligatorio', 'warn'); return; }
  try {
    await dbUpdate('articulos', artId, {
      numero: numVal,
      numero_orden: parseArticleOrder(numVal),
      seccion_id: document.getElementById('art-sec-sel')?.value || null,
      titulo_articulo: document.getElementById('art-tit-inp').value.trim(),
      texto_oficial: document.getElementById('art-official-ta').value,
      updated_at: new Date().toISOString()
    });
    editingOfficialText = false;
    showToast('Artículo guardado', 'success');
    render();
  } catch (_) {}
}

async function saveExplicacion(artId) {
  const ta = document.getElementById('art-explicacion-ta');
  if (!ta) return;
  try {
    await dbUpdate('articulos', artId, { explicacion: ta.value, updated_at: new Date().toISOString() });
    const badge = document.getElementById('explicacion-save-badge');
    if (badge) badge.textContent = 'Guardado ✓';
    showToast('Explicación guardada', 'success');
  } catch (_) {}
}

async function saveArticuloImageUrl(artId) {
  const url = document.getElementById('art-img-url').value.trim();
  if (!url) return;
  const a = db.articulos.find(x => x.id === artId);
  try {
    if (a?.imagen_path) {
      await sb.storage.from(STORAGE_BUCKET).remove([a.imagen_path]);
      signedUrlCache.delete(a.imagen_path);
    }
    await dbUpdate('articulos', artId, { imagen_url: url, imagen_path: '' });
    showToast('Imagen guardada', 'success');
    render();
  } catch (_) {}
}

async function clearArticuloImage(artId) {
  const a = db.articulos.find(x => x.id === artId);
  try {
    if (a?.imagen_path) {
      await sb.storage.from(STORAGE_BUCKET).remove([a.imagen_path]);
      signedUrlCache.delete(a.imagen_path);
    }
    await dbUpdate('articulos', artId, { imagen_url: '', imagen_path: '' });
    showToast('Imagen borrada', 'info');
    render();
  } catch (_) {}
}

async function downloadArticuloImage(artId) {
  const a = db.articulos.find(x => x.id === artId);
  if (!a) return;
  const ley = db.leyes.find(l => l.id === a.ley_id);
  const safeLey = (ley?.nombre_corto || 'Ley').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeNum = String(a.numero || '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const filename = `${safeLey}_Art_${safeNum}.jpg`;

  try {
    if (a.imagen_path) {
      showToast('Preparando descarga...', 'info');
      const { data, error } = await sb.storage.from(STORAGE_BUCKET).download(a.imagen_path);
      if (error) throw error;
      const objUrl = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = objUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
      return;
    }

    if (a.imagen_url) {
      if (a.imagen_url.startsWith('data:')) {
        const link = document.createElement('a');
        link.href = a.imagen_url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
      }
      try {
        const resp = await fetch(a.imagen_url);
        if (!resp.ok) throw new Error('fetch failed');
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
      } catch (_) {
        window.open(a.imagen_url, '_blank', 'noopener');
        showToast('Abierta en pestaña nueva para guardar', 'info');
      }
    }
  } catch (err) {
    showToast('No se pudo descargar la imagen: ' + (err.message || err), 'error');
  }
}

function compressAndSaveArticuloImage(e, artId) {
  const file = e.target.files[0];
  if (!file) return;
  const a = db.articulos.find(x => x.id === artId);
  if (!a) return;

  showToast('Comprimiendo y subiendo imagen...', 'info');
  const reader = new FileReader();
  reader.onload = ev => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      let w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
        else { w = Math.round(w * maxDim / h); h = maxDim; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      canvas.toBlob(async blob => {
        if (!blob) { showToast('No se pudo comprimir la imagen', 'error'); return; }
        try {
          if (a.imagen_path) {
            await sb.storage.from(STORAGE_BUCKET).remove([a.imagen_path]);
            signedUrlCache.delete(a.imagen_path);
          }
          const path = `${a.ley_id}/${a.id}_${Date.now()}.jpg`;
          const { error: upErr } = await sb.storage
            .from(STORAGE_BUCKET)
            .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
          if (upErr) {
            showToast('Error subiendo imagen: ' + upErr.message, 'error');
            return;
          }
          await dbUpdate('articulos', artId, { imagen_path: path, imagen_url: '' });
          await getSignedImageUrl(path);
          showToast('Imagen privada guardada', 'success');
          render();
        } catch (_) {}
      }, 'image/jpeg', 0.78);
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

function confirmDeleteSingleArticle(artId, returnAfter = false) {
  const a = db.articulos.find(x => x.id === artId);
  if (!a) return;
  const leyId = a.ley_id;
  confirmDialog(
    `Eliminar Artículo ${a.numero}`,
    'Se eliminará este artículo de la Biblioteca de Leyes y se desvinculará de todos los subtemas. Las preguntas de test vinculadas seguirán existiendo sin artículo asignado.',
    async () => {
      try {
        if (a.imagen_path) {
          await sb.storage.from(STORAGE_BUCKET).remove([a.imagen_path]);
          signedUrlCache.delete(a.imagen_path);
        }
        await dbDelete('articulos', artId);
        editingOfficialText = false;
        showToast(`Artículo ${a.numero} eliminado`, 'info');
        if (returnAfter) {
          if (ui.articleReturnView === 'estudiar' && ui.currentSubtemaId) {
            navigate('estudiar', { subtemaId: ui.currentSubtemaId });
          } else {
            navigate('ley_detalle', { leyId });
          }
        } else {
          render();
        }
      } catch (_) {}
    }
  );
}

function openLightbox(src) {
  document.getElementById('lightbox-root').innerHTML = `
    <div class="fixed inset-0 z-[130] bg-black/85 flex items-center justify-center p-4 cursor-zoom-out" onclick="document.getElementById('lightbox-root').innerHTML=''">
      <img src="${src}" class="max-w-full max-h-[92vh] rounded-2xl shadow-2xl" />
    </div>
  `;
}

function openLinkArticuloModal(artId) {
  const firstLeyId = db.leyes[0]?.id || '';
  openModal('Vincular con otro artículo', `
    <form onsubmit="saveArticuloLink(event, '${artId}')" class="space-y-4">
      <div>
        <label class="block text-xs font-semibold mb-1">Ley</label>
        <select id="link-ley-sel" onchange="populateLinkArticles(this.value, '${artId}')" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
          ${db.leyes.map(l => `<option value="${l.id}">${esc(l.nombre_corto || l.nombre)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Artículo</label>
        <select id="link-art-sel" required class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"></select>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Vincular</button>
      </div>
    </form>
  `, 'max-w-md');
  if (firstLeyId) populateLinkArticles(firstLeyId, artId);
}

function populateLinkArticles(leyId, excludeArtId) {
  const sel = document.getElementById('link-art-sel');
  const arts = db.articulos.filter(a => a.ley_id === leyId && a.id !== excludeArtId).sort((a, b) => a.numero_orden - b.numero_orden);
  sel.innerHTML = arts.length
    ? arts.map(a => `<option value="${a.id}">Artículo ${esc(a.numero)}${a.titulo_articulo ? ' · ' + esc(a.titulo_articulo) : ''}</option>`).join('')
    : '<option value="">Sin artículos en esta ley</option>';
}

async function saveArticuloLink(e, origenId) {
  e.preventDefault();
  const destinoId = document.getElementById('link-art-sel').value;
  if (!destinoId) return;
  const exists = db.articulo_vinculos.some(v =>
    (v.articulo_origen_id === origenId && v.articulo_destino_id === destinoId) ||
    (v.articulo_origen_id === destinoId && v.articulo_destino_id === origenId)
  );
  if (exists) { showToast('Ya estaban vinculados', 'info'); closeModal(); return; }
  await dbInsert('articulo_vinculos', { articulo_origen_id: origenId, articulo_destino_id: destinoId });
  closeModal();
  showToast('Vinculación creada', 'success');
  render();
}

async function removeArticuloLink(linkId) {
  await dbDelete('articulo_vinculos', linkId);
  render();
}

function openArticleQuickModal(articuloId) {
  const a = db.articulos.find(x => x.id === articuloId);
  if (!a) return;
  const ley = db.leyes.find(l => l.id === a.ley_id);
  const secLoc = getSeccionPath(a.seccion_id).label || '';
  openModal(`${esc(ley?.nombre_corto || ley?.nombre || 'Ley')} — Artículo ${esc(a.numero)}`, `
    <div class="space-y-4 text-sm">
      ${secLoc ? `<div class="text-xs font-semibold text-emerald-700 dark:text-emerald-300">${esc(secLoc)}</div>` : ''}
      <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 whitespace-pre-line leading-relaxed">
        ${a.texto_oficial ? esc(a.texto_oficial) : '<span class="text-slate-400 italic">Sin texto oficial cargado.</span>'}
      </div>
      ${a.explicacion ? `
        <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
          <div class="text-xs font-bold text-amber-800 dark:text-amber-300 mb-1">Tu explicación:</div>
          <div class="whitespace-pre-line text-xs">${esc(a.explicacion)}</div>
        </div>
      ` : ''}
    </div>
  `, 'max-w-2xl');
}

// ============================================================================
// BIBLIOTECA CENTRAL DE LEYES (COLORES + 3 NIVELES COLAPSABLES + BORRAR ART.)
// ============================================================================
const LEY_COLOR_PRESETS = ['#fbbf24', '#3b82f6', '#10b981', '#ef4444', '#8b5cf6', '#f97316', '#ec4899', '#14b8a6', '#64748b'];

function renderLeyesView(container) {
  container.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Biblioteca Central de Leyes</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">Cada artículo vive una sola vez y se comparte entre todas tus oposiciones</p>
      </div>
      <button onclick="openLeyModal()" class="px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold shrink-0">+ Nueva ley</button>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      ${db.leyes.length === 0 ? `<div class="col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center text-sm text-slate-500">Aún no hay leyes en tu biblioteca.</div>` : db.leyes.map(l => {
        const arts = db.articulos.filter(a => a.ley_id === l.id);
        const total = arts.length || 1;
        const dom = arts.filter(a => a.estado === 'dominado').length;
        const res = arts.filter(a => a.estado === 'resumido').length;
        const lei = arts.filter(a => a.estado === 'leido').length;
        return `
          <div onclick="navigate('ley_detalle', { leyId: '${l.id}' })" class="cursor-pointer bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 hover:shadow-md transition">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="px-2.5 py-1 rounded-xl font-bold text-xs" style="${getLeyBadgeStyle(l)}">${esc(l.nombre_corto || l.nombre)}</span>
                <h2 class="font-bold text-base mt-2">${esc(l.nombre)}</h2>
                ${l.codigo_boe ? `<p class="text-xs text-slate-400 mt-0.5">${esc(l.codigo_boe)}</p>` : ''}
              </div>
              <span class="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 shrink-0">${arts.length} arts.</span>
            </div>
            <div class="mt-4">
              <div class="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div class="bg-emerald-500 h-full" style="width:${(dom/total)*100}%"></div>
                <div class="bg-blue-500 h-full" style="width:${(res/total)*100}%"></div>
                <div class="bg-amber-400 h-full" style="width:${(lei/total)*100}%"></div>
              </div>
              <div class="text-[11px] text-slate-500 mt-1.5">${dom} dominados · ${res} resumidos · ${lei} leídos</div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function openLeyModal(leyId = null) {
  const l = leyId ? db.leyes.find(x => x.id === leyId) : {};
  const curColor = l.color || '#fbbf24';
  openModal(leyId ? 'Editar ley' : 'Nueva ley', `
    <form onsubmit="saveLeyForm(event, '${leyId || ''}')" class="space-y-3">
      <div>
        <label class="block text-xs font-semibold mb-1">Nombre completo *</label>
        <input name="nombre" required value="${esc(l.nombre || '')}" placeholder="Ej. Constitución Española de 1978" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-semibold mb-1">Nombre corto</label>
          <input name="nombre_corto" value="${esc(l.nombre_corto || '')}" placeholder="Ej. Constitución" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-semibold mb-1">Código BOE</label>
          <input name="codigo_boe" value="${esc(l.codigo_boe || '')}" placeholder="BOE-A-1978-31229" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Color de etiqueta</label>
        <div class="flex flex-wrap items-center gap-2">
          <input id="ley-color-picker" name="color" type="color" value="${esc(curColor)}" class="w-11 h-9 p-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer" />
          ${LEY_COLOR_PRESETS.map(hex => `
            <button type="button" onclick="document.getElementById('ley-color-picker').value='${hex}'" class="w-6 h-6 rounded-full border border-black/15 hover:scale-110 transition" style="background:${hex};" title="${hex}"></button>
          `).join('')}
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">URL del BOE</label>
        <input name="url_boe" type="url" value="${esc(l.url_boe || '')}" placeholder="https://www.boe.es/..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div class="flex justify-between pt-2">
        ${leyId ? `<button type="button" onclick="confirmDeleteLey('${leyId}')" class="text-xs font-semibold text-rose-600 hover:underline">Eliminar ley</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
        </div>
      </div>
    </form>
  `, 'max-w-lg');
}

async function saveLeyForm(e, leyId) {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.codigo_boe = payload.codigo_boe.trim() ? payload.codigo_boe.trim() : null;
  if (!payload.nombre_corto.trim()) payload.nombre_corto = payload.nombre;
  payload.color = payload.color || '#fbbf24';
  try {
    if (leyId) await dbUpdate('leyes', leyId, payload);
    else await dbInsert('leyes', payload);
    closeModal();
    showToast('Ley guardada', 'success');
    render();
  } catch (_) {}
}

function confirmDeleteLey(leyId) {
  confirmDialog('Eliminar ley', 'Se borrará esta ley y todos sus artículos.', async () => {
    await dbDelete('leyes', leyId);
    closeModal();
    navigate('leyes');
  });
}

function toggleSeccionCollapse(secId) {
  ui.collapsedSections[secId] = !ui.collapsedSections[secId];
  render();
}

function toggleAllSeccionesCollapse(leyId, collapse) {
  getLeySecciones(leyId).forEach(s => {
    ui.collapsedSections[s.id] = collapse;
  });
  render();
}

function renderLeyDetailView(container) {
  const l = db.leyes.find(x => x.id === ui.currentLeyId);
  if (!l) { navigate('leyes'); return; }
  const arts = db.articulos.filter(a => a.ley_id === l.id).sort((a, b) => a.numero_orden - b.numero_orden);
  const allSecs = getLeySecciones(l.id);
  const tree = getLeySeccionTree(l.id);
  const validSecIds = new Set(allSecs.map(s => s.id));
  const ungrouped = arts.filter(a => !a.seccion_id || !validSecIds.has(a.seccion_id));
  const allCollapsed = allSecs.length > 0 && allSecs.every(s => Boolean(ui.collapsedSections[s.id]));
  const delMode = ui.deleteArtMode;

  const countArtsInSubtree = (secId) => {
    const valid = new Set(getSeccionDescendantIds(secId));
    return arts.filter(a => valid.has(a.seccion_id)).length;
  };

  container.innerHTML = `
    <div class="mb-4 flex items-center justify-between gap-2">
      <button onclick="navigate('leyes')" class="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">← Volver a Leyes</button>
      <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${l.id}' })" class="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Test de esta ley</button>
    </div>

    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        <span class="px-3 py-1 rounded-xl font-bold text-xs" style="${getLeyBadgeStyle(l)}">${esc(l.nombre_corto || l.nombre)}</span>
        <h1 class="text-xl font-bold mt-2">${esc(l.nombre)}</h1>
        ${l.url_boe ? `<a href="${esc(l.url_boe)}" target="_blank" rel="noopener" class="text-xs text-blue-600 dark:text-blue-400 hover:underline">Abrir en el BOE ↗</a>` : ''}
      </div>
      <div class="flex flex-wrap gap-2">
        <button onclick="openSeccionModal('${l.id}', 1)" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">+ Sección Nivel 1</button>
        <button onclick="openSingleArticleModal('${l.id}')" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">+ Añadir artículo</button>
        <button onclick="openCreateRangeInLeyModal('${l.id}')" class="px-3 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">Crear rango rápido</button>
        <button onclick="openBulkBoePasteModal('${l.id}')" class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Volcado rápido</button>
        ${tree.length && arts.length ? `<button onclick="openMoveArticlesToSeccionModal('${l.id}')" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">Asignar a sección</button>` : ''}
        ${arts.length ? `
          <button onclick="ui.deleteArtMode=!ui.deleteArtMode; render()" class="px-3 py-2 rounded-xl text-xs font-semibold border transition ${
            delMode
              ? 'bg-rose-600 text-white border-rose-600'
              : 'border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          }">
            ${delMode ? 'Terminar borrado' : 'Borrar art.'}
          </button>
        ` : ''}
        <button onclick="openLeyModal('${l.id}')" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">Editar</button>
      </div>
    </div>

    ${delMode ? `
      <div class="mb-4 px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200 font-medium">
        Modo borrado activo: pulsa cualquier número para eliminar ese artículo de la Biblioteca (te pedirá confirmación).
      </div>
    ` : ''}

    ${allSecs.length ? `
      <div class="flex justify-end mb-3">
        <button onclick="toggleAllSeccionesCollapse('${l.id}', ${!allCollapsed})" class="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white underline">
          ${allCollapsed ? 'Desplegar todas las secciones' : 'Plegar todas las secciones'}
        </button>
      </div>
    ` : ''}

    ${tree.map(l1 => {
      const l1Collapsed = Boolean(ui.collapsedSections[l1.id]);
      const l1Arts = arts.filter(a => a.seccion_id === l1.id);
      const l1Total = countArtsInSubtree(l1.id);
      return `
        <div class="mb-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 shadow-xs">
          <div class="flex flex-wrap items-center justify-between gap-2 ${l1Collapsed ? '' : 'pb-3 mb-3 border-b border-slate-100 dark:border-slate-800'}">
            <button onclick="toggleSeccionCollapse('${l1.id}')" class="flex items-center gap-2.5 text-left min-w-0 flex-1">
              <span class="text-slate-400 text-xs transition-transform ${l1Collapsed ? '' : 'rotate-90'}">▶</span>
              <h2 class="font-bold text-sm sm:text-base truncate">${esc(l1.nombre)}</h2>
              <span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">${l1Total}</span>
            </button>
            <div class="flex flex-wrap items-center gap-2 text-xs shrink-0">
              <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${l.id}', secL1Id: '${l1.id}' })" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white font-semibold transition">Test</button>
              <button onclick="openSeccionModal('${l.id}', 2, '${l1.id}')" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold">+ Nivel 2</button>
              <button onclick="openSeccionModal('${l.id}', 1, null, '${l1.id}')" class="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Editar</button>
              <button onclick="confirmDeleteSeccion('${l1.id}')" class="text-slate-400 hover:text-rose-600">Borrar</button>
            </div>
          </div>

          ${!l1Collapsed ? `
            ${l1Arts.length ? renderArticleButtonsGrid(l1Arts, 'openArticleFromLey', l.id, { deleteMode: delMode }) : (!l1.children.length ? `<p class="text-xs text-slate-400">Sin artículos asignados todavía.</p>` : '')}
            ${l1.children.map(l2 => {
              const l2Collapsed = Boolean(ui.collapsedSections[l2.id]);
              const l2Arts = arts.filter(a => a.seccion_id === l2.id);
              const l2Total = countArtsInSubtree(l2.id);
              return `
                <div class="mt-4 pl-3.5 border-l-2 border-slate-200 dark:border-slate-700">
                  <div class="flex flex-wrap items-center justify-between gap-2 ${l2Collapsed ? '' : 'mb-2.5'}">
                    <button onclick="toggleSeccionCollapse('${l2.id}')" class="flex items-center gap-2 text-left min-w-0 flex-1">
                      <span class="text-slate-400 text-[10px] transition-transform ${l2Collapsed ? '' : 'rotate-90'}">▶</span>
                      <span class="font-semibold text-xs sm:text-sm text-slate-700 dark:text-slate-200 truncate">${esc(l2.nombre)}</span>
                      <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">${l2Total}</span>
                    </button>
                    <div class="flex flex-wrap items-center gap-2 text-[11px] shrink-0">
                      <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${l.id}', secL1Id: '${l1.id}', secL2Id: '${l2.id}' })" class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white font-semibold transition">Test</button>
                      <button onclick="openSeccionModal('${l.id}', 3, '${l2.id}')" class="px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold">+ Nivel 3</button>
                      <button onclick="openSeccionModal('${l.id}', 2, '${l1.id}', '${l2.id}')" class="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Editar</button>
                      <button onclick="confirmDeleteSeccion('${l2.id}')" class="text-slate-400 hover:text-rose-600">Borrar</button>
                    </div>
                  </div>

                  ${!l2Collapsed ? `
                    ${l2Arts.length ? renderArticleButtonsGrid(l2Arts, 'openArticleFromLey', l.id, { deleteMode: delMode }) : (!l2.children.length ? `<p class="text-xs text-slate-400">Sin artículos asignados.</p>` : '')}
                    ${l2.children.map(l3 => {
                      const l3Collapsed = Boolean(ui.collapsedSections[l3.id]);
                      const l3Arts = arts.filter(a => a.seccion_id === l3.id);
                      return `
                        <div class="mt-3 pl-3.5 border-l-2 border-slate-200/70 dark:border-slate-700/70">
                          <div class="flex flex-wrap items-center justify-between gap-2 ${l3Collapsed ? '' : 'mb-2'}">
                            <button onclick="toggleSeccionCollapse('${l3.id}')" class="flex items-center gap-2 text-left min-w-0 flex-1">
                              <span class="text-slate-400 text-[10px] transition-transform ${l3Collapsed ? '' : 'rotate-90'}">▶</span>
                              <span class="font-medium text-xs text-slate-600 dark:text-slate-300 truncate">${esc(l3.nombre)}</span>
                              <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">${l3Arts.length}</span>
                            </button>
                            <div class="flex items-center gap-2 text-[11px] shrink-0">
                              <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${l.id}', secL1Id: '${l1.id}', secL2Id: '${l2.id}', secL3Id: '${l3.id}' })" class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white font-semibold transition">Test</button>
                              <button onclick="openSeccionModal('${l.id}', 3, '${l2.id}', '${l3.id}')" class="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Editar</button>
                              <button onclick="confirmDeleteSeccion('${l3.id}')" class="text-slate-400 hover:text-rose-600">Borrar</button>
                            </div>
                          </div>
                          ${!l3Collapsed ? (l3Arts.length ? renderArticleButtonsGrid(l3Arts, 'openArticleFromLey', l.id, { deleteMode: delMode }) : `<p class="text-[11px] text-slate-400">Sin artículos asignados.</p>`) : ''}
                        </div>
                      `;
                    }).join('')}
                  ` : ''}
                </div>
              `;
            }).join('')}
          ` : ''}
        </div>
      `;
    }).join('')}

    ${(!tree.length || ungrouped.length > 0) ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5">
        <div class="text-xs font-semibold text-slate-500 mb-3">${tree.length ? `Sin sección (${ungrouped.length})` : `Artículos (${arts.length})`}:</div>
        ${ungrouped.length === 0 ? `<p class="text-sm text-slate-400">Sin artículos aún.</p>` : renderArticleButtonsGrid(ungrouped, 'openArticleFromLey', l.id, { deleteMode: delMode })}
      </div>
    ` : ''}
  `;
}

function openSeccionModal(leyId, nivel, parentId = null, secId = null) {
  const sec = secId ? db.ley_secciones.find(s => s.id === secId) : null;
  const allSecs = getLeySecciones(leyId);
  const parents = nivel === 2
    ? allSecs.filter(s => s.nivel === 1)
    : nivel === 3
      ? allSecs.filter(s => s.nivel === 2)
      : [];
  const effectiveParent = sec ? sec.parent_id : parentId;
  const siblings = allSecs.filter(s => s.nivel === nivel && (s.parent_id || null) === (effectiveParent || null));

  const placeholders = {
    1: 'Ej. Título I · Derechos y deberes',
    2: 'Ej. Capítulo II · Derechos y libertades',
    3: 'Ej. Sección 1ª · Derechos fundamentales'
  };

  openModal(sec ? `Editar sección Nivel ${nivel}` : `Nueva sección Nivel ${nivel}`, `
    <form onsubmit="saveSeccionForm(event, '${leyId}', ${nivel}, '${parentId || ''}', '${secId || ''}')" class="space-y-3">
      <div>
        <label class="block text-xs font-semibold mb-1">Nombre *</label>
        <input name="nombre" required value="${esc(sec?.nombre || '')}" placeholder="${placeholders[nivel] || ''}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      ${nivel > 1 ? `
        <div>
          <label class="block text-xs font-semibold mb-1">Dentro de (Nivel ${nivel - 1})</label>
          <select name="parent_id" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
            ${parents.map(p => {
              let lbl = p.nombre;
              if (nivel === 3 && p.parent_id) {
                const gp = allSecs.find(x => x.id === p.parent_id);
                if (gp) lbl = `${gp.nombre} › ${p.nombre}`;
              }
              return `<option value="${p.id}" ${effectiveParent === p.id ? 'selected' : ''}>${esc(lbl)}</option>`;
            }).join('')}
          </select>
        </div>
      ` : ''}
      <div>
        <label class="block text-xs font-semibold mb-1">Orden</label>
        <input name="orden" type="number" value="${esc(sec?.orden ?? (siblings.length + 1))}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
      </div>
    </form>
  `, 'max-w-md');
}

async function saveSeccionForm(e, leyId, nivel, parentId, secId) {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const payload = {
    ley_id: leyId,
    nivel,
    parent_id: nivel > 1 ? (fd.parent_id || parentId || null) : null,
    nombre: fd.nombre.trim(),
    orden: parseInt(fd.orden, 10) || 0
  };
  try {
    if (secId) await dbUpdate('ley_secciones', secId, payload);
    else await dbInsert('ley_secciones', payload);
    closeModal();
    showToast('Sección guardada', 'success');
    render();
  } catch (_) {}
}

function confirmDeleteSeccion(secId) {
  confirmDialog('Borrar sección', '¿Eliminar esta sección y sus subsecciones? Sus artículos pasarán a "Sin sección" y NO se borrarán.', async () => {
    await dbDelete('ley_secciones', secId);
    showToast('Sección eliminada', 'info');
    render();
  });
}

function openMoveArticlesToSeccionModal(leyId) {
  openModal('Asignar artículos a una sección', `
    <form onsubmit="saveMoveArticlesToSeccion(event, '${leyId}')" class="space-y-4">
      <div>
        <label class="block text-xs font-semibold mb-1">Rango o lista de artículos *</label>
        <input id="move-sec-range" required placeholder="Ej. 1-9  o  14-29, 53" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Sección destino</label>
        <select id="move-sec-target" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
          ${renderSeccionSelectOptions(leyId)}
        </select>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Asignar</button>
      </div>
    </form>
  `, 'max-w-md');
}

async function saveMoveArticlesToSeccion(e, leyId) {
  e.preventDefault();
  const nums = new Set(parseRangeInput(document.getElementById('move-sec-range').value).map(n => n.toLowerCase()));
  const targetSecId = document.getElementById('move-sec-target').value || null;
  const matches = db.articulos.filter(a => a.ley_id === leyId && nums.has(String(a.numero).toLowerCase()));
  if (!matches.length) { showToast('No se encontraron esos artículos en esta ley', 'warn'); return; }
  const { error } = await sb.from('articulos').update({ seccion_id: targetSecId }).in('id', matches.map(a => a.id)).select();
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  matches.forEach(a => { a.seccion_id = targetSecId; });
  closeModal();
  showToast(`${matches.length} artículo(s) actualizado(s)`, 'success');
  render();
}

function openArticleFromLey(articuloId, leyId) {
  const navContext = db.articulos.filter(a => a.ley_id === leyId).sort((a, b) => a.numero_orden - b.numero_orden).map(a => a.id);
  navigate('articulo', { articuloId, navContext, returnView: 'ley_detalle' });
}

function openSingleArticleModal(leyId) {
  const hasSecs = getLeySecciones(leyId).length > 0;
  openModal('Añadir artículo', `
    <form onsubmit="saveSingleArticle(event, '${leyId}')" class="space-y-3">
      <div class="grid grid-cols-3 gap-3">
        <div>
          <label class="block text-xs font-semibold mb-1">Número *</label>
          <input name="numero" required placeholder="Ej. 14 o 10 bis" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
        <div class="col-span-2">
          <label class="block text-xs font-semibold mb-1">${hasSecs ? 'Sección' : 'Título del artículo (opcional)'}</label>
          ${hasSecs
            ? `<select name="seccion_id" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">${renderSeccionSelectOptions(leyId)}</select>`
            : `<input name="titulo_articulo" placeholder="Ej. Igualdad ante la ley" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />`}
        </div>
      </div>
      ${hasSecs ? `
        <div>
          <label class="block text-xs font-semibold mb-1">Título del artículo (opcional)</label>
          <input name="titulo_articulo" placeholder="Ej. Igualdad ante la ley" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
      ` : ''}
      <div>
        <label class="block text-xs font-semibold mb-1">Texto oficial</label>
        <textarea name="texto_oficial" rows="6" class="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"></textarea>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
      </div>
    </form>
  `);
}

async function saveSingleArticle(e, leyId) {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  payload.ley_id = leyId;
  payload.numero = payload.numero.trim();
  payload.numero_orden = parseArticleOrder(payload.numero);
  payload.seccion_id = payload.seccion_id || null;
  payload.estado = 'sin_tocar';
  try {
    await dbInsert('articulos', payload);
    closeModal();
    showToast('Artículo creado', 'success');
    render();
  } catch (_) {}
}

function openCreateRangeInLeyModal(leyId) {
  const hasSecs = getLeySecciones(leyId).length > 0;
  openModal('Crear rango rápido de artículos', `
    <form onsubmit="saveRangeInLey(event, '${leyId}')" class="space-y-4">
      <input id="ley-range-inp" required placeholder="Ej. 1-55  o  1, 2, 10 bis" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      ${hasSecs ? `
        <div>
          <label class="block text-xs font-semibold mb-1">Asignar directamente a sección (opcional)</label>
          <select id="ley-range-sec" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
            ${renderSeccionSelectOptions(leyId)}
          </select>
        </div>
      ` : ''}
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Crear</button>
      </div>
    </form>
  `, 'max-w-md');
}

async function saveRangeInLey(e, leyId) {
  e.preventDefault();
  const nums = parseRangeInput(document.getElementById('ley-range-inp').value);
  const seccion_id = document.getElementById('ley-range-sec')?.value || null;
  const existing = new Set(db.articulos.filter(a => a.ley_id === leyId).map(a => a.numero));
  const rows = nums.filter(n => !existing.has(n)).map(n => ({
    ley_id: leyId, numero: n, numero_orden: parseArticleOrder(n), seccion_id, estado: 'sin_tocar'
  }));
  if (rows.length) {
    await dbInsert('articulos', rows);
    showToast(`${rows.length} artículos creados`, 'success');
  } else {
    showToast('Esos artículos ya existían', 'info');
  }
  closeModal();
  render();
}

function openBulkBoePasteModal(leyId) {
  openModal('Volcado rápido por texto', `
    <form onsubmit="parseAndSaveBoeText(event, '${leyId}')" class="space-y-3">
      <p class="text-xs text-slate-500">Pega texto que contenga varios encabezados <code>Artículo 1.</code>, <code>Artículo 2.</code>, etc. Se crearán o actualizarán automáticamente.</p>
      <textarea id="boe-paste-ta" rows="10" required placeholder="Artículo 1.&#10;1. España se constituye..." class="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"></textarea>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold">Extraer y guardar</button>
      </div>
    </form>
  `, 'max-w-2xl');
}

async function parseAndSaveBoeText(e, leyId) {
  e.preventDefault();
  const raw = document.getElementById('boe-paste-ta').value;
  const regex = /(?:^|\n)\s*Art[ií]culo\s+(\d+(?:\s*(?:bis|ter|quater))?)\.?\s*([^\n]*)/gi;
  const matches = [...raw.matchAll(regex)];
  if (!matches.length) { showToast('No se detectaron encabezados "Artículo X."', 'warn'); return; }

  const existingMap = new Map(db.articulos.filter(a => a.ley_id === leyId).map(a => [a.numero.toLowerCase(), a]));
  const toInsert = [];
  let updated = 0;

  for (let i = 0; i < matches.length; i++) {
    const num = matches[i][1].trim();
    const headerRest = (matches[i][2] || '').trim();
    const startIdx = matches[i].index + matches[i][0].length;
    const endIdx = i + 1 < matches.length ? matches[i + 1].index : raw.length;
    const body = raw.slice(startIdx, endIdx).trim();
    const fullText = (headerRest && !body.startsWith(headerRest) ? headerRest + '\n' : '') + body;

    const ex = existingMap.get(num.toLowerCase());
    if (ex) {
      await dbUpdate('articulos', ex.id, { texto_oficial: fullText, updated_at: new Date().toISOString() });
      updated++;
    } else {
      toInsert.push({ ley_id: leyId, numero: num, numero_orden: parseArticleOrder(num), texto_oficial: fullText, estado: 'sin_tocar' });
    }
  }
  if (toInsert.length) await dbInsert('articulos', toInsert);
  closeModal();
  showToast(`Importados: ${toInsert.length} nuevos, ${updated} actualizados`, 'success');
  render();
}