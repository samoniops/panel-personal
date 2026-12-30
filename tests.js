(() => {
  const App = window.App;
  const Tests = (App.Tests = {
    filters: { leyId: '', l1Id: '', l2Id: '', artId: '', subtemaId: '', search: '' },
    session: null
  });

  /* ==================== HELPERS DE HERENCIA Y CASCADA ==================== */
  function getQuestionLeyId(q) {
    if (q.ley_id) return q.ley_id;
    if (q.articulo_id) {
      const a = App.state.articulos.find((x) => x.id === q.articulo_id);
      if (a) return a.ley_id;
    }
    if (q.seccion_id) {
      const s = App.state.secciones.find((x) => x.id === q.seccion_id);
      if (s) return s.ley_id;
    }
    return '';
  }

  function getQuestionSeccionId(q) {
    if (q.seccion_id) return q.seccion_id;
    if (q.articulo_id) {
      const a = App.state.articulos.find((x) => x.id === q.articulo_id);
      if (a?.seccion_id) return a.seccion_id;
    }
    return '';
  }

  function getSeccionPath(seccionId) {
    if (!seccionId) return { l1Id: '', l2Id: '', label: '' };
    const sec = App.state.secciones.find((s) => s.id === seccionId);
    if (!sec) return { l1Id: '', l2Id: '', label: '' };
    if (sec.nivel === 2 && sec.parent_id) {
      const parent = App.state.secciones.find((s) => s.id === sec.parent_id);
      return {
        l1Id: sec.parent_id,
        l2Id: sec.id,
        label: parent ? `${parent.nombre} › ${sec.nombre}` : sec.nombre
      };
    }
    return { l1Id: sec.id, l2Id: '', label: sec.nombre };
  }

  function formatQuestionLink(q) {
    const parts = [];
    const leyId = getQuestionLeyId(q);
    if (leyId) {
      const ley = App.state.leyes.find((l) => l.id === leyId);
      parts.push(ley?.nombre_corto || ley?.nombre || 'Ley');
    }
    const secId = getQuestionSeccionId(q);
    if (secId) {
      const p = getSeccionPath(secId);
      if (p.label) parts.push(p.label);
    }
    if (q.articulo_id) {
      const a = App.state.articulos.find((x) => x.id === q.articulo_id);
      if (a) parts.push(`Art. ${a.numero}`);
    }
    if (q.subtema_id) {
      const s = App.state.subtemas.find((x) => x.id === q.subtema_id);
      if (s) parts.push(`Subtema: T.${s.tema_num} ${s.titulo}`);
    }
    return parts.length ? parts.join(' • ') : 'Sin vincular';
  }

  function collectQuestionsForScope({ scope, opoId, bloque, temaNum, subtemaId, leyId, seccionId, articuloId }) {
    const all = App.state.preguntas;
    if (scope === 'articulo' && articuloId) {
      return all.filter((q) => q.articulo_id === articuloId);
    }
    if (scope === 'seccion' && seccionId) {
      const validSecs = new Set(App.getSeccionDescendantIds(seccionId));
      return all.filter((q) => {
        if (q.seccion_id && validSecs.has(q.seccion_id)) return true;
        if (q.articulo_id) {
          const a = App.state.articulos.find((x) => x.id === q.articulo_id);
          if (a && validSecs.has(a.seccion_id)) return true;
        }
        return false;
      });
    }
    if (scope === 'ley' && leyId) {
      return all.filter((q) => getQuestionLeyId(q) === leyId);
    }
    if (scope === 'subtema' && subtemaId) {
      const artIds = new Set(App.getArticulosBySubtema(subtemaId).map((a) => a.id));
      return all.filter((q) => q.subtema_id === subtemaId || (q.articulo_id && artIds.has(q.articulo_id)));
    }
    if (scope === 'oposicion' && opoId) {
      let subs = App.getSubtemasByOpo(opoId);
      if (bloque) subs = subs.filter((s) => (s.bloque || 'General') === bloque);
      if (temaNum !== undefined && temaNum !== '' && temaNum !== null) {
        subs = subs.filter((s) => String(s.tema_num) === String(temaNum));
      }
      const subIds = new Set(subs.map((s) => s.id));
      const artIds = new Set(
        App.state.subtemaArticulos.filter((sa) => subIds.has(sa.subtema_id)).map((sa) => sa.articulo_id)
      );
      return all.filter((q) => (q.subtema_id && subIds.has(q.subtema_id)) || (q.articulo_id && artIds.has(q.articulo_id)));
    }
    return [...all];
  }

  /* ==================== SELECTORES EN CASCADA (LEY → N1 → N2 → ART) ==================== */
  function bindCascadeSelects({ leyEl, l1El, l2El, artEl, initial = {}, onChange }) {
    const leyes = App.state.leyes;
    leyEl.innerHTML =
      `<option value="">— Ninguna ley —</option>` +
      leyes.map((l) => `<option value="${l.id}">${App.esc(l.nombre_corto || l.nombre)}</option>`).join('');

    function fillL1(selectedL1 = '') {
      const leyId = leyEl.value;
      if (!leyId) {
        l1El.innerHTML = `<option value="">— Nivel 1 (opcional) —</option>`;
        l1El.disabled = true;
        fillL2('');
        return;
      }
      const l1s = App.getSeccionesByLey(leyId).filter((s) => s.nivel === 1);
      l1El.innerHTML =
        `<option value="">— Toda la ley / Sin Nivel 1 —</option>` +
        l1s.map((s) => `<option value="${s.id}">${App.esc(s.nombre)}</option>`).join('');
      l1El.disabled = !l1s.length;
      l1El.value = selectedL1 || '';
      fillL2(initial.l2Id || '');
    }

    function fillL2(selectedL2 = '') {
      const leyId = leyEl.value;
      const l1Id = l1El.value;
      if (!leyId || !l1Id) {
        l2El.innerHTML = `<option value="">— Nivel 2 (opcional) —</option>`;
        l2El.disabled = true;
        fillArts(initial.artId || '');
        return;
      }
      const l2s = App.getSeccionesByLey(leyId).filter((s) => s.nivel === 2 && s.parent_id === l1Id);
      l2El.innerHTML =
        `<option value="">— Todo el Nivel 1 —</option>` +
        l2s.map((s) => `<option value="${s.id}">${App.esc(s.nombre)}</option>`).join('');
      l2El.disabled = !l2s.length;
      l2El.value = selectedL2 || '';
      fillArts(initial.artId || '');
    }

    function fillArts(selectedArt = '') {
      const leyId = leyEl.value;
      if (!leyId) {
        artEl.innerHTML = `<option value="">— Artículo (opcional) —</option>`;
        artEl.disabled = true;
        return;
      }
      let arts = App.getArticulosByLey(leyId);
      const activeSec = l2El.value || l1El.value;
      if (activeSec) {
        const valid = new Set(App.getSeccionDescendantIds(activeSec));
        arts = arts.filter((a) => valid.has(a.seccion_id));
      }
      artEl.innerHTML =
        `<option value="">— Sin artículo concreto —</option>` +
        arts
          .map((a) => `<option value="${a.id}">Art. ${App.esc(a.numero)}${a.titulo_articulo ? ' — ' + App.esc(a.titulo_articulo) : ''}</option>`)
          .join('');
      artEl.disabled = !arts.length;
      artEl.value = selectedArt || '';
    }

    leyEl.value = initial.leyId || '';
    fillL1(initial.l1Id || '');
    // Limpiar initial para cambios manuales posteriores
    initial = {};

    leyEl.addEventListener('change', () => {
      fillL1('');
      onChange?.();
    });
    l1El.addEventListener('change', () => {
      fillL2('');
      onChange?.();
    });
    l2El.addEventListener('change', () => {
      fillArts('');
      onChange?.();
    });
    artEl.addEventListener('change', () => onChange?.());
  }

  /* ==================== VISTA: BANCO DE TESTS ==================== */
  Tests.renderBank = () => {
    const el = document.getElementById('view-tests');
    const f = Tests.filters;

    const filtered = App.state.preguntas.filter((q) => {
      if (f.leyId && getQuestionLeyId(q) !== f.leyId) return false;
      if (f.l2Id) {
        const secId = getQuestionSeccionId(q);
        if (secId !== f.l2Id) return false;
      } else if (f.l1Id) {
        const valid = new Set(App.getSeccionDescendantIds(f.l1Id));
        if (!valid.has(getQuestionSeccionId(q))) return false;
      }
      if (f.artId && q.articulo_id !== f.artId) return false;
      if (f.search) {
        const txt = `${q.enunciado} ${q.opcion_a} ${q.opcion_b} ${q.opcion_c} ${q.opcion_d}`.toLowerCase();
        if (!txt.includes(f.search.toLowerCase())) return false;
      }
      return true;
    });

    el.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Banco de Tests</h1>
          <p class="page-subtitle">${filtered.length} de ${App.state.preguntas.length} preguntas</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-launch-filtered" ${!filtered.length ? 'disabled' : ''}>▶ Practicar filtradas (${filtered.length})</button>
          <button class="btn" id="btn-new-q">+ Nueva pregunta</button>
          <button class="btn" id="btn-import-q">📥 Importar Excel</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="filter-bar">
          <div>
            <label class="field-label">Ley</label>
            <select id="flt-ley"></select>
          </div>
          <div>
            <label class="field-label">Nivel 1</label>
            <select id="flt-l1"></select>
          </div>
          <div>
            <label class="field-label">Nivel 2</label>
            <select id="flt-l2"></select>
          </div>
          <div>
            <label class="field-label">Artículo</label>
            <select id="flt-art"></select>
          </div>
          <div>
            <label class="field-label">Buscar texto</label>
            <input type="text" id="flt-search" value="${App.esc(f.search)}" placeholder="Palabra clave...">
          </div>
        </div>
      </div>

      ${
        !filtered.length
          ? `<div class="card" style="text-align:center; padding:34px; color:var(--text-muted);">
              No hay preguntas que coincidan con este filtro.
            </div>`
          : `<div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Enunciado y vínculo</th>
                    <th style="width:75px;">Resp.</th>
                    <th style="width:110px;">Historial</th>
                    <th style="width:90px;">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map(
                      (q) => `
                    <tr>
                      <td>
                        <div style="font-weight:500;">${App.esc(q.enunciado)}</div>
                        <div style="font-size:12px; color:var(--text-muted); margin-top:3px;">${App.esc(formatQuestionLink(q))}</div>
                      </td>
                      <td><span class="badge st-dominado">${App.esc(q.correcta)}</span></td>
                      <td style="font-size:12.5px;">✅ ${q.aciertos || 0} / ❌ ${q.fallos || 0}</td>
                      <td><button class="btn btn-xs" data-edit-q="${q.id}">Editar</button></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    `;

    bindCascadeSelects({
      leyEl: el.querySelector('#flt-ley'),
      l1El: el.querySelector('#flt-l1'),
      l2El: el.querySelector('#flt-l2'),
      artEl: el.querySelector('#flt-art'),
      initial: { leyId: f.leyId, l1Id: f.l1Id, l2Id: f.l2Id, artId: f.artId },
      onChange: () => {
        Tests.filters.leyId = el.querySelector('#flt-ley').value;
        Tests.filters.l1Id = el.querySelector('#flt-l1').value;
        Tests.filters.l2Id = el.querySelector('#flt-l2').value;
        Tests.filters.artId = el.querySelector('#flt-art').value;
        Tests.renderBank();
      }
    });

    el.querySelector('#flt-search').addEventListener('input', (e) => {
      Tests.filters.search = e.target.value;
      Tests.renderBank();
    });

    el.querySelector('#btn-new-q').addEventListener('click', () => Tests.openQuestionModal(null));
    el.querySelector('#btn-import-q').addEventListener('click', openImportQuestionsModal);
    el.querySelector('#btn-launch-filtered').addEventListener('click', () => {
      Tests.openLauncher({ scope: 'custom', customQuestions: filtered, title: 'Preguntas filtradas' });
    });

    el.querySelectorAll('[data-edit-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = App.state.preguntas.find((x) => x.id === btn.dataset.editQ);
        if (q) Tests.openQuestionModal(q);
      });
    });
  };

  /* ==================== MODAL: CREAR / EDITAR PREGUNTA (CON CASCADA) ==================== */
  Tests.openQuestionModal = (q) => {
    const isEdit = Boolean(q);
    const cur = q || { correcta: 'A' };
    const initLey = getQuestionLeyId(cur);
    const secPath = getSeccionPath(getQuestionSeccionId(cur));

    const subtemaOpts =
      `<option value="">— Ningún subtema —</option>` +
      App.state.oposiciones
        .map((o) => {
          const subs = App.getSubtemasByOpo(o.id);
          if (!subs.length) return '';
          return `<optgroup label="${App.esc(o.nombre)}">
            ${subs.map((s) => `<option value="${s.id}" ${cur.subtema_id === s.id ? 'selected' : ''}>T.${App.esc(s.tema_num)} — ${App.esc(s.titulo)}</option>`).join('')}
          </optgroup>`;
        })
        .join('');

    App.openModal({
      title: isEdit ? 'Editar pregunta de test' : 'Nueva pregunta de test',
      size: 'modal-lg',
      bodyHtml: `
        <form id="form-q">
          <div class="card" style="background:var(--surface-alt); padding:12px; margin-bottom:14px;">
            <div style="font-size:12.5px; font-weight:700; margin-bottom:8px;">Vincular a Ley / Sección / Artículo</div>
            <div class="form-grid">
              <div class="form-group" style="margin-bottom:0;">
                <label class="field-label">Ley</label>
                <select id="q-ley"></select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="field-label">Nivel 1 (opcional)</label>
                <select id="q-l1"></select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="field-label">Nivel 2 (opcional)</label>
                <select id="q-l2"></select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="field-label">Artículo (opcional)</label>
                <select id="q-art"></select>
              </div>
            </div>
          </div>

          <div class="form-group">
            <label class="field-label">Vincular a Subtema (opcional, para preguntas teóricas sin artículo)</label>
            <select id="q-subtema">${subtemaOpts}</select>
          </div>

          <div class="form-group">
            <label class="field-label">Enunciado *</label>
            <textarea name="enunciado" rows="3" required>${App.esc(cur.enunciado || '')}</textarea>
          </div>

          <div class="form-grid">
            <div class="form-group">
              <label class="field-label">Opción A *</label>
              <input type="text" name="opcion_a" required value="${App.esc(cur.opcion_a || '')}">
            </div>
            <div class="form-group">
              <label class="field-label">Opción B *</label>
              <input type="text" name="opcion_b" required value="${App.esc(cur.opcion_b || '')}">
            </div>
            <div class="form-group">
              <label class="field-label">Opción C *</label>
              <input type="text" name="opcion_c" required value="${App.esc(cur.opcion_c || '')}">
            </div>
            <div class="form-group">
              <label class="field-label">Opción D *</label>
              <input type="text" name="opcion_d" required value="${App.esc(cur.opcion_d || '')}">
            </div>
          </div>

          <div class="form-grid">
            <div class="form-group">
              <label class="field-label">Respuesta correcta *</label>
              <select name="correcta">
                ${['A', 'B', 'C', 'D'].map((l) => `<option value="${l}" ${cur.correcta === l ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="field-label">Explicación / Feedback al fallar</label>
              <input type="text" name="explicacion_fallo" value="${App.esc(cur.explicacion_fallo || '')}" placeholder="Ej. Plazo de 3 meses según art. 21.3">
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn-danger" id="btn-del-q" style="margin-right:auto;">Eliminar</button>` : ''}
        <button type="button" class="btn" id="btn-cancel-q">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-save-q">Guardar</button>
      `
    });

    bindCascadeSelects({
      leyEl: document.getElementById('q-ley'),
      l1El: document.getElementById('q-l1'),
      l2El: document.getElementById('q-l2'),
      artEl: document.getElementById('q-art'),
      initial: { leyId: initLey, l1Id: secPath.l1Id, l2Id: secPath.l2Id, artId: cur.articulo_id || '' }
    });

    document.getElementById('btn-cancel-q').addEventListener('click', App.closeModal);
    document.getElementById('btn-del-q')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta pregunta?')) return;
      const { error } = await App.sb.from('preguntas_test').delete().eq('id', q.id);
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      Tests.renderBank();
      App.toast('Pregunta eliminada', 'success');
    });

    document.getElementById('btn-save-q').addEventListener('click', async () => {
      const fd = new FormData(document.getElementById('form-q'));
      const ley_id = document.getElementById('q-ley').value || null;
      const l1 = document.getElementById('q-l1').value || null;
      const l2 = document.getElementById('q-l2').value || null;
      const articulo_id = document.getElementById('q-art').value || null;
      const subtema_id = document.getElementById('q-subtema').value || null;

      let seccion_id = l2 || l1 || null;
      if (!seccion_id && articulo_id) {
        const art = App.state.articulos.find((a) => a.id === articulo_id);
        if (art?.seccion_id) seccion_id = art.seccion_id;
      }

      const payload = {
        ley_id,
        seccion_id,
        articulo_id,
        subtema_id,
        enunciado: String(fd.get('enunciado') || '').trim(),
        opcion_a: String(fd.get('opcion_a') || '').trim(),
        opcion_b: String(fd.get('opcion_b') || '').trim(),
        opcion_c: String(fd.get('opcion_c') || '').trim(),
        opcion_d: String(fd.get('opcion_d') || '').trim(),
        correcta: String(fd.get('correcta') || 'A').toUpperCase(),
        explicacion_fallo: String(fd.get('explicacion_fallo') || '').trim()
      };

      if (!payload.enunciado || !payload.opcion_a || !payload.opcion_b || !payload.opcion_c || !payload.opcion_d) {
        return App.toast('Rellena el enunciado y las 4 opciones', 'error');
      }

      const { error } = isEdit
        ? await App.sb.from('preguntas_test').update(payload).eq('id', q.id)
        : await App.sb.from('preguntas_test').insert(payload);

      if (error) return App.toast(`Error al guardar: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      Tests.renderBank();
      App.toast('Pregunta guardada', 'success');
    });
  };

  /* ==================== IMPORTADOR EXCEL DE PREGUNTAS ==================== */
  function openImportQuestionsModal() {
    App.openModal({
      title: 'Importar preguntas desde Excel / CSV',
      bodyHtml: `
        <p style="font-size:13px; color:var(--text-muted); margin-top:0;">
          Columnas: <strong>Enunciado, A, B, C, D, Correcta</strong> (A/B/C/D), y opcionalmente <strong>Explicacion, Ley</strong> (nombre corto), <strong>Seccion</strong> y <strong>Articulo</strong> (número).
        </p>
        <div class="form-group">
          <button type="button" class="btn btn-sm" id="btn-dl-q-tpl">⬇ Descargar plantilla Excel</button>
        </div>
        <div class="form-group">
          <label class="field-label">Archivo (.xlsx / .csv)</label>
          <input type="file" id="file-q-xlsx" accept=".xlsx,.xls,.csv">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-cancel-qimp">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-run-qimp">Importar</button>
      `
    });

    document.getElementById('btn-cancel-qimp').addEventListener('click', App.closeModal);
    document.getElementById('btn-dl-q-tpl').addEventListener('click', () => {
      const ws = XLSX.utils.json_to_sheet([
        {
          Enunciado: '¿En qué artículo de la CE se reconoce la igualdad ante la ley?',
          A: 'Artículo 10',
          B: 'Artículo 14',
          C: 'Artículo 15',
          D: 'Artículo 18',
          Correcta: 'B',
          Explicacion: 'Art. 14 CE',
          Ley: 'CE 1978',
          Seccion: '',
          Articulo: '14'
        }
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Preguntas');
      XLSX.writeFile(wb, 'plantilla_tests.xlsx');
    });

    document.getElementById('btn-run-qimp').addEventListener('click', async () => {
      const file = document.getElementById('file-q-xlsx').files[0];
      if (!file) return App.toast('Selecciona un archivo', 'error');
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data);
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);

      const toInsert = rows
        .map((r) => {
          const leyStr = String(r.Ley || r.ley || '').trim().toLowerCase();
          const ley = leyStr
            ? App.state.leyes.find(
                (l) => (l.nombre_corto || '').toLowerCase() === leyStr || (l.nombre || '').toLowerCase() === leyStr
              )
            : null;
          const artStr = String(r.Articulo ?? r.Artículo ?? r.articulo ?? '').trim().toLowerCase();
          const art = ley && artStr ? App.getArticulosByLey(ley.id).find((a) => String(a.numero).toLowerCase() === artStr) : null;
          const secStr = String(r.Seccion || r.Sección || r.seccion || '').trim().toLowerCase();
          const sec = ley && secStr ? App.getSeccionesByLey(ley.id).find((s) => s.nombre.toLowerCase() === secStr) : null;

          const corr = String(r.Correcta || r.correcta || 'A').trim().toUpperCase();
          return {
            ley_id: ley?.id || null,
            seccion_id: sec?.id || art?.seccion_id || null,
            articulo_id: art?.id || null,
            enunciado: String(r.Enunciado || r.enunciado || '').trim(),
            opcion_a: String(r.A ?? r.opcion_a ?? '').trim(),
            opcion_b: String(r.B ?? r.opcion_b ?? '').trim(),
            opcion_c: String(r.C ?? r.opcion_c ?? '').trim(),
            opcion_d: String(r.D ?? r.opcion_d ?? '').trim(),
            correcta: ['A', 'B', 'C', 'D'].includes(corr) ? corr : 'A',
            explicacion_fallo: String(r.Explicacion || r.Explicación || r.explicacion_fallo || '').trim()
          };
        })
        .filter((q) => q.enunciado && q.opcion_a && q.opcion_b && q.opcion_c && q.opcion_d);

      if (!toInsert.length) return App.toast('No se encontraron preguntas válidas en el archivo', 'error');
      const { error } = await App.sb.from('preguntas_test').insert(toInsert);
      if (error) return App.toast(`Error al importar: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      Tests.renderBank();
      App.toast(`${toInsert.length} preguntas importadas`, 'success');
    });
  }

  /* ==================== CONFIGURADOR Y EJECUTOR DE TESTS ==================== */
  Tests.openLauncher = (opts) => {
    const isOpo = opts.scope === 'oposicion';
    const subs = isOpo ? App.getSubtemasByOpo(opts.opoId) : [];
    const bloques = [...new Set(subs.map((s) => s.bloque || 'General'))];
    const temas = [...new Set(subs.map((s) => s.tema_num))].sort((a, b) => a - b);

    App.openModal({
      title: 'Configurar Test',
      bodyHtml: `
        ${
          isOpo
            ? `<div class="form-grid" style="margin-bottom:12px;">
                <div class="form-group" style="margin-bottom:0;">
                  <label class="field-label">Filtrar por Bloque</label>
                  <select id="launch-bloque">
                    <option value="">Todos los bloques</option>
                    ${bloques.map((b) => `<option value="${App.esc(b)}">${App.esc(b)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  <label class="field-label">Filtrar por Tema</label>
                  <select id="launch-tema">
                    <option value="">Todos los temas</option>
                    ${temas.map((t) => `<option value="${t}">Tema ${t}</option>`).join('')}
                  </select>
                </div>
              </div>`
            : ''
        }

        <div id="launch-count-info" style="padding:10px 12px; background:var(--primary-soft); color:var(--primary-hover); border-radius:6px; font-size:13.5px; font-weight:600; margin-bottom:14px;"></div>

        <div class="form-grid">
          <div class="form-group">
            <label class="field-label">Modo</label>
            <select id="launch-mode">
              <option value="estudio">Estudio (corrección inmediata)</option>
              <option value="examen">Examen (nota al final)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="field-label">Penalización por fallo</label>
            <select id="launch-penalty">
              <option value="0.3333">Resta 1/3 (-0,33)</option>
              <option value="0.25">Resta 1/4 (-0,25)</option>
              <option value="0.5">Resta 1/2 (-0,50)</option>
              <option value="0">Sin penalización</option>
            </select>
          </div>
          <div class="form-group">
            <label class="field-label">Número máximo de preguntas</label>
            <input type="number" id="launch-limit" min="1" value="25">
          </div>
          <div class="form-group" style="display:flex; align-items:flex-end; padding-bottom:6px;">
            <label style="display:flex; align-items:center; gap:8px; font-size:13.5px; cursor:pointer;">
              <input type="checkbox" id="launch-only-failed" style="width:auto;">
              Solo preguntas falladas
            </label>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-cancel-launch">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-start-test">Empezar Test</button>
      `
    });

    function getPool() {
      let pool =
        opts.scope === 'custom'
          ? [...opts.customQuestions]
          : collectQuestionsForScope({
              ...opts,
              bloque: document.getElementById('launch-bloque')?.value || '',
              temaNum: document.getElementById('launch-tema')?.value || ''
            });
      if (document.getElementById('launch-only-failed').checked) {
        pool = pool.filter((q) => (q.fallos || 0) > 0);
      }
      return pool;
    }

    function updateCounter() {
      const pool = getPool();
      const box = document.getElementById('launch-count-info');
      const startBtn = document.getElementById('btn-start-test');
      box.textContent = pool.length
        ? `${pool.length} pregunta${pool.length === 1 ? '' : 's'} disponible${pool.length === 1 ? '' : 's'}.`
        : 'No hay preguntas disponibles para esta selección.';
      startBtn.disabled = !pool.length;
    }

    document.getElementById('launch-bloque')?.addEventListener('change', updateCounter);
    document.getElementById('launch-tema')?.addEventListener('change', updateCounter);
    document.getElementById('launch-only-failed').addEventListener('change', updateCounter);
    updateCounter();

    document.getElementById('btn-cancel-launch').addEventListener('click', App.closeModal);
    document.getElementById('btn-start-test').addEventListener('click', () => {
      const pool = getPool();
      if (!pool.length) return;
      const limit = Math.max(1, parseInt(document.getElementById('launch-limit').value, 10) || pool.length);
      const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, limit);

      Tests.session = {
        questions: shuffled,
        mode: document.getElementById('launch-mode').value,
        penalty: parseFloat(document.getElementById('launch-penalty').value) || 0,
        index: 0,
        answers: {},
        finished: false,
        returnView: App.state.currentView
      };
      App.closeModal();
      App.showView('test-runner');
    });
  };

  async function recordQuestionStat(q, isCorrect) {
    const payload = {
      aciertos: (q.aciertos || 0) + (isCorrect ? 1 : 0),
      fallos: (q.fallos || 0) + (isCorrect ? 0 : 1),
      ultima_vez: new Date().toISOString()
    };
    q.aciertos = payload.aciertos;
    q.fallos = payload.fallos;
    await App.sb.from('preguntas_test').update(payload).eq('id', q.id);
  }

  Tests.renderRunner = () => {
    const el = document.getElementById('view-test-runner');
    const s = Tests.session;
    if (!s || !s.questions.length) return App.showView('tests');

    if (s.finished) {
      let ok = 0;
      let bad = 0;
      let blank = 0;
      const failedList = [];

      s.questions.forEach((q) => {
        const ans = s.answers[q.id];
        if (!ans) blank++;
        else if (ans === q.correcta) ok++;
        else {
          bad++;
          failedList.push(q);
        }
      });

      const net = Math.max(0, ok - bad * s.penalty);
      const score10 = ((net / s.questions.length) * 10).toFixed(2);

      el.innerHTML = `
        <div class="page-header">
          <h1 class="page-title">Resultado del Test</h1>
          <div class="header-actions">
            ${failedList.length ? `<button class="btn btn-primary" id="btn-retry-failed">↻ Repetir solo fallos (${failedList.length})</button>` : ''}
            <button class="btn" id="btn-exit-test">Salir</button>
          </div>
        </div>

        <div class="info-strip">
          <div class="info-pill"><div class="k">Nota sobre 10</div><div class="v" style="font-size:20px; color:var(--primary);">${score10}</div></div>
          <div class="info-pill"><div class="k">Aciertos</div><div class="v" style="color:var(--success);">${ok}</div></div>
          <div class="info-pill"><div class="k">Fallos</div><div class="v" style="color:var(--danger);">${bad}</div></div>
          <div class="info-pill"><div class="k">En blanco</div><div class="v">${blank}</div></div>
        </div>

        ${s.questions
          .map((q, idx) => {
            const ans = s.answers[q.id];
            const isOk = ans === q.correcta;
            const opts = { A: q.opcion_a, B: q.opcion_b, C: q.opcion_c, D: q.opcion_d };
            return `
            <div class="card" style="margin-bottom:12px; border-left:4px solid ${!ans ? '#94a3b8' : isOk ? 'var(--success)' : 'var(--danger)'};">
              <div style="font-weight:600; margin-bottom:6px;">${idx + 1}. ${App.esc(q.enunciado)}</div>
              <div style="font-size:13px; color:var(--text-muted); margin-bottom:6px;">
                Tu respuesta: <strong>${ans ? `${ans}) ${App.esc(opts[ans])}` : 'En blanco'}</strong> •
                Correcta: <strong style="color:var(--success);">${q.correcta}) ${App.esc(opts[q.correcta])}</strong>
              </div>
              ${q.explicacion_fallo ? `<div style="font-size:13px; background:var(--surface-alt); padding:8px 10px; border-radius:6px;">💡 ${App.esc(q.explicacion_fallo)}</div>` : ''}
              ${q.articulo_id ? `<div style="margin-top:8px;"><button class="btn btn-xs" data-review-art="${q.articulo_id}">📖 Abrir artículo</button></div>` : ''}
            </div>`;
          })
          .join('')}
      `;

      el.querySelector('#btn-exit-test').addEventListener('click', () => App.showView(s.returnView || 'tests'));
      el.querySelector('#btn-retry-failed')?.addEventListener('click', () => {
        Tests.session = { ...s, questions: failedList, index: 0, answers: {}, finished: false };
        Tests.renderRunner();
      });
      el.querySelectorAll('[data-review-art]').forEach((b) => {
        b.addEventListener('click', () => App.openArticuloModal(b.dataset.reviewArt));
      });
      return;
    }

    const q = s.questions[s.index];
    const picked = s.answers[q.id];
    const isStudyRevealed = s.mode === 'estudio' && Boolean(picked);
    const opts = [
      ['A', q.opcion_a],
      ['B', q.opcion_b],
      ['C', q.opcion_c],
      ['D', q.opcion_d]
    ];

    el.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Pregunta ${s.index + 1} de ${s.questions.length}</h1>
          <p class="page-subtitle">${App.esc(formatQuestionLink(q))}</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-sm" id="btn-finish-now">Finalizar y corregir</button>
          <button class="btn btn-ghost btn-sm" id="btn-abort-test">Salir</button>
        </div>
      </div>

      <div class="progress-bar" style="margin-bottom:18px;">
        <div class="progress-fill" style="width:${Math.round(((s.index + 1) / s.questions.length) * 100)}%;"></div>
      </div>

      <div class="card">
        <div style="font-size:16.5px; font-weight:600; margin-bottom:16px;">${App.esc(q.enunciado)}</div>

        ${opts
          .map(([letter, text]) => {
            let cls = '';
            if (isStudyRevealed) {
              if (letter === q.correcta) cls = 'correct';
              else if (letter === picked) cls = 'wrong';
            } else if (letter === picked) {
              cls = 'selected';
            }
            return `
            <button type="button" class="test-option ${cls}" data-pick="${letter}" ${isStudyRevealed ? 'disabled' : ''}>
              <span class="opt-letter">${letter}</span>
              <span>${App.esc(text)}</span>
            </button>`;
          })
          .join('')}

        ${
          isStudyRevealed
            ? `<div style="margin-top:12px; padding:12px; border-radius:6px; background:${picked === q.correcta ? 'var(--success-soft)' : 'var(--danger-soft)'}; font-size:13.5px;">
                <strong>${picked === q.correcta ? '✅ ¡Correcto!' : `❌ Incorrecto. La correcta es la ${q.correcta}.`}</strong>
                ${q.explicacion_fallo ? `<div style="margin-top:4px;">${App.esc(q.explicacion_fallo)}</div>` : ''}
                ${q.articulo_id ? `<div style="margin-top:8px;"><button class="btn btn-xs" id="btn-open-q-art">📖 Consultar artículo</button></div>` : ''}
              </div>`
            : ''
        }

        <div style="display:flex; justify-content:space-between; margin-top:18px; gap:10px;">
          <button class="btn" id="btn-prev-q" ${s.index === 0 ? 'disabled' : ''}>← Anterior</button>
          ${
            s.index < s.questions.length - 1
              ? `<button class="btn btn-primary" id="btn-next-q">Siguiente →</button>`
              : `<button class="btn btn-primary" id="btn-finish-last">Corregir test</button>`
          }
        </div>
      </div>
    `;

    el.querySelectorAll('[data-pick]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const letter = btn.dataset.pick;
        if (s.mode === 'examen' && s.answers[q.id] === letter) {
          delete s.answers[q.id];
          return Tests.renderRunner();
        }
        s.answers[q.id] = letter;
        if (s.mode === 'estudio') {
          await recordQuestionStat(q, letter === q.correcta);
        }
        Tests.renderRunner();
      });
    });

    el.querySelector('#btn-open-q-art')?.addEventListener('click', () => App.openArticuloModal(q.articulo_id));
    el.querySelector('#btn-prev-q').addEventListener('click', () => {
      s.index--;
      Tests.renderRunner();
    });
    el.querySelector('#btn-next-q')?.addEventListener('click', () => {
      s.index++;
      Tests.renderRunner();
    });

    const finishTest = async () => {
      if (s.mode === 'examen') {
        for (const item of s.questions) {
          const ans = s.answers[item.id];
          if (ans) await recordQuestionStat(item, ans === item.correcta);
        }
      }
      s.finished = true;
      Tests.renderRunner();
    };

    el.querySelector('#btn-finish-now').addEventListener('click', finishTest);
    el.querySelector('#btn-finish-last')?.addEventListener('click', finishTest);
    el.querySelector('#btn-abort-test').addEventListener('click', () => App.showView(s.returnView || 'tests'));
  };
})();