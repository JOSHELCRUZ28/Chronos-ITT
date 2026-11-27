
const LOCAL_IP = '172.16.3.195'; // IP local del servidor
const API_URL = `http://${LOCAL_IP}:8000/api`;
const TOLERANCIA_MIN = 10;

/* ---------- Capa de Red (Conexión Real a la API) ---------- */
async function request(path, method, body) {
  const token = sessionStorage.getItem('token');
  const res = await fetch(API_URL + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.detail || errData.mensaje || 'Error del servidor');
  }
  return res.json();
}

const api = {
  // Autenticación
  login: (usuario, password) => request('/auth/login', 'POST', { usuario, password }),

  // Materias y sesiones
  getMaterias: () => request('/materias', 'GET'),
  crearMateria: datos => request('/materias', 'POST', datos),
  eliminarMateria: materiaId => request(`/materias/${materiaId}`, 'DELETE'),
  unirseMateria: datos => request('/materias/unirse', 'POST', datos),
  getAlumnosMateria: materiaId => request(`/materias/${materiaId}/alumnos`, 'GET'),
  removerAlumnoMateria: (materiaId, alumnoId) => request(`/materias/${materiaId}/alumnos/${alumnoId}`, 'DELETE'),
  getSesionActivaDocente: docenteId => request(`/docente/${docenteId}/sesion-activa`, 'GET'),
  getAsistenciasSesion: sesionId => request(`/sesiones/${sesionId}/asistencias`, 'GET'),
  getHistorialSesionesDocente: docenteId => request(`/docente/historial-sesiones/${docenteId}`, 'GET'),
  eliminarHistorialSesionesDocente: docenteId => request(`/docente/historial-sesiones/${docenteId}`, 'DELETE'),
  eliminarSesionHistorial: (docenteId, sesionId) =>
    request(`/docente/historial-sesiones/${docenteId}/${sesionId}`, 'DELETE'),
  getAlumnosSesion: sesionId => request(`/sesion/${sesionId}/alumnos`, 'GET'),
  cerrarSesion: sesionId => request(`/sesiones/${sesionId}/cerrar`, 'PUT'),
  iniciarSesion: (materiaId, unidadId) => request('/sesiones', 'POST', {
    materiaId,
    ...(unidadId == null ? {} : { unidadId }),
  }),

  // Asistencias
  registrarAsistencia: (sesionId, token, materiaId) =>
    request('/asistencia/registrar', 'POST', { sesionId, token, materiaId }),
  getHistorialMateriaAlumno: (materiaId, unidadId) =>
    request(
      `/materias/${materiaId}/historial-alumno${unidadId == null ? '' : `?unidad_id=${encodeURIComponent(unidadId)}`}`,
      'GET'
    ),
  darDeBajaMateriaAlumno: materiaId =>
    request(`/materias/${materiaId}/inscripcion`, 'DELETE'),

  // Alumno y reportes
  getHistorialAlumno: alumnoId => request(`/alumnos/${alumnoId}/historial`, 'GET'),
  getAlertasRiesgo: docenteId => request(`/docente/${docenteId}/alertas-riesgo`, 'GET'),

  // Módulo Admin: Alta de usuarios en BD
  crearUsuario: datosUsuario => request('/admin/crear-usuario', 'POST', datosUsuario),
  getUsuarios: rol => request(`/admin/usuarios${rol ? `?rol=${encodeURIComponent(rol)}` : ''}`, 'GET'),
  getUsuario: id => request(`/admin/usuarios/${id}`, 'GET'),
  actualizarUsuario: (id, datosUsuario) => request(`/admin/usuarios/${id}`, 'PUT', datosUsuario),
  eliminarUsuario: id => request(`/admin/usuarios/${id}`, 'DELETE'),
};

/* ---------- Utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getUser = () => normalizeSessionUser(JSON.parse(sessionStorage.getItem('user') || 'null'));
const badge = e => `<span class="badge b-${e.toLowerCase()}">${esc(e)}</span>`;
const fmtDT = iso => new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

function unidadesDeMateria(materia) {
  return (Array.isArray(materia?.unidades) ? [...materia.unidades] : [])
    .sort((a, b) => Number(a.numero) - Number(b.numero));
}

function etiquetaUnidad(unidad) {
  const numero = Number(unidad.numero);
  const base = `Unidad ${numero}`;
  const nombre = String(unidad.nombre ?? '').trim();
  return nombre && nombre.toLocaleLowerCase('es-MX') !== base.toLocaleLowerCase('es-MX')
    ? `${base} - ${nombre}`
    : base;
}

function unidadInicial(unidades) {
  return unidades.find(unidad => Number(unidad.numero) === 1) || unidades[0] || null;
}

function setTheme(isDark) {
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  const toggle = $('#themeToggle');
  if (toggle) {
    toggle.setAttribute('aria-pressed', String(isDark));
    toggle.setAttribute('aria-label', isDark ? 'Activar modo claro' : 'Activar modo oscuro');
  }
  localStorage.setItem('chronos-theme', isDark ? 'dark' : 'light');
}

function filterRows(inputId, tbodyId) {
  const input = $(`#${inputId}`);
  const tbody = $(`#${tbodyId}`);
  if (!input || !tbody) return;
  const term = input.value.trim().toLocaleLowerCase('es-MX');
  tbody.querySelectorAll('tr:not(.empty-row)').forEach(row => {
    if (row.querySelector('.empty')) return;
    const text = [...row.cells]
      .filter(cell => !cell.classList.contains('student-actions-cell'))
      .map(cell => cell.textContent)
      .join(' ')
      .toLocaleLowerCase('es-MX');
    row.hidden = !text.includes(term);
  });
}

function csvCell(value) {
  const text = String(value ?? '');
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

function downloadCsv(filename, headers, rows) {
  const content = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toast(msg) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.id);
  toast.id = setTimeout(() => t.classList.remove('show'), 2500);
}

/* ---------- Login ---------- */
function initLogin() {
  if (getUser()) return (location.href = 'dashboard.html');
  const f = $('#loginForm'), err = $('#loginError');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    err.textContent = '';
    const u = f.usuario.value.trim(), p = f.password.value;
    if (u.length < 3 || p.length < 4) return (err.textContent = 'Usuario mínimo 3 caracteres y contraseña de 4.');

    try {
      const r = await api.login(u, p);
      sessionStorage.setItem('token', r.token);
      sessionStorage.setItem('user', JSON.stringify(normalizeSessionUser(r.usuario)));
      location.href = 'dashboard.html';
    } catch (x) {
      err.textContent = x.message;
    }
  });
}

/* ---------- Dashboard ---------- */
const VIEWS = {
  docente: [['clase', 'Clase activa'], ['alertas', 'Alertas de Faltas'], ['historial-sesiones', 'Historial de Clases']],
  alumno: [['mis-clases', 'Mis clases'], ['historial', 'Mi historial']],
  admin: [['usuarios', 'Alta de Usuarios'], ['lista-usuarios', 'Usuarios'], ['resumen', 'Resumen clases']],
};

const TAB_ICONS = {
  clase: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="2.5" cy="6" r=".5"/><circle cx="2.5" cy="12" r=".5"/><circle cx="2.5" cy="18" r=".5"/></svg>',
  alertas: '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>',
  'historial-sesiones': '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5m4-1v5l3 2"/></svg>',
  'mis-clases': '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 5.5v13A2.5 2.5 0 0 1 6.5 16H20"/></svg>',
  historial: '<svg viewBox="0 0 24 24"><path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-7"/></svg>',
  usuarios: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-13a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 4"/></svg>',
  'lista-usuarios': '<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="3"/><path d="M2 20v-1a6 6 0 0 1 12 0v1m4-12h4m-4 5h4m-4 5h4"/></svg>',
  resumen: '<svg viewBox="0 0 24 24"><path d="M4 19V5m0 14h16M8 16v-4m5 4V7m5 9v-6"/></svg>',
};

const state = {
  user: null, rol: 'alumno', materias: [], materiasError: null, alertasRiesgo: [], alertasRiesgoError: null, sesionActiva: null, mostrarSesionActiva: false, poll: null,
  materiaSeleccionadaId: null,
  materiaAlumnoSeleccionadaId: null,
  scanMateriaId: null,
  html5Qr: null, scanPromise: null, scanProcessing: false,
  historialSesiones: [],
};

function normalizeRole(rol) {
  const normalized = String(rol ?? '').trim().toLowerCase();
  if (['admin', 'administrador', 'administrator'].includes(normalized)) return 'admin';
  if (['docente', 'profesor', 'teacher'].includes(normalized)) return 'docente';
  if (['alumno', 'estudiante', 'student'].includes(normalized)) return 'alumno';
  return null;
}

function normalizeSessionUser(user) {
  if (!user || typeof user !== 'object') return null;
  const rol = normalizeRole(user.rol ?? user.role);
  const docenteId = user.docente_id ?? user.docenteId ?? null;
  const alumnoId = user.alumno_id ?? user.alumnoId ?? null;
  const adminId = user.admin_id ?? user.adminId ?? null;
  const entityId = user.id ?? docenteId ?? alumnoId ?? adminId;
  return {
    ...user,
    id: entityId,
    usuarioId: user.usuario_id ?? user.usuarioId ?? user.id,
    identificador: user.identificador ?? '',
    rol,
    nombre: user.nombre_completo ?? user.nombre ?? '',
    nombre_completo: user.nombre_completo ?? user.nombre ?? '',
    docenteId,
    alumnoId,
    adminId,
  };
}

