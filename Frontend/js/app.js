const API = "http://localhost:3000/api";

const TABLAS = {
  clientes: "Clientes",
  mascotas: "Mascotas",
  consultas: "Consultas",
  servicios: "Vacunación",
  vacunacion: "Vacunación",
  expedientes: "Expedientes",
  cobros: "Cobros",
  productos_medicamentos: "Productos y medicamentos",
  hospitalizacion: "Hospitalización",
  hospedaje: "Hospedaje",
  veterinarios: "Veterinarios",
  usuarios: "Usuarios"
};

const CLAVES_PRIMARIAS = {
  clientes: "id_cliente",
  mascotas: "id_mascota",
  consultas: "id_consulta",
  servicios: "id_servicio",
  vacunacion: "id_vacunacion",
  expedientes: "id_expediente",
  cobros: "id_cobro",
  productos_medicamentos: "id_producto",
  hospitalizacion: "id_hospitalizacion",
  hospedaje: "id_hospedaje",
  veterinarios: "id_veterinario",
  usuarios: "id_usuario"
};

const ACCESO = {
  administrador: {
    clientes: ["select", "insert", "update", "delete"],
    mascotas: ["select", "insert", "update", "delete"],
    consultas: ["select", "insert", "update", "delete"],
    servicios: ["select", "insert", "update", "delete"],
    vacunacion: ["select", "insert", "update", "delete"],
    expedientes: ["select", "insert", "update", "delete"],
    cobros: ["select", "insert", "update", "delete"],
    productos_medicamentos: ["select", "insert", "update", "delete"],
    hospitalizacion: ["select", "insert", "update", "delete"],
    hospedaje: ["select", "insert", "update", "delete"],
    veterinarios: ["select", "insert", "update", "delete"],
    usuarios: ["select", "insert", "update", "delete"]
  },
  veterinario: {
    consultas: ["select", "insert", "update"],
    vacunacion: ["select", "insert", "update"],
    hospitalizacion: ["select", "insert", "update"],
    expedientes: ["select", "insert", "update"],
    mascotas: ["select", "insert", "update"],
    productos_medicamentos: ["select", "insert", "update"]
  },
  recepcionista: {
    clientes: ["select", "insert"],
    mascotas: ["select", "insert"],
    hospedaje: ["select", "insert"],
    servicios: ["select", "insert"],
    cobros: ["select", "insert"]
  },
  auxiliar: {
    hospedaje: ["select", "update"],
    hospitalizacion: ["select", "update"],
    mascotas: ["select", "update"]
  }
};

const $ = selector => document.querySelector(selector);

let clienteAuth = null;
let sesionActual = null;
let rolActual = null;
let tablaActual = null;
let registros = [];
let columnas = [];
let registroEditando = null;

function escapar(valor) {
  return String(valor ?? "—").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
}

function normalizarRol(rol) {
  const r = String(rol || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  return ({
    admin: "administrador",
    administrador: "administrador",
    veterinario: "veterinario",
    medico: "veterinario",
    recepcion: "recepcionista",
    recepcionista: "recepcionista",
    auxiliar: "auxiliar"
  })[r] || "";
}

function tienePermiso(tabla, accion) {
  return Boolean(ACCESO[rolActual]?.[tabla]?.includes(accion));
}

function aviso(mensaje) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = mensaje;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 4500);
}

function mostrarLogin(mensaje = "") {
  document.body.classList.add("logged-out");
  if ($("#loginView")) $("#loginView").hidden = false;
  if ($("#loginMessage")) $("#loginMessage").textContent = mensaje;
}

function mostrarAplicacion() {
  document.body.classList.remove("logged-out");
  if ($("#loginView")) $("#loginView").hidden = true;
  if ($("#loginMessage")) $("#loginMessage").textContent = "";
}

function crearClienteAuth() {
  const config = window.APP_CONFIG || {};
  const url = config.SUPABASE_URL;
  const key = config.SUPABASE_PUBLISHABLE_KEY ||
              config.SUPABASE_ANON_KEY ||
              config.SUPABASE_KEY;

  if (!url || !key || key.includes("PEGA_AQUI")) {
    throw new Error("Revisa la configuración de Supabase en config.js.");
  }
  if (!window.supabase?.createClient) {
    throw new Error("No se pudo cargar la biblioteca de Supabase.");
  }
  return window.supabase.createClient(url, key);
}

