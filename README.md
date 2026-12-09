<p align="center">
  <img src="docs/readme/banner.jpg" alt="Xirkuitree: arma, simula y entiende tus circuitos" width="100%">
</p>

# Xirkuitree

**Arma, simula y entiende.** Plataforma web para aprender electrónica con las manos: protoboard, cables, simulaciones en vivo, componentes 2D y 3D, fallos documentados y un tutor local.

![Estado](https://img.shields.io/badge/estado-en%20desarrollo-orange)
![Next.js](https://img.shields.io/badge/Next.js-16-black)
![React](https://img.shields.io/badge/React-19-61DAFB)
![Three.js](https://img.shields.io/badge/Three.js-0.187-black)
![Ollama](https://img.shields.io/badge/Ollama-local-black)
![Licencia](https://img.shields.io/badge/licencia-MIT-blue)

Xirkuitree es una plataforma web para aprender electrónica con las manos. El estudiante coloca componentes en una protoboard, los conecta con cables, ejecuta la simulación y ve el efecto de cada cambio. Alrededor del simulador conviven un catálogo de 15 componentes con ficha técnica, un atlas de 48 fallos, seis cursos con quiz y un tutor local llamado Chip.

> **Propósito:** primero el circuito, después la explicación. El solver calcula, las vistas 2D y 3D muestran y Chip acompaña con el modelo local.

El simulador no es una animación: un solver DC en TypeScript resuelve el circuito y la vista 3D en Three.js muestra la misma placa desde cualquier ángulo. Cada componente declara terminales, especificaciones, coordenadas y fallos; las lecciones conectan la teoría (V = I · R) con el montaje real. La app corre en el navegador, guarda proyectos en MySQL y puede importar una foto de protoboard con Python y DINOv2.

## Capturas

| Inicio | Simulador |
| :---: | :---: |
| [![Inicio](docs/readme/inicio.jpg)](docs/readme/inicio.jpg) | [![Simulador](docs/readme/simulador.jpg)](docs/readme/simulador.jpg) |
| Portada con el circuito 3D y acceso al simulador. | Ejemplo de alarma ultrasónica montado en la protoboard, con vista 3D. |

| Componentes | Fallos |
| :---: | :---: |
| [![Componentes](docs/readme/componentes.jpg)](docs/readme/componentes.jpg) | [![Fallos](docs/readme/fallos.jpg)](docs/readme/fallos.jpg) |
| Catálogo de 15 componentes con ficha técnica. | Atlas de 48 fallos documentados en isométrico y 3D. |

| Cursos | Chip |
| :---: | :---: |
| [![Cursos](docs/readme/cursos.jpg)](docs/readme/cursos.jpg) | [![Chip](docs/readme/chip.jpg)](docs/readme/chip.jpg) |
| Seis cursos con lecciones cortas y quizzes. | Tutor local respondiendo sobre el voltaje. |

## Qué incluye

- **Simulador de circuitos:** protoboard, cables, solver DC y lectura de voltajes y corrientes.
- **Vistas 2D y 3D:** montaje isométrico y modelos Three.js con giro, zoom y terminales.
- **Catálogo de componentes:** 15 fichas con pines, especificaciones, pruebas y fallos.
- **Análisis de fallos:** 48 fallos documentados en isométrico y 3D, activables por límites.
- **Cursos y quizzes:** seis cursos, lecciones cortas, calculadora y retos con respuesta.
- **Chip local:** tutor con Ollama que responde dudas en dos a cuatro frases.
- **Importar protoboard:** reconoce componentes y posición desde una foto con Python y DINOv2.
- **Cuentas y proyectos:** MySQL para sesión, guardado de circuitos y cursos favoritos.

## Cómo funciona una sesión

1. **Monta.** Elige uno de los diez ejemplos o arrastra componentes; acerca sus patas a los agujeros.
2. **Conecta.** Une terminales con cables o deja que la protoboard cierre la columna; pulsa Simular.
3. **Entiende.** Cambia a 3D, abre la ficha técnica o pregunta a Chip qué hace cada componente.

## Stack tecnológico

| Capa | Tecnología | Uso |
| --- | --- | --- |
| Interfaz | Next.js 16.4 · React 19.3 · TypeScript 5 | App Router, componentes cliente y rutas por módulo. |
| Estilos | Tailwind CSS 4.3 · IBM Plex | Tema oscuro, retícula y sistema de tarjetas. |
| 3D | Three.js 0.187 | Protoboard, componentes y cámara orbital. |
| Simulación | avr8js 0.21 · solver DC propio | Leyes de Kirchhoff, LEDs, motores y sensores. |
| Movimiento | GSAP 3.15 | Transiciones y microinteracciones. |
| IA local | Ollama · llama3.2:1b / llama3.1:8b | Tutor Chip y borradores de circuitos. |
| Datos | MySQL 8 · mysql2 | Cuentas, sesiones, proyectos y favoritos. |
| Importación | Python 3.12 · DINOv2 | Reconoce componentes en una foto de protoboard. |

## Requisitos

Requisitos esenciales:

- Node.js 20 o posterior
- npm

Requisitos opcionales según la función:

- MySQL 8 con las tablas `usuarios`, `sesiones`, `proyectos_guardados`, `cursos_completados` y `lecciones_completadas` para las funciones de cuenta.
- Ollama para las funciones de Chip.
- Python 3.12 para importar protoboards o ejecutar los experimentos DINOv2.

Para probar el simulador, el catálogo y los cursos no necesitas MySQL ni Ollama.

## Puesta en marcha

### 1. Clona e instala

```powershell
git clone https://github.com/CesarOliva/Xirkuitree.git
cd Xirkuitree
npm install
```

### 2. Configura el entorno

Crea `.env.local` desde la plantilla solo si todavía no existe; si ya existe, conserva sus variables y añade las que falten. `.env.local` no se sube al repositorio:

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

En macOS o Linux:

```bash
[ -e .env.local ] || cp .env.example .env.local
```

`SESSION_SECRET` es necesario para las cuentas. Genéralo con:

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

### 3. Inicia el servidor

```powershell
npm run dev
```

Abre `http://localhost:3000`.

## Funciones opcionales

### Cuentas y MySQL

La aplicación usa Railway como su única base de datos. Para probarla desde tu computadora sin abrir MySQL al tráfico público, instala Railway CLI, inicia sesión y enlaza el proyecto con `railway login` y `railway link`. Genera una entrada SSH para el servicio MySQL:

```powershell
railway ssh config --service <nombre-del-servicio-mysql> --alias railway-mysql
```

Abre el túnel en una terminal y déjala abierta mientras pruebas la app:

```powershell
ssh -L 3307:127.0.0.1:3306 railway-mysql
```

En el endpoint SSH de Railway, omite `-N` para que la sesión de shell mantenga el reenvío del puerto.

En `.env.local`, define `DATABASE_URL` con el usuario, contraseña y nombre de base indicados en las variables del servicio MySQL de Railway, usando el puerto local del túnel:

```dotenv
DATABASE_URL=mysql://USUARIO:CONTRASENA@127.0.0.1:3307/BASE
```

Si la contraseña contiene caracteres especiales, codifícala para usarla en una URL. Mantén `DATABASE_URL` privada y sin prefijo `NEXT_PUBLIC_`. Este túnel es solo para desarrollo local; Vercel no puede usar `127.0.0.1` ni el host privado `*.railway.internal`.

### Desplegar Next.js en Vercel con MySQL en Railway

La interfaz usa la base mediante las acciones de servidor de Next.js: el navegador envía solicitudes HTTPS a Vercel y el servidor de Next.js consulta MySQL. No pongas la URL ni la contraseña de MySQL en código cliente ni en variables `NEXT_PUBLIC_*`.

1. En el servicio MySQL de Railway, abre **Settings → Networking → TCP Proxy** y crea un proxy para el puerto interno `3306`. Copia el host y el puerto públicos que genere Railway.
2. En Vercel, importa el repositorio `CesarOliva/Xirkuitree`. Usa la raíz del repositorio y el comando de build `npm run build`.
3. En **Project Settings → Environment Variables**, agrega `DATABASE_URL` y `SESSION_SECRET` para Preview y Production. Construye `DATABASE_URL` con el usuario, la contraseña y la base de Railway, y el host/puerto del TCP Proxy; no uses el host `.railway.internal` ni `127.0.0.1`. Genera `SESSION_SECRET` con `node -p "require('node:crypto').randomBytes(32).toString('hex')"` y guárdalo como valor privado.
4. En Railway, ejecuta una vez [la migración del avatar](docs/sql/perfil.sql) y [la migración del apellido](docs/sql/perfil-apellido.sql) con una cuenta que tenga permiso `ALTER`; las páginas de perfil necesitan esas dos columnas.
5. Guarda las variables y crea un nuevo deployment en Vercel. Después comprueba crear una cuenta, cerrar e iniciar sesión, guardar un proyecto y marcar una lección completada.

En Vercel, configura `MYSQL_SSL_CA` con el contenido PEM de `ca.pem` del servicio MySQL. La conexión conserva TLS y valida el certificado contra esa CA (`rejectUnauthorized: true`). La comprobación del hostname se omite solo en Vercel porque MySQL presenta su certificado autogenerado, cuyo CN no coincide con el host TCP Proxy; por eso `MYSQL_SSL_CA` es obligatoria. Nunca subas `server-key.pem` ni una clave privada. Usa una contraseña de Railway regenerada si la anterior se compartió fuera del panel.

La cuenta de MySQL necesita estos permisos sobre las tablas del esquema:

| Tablas | Permisos |
| --- | --- |
| `usuarios` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` |
| `sesiones` | `SELECT`, `INSERT`, `DELETE` |
| `proyectos_guardados`, `cursos_completados` | `SELECT`, `INSERT`, `UPDATE` |
| `lecciones_completadas` | `SELECT`, `INSERT` |

### Chip con Ollama en Modal

Chat y sugerencias de proyectos usan Ollama en Modal; la aplicación no se conecta a una instancia local. Configura `.env.local` con la URL de la app `circuit-llm` y el mismo valor de `API_KEY` configurado en el secreto `circuit-api-key`:

```dotenv
LLM_URL=https://tu-despliegue.modal.run
LLM_KEY=tu-api-key
```

El modelo se fija con `MODEL` en `backend/llm_app.py` (actualmente `llama3.2:1b`). Ambas variables son obligatorias; si falta alguna, las rutas de Chip devuelven un error de configuración en lugar de intentar conectarse a Ollama local.

Para desplegar el servicio, desde `backend/` ejecuta `python -m modal deploy llm_app.py`.

### Importar fotografías de protoboard

Desde la raíz del proyecto, prepara el entorno de Python:

```powershell
npm run setup:protoboard
```

El comando crea `protoboard_mapper/.venv`, instala sus dependencias y prepara Grounding DINO. La primera ejecución necesita conexión a Internet para descargar sus pesos.

### Importar fotos en produccion

En produccion, la foto se envia desde el navegador a Vercel, y Vercel la reenvia a la API de Render. Configura estas variables de entorno en ambos servicios:

- Render: `API_KEY` debe coincidir con el secreto `API_KEY` configurado en Modal; `MODAL_API_URL` apunta a la API de Modal.
- Vercel: `DETECTOR_URL` es la URL base HTTPS del servicio de Render y `DETECTOR_KEY` debe ser igual a `API_KEY` en Render.

Las claves se usan solo entre servidores y no deben llevar el prefijo `NEXT_PUBLIC_`. El limite de la foto es 4 MB. Despues de configurar las variables, vuelve a desplegar Render y Vercel.

## Comandos

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia el servidor de desarrollo. |
| `npm run build` | Compila la aplicación para producción. |
| `npm run start` | Inicia la compilación de producción. |
| `npm run lint` | Ejecuta ESLint. |
| `npm run setup:protoboard` | Prepara la integración de importación de fotografías. |

## Rutas principales

| Ruta | Contenido |
| --- | --- |
| `/` | Página principal. |
| `/simulador` | Playground y montaje de circuitos. |
| `/componentes` | Catálogo de componentes. |
| `/componentes/3d` | Explorador de modelos 3D. |
| `/componentes/fallos` | Catálogo de fallos. |
| `/componentes/coordenadas` | Coordenadas de la geometría. |
| `/cursos` | Cursos y lecciones. |
| `/iniciar-sesion` | Inicio de sesión. |
| `/crear-cuenta` | Registro de usuarios. |
| `/perfil` | Circuitos guardados, cursos completados y gestión de la cuenta. |
| `POST /api/chat` | Tutor Chip. |
| `POST /api/protoboard` | Importación de fotografías de protoboard. |

También existen rutas internas para borradores de circuitos, sugerencias de proyectos, sketch y experimentos; revisa `src/app/api`.

## Estructura del proyecto

```text
src/
├── app/              # App Router, páginas y rutas API
├── components/       # Componentes reutilizables y visualización
├── content/          # Contenido estático de cursos y componentes
└── lib/              # Conexión y sesiones de usuario
protoboard_mapper/    # Procesamiento Python de imágenes
simulacion/           # Biblioteca TypeScript de simulación
public/               # Recursos públicos e iconografía
docs/                 # Fichas técnicas y material de apoyo
```

## Estado

Prototipo funcional en desarrollo. La aplicación está pensada para ejecutarse en local (`http://localhost:3000`); no hay una demo pública estable. Las capturas se tomaron con Next.js en modo desarrollo y Ollama local, y no incluyen pantallas de cuenta.

## Documentación

- [Fichas técnicas y fallos de componentes](docs/fichas-tecnicas-y-fallos-componentes.md)
- [Biblioteca de simulación](simulacion/README.md)
- [Licencia](LICENSE)

## Seguridad local

- No publiques modelos locales.
- Git ignora `.env` y `.env.local`.
- Chip y la importación de imágenes usan recursos locales; revisa los datos enviados por las rutas API antes de exponer el servidor.

## Licencia

Este proyecto se distribuye bajo la licencia MIT. Consulta [LICENSE](LICENSE).