function guardarSesionActiva(sesion) {
  localStorage.setItem('sesion_activa_id', String(sesion.id));
  localStorage.setItem('clase_activa', JSON.stringify({
    sesionId: sesion.id,
    materiaId: sesion.materiaId,
    docenteId: state.user.docenteId,
  }));
}

function tieneSesionActivaPersistida(docenteId) {
  const sesionId = localStorage.getItem('sesion_activa_id');
  const claseActiva = localStorage.getItem('clase_activa');
  if (!sesionId && !claseActiva) return false;
  if (!claseActiva) return Boolean(sesionId);

  try {
    const sesion = JSON.parse(claseActiva);
    if (sesion.docenteId && Number(sesion.docenteId) !== Number(docenteId)) return false;
    return Boolean(sesion.sesionId || sesionId);
  } catch {
    return Boolean(sesionId);
  }
}

function limpiarSesionActivaPersistida() {
  localStorage.removeItem('sesion_activa_id');
  localStorage.removeItem('clase_activa');
}

function showRoleError(role) {
  $('#tabs')?.replaceChildren();
  document.querySelectorAll('.view').forEach(view => (view.hidden = true));

  const main = $('main.container');
  if (!main) return;

  const notice = document.createElement('section');
  notice.className = 'card';
  notice.setAttribute('role', 'alert');

  const heading = document.createElement('h1');
  heading.textContent = 'No se pudo determinar tu tipo de usuario';
  const message = document.createElement('p');
  message.textContent = `El login devolvió el rol "${role || 'vacío'}". Revisa que la respuesta de /api/auth/login incluya rol: "admin", "administrador", "docente" o "alumno".`;
  notice.append(heading, message);
  main.prepend(notice);
}

async function initDashboard() {
  setTheme(localStorage.getItem('chronos-theme') === 'dark');
  state.user = getUser();
  if (!state.user) return (location.href = 'index.html');
  const userRole = state.user.rol ?? state.user.role;
  state.rol = normalizeRole(userRole);
  if (!state.rol) {
    showRoleError(userRole);
    return;
  }

  setDefaultMateriaTimes();

  if ($('#userName')) $('#userName').textContent = state.user.nombre;
  if ($('#userRoleLabel')) {
    $('#userRoleLabel').textContent = { docente: 'Docente', alumno: 'Alumno', admin: 'Administrador' }[state.rol];
  }
  if ($('#roleSwitch')) $('#roleSwitch').value = state.rol;

  $('#logoutBtn')?.addEventListener('click', () => {
    clearInterval(state.poll);
    sessionStorage.clear();
    location.href = 'index.html';
  });
  $('#themeToggle')?.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme !== 'dark');
  });
  $('#notificationsBell')?.addEventListener('click', () => showView('alertas'));
  document.addEventListener('click', event => {
    if (event.target instanceof Element
      && !event.target.closest('.session-menu')
      && !event.target.closest('[data-toggle-session-menu]')) {
      cerrarMenusHistorial();
    }
  });
  window.addEventListener('scroll', event => {
    if (!(event.target instanceof Element) || !event.target.closest('.session-menu')) {
      cerrarMenusHistorial();
    }
  }, true);
  window.addEventListener('resize', cerrarMenusHistorial);

  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  // Eventos Docente
  $('#materiasGrid')?.addEventListener('click', onSeleccionarMateria);
  $('#materiasGrid')?.addEventListener('keydown', onSeleccionarMateriaConTeclado);
  $('#materiaDetalle')?.addEventListener('click', event => {
    if (event.target.closest('#volverDetalleMateria')) volverAMaterias();
    else if (event.target.closest('[data-eliminar-materia]')) onEliminarMateria(event);
    else if (event.target.closest('[data-iniciar-materia]')) onIniciarSesion(event);
    else if (event.target.closest('[data-copy-code]')) onCopiarCodigoMateria(event);
    else if (event.target.closest('[data-ver-alumnos]')) onVerAlumnosMateria(event);
  });
  $('#alumnosSesionTabla')?.addEventListener('click', onAccionAlumnoMateria);
  $('#abrirCrearMateria')?.addEventListener('click', () => {
    setDefaultMateriaTimes();
    $('#crearMateriaDialog')?.showModal();
  });
  $('#crearMateriaForm')?.addEventListener('submit', onCrearMateria);
  $('#materiaPorUnidades')?.addEventListener('change', renderUnidadesMateriaForm);
  $('#numeroUnidades')?.addEventListener('input', renderUnidadesMateriaForm);
  $('#abrirUnirseMateria')?.addEventListener('click', () => $('#unirseMateriaDialog')?.showModal());
  $('#unirseMateriaForm')?.addEventListener('submit', onUnirseMateria);
  [
    ['filtroAlumnosEnVivo', 'listaEnVivo'],
    ['filtroHistorialSesiones', 'historialSesionesTabla'],
    ['filtroAlumnosSesion', 'alumnosSesionTabla'],
  ].forEach(([inputId, tableId]) =>
    $(`#${inputId}`)?.addEventListener('input', () => filterRows(inputId, tableId))
  );
  $('#volverMateriasSesion')?.addEventListener('click', () => {
    state.mostrarSesionActiva = false;
    state.materiaSeleccionadaId = null;
    renderClase();
  });
  $('#mostrarSesionActiva')?.addEventListener('click', () => {
    state.mostrarSesionActiva = true;
    renderClase();
  });
  $('#cerrarSesion')?.addEventListener('click', onCerrarSesion);
  $('#historialSesionesTabla')?.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.matches('[data-toggle-session-menu]')) {
      const menu = button.nextElementSibling;
      const isOpen = !menu.hidden;
      cerrarMenusHistorial();
      menu.hidden = isOpen;
      button.setAttribute('aria-expanded', String(!isOpen));
      if (!isOpen) posicionarMenuHistorial(button, menu);
      return;
    }
    if (button.matches('[data-view-sesion]')) {
      cerrarMenusHistorial();
      verAlumnosSesion(button.dataset.viewSesion);
    }
    else if (button.matches('[data-export-sesion]')) {
      cerrarMenusHistorial();
      exportarSesion(button.dataset.exportSesion);
    } else if (button.matches('[data-export-pdf-sesion]')) {
      cerrarMenusHistorial();
      exportarSesionPdf(button.dataset.exportPdfSesion);
    } else if (button.matches('[data-delete-session]')) {
      cerrarMenusHistorial();
      onEliminarSesion(button.dataset.deleteSession, button);
    }
  });
  $('#limpiarHistorialSesiones')?.addEventListener('click', onLimpiarHistorialSesiones);

  // Eventos Alumno
  $('#clasesAlumnoGrid')?.addEventListener('click', onSeleccionarMateriaAlumno);
  $('#clasesAlumnoGrid')?.addEventListener('keydown', onSeleccionarMateriaAlumnoConTeclado);
  $('#alumnoMateriaDetalle')?.addEventListener('click', async event => {
    if (event.target.closest('#volverDetalleMateriaAlumno')) {
      await closeQRModal();
      state.materiaAlumnoSeleccionadaId = null;
      renderMisClases();
    } else if (event.target.closest('[data-iniciar-escaneo-materia]')) {
      state.scanMateriaId = Number(event.target.closest('[data-iniciar-escaneo-materia]').dataset.iniciarEscaneoMateria);
      $('#modal-qr').classList.remove('hidden');
      $('#escanerBox').hidden = false;
      $('#confirmBox').hidden = true;
      await startScan(state.scanMateriaId);
    } else if (event.target.closest('[data-dar-baja-materia]')) {
      await onDarBajaMateriaAlumno(event);
    } else if (event.target.closest('[data-cerrar-modal-qr]')) {
      await closeQRModal();
    } else if (event.target.id === 'modal-qr') {
      await closeQRModal();
    } else if (event.target.closest('#startScan')) {
      await startScan(state.scanMateriaId);
    } else if (event.target.closest('#stopScan')) {
      await closeQRModal();
    } else if (event.target.closest('#confirmOk')) {
      $('#confirmBox').hidden = true;
      $('#escanerBox').hidden = false;
      await startScan(state.scanMateriaId);
    }
  });
  $('#alumnoMateriaDetalle')?.addEventListener('change', event => {
    if (!event.target.matches('#filtroUnidadHistorialAlumno')) return;
    cargarDetalleMateriaAlumno(
      state.materiaAlumnoSeleccionadaId,
      Number(event.target.value)
    );
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('#modal-qr')?.classList.contains('hidden')) {
      closeQRModal();
    }
  });

  // Eventos Admin
  $('#crearUsuarioForm')?.addEventListener('submit', onCrearUsuario);
  $('#usuarioRol')?.addEventListener('change', toggleCarreraField);
  toggleCarreraField();
  $('#filtroRolUsuarios')?.addEventListener('change', renderListaUsuarios);
  $('#usuariosTabla')?.addEventListener('click', onEditarUsuario);
  $('#editarUsuarioForm')?.addEventListener('submit', onGuardarUsuarioEditado);
  $('#editarUsuarioRol')?.addEventListener('change', toggleEditarUsuarioFields);
  $('#borrarUsuarioBtn')?.addEventListener('click', onBorrarUsuarioDesdeDialog);

  $('#roleSwitch')?.addEventListener('change', e => {
    const rol = normalizeRole(e.target.value);
    if (rol) setRole(rol);
  });

  // Show the selected dashboard immediately while class data loads.
  setRole(state.rol);

  if (state.rol === 'docente' || state.rol === 'alumno') {
    try {
      state.materias = await api.getMaterias();
      if (!Array.isArray(state.materias)) throw new Error('La API devolvió un catálogo de materias inválido');
      state.materiasError = null;
    } catch (err) {
      state.materias = [];
      state.materiasError = err.message;
      toast(`No se pudieron cargar las materias: ${err.message}`);
    }
  }

  if (state.rol === 'docente') {
    try {
      const sesion = await api.getSesionActivaDocente(state.user.docenteId);
      if (sesion !== null) {
        if (!sesion || !Number.isInteger(Number(sesion.id)) || !Number.isInteger(Number(sesion.materiaId)) || !sesion.token) {
          throw new Error('La API devolvió una sesión activa inválida');
        }
        state.sesionActiva = sesion;
        try {
          guardarSesionActiva(sesion);
        } catch (storageError) {
          toast(`La sesión sigue activa en el servidor, pero no se pudo guardar en este dispositivo: ${storageError.message}`);
        }
      } else if (tieneSesionActivaPersistida(state.user.docenteId)) {
        limpiarSesionActivaPersistida();
      }
    } catch (err) {
      toast(`No se pudo recuperar la sesión activa: ${err.message}`);
    }
    await cargarAlertasRiesgo();
    renderClase();
  } else if (state.rol === 'alumno') {
    renderMisClases();
  }
}

