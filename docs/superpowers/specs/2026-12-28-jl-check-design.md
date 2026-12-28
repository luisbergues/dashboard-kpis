# JL Check en la app: diseño

**Fecha:** 2026-12-28
**Estado:** aprobado por Luis el 2026-12-28
**Origen:** programa JL Engineering Check (`../JL ENGINEERING CHECK APP/jl-check/JL Engineering Check app`)

## Para qué

Que todos los ingenieros usen la corrección de paquetes, los agujeros y los
generadores de ESS e IP dentro de la app donde ya están los proyectos, con el
mismo inicio de sesión, sin abrir un programa aparte.

## Etapas

1. **Herramientas:** No-Bore y generadores de ESS e IP. Es lo que detalla este documento.
2. **Corrección con IA:** subir documentos, doble lectura (código + IA), revisión y resultados.
3. **Historial compartido** por SO, con quién revisó y quién resolvió cada punto.

Cada etapa se puede publicar y usar sola. Las etapas 2 y 3 tendrán su propio diseño.

## Decidido por Luis

- La usan todos los ingenieros.
- Se empieza por No-Bore y los generadores.
- La corrección sale con IA desde el primer día: no se publica una versión sin IA.
- Nada de esto trae el Bloc de Notas del programa: ya existe Mi Bloc.

## Etapa 1: qué hace

**Pestaña "JL Check"** en el menú, para todos los usuarios aprobados menos los
diseñadores. Adentro, tres secciones: **ESS**, **IP** y **No-Bore**. En la
etapa 2 se suma **Corrección** como primera sección.

### Generadores de ESS e IP

- Muestran las plantillas actuales de ingeniería tal cual: mismo aspecto, mismos
  campos y mismo archivo descargado. No se traducen ni se rediseñan.
- **Elegir proyecto (nuevo):** una lista con los proyectos de la planilla completa
  el JOB NAME del ESS (`SO nombre`) o el nombre de cliente del IP. Es opcional,
  solo completa el campo si está vacío y se puede corregir a mano.
- Abrir un archivo `.html` ya hecho, imprimir, abrir aparte y empezar uno nuevo.
- Guardar avances con nombre, abrirlos y borrarlos.
- El botón "Usar en el chequeo" del programa aparece recién en la etapa 2.

### No-Bore

- Igual que hoy: alto del panel, estantes fijos y ajustables, agujeros extra,
  distribuir parejo, rangos "No Holes" para copiar al KCD, tablero de comparación.
- Textos en inglés y español, y colores claro y oscuro de la app.
- Las cuentas se copian sin cambios, con sus pruebas.

### Lo que no se pierde

- Lo que está en pantalla se guarda solo en ese navegador, y al volver a la
  sección se recupera. Cambiar de pestaña, recargar o una actualización de la
  app no borra el trabajo.
- Los avances quedan **solo en esa computadora**, como hoy, y separados por
  usuario. Compartirlos se decide en la etapa 3.
- Los avances guardados en el programa original no se pasan solos. Un ESS o IP
  se pasa descargándolo allá y abriéndolo acá; un No-Bore hay que rehacerlo.

## Decisiones mías (corregibles)

- La pestaña se llama "JL Check" en los dos idiomas.
- También la ven los administrativos y el nester, igual que el resto de la app.
- La pestaña ESS actual (automática, solo super admin) queda como está.
- El programa original sigue funcionando hasta que la etapa 3 esté probada.
  Mientras tanto, un cambio de norma o de plantilla hay que hacerlo en los dos.
- La pantalla "Plantillas" del programa no se trae: no tiene ninguna versión
  publicada. Una plantilla nueva se cambia en el código.

## Enfoques considerados

- **Pestaña propia (elegido):** mismo inicio de sesión, idioma, tema y datos de proyectos.
  Cuesta adaptar pantallas y mantener dos copias por un tiempo.
- **Incrustar el programa actual:** más rápido, pero abierto a cualquiera con el
  link y sin los datos de los proyectos.
- **Un link en el menú:** casi gratis, pero no integra nada.

## Cómo se construye

- `src/jlcheck/`: código nuevo. `noBore.js` y `fractions.js` se copian sin cambios.
  No importa nada del programa original.
- `src/views/JlCheckView.jsx`: carga diferida, para no hacer más pesado el inicio.
- `src/jlcheck/templates/ESS.html` e `IP.html`: copias exactas, en un iframe que
  aísla sus estilos.
- **Cambio posterior a la aprobación:** el iframe va aislado (`sandbox` sin
  `allow-same-origin`). Un `.html` abierto desde un archivo ejecuta sus propios
  scripts, y con los permisos de la app podría leer la sesión de Firebase. La app
  y la hoja se hablan solo por mensajes (`templateBridge.js`). Así tampoco hace
  falta tocar `vercel.json` ni `vite.config.js`.
- Si algún día la CSP pasa de solo avisar a bloquear, hay que contemplar los
  scripts de estas plantillas: la hoja hereda la política de la app.
- Los avances van en IndexedDB, con el usuario en la clave. Sin reglas nuevas
  de Firebase, sin funciones nuevas en Vercel y sin dependencias nuevas.
- Estilos con los colores de `src/index.css` y nombres propios, sin copiar
  `App.css`, que cambia botones y campos de toda la página.

## Cómo se prueba

- Las pruebas de No-Bore del programa, pasadas a Vitest, con los mismos resultados.
- Una prueba compara las plantillas con la copia original para detectar cambios sin querer.
- Guardar, recuperar y separar avances por usuario; un usuario no ve los de otro.
- Recorrido en el navegador: completar y descargar un ESS y un IP, volver a
  abrirlos, imprimir, No-Bore completo, celular, claro y oscuro, inglés y español.

## Etapa 2, lo que ya se sabe

- Las llamadas a la IA van a exigir inicio de sesión; hoy las del programa no lo piden.
- La IA usa por defecto Gemini, con la clave que la app ya tiene. El
  programa también admite Claude; elegirlo necesita una clave paga aparte.
- Los documentos de los clientes se mandan al proveedor de IA, como ya hace el programa.
- El programa lee los PDF con pdf.js 4 y la app usa la 6, que entrega los trazos
  de los dibujos en otro formato. Hay que instalar las dos, y comparar la lectura
  con la actual sobre paquetes reales.
- Los paquetes reales de prueba tienen datos de clientes: no se copian a este repositorio.
- Los mensajes de la corrección están solo en español. Falta decidir si se traducen.

## Fuera de alcance de la etapa 1

Corrección, IA, historial compartido, plantillas editables desde la app y
reemplazar la pestaña ESS actual.
