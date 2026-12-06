# Xirkuitree

Xirkuitree es una plataforma web para aprender electrónica mediante prácticas visuales e interactivas. Permite armar circuitos en una protoboard, conectarlos con cables, ejecutar simulaciones y explorar componentes, fallos y modelos 3D.

![Estado](https://img.shields.io/badge/estado-en%20desarrollo-orange)
![Next.js](https://img.shields.io/badge/Next.js-16-black)
![React](https://img.shields.io/badge/React-19-61DAFB)
![Licencia](https://img.shields.io/badge/licencia-MIT-blue)

## Funciones principales

- **Simulador de circuitos:** coloca componentes y cables sobre una protoboard y ejecuta cálculos del circuito.
- **Catálogo de componentes:** consulta fichas, terminales, orientaciones, coordenadas y vistas 2D/3D.
- **Análisis de fallos:** observa efectos como circuitos abiertos, cortocircuitos, LEDs defectuosos y resistencias quemadas.
- **Chip local:** propone proyectos, genera montajes sencillos y responde preguntas mediante Ollama.
- **Importación de protoboards:** procesa fotografías para reconocer componentes y su ubicación.
- **Cursos y favoritos:** consulta lecciones educativas y guarda cursos asociados a una cuenta.
- **Cuentas locales:** registra usuarios y conserva proyectos y favoritos en MySQL.

## Tecnologías

- Next.js 16 y React 19
- TypeScript
- Tailwind CSS
- Three.js
- avr8js
- MySQL
- Ollama
- Python 3.12 para la importación de imágenes y los experimentos DINOv2

## Requisitos

Requisitos esenciales:

- Node.js 20 o posterior
- npm
- MySQL

Requisitos opcionales según la función:

- Ollama para las funciones de Chip
- Python 3.12 para importar protoboards o ejecutar los experimentos DINOv2

## Instalación

1. Clona el repositorio e instala las dependencias:

```powershell
git clone https://github.com/CesarOliva/Xirkuitree.git
cd Xirkuitree
npm install
```

2. Configura MySQL.

Abre `database/circuitos.sql` en MySQL Workbench o ejecuta el script con una cuenta administradora. Sustituye `CAMBIA_ESTA_CLAVE` por una contraseña local antes de ejecutarlo.

3. Crea el archivo de entorno:

```powershell
Copy-Item .env.example .env
```

Completa los datos de MySQL:

```dotenv
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=circuitos
DB_USER=circuitos_app
DB_PASSWORD=tu_contrasena
```

4. Inicia el entorno de desarrollo:

```powershell
npm run dev
```

Abre `http://localhost:3000`.

## Funciones opcionales

### Chip con Ollama

Instala [Ollama](https://ollama.com/) y descarga los modelos usados por el proyecto:

```powershell
ollama pull llama3.1:8b
ollama pull llama3.2:1b
```

Puedes sustituir los modelos desde `.env.local`:

```dotenv
OLLAMA_MODEL=llama3.1:8b
OLLAMA_CHAT_MODEL=llama3.2:1b
```

Los modelos grandes pueden tardar varios minutos en equipos con CPU.

### Importar fotografías de protoboard

Desde la raíz del proyecto, prepara el entorno de Python:

```powershell
npm run setup:protoboard
```

El comando crea `protoboard_mapper/.venv`, instala sus dependencias y prepara Grounding DINO. La primera ejecución necesita conexión a Internet para descargar sus pesos.

Para usar solamente el simulador no es necesario preparar Python.

## Comandos

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia el servidor de desarrollo |
| `npm run build` | Compila la aplicación para producción |
| `npm run start` | Inicia la compilación de producción |
| `npm run lint` | Ejecuta ESLint |
| `npm run setup:protoboard` | Prepara la integración de importación de fotografías |

## Rutas principales

| Ruta | Contenido |
| --- | --- |
| `/` | Página principal |
| `/simulador` | Playground y montaje de circuitos |
| `/componentes` | Catálogo de componentes |
| `/componentes/3d` | Explorador de modelos 3D |
| `/componentes/fallos` | Catálogo de fallos |
| `/componentes/coordenadas` | Coordenadas de la geometría |
| `/cursos` | Cursos y lecciones |
| `/crear-cuenta` | Registro de usuario |
| `/iniciar-sesion` | Inicio de sesión |

## Estructura del proyecto

```text
src/
├── app/              # App Router, páginas y rutas API
├── components/       # Componentes reutilizables y visualización
├── content/          # Contenido estático de cursos y componentes
└── lib/              # Sesiones, base de datos y utilidades
database/             # Esquema y usuario de MySQL
protoboard_mapper/    # Procesamiento Python de imágenes
simulacion/           # Biblioteca TypeScript de simulación
public/               # Recursos públicos e iconografía
```

## Seguridad local

- No publiques credenciales de MySQL ni modelos locales.
- Git ignora `.env` y `.env.local`.
- Sustituye siempre `CAMBIA_ESTA_CLAVE` antes de crear el usuario de base de datos.
- Chip y la importación de imágenes usan recursos locales; revisa los datos enviados por las rutas API antes de exponer el servidor.

## Licencia

Este proyecto se distribuye bajo la licencia MIT. Consulta [LICENSE](LICENSE).
