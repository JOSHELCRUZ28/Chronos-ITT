# FastAPI crea la API; Depends inyecta recursos y HTTPException genera errores HTTP controlados.
from fastapi import FastAPI, HTTPException, Depends, Header, Query
# Middleware para controlar llamadas desde aplicaciones alojadas en otros origenes.
from fastapi.middleware.cors import CORSMiddleware
# BaseModel define y valida la estructura de los datos recibidos en las peticiones.
from pydantic import BaseModel, Field
# Optional permite indicar tipos que pueden ser None.
from typing import List, Optional
# pyodbc conecta Python con SQL Server mediante un controlador ODBC.
import pyodbc
import base64
import hashlib
import hmac
import secrets
import string

from datetime import datetime


app = FastAPI(title="Chronos ITT API", version="1.0")


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


DB_CONFIG = (
    "DRIVER={ODBC Driver 17 for SQL Server};"
    "SERVER=DESKTOP-47GDGOF\\SQLEXPRESS;"
    "DATABASE=ChronosPruebas;"
    "Trusted_Connection=yes;"  
)

def get_db():
    """Abre una conexion por peticion y garantiza su cierre al finalizar."""
    conn = pyodbc.connect(DB_CONFIG)
    try:
        yield conn  
    finally:
        conn.close()  

def get_current_usuario_id(authorization: Optional[str] = Header(default=None)) -> int:
    """Obtiene el usuario de la sesión simulada emitida por el endpoint de login."""
    prefix = "Bearer jwt-token-simulado-"
    if not authorization or not authorization.startswith(prefix):
        raise HTTPException(status_code=401, detail="Debes iniciar sesión para continuar.")
    try:
        return int(authorization[len(prefix):])
    except ValueError:
        raise HTTPException(status_code=401, detail="La sesión no es válida.")


class LoginSchema(BaseModel):
    usuario: str  
    password: str

class SesionSchema(BaseModel):
    materiaId: int
    unidadId: Optional[int] = None

class CrearMateriaSchema(BaseModel):
    nombre: str
    horario: str
    max_alumnos: int
    por_unidades: bool = False
    unidades: List[str] = Field(default_factory=list)

class UnirseMateriaSchema(BaseModel):
    codigo_unirse: str

class AsistenciaSchema(BaseModel):
    sesionId: int  
    token: str
    materiaId: Optional[int] = None

class JustificarSchema(BaseModel):
    motivo: str

class CrearUsuarioSchema(BaseModel):
    identificador: str
    nombre: str
    password: str
    rol: str 
    carrera: Optional[str] = None

class ActualizarUsuarioSchema(BaseModel):
    identificador: Optional[str] = None
    nombre: Optional[str] = None
    password: Optional[str] = None
    rol: Optional[str] = None
    carrera: Optional[str] = None

PASSWORD_HASH_ITERATIONS = 310_000

def hash_password(password: str) -> str:
    """Genera un hash PBKDF2 con sal aleatoria para almacenar contraseñas."""
    salt = secrets.token_bytes(16)
    derived_key = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_HASH_ITERATIONS
    )
    salt_encoded = base64.urlsafe_b64encode(salt).decode("ascii").rstrip("=")
    key_encoded = base64.urlsafe_b64encode(derived_key).decode("ascii").rstrip("=")
    return f"pbkdf2_sha256${PASSWORD_HASH_ITERATIONS}${salt_encoded}${key_encoded}"

def verify_password(password: str, stored_value: Optional[str]) -> bool:
    """Verifica hashes PBKDF2 y temporalmente admite contraseñas legacy en texto plano."""
    if not stored_value:
        return False
    if not stored_value.startswith("pbkdf2_sha256$"):
        return hmac.compare_digest(password, stored_value)

    try:
        algorithm, iterations_text, salt_encoded, key_encoded = stored_value.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        iterations = int(iterations_text)
        salt = base64.urlsafe_b64decode(salt_encoded + "=" * (-len(salt_encoded) % 4))
        expected_key = base64.urlsafe_b64decode(key_encoded + "=" * (-len(key_encoded) % 4))
        actual_key = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt, iterations
        )
        return hmac.compare_digest(actual_key, expected_key)
    except (ValueError, TypeError):
        return False

def normalizar_rol(rol: str) -> str:
    """Normaliza los nombres de rol aceptados por el API a los valores del panel."""
    if not rol:
        raise HTTPException(status_code=400, detail="Rol de usuario no válido.")
    rol_normalizado = rol.strip().lower()
    if rol_normalizado in ("admin", "administrador", "administrator"):
        return "admin"
    if rol_normalizado in ("docente", "profesor", "teacher"):
        return "docente"
    if rol_normalizado in ("alumno", "estudiante", "student"):
        return "alumno"
    raise HTTPException(status_code=400, detail="Rol de usuario no válido.")



@app.post("/api/auth/login")
def login(data: LoginSchema, db: pyodbc.Connection = Depends(get_db)):
    """Autentica por identificador y obtiene el nombre de la entidad según el rol."""
    cursor = db.cursor()
    query = """
        SELECT u.id,
               u.identificador,
               u.password_hash,
               u.rol,
               u.docente_id,
               u.alumno_id,
               u.admin_id,
               COALESCE(d.nombre, a.nombre, ad.nombre) AS nombre_completo
        FROM Usuarios u
        LEFT JOIN Docentes d ON d.id = u.docente_id
        LEFT JOIN Alumnos a ON a.id = u.alumno_id
        LEFT JOIN Administradores ad ON ad.id = u.admin_id
        WHERE u.identificador = ?
    """
    cursor.execute(query, (data.usuario.strip(),))
    row = cursor.fetchone()

    if not row or not verify_password(data.password, row[2]):
        raise HTTPException(status_code=401, detail="Identificador o contraseña incorrectos.")

    usuario_id, identificador, _, rol_db, docente_id, alumno_id, admin_id, nombre = row
    if not row[2].startswith("pbkdf2_sha256$"):
        cursor.execute(
            "UPDATE Usuarios SET password_hash = ? WHERE id = ?",
            (hash_password(data.password), usuario_id)
        )
        db.commit()
    rol = normalizar_rol(rol_db)
    entity_id = {"docente": docente_id, "alumno": alumno_id, "admin": admin_id}[rol]
    if entity_id is None or nombre is None:
        raise HTTPException(status_code=401, detail="La cuenta no tiene una entidad asociada válida.")
    return {
        "token": f"jwt-token-simulado-{usuario_id}",
        "usuario": {
            "usuario_id": usuario_id,
            "identificador": identificador,
            "rol": rol,
            "nombre_completo": nombre,
            "docente_id": docente_id,
            "alumno_id": alumno_id,
            "admin_id": admin_id,
            "id": entity_id,
            "nombre": nombre,
            "docenteId": docente_id,
            "alumnoId": alumno_id,
            "adminId": admin_id
        }
    }