function setRole(rol) {
  if (!VIEWS[rol]) {
    toast(`Rol no reconocido: ${rol}`);
    return;
  }
  state.rol = rol;
  if ($('#notificationsBell')) $('#notificationsBell').hidden = rol !== 'docente';
  if ($('#userRoleLabel')) {
    $('#userRoleLabel').textContent = { docente: 'Docente', alumno: 'Alumno', admin: 'Administrador' }[rol];
  }
  if ($('#tabs')) {
    $('#tabs').innerHTML = VIEWS[rol].map(([id, t]) =>
      `<button class="tab" data-view="${id}"><span class="tab-icon" aria-hidden="true">${TAB_ICONS[id]}</span><span>${t}</span></button>`
    ).join('');
    $('#tabs').querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));
  }
  showView(VIEWS[rol][0][0]);
}

function showView(id) {
  clearInterval(state.poll);
  closeQRModal();
  if (state.rol === 'alumno' && id !== 'mis-clases') {
    state.materiaAlumnoSeleccionadaId = null;
  }
  document.querySelectorAll('.view').forEach(v => (v.hidden = v.id !== `view-${id}`));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === id));

  const mapViews = {
    clase: renderClase,
    alertas: cargarAlertasRiesgo,
    'historial-sesiones': () => cargarHistorialSesiones(state.user.docenteId),
    'mis-clases': renderMisClases,
    historial: renderHistorial,
    usuarios: toggleCarreraField,
    'lista-usuarios': renderListaUsuarios,
    resumen: renderResumen,
  };
  mapViews[id]?.();
}

/* ----- Docente: Clase Activa ----- */
function renderClase() {
  const sesion = state.sesionActiva;
  const mostrarVistaSesion = Boolean(sesion && state.mostrarSesionActiva);
  const materiaSeleccionada = state.materias.find(materia =>
    Number(materia.id) === Number(state.materiaSeleccionadaId));
  const mostrarDetalle = Boolean(!mostrarVistaSesion && materiaSeleccionada);
  const mostrarMaterias = !mostrarVistaSesion && !mostrarDetalle;
  $('#materiasPanel').hidden = !mostrarMaterias;
  $('#materiaDetalle').hidden = !mostrarDetalle;
  $('#abrirCrearMateria').hidden = !mostrarMaterias;
  $('#sesionActivaBanner').hidden = !sesion || !mostrarMaterias;
  $('#sesionNavegacion').hidden = !mostrarVistaSesion;
  $('#conSesion').hidden = !mostrarVistaSesion;
  clearInterval(state.poll);
  if (mostrarVistaSesion) {
    renderSesionClase(sesion);
    return;
  }

  $('#abrirCrearMateria').textContent = 'Crear clase';
  const materiaSesionActiva = sesion
    ? state.materias.find(materia => Number(materia.id) === Number(sesion.materiaId))
    : null;
  $('#sesionActivaMensaje').textContent = materiaSesionActiva
    ? `Tienes una sesión de clase activa en ${materiaSesionActiva.nombre}. Puedes volver a la clase en cualquier momento.`
    : 'Tienes una sesión de clase activa. Puedes volver a la clase en cualquier momento.';

  if (mostrarDetalle) {
    renderDetalleMateria(materiaSeleccionada);
    return;
  }

  $('#materiasMensaje').textContent = state.materiasError
    ? `No se pudieron cargar tus materias: ${state.materiasError}`
    : state.materias.length
      ? ''
      : 'Aún no has creado materias. Usa «Crear clase» para crear la primera y compartir su código con tus alumnos.';
  $('#materiasGrid').innerHTML = state.materias.map(materia => `
    <article class="card materia-card" tabindex="0" role="button" aria-label="Ver detalle de ${esc(materia.nombre)}" data-materia-id="${esc(materia.id)}">
      <div class="materia-card-body">
        <h3>${esc(materia.nombre)}</h3>
        <p class="muted">Horario: ${esc(materia.horario || 'No registrado')}</p>
        <div class="card-badges">
          <span class="badge badge-info">${Number(materia.alumnosInscritos || 0)} alumnos inscritos</span>
        </div>
      </div>
    </article>
  `).join('');
}

function renderDetalleMateria(materia) {
  const detalle = $('#materiaDetalle');
  const unidades = unidadesDeMateria(materia);
  const primeraUnidad = unidadInicial(unidades);
  const selectorUnidad = materia.porUnidades
    ? `<label class="sr-only" for="unidadSesion">Unidad de la sesión</label>
       <select id="unidadSesion" data-unidad-sesion>
         ${unidades.length
           ? unidades.map(unidad => `<option value="${esc(unidad.id)}"${Number(unidad.id) === Number(primeraUnidad?.id) ? ' selected' : ''}>${esc(etiquetaUnidad(unidad))}</option>`).join('')
           : '<option value="">No hay unidades configuradas</option>'}
       </select>`
    : '';
  detalle.innerHTML = `
    <div class="section-head materia-detail-head">
      <h2>${esc(materia.nombre)}</h2>
      <button id="volverDetalleMateria" class="btn btn-primary" type="button">← Volver a Mis materias</button>
      <button class="btn btn-primary delete-class-button" type="button" data-eliminar-materia="${esc(materia.id)}">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 6h18M8 6V4h8v2m3 0-.9 14H5.9L5 6m4 4v6m6-6v6"></path>
        </svg>
        Eliminar clase
      </button>
    </div>
    <div class="card materia-detail-card">
      <div class="materia-detail-layout">
        <div class="materia-detail-left">
          <p class="muted">Horario: ${esc(materia.horario || 'No registrado')}</p>
          <div class="materia-detail-controls">
            <div class="materia-detail-control">
              <h3>Sesión de pase de lista</h3>
              <p class="muted">Genera el código QR para iniciar la asistencia.</p>
              <div class="session-unit-controls">
                ${selectorUnidad}
                <button class="btn btn-primary" type="button" data-iniciar-materia="${esc(materia.id)}" ${state.sesionActiva ? 'disabled' : ''}>Generar QR</button>
              </div>
            </div>
            <div class="materia-detail-control">
              <h3>Código de inscripción</h3>
              <p class="class-code"><code>${esc(materia.codigoUnirse)}</code>
                <button class="btn btn-ghost btn-sm" type="button" data-copy-code="${esc(materia.codigoUnirse)}">Copiar</button>
              </p>
            </div>
            <div class="materia-detail-control">
              <h3>${Number(materia.alumnosInscritos || 0)} alumnos inscritos</h3>
              <button class="btn btn-ghost" type="button" data-ver-alumnos="${esc(materia.id)}">Ver alumnos</button>
            </div>
          </div>
        </div>
        <div class="materia-detail-right" aria-hidden="true"></div>
      </div>
    </div>
  `;
}

function onSeleccionarMateria(event) {
  if (event.target.closest('button, a')) return;
  const card = event.target.closest('[data-materia-id]');
  if (!card) return;
  state.materiaSeleccionadaId = Number(card.dataset.materiaId);
  renderClase();
}

function onSeleccionarMateriaConTeclado(event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const card = event.target.closest('[data-materia-id]');
  if (!card) return;
  event.preventDefault();
  state.materiaSeleccionadaId = Number(card.dataset.materiaId);
  renderClase();
}

function volverAMaterias() {
  state.materiaSeleccionadaId = null;
  renderClase();
}