async function solicitar(ruta, opciones = {}) {
  if (!sesionActual?.access_token) {
    throw new Error("La sesión terminó. Inicia sesión nuevamente.");
  }

  const headers = {
    Authorization: `Bearer ${sesionActual.access_token}`,
    ...(opciones.body ? { "Content-Type": "application/json" } : {})
  };

  const respuesta = await fetch(`${API}${ruta}`, {
    ...opciones,
    headers
  });

  const texto = await respuesta.text();
  let datos = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = { error: texto };
  }

  if (!respuesta.ok) {
    throw new Error(datos?.error || datos?.message || `Error ${respuesta.status}`);
  }
  return datos;
}

function cerrarModal() {
  $("#recordDialog")?.close();
}

async function iniciarSesion(evento) {
  evento.preventDefault();
  const boton = $("#loginButton");
  const correo = $("#loginEmail")?.value.trim();
  const password = $("#loginPassword")?.value;

  boton.disabled = true;
  boton.textContent = "Validando...";

  try {
    const { data, error } = await clienteAuth.auth.signInWithPassword({
      email: correo,
      password
    });
    if (error) throw error;
    await cargarPerfil(data.session);
  } catch (error) {
    mostrarLogin(`No se pudo iniciar sesión: ${error.message}`);
  } finally {
    boton.disabled = false;
    boton.textContent = "Entrar";
  }
}

async function cargarPerfil(sesion) {
  sesionActual = sesion;
  const { data, error } = await clienteAuth
    .from("user_roles")
    .select("role")
    .eq("user_id", sesion.user.id)
    .maybeSingle();

  if (error) {
    mostrarLogin(`No se pudo consultar el rol: ${error.message}`);
    return;
  }

  rolActual = normalizarRol(data?.role);
  if (!rolActual) {
    await clienteAuth.auth.signOut();
    sesionActual = null;
    mostrarLogin("La cuenta no tiene un rol válido.");
    return;
  }

  if ($("#userName")) $("#userName").textContent = sesion.user.email;
  mostrarAplicacion();

  // Oculta el módulo Inicio existente en el HTML.
  if ($("#homeView")) {
    $("#homeView").hidden = true;
    $("#homeView").style.display = "none";
  }

  construirMenu();
  const primera = Object.keys(TABLAS).find(t => tienePermiso(t, "select"));
  if (primera) abrirSeccion(primera);
}

function construirMenu() {
  const nav = $("#nav");
  if (!nav) return;

  nav.innerHTML = Object.entries(TABLAS)
    .filter(([tabla]) => tienePermiso(tabla, "select"))
    .map(([tabla, nombre]) => `
      <button class="nav-item" type="button"
        data-seccion="${escapar(tabla)}">
        <span class="nav-label">${escapar(nombre)}</span>
      </button>
    `).join("");
}

function abrirSeccion(tabla) {
  if (!TABLAS[tabla] || !tienePermiso(tabla, "select")) return;

  tablaActual = tabla;
  registroEditando = null;

  document.querySelectorAll(".nav-item").forEach(b => {
    b.classList.toggle("active", b.dataset.seccion === tabla);
  });

  if ($("#homeView")) {
    $("#homeView").hidden = true;
    $("#homeView").style.display = "none";
  }
  if ($("#moduleView")) $("#moduleView").hidden = false;
  if ($("#pageTitle")) $("#pageTitle").textContent = TABLAS[tabla];
  if ($("#sectionTitle")) $("#sectionTitle").textContent = TABLAS[tabla];
  if ($("#sectionDescription")) $("#sectionDescription").textContent = "Registros";
  if ($("#search")) $("#search").value = "";

  const add = $("#addBtn");
  if (add) {
    add.textContent = "Nuevo registro";
    add.hidden = !tienePermiso(tabla, "insert");
  }
  cargarTabla();
}

async function cargarTabla() {
  const vacio = $("#empty");
  if (vacio) vacio.textContent = "Cargando…";
  if ($("#thead")) $("#thead").innerHTML = "";
  if ($("#tbody")) $("#tbody").innerHTML = "";

  try {
    const r = await solicitar(`/${encodeURIComponent(tablaActual)}?select=*`);
    registros = Array.isArray(r) ? r : (r?.data || []);
    columnas = registros.length ? Object.keys(registros[0]) : [];

    if ($("#status")) {
      $("#status").textContent = "Conectado";
      $("#status").classList.add("ok");
    }
    dibujarTabla();
  } catch (error) {
    console.error(error);
    registros = [];
    columnas = [];
    if ($("#status")) {
      $("#status").textContent = "Error";
      $("#status").classList.remove("ok");
    }
    if (vacio) vacio.textContent = `No se pudieron cargar los datos: ${error.message}`;
  }
}

