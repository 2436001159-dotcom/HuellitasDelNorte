const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const express = require("express");
const cors = require("cors");
const { MongoClient } = require("mongodb");

const app = express();
const PORT = Number(process.env.PORT || 3000);

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_KEY;

const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DATABASE = process.env.MONGODB_DATABASE || "HuellitasDelNorte";

const mongoClient = new MongoClient(MONGODB_URI || "");

const TABLAS = {
  clientes: { coleccion: "Clientes", pk: "id_cliente" },
  cobros: { coleccion: "Cobros", pk: "id_cobro" },
  consultas: { coleccion: "Consultas", pk: "id_consulta" },
  expedientes: { coleccion: "Expedientes", pk: "id_expediente" },
  hospedaje: { coleccion: "Hospedaje", pk: "id_hospedaje" },
  hospitalizacion: {
    coleccion: "Hospitalizacion",
    pk: "id_hospitalizacion"
  },
  mascotas: { coleccion: "Mascotas", pk: "id_mascota" },
  productos_medicamentos: {
    coleccion: "Productos_medicamentos",
    pk: "id_producto"
  },
  servicios: { coleccion: "Servicios", pk: "id_servicio" },
  usuarios: { coleccion: "Usuarios", pk: "id_usuario" },
  vacunacion: { coleccion: "Vacunacion", pk: "id_vacunacion" },
  veterinarios: { coleccion: "Veterinarios", pk: "id_veterinario" }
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

app.use(cors({
  origin: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Authorization", "Content-Type", "apikey"]
}));

app.use(express.json({ limit: "1mb" }));

function normalizarRol(rol) {
  const valor = String(rol || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

  const equivalencias = {
    admin: "administrador",
    administrador: "administrador",
    veterinario: "veterinario",
    medico: "veterinario",
    recepcion: "recepcionista",
    recepcionista: "recepcionista",
    auxiliar: "auxiliar"
  };

  return equivalencias[valor] || "";
}

function puede(rol, tabla, accion) {
  return Boolean(ACCESO[rol]?.[tabla]?.includes(accion));
}

function obtenerTabla(nombre) {
  return TABLAS[String(nombre || "").toLowerCase()] || null;
}

function convertirIdMongo(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) && String(valor).trim() !== ""
    ? numero
    : valor;
}

async function leerRespuesta(respuesta) {
  const texto = await respuesta.text();

  if (!texto) return null;

  try {
    return JSON.parse(texto);
  } catch {
    return { error: texto };
  }
}

async function validarSesion(req) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Falta configurar Supabase en Backend/.env.");
  }

  const autorizacion = req.headers.authorization || "";
  const token = autorizacion.startsWith("Bearer ")
    ? autorizacion.slice(7)
    : "";

  if (!token) {
    const error = new Error("Inicia sesión para continuar.");
    error.status = 401;
    throw error;
  }

  const respuestaUsuario = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`
    }
  });

  const usuario = await leerRespuesta(respuestaUsuario);

  if (!respuestaUsuario.ok || !usuario?.id) {
    const error = new Error("La sesión no es válida. Inicia sesión nuevamente.");
    error.status = 401;
    throw error;
  }

  const rolesUrl = new URL(`${SUPABASE_URL}/rest/v1/user_roles`);
  rolesUrl.searchParams.set("user_id", `eq.${usuario.id}`);
  rolesUrl.searchParams.set("select", "role");
  rolesUrl.searchParams.set("limit", "1");

  const respuestaRol = await fetch(rolesUrl, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`
    }
  });

  const roles = await leerRespuesta(respuestaRol);

  if (!respuestaRol.ok) {
    const error = new Error(
      roles?.message || roles?.error || "No se pudo consultar tu rol."
    );
    error.status = respuestaRol.status;
    throw error;
  }

  const rol = normalizarRol(Array.isArray(roles) ? roles[0]?.role : "");

  if (!rol) {
    const error = new Error("La cuenta no tiene un rol válido asignado.");
    error.status = 403;
    throw error;
  }

  return { token, usuario, rol };
}

function crearUrlSupabase(tabla, parametros = {}) {
  const url = new URL(`${SUPABASE_URL}/rest/v1/${tabla}`);

  for (const [llave, valor] of Object.entries(parametros)) {
    if (valor !== undefined && valor !== null) {
      url.searchParams.set(llave, String(valor));
    }
  }

  return url;
}

