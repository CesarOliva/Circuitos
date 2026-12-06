# Diseño: texto de la tarjeta del simulador

- **Intención:** Reducir el texto de la tarjeta del simulador en la página principal, conservando la instrucción hasta «pulsa Simular».
- **Enfoques:** Recortar después de «Simular» (elegido por coincidir con la petición); reescribir todo el párrafo (cambiaría más texto); eliminarlo (quitaría información útil).
- **Alcance:** Solo cambia el párrafo de la tarjeta; se conservan el título, el enlace y el resto de la página.
- **Restricciones:** Integrar el cambio sin sobrescribir las modificaciones locales preexistentes en `src/app/page.tsx`.
