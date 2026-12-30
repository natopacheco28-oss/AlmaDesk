# Seguridad: decisiones, controles y pendientes

## Controles implementados

- `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true` y `sandbox: true`.
- Preload reducido a una API tipada; el renderer no recibe SQLite, Node.js ni credenciales del proceso principal.
- Sesiones en memoria vinculadas al `webContents`, con expiración absoluta de 8 horas e inactividad de 30 minutos. Cada IPC comprueba sesión, usuario activo y rol.
- Configuración inicial de un solo uso. No hay credenciales bootstrap ni recuperaciones universales en GitHub.
- scrypt con sal aleatoria para contraseñas y códigos de recuperación. Códigos individuales de un solo uso; un administrador puede rotarlos.
- Límite de cinco intentos fallidos por ventana y periodo de bloqueo de 15 minutos.
- Validación Zod en cada entrada IPC, consultas parametrizadas, llaves foráneas, índices, migraciones versionadas y transacciones de restauración.
- Proyecciones distintas para asistentes: no reciben antecedentes, notas, pagos, ingresos ni funciones administrativas.
- Cifrado de campos sensibles con Electron `safeStorage`; los registros heredados se cifran al abrir si el llavero está disponible.
- Respaldo AES-256-GCM con sal e IV aleatorios, frase del usuario, autenticación de integridad, validación en base temporal, copia previa y rollback transaccional.
- Auditoría de inicio de sesión, cambios de acceso, pacientes, citas, notas, pagos, usuarios, configuración y respaldos. No se registran contraseñas ni contenidos clínicos en el evento.
- CSP, bloqueo de ventanas externas y navegación externa limitada a la aplicación o al servidor de desarrollo.

## Limitaciones explícitas de SQLite

`better-sqlite3` proporciona SQLite estándar, no SQLCipher. El cifrado por campos con `safeStorage` protege los campos seleccionados, pero no convierte el archivo completo en una base cifrada. `full_name`, `phone`, fechas, importes y metadatos pueden quedar legibles. La clave del llavero no debe copiarse junto a la base. Se recomienda cifrado de disco, permisos de usuario restringidos y respaldo cifrado.

Si el llavero no está disponible, el guardado de campos cifrados falla de forma visible; no se simula cifrado. Una restauración en otro equipo vuelve a cifrar los campos con el llavero local porque el paquete de respaldo se descifra primero con la frase del usuario.

## Recuperación y respaldo

El código de recuperación se muestra una sola vez al crear una cuenta o rotarlo. Después de recuperarse la contraseña, el código se invalida. No existe una clave maestra en el repositorio.

La frase de respaldo debe tener al menos 12 caracteres y se pide en el renderer; no se registra en auditoría. El archivo `.alma` contiene metadatos cifrados, datos de pacientes/citas/notas/pagos/configuración y hashes de usuarios. Protégerlo es tan importante como proteger la frase.

## Pendientes antes de producción con pacientes reales

- Revisión legal, ética y de privacidad aplicable en México; consentimiento, retención y derechos de los pacientes.
- Evaluación de cifrado de disco completo, administración de llaveros y procedimiento de borrado seguro.
- Pruebas de penetración, permisos entre ventanas/usuarios del sistema y recuperación ante fallos de hardware.
- Recibos fiscales, PDF/PNG directo y ticket térmico; el recibo actual es imprimible y informativo.
- Proceso de respaldo externo y prueba de restauración en un equipo de destino.
- Evaluación de una base SQLCipher si se requiere cifrado de todo el archivo SQLite.
- Política institucional de retención, accesos, incidentes y auditoría externa.

No introducir información real de pacientes hasta completar y documentar estos controles.