async function solicitarSupabase({ tabla, token, metodo, parametros, cuerpo }) {
  const encabezados = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${token}`,
    Prefer: "return=representation"
  };

  if (cuerpo !== undefined) {
    encabezados["Content-Type"] = "application/json";
  }

  const respuesta = await fetch(
    crearUrlSupabase(tabla, parametros),
    {
      method: metodo,
      headers: encabezados,
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
    }
  );

  const datos = await leerRespuesta(respuesta);

  if (!respuesta.ok) {
    const error = new Error(
      datos?.message ||
      datos?.error_description ||
      datos?.error ||
      `Supabase respondió con error ${respuesta.status}.`
    );
    error.status = respuesta.status;
    throw error;
  }

  return datos;
}

function responderError(res, error) {
  console.error(error);

  res.status(error.status || 500).json({
    error: error.message || "Error interno del servidor."
  });
}

function obtenerIdDeConsulta(req, pk) {
  const filtro = req.query[pk];

  if (typeof filtro !== "string" || !filtro.startsWith("eq.")) {
    const error = new Error(`Falta el filtro ${pk}=eq.ID.`);
    error.status = 400;
    throw error;
  }

  return convertirIdMongo(filtro.slice(3));
}

function quitarClavePrimaria(documento, pk) {
  const copia = { ...documento };
  delete copia[pk];
  delete copia._id;
  return copia;
}

/* Comprobar que el backend y MongoDB están conectados. */
app.get("/api/health", async (_req, res) => {
  res.json({ estado: "ok", mensaje: "Backend listo." });
});

app.get("/api/mongo/health", async (_req, res) => {
  try {
    await mongoClient.db(MONGODB_DATABASE).command({ ping: 1 });

    res.json({
      estado: "ok",
      mongodb: "conectado",
      database: MONGODB_DATABASE
    });
  } catch (error) {
    responderError(res, error);
  }
});

/* Consultar registros de Supabase. */
app.get("/api/:tabla", async (req, res) => {
  try {
    const nombreTabla = String(req.params.tabla).toLowerCase();
    const definicion = obtenerTabla(nombreTabla);

    if (!definicion) {
      return res.status(404).json({ error: "La tabla no está permitida." });
    }

    const { token, rol } = await validarSesion(req);

    if (!puede(rol, nombreTabla, "select")) {
      return res.status(403).json({
        error: "Tu rol no tiene permiso para consultar esta tabla."
      });
    }

    const parametros = { ...req.query };
    if (!parametros.select) parametros.select = "*";

    const datos = await solicitarSupabase({
      tabla: nombreTabla,
      token,
      metodo: "GET",
      parametros
    });

    res.json({ data: Array.isArray(datos) ? datos : [] });
  } catch (error) {
    responderError(res, error);
  }
});

/* Crear en Supabase y copiar a MongoDB. */
app.post("/api/dual/:tabla", async (req, res) => {
  try {
    const nombreTabla = String(req.params.tabla).toLowerCase();
    const definicion = obtenerTabla(nombreTabla);

    if (!definicion) {
      return res.status(404).json({ error: "La tabla no está permitida." });
    }

    const { token, rol } = await validarSesion(req);

    if (!puede(rol, nombreTabla, "insert")) {
      return res.status(403).json({
        error: "Tu rol no tiene permiso para agregar en esta tabla."
      });
    }

    const datos = quitarClavePrimaria(req.body || {}, definicion.pk);

    const filas = await solicitarSupabase({
      tabla: nombreTabla,
      token,
      metodo: "POST",
      parametros: { select: "*" },
      cuerpo: datos
    });

    const fila = Array.isArray(filas) ? filas[0] : null;

    if (!fila || fila[definicion.pk] === undefined) {
      return res.status(502).json({
        error: "Supabase no devolvió el ID generado. No se copió a MongoDB."
      });
    }

    try {
      const id = convertirIdMongo(fila[definicion.pk]);

      await mongoClient
        .db(MONGODB_DATABASE)
        .collection(definicion.coleccion)
        .updateOne(
          { [definicion.pk]: id },
          { $set: fila },
          { upsert: true }
        );

      return res.status(201).json({
        supabaseSaved: true,
        mongodbSaved: true,
        data: fila
      });
    } catch (errorMongo) {
      return res.status(200).json({
        supabaseSaved: true,
        mongodbSaved: false,
        data: fila,
        warning: errorMongo.message
      });
    }
  } catch (error) {
    responderError(res, error);
  }
});

/* Editar en Supabase y actualizar la copia en MongoDB. */
app.patch("/api/dual/:tabla", async (req, res) => {
  let definicion;
  let nombreTabla;
  let token;
  let parametros;
  let id;
  let filaAnterior;

  try {
    nombreTabla = String(req.params.tabla).toLowerCase();
    definicion = obtenerTabla(nombreTabla);

    if (!definicion) {
      return res.status(404).json({ error: "La tabla no está permitida." });
    }

    const sesion = await validarSesion(req);
    token = sesion.token;

    if (!puede(sesion.rol, nombreTabla, "update")) {
      return res.status(403).json({
        error: "Tu rol no tiene permiso para editar esta tabla."
      });
    }

    id = obtenerIdDeConsulta(req, definicion.pk);
    parametros = {
      [definicion.pk]: `eq.${id}`,
      select: "*"
    };

    const existentes = await solicitarSupabase({
      tabla: nombreTabla,
      token,
      metodo: "GET",
      parametros: {
        [definicion.pk]: `eq.${id}`,
        select: "*"
      }
    });

    filaAnterior = Array.isArray(existentes) ? existentes[0] : null;

    if (!filaAnterior) {
      return res.status(404).json({ error: "No se encontró el registro." });
    }

    const cambios = quitarClavePrimaria(req.body || {}, definicion.pk);

    const filasActualizadas = await solicitarSupabase({
      tabla: nombreTabla,
      token,
      metodo: "PATCH",
      parametros,
      cuerpo: cambios
    });

    const filaActualizada = Array.isArray(filasActualizadas)
      ? filasActualizadas[0]
      : null;

    if (!filaActualizada) {
      return res.status(404).json({ error: "Supabase no actualizó el registro." });
    }

    try {
      await mongoClient
        .db(MONGODB_DATABASE)
        .collection(definicion.coleccion)
        .replaceOne(
          { [definicion.pk]: id },
          filaActualizada,
          { upsert: true }
        );

      return res.json({
        supabaseSaved: true,
        mongodbSaved: true,
        data: filaActualizada
      });
    } catch (errorMongo) {
      let revertido = false;

      try {
        await solicitarSupabase({
          tabla: nombreTabla,
          token,
          metodo: "PATCH",
          parametros: { [definicion.pk]: `eq.${id}` },
          cuerpo: quitarClavePrimaria(filaAnterior, definicion.pk)
        });
        revertido = true;
      } catch (errorReversion) {
        console.error("No se pudo revertir el cambio de Supabase:", errorReversion);
      }

      return res.status(200).json({
        supabaseSaved: !revertido,
        mongodbSaved: false,
        reverted: revertido,
        warning: errorMongo.message
      });
    }
  } catch (error) {
    responderError(res, error);
  }
});

/* Eliminar de MongoDB y Supabase. Si Supabase falla, se restaura MongoDB. */
app.delete("/api/dual/:tabla", async (req, res) => {
  try {
    const nombreTabla = String(req.params.tabla).toLowerCase();
    const definicion = obtenerTabla(nombreTabla);

    if (!definicion) {
      return res.status(404).json({ error: "La tabla no está permitida." });
    }

    const { token, rol } = await validarSesion(req);

    if (!puede(rol, nombreTabla, "delete")) {
      return res.status(403).json({
        error: "Tu rol no tiene permiso para eliminar de esta tabla."
      });
    }

    const id = obtenerIdDeConsulta(req, definicion.pk);
    const coleccion = mongoClient
      .db(MONGODB_DATABASE)
      .collection(definicion.coleccion);

    const filaSupabase = await solicitarSupabase({
      tabla: nombreTabla,
      token,
      metodo: "GET",
      parametros: {
        [definicion.pk]: `eq.${id}`,
        select: "*"
      }
    });

    const registroSupabase = Array.isArray(filaSupabase)
      ? filaSupabase[0]
      : null;

    if (!registroSupabase) {
      return res.status(404).json({ error: "No se encontró el registro." });
    }

    const copiaMongo = await coleccion.findOne({ [definicion.pk]: id });

    if (copiaMongo) {
      await coleccion.deleteOne({ [definicion.pk]: id });
    }

    try {
      await solicitarSupabase({
        tabla: nombreTabla,
        token,
        metodo: "DELETE",
        parametros: { [definicion.pk]: `eq.${id}` }
      });

      return res.json({
        supabaseSaved: true,
        mongodbSaved: true,
        deleted: true
      });
    } catch (errorSupabase) {
      if (copiaMongo) {
        try {
          await coleccion.insertOne(copiaMongo);
        } catch (errorRestauracion) {
          console.error("No se pudo restaurar el documento MongoDB:", errorRestauracion);
        }
      }

      throw errorSupabase;
    }
  } catch (error) {
    responderError(res, error);
  }
});

app.use((error, _req, res, _next) => {
  responderError(res, error);
});

async function iniciarServidor() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error(
      "Falta SUPABASE_URL o SUPABASE_PUBLISHABLE_KEY en Backend/.env."
    );
  }

  if (!MONGODB_URI) {
    throw new Error("Falta MONGODB_URI en Backend/.env.");
  }

  await mongoClient.connect();

  app.listen(PORT, () => {
    console.log(`Backend listo en http://localhost:${PORT}`);
    console.log(`MongoDB conectado a la base ${MONGODB_DATABASE}`);
  });
}

iniciarServidor().catch(error => {
  console.error("No se pudo iniciar el backend:", error.message);
  process.exit(1);
});