@app.get("/api/materias")
def get_materias(
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Devuelve las clases que pertenecen al docente o en las que está inscrito el alumno."""
    cursor = db.cursor()
    cursor.execute(
        "SELECT rol, docente_id, alumno_id FROM Usuarios WHERE id = ?",
        (usuario_id,)
    )
    usuario = cursor.fetchone()
    if usuario is None:
        raise HTTPException(status_code=404, detail="No se encontró el usuario.")

    rol = normalizar_rol(usuario[0])
    if rol == "docente":
        if usuario[1] is None:
            raise HTTPException(status_code=400, detail="La cuenta no tiene un docente asociado.")
        filtro, parametro = "m.docente_id = ?", usuario[1]
    elif rol == "alumno":
        if usuario[2] is None:
            raise HTTPException(status_code=400, detail="La cuenta no tiene un alumno asociado.")
        filtro, parametro = "ma.alumno_id = ?", usuario[2]
    else:
        raise HTTPException(status_code=403, detail="Solo docentes y alumnos pueden consultar clases.")

    porcentaje_select = ""
    parametros = (parametro,)
    if rol == "alumno":
        porcentaje_select = """
               , COALESCE((
                   SELECT CAST(
                       100.0 * SUM(CASE
                           WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('presente', 'present', 'retardo', 'late') THEN 1
                           ELSE 0
                       END) / NULLIF(COUNT(s.id), 0)
                       AS DECIMAL(5, 2)
                   )
                   FROM Sesiones s
                   LEFT JOIN Asistencias a
                       ON a.sesion_id = s.id AND a.alumno_id = ?
                   WHERE s.materia_id = m.id
                     AND (
                         LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
                         OR a.id IS NOT NULL
                     )
               ), 0) AS porcentaje_asistencia
        """
        parametros = (usuario[2], parametro)

    query = f"""
        SELECT DISTINCT m.id, m.nombre, m.horario, m.codigo_unirse, m.max_alumnos,
               m.docente_id, m.por_unidades,
               COUNT(DISTINCT inscritos.alumno_id) AS alumnos_inscritos
               {porcentaje_select}
        FROM Materias m
        LEFT JOIN Materias_Alumnos inscritos ON inscritos.materia_id = m.id
        {"INNER JOIN Materias_Alumnos ma ON ma.materia_id = m.id" if rol == "alumno" else ""}
        WHERE {filtro}
        GROUP BY m.id, m.nombre, m.horario, m.codigo_unirse, m.max_alumnos,
                 m.docente_id, m.por_unidades
        ORDER BY m.nombre
    """
    cursor.execute(query, parametros)
    rows = cursor.fetchall()
    materias = [{
        "id": row[0],
        "nombre": row[1],
        "horario": row[2],
        "codigoUnirse": row[3],
        "max_alumnos": row[4],
        "docenteId": row[5],
        "porUnidades": bool(row[6]),
        "alumnosInscritos": row[7],
        "porcentajeAsistencia": float(row[8]) if rol == "alumno" else None,
        "unidades": [],
    } for row in rows]
    if materias:
        placeholders = ", ".join("?" for _ in materias)
        cursor.execute(
            f"""
            SELECT materia_id, id, numero, nombre
            FROM Unidades
            WHERE materia_id IN ({placeholders})
            ORDER BY materia_id, numero
            """,
            tuple(materia["id"] for materia in materias)
        )
        materias_por_id = {materia["id"]: materia for materia in materias}
        for row in cursor.fetchall():
            materias_por_id[row[0]]["unidades"].append({
                "id": row[1],
                "numero": row[2],
                "nombre": row[3],
            })
    return materias

@app.get("/api/materias/{materia_id}/historial-alumno")
def get_historial_materia_alumno(
    materia_id: int,
    unidad_id: Optional[int] = Query(default=None, gt=0),
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Devuelve el historial de asistencia de la materia para el alumno autenticado."""
    cursor = db.cursor()
    cursor.execute("SELECT rol, alumno_id FROM Usuarios WHERE id = ?", (usuario_id,))
    usuario = cursor.fetchone()
    if usuario is None or normalizar_rol(usuario[0]) != "alumno" or usuario[1] is None:
        raise HTTPException(status_code=403, detail="La cuenta no corresponde a un alumno.")

    alumno_id = usuario[1]
    cursor.execute(
        "SELECT 1 FROM Materias_Alumnos WHERE materia_id = ? AND alumno_id = ?",
        (materia_id, alumno_id)
    )
    if cursor.fetchone() is None:
        raise HTTPException(status_code=403, detail="No estás inscrito en esta materia.")

    filtro_unidad = ""
    parametros_historial = [alumno_id, materia_id]
    if unidad_id is not None:
        cursor.execute(
            "SELECT 1 FROM Unidades WHERE id = ? AND materia_id = ?",
            (unidad_id, materia_id)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No se encontró la unidad de esta materia.")
        filtro_unidad = "AND s.unidad_id = ?"
        parametros_historial.append(unidad_id)

    cursor.execute(
        f"""
        SELECT s.unidad_id,
               CONVERT(VARCHAR(10), s.fecha, 23) AS fecha,
               CONVERT(VARCHAR(5), a.fecha_hora_registro, 108) AS hora_registro,
               CASE
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('presente', 'present') THEN 'Presente'
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('retardo', 'late') THEN 'Retardo'
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('justificado', 'justificada', 'excused') THEN 'Justificada'
                   ELSE 'Falta'
               END AS estado
        FROM Sesiones s
        LEFT JOIN Asistencias a ON a.sesion_id = s.id AND a.alumno_id = ?
        WHERE s.materia_id = ?
          AND (
              LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
              OR a.id IS NOT NULL
          )
          {filtro_unidad}
        ORDER BY s.fecha DESC, s.hora_inicio DESC, s.id DESC
        """,
        tuple(parametros_historial)
    )
    asistencias = [{
        "unidadId": row[0],
        "fecha": row[1],
        "horaRegistro": row[2],
        "estado": row[3],
    } for row in cursor.fetchall()]
    sesiones_con_asistencia = sum(
        asistencia["estado"] in ("Presente", "Retardo") for asistencia in asistencias
    )
    total_sesiones = len(asistencias)
    porcentaje = round(100 * sesiones_con_asistencia / total_sesiones, 2) if total_sesiones else 0
    return {
        "unidadId": unidad_id,
        "porcentajeAsistencia": porcentaje,
        "sesionesConAsistencia": sesiones_con_asistencia,
        "totalSesiones": total_sesiones,
        "asistencias": asistencias,
    }

@app.post("/api/materias")
def crear_materia(
    data: CrearMateriaSchema,
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Crea una clase para el docente autenticado en la cuenta de usuario enviada."""
    nombre, horario = data.nombre.strip(), data.horario.strip()
    if not nombre or not horario:
        raise HTTPException(status_code=400, detail="Nombre y horario son obligatorios.")
    if data.por_unidades and not 1 <= len(data.unidades) <= 10:
        raise HTTPException(status_code=400, detail="Una materia por unidades debe tener de 1 a 10 unidades.")

    cursor = db.cursor()
    cursor.execute(
        "SELECT rol, docente_id FROM Usuarios WHERE id = ?",
        (usuario_id,)
    )
    usuario = cursor.fetchone()
    if usuario is None or normalizar_rol(usuario[0]) != "docente" or usuario[1] is None:
        raise HTTPException(status_code=403, detail="La cuenta no corresponde a un docente.")

    cursor.execute("SELECT TOP 1 id FROM Periodos ORDER BY id DESC")
    periodo = cursor.fetchone()
    if periodo is None:
        raise HTTPException(status_code=409, detail="No hay periodos registrados para crear la clase.")

    alphabet = string.ascii_uppercase + string.digits
    try:
        for _ in range(10):
            codigo = "".join(secrets.choice(alphabet) for _ in range(6))
            try:
                cursor.execute(
                    """
                    INSERT INTO Materias (
                        nombre, docente_id, horario, codigo_unirse, periodo_id, max_alumnos, por_unidades
                    )
                    OUTPUT INSERTED.id
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        nombre, usuario[1], horario, codigo, periodo[0],
                        data.max_alumnos, data.por_unidades
                    )
                )
                materia_id = cursor.fetchone()[0]
                unidades = []
                if data.por_unidades:
                    for numero, nombre_unidad in enumerate(data.unidades, start=1):
                        nombre_unidad = (nombre_unidad or "").strip() or f"Unidad {numero}"
                        cursor.execute(
                            """
                            INSERT INTO Unidades (materia_id, numero, nombre)
                            OUTPUT INSERTED.id
                            VALUES (?, ?, ?)
                            """,
                            (materia_id, numero, nombre_unidad)
                        )
                        unidades.append({
                            "id": cursor.fetchone()[0],
                            "numero": numero,
                            "nombre": nombre_unidad,
                        })
                db.commit()
                return {
                    "id": materia_id,
                    "nombre": nombre,
                    "horario": horario,
                    "max_alumnos": data.max_alumnos,
                    "codigoUnirse": codigo,
                    "docenteId": usuario[1],
                    "alumnosInscritos": 0,
                    "porUnidades": data.por_unidades,
                    "unidades": unidades,
                }
            except pyodbc.IntegrityError:
                db.rollback()
                cursor.execute("SELECT 1 FROM Materias WHERE codigo_unirse = ?", (codigo,))
                if cursor.fetchone() is None:
                    raise
        raise HTTPException(status_code=503, detail="No se pudo generar un código de clase único.")
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al crear la clase: {str(e)}")

@app.delete("/api/materias/{materia_id}")
def eliminar_materia(
    materia_id: int,
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Elimina una materia del docente y sus asistencias, sesiones e inscripciones."""
    cursor = db.cursor()
    try:
        cursor.execute("SELECT rol, docente_id FROM Usuarios WHERE id = ?", (usuario_id,))
        usuario = cursor.fetchone()
        if usuario is None or normalizar_rol(usuario[0]) != "docente" or usuario[1] is None:
            raise HTTPException(status_code=403, detail="La cuenta no corresponde a un docente.")

        docente_id = usuario[1]
        cursor.execute(
            "SELECT 1 FROM Materias WHERE id = ? AND docente_id = ?",
            (materia_id, docente_id)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No se encontró la materia del docente.")

        cursor.execute(
            "DELETE FROM Asistencias WHERE sesion_id IN (SELECT id FROM Sesiones WHERE materia_id = ?)",
            (materia_id,)
        )
        cursor.execute("DELETE FROM Sesiones WHERE materia_id = ?", (materia_id,))
        cursor.execute("DELETE FROM Unidades WHERE materia_id = ?", (materia_id,))
        cursor.execute("DELETE FROM Materias_Alumnos WHERE materia_id = ?", (materia_id,))
        cursor.execute(
            "DELETE FROM Materias OUTPUT DELETED.id WHERE id = ? AND docente_id = ?",
            (materia_id, docente_id)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No se encontró la materia del docente.")

        db.commit()
        return {"ok": True, "materiaId": materia_id, "mensaje": "Materia eliminada correctamente."}
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al eliminar la materia: {str(e)}")

@app.post("/api/materias/unirse")
def unirse_a_materia(
    data: UnirseMateriaSchema,
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Inscribe al alumno en la clase identificada por su código único."""
    codigo = data.codigo_unirse.strip().upper()
    if len(codigo) != 6 or not codigo.isascii() or not codigo.isalnum():
        raise HTTPException(status_code=400, detail="El código debe tener exactamente 6 caracteres.")

    cursor = db.cursor()
    cursor.execute(
        "SELECT rol, alumno_id FROM Usuarios WHERE id = ?",
        (usuario_id,)
    )
    usuario = cursor.fetchone()
    if usuario is None or normalizar_rol(usuario[0]) != "alumno" or usuario[1] is None:
        raise HTTPException(status_code=403, detail="La cuenta no corresponde a un alumno.")

    cursor.execute("SELECT id FROM Materias WHERE codigo_unirse = ?", (codigo,))
    materia = cursor.fetchone()
    if materia is None:
        raise HTTPException(status_code=404, detail="No existe una clase con ese código.")

    try:
        cursor.execute(
            """
            INSERT INTO Materias_Alumnos (materia_id, alumno_id, fecha_inscripcion)
            VALUES (?, ?, ?)
            """,
            (materia[0], usuario[1], datetime.now())
        )
        db.commit()
        return {"ok": True, "materiaId": materia[0], "mensaje": "Te uniste a la clase correctamente."}
    except pyodbc.IntegrityError:
        db.rollback()
        cursor.execute(
            "SELECT 1 FROM Materias_Alumnos WHERE materia_id = ? AND alumno_id = ?",
            (materia[0], usuario[1])
        )
        if cursor.fetchone():
            raise HTTPException(status_code=409, detail="Ya estás inscrito en esta clase.")
        raise HTTPException(status_code=409, detail="No se pudo completar la inscripción.")
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al unirse a la clase: {str(e)}")

@app.post("/api/sesiones")
def iniciar_sesion(
    data: SesionSchema,
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Crea una sesión para una materia del docente actual."""
    cursor = db.cursor()
    cursor.execute(
        "SELECT rol, docente_id FROM Usuarios WHERE id = ?",
        (usuario_id,)
    )
    usuario = cursor.fetchone()
    if usuario is None or normalizar_rol(usuario[0]) != "docente" or usuario[1] is None:
        raise HTTPException(status_code=403, detail="La cuenta no corresponde a un docente.")
    cursor.execute(
        "SELECT por_unidades FROM Materias WHERE id = ? AND docente_id = ?",
        (data.materiaId, usuario[1])
    )
    materia = cursor.fetchone()
    if materia is None:
        raise HTTPException(status_code=404, detail="No se encontró la clase del docente.")
    por_unidades = bool(materia[0])
    if por_unidades and data.unidadId is None:
        raise HTTPException(status_code=400, detail="Selecciona una unidad para iniciar la sesión.")
    if not por_unidades and data.unidadId is not None:
        raise HTTPException(status_code=400, detail="Esta materia no está configurada por unidades.")
    if data.unidadId is not None:
        cursor.execute(
            "SELECT 1 FROM Unidades WHERE id = ? AND materia_id = ?",
            (data.unidadId, data.materiaId)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=400, detail="La unidad seleccionada no pertenece a esta materia.")

    ip_local = "192.168.0.76"
    fecha_hoy = datetime.now().strftime("%Y-%m-%d")
    hora_actual = datetime.now().strftime("%H:%M:%S")

    try:
        query = """
            INSERT INTO Sesiones (materia_id, unidad_id, fecha, hora_inicio, ip_servidor, estado)
            OUTPUT INSERTED.id, INSERTED.token_qr, INSERTED.fecha_generacion
            VALUES (?, ?, ?, ?, ?, 'abierta')
        """
        cursor.execute(query, (data.materiaId, data.unidadId, fecha_hoy, hora_actual, ip_local))
        row = cursor.fetchone()
        db.commit()

        return {
            "id": row[0],
            "materiaId": data.materiaId,
            "unidadId": data.unidadId,
            "inicio": str(row[2]),
            "cierre": None,
            "token": str(row[1])
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"No se pudo iniciar la sesión: {str(e)}")

@app.get("/api/docente/{docente_id}/sesion-activa")
def get_sesion_activa_docente(docente_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Recupera la sesión abierta más reciente del docente, si existe."""
    cursor = db.cursor()
    cursor.execute(
        """
        SELECT TOP 1 s.id, s.materia_id, s.fecha_generacion, s.token_qr,
               s.unidad_id, u.numero, u.nombre
        FROM Sesiones s
        INNER JOIN Materias m ON m.id = s.materia_id
        LEFT JOIN Unidades u ON u.id = s.unidad_id
        WHERE m.docente_id = ?
          AND LOWER(LTRIM(RTRIM(s.estado))) = 'abierta'
        ORDER BY s.id DESC
        """,
        (docente_id,)
    )
    row = cursor.fetchone()
    if not row:
        return None

    return {
        "id": row[0],
        "materiaId": row[1],
        "inicio": str(row[2]),
        "cierre": None,
        "token": str(row[3]),
        "unidadId": row[4],
        "unidadNumero": row[5],
        "unidadNombre": row[6],
    }

@app.get("/api/sesiones/{sesion_id}/asistencias")
def get_asistencias_sesion(sesion_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Lista las asistencias registradas en la sesion indicada por su ID."""
    cursor = db.cursor()
    query = """
        SELECT a.id,
               a.sesion_id,
               a.alumno_id,
               al.nombre AS alumno_nombre,
               al.matricula,
               CONVERT(VARCHAR(5), a.fecha_hora_registro, 108) AS hora,
               a.estado,
               CASE WHEN a.estado = 'justificado' THEN 1 ELSE 0 END as justificada,
               s.unidad_id,
               u.numero,
               u.nombre
        FROM Asistencias a
        INNER JOIN Alumnos al ON al.id = a.alumno_id
        INNER JOIN Sesiones s ON s.id = a.sesion_id
        LEFT JOIN Unidades u ON u.id = s.unidad_id
        WHERE a.sesion_id = ?
    """
    cursor.execute(query, (sesion_id,))
    rows = cursor.fetchall()

    return [
        {
            "id": r[0],
            "sesionId": r[1],
            "alumnoId": r[2],
            "nombre": r[3],
            "matricula": r[4],
            "hora": r[5],
            "estado": r[6].capitalize(),
            "justificada": bool(r[7]),
            "unidadId": r[8],
            "unidadNumero": r[9],
            "unidadNombre": r[10],
        }
        for r in rows
    ]

@app.put("/api/sesiones/{sesion_id}/cerrar")
def cerrar_sesion(sesion_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Cierra la sesión y registra falta para cada alumno inscrito sin asistencia."""
    cursor = db.cursor()
    try:
        cursor.execute(
            """
            UPDATE Sesiones
            SET estado = 'cerrada'
            OUTPUT INSERTED.materia_id
            WHERE id = ? AND LOWER(LTRIM(RTRIM(estado))) = 'abierta'
            """,
            (sesion_id,)
        )
        sesion = cursor.fetchone()
        if sesion is None:
            cursor.execute("SELECT 1 FROM Sesiones WHERE id = ?", (sesion_id,))
            if cursor.fetchone() is None:
                raise HTTPException(status_code=404, detail="No se encontró la sesión.")
            raise HTTPException(status_code=409, detail="La sesión ya está cerrada.")
        cursor.execute(
            """
            INSERT INTO Asistencias (sesion_id, alumno_id, fecha_hora_registro, estado)
            SELECT ?, ma.alumno_id, GETDATE(), 'falta'
            FROM Materias_Alumnos ma
            WHERE ma.materia_id = ?
              AND NOT EXISTS (
                  SELECT 1 FROM Asistencias a
                  WHERE a.sesion_id = ? AND a.alumno_id = ma.alumno_id
              )
            """,
            (sesion_id, sesion[0], sesion_id)
        )
        db.commit()
        return {"ok": True}
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"No se pudo cerrar la sesión: {str(e)}")

@app.get("/api/docente/historial-sesiones/{docente_id}")
def get_historial_sesiones_docente(docente_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Devuelve las sesiones cerradas del docente con totales y porcentaje de asistencia."""
    cursor = db.cursor()
    query = """
        SELECT s.id,
               m.nombre AS materia,
               CONVERT(VARCHAR(10), s.fecha, 23) AS fecha,
               CONVERT(VARCHAR(8), s.hora_inicio, 108) AS hora_inicio,
               COALESCE(inscritos.total, 0) AS total_inscritos,
               COALESCE(registradas.total, 0) AS asistencias_registradas,
               COALESCE(
                   CAST(
                       100.0 * COALESCE(asistieron.total, 0) / NULLIF(inscritos.total, 0)
                       AS DECIMAL(5, 2)
                   ),
                   0
               ) AS porcentaje_asistencia,
               s.unidad_id,
               u.numero,
               u.nombre
        FROM Sesiones s
        INNER JOIN Materias m ON m.id = s.materia_id
        LEFT JOIN Unidades u ON u.id = s.unidad_id
        LEFT JOIN (
            SELECT materia_id, COUNT(DISTINCT alumno_id) AS total
            FROM Materias_Alumnos
            GROUP BY materia_id
        ) inscritos ON inscritos.materia_id = m.id
        LEFT JOIN (
            SELECT a.sesion_id, COUNT(DISTINCT a.alumno_id) AS total
            FROM Asistencias a
            INNER JOIN Sesiones ses ON ses.id = a.sesion_id
            INNER JOIN Materias_Alumnos i
                ON i.materia_id = ses.materia_id AND i.alumno_id = a.alumno_id
            GROUP BY a.sesion_id
        ) registradas ON registradas.sesion_id = s.id
        LEFT JOIN (
            SELECT a.sesion_id, COUNT(DISTINCT a.alumno_id) AS total
            FROM Asistencias a
            INNER JOIN Sesiones ses ON ses.id = a.sesion_id
            INNER JOIN Materias_Alumnos i
                ON i.materia_id = ses.materia_id AND i.alumno_id = a.alumno_id
            WHERE LOWER(LTRIM(RTRIM(a.estado))) IN ('presente', 'retardo')
            GROUP BY a.sesion_id
        ) asistieron ON asistieron.sesion_id = s.id
        WHERE m.docente_id = ? AND LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
        ORDER BY s.fecha DESC, s.hora_inicio DESC, s.id DESC
    """
    try:
        cursor.execute(query, (docente_id,))
        return [
            {
                "sesionId": row[0],
                "materia": row[1],
                "fecha": row[2],
                "horaInicio": row[3],
                "alumnosInscritos": row[4],
                "asistenciasRegistradas": row[5],
                "porcentajeAsistencia": float(row[6]),
                "unidadId": row[7],
                "unidadNumero": row[8],
                "unidadNombre": row[9],
            }
            for row in cursor.fetchall()
        ]
    except pyodbc.Error as e:
        raise HTTPException(status_code=400, detail=f"Error al consultar el historial de sesiones: {str(e)}")

@app.delete("/api/docente/historial-sesiones/{docente_id}")
def eliminar_historial_sesiones_docente(docente_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Elimina las sesiones cerradas del docente y sus asistencias en una transacción."""
    cursor = db.cursor()
    sesiones_docente = """
        SELECT s.id
        FROM Sesiones s
        INNER JOIN Materias m ON m.id = s.materia_id
        WHERE m.docente_id = ? AND LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
    """
    try:
        cursor.execute(
            f"DELETE FROM Asistencias WHERE sesion_id IN ({sesiones_docente})",
            (docente_id,)
        )
        cursor.execute(
            f"DELETE FROM Sesiones OUTPUT DELETED.id WHERE id IN ({sesiones_docente})",
            (docente_id,)
        )
        sesiones_eliminadas = len(cursor.fetchall())
        db.commit()
        return {"ok": True, "sesionesEliminadas": sesiones_eliminadas}
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al limpiar el historial de sesiones: {str(e)}")

@app.delete("/api/docente/historial-sesiones/{docente_id}/{sesion_id}")
def eliminar_sesion_historial_docente(
    docente_id: int,
    sesion_id: int,
    db: pyodbc.Connection = Depends(get_db)
):
    """Elimina una sesión cerrada del docente y sus asistencias en una transacción."""
    cursor = db.cursor()
    try:
        cursor.execute(
            """
            SELECT s.id
            FROM Sesiones s WITH (UPDLOCK, HOLDLOCK)
            INNER JOIN Materias m ON m.id = s.materia_id
            WHERE s.id = ? AND m.docente_id = ?
              AND LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
            """,
            (sesion_id, docente_id)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No se encontró la sesión cerrada del docente.")

        cursor.execute("DELETE FROM Asistencias WHERE sesion_id = ?", (sesion_id,))
        cursor.execute(
            """
            DELETE FROM Sesiones
            OUTPUT DELETED.id
            WHERE id = ? AND EXISTS (
                SELECT 1 FROM Materias m
                WHERE m.id = Sesiones.materia_id AND m.docente_id = ?
            ) AND LOWER(LTRIM(RTRIM(estado))) = 'cerrada'
            """,
            (sesion_id, docente_id)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No se encontró la sesión cerrada del docente.")

        db.commit()
        return {"ok": True, "sesionEliminada": sesion_id}
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al eliminar la sesión del historial: {str(e)}")

@app.get("/api/sesion/{sesion_id}/alumnos")
def get_alumnos_sesion(sesion_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Devuelve la lista inscrita en la materia de una sesión y su estado de asistencia."""
    cursor = db.cursor()
    query = """
        SELECT al.matricula,
               al.nombre,
               CONVERT(VARCHAR(5), a.fecha_hora_registro, 108) AS hora_registro,
               CASE
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('presente', 'present') THEN 'Presente'
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('retardo', 'late') THEN 'Retardo'
                      WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('justificado', 'justificada', 'excused') THEN 'Justificada'
                      ELSE 'Falta'
               END AS estado
        FROM Sesiones s
        INNER JOIN Materias_Alumnos i ON i.materia_id = s.materia_id
        INNER JOIN Alumnos al ON al.id = i.alumno_id
        LEFT JOIN Asistencias a
            ON a.sesion_id = s.id AND a.alumno_id = al.id
        WHERE s.id = ?
        ORDER BY al.nombre, al.matricula
    """
    try:
        cursor.execute(query, (sesion_id,))
        rows = cursor.fetchall()
        if not rows:
            cursor.execute("SELECT COUNT(*) FROM Sesiones WHERE id = ?", (sesion_id,))
            if cursor.fetchone()[0] == 0:
                raise HTTPException(status_code=404, detail="No se encontró la sesión.")
        return [
            {"matricula": row[0], "nombre": row[1], "hora": row[2], "estado": row[3]}
            for row in rows
        ]
    except HTTPException:
        raise
    except pyodbc.Error as e:
        raise HTTPException(status_code=400, detail=f"Error al consultar los alumnos de la sesión: {str(e)}")

@app.get("/api/materias/{materia_id}/alumnos")
def get_alumnos_materia(materia_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Devuelve los alumnos inscritos en una clase."""
    cursor = db.cursor()
    try:
        cursor.execute(
            """
            SELECT al.id, al.matricula, al.nombre
            FROM Materias_Alumnos i
            INNER JOIN Alumnos al ON al.id = i.alumno_id
            WHERE i.materia_id = ?
            ORDER BY al.nombre, al.matricula
            """,
            (materia_id,)
        )
        rows = cursor.fetchall()
        return [
            {"id": row[0], "matricula": row[1], "nombre": row[2]}
            for row in rows
        ]
    except pyodbc.Error as e:
        raise HTTPException(status_code=400, detail=f"Error al consultar los alumnos de la clase: {str(e)}")

@app.delete("/api/materias/{materia_id}/alumnos/{alumno_id}")
def remover_alumno_materia(
    materia_id: int,
    alumno_id: int,
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Remueve la inscripción de un alumno si la materia pertenece al docente actual."""
    cursor = db.cursor()
    try:
        cursor.execute("SELECT rol, docente_id FROM Usuarios WHERE id = ?", (usuario_id,))
        usuario = cursor.fetchone()
        if usuario is None or normalizar_rol(usuario[0]) != "docente" or usuario[1] is None:
            raise HTTPException(status_code=403, detail="La cuenta no corresponde a un docente.")

        cursor.execute(
            "SELECT 1 FROM Materias WHERE id = ? AND docente_id = ?",
            (materia_id, usuario[1])
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No se encontró la clase del docente.")

        cursor.execute(
            """
            DELETE FROM Materias_Alumnos
            OUTPUT DELETED.alumno_id
            WHERE materia_id = ? AND alumno_id = ?
            """,
            (materia_id, alumno_id)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="El alumno no está inscrito en esta materia.")

        db.commit()
        return {"ok": True, "materiaId": materia_id, "alumnoId": alumno_id}
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al remover al alumno de la clase: {str(e)}")

@app.delete("/api/materias/{materia_id}/inscripcion")
def dar_de_baja_materia_alumno(
    materia_id: int,
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Permite que el alumno autenticado cancele su propia inscripción."""
    cursor = db.cursor()
    try:
        cursor.execute("SELECT rol, alumno_id FROM Usuarios WHERE id = ?", (usuario_id,))
        usuario = cursor.fetchone()
        if usuario is None or normalizar_rol(usuario[0]) != "alumno" or usuario[1] is None:
            raise HTTPException(status_code=403, detail="La cuenta no corresponde a un alumno.")

        cursor.execute(
            """
            DELETE FROM Materias_Alumnos
            OUTPUT DELETED.alumno_id
            WHERE materia_id = ? AND alumno_id = ?
            """,
            (materia_id, usuario[1])
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No estás inscrito en esta materia.")

        db.commit()
        return {"ok": True, "materiaId": materia_id}
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al dar de baja la materia: {str(e)}")

@app.get("/api/reportes/materia/{materia_id}")
def get_reporte_materia(materia_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Devuelve la asistencia de cada alumno inscrito en las sesiones cerradas de la clase."""
    cursor = db.cursor()
    query = """
        SELECT al.matricula,
               al.nombre,
               CONVERT(VARCHAR(10), s.fecha, 23) AS fecha,
               CONVERT(VARCHAR(8), s.hora_inicio, 108) AS hora,
               CASE
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('presente', 'present') THEN 'Presente'
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('retardo', 'late') THEN 'Retardo'
                   WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('justificado', 'justificada', 'excused') THEN 'Justificada'
                   ELSE 'Falta'
               END AS estado
        FROM Materias_Alumnos i
        INNER JOIN Alumnos al ON al.id = i.alumno_id
        INNER JOIN Sesiones s ON s.materia_id = i.materia_id
            AND LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
        LEFT JOIN Asistencias a ON a.sesion_id = s.id AND a.alumno_id = al.id
        WHERE i.materia_id = ?
        ORDER BY s.fecha, s.hora_inicio, al.nombre, al.matricula
    """
    try:
        cursor.execute(query, (materia_id,))
        return [
            {
                "matricula": row[0],
                "nombre": row[1],
                "fecha": row[2],
                "hora": row[3],
                "estado": row[4],
            }
            for row in cursor.fetchall()
        ]
    except pyodbc.Error as e:
        raise HTTPException(status_code=400, detail=f"Error al consultar el reporte de la clase: {str(e)}")

@app.post("/api/asistencia/registrar")
def registrar_asistencia(
    data: AsistenciaSchema,
    usuario_id: int = Depends(get_current_usuario_id),
    db: pyodbc.Connection = Depends(get_db)
):
    """Registra la asistencia del alumno actual usando el token QR."""
    cursor = db.cursor()
    try:
        cursor.execute("SELECT rol, alumno_id FROM Usuarios WHERE id = ?", (usuario_id,))
        usuario = cursor.fetchone()
        if usuario is None or normalizar_rol(usuario[0]) != "alumno" or usuario[1] is None:
            raise HTTPException(status_code=403, detail="La cuenta no corresponde a un alumno.")
        alumno_id = usuario[1]

        cursor.execute(
            """
            SELECT id, materia_id, fecha, hora_inicio, estado
            FROM Sesiones
            WHERE token_qr = ?
            """,
            (data.token,)
        )
        sesion = cursor.fetchone()
        if sesion is None:
            raise HTTPException(status_code=404, detail="El código QR no corresponde a una sesión.")
        if data.materiaId is not None and int(sesion[1]) != data.materiaId:
            raise HTTPException(status_code=400, detail="El código QR no corresponde a esta materia.")
        if str(sesion[4]).strip().lower() != "abierta":
            raise HTTPException(status_code=409, detail="La sesión ya está cerrada.")

        cursor.execute(
            "SELECT 1 FROM Materias_Alumnos WHERE materia_id = ? AND alumno_id = ?",
            (sesion[1], alumno_id)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=403, detail="No estás inscrito en esta clase.")

        cursor.execute(
            "SELECT 1 FROM Asistencias WHERE sesion_id = ? AND alumno_id = ?",
            (sesion[0], alumno_id)
        )
        if cursor.fetchone() is not None:
            raise HTTPException(status_code=409, detail="Ya registraste tu asistencia en esta sesión.")

        fecha_sesion = sesion[2]
        hora_sesion = sesion[3]
        if not isinstance(fecha_sesion, datetime):
            fecha_sesion = datetime.strptime(str(fecha_sesion), "%Y-%m-%d").date()
        else:
            fecha_sesion = fecha_sesion.date()
        if isinstance(hora_sesion, datetime):
            hora_sesion = hora_sesion.time()
        elif not hasattr(hora_sesion, "hour"):
            hora_sesion = datetime.strptime(str(hora_sesion), "%H:%M:%S").time()
        minutos = (datetime.now() - datetime.combine(fecha_sesion, hora_sesion)).total_seconds() / 60
        estado = "presente" if 0 <= minutos <= 10 else "retardo"
        cursor.execute(
            """
            INSERT INTO Asistencias (sesion_id, alumno_id, fecha_hora_registro, estado)
            OUTPUT INSERTED.id
            VALUES (?, ?, GETDATE(), ?)
            """,
            (sesion[0], alumno_id, estado)
        )
        asistencia_id = cursor.fetchone()[0]
        db.commit()

        return {
            "id": asistencia_id,
            "sesionId": sesion[0],
            "alumnoId": alumno_id,
            "hora": datetime.now().strftime("%H:%M"),
            "estado": estado.capitalize(),
            "justificada": False
        }
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as err:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al registrar asistencia: {str(err)}")

@app.put("/api/asistencia/{asistencia_id}/justificar")
def justificar_falta(asistencia_id: int, _data: JustificarSchema, db: pyodbc.Connection = Depends(get_db)):
    """Cambia a justificado el estado de una asistencia identificada por su ID."""
    cursor = db.cursor()
    try:
        query = "UPDATE Asistencias SET estado = 'justificado' WHERE id = ?"
        cursor.execute(query, (asistencia_id,))
        db.commit()
        return {"ok": True}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

# ------------------------------------------------------------
# ENDPOINTS MÓDULO ADMINISTRADOR Y REPORTES
# ------------------------------------------------------------

@app.post("/api/admin/crear-usuario")
@app.post("/api/admin/usuarios", include_in_schema=False)
def crear_usuario(data: CrearUsuarioSchema, db: pyodbc.Connection = Depends(get_db)):
    """Crea la entidad de la persona y después su cuenta vinculada en Usuarios."""
    cursor = db.cursor()
    try:
        rol = normalizar_rol(data.rol)
        identificador = data.identificador.strip()
        nombre = data.nombre.strip()
        if not identificador or not nombre or not data.password:
            raise HTTPException(status_code=400, detail="Identificador, nombre y contraseña son obligatorios.")
        if len(data.password) < 4:
            raise HTTPException(status_code=400, detail="La contraseña debe tener al menos 4 caracteres.")

        docente_id = None
        alumno_id = None
        admin_id = None

        if rol == "docente":
            cursor.execute(
                "INSERT INTO Docentes (numero_empleado, nombre) OUTPUT INSERTED.id VALUES (?, ?)",
                (identificador, nombre)
            )
            docente_id = cursor.fetchone()[0]

        elif rol == "alumno":
            cursor.execute(
                "INSERT INTO Alumnos (matricula, nombre, carrera) OUTPUT INSERTED.id VALUES (?, ?, ?)",
                (identificador, nombre, data.carrera or "Ing. en Sistemas Computacionales")
            )
            alumno_id = cursor.fetchone()[0]
        else:
            cursor.execute(
                "INSERT INTO Administradores (codigo, nombre) OUTPUT INSERTED.id VALUES (?, ?)",
                (identificador, nombre)
            )
            admin_id = cursor.fetchone()[0]

        cursor.execute(
            """
            INSERT INTO Usuarios (identificador, password_hash, rol, docente_id, alumno_id, admin_id)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (identificador, hash_password(data.password), rol, docente_id, alumno_id, admin_id)
        )
        db.commit()
        return {"ok": True, "mensaje": f"Usuario {nombre} registrado correctamente."}

    except HTTPException:
        db.rollback()
        raise
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al registrar usuario: {str(e)}")

@app.get("/api/admin/usuarios")
def listar_usuarios(
    rol: Optional[str] = Query(default=None),
    db: pyodbc.Connection = Depends(get_db)
):
    """Lista cuentas de usuario y permite filtrar por rol sin exponer contraseñas."""
    cursor = db.cursor()
    query = """
        SELECT u.id,
               u.identificador,
               COALESCE(d.nombre, a.nombre, ad.nombre) AS nombre_completo,
               u.rol
        FROM Usuarios u
        LEFT JOIN Docentes d ON d.id = u.docente_id
        LEFT JOIN Alumnos a ON a.id = u.alumno_id
        LEFT JOIN Administradores ad ON ad.id = u.admin_id
    """
    params = ()

    if rol:
        roles_validos = {
            "alumno": ("alumno",),
            "docente": ("docente",),
            "admin": ("admin", "administrador", "administrator"),
            "administrador": ("admin", "administrador", "administrator"),
        }
        roles_filtrados = roles_validos.get(rol.strip().lower())
        if roles_filtrados is None:
            raise HTTPException(status_code=400, detail="Rol de filtro no válido.")
        placeholders = ", ".join("?" for _ in roles_filtrados)
        query += f" WHERE LOWER(LTRIM(RTRIM(u.rol))) IN ({placeholders})"
        params = roles_filtrados

    query += " ORDER BY nombre_completo"
    try:
        cursor.execute(query, params)
        return [
            {
                "id": row[0],
                "identificador": row[1],
                "nombre": row[2],
                "nombre_completo": row[2],
                "rol": normalizar_rol(row[3]),
            }
            for row in cursor.fetchall()
        ]
    except pyodbc.Error as e:
        raise HTTPException(status_code=400, detail=f"Error al consultar usuarios: {str(e)}")

@app.get("/api/admin/usuarios/{usuario_id}")
def obtener_usuario(usuario_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Devuelve el detalle de una cuenta de usuario."""
    cursor = db.cursor()
    try:
        cursor.execute(
            """
            SELECT u.id, u.identificador, u.rol, u.alumno_id, u.docente_id, u.admin_id,
                   COALESCE(d.nombre, a.nombre, ad.nombre) AS nombre_completo,
                   a.carrera
            FROM Usuarios u
            LEFT JOIN Docentes d ON d.id = u.docente_id
            LEFT JOIN Alumnos a ON a.id = u.alumno_id
            LEFT JOIN Administradores ad ON ad.id = u.admin_id
            WHERE u.id = ?
            """,
            (usuario_id,)
        )
        row = cursor.fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="No se encontró el usuario.")

        usuario = {
            "id": row[0],
            "identificador": row[1],
            "nombre": row[6],
            "nombre_completo": row[6],
            "rol": normalizar_rol(row[2]),
            "alumnoId": row[3],
            "docenteId": row[4],
            "adminId": row[5],
            "carrera": row[7],
        }
        return usuario
    except HTTPException:
        raise
    except pyodbc.Error as e:
        raise HTTPException(status_code=400, detail=f"Error al consultar usuario: {str(e)}")

@app.put("/api/admin/usuarios/{usuario_id}")
def actualizar_usuario(
    usuario_id: int,
    data: ActualizarUsuarioSchema,
    db: pyodbc.Connection = Depends(get_db)
):
    """Actualiza la cuenta y mantiene sincronizado el registro principal de su entidad."""
    cursor = db.cursor()
    try:
        cursor.execute(
            """
            SELECT u.id, u.identificador, u.rol, u.alumno_id, u.docente_id, u.admin_id,
                   COALESCE(d.nombre, a.nombre, ad.nombre) AS nombre_completo,
                   a.carrera
            FROM Usuarios u
            LEFT JOIN Docentes d ON d.id = u.docente_id
            LEFT JOIN Alumnos a ON a.id = u.alumno_id
            LEFT JOIN Administradores ad ON ad.id = u.admin_id
            WHERE u.id = ?
            """,
            (usuario_id,)
        )
        row = cursor.fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="No se encontró el usuario.")

        rol_actual = normalizar_rol(row[2])
        rol_nuevo = normalizar_rol(data.rol) if data.rol else rol_actual
        identificador_nuevo = data.identificador.strip() if data.identificador is not None else row[1]
        nombre_nuevo = data.nombre.strip() if data.nombre is not None else row[6]
        if not identificador_nuevo or not nombre_nuevo:
            raise HTTPException(status_code=400, detail="Identificador y nombre son obligatorios.")
        password_hash = (
            hash_password(data.password)
            if data.password is not None and data.password != ''
            else None
        )

        docente_id, alumno_id, admin_id = row[4], row[3], row[5]
        entidad_actual = {"docente": docente_id, "alumno": alumno_id, "admin": admin_id}[rol_actual]
        entidad_nueva = entidad_actual if rol_nuevo == rol_actual else None

        if rol_nuevo == "docente":
            if entidad_nueva is None:
                cursor.execute(
                    "INSERT INTO Docentes (numero_empleado, nombre) OUTPUT INSERTED.id VALUES (?, ?)",
                    (identificador_nuevo, nombre_nuevo)
                )
                entidad_nueva = cursor.fetchone()[0]
            else:
                cursor.execute(
                    "UPDATE Docentes SET numero_empleado = ?, nombre = ? WHERE id = ?",
                    (identificador_nuevo, nombre_nuevo, entidad_nueva)
                )
            docente_id, alumno_id, admin_id = entidad_nueva, None, None
        elif rol_nuevo == "alumno":
            carrera = (
                data.carrera.strip()
                if data.carrera is not None and data.carrera.strip()
                else row[7] or "Ing. en Sistemas Computacionales"
            )
            if entidad_nueva is None:
                cursor.execute(
                    "INSERT INTO Alumnos (matricula, nombre, carrera) OUTPUT INSERTED.id VALUES (?, ?, ?)",
                    (identificador_nuevo, nombre_nuevo, carrera)
                )
                entidad_nueva = cursor.fetchone()[0]
            else:
                cursor.execute(
                    "UPDATE Alumnos SET matricula = ?, nombre = ?, carrera = ? WHERE id = ?",
                    (identificador_nuevo, nombre_nuevo, carrera, entidad_nueva)
                )
            alumno_id, docente_id, admin_id = entidad_nueva, None, None
        else:
            if entidad_nueva is None:
                cursor.execute(
                    "INSERT INTO Administradores (codigo, nombre) OUTPUT INSERTED.id VALUES (?, ?)",
                    (identificador_nuevo, nombre_nuevo)
                )
                entidad_nueva = cursor.fetchone()[0]
            else:
                cursor.execute(
                    "UPDATE Administradores SET codigo = ?, nombre = ? WHERE id = ?",
                    (identificador_nuevo, nombre_nuevo, entidad_nueva)
                )
            admin_id, docente_id, alumno_id = entidad_nueva, None, None

        cursor.execute(
            """
            UPDATE Usuarios
            SET identificador = ?, rol = ?, docente_id = ?, alumno_id = ?, admin_id = ?,
                password_hash = COALESCE(?, password_hash)
            WHERE id = ?
            """,
            (identificador_nuevo, rol_nuevo, docente_id, alumno_id, admin_id, password_hash, usuario_id)
        )

        if rol_nuevo != rol_actual and entidad_actual is not None:
            tablas_entidad = {
                "docente": "Docentes",
                "alumno": "Alumnos",
                "admin": "Administradores",
            }
            tabla_anterior = tablas_entidad[rol_actual]
            cursor.execute(
                f"DELETE FROM {tabla_anterior} OUTPUT DELETED.id WHERE id = ?",
                (entidad_actual,)
            )
            if cursor.fetchone() is None:
                raise HTTPException(
                    status_code=409,
                    detail="No se pudo eliminar la entidad anterior del usuario."
                )

        db.commit()
        return {"ok": True, "mensaje": "Usuario actualizado correctamente."}
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.IntegrityError as e:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"No se pudo actualizar el usuario por referencias relacionadas: {str(e)}"
        )
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al actualizar usuario: {str(e)}")

@app.delete("/api/admin/usuarios/{usuario_id}")
def eliminar_usuario(usuario_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Elimina la cuenta y su entidad asociada dentro de una única transacción."""
    cursor = db.cursor()
    try:
        cursor.execute(
            """
            SELECT rol, alumno_id, docente_id, admin_id
            FROM Usuarios
            WHERE id = ?
            """,
            (usuario_id,)
        )
        usuario = cursor.fetchone()
        if usuario is None:
            raise HTTPException(status_code=404, detail="No se encontró el usuario.")

        rol = normalizar_rol(usuario[0])
        ids_entidad = {
            "alumno": usuario[1],
            "docente": usuario[2],
            "admin": usuario[3],
        }
        entidad_id = ids_entidad[rol]

        cursor.execute(
            "DELETE FROM Usuarios OUTPUT DELETED.id WHERE id = ?",
            (usuario_id,)
        )
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="No se encontró el usuario.")

        if entidad_id is not None:
            tablas_entidad = {
                "alumno": "Alumnos",
                "docente": "Docentes",
                "admin": "Administradores",
            }
            tabla = tablas_entidad[rol]
            cursor.execute(
                f"DELETE FROM {tabla} OUTPUT DELETED.id WHERE id = ?",
                (entidad_id,)
            )
            if cursor.fetchone() is None:
                raise HTTPException(
                    status_code=409,
                    detail="La cuenta se encontró, pero no se pudo eliminar su entidad asociada."
                )

        db.commit()
        return {
            "ok": True,
            "mensaje": "Usuario y entidad asociada eliminados permanentemente."
        }
    except HTTPException:
        db.rollback()
        raise
    except pyodbc.IntegrityError as e:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"No se puede eliminar la cuenta porque tiene registros relacionados: {str(e)}"
        )
    except pyodbc.Error as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Error al eliminar usuario: {str(e)}")

@app.get("/api/reportes/alertas")
def get_alertas_riesgo(db: pyodbc.Connection = Depends(get_db)):
    """Consulta el riesgo de asistencia usando las inscripciones directas a materias."""
    cursor = db.cursor()
    try:
        query = """
            SELECT al.id, al.matricula, al.nombre, m.id, m.nombre,
                   COUNT(DISTINCT s.id) AS total_sesiones,
                   SUM(CASE
                       WHEN a.id IS NULL OR LOWER(LTRIM(RTRIM(a.estado))) NOT IN
                           ('presente', 'present', 'retardo', 'late', 'justificado', 'justificada', 'excused')
                       THEN 1 ELSE 0
                   END) AS ausentes,
                   SUM(CASE WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('retardo', 'late') THEN 1 ELSE 0 END) AS retardos,
                   CAST(100.0 * SUM(CASE
                       WHEN LOWER(LTRIM(RTRIM(a.estado))) IN ('presente', 'present', 'retardo', 'late')
                       THEN 1 ELSE 0
                   END) / NULLIF(COUNT(DISTINCT s.id), 0) AS DECIMAL(5, 2)) AS porcentaje_asistencia,
                   CASE WHEN SUM(CASE
                       WHEN a.id IS NULL OR LOWER(LTRIM(RTRIM(a.estado))) NOT IN
                           ('presente', 'present', 'retardo', 'late', 'justificado', 'justificada', 'excused')
                       THEN 1 ELSE 0
                   END) >= 3 THEN 1 ELSE 0 END AS en_riesgo
            FROM Materias_Alumnos ma
            INNER JOIN Alumnos al ON al.id = ma.alumno_id
            INNER JOIN Materias m ON m.id = ma.materia_id
            INNER JOIN Sesiones s ON s.materia_id = m.id
                AND LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
            LEFT JOIN Asistencias a ON a.sesion_id = s.id AND a.alumno_id = al.id
            GROUP BY al.id, al.matricula, al.nombre, m.id, m.nombre
        """
        cursor.execute(query)
        rows = cursor.fetchall()
        return [
            {
                "alumnoId": r[0],
                "matricula": r[1],
                "nombre": r[2],
                "materiaId": r[3],
                "materia": r[4],
                "totalSesiones": r[5],
                "ausentes": r[6],
                "retardos": r[7],
                "porcentajeAsistencia": r[8],
                "enRiesgo": bool(r[9])
            }
            for r in rows
        ]
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/docente/{docente_id}/alertas-riesgo")
def get_alertas_riesgo_docente(docente_id: int, db: pyodbc.Connection = Depends(get_db)):
    """Lista alumnos con al menos tres faltas no justificadas en clases del docente."""
    cursor = db.cursor()
    query = """
        SELECT al.id,
               al.matricula,
               al.nombre,
               m.id AS materia_id,
               m.nombre AS materia,
               SUM(CASE
                   WHEN a.id IS NULL OR a.estado IS NULL OR LOWER(LTRIM(RTRIM(a.estado))) NOT IN
                       ('presente', 'present', 'retardo', 'late', 'justificado', 'justificada', 'excused')
                   THEN 1 ELSE 0
               END) AS faltas
        FROM Materias m
        INNER JOIN Materias_Alumnos i ON i.materia_id = m.id
        INNER JOIN Alumnos al ON al.id = i.alumno_id
        INNER JOIN Sesiones s ON s.materia_id = m.id
            AND LOWER(LTRIM(RTRIM(s.estado))) = 'cerrada'
        LEFT JOIN Asistencias a ON a.sesion_id = s.id AND a.alumno_id = al.id
        WHERE m.docente_id = ?
        GROUP BY al.id, al.matricula, al.nombre, m.id, m.nombre
        HAVING SUM(CASE
            WHEN a.id IS NULL OR a.estado IS NULL OR LOWER(LTRIM(RTRIM(a.estado))) NOT IN
                ('presente', 'present', 'retardo', 'late', 'justificado', 'justificada', 'excused')
            THEN 1 ELSE 0
        END) >= 3
        ORDER BY faltas DESC, al.nombre
    """
    try:
        cursor.execute(query, (docente_id,))
        return [
            {
                "alumnoId": row[0],
                "matricula": row[1],
                "nombre": row[2],
                "materiaId": row[3],
                "materia": row[4],
                "faltas": row[5],
            }
            for row in cursor.fetchall()
        ]
    except pyodbc.Error as e:
        raise HTTPException(status_code=400, detail=f"Error al consultar alertas de asistencia: {str(e)}")