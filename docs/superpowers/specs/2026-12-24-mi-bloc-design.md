# Mi Bloc: diseño

**Fecha:** 2026-12-24
**Estado:** aprobado por Luis en la conversación
**Origen:** `index.html` "Bloc de Notas Claude" (página de Claude que Luis usa hoy)

## Para qué

Organizar el trabajo propio (hitos, tareas sueltas, notas rápidas) dentro de la
app donde ya están los proyectos, sin mantener una página aparte ni cargar
los proyectos dos veces.

## Decidido por Luis

- Es una ventana propia de la app.
- Los proyectos salen de los que ya tiene asignados, con sus datos enlazados.
- **Las notas no se mezclan.** El bloc es para tareas. Nunca lee ni escribe las
  notas de proyecto de Pipeline / My Projects (`project_notes`) ni las del
  calendario (`calendar_notes`), y esas vistas, el chatbot y la campana nunca
  muestran nada del bloc.

## Qué hace

- **Ventana "Mi Bloc" / "My Pad"** en el menú, para todos los roles menos
  diseñador. Pestañas: Prioridades, Proyectos, Notas, Archivados. Tema e idioma
  de la app.
- **Privada:** cada usuario lee y escribe solo su bloc.
- **Prioridades:** Pendientes, Esta semana (vence en 7 días o menos, vencidos
  incluidos), Vencidos, Hechos. Tareas sueltas, subtareas, filtro por proyecto,
  búsqueda. Orden automático: fecha del hito o, si no tiene, la de instalación;
  después prioridad del proyecto; después orden de carga. Arrastrar o usar
  flechas fija un hito en una posición; se puede soltar uno o todos.
- **Proyectos:** los asignados, por fecha de instalación, con hitos, avance y
  un campo "Apuntes privados". Nombre, SO, diseñador e instalación son de solo
  lectura.
- **Archivados:** "Marcar entregado" archiva solo en el bloc y se puede deshacer.
- **Notas:** título y texto con guardado automático. "Procesar con IA" propone
  hitos, eventos y mails; cada uno se confirma por separado. En un proyecto,
  "Sugerir hitos con IA".
- **Calendar y Gmail:** un link abre el evento o el mail completado; la persona
  lo guarda. Sin permisos de Google nuevos.

## Decisiones mías (corregibles)

- "Asignado" es coincidencia exacta de ENG con el nombre del perfil, también
  para nester y administrativos, que en My Projects ven todo. Si no, su bloc
  tendría los proyectos de todo el equipo.
- Un proyecto con datos en el bloc que pasa a Completed o Cancelled, sale de la
  Sheet o se reasigna aparece en Archivados con el motivo. No se borra nada. Para eso el
  bloc guarda una copia de su nombre e instalación.
- Si la Sheet no cargó, los proyectos guardados siguen como activos.
- Urgencia: vencido o hasta 7 días, rojo; hasta 21, ámbar; más, verde.
- "Procesar con IA" manda el texto de esa nota a Gemini, solo al tocar el botón.

## Fuera de alcance

Dictado, importar lo cargado en el bloc viejo, escribir directo en Calendar o
Gmail, avisos en la campana, compartir el bloc.

## Sería un fracaso si

- Aparece una tarea del bloc en Pipeline, o una nota de proyecto en el bloc.
- Otro usuario puede leer el bloc.
- Se pierde lo que se estaba escribiendo por un refresco de datos.

## Enfoques considerados

1. **Rehacer la interfaz en React y rescatar la lógica (elegido).** Más trabajo;
   queda integrado, testeable y con tema e idioma.
2. **Embeber el HTML en un iframe.** Rápido, pero IA, conectores y guardado
   dependen de `window.claude`, que no existe fuera de Claude, y la app prohíbe
   iframes (`X-Frame-Options: DENY`).
3. **Sumar tareas a My Projects.** Menos pantallas, pero mezcla tareas privadas
   con notas compartidas: justo lo que Luis no quiere.
