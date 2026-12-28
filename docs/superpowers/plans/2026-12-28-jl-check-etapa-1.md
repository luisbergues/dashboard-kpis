# JL Check, etapa 1: plan

**Goal:** pestaña "JL Check" con los generadores de ESS e IP y No-Bore.
**Spec:** docs/superpowers/specs/2026-12-28-jl-check-design.md
**Ejecución:** en esta sesión, sin commits (regla de Luis), árbol de trabajo de `main`.

## Global Constraints
- `noBore.js`, `fractions.js` y las dos plantillas son copias exactas.
- Textos por `t('jlCheck.*')` en inglés y español; colores solo con tokens de `src/index.css`.
- Sin dependencias, reglas de Firebase ni funciones de Vercel nuevas.
- La hoja nunca recibe `allow-same-origin`.

## Tareas
1. **Datos:** `toolStore.js` — `createToolStore(uid, backend?)` → `getWork/saveWork/clearWork(kind)`,
   `listDrafts/saveDraft/deleteDraft`; una clave por avance y con uid. `projectOptions.js` —
   `projectOptions(rows, designerName)` → `{ mine, others }`; `projectFill(kind, option)`.
   Pruebas: uid separados, reemplazo por nombre, cerrados y repetidos fuera; No-Bore portado.
2. **Hoja aislada:** `templateBridge.js` (se inyecta como texto) y `templateFrame.js` —
   `withBridge(html)`, `isTemplate(kind, html)`. Pruebas con las plantillas reales en jsdom:
   el puente no queda en el archivo, avisa los cambios, conserva lo escrito.
3. **Pantallas:** `DraftsBar`, `GeneratorTool`, `NoBoreTool`, `NoBoreBoard`, `JlCheckView`, estilos,
   textos, menú y ruta. Pruebas de componente y de acceso (diseñador no).
4. **Control:** suite, eslint, build y recorrido en navegador (descargar, reabrir, recargar,
   cambiar de pestaña, proyecto, celular, temas, idiomas).

## Review Focus
- Cambiar de pestaña justo después de escribir: no se pierde.
- Abrir un IP en ESS, un PDF o un HTML cualquiera: se rechaza con un aviso claro.
- Navegador sin almacenamiento: avisa y pregunta antes de cerrar.
- Dos usuarios en la misma computadora.
- El archivo descargado es igual al del programa original y sirve allá.
