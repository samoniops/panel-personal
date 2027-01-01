// ============================================================================
// MÓDULO DE TESTS (VOLVER + CASCADA 3 NIVELES + TEMAS + FUENTE + IMPORTADOR)
// ============================================================================
function stopTestTimer() {
  if (testTimerInterval) { clearInterval(testTimerInterval); testTimerInterval = null; }
}

function getQuestionLeyId(q) {
  if (!q) return '';
  if (q.ley_id) return q.ley_id;
  if (q.articulo_id) {
    const a = db.articulos.find(x => x.id === q.articulo_id);
    if (a) return a.ley_id;
  }
  if (q.seccion_id) {
    const s = db.ley_secciones.find(x => x.id === q.seccion_id);
    if (s) return s.ley_id;
  }
  return '';
}

function getQuestionSeccionId(q) {
  if (!q) return '';
  if (q.seccion_id) return q.seccion_id;
  if (q.articulo_id) {
    const a = db.articulos.find(x => x.id === q.articulo_id);
    if (a?.seccion_id) return a.seccion_id;
  }
  return '';
}

function getAllFuentes(pool = db.preguntas_test) {
  const set = new Set();
  pool.forEach(q => {
    const f = String(q.fuente || '').trim();
    if (f) set.add(f);
  });
  return [...set].sort((a, b) => a.localeCompare(b));
}

// ============================================================================
// RECOLECCIÓN INTELIGENTE DE PREGUNTAS (TEMAS + SUBTEMAS + ARTÍCULOS)
// ============================================================================
function collectQuestionsForSubtemas(subtemaIds) {
  const subSet = new Set(subtemaIds);
  const artSet = new Set(
    db.subtema_articulos.filter(sa => subSet.has(sa.subtema_id)).map(sa => sa.articulo_id)
  );
  const seen = new Set();
  const out = [];
  db.preguntas_test.forEach(q => {
    if ((q.subtema_id && subSet.has(q.subtema_id)) || (q.articulo_id && artSet.has(q.articulo_id))) {
      if (!seen.has(q.id)) { seen.add(q.id); out.push(q); }
    }
  });
  return out;
}

function collectQuestionsForTema(temaId) {
  const subs = getTemaSubtemas(temaId).map(s => s.id);
  const subSet = new Set(subs);
  const artSet = new Set(
    db.subtema_articulos.filter(sa => subSet.has(sa.subtema_id)).map(sa => sa.articulo_id)
  );
  const seen = new Set();
  const out = [];
  db.preguntas_test.forEach(q => {
    if (
      q.tema_id === temaId ||
      (q.subtema_id && subSet.has(q.subtema_id)) ||
      (q.articulo_id && artSet.has(q.articulo_id))
    ) {
      if (!seen.has(q.id)) { seen.add(q.id); out.push(q); }
    }
  });
  return out;
}

function collectQuestionsForBloque(temaIds, subtemaIds) {
  const temaSet = new Set(temaIds);
  const subSet = new Set(subtemaIds);
  const artSet = new Set(
    db.subtema_articulos.filter(sa => subSet.has(sa.subtema_id)).map(sa => sa.articulo_id)
  );
  const seen = new Set();
  const out = [];
  db.preguntas_test.forEach(q => {
    if (
      (q.tema_id && temaSet.has(q.tema_id)) ||
      (q.subtema_id && subSet.has(q.subtema_id)) ||
      (q.articulo_id && artSet.has(q.articulo_id))
    ) {
      if (!seen.has(q.id)) { seen.add(q.id); out.push(q); }
    }
  });
  return out;
}

function collectQuestionsForOpo(opoId) {
  const temaIds = getOpoTemas(opoId).map(t => t.id);
  const subIds = db.temario_subtemas.filter(s => s.oposicion_id === opoId).map(s => s.id);
  return collectQuestionsForBloque(temaIds, subIds);
}

function collectQuestionsForScopeOnly(cfg) {
  if (cfg.scopeType === 'all') {
    return [...db.preguntas_test];
  }
  if (cfg.scopeType === 'ley') {
    if (cfg.articuloId) {
      return db.preguntas_test.filter(q => q.articulo_id === cfg.articuloId);
    }
    const deepestSec = cfg.secL3Id || cfg.secL2Id || cfg.secL1Id;
    if (deepestSec) {
      const validSecs = new Set(getSeccionDescendantIds(deepestSec));
      return db.preguntas_test.filter(q => validSecs.has(getQuestionSeccionId(q)));
    }
    if (cfg.leyId) {
      return db.preguntas_test.filter(q => getQuestionLeyId(q) === cfg.leyId);
    }
    return [];
  }
  if (cfg.scopeType === 'oposicion' && cfg.opoId) {
    if (cfg.subtemaId) {
      return collectQuestionsForSubtemas([cfg.subtemaId]);
    }
    if (cfg.temaId) {
      return collectQuestionsForTema(cfg.temaId);
    }
    let temas = getOpoTemas(cfg.opoId);
    if (cfg.bloque) temas = temas.filter(t => (t.bloque || 'General') === cfg.bloque);
    const temaIds = temas.map(t => t.id);
    const temaSet = new Set(temaIds);
    const subIds = db.temario_subtemas
      .filter(s => s.oposicion_id === cfg.opoId && (temaSet.has(s.tema_id) || (!s.tema_id && (!cfg.bloque || (s.bloque || 'General') === cfg.bloque))))
      .map(s => s.id);
    return collectQuestionsForBloque(temaIds, subIds);
  }
  return [];
}

function collectQuestionsForConfig(cfg) {
  let pool = collectQuestionsForScopeOnly(cfg);

  if (cfg.fuente) {
    pool = pool.filter(q => String(q.fuente || '').trim() === cfg.fuente);
  }
  if (cfg.filterMode === 'failed') {
    pool = pool.filter(q => (q.fallos || 0) > 0);
  } else if (cfg.filterMode === 'unseen') {
    pool = pool.filter(q => (q.aciertos || 0) === 0 && (q.fallos || 0) === 0);
  } else if (cfg.filterMode === 'most_failed') {
    pool = [...pool].sort((a, b) => (b.fallos || 0) - (a.fallos || 0));
  }
  return pool;
}

