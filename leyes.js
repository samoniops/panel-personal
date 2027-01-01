// ============================================================================
// HELPERS DE SECCIONES JERÁRQUICAS (3 NIVELES) E IMÁGENES EN STORAGE
// ============================================================================
let showArticleDiff = false;
let boeSyncPreview = null;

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
// COMPARADOR DE DIFERENCIAS (ANTES VS. DESPUÉS)
// ============================================================================
function normalizeForDiff(str) {
  return String(str || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function computeWordDiffHtml(oldText, newText) {
  const tokenize = (s, byLine) => byLine
    ? String(s || '').split(/(\n)/)
    : String(s || '').split(/(\s+)/);

  let a = tokenize(oldText, false);
  let b = tokenize(newText, false);

  // Recortar prefijo y sufijo idénticos para velocidad
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < (a.length - prefix) &&
    suffix < (b.length - prefix) &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) suffix++;

  let midA = a.slice(prefix, a.length - suffix);
  let midB = b.slice(prefix, b.length - suffix);

  // Si la zona modificada es enorme, bajar a diff por párrafos para no bloquear el navegador
  if (midA.length * midB.length > 350000) {
    a = tokenize(oldText, true);
    b = tokenize(newText, true);
    prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
    suffix = 0;
    while (
      suffix < (a.length - prefix) &&
      suffix < (b.length - prefix) &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
    ) suffix++;
    midA = a.slice(prefix, a.length - suffix);
    midB = b.slice(prefix, b.length - suffix);
  }

  const parts = [];
  if (prefix > 0) parts.push({ type: 'eq', text: a.slice(0, prefix).join('') });

  if (midA.length * midB.length > 400000) {
    if (midA.length) parts.push({ type: 'del', text: midA.join('') });
    if (midB.length) parts.push({ type: 'add', text: midB.join('') });
  } else {
    const m = midA.length;
    const n = midB.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        parts.push({ type: 'eq', text: midA[i] });
        i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        parts.push({ type: 'del', text: midA[i] });
        i++;
      } else {
        parts.push({ type: 'add', text: midB[j] });
        j++;
      }
    }
    while (i < m) { parts.push({ type: 'del', text: midA[i++] }); }
    while (j < n) { parts.push({ type: 'add', text: midB[j++] }); }
  }

  if (suffix > 0) parts.push({ type: 'eq', text: a.slice(a.length - suffix).join('') });

  // Fusionar fragmentos adyacentes del mismo tipo
  const merged = [];
  for (const p of parts) {
    if (merged.length && merged[merged.length - 1].type === p.type) {
      merged[merged.length - 1].text += p.text;
    } else {
      merged.push({ ...p });
    }
  }

  return merged.map(p => {
    const safe = esc(p.text);
    if (p.type === 'del') return `<del class="bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 line-through px-0.5 rounded">${safe}</del>`;
    if (p.type === 'add') return `<ins class="bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 no-underline px-0.5 rounded font-medium">${safe}</ins>`;
    return safe;
  }).join('');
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
  showArticleDiff = false;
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
    const urlVal = document.getElementById('new-ley-url').value.trim();
    const codeMatch = urlVal.toUpperCase().match(/BOE-[A-Z]-\d{4}-\d+/);
    const [created] = await dbInsert('leyes', {
      nombre,
      nombre_corto: document.getElementById('new-ley-corto').value.trim() || nombre,
      codigo_boe: codeMatch ? codeMatch[0] : null,
      url_boe: urlVal,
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
    const existingMap = new Map(db.articulos.filter(a => a.ley_id === leyId).map(a => [a.numero.toLowerCase(), a]));
    const toCreate = nums.filter(n => !existingMap.has(n.toLowerCase())).map(n => ({
      ley_id: leyId, numero: n, numero_orden: parseArticleOrder(n), estado: 'sin_tocar'
    }));
    if (toCreate.length) {
      const createdArts = await dbInsert('articulos', toCreate);
      createdArts.forEach(a => existingMap.set(a.numero.toLowerCase(), a));
    }
    nums.forEach(n => {
      const a = existingMap.get(n.toLowerCase());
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
// FICHA DE ARTÍCULO (2 COLUMNAS + DIFF BOE + DESCARGA + BORRADO)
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
  const hasBoeDiff = Boolean(a.texto_anterior && normalizeForDiff(a.texto_anterior) !== normalizeForDiff(a.texto_oficial));

  const backAction = ui.articleReturnView === 'ley_detalle'
    ? `navigate('ley_detalle', { leyId: '${a.ley_id}' })`
    : `navigate('estudiar', { subtemaId: '${ui.currentSubtemaId}' })`;

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <button onclick="editingOfficialText=false; showArticleDiff=false; ${backAction}" class="text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">← Volver</button>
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

    ${hasBoeDiff ? `
      <div class="mb-5 rounded-3xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900 overflow-hidden">
        <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div class="text-xs sm:text-sm font-semibold text-rose-900 dark:text-rose-100">
            ⚠️ Este artículo se actualizó desde el BOE respecto a la versión que tenías guardada.
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button onclick="showArticleDiff=!showArticleDiff; render()" class="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-200">
              ${showArticleDiff ? 'Ocultar diferencias' : 'Ver diferencias (antes vs. después)'}
            </button>
            <button onclick="clearArticuloTextoAnterior('${a.id}')" class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">
              Descartar aviso
            </button>
          </div>
        </div>
        ${showArticleDiff ? `
          <div class="px-5 py-4 border-t border-rose-200 dark:border-rose-900 bg-white/90 dark:bg-slate-900/90">
            <div class="flex flex-wrap items-center gap-3 text-[11px] mb-3 text-slate-500">
              <span><del class="bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 px-1 rounded">Eliminado</del></span>
              <span><ins class="bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 no-underline px-1 rounded font-medium">Nuevo en BOE</ins></span>
            </div>
            <div class="text-sm leading-relaxed whitespace-pre-line text-slate-800 dark:text-slate-200">
              ${computeWordDiffHtml(a.texto_anterior, a.texto_oficial)}
            </div>
          </div>
        ` : ''}
      </div>
    ` : ''}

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
                <button onclick="editingOfficialText=false; showArticleDiff=false; navigate('articulo', { articuloId: '${lk.otherArt.id}' })" class="text-left text-xs sm:text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">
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

async function clearArticuloTextoAnterior(artId) {
  try {
    await dbUpdate('articulos', artId, { texto_anterior: '' });
    showArticleDiff = false;
    showToast('Aviso de reforma descartado', 'success');
    render();
  } catch (_) {}
}

function navigateArticleStep(delta) {
  const idx = ui.articleNavContext.indexOf(ui.currentArticuloId);
  const nextIdx = idx + delta;
  if (nextIdx >= 0 && nextIdx < ui.articleNavContext.length) {
    editingOfficialText = false;
    showArticleDiff = false;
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
        showArticleDiff = false;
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
// BIBLIOTECA CENTRAL DE LEYES (COLORES + 3 NIVELES COLAPSABLES + SYNC BOE)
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
        const rev = arts.filter(a => a.estado === 'revisar').length;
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
                <div class="bg-rose-500 h-full" style="width:${(rev/total)*100}%"></div>
              </div>
              <div class="text-[11px] text-slate-500 mt-1.5">
                ${dom} dominados · ${res} resumidos · ${lei} leídos${rev ? ` · <span class="text-rose-600 font-semibold">${rev} revisar</span>` : ''}
              </div>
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
        <input name="url_boe" type="url" value="${esc(l.url_boe || '')}" placeholder="https://www.boe.es/buscar/act.php?id=BOE-A-..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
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
  const rawCode = payload.codigo_boe.trim() || payload.url_boe.trim();
  const codeMatch = rawCode.toUpperCase().match(/BOE-[A-Z]-\d{4}-\d+/);
  payload.codigo_boe = codeMatch ? codeMatch[0] : (payload.codigo_boe.trim() || null);
  if (!payload.url_boe.trim() && payload.codigo_boe) {
    payload.url_boe = `https://www.boe.es/buscar/act.php?id=${payload.codigo_boe}`;
  }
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
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-3 py-1 rounded-xl font-bold text-xs" style="${getLeyBadgeStyle(l)}">${esc(l.nombre_corto || l.nombre)}</span>
          ${l.ultima_actualizacion_boe ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium">BOE: ${new Date(l.ultima_actualizacion_boe).toLocaleDateString('es-ES')}</span>` : ''}
        </div>
        <h1 class="text-xl font-bold mt-2">${esc(l.nombre)}</h1>
        ${l.url_boe ? `<a href="${esc(l.url_boe)}" target="_blank" rel="noopener" class="text-xs text-blue-600 dark:text-blue-400 hover:underline">Abrir en el BOE ↗</a>` : ''}
      </div>
      <div class="flex flex-wrap gap-2">
        <button onclick="openBoeSyncModal('${l.id}')" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs">
          ⚡ ${arts.length ? 'Actualizar del BOE' : 'Importar del BOE'}
        </button>
        <button onclick="openSeccionModal('${l.id}', 1)" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">+ Sección Nivel 1</button>
        <button onclick="openSingleArticleModal('${l.id}')" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">+ Añadir artículo</button>
        <button onclick="openCreateRangeInLeyModal('${l.id}')" class="px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold">Crear rango rápido</button>
        <button onclick="openBulkBoePasteModal('${l.id}')" class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Volcado texto</button>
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
        ${ungrouped.length === 0 ? `<p class="text-sm text-slate-400">Sin artículos aún. Pulsa <strong>⚡ Importar del BOE</strong> para cargarla entera en un clic.</p>` : renderArticleButtonsGrid(ungrouped, 'openArticleFromLey', l.id, { deleteMode: delMode })}
      </div>
    ` : ''}
  `;
}

// ============================================================================
// IMPORTACIÓN Y ACTUALIZACIÓN AUTOMÁTICA DESDE LA API DEL BOE (EDGE FUNCTION)
// ============================================================================
function parseSpanishOrdinal(raw) {
  const s = norm(raw).replace(/[.\-ªº]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return { num: 1, short: '1' };
  if (s.includes('unic')) return { num: 0, short: 'Ún.' };
  const dig = s.match(/^(\d+)/);
  if (dig) return { num: parseInt(dig[1], 10), short: dig[1] };

  const map = {
    primer: 1, primera: 1, primero: 1,
    segund: 2, segunda: 2, segundo: 2,
    tercer: 3, tercera: 3, tercero: 3,
    cuart: 4, cuarta: 4, cuarto: 4,
    quint: 5, quinta: 5, quinto: 5,
    sext: 6, sexta: 6, sexto: 6,
    septim: 7, septima: 7, septimo: 7,
    octav: 8, octava: 8, octavo: 8,
    noven: 9, novena: 9, noveno: 9,
    decim: 10, decima: 10, decimo: 10,
    undecima: 11, undecimo: 11,
    duodecima: 12, duodecimo: 12,
    vigesima: 20, vigesimo: 20,
    trigesima: 30, trigesimo: 30,
    cuadragesima: 40, cuadragesimo: 40,
    quincuagesima: 50, quincuagesimo: 50
  };

  let total = 0;
  const tokens = s.split(' ');
  for (const tk of tokens) {
    if (map[tk] !== undefined) {
      total += map[tk];
    } else if (tk.startsWith('decimo') && tk.length > 6) {
      const rest = tk.slice(6);
      total += 10 + (map[rest] || 0);
    } else if (tk.startsWith('vigesimo') && tk.length > 8) {
      const rest = tk.slice(8);
      total += 20 + (map[rest] || 0);
    } else if (tk.startsWith('trigesimo') && tk.length > 9) {
      const rest = tk.slice(9);
      total += 30 + (map[rest] || 0);
    }
  }
  if (total > 0) return { num: total, short: String(total) };
  return { num: 99, short: raw.trim().slice(0, 5) };
}

function isBoeFootnoteElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const cls = (el.getAttribute('class') || '').toLowerCase();
  return cls.includes('nota_pie') || cls.includes('bloque_nota') || cls.includes('linksubir') || cls.includes('cita_con_pleca');
}

function extractCleanBoeParagraphs(rootEl) {
  const out = [];
  const walk = (node) => {
    for (const child of node.children || []) {
      if (isBoeFootnoteElement(child)) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === 'p') {
        const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) out.push({ cls: (child.getAttribute('class') || '').toLowerCase(), text });
      } else if (tag === 'table') {
        const rows = [...child.querySelectorAll('tr')].map(tr =>
          [...tr.querySelectorAll('th, td')].map(td => (td.textContent || '').replace(/\s+/g, ' ').trim()).join(' | ')
        ).filter(Boolean);
        if (rows.length) out.push({ cls: 'tabla', text: rows.join('\n') });
      } else if (tag === 'ul' || tag === 'ol') {
        [...child.querySelectorAll('li')].forEach(li => {
          const text = (li.textContent || '').replace(/\s+/g, ' ').trim();
          if (text) out.push({ cls: 'lista', text: '• ' + text });
        });
      } else {
        walk(child);
      }
    }
  };
  walk(rootEl);
  return out;
}

function detectHeadingRank(cls, text) {
  const c = (cls || '').toLowerCase();
  const t = norm(text);
  if (c.startsWith('libro') || /^libro\b/.test(t) || /^parte\s+(i|v|x|\d+|primera|segunda|tercera|cuarta)\b/.test(t)) return 0;
  if (c.startsWith('titulo') || /^titulo\b/.test(t)) return 1;
  if (c.startsWith('capitulo') || /^capitulo\b/.test(t)) return 2;
  if (c.startsWith('subseccion') || /^subseccion\b/.test(t)) return 4;
  if (c.startsWith('seccion') || /^seccion\b/.test(t)) return 3;
  return -1;
}

function parseBoeConsolidatedXml(textoXml, metaXml, { includeDisposiciones = false } = {}) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(textoXml, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('El XML devuelto por el BOE no tiene un formato válido.');
  }

  let boeTitle = '';
  if (metaXml) {
    try {
      const mDoc = parser.parseFromString(metaXml, 'application/xml');
      boeTitle = (mDoc.querySelector('metadatos > titulo')?.textContent || '').trim();
    } catch (_) {}
  }

  const bloques = [...doc.querySelectorAll('bloque')];
  if (!bloques.length) {
    throw new Error('No se encontraron bloques de texto en la respuesta del BOE.');
  }

  const currentHierarchy = [null, null, null, null, null]; // [Libro, Título, Capítulo, Sección, Subsección]
  const rawArticles = [];
  const usedDispCodes = new Set();

  for (const bloque of bloques) {
    const tipo = (bloque.getAttribute('tipo') || '').toLowerCase();
    const bId = (bloque.getAttribute('id') || '').toLowerCase();
    if (['firma', 'instrumento', 'nota_inicial'].includes(tipo)) continue;
    if (bId === 'pr' || bId === 'fi' || bId === 'ci_pr') continue;

    // Elegir la versión vigente (última con vigencia_cerrada !== 'S', o la última disponible)
    const versions = [...bloque.children].filter(ch => ch.tagName.toLowerCase() === 'version');
    let activeRoot = bloque;
    if (versions.length) {
      const openV = versions.filter(v => (v.getAttribute('vigencia_cerrada') || '').toUpperCase() !== 'S');
      activeRoot = openV.length ? openV[openV.length - 1] : versions[versions.length - 1];
    }

    const paras = extractCleanBoeParagraphs(activeRoot);
    if (!paras.length) continue;

    // 1. Detectar si es un Artículo o Disposición
    const firstArtIdx = paras.findIndex(p =>
      p.cls.includes('articulo') ||
      /^Art[ií]culo\s+/i.test(p.text) ||
      /^Disposici[oó]n\s+(adicional|transitoria|derogatoria|final)\b/i.test(p.text)
    );

    if (tipo === 'precepto' || firstArtIdx >= 0) {
      const headPara = firstArtIdx >= 0 ? paras[firstArtIdx] : paras[0];
      const bodyStart = firstArtIdx >= 0 ? firstArtIdx + 1 : 1;

      // Artículo normal
      const artMatch = headPara.text.match(
        /^Art[ií]culo\s+(\d+(?:\s*(?:bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies|[a-z](?=\s*\.|\s*$)))?|[uú]nico)\.?\s*(.*)$/i
      );
      if (artMatch) {
        const numRaw = artMatch[1].replace(/\s+/g, ' ').trim();
        const numero = /^u[nñ]ico|único$/i.test(numRaw) ? 'Único' : numRaw.replace(/\b(bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies)\b/i, m => m.toLowerCase());
        let tituloArticulo = (artMatch[2] || '').replace(/\.\s*$/, '').trim();
        let bodyParas = paras.slice(bodyStart);

        if (!tituloArticulo && bodyParas.length && bodyParas[0].cls.includes('articulo_tit')) {
          tituloArticulo = bodyParas[0].text.replace(/\.\s*$/, '').trim();
          bodyParas = bodyParas.slice(1);
        }

        rawArticles.push({
          numero,
          numero_orden: numero === 'Único' ? 1 : parseArticleOrder(numero),
          titulo_articulo: tituloArticulo,
          texto_oficial: bodyParas.map(p => p.text).join('\n\n'),
          hierarchy: [...currentHierarchy],
          isDisp: false,
          dispGroup: ''
        });
        continue;
      }

      // Disposición (opcional)
      const dispMatch = headPara.text.match(
        /^Disposici[oó]n\s+(adicional|transitoria|derogatoria|final)(?:\s+([^.]+))?\.?\s*(.*)$/i
      );
      if (dispMatch) {
        if (!includeDisposiciones) continue;
        const kind = dispMatch[1].toLowerCase();
        const ordinalRaw = (dispMatch[2] || 'única').trim();
        const ord = parseSpanishOrdinal(ordinalRaw);
        const prefixMap = {
          adicional:   { code: 'DA', base: 10000, group: 'Disposiciones adicionales' },
          transitoria: { code: 'DT', base: 20000, group: 'Disposiciones transitorias' },
          derogatoria: { code: 'DD', base: 30000, group: 'Disposiciones derogatorias' },
          final:       { code: 'DF', base: 40000, group: 'Disposiciones finales' }
        };
        const pm = prefixMap[kind];
        let numero = ord.short === 'Ún.' ? `${pm.code} Ún.` : `${pm.code} ${ord.short}`;
        let suffixCounter = 2;
        while (usedDispCodes.has(numero.toLowerCase())) {
          numero = `${pm.code} ${ord.short}-${suffixCounter++}`;
        }
        usedDispCodes.add(numero.toLowerCase());

        const restTitle = (dispMatch[3] || '').replace(/\.\s*$/, '').trim();
        const fullDispTitle = restTitle
          ? `${headPara.text.split('.')[0].trim()} · ${restTitle}`
          : headPara.text.replace(/\.\s*$/, '').trim();

        rawArticles.push({
          numero,
          numero_orden: pm.base + ord.num,
          titulo_articulo: fullDispTitle,
          texto_oficial: paras.slice(bodyStart).map(p => p.text).join('\n\n'),
          hierarchy: [null, null, null, null, null],
          isDisp: true,
          dispGroup: pm.group
        });
        continue;
      }
      continue;
    }

    // 2. Detectar encabezados estructurales (Libro, Título, Capítulo, Sección, Subsección)
    if (tipo === 'encabezado' || tipo === 'estructura' || paras.some(p => detectHeadingRank(p.cls, p.text) >= 0)) {
      let currentBlockRank = -1;
      for (const p of paras) {
        const r = detectHeadingRank(p.cls, p.text);
        if (r >= 0) {
          if (r === currentBlockRank && currentHierarchy[r]) {
            currentHierarchy[r] = `${currentHierarchy[r]} · ${p.text}`;
          } else {
            currentHierarchy[r] = p.text;
            for (let k = r + 1; k < 5; k++) currentHierarchy[k] = null;
            currentBlockRank = r;
          }
        } else if (currentBlockRank >= 0 && currentHierarchy[currentBlockRank]) {
          // Subtítulo asociado al encabezado anterior (ej. centro_cursiva o *_tit)
          const tNorm = norm(p.text);
          if (!tNorm.startsWith('preambulo') && !tNorm.startsWith('exposicion de motivos') && !tNorm.startsWith('indice')) {
            currentHierarchy[currentBlockRank] = `${currentHierarchy[currentBlockRank]} · ${p.text}`;
          }
        }
      }
    }
  }

  if (!rawArticles.length) {
    throw new Error('No se detectaron artículos en esta norma del BOE.');
  }

  // Calcular qué niveles jerárquicos usa realmente esta ley para encajarlos en 3 niveles
  const rankPresence = [false, false, false, false, false];
  rawArticles.forEach(a => {
    if (!a.isDisp) {
      for (let r = 0; r < 5; r++) if (a.hierarchy[r]) rankPresence[r] = true;
    }
  });
  const usedRanks = [0, 1, 2, 3, 4].filter(r => rankPresence[r]);

  const mappedArticles = rawArticles.map(a => {
    let l1 = '', l2 = '', l3 = '';
    if (a.isDisp) {
      l1 = 'Disposiciones';
      l2 = a.dispGroup;
    } else if (usedRanks.length <= 3) {
      const vals = usedRanks.map(r => a.hierarchy[r] || '');
      l1 = vals[0] || '';
      l2 = vals[1] || '';
      l3 = vals[2] || '';
    } else {
      // 4 o 5 niveles: fusionar (Libro + Título) en L1, Capítulo en L2, (Sección + Subsección) en L3
      l1 = [a.hierarchy[0], a.hierarchy[1]].filter(Boolean).join(' · ');
      l2 = a.hierarchy[2] || '';
      l3 = [a.hierarchy[3], a.hierarchy[4]].filter(Boolean).join(' · ');
    }

    // Garantizar jerarquía sin huecos (no permitir L2 sin L1 ni L3 sin L2)
    const cleanChain = [l1, l2, l3].filter(Boolean);
    return {
      numero: a.numero,
      numero_orden: a.numero_orden,
      titulo_articulo: a.titulo_articulo,
      texto_oficial: a.texto_oficial,
      secPath: [cleanChain[0] || '', cleanChain[1] || '', cleanChain[2] || '']
    };
  });

  // Extraer lista ordenada de secciones únicas
  const secOrder = [];
  const secSeen = new Set();
  const registerSec = (nivel, parentKey, nombre) => {
    if (!nombre) return '';
    const key = `${nivel}||${parentKey}||${norm(nombre)}`;
    if (!secSeen.has(key)) {
      secSeen.add(key);
      secOrder.push({ key, nivel, parentKey, nombre, orden: secOrder.length + 1 });
    }
    return key;
  };

  mappedArticles.forEach(a => {
    const [n1, n2, n3] = a.secPath;
    const k1 = registerSec(1, '', n1);
    const k2 = n2 ? registerSec(2, k1, n2) : '';
    const k3 = n3 ? registerSec(3, k2, n3) : '';
    a.secKey = k3 || k2 || k1 || '';
  });

  return { boeTitle, sections: secOrder, articles: mappedArticles };
}

function openBoeSyncModal(leyId) {
  const l = db.leyes.find(x => x.id === leyId);
  if (!l) return;
  boeSyncPreview = null;

  let initialCode = l.codigo_boe || '';
  if (!initialCode && l.url_boe) {
    const m = l.url_boe.toUpperCase().match(/BOE-[A-Z]-\d{4}-\d+/);
    if (m) initialCode = m[0];
  }

  openModal(`Sincronizar con el BOE — ${esc(l.nombre_corto || l.nombre)}`, `
    <div id="boe-sync-body" class="space-y-4">
      <div class="space-y-3">
        <div>
          <label class="block text-xs font-semibold mb-1">Código BOE o enlace directo de boe.es *</label>
          <input id="boe-sync-code" value="${esc(initialCode)}" placeholder="Ej. BOE-A-1978-31229 o https://www.boe.es/buscar/act.php?id=BOE-A-2015-10565" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          <p class="text-[11px] text-slate-400 mt-1">Ejemplos: Constitución <code>BOE-A-1978-31229</code> · Ley 39/2015 <code>BOE-A-2015-10565</code> · Ley 40/2015 <code>BOE-A-2015-10566</code> · TREBEP <code>BOE-A-2015-11719</code></p>
        </div>
        <label class="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
          <input id="boe-sync-disp" type="checkbox" class="rounded" />
          <span>Incluir Disposiciones (adicionales, transitorias, derogatorias y finales)</span>
        </label>
      </div>

      <div id="boe-sync-status" class="hidden text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70"></div>

      <div class="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button id="boe-fetch-btn" type="button" onclick="fetchBoePreview('${leyId}')" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">Consultar BOE</button>
      </div>
    </div>
  `, 'max-w-2xl');
}

async function fetchBoePreview(leyId) {
  const rawInput = (document.getElementById('boe-sync-code')?.value || '').trim().toUpperCase();
  const match = rawInput.match(/BOE-[A-Z]-\d{4}-\d+/);
  const statusEl = document.getElementById('boe-sync-status');
  const btn = document.getElementById('boe-fetch-btn');
  const includeDisposiciones = Boolean(document.getElementById('boe-sync-disp')?.checked);

  if (!match) {
    statusEl.className = 'text-xs p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200';
    statusEl.textContent = 'Introduce un código BOE válido (ej. BOE-A-1978-31229) o pega la URL de la ley en boe.es.';
    return;
  }

  const codigo = match[0];
  btn.disabled = true;
  btn.textContent = 'Consultando BOE...';
  statusEl.className = 'text-xs p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-200';
  statusEl.textContent = `Descargando texto consolidado oficial de ${codigo}...`;

  try {
    const { data, error } = await sb.functions.invoke('boe-proxy', {
      body: { codigo_boe: codigo }
    });
    if (error) throw new Error(error.message || 'Error al invocar la función boe-proxy');
    if (data?.error) throw new Error(data.error);
    if (!data?.textoXml) throw new Error('El BOE no devolvió texto XML para ese código.');

    const parsed = parseBoeConsolidatedXml(data.textoXml, data.metaXml, { includeDisposiciones });
    const existingArts = db.articulos.filter(a => a.ley_id === leyId);
    const existingMap = new Map(existingArts.map(a => [a.numero.trim().toLowerCase().replace(/\s+/g, ' '), a]));

    const nuevos = [];
    const modificados = [];
    const sinCambios = [];

    for (const art of parsed.articles) {
      const key = art.numero.trim().toLowerCase().replace(/\s+/g, ' ');
      const ex = existingMap.get(key);
      if (!ex) {
        nuevos.push(art);
      } else {
        const oldNorm = normalizeForDiff(ex.texto_oficial);
        const newNorm = normalizeForDiff(art.texto_oficial);
        if (oldNorm !== newNorm) {
          modificados.push({ existing: ex, incoming: art });
        } else {
          sinCambios.push({ existing: ex, incoming: art });
        }
      }
    }

    const ley = db.leyes.find(x => x.id === leyId);
    boeSyncPreview = { leyId, codigo, parsed, nuevos, modificados, sinCambios };

    const body = document.getElementById('boe-sync-body');
    const defaultMarkReview = Boolean(ley?.ultima_actualizacion_boe || modificados.some(m => m.existing.estado !== 'sin_tocar'));

    body.innerHTML = `
      <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
        <div class="font-bold text-sm text-slate-900 dark:text-slate-100">${esc(parsed.boeTitle || codigo)}</div>
        <div class="text-slate-500">Código: <strong>${esc(codigo)}</strong> · ${parsed.sections.length} secciones · ${parsed.articles.length} artículos vigentes detectados</div>
      </div>

      <div class="grid grid-cols-3 gap-2.5 text-center text-xs">
        <div class="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200">
          <div class="text-2xl font-bold">${nuevos.length}</div>
          <div>Nuevos</div>
        </div>
        <div class="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200">
          <div class="text-2xl font-bold">${modificados.length}</div>
          <div>Modificados</div>
        </div>
        <div class="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          <div class="text-2xl font-bold">${sinCambios.length}</div>
          <div>Sin cambios</div>
        </div>
      </div>

      ${modificados.length > 0 ? `
        <div class="space-y-2">
          <div class="text-xs font-bold text-slate-700 dark:text-slate-200">Artículos con cambios de texto (${modificados.length}):</div>
          <div class="max-h-56 overflow-y-auto space-y-2 pr-1">
            ${modificados.map((m, idx) => `
              <div class="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 text-xs">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-semibold">Artículo ${esc(m.incoming.numero)}${m.incoming.titulo_articulo ? ' · ' + esc(m.incoming.titulo_articulo) : ''}</span>
                  <button type="button" onclick="togglePreviewDiff(${idx})" class="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0">Ver cambios</button>
                </div>
                <div id="boe-prev-diff-${idx}" class="hidden mt-2 pt-2 border-t border-amber-200/70 dark:border-amber-900 text-xs whitespace-pre-line leading-relaxed"></div>
              </div>
            `).join('')}
          </div>
          <label class="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
            <input id="boe-opt-review" type="checkbox" ${defaultMarkReview ? 'checked' : ''} class="mt-0.5 rounded" />
            <span>Marcar artículos modificados que ya estabas estudiando como <strong>Revisar</strong> y guardar el texto anterior para ver diferencias. <span class="text-slate-400">(Desmárcalo si es la primera vez sobre texto pegado a mano).</span></span>
          </label>
        </div>
      ` : ''}

      <label class="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
        <input id="boe-opt-sections" type="checkbox" checked class="rounded" />
        <span>Crear / actualizar estructura de secciones (Nivel 1, 2 y 3) y ubicar cada artículo</span>
      </label>

      <p class="text-[11px] text-slate-400">Tus explicaciones, estados actuales, imágenes y preguntas de test <strong>no se borran ni se sobreescriben</strong>.</p>

      <div id="boe-apply-progress" class="hidden text-xs p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-200 font-medium"></div>

      <div class="flex justify-between items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
        <button type="button" onclick="openBoeSyncModal('${leyId}')" class="text-xs text-slate-500 hover:underline">← Cambiar código</button>
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
          <button id="boe-apply-btn" type="button" onclick="applyBoeSync()" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">Aplicar cambios</button>
        </div>
      </div>
    `;
  } catch (err) {
    btn.disabled = false;
    btn.textContent = 'Consultar BOE';
    statusEl.className = 'text-xs p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200';
    statusEl.textContent = 'Error: ' + (err?.message || err);
  }
}

function togglePreviewDiff(idx) {
  const el = document.getElementById(`boe-prev-diff-${idx}`);
  if (!el || !boeSyncPreview) return;
  if (!el.classList.contains('hidden')) {
    el.classList.add('hidden');
    return;
  }
  const m = boeSyncPreview.modificados[idx];
  if (m && !el.dataset.rendered) {
    el.innerHTML = computeWordDiffHtml(m.existing.texto_oficial, m.incoming.texto_oficial);
    el.dataset.rendered = '1';
  }
  el.classList.remove('hidden');
}

async function applyBoeSync() {
  if (!boeSyncPreview) return;
  const { leyId, codigo, parsed, nuevos, modificados, sinCambios } = boeSyncPreview;
  const markReview = Boolean(document.getElementById('boe-opt-review')?.checked);
  const updateSections = Boolean(document.getElementById('boe-opt-sections')?.checked);
  const applyBtn = document.getElementById('boe-apply-btn');
  const progEl = document.getElementById('boe-apply-progress');

  applyBtn.disabled = true;
  applyBtn.textContent = 'Aplicando...';
  progEl.classList.remove('hidden');

  try {
    // 1. Sincronizar secciones nivel por nivel (reutilizando las existentes por nombre para no romper tests)
    const secKeyToId = new Map();
    if (updateSections && parsed.sections.length) {
      progEl.textContent = `Sincronizando ${parsed.sections.length} secciones...`;
      const existingSecs = getLeySecciones(leyId);
      const findExistingSec = (nivel, parentId, nombre) =>
        existingSecs.find(s => s.nivel === nivel && (s.parent_id || null) === (parentId || null) && norm(s.nombre) === norm(nombre));

      for (const lvl of [1, 2, 3]) {
        const levelItems = parsed.sections.filter(s => s.nivel === lvl);
        const toInsert = [];
        const pendingKeys = [];

        for (const item of levelItems) {
          const parentId = item.parentKey ? (secKeyToId.get(item.parentKey) || null) : null;
          const ex = findExistingSec(lvl, parentId, item.nombre);
          if (ex) {
            secKeyToId.set(item.key, ex.id);
          } else {
            toInsert.push({ ley_id: leyId, nivel: lvl, parent_id: parentId, nombre: item.nombre, orden: item.orden });
            pendingKeys.push(item.key);
          }
        }

        if (toInsert.length) {
          const created = await dbInsert('ley_secciones', toInsert);
          created.forEach((row, i) => {
            secKeyToId.set(pendingKeys[i], row.id);
            existingSecs.push(row);
          });
        }
      }
    }

    // 2. Insertar artículos nuevos en lotes de 50
    if (nuevos.length) {
      const rows = nuevos.map(a => ({
        ley_id: leyId,
        seccion_id: updateSections && a.secKey ? (secKeyToId.get(a.secKey) || null) : null,
        numero: a.numero,
        numero_orden: a.numero_orden,
        titulo_articulo: a.titulo_articulo || '',
        texto_oficial: a.texto_oficial || '',
        estado: 'sin_tocar'
      }));

      for (let i = 0; i < rows.length; i += 50) {
        const chunk = rows.slice(i, i + 50);
        progEl.textContent = `Insertando artículos nuevos (${Math.min(i + chunk.length, rows.length)}/${rows.length})...`;
        await dbInsert('articulos', chunk);
      }
    }

    // 3. Actualizar artículos modificados (y reubicar sección/título en los sin cambios si cambió)
    const updates = [];
    const nowIso = new Date().toISOString();

    for (const m of modificados) {
      const patch = {
        texto_oficial: m.incoming.texto_oficial,
        numero_orden: m.incoming.numero_orden,
        updated_at: nowIso
      };
      if (m.incoming.titulo_articulo) patch.titulo_articulo = m.incoming.titulo_articulo;
      if (updateSections && m.incoming.secKey) {
        patch.seccion_id = secKeyToId.get(m.incoming.secKey) || null;
      }
      if (markReview && normalizeForDiff(m.existing.texto_oficial)) {
        patch.texto_anterior = m.existing.texto_oficial;
        if (m.existing.estado !== 'sin_tocar') patch.estado = 'revisar';
      }
      updates.push({ id: m.existing.id, patch });
    }

    for (const sc of sinCambios) {
      const patch = {};
      if (updateSections && sc.incoming.secKey) {
        const targetSec = secKeyToId.get(sc.incoming.secKey) || null;
        if ((sc.existing.seccion_id || null) !== targetSec) patch.seccion_id = targetSec;
      }
      if (sc.incoming.titulo_articulo && !sc.existing.titulo_articulo) {
        patch.titulo_articulo = sc.incoming.titulo_articulo;
      }
      if (Object.keys(patch).length) updates.push({ id: sc.existing.id, patch });
    }

    if (updates.length) {
      for (let i = 0; i < updates.length; i += 8) {
        const batch = updates.slice(i, i + 8);
        progEl.textContent = `Actualizando artículos (${Math.min(i + batch.length, updates.length)}/${updates.length})...`;
        await Promise.all(batch.map(u => dbUpdate('articulos', u.id, u.patch)));
      }
    }

    // 4. Guardar código y fecha de última sincronización en la ley
    const ley = db.leyes.find(x => x.id === leyId);
    const leyPatch = {
      codigo_boe: codigo,
      ultima_actualizacion_boe: nowIso
    };
    if (!ley?.url_boe) leyPatch.url_boe = `https://www.boe.es/buscar/act.php?id=${codigo}`;
    await dbUpdate('leyes', leyId, leyPatch);

    boeSyncPreview = null;
    closeModal();
    showToast(`BOE sincronizado: ${nuevos.length} nuevos, ${modificados.length} modificados`, 'success');
    render();
  } catch (err) {
    applyBtn.disabled = false;
    applyBtn.textContent = 'Reintentar';
    progEl.className = 'text-xs p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200';
    progEl.textContent = 'Error durante el guardado: ' + (err?.message || err);
  }
}

// ============================================================================
// SECCIONES Y ALTA MANUAL / RANGOS / VOLCADO POR TEXTO
// ============================================================================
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
  showArticleDiff = false;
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
  const existing = new Set(db.articulos.filter(a => a.ley_id === leyId).map(a => a.numero.toLowerCase()));
  const rows = nums.filter(n => !existing.has(n.toLowerCase())).map(n => ({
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