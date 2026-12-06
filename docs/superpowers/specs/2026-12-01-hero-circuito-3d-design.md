# Diseño: Hero a dos columnas con circuito 3D flotante (C2)

## Objetivo y por qué
El inicio de la portada (`Arma, simula y entiende tus circuitos.`) se veía vacío con solo texto centrado sobre el fondo liso. Queremos que desde el primer vistazo el usuario vea un circuito tridimensional vivo junto al titular y pueda girarlo.

## Enfoques considerados
1. **A — Plano técnico centrado:** Cuadrícula de ingeniería y pistas SVG a los lados manteniendo todo centrado. Descartado porque sigue sin mostrar el simulador 3D en acción.
2. **C1 — Vitrina 3D con recuadro:** El circuito 3D encerrado en una tarjeta con borde y el titular mordiendo la orilla izquierda. Descartado a favor de una integración más libre con el fondo.
3. **C2 — Escenario 3D abierto sin recuadro (Elegido):** El circuito 3D flota libre a la derecha sobre un resplandor radial y cuadrícula sutil, mientras los renglones largos del título pasan por delante de la orilla izquierda de la escena.

## Diseño aprobado
- **Disposición y tipografía:** En escritorio, el hero usa dos columnas. El texto se alinea a la izquierda y el título se divide en tres líneas (`Arma, simula` / `y entiende tus` / `circuitos.`) que sobresalen hacia la derecha por encima de la orilla izquierda del lienzo 3D con `z-index` superior, sombra pronunciada y `pointer-events: none` para no bloquear el arrastre del modelo. En pantallas pequeñas se apila en una sola columna.
- **Escena 3D interactiva (decisión del constructor):** Un componente cliente ligero (`HeroCircuit3D`) monta con `Three.js` y `OrbitControls` una protoboard con fuente de 9 V, interruptor, resistencias, LEDs encendidos y puentes jumper reutilizando `buildBreadboard` y `buildModel` de `src/components/simulador3d`. Gira suavemente sola (`autoRotate`), permite rotarla arrastrando con el puntero, retoma el giro tras unos segundos sin interacción y deja libre el scroll vertical de la página.
- **No objetivos:** No reemplaza el simulador completo ni ejecuta el solucionador DC interactivo en el hero.
