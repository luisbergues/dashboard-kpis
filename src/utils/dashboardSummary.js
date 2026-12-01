// Resumen del Dashboard calculado en codigo.
//
// Antes el Executive/Weekly Summary y la tarjeta "projects in 'Check'" eran
// texto que genera el propio Sheet, y sus cifras no coincidian con la tabla de
// proyectos que muestra el resto del Dashboard (decia "7 en Check" con 10, y
// nombraba ingenieros "en revision" que no tenian nada en Review). Aca todo
// sale de `priorityAnalysis`, la misma fuente que Pipeline y que las listas
// On Hold / Activos del Dashboard. Sin IA: un texto armado con plantilla no
// puede inventar cifras ni nombres.

// Mismo orden de chequeo que getStatusColorClass en DashboardView: un status
// "ENG CHECK" cuenta como Check, no como Engineering.
export function stageOf(status) {
  const s = String(status || '').toUpperCase();
  if (s.includes('HOLD') || s.includes('PAUSA')) return 'onHold';
  if (s.includes('CHECK')) return 'check';
  if (s.includes('REVIEW')) return 'review';
  if (s.includes('ENG')) return 'engineering';
  if (s.includes('NEST')) return 'nesting';
  return 'other';
}

/**
 * @param {Array<{status?: string, eng?: string}>} projects - priorityAnalysis
 * @param {number|null} completedThisWeek - de weekly_completed; null = sin dato
 */
export function computeDashboardCounts(projects, completedThisWeek = null) {
  const counts = { active: 0, onHold: 0, check: 0, review: 0, engineering: 0 };
  const reviewers = new Set();
  (projects || []).forEach(p => {
    const stage = stageOf(p.status);
    if (stage === 'onHold') {
      counts.onHold++;
      return;
    }
    counts.active++;
    if (stage in counts) counts[stage]++;
    const eng = String(p.eng || '').trim();
    if (stage === 'review' && eng) reviewers.add(eng);
  });
  return { ...counts, completedThisWeek, reviewEngineers: [...reviewers].sort() };
}

/** Proyectos en Check, para la tarjeta de alerta. */
export function projectsInCheck(projects) {
  return (projects || []).filter(p => stageOf(p.status) === 'check');
}

/** Texto de Executive y Weekly Summary a partir de los conteos ya calculados. */
export function buildDashboardSummary(c, language = 'en') {
  const list = (names) => names.join(', ');
  if (language === 'es') {
    return {
      executive: `${c.active} proyectos activos y ${c.onHold} en pausa (On Hold). `
        + `Por etapa: ${c.check} en Check, ${c.review} en Review y ${c.engineering} en Engineering.`,
      weekly: (c.completedThisWeek === null
        ? 'Completados esta semana: todavía sin dato. '
        : `Completados esta semana: ${c.completedThisWeek}. `)
        + (c.reviewEngineers.length > 0
          ? `Ingenieros con proyectos en Review: ${list(c.reviewEngineers)}.`
          : 'No hay proyectos en Review.'),
    };
  }
  return {
    executive: `${c.active} active projects and ${c.onHold} on hold. `
      + `By stage: ${c.check} in Check, ${c.review} in Review and ${c.engineering} in Engineering.`,
    weekly: (c.completedThisWeek === null
      ? 'Completed this week: no data yet. '
      : `Completed this week: ${c.completedThisWeek}. `)
      + (c.reviewEngineers.length > 0
        ? `Engineers with projects in Review: ${list(c.reviewEngineers)}.`
        : 'No projects in Review.'),
  };
}
