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
  temario_temas: [],
  temario_subtemas: [],
  leyes: [],
  ley_secciones: [],
  articulos: [],
  subtema_articulos: [],
  articulo_vinculos: [],
  preguntas_test: [],
  sinonimos_comparador: [],
  panel_links: [],
  panel_notas: []
};

const ui = {
  view: 'oposiciones', // oposiciones | oposicion | tema | estudiar | articulo | leyes | ley_detalle | comparar | tests | notas
  filterTag: 'Todas',
  opoSearch: '',
  compareSelectMode: false,
  currentOpoId: null,
  currentTemaId: null,
  currentSubtemaId: null,
  currentArticuloId: null,
  currentLeyId: null,
  articleNavContext: [],
  articleReturnView: 'estudiar',
  editMode: false,
  unlinkLeyId: null,
  deleteArtMode: false,
  collapsedSections: {},
  openMedia: {},
  expandedMediaKey: null,
  temarioSearch: '',
  temarioStateFilter: 'all',
  temaSubStateFilter: 'all',
  openBloques: {},
  compareIds: [],
  compareSearch: '',
  notasEditing: false,
  // Estado Módulo de Tests
  testReturnTarget: null,
  testsTab: 'lanzar',
  bankSearch: '',
  bankFilterLeyId: '',
  bankFilterSecL1Id: '',
  bankFilterSecL2Id: '',
  bankFilterSecL3Id: '',
  bankFilterOpoId: '',
  bankFilterFuente: '',
  testConfig: {
    scopeType: 'all',
    opoId: '',
    bloque: '',
    temaId: '',
    subtemaId: '',
    leyId: '',
    secL1Id: '',
    secL2Id: '',
    secL3Id: '',
    articuloId: '',
    fuente: '',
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

function getContrastTextColor(hex) {
  const clean = String(hex || '#fbbf24').replace('#', '');
  if (clean.length !== 6) return '#0f172a';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? '#0f172a' : '#ffffff';
}

function getLeyBadgeStyle(ley) {
  const bg = ley?.color || '#fbbf24';
  const fg = getContrastTextColor(bg);
  return `background-color:${esc(bg)}; color:${fg};`;
}

function calcRatio(o) {
  const pres = Number(o?.presentados_anterior);
  const plaz = Number(o?.plazas_anterior);
  if (!pres || !plaz || pres <= 0 || plaz <= 0) return null;
  const val = pres / plaz;
  return {
    value: val,
    label: `${val.toFixed(1).replace('.', ',')} opos./plaza`,
    detail: `${pres.toLocaleString('es-ES')} / ${plaz.toLocaleString('es-ES')}`
  };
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

function getVideoEmbedInfo(url) {
  if (!url) return null;
  const u = url.trim();
  let m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (m) return { type: 'youtube', embedUrl: `https://www.youtube.com/embed/${m[1]}` };
  m = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/) || u.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/);
  if (m) return { type: 'drive', embedUrl: `https://drive.google.com/file/d/${m[1]}/preview` };
  m = u.match(/vimeo\.com\/(\d+)/);
  if (m) return { type: 'vimeo', embedUrl: `https://player.vimeo.com/video/${m[1]}` };
  return null;
}

function linkifyText(raw) {
  const escaped = esc(raw || '');
  return escaped.replace(/((?:https?:\/\/|www\.)[^\s<]+)/gi, match => {
    let url = match;
    let trail = '';
    while (/[.,;:!?)}\]]$/.test(url)) {
      trail = url.slice(-1) + trail;
      url = url.slice(0, -1);
    }
    const href = url.startsWith('http') ? url : 'https://' + url;
    return `<a href="${href}" target="_blank" rel="noopener noreferrer" class="text-blue-600 dark:text-blue-400 underline hover:opacity-80 break-all">${url}</a>${trail}`;
  });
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
  if (!panicVisible && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    if (ui.view === 'articulo' && ui.currentArticuloId && typeof saveExplicacion === 'function') {
      e.preventDefault();
      saveExplicacion(ui.currentArticuloId);
    } else if (ui.view === 'notas' && ui.notasEditing) {
      e.preventDefault();
      savePanelNotas();
    }
  }
  if (!panicVisible && ui.view === 'articulo' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
    if (e.key === 'ArrowLeft' && typeof navigateArticleStep === 'function') navigateArticleStep(-1);
    if (e.key === 'ArrowRight' && typeof navigateArticleStep === 'function') navigateArticleStep(1);
  }
});

// ============================================================================
// CAPA DE DATOS SUPABASE (SIN .single() EN UPDATE/DELETE)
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
  if (['oposiciones', 'leyes', 'ley_secciones', 'temario_temas', 'articulos'].includes(table)) {
    await loadAllData();
  }
}