async function onEliminarMateria(event) {
  const button = event.target.closest('[data-eliminar-materia]');
  const materiaId = Number(button?.dataset.eliminarMateria);
  if (!button || !Number.isInteger(materiaId)) return;
  if (!confirm('¿Estás seguro de que deseas eliminar esta materia? Se borrarán sus asistencias y registros asociados.')) return;

  button.disabled = true;
  try {
    await api.eliminarMateria(materiaId);
  } catch (err) {
    toast(`No se pudo eliminar la materia: ${err.message}`);
    button.disabled = false;
    return;
  }

  const eliminaSesionActiva = Number(state.sesionActiva?.materiaId) === materiaId;
  state.materias = state.materias.filter(materia => Number(materia.id) !== materiaId);
  state.materiaSeleccionadaId = null;
  let errorLimpiezaLocal = null;
  if (eliminaSesionActiva) {
    clearInterval(state.poll);
    state.sesionActiva = null;
    state.mostrarSesionActiva = false;
    try {
      limpiarSesionActivaPersistida();
    } catch (err) {
      errorLimpiezaLocal = err;
    }
  }
  renderClase();
  toast('Materia eliminada correctamente.');
  if (errorLimpiezaLocal) {
    toast(`La materia se eliminó, pero no se pudo limpiar la sesión guardada: ${errorLimpiezaLocal.message}`);
  }
}

async function onVerAlumnosMateria(event) {
  const button = event.target.closest('[data-ver-alumnos]');
  if (!button) return;
  const dialog = $('#modalAsistenciaSesion');
  if (!dialog) return;

  $('#alumnosSesionTitulo').textContent = 'Alumnos inscritos en la materia';
  $('#alumnosSesionEncabezados').innerHTML = '<th>Matrícula</th><th>Nombre</th><th>Acciones</th>';
  dialog.dataset.materiaId = button.dataset.verAlumnos;
  $('#filtroAlumnosSesion').value = '';
  if (!dialog.open) dialog.showModal();

  try {
    await cargarAlumnosMateria(button.dataset.verAlumnos);
  } catch (err) {
    toast(`Error al consultar los alumnos: ${err.message}`);
  }
}

async function cargarAlumnosMateria(materiaId) {
  const tabla = $('#alumnosSesionTabla');
  tabla.innerHTML = '<tr><td colspan="3" class="empty">Cargando alumnos...</td></tr>';
  try {
    const alumnos = await api.getAlumnosMateria(materiaId);
    if (!Array.isArray(alumnos)) throw new Error('La API devolvió una lista de alumnos inválida');
    tabla.innerHTML = alumnos.length
      ? alumnos.map(alumno => `
          <tr>
            <td>${esc(alumno.matricula)}</td>
            <td>${esc(alumno.nombre)}</td>
            <td class="student-actions-cell">
              <div class="student-actions">
                <button class="btn btn-ghost btn-icon" type="button" data-toggle-student-menu aria-label="Opciones para ${esc(alumno.nombre)}" aria-haspopup="true" aria-expanded="false">
                  <span aria-hidden="true">⋮</span>
                </button>
                <div class="student-menu" role="menu" hidden>
                  <button type="button" role="menuitem" data-remove-materia-id="${esc(materiaId)}" data-remove-alumno-id="${esc(alumno.id)}" data-alumno-nombre="${esc(alumno.nombre)}">Remover</button>
                </div>
              </div>
            </td>
          </tr>
        `).join('')
      : '<tr><td colspan="3" class="empty">No hay alumnos inscritos en esta materia.</td></tr>';
    filterRows('filtroAlumnosSesion', 'alumnosSesionTabla');
  } catch (err) {
    tabla.innerHTML = '<tr><td colspan="3" class="empty">No se pudo cargar la lista de alumnos.</td></tr>';
    throw err;
  }
}

async function onAccionAlumnoMateria(event) {
  const toggle = event.target.closest('[data-toggle-student-menu]');
  if (toggle) {
    const menu = toggle.nextElementSibling;
    const shouldOpen = menu.hidden;
    $('#alumnosSesionTabla').querySelectorAll('.student-menu').forEach(item => {
      item.hidden = true;
      item.previousElementSibling.setAttribute('aria-expanded', 'false');
    });
    if (shouldOpen) {
      const bounds = toggle.getBoundingClientRect();
      const menuHeight = 48;
      menu.style.left = `${Math.max(8, Math.min(bounds.right - 140, window.innerWidth - 148))}px`;
      menu.style.top = `${bounds.bottom + menuHeight <= window.innerHeight ? bounds.bottom + 4 : bounds.top - menuHeight - 4}px`;
    }
    menu.hidden = !shouldOpen;
    toggle.setAttribute('aria-expanded', String(shouldOpen));
    return;
  }

  const removeButton = event.target.closest('[data-remove-alumno-id]');
  if (!removeButton) return;
  const { removeMateriaId: materiaId, removeAlumnoId: alumnoId, alumnoNombre } = removeButton.dataset;
  if (!confirm(`¿Remover a ${alumnoNombre} de esta materia?`)) return;

  removeButton.disabled = true;
  try {
    await api.removerAlumnoMateria(materiaId, alumnoId);
  } catch (err) {
    toast(`No se pudo remover al alumno: ${err.message}`);
    removeButton.disabled = false;
    return;
  }

  toast('Alumno removido de la materia.');
  try {
    await cargarAlumnosMateria(materiaId);
  } catch (err) {
    toast(`El alumno se removió, pero no se pudo actualizar la lista: ${err.message}`);
  }
  try {
    await recargarMaterias();
  } catch (err) {
    toast(`El alumno se removió, pero no se pudo actualizar el contador: ${err.message}`);
  }
}

function renderMisClases() {
  const mensaje = $('#clasesAlumnoMensaje');
  const grid = $('#clasesAlumnoGrid');
  const detalle = $('#alumnoMateriaDetalle');
  if (!mensaje || !grid) return;
  const materiaSeleccionada = state.materias.find(materia =>
    Number(materia.id) === Number(state.materiaAlumnoSeleccionadaId));
  const mostrandoDetalle = Boolean(materiaSeleccionada);
  $('#alumnoClasesHead').hidden = mostrandoDetalle;
  grid.hidden = mostrandoDetalle;
  mensaje.hidden = mostrandoDetalle;
  detalle.hidden = !mostrandoDetalle;
  if (mostrandoDetalle) {
    renderDetalleMateriaAlumno(materiaSeleccionada);
    return;
  }

  mensaje.textContent = state.materiasError
    ? `No se pudieron cargar tus materias: ${state.materiasError}`
    : state.materias.length
      ? ''
      : 'Todavía no estás inscrito en ninguna clase. Usa «➕ Unirse a una clase» para ingresar el código de tu docente.';
  grid.innerHTML = state.materias.map(materia => `
    <article class="card materia-card alumno-materia-card" tabindex="0" role="button"
      aria-label="Ver detalle y asistencia de ${esc(materia.nombre)}" data-materia-id="${esc(materia.id)}">
      <span class="materia-icon" aria-hidden="true">📘</span>
      <h3>${esc(materia.nombre)}</h3>
      <p class="muted">Horario: ${esc(materia.horario || 'No registrado')}</p>
      <div class="card-badges">
        <span class="badge badge-info">${Math.round(Number(materia.porcentajeAsistencia) || 0)}% Asistencia</span>
      </div>
    </article>
  `).join('');
}

function onSeleccionarMateriaAlumno(event) {
  const card = event.target.closest('[data-materia-id]');
  if (!card) return;
  abrirDetalleMateriaAlumno(card.dataset.materiaId);
}

function onSeleccionarMateriaAlumnoConTeclado(event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const card = event.target.closest('[data-materia-id]');
  if (!card) return;
  event.preventDefault();
  abrirDetalleMateriaAlumno(card.dataset.materiaId);
}

function abrirDetalleMateriaAlumno(materiaId) {
  const materia = state.materias.find(item => Number(item.id) === Number(materiaId));
  if (!materia) return;
  state.materiaAlumnoSeleccionadaId = Number(materia.id);
  renderMisClases();
  cargarDetalleMateriaAlumno(materia.id);
}

