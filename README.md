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
- Consulta las lecciones de electrónica y responde preguntas para repasar.
- Crea una cuenta e inicia sesión con una sesión de dos horas.
- Guarda circuitos del simulador y ábrelos desde tu perfil.
- Completa las lecciones al responder correctamente y consulta tus cursos terminados en tu perfil.

## Tecnologías

- Next.js 16 y React 19
- TypeScript
- Tailwind CSS
- Three.js
- avr8js
- Ollama
- Python 3.12 para la importación de imágenes y los experimentos DINOv2

## Requisitos

Requisitos esenciales:

- Node.js 20 o posterior
- npm

Requisitos opcionales según la función:

- MySQL 8 con las tablas `usuarios`, `sesiones`, `proyectos_guardados`, `cursos_completados` y `lecciones_completadas` para las funciones de cuenta
- Ollama para las funciones de Chip
- Python 3.12 para importar protoboards o ejecutar los experimentos DINOv2

## Instalación

1. Clona el repositorio e instala las dependencias:

```powershell
git clone https://github.com/CesarOliva/Xirkuitree.git
cd Xirkuitree
npm install
```

2. Inicia el entorno de desarrollo:

```powershell
npm run dev
```

Abre `http://localhost:3000`.

## Funciones opcionales

### Crear cuentas e iniciar sesión

Usa `.env.example` como referencia para configurar la conexión con tu base `circuitos`. Completa `DB_USER` y `DB_PASSWORD` en `.env` o `.env.local`.

La cuenta de MySQL necesita estos permisos sobre las tablas del esquema.

| Tablas | Permisos |
| --- | --- |
| `usuarios`, `sesiones` | `SELECT`, `INSERT`, `DELETE` |
| `proyectos_guardados`, `cursos_completados` | `SELECT`, `INSERT`, `UPDATE` |
| `lecciones_completadas` | `SELECT`, `INSERT` |

Genera el valor de `SESSION_SECRET` con este comando y guárdalo en el mismo archivo de entorno.

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

### Chip con Ollama

Instala [Ollama](https://ollama.com/) y descarga los modelos usados por el proyecto:

```powershell
ollama pull llama3.1:8b
ollama pull llama3.2:1b
```

Usa `.env.example` como referencia para configurar los modelos en `.env.local`.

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
| `/iniciar-sesion` | Inicio de sesión |
| `/crear-cuenta` | Registro de usuarios |
| `/perfil` | Circuitos guardados, cursos completados y gestión de la cuenta |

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
```

## Seguridad local

- No publiques modelos locales.
- Git ignora `.env` y `.env.local`.
- Chip y la importación de imágenes usan recursos locales; revisa los datos enviados por las rutas API antes de exponer el servidor.

## Licencia

Este proyecto se distribuye bajo la licencia MIT. Consulta [LICENSE](LICENSE).