async function loadAllData() {
  setSyncStatus('Cargando...');
  const tables = [
    'oposiciones', 'temario_temas', 'temario_subtemas', 'leyes', 'ley_secciones', 'articulos',
    'subtema_articulos', 'articulo_vinculos', 'preguntas_test', 'sinonimos_comparador',
    'panel_links', 'panel_notas'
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
// CÁLCULOS DE PROGRESO (SUBTEMAS → TEMAS → OPOSICIÓN)
// ============================================================================
function stateToWeight(estado) {
  if (estado === 'dominado') return 1;
  if (estado === 'resumido') return 0.65;
  if (estado === 'revisar') return 0.5;
  if (estado === 'leido') return 0.3;
  return 0;
}

function getSubtemaArticles(subtemaId) {
  const ids = new Set(db.subtema_articulos.filter(sa => sa.subtema_id === subtemaId).map(sa => sa.articulo_id));
  return db.articulos.filter(a => ids.has(a.id)).sort((a, b) => (a.numero_orden - b.numero_orden) || a.numero.localeCompare(b.numero));
}

function computeSubtemaStatus(subtema) {
  const arts = getSubtemaArticles(subtema.id);
  if (arts.length === 0) {
    const estado = subtema.estado_manual || 'sin_tocar';
    return {
      estado,
      auto: false,
      done: estado === 'dominado' ? 1 : 0,
      total: 0,
      pct: Math.round(stateToWeight(estado) * 100)
    };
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

  const avg = arts.reduce((acc, a) => acc + stateToWeight(a.estado), 0) / total;
  return { estado, auto: true, done: dominados, total, pct: Math.round(avg * 100) };
}

function getOpoTemas(opoId) {
  return db.temario_temas
    .filter(t => t.oposicion_id === opoId)
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || parseArticleOrder(a.tema_num) - parseArticleOrder(b.tema_num));
}

function getTemaSubtemas(temaId) {
  return db.temario_subtemas
    .filter(s => s.tema_id === temaId)
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
}

function computeTemaStatus(tema) {
  const subs = getTemaSubtemas(tema.id);
  if (subs.length === 0) {
    const estado = tema.estado_manual || 'sin_tocar';
    return {
      estado,
      auto: false,
      done: estado === 'dominado' ? 1 : 0,
      totalSubs: 0,
      pct: Math.round(stateToWeight(estado) * 100)
    };
  }
  const statuses = subs.map(s => computeSubtemaStatus(s));
  const totalSubs = subs.length;
  const revisar = statuses.some(st => st.estado === 'revisar');
  const dominados = statuses.filter(st => st.estado === 'dominado').length;
  const resumidosOMas = statuses.filter(st => st.estado === 'resumido' || st.estado === 'dominado').length;
  const leidosOMas = statuses.filter(st => st.estado !== 'sin_tocar').length;

  let estado = 'sin_tocar';
  if (revisar) estado = 'revisar';
  else if (dominados === totalSubs) estado = 'dominado';
  else if (resumidosOMas >= totalSubs / 2) estado = 'resumido';
  else if (leidosOMas > 0) estado = 'leido';

  const pct = Math.round(statuses.reduce((acc, st) => acc + st.pct, 0) / totalSubs);
  return { estado, auto: true, done: dominados, totalSubs, pct };
}

function computeOposicionProgress(opoId) {
  const temas = getOpoTemas(opoId);
  const subsCount = db.temario_subtemas.filter(s => s.oposicion_id === opoId).length;
  if (!temas.length) return { pct: 0, totalTemas: 0, totalSubs: subsCount };
  const pct = Math.round(temas.reduce((acc, t) => acc + computeTemaStatus(t).pct, 0) / temas.length);
  return { pct, totalTemas: temas.length, totalSubs: subsCount };
}

// ============================================================================
// NAVEGACIÓN
// ============================================================================
function navigate(view, params = {}) {
  if (view !== 'tests') {
    if (typeof stopTestTimer === 'function') stopTestTimer();
  } else if (!params.keepReturn) {
    ui.testReturnTarget = null;
  }

  if (view !== 'estudiar') ui.unlinkLeyId = null;
  if (view !== 'ley_detalle') ui.deleteArtMode = false;
  if (view !== 'oposiciones') ui.compareSelectMode = false;
  ui.expandedMediaKey = null;

  ui.view = view;
  if (params.opoId !== undefined) ui.currentOpoId = params.opoId;
  if (params.temaId !== undefined) ui.currentTemaId = params.temaId;
  if (params.subtemaId !== undefined) ui.currentSubtemaId = params.subtemaId;
  if (params.articuloId !== undefined) ui.currentArticuloId = params.articuloId;
  if (params.leyId !== undefined) ui.currentLeyId = params.leyId;
  if (params.navContext !== undefined) ui.articleNavContext = params.navContext;
  if (params.returnView !== undefined) ui.articleReturnView = params.returnView;

  document.querySelectorAll('.nav-btn').forEach(btn => {
    const target = btn.dataset.nav;
    const active = (target === view) ||
      (target === 'oposiciones' && ['oposicion', 'tema', 'estudiar', 'comparar'].includes(view)) ||
      (target === 'oposiciones' && view === 'articulo' && ui.articleReturnView !== 'ley_detalle') ||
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
    case 'tema':        renderTemaDetail(main); break;
    case 'estudiar':    renderEstudiarView(main); break;
    case 'articulo':    if (typeof renderArticuloView === 'function') renderArticuloView(main); break;
    case 'leyes':       if (typeof renderLeyesView === 'function') renderLeyesView(main); break;
    case 'ley_detalle': if (typeof renderLeyDetailView === 'function') renderLeyDetailView(main); break;
    case 'comparar':    renderCompararView(main); break;
    case 'tests':       if (typeof renderTestsView === 'function') renderTestsView(main); break;
    case 'notas':       renderNotasView(main); break;
  }
}

// ============================================================================
// BARRAS INTEGRABLES DE PDF Y VÍDEO (PLEGADAS POR DEFECTO)
// ============================================================================
function renderPdfBar({ key, url, label, onEditCall }) {
  const previewUrl = getDrivePreviewUrl(url);
  const isOpen = Boolean(ui.openMedia[key]);
  const isExpanded = ui.expandedMediaKey === key;

  return `
    <div class="${isExpanded ? 'fixed inset-3 sm:inset-5 z-50 flex flex-col shadow-2xl' : 'mb-3'} rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 overflow-hidden">
      <div class="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2.5">
          <span class="px-3 py-1 rounded-xl bg-emerald-200/80 dark:bg-emerald-900 text-emerald-950 dark:text-emerald-100 font-bold text-xs sm:text-sm">${esc(label)}</span>
          ${url
            ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300 underline hover:opacity-80">Abrir PDF fuera ↗</a>`
            : `<span class="text-xs text-emerald-700/70 dark:text-emerald-300/70">Sin PDF vinculado</span>`}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${previewUrl ? `
            <button onclick="ui.openMedia['${key}']=!ui.openMedia['${key}']; if(!ui.openMedia['${key}']) ui.expandedMediaKey=null; render()" class="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/75 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              ${isOpen ? 'Ocultar visor' : 'Mostrar visor'}
            </button>
            ${isOpen ? `
              <button onclick="ui.expandedMediaKey = (ui.expandedMediaKey==='${key}' ? null : '${key}'); render()" class="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/75 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                ${isExpanded ? 'Salir pantalla completa' : 'Pantalla completa'}
              </button>
            ` : ''}
          ` : ''}
          <button onclick="${onEditCall}" class="text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline">
            ${url ? 'Editar / borrar' : '+ Pegar enlace PDF'}
          </button>
        </div>
      </div>
      ${previewUrl && isOpen ? `
        <div class="${isExpanded ? 'flex-1' : 'h-[58vh] min-h-[380px]'} w-full border-t border-emerald-200 dark:border-emerald-900 bg-slate-200 dark:bg-slate-900">
          <iframe src="${esc(previewUrl)}" class="w-full h-full border-0" allow="autoplay"></iframe>
        </div>
      ` : ''}
    </div>
  `;
}

function renderVideoBar({ key, url, label, onEditCall }) {
  const info = getVideoEmbedInfo(url);
  const isOpen = Boolean(ui.openMedia[key]);
  const isExpanded = ui.expandedMediaKey === key;

  return `
    <div class="${isExpanded ? 'fixed inset-3 sm:inset-5 z-50 flex flex-col shadow-2xl' : 'mb-5'} rounded-2xl bg-indigo-50 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-900 overflow-hidden">
      <div class="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2.5">
          <span class="px-3 py-1 rounded-xl bg-indigo-200/80 dark:bg-indigo-900 text-indigo-950 dark:text-indigo-100 font-bold text-xs sm:text-sm">${esc(label)}</span>
          ${url
            ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="text-xs sm:text-sm font-semibold text-indigo-800 dark:text-indigo-300 underline hover:opacity-80">Abrir vídeo fuera ↗</a>`
            : `<span class="text-xs text-indigo-700/70 dark:text-indigo-300/70">Sin vídeo vinculado</span>`}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${info ? `
            <button onclick="ui.openMedia['${key}']=!ui.openMedia['${key}']; if(!ui.openMedia['${key}']) ui.expandedMediaKey=null; render()" class="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/75 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-900 dark:text-indigo-200">
              ${isOpen ? 'Ocultar vídeo' : 'Ver vídeo'}
            </button>
            ${isOpen ? `
              <button onclick="ui.expandedMediaKey = (ui.expandedMediaKey==='${key}' ? null : '${key}'); render()" class="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/75 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                ${isExpanded ? 'Salir pantalla completa' : 'Pantalla completa'}
              </button>
            ` : ''}
          ` : ''}
          <button onclick="${onEditCall}" class="text-xs font-semibold text-indigo-800 dark:text-indigo-300 hover:underline">
            ${url ? 'Editar / borrar' : '+ Pegar vídeo (YouTube / Drive)'}
          </button>
        </div>
      </div>
      ${info && isOpen ? `
        <div class="${isExpanded ? 'flex-1' : 'aspect-video max-h-[65vh]'} w-full border-t border-indigo-200 dark:border-indigo-900 bg-black">
          <iframe src="${esc(info.embedUrl)}" class="w-full h-full border-0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        </div>
      ` : ''}
    </div>
  `;
}

// ============================================================================
// REORDENAR TEMAS / SUBTEMAS (↑ / ↓)
// ============================================================================
async function moveItemOrder(table, items, index, delta) {
  const targetIdx = index + delta;
  if (targetIdx < 0 || targetIdx >= items.length) return;
  const reordered = [...items];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(targetIdx, 0, moved);

  try {
    for (let i = 0; i < reordered.length; i++) {
      const desired = i + 1;
      if (reordered[i].orden !== desired) {
        await dbUpdate(table, reordered[i].id, { orden: desired });
      }
    }
    render();
  } catch (_) {}
}

function moveTemaInBloque(opoId, bloque, temaId, delta) {
  const items = getOpoTemas(opoId).filter(t => (t.bloque || 'General') === bloque);
  const idx = items.findIndex(t => t.id === temaId);
  if (idx >= 0) moveItemOrder('temario_temas', items, idx, delta);
}

function moveSubtemaInTema(temaId, subId, delta) {
  const items = getTemaSubtemas(temaId);
  const idx = items.findIndex(s => s.id === subId);
  if (idx >= 0) moveItemOrder('temario_subtemas', items, idx, delta);
}

// ============================================================================
// VISTA 1: PARRILLA DE OPOSICIONES (+ BUSCADOR + ESTADO AMARILLO + COMPARAR)
// ============================================================================
function renderOposicionesGrid(container) {
  const tags = ['Todas', 'Investigando', 'Objetivo', 'En pausa', 'Descartada'];
  const qNorm = norm(ui.opoSearch);
  const list = db.oposiciones
    .filter(o => ui.filterTag === 'Todas' || (o.estado_etiqueta || 'Investigando') === ui.filterTag)
    .filter(o => !qNorm || norm(o.nombre).includes(qNorm) || norm(o.administracion).includes(qNorm) || norm(o.grupo).includes(qNorm))
    .sort((a, b) => (a.orden || 0) - (b.orden || 0));

  container.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Oposiciones</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">Organiza convocatorias, temarios y progreso por artículos</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${db.oposiciones.length >= 2 ? `
          <button onclick="toggleCompareSelectMode()" class="px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
            ui.compareSelectMode
              ? 'bg-slate-900 text-white dark:bg-blue-600 border-transparent'
              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }">
            ${ui.compareSelectMode ? 'Cancelar comparación' : '⚖️ Comparar'}
          </button>
        ` : ''}
      </div>
    </div>

    ${ui.compareSelectMode ? `
      <div class="mb-5 p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 flex flex-wrap items-center justify-between gap-3">
        <div class="text-xs sm:text-sm font-medium text-blue-900 dark:text-blue-100">
          Selecciona <strong>2 o 3 oposiciones</strong> para compararlas (${ui.compareIds.length} seleccionada${ui.compareIds.length === 1 ? '' : 's'})
        </div>
        <div class="flex items-center gap-2">
          <button onclick="ui.compareSelectMode=false; render()" class="px-3 py-1.5 rounded-xl border border-blue-300 dark:border-blue-700 text-xs font-semibold text-blue-800 dark:text-blue-200">Cancelar</button>
          <button onclick="launchComparador()" ${ui.compareIds.length < 2 ? 'disabled' : ''} class="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold">
            Comparar seleccionadas (${ui.compareIds.length}) →
          </button>
        </div>
      </div>
    ` : ''}

    <!-- Buscador y filtros por etiqueta -->
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
      <div class="relative flex-1 max-w-md">
        <input id="opo-search-input" type="search" value="${esc(ui.opoSearch)}"
          oninput="ui.opoSearch=this.value; renderOposicionesGrid(document.getElementById('main-content')); const el=document.getElementById('opo-search-input'); el.focus(); el.setSelectionRange(el.value.length, el.value.length);"
          placeholder="Buscar oposición, administración o grupo..."
          class="w-full pl-9 pr-4 py-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
        <svg class="w-4 h-4 text-slate-400 absolute left-3 top-2.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 104.5 4.5a7.5 7.5 0 0012.15 12.15z"/></svg>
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
        const isSelectedForCmp = ui.compareSelectMode && ui.compareIds.includes(o.id);
        const ratio = calcRatio(o);
        const cardClick = ui.compareSelectMode
          ? `toggleCompareOpo('${o.id}')`
          : `ui.temarioSearch=''; ui.temarioStateFilter='all'; ui.editMode=false; navigate('oposicion', { opoId: '${o.id}' })`;
        return `
          <div onclick="${cardClick}"
            class="group cursor-pointer bg-white dark:bg-slate-900 border ${isSelectedForCmp ? 'border-blue-600 ring-2 ring-blue-500/40' : 'border-slate-200 dark:border-slate-800'} rounded-3xl p-5 hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between">
            <div>
              <div class="flex items-start justify-between gap-3 mb-4">
                <div class="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-sm shrink-0" style="background:${esc(o.color || '#2563eb')}18; border:1px solid ${esc(o.color || '#2563eb')}33;">
                  ${esc(o.icono || '📚')}
                </div>
                <div class="flex items-center gap-2">
                  <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold ${tagClass}">${esc(o.estado_etiqueta || 'Investigando')}</span>
                  ${ui.compareSelectMode ? `
                    <span class="w-5 h-5 rounded-md border flex items-center justify-center text-xs font-bold ${isSelectedForCmp ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 dark:border-slate-600'}">${isSelectedForCmp ? '✓' : ''}</span>
                  ` : ''}
                </div>
              </div>
              <h2 class="font-bold text-lg leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition">${esc(o.nombre)}</h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${esc(o.administracion || 'Sin administración')} ${o.grupo ? '· Grupo ' + esc(o.grupo) : ''}</p>
              <div class="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                ${o.plazas ? `<span class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium">Plazas: ${esc(o.plazas)}</span>` : ''}
                ${o.estado_convocatoria ? `<span class="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 font-semibold">${esc(o.estado_convocatoria)}</span>` : ''}
                ${ratio ? `<span class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Ratio: ${esc(ratio.label)}</span>` : ''}
              </div>
            </div>
            <div class="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div class="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                <span>${prog.totalTemas} tema${prog.totalTemas === 1 ? '' : 's'}</span>
                <span class="font-semibold text-slate-700 dark:text-slate-200">${prog.pct}%</span>
              </div>
              <div class="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div class="h-full rounded-full transition-all" style="width:${prog.pct}%; background:${esc(o.color || '#2563eb')}"></div>
              </div>
            </div>
          </div>
        `;
      }).join('')}

      ${!ui.compareSelectMode ? `
        <button onclick="openOposicionModal()" class="min-h-[210px] rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400 hover:text-blue-600 transition p-6">
          <span class="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-2xl font-light">+</span>
          <span class="font-semibold text-sm">Añadir oposición</span>
        </button>
      ` : ''}
    </div>
  `;
}

function toggleCompareSelectMode() {
  ui.compareSelectMode = !ui.compareSelectMode;
  if (ui.compareSelectMode) ui.compareIds = [];
  render();
}

function launchComparador() {
  if (ui.compareIds.length < 2) {
    showToast('Selecciona al menos 2 oposiciones', 'warn');
    return;
  }
  ui.compareSelectMode = false;
  navigate('comparar');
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
            <label class="block text-xs font-semibold mb-1">Plazas actuales</label>
            <input name="plazas" value="${esc(o.plazas || '')}" placeholder="Ej. 45" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
          <div>
            <label class="block text-xs font-semibold mb-1">Presentados (conv. anterior)</label>
            <input name="presentados_anterior" type="number" min="0" value="${esc(o.presentados_anterior ?? '')}" placeholder="Ej. 1200" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Plazas (conv. anterior)</label>
            <input name="plazas_anterior" type="number" min="1" value="${esc(o.plazas_anterior ?? '')}" placeholder="Ej. 45" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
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
          <p class="text-xs text-slate-500">Pega 4 columnas (<strong>Bloque</strong>, <strong>#</strong>, <strong>Titulo_Tema</strong>, <strong>Subtema</strong>) o sube un archivo.</p>
          <button type="button" onclick="downloadExcelTemplate()" class="text-xs font-semibold text-blue-600 dark:text-blue-400 underline">Descargar plantilla Excel</button>
        </div>
        <input type="file" accept=".xlsx,.xls,.csv" onchange="handleExcelFileToTextarea(event, 'opo-import-text')" class="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-slate-100 dark:file:bg-slate-800 file:font-semibold" />
        <textarea id="opo-import-text" rows="7" placeholder="Constitucional&#9;1&#9;La Constitución Española de 1978...&#9;Derechos y deberes fundamentales" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"></textarea>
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
  payload.presentados_anterior = payload.presentados_anterior !== '' ? parseInt(payload.presentados_anterior, 10) : null;
  payload.plazas_anterior = payload.plazas_anterior !== '' ? parseInt(payload.plazas_anterior, 10) : null;
  try {
    if (opoId) {
      await dbUpdate('oposiciones', opoId, payload);
      showToast('Oposición actualizada', 'success');
    } else {
      payload.orden = db.oposiciones.length + 1;
      const [created] = await dbInsert('oposiciones', payload);
      const rawImport = document.getElementById('opo-import-text')?.value || '';
      if (rawImport.trim()) await importTemarioFromText(created.id, rawImport);
      showToast('Oposición creada', 'success');
    }
    closeModal();
    render();
  } catch (_) {}
}

function confirmDeleteOposicion(opoId) {
  confirmDialog('Eliminar oposición', 'Se borrará esta oposición y todo su temario (tus leyes y artículos en la Biblioteca Central NO se borrarán).', async () => {
    await dbDelete('oposiciones', opoId);
    showToast('Oposición eliminada', 'info');
    navigate('oposiciones');
  });
}

// ============================================================================
// IMPORTACIÓN / PLANTILLA EXCEL TEMARIO (4 COLUMNAS: BLOQUE | # | TEMA | SUBTEMA)
// ============================================================================
function downloadExcelTemplate() {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Bloque', '#', 'Titulo_Tema', 'Subtema'],
    ['Constitucional', '1', 'La Constitución Española de 1978: características, estructura, principios y valores.', 'Características, estructura y principios'],
    ['Constitucional', '1', 'La Constitución Española de 1978: características, estructura, principios y valores.', 'Derechos y deberes fundamentales'],
    ['Constitucional', '2', 'El Poder Judicial: principios constitucionales y el CGPJ.', '']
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
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const headerRow = rows[0] || [];
      const has4Cols = headerRow.length >= 4 || rows.some(r => r && r.length >= 4);
      const lines = rows
        .filter(r => r && r.some(c => String(c).trim() !== '') && norm(r[0]) !== 'bloque')
        .map(r => {
          if (has4Cols) {
            return [r[0] || 'General', r[1] || '1', r[2] || '', r[3] || '']
              .map(c => String(c).replace(/\t/g, ' ').trim()).join('\t');
          }
          return [r[0] || 'General', r[1] || '1', '', r[2] || '']
            .map(c => String(c).replace(/\t/g, ' ').trim()).join('\t');
        });
      document.getElementById(textareaId).value = lines.join('\n');
      showToast(`${lines.length} filas leídas`, 'success');
    } catch (_) {
      showToast('No se pudo leer el archivo Excel/CSV', 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function importTemarioFromText(opoId, rawText) {
  const existingTemas = getOpoTemas(opoId);
  const temaMap = new Map();
  existingTemas.forEach(t => temaMap.set(`${norm(t.bloque)}||${String(t.tema_num).trim()}`, t));

  let temaOrder = existingTemas.length;
  let subOrder = db.temario_subtemas.filter(s => s.oposicion_id === opoId).length;
  let createdTemas = 0;
  const subsToInsert = [];

  const lines = rawText.split(/\r?\n/).filter(l => l.trim());
  for (const line of lines) {
    const parts = line.includes('\t') ? line.split('\t') : line.split(';');
    if (norm(parts[0]) === 'bloque') continue;

    let bloque = 'General';
    let temaNum = '1';
    let tituloTema = '';
    let subTitulo = '';

    if (parts.length >= 4) {
      bloque = parts[0].trim() || 'General';
      temaNum = parts[1].trim() || '1';
      tituloTema = parts[2].trim();
      subTitulo = parts.slice(3).join(' ').trim();
    } else if (parts.length === 3) {
      bloque = parts[0].trim() || 'General';
      temaNum = parts[1].trim() || '1';
      subTitulo = parts[2].trim();
    } else if (parts.length === 2) {
      temaNum = parts[0].trim() || '1';
      tituloTema = parts[1].trim();
    } else {
      tituloTema = line.trim();
    }

    const key = `${norm(bloque)}||${temaNum}`;
    let tema = temaMap.get(key);
    if (!tema) {
      temaOrder++;
      const [created] = await dbInsert('temario_temas', {
        oposicion_id: opoId,
        bloque,
        tema_num: temaNum,
        titulo: tituloTema || `Tema ${temaNum}`,
        estado_manual: 'sin_tocar',
        orden: temaOrder
      });
      tema = created;
      temaMap.set(key, tema);
      createdTemas++;
    } else if (tituloTema && (tema.titulo === `Tema ${temaNum}` || !tema.titulo)) {
      await dbUpdate('temario_temas', tema.id, { titulo: tituloTema });
      tema.titulo = tituloTema;
    }

    if (subTitulo) {
      subOrder++;
      subsToInsert.push({
        oposicion_id: opoId,
        tema_id: tema.id,
        bloque: tema.bloque,
        tema_num: tema.tema_num,
        titulo: subTitulo,
        estado_manual: 'sin_tocar',
        orden: subOrder
      });
    }
  }

  if (subsToInsert.length) {
    await dbInsert('temario_subtemas', subsToInsert);
  }
  if (createdTemas || subsToInsert.length) {
    showToast(`Importados: ${createdTemas} tema(s) y ${subsToInsert.length} subtema(s)`, 'success');
  } else {
    showToast('No se detectaron filas válidas', 'warn');
  }
}

// ============================================================================
// VISTA 2: FICHA DE OPOSICIÓN Y LISTA DE TEMAS
// ============================================================================
function renderStateFilterPills(activeVal, onchangeCode) {
  const opts = [
    ['all', 'Todos'],
    ['sin_tocar', 'Sin tocar'],
    ['leido', 'Leído'],
    ['resumido', 'Resumido'],
    ['dominado', 'Dominado'],
    ['revisar', 'Revisar']
  ];
  return `
    <div class="flex flex-wrap items-center gap-1.5">
      ${opts.map(([k, lbl]) => `
        <button onclick="${onchangeCode.replace('__VAL__', k)}" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
          activeVal === k
            ? 'bg-slate-900 text-white dark:bg-blue-600'
            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }">${lbl}</button>
      `).join('')}
    </div>
  `;
}

function renderOposicionDetail(container) {
  const o = db.oposiciones.find(x => x.id === ui.currentOpoId);
  if (!o) { navigate('oposiciones'); return; }

  const allTemas = getOpoTemas(o.id);
  const allSubs = db.temario_subtemas.filter(s => s.oposicion_id === o.id);
  const rawQ = ui.temarioSearch.trim();
  const isPureDigits = /^\d+$/.test(rawQ);
  const normQ = norm(rawQ);
  const stFilter = ui.temarioStateFilter;
  const hasFilter = Boolean(rawQ) || stFilter !== 'all';

  // Filtrar temas (y detectar subtemas coincidentes si hay búsqueda o filtro de estado)
  const bloquesMap = new Map();
  allTemas.forEach(t => {
    const subs = getTemaSubtemas(t.id);
    const tStatus = computeTemaStatus(t);

    const matchSearchTema = !rawQ || (isPureDigits
      ? String(t.tema_num).trim() === rawQ
      : (norm(t.titulo).includes(normQ) || norm(t.tema_num).includes(normQ)));

    const matchingSubs = subs.filter(s => {
      const mQ = !rawQ || (isPureDigits ? String(t.tema_num).trim() === rawQ : norm(s.titulo).includes(normQ));
      const mS = stFilter === 'all' || computeSubtemaStatus(s).estado === stFilter;
      return mQ && mS;
    });

    const matchStateTema = stFilter === 'all' || tStatus.estado === stFilter || matchingSubs.length > 0;
    const include = (matchSearchTema && matchStateTema) || (hasFilter && matchingSubs.length > 0);
    if (!include) return;

    const b = t.bloque || 'General';
    if (!bloquesMap.has(b)) bloquesMap.set(b, []);
    bloquesMap.get(b).push({ tema: t, status: tStatus, subs, matchingSubs });
  });

  const prog = computeOposicionProgress(o.id);
  const ratio = calcRatio(o);
  const opoQuestionsCount = typeof collectQuestionsForOpo === 'function'
    ? collectQuestionsForOpo(o.id).length
    : (typeof collectQuestionsForSubtemas === 'function' ? collectQuestionsForSubtemas(allSubs.map(s => s.id)).length : 0);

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

      <!-- Resumen (5 bloques incluyendo Ratio) -->
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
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
          <div class="text-slate-400 font-medium">Ratio opositores</div>
          <div class="font-semibold mt-0.5">${ratio ? esc(ratio.label) : '—'}</div>
          ${ratio ? `<div class="text-[10px] text-slate-400">${esc(ratio.detail)}</div>` : ''}
        </div>
        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
          <div class="text-slate-400 font-medium">Progreso global</div>
          <div class="font-semibold mt-0.5">${prog.pct}% (${prog.totalTemas} temas)</div>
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

    <!-- Controles Temario: Buscador + Filtro estado + Modo edición -->
    <div class="space-y-3 mb-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="relative flex-1 max-w-md">
          <input id="temario-search-input" type="search" value="${esc(ui.temarioSearch)}"
            oninput="ui.temarioSearch=this.value; renderOposicionDetail(document.getElementById('main-content')); const el=document.getElementById('temario-search-input'); el.focus(); el.setSelectionRange(el.value.length, el.value.length);"
            placeholder="Buscar por nº de tema (ej. 4), epígrafe o subtema..."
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
            <button onclick="openTemaModal('${o.id}')" class="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">+ Añadir tema</button>
            <button onclick="openImportTemarioModal('${o.id}')" class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold">Importar Excel/Pegar</button>
          ` : ''}
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="text-[11px] font-semibold text-slate-400">Estado:</span>
        ${renderStateFilterPills(ui.temarioStateFilter, "ui.temarioStateFilter='__VAL__'; render()")}
      </div>
    </div>

    <!-- Acordeones por Bloques (con lista de Temas) -->
    ${bloquesMap.size === 0 ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center text-sm text-slate-500">
        ${hasFilter ? 'No hay temas o subtemas que coincidan con esos filtros.' : 'Aún no hay temario. Activa el <strong>Modo edición</strong> para añadir temas o importar un Excel.'}
      </div>
    ` : Array.from(bloquesMap.entries()).map(([bloque, entries]) => {
      const isOpen = hasFilter ? true : (ui.openBloques[o.id + ':' + bloque] !== false);
      const domCount = entries.filter(e => e.status.estado === 'dominado').length;
      const safeBloque = esc(bloque).replace(/'/g, "\\'");
      const bloqueSubs = entries.flatMap(e => e.subs.map(s => s.id));
      const bloqueTemaIds = entries.map(e => e.tema.id);
      const bloqueQCount = typeof collectQuestionsForBloque === 'function'
        ? collectQuestionsForBloque(bloqueTemaIds, bloqueSubs).length
        : 0;

      return `
        <div class="mb-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
          <div class="px-5 py-3.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
            <button onclick="toggleBloque('${esc(o.id + ':' + bloque).replace(/'/g, "\\'")}')" class="flex-1 flex items-center gap-3 text-left min-w-0">
              <span class="text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}">▶</span>
              <span class="font-bold text-sm sm:text-base truncate">${esc(bloque)}</span>
              <span class="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">${entries.length} tema${entries.length === 1 ? '' : 's'}</span>
            </button>
            <div class="flex items-center gap-3 shrink-0">
              <span class="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hidden sm:inline">${domCount}/${entries.length} dominados</span>
              <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o.id}', bloque: '${safeBloque}' })"
                class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-600 hover:text-white dark:bg-slate-800 dark:hover:bg-blue-600 text-[11px] font-semibold transition">
                Test (${bloqueQCount})
              </button>
            </div>
          </div>

          ${isOpen ? `
          <div class="divide-y divide-slate-200/70 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
            ${entries.map((entry, idx) => {
              const t = entry.tema;
              const st = entry.status;
              const meta = STATE_META[st.estado] || STATE_META.sin_tocar;
              const numInt = parseInt(t.tema_num, 10);
              const rowTone = (isNaN(numInt) || numInt % 2 !== 0) ? 'tema-odd' : 'tema-even';
              const temaQCount = typeof collectQuestionsForTema === 'function' ? collectQuestionsForTema(t.id).length : 0;

              return `
                <div class="${rowTone} px-4 sm:px-5 py-4 transition">
                  <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div class="min-w-0 flex-1">
                      <div class="flex items-start gap-2.5">
                        <span class="font-bold text-sm sm:text-base text-slate-800 dark:text-slate-100 shrink-0">${esc(t.tema_num)}.</span>
                        <div class="min-w-0">
                          <div class="font-medium text-sm text-slate-900 dark:text-slate-100 leading-snug">${esc(t.titulo || ('Tema ' + t.tema_num))}</div>
                          <div class="flex flex-wrap items-center gap-2 mt-2">
                            <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${meta.badge}">
                              ${meta.label}
                            </span>
                            <span class="text-[11px] text-slate-500 dark:text-slate-400">
                              ${st.totalSubs > 0 ? `${st.done}/${st.totalSubs} subtemas dominados` : 'Sin subtemas'}
                            </span>
                            ${t.esquema_url ? `<span class="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">📄 PDF</span>` : ''}
                            ${t.video_url ? `<span class="text-[11px] text-indigo-700 dark:text-indigo-400 font-medium">🎥 Vídeo</span>` : ''}
                          </div>
                          <div class="mt-2 max-w-sm flex items-center gap-2">
                            <div class="flex-1 h-1.5 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                              <div class="h-full rounded-full transition-all" style="width:${st.pct}%; background:${esc(o.color || '#2563eb')}"></div>
                            </div>
                            <span class="text-[11px] font-bold text-slate-600 dark:text-slate-300 w-8 text-right">${st.pct}%</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button onclick="ui.temaSubStateFilter='all'; navigate('tema', { temaId: '${t.id}' })" class="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold">
                        Abrir ${st.totalSubs > 0 ? `(${st.totalSubs})` : ''}
                      </button>
                      <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o.id}', bloque: '${safeBloque}', temaId: '${t.id}' })" class="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold">
                        Test <span class="text-[10px] ${temaQCount > 0 ? 'text-blue-600 dark:text-blue-400 font-bold' : 'text-slate-400'}">(${temaQCount})</span>
                      </button>
                      ${ui.editMode ? `
                        <button onclick="moveTemaInBloque('${o.id}', '${safeBloque}', '${t.id}', -1)" ${idx === 0 ? 'disabled' : ''} class="p-1.5 rounded-lg bg-white/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-30 text-xs" title="Subir">↑</button>
                        <button onclick="moveTemaInBloque('${o.id}', '${safeBloque}', '${t.id}', 1)" ${idx === entries.length - 1 ? 'disabled' : ''} class="p-1.5 rounded-lg bg-white/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-30 text-xs" title="Bajar">↓</button>
                        <button onclick="openTemaModal('${o.id}', '${t.id}')" class="p-1.5 rounded-lg hover:bg-white/70 dark:hover:bg-slate-700 text-xs" title="Editar tema">✏️</button>
                        <button onclick="confirmDeleteTema('${t.id}')" class="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/40 text-xs" title="Borrar tema">🗑️</button>
                      ` : ''}
                    </div>
                  </div>

                  ${hasFilter && entry.matchingSubs.length > 0 ? `
                    <div class="mt-3 pt-2.5 border-t border-black/10 dark:border-white/10 pl-4 space-y-1.5">
                      ${entry.matchingSubs.map(sub => {
                        const sst = computeSubtemaStatus(sub);
                        const smeta = STATE_META[sst.estado] || STATE_META.sin_tocar;
                        return `
                          <div class="flex items-center justify-between gap-2 text-xs bg-white/70 dark:bg-slate-900/70 px-3 py-1.5 rounded-xl">
                            <span class="truncate font-medium">${esc(sub.titulo)}</span>
                            <div class="flex items-center gap-2 shrink-0">
                              <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${smeta.badge}">${smeta.label}</span>
                              <button onclick="navigate('estudiar', { temaId: '${t.id}', subtemaId: '${sub.id}' })" class="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-[11px] font-semibold">Estudiar</button>
                            </div>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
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

function openTemaModal(opoId, temaId = null) {
  const t = temaId ? db.temario_temas.find(x => x.id === temaId) : {};
  const existingBloques = [...new Set(getOpoTemas(opoId).map(x => x.bloque).filter(Boolean))];
  openModal(temaId ? 'Editar tema' : 'Añadir tema', `
    <form onsubmit="saveTemaForm(event, '${opoId}', '${temaId || ''}')" class="space-y-3">
      <div class="grid grid-cols-3 gap-3">
        <div class="col-span-2">
          <label class="block text-xs font-semibold mb-1">Bloque *</label>
          <input name="bloque" list="bloques-datalist" required value="${esc(t.bloque || existingBloques[0] || 'Bloque I')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          <datalist id="bloques-datalist">
            ${existingBloques.map(b => `<option value="${esc(b)}"></option>`).join('')}
          </datalist>
        </div>
        <div>
          <label class="block text-xs font-semibold mb-1">Nº Tema *</label>
          <input name="tema_num" required value="${esc(t.tema_num || String(getOpoTemas(opoId).length + 1))}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">Título / Epígrafe oficial *</label>
        <textarea name="titulo" required rows="4" placeholder="Ej. La Constitución Española de 1978: características, estructura..." class="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">${esc(t.titulo || '')}</textarea>
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
      </div>
    </form>
  `, 'max-w-lg');
}

async function saveTemaForm(e, opoId, temaId) {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const payload = {
    bloque: fd.bloque.trim() || 'General',
    tema_num: fd.tema_num.trim() || '1',
    titulo: fd.titulo.trim()
  };
  try {
    if (temaId) {
      await dbUpdate('temario_temas', temaId, payload);
      // Sincronizar bloque y tema_num en subtemas hijos
      const childSubs = getTemaSubtemas(temaId);
      for (const s of childSubs) {
        if (s.bloque !== payload.bloque || String(s.tema_num) !== payload.tema_num) {
          await dbUpdate('temario_subtemas', s.id, { bloque: payload.bloque, tema_num: payload.tema_num });
        }
      }
    } else {
      payload.oposicion_id = opoId;
      payload.estado_manual = 'sin_tocar';
      payload.orden = getOpoTemas(opoId).filter(x => (x.bloque || 'General') === payload.bloque).length + 1;
      await dbInsert('temario_temas', payload);
    }
    closeModal();
    showToast('Tema guardado', 'success');
    render();
  } catch (_) {}
}

function confirmDeleteTema(temaId) {
  confirmDialog('Borrar tema', 'Se eliminará este tema y todos los subtemas que contenga (tus leyes y artículos en la Biblioteca Central NO se borrarán).', async () => {
    await dbDelete('temario_temas', temaId);
    showToast('Tema eliminado', 'info');
    if (ui.view === 'tema') navigate('oposicion', { opoId: ui.currentOpoId });
    else render();
  });
}

function openImportTemarioModal(opoId) {
  openModal('Importar temario', `
    <div class="space-y-3">
      <div class="flex justify-between items-center gap-2">
        <p class="text-xs text-slate-500">4 columnas: <strong>Bloque</strong>, <strong>#</strong>, <strong>Titulo_Tema</strong>, <strong>Subtema</strong> (Subtema es opcional si el tema no se divide).</p>
        <button onclick="downloadExcelTemplate()" class="text-xs font-semibold text-blue-600 underline shrink-0">Plantilla Excel</button>
      </div>
      <input type="file" accept=".xlsx,.xls,.csv" onchange="handleExcelFileToTextarea(event, 'modal-import-ta')" class="block w-full text-xs" />
      <textarea id="modal-import-ta" rows="8" placeholder="Constitucional&#9;1&#9;La Constitución Española de 1978...&#9;Derechos fundamentales" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"></textarea>
      <div class="flex justify-end gap-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button onclick="runModalImport('${opoId}')" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Importar</button>
      </div>
    </div>
  `, 'max-w-2xl');
}

async function runModalImport(opoId) {
  await importTemarioFromText(opoId, document.getElementById('modal-import-ta').value);
  closeModal();
  render();
}

// ============================================================================
// VISTA 3: PÁGINA DEL TEMA (PDF GENERAL + VÍDEO GENERAL + SUBTEMAS)
// ============================================================================
function renderTemaDetail(container) {
  const t = db.temario_temas.find(x => x.id === ui.currentTemaId);
  if (!t) { navigate('oposicion', { opoId: ui.currentOpoId }); return; }
  const o = db.oposiciones.find(x => x.id === t.oposicion_id);

  const allSubs = getTemaSubtemas(t.id);
  const st = computeTemaStatus(t);
  const filteredSubs = ui.temaSubStateFilter === 'all'
    ? allSubs
    : allSubs.filter(s => computeSubtemaStatus(s).estado === ui.temaSubStateFilter);
  const temaQCount = typeof collectQuestionsForTema === 'function' ? collectQuestionsForTema(t.id).length : 0;
  const safeBloque = esc(t.bloque || 'General').replace(/'/g, "\\'");

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div class="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <button onclick="navigate('oposiciones')" class="hover:underline">Oposiciones</button>
        <span>›</span>
        <button onclick="navigate('oposicion', { opoId: '${o?.id || ''}' })" class="hover:underline">${esc(o?.nombre || '')}</button>
        <span>›</span>
        <span>${esc(t.bloque)} · Tema ${esc(t.tema_num)}</span>
      </div>
      <div class="flex items-center gap-2">
        <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o?.id || ''}', bloque: '${safeBloque}', temaId: '${t.id}' })"
          class="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
          Test de este tema (${temaQCount})
        </button>
        <button onclick="openTemaModal('${t.oposicion_id}', '${t.id}')" class="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">Editar tema</button>
      </div>
    </div>

    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 mb-5 shadow-xs">
      <h1 class="text-lg sm:text-2xl font-bold tracking-tight leading-snug">
        <span class="text-blue-600 dark:text-blue-400 mr-1">${esc(t.tema_num)}.</span>${esc(t.titulo || ('Tema ' + t.tema_num))}
      </h1>

      ${allSubs.length === 0 ? `
        <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
          <span class="text-xs font-semibold text-slate-500 mr-1">Estado del tema:</span>
          ${Object.entries(STATE_META).map(([k, v]) => `
            <button onclick="setTemaManualState('${t.id}', '${k}')" class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
              st.estado === k ? 'ring-2 ring-slate-900 dark:ring-white ' + v.cell : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
            }">${v.label}</button>
          `).join('')}
        </div>
      ` : `
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <div class="flex-1 max-w-md h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${st.pct}%; background:${esc(o?.color || '#2563eb')}"></div>
          </div>
          <span class="text-xs font-bold">${st.pct}%</span>
          <span class="text-xs text-slate-500">(${st.done}/${st.totalSubs} subtemas dominados)</span>
        </div>
      `}
    </div>

    <!-- Recursos generales del tema: PDF y Vídeo -->
    ${renderPdfBar({
      key: 'pdf:tema:' + t.id,
      url: t.esquema_url,
      label: 'Esquema Resumen (General)',
      onEditCall: `openMediaUrlModal('temario_temas', '${t.id}', 'esquema_url', 'Esquema Resumen del tema (PDF / Drive)')`
    })}

    ${renderVideoBar({
      key: 'vid:tema:' + t.id,
      url: t.video_url,
      label: 'Vídeo / Clase (General)',
      onEditCall: `openMediaUrlModal('temario_temas', '${t.id}', 'video_url', 'Vídeo del tema (YouTube o Google Drive)')`
    })}

    <!-- Cabecera de subtemas + filtro de estado + modo edición -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3 mt-6">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="font-bold text-base">Subtemas (${allSubs.length})</h2>
        ${allSubs.length > 0 ? renderStateFilterPills(ui.temaSubStateFilter, "ui.temaSubStateFilter='__VAL__'; render()") : ''}
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <label class="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-semibold text-slate-600 dark:text-slate-300">
          <span>Modo edición</span>
          <input type="checkbox" ${ui.editMode ? 'checked' : ''} onchange="ui.editMode=this.checked; render()" class="sr-only peer" />
          <div class="w-10 h-5 bg-slate-300 dark:bg-slate-700 peer-checked:bg-blue-600 rounded-full relative transition after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:w-4 after:h-4 after:rounded-full after:transition peer-checked:after:translate-x-5"></div>
        </label>
        <button onclick="openSubtemaModal('${t.oposicion_id}', '${t.id}')" class="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">+ Añadir subtema</button>
      </div>
    </div>

    ${allSubs.length === 0 ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-xs sm:text-sm text-slate-500">
        Este tema no tiene subtemas desglosados. Puedes estudiarlo directamente con el esquema y el vídeo generales de arriba, o pulsar <strong>+ Añadir subtema</strong> para dividirlo.
      </div>
    ` : filteredSubs.length === 0 ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-sm text-slate-500">
        No hay subtemas con ese estado.
      </div>
    ` : `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="text-[11px] uppercase tracking-wider text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                <th class="py-2.5 pl-5 pr-3">Subtema</th>
                <th class="py-2.5 px-3 w-36">Estado</th>
                <th class="py-2.5 pr-5 pl-3 w-48 text-right">Recursos</th>
                ${ui.editMode ? `<th class="py-2.5 pr-4 w-32 text-right">Orden / Edición</th>` : ''}
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200/60 dark:divide-slate-800 text-sm">
              ${filteredSubs.map(s => {
                const realIdx = allSubs.findIndex(x => x.id === s.id);
                const sst = computeSubtemaStatus(s);
                const smeta = STATE_META[sst.estado] || STATE_META.sin_tocar;
                const subQCount = typeof collectQuestionsForSubtemas === 'function' ? collectQuestionsForSubtemas([s.id]).length : 0;
                return `
                  <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                    <td class="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-slate-100 align-middle">
                      <div>${esc(s.titulo)}</div>
                      <div class="flex gap-2 mt-0.5 text-[11px] text-slate-400">
                        ${s.esquema_url ? `<span class="text-emerald-600 dark:text-emerald-400">📄 PDF</span>` : ''}
                        ${s.video_url ? `<span class="text-indigo-600 dark:text-indigo-400">🎥 Vídeo</span>` : ''}
                      </div>
                    </td>
                    <td class="py-3 px-3 align-middle">
                      ${sst.auto ? `
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${smeta.badge}">
                          ${smeta.label} <span class="opacity-75">(${sst.done}/${sst.total})</span>
                        </span>
                      ` : `
                        <button onclick="cycleSubtemaManualState('${s.id}', '${sst.estado}')" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition hover:opacity-80 ${smeta.badge}" title="Clic para cambiar estado">
                          ${smeta.label}
                        </button>
                      `}
                    </td>
                    <td class="py-3 pr-5 pl-3 text-right align-middle whitespace-nowrap">
                      <button onclick="navigate('estudiar', { temaId: '${t.id}', subtemaId: '${s.id}' })" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold mr-1.5">
                        <span>Estudiar</span>
                        ${sst.total > 0 ? `<span class="px-1.5 rounded-md bg-white/20 text-[10px]">${sst.total}</span>` : ''}
                      </button>
                      <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${t.oposicion_id}', bloque: '${safeBloque}', temaId: '${t.id}', subtemaId: '${s.id}' })" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold">
                        <span>Test</span>
                        <span class="text-[10px] ${subQCount > 0 ? 'text-blue-600 dark:text-blue-400 font-bold' : 'text-slate-400'}">(${subQCount})</span>
                      </button>
                    </td>
                    ${ui.editMode ? `
                      <td class="py-3 pr-4 text-right align-middle whitespace-nowrap">
                        <button onclick="moveSubtemaInTema('${t.id}', '${s.id}', -1)" ${realIdx === 0 ? 'disabled' : ''} class="p-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-30 text-xs" title="Subir">↑</button>
                        <button onclick="moveSubtemaInTema('${t.id}', '${s.id}', 1)" ${realIdx === allSubs.length - 1 ? 'disabled' : ''} class="p-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-30 text-xs mr-1" title="Bajar">↓</button>
                        <button onclick="openSubtemaModal('${t.oposicion_id}', '${t.id}', '${s.id}')" class="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-xs" title="Editar">✏️</button>
                        <button onclick="confirmDeleteSubtema('${s.id}')" class="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/40 text-xs" title="Borrar">🗑️</button>
                      </td>
                    ` : ''}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `}
  `;
}

async function setTemaManualState(temaId, estado) {
  try {
    await dbUpdate('temario_temas', temaId, { estado_manual: estado });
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

function openSubtemaModal(opoId, temaId, subId = null) {
  const s = subId ? db.temario_subtemas.find(x => x.id === subId) : {};
  const t = db.temario_temas.find(x => x.id === (s.tema_id || temaId));
  openModal(subId ? 'Editar subtema' : 'Añadir subtema', `
    <form onsubmit="saveSubtemaForm(event, '${opoId}', '${t?.id || temaId}', '${subId || ''}')" class="space-y-3">
      <div>
        <label class="block text-xs font-semibold mb-1">Título del subtema *</label>
        <input name="titulo" required value="${esc(s.titulo || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
      </div>
    </form>
  `, 'max-w-lg');
}

async function saveSubtemaForm(e, opoId, temaId, subId) {
  e.preventDefault();
  const titulo = new FormData(e.target).get('titulo').trim();
  const t = db.temario_temas.find(x => x.id === temaId);
  try {
    if (subId) {
      await dbUpdate('temario_subtemas', subId, { titulo });
    } else {
      await dbInsert('temario_subtemas', {
        oposicion_id: opoId,
        tema_id: temaId,
        bloque: t?.bloque || 'General',
        tema_num: t?.tema_num || '1',
        titulo,
        estado_manual: 'sin_tocar',
        orden: getTemaSubtemas(temaId).length + 1
      });
    }
    closeModal();
    render();
  } catch (_) {}
}

function confirmDeleteSubtema(subId) {
  confirmDialog('Borrar subtema', '¿Eliminar este subtema del tema?', async () => {
    await dbDelete('temario_subtemas', subId);
    render();
  });
}

function openMediaUrlModal(table, id, field, title) {
  const row = db[table].find(x => x.id === id);
  const currentUrl = row?.[field] || '';
  const isVideo = field === 'video_url';
  openModal(title, `
    <form onsubmit="saveMediaUrl(event, '${table}', '${id}', '${field}')" class="space-y-4">
      <p class="text-xs text-slate-500">
        ${isVideo
          ? 'Pega un enlace de <strong>YouTube</strong> o de <strong>Google Drive</strong> (en modo "Cualquier persona con el enlace").'
          : 'Pega un enlace de <strong>Google Drive</strong> (en modo "Cualquier persona con el enlace") o un enlace directo a PDF.'}
      </p>
      <input id="media-url-input" type="url" value="${esc(currentUrl)}" placeholder="${isVideo ? 'https://www.youtube.com/watch?v=... o Drive' : 'https://drive.google.com/file/d/.../view'}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      <div class="flex items-center justify-between gap-2">
        ${currentUrl ? `<button type="button" onclick="clearMediaUrl('${table}', '${id}', '${field}')" class="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-100">Borrar enlace</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
        </div>
      </div>
    </form>
  `, 'max-w-md');
}

async function saveMediaUrl(e, table, id, field) {
  e.preventDefault();
  try {
    const url = document.getElementById('media-url-input').value.trim();
    await dbUpdate(table, id, { [field]: url });
    closeModal();
    showToast(url ? 'Enlace guardado' : 'Enlace borrado', 'success');
    render();
  } catch (_) {}
}

async function clearMediaUrl(table, id, field) {
  try {
    await dbUpdate(table, id, { [field]: '' });
    ui.expandedMediaKey = null;
    closeModal();
    showToast('Enlace borrado', 'success');
    render();
  } catch (_) {}
}

// ============================================================================
// VISTA 4: PANTALLA "ESTUDIAR" DEL SUBTEMA (PDF + VÍDEO + LEYES Y ARTÍCULOS)
// ============================================================================
function renderEstudiarView(container) {
  const s = db.temario_subtemas.find(x => x.id === ui.currentSubtemaId);
  if (!s) { navigate('oposiciones'); return; }
  const t = s.tema_id ? db.temario_temas.find(x => x.id === s.tema_id) : null;
  const o = db.oposiciones.find(x => x.id === s.oposicion_id);

  const linkedArts = getSubtemaArticles(s.id);
  const st = computeSubtemaStatus(s);
  const subQCount = typeof collectQuestionsForSubtemas === 'function' ? collectQuestionsForSubtemas([s.id]).length : 0;
  ui.articleNavContext = linkedArts.map(a => a.id);

  const byLey = new Map();
  linkedArts.forEach(a => {
    if (!byLey.has(a.ley_id)) byLey.set(a.ley_id, []);
    byLey.get(a.ley_id).push(a);
  });

  const safeBloque = esc(s.bloque || t?.bloque || 'General').replace(/'/g, "\\'");

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div class="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <button onclick="navigate('oposiciones')" class="hover:underline">Oposiciones</button>
        <span>›</span>
        <button onclick="navigate('oposicion', { opoId: '${o?.id || ''}' })" class="hover:underline">${esc(o?.nombre || '')}</button>
        ${t ? `
          <span>›</span>
          <button onclick="navigate('tema', { temaId: '${t.id}' })" class="hover:underline">Tema ${esc(t.tema_num)}</button>
        ` : ''}
      </div>
      <button onclick="goToTestWithScope({ scopeType: 'oposicion', opoId: '${o?.id || ''}', bloque: '${safeBloque}', temaId: '${t?.id || ''}', subtemaId: '${s.id}' })"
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

    ${!linkedArts.length ? `
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <span class="text-xs font-semibold text-slate-500">Estado manual:</span>
        ${Object.entries(STATE_META).map(([k, v]) => `
          <button onclick="dbUpdate('temario_subtemas','${s.id}',{estado_manual:'${k}'}).then(render)" class="px-2.5 py-1 rounded-xl text-xs font-semibold border transition ${
            st.estado === k ? 'ring-2 ring-slate-900 dark:ring-white ' + v.cell : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
          }">${v.label}</button>
        `).join('')}
      </div>
    ` : ''}

    ${renderPdfBar({
      key: 'pdf:sub:' + s.id,
      url: s.esquema_url,
      label: 'Esquema Resumen',
      onEditCall: `openMediaUrlModal('temario_subtemas', '${s.id}', 'esquema_url', 'Esquema Resumen del subtema (PDF / Drive)')`
    })}

    ${renderVideoBar({
      key: 'vid:sub:' + s.id,
      url: s.video_url,
      label: 'Vídeo / Clase',
      onEditCall: `openMediaUrlModal('temario_subtemas', '${s.id}', 'video_url', 'Vídeo del subtema (YouTube o Google Drive)')`
    })}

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
              <span class="px-3.5 py-1.5 rounded-xl font-bold text-sm shadow-xs" style="${getLeyBadgeStyle(ley)}">${esc(ley.nombre_corto || ley.nombre)}</span>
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
          ${typeof renderGroupedEstudiarArticles === 'function' ? renderGroupedEstudiarArticles(leyId, arts, s.id, isUnlink) : ''}
        </div>
      `;
    }).join('')}
  `;
}

// ============================================================================
// VISTA 5: COMPARADOR DE TEMARIOS (+ TABLA RESUMEN: SUELDO, RATIO, TEMAS, FECHA)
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
    <div class="mb-3">
      <button onclick="navigate('oposiciones')" class="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white">← Volver a Oposiciones</button>
    </div>

    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Comparador de Oposiciones</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">Datos clave y temario común en paralelo</p>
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
      <input type="search" value="${esc(ui.compareSearch)}" oninput="ui.compareSearch=this.value; render()" placeholder="Filtrar temarios..." class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:w-64" />
    </div>

    <!-- Tabla resumen comparativa -->
    ${selected.length >= 2 ? `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs mb-5">
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr class="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
                <th class="py-3 px-4 text-slate-400 uppercase text-[11px] font-bold w-44">Dato</th>
                ${selected.map(o => `<th class="py-3 px-4 font-bold">${esc(o.icono || '📚')} ${esc(o.nombre)}</th>`).join('')}
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
              <tr>
                <td class="py-2.5 px-4 text-slate-500 font-semibold">Sueldo medio</td>
                ${selected.map(o => `<td class="py-2.5 px-4 font-semibold">${esc(o.salario || '—')}</td>`).join('')}
              </tr>
              <tr>
                <td class="py-2.5 px-4 text-slate-500 font-semibold">Ratio opositores</td>
                ${selected.map(o => {
                  const r = calcRatio(o);
                  return `<td class="py-2.5 px-4 font-semibold">${r ? `${esc(r.label)} <span class="text-[11px] font-normal text-slate-400">(${esc(r.detail)})</span>` : '—'}</td>`;
                }).join('')}
              </tr>
              <tr>
                <td class="py-2.5 px-4 text-slate-500 font-semibold">Número de temas</td>
                ${selected.map(o => `<td class="py-2.5 px-4 font-semibold">${getOpoTemas(o.id).length} temas</td>`).join('')}
              </tr>
              <tr>
                <td class="py-2.5 px-4 text-slate-500 font-semibold">Última fecha examen</td>
                ${selected.map(o => `<td class="py-2.5 px-4 font-semibold">${esc(o.ultimas_fechas || '—')}</td>`).join('')}
              </tr>
              <tr>
                <td class="py-2.5 px-4 text-slate-500 font-semibold">Plazas / Estado</td>
                ${selected.map(o => `<td class="py-2.5 px-4">${esc(o.plazas || '—')}${o.estado_convocatoria ? ` · <span class="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 text-[11px] font-semibold">${esc(o.estado_convocatoria)}</span>` : ''}</td>`).join('')}
              </tr>
            </tbody>
          </table>
        </div>
      </div>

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
// VISTA 6: NOTAS (LINKS DE INTERÉS + CUADRO DE NOTAS/TAREAS CON ENLACES)
// ============================================================================
function renderNotasView(container) {
  const links = [...db.panel_links].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  const notaRow = db.panel_notas.find(n => n.clave === 'principal') || db.panel_notas[0] || { contenido: '' };

  container.innerHTML = `
    <div class="mb-6">
      <h1 class="text-2xl font-bold tracking-tight">Notas y Enlaces</h1>
      <p class="text-sm text-slate-500 dark:text-slate-400">Accesos directos a webs clave y tu bloc de tareas pendientes</p>
    </div>

    <!-- Links de interés -->
    <div class="mb-6">
      <div class="flex items-center justify-between mb-3">
        <h2 class="font-bold text-base">Links de interés</h2>
        <button onclick="openPanelLinkModal()" class="px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">+ Añadir enlace</button>
      </div>

      ${links.length === 0 ? `
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 text-center text-xs sm:text-sm text-slate-500">
          Todavía no tienes enlaces guardados (BOCM, BOE, OpositaTest, Sede Electrónica...).
        </div>
      ` : `
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          ${links.map(lk => {
            let host = '';
            try { host = new URL(lk.url).hostname.replace(/^www\./, ''); } catch (_) {}
            return `
              <div class="group relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 hover:shadow-md hover:border-blue-400 dark:hover:border-blue-600 transition">
                <a href="${esc(lk.url)}" target="_blank" rel="noopener noreferrer" class="flex items-center gap-3 min-w-0 pr-10">
                  <span class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-lg shrink-0">${esc(lk.icono || '🔗')}</span>
                  <div class="min-w-0">
                    <div class="font-semibold text-sm truncate group-hover:text-blue-600 dark:group-hover:text-blue-400">${esc(lk.titulo)}</div>
                    <div class="text-[11px] text-slate-400 truncate">${esc(host || lk.url)}</div>
                  </div>
                </a>
                <div class="absolute top-2.5 right-2.5 flex items-center gap-0.5 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition">
                  <button onclick="openPanelLinkModal('${lk.id}')" class="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs" title="Editar">✏️</button>
                  <button onclick="deletePanelLink('${lk.id}')" class="p-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs text-rose-600" title="Borrar">×</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>

    <!-- Cuadro de tareas / notas con enlaces clicables -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
      <div class="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <div>
          <h2 class="font-bold text-base">Tareas y notas rápidas</h2>
          <p class="text-[11px] text-slate-400">Los enlaces (https://...) se abren automáticamente al hacer clic en modo lectura</p>
        </div>
        <div class="flex items-center gap-2">
          ${ui.notasEditing ? `
            <button onclick="ui.notasEditing=false; render()" class="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">Cancelar</button>
            <button onclick="savePanelNotas()" class="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold">Guardar</button>
          ` : `
            <button onclick="ui.notasEditing=true; render()" class="px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold">Editar</button>
          `}
        </div>
      </div>
      <div class="p-5">
        ${ui.notasEditing ? `
          <textarea id="panel-notas-ta" rows="12" placeholder="- Repasar plazos Ley 39/2015&#10;- Revisar convocatoria: https://www.bocm.es" class="w-full p-3.5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 text-sm leading-relaxed focus:ring-2 focus:ring-blue-500 outline-none">${esc(notaRow.contenido || '')}</textarea>
          <div class="text-[11px] text-slate-400 mt-2">Atajo: Cmd/Ctrl + S para guardar.</div>
        ` : `
          <div class="text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-slate-200 min-h-[160px]">
            ${notaRow.contenido ? linkifyText(notaRow.contenido) : '<span class="text-slate-400 italic">Sin notas ni tareas todavía. Pulsa "Editar" para escribir.</span>'}
          </div>
        `}
      </div>
    </div>
  `;
}

function openPanelLinkModal(linkId = null) {
  const lk = linkId ? db.panel_links.find(x => x.id === linkId) : {};
  openModal(linkId ? 'Editar enlace' : 'Añadir enlace de interés', `
    <form onsubmit="savePanelLink(event, '${linkId || ''}')" class="space-y-3">
      <div class="grid grid-cols-4 gap-3">
        <div class="col-span-3">
          <label class="block text-xs font-semibold mb-1">Nombre *</label>
          <input name="titulo" required value="${esc(lk.titulo || '')}" placeholder="Ej. BOCM, OpositaTest..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-semibold mb-1">Icono</label>
          <input name="icono" value="${esc(lk.icono || '🔗')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-center" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold mb-1">URL *</label>
        <input name="url" type="url" required value="${esc(lk.url || '')}" placeholder="https://..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold">Guardar</button>
      </div>
    </form>
  `, 'max-w-md');
}

async function savePanelLink(e, linkId) {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const payload = {
    titulo: fd.titulo.trim(),
    url: fd.url.trim(),
    icono: fd.icono.trim() || '🔗'
  };
  try {
    if (linkId) await dbUpdate('panel_links', linkId, payload);
    else await dbInsert('panel_links', { ...payload, orden: db.panel_links.length + 1 });
    closeModal();
    showToast('Enlace guardado', 'success');
    render();
  } catch (_) {}
}

function deletePanelLink(linkId) {
  confirmDialog('Borrar enlace', '¿Eliminar este acceso directo?', async () => {
    await dbDelete('panel_links', linkId);
    render();
  });
}

async function savePanelNotas() {
  const ta = document.getElementById('panel-notas-ta');
  if (!ta) return;
  const contenido = ta.value;
  const existing = db.panel_notas.find(n => n.clave === 'principal') || db.panel_notas[0];
  try {
    if (existing) {
      await dbUpdate('panel_notas', existing.id, { contenido, updated_at: new Date().toISOString() });
    } else {
      await dbInsert('panel_notas', { clave: 'principal', contenido });
    }
    ui.notasEditing = false;
    showToast('Notas guardadas', 'success');
    render();
  } catch (_) {}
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