# Plan: orientación de componentes en 2D y 3D

## Cambios

1. **Estado y geometría 2D** — agregar cuartos de vuelta al tipo `Part`; usar coordenadas rotadas para terminales, snap, contactos y agujeros de protoboard; intercambiar los límites del componente al girar; aplicar el ángulo al arte SVG.
2. **Vista 3D y cables** — pasar orientación en `Placed`; rotar el grupo de cada modelo sobre el eje vertical; considerar terminales orientadas al alinear modelos con agujeros; actualizar extremos y salidas de cables al rotar.
3. **Control** — mostrar `Girar 90°` al seleccionar una pieza, integrándolo con el historial y el mensaje/estado de edición existentes.

## Revisiones

- Seguir referencias de terminales por ID y conservar sus conexiones al girar.
- Considerar valores copiados/importados por el estado existente y la rotación inicial 0.
- No añadir dependencias ni cambiar el solver.