// ============================================================================
// NAVEGACIÓN A TESTS CON BOTÓN "VOLVER"
// ============================================================================
function goToTestWithScope(scopePatch) {
  if (ui.view !== 'tests') {
    let label = 'volver';
    if (ui.view === 'oposiciones') label = 'Oposiciones';
    else if (ui.view === 'oposicion') {
      const o = db.oposiciones.find(x => x.id === ui.currentOpoId);
      label = o ? o.nombre : 'Oposición';
    } else if (ui.view === 'tema') {
      const t = db.temario_temas.find(x => x.id === ui.currentTemaId);
      label = t ? `Tema ${t.tema_num}` : 'Tema';
    } else if (ui.view === 'estudiar') {
      const s = db.temario_subtemas.find(x => x.id === ui.currentSubtemaId);
      label = s ? s.titulo : 'Subtema';
    } else if (ui.view === 'leyes') label = 'Leyes';
    else if (ui.view === 'ley_detalle') {
      const l = db.leyes.find(x => x.id === ui.currentLeyId);
      label = l ? (l.nombre_corto || l.nombre) : 'Ley';
    } else if (ui.view === 'articulo') {
      const a = db.articulos.find(x => x.id === ui.currentArticuloId);
      label = a ? `Artículo ${a.numero}` : 'Artículo';
    }
    ui.testReturnTarget = {
      view: ui.view,
      opoId: ui.currentOpoId,
      temaId: ui.currentTemaId,
      subtemaId: ui.currentSubtemaId,
      articuloId: ui.currentArticuloId,
      leyId: ui.currentLeyId,
      navContext: ui.articleNavContext,
      returnView: ui.articleReturnView,
      label
    };
  }

  ui.activeTest = null;
  stopTestTimer();
  ui.testsTab = 'lanzar';
  const nextCfg = {
    ...ui.testConfig,
    scopeType: 'all', opoId: '', bloque: '', temaId: '', subtemaId: '',
    leyId: '', secL1Id: '', secL2Id: '', secL3Id: '', articuloId: '', fuente: '',
    ...scopePatch
  };
  if (nextCfg.scopeType === 'ley' && nextCfg.articuloId && !nextCfg.secL1Id) {
    const art = db.articulos.find(a => a.id === nextCfg.articuloId);
    if (art?.seccion_id) {
      const p = getSeccionPath(art.seccion_id);
      nextCfg.secL1Id = p.l1Id;
      nextCfg.secL2Id = p.l2Id;
      nextCfg.secL3Id = p.l3Id;
    }
  }
  ui.testConfig = nextCfg;
  navigate('tests', { keepReturn: true });
}

function returnFromTests() {
  const target = ui.testReturnTarget;
  ui.testReturnTarget = null;
  if (!target) { navigate('oposiciones'); return; }
  navigate(target.view, {
    opoId: target.opoId,
    temaId: target.temaId,
    subtemaId: target.subtemaId,
    articuloId: target.articuloId,
    leyId: target.leyId,
    navContext: target.navContext,
    returnView: target.returnView
  });
}

// ============================================================================
// VISTA PRINCIPAL DE TESTS
// ============================================================================
function renderTestsView(container) {
  if (ui.activeTest) {
    if (ui.activeTest.finished) renderTestResults(container);
    else renderActiveTest(container);
    return;
  }

  container.innerHTML = `
    ${ui.testReturnTarget ? `
      <div class="mb-3">
        <button onclick="returnFromTests()" class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
          ← Volver a ${esc(ui.testReturnTarget.label)}
        </button>
      </div>
    ` : ''}

    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Tests</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">Practica por oposición, bloque, tema, subtema, ley, sección, artículo o fuente</p>
      </div>
      <div class="flex items-center gap-2">
        <button onclick="openQuestionModal()" class="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">+ Añadir pregunta</button>
        <button onclick="openImportQuestionsModal()" class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold">Importar Excel / CSV</button>
      </div>
    </div>

    <div class="flex gap-2 mb-5 border-b border-slate-200 dark:border-slate-800 pb-3">
      <button onclick="ui.testsTab='lanzar'; render()" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold ${ui.testsTab === 'lanzar' ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}">Lanzar Test</button>
      <button onclick="ui.testsTab='banco'; render()" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold ${ui.testsTab === 'banco' ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}">Banco de Preguntas (${db.preguntas_test.length})</button>
    </div>

    <div id="tests-tab-body"></div>
  `;

  const body = document.getElementById('tests-tab-body');
  if (ui.testsTab === 'lanzar') renderTestLauncher(body);
  else renderQuestionBank(body);
}

