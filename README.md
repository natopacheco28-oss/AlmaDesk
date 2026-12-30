# AlmaDesk

AlmaDesk es una aplicación de escritorio local para gestión clínica y agenda de consultorios psicológicos. Está construida con **Electron, React, TypeScript, SQLite (better-sqlite3), Tailwind CSS y Vite**.

> **Advertencia:** es una base de ingeniería y no debe usarse con datos reales de pacientes hasta completar una revisión legal, de seguridad y de privacidad aplicable en México. Los expedientes psicológicos son datos sensibles.

## Requisitos

- Node.js 20 LTS o superior y npm.
- Un llavero del sistema operativo compatible con Electron `safeStorage` para cifrar campos clínicos.
- Windows 10/11, macOS o Linux para compilar el instalador correspondiente.

## Instalación y desarrollo

```bash
npm install
npm run dev
```

En el primer inicio, AlmaDesk solicita crear la **única cuenta administrativa inicial**. No hay usuario, contraseña, sal ni clave de recuperación predeterminados. Guarda el código de recuperación que se muestra una sola vez.

```bash
npm run typecheck   # TypeScript del renderer y del proceso principal
npm run lint        # ESLint
npm test            # pruebas unitarias
npm run assets:icons
```

## Compilación

```bash
npm run build          # typecheck + Electron + renderer + electron-builder
npm run build:linux    # AppImage en Linux
```

Los instaladores se generan en `release/`. El código fuente siempre se publica como archivos individuales; los instaladores no sustituyen el repositorio ni son archivos comprimidos de código fuente.

## Funcionalidades

- Configuración inicial de un solo uso, inicio de sesión, cierre de sesión y cambio de contraseña.
- Recuperación con códigos individuales de un solo uso y rotación por un administrador.
- Roles `admin`, `psychologist` y `assistant` con autorización en el proceso principal.
- Pacientes: alta, edición, búsqueda, activo/inactivo, contacto, emergencia, consentimiento y expediente.
- Agenda diaria, semanal y mensual; creación/edición, estados, modalidad, honorarios opcionales y detección de cruces.
- Notas SOAP/DAP con historial y auditoría de modificaciones; no se genera contenido clínico automático.
- Pagos, ingresos diarios/mensuales, adeudos calculados por cita y recibos imprimibles.
- WhatsApp se **abre** con teléfono y mensaje preparados; AlmaDesk no afirma que envió el mensaje.
- Respaldo AES-256-GCM con frase del usuario, validación previa en una base temporal, copia de seguridad antes de restaurar y reemplazo transaccional.
- Registro de auditoría para operaciones sensibles.

## Arquitectura

```text
src/renderer/       Interfaz React y declaraciones de window.alma
src/electron/       Ciclo de vida, IPC, autenticación, SQLite y respaldos
src/shared/         Tipos, contratos de preload y validadores Zod
assets/             Identidad visual
scripts/            Generador local de iconos
docs/              Seguridad y límites de producción
```

El proceso principal compila a `dist-electron/electron/main.js`. El preload se empaqueta como `dist-electron/preload.cjs` para poder usar `sandbox: true` con `contextIsolation: true` y `nodeIntegration: false`.

## Seguridad y privacidad

- Todas las operaciones clínicas, financieras y administrativas exigen una sesión válida en el proceso principal. La sesión se vincula al `webContents`, caduca por inactividad/tiempo absoluto y se valida contra el usuario activo en cada llamada.
- Los parámetros IPC se validan con Zod y las consultas SQLite usan parámetros; no se concatenan valores del renderer en SQL.
- Los asistentes solo reciben proyección de contacto/agenda. Notas, antecedentes, pagos, ingresos, usuarios, auditoría y respaldos están restringidos por rol.
- Las contraseñas usan scrypt con sal aleatoria. No se guardan contraseñas en texto plano ni se publican credenciales universales.
- Los campos clínicos sensibles se cifran mediante `safeStorage` del sistema operativo. SQLite estándar **no es SQLCipher ni cifra toda la base por sí mismo**: nombres, teléfonos y metadatos pueden quedar legibles en el archivo. Se recomienda cifrado de disco y permisos de sistema de archivos restrictivos.
- Los respaldos incluyen datos reales y hashes de cuentas, pero todo el paquete se cifra con AES-256-GCM y una frase introducida por el usuario. AlmaDesk no almacena ni recupera esa frase.
- La restauración valida primero en SQLite en memoria, crea una copia previa y usa una transacción; un error revierte el reemplazo.

Consulta [docs/SECURITY.md](docs/SECURITY.md) para el modelo de amenazas y la lista de pendientes de producción.

## Estado de producción

Todavía se requieren revisión legal y de privacidad, evaluación de cifrado de disco, pruebas en los sistemas operativos de destino, procedimiento de borrado seguro y validación de recibos/facturación. Los recibos son documentos informativos imprimibles; no son recibos fiscales ni generan tickets térmicos. No hay sincronización en la nube.
