# Diseño: Chip visible en el simulador

- **Objetivo:** hacer accesible la mascota de chat Chip en la ruta `/simulador`.
- **Alcance:** reutilizar `Mascot` y los cursos de `content.listCourses()` desde el contexto servidor de la página del simulador; cargar los estilos existentes.
- **No objetivos:** conectar IA, cambiar las respuestas actuales, duplicar el chat en `playground.tsx` o mostrarlo en otras páginas.
- **Alternativas:** duplicar la interfaz en `playground.tsx` (rechazada por duplicación) o reutilizar el componente desde el simulador (elegida por aprovechar el componente existente).
- **Validación:** ejecutar el chequeo/lint más pequeño disponible para los archivos modificados.