function listaFiltrada() {
  const q = $("#search")?.value.trim().toLowerCase() || "";
  return q
    ? registros.filter(r => JSON.stringify(r).toLowerCase().includes(q))
    : registros;
}

function dibujarTabla() {
  const head = $("#thead");
  const body = $("#tbody");
  const empty = $("#empty");
  if (!head || !body || !empty) return;

  const lista = listaFiltrada();
  const acciones = tienePermiso(tablaActual, "update") ||
                   tienePermiso(tablaActual, "delete");

  head.innerHTML = columnas.length ? `<tr>
    ${columnas.map(c => `<th>${escapar(c.replaceAll("_", " "))}</th>`).join("")}
    ${acciones ? "<th>Acciones</th>" : ""}
  </tr>` : "";

  body.innerHTML = lista.map((registro, i) => {
    const celdas = columnas.map(c => {
      const v = registro[c];
      return `<td>${escapar(typeof v === "object" && v ? JSON.stringify(v) : v)}</td>`;
    }).join("");

    let botones = "";
    if (tienePermiso(tablaActual, "update")) {
      botones += `<button class="icon-btn" type="button" data-editar="${i}">Editar</button>`;
    }
    if (tienePermiso(tablaActual, "delete")) {
      botones += `<button class="icon-btn" type="button" data-eliminar="${i}">Eliminar</button>`;
    }

    return `<tr>${celdas}${acciones ? `<td><div class="actions">${botones}</div></td>` : ""}</tr>`;
  }).join("");

  empty.textContent = lista.length
    ? ""
    : registros.length ? "No hay resultados." : "No hay registros visibles.";
}

function tipoCampo(columna) {
  const c = columna.toLowerCase();
  if (/fecha/.test(c)) return "date";
  if (/hora/.test(c)) return "time";
  if (/correo|email/.test(c)) return "email";
  if (/telefono|tel/.test(c)) return "tel";
  if (/precio|costo|total|cantidad|peso|edad|stock|descuento|adeudos|^id_/.test(c)) {
    return "number";
  }
  return "text";
}

function abrirFormulario(registro = null) {
  const accion = registro ? "update" : "insert";
  if (!tienePermiso(tablaActual, accion)) {
    aviso("Tu rol no tiene permiso para esta acción.");
    return;
  }
  if (!columnas.length) {
    aviso("No se encontraron columnas para mostrar.");
    return;
  }

  registroEditando = registro;
  const pk = CLAVES_PRIMARIAS[tablaActual];
  const campos = registro ? columnas : columnas.filter(c => c !== pk);

  if ($("#formTitle")) {
    $("#formTitle").textContent = registro ? "Editar registro" : "Nuevo registro";
  }

  $("#fields").innerHTML = campos.map(c => {
    const tipo = tipoCampo(c);
    let valor = registro?.[c] ?? "";
    if (tipo === "date" && valor) valor = String(valor).slice(0, 10);
    if (tipo === "time" && valor) valor = String(valor).slice(0, 5);

    return `<div class="field">
      <label for="campo-${escapar(c)}">${escapar(c.replaceAll("_", " "))}</label>
      <input id="campo-${escapar(c)}" name="${escapar(c)}"
        type="${tipo}" value="${escapar(valor)}"
        ${registro && c === pk ? "readonly" : ""}
        ${tipo === "number" ? 'step="any"' : ""}>
    </div>`;
  }).join("");

  $("#recordDialog").showModal();
}

function leerFormulario() {
  const datos = Object.fromEntries(new FormData($("#recordForm")));
  for (const [campo, valor] of Object.entries(datos)) {
    if (valor === "") {
      delete datos[campo];
    } else if (document.querySelector(`[name="${CSS.escape(campo)}"]`)?.type === "number") {
      datos[campo] = Number(valor);
    }
  }
  return datos;
}

function idDelRegistro(registro) {
  const pk = CLAVES_PRIMARIAS[tablaActual];
  return registro?.[pk];
}

function filtroId(id) {
  const pk = CLAVES_PRIMARIAS[tablaActual];
  return `?${encodeURIComponent(pk)}=eq.${encodeURIComponent(id)}`;
}

