# Diseño: Next.js en Vercel conectado a Railway MySQL

## Objetivo

Desplegar la aplicación Next.js en Vercel y conservar sus funciones actuales de cuenta, perfil, avance de cursos y proyectos guardados usando la base MySQL de Railway. En esta etapa no se implementa ni despliega FastAPI en Render.

## Enfoques considerados

- **Conexión MySQL desde el navegador:** descartada porque expondría las credenciales y permitiría acceso directo a la base.
- **Acciones del servidor de Next.js conectadas a MySQL:** elegido. El código ya ejecuta consultas en el servidor con `mysql2` y marca los módulos de base de datos como `server-only`; requiere menos cambios y mantiene las credenciales fuera del cliente.
- **API FastAPI en Render entre Next.js y MySQL:** pospuesta a la siguiente etapa, según el alcance acordado.

## Diseño

- Vercel alojará Next.js en el runtime Node.js. Las acciones del servidor y consultas existentes seguirán siendo el único acceso de la aplicación a MySQL.
- Vercel usará la URL pública TCP de Railway, no el túnel local `127.0.0.1`. `DATABASE_URL` y `SESSION_SECRET` serán variables privadas de Vercel, nunca variables `NEXT_PUBLIC_*`.
- La conexión remota conservará TLS y validará la cadena con la CA MySQL fijada en `MYSQL_SSL_CA`. En Vercel se omite solo la comparación del hostname, porque el certificado autogenerado de MySQL tiene un CN que no coincide con el hostname del TCP Proxy. No se desactiva la validación de la cadena.
- El pool deberá ser adecuado para funciones de Vercel y limitar conexiones concurrentes a Railway.
- El esquema compartido no contiene `apellido` ni `avatar_perfil`, aunque el código del perfil las consulta y modifica. Antes de habilitar perfil en producción, se agregará una migración SQL pequeña y compatible con los datos existentes, o se ajustará el código para usar solo las columnas existentes.
- Se documentarán las variables de entorno y el despliegue. No se guardarán credenciales en el repositorio.

## Alcance y límites

Incluye preparar la conexión remota, alinear el perfil con el esquema, y dejar el proyecto listo para importar en Vercel y probar las operaciones MySQL desde el despliegue. No incluye Render/FastAPI, cambios visuales, ni conexión directa del navegador a MySQL.

## Criterio de aceptación

Desde un despliegue de Vercel configurado con la URL TCP pública de Railway, la CA MySQL fijada y los secretos privados, se puede crear una cuenta, iniciar sesión y ejecutar las operaciones de perfil, avance y proyectos que correspondan al esquema; las credenciales no aparecen en el bundle del navegador. La conexión usa TLS y valida la cadena con la CA fijada.
