# Diseño: armar circuitos desde Chip

## Intención

Permitir que una persona describa en lenguaje natural el circuito que quiere y que Chip convierta esa petición en un montaje visible y editable en `/simulador`. Por ejemplo, “Prendamos un LED” debe crear un LED rojo, una resistencia en serie y una batería, conectados con la polaridad correcta.

## Estado actual y límites

- `Mascot` ya está montado en el playground y envía preguntas a `replyTo`; las acciones de identificar proyectos y errores llaman a `/api/projects/suggest`.
- `Playground` mantiene `parts` y `wires` en estado local, y su `ProjectCircuit` ya representa tipos/nombres/valores, terminales y conexiones.
- El catálogo de tipos, valores iniciales, terminales, colocación y simulación vive en `src/components/playground.tsx`. El solver y `componentSpecs.ts` ya definen límites eléctricos y reglas como resistencia en serie para LED.
- El nuevo flujo debe usar el mismo modelo local del playground. No debe permitir que una salida libre del modelo escriba estado arbitrario.

## Objetivos

- Interpretar una solicitud de circuito como una lista estructurada de componentes, propiedades y conexiones.
- Validar tipos, pines, valores permitidos y reglas eléctricas antes de aplicar el montaje.
- Colocar el montaje completo en el área de trabajo y dejarlo listo para editar y simular.
- Conservar la edición manual, el historial undo/redo y las acciones actuales de Chip.
- Explicar supuestos y valores agregados por seguridad (por ejemplo, una resistencia de 470 Ω para proteger el LED).

## No objetivos

- Generar o ejecutar firmware/código para microcontroladores.
- Interpretar fotos o manipular hardware real.
- Crear un sistema general de diseño electrónico, optimización de PCB o síntesis de circuitos arbitrarios.
- Cambiar el solver eléctrico o las reglas eléctricas existentes.

## Enfoques considerados

1. **El modelo devuelve piezas/cables directamente:** poca lógica de traducción, pero las salidas pueden tener IDs, pines, valores o topologías inválidas; difícil de hacer confiable y de mapear a geometría.
2. **El modelo devuelve una intención estructurada y el cliente construye el montaje validado (elegido):** una ruta dedicada genera un borrador JSON con tipos conocidos, valores y enlaces por terminal; el cliente valida contra el catálogo real y crea posiciones/cables usando funciones existentes. Es algo más de código, pero limita el poder del modelo y aprovecha undo/redo y simulación.
3. **Solo plantillas deterministas:** máxima previsibilidad para pocos ejemplos, pero no cubre solicitudes variadas. Puede añadirse después como atajo para recetas conocidas; no es el flujo principal.

## Diseño elegido

Agregar una ruta `POST /api/circuits/draft` que reciba la petición en lenguaje natural y devuelva exclusivamente un borrador con `components`, `connections` y una explicación breve. Cada componente usa un `kind` del catálogo, un `value` opcional y parámetros permitidos; cada conexión referencia `{ componentId, terminalId }`. Para “Prendamos un LED”, la respuesta debe incluir `battery` (9 V), `resistor` (470 Ω) y `led` rojo, con conexiones batería+ → resistencia → ánodo y cátodo → batería−. La ruta validará estructura, tamaños, tipos, cantidades, pines y valores; no acepta coordenadas ni IDs persistentes del modelo.

`Mascot` detectará la intención de armar/modificar un circuito y enviará texto y el inventario actual si la petición depende de él. El resultado se mostrará en Chip y se aplicará al playground a través de un callback tipado. La aplicación asignará IDs nuevos, dispondrá las piezas en una zona libre, ajustará los valores a los límites del catálogo, creará cables del playground, invalidará resultados de simulación y registrará todo como una sola edición undoable. Si el usuario pide modificar un circuito existente, el borrador describe una operación explícita (añadir/reemplazar); el MVP puede limitarse a añadir un circuito nuevo y pedir aclaración ante una modificación ambigua. El circuito existente no se borra sin una petición explícita.

## Seguridad y fallos

- El modelo solo propone una receta estructurada; una función local valida la lista contra `specs`, pines reales y límites de `componentSpecs.ts` antes de cambiar estado.
- La API limita tamaño de solicitud, cantidad de componentes/cables y maneja errores/timeout de Ollama con mensajes accionables, siguiendo el patrón de `/api/projects/suggest`.
- Los valores por defecto deben ser seguros para los casos soportados; cualquier solicitud ambigua o tipo/pin no reconocido produce una explicación o pregunta, no una modificación parcial.
- La nueva acción no afecta `Identificar mi proyecto` ni `Errores probables`.

## Criterio de aceptación

Al escribir “Prendamos un LED” en Chip, el playground recibe una batería, resistencia y LED conectados en un circuito cerrado con polaridad correcta; el mensaje indica los valores elegidos, el montaje se puede simular, y Undo elimina el montaje completo. Una respuesta inválida o no disponible no modifica el circuito.

## Decisiones para quien implemente

Mantener la integración con Ollama local ya configurada (`OLLAMA_MODEL`, `http://127.0.0.1:11434`), no agregar dependencias, compartir los tipos de circuito entre Chip y el playground donde corresponda, y seguir los patrones del repo para rutas Next.js y edición agrupada.