function renderDetalleMateriaAlumno(materia) {
  const detalle = $('#alumnoMateriaDetalle');
  const unidades = unidadesDeMateria(materia);
  const primeraUnidad = unidadInicial(unidades);
  const selectorUnidad = materia.porUnidades
    ? `<label class="sr-only" for="filtroUnidadHistorialAlumno">Filtrar historial por unidad</label>
       <select id="filtroUnidadHistorialAlumno" aria-label="Filtrar historial por unidad" ${unidades.length ? '' : 'disabled'}>
         ${unidades.length
           ? unidades.map(unidad => `<option value="${esc(unidad.id)}"${Number(unidad.id) === Number(primeraUnidad?.id) ? ' selected' : ''}>${esc(etiquetaUnidad(unidad))}</option>`).join('')
           : '<option value="">No hay unidades configuradas</option>'}
       </select>`
    : '';
  detalle.innerHTML = `
    <div class="section-head materia-detail-head alumno-detail-head">
      <div>
        <h1>${esc(materia.nombre)}</h1>
        <p class="muted">Horario: ${esc(materia.horario || 'No registrado')}</p>
      </div>
      <div class="alumno-detail-actions">
        <button id="volverDetalleMateriaAlumno" class="btn btn-primary alumno-detail-action" type="button">← Volver a Mis clases</button>
        <button class="btn btn-primary alumno-detail-action" type="button" data-dar-baja-materia="${esc(materia.id)}">Dar de baja clase</button>
      </div>
    </div>
    <div class="card alumno-asistencia-card">
      <div class="alumno-asistencia-summary">
        <span class="muted">Tu asistencia</span>
        <strong id="alumnoAsistenciaPorcentaje">${Math.round(Number(materia.porcentajeAsistencia) || 0)}%</strong>
        <span id="alumnoAsistenciaResumen" class="muted">Porcentaje de sesiones con asistencia registrada.</span>
      </div>
      <button class="btn btn-primary alumno-detail-action alumno-scan-button" type="button" data-iniciar-escaneo-materia="${esc(materia.id)}">
        Escanear QR / Registrar Asistencia
      </button>
    </div>
    <div id="modal-qr" class="modal modal-qr hidden" role="dialog" aria-modal="true" aria-labelledby="modalQrTitle">
      <section class="modal-qr-content">
        <header class="modal-qr-header">
          <h2 id="modalQrTitle">Escanear QR de asistencia</h2>
          <button class="modal-qr-close" type="button" data-cerrar-modal-qr aria-label="Cerrar">✕</button>
        </header>
        <div id="escanerBox">
          <p class="muted">Apunta la cámara al código QR de esta materia.</p>
          <div id="alumnoQrReader"></div>
          <button id="startScan" class="btn btn-primary btn-block" type="button">Activar cámara</button>
        </div>
        <div id="confirmBox" class="confirm-card" hidden>
          <div id="confirmIcon" class="confirm-icon"></div>
          <h2 id="confirmEstado"></h2>
          <p id="confirmDetalle" class="muted"></p>
          <button id="confirmOk" class="btn btn-primary btn-block" type="button">Intentar de nuevo</button>
        </div>
        <footer class="modal-qr-footer">
          <button class="btn btn-ghost" type="button" data-cerrar-modal-qr>Cancelar</button>
        </footer>
      </section>
    </div>
    <section class="alumno-historial">
      <div class="alumno-historial-head">
        <h2>Historial de sesiones</h2>
        ${selectorUnidad}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Hora de registro</th><th>Estado</th></tr></thead>
          <tbody id="alumnoHistorialTabla">
            <tr><td colspan="3" class="empty">Cargando historial...</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  `;
}

async function onDarBajaMateriaAlumno(event) {
  const materiaId = Number(event.target.closest('[data-dar-baja-materia]').dataset.darBajaMateria);
  if (!Number.isInteger(materiaId) || materiaId <= 0) {
    toast('No se pudo identificar la materia.');
    return;
  }
  if (!confirm('¿Estás seguro de que deseas dar de baja esta materia? Se eliminará de tu lista.')) return;

  const button = event.target.closest('[data-dar-baja-materia]');
  button.disabled = true;
  try {
    await api.darDeBajaMateriaAlumno(materiaId);
    await closeQRModal();
    state.materias = state.materias.filter(materia => Number(materia.id) !== materiaId);
    state.materiaAlumnoSeleccionadaId = null;
    renderMisClases();
    toast('Te diste de baja de la materia correctamente.');
  } catch (error) {
    button.disabled = false;
    toast(`No se pudo dar de baja la materia: ${error.message}`);
  }
}

async function cargarDetalleMateriaAlumno(materiaId, unidadId) {
  const materia = state.materias.find(item => Number(item.id) === Number(materiaId));
  const unidades = unidadesDeMateria(materia);
  const unidadElegida = unidadId ?? (materia?.porUnidades ? unidadInicial(unidades)?.id : null);
  const filtroUnidad = Number.isInteger(Number(unidadElegida)) && Number(unidadElegida) > 0
    ? Number(unidadElegida)
    : null;
  try {
    const historial = await api.getHistorialMateriaAlumno(
      materiaId,
      materia?.porUnidades ? filtroUnidad : null
    );
    if (
      !Array.isArray(historial.asistencias)
      || !Number.isFinite(Number(historial.porcentajeAsistencia))
      || !Number.isFinite(Number(historial.sesionesConAsistencia))
      || !Number.isFinite(Number(historial.totalSesiones))
    ) {
      throw new Error('La API devolvió un historial de asistencia inválido');
    }
    if (Number(state.materiaAlumnoSeleccionadaId) !== Number(materiaId)) return;
    const filtro = $('#filtroUnidadHistorialAlumno');
    if (filtro && filtroUnidad !== null && Number(filtro.value) !== filtroUnidad) return;
    const porcentaje = Number(historial.porcentajeAsistencia);
    if (materia) materia.porcentajeAsistencia = porcentaje;
    $('#alumnoAsistenciaPorcentaje').textContent = `${Math.round(porcentaje)}%`;
    $('#alumnoAsistenciaResumen').textContent = `${historial.sesionesConAsistencia} asistencias de ${historial.totalSesiones} sesiones.`;
    const tabla = $('#alumnoHistorialTabla');
    tabla.innerHTML = historial.asistencias.length
      ? historial.asistencias.map(asistencia => `
          <tr>
            <td>${esc(asistencia.fecha)}</td>
            <td>${esc(asistencia.horaRegistro || '—')}</td>
            <td>${badge(asistencia.estado)}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="3" class="empty">Todavía no hay sesiones registradas.</td></tr>';
  } catch (error) {
    const filtro = $('#filtroUnidadHistorialAlumno');
    if (
      Number(state.materiaAlumnoSeleccionadaId) === Number(materiaId)
      && (!filtro || filtroUnidad === null || Number(filtro.value) === filtroUnidad)
    ) {
      $('#alumnoHistorialTabla').innerHTML =
        '<tr><td colspan="3" class="empty">No se pudo cargar el historial.</td></tr>';
      toast(`No se pudo cargar el historial de la materia: ${error.message}`);
    }
  }
}

async function recargarMaterias() {
  const materias = await api.getMaterias();
  if (!Array.isArray(materias)) throw new Error('La API devolvió un catálogo de materias inválido');
  state.materias = materias;
  state.materiasError = null;
  if (state.rol === 'docente') renderClase();
  if (state.rol === 'alumno') renderMisClases();
}

function formatTime12Hour(value) {
  const [hours, minutes] = value.split(':').map(Number);
  const period = hours < 12 ? 'AM' : 'PM';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${period}`;
}

function setDefaultMateriaTimes() {
  const horaActual = `${String(new Date().getHours()).padStart(2, '0')}:00`;
  $('#hora-inicio').value = horaActual;
  $('#hora-fin').value = horaActual;
}

function renderUnidadesMateriaForm() {
  const habilitado = $('#materiaPorUnidades').checked;
  const campos = $('#unidadesMateriaFields');
  const numeroUnidades = $('#numeroUnidades');
  const nombres = $('#nombresUnidades');
  const nombresAnteriores = [...nombres.querySelectorAll('input')].map(input => input.value);
  campos.hidden = !habilitado;
  numeroUnidades.required = habilitado;
  if (!habilitado) return;

  const cantidad = Number(numeroUnidades.value);
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 10) return;
  nombres.innerHTML = Array.from({ length: cantidad }, (_, index) => {
    const numero = index + 1;
    const id = `nombreUnidad${numero}`;
    return `<div>
      <label class="sr-only" for="${id}">Nombre de la Unidad ${numero} (opcional)</label>
      <input id="${id}" type="text" maxlength="150" value="${esc(nombresAnteriores[index] || '')}" placeholder="Nombre de la Unidad ${numero} (opcional)">
    </div>`;
  }).join('');
}

async function onCrearMateria(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const porUnidades = $('#materiaPorUnidades').checked;
  const unidades = porUnidades
    ? [...$('#nombresUnidades').querySelectorAll('input')].map(input => input.value.trim())
    : [];
  button.disabled = true;
  try {
    await api.crearMateria({
      nombre: form.nombre.value.trim(),
      max_alumnos: Number(form.max_alumnos.value),
      horario: `${formatTime12Hour($('#hora-inicio').value)} - ${formatTime12Hour($('#hora-fin').value)}`,
      por_unidades: porUnidades,
      unidades,
    });
    form.reset();
    $('#nombresUnidades').replaceChildren();
    renderUnidadesMateriaForm();
    $('#crearMateriaDialog').close();
  } catch (err) {
    toast(`No se pudo crear la materia: ${err.message}`);
    button.disabled = false;
    return;
  }
  try {
    await recargarMaterias();
    toast('Materia creada correctamente. Comparte el código con tus alumnos.');
  } catch (err) {
    toast(`La materia se creó, pero no se pudo actualizar la lista: ${err.message}`);
  } finally {
    button.disabled = false;
  }
}

async function onUnirseMateria(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const codigo = form.codigo_unirse.value.trim().toUpperCase();
  button.disabled = true;
  try {
    await api.unirseMateria({ codigo_unirse: codigo });
    form.reset();
    $('#unirseMateriaDialog').close();
  } catch (err) {
    toast(`No se pudo unir a la clase: ${err.message}`);
    button.disabled = false;
    return;
  }
  try {
    await recargarMaterias();
    toast('Te uniste a la clase correctamente.');
  } catch (err) {
    toast(`Te uniste a la clase, pero no se pudo actualizar la lista: ${err.message}`);
  } finally {
    button.disabled = false;
  }
}

async function onCopiarCodigoMateria(event) {
  const button = event.target.closest('[data-copy-code]');
  if (!button) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(button.dataset.copyCode);
    } else {
      const campo = document.createElement('textarea');
      campo.value = button.dataset.copyCode;
      campo.setAttribute('readonly', '');
      campo.style.position = 'fixed';
      campo.style.opacity = '0';
      document.body.append(campo);
      campo.select();
      const copiado = document.execCommand('copy');
      campo.remove();
      if (!copiado) throw new Error('El navegador no permitió copiar el código.');
    }
    toast('Código copiado.');
  } catch (err) {
    toast(`No se pudo copiar el código: ${err.message}`);
  }
}

