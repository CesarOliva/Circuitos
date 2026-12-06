# Diseño: reconocer pulsador y potenciómetro al armar circuitos con LED

## Intención

Al pedir «conecta un LED con un pulsador» o «conecta un LED con un potenciómetro», el agente debe crear el circuito e incluir el componente nombrado. La detección de intención del chat debe enviar esas frases al endpoint local; luego el endpoint debe crear una receta que incluya el componente pedido.

## Enfoques considerados

- Corregir las reglas deterministas de `/api/circuits/draft` — elegido: ambas peticiones ya se resuelven localmente, así que el cambio queda en el mismo flujo y es predecible.
- Delegar estas peticiones al modelo — descartado: no es el camino que usan hoy y haría el resultado menos determinista.

## Alcance y decisiones

- Reconocer pulsadores y potenciómetros junto con LED aunque la regla general de LED ya pueda responder.
- Reconocer «pulsador» como componente en la detección de órdenes del chat para que la petición llegue al endpoint de circuitos.
- Para pulsador: fuente, pulsador normalmente abierto, resistencia de 470 Ω y LED en serie. El pulsador inicia suelto y el usuario lo presiona en el simulador.
- Para potenciómetro: usarlo como resistencia variable en serie con una resistencia fija de 470 Ω y el LED. La resistencia fija limita la corriente aun en la posición mínima del potenciómetro.
- Extender la validación de seguridad del LED para considerar el camino interno cerrado de un pulsador presionado y las conexiones resistivas A–W y W–B del potenciómetro; así las recetas seguras pasan la validación existente.
- Mantener intactas las recetas actuales para peticiones de LED sin esos componentes.

## Límites

No se cambia la interfaz visual, no se añade generación con modelo ni soporte general para combinaciones nuevas. El cambio cubre estas dos combinaciones de LED solicitadas.

## Revisión

Este diseño requiere aprobación antes de editar código. Después se prepara un plan breve y se implementa en el reconocimiento de intención, el endpoint y la validación compartida del borrador.
