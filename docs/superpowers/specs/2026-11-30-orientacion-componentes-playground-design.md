# Diseño: orientación de componentes en los playgrounds 2D y 3D

## Intención

Permitir orientar los componentes del circuito según el montaje que se quiere representar. El cambio debe verse igual en ambas vistas y mantener los cables conectados a las terminales correctas.

## Enfoques considerados

- **Giro en cuartos de vuelta (elegido):** acción `Girar 90°` sobre la pieza seleccionada. Encaja con las posiciones discretas de terminales y la protoboard.
- **Ángulo libre:** permite cualquier orientación, pero agrega complejidad al ajuste de terminales y no aporta a la conexión por agujeros discretos.

## Alcance y comportamiento

- Añadir un control accesible `Girar 90°` para la pieza seleccionada en los controles inferiores.
- Guardar la orientación en el estado del componente para que la vista 2D y la 3D representen el mismo giro.
- Rotar arte, terminales y los puntos usados por cables y contactos. Preservar las referencias de terminal existentes y el historial de deshacer/rehacer.
- Mantener fijo el centro de la pieza; ajustar los límites para que una pieza girada no salga del lienzo.
- El botón suma 90° por uso y permite completar los cuatro giros. Se propone sentido horario en la vista superior.

## Fuera de alcance

- Ángulos distintos de múltiplos de 90°.
- Atajos de teclado, giro de varias piezas a la vez, guardar circuitos o cambiar orientación eléctrica/polaridad.

## Restricciones y decisiones

- Reutilizar React, SVG y Three.js del playground existente, sin dependencias nuevas.
- La orientación pertenece al componente y se conserva al cambiar entre vistas.
- Los cables mantienen su terminal de origen/destino; su extremo visual sigue la posición rotada de esa terminal.
- La simulación eléctrica no cambia por rotar una pieza.