async function cargarAlertasRiesgo() {
  if (!state.user.docenteId) {
    state.alertasRiesgo = [];
    state.alertasRiesgoError = 'No se pudo determinar el identificador del docente.';
    actualizarContadorAlertas();
    renderAlertasRiesgo();
    toast(state.alertasRiesgoError);
    return;
  }

  try {
    const alertas = await api.getAlertasRiesgo(state.user.docenteId);
    if (!Array.isArray(alertas)) throw new Error('La API devolvió una lista de alertas inválida');
    state.alertasRiesgo = alertas;
    state.alertasRiesgoError = null;
  } catch (err) {
    state.alertasRiesgo = [];
    state.alertasRiesgoError = err.message;
    toast(`Error al cargar alumnos en riesgo: ${err.message}`);
  }
  actualizarContadorAlertas();
  renderAlertasRiesgo();
}

function actualizarContadorAlertas() {
  const count = $('#notificationsCount');
  const bell = $('#notificationsBell');
  if (!count || !bell) return;
  const total = state.alertasRiesgo.length;
  count.hidden = total === 0;
  count.textContent = String(total);
  bell.setAttribute('aria-label', total
    ? `Ver alertas de faltas, ${total} ${total === 1 ? 'alumno en riesgo' : 'alumnos en riesgo'}`
    : 'Ver alertas de faltas');
}

function renderAlertasRiesgo() {
  const mensaje = $('#alertasMensaje');
  const container = $('#alertasMaterias');
  if (!mensaje || !container) return;

  if (state.alertasRiesgoError) {
    mensaje.textContent = `No se pudieron consultar las alertas: ${state.alertasRiesgoError}`;
    container.replaceChildren();
    return;
  }
  if (!state.alertasRiesgo.length) {
    mensaje.textContent = 'No hay alumnos en riesgo por faltas.';
    container.replaceChildren();
    return;
  }

  mensaje.textContent = `${state.alertasRiesgo.length} ${state.alertasRiesgo.length === 1 ? 'alumno en riesgo' : 'alumnos en riesgo'}.`;
  const grupos = new Map();
  state.alertasRiesgo.forEach(alumno => {
    const materia = alumno.materia || 'Materia sin nombre';
    const groupKey = alumno.materiaId ?? materia;
    if (!grupos.has(groupKey)) grupos.set(groupKey, { materia, alumnos: [] });
    grupos.get(groupKey).alumnos.push(alumno);
  });
  container.innerHTML = [...grupos.values()].map(grupo => `
    <section class="card risk-alert-group">
      <h2>${esc(grupo.materia)}</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Alumno</th><th>Matrícula</th><th>Faltas</th></tr></thead>
          <tbody>
            ${grupo.alumnos.map(alumno => `
              <tr>
                <td>${esc(alumno.nombre)}</td>
                <td>${esc(alumno.matricula)}</td>
                <td><span class="badge b-falta">${esc(alumno.faltas)} faltas</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `).join('');
}

function renderSesionClase(sesion) {
  $('#qrcode').innerHTML = '';
  new QRCode($('#qrcode'), { text: JSON.stringify({ sesionId: sesion.id, token: sesion.token }), width: 180, height: 180 });
  const materia = state.materias.find(item => Number(item.id) === Number(sesion.materiaId));
  $('#sesionMateriaInfo').textContent = materia ? materia.nombre : '';
  $('#tolInfo').textContent = TOLERANCIA_MIN;
  $('#inicioInfo').textContent = fmtDT(sesion.inicio);

  const renderLista = async () => {
    try {
      const asistencias = await api.getAsistenciasSesion(sesion.id);
      $('#listaEnVivo').innerHTML = asistencias.length
        ? asistencias.map(a => {
            const nombreAlumno = (a.nombre || '').trim() || `Alumno #${a.alumnoId}`;
            return `<tr><td>${esc(a.matricula || a.alumnoId)} · ${esc(nombreAlumno)}</td><td>${esc(a.hora ?? '—')}</td><td>${badge(a.estado)}</td></tr>`;
          }).join('')
        : '<tr><td colspan="3" class="empty">Aún no hay registros en esta sesión.</td></tr>';
      filterRows('filtroAlumnosEnVivo', 'listaEnVivo');
    } catch (e) {
      console.error(e);
    }
  };
  renderLista();
  state.poll = setInterval(renderLista, 4000);
}

async function onIniciarSesion(event) {
  const button = event.target.closest('[data-iniciar-materia]');
  if (!button) return;
  const materiaId = Number(button.dataset.iniciarMateria);
  if (!Number.isInteger(materiaId)) return;
  const unidadSelect = button.closest('.materia-detail-control')?.querySelector('[data-unidad-sesion]');
  const unidadId = unidadSelect ? Number(unidadSelect.value) : null;
  if (unidadSelect && (!Number.isInteger(unidadId) || unidadId <= 0)) {
    toast('Selecciona una unidad válida para iniciar la sesión.');
    return;
  }
  if (state.sesionActiva) {
    const materiaActiva = state.materias.find(materia => Number(materia.id) === Number(state.sesionActiva.materiaId));
    toast(`Ya tienes una sesión de clase abierta en ${materiaActiva?.nombre || 'otra materia'}. Debes finalizarla ("Cerrar sesión de clase") antes de iniciar una nueva clase en otra materia.`);
    return;
  }

  button.disabled = true;
  try {
    state.sesionActiva = await api.iniciarSesion(materiaId, unidadId);
    state.mostrarSesionActiva = true;
    let errorPersistenciaLocal = null;
    try {
      guardarSesionActiva(state.sesionActiva);
    } catch (storageError) {
      errorPersistenciaLocal = storageError;
    }
    toast(errorPersistenciaLocal
      ? `La sesión se inició, pero no se pudo guardar en este dispositivo: ${errorPersistenciaLocal.message}`
      : 'Sesión iniciada: QR generado');
    renderClase();
  } catch (err) {
    button.disabled = false;
    toast(err.message);
  }
}

async function onCerrarSesion() {
  if (!confirm('¿Cerrar el pase de lista? Los alumnos sin registro tendrán falta.')) return;
  try {
    await api.cerrarSesion(state.sesionActiva.id);
    state.sesionActiva = null;
    state.mostrarSesionActiva = false;
    let errorLimpiezaLocal = null;
    try {
      limpiarSesionActivaPersistida();
    } catch (storageError) {
      errorLimpiezaLocal = storageError;
    }
    toast(errorLimpiezaLocal
      ? `La sesión se cerró, pero no se pudo limpiar su referencia local: ${errorLimpiezaLocal.message}`
      : 'Sesión cerrada');
    await cargarAlertasRiesgo();
    renderClase();
  } catch (err) {
    toast(err.message);
  }
}

