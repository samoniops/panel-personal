// ============================================================================
// ESTADO GLOBAL
// ============================================================================
let sb = null;
let currentUser = null;

const STORAGE_BUCKET = 'articulos-imagenes';
const signedUrlCache = new Map();

const STATE_META = {
  sin_tocar: { label: 'Sin tocar', badge: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300', cell: 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700' },
  leido:     { label: 'Leído',     badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200', cell: 'bg-amber-100 hover:bg-amber-200 text-amber-900 dark:bg-amber-900/60 dark:hover:bg-amber-800/70 dark:text-amber-100 border-amber-300 dark:border-amber-700' },
  resumido:  { label: 'Resumido',  badge: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200', cell: 'bg-blue-100 hover:bg-blue-200 text-blue-900 dark:bg-blue-900/60 dark:hover:bg-blue-800/70 dark:text-blue-100 border-blue-300 dark:border-blue-700' },
  dominado:  { label: 'Dominado',  badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200', cell: 'bg-emerald-500 hover:bg-emerald-600 text-white border-emerald-600' },
  revisar:   { label: 'Revisar',   badge: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200', cell: 'bg-rose-500 hover:bg-rose-600 text-white border-rose-600' }
};

const CYCLE_STATES = ['sin_tocar', 'leido', 'resumido', 'dominado'];

const TAG_COLORS = {
  'Investigando': 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  'Objetivo':     'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  'En pausa':     'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  'Descartada':   'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
};

const db = {
  oposiciones: [],
  temario_subtemas: [],
  leyes: [],
  ley_secciones: [],
  articulos: [],
  subtema_articulos: [],
  articulo_vinculos: [],
  preguntas_test: [],
  sinonimos_comparador: []
};

const ui = {
  view: 'oposiciones',
  filterTag: 'Todas',
  currentOpoId: null,
  currentSubtemaId: null,
  currentArticuloId: null,
  currentLeyId: null,
  articleNavContext: [],
  articleReturnView: 'estudiar',
  editMode: false,
  unlinkLeyId: null,
  pdfCollapsed: {},
  pdfExpanded: false,
  temarioSearch: '',
  openBloques: {},
  compareIds: [],
  compareSearch: '',
  // Estado Módulo de Tests
  testsTab: 'lanzar',
  bankSearch: '',
  bankFilterLeyId: '',
  bankFilterSecL1Id: '',
  bankFilterSecL2Id: '',
  bankFilterOpoId: '',
  testConfig: {
    scopeType: 'all',
    opoId: '',
    bloque: '',
    temaNum: '',
    subtemaId: '',
    leyId: '',
    secL1Id: '',
    secL2Id: '',
    articuloId: '',
    filterMode: 'all',
    quantity: '20',
    mode: 'inmediata',
    penalty: 0.25,
    shuffleQuestions: true,
    shuffleOptions: true
  },
  activeTest: null
};

let testTimerInterval = null;
let editingOfficialText = false;

// ============================================================================
// UTILIDADES
// ============================================================================
function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
}

function norm(str) {
  return String(str ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function parseArticleOrder(numStr) {
  const m = String(numStr || '').match(/^(\d+)/);
  if (!m) return 99999;
  let base = parseInt(m[1], 10);
  const rest = String(numStr).slice(m[1].length).toLowerCase();
  if (rest.includes('bis')) base += 0.1;
  else if (rest.includes('ter')) base += 0.2;
  else if (rest.includes('quater')) base += 0.3;
  return base;
}

function parseRangeInput(str) {
  const out = [];
  const seen = new Set();
  String(str || '').split(/[,;\n]+/).forEach(part => {
    const p = part.trim();
    if (!p) return;
    const rangeMatch = p.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (rangeMatch) {
      const a = parseInt(rangeMatch[1], 10);
      const b = parseInt(rangeMatch[2], 10);
      if (a <= b && (b - a) <= 500) {
        for (let i = a; i <= b; i++) {
          const s = String(i);
          if (!seen.has(s)) { seen.add(s); out.push(s); }
        }
      }
    } else if (!seen.has(p)) {
      seen.add(p); out.push(p);
    }
  });
  return out;
}

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function shuffleArr(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getDrivePreviewUrl(url) {
  if (!url) return null;
  const u = url.trim();
  let m = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
  m = u.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/);
  if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
  if (/\.pdf(\?.*)?$/i.test(u)) return u;
  return null;
}

function showToast(msg, type = 'info') {
  const colors = {
    info: 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900',
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    warn: 'bg-amber-500 text-white'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-4 py-3 rounded-2xl shadow-lg text-sm font-medium transition-all duration-300 ${colors[type] || colors.info}`;
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 3500);
}

function setSyncStatus(text) {
  const el = document.getElementById('sync-indicator');
  if (el) el.textContent = text;
}

function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
}

function openModal(title, bodyHtml, maxWidth = 'max-w-xl') {
  document.getElementById('modal-root').innerHTML = `
    <div class="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto" onclick="if(event.target===this) closeModal()">
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full ${maxWidth} max-h-[90vh] flex flex-col overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 class="font-bold text-base">${title}</h3>
          <button onclick="closeModal()" class="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">✕</button>
        </div>
        <div class="p-5 overflow-y-auto flex-1">${bodyHtml}</div>
      </div>
    </div>
  `;
}

function confirmDialog(title, message, onConfirm, danger = true) {
  openModal(title, `
    <p class="text-sm text-slate-600 dark:text-slate-300 mb-6">${esc(message)}</p>
    <div class="flex justify-end gap-2">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium">Cancelar</button>
      <button id="confirm-ok-btn" class="px-4 py-2 rounded-xl ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'} text-white text-sm font-semibold">Confirmar</button>
    </div>
  `, 'max-w-md');
  document.getElementById('confirm-ok-btn').onclick = async () => {
    closeModal();
    await onConfirm();
  };
}

// ============================================================================
// HELPERS DE SECCIONES JERÁRQUICAS (NIVEL 1 → NIVEL 2) E IMÁGENES STORAGE
// ============================================================================
function getLeySecciones(leyId) {
  return db.ley_secciones
    .filter(s => s.ley_id === leyId)
    .sort((a, b) => (a.orden || 0) - (b.orden || 0) || a.nombre.localeCompare(b.nombre));
}

function getLeySeccionTree(leyId) {
  const all = getLeySecciones(leyId);
  return all.filter(s => s.nivel === 1).map(l1 => ({
    ...l1,
    children: all.filter(s => s.nivel === 2 && s.parent_id === l1.id)
  }));
}

function getSeccionDescendantIds(secId) {
  if (!secId) return [];
  const sec = db.ley_secciones.find(s => s.id === secId);
  if (!sec) return [secId];
  if (sec.nivel === 1) {
    const childIds = db.ley_secciones.filter(s => s.parent_id === secId).map(s => s.id);
    return [secId, ...childIds];
  }
  return [secId];
}

function getSeccionPath(secId) {
  if (!secId) return { l1Id: '', l2Id: '', label: '' };
  const sec = db.ley_secciones.find(s => s.id === secId);
  if (!sec) return { l1Id: '', l2Id: '', label: '' };
  if (sec.nivel === 2 && sec.parent_id) {
    const parent = db.ley_secciones.find(s => s.id === sec.parent_id);
    return {
      l1Id: sec.parent_id,
      l2Id: sec.id,
      label: parent ? `${parent.nombre} · ${sec.nombre}` : sec.nombre
    };
  }
  return { l1Id: sec.id, l2Id: '', label: sec.nombre };
}

function renderSeccionSelectOptions(leyId, selectedId = '') {
  const tree = getLeySeccionTree(leyId);
  let html = '<option value="">Sin sección</option>';
  tree.forEach(l1 => {
    html += `<option value="${l1.id}" ${selectedId === l1.id ? 'selected' : ''}>${esc(l1.nombre)}</option>`;
    l1.children.forEach(l2 => {
      html += `<option value="${l2.id}" ${selectedId === l2.id ? 'selected' : ''}>↳ ${esc(l1.nombre)} · ${esc(l2.nombre)}</option>`;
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
// TEMA CLARO / OSCURO
// ============================================================================
function initTheme() {
  const saved = localStorage.getItem('pp_theme');
  const dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', dark);
  document.getElementById('meta-theme-color').setAttribute('content', dark ? '#020617' : '#f8fafc');
}

function toggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('pp_theme', isDark ? 'dark' : 'light');
  document.getElementById('meta-theme-color').setAttribute('content', isDark ? '#020617' : '#f8fafc');
}

// ============================================================================
// BOTÓN BUSCADOR (PANTALLA DE GOOGLE)
// ============================================================================
const ORIGINAL_TITLE = 'Panel Personal';
const ORIGINAL_FAVICON = document.getElementById('dynamic-favicon').href;
const GOOGLE_FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'%3E%3Cpath fill='%23EA4335' d='M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'/%3E%3Cpath fill='%234285F4' d='M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'/%3E%3Cpath fill='%23FBBC05' d='M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'/%3E%3Cpath fill='%2334A853' d='M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'/%3E%3C/svg%3E";
let lastEscTime = 0;

function activatePanic() {
  document.getElementById('panic-screen').classList.remove('hidden');
  document.title = 'Google';
  document.getElementById('dynamic-favicon').href = GOOGLE_FAVICON;
  const inp = document.getElementById('panic-search-input');
  inp.value = '';
  inp.focus();
}

function deactivatePanic() {
  document.getElementById('panic-screen').classList.add('hidden');
  document.title = ORIGINAL_TITLE;
  document.getElementById('dynamic-favicon').href = ORIGINAL_FAVICON;
}

function fakeGoogleSearch(e) {
  if (e) e.preventDefault();
  const q = document.getElementById('panic-search-input').value.trim();
  window.location.href = q
    ? 'https://www.google.com/search?q=' + encodeURIComponent(q)
    : 'https://www.google.com';
}

document.getElementById('panic-google-logo').addEventListener('dblclick', deactivatePanic);

document.addEventListener('keydown', e => {
  const panicVisible = !document.getElementById('panic-screen').classList.contains('hidden');
  if (panicVisible && e.key === 'Escape' && e.shiftKey) {
    e.preventDefault();
    deactivatePanic();
    return;
  }
  if (!panicVisible && e.key === 'Escape') {
    const now = Date.now();
    if (now - lastEscTime < 500) {
      activatePanic();
      lastEscTime = 0;
    } else {
      lastEscTime = now;
    }
  }
  if (!panicVisible && ui.view === 'articulo' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (ui.currentArticuloId) saveExplicacion(ui.currentArticuloId);
  }
  if (!panicVisible && ui.view === 'articulo' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
    if (e.key === 'ArrowLeft') navigateArticleStep(-1);
    if (e.key === 'ArrowRight') navigateArticleStep(1);
  }
});

// ============================================================================
// CAPA DE DATOS SUPABASE
// ============================================================================
function getEffectiveCreds() {
  const cfg = window.APP_CONFIG || {};
  const cfgUrl = String(cfg.SUPABASE_URL || '').trim();
  const cfgKey = String(cfg.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const hardcoded = Boolean(cfgUrl && cfgKey);
  return {
    hardcoded,
    url: hardcoded ? cfgUrl : (localStorage.getItem('pp_sb_url') || ''),
    key: hardcoded ? cfgKey : (localStorage.getItem('pp_sb_key') || '')
  };
}

async function dbInsert(table, rows) {
  const arr = Array.isArray(rows) ? rows : [rows];
  setSyncStatus('Guardando...');
  const { data, error } = await sb.from(table).insert(arr).select();
  if (error) {
    setSyncStatus('Error');
    showToast('Error al guardar: ' + error.message, 'error');
    throw error;
  }
  setSyncStatus('Sincronizado');
  db[table].push(...(data || []));
  return data || [];
}

async function dbUpdate(table, id, patch) {
  setSyncStatus('Guardando...');
  const { data, error } = await sb.from(table).update(patch).eq('id', id).select();
  if (error) {
    setSyncStatus('Error');
    showToast('Error al actualizar: ' + error.message, 'error');
    throw error;
  }
  if (!data || data.length === 0) {
    setSyncStatus('Error');
    try { await sb.auth.getSession(); } catch (_) {}
    showToast('Tu sesión ha caducado o el registro ya no existe. Recarga o inicia sesión de nuevo.', 'error');
    throw new Error('0 rows updated');
  }
  setSyncStatus('Sincronizado');
  const updated = data[0];
  const idx = db[table].findIndex(x => x.id === id);
  if (idx >= 0) db[table][idx] = updated;
  return updated;
}

async function dbDelete(table, id) {
  setSyncStatus('Eliminando...');
  const { data, error } = await sb.from(table).delete().eq('id', id).select();
  if (error) {
    setSyncStatus('Error');
    showToast('Error al eliminar: ' + error.message, 'error');
    throw error;
  }
  if (!data || data.length === 0) {
    setSyncStatus('Error');
    try { await sb.auth.getSession(); } catch (_) {}
    showToast('Tu sesión ha caducado o el registro ya no existe. Recarga o inicia sesión de nuevo.', 'error');
    throw new Error('0 rows deleted');
  }
  setSyncStatus('Sincronizado');
  db[table] = db[table].filter(x => x.id !== id);
  if (table === 'oposiciones' || table === 'leyes' || table === 'ley_secciones') {
    await loadAllData();
  }
}

async function loadAllData() {
  setSyncStatus('Cargando...');
  const tables = [
    'oposiciones', 'temario_subtemas', 'leyes', 'ley_secciones', 'articulos',
    'subtema_articulos', 'articulo_vinculos', 'preguntas_test', 'sinonimos_comparador'
  ];
  const results = await Promise.all(tables.map(t => sb.from(t).select('*')));
  results.forEach((res, i) => {
    if (res.error) showToast(`Error cargando ${tables[i]}: ${res.error.message}`, 'error');
    else db[tables[i]] = res.data || [];
  });
  setSyncStatus('Sincronizado');
}

// ============================================================================
// INICIALIZACIÓN Y AUTENTICACIÓN
// ============================================================================
async function initApp() {
  initTheme();
  const { url, key } = getEffectiveCreds();

  if (url && key) {
    try {
      sb = window.supabase.createClient(url, key);
      const { data: { session } } = await sb.auth.getSession();
      if (session) {
        currentUser = session.user;
        await startAppShell();
        return;
      }
    } catch (e) {
      console.error(e);
    }
  }
  showAuthScreen();
}

function showAuthScreen() {
  if (typeof stopTestTimer === 'function') stopTestTimer();
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');

  const { hardcoded, url, key } = getEffectiveCreds();
  const credsBox = document.getElementById('sb-creds-fields');
  const toggleWrap = document.getElementById('toggle-creds-wrap');

  if (hardcoded) {
    credsBox.classList.add('hidden');
    toggleWrap.classList.add('hidden');
  } else {
    document.getElementById('login-sb-url').value = url;
    document.getElementById('login-sb-key').value = key;
    if (url && key) {
      credsBox.classList.add('hidden');
      toggleWrap.classList.remove('hidden');
    } else {
      credsBox.classList.remove('hidden');
      toggleWrap.classList.add('hidden');
    }
  }
}

function toggleManualCredsFields() {
  document.getElementById('sb-creds-fields').classList.toggle('hidden');
}

async function handleLogin(e) {
  e.preventDefault();
  const errBox = document.getElementById('login-error');
  const btn = document.getElementById('login-submit-btn');
  errBox.classList.add('hidden');

  const creds = getEffectiveCreds();
  let url = creds.hardcoded ? creds.url : document.getElementById('login-sb-url').value.trim();
  let key = creds.hardcoded ? creds.key : document.getElementById('login-sb-key').value.trim();

  if (!url.startsWith('http') || !key) {
    errBox.textContent = 'Introduce una Project URL y una Publishable Key válidas.';
    errBox.classList.remove('hidden');
    document.getElementById('sb-creds-fields').classList.remove('hidden');
    return;
  }

  if (!creds.hardcoded) {
    localStorage.setItem('pp_sb_url', url);
    localStorage.setItem('pp_sb_key', key);
  }

  btn.disabled = true;
  btn.textContent = 'Conectando...';

  try {
    sb = window.supabase.createClient(url, key);
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      errBox.textContent = 'Credenciales incorrectas o error de conexión: ' + error.message;
      errBox.classList.remove('hidden');
    } else {
      currentUser = data.user;
      await startAppShell();
    }
  } catch (err) {
    errBox.textContent = 'No se pudo conectar con Supabase. Revisa la URL y la clave.';
    errBox.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Iniciar sesión';
  }
}

function confirmLogout() {
  confirmDialog('Cerrar sesión', '¿Quieres cerrar tu sesión en este dispositivo?', async () => {
    if (sb) await sb.auth.signOut();
    currentUser = null;
    signedUrlCache.clear();
    Object.keys(db).forEach(k => db[k] = []);
    showAuthScreen();
  }, false);
}

async function startAppShell() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  await loadAllData();
  navigate('oposiciones');
}

// ============================================================================
// CÁLCULOS DE PROGRESO
// ============================================================================
function getSubtemaArticles(subtemaId) {
  const ids = new Set(db.subtema_articulos.filter(sa => sa.subtema_id === subtemaId).map(sa => sa.articulo_id));
  return db.articulos.filter(a => ids.has(a.id)).sort((a, b) => (a.numero_orden - b.numero_orden) || a.numero.localeCompare(b.numero));
}

function computeSubtemaStatus(subtema) {
  const arts = getSubtemaArticles(subtema.id);
  if (arts.length === 0) {
    return { estado: subtema.estado_manual || 'sin_tocar', auto: false, done: subtema.estado_manual === 'dominado' ? 1 : 0, total: 0 };
  }
  const total = arts.length;
  const revisar = arts.some(a => a.estado === 'revisar');
  const dominados = arts.filter(a => a.estado === 'dominado').length;
  const resumidosOMas = arts.filter(a => a.estado === 'resumido' || a.estado === 'dominado').length;
  const leidosOMas = arts.filter(a => a.estado !== 'sin_tocar').length;

  let estado = 'sin_tocar';
  if (revisar) estado = 'revisar';
  else if (dominados === total) estado = 'dominado';
  else if (resumidosOMas >= total / 2) estado = 'resumido';
  else if (leidosOMas > 0) estado = 'leido';

  return { estado, auto: true, done: dominados, total };
}

function computeOposicionProgress(opoId) {
  const subs = db.temario_subtemas.filter(s => s.oposicion_id === opoId);
  if (!subs.length) return { pct: 0, totalSubs: 0 };
  let score = 0;
  subs.forEach(s => {
    const st = computeSubtemaStatus(s);
    if (st.estado === 'dominado') score += 1;
    else if (st.estado === 'resumido') score += 0.65;
    else if (st.estado === 'leido') score += 0.3;
  });
  return { pct: Math.round((score / subs.length) * 100), totalSubs: subs.length };
}

// ============================================================================
// NAVEGACIÓN
// ============================================================================
function navigate(view, params = {}) {
  if (view !== 'tests' && typeof stopTestTimer === 'function') stopTestTimer();
  if (view !== 'estudiar') {
    ui.unlinkLeyId = null;
    ui.pdfExpanded = false;
  }
  ui.view = view;
  if (params.opoId !== undefined) ui.currentOpoId = params.opoId;
  if (params.subtemaId !== undefined) ui.currentSubtemaId = params.subtemaId;
  if (params.articuloId !== undefined) ui.currentArticuloId = params.articuloId;
  if (params.leyId !== undefined) ui.currentLeyId = params.leyId;
  if (params.navContext !== undefined) ui.articleNavContext = params.navContext;
  if (params.returnView !== undefined) ui.articleReturnView = params.returnView;

  document.querySelectorAll('.nav-btn').forEach(btn => {
    const target = btn.dataset.nav;
    const active = (target === view) ||
      (target === 'oposiciones' && ['oposicion', 'estudiar', 'articulo'].includes(view) && ui.articleReturnView !== 'ley_detalle') ||
      (target === 'leyes' && (view === 'ley_detalle' || (view === 'articulo' && ui.articleReturnView === 'ley_detalle')));
    btn.className = `nav-btn px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition whitespace-nowrap ${
      active ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
    }`;
  });

  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function render() {
  const main = document.getElementById('main-content');
  switch (ui.view) {
    case 'oposiciones': renderOposicionesGrid(main); break;
    case 'oposicion':   renderOposicionDetail(main); break;
    case 'estudiar':    renderEstudiarView(main); break;
    case 'articulo':    renderArticuloView(main); break;
    case 'leyes':       renderLeyesView(main); break;
    case 'ley_detalle': renderLeyDetailView(main); break;
    case 'comparar':    renderCompararView(main); break;
    case 'tests':       if (typeof renderTestsView === 'function') renderTestsView(main); break;
  }
}

// ============================================================================
// VISTA 1: PARRILLA DE OPOSICIONES
// ============================================================================
function renderOposicionesGrid(container) {
  const tags = ['Todas', 'Investigando', 'Objetivo', 'En pausa', 'Descartada'];
  const list = db.oposiciones
    .filter(o => ui.filterTag === 'Todas' || (o.estado_etiqueta || 'Investigando') === ui.filterTag)
    .sort((a, b) => (a.orden || 0) - (b.orden || 0));

  container.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Oposiciones</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">Organiza convocatorias, temarios y progreso por artículos</p>
      </div>
      <div class="flex flex-wrap gap-1.5">
        ${tags.map(t => `
          <button onclick="ui.filterTag='${t}'; render()" class="px-3 py-1.5 rounded-full text-xs font-semibold transition ${
            ui.filterTag === t
              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }">${t}</button>
        `).join('')}
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      ${list.map(o => {
        const prog = computeOposicionProgress(o.id);
        const tagClass = TAG_COLORS[o.estado_etiqueta] || TAG_COLORS['Investigando'];
        return `
          <div onclick="ui.temarioSearch=''; ui.editMode=false; navigate('oposicion', { opoId: '${o.id}' })"
            class="group cursor-pointer bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between">
            <div>
              <div class="flex items-start justify-between gap-3 mb-4">
                <div class="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-sm shrink-0" style="background:${esc(o.color || '#2563eb')}18; border:1px solid ${esc(o.color || '#2563eb')}33;">
                  ${esc(o.icono || '📚')}
                </div>
                <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold ${tagClass}">${esc(o.estado_etiqueta || 'Investigando')}</span>
              </div>
              <h2 class="font-bold text-lg leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition">${esc(o.nombre)}</h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${esc(o.administracion || 'Sin administración')} ${o.grupo ? '· Grupo ' + esc(o.grupo) : ''}</p>
              <div class="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                ${o.plazas ? `<span class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium">Plazas: ${esc(o.plazas)}</span>` : ''}
                ${o.estado_convocatoria ? `<span class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">${esc(o.estado_convocatoria)}</span>` : ''}
              </div>
            </div>
            <div class="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div class="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                <span>${prog.totalSubs} subtemas</span>
                <span class="font-semibold text-slate-700 dark:text-slate-200">${prog.pct}%</span>
              </div>
              <div class="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div class="h-full rounded-full transition-all" style="width:${prog.pct}%; background:${esc(o.color || '#2563eb')}"></div>
              </div>
            </div>
          </div>
        `;
      }).join('')}

      <button onclick="openOposicionModal()" class="min-h-[210px] rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400 hover:text-blue-600 transition p-6">
        <span class="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-2xl font-light">+</span>
        <span class="font-semibold text-sm">Añadir oposición</span>
      </button>
    </div>
  `;
}

function openOposicionModal(opoId = null) {
  const o = opoId ? db.oposiciones.find(x => x.id === opoId) : {};
  const isEdit = Boolean(opoId);

  openModal(isEdit ? 'Editar ficha de oposición' : 'Nueva oposición', `
    <div class="flex gap-2 mb-4 border-b border-slate-200 dark:border-slate-800 pb-2">
      <button type="button" id="tab-opo-datos" onclick="switchOpoTab('datos')" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white dark:bg-blue-600">Ficha general</button>
      ${!isEdit ? `<button type="button" id="tab-opo-import" onclick="switchOpoTab('import')" class="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">Importar temario</button>` : ''}
    </div>

    <form id="opo-form" onsubmit="saveOposicionForm(event, '${opoId || ''}')" class="space-y-4">
      <div id="opo-pane-datos" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div class="sm:col-span-2">
            <label class="block text-xs font-semibold mb-1">Nombre *</label>
            <input name="nombre" required value="${esc(o.nombre || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Icono</label>
            <input name="icono" value="${esc(o.icono || '📚')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-center" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Color</label>
            <input name="color" type="color" value="${esc(o.color || '#2563eb')}" class="w-full h-10 p-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-semibold mb-1">Administración</label>
            <input name="administracion" value="${esc(o.administracion || '')}" placeholder="Ej. AEAT, Comunidad de Madrid..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Grupo</label>
            <input name="grupo" value="${esc(o.grupo || '')}" placeholder="A1, A2, C1, C2..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Plazas</label>
            <input name="plazas" value="${esc(o.plazas || '')}" placeholder="Ej. 11" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-semibold mb-1">Estado (convocatoria)</label>
            <input name="estado_convocatoria" value="${esc(o.estado_convocatoria || '')}" placeholder="Ej. Inscripción abierta, Cerrada..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Etiqueta personal</label>
            <select name="estado_etiqueta" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
              ${['Investigando', 'Objetivo', 'En pausa', 'Descartada'].map(t => `<option value="${t}" ${(o.estado_etiqueta || 'Investigando') === t ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-semibold mb-1">Salario medio</label>
            <input name="salario" value="${esc(o.salario || '')}" placeholder="Ej. 32.000 €" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Últimas fechas examen</label>
            <input name="ultimas_fechas" value="${esc(o.ultimas_fechas || '')}" placeholder="Ej. Nov 2024" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Fecha prevista</label>
            <input name="fecha_prevista" value="${esc(o.fecha_prevista || '')}" placeholder="Ej. Finales 2026" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold mb-1">Sistema y pruebas</label>
          <input name="sistema_pruebas" value="${esc(o.sistema_pruebas || '')}" placeholder="Oposición libre · Test + Práctico..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-semibold mb-1">Web oficial</label>
            <input name="web_url" type="url" value="${esc(o.web_url || '')}" placeholder="https://..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">BOE convocatoria</label>
            <input name="boe_url" type="url" value="${esc(o.boe_url || '')}" placeholder="https://www.boe.es/..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Carpeta documentos</label>
            <input name="carpeta_url" type="url" value="${esc(o.carpeta_url || '')}" placeholder="Enlace Drive / iCloud" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold mb-1">Notas</label>
          <textarea name="notas" rows="2" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">${esc(o.notas || '')}</textarea>
        </div>
      </div>

      ${!isEdit ? `
      <div id="opo-pane-import" class="hidden space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs text-slate-500">Pega 3 columnas desde Excel/Sheets (<strong>Bloque</strong>, <strong>#</strong>, <strong>Título</strong>) o sube un archivo.</p>
          <button type="button" onclick="downloadExcelTemplate()" class="text-xs font-semibold text-blue-600 dark:text-blue-400 underline">Descargar plantilla Excel</button>
        </div>
        <input type="file" accept=".xlsx,.xls,.csv" onchange="handleExcelFileToTextarea(event, 'opo-import-text')" class="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-slate-100 dark:file:bg-slate-800 file:font-semibold" />
        <textarea id="opo-import-text" rows="7" placeholder="Constitucional&#9;1&#9;La Constitución Española de 1978" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"></textarea>
      </div>` : ''}

      <div class="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
        ${isEdit ? `<button type="button" onclick="confirmDeleteOposicion('${opoId}')" class="text-xs font-semibold text-rose-600 hover:underline">Eliminar oposición</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
          <button type="submit" class="px-5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
        </div>
      </div>
    </form>
  `, 'max-w-2xl');
}

function switchOpoTab(tab) {
  document.getElementById('opo-pane-datos').classList.toggle('hidden', tab !== 'datos');
  document.getElementById('opo-pane-import').classList.toggle('hidden', tab !== 'import');
  document.getElementById('tab-opo-datos').className = `px-3 py-1.5 rounded-xl text-xs font-semibold ${tab === 'datos' ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300'}`;
  document.getElementById('tab-opo-import').className = `px-3 py-1.5 rounded-xl text-xs font-semibold ${tab === 'import' ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300'}`;
}

async function saveOposicionForm(e, opoId) {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  try {
    if (opoId) {
      await dbUpdate('oposiciones', opoId, payload);
      showToast('Oposición actualizada', 'success');
    } else {
      payload.orden = db.oposiciones.length + 1;
      const [created] = await dbInsert('oposiciones', payload);
      const rawImport = document.getElementById('opo-import-text')?.value || '';
      if (rawImport.trim()) await importSubtemasFromText(created.id, rawImport);
      showToast('Oposición creada', 'success');
    }
    closeModal();
    render();
  } catch (_) {}
}

function confirmDeleteOposicion(opoId) {
  confirmDialog('Eliminar oposición', 'Se borrará esta oposición y su temario (tus leyes y artículos en la Biblioteca Central NO se borrarán).', async () => {
    await dbDelete('oposiciones', opoId);
    showToast('Oposición eliminada', 'info');
    navigate('oposiciones');
  });
}

// ============================================================================
// IMPORTACIÓN / PLANTILLA EXCEL TEMARIO
// ============================================================================
function downloadExcelTemplate() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Bloque', '#', 'Título de subtema'],
    ['Constitucional', '1', 'La Constitución Española de 1978: características y principios'],
    ['Constitucional', '1', 'Derechos y deberes fundamentales'],
    ['Constitucional', '2', 'El Poder Judicial']
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Temario');
  XLSX.writeFile(wb, 'plantilla_temario.xlsx');
}

function handleExcelFileToTextarea(e, textareaId) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
      const lines = rows
        .filter(r => r && r.length >= 2 && norm(r[0]) !== 'bloque')
        .map(r => `${r[0] || 'General'}\t${r[1] || '1'}\t${r[2] || r[1] || ''}`);
      document.getElementById(textareaId).value = lines.join('\n');
      showToast(`${lines.length} filas leídas`, 'success');
    } catch (_) {
      showToast('No se pudo leer el archivo Excel/CSV', 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function importSubtemasFromText(opoId, rawText) {
  const existingCount = db.temario_subtemas.filter(s => s.oposicion_id === opoId).length;
  const rows = [];
  rawText.split(/\r?\n/).forEach((line, idx) => {
    const clean = line.trim();
    if (!clean) return;
    const parts = clean.includes('\t') ? clean.split('\t') : clean.split(';');
    let bloque = 'General', tema_num = '1', titulo = clean;
    if (parts.length >= 3) {
      bloque = parts[0].trim() || 'General';
      tema_num = parts[1].trim() || '1';
      titulo = parts.slice(2).join(' ').trim();
    } else if (parts.length === 2) {
      tema_num = parts[0].trim() || '1';
      titulo = parts[1].trim();
    }
    if (titulo && norm(bloque) !== 'bloque') {
      rows.push({ oposicion_id: opoId, bloque, tema_num, titulo, orden: existingCount + idx + 1 });
    }
  });
  if (rows.length) {
    await dbInsert('temario_subtemas', rows);
    showToast(`${rows.length} subtemas importados`, 'success');
  }
}

// ============================================================================
// VISTA 2: FICHA DE OPOSICIÓN Y TEMARIO (SIN LA "T" EN #)
// ============================================================================
function renderOposicionDetail(container) {
  const o = db.oposiciones.find(x => x.id === ui.currentOpoId);
  if (!o) { navigate('oposiciones'); return; }

  const allSubs = db.temario_subtemas
    .filter(s => s.oposicion_id === o.id)
    .sort((a, b) => (a.orden || 0) - (b.orden || 0));

  const rawQ = ui.temarioSearch.trim();
  const isPureDigits = /^\d+$/.test(rawQ);
  const normQ = norm(rawQ);

  const filteredSubs = rawQ ? allSubs.filter(s => {
    if (isPureDigits) return String(s.tema_num).trim() === rawQ;
    return norm(s.titulo).includes(normQ) || norm(s.tema_num).includes(normQ);
  }) : allSubs;

  const bloquesMap = new Map();
  filteredSubs.forEach(s => {
    const b = s.bloque || 'General';
    if (!bloquesMap.has(b)) bloquesMap.set(b, []);
    bloquesMap.get(b).push(s);
  });

  const prog = computeOposicionProgress(o.id);
  const opoQuestionsCount = typeof collectQuestionsForSubtemas === 'function'
    ? collectQuestionsForSubtemas(allSubs.map(s => s.id)).length
    : 0;

  container.innerHTML = `
    <div class="mb-4 flex items-center justify-between gap-2">
      <button onclick="navigate('oposiciones')" class="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">← Volver a Oposiciones</button>
      <div class="flex items-center gap-2">
        <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o.id}' })" class="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs">
          Hacer Test de esta oposición (${opoQuestionsCount})
        </button>
        <button onclick="openOposicionModal('${o.id}')" class="px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold">Editar ficha</button>
      </div>
    </div>

    <!-- Cabecera -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs mb-5">
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div class="flex items-start gap-4">
          <div class="w-14 h-14 rounded-2xl flex items-center justify-center text-3xl shrink-0" style="background:${esc(o.color || '#2563eb')}18; border:1px solid ${esc(o.color || '#2563eb')}33;">
            ${esc(o.icono || '📚')}
          </div>
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-xl sm:text-2xl font-bold tracking-tight">${esc(o.nombre)}</h1>
              ${o.grupo ? `<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-900 text-white dark:bg-slate-700">${esc(o.grupo)}</span>` : ''}
              <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold ${TAG_COLORS[o.estado_etiqueta] || TAG_COLORS['Investigando']}">${esc(o.estado_etiqueta || 'Investigando')}</span>
            </div>
            <p class="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              <strong>Administración:</strong> ${esc(o.administracion || '—')}
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${o.plazas ? `<span class="px-3 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-800 text-xs font-bold">PLAZAS: ${esc(o.plazas)}</span>` : ''}
          ${o.web_url ? `<a href="${esc(o.web_url)}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold">WEB ↗</a>` : ''}
          ${o.boe_url ? `<a href="${esc(o.boe_url)}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold">BOE CONVOCATORIA ↗</a>` : ''}
          ${o.estado_convocatoria ? `<span class="px-3 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 text-xs font-bold">ESTADO: ${esc(o.estado_convocatoria)}</span>` : ''}
        </div>
      </div>

      <!-- Resumen -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
          <div class="text-slate-400 font-medium">Últimas fechas</div>
          <div class="font-semibold mt-0.5">${esc(o.ultimas_fechas || '—')}</div>
        </div>
        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
          <div class="text-slate-400 font-medium">Fecha prevista</div>
          <div class="font-semibold mt-0.5">${esc(o.fecha_prevista || '—')}</div>
        </div>
        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
          <div class="text-slate-400 font-medium">Salario medio</div>
          <div class="font-semibold mt-0.5">${esc(o.salario || '—')}</div>
        </div>
        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
          <div class="text-slate-400 font-medium">Progreso global</div>
          <div class="font-semibold mt-0.5">${prog.pct}% (${allSubs.length} subtemas)</div>
        </div>
      </div>
      ${(o.sistema_pruebas || o.notas) ? `
        <div class="mt-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
          ${o.sistema_pruebas ? `<div><strong>Sistema y pruebas:</strong> ${esc(o.sistema_pruebas)}</div>` : ''}
          ${o.notas ? `<div><strong>Notas:</strong> ${esc(o.notas)}</div>` : ''}
        </div>
      ` : ''}

      <!-- Carpeta de documentos -->
      <div class="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <button onclick="handleCarpetaClick('${o.id}')" class="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 text-xs sm:text-sm font-semibold transition">
          <span class="text-lg">📁</span>
          <span>${o.carpeta_url ? 'Abrir carpeta de documentos ↗' : 'Configurar carpeta de documentos (Drive / iCloud)'}</span>
        </button>
        <button onclick="openCarpetaModal('${o.id}')" class="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white underline">
          ${o.carpeta_url ? 'Editar o borrar enlace' : 'Añadir enlace'}
        </button>
      </div>
    </div>

    <!-- Controles Temario -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
      <div class="relative flex-1 max-w-md">
        <input id="temario-search-input" type="search" value="${esc(ui.temarioSearch)}"
          oninput="ui.temarioSearch=this.value; renderOposicionDetail(document.getElementById('main-content')); const el=document.getElementById('temario-search-input'); el.focus(); el.setSelectionRange(el.value.length, el.value.length);"
          placeholder="Buscar por nº de tema (ej. 4) o título..."
          class="w-full pl-9 pr-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
        <svg class="w-4 h-4 text-slate-400 absolute left-3 top-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 104.5 4.5a7.5 7.5 0 0012.15 12.15z"/></svg>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <label class="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-semibold text-slate-600 dark:text-slate-300">
          <span>Modo edición</span>
          <input type="checkbox" ${ui.editMode ? 'checked' : ''} onchange="ui.editMode=this.checked; render()" class="sr-only peer" />
          <div class="w-10 h-5 bg-slate-300 dark:bg-slate-700 peer-checked:bg-blue-600 rounded-full relative transition after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:w-4 after:h-4 after:rounded-full after:transition peer-checked:after:translate-x-5"></div>
        </label>
        ${ui.editMode ? `
          <button onclick="openSubtemaModal('${o.id}')" class="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">+ Añadir subtema</button>
          <button onclick="openImportTemarioModal('${o.id}')" class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold">Importar Excel/Pegar</button>
        ` : ''}
      </div>
    </div>

    <!-- Acordeones por Bloques -->
    ${bloquesMap.size === 0 ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center text-sm text-slate-500">
        ${rawQ ? 'No hay subtemas que coincidan con esa búsqueda.' : 'Aún no hay temario. Activa el <strong>Modo edición</strong> para añadir subtemas o importar un Excel.'}
      </div>
    ` : Array.from(bloquesMap.entries()).map(([bloque, subs]) => {
      const isOpen = rawQ ? true : (ui.openBloques[o.id + ':' + bloque] !== false);
      const domCount = subs.filter(s => computeSubtemaStatus(s).estado === 'dominado').length;
      const bloqueQCount = typeof collectQuestionsForSubtemas === 'function'
        ? collectQuestionsForSubtemas(subs.map(s => s.id)).length
        : 0;
      const safeBloque = esc(bloque).replace(/'/g, "\\'");
      return `
        <div class="mb-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
          <div class="px-5 py-3.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
            <button onclick="toggleBloque('${esc(o.id + ':' + bloque).replace(/'/g, "\\'")}')" class="flex-1 flex items-center gap-3 text-left min-w-0">
              <span class="text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}">▶</span>
              <span class="font-bold text-sm sm:text-base truncate">${esc(bloque)}</span>
              <span class="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">${subs.length}</span>
            </button>
            <div class="flex items-center gap-3 shrink-0">
              <span class="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hidden sm:inline">${domCount}/${subs.length} dominados</span>
              <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o.id}', bloque: '${safeBloque}' })"
                class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-600 hover:text-white dark:bg-slate-800 dark:hover:bg-blue-600 text-[11px] font-semibold transition">
                Test (${bloqueQCount})
              </button>
            </div>
          </div>

          ${isOpen ? `
          <div class="overflow-x-auto border-t border-slate-100 dark:border-slate-800">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="text-[11px] uppercase tracking-wider text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                  <th class="py-2.5 pl-5 pr-2 w-16">#</th>
                  <th class="py-2.5 px-3">Título de subtema</th>
                  <th class="py-2.5 px-3 w-36">Estado</th>
                  <th class="py-2.5 pr-5 pl-3 w-48 text-right">Recursos</th>
                  ${ui.editMode ? `<th class="py-2.5 pr-4 w-20 text-right">Edición</th>` : ''}
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200/60 dark:divide-slate-800 text-sm">
                ${subs.map(s => {
                  const numInt = parseInt(s.tema_num, 10);
                  const rowTone = (isNaN(numInt) || numInt % 2 !== 0) ? 'tema-odd' : 'tema-even';
                  const st = computeSubtemaStatus(s);
                  const meta = STATE_META[st.estado] || STATE_META.sin_tocar;
                  const subQCount = typeof collectQuestionsForSubtemas === 'function'
                    ? collectQuestionsForSubtemas([s.id]).length
                    : 0;
                  return `
                    <tr class="${rowTone} transition">
                      <td class="py-3 pl-5 pr-2 font-bold text-slate-700 dark:text-slate-200 align-middle whitespace-nowrap">
                        ${esc(s.tema_num)}
                      </td>
                      <td class="py-3 px-3 font-medium text-slate-900 dark:text-slate-100 align-middle">${esc(s.titulo)}</td>
                      <td class="py-3 px-3 align-middle">
                        ${st.auto ? `
                          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${meta.badge}">
                            ${meta.label} <span class="opacity-75">(${st.done}/${st.total})</span>
                          </span>
                        ` : `
                          <button onclick="cycleSubtemaManualState('${s.id}', '${st.estado}')" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition hover:opacity-80 ${meta.badge}" title="Clic para cambiar estado">
                            ${meta.label}
                          </button>
                        `}
                      </td>
                      <td class="py-3 pr-5 pl-3 text-right align-middle whitespace-nowrap">
                        <button onclick="navigate('estudiar', { subtemaId: '${s.id}' })" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold mr-1.5">
                          <span>Estudiar</span>
                          ${st.total > 0 ? `<span class="px-1.5 rounded-md bg-white/20 text-[10px]">${st.total}</span>` : ''}
                        </button>
                        <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o.id}', bloque: '${safeBloque}', subtemaId: '${s.id}' })" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold">
                          <span>Test</span>
                          <span class="text-[10px] ${subQCount > 0 ? 'text-blue-600 dark:text-blue-400 font-bold' : 'text-slate-400'}">(${subQCount})</span>
                        </button>
                      </td>
                      ${ui.editMode ? `
                        <td class="py-3 pr-4 text-right align-middle whitespace-nowrap">
                          <button onclick="openSubtemaModal('${o.id}', '${s.id}')" class="p-1.5 rounded-lg hover:bg-white/60 dark:hover:bg-slate-700 text-xs" title="Editar">✏️</button>
                          <button onclick="confirmDeleteSubtema('${s.id}')" class="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/40 text-xs" title="Borrar">🗑️</button>
                        </td>
                      ` : ''}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>` : ''}
        </div>
      `;
    }).join('')}
  `;
}

function toggleBloque(key) {
  ui.openBloques[key] = ui.openBloques[key] === false ? true : false;
  render();
}

function handleCarpetaClick(opoId) {
  const o = db.oposiciones.find(x => x.id === opoId);
  if (o && o.carpeta_url) window.open(o.carpeta_url, '_blank', 'noopener');
  else openCarpetaModal(opoId);
}

function openCarpetaModal(opoId) {
  const o = db.oposiciones.find(x => x.id === opoId);
  openModal('Carpeta de documentos', `
    <form onsubmit="saveCarpetaUrl(event, '${opoId}')" class="space-y-4">
      <p class="text-xs text-slate-500">Pega el enlace a tu carpeta de Google Drive u OneDrive, o déjalo vacío para quitarlo.</p>
      <input id="carpeta-url-input" type="url" value="${esc(o?.carpeta_url || '')}" placeholder="https://drive.google.com/..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      <div class="flex items-center justify-between gap-2">
        ${o?.carpeta_url ? `<button type="button" onclick="clearCarpetaUrl('${opoId}')" class="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-100">Borrar enlace</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
        </div>
      </div>
    </form>
  `, 'max-w-md');
}

async function saveCarpetaUrl(e, opoId) {
  e.preventDefault();
  try {
    const url = document.getElementById('carpeta-url-input').value.trim();
    await dbUpdate('oposiciones', opoId, { carpeta_url: url });
    closeModal();
    showToast(url ? 'Enlace de carpeta guardado' : 'Enlace de carpeta eliminado', 'success');
    render();
  } catch (_) {}
}

async function clearCarpetaUrl(opoId) {
  try {
    await dbUpdate('oposiciones', opoId, { carpeta_url: '' });
    closeModal();
    showToast('Enlace de carpeta borrado', 'success');
    render();
  } catch (_) {}
}

async function cycleSubtemaManualState(subId, currentState) {
  const idx = CYCLE_STATES.indexOf(currentState);
  const next = CYCLE_STATES[(idx + 1) % CYCLE_STATES.length];
  try {
    await dbUpdate('temario_subtemas', subId, { estado_manual: next });
    render();
  } catch (_) {}
}

function openSubtemaModal(opoId, subId = null) {
  const s = subId ? db.temario_subtemas.find(x => x.id === subId) : {};
  openModal(subId ? 'Editar subtema' : 'Añadir subtema', `
    <form onsubmit="saveSubtemaForm(event, '${opoId}', '${subId || ''}')" class="space-y-3">
      <div class="grid grid-cols-3 gap-3">
        <div class="col-span-2">
          <label class="block text-xs font-semibold mb-1">Bloque *</label>
          <input name="bloque" required value="${esc(s.bloque || 'Constitucional')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-semibold mb-1">Nº Tema *</label>
          <input name="tema_num" required value="${esc(s.tema_num || '1')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Título de subtema *</label>
        <input name="titulo" required value="${esc(s.titulo || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
      </div>
    </form>
  `, 'max-w-lg');
}

async function saveSubtemaForm(e, opoId, subId) {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  try {
    if (subId) {
      await dbUpdate('temario_subtemas', subId, payload);
    } else {
      payload.oposicion_id = opoId;
      payload.orden = db.temario_subtemas.filter(s => s.oposicion_id === opoId).length + 1;
      await dbInsert('temario_subtemas', payload);
    }
    closeModal();
    render();
  } catch (_) {}
}

function confirmDeleteSubtema(subId) {
  confirmDialog('Borrar subtema', '¿Eliminar este subtema del temario?', async () => {
    await dbDelete('temario_subtemas', subId);
    render();
  });
}

function openImportTemarioModal(opoId) {
  openModal('Importar temario', `
    <div class="space-y-3">
      <div class="flex justify-between items-center">
        <p class="text-xs text-slate-500">Pega 3 columnas (<strong>Bloque</strong>, <strong>#</strong>, <strong>Título</strong>) o sube un Excel/CSV.</p>
        <button onclick="downloadExcelTemplate()" class="text-xs font-semibold text-blue-600 underline">Plantilla Excel</button>
      </div>
      <input type="file" accept=".xlsx,.xls,.csv" onchange="handleExcelFileToTextarea(event, 'modal-import-ta')" class="block w-full text-xs" />
      <textarea id="modal-import-ta" rows="8" placeholder="Constitucional&#9;1&#9;Derechos fundamentales" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"></textarea>
      <div class="flex justify-end gap-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button onclick="runModalImport('${opoId}')" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Importar</button>
      </div>
    </div>
  `);
}

async function runModalImport(opoId) {
  await importSubtemasFromText(opoId, document.getElementById('modal-import-ta').value);
  closeModal();
  render();
}

// ============================================================================
// RENDERIZADO DE CUADRÍCULA DE ARTÍCULOS (SOLO NÚMEROS, AGRUPABLE EN 2 NIVELES)
// ============================================================================
function renderArticleButtonsGrid(arts, clickFnName, extraArg, { unlinkMode = false } = {}) {
  return `
    <div class="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
      ${arts.map(a => `
        <button onclick="${unlinkMode ? `unlinkSingleArticuloFromSubtema('${extraArg}', '${a.id}')` : `${clickFnName}('${a.id}', '${extraArg}')`}"
          class="relative py-2 px-1 rounded-xl border text-xs sm:text-sm font-semibold text-center transition hover:scale-105 ${
            unlinkMode
              ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-200 border-rose-300 dark:border-rose-700'
              : (STATE_META[a.estado] || STATE_META.sin_tocar).cell
          }"
          title="${unlinkMode ? 'Clic para quitar artículo ' + esc(a.numero) + ' de este subtema' : esc(a.titulo_articulo || 'Artículo ' + a.numero)}">
          ${esc(a.numero)}
          ${unlinkMode ? `<span class="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] leading-none flex items-center justify-center shadow-xs">×</span>` : ''}
        </button>
      `).join('')}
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
      const l2Arts = arts.filter(a => a.seccion_id === l2.id);
      if (!l2Arts.length) return '';
      l2Arts.forEach(a => placed.add(a.id));
      return `
        <div class="mt-3 pl-3 border-l-2 border-slate-200 dark:border-slate-700">
          <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">${esc(l2.nombre)} (${l2Arts.length})</div>
          ${renderArticleButtonsGrid(l2Arts, 'openArticleFromEstudiar', subtemaId, { unlinkMode })}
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

// ============================================================================
// VISTA 3: PANTALLA "ESTUDIAR" DEL SUBTEMA (+ VISOR DRIVE + QUITAR ARTÍCULOS)
// ============================================================================
function renderEstudiarView(container) {
  const s = db.temario_subtemas.find(x => x.id === ui.currentSubtemaId);
  if (!s) { navigate('oposiciones'); return; }
  const o = db.oposiciones.find(x => x.id === s.oposicion_id);

  const linkedArts = getSubtemaArticles(s.id);
  const st = computeSubtemaStatus(s);
  const subQCount = typeof collectQuestionsForSubtemas === 'function'
    ? collectQuestionsForSubtemas([s.id]).length
    : 0;
  ui.articleNavContext = linkedArts.map(a => a.id);

  const byLey = new Map();
  linkedArts.forEach(a => {
    if (!byLey.has(a.ley_id)) byLey.set(a.ley_id, []);
    byLey.get(a.ley_id).push(a);
  });

  const previewUrl = getDrivePreviewUrl(s.esquema_url);
  const isPdfHidden = Boolean(ui.pdfCollapsed[s.id]);

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div class="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <button onclick="navigate('oposiciones')" class="hover:underline">Oposiciones</button>
        <span>›</span>
        <button onclick="navigate('oposicion', { opoId: '${o?.id || ''}' })" class="hover:underline">${esc(o?.nombre || '')}</button>
        <span>›</span>
        <span>${esc(s.bloque)} · Tema ${esc(s.tema_num)}</span>
      </div>
      <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o?.id || ''}', bloque: '${esc(s.bloque).replace(/'/g, "\\'")}', subtemaId: '${s.id}' })"
        class="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
        Test de este subtema (${subQCount})
      </button>
    </div>

    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
      <div>
        <h1 class="text-2xl sm:text-3xl font-bold tracking-tight underline decoration-amber-400 decoration-4 underline-offset-4">${esc(s.titulo)}</h1>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-2">
          ${linkedArts.length ? `${st.done} de ${st.total} artículos dominados` : 'Aún no has asignado artículos a este subtema'}
        </p>
      </div>
      <button onclick="openAddLeyArticulosModal('${s.id}')" class="px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white text-xs sm:text-sm font-semibold shrink-0 shadow-sm">
        + Vincular Ley y artículos
      </button>
    </div>

    <!-- Barra verde: Esquema Resumen (+ Visor integrado de Google Drive / PDF) -->
    <div class="${ui.pdfExpanded ? 'fixed inset-3 sm:inset-5 z-50 flex flex-col shadow-2xl' : 'mb-6'} rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 overflow-hidden">
      <div class="p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <span class="px-3 py-1 rounded-xl bg-emerald-200/80 dark:bg-emerald-900 text-emerald-950 dark:text-emerald-100 font-bold text-sm">Esquema Resumen</span>
          ${s.esquema_url
            ? `<a href="${esc(s.esquema_url)}" target="_blank" rel="noopener" class="text-sm font-semibold text-emerald-800 dark:text-emerald-300 underline hover:opacity-80">Abrir PDF fuera ↗</a>`
            : `<span class="text-xs text-emerald-700/70 dark:text-emerald-300/70">Sin enlace a PDF todavía</span>`}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${previewUrl ? `
            <button onclick="ui.pdfCollapsed['${s.id}']=!ui.pdfCollapsed['${s.id}']; ui.pdfExpanded=false; render()" class="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              ${isPdfHidden ? 'Mostrar visor' : 'Ocultar visor'}
            </button>
            ${!isPdfHidden ? `
              <button onclick="ui.pdfExpanded=!ui.pdfExpanded; render()" class="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                ${ui.pdfExpanded ? 'Salir pantalla completa' : 'Pantalla completa'}
              </button>
            ` : ''}
          ` : ''}
          <button onclick="openEsquemaModal('${s.id}')" class="text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline">
            ${s.esquema_url ? 'Editar / borrar enlace' : '+ Pegar enlace PDF'}
          </button>
        </div>
      </div>
      ${previewUrl && !isPdfHidden ? `
        <div class="${ui.pdfExpanded ? 'flex-1' : 'h-[58vh] min-h-[380px]'} w-full border-t border-emerald-200 dark:border-emerald-900 bg-slate-200 dark:bg-slate-900">
          <iframe src="${esc(previewUrl)}" class="w-full h-full border-0" allow="autoplay"></iframe>
        </div>
      ` : ''}
    </div>

    <!-- Leyenda de estados -->
    <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 mb-5">
      <span class="font-semibold">Estados:</span>
      ${Object.entries(STATE_META).map(([, v]) => `
        <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded border ${v.cell}"></span> ${v.label}</span>
      `).join('')}
    </div>

    ${byLey.size === 0 ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center">
        <p class="text-sm text-slate-500 mb-4">Asigna una ley y un rango de artículos (ej. <code>1-55</code> o <code>1, 14-29, 53</code>) o una sección entera para empezar.</p>
        <button onclick="openAddLeyArticulosModal('${s.id}')" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">+ Vincular Ley y artículos</button>
      </div>
    ` : Array.from(byLey.entries()).map(([leyId, arts]) => {
      const ley = db.leyes.find(l => l.id === leyId) || { nombre: 'Ley' };
      const isUnlink = ui.unlinkLeyId === leyId;
      return `
        <div class="mb-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div class="flex flex-wrap items-center gap-3">
              <span class="px-3.5 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm shadow-xs">${esc(ley.nombre_corto || ley.nombre)}</span>
              ${ley.url_boe ? `<a href="${esc(ley.url_boe)}" target="_blank" rel="noopener" class="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline">Link a la ley ↗</a>` : ''}
              <button onclick="openAddLeyArticulosModal('${s.id}', '${leyId}')" class="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">Añadir + art</button>
              <button onclick="ui.unlinkLeyId = (ui.unlinkLeyId === '${leyId}' ? null : '${leyId}'); render()" class="text-xs font-semibold ${isUnlink ? 'px-2.5 py-1 rounded-lg bg-rose-600 text-white' : 'text-rose-600 dark:text-rose-400 hover:underline'}">
                ${isUnlink ? 'Terminar de quitar' : 'Quitar art.'}
              </button>
            </div>
            <button onclick="confirmUnlinkLeyFromSubtema('${s.id}', '${leyId}')" class="text-[11px] text-slate-400 hover:text-rose-600">Desvincular ley</button>
          </div>
          ${isUnlink ? `<p class="text-xs text-rose-600 dark:text-rose-400 mb-3">Pulsa cualquier número para quitarlo de este subtema (no se borra de la Biblioteca de Leyes).</p>` : ''}
          <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">Artículos (${arts.length}):</div>
          ${renderGroupedEstudiarArticles(leyId, arts, s.id, isUnlink)}
        </div>
      `;
    }).join('')}
  `;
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

function openEsquemaModal(subId) {
  const s = db.temario_subtemas.find(x => x.id === subId);
  openModal('Esquema Resumen (Link a PDF / Google Drive)', `
    <form onsubmit="saveEsquemaUrl(event, '${subId}')" class="space-y-4">
      <p class="text-xs text-slate-500">Si pegas un enlace de Google Drive en modo <em>"Cualquier persona con el enlace (Lector)"</em>, se mostrará incrustado directamente en la página.</p>
      <input id="esquema-url-input" type="url" value="${esc(s?.esquema_url || '')}" placeholder="https://drive.google.com/file/d/.../view" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      <div class="flex items-center justify-between gap-2">
        ${s?.esquema_url ? `<button type="button" onclick="clearEsquemaUrl('${subId}')" class="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-100">Borrar enlace</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
        </div>
      </div>
    </form>
  `, 'max-w-md');
}

async function saveEsquemaUrl(e, subId) {
  e.preventDefault();
  try {
    const url = document.getElementById('esquema-url-input').value.trim();
    await dbUpdate('temario_subtemas', subId, { esquema_url: url });
    ui.pdfCollapsed[subId] = false;
    closeModal();
    showToast(url ? 'Enlace guardado' : 'Enlace borrado', 'success');
    render();
  } catch (_) {}
}

async function clearEsquemaUrl(subId) {
  try {
    await dbUpdate('temario_subtemas', subId, { esquema_url: '' });
    ui.pdfExpanded = false;
    closeModal();
    showToast('Enlace del esquema borrado', 'success');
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
      url_boe: document.getElementById('new-ley-url').value.trim()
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
// VISTA 4: FICHA DE ARTÍCULO (2 COLUMNAS + STORAGE PRIVADO + SECCIÓN)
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
  const contextLoc = secPath.label || a.ubicacion || '';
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
      <div class="px-3.5 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm font-semibold text-emerald-950 dark:text-emerald-100">
        ${esc(ley.nombre_corto || ley.nombre)}${contextLoc ? ' — ' + esc(contextLoc) : ''}, <strong>Artículo ${esc(a.numero)}</strong>${a.titulo_articulo ? ` · ${esc(a.titulo_articulo)}` : ''}
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-1.5">
          ${Object.entries(STATE_META).map(([k, v]) => `
            <button onclick="setArticuloEstado('${a.id}', '${k}')" class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
              a.estado === k ? 'ring-2 ring-slate-900 dark:ring-white ' + v.cell : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
            }">${v.label}</button>
          `).join('')}
        </div>
        <div class="flex items-center gap-3 text-xs">
          <button onclick="incrementVuelta('${a.id}')" class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-semibold">+1 vuelta (${a.vueltas || 0})</button>
          <span class="text-slate-400 hidden sm:inline">${a.ultimo_repaso ? 'Repasado: ' + new Date(a.ultimo_repaso).toLocaleDateString('es-ES') : 'Sin repasar'}</span>
        </div>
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
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500 mb-1">Sección de la ley</label>
                  <select id="art-sec-sel" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                    ${renderSeccionSelectOptions(a.ley_id, a.seccion_id || '')}
                  </select>
                </div>
                <input id="art-ubic-inp" value="${esc(a.ubicacion || '')}" placeholder="Ubicación libre (opcional)" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
                <input id="art-tit-inp" value="${esc(a.titulo_articulo || '')}" placeholder="Título corto del artículo (opcional)" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
                <textarea id="art-official-ta" rows="10" placeholder="Texto oficial del artículo..." class="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm leading-relaxed">${esc(a.texto_oficial || '')}</textarea>
              </div>
              <div class="flex justify-end">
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

        <!-- Imagen / Esquema (Supabase Storage privado + enlace externo) -->
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-xs space-y-3">
          <div class="flex items-center justify-between">
            <span class="font-bold text-sm">Imagen / Esquema</span>
            ${hasImage ? `<button onclick="clearArticuloImage('${a.id}')" class="text-xs font-semibold text-rose-600 hover:underline">Borrar imagen</button>` : ''}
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

async function incrementVuelta(artId) {
  const a = db.articulos.find(x => x.id === artId);
  try {
    await dbUpdate('articulos', artId, { vueltas: (a.vueltas || 0) + 1, ultimo_repaso: new Date().toISOString() });
    render();
  } catch (_) {}
}

async function saveOfficialFields(artId) {
  try {
    await dbUpdate('articulos', artId, {
      seccion_id: document.getElementById('art-sec-sel')?.value || null,
      ubicacion: document.getElementById('art-ubic-inp').value.trim(),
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
  const secLoc = getSeccionPath(a.seccion_id).label || a.ubicacion || '';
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
// VISTA 5: BIBLIOTECA CENTRAL DE LEYES (+ 2 NIVELES DE SECCIONES)
// ============================================================================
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
                <span class="px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs">${esc(l.nombre_corto || l.nombre)}</span>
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

function renderLeyDetailView(container) {
  const l = db.leyes.find(x => x.id === ui.currentLeyId);
  if (!l) { navigate('leyes'); return; }
  const arts = db.articulos.filter(a => a.ley_id === l.id).sort((a, b) => a.numero_orden - b.numero_orden);
  const tree = getLeySeccionTree(l.id);
  const validSecIds = new Set(getLeySecciones(l.id).map(s => s.id));
  const ungrouped = arts.filter(a => !a.seccion_id || !validSecIds.has(a.seccion_id));

  container.innerHTML = `
    <div class="mb-4 flex items-center justify-between gap-2">
      <button onclick="navigate('leyes')" class="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">← Volver a Leyes</button>
      <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${l.id}' })" class="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Test de esta ley</button>
    </div>

    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        <span class="px-3 py-1 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs">${esc(l.nombre_corto || l.nombre)}</span>
        <h1 class="text-xl font-bold mt-2">${esc(l.nombre)}</h1>
        ${l.url_boe ? `<a href="${esc(l.url_boe)}" target="_blank" rel="noopener" class="text-xs text-blue-600 dark:text-blue-400 hover:underline">Abrir en el BOE ↗</a>` : ''}
      </div>
      <div class="flex flex-wrap gap-2">
        <button onclick="openSeccionModal('${l.id}', 1)" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">+ Sección Nivel 1</button>
        <button onclick="openSingleArticleModal('${l.id}')" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">+ Añadir artículo</button>
        <button onclick="openCreateRangeInLeyModal('${l.id}')" class="px-3 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">Crear rango rápido</button>
        <button onclick="openBulkBoePasteModal('${l.id}')" class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Volcado rápido</button>
        ${tree.length && arts.length ? `<button onclick="openMoveArticlesToSeccionModal('${l.id}')" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">Asignar a sección</button>` : ''}
        <button onclick="openLeyModal('${l.id}')" class="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">Editar</button>
      </div>
    </div>

    ${tree.map(l1 => {
      const l1Arts = arts.filter(a => a.seccion_id === l1.id);
      return `
        <div class="mb-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 class="font-bold text-sm sm:text-base">${esc(l1.nombre)}</h2>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${l.id}', secL1Id: '${l1.id}' })" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white font-semibold transition">Test</button>
              <button onclick="openSeccionModal('${l.id}', 2, '${l1.id}')" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold">+ Nivel 2</button>
              <button onclick="openSeccionModal('${l.id}', 1, null, '${l1.id}')" class="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Editar</button>
              <button onclick="confirmDeleteSeccion('${l1.id}')" class="text-slate-400 hover:text-rose-600">Borrar</button>
            </div>
          </div>
          ${l1Arts.length ? renderArticleButtonsGrid(l1Arts, 'openArticleFromLey', l.id) : (!l1.children.length ? `<p class="text-xs text-slate-400">Sin artículos asignados todavía.</p>` : '')}
          ${l1.children.map(l2 => {
            const l2Arts = arts.filter(a => a.seccion_id === l2.id);
            return `
              <div class="mt-4 pl-3.5 border-l-2 border-slate-200 dark:border-slate-700">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <span class="font-semibold text-xs sm:text-sm text-slate-700 dark:text-slate-200">${esc(l2.nombre)}</span>
                  <div class="flex items-center gap-2 text-[11px]">
                    <button onclick="goToTestWithScope({ scopeType: 'ley', leyId: '${l.id}', secL1Id: '${l1.id}', secL2Id: '${l2.id}' })" class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white font-semibold transition">Test</button>
                    <button onclick="openSeccionModal('${l.id}', 2, '${l1.id}', '${l2.id}')" class="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Editar</button>
                    <button onclick="confirmDeleteSeccion('${l2.id}')" class="text-slate-400 hover:text-rose-600">Borrar</button>
                  </div>
                </div>
                ${l2Arts.length ? renderArticleButtonsGrid(l2Arts, 'openArticleFromLey', l.id) : `<p class="text-xs text-slate-400">Sin artículos asignados.</p>`}
              </div>
            `;
          }).join('')}
        </div>
      `;
    }).join('')}

    ${(!tree.length || ungrouped.length > 0) ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5">
        <div class="text-xs font-semibold text-slate-500 mb-3">${tree.length ? `Sin sección (${ungrouped.length})` : `Artículos (${arts.length})`}:</div>
        ${ungrouped.length === 0 ? `<p class="text-sm text-slate-400">Sin artículos aún.</p>` : renderArticleButtonsGrid(ungrouped, 'openArticleFromLey', l.id)}
      </div>
    ` : ''}
  `;
}

function openSeccionModal(leyId, nivel, parentId = null, secId = null) {
  const sec = secId ? db.ley_secciones.find(s => s.id === secId) : null;
  const l1s = getLeySecciones(leyId).filter(s => s.nivel === 1);
  const siblings = getLeySecciones(leyId).filter(s => s.nivel === nivel && (s.parent_id || null) === (sec ? sec.parent_id : parentId));

  openModal(sec ? `Editar sección Nivel ${nivel}` : `Nueva sección Nivel ${nivel}`, `
    <form onsubmit="saveSeccionForm(event, '${leyId}', ${nivel}, '${parentId || ''}', '${secId || ''}')" class="space-y-3">
      <div>
        <label class="block text-xs font-semibold mb-1">Nombre *</label>
        <input name="nombre" required value="${esc(sec?.nombre || '')}" placeholder="${nivel === 1 ? 'Ej. Título I · Derechos y deberes' : 'Ej. Capítulo II · Derechos y libertades'}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      ${nivel === 2 ? `
        <div>
          <label class="block text-xs font-semibold mb-1">Dentro de (Nivel 1)</label>
          <select name="parent_id" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
            ${l1s.map(x => `<option value="${x.id}" ${(sec?.parent_id || parentId) === x.id ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}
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
    parent_id: nivel === 2 ? (fd.parent_id || parentId || null) : null,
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
  confirmDialog('Borrar sección', '¿Eliminar esta sección? Sus artículos pasarán a "Sin sección" y NO se borrarán.', async () => {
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
  const { error } = await sb.from('articulos').update({ seccion_id: targetSecId }).in('id', matches.map(a => a.id));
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
          <label class="block text-xs font-semibold mb-1">${hasSecs ? 'Sección' : 'Ubicación'}</label>
          ${hasSecs
            ? `<select name="seccion_id" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">${renderSeccionSelectOptions(leyId)}</select>`
            : `<input name="ubicacion" placeholder="Título I · Capítulo II" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />`}
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Título corto</label>
        <input name="titulo_articulo" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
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

// ============================================================================
// VISTA 6: COMPARADOR DE TEMARIOS (2 O 3 OPOSICIONES)
// ============================================================================
function renderCompararView(container) {
  if (ui.compareIds.length === 0 && db.oposiciones.length >= 2) {
    ui.compareIds = [db.oposiciones[0].id, db.oposiciones[1].id];
  }
  const selected = ui.compareIds.map(id => db.oposiciones.find(o => o.id === id)).filter(Boolean);

  const synGroups = db.sinonimos_comparador.map(s => s.terminos.split(',').map(norm).filter(Boolean));
  const stopWords = new Set(['el','la','los','las','de','del','y','en','a','por','para','con','un','una','al','su','sus','o','e']);
  function tokenize(text) {
    let n = norm(text);
    synGroups.forEach((grp, idx) => {
      grp.forEach(term => { if (term && n.includes(term)) n += ` __syn${idx}__ `; });
    });
    return new Set(n.replace(/[^a-z0-9_]+/g, ' ').split(' ').filter(w => w.length > 2 && !stopWords.has(w)));
  }

  const subTokens = new Map();
  const subArtIds = new Map();
  selected.forEach(o => {
    db.temario_subtemas.filter(s => s.oposicion_id === o.id).forEach(s => {
      subTokens.set(s.id, tokenize(s.titulo));
      subArtIds.set(s.id, new Set(db.subtema_articulos.filter(sa => sa.subtema_id === s.id).map(sa => sa.articulo_id)));
    });
  });

  function isMatchWithOther(sub, opoId) {
    const t1 = subTokens.get(sub.id) || new Set();
    const a1 = subArtIds.get(sub.id) || new Set();
    for (const other of selected) {
      if (other.id === opoId) continue;
      for (const s2 of db.temario_subtemas.filter(s => s.oposicion_id === other.id)) {
        const a2 = subArtIds.get(s2.id) || new Set();
        for (const aid of a1) if (a2.has(aid)) return true;
        const t2 = subTokens.get(s2.id) || new Set();
        let common = 0;
        t1.forEach(w => { if (t2.has(w)) common++; });
        if (common >= 2 || (common >= 1 && Math.min(t1.size, t2.size) === 1)) return true;
      }
    }
    return false;
  }

  let overlapPct = 0, sharedArtsCount = 0;
  if (selected.length >= 2) {
    const sA = db.temario_subtemas.filter(s => s.oposicion_id === selected[0].id);
    const matchesA = sA.filter(s => isMatchWithOther(s, selected[0].id)).length;
    overlapPct = sA.length ? Math.round((matchesA / sA.length) * 100) : 0;
    const artsA = new Set(sA.flatMap(s => [...(subArtIds.get(s.id) || [])]));
    const artsB = new Set(db.temario_subtemas.filter(s => s.oposicion_id === selected[1].id).flatMap(s => [...(subArtIds.get(s.id) || [])]));
    artsA.forEach(id => { if (artsB.has(id)) sharedArtsCount++; });
  }

  const q = norm(ui.compareSearch);

  container.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Comparador de Temarios</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">Compara 2 o 3 oposiciones en paralelo y detecta temario común</p>
      </div>
      <button onclick="openSinonimosModal()" class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold">
        Sinónimos jurídicos (${db.sinonimos_comparador.length})
      </button>
    </div>

    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 mb-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div class="flex flex-wrap gap-2">
        ${db.oposiciones.map(o => {
          const active = ui.compareIds.includes(o.id);
          return `<button onclick="toggleCompareOpo('${o.id}')" class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${active ? 'bg-slate-900 text-white dark:bg-blue-600 border-transparent' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">${esc(o.icono || '📚')} ${esc(o.nombre)}</button>`;
        }).join('')}
      </div>
      <input type="search" value="${esc(ui.compareSearch)}" oninput="ui.compareSearch=this.value; render()" placeholder="Filtrar columnas..." class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:w-64" />
    </div>

    ${selected.length >= 2 ? `
      <div class="mb-4 flex flex-wrap gap-3 text-xs">
        <span class="px-3 py-1.5 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 font-semibold">Coincidencia aprox.: ${overlapPct}%</span>
        <span class="px-3 py-1.5 rounded-xl bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 font-semibold">Artículos compartidos: ${sharedArtsCount}</span>
      </div>
    ` : ''}

    <div class="grid grid-cols-1 ${selected.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} gap-4">
      ${selected.map(o => {
        const subs = db.temario_subtemas.filter(s => s.oposicion_id === o.id).filter(s => !q || norm(s.titulo).includes(q) || norm(s.bloque).includes(q));
        return `
          <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4">
            <div class="font-bold text-base pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">${esc(o.icono || '📚')} ${esc(o.nombre)}</div>
            <div class="space-y-2">
              ${subs.map(s => {
                const match = selected.length >= 2 && isMatchWithOther(s, o.id);
                return `<div class="p-2.5 rounded-xl text-xs border ${match ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800' : 'border-slate-100 dark:border-slate-800'}"><span class="font-bold text-slate-400 mr-1.5">${esc(s.bloque)} #${esc(s.tema_num)}</span><span class="font-medium">${esc(s.titulo)}</span></div>`;
              }).join('')}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function toggleCompareOpo(id) {
  if (ui.compareIds.includes(id)) ui.compareIds = ui.compareIds.filter(x => x !== id);
  else if (ui.compareIds.length < 3) ui.compareIds.push(id);
  else showToast('Máximo 3 oposiciones a la vez', 'warn');
  render();
}

function openSinonimosModal() {
  openModal('Sinónimos jurídicos', `
    <div class="space-y-3">
      <p class="text-xs text-slate-500">Agrupa términos equivalentes separados por comas.</p>
      <div class="space-y-2">
        ${db.sinonimos_comparador.map(s => `
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs">
            <span>${esc(s.terminos)}</span>
            <button onclick="deleteSinonimo('${s.id}')" class="text-rose-600 font-bold">×</button>
          </div>
        `).join('')}
      </div>
      <form onsubmit="addSinonimo(event)" class="flex gap-2 pt-2">
        <input id="new-syn-inp" required placeholder="ej. ley 39/2015, lpac, procedimiento administrativo" class="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
        <button type="submit" class="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">Añadir</button>
      </form>
    </div>
  `, 'max-w-lg');
}

async function addSinonimo(e) {
  e.preventDefault();
  const terminos = document.getElementById('new-syn-inp').value.trim();
  if (!terminos) return;
  await dbInsert('sinonimos_comparador', { terminos });
  openSinonimosModal();
  render();
}

async function deleteSinonimo(id) {
  await dbDelete('sinonimos_comparador', id);
  openSinonimosModal();
  render();
}

// ============================================================================
// BACKUP JSON
// ============================================================================
function exportBackupJson() {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `panel_personal_backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  showToast('Copia de seguridad descargada', 'success');
}

window.addEventListener('DOMContentLoaded', initApp);