function renderTestLauncher(container) {
  const cfg = ui.testConfig;
  const scopePool = collectQuestionsForScopeOnly(cfg);
  const availableFuentes = getAllFuentes(scopePool);
  if (cfg.fuente && !availableFuentes.includes(cfg.fuente)) {
    availableFuentes.unshift(cfg.fuente);
  }
  const availablePool = collectQuestionsForConfig(cfg);

  // Opciones dinámicas de Bloque / Tema / Subtema si scopeType === 'oposicion'
  const opoTemas = cfg.opoId ? getOpoTemas(cfg.opoId) : [];
  const bloques = [...new Set(opoTemas.map(t => t.bloque || 'General'))];
  const temasAfterBloque = cfg.bloque ? opoTemas.filter(t => (t.bloque || 'General') === cfg.bloque) : opoTemas;
  const subsAfterTema = cfg.temaId
    ? getTemaSubtemas(cfg.temaId)
    : (cfg.opoId
      ? db.temario_subtemas.filter(s => s.oposicion_id === cfg.opoId && (!cfg.bloque || (s.bloque || 'General') === cfg.bloque))
      : []);

  // Opciones dinámicas en cascada Ley → Nivel 1 → Nivel 2 → Nivel 3 → Artículo
  const leySecs = cfg.leyId ? getLeySecciones(cfg.leyId) : [];
  const secL1List = leySecs.filter(s => s.nivel === 1);
  const secL2List = cfg.secL1Id ? leySecs.filter(s => s.nivel === 2 && s.parent_id === cfg.secL1Id) : [];
  const secL3List = cfg.secL2Id ? leySecs.filter(s => s.nivel === 3 && s.parent_id === cfg.secL2Id) : [];
  let leyArts = cfg.leyId ? db.articulos.filter(a => a.ley_id === cfg.leyId).sort((a, b) => a.numero_orden - b.numero_orden) : [];
  const activeSecId = cfg.secL3Id || cfg.secL2Id || cfg.secL1Id;
  if (activeSecId) {
    const validSecs = new Set(getSeccionDescendantIds(activeSecId));
    leyArts = leyArts.filter(a => validSecs.has(a.seccion_id));
  }

  container.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div class="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5">
        <div>
          <label class="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">1. Ámbito del Test</label>
          <div class="grid grid-cols-3 gap-2 mb-3">
            ${[['oposicion', 'Por Oposición'], ['ley', 'Por Ley / Sección'], ['all', 'Todo el banco']].map(([k, lbl]) => `
              <button onclick="ui.testConfig.scopeType='${k}'; ui.testConfig.fuente=''; render()" class="py-2 px-3 rounded-xl text-xs font-semibold border transition ${cfg.scopeType === k ? 'bg-slate-900 text-white dark:bg-blue-600 border-transparent' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">${lbl}</button>
            `).join('')}
          </div>

          ${cfg.scopeType === 'oposicion' ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold mb-1">Oposición</label>
                <select onchange="ui.testConfig.opoId=this.value; ui.testConfig.bloque=''; ui.testConfig.temaId=''; ui.testConfig.subtemaId=''; ui.testConfig.fuente=''; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                  <option value="">Selecciona oposición...</option>
                  ${db.oposiciones.map(o => `<option value="${o.id}" ${cfg.opoId === o.id ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold mb-1">Bloque (opcional)</label>
                <select onchange="ui.testConfig.bloque=this.value; ui.testConfig.temaId=''; ui.testConfig.subtemaId=''; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                  <option value="">Todos los bloques</option>
                  ${bloques.map(b => `<option value="${esc(b)}" ${cfg.bloque === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold mb-1">Tema (opcional)</label>
                <select onchange="ui.testConfig.temaId=this.value; ui.testConfig.subtemaId=''; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                  <option value="">Todos los temas</option>
                  ${temasAfterBloque.map(t => `<option value="${t.id}" ${cfg.temaId === t.id ? 'selected' : ''}>Tema ${esc(t.tema_num)} · ${esc((t.titulo || '').slice(0, 60))}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold mb-1">Subtema (opcional)</label>
                <select onchange="ui.testConfig.subtemaId=this.value; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                  <option value="">Todos los subtemas</option>
                  ${subsAfterTema.map(s => `<option value="${s.id}" ${cfg.subtemaId === s.id ? 'selected' : ''}>#${esc(s.tema_num)} · ${esc(s.titulo)}</option>`).join('')}
                </select>
              </div>
            </div>
          ` : ''}

          ${cfg.scopeType === 'ley' ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold mb-1">Ley</label>
                <select onchange="ui.testConfig.leyId=this.value; ui.testConfig.secL1Id=''; ui.testConfig.secL2Id=''; ui.testConfig.secL3Id=''; ui.testConfig.articuloId=''; ui.testConfig.fuente=''; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                  <option value="">Selecciona ley...</option>
                  ${db.leyes.map(l => `<option value="${l.id}" ${cfg.leyId === l.id ? 'selected' : ''}>${esc(l.nombre_corto || l.nombre)}</option>`).join('')}
                </select>
              </div>
              ${secL1List.length ? `
                <div>
                  <label class="block text-xs font-semibold mb-1">Sección Nivel 1 (opcional)</label>
                  <select onchange="ui.testConfig.secL1Id=this.value; ui.testConfig.secL2Id=''; ui.testConfig.secL3Id=''; ui.testConfig.articuloId=''; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                    <option value="">Toda la ley</option>
                    ${secL1List.map(s => `<option value="${s.id}" ${cfg.secL1Id === s.id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}
              ${secL2List.length ? `
                <div>
                  <label class="block text-xs font-semibold mb-1">Sección Nivel 2 (opcional)</label>
                  <select onchange="ui.testConfig.secL2Id=this.value; ui.testConfig.secL3Id=''; ui.testConfig.articuloId=''; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                    <option value="">Todo el Nivel 1</option>
                    ${secL2List.map(s => `<option value="${s.id}" ${cfg.secL2Id === s.id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}
              ${secL3List.length ? `
                <div>
                  <label class="block text-xs font-semibold mb-1">Sección Nivel 3 (opcional)</label>
                  <select onchange="ui.testConfig.secL3Id=this.value; ui.testConfig.articuloId=''; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                    <option value="">Todo el Nivel 2</option>
                    ${secL3List.map(s => `<option value="${s.id}" ${cfg.secL3Id === s.id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
                  </select>
                </div>
              ` : ''}
              <div>
                <label class="block text-xs font-semibold mb-1">Artículo (opcional)</label>
                <select ${!leyArts.length ? 'disabled' : ''} onchange="ui.testConfig.articuloId=this.value; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm disabled:opacity-50">
                  <option value="">Todos los artículos</option>
                  ${leyArts.map(a => `<option value="${a.id}" ${cfg.articuloId === a.id ? 'selected' : ''}>Artículo ${esc(a.numero)}</option>`).join('')}
                </select>
              </div>
            </div>
          ` : ''}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
          ${availableFuentes.length ? `
            <div class="sm:col-span-2">
              <label class="block text-xs font-semibold mb-1">Fuente / Convocatoria (opcional)</label>
              <select onchange="ui.testConfig.fuente=this.value; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                <option value="">Todas las fuentes</option>
                ${availableFuentes.map(f => `<option value="${esc(f)}" ${cfg.fuente === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
              </select>
            </div>
          ` : ''}
          <div>
            <label class="block text-xs font-semibold mb-1">Filtro de preguntas</label>
            <select onchange="ui.testConfig.filterMode=this.value; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              <option value="all" ${cfg.filterMode === 'all' ? 'selected' : ''}>Todas</option>
              <option value="failed" ${cfg.filterMode === 'failed' ? 'selected' : ''}>Solo falladas alguna vez</option>
              <option value="most_failed" ${cfg.filterMode === 'most_failed' ? 'selected' : ''}>Priorizar más falladas</option>
              <option value="unseen" ${cfg.filterMode === 'unseen' ? 'selected' : ''}>Nunca respondidas</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Cantidad de preguntas</label>
            <select onchange="ui.testConfig.quantity=this.value; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              ${[['10','10 preguntas'],['20','20 preguntas'],['30','30 preguntas'],['50','50 preguntas'],['all','Todas las disponibles']].map(([v, l]) => `<option value="${v}" ${cfg.quantity === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Modo de corrección</label>
            <select onchange="ui.testConfig.mode=this.value; render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              <option value="inmediata" ${cfg.mode === 'inmediata' ? 'selected' : ''}>Corrección inmediata</option>
              <option value="examen" ${cfg.mode === 'examen' ? 'selected' : ''}>Modo examen (corrige al final)</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Penalización por fallo</label>
            <select onchange="ui.testConfig.penalty=parseFloat(this.value); render()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              <option value="0" ${cfg.penalty === 0 ? 'selected' : ''}>Sin penalización (0)</option>
              <option value="0.25" ${cfg.penalty === 0.25 ? 'selected' : ''}>-1/4 (-0.25)</option>
              <option value="0.33" ${cfg.penalty === 0.33 ? 'selected' : ''}>-1/3 (-0.33)</option>
              <option value="0.5" ${cfg.penalty === 0.5 ? 'selected' : ''}>-1/2 (-0.50)</option>
            </select>
          </div>
        </div>

        <div class="flex flex-wrap gap-5 pt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <label class="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" ${cfg.shuffleQuestions ? 'checked' : ''} onchange="ui.testConfig.shuffleQuestions=this.checked" class="rounded" /> Barajar preguntas
          </label>
          <label class="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" ${cfg.shuffleOptions ? 'checked' : ''} onchange="ui.testConfig.shuffleOptions=this.checked" class="rounded" /> Barajar opciones
          </label>
        </div>
      </div>

      <!-- Tarjeta resumen y botón Comenzar -->
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-col justify-between">
        <div>
          <div class="text-xs font-bold uppercase tracking-wider text-slate-400">Disponibles con estos filtros</div>
          <div class="text-5xl font-bold mt-2 ${availablePool.length > 0 ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300'}">${availablePool.length}</div>
          <p class="text-xs text-slate-500 mt-2">
            Incluye preguntas vinculadas directamente al ámbito seleccionado (oposición, tema, subtema, ley, sección, artículo o fuente).
          </p>
        </div>
        <button onclick="startConfiguredTest()" ${availablePool.length === 0 ? 'disabled' : ''} class="mt-6 w-full py-3.5 rounded-2xl bg-slate-900 dark:bg-blue-600 hover:opacity-90 disabled:opacity-35 text-white font-bold text-sm transition shadow-sm">
          Comenzar Test
        </button>
      </div>
    </div>
  `;
}

function startConfiguredTest(customItems = null) {
  const cfg = { ...ui.testConfig };
  let pool = customItems ? [...customItems] : collectQuestionsForConfig(cfg);
  if (!pool.length) { showToast('No hay preguntas disponibles con esos filtros', 'warn'); return; }

  if (cfg.shuffleQuestions && cfg.filterMode !== 'most_failed') pool = shuffleArr(pool);
  if (!customItems && cfg.quantity !== 'all') pool = pool.slice(0, parseInt(cfg.quantity, 10));

  const items = pool.map(q => {
    const opts = [
      { key: 'A', text: q.opcion_a },
      { key: 'B', text: q.opcion_b },
      { key: 'C', text: q.opcion_c },
      { key: 'D', text: q.opcion_d }
    ];
    return { q, options: cfg.shuffleOptions ? shuffleArr(opts) : opts };
  });

  stopTestTimer();
  ui.activeTest = {
    items, idx: 0, answers: {}, revealed: {}, startedAt: Date.now(), elapsedSec: 0,
    finished: false, reviewFilter: 'all', config: cfg
  };
  testTimerInterval = setInterval(() => {
    if (ui.activeTest && !ui.activeTest.finished) {
      ui.activeTest.elapsedSec = Math.floor((Date.now() - ui.activeTest.startedAt) / 1000);
      const tEl = document.getElementById('test-timer-display');
      if (tEl) tEl.textContent = formatDuration(ui.activeTest.elapsedSec);
    }
  }, 1000);
  render();
}

function renderActiveTest(container) {
  const t = ui.activeTest;
  const item = t.items[t.idx];
  const q = item.q;
  const chosen = t.answers[q.id];
  const isRevealed = Boolean(t.revealed[q.id]);
  const pct = Math.round(((t.idx + 1) / t.items.length) * 100);

  container.innerHTML = `
    <div class="max-w-3xl mx-auto">
      <div class="flex items-center justify-between gap-3 mb-4">
        <button onclick="confirmAbortTest()" class="text-xs font-semibold text-slate-500 hover:text-rose-600">✕ Salir del test</button>
        <div class="flex items-center gap-3 text-xs font-semibold">
          <span class="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800">Pregunta ${t.idx + 1} / ${t.items.length}</span>
          <span id="test-timer-display" class="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 font-mono">${formatDuration(t.elapsedSec)}</span>
        </div>
      </div>

      <div class="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden mb-6">
        <div class="h-full bg-blue-600 transition-all" style="width:${pct}%"></div>
      </div>

      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs">
        ${q.fuente ? `
          <div class="mb-3">
            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 text-[11px] font-semibold">
              📌 ${esc(q.fuente)}
            </span>
          </div>
        ` : ''}

        <h2 class="text-base sm:text-lg font-bold leading-snug mb-5">${esc(q.enunciado)}</h2>

        <div class="space-y-2.5">
          ${item.options.map((opt, i) => {
            const letter = ['A','B','C','D'][i];
            let style = 'border-slate-200 dark:border-slate-700 hover:border-blue-500';
            if (isRevealed) {
              if (opt.key === q.correcta) style = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100';
              else if (chosen === opt.key) style = 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100';
            } else if (chosen === opt.key) {
              style = 'border-blue-600 bg-blue-50 dark:bg-blue-950/40';
            }
            return `
              <button onclick="selectTestOption('${q.id}', '${opt.key}')" ${isRevealed ? 'disabled' : ''}
                class="w-full text-left p-3.5 rounded-2xl border-2 text-sm transition flex items-start gap-3 ${style}">
                <span class="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs font-bold shrink-0">${letter}</span>
                <span>${esc(opt.text)}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${isRevealed ? `
          <div class="mt-5 p-4 rounded-2xl ${chosen === q.correcta ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900' : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900'} border text-xs space-y-2">
            <div class="font-bold text-sm">${chosen === q.correcta ? '✓ ¡Correcto!' : '✕ Incorrecto'}</div>
            ${q.explicacion_fallo ? `<p class="text-slate-700 dark:text-slate-300 leading-relaxed">${esc(q.explicacion_fallo)}</p>` : ''}
            ${q.articulo_id ? `<button onclick="openArticleQuickModal('${q.articulo_id}')" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-semibold">📖 Ver artículo</button>` : ''}
          </div>
        ` : ''}

        <div class="flex items-center justify-between gap-2 mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button onclick="ui.activeTest.idx--; render()" ${t.idx === 0 ? 'disabled' : ''} class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-35">← Anterior</button>
          <div class="flex gap-2">
            ${t.config.mode === 'examen' && chosen ? `<button onclick="delete ui.activeTest.answers['${q.id}']; render()" class="px-3 py-2 rounded-xl text-xs text-slate-500 hover:underline">Dejar en blanco</button>` : ''}
            ${t.idx < t.items.length - 1
              ? `<button onclick="ui.activeTest.idx++; render()" class="px-5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">Siguiente →</button>`
              : `<button onclick="finishActiveTest()" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Finalizar y corregir</button>`}
          </div>
        </div>
      </div>
    </div>
  `;
}

async function selectTestOption(qId, optKey) {
  const t = ui.activeTest;
  if (!t || t.revealed[qId]) return;
  t.answers[qId] = optKey;
  if (t.config.mode === 'inmediata') {
    t.revealed[qId] = true;
    const q = db.preguntas_test.find(x => x.id === qId);
    if (q) {
      const ok = optKey === q.correcta;
      try {
        await dbUpdate('preguntas_test', q.id, {
          aciertos: (q.aciertos || 0) + (ok ? 1 : 0),
          fallos: (q.fallos || 0) + (ok ? 0 : 1),
          ultima_vez: new Date().toISOString()
        });
      } catch (_) {}
    }
  }
  render();
}

async function finishActiveTest() {
  const t = ui.activeTest;
  stopTestTimer();
  t.finished = true;

  if (t.config.mode === 'examen') {
    for (const item of t.items) {
      const ans = t.answers[item.q.id];
      if (!ans) continue;
      const ok = ans === item.q.correcta;
      try {
        await dbUpdate('preguntas_test', item.q.id, {
          aciertos: (item.q.aciertos || 0) + (ok ? 1 : 0),
          fallos: (item.q.fallos || 0) + (ok ? 0 : 1),
          ultima_vez: new Date().toISOString()
        });
      } catch (_) {}
    }
  }
  render();
}

function confirmAbortTest() {
  confirmDialog('Salir del test', '¿Quieres abandonar el test actual?', () => {
    stopTestTimer();
    ui.activeTest = null;
    render();
  });
}

function renderTestResults(container) {
  const t = ui.activeTest;
  let aciertos = 0, fallos = 0, blanco = 0;
  const failedQuestions = [];

  t.items.forEach(item => {
    const ans = t.answers[item.q.id];
    if (!ans) blanco++;
    else if (ans === item.q.correcta) aciertos++;
    else { fallos++; failedQuestions.push(item.q); }
  });

  const neta = Math.max(0, aciertos - (fallos * t.config.penalty));
  const nota10 = t.items.length ? ((neta / t.items.length) * 10).toFixed(2) : '0.00';

  const visibleItems = t.reviewFilter === 'failed'
    ? t.items.filter(it => t.answers[it.q.id] && t.answers[it.q.id] !== it.q.correcta)
    : t.items;

  container.innerHTML = `
    <div class="max-w-4xl mx-auto space-y-6">
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 text-center">
        <div class="text-xs font-bold uppercase tracking-wider text-slate-400">Resultado del Test · ${formatDuration(t.elapsedSec)}</div>
        <div class="text-5xl font-bold mt-2 ${parseFloat(nota10) >= 5 ? 'text-emerald-600' : 'text-rose-600'}">${nota10} <span class="text-xl text-slate-400">/ 10</span></div>
        <div class="text-xs text-slate-500 mt-1">Puntuación neta: ${neta.toFixed(2)} / ${t.items.length} (penalización -${t.config.penalty})</div>

        <div class="grid grid-cols-3 gap-3 max-w-md mx-auto mt-5 text-xs">
          <div class="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold">✓ ${aciertos} Aciertos</div>
          <div class="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold">✕ ${fallos} Fallos</div>
          <div class="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">— ${blanco} Blanco</div>
        </div>

        <div class="flex flex-wrap justify-center gap-2 mt-6">
          <button onclick="ui.activeTest=null; render()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">Volver a Tests</button>
          ${ui.testReturnTarget ? `<button onclick="ui.activeTest=null; returnFromTests()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">← Volver a ${esc(ui.testReturnTarget.label)}</button>` : ''}
          ${failedQuestions.length > 0 ? `<button onclick="repeatFailedQuestions()" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Repetir solo las falladas (${failedQuestions.length})</button>` : ''}
        </div>
      </div>

      <div class="flex items-center justify-between">
        <h3 class="font-bold text-base">Revisión</h3>
        <div class="flex gap-1.5">
          <button onclick="ui.activeTest.reviewFilter='all'; render()" class="px-3 py-1 rounded-xl text-xs font-semibold ${t.reviewFilter === 'all' ? 'bg-slate-900 text-white dark:bg-blue-600' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}">Todas (${t.items.length})</button>
          <button onclick="ui.activeTest.reviewFilter='failed'; render()" class="px-3 py-1 rounded-xl text-xs font-semibold ${t.reviewFilter === 'failed' ? 'bg-rose-600 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}">Solo falladas (${fallos})</button>
        </div>
      </div>

      <div class="space-y-3">
        ${visibleItems.map((it, idx) => {
          const ans = t.answers[it.q.id];
          const ok = ans === it.q.correcta;
          const optMap = { A: it.q.opcion_a, B: it.q.opcion_b, C: it.q.opcion_c, D: it.q.opcion_d };
          return `
            <div class="bg-white dark:bg-slate-900 border ${!ans ? 'border-slate-200 dark:border-slate-800' : (ok ? 'border-emerald-300 dark:border-emerald-800' : 'border-rose-300 dark:border-rose-800')} rounded-2xl p-4 text-xs space-y-2">
              <div class="font-bold text-sm">${idx + 1}. ${esc(it.q.enunciado)}</div>
              ${it.q.fuente ? `<div class="text-[11px] font-semibold text-purple-600 dark:text-purple-400">📌 ${esc(it.q.fuente)}</div>` : ''}
              <div>Tu respuesta: <strong class="${!ans ? 'text-slate-400' : (ok ? 'text-emerald-600' : 'text-rose-600')}">${ans ? esc(optMap[ans]) : 'En blanco'}</strong></div>
              ${!ok ? `<div>Correcta: <strong class="text-emerald-600">${esc(optMap[it.q.correcta])}</strong></div>` : ''}
              ${it.q.explicacion_fallo ? `<div class="text-slate-500 dark:text-slate-400">${esc(it.q.explicacion_fallo)}</div>` : ''}
              ${it.q.articulo_id ? `<button onclick="openArticleQuickModal('${it.q.articulo_id}')" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold">📖 Ver artículo</button>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function repeatFailedQuestions() {
  const t = ui.activeTest;
  const failed = t.items.filter(it => t.answers[it.q.id] && t.answers[it.q.id] !== it.q.correcta).map(it => it.q);
  startConfiguredTest(failed);
}

// ============================================================================
// BANCO DE PREGUNTAS (CON CASCADA 3 NIVELES + FILTRO FUENTE)
// ============================================================================
function renderQuestionBank(container) {
  const qNorm = norm(ui.bankSearch);
  const bankSecs = ui.bankFilterLeyId ? getLeySecciones(ui.bankFilterLeyId) : [];
  const bankL1s = bankSecs.filter(s => s.nivel === 1);
  const bankL2s = ui.bankFilterSecL1Id ? bankSecs.filter(s => s.nivel === 2 && s.parent_id === ui.bankFilterSecL1Id) : [];
  const bankL3s = ui.bankFilterSecL2Id ? bankSecs.filter(s => s.nivel === 3 && s.parent_id === ui.bankFilterSecL2Id) : [];
  const allFuentes = getAllFuentes();

  const filtered = db.preguntas_test.filter(q => {
    if (qNorm && !norm(q.enunciado).includes(qNorm) && !norm(q.explicacion_fallo).includes(qNorm) && !norm(q.fuente).includes(qNorm)) return false;
    if (ui.bankFilterFuente && String(q.fuente || '').trim() !== ui.bankFilterFuente) return false;
    if (ui.bankFilterLeyId && getQuestionLeyId(q) !== ui.bankFilterLeyId) return false;

    const deepestSec = ui.bankFilterSecL3Id || ui.bankFilterSecL2Id || ui.bankFilterSecL1Id;
    if (deepestSec) {
      const validSecs = new Set(getSeccionDescendantIds(deepestSec));
      if (!validSecs.has(getQuestionSeccionId(q))) return false;
    }

    if (ui.bankFilterOpoId) {
      const validIds = new Set(collectQuestionsForOpo(ui.bankFilterOpoId).map(x => x.id));
      if (!validIds.has(q.id)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="flex flex-wrap gap-2 mb-4">
      <input type="search" value="${esc(ui.bankSearch)}" oninput="ui.bankSearch=this.value; render()" placeholder="Buscar enunciado, explicación o fuente..." class="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
      <select onchange="ui.bankFilterOpoId=this.value; render()" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
        <option value="">Todas las oposiciones</option>
        ${db.oposiciones.map(o => `<option value="${o.id}" ${ui.bankFilterOpoId === o.id ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}
      </select>
      <select onchange="ui.bankFilterLeyId=this.value; ui.bankFilterSecL1Id=''; ui.bankFilterSecL2Id=''; ui.bankFilterSecL3Id=''; render()" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
        <option value="">Todas las leyes</option>
        ${db.leyes.map(l => `<option value="${l.id}" ${ui.bankFilterLeyId === l.id ? 'selected' : ''}>${esc(l.nombre_corto || l.nombre)}</option>`).join('')}
      </select>
      ${bankL1s.length ? `
        <select onchange="ui.bankFilterSecL1Id=this.value; ui.bankFilterSecL2Id=''; ui.bankFilterSecL3Id=''; render()" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
          <option value="">Todos los Nivel 1</option>
          ${bankL1s.map(s => `<option value="${s.id}" ${ui.bankFilterSecL1Id === s.id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
        </select>
      ` : ''}
      ${bankL2s.length ? `
        <select onchange="ui.bankFilterSecL2Id=this.value; ui.bankFilterSecL3Id=''; render()" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
          <option value="">Todos los Nivel 2</option>
          ${bankL2s.map(s => `<option value="${s.id}" ${ui.bankFilterSecL2Id === s.id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
        </select>
      ` : ''}
      ${bankL3s.length ? `
        <select onchange="ui.bankFilterSecL3Id=this.value; render()" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
          <option value="">Todos los Nivel 3</option>
          ${bankL3s.map(s => `<option value="${s.id}" ${ui.bankFilterSecL3Id === s.id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
        </select>
      ` : ''}
      ${allFuentes.length ? `
        <select onchange="ui.bankFilterFuente=this.value; render()" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
          <option value="">Todas las fuentes</option>
          ${allFuentes.map(f => `<option value="${esc(f)}" ${ui.bankFilterFuente === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
        </select>
      ` : ''}
    </div>

    <div class="space-y-2.5">
      ${filtered.length === 0 ? `<div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-sm text-slate-500">No hay preguntas que coincidan.</div>` : filtered.map(q => {
        const leyId = getQuestionLeyId(q);
        const ley = leyId ? db.leyes.find(l => l.id === leyId) : null;
        const secId = getQuestionSeccionId(q);
        const secPath = getSeccionPath(secId);
        const art = q.articulo_id ? db.articulos.find(a => a.id === q.articulo_id) : null;
        const sub = q.subtema_id ? db.temario_subtemas.find(s => s.id === q.subtema_id) : null;
        const tema = q.tema_id ? db.temario_temas.find(t => t.id === q.tema_id) : null;
        return `
          <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="font-semibold text-sm">${esc(q.enunciado)}</div>
              <div class="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-500">
                <span class="font-bold text-emerald-600">Correcta: ${esc(q.correcta)}</span>
                <span>· ✓ ${q.aciertos || 0} / ✕ ${q.fallos || 0}</span>
                ${q.fuente ? `<span class="px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 font-semibold">📌 ${esc(q.fuente)}</span>` : ''}
                ${ley ? `<span class="px-2 py-0.5 rounded font-semibold" style="${getLeyBadgeStyle(ley)}">${esc(ley.nombre_corto || ley.nombre)}${art ? ' · Art. ' + esc(art.numero) : ''}</span>` : ''}
                ${secPath.label ? `<span class="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300">${esc(secPath.label)}</span>` : ''}
                ${tema && !sub ? `<span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">Tema ${esc(tema.tema_num)}</span>` : ''}
                ${sub ? `<span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">${esc(sub.titulo)}</span>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button onclick="openQuestionModal('${q.id}')" class="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">Editar</button>
              <button onclick="confirmDeleteQuestion('${q.id}')" class="px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs">Borrar</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// ============================================================================
// MODAL: CREAR / EDITAR PREGUNTA (CASCADA 3 NIVELES + TEMA/SUBTEMA + FUENTE)
// ============================================================================
function openQuestionModal(qId = null, prefill = {}) {
  const q = qId ? db.preguntas_test.find(x => x.id === qId) : {};
  const initLeyId = prefill.leyId || getQuestionLeyId(q) || '';
  const initSecId = prefill.seccionId || getQuestionSeccionId(q) || '';
  const initSecPath = getSeccionPath(initSecId);
  const initArtId = prefill.articuloId || q.articulo_id || '';
  const initSub = q.subtema_id ? db.temario_subtemas.find(s => s.id === q.subtema_id) : null;
  const initTema = q.tema_id
    ? db.temario_temas.find(t => t.id === q.tema_id)
    : (initSub?.tema_id ? db.temario_temas.find(t => t.id === initSub.tema_id) : null);
  const initOpoId = prefill.opoId || initTema?.oposicion_id || initSub?.oposicion_id || '';
  const initTemaId = prefill.temaId || initTema?.id || '';
  const initSubId = prefill.subtemaId || q.subtema_id || '';
  const fuentesList = getAllFuentes();

  openModal(qId ? 'Editar pregunta' : 'Nueva pregunta de test', `
    <form onsubmit="saveQuestionForm(event, '${qId || ''}')" class="space-y-3">
      <div>
        <label class="block text-xs font-semibold mb-1">Enunciado *</label>
        <textarea name="enunciado" required rows="3" class="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">${esc(q.enunciado || '')}</textarea>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <input name="opcion_a" required value="${esc(q.opcion_a || '')}" placeholder="Opción A *" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
        <input name="opcion_b" required value="${esc(q.opcion_b || '')}" placeholder="Opción B *" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
        <input name="opcion_c" required value="${esc(q.opcion_c || '')}" placeholder="Opción C *" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
        <input name="opcion_d" required value="${esc(q.opcion_d || '')}" placeholder="Opción D *" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label class="block text-xs font-semibold mb-1">Correcta *</label>
          <select name="correcta" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold">
            ${['A','B','C','D'].map(l => `<option value="${l}" ${(q.correcta || 'A') === l ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="block text-xs font-semibold mb-1">Fuente (opcional)</label>
          <input name="fuente" list="fuentes-datalist" value="${esc(q.fuente || '')}" placeholder="Ej. Examen CAM C1 2026" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          <datalist id="fuentes-datalist">
            ${fuentesList.map(f => `<option value="${esc(f)}"></option>`).join('')}
          </datalist>
        </div>
      </div>

      <div>
        <label class="block text-xs font-semibold mb-1">Explicación (opcional)</label>
        <input name="explicacion_fallo" value="${esc(q.explicacion_fallo || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        <div class="space-y-1.5">
          <label class="block text-xs font-semibold">Vincular a Ley / Sección / Artículo</label>
          <select id="q-ley-sel" onchange="fillQSecL1Select(this.value)" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
            <option value="">Sin ley</option>
            ${db.leyes.map(l => `<option value="${l.id}" ${l.id === initLeyId ? 'selected' : ''}>${esc(l.nombre_corto || l.nombre)}</option>`).join('')}
          </select>
          <select id="q-l1-sel" onchange="fillQSecL2Select(document.getElementById('q-ley-sel').value, this.value)" class="hidden w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"></select>
          <select id="q-l2-sel" onchange="fillQSecL3Select(document.getElementById('q-ley-sel').value, document.getElementById('q-l1-sel').value, this.value)" class="hidden w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"></select>
          <select id="q-l3-sel" onchange="fillQArtSelect(document.getElementById('q-ley-sel').value, document.getElementById('q-l1-sel').value, document.getElementById('q-l2-sel').value, this.value)" class="hidden w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"></select>
          <select id="q-art-sel" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs disabled:opacity-50"></select>
        </div>
        <div class="space-y-1.5">
          <label class="block text-xs font-semibold">Vincular a Oposición / Tema / Subtema</label>
          <select id="q-opo-sel" onchange="fillQTemaSelect(this.value)" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
            <option value="">Sin oposición directa</option>
            ${db.oposiciones.map(o => `<option value="${o.id}" ${o.id === initOpoId ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}
          </select>
          <select id="q-tema-sel" onchange="fillQSubSelect(document.getElementById('q-opo-sel').value, this.value)" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs disabled:opacity-50"></select>
          <select id="q-sub-sel" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs disabled:opacity-50"></select>
        </div>
      </div>

      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
      </div>
    </form>
  `, 'max-w-2xl');

  fillQSecL1Select(initLeyId, initSecPath.l1Id, initSecPath.l2Id, initSecPath.l3Id, initArtId);
  fillQTemaSelect(initOpoId, initTemaId, initSubId);
}

function fillQSecL1Select(leyId, selectedL1 = '', selectedL2 = '', selectedL3 = '', selectedArt = '') {
  const l1Sel = document.getElementById('q-l1-sel');
  if (!l1Sel) return;
  const l1s = leyId ? getLeySecciones(leyId).filter(s => s.nivel === 1) : [];
  l1Sel.innerHTML = `<option value="">Sin sección Nivel 1 (toda la ley)</option>` +
    l1s.map(s => `<option value="${s.id}" ${s.id === selectedL1 ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('');
  l1Sel.classList.toggle('hidden', !leyId || !l1s.length);
  fillQSecL2Select(leyId, selectedL1, selectedL2, selectedL3, selectedArt);
}

function fillQSecL2Select(leyId, l1Id = '', selectedL2 = '', selectedL3 = '', selectedArt = '') {
  const l2Sel = document.getElementById('q-l2-sel');
  if (!l2Sel) return;
  const l2s = (leyId && l1Id) ? getLeySecciones(leyId).filter(s => s.nivel === 2 && s.parent_id === l1Id) : [];
  l2Sel.innerHTML = `<option value="">Sin sección Nivel 2</option>` +
    l2s.map(s => `<option value="${s.id}" ${s.id === selectedL2 ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('');
  l2Sel.classList.toggle('hidden', !l1Id || !l2s.length);
  fillQSecL3Select(leyId, l1Id, selectedL2, selectedL3, selectedArt);
}

function fillQSecL3Select(leyId, l1Id = '', l2Id = '', selectedL3 = '', selectedArt = '') {
  const l3Sel = document.getElementById('q-l3-sel');
  if (!l3Sel) return;
  const l3s = (leyId && l2Id) ? getLeySecciones(leyId).filter(s => s.nivel === 3 && s.parent_id === l2Id) : [];
  l3Sel.innerHTML = `<option value="">Sin sección Nivel 3</option>` +
    l3s.map(s => `<option value="${s.id}" ${s.id === selectedL3 ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('');
  l3Sel.classList.toggle('hidden', !l2Id || !l3s.length);
  fillQArtSelect(leyId, l1Id, l2Id, selectedL3, selectedArt);
}

function fillQArtSelect(leyId, l1Id = '', l2Id = '', l3Id = '', selectedId = '') {
  const sel = document.getElementById('q-art-sel');
  if (!sel) return;
  let arts = leyId ? db.articulos.filter(a => a.ley_id === leyId).sort((a, b) => a.numero_orden - b.numero_orden) : [];
  const activeSec = l3Id || l2Id || l1Id;
  if (activeSec) {
    const validSecs = new Set(getSeccionDescendantIds(activeSec));
    arts = arts.filter(a => validSecs.has(a.seccion_id) || a.id === selectedId);
  }
  sel.innerHTML = `<option value="">Sin artículo concreto</option>` +
    arts.map(a => `<option value="${a.id}" ${a.id === selectedId ? 'selected' : ''}>Artículo ${esc(a.numero)}</option>`).join('');
  sel.disabled = !leyId || !arts.length;
}

function fillQTemaSelect(opoId, selectedTemaId = '', selectedSubId = '') {
  const temaSel = document.getElementById('q-tema-sel');
  if (!temaSel) return;
  const temas = opoId ? getOpoTemas(opoId) : [];
  temaSel.innerHTML = `<option value="">Sin tema concreto</option>` +
    temas.map(t => `<option value="${t.id}" ${t.id === selectedTemaId ? 'selected' : ''}>${esc(t.bloque)} · Tema ${esc(t.tema_num)} — ${esc((t.titulo || '').slice(0, 45))}</option>`).join('');
  temaSel.disabled = !opoId || !temas.length;
  fillQSubSelect(opoId, selectedTemaId, selectedSubId);
}

function fillQSubSelect(opoId, temaId = '', selectedId = '') {
  const sel = document.getElementById('q-sub-sel');
  if (!sel) return;
  const subs = temaId
    ? getTemaSubtemas(temaId)
    : (opoId ? db.temario_subtemas.filter(s => s.oposicion_id === opoId) : []);
  sel.innerHTML = `<option value="">Sin subtema concreto</option>` +
    subs.map(s => `<option value="${s.id}" ${s.id === selectedId ? 'selected' : ''}>#${esc(s.tema_num)} · ${esc(s.titulo)}</option>`).join('');
  sel.disabled = !opoId || !subs.length;
}

async function saveQuestionForm(e, qId) {
  e.preventDefault();
  const raw = Object.fromEntries(new FormData(e.target).entries());
  const ley_id = document.getElementById('q-ley-sel')?.value || null;
  const l1Id = document.getElementById('q-l1-sel')?.value || null;
  const l2Id = document.getElementById('q-l2-sel')?.value || null;
  const l3Id = document.getElementById('q-l3-sel')?.value || null;
  const articulo_id = document.getElementById('q-art-sel')?.value || null;
  let tema_id = document.getElementById('q-tema-sel')?.value || null;
  const subtema_id = document.getElementById('q-sub-sel')?.value || null;

  if (!tema_id && subtema_id) {
    const sub = db.temario_subtemas.find(s => s.id === subtema_id);
    if (sub?.tema_id) tema_id = sub.tema_id;
  }

  let seccion_id = l3Id || l2Id || l1Id || null;
  if (!seccion_id && articulo_id) {
    const art = db.articulos.find(a => a.id === articulo_id);
    if (art?.seccion_id) seccion_id = art.seccion_id;
  }

  const payload = {
    enunciado: String(raw.enunciado || '').trim(),
    opcion_a: String(raw.opcion_a || '').trim(),
    opcion_b: String(raw.opcion_b || '').trim(),
    opcion_c: String(raw.opcion_c || '').trim(),
    opcion_d: String(raw.opcion_d || '').trim(),
    correcta: String(raw.correcta || 'A').trim().toUpperCase(),
    explicacion_fallo: String(raw.explicacion_fallo || '').trim(),
    fuente: String(raw.fuente || '').trim(),
    ley_id,
    seccion_id,
    articulo_id,
    tema_id,
    subtema_id
  };

  try {
    if (qId) await dbUpdate('preguntas_test', qId, payload);
    else await dbInsert('preguntas_test', payload);
    closeModal();
    showToast('Pregunta guardada', 'success');
    render();
  } catch (_) {}
}

function confirmDeleteQuestion(qId) {
  confirmDialog('Borrar pregunta', '¿Eliminar esta pregunta del banco?', async () => {
    await dbDelete('preguntas_test', qId);
    render();
  });
}

// ============================================================================
// IMPORTADOR MASIVO DE PREGUNTAS (CON COLUMNAS "LEY" Y "FUENTE")
// ============================================================================
function downloadTestsExcelTemplate() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Enunciado', 'A', 'B', 'C', 'D', 'Correcta', 'Explicacion', 'Ley', 'Articulo_Num', 'Fuente'],
    ['¿Cuál es la forma política del Estado español?', 'República', 'Monarquía parlamentaria', 'Estado federal', 'Confederación', 'B', 'Art. 1.3 CE', 'Constitución', '1', 'Examen CAM C1 2026']
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Tests');
  XLSX.writeFile(wb, 'plantilla_tests.xlsx');
}

function openImportQuestionsModal() {
  const fuentesList = getAllFuentes();
  openModal('Importar preguntas (Excel / CSV / Pegar)', `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-slate-500">Columnas: <strong>Enunciado, A, B, C, D, Correcta, Explicacion, Ley, Articulo_Num, Fuente</strong></p>
        <button onclick="downloadTestsExcelTemplate()" class="text-xs font-semibold text-blue-600 underline">Descargar plantilla Excel de Tests</button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-semibold mb-1">Ley por defecto (si la columna Ley viene vacía)</label>
          <select id="imp-q-ley" onchange="fillImpQSeccion(this.value); updateImportQuestionsPreview()" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
            <option value="">Ninguna</option>
            ${db.leyes.map(l => `<option value="${l.id}">${esc(l.nombre_corto || l.nombre)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold mb-1">Sección por defecto (opcional)</label>
          <select id="imp-q-sec" disabled class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs disabled:opacity-50">
            <option value="">Ninguna</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold mb-1">Subtema por defecto (opcional)</label>
          <select id="imp-q-sub" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
            <option value="">Ninguno</option>
            ${db.temario_subtemas.map(s => {
              const o = db.oposiciones.find(x => x.id === s.oposicion_id);
              return `<option value="${s.id}">${esc(o?.nombre || '')} · #${esc(s.tema_num)} ${esc(s.titulo)}</option>`;
            }).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold mb-1">Fuente por defecto (si viene vacía)</label>
          <input id="imp-q-fuente" list="imp-fuentes-dl" oninput="updateImportQuestionsPreview()" placeholder="Ej. Examen CAM C1 2026" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
          <datalist id="imp-fuentes-dl">
            ${fuentesList.map(f => `<option value="${esc(f)}"></option>`).join('')}
          </datalist>
        </div>
      </div>

      <input type="file" accept=".xlsx,.xls,.csv" onchange="handleQuestionsExcelFile(event)" class="block w-full text-xs" />
      <textarea id="imp-q-ta" rows="7" oninput="updateImportQuestionsPreview()" placeholder="Pega filas separadas por tabulador (desde Excel/Sheets)..." class="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"></textarea>

      <div id="imp-q-preview" class="text-xs font-semibold text-blue-600 dark:text-blue-400">0 preguntas detectadas</div>

      <div class="flex justify-end gap-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button onclick="runImportQuestions()" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Importar lote</button>
      </div>
    </div>
  `, 'max-w-2xl');
}

function fillImpQSeccion(leyId) {
  const sel = document.getElementById('imp-q-sec');
  if (!sel) return;
  const secs = leyId ? getLeySecciones(leyId) : [];
  sel.innerHTML = leyId && secs.length
    ? renderSeccionSelectOptions(leyId)
    : '<option value="">Ninguna</option>';
  sel.disabled = !leyId || !secs.length;
}

function findLeyByText(text) {
  const q = norm(text);
  if (!q) return null;
  return db.leyes.find(l => norm(l.nombre_corto) === q || norm(l.nombre) === q) ||
    db.leyes.find(l => norm(l.nombre_corto).includes(q) || norm(l.nombre).includes(q)) ||
    null;
}

function handleQuestionsExcelFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      if (!rows.length) return;

      const header = rows[0].map(c => norm(c));
      const isOldTemplate = header[0] === 'enunciado' && header.length <= 8 && (header[7] || '').includes('articulo');

      const lines = rows
        .filter(r => r && r.length >= 6 && norm(r[0]) !== 'enunciado')
        .map(r => {
          const cols = r.map(c => String(c ?? '').replace(/\t/g, ' ').trim());
          if (isOldTemplate) {
            return [cols[0], cols[1], cols[2], cols[3], cols[4], cols[5], cols[6] || '', '', cols[7] || '', ''].join('\t');
          }
          return [
            cols[0] || '', cols[1] || '', cols[2] || '', cols[3] || '', cols[4] || '',
            cols[5] || '', cols[6] || '', cols[7] || '', cols[8] || '', cols[9] || ''
          ].join('\t');
        });
      document.getElementById('imp-q-ta').value = lines.join('\n');
      updateImportQuestionsPreview();
    } catch (_) { showToast('No se pudo leer el archivo', 'error'); }
  };
  reader.readAsArrayBuffer(file);
}

function parseQuestionsTextarea() {
  const raw = document.getElementById('imp-q-ta')?.value || '';
  const defaultLeyId = document.getElementById('imp-q-ley')?.value || null;
  const defaultSecId = document.getElementById('imp-q-sec')?.value || null;
  const subId = document.getElementById('imp-q-sub')?.value || null;
  const defaultFuente = String(document.getElementById('imp-q-fuente')?.value || '').trim();
  const subObj = subId ? db.temario_subtemas.find(s => s.id === subId) : null;

  const artsByLey = new Map();
  const getArtMapForLey = (leyId) => {
    if (!leyId) return null;
    if (!artsByLey.has(leyId)) {
      artsByLey.set(leyId, new Map(db.articulos.filter(a => a.ley_id === leyId).map(a => [String(a.numero).toLowerCase(), a])));
    }
    return artsByLey.get(leyId);
  };

  const rows = [];
  raw.split(/\r?\n/).forEach(line => {
    const clean = line.trim();
    if (!clean) return;
    const p = clean.includes('\t') ? clean.split('\t') : clean.split(';');
    if (p.length < 6 || norm(p[0]) === 'enunciado') return;
    const corr = String(p[5] || '').trim().toUpperCase();
    if (!['A','B','C','D'].includes(corr)) return;

    let leyText = '';
    let artText = '';
    let fuenteText = '';

    if (p.length >= 9) {
      leyText = String(p[7] || '').trim();
      artText = String(p[8] || '').trim();
      fuenteText = String(p[9] || '').trim();
    } else if (p.length === 8) {
      const col7 = String(p[7] || '').trim();
      if (col7 && findLeyByText(col7)) leyText = col7;
      else artText = col7;
    }

    const matchedLey = leyText ? findLeyByText(leyText) : null;
    const finalLeyId = matchedLey ? matchedLey.id : defaultLeyId;
    const artMap = getArtMapForLey(finalLeyId);
    const matchedArt = (artMap && artText) ? artMap.get(artText.toLowerCase()) : null;
    const finalSecId = matchedArt?.seccion_id || (finalLeyId === defaultLeyId ? defaultSecId : null) || null;

    rows.push({
      enunciado: p[0].trim(),
      opcion_a: p[1].trim(),
      opcion_b: p[2].trim(),
      opcion_c: p[3].trim(),
      opcion_d: p[4].trim(),
      correcta: corr,
      explicacion_fallo: String(p[6] || '').trim(),
      fuente: fuenteText || defaultFuente,
      ley_id: finalLeyId || null,
      seccion_id: finalSecId,
      articulo_id: matchedArt ? matchedArt.id : null,
      tema_id: subObj?.tema_id || null,
      subtema_id: subId || null
    });
  });
  return rows;
}

function updateImportQuestionsPreview() {
  const rows = parseQuestionsTextarea();
  const el = document.getElementById('imp-q-preview');
  if (!el) return;
  const withLey = rows.filter(r => r.ley_id).length;
  const withArt = rows.filter(r => r.articulo_id).length;
  const withFuente = rows.filter(r => r.fuente).length;
  el.textContent = `${rows.length} pregunta(s) válida(s) · ${withLey} con Ley · ${withArt} con Artículo · ${withFuente} con Fuente`;
}

async function runImportQuestions() {
  const rows = parseQuestionsTextarea();
  if (!rows.length) { showToast('No hay preguntas válidas para importar', 'warn'); return; }
  try {
    await dbInsert('preguntas_test', rows);
    closeModal();
    showToast(`${rows.length} preguntas importadas`, 'success');
    render();
  } catch (_) {}
}