/* ----- Docente: Historial de clases pasadas ----- */
async function cargarHistorialSesiones(docenteId) {
  const tabla = $('#historialSesionesTabla');
  if (!tabla) return;

  if (!docenteId) {
    tabla.innerHTML = '<tr><td colspan="5" class="empty">No se encontró el identificador del docente.</td></tr>';
    toast('No se pudo determinar el docente para cargar el historial.');
    return;
  }

  tabla.innerHTML = '<tr><td colspan="5" class="empty">Cargando historial...</td></tr>';
  try {
    const sesiones = await api.getHistorialSesionesDocente(docenteId);
    if (!Array.isArray(sesiones)) throw new Error('La API devolvió un historial de sesiones inválido');
    state.historialSesiones = sesiones;

    tabla.innerHTML = sesiones.length
      ? sesiones.map(sesion => {
          const fechaHora = `${sesion.fecha}T${sesion.horaInicio || '00:00:00'}`;
          const fechaHoraTexto = Number.isNaN(new Date(fechaHora).getTime())
            ? `${sesion.fecha} ${sesion.horaInicio || ''}`
            : new Date(fechaHora).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
          const porcentaje = Number(sesion.porcentajeAsistencia);
          return `<tr>
            <td>${esc(sesion.materia)}</td>
            <td>${esc(fechaHoraTexto)}</td>
            <td>${esc(sesion.asistenciasRegistradas)} / ${esc(sesion.alumnosInscritos)}</td>
            <td>${Number.isFinite(porcentaje) ? `${porcentaje.toFixed(1)}%` : '—'}</td>
            <td>
              <div class="session-actions">
                <button class="btn btn-primary btn-sm" type="button" data-view-sesion="${esc(sesion.sesionId)}">Ver Alumnos</button>
                <button class="btn btn-ghost btn-icon" type="button" data-toggle-session-menu aria-label="Acciones de sesión" aria-haspopup="menu" aria-expanded="false">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.7"></circle><circle cx="12" cy="12" r="1.7"></circle><circle cx="12" cy="19" r="1.7"></circle></svg>
                </button>
                <div class="session-menu" role="menu" hidden>
                  <button type="button" role="menuitem" data-export-sesion="${esc(sesion.sesionId)}">Exportar CSV</button>
                  <button type="button" role="menuitem" data-export-pdf-sesion="${esc(sesion.sesionId)}">Exportar PDF</button>
                  <button type="button" role="menuitem" data-delete-session="${esc(sesion.sesionId)}">Remover</button>
                </div>
              </div>
            </td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="5" class="empty">No hay clases pasadas para mostrar.</td></tr>';
    filterRows('filtroHistorialSesiones', 'historialSesionesTabla');
  } catch (err) {
    tabla.innerHTML = '<tr><td colspan="5" class="empty">No se pudo cargar el historial de clases.</td></tr>';
    toast(`Error al cargar el historial: ${err.message}`);
  }
}

function cerrarMenusHistorial() {
  $('#historialSesionesTabla')?.querySelectorAll('.session-menu:not([hidden])').forEach(menu => {
    menu.hidden = true;
    menu.style.removeProperty('left');
    menu.style.removeProperty('top');
    menu.previousElementSibling?.setAttribute('aria-expanded', 'false');
  });
}

function posicionarMenuHistorial(button, menu) {
  const margen = 8;
  menu.style.left = `${margen}px`;
  menu.style.top = `${margen}px`;
  const trigger = button.getBoundingClientRect();
  const menuBounds = menu.getBoundingClientRect();
  const ancho = menuBounds.width;
  const alto = menuBounds.height;
  const izquierda = Math.max(
    margen,
    Math.min(trigger.right - ancho, window.innerWidth - ancho - margen)
  );
  let arriba = trigger.bottom + margen;
  if (arriba + alto > window.innerHeight - margen) {
    arriba = trigger.top - alto - margen;
  }
  arriba = Math.max(margen, Math.min(arriba, window.innerHeight - alto - margen));
  menu.style.left = `${izquierda}px`;
  menu.style.top = `${arriba}px`;
}

async function exportarSesion(sesionId) {
  try {
    const alumnos = await api.getAlumnosSesion(sesionId);
    if (!Array.isArray(alumnos)) throw new Error('La API devolvió una lista de alumnos inválida');
    downloadCsv(
      `asistencias-sesion-${sesionId}.csv`,
      ['Matrícula', 'Alumno', 'Estado'],
      alumnos.map(alumno => [alumno.matricula, alumno.nombre, alumno.estado])
    );
  } catch (err) {
    toast(`No se pudo exportar la sesión: ${err.message}`);
  }
}

async function exportarSesionPdf(sesionId) {
  try {
    const sesion = state.historialSesiones.find(item => String(item.sesionId) === String(sesionId));
    if (!sesion) throw new Error('No se encontró la sesión seleccionada en el historial.');
    const alumnos = await api.getAlumnosSesion(sesionId);
    if (!Array.isArray(alumnos)) throw new Error('La API devolvió una lista de alumnos inválida');
    const jsPDF = window.jspdf?.jsPDF;
    if (!jsPDF) throw new Error('No está disponible la biblioteca jsPDF.');

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    if (typeof doc.autoTable !== 'function') throw new Error('No está disponible el complemento jspdf-autotable.');
    const porcentaje = Number(sesion.porcentajeAsistencia);
    const fechaHora = `${sesion.fecha}T${sesion.horaInicio || '00:00:00'}`;
    const fechaHoraTexto = Number.isNaN(new Date(fechaHora).getTime())
      ? `${sesion.fecha} ${sesion.horaInicio || ''}`
      : new Date(fechaHora).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

    doc.setFontSize(18);
    doc.setTextColor(15, 36, 54);
    doc.text('Instituto Tecnológico de Tijuana', 14, 16);
    doc.setFontSize(12);
    doc.text('Chronos ITT | Reporte de asistencia', 14, 23);
    doc.setFontSize(10);
    doc.text(`Materia: ${sesion.materia}`, 14, 31);
    doc.text(`Fecha y hora: ${fechaHoraTexto}`, 14, 37);
    doc.text(`Asistencia: ${Number.isFinite(porcentaje) ? `${porcentaje.toFixed(1)}%` : '—'}`, 14, 43);
    doc.autoTable({
      startY: 49,
      head: [['Número', 'Nombre del Alumno', 'Matrícula/Control', 'Hora de registro', 'Estado']],
      body: alumnos.map((alumno, index) => {
        const estado = String(alumno.estado || '').toLocaleLowerCase('es-MX');
        const estadoReporte = estado === 'presente'
          ? 'Presente'
          : estado === 'retardo'
            ? 'Retardo'
            : estado === 'justificada'
              ? 'Justificada'
              : 'Falta';
        return [index + 1, alumno.nombre, alumno.matricula, alumno.hora || '—', estadoReporte];
      }),
      theme: 'grid',
      headStyles: { fillColor: [0, 128, 128], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [240, 247, 247] },
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 2.5 },
      margin: { left: 14, right: 14 },
    });
    doc.save(`asistencias-sesion-${sesionId}.pdf`);
  } catch (err) {
    toast(`No se pudo exportar el PDF: ${err.message}`);
  }
}

async function onEliminarSesion(sesionId, button) {
  const docenteId = state.user.docenteId;
  if (!docenteId) {
    toast('No se pudo determinar el docente para eliminar la sesión.');
    return;
  }
  if (!confirm('¿Estás seguro de eliminar esta sesión del historial?')) return;

  button.disabled = true;
  try {
    await api.eliminarSesionHistorial(docenteId, sesionId);
    toast('Sesión eliminada del historial.');
    await cargarHistorialSesiones(docenteId);
  } catch (err) {
    button.disabled = false;
    toast(`No se pudo eliminar la sesión: ${err.message}`);
  }
}

async function onLimpiarHistorialSesiones(event) {
  const button = event.currentTarget;
  const docenteId = state.user.docenteId;
  if (!docenteId) {
    toast('No se pudo determinar el docente para limpiar el historial.');
    return;
  }
  if (!confirm('¿Eliminar permanentemente todas las clases cerradas de tu historial y sus asistencias? Esta acción no se puede deshacer.')) return;

  button.disabled = true;
  try {
    const resultado = await api.eliminarHistorialSesionesDocente(docenteId);
    toast(`Historial limpiado: ${resultado.sesionesEliminadas} clases eliminadas.`);
    await cargarHistorialSesiones(docenteId);
  } catch (err) {
    toast(`No se pudo limpiar el historial: ${err.message}`);
  } finally {
    button.disabled = false;
  }
}

async function verAlumnosSesion(sesionId) {
  const dialog = $('#modalAsistenciaSesion');
  const tabla = $('#alumnosSesionTabla');
  if (!dialog || !tabla) return;

  $('#alumnosSesionTitulo').textContent = 'Alumnos de la sesión';
  $('#alumnosSesionEncabezados').innerHTML = '<th>Matrícula</th><th>Nombre</th><th>Estado</th>';
  tabla.innerHTML = '<tr><td colspan="3" class="empty">Cargando alumnos...</td></tr>';
  $('#filtroAlumnosSesion').value = '';
  if (!dialog.open) dialog.showModal();

  try {
    const alumnos = await api.getAlumnosSesion(sesionId);
    if (!Array.isArray(alumnos)) throw new Error('La API devolvió una lista de alumnos inválida');
    tabla.innerHTML = alumnos.length
      ? alumnos.map(alumno => `
          <tr>
            <td>${esc(alumno.matricula)}</td>
            <td>${esc(alumno.nombre)}</td>
            <td>${badge(alumno.estado)}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="3" class="empty">No hay alumnos inscritos en esta sesión.</td></tr>';
    filterRows('filtroAlumnosSesion', 'alumnosSesionTabla');
  } catch (err) {
    tabla.innerHTML = '<tr><td colspan="3" class="empty">No se pudo cargar la lista de alumnos.</td></tr>';
    toast(`Error al consultar los alumnos: ${err.message}`);
  }
}

/* ----- Alumno: Escaneo QR ----- */
async function startScan(materiaId) {
  if (state.html5Qr || state.scanPromise) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    toast('La cámara requiere abrir esta página desde HTTPS o localhost.');
    return;
  }
  const lector = $('#alumnoQrReader');
  if (!lector || typeof Html5Qrcode === 'undefined') {
    toast('No se pudo cargar el lector QR. Recarga la página e inténtalo de nuevo.');
    return;
  }

  const startButton = $('#startScan');
  if (!startButton) return;
  state.scanMateriaId = Number(materiaId);
  startButton.disabled = true;
  const scanner = new Html5Qrcode(lector.id);
  state.html5Qr = scanner;
  state.scanPromise = (async () => {
    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 220 },
        onScanSuccess
      );
      if (state.html5Qr !== scanner) {
        await scanner.stop();
        return;
      }
      startButton.hidden = true;
    } catch (error) {
      if (state.html5Qr === scanner) state.html5Qr = null;
      const detail = error?.message || String(error);
      if (/NotAllowedError|Permission denied|Permission dismissed/i.test(detail)) {
        toast('Permite el acceso a la cámara en el navegador para escanear el QR.');
      } else if (/NotFoundError|No camera/i.test(detail)) {
        toast('No se encontró una cámara disponible en este dispositivo.');
      } else {
        toast(`No se pudo activar la cámara: ${detail}`);
      }
    } finally {
      state.scanPromise = null;
      startButton.disabled = false;
    }
  })();

  await state.scanPromise;
}