async function guardarRegistro(evento) {
  evento.preventDefault();

  const editando = Boolean(registroEditando);
  const accion = editando ? "update" : "insert";
  if (!tienePermiso(tablaActual, accion)) {
    aviso("Tu rol no tiene permiso para esta acción.");
    return;
  }

  const datos = leerFormulario();
  const pk = CLAVES_PRIMARIAS[tablaActual];

  if (!editando) delete datos[pk];

  try {
    if (editando) {
      const id = idDelRegistro(registroEditando);
      const r = await solicitar(
        `/dual/${encodeURIComponent(tablaActual)}${filtroId(id)}`,
        { method: "PATCH", body: JSON.stringify(datos) }
      );

      cerrarModal();
      aviso(r?.supabaseSaved && r?.mongodbSaved
        ? "Registro actualizado en ambas bases."
        : "Revisa la sincronización: una base no confirmó el cambio.");
    } else {
      const r = await solicitar(`/dual/${encodeURIComponent(tablaActual)}`, {
        method: "POST",
        body: JSON.stringify(datos)
      });

      cerrarModal();
      aviso(r?.supabaseSaved && r?.mongodbSaved
        ? "Registro guardado en ambas bases."
        : "Se guardó parcialmente. No lo vuelvas a registrar; revisa el backend.");
    }

    await cargarTabla();
  } catch (error) {
    console.error(error);
    aviso(`No se pudo guardar: ${error.message}`);
  }
}

async function eliminarRegistro(registro) {
  if (!tienePermiso(tablaActual, "delete")) {
    aviso("Tu rol no puede eliminar registros.");
    return;
  }
  if (!confirm("¿Eliminar este registro de ambas bases?")) return;

  try {
    const id = idDelRegistro(registro);
    const r = await solicitar(
      `/dual/${encodeURIComponent(tablaActual)}${filtroId(id)}`,
      { method: "DELETE" }
    );

    aviso(r?.supabaseSaved && r?.mongodbSaved
      ? "Registro eliminado de ambas bases."
      : "No se confirmó la eliminación en ambas bases.");
    await cargarTabla();
  } catch (error) {
    console.error(error);
    aviso(`No se pudo eliminar: ${error.message}`);
  }
}

async function cerrarSesion() {
  await clienteAuth.auth.signOut();
  sesionActual = null;
  rolActual = null;
  tablaActual = null;
  registros = [];
  columnas = [];
  mostrarLogin();
}

function prepararEventos() {
  $("#loginForm")?.addEventListener("submit", iniciarSesion);
  $("#logoutButton")?.addEventListener("click", cerrarSesion);
  $("#nav")?.addEventListener("click", e => {
    const b = e.target.closest("[data-seccion]");
    if (b) abrirSeccion(b.dataset.seccion);
  });
  $("#addBtn")?.addEventListener("click", () => abrirFormulario());
  $("#closeDialog")?.addEventListener("click", cerrarModal);
  $("#cancelBtn")?.addEventListener("click", cerrarModal);
  $("#search")?.addEventListener("input", dibujarTabla);
  $("#recordForm")?.addEventListener("submit", guardarRegistro);

  $("#tbody")?.addEventListener("click", e => {
    const editar = e.target.closest("[data-editar]");
    const eliminar = e.target.closest("[data-eliminar]");
    const lista = listaFiltrada();

    if (editar) abrirFormulario(lista[Number(editar.dataset.editar)]);
    if (eliminar) eliminarRegistro(lista[Number(eliminar.dataset.eliminar)]);
  });
}

async function iniciarSistema() {
  prepararEventos();

  // Oculta Inicio y cualquier botón de cambio de base que haya quedado en el HTML.
  if ($("#homeView")) {
    $("#homeView").hidden = true;
    $("#homeView").style.display = "none";
  }
  document.querySelectorAll("#mongoToggleButton, [data-mongo-toggle]")
    .forEach(b => b.remove());

  try {
    clienteAuth = crearClienteAuth();

    clienteAuth.auth.onAuthStateChange((evento, sesion) => {
      sesionActual = sesion;
      if (evento === "SIGNED_OUT" || !sesion) {
        rolActual = null;
        mostrarLogin();
      }
    });

    const { data, error } = await clienteAuth.auth.getSession();
    if (error) throw error;

    if (data.session) await cargarPerfil(data.session);
    else mostrarLogin();
  } catch (error) {
    console.error(error);
    mostrarLogin(error.message);
  }
}

iniciarSistema();