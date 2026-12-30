(() => {
  const ESTADOS_ART = [
    { id: 'sin_tocar', label: 'Sin tocar' },
    { id: 'leido', label: 'Leído' },
    { id: 'resumido', label: 'Resumido' },
    { id: 'dominado', label: 'Dominado' },
    { id: 'revisar', label: 'Revisar' }
  ];

  const STORAGE_BUCKET = 'articulos-imagenes';
  const signedUrlCache = new Map();

  const App = (window.App = {
    sb: null,
    user: null,
    state: {
      oposiciones: [],
      subtemas: [],
      subtemaArticulos: [],
      leyes: [],
      secciones: [],
      articulos: [],
      vinculos: [],
      preguntas: [],
      sinonimos: [],
      currentView: 'oposiciones',
      currentOpoId: null,
      currentSubtemaId: null,
      currentLeyId: null,
      estudiarEditMode: false,
      pdfExpanded: false,
      comparadorOpoIds: []
    },
    ESTADOS_ART
  });

  /* ==================== UTILIDADES ==================== */
  App.esc = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  App.toast = (msg, type = 'info') => {
    const wrap = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  };

  App.parseNumeroOrden = (numStr) => {
    const s = String(numStr || '').trim().toLowerCase();
    const m = s.match(/^(\d+)/);
    if (m) {
      let base = parseInt(m[1], 10);
      if (s.includes('bis')) base += 0.1;
      else if (s.includes('ter')) base += 0.2;
      else if (s.includes('quater') || s.includes('cuater')) base += 0.3;
      else if (s.includes('quinquies')) base += 0.4;
      return base;
    }
    if (s.startsWith('da') || s.includes('adicional')) return 10000;
    if (s.startsWith('dt') || s.includes('transitoria')) return 20000;
    if (s.startsWith('dd') || s.includes('derogatoria')) return 30000;
    if (s.startsWith('df') || s.includes('final')) return 40000;
    return 50000;
  };

  App.estadoLabel = (id) => ESTADOS_ART.find((e) => e.id === id)?.label || 'Sin tocar';

  App.getDrivePreviewUrl = (url) => {
    if (!url) return null;
    const u = url.trim();
    let m = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
    m = u.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/);
    if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
    if (/\.pdf(\?.*)?$/i.test(u)) return u;
    return null;
  };

  App.openModal = ({ title, bodyHtml, footerHtml = '', size = '' }) => {
    const box = document.getElementById('modal-box');
    box.className = `modal-box ${size}`;
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    document.getElementById('modal-footer').innerHTML = footerHtml;
    document.getElementById('modal-backdrop').classList.remove('hidden');
  };

  App.closeModal = () => {
    document.getElementById('modal-backdrop').classList.add('hidden');
    document.getElementById('modal-body').innerHTML = '';
    document.getElementById('modal-footer').innerHTML = '';
  };

  App.openLightbox = (src) => {
    if (!src) return;
    document.getElementById('lightbox-img').src = src;
    document.getElementById('image-lightbox').classList.remove('hidden');
  };

  App.getSignedImageUrl = async (path) => {
    if (!path) return '';
    if (signedUrlCache.has(path)) return signedUrlCache.get(path);
    const { data, error } = await App.sb.storage.from(STORAGE_BUCKET).createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return '';
    signedUrlCache.set(path, data.signedUrl);
    return data.signedUrl;
  };

  async function compressImageFile(file, maxDim = 1400, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Error al comprimir imagen'))),
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Archivo de imagen no válido'));
      };
      img.src = objUrl;
    });
  }

  /* ==================== HELPERS DE DATOS ==================== */
  App.getSubtemasByOpo = (opoId) =>
    App.state.subtemas
      .filter((s) => s.oposicion_id === opoId)
      .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || (a.tema_num ?? 0) - (b.tema_num ?? 0));

  App.getArticulosByLey = (leyId) =>
    App.state.articulos
      .filter((a) => a.ley_id === leyId)
      .sort((a, b) => (a.numero_orden ?? 0) - (b.numero_orden ?? 0) || String(a.numero).localeCompare(String(b.numero)));

  App.getSeccionesByLey = (leyId) =>
    App.state.secciones
      .filter((s) => s.ley_id === leyId)
      .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre));

  App.getArticulosBySubtema = (subtemaId) => {
    const ids = new Set(
      App.state.subtemaArticulos.filter((sa) => sa.subtema_id === subtemaId).map((sa) => sa.articulo_id)
    );
    return App.state.articulos
      .filter((a) => ids.has(a.id))
      .sort((a, b) => (a.numero_orden ?? 0) - (b.numero_orden ?? 0));
  };

  App.getSeccionTreeByLey = (leyId) => {
    const all = App.getSeccionesByLey(leyId);
    const l1List = all.filter((s) => s.nivel === 1);
    return l1List.map((l1) => ({
      ...l1,
      children: all.filter((s) => s.nivel === 2 && s.parent_id === l1.id)
    }));
  };

  App.getSeccionDescendantIds = (seccionId) => {
    if (!seccionId) return [];
    const sec = App.state.secciones.find((s) => s.id === seccionId);
    if (!sec) return [seccionId];
    if (sec.nivel === 1) {
      const children = App.state.secciones.filter((s) => s.parent_id === seccionId).map((s) => s.id);
      return [seccionId, ...children];
    }
    return [seccionId];
  };

  App.calcSubtemaProgress = (sub) => {
    const arts = App.getArticulosBySubtema(sub.id);
    if (!arts.length) {
      const map = { sin_tocar: 0, leido: 33, resumido: 66, dominado: 100, revisar: 50 };
      return { pct: map[sub.estado_manual] ?? 0, estado: sub.estado_manual || 'sin_tocar', total: 0, dominados: 0 };
    }
    const weights = { sin_tocar: 0, leido: 0.33, resumido: 0.66, revisar: 0.5, dominado: 1 };
    const sum = arts.reduce((acc, a) => acc + (weights[a.estado] ?? 0), 0);
    const dominados = arts.filter((a) => a.estado === 'dominado').length;
    const pct = Math.round((sum / arts.length) * 100);
    let estado = 'sin_tocar';
    if (pct === 100) estado = 'dominado';
    else if (arts.some((a) => a.estado === 'revisar')) estado = 'revisar';
    else if (pct >= 60) estado = 'resumido';
    else if (pct > 0) estado = 'leido';
    return { pct, estado, total: arts.length, dominados };
  };

  App.calcOpoProgress = (opoId) => {
    const subs = App.getSubtemasByOpo(opoId);
    if (!subs.length) return 0;
    const total = subs.reduce((acc, s) => acc + App.calcSubtemaProgress(s).pct, 0);
    return Math.round(total / subs.length);
  };

  /* ==================== PANTALLA DE DISIMULO (GOOGLE) ==================== */
  let lastEscTime = 0;
  function togglePanic(forceState) {
    const overlay = document.getElementById('panic-overlay');
    const shouldShow = typeof forceState === 'boolean' ? forceState : overlay.classList.contains('hidden');
    overlay.classList.toggle('hidden', !shouldShow);
    overlay.setAttribute('aria-hidden', String(!shouldShow));
    document.title = shouldShow ? 'Google' : 'Panel Personal';
    if (shouldShow) {
      const inp = document.getElementById('panic-search-input');
      inp.value = '';
      setTimeout(() => inp.focus(), 30);
    }
  }

  function setupPanicListeners() {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const now = Date.now();
        if (now - lastEscTime < 600) {
          e.preventDefault();
          togglePanic();
          lastEscTime = 0;
        } else {
          lastEscTime = now;
        }
      }
    });
    document.getElementById('btn-panic').addEventListener('click', () => togglePanic(true));
    document.getElementById('panic-exit-trigger').addEventListener('click', () => togglePanic(false));
    document.getElementById('panic-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('panic-search-input').value.trim();
      if (q) window.open(`https://www.google.com/search?q=${encodeURIComponent(q)}`, '_blank', 'noopener');
    });
    document.getElementById('panic-lucky-btn').addEventListener('click', () => {
      const q = document.getElementById('panic-search-input').value.trim();
      if (q) window.open(`https://www.google.com/search?q=${encodeURIComponent(q)}`, '_blank', 'noopener');
    });
  }

  /* ==================== AUTENTICACIÓN Y CARGA ==================== */
  function getSavedConfig() {
    const cfg = window.APP_CONFIG || {};
    const url = (cfg.SUPABASE_URL || localStorage.getItem('pp_sb_url') || '').trim();
    const key = (cfg.SUPABASE_PUBLISHABLE_KEY || localStorage.getItem('pp_sb_key') || '').trim();
    const fixed = Boolean((cfg.SUPABASE_URL || '').trim() && (cfg.SUPABASE_PUBLISHABLE_KEY || '').trim());
    return { url, key, fixed };
  }

  function initSupabaseClient(url, key) {
    App.sb = window.supabase.createClient(url, key);
  }

  App.reloadAll = async () => {
    const queries = [
      App.sb.from('oposiciones').select('*').order('orden', { ascending: true }).order('created_at', { ascending: true }),
      App.sb.from('temario_subtemas').select('*').order('orden', { ascending: true }),
      App.sb.from('subtema_articulos').select('*'),
      App.sb.from('leyes').select('*').order('nombre', { ascending: true }),
      App.sb.from('ley_secciones').select('*').order('orden', { ascending: true }),
      App.sb.from('articulos').select('*').order('numero_orden', { ascending: true }),
      App.sb.from('articulo_vinculos').select('*'),
      App.sb.from('preguntas_test').select('*').order('created_at', { ascending: false }),
      App.sb.from('sinonimos_comparador').select('*')
    ];

    const res = await Promise.all(queries);
    const names = [
      'oposiciones', 'subtemas', 'subtemaArticulos', 'leyes',
      'secciones', 'articulos', 'vinculos', 'preguntas', 'sinonimos'
    ];
    for (let i = 0; i < res.length; i++) {
      if (res[i].error) {
        App.toast(`Error cargando ${names[i]}: ${res[i].error.message}`, 'error');
        return false;
      }
      App.state[names[i]] = res[i].data || [];
    }
    return true;
  };

  App.showView = (viewName, { rerender = true } = {}) => {
    App.state.currentView = viewName;
    document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.remove('hidden');

    const tabMap = {
      oposiciones: 'oposiciones',
      'oposicion-detalle': 'oposiciones',
      estudiar: 'oposiciones',
      leyes: 'leyes',
      'ley-detalle': 'leyes',
      comparador: 'comparador',
      tests: 'tests',
      'test-runner': 'tests'
    };
    const activeTab = tabMap[viewName] || 'oposiciones';
    document.querySelectorAll('.nav-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.view === activeTab);
    });

    if (rerender) App.renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  App.renderCurrentView = () => {
    const v = App.state.currentView;
    if (v === 'oposiciones') renderOposiciones();
    else if (v === 'oposicion-detalle') renderOposicionDetalle();
    else if (v === 'estudiar') renderEstudiar();
    else if (v === 'leyes') renderLeyes();
    else if (v === 'ley-detalle') renderLeyDetalle();
    else if (v === 'comparador') renderComparador();
    else if (v === 'tests' && App.Tests) App.Tests.renderBank();
    else if (v === 'test-runner' && App.Tests) App.Tests.renderRunner();
  };

  /* ==================== VISTA: OPOSICIONES ==================== */
  function renderOposiciones() {
    const el = document.getElementById('view-oposiciones');
    const opos = App.state.oposiciones;

    el.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Oposiciones</h1>
          <p class="page-subtitle">${opos.length} convocatoria${opos.length === 1 ? '' : 's'} en seguimiento</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-new-opo">+ Nueva oposición</button>
        </div>
      </div>
      ${
        !opos.length
          ? `<div class="card" style="text-align:center; padding:36px;">
              <p style="color:var(--text-muted); margin-bottom:14px;">Aún no tienes ninguna oposición registrada.</p>
              <button class="btn btn-primary" id="btn-empty-opo">Crear primera oposición</button>
            </div>`
          : `<div class="cards-grid">
              ${opos
                .map((o) => {
                  const pct = App.calcOpoProgress(o.id);
                  const subsCount = App.getSubtemasByOpo(o.id).length;
                  return `
                  <div class="opo-card" data-opo-id="${o.id}" style="border-top-color:${App.esc(o.color || '#2563eb')}">
                    <div class="opo-card-top">
                      <h3>${App.esc(o.icono ? o.icono + ' ' : '')}${App.esc(o.nombre)}</h3>
                      ${o.estado_etiqueta ? `<span class="badge">${App.esc(o.estado_etiqueta)}</span>` : ''}
                    </div>
                    <div class="opo-meta">
                      ${o.administracion ? `<span>${App.esc(o.administracion)}</span>` : ''}
                      ${o.grupo ? `<span>• Grupo ${App.esc(o.grupo)}</span>` : ''}
                      ${o.plazas ? `<span>• ${App.esc(o.plazas)} plazas</span>` : ''}
                    </div>
                    ${o.fecha_prevista ? `<div style="font-size:12.5px; color:var(--text-muted);">📅 Prevista: <strong>${App.esc(o.fecha_prevista)}</strong></div>` : ''}
                    <div style="margin-top:auto; padding-top:6px;">
                      <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted); margin-bottom:4px;">
                        <span>${subsCount} subtema${subsCount === 1 ? '' : 's'}</span>
                        <strong>${pct}%</strong>
                      </div>
                      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%; background:${App.esc(o.color || '#2563eb')}"></div></div>
                    </div>
                  </div>`;
                })
                .join('')}
            </div>`
      }
    `;

    el.querySelector('#btn-new-opo')?.addEventListener('click', () => openOpoModal(null));
    el.querySelector('#btn-empty-opo')?.addEventListener('click', () => openOpoModal(null));
    el.querySelectorAll('.opo-card').forEach((card) => {
      card.addEventListener('click', () => {
        App.state.currentOpoId = card.dataset.opoId;
        App.showView('oposicion-detalle');
      });
    });
  }

  function openOpoModal(opo) {
    const isEdit = Boolean(opo);
    const o = opo || { color: '#2563eb', orden: App.state.oposiciones.length + 1 };
    App.openModal({
      title: isEdit ? 'Editar oposición' : 'Nueva oposición',
      size: 'modal-lg',
      bodyHtml: `
        <form id="form-opo" class="form-grid">
          <div class="form-group full">
            <label class="field-label">Nombre *</label>
            <input type="text" name="nombre" required value="${App.esc(o.nombre || '')}" placeholder="Ej. Cuerpo Ejecutivo Vigilancia Aduanera">
          </div>
          <div class="form-group">
            <label class="field-label">Administración</label>
            <input type="text" name="administracion" value="${App.esc(o.administracion || '')}" placeholder="Ej. Estado / AEAT">
          </div>
          <div class="form-group">
            <label class="field-label">Grupo / Subgrupo</label>
            <input type="text" name="grupo" value="${App.esc(o.grupo || '')}" placeholder="Ej. A2">
          </div>
          <div class="form-group">
            <label class="field-label">Plazas</label>
            <input type="text" name="plazas" value="${App.esc(o.plazas || '')}" placeholder="Ej. 45">
          </div>
          <div class="form-group">
            <label class="field-label">Estado convocatoria</label>
            <input type="text" name="estado_convocatoria" value="${App.esc(o.estado_convocatoria || '')}" placeholder="Ej. Pendiente OEP">
          </div>
          <div class="form-group">
            <label class="field-label">Etiqueta corta</label>
            <input type="text" name="estado_etiqueta" value="${App.esc(o.estado_etiqueta || '')}" placeholder="Ej. Activa">
          </div>
          <div class="form-group">
            <label class="field-label">Salario orientativo</label>
            <input type="text" name="salario" value="${App.esc(o.salario || '')}">
          </div>
          <div class="form-group">
            <label class="field-label">Fecha prevista</label>
            <input type="text" name="fecha_prevista" value="${App.esc(o.fecha_prevista || '')}">
          </div>
          <div class="form-group">
            <label class="field-label">Últimas fechas</label>
            <input type="text" name="ultimas_fechas" value="${App.esc(o.ultimas_fechas || '')}">
          </div>
          <div class="form-group">
            <label class="field-label">Icono (emoji opcional)</label>
            <input type="text" name="icono" value="${App.esc(o.icono || '')}" placeholder="Ej. ⚖️">
          </div>
          <div class="form-group">
            <label class="field-label">Color</label>
            <input type="color" name="color" value="${App.esc(o.color || '#2563eb')}" style="height:38px; padding:2px;">
          </div>
          <div class="form-group full">
            <label class="field-label">Sistema de pruebas</label>
            <textarea name="sistema_pruebas" rows="2">${App.esc(o.sistema_pruebas || '')}</textarea>
          </div>
          <div class="form-group">
            <label class="field-label">Web oficial (URL)</label>
            <input type="url" name="web_url" value="${App.esc(o.web_url || '')}">
          </div>
          <div class="form-group">
            <label class="field-label">BOE convocatoria (URL)</label>
            <input type="url" name="boe_url" value="${App.esc(o.boe_url || '')}">
          </div>
          <div class="form-group full">
            <label class="field-label">Carpeta de documentos (URL Drive/web)</label>
            <input type="url" name="carpeta_url" value="${App.esc(o.carpeta_url || '')}">
          </div>
          <div class="form-group full">
            <label class="field-label">Notas</label>
            <textarea name="notas" rows="3">${App.esc(o.notas || '')}</textarea>
          </div>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn-danger" id="btn-del-opo" style="margin-right:auto;">Eliminar</button>` : ''}
        <button type="button" class="btn" id="btn-cancel-opo">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-save-opo">Guardar</button>
      `
    });

    document.getElementById('btn-cancel-opo').addEventListener('click', App.closeModal);
    document.getElementById('btn-del-opo')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta oposición y todo su temario? Las leyes y artículos centrales NO se borran.')) return;
      const { error } = await App.sb.from('oposiciones').delete().eq('id', opo.id);
      if (error) return App.toast(`Error al eliminar: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      App.state.currentOpoId = null;
      App.showView('oposiciones');
      App.toast('Oposición eliminada', 'success');
    });

    document.getElementById('btn-save-opo').addEventListener('click', async () => {
      const fd = new FormData(document.getElementById('form-opo'));
      const payload = {
        nombre: String(fd.get('nombre') || '').trim(),
        administracion: String(fd.get('administracion') || '').trim(),
        grupo: String(fd.get('grupo') || '').trim(),
        plazas: String(fd.get('plazas') || '').trim(),
        estado_convocatoria: String(fd.get('estado_convocatoria') || '').trim(),
        estado_etiqueta: String(fd.get('estado_etiqueta') || '').trim(),
        salario: String(fd.get('salario') || '').trim(),
        fecha_prevista: String(fd.get('fecha_prevista') || '').trim(),
        ultimas_fechas: String(fd.get('ultimas_fechas') || '').trim(),
        icono: String(fd.get('icono') || '').trim(),
        color: String(fd.get('color') || '#2563eb'),
        sistema_pruebas: String(fd.get('sistema_pruebas') || '').trim(),
        web_url: String(fd.get('web_url') || '').trim(),
        boe_url: String(fd.get('boe_url') || '').trim(),
        carpeta_url: String(fd.get('carpeta_url') || '').trim(),
        notas: String(fd.get('notas') || '').trim()
      };
      if (!payload.nombre) return App.toast('El nombre es obligatorio', 'error');

      const { error } = isEdit
        ? await App.sb.from('oposiciones').update(payload).eq('id', opo.id)
        : await App.sb.from('oposiciones').insert({ ...payload, orden: App.state.oposiciones.length + 1 });

      if (error) return App.toast(`Error al guardar: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      App.renderCurrentView();
      App.toast('Oposición guardada', 'success');
    });
  }

  /* ==================== VISTA: DETALLE DE OPOSICIÓN ==================== */
  function renderOposicionDetalle() {
    const el = document.getElementById('view-oposicion-detalle');
    const opo = App.state.oposiciones.find((o) => o.id === App.state.currentOpoId);
    if (!opo) return App.showView('oposiciones');

    const subtemas = App.getSubtemasByOpo(opo.id);
    const pct = App.calcOpoProgress(opo.id);

    // Agrupar por bloque
    const bloques = [];
    const mapB = new Map();
    subtemas.forEach((s) => {
      const b = s.bloque || 'General';
      if (!mapB.has(b)) {
        mapB.set(b, []);
        bloques.push(b);
      }
      mapB.get(b).push(s);
    });

    const linkChip = (field, label, url) =>
      url
        ? `<span class="link-chip">
            <a href="${App.esc(url)}" target="_blank" rel="noopener">🔗 ${label}</a>
            <button type="button" class="del-link" data-clear-field="${field}" title="Borrar enlace">×</button>
          </span>`
        : '';

    el.innerHTML = `
      <div class="page-header">
        <div>
          <button class="btn btn-ghost btn-sm" id="btn-back-opos" style="margin-bottom:6px; padding-left:0;">← Volver a Oposiciones</button>
          <h1 class="page-title">${App.esc(opo.icono ? opo.icono + ' ' : '')}${App.esc(opo.nombre)}</h1>
          <p class="page-subtitle">Progreso global: <strong>${pct}%</strong> • ${subtemas.length} subtemas</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-opo-test">📝 Test (Bloque / Tema)</button>
          <button class="btn" id="btn-add-subtema">+ Subtema</button>
          <button class="btn" id="btn-import-temario">📥 Importar Excel</button>
          <button class="btn" id="btn-edit-opo">Editar ficha</button>
        </div>
      </div>

      <div class="info-strip">
        ${opo.administracion ? `<div class="info-pill"><div class="k">Administración</div><div class="v">${App.esc(opo.administracion)}</div></div>` : ''}
        ${opo.grupo ? `<div class="info-pill"><div class="k">Grupo</div><div class="v">${App.esc(opo.grupo)}</div></div>` : ''}
        ${opo.plazas ? `<div class="info-pill"><div class="k">Plazas</div><div class="v">${App.esc(opo.plazas)}</div></div>` : ''}
        ${opo.estado_convocatoria ? `<div class="info-pill"><div class="k">Convocatoria</div><div class="v">${App.esc(opo.estado_convocatoria)}</div></div>` : ''}
        ${opo.fecha_prevista ? `<div class="info-pill"><div class="k">Fecha prevista</div><div class="v">${App.esc(opo.fecha_prevista)}</div></div>` : ''}
        ${opo.salario ? `<div class="info-pill"><div class="k">Salario</div><div class="v">${App.esc(opo.salario)}</div></div>` : ''}
      </div>

      <div class="links-bar">
        ${linkChip('web_url', 'Web oficial', opo.web_url)}
        ${linkChip('boe_url', 'BOE', opo.boe_url)}
        ${linkChip('carpeta_url', 'Carpeta de documentos', opo.carpeta_url)}
      </div>

      ${opo.notas ? `<div class="card" style="margin-bottom:16px; white-space:pre-wrap; font-size:13.5px;">${App.esc(opo.notas)}</div>` : ''}

      ${
        !subtemas.length
          ? `<div class="card" style="text-align:center; padding:32px; color:var(--text-muted);">
              No hay temas cargados todavía. Añade uno a mano o importa tu temario desde Excel.
            </div>`
          : `<div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width:70px;">Tema</th>
                    <th>Subtema</th>
                    <th style="width:120px;">Estado</th>
                    <th style="width:90px;">Artículos</th>
                    <th style="width:230px;">Recursos</th>
                  </tr>
                </thead>
                <tbody>
                  ${bloques
                    .map(
                      (b) => `
                    <tr class="bloque-row"><td colspan="5">${App.esc(b)}</td></tr>
                    ${mapB
                      .get(b)
                      .map((sub) => {
                        const prog = App.calcSubtemaProgress(sub);
                        return `
                        <tr>
                          <td><strong>${App.esc(sub.tema_num ?? '-')}</strong></td>
                          <td>
                            <div style="font-weight:500;">${App.esc(sub.titulo)}</div>
                            ${sub.esquema_url ? `<div style="font-size:11.5px; color:var(--primary);">📄 Esquema vinculado</div>` : ''}
                          </td>
                          <td><span class="badge st-${prog.estado}">${App.estadoLabel(prog.estado)} (${prog.pct}%)</span></td>
                          <td>${prog.total}</td>
                          <td>
                            <div class="row-actions">
                              <button class="btn btn-primary btn-xs" data-study-sub="${sub.id}">Estudiar</button>
                              <button class="btn btn-xs" data-test-sub="${sub.id}">Test</button>
                              <button class="btn btn-ghost btn-xs" data-edit-sub="${sub.id}">Editar</button>
                            </div>
                          </td>
                        </tr>`;
                      })
                      .join('')}`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    `;

    el.querySelector('#btn-back-opos').addEventListener('click', () => App.showView('oposiciones'));
    el.querySelector('#btn-edit-opo').addEventListener('click', () => openOpoModal(opo));
    el.querySelector('#btn-add-subtema').addEventListener('click', () => openSubtemaModal(opo.id, null));
    el.querySelector('#btn-import-temario').addEventListener('click', () => openImportTemarioModal(opo.id));
    el.querySelector('#btn-opo-test').addEventListener('click', () => {
      if (App.Tests) App.Tests.openLauncher({ scope: 'oposicion', opoId: opo.id });
    });

    el.querySelectorAll('[data-clear-field]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const field = btn.dataset.clearField;
        if (!confirm('¿Borrar este enlace?')) return;
        const { error } = await App.sb.from('oposiciones').update({ [field]: '' }).eq('id', opo.id);
        if (error) return App.toast(`Error al actualizar: ${error.message}`, 'error');
        await App.reloadAll();
        renderOposicionDetalle();
        App.toast('Enlace borrado', 'success');
      });
    });

    el.querySelectorAll('[data-study-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        App.state.currentSubtemaId = btn.dataset.studySub;
        App.state.estudiarEditMode = false;
        App.state.pdfExpanded = false;
        App.showView('estudiar');
      });
    });

    el.querySelectorAll('[data-test-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (App.Tests) App.Tests.openLauncher({ scope: 'subtema', subtemaId: btn.dataset.testSub });
      });
    });

    el.querySelectorAll('[data-edit-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = App.state.subtemas.find((s) => s.id === btn.dataset.editSub);
        if (sub) openSubtemaModal(opo.id, sub);
      });
    });
  }

  function openSubtemaModal(opoId, sub) {
    const isEdit = Boolean(sub);
    const s = sub || { bloque: 'Bloque I', tema_num: 1, estado_manual: 'sin_tocar', orden: App.getSubtemasByOpo(opoId).length + 1 };
    App.openModal({
      title: isEdit ? 'Editar subtema' : 'Nuevo subtema',
      bodyHtml: `
        <form id="form-subtema" class="form-grid">
          <div class="form-group">
            <label class="field-label">Bloque</label>
            <input type="text" name="bloque" value="${App.esc(s.bloque || '')}" placeholder="Ej. Bloque I">
          </div>
          <div class="form-group">
            <label class="field-label">Nº de Tema</label>
            <input type="number" name="tema_num" value="${App.esc(s.tema_num ?? 1)}">
          </div>
          <div class="form-group full">
            <label class="field-label">Título del subtema *</label>
            <input type="text" name="titulo" required value="${App.esc(s.titulo || '')}">
          </div>
          <div class="form-group">
            <label class="field-label">Estado manual (si no hay artículos)</label>
            <select name="estado_manual">
              ${ESTADOS_ART.map((e) => `<option value="${e.id}" ${s.estado_manual === e.id ? 'selected' : ''}>${e.label}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="field-label">Orden</label>
            <input type="number" name="orden" value="${App.esc(s.orden ?? 0)}">
          </div>
          <div class="form-group full">
            <label class="field-label">Esquema Resumen (URL Google Drive / PDF)</label>
            <input type="url" name="esquema_url" value="${App.esc(s.esquema_url || '')}" placeholder="https://drive.google.com/file/d/.../view">
          </div>
          <div class="form-group full">
            <label class="field-label">Notas</label>
            <textarea name="notas" rows="3">${App.esc(s.notas || '')}</textarea>
          </div>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn-danger" id="btn-del-sub" style="margin-right:auto;">Eliminar</button>` : ''}
        <button type="button" class="btn" id="btn-cancel-sub">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-save-sub">Guardar</button>
      `
    });

    document.getElementById('btn-cancel-sub').addEventListener('click', App.closeModal);
    document.getElementById('btn-del-sub')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar este subtema?')) return;
      const { error } = await App.sb.from('temario_subtemas').delete().eq('id', sub.id);
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      App.renderCurrentView();
      App.toast('Subtema eliminado', 'success');
    });

    document.getElementById('btn-save-sub').addEventListener('click', async () => {
      const fd = new FormData(document.getElementById('form-subtema'));
      const payload = {
        oposicion_id: opoId,
        bloque: String(fd.get('bloque') || 'General').trim(),
        tema_num: parseInt(fd.get('tema_num'), 10) || 0,
        titulo: String(fd.get('titulo') || '').trim(),
        estado_manual: String(fd.get('estado_manual') || 'sin_tocar'),
        orden: parseInt(fd.get('orden'), 10) || 0,
        esquema_url: String(fd.get('esquema_url') || '').trim(),
        notas: String(fd.get('notas') || '').trim()
      };
      if (!payload.titulo) return App.toast('El título es obligatorio', 'error');

      const { error } = isEdit
        ? await App.sb.from('temario_subtemas').update(payload).eq('id', sub.id)
        : await App.sb.from('temario_subtemas').insert(payload);

      if (error) return App.toast(`Error al guardar: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      App.renderCurrentView();
      App.toast('Subtema guardado', 'success');
    });
  }

  function openImportTemarioModal(opoId) {
    App.openModal({
      title: 'Importar temario desde Excel / CSV',
      bodyHtml: `
        <p style="font-size:13.5px; color:var(--text-muted); margin-top:0;">
          Columnas esperadas: <strong>Bloque</strong>, <strong>Tema</strong> (número), <strong>Titulo</strong> y opcionalmente <strong>Esquema_URL</strong> y <strong>Notas</strong>.
        </p>
        <div class="form-group">
          <button type="button" class="btn btn-sm" id="btn-dl-temario-tpl">⬇ Descargar plantilla Excel</button>
        </div>
        <div class="form-group">
          <label class="field-label">Seleccionar archivo (.xlsx / .csv)</label>
          <input type="file" id="file-temario-xlsx" accept=".xlsx,.xls,.csv">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-cancel-imp">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-run-imp">Importar</button>
      `
    });

    document.getElementById('btn-cancel-imp').addEventListener('click', App.closeModal);
    document.getElementById('btn-dl-temario-tpl').addEventListener('click', () => {
      const ws = XLSX.utils.json_to_sheet([
        { Bloque: 'Bloque I - Derecho Constitucional', Tema: 1, Titulo: 'La Constitución Española de 1978', Esquema_URL: '', Notas: '' }
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Temario');
      XLSX.writeFile(wb, 'plantilla_temario.xlsx');
    });

    document.getElementById('btn-run-imp').addEventListener('click', async () => {
      const file = document.getElementById('file-temario-xlsx').files[0];
      if (!file) return App.toast('Selecciona un archivo primero', 'error');
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data);
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      const baseOrden = App.getSubtemasByOpo(opoId).length;
      const toInsert = rows
        .map((r, i) => ({
          oposicion_id: opoId,
          bloque: String(r.Bloque || r.bloque || 'General').trim(),
          tema_num: parseInt(r.Tema ?? r.tema ?? r.tema_num ?? 0, 10) || 0,
          titulo: String(r.Titulo || r.Título || r.titulo || '').trim(),
          esquema_url: String(r.Esquema_URL || r.esquema_url || '').trim(),
          notas: String(r.Notas || r.notas || '').trim(),
          estado_manual: 'sin_tocar',
          orden: baseOrden + i + 1
        }))
        .filter((r) => r.titulo);

      if (!toInsert.length) return App.toast('No se encontraron filas válidas con columna Titulo', 'error');
      const { error } = await App.sb.from('temario_subtemas').insert(toInsert);
      if (error) return App.toast(`Error al importar: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      renderOposicionDetalle();
      App.toast(`${toInsert.length} subtemas importados`, 'success');
    });
  }

  /* ==================== VISTA: ESTUDIAR SUBTEMA ==================== */
  function renderGroupedArticlesHtml(leyId, arts, { removable = false } = {}) {
    const tree = App.getSeccionTreeByLey(leyId);
    const assignedIds = new Set();
    const chipHtml = (a) => `
      <span class="art-chip st-${a.estado || 'sin_tocar'}" data-open-art="${a.id}" title="${App.esc(a.titulo_articulo || '')}">
        <span>Art. ${App.esc(a.numero)}</span>
        ${a.titulo_articulo ? `<span class="art-chip-sub">${App.esc(a.titulo_articulo)}</span>` : ''}
        ${a.imagen_path || a.imagen_url ? `<span title="Tiene imagen">🖼️</span>` : ''}
        ${removable ? `<button type="button" class="art-chip-remove" data-unlink-art="${a.id}" title="Quitar artículo del subtema">×</button>` : ''}
      </span>`;

    let html = '';
    tree.forEach((l1) => {
      const l1Direct = arts.filter((a) => a.seccion_id === l1.id);
      const l2Rendered = l1.children
        .map((l2) => {
          const l2Arts = arts.filter((a) => a.seccion_id === l2.id);
          if (!l2Arts.length) return '';
          l2Arts.forEach((a) => assignedIds.add(a.id));
          return `
            <div class="sec-l2-block">
              <div class="sec-l2-header"><span class="sec-l2-title">${App.esc(l2.nombre)}</span></div>
              <div class="art-chips-grid">${l2Arts.map(chipHtml).join('')}</div>
            </div>`;
        })
        .join('');

      if (l1Direct.length || l2Rendered) {
        l1Direct.forEach((a) => assignedIds.add(a.id));
        html += `
          <div style="margin-top:10px; padding-top:8px; border-top:1px dashed var(--border);">
            <div style="font-weight:700; font-size:13.5px; margin-bottom:7px; color:var(--text);">${App.esc(l1.nombre)}</div>
            ${l1Direct.length ? `<div class="art-chips-grid">${l1Direct.map(chipHtml).join('')}</div>` : ''}
            ${l2Rendered}
          </div>`;
      }
    });

    const ungrouped = arts.filter((a) => !assignedIds.has(a.id));
    if (ungrouped.length) {
      html += `
        <div style="margin-top:10px;">
          ${html ? `<div style="font-size:12px; font-weight:600; color:var(--text-muted); margin-bottom:6px;">Sin sección</div>` : ''}
          <div class="art-chips-grid">${ungrouped.map(chipHtml).join('')}</div>
        </div>`;
    }
    return html;
  }

  function renderEstudiar() {
    const el = document.getElementById('view-estudiar');
    const sub = App.state.subtemas.find((s) => s.id === App.state.currentSubtemaId);
    if (!sub) return App.showView('oposicion-detalle');
    const opo = App.state.oposiciones.find((o) => o.id === sub.oposicion_id);
    const arts = App.getArticulosBySubtema(sub.id);
    const prog = App.calcSubtemaProgress(sub);
    const previewUrl = App.getDrivePreviewUrl(sub.esquema_url);

    // Agrupar artículos por ley
    const byLey = new Map();
    arts.forEach((a) => {
      if (!byLey.has(a.ley_id)) byLey.set(a.ley_id, []);
      byLey.get(a.ley_id).push(a);
    });

    el.innerHTML = `
      <div class="page-header">
        <div>
          <button class="btn btn-ghost btn-sm" id="btn-back-opo" style="margin-bottom:6px; padding-left:0;">
            ← Volver a ${App.esc(opo?.nombre || 'Oposición')}
          </button>
          <h1 class="page-title">Tema ${App.esc(sub.tema_num ?? '')}: ${App.esc(sub.titulo)}</h1>
          <p class="page-subtitle">${App.esc(sub.bloque || '')} • <span class="badge st-${prog.estado}">${App.estadoLabel(prog.estado)} (${prog.pct}%)</span></p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-sub-test">📝 Test del subtema</button>
          <button class="btn" id="btn-sub-edit">Editar subtema</button>
        </div>
      </div>

      <!-- Esquema Resumen (Visor Drive / PDF integrado) -->
      <div class="pdf-viewer-card ${App.state.pdfExpanded ? 'is-expanded' : ''}">
        <div class="pdf-viewer-toolbar">
          <strong>📄 Esquema Resumen</strong>
          <div class="header-actions">
            ${
              sub.esquema_url
                ? `
                  ${previewUrl ? `<button class="btn btn-sm" id="btn-toggle-pdf">${App.state.pdfExpanded ? 'Salir pantalla completa' : '⛶ Pantalla completa'}</button>` : ''}
                  <a class="btn btn-sm" href="${App.esc(sub.esquema_url)}" target="_blank" rel="noopener">↗ Abrir fuera</a>
                  <button class="btn btn-sm" id="btn-edit-esquema">Cambiar</button>
                  <button class="btn btn-danger btn-sm" id="btn-clear-esquema">Borrar enlace</button>
                `
                : `<button class="btn btn-primary btn-sm" id="btn-edit-esquema">+ Añadir enlace PDF / Drive</button>`
            }
          </div>
        </div>
        ${
          sub.esquema_url
            ? previewUrl
              ? `<div class="pdf-iframe-wrap"><iframe class="pdf-iframe" src="${App.esc(previewUrl)}" allow="autoplay"></iframe></div>`
              : `<div style="padding:14px; font-size:13.5px;">Enlace guardado: <a href="${App.esc(sub.esquema_url)}" target="_blank" rel="noopener">${App.esc(sub.esquema_url)}</a></div>`
            : `<div style="padding:14px; font-size:13px; color:var(--text-muted);">Sin esquema vinculado. Pega un enlace de Google Drive en modo "Cualquier persona con el enlace (Lector)" para verlo incrustado aquí.</div>`
        }
      </div>

      <!-- Leyes y Artículos vinculados -->
      <div class="card" style="margin-bottom:18px;">
        <div class="page-header" style="margin-bottom:12px;">
          <h2 style="margin:0; font-size:17px;">📚 Leyes y Artículos (${arts.length})</h2>
          <div class="header-actions">
            <button class="btn btn-primary btn-sm" id="btn-link-arts">+ Añadir artículos / sección</button>
            ${
              arts.length
                ? `<button class="btn btn-sm ${App.state.estudiarEditMode ? 'btn-danger' : ''}" id="btn-toggle-unlink">
                    ${App.state.estudiarEditMode ? 'Terminar edición' : 'Quitar artículos'}
                  </button>`
                : ''
            }
          </div>
        </div>

        ${
          !arts.length
            ? `<p style="color:var(--text-muted); font-size:13.5px; margin:6px 0;">Todavía no has vinculado artículos a este subtema.</p>`
            : Array.from(byLey.entries())
                .map(([leyId, leyArts]) => {
                  const ley = App.state.leyes.find((l) => l.id === leyId);
                  return `
                  <div class="sec-l1-block">
                    <div class="sec-l1-header">
                      <span class="sec-l1-title">${App.esc(ley?.nombre_corto || ley?.nombre || 'Ley')} <span style="font-weight:400; color:var(--text-muted);">(${leyArts.length})</span></span>
                      <div class="row-actions">
                        <button class="btn btn-ghost btn-xs" data-goto-ley="${leyId}">Ver ley completa</button>
                        ${
                          App.state.estudiarEditMode
                            ? `<button class="btn btn-danger btn-xs" data-unlink-ley="${leyId}">Quitar ley del subtema</button>`
                            : ''
                        }
                      </div>
                    </div>
                    <div class="sec-l1-body">
                      ${renderGroupedArticlesHtml(leyId, leyArts, { removable: App.state.estudiarEditMode })}
                    </div>
                  </div>`;
                })
                .join('')
        }
      </div>

      <!-- Notas rápidas del subtema -->
      <div class="card">
        <label class="field-label" for="sub-notes-area">Notas personales del subtema</label>
        <textarea id="sub-notes-area" rows="4" placeholder="Anotaciones, trucos o enlaces rápidos...">${App.esc(sub.notas || '')}</textarea>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:10px; gap:10px; flex-wrap:wrap;">
          ${
            !arts.length
              ? `<div style="display:flex; align-items:center; gap:8px;">
                  <span style="font-size:12.5px; color:var(--text-muted);">Estado manual:</span>
                  <select id="sub-manual-state" style="width:auto;">
                    ${ESTADOS_ART.map((e) => `<option value="${e.id}" ${sub.estado_manual === e.id ? 'selected' : ''}>${e.label}</option>`).join('')}
                  </select>
                </div>`
              : `<span></span>`
          }
          <button class="btn btn-primary btn-sm" id="btn-save-sub-notes">Guardar notas</button>
        </div>
      </div>
    `;

    el.querySelector('#btn-back-opo').addEventListener('click', () => {
      App.state.currentOpoId = sub.oposicion_id;
      App.state.pdfExpanded = false;
      App.showView('oposicion-detalle');
    });
    el.querySelector('#btn-sub-edit').addEventListener('click', () => openSubtemaModal(sub.oposicion_id, sub));
    el.querySelector('#btn-sub-test').addEventListener('click', () => {
      if (App.Tests) App.Tests.openLauncher({ scope: 'subtema', subtemaId: sub.id });
    });
    el.querySelector('#btn-toggle-pdf')?.addEventListener('click', () => {
      App.state.pdfExpanded = !App.state.pdfExpanded;
      renderEstudiar();
    });
    el.querySelector('#btn-edit-esquema')?.addEventListener('click', () => {
      const url = prompt('Pega el enlace de Google Drive o PDF para este esquema:', sub.esquema_url || '');
      if (url === null) return;
      App.sb
        .from('temario_subtemas')
        .update({ esquema_url: url.trim() })
        .eq('id', sub.id)
        .then(async ({ error }) => {
          if (error) return App.toast(`Error: ${error.message}`, 'error');
          await App.reloadAll();
          renderEstudiar();
          App.toast('Esquema actualizado', 'success');
        });
    });
    el.querySelector('#btn-clear-esquema')?.addEventListener('click', async () => {
      if (!confirm('¿Borrar el enlace del esquema?')) return;
      const { error } = await App.sb.from('temario_subtemas').update({ esquema_url: '' }).eq('id', sub.id);
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.state.pdfExpanded = false;
      await App.reloadAll();
      renderEstudiar();
      App.toast('Enlace borrado', 'success');
    });

    el.querySelector('#btn-link-arts').addEventListener('click', () => openLinkArticulosModal(sub.id));
    el.querySelector('#btn-toggle-unlink')?.addEventListener('click', () => {
      App.state.estudiarEditMode = !App.state.estudiarEditMode;
      renderEstudiar();
    });

    el.querySelectorAll('[data-open-art]').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        if (e.target.closest('[data-unlink-art]')) return;
        App.openArticuloModal(chip.dataset.openArt);
      });
    });

    el.querySelectorAll('[data-unlink-art]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const artId = btn.dataset.unlinkArt;
        const { error } = await App.sb
          .from('subtema_articulos')
          .delete()
          .eq('subtema_id', sub.id)
          .eq('articulo_id', artId);
        if (error) return App.toast(`Error al quitar artículo: ${error.message}`, 'error');
        await App.reloadAll();
        renderEstudiar();
        App.toast('Artículo desvinculado del subtema', 'success');
      });
    });

    el.querySelectorAll('[data-unlink-ley]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const leyId = btn.dataset.unlinkLey;
        const artIds = App.state.articulos.filter((a) => a.ley_id === leyId).map((a) => a.id);
        if (!artIds.length) return;
        if (!confirm('¿Quitar todos los artículos de esta ley de este subtema? (No se borran de la Biblioteca).')) return;
        const { error } = await App.sb
          .from('subtema_articulos')
          .delete()
          .eq('subtema_id', sub.id)
          .in('articulo_id', artIds);
        if (error) return App.toast(`Error: ${error.message}`, 'error');
        await App.reloadAll();
        renderEstudiar();
        App.toast('Ley desvinculada del subtema', 'success');
      });
    });

    el.querySelectorAll('[data-goto-ley]').forEach((btn) => {
      btn.addEventListener('click', () => {
        App.state.currentLeyId = btn.dataset.gotoLey;
        App.showView('ley-detalle');
      });
    });

    el.querySelector('#btn-save-sub-notes').addEventListener('click', async () => {
      const payload = { notas: el.querySelector('#sub-notes-area').value };
      const ms = el.querySelector('#sub-manual-state');
      if (ms) payload.estado_manual = ms.value;
      const { error } = await App.sb.from('temario_subtemas').update(payload).eq('id', sub.id);
      if (error) return App.toast(`Error al guardar: ${error.message}`, 'error');
      await App.reloadAll();
      renderEstudiar();
      App.toast('Notas guardadas', 'success');
    });
  }

  function openLinkArticulosModal(subtemaId) {
    const leyes = App.state.leyes;
    if (!leyes.length) return App.toast('Crea primero una ley en la pestaña Leyes', 'error');

    const alreadyLinked = new Set(
      App.state.subtemaArticulos.filter((sa) => sa.subtema_id === subtemaId).map((sa) => sa.articulo_id)
    );

    App.openModal({
      title: 'Añadir artículos o sección al subtema',
      size: 'modal-lg',
      bodyHtml: `
        <div class="form-group">
          <label class="field-label">Ley</label>
          <select id="link-ley-sel">
            ${leyes.map((l) => `<option value="${l.id}">${App.esc(l.nombre_corto || l.nombre)}</option>`).join('')}
          </select>
        </div>

        <div class="card" style="background:var(--surface-alt); margin-bottom:14px; padding:12px;">
          <div style="font-size:12.5px; font-weight:700; margin-bottom:8px;">Opción rápida 1: Añadir una sección entera</div>
          <div class="form-grid">
            <div class="form-group" style="margin-bottom:0;">
              <label class="field-label">Nivel 1</label>
              <select id="link-sec-l1"><option value="">— Seleccionar —</option></select>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="field-label">Nivel 2 (opcional)</label>
              <select id="link-sec-l2" disabled><option value="">Toda la sección Nivel 1</option></select>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btn-add-section-arts" style="margin-top:10px;">+ Vincular sección entera</button>
        </div>

        <div class="form-group">
          <label class="field-label">Opción 2: Rango o lista de números (ej. 1-10, 14, 23)</label>
          <input type="text" id="link-range-inp" placeholder="Déjalo vacío si prefieres marcar abajo">
        </div>

        <div class="form-group">
          <label class="field-label">O selecciona artículos concretos:</label>
          <div id="link-arts-checklist" style="max-height:220px; overflow-y:auto; border:1px solid var(--border); border-radius:6px; padding:8px; display:flex; flex-wrap:wrap; gap:6px;"></div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-cancel-link">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-save-link">Vincular seleccionados</button>
      `
    });

    const leySel = document.getElementById('link-ley-sel');
    const l1Sel = document.getElementById('link-sec-l1');
    const l2Sel = document.getElementById('link-sec-l2');
    const listBox = document.getElementById('link-arts-checklist');

    function populateByLey() {
      const leyId = leySel.value;
      const secs = App.getSeccionesByLey(leyId);
      const l1s = secs.filter((s) => s.nivel === 1);
      l1Sel.innerHTML = `<option value="">— Seleccionar —</option>` + l1s.map((s) => `<option value="${s.id}">${App.esc(s.nombre)}</option>`).join('');
      l2Sel.innerHTML = `<option value="">Toda la sección Nivel 1</option>`;
      l2Sel.disabled = true;

      const arts = App.getArticulosByLey(leyId);
      if (!arts.length) {
        listBox.innerHTML = `<span style="font-size:12.5px; color:var(--text-muted);">Esta ley aún no tiene artículos cargados.</span>`;
      } else {
        listBox.innerHTML = arts
          .map((a) => {
            const linked = alreadyLinked.has(a.id);
            return `
            <label style="display:inline-flex; align-items:center; gap:5px; padding:4px 8px; border:1px solid var(--border); border-radius:5px; font-size:12.5px; cursor:pointer; background:${linked ? '#f1f5f9' : '#fff'}; opacity:${linked ? 0.6 : 1};">
              <input type="checkbox" value="${a.id}" ${linked ? 'disabled checked' : ''}>
              Art. ${App.esc(a.numero)}
            </label>`;
          })
          .join('');
      }
    }

    leySel.addEventListener('change', populateByLey);
    l1Sel.addEventListener('change', () => {
      const l1Id = l1Sel.value;
      const l2s = App.getSeccionesByLey(leySel.value).filter((s) => s.nivel === 2 && s.parent_id === l1Id);
      l2Sel.innerHTML = `<option value="">Toda la sección Nivel 1</option>` + l2s.map((s) => `<option value="${s.id}">${App.esc(s.nombre)}</option>`).join('');
      l2Sel.disabled = !l1Id || !l2s.length;
    });
    populateByLey();

    async function linkArticleIds(ids) {
      const newIds = [...new Set(ids)].filter((id) => !alreadyLinked.has(id));
      if (!newIds.length) return App.toast('Esos artículos ya estaban vinculados o no hay coincidencias', 'info');
      const rows = newIds.map((articulo_id) => ({ subtema_id: subtemaId, articulo_id }));
      const { error } = await App.sb.from('subtema_articulos').insert(rows);
      if (error) return App.toast(`Error al vincular: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      renderEstudiar();
      App.toast(`${newIds.length} artículo(s) vinculado(s)`, 'success');
    }

    document.getElementById('btn-add-section-arts').addEventListener('click', () => {
      const targetSecId = l2Sel.value || l1Sel.value;
      if (!targetSecId) return App.toast('Selecciona una sección primero', 'error');
      const validSecIds = new Set(App.getSeccionDescendantIds(targetSecId));
      const ids = App.getArticulosByLey(leySel.value)
        .filter((a) => validSecIds.has(a.seccion_id))
        .map((a) => a.id);
      if (!ids.length) return App.toast('Esa sección no tiene artículos asignados todavía', 'error');
      linkArticleIds(ids);
    });

    document.getElementById('btn-save-link').addEventListener('click', () => {
      const leyArts = App.getArticulosByLey(leySel.value);
      const ids = [];

      // Checkboxes
      listBox.querySelectorAll('input[type="checkbox"]:checked:not(:disabled)').forEach((cb) => ids.push(cb.value));

      // Rango
      const rangeStr = document.getElementById('link-range-inp').value.trim();
      if (rangeStr) {
        const tokens = rangeStr.split(',').map((t) => t.trim()).filter(Boolean);
        tokens.forEach((tok) => {
          const m = tok.match(/^(\d+)\s*-\s*(\d+)$/);
          if (m) {
            const a = parseInt(m[1], 10);
            const b = parseInt(m[2], 10);
            const min = Math.min(a, b);
            const max = Math.max(a, b);
            leyArts.forEach((art) => {
              const n = Math.floor(art.numero_orden ?? App.parseNumeroOrden(art.numero));
              if (n >= min && n <= max) ids.push(art.id);
            });
          } else {
            const found = leyArts.find((art) => String(art.numero).toLowerCase() === tok.toLowerCase());
            if (found) ids.push(found.id);
          }
        });
      }
      linkArticleIds(ids);
    });

    document.getElementById('btn-cancel-link').addEventListener('click', App.closeModal);
  }

  /* ==================== VISTA: BIBLIOTECA DE LEYES ==================== */
  function renderLeyes() {
    const el = document.getElementById('view-leyes');
    const leyes = App.state.leyes;

    el.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Biblioteca de Leyes</h1>
          <p class="page-subtitle">Repositorio central compartido entre todas tus oposiciones</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-new-ley">+ Nueva ley</button>
        </div>
      </div>

      ${
        !leyes.length
          ? `<div class="card" style="text-align:center; padding:34px; color:var(--text-muted);">
              Aún no hay leyes en tu biblioteca.
            </div>`
          : `<div class="cards-grid">
              ${leyes
                .map((l) => {
                  const arts = App.getArticulosByLey(l.id);
                  const secs = App.getSeccionesByLey(l.id);
                  const dom = arts.filter((a) => a.estado === 'dominado').length;
                  const pct = arts.length ? Math.round((dom / arts.length) * 100) : 0;
                  return `
                  <div class="opo-card" data-ley-id="${l.id}" style="border-top-color:var(--purple);">
                    <div class="opo-card-top">
                      <h3>${App.esc(l.nombre_corto || l.nombre)}</h3>
                      ${l.codigo_boe ? `<span class="badge">${App.esc(l.codigo_boe)}</span>` : ''}
                    </div>
                    ${l.nombre_corto && l.nombre !== l.nombre_corto ? `<div style="font-size:12.5px; color:var(--text-muted);">${App.esc(l.nombre)}</div>` : ''}
                    <div class="opo-meta">
                      <span>${arts.length} artículos</span>
                      <span>• ${secs.length} secciones</span>
                    </div>
                    <div style="margin-top:auto;">
                      <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted); margin-bottom:4px;">
                        <span>Dominados: ${dom}/${arts.length}</span>
                        <strong>${pct}%</strong>
                      </div>
                      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%; background:var(--purple);"></div></div>
                    </div>
                  </div>`;
                })
                .join('')}
            </div>`
      }
    `;

    el.querySelector('#btn-new-ley').addEventListener('click', () => openLeyModal(null));
    el.querySelectorAll('[data-ley-id]').forEach((card) => {
      card.addEventListener('click', () => {
        App.state.currentLeyId = card.dataset.leyId;
        App.showView('ley-detalle');
      });
    });
  }

  function openLeyModal(ley) {
    const isEdit = Boolean(ley);
    const l = ley || {};
    App.openModal({
      title: isEdit ? 'Editar ley' : 'Nueva ley',
      bodyHtml: `
        <form id="form-ley">
          <div class="form-group">
            <label class="field-label">Nombre completo *</label>
            <input type="text" name="nombre" required value="${App.esc(l.nombre || '')}" placeholder="Ej. Constitución Española de 1978">
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label class="field-label">Nombre corto / siglas</label>
              <input type="text" name="nombre_corto" value="${App.esc(l.nombre_corto || '')}" placeholder="Ej. CE 1978">
            </div>
            <div class="form-group">
              <label class="field-label">Código BOE (opcional)</label>
              <input type="text" name="codigo_boe" value="${App.esc(l.codigo_boe || '')}" placeholder="Ej. BOE-A-1978-31229">
            </div>
          </div>
          <div class="form-group">
            <label class="field-label">Enlace oficial BOE (URL)</label>
            <input type="url" name="url_boe" value="${App.esc(l.url_boe || '')}">
          </div>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn-danger" id="btn-del-ley" style="margin-right:auto;">Eliminar ley</button>` : ''}
        <button type="button" class="btn" id="btn-cancel-ley">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-save-ley">Guardar</button>
      `
    });

    document.getElementById('btn-cancel-ley').addEventListener('click', App.closeModal);
    document.getElementById('btn-del-ley')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta ley, sus secciones y todos sus artículos?')) return;
      const { error } = await App.sb.from('leyes').delete().eq('id', ley.id);
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      App.state.currentLeyId = null;
      App.showView('leyes');
      App.toast('Ley eliminada', 'success');
    });

    document.getElementById('btn-save-ley').addEventListener('click', async () => {
      const fd = new FormData(document.getElementById('form-ley'));
      const payload = {
        nombre: String(fd.get('nombre') || '').trim(),
        nombre_corto: String(fd.get('nombre_corto') || '').trim(),
        codigo_boe: String(fd.get('codigo_boe') || '').trim(),
        url_boe: String(fd.get('url_boe') || '').trim()
      };
      if (!payload.nombre) return App.toast('El nombre es obligatorio', 'error');

      const { error } = isEdit
        ? await App.sb.from('leyes').update(payload).eq('id', ley.id)
        : await App.sb.from('leyes').insert(payload);

      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      App.renderCurrentView();
      App.toast('Ley guardada', 'success');
    });
  }

  /* ==================== VISTA: DETALLE DE LEY (2 NIVELES DE SECCIONES) ==================== */
  function renderLeyDetalle() {
    const el = document.getElementById('view-ley-detalle');
    const ley = App.state.leyes.find((l) => l.id === App.state.currentLeyId);
    if (!ley) return App.showView('leyes');

    const arts = App.getArticulosByLey(ley.id);
    const tree = App.getSeccionTreeByLey(ley.id);
    const validSecIds = new Set(App.getSeccionesByLey(ley.id).map((s) => s.id));
    const ungrouped = arts.filter((a) => !a.seccion_id || !validSecIds.has(a.seccion_id));

    const chipHtml = (a) => `
      <span class="art-chip st-${a.estado || 'sin_tocar'}" data-open-art="${a.id}" title="${App.esc(a.titulo_articulo || '')}">
        <span>Art. ${App.esc(a.numero)}</span>
        ${a.titulo_articulo ? `<span class="art-chip-sub">${App.esc(a.titulo_articulo)}</span>` : ''}
        ${a.imagen_path || a.imagen_url ? `<span title="Tiene imagen">🖼️</span>` : ''}
      </span>`;

    el.innerHTML = `
      <div class="page-header">
        <div>
          <button class="btn btn-ghost btn-sm" id="btn-back-leyes" style="margin-bottom:6px; padding-left:0;">← Volver a Leyes</button>
          <h1 class="page-title">${App.esc(ley.nombre_corto || ley.nombre)}</h1>
          <p class="page-subtitle">
            ${App.esc(ley.nombre)}
            ${ley.url_boe ? ` • <a href="${App.esc(ley.url_boe)}" target="_blank" rel="noopener">Abrir en BOE ↗</a>` : ''}
          </p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="btn-ley-test">📝 Test de la ley</button>
          <button class="btn" id="btn-new-sec-l1">+ Sección Nivel 1</button>
          <button class="btn" id="btn-new-art">+ Artículo</button>
          <button class="btn" id="btn-bulk-arts">+ Rango / Lote</button>
          <button class="btn" id="btn-edit-ley">Editar ley</button>
        </div>
      </div>

      ${tree
        .map((l1) => {
          const l1Arts = arts.filter((a) => a.seccion_id === l1.id);
          return `
          <div class="sec-l1-block">
            <div class="sec-l1-header">
              <span class="sec-l1-title">${App.esc(l1.nombre)}</span>
              <div class="row-actions">
                <button class="btn btn-xs" data-test-sec="${l1.id}">📝 Test</button>
                <button class="btn btn-xs" data-add-l2="${l1.id}">+ Nivel 2</button>
                <button class="btn btn-ghost btn-xs" data-edit-sec="${l1.id}">Editar</button>
                <button class="btn btn-ghost btn-xs" data-del-sec="${l1.id}" style="color:var(--danger);">Borrar</button>
              </div>
            </div>
            <div class="sec-l1-body">
              ${
                l1Arts.length
                  ? `<div class="art-chips-grid">${l1Arts.map(chipHtml).join('')}</div>`
                  : !l1.children.length
                    ? `<div style="font-size:12.5px; color:var(--text-muted);">Sin artículos asignados todavía.</div>`
                    : ''
              }
              ${l1.children
                .map((l2) => {
                  const l2Arts = arts.filter((a) => a.seccion_id === l2.id);
                  return `
                  <div class="sec-l2-block">
                    <div class="sec-l2-header">
                      <span class="sec-l2-title">${App.esc(l2.nombre)}</span>
                      <div class="row-actions">
                        <button class="btn btn-xs" data-test-sec="${l2.id}">📝 Test</button>
                        <button class="btn btn-ghost btn-xs" data-edit-sec="${l2.id}">Editar</button>
                        <button class="btn btn-ghost btn-xs" data-del-sec="${l2.id}" style="color:var(--danger);">Borrar</button>
                      </div>
                    </div>
                    ${
                      l2Arts.length
                        ? `<div class="art-chips-grid">${l2Arts.map(chipHtml).join('')}</div>`
                        : `<div style="font-size:12px; color:var(--text-muted);">Sin artículos asignados.</div>`
                    }
                  </div>`;
                })
                .join('')}
            </div>
          </div>`;
        })
        .join('')}

      <div class="sec-l1-block">
        <div class="sec-l1-header">
          <span class="sec-l1-title">Artículos sin sección (${ungrouped.length})</span>
          ${ungrouped.length && tree.length ? `<button class="btn btn-xs" id="btn-assign-sec-bulk">Asignar sección en lote</button>` : ''}
        </div>
        <div class="sec-l1-body">
          ${
            ungrouped.length
              ? `<div class="art-chips-grid">${ungrouped.map(chipHtml).join('')}</div>`
              : `<div style="font-size:12.5px; color:var(--text-muted);">Todos los artículos están organizados en secciones (o aún no has añadido artículos).</div>`
          }
        </div>
      </div>
    `;

    el.querySelector('#btn-back-leyes').addEventListener('click', () => App.showView('leyes'));
    el.querySelector('#btn-edit-ley').addEventListener('click', () => openLeyModal(ley));
    el.querySelector('#btn-ley-test').addEventListener('click', () => {
      if (App.Tests) App.Tests.openLauncher({ scope: 'ley', leyId: ley.id });
    });
    el.querySelector('#btn-new-sec-l1').addEventListener('click', () => openSeccionModal(ley.id, 1, null, null));
    el.querySelector('#btn-new-art').addEventListener('click', () => App.openArticuloModal(null, ley.id));
    el.querySelector('#btn-bulk-arts').addEventListener('click', () => openBulkArticulosModal(ley.id));
    el.querySelector('#btn-assign-sec-bulk')?.addEventListener('click', () => openBulkAssignSeccionModal(ley.id));

    el.querySelectorAll('[data-add-l2]').forEach((b) => {
      b.addEventListener('click', () => openSeccionModal(ley.id, 2, b.dataset.addL2, null));
    });
    el.querySelectorAll('[data-edit-sec]').forEach((b) => {
      b.addEventListener('click', () => {
        const sec = App.state.secciones.find((s) => s.id === b.dataset.editSec);
        if (sec) openSeccionModal(ley.id, sec.nivel, sec.parent_id, sec);
      });
    });
    el.querySelectorAll('[data-del-sec]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!confirm('¿Borrar esta sección? Los artículos pasarán a "Sin sección" pero NO se borrarán.')) return;
        const { error } = await App.sb.from('ley_secciones').delete().eq('id', b.dataset.delSec);
        if (error) return App.toast(`Error: ${error.message}`, 'error');
        await App.reloadAll();
        renderLeyDetalle();
        App.toast('Sección eliminada', 'success');
      });
    });
    el.querySelectorAll('[data-test-sec]').forEach((b) => {
      b.addEventListener('click', () => {
        if (App.Tests) App.Tests.openLauncher({ scope: 'seccion', leyId: ley.id, seccionId: b.dataset.testSec });
      });
    });
    el.querySelectorAll('[data-open-art]').forEach((chip) => {
      chip.addEventListener('click', () => App.openArticuloModal(chip.dataset.openArt));
    });
  }

  function openSeccionModal(leyId, nivel, parentId, sec) {
    const isEdit = Boolean(sec);
    const l1s = App.getSeccionesByLey(leyId).filter((s) => s.nivel === 1);
    const siblings = App.getSeccionesByLey(leyId).filter((s) => s.nivel === nivel && s.parent_id === parentId);

    App.openModal({
      title: isEdit ? `Editar sección Nivel ${nivel}` : `Nueva sección Nivel ${nivel}`,
      bodyHtml: `
        <form id="form-sec">
          <div class="form-group">
            <label class="field-label">Nombre *</label>
            <input type="text" name="nombre" required value="${App.esc(sec?.nombre || '')}" placeholder="${nivel === 1 ? 'Ej. Título I: Derechos y deberes' : 'Ej. Capítulo II: Derechos y libertades'}">
          </div>
          ${
            nivel === 2
              ? `<div class="form-group">
                  <label class="field-label">Sección padre (Nivel 1)</label>
                  <select name="parent_id">
                    ${l1s.map((l1) => `<option value="${l1.id}" ${(sec?.parent_id || parentId) === l1.id ? 'selected' : ''}>${App.esc(l1.nombre)}</option>`).join('')}
                  </select>
                </div>`
              : ''
          }
          <div class="form-group">
            <label class="field-label">Orden</label>
            <input type="number" name="orden" value="${App.esc(sec?.orden ?? siblings.length + 1)}">
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-cancel-sec">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-save-sec">Guardar</button>
      `
    });

    document.getElementById('btn-cancel-sec').addEventListener('click', App.closeModal);
    document.getElementById('btn-save-sec').addEventListener('click', async () => {
      const fd = new FormData(document.getElementById('form-sec'));
      const payload = {
        ley_id: leyId,
        nivel,
        parent_id: nivel === 2 ? String(fd.get('parent_id') || parentId) : null,
        nombre: String(fd.get('nombre') || '').trim(),
        orden: parseInt(fd.get('orden'), 10) || 0
      };
      if (!payload.nombre) return App.toast('El nombre es obligatorio', 'error');

      const { error } = isEdit
        ? await App.sb.from('ley_secciones').update(payload).eq('id', sec.id)
        : await App.sb.from('ley_secciones').insert(payload);

      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      renderLeyDetalle();
      App.toast('Sección guardada', 'success');
    });
  }

  function renderSeccionSelectOptions(leyId, selectedSeccionId = '') {
    const tree = App.getSeccionTreeByLey(leyId);
    let opts = `<option value="">— Sin sección —</option>`;
    tree.forEach((l1) => {
      opts += `<option value="${l1.id}" ${selectedSeccionId === l1.id ? 'selected' : ''}>${App.esc(l1.nombre)}</option>`;
      l1.children.forEach((l2) => {
        opts += `<option value="${l2.id}" ${selectedSeccionId === l2.id ? 'selected' : ''}>↳ ${App.esc(l1.nombre)} / ${App.esc(l2.nombre)}</option>`;
      });
    });
    return opts;
  }

  function openBulkArticulosModal(leyId) {
    App.openModal({
      title: 'Crear artículos en bloque',
      bodyHtml: `
        <div class="form-group">
          <label class="field-label">Rango o lista de números *</label>
          <input type="text" id="bulk-art-range" placeholder="Ej. 1-30, 31 bis, DA 1">
        </div>
        <div class="form-group">
          <label class="field-label">Asignar a sección (opcional)</label>
          <select id="bulk-art-sec">${renderSeccionSelectOptions(leyId)}</select>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-cancel-bulk">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-run-bulk">Crear artículos</button>
      `
    });
    document.getElementById('btn-cancel-bulk').addEventListener('click', App.closeModal);
    document.getElementById('btn-run-bulk').addEventListener('click', async () => {
      const raw = document.getElementById('bulk-art-range').value.trim();
      const seccion_id = document.getElementById('bulk-art-sec').value || null;
      if (!raw) return App.toast('Introduce al menos un número o rango', 'error');

      const existing = new Set(App.getArticulosByLey(leyId).map((a) => String(a.numero).toLowerCase()));
      const nums = [];
      raw.split(',').map((t) => t.trim()).filter(Boolean).forEach((tok) => {
        const m = tok.match(/^(\d+)\s*-\s*(\d+)$/);
        if (m) {
          const min = Math.min(parseInt(m[1], 10), parseInt(m[2], 10));
          const max = Math.max(parseInt(m[1], 10), parseInt(m[2], 10));
          for (let n = min; n <= max; n++) nums.push(String(n));
        } else {
          nums.push(tok);
        }
      });

      const toInsert = [...new Set(nums)]
        .filter((n) => !existing.has(n.toLowerCase()))
        .map((n) => ({
          ley_id: leyId,
          numero: n,
          numero_orden: App.parseNumeroOrden(n),
          seccion_id,
          estado: 'sin_tocar',
          vueltas: 0
        }));

      if (!toInsert.length) return App.toast('Todos esos artículos ya existían', 'info');
      const { error } = await App.sb.from('articulos').insert(toInsert);
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      renderLeyDetalle();
      App.toast(`${toInsert.length} artículo(s) creado(s)`, 'success');
    });
  }

  function openBulkAssignSeccionModal(leyId) {
    App.openModal({
      title: 'Mover artículos a una sección',
      bodyHtml: `
        <div class="form-group">
          <label class="field-label">Rango o números a mover (ej. 10-55)</label>
          <input type="text" id="move-art-range" placeholder="Ej. 1-9, 10">
        </div>
        <div class="form-group">
          <label class="field-label">Sección destino</label>
          <select id="move-art-sec">${renderSeccionSelectOptions(leyId)}</select>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-cancel-move">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-run-move">Mover artículos</button>
      `
    });
    document.getElementById('btn-cancel-move').addEventListener('click', App.closeModal);
    document.getElementById('btn-run-move').addEventListener('click', async () => {
      const raw = document.getElementById('move-art-range').value.trim();
      const seccion_id = document.getElementById('move-art-sec').value || null;
      if (!raw) return App.toast('Indica qué artículos mover', 'error');

      const leyArts = App.getArticulosByLey(leyId);
      const ids = [];
      raw.split(',').map((t) => t.trim()).filter(Boolean).forEach((tok) => {
        const m = tok.match(/^(\d+)\s*-\s*(\d+)$/);
        if (m) {
          const min = Math.min(parseInt(m[1], 10), parseInt(m[2], 10));
          const max = Math.max(parseInt(m[1], 10), parseInt(m[2], 10));
          leyArts.forEach((a) => {
            const n = Math.floor(a.numero_orden ?? App.parseNumeroOrden(a.numero));
            if (n >= min && n <= max) ids.push(a.id);
          });
        } else {
          const found = leyArts.find((a) => String(a.numero).toLowerCase() === tok.toLowerCase());
          if (found) ids.push(found.id);
        }
      });

      if (!ids.length) return App.toast('No se encontraron artículos coincidentes', 'error');
      const { error } = await App.sb.from('articulos').update({ seccion_id }).in('id', ids);
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      renderLeyDetalle();
      App.toast(`${ids.length} artículo(s) actualizado(s)`, 'success');
    });
  }

  /* ==================== FICHA DE ARTÍCULO (+ SUPABASE STORAGE COMPRIMIDO) ==================== */
  App.openArticuloModal = async (artId, defaultLeyId = null) => {
    const isEdit = Boolean(artId);
    const art = isEdit
      ? App.state.articulos.find((a) => a.id === artId)
      : { ley_id: defaultLeyId || App.state.leyes[0]?.id, estado: 'sin_tocar', vueltas: 0 };
    if (!art) return;

    const ley = App.state.leyes.find((l) => l.id === art.ley_id);
    const initialImgUrl = art.imagen_path ? await App.getSignedImageUrl(art.imagen_path) : art.imagen_url || '';

    App.openModal({
      title: isEdit ? `${ley?.nombre_corto || 'Ley'} — Art. ${art.numero}` : 'Nuevo artículo',
      size: 'modal-lg',
      bodyHtml: `
        <form id="form-art">
          <div class="form-grid">
            <div class="form-group">
              <label class="field-label">Número *</label>
              <input type="text" name="numero" required value="${App.esc(art.numero || '')}" placeholder="Ej. 14 o 14 bis">
            </div>
            <div class="form-group">
              <label class="field-label">Estado de estudio</label>
              <select name="estado">
                ${ESTADOS_ART.map((e) => `<option value="${e.id}" ${art.estado === e.id ? 'selected' : ''}>${e.label}</option>`).join('')}
              </select>
            </div>
            <div class="form-group full">
              <label class="field-label">Sección (Nivel 1 / Nivel 2)</label>
              <select name="seccion_id">${renderSeccionSelectOptions(art.ley_id, art.seccion_id || '')}</select>
            </div>
            <div class="form-group full">
              <label class="field-label">Título del artículo</label>
              <input type="text" name="titulo_articulo" value="${App.esc(art.titulo_articulo || '')}" placeholder="Ej. Igualdad ante la ley">
            </div>
            <div class="form-group">
              <label class="field-label">Vueltas / Repasos</label>
              <input type="number" name="vueltas" min="0" value="${App.esc(art.vueltas ?? 0)}">
            </div>
            <div class="form-group">
              <label class="field-label">Ubicación textual (opcional)</label>
              <input type="text" name="ubicacion" value="${App.esc(art.ubicacion || '')}">
            </div>
          </div>

          <div class="form-group">
            <label class="field-label">Texto oficial</label>
            <textarea name="texto_oficial" rows="5" placeholder="Texto literal del BOE...">${App.esc(art.texto_oficial || '')}</textarea>
          </div>

          <div class="form-group">
            <label class="field-label">Explicación / Esquema propio</label>
            <textarea name="explicacion" rows="4" placeholder="Tu resumen, plazos clave, reglas mnemotécnicas...">${App.esc(art.explicacion || '')}</textarea>
          </div>

          <!-- Imagen / Croquis privado en Supabase Storage -->
          <div class="card" style="background:var(--surface-alt); padding:12px; margin-bottom:10px;">
            <label class="field-label" style="margin-bottom:6px;">🖼️ Imagen / Croquis del artículo</label>
            <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
              <input type="file" id="art-img-file" accept="image/*" style="width:auto; flex:1; min-width:200px;">
              ${initialImgUrl ? `<button type="button" class="btn btn-danger btn-sm" id="btn-del-art-img">Borrar imagen</button>` : ''}
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Se comprime automáticamente antes de guardarse en tu almacén privado.</div>
            <div id="art-img-container">
              ${
                initialImgUrl
                  ? `<div class="art-img-preview"><img id="art-img-thumb" src="${App.esc(initialImgUrl)}" alt="Croquis"></div>`
                  : ''
              }
            </div>
            <div class="form-group" style="margin-top:10px; margin-bottom:0;">
              <label class="field-label">O enlace externo de imagen (opcional)</label>
              <input type="url" name="imagen_url" value="${App.esc(art.imagen_url || '')}" placeholder="https://...">
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn-danger" id="btn-del-art" style="margin-right:auto;">Eliminar</button>` : ''}
        ${isEdit ? `<button type="button" class="btn" id="btn-test-art">📝 Test del artículo</button>` : ''}
        <button type="button" class="btn" id="btn-cancel-art">Cancelar</button>
        <button type="button" class="btn btn-primary" id="btn-save-art">Guardar</button>
      `
    });

    let deleteExistingImage = false;
    document.getElementById('art-img-thumb')?.addEventListener('click', (e) => App.openLightbox(e.target.src));

    document.getElementById('btn-del-art-img')?.addEventListener('click', () => {
      deleteExistingImage = true;
      document.getElementById('art-img-container').innerHTML = `<div style="font-size:12px; color:var(--danger); margin-top:6px;">Imagen marcada para borrar al guardar.</div>`;
      const urlInput = document.querySelector('#form-art input[name="imagen_url"]');
      if (urlInput) urlInput.value = '';
    });

    document.getElementById('btn-cancel-art').addEventListener('click', App.closeModal);
    document.getElementById('btn-test-art')?.addEventListener('click', () => {
      App.closeModal();
      if (App.Tests) App.Tests.openLauncher({ scope: 'articulo', articuloId: art.id, leyId: art.ley_id });
    });

    document.getElementById('btn-del-art')?.addEventListener('click', async () => {
      if (!confirm('¿Eliminar este artículo de la biblioteca central?')) return;
      if (art.imagen_path) {
        await App.sb.storage.from(STORAGE_BUCKET).remove([art.imagen_path]);
        signedUrlCache.delete(art.imagen_path);
      }
      const { error } = await App.sb.from('articulos').delete().eq('id', art.id);
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      App.closeModal();
      await App.reloadAll();
      App.renderCurrentView();
      App.toast('Artículo eliminado', 'success');
    });

    document.getElementById('btn-save-art').addEventListener('click', async () => {
      const btn = document.getElementById('btn-save-art');
      btn.disabled = true;
      btn.textContent = 'Guardando...';
      try {
        const fd = new FormData(document.getElementById('form-art'));
        const numero = String(fd.get('numero') || '').trim();
        if (!numero) {
          btn.disabled = false;
          btn.textContent = 'Guardar';
          return App.toast('El número es obligatorio', 'error');
        }

        let imagen_path = art.imagen_path || '';
        let imagen_url = String(fd.get('imagen_url') || '').trim();
        const fileInput = document.getElementById('art-img-file');
        const newFile = fileInput.files[0];

        if ((deleteExistingImage || newFile) && art.imagen_path) {
          await App.sb.storage.from(STORAGE_BUCKET).remove([art.imagen_path]);
          signedUrlCache.delete(art.imagen_path);
          imagen_path = '';
        }

        if (newFile) {
          const blob = await compressImageFile(newFile);
          const safeNum = numero.replace(/[^a-zA-Z0-9_-]/g, '_');
          const path = `${art.ley_id}/${safeNum}_${Date.now()}.jpg`;
          const { error: upErr } = await App.sb.storage
            .from(STORAGE_BUCKET)
            .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
          if (upErr) throw upErr;
          imagen_path = path;
        }

        const payload = {
          ley_id: art.ley_id,
          numero,
          numero_orden: App.parseNumeroOrden(numero),
          seccion_id: String(fd.get('seccion_id') || '') || null,
          titulo_articulo: String(fd.get('titulo_articulo') || '').trim(),
          ubicacion: String(fd.get('ubicacion') || '').trim(),
          estado: String(fd.get('estado') || 'sin_tocar'),
          vueltas: parseInt(fd.get('vueltas'), 10) || 0,
          texto_oficial: String(fd.get('texto_oficial') || ''),
          explicacion: String(fd.get('explicacion') || ''),
          imagen_url,
          imagen_path,
          updated_at: new Date().toISOString()
        };

        const { error } = isEdit
          ? await App.sb.from('articulos').update(payload).eq('id', art.id)
          : await App.sb.from('articulos').insert(payload);

        if (error) throw error;
        App.closeModal();
        await App.reloadAll();
        App.renderCurrentView();
        App.toast('Artículo guardado', 'success');
      } catch (err) {
        App.toast(`Error: ${err.message || err}`, 'error');
        btn.disabled = false;
        btn.textContent = 'Guardar';
      }
    });
  };

  /* ==================== VISTA: COMPARADOR DE TEMARIOS ==================== */
  function renderComparador() {
    const el = document.getElementById('view-comparador');
    const opos = App.state.oposiciones;

    if (App.state.comparadorOpoIds.length < 2 && opos.length >= 2) {
      App.state.comparadorOpoIds = [opos[0].id, opos[1].id];
    }

    const selIds = App.state.comparadorOpoIds;
    const opoA = opos.find((o) => o.id === selIds[0]);
    const opoB = opos.find((o) => o.id === selIds[1]);

    // Artículos compartidos
    const getOpoArtSet = (opoId) => {
      const subIds = new Set(App.getSubtemasByOpo(opoId).map((s) => s.id));
      return new Set(App.state.subtemaArticulos.filter((sa) => subIds.has(sa.subtema_id)).map((sa) => sa.articulo_id));
    };

    let sharedHtml = '';
    if (opoA && opoB && opoA.id !== opoB.id) {
      const setA = getOpoArtSet(opoA.id);
      const setB = getOpoArtSet(opoB.id);
      const commonArtIds = [...setA].filter((id) => setB.has(id));
      const onlyA = setA.size - commonArtIds.length;
      const onlyB = setB.size - commonArtIds.length;
      const union = setA.size + setB.size - commonArtIds.length;
      const pct = union ? Math.round((commonArtIds.length / union) * 100) : 0;

      // Coincidencia textual básica de títulos
      const stop = new Set(['de', 'la', 'el', 'los', 'las', 'en', 'del', 'y', 'a', 'por', 'para', 'con', 'sobre', 'su', 'sus', 'un', 'una']);
      const synGroups = App.state.sinonimos.map((s) =>
        String(s.terminos || '')
          .toLowerCase()
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      );
      const normTokens = (txt) => {
        const words = String(txt || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length > 2 && !stop.has(w));
        return new Set(
          words.map((w) => {
            const g = synGroups.find((grp) => grp.includes(w));
            return g ? g[0] : w;
          })
        );
      };

      const subsA = App.getSubtemasByOpo(opoA.id);
      const subsB = App.getSubtemasByOpo(opoB.id);
      const matches = [];
      subsA.forEach((sa) => {
        const tA = normTokens(sa.titulo);
        if (!tA.size) return;
        subsB.forEach((sb) => {
          const tB = normTokens(sb.titulo);
          const inter = [...tA].filter((w) => tB.has(w)).length;
          const score = inter / Math.min(tA.size, tB.size || 1);
          if (inter >= 2 && score >= 0.45) matches.push({ sa, sb, score: Math.round(score * 100) });
        });
      });
      matches.sort((a, b) => b.score - a.score);

      sharedHtml = `
        <div class="info-strip">
          <div class="info-pill"><div class="k">Artículos en común</div><div class="v">${commonArtIds.length} (${pct}%)</div></div>
          <div class="info-pill"><div class="k">Solo en ${App.esc(opoA.nombre)}</div><div class="v">${onlyA}</div></div>
          <div class="info-pill"><div class="k">Solo en ${App.esc(opoB.nombre)}</div><div class="v">${onlyB}</div></div>
          <div class="info-pill"><div class="k">Subtemas similares</div><div class="v">${matches.length}</div></div>
        </div>

        <div class="card" style="margin-bottom:16px;">
          <h3 style="margin-top:0;">Subtemas con alta similitud</h3>
          ${
            !matches.length
              ? `<p style="color:var(--text-muted); font-size:13.5px;">No se detectaron coincidencias claras por título.</p>`
              : `<div class="table-wrap"><table class="data-table">
                  <thead><tr><th>${App.esc(opoA.nombre)}</th><th>${App.esc(opoB.nombre)}</th><th style="width:90px;">Afín</th></tr></thead>
                  <tbody>
                    ${matches
                      .slice(0, 40)
                      .map(
                        (m) => `<tr>
                        <td>T.${App.esc(m.sa.tema_num)} — ${App.esc(m.sa.titulo)}</td>
                        <td>T.${App.esc(m.sb.tema_num)} — ${App.esc(m.sb.titulo)}</td>
                        <td><span class="badge st-dominado">${m.score}%</span></td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table></div>`
          }
        </div>
      `;
    }

    el.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Comparador de Temarios</h1>
          <p class="page-subtitle">Detecta artículos compartidos y subtemas comunes entre dos oposiciones</p>
        </div>
        <button class="btn btn-sm" id="btn-manage-syn">Sinónimos (${App.state.sinonimos.length})</button>
      </div>

      ${
        opos.length < 2
          ? `<div class="card" style="color:var(--text-muted);">Necesitas al menos 2 oposiciones creadas para comparar temarios.</div>`
          : `
            <div class="card" style="margin-bottom:16px;">
              <div class="form-grid">
                <div class="form-group" style="margin-bottom:0;">
                  <label class="field-label">Oposición A</label>
                  <select id="cmp-opo-a">${opos.map((o) => `<option value="${o.id}" ${o.id === selIds[0] ? 'selected' : ''}>${App.esc(o.nombre)}</option>`).join('')}</select>
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  <label class="field-label">Oposición B</label>
                  <select id="cmp-opo-b">${opos.map((o) => `<option value="${o.id}" ${o.id === selIds[1] ? 'selected' : ''}>${App.esc(o.nombre)}</option>`).join('')}</select>
                </div>
              </div>
            </div>
            ${sharedHtml}
          `
      }
    `;

    el.querySelector('#cmp-opo-a')?.addEventListener('change', (e) => {
      App.state.comparadorOpoIds[0] = e.target.value;
      renderComparador();
    });
    el.querySelector('#cmp-opo-b')?.addEventListener('change', (e) => {
      App.state.comparadorOpoIds[1] = e.target.value;
      renderComparador();
    });
    el.querySelector('#btn-manage-syn')?.addEventListener('click', openSinonimosModal);
  }

  function openSinonimosModal() {
    App.openModal({
      title: 'Sinónimos para el Comparador',
      bodyHtml: `
        <p style="font-size:13px; color:var(--text-muted); margin-top:0;">Añade términos equivalentes separados por comas (ej. <em>hacienda, tributario, fiscal</em>).</p>
        <div style="display:flex; gap:8px; margin-bottom:12px;">
          <input type="text" id="new-syn-inp" placeholder="término1, término2, término3">
          <button type="button" class="btn btn-primary" id="btn-add-syn">Añadir</button>
        </div>
        <div id="syn-list">
          ${App.state.sinonimos
            .map(
              (s) => `<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px solid var(--border); font-size:13px;">
                <span>${App.esc(s.terminos)}</span>
                <button type="button" class="btn btn-ghost btn-xs" data-del-syn="${s.id}" style="color:var(--danger);">Borrar</button>
              </div>`
            )
            .join('')}
        </div>
      `,
      footerHtml: `<button type="button" class="btn" id="btn-close-syn">Cerrar</button>`
    });

    document.getElementById('btn-close-syn').addEventListener('click', App.closeModal);
    document.getElementById('btn-add-syn').addEventListener('click', async () => {
      const val = document.getElementById('new-syn-inp').value.trim();
      if (!val) return;
      const { error } = await App.sb.from('sinonimos_comparador').insert({ terminos: val });
      if (error) return App.toast(`Error: ${error.message}`, 'error');
      await App.reloadAll();
      openSinonimosModal();
      renderComparador();
    });
    document.querySelectorAll('[data-del-syn]').forEach((b) => {
      b.addEventListener('click', async () => {
        const { error } = await App.sb.from('sinonimos_comparador').delete().eq('id', b.dataset.delSyn);
        if (error) return App.toast(`Error: ${error.message}`, 'error');
        await App.reloadAll();
        openSinonimosModal();
        renderComparador();
      });
    });
  }

  /* ==================== ARRANQUE DE LA APLICACIÓN ==================== */
  async function enterApp(user) {
    App.user = user;
    document.getElementById('login-view').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    await App.reloadAll();
    App.showView('oposiciones');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    setupPanicListeners();

    document.getElementById('modal-close').addEventListener('click', App.closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') App.closeModal();
    });
    document.getElementById('image-lightbox').addEventListener('click', () => {
      document.getElementById('image-lightbox').classList.add('hidden');
    });

    document.getElementById('nav-brand').addEventListener('click', () => App.showView('oposiciones'));
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => App.showView(tab.dataset.view));
    });
    document.getElementById('btn-logout').addEventListener('click', async () => {
      await App.sb?.auth.signOut();
      location.reload();
    });

    const cfg = getSavedConfig();
    if (cfg.fixed) {
      document.getElementById('cfg-fields-wrap').classList.add('hidden');
    } else {
      document.getElementById('login-url').value = cfg.url;
      document.getElementById('login-key').value = cfg.key;
    }

    if (cfg.url && cfg.key) {
      initSupabaseClient(cfg.url, cfg.key);
      const { data } = await App.sb.auth.getSession();
      if (data?.session?.user) {
        return enterApp(data.session.user);
      }
    }

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('login-error');
      errBox.classList.add('hidden');
      const btn = document.getElementById('btn-login');
      btn.disabled = true;

      const cur = getSavedConfig();
      const url = cur.fixed ? cur.url : document.getElementById('login-url').value.trim();
      const key = cur.fixed ? cur.key : document.getElementById('login-key').value.trim();
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;

      if (!url || !key) {
        errBox.textContent = 'Introduce tu Project URL y tu Publishable Key.';
        errBox.classList.remove('hidden');
        btn.disabled = false;
        return;
      }

      if (!cur.fixed) {
        localStorage.setItem('pp_sb_url', url);
        localStorage.setItem('pp_sb_key', key);
      }

      try {
        initSupabaseClient(url, key);
        const { data, error } = await App.sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await enterApp(data.user);
      } catch (err) {
        errBox.textContent = err.message || 'No se pudo iniciar sesión.';
        errBox.classList.remove('hidden');
        btn.disabled = false;
      }
    });
  });
})();