async function stopScan() {
  const startButton = $('#startScan');
  if (startButton) startButton.hidden = false;
  const scanner = state.html5Qr;
  state.html5Qr = null;
  if (scanner) {
    try {
      await scanner.stop();
    } catch (error) {
      console.error('No se pudo detener el lector QR:', error);
    }
  }
}

async function closeQRModal() {
  const modal = $('#modal-qr');
  if (!modal) {
    await stopScan();
    return;
  }
  await stopScan();
  modal.classList.add('hidden');
}

async function onScanSuccess(texto) {
  if (state.scanProcessing) return;
  state.scanProcessing = true;
  const materiaId = state.scanMateriaId;
  await stopScan();
  try {
    const { sesionId, token } = JSON.parse(texto);
    if (!materiaId || !sesionId || !token) throw new Error('El código QR no contiene una sesión válida.');
    const a = await api.registrarAsistencia(sesionId, token, materiaId);
    await closeQRModal();
    toast(`Asistencia ${a.estado.toLowerCase()} registrada correctamente a las ${a.hora}.`);
    await cargarDetalleMateriaAlumno(materiaId);
  } catch (err) {
    mostrarConfirmacion('bad', 'No se pudo registrar', err.message);
  } finally {
    state.scanProcessing = false;
  }
}

function mostrarConfirmacion(tipo, titulo, detalle) {
  const scannerBox = $('#escanerBox');
  const confirmBox = $('#confirmBox');
  if (!scannerBox || !confirmBox) return;
  scannerBox.hidden = true;
  confirmBox.hidden = false;
  $('#confirmIcon').className = 'confirm-icon ' + tipo;
  $('#confirmIcon').textContent = '';
  $('#confirmEstado').textContent = titulo;
  $('#confirmDetalle').textContent = detalle;
}

/* ----- Alumno: Historial ----- */
async function renderHistorial() {
  try {
    await api.getHistorialAlumno(state.user.id);
    $('#historialMaterias').innerHTML = '<p class="empty">Historial cargado desde BD.</p>';
  } catch (e) {
    toast('Error al cargar historial');
  }
}

/* ----- Admin: Alta de Usuarios ----- */
function toggleCarreraField() {
  const carreraField = $('#carreraField');
  const carrera = $('#usuarioCarrera');
  const identificadorLabel = $('label[for="usuarioIdentificador"]');
  const rol = $('#usuarioRol')?.value;
  const esAlumno = rol === 'alumno';
  if (carreraField) carreraField.hidden = !esAlumno;
  if (carrera) carrera.required = esAlumno;
  if (identificadorLabel) {
    identificadorLabel.textContent = {
      alumno: 'Matrícula / Número de control',
      docente: 'Número de empleado',
      admin: 'Código de Administrador',
    }[rol] || 'Identificador';
  }
}

async function onCrearUsuario(e) {
  e.preventDefault();
  const f = e.target;
  const payload = {
    identificador: f.identificador.value.trim(),
    nombre: f.nombre.value.trim(),
    password: f.password.value,
    rol: f.rol.value,
    carrera: f.carrera?.value || null,
  };

  try {
    await api.crearUsuario(payload);
    toast('Usuario registrado correctamente.');
    f.reset();
    toggleCarreraField();
    if ($('#usuariosTabla')) await renderListaUsuarios();
  } catch (err) {
    toast(err.message);
  }
}

/* ----- Admin: Lista y edición de Usuarios ----- */
function toggleEditarUsuarioFields() {
  const rol = $('#editarUsuarioRol')?.value;
  const carreraField = $('#editarCarreraField');
  const carrera = $('#editarUsuarioCarrera');

  const esAlumno = rol === 'alumno';
  if (carreraField) carreraField.hidden = !esAlumno;
  if (carrera) carrera.required = esAlumno;
}

function abrirDialogoUsuario(usuario) {
  const dialog = $('#editarUsuarioDialog');
  if (!dialog) return;

  const usuarioId = $('#editarUsuarioId');
  const identificador = $('#editarUsuarioIdentificador');
  const nombre = $('#editarUsuarioNombre');
  const password = $('#editarUsuarioPassword');
  const rol = $('#editarUsuarioRol');
  const carrera = $('#editarUsuarioCarrera');

  if (usuarioId) usuarioId.value = String(usuario.id);
  if (identificador) identificador.value = usuario.identificador || '';
  if (nombre) nombre.value = usuario.nombre || '';
  if (password) password.value = '';
  if (rol) rol.value = String(usuario.rol || 'alumno');
  if (carrera) carrera.value = usuario.carrera || 'Ing. en Sistemas Computacionales';

  toggleEditarUsuarioFields();
  dialog.showModal();
}

async function renderListaUsuarios() {
  const tabla = $('#usuariosTabla');
  if (!tabla) return;

  tabla.innerHTML = '<tr><td colspan="4" class="empty">Cargando usuarios...</td></tr>';
  try {
    const rol = $('#filtroRolUsuarios')?.value || '';
    const usuarios = await api.getUsuarios(rol);
    if (!Array.isArray(usuarios)) throw new Error('La API devolvió una lista de usuarios inválida');

    tabla.innerHTML = usuarios.length
      ? usuarios.map(usuario => {
          const esUsuarioActual = Number(usuario.id) === Number(state.user.usuarioId);
          const userJson = encodeURIComponent(JSON.stringify(usuario));
          return `<tr>
            <td>${esc(usuario.identificador)}</td>
            <td>${esc(usuario.nombre)}</td>
            <td>${esc(usuario.rol)}</td>
            <td>${esUsuarioActual
              ? '<span class="muted">Sesión actual</span>'
              : `<button class="btn btn-primary btn-sm" type="button" data-edit-user="${esc(usuario.id)}" data-user-json="${userJson}">Editar</button>`}</td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="4" class="empty">No hay usuarios para este rol.</td></tr>';
  } catch (err) {
    tabla.innerHTML = '<tr><td colspan="4" class="empty">No se pudo cargar la lista de usuarios.</td></tr>';
    toast(err.message);
  }
}

async function onEditarUsuario(e) {
  const button = e.target.closest('[data-edit-user]');
  if (!button) return;

  const usuarioId = Number(button.dataset.editUser);
  if (!Number.isInteger(usuarioId) || usuarioId === Number(state.user.usuarioId)) return;

  try {
    const usuario = await api.getUsuario(usuarioId);
    abrirDialogoUsuario({ ...usuario, id: usuarioId });
  } catch (err) {
    const fallbackUsuario = JSON.parse(decodeURIComponent(button.dataset.userJson || '{}'));
    abrirDialogoUsuario({ ...fallbackUsuario, id: usuarioId });
    toast(err.message);
  }
}

async function onGuardarUsuarioEditado(e) {
  e.preventDefault();
  const form = e.target;
  const submitButton = form.querySelector('[type="submit"]');
  const usuarioId = Number($('#editarUsuarioId')?.value);
  if (!Number.isInteger(usuarioId)) return;

  const payload = {
    identificador: $('#editarUsuarioIdentificador')?.value.trim() || '',
    nombre: $('#editarUsuarioNombre')?.value.trim() || '',
    rol: $('#editarUsuarioRol')?.value || 'alumno',
    carrera: $('#editarUsuarioCarrera')?.value?.trim() || null,
  };

  const password = $('#editarUsuarioPassword')?.value;
  if (password && password.trim()) payload.password = password;

  if (!payload.identificador || !payload.nombre) {
    toast('Completa identificador y nombre antes de guardar.');
    return;
  }

  if (submitButton) submitButton.disabled = true;
  try {
    const resultado = await api.actualizarUsuario(usuarioId, payload);
    toast(resultado.mensaje || 'Usuario actualizado correctamente');
    $('#editarUsuarioDialog')?.close();
    await renderListaUsuarios();
  } catch (err) {
    toast(err.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

async function onBorrarUsuarioDesdeDialog() {
  const button = $('#borrarUsuarioBtn');
  const usuarioId = Number($('#editarUsuarioId')?.value);
  if (!Number.isInteger(usuarioId) || usuarioId === Number(state.user.usuarioId)) return;
  if (!confirm('¿Eliminar permanentemente este usuario?')) return;

  if (button) button.disabled = true;
  try {
    const resultado = await api.eliminarUsuario(usuarioId);
    toast(resultado.mensaje || 'Usuario eliminado correctamente');
    $('#editarUsuarioDialog')?.close();
    await renderListaUsuarios();
  } catch (err) {
    toast(err.message);
  } finally {
    if (button) button.disabled = false;
  }
}

/* ----- Admin: Resumen ----- */
async function renderResumen() {
  const tabla = $('#resumenTabla');
  if (tabla) {
    tabla.innerHTML = '<tr><td colspan="6" class="empty">La consulta del resumen aún no está conectada.</td></tr>';
  }
}

/* ---------- Arranque ---------- */
document.addEventListener('DOMContentLoaded', () => ($('#loginForm') ? initLogin() : initDashboard()));