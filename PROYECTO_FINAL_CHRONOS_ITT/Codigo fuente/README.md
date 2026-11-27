# Chronos ITT
 
Sistema de control de asistencia por código QR para el Instituto Tecnológico de Tijuana.
 
Proyecto integrador de la materia **Gestión de Proyectos de Software** (TecNM · Instituto Tecnológico de Tijuana).
Docente: Mtra. María Guadalupe Rodríguez López · Entrega final: 26 de noviembre de 2026.
 
## Integrantes del equipo
 
| Nombre | Matrícula | Rol en el proyecto |
|---|---|---|
| Fabian Osvaldo Rodriguez Mendivil | 22211644 | Backend |
| Moguel Benitez Dafne | 22211616 | Creacion de BD |
| Rodriguez Peraza Carlos eliab | 23212719 | Creacion de API (main.py) |
| León Cruz Jorge Joshel| 22210772 | Documentacion |
 
Repositorio: [liga al repositorio de GitHub]
 
## Descripción
 
El docente abre una sesión de clase y el sistema muestra un código QR. Cada alumno lo escanea con la cámara de su celular y su asistencia se guarda como **Presente** (primeros 10 minutos) o **Retardo**. Al cerrar la clase, los alumnos sin registro quedan con **Falta**. El sistema genera historiales, alertas de alumnos con 3 o más faltas y reportes en PDF/CSV.
 
Roles: **alumno**, **docente** y **administrador** (alta, edición y baja de usuarios).
 
## Tecnologías y lenguajes
 
| Capa | Tecnología |
|---|---|
| Frontend | HTML, CSS y JavaScript (sin framework) |
| API | Python con FastAPI, servida con Uvicorn |
| Base de datos | SQL Server Express (base `ChronosPruebas`), conexión con `pyodbc` |
| Túnel HTTPS | Cloudflare Tunnel (`cloudflared`), necesario para usar la cámara desde el celular |
| Librerías web (CDN) | qrcodejs (generar QR), html5-qrcode (leer QR), jsPDF y jsPDF-AutoTable (reportes PDF) |
 
Lenguajes: Python, JavaScript, SQL (T-SQL), HTML y CSS.
 
## Estructura de la entrega
 
```
PROYECTO_FINAL_CHRONOS_ITT
├── 01_Codigo_Fuente        main.py, app.js, index.html, dashboard.html, styles.css, logo.png, requirements.txt
├── 02_Sistema_Ejecutable   iniciar_chronos.bat, cloudflared.exe
├── 03_Base_de_Datos        script SQL de la base ChronosPruebas
├── 04_Documentacion        manual técnico (arquitectura, API, base de datos, diagramas)
├── 05_Manual_de_Usuario    manual de usuario
├── 06_Evidencias           seguimiento y bitácoras individuales
├── 07_Pruebas              bitácora de supervisión y pruebas
├── 08_Capturas_de_Pantalla capturas de cada módulo
└── README.md
```
 
## Requisitos
 
- Windows 10 u 11
- SQL Server Express (instancia `SQLEXPRESS`) y SQL Server Management Studio (opcional, para restaurar la base)
- ODBC Driver 17 for SQL Server
- Python 3.13 o superior
- Conexión a internet (las librerías de QR y PDF se cargan desde CDN)
- Celular con cámara y navegador actualizado (para alumnos)
## Instalación
 
1. **Base de datos.** En SQL Server crea la base `ChronosPruebas` y ejecuta el script de `03_Base_de_Datos`. Debe existir al menos un registro en la tabla `Periodos` y los usuarios de prueba.
2. **Entorno de Python.** Desde la carpeta `01_Codigo_Fuente`:
```bat
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```
 
3. **Configuración.** Revisa que estos valores coincidan con tu equipo:
   | Dato | Archivo | Valor actual |
   |---|---|---|
   | Servidor y base de datos | `DB_CONFIG` en `main.py` | `DESKTOP-47GDGOF\SQLEXPRESS` / `ChronosPruebas` (autenticación de Windows) |
   | IP del servidor | `LOCAL_IP` en `app.js` y `ip_local` en `main.py` | `192.168.0.76` |
   | Puerto de la API | `API_URL` en `app.js` | `8000` |
   Cambia el nombre del servidor y la IP por los de tu computadora antes de ejecutar.
## Ejecución
 
**Opción recomendada:** doble clic en `02_Sistema_Ejecutable\iniciar_chronos.bat`, que inicia la API, el servidor de la página y el túnel HTTPS.
 
**Opción manual** (tres terminales, todas desde la carpeta del proyecto, donde están `main.py`, `index.html` y `cloudflared.exe`; en la primera, con el entorno virtual activado):
 
```bat
:: Terminal 1: API (puerto 8000)
uvicorn main:app --reload --host 0.0.0.0 --port 8000
 
:: Terminal 2: servidor de la página (puerto 8080)
python -m http.server 8080
 
:: Terminal 3: túnel HTTPS (copia la dirección https://...trycloudflare.com que muestre)
.\cloudflared.exe tunnel --url http://localhost:8080
```
 
Después abre la dirección HTTPS del túnel en el navegador. Para escanear el QR desde el celular **es obligatorio usar esa dirección HTTPS**. La dirección del túnel cambia cada vez que se vuelve a iniciar.
 
En la misma PC también puedes abrir `http://localhost:8080` (la cámara funciona en localhost). La documentación interactiva de la API está en `http://localhost:8000/docs`.
 
## Credenciales de prueba
 
| Rol | Usuario | Contraseña |
|---|---|---|
| Administrador | [usuario] | [contraseña de prueba] |
| Docente | [usuario] | [contraseña de prueba] |
| Alumno | [usuario] | [contraseña de prueba] |
 
Son cuentas de prueba creadas solo para la revisión del proyecto.
 
## Uso rápido
 
1. El administrador da de alta docentes y alumnos (pestaña *Alta de Usuarios*).
2. El docente crea una materia y comparte el código de 6 caracteres.
3. Los alumnos se unen a la materia con ese código.
4. El docente inicia la clase y muestra el QR; los alumnos lo escanean desde su celular.
5. El docente cierra la sesión; quien no escaneó queda con falta.
Más detalle en `05_Manual_de_Usuario`.
 
## Documentación relacionada
 
- Manual técnico: `04_Documentacion`
- Manual de usuario: `05_Manual_de_Usuario`
- Bitácora de pruebas: `07_Pruebas`
