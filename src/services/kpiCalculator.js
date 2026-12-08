/**
 * KPI Calculator Service (Clean Architecture)
 * Contains isolated mathematical formulas and business logic for JL Closets metrics.
 */
import { shortProjectName } from '../utils/projectName';
import { parseInstallDateLocal } from '../utils/dateFormat';
import { isBlankSheetDate } from '../utils/finalsAlerts';
import { measureValidation, storedMetricHours } from '../utils/validationMeasure';

/**
 * Parses a currency string to a float number
 * @param {string|number} costStr - e.g. "$170,195.00" or 170195
 * @returns {number}
 */
export function parseCurrency(costStr) {
  if (costStr === undefined || costStr === null) return 0;
  if (typeof costStr === 'number') return costStr;
  const cleaned = costStr.replace(/[^0-9.-]+/g, "");
  const val = parseFloat(cleaned);
  return isNaN(val) ? 0 : val;
}

/**
 * Calculates the Design-to-Order Conversion Rate
 * Formula: Completed Projects / (Total Active Projects + Completed Projects) * 100
 * @param {number} completedCount 
 * @param {number} activeCount 
 * @returns {number} Percentage (0-100), rounded to 1 decimal place
 */
export function calculateConversionRate(completedCount, activeCount) {
  const completed = Number(completedCount) || 0;
  const active = Number(activeCount) || 0;
  const total = completed + active;
  if (total === 0) return 0.0;
  return parseFloat(((completed / total) * 100).toFixed(1));
}

/**
 * Calculates the Budget Deviation (percentage of total value represented by ON HOLD projects)
 * Formula: On Hold Value / Total Value * 100
 * @param {string|number} onHoldValue 
 * @param {string|number} totalValue 
 * @returns {number} Percentage (0-100), rounded to 1 decimal place
 */
export function calculateBudgetDeviation(onHoldValue, totalValue) {
  const hold = parseCurrency(onHoldValue);
  const total = parseCurrency(totalValue);
  if (total === 0) return 0.0;
  return parseFloat(((hold / total) * 100).toFixed(1));
}

/**
 * Calculates the average validation time in hours for completed engineering checks
 * @param {Object} engineeringChecks - map of SO# -> { started, finished }
 * @returns {number} Average time in hours, rounded to 1 decimal place
 */
export function calculateAverageValidationTime(engineeringChecks) {
  if (!engineeringChecks || typeof engineeringChecks !== 'object') return 0.0;
  
  let totalHours = 0;
  let completedChecksCount = 0;

  Object.values(engineeringChecks).forEach(check => {
    if (check && check.started && check.finished) {
      const start = new Date(check.started);
      const finish = new Date(check.finished);
      
      if (!isNaN(start) && !isNaN(finish) && finish >= start) {
        const diffMs = finish.getTime() - start.getTime();
        const diffHours = diffMs / (1000 * 60 * 60);
        totalHours += diffHours;
        completedChecksCount++;
      }
    }
  });

  if (completedChecksCount === 0) return 0.0;
  return parseFloat((totalHours / completedChecksCount).toFixed(1));
}

/**
 * Extracts and groups File Requests per designer from on-hold notes
 * Calculates percentage based on their total active projects.
 * Keywords scanned: CAD, measure, KCD, file, drawing, inconsistent, error, etc.
 * @param {Array} onHoldNotes - list of { designer, project, notes }
 * @param {Array} projects - priorityAnalysis list to count total active projects
 * @returns {Object} { designerStats: { designerName: { requests, total, percentage } }, totalRequests }
 */
export function calculateFileRequestsPercentage(onHoldNotes, projects = []) {
  const result = {
    designerStats: {},
    totalRequests: 0
  };

  if (!Array.isArray(onHoldNotes)) return result;

  // First, count total active projects per designer
  projects.forEach(p => {
    if (!p.eng) return;
    let designer = p.eng.trim();
    if (!result.designerStats[designer]) {
      result.designerStats[designer] = { requests: 0, total: 0, percentage: 0 };
    }
    result.designerStats[designer].total += 1;
  });

  const cadKeywords = [
    'cad', 'kcd', 'measure', 'file', 'drawing', 'inconsistent', 'error', 
    'medida', 'dibujo', 'plano', 'ajuste', 'archivo', 'falta'
  ];

  onHoldNotes.forEach(note => {
    if (!note || !note.notes) return;
    
    const notesLower = note.notes.toLowerCase();
    const isFileRequest = cadKeywords.some(keyword => notesLower.includes(keyword));

    if (isFileRequest) {
      let designer = 'Unassigned';
      if (note.designer) {
        designer = note.designer.split('\n')[0].split('<')[0].replace(/[^a-zA-Z\s]/g, '').trim();
        if (!designer) designer = note.designer.trim();
      }

      // Try to map to existing designer if names slightly mismatch (simple fallback)
      let matchedDesigner = Object.keys(result.designerStats).find(d => d.toLowerCase() === designer.toLowerCase()) || designer;

      if (!result.designerStats[matchedDesigner]) {
        result.designerStats[matchedDesigner] = { requests: 0, total: 0, percentage: 0 };
      }

      result.designerStats[matchedDesigner].requests += 1;
      result.totalRequests += 1;
    }
  });

  // Calculate percentages
  Object.values(result.designerStats).forEach(stats => {
    if (stats.total > 0) {
      stats.percentage = parseFloat(((stats.requests / stats.total) * 100).toFixed(1));
    } else {
      stats.percentage = stats.requests > 0 ? 100 : 0; // If they have requests but no active projects
    }
  });

  return result;
}

/**
 * Predicts installation bottlenecks in the upcoming 7 days
 * @param {Array} projects - priorityAnalysis projects
 * @param {string} referenceDateStr - ISO date or date string to count from (default: now)
 * @returns {Array} List of bottleneck alerts { type, message, severity, date, projects: [] }
 */
export function predictBottlenecks(projects, referenceDateStr = new Date().toISOString()) {
  if (!Array.isArray(projects)) return [];

  // Ambos lados se truncan al DIA local antes de comparar. Antes refDate era
  // un instante completo (toISOString() trae la hora) y installDate se parseaba
  // como medianoche UTC, asi que un install de hoy caia "antes" de la
  // referencia y quedaba fuera de la ventana de 7 dias.
  const refRaw = new Date(referenceDateStr);
  const refDate = isNaN(refRaw.getTime())
    ? null
    : new Date(refRaw.getFullYear(), refRaw.getMonth(), refRaw.getDate());
  if (!refDate) return [];
  const oneDayMs = 24 * 60 * 60 * 1000;
  const next7DaysEnd = new Date(refDate.getTime() + 7 * oneDayMs);

  const upcomingProjects = [];
  const workloadByDesigner = {};

  projects.forEach(p => {
    if (!p.install) return;
    const installDate = parseInstallDateLocal(p.install);

    if (installDate) {
      // 1. Tracks workload by designer for active pre-production projects
      if (p.eng && ['engineering', 'check', 'review'].includes(p.status?.toLowerCase())) {
        workloadByDesigner[p.eng] = (workloadByDesigner[p.eng] || 0) + 1;
      }

      // 2. Track installations in the next 7 days
      if (installDate >= refDate && installDate <= next7DaysEnd) {
        upcomingProjects.push(p);
      }
    }
  });

  const alerts = [];

  // Capacity Warning: Single installation date with > 2 projects
  const installsByDate = {};
  upcomingProjects.forEach(p => {
    installsByDate[p.install] = installsByDate[p.install] || [];
    installsByDate[p.install].push(p);
  });

  Object.entries(installsByDate).forEach(([date, projs]) => {
    if (projs.length > 2) {
      alerts.push({
        type: 'capacity_bottleneck',
        date,
        severity: 'high',
        message: `High installation load on ${date}: ${projs.length} projects scheduled.`,
        projects: projs.map(p => `#${p.so} ${shortProjectName(p.name)}`)
      });
    }
  });

  // Stage Warning: Projects scheduled for install in 7 days but still in pre-production
  upcomingProjects.forEach(p => {
    const status = p.status?.toLowerCase() || '';
    if (['engineering', 'check', 'review', 'on hold'].includes(status)) {
      const isCritical = status === 'on hold';
      alerts.push({
        type: 'delayed_installation_risk',
        date: p.install,
        severity: isCritical ? 'critical' : 'high',
        message: `Project #${p.so} (${shortProjectName(p.name)}) is scheduled for installation on ${p.install} but is currently ${p.status.toUpperCase()}.`,
        projects: [`#${p.so} ${shortProjectName(p.name)}`]
      });
    }
  });

  // Designer Workload Overload Warning
  Object.entries(workloadByDesigner).forEach(([designer, count]) => {
    if (count > 3) {
      alerts.push({
        type: 'designer_overload',
        designer,
        severity: 'medium',
        message: `Designer ${designer} has a high workload: ${count} active projects in pre-production.`,
        projects: []
      });
    }
  });

  return alerts;
}

/**
 * Calculates the number of projects currently ON HOLD that have been on hold for more than 3 days
 * @param {Array} projects - priorityAnalysis list
 * @param {Object} projectHistory - map of SO# -> list of history events
 * @param {string} currentDateStr - current reference date
 * @returns {number}
 */
export function getDelayedProjectsCount(projects, projectHistory = {}, currentDateStr = new Date().toISOString()) {
  if (!Array.isArray(projects)) return 0;
  
  const currentDate = new Date(currentDateStr);
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  let delayedCount = 0;

  projects.forEach(p => {
    if (p.status?.toUpperCase() === 'ON HOLD') {
      const history = projectHistory[p.so] || [];
      // Find the latest status change to ON HOLD
      const holdEvents = history.filter(h => h.type === 'status_change' && h.status === 'ON HOLD');
      
      if (holdEvents.length > 0) {
        // Sort by timestamp descending
        holdEvents.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        const holdDate = new Date(holdEvents[0].timestamp);
        
        if (!isNaN(holdDate)) {
          const elapsed = currentDate.getTime() - holdDate.getTime();
          if (elapsed > threeDaysMs) {
            delayedCount++;
          }
        }
      } else {
        // Fallback: If no history, see if the install date is past or within 3 days.
        // If so, we assume it has been delayed.
        if (p.install) {
          // Medianoche local, no UTC: si no, en zonas UTC-negativas la fecha
          // se corre un dia y marca proyectos como atrasados de mas.
          const installDate = parseInstallDateLocal(p.install);
          if (installDate && installDate.getTime() - currentDate.getTime() < threeDaysMs) {
            delayedCount++;
          }
        }
      }
    }
  });

  return delayedCount;
}

/**
 * Deterministically retrieves a project's location
 * @param {Object} project 
 * @returns {string} Miami, Boca Raton, or Naples
 */
export function getProjectLocation(project) {
  if (!project) return 'Boca Raton';
  const nameLower = (project.name || '').toLowerCase();
  
  if (nameLower.includes('miami')) return 'Miami';
  if (nameLower.includes('boca') || nameLower.includes('raton')) return 'Boca Raton';
  if (nameLower.includes('naples')) return 'Naples';
  
// Stable hash based on SO#
  const soNum = parseInt(project.so, 10) || 0;
  const locations = ['Miami', 'Boca Raton', 'Naples'];
  return locations[soNum % locations.length];
}

/**
 * Calculates weighted average time per stage based on project price
 * @param {Object} projectStages - map of SO# -> stage array [{completed, timestamp}]
 * @param {Array} projects - priorityAnalysis
 * @param {Object} projectHistory - map of SO# -> list of history events
 * @returns {Array} List of { stageLabel, averageHours, isExternal }
 */
export function calculatePersonalStageAverages(projectStages, projects, projectHistory, engineeringChecks = {}, statusHistory = []) {
  const STAGES_CONFIG = [
    { id: 'check1',   label: 'Engineering Check', isExternal: true },
    { id: 'paperwork',label: 'Paperwork',         isExternal: false },
    { id: 'check2',   label: 'Paperwork Check',   isExternal: true },
    { id: 'nesting',  label: 'Nesting',           isExternal: false },
    { id: 'install',  label: 'Install',           isExternal: true }
  ];

  const stageTotals = STAGES_CONFIG.map(s => ({ ...s, totalWeightedHours: 0, totalWeight: 0 }));

  projects.forEach(p => {
    const price = parseCurrency(p.totalAmt) || 1; // fallback weight of 1 if no price
    
    const durations = {
      ingenieria: 0,
      check1: 0,
      paperwork: 0,
      check2: 0,
      nesting: 0,
      install: 0
    };

    // Engineering Check → mapped to Check 1
    const engCheck = engineeringChecks[p.so];
    if (engCheck && engCheck.started && engCheck.finished) {
      const eStart = new Date(engCheck.started);
      const eEnd = new Date(engCheck.finished);
      if (!isNaN(eStart) && !isNaN(eEnd) && eEnd >= eStart) {
        durations['check1'] = (eEnd - eStart) / (1000 * 60 * 60);
      }
    }

    const stages = projectStages && projectStages[p.so];
    if (stages) {
      const getStageDuration = (idx1, idx2) => {
        if (stages[idx1]?.completed && stages[idx1]?.timestamp && stages[idx2]?.completed && stages[idx2]?.timestamp) {
           const t1 = new Date(stages[idx1].timestamp);
           const t2 = new Date(stages[idx2].timestamp);
           if (!isNaN(t1) && !isNaN(t2) && t2 >= t1) {
             return (t2 - t1) / (1000 * 60 * 60);
           }
        }
        return 0;
      };

      // Paperwork: between Engineering (stage[0]) and Paperwork completed (stage[2])
      durations['paperwork'] = getStageDuration(0, 2);

      // Check 2 (Paperwork Check): between Paperwork completed (stage[2]) and Check 2 completed (stage[3])
      durations['check2'] = getStageDuration(2, 3);

      // Nesting: between Check 2 completed (stage[3]) and Nesting completed (stage[4])
      durations['nesting'] = getStageDuration(3, 4);

      // Install: between Nesting completed (stage[4]) and Install completed
      // (stage[5]). Faltaba: 'install' se inicializaba en 0 y nunca se
      // asignaba, asi que `hours > 0` nunca se cumplia, totalWeight jamas
      // acumulaba y la fila Install del grafico daba 0 para todos los
      // ingenieros, siempre.
      durations['install'] = getStageDuration(4, 5);
    }

      // Assign weighted hours for existing stages (now without ingenieria)
      STAGES_CONFIG.forEach((stage, i) => {
        const hours = durations[stage.id];
        if (hours > 0 && hours < 5000) { // Filter out invalid/massive durations
          stageTotals[i].totalWeightedHours += (hours * price);
          stageTotals[i].totalWeight += price;
        }
      });
  });

  return stageTotals.map(s => ({
    label: s.label,
    isExternal: s.isExternal,
    averageHours: s.totalWeight > 0 ? parseFloat((s.totalWeightedHours / s.totalWeight).toFixed(1)) : 0
  }));
}

/**
 * Groups completed projects by month for Check 2 and Nesting
 * @param {Object} projectStages - map of SO# -> stage array
 * @returns {Object} { labels: ['Jan', ...], datasets: [{label: 'Check 2', data: []}, {label: 'Nesting', data: []}] }
 */
export function calculateMonthlyCompletions(projectStages, myProjects = []) {
  const monthsData = {};

  const myProjectSos = new Set(myProjects.map(p => p.so));

  Object.entries(projectStages).forEach(([so, stages]) => {
    // Only count projects belonging to this engineer
    if (!myProjectSos.has(so)) return;

    // Helper to process a stage and increment its monthly count
    const processStage = (stageObj, stageKey) => {
      // Descarta fechas fabricadas, igual que calculateWeeklyCompletions.
      if (stageObj && stageObj.completed && stageObj.timestamp && !stageObj.estimated) {
        const d = new Date(stageObj.timestamp);
        if (!isNaN(d)) {
          const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          if (!monthsData[monthKey]) {
            monthsData[monthKey] = { eng: 0, nesting: 0, complete: 0 };
          }
          if (monthsData[monthKey][stageKey] !== undefined) {
            monthsData[monthKey][stageKey]++;
          }
        }
      }
    };

    // Index 0 is Engineering
    processStage(stages[0], 'eng');

    // Index 4 is Nesting
    processStage(stages[4], 'nesting');

    // Index 5 is Install (Complete)
    processStage(stages[5], 'complete');
  });

  const sortedKeys = Object.keys(monthsData).sort();
  const labels = sortedKeys.map(k => {
    const [y, m] = k.split('-');
    const date = new Date(y, parseInt(m) - 1, 1);
    return date.toLocaleString('default', { month: 'short' });
  });

  const engData = sortedKeys.map(k => monthsData[k].eng);
  const nestingData = sortedKeys.map(k => monthsData[k].nesting);
  const completeData = sortedKeys.map(k => monthsData[k].complete);

  return {
    labels,
    datasets: [
      {
        label: 'Engineering Completed',
        data: engData,
        tone: 'primary', // color: lo resuelve la vista según el tema (utils/chartColors.js)
        tension: 0.4,
        fill: true
      },
      {
        label: 'Nesting Completed',
        data: nestingData,
        tone: 'muted',
        tension: 0.4,
        fill: true
      },
      {
        label: 'Fully Completed',
        data: completeData,
        tone: 'accent',
        tension: 0.4,
        fill: true
      }
    ]
  };
}

// ISO week key (e.g. "2026-W28") so grouping is stable regardless of which
// day of the week a stage happened to be completed on.
function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  // `d` es el JUEVES de la semana (truco ISO para el número de semana) y en
  // UTC: usarlo como etiqueta mostraba el miércoles en Argentina (UTC-3), así
  // que el eje decía "Nov 25" un lunes 23. La etiqueta es el LUNES en hora
  // local, igual que "Week of ..." del Dashboard y weeklyCompleted.js.
  const offsetToMonday = (date.getDay() + 6) % 7;
  const weekStart = new Date(date.getFullYear(), date.getMonth(), date.getDate() - offsetToMonday);
  return { key: `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`, weekStart };
}

/**
 * Same shape and stage semantics as calculateMonthlyCompletions, but grouped
 * by ISO week instead of calendar month — used for the "recent weekly trend"
 * view where month-level granularity is too coarse.
 * @param {Object} projectStages
 * @param {Array} myProjects
 * @param {number} weekCount - how many of the most recent weeks (with data) to keep
 */
export function calculateWeeklyCompletions(projectStages, myProjects = [], weekCount = 8, language = 'en', weekOffset = 0) {
  const weeksData = {};

  const myProjectSos = new Set(myProjects.map(p => p.so));

  Object.entries(projectStages).forEach(([so, stages]) => {
    if (!myProjectSos.has(so)) return;

    const processStage = (stageObj, stageKey) => {
      // `estimated` marca una fecha fabricada por calculateAutomaticStages
      // (el sheet solo trae una fecha por proyecto, asi que las etapas
      // anteriores se rellenaban con "hoy"). Contarlas amontonaba todo en la
      // semana en curso y el grafico mostraba un unico punto. Solo cuentan las
      // transiciones realmente observadas — ver statusTransitions.js.
      if (stageObj && stageObj.completed && stageObj.timestamp && !stageObj.estimated) {
        const d = new Date(stageObj.timestamp);
        if (!isNaN(d)) {
          const { key: weekKey, weekStart } = isoWeekKey(d);
          if (!weeksData[weekKey]) {
            weeksData[weekKey] = { eng: 0, nesting: 0, complete: 0, weekStart };
          }
          if (weeksData[weekKey][stageKey] !== undefined) {
            weeksData[weekKey][stageKey]++;
          }
        }
      }
    };

    processStage(stages[0], 'eng');
    processStage(stages[4], 'nesting');
    processStage(stages[5], 'complete');
  });

  const presentKeys = Object.keys(weeksData).sort();

  // Rellenar las semanas SIN datos con 0 en vez de omitirlas. Antes el eje X
  // solo contenia semanas con actividad, asi que dos semanas separadas por un
  // hueco quedaban contiguas y, con una sola semana, el grafico degeneraba en
  // puntos sueltos sin linea. La serie ahora es continua.
  const filledKeys = [];
  if (presentKeys.length > 0) {
    const cursor = new Date(weeksData[presentKeys[0]].weekStart);
    const lastStart = weeksData[presentKeys[presentKeys.length - 1]].weekStart;
    while (cursor <= lastStart) {
      const { key } = isoWeekKey(cursor);
      if (!weeksData[key]) {
        weeksData[key] = { eng: 0, nesting: 0, complete: 0, weekStart: new Date(cursor) };
      }
      filledKeys.push(key);
      cursor.setDate(cursor.getDate() + 7);
    }
  }

  // Ventana deslizable. `weekOffset` es cuantas semanas hacia atras se corrio
  // el tramo visible: 0 es el extremo mas reciente, que es como se comportaba
  // antes de existir las flechas.
  //
  // El acotado se hace ACA y no solo en la vista: el historial se recalcula en
  // cada refresco, y si se achica (un proyecto que se archiva sin snapshot,
  // por ejemplo) un offset viejo apuntaria fuera del array. Acotar en el
  // calculo garantiza que el eje nunca salga vacio por ese motivo.
  const maxOffset = Math.max(0, filledKeys.length - weekCount);
  const offset = Math.min(Math.max(0, Math.floor(Number(weekOffset) || 0)), maxOffset);
  const end = filledKeys.length - offset;
  const start = Math.max(0, end - weekCount);
  const sortedKeys = filledKeys.slice(start, end);
  const labels = sortedKeys.map(k => {
    const { weekStart } = weeksData[k];
    // Respeta el idioma de la app en vez del locale del sistema operativo.
    return weekStart.toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', {
      month: 'short',
      day: 'numeric',
    });
  });

  const engData = sortedKeys.map(k => weeksData[k].eng);
  const nestingData = sortedKeys.map(k => weeksData[k].nesting);
  const completeData = sortedKeys.map(k => weeksData[k].complete);

  return {
    labels,
    // `weekCount` real tras el relleno: la vista lo usa para decidir si hay
    // suficiente historial como para graficar algo util.
    weeksWithData: presentKeys.length,
    // Semanas disponibles en total (con relleno de huecos incluido) y el
    // offset ya acotado. La vista los usa para desactivar cada flecha en su
    // extremo sin tener que repetir la aritmetica.
    totalWeeks: filledKeys.length,
    weekOffset: offset,
    datasets: [
      {
        // `labelKey` alimenta el diccionario estatico (ver translations.js);
        // `label` queda como respaldo en ingles para contextos sin t().
        labelKey: 'charts.engineeringCompleted',
        label: 'Engineering Completed',
        data: engData,
        tone: 'primary', // color: lo resuelve la vista según el tema (utils/chartColors.js)
        tension: 0.4,
        fill: true
      },
      {
        labelKey: 'charts.nestingCompleted',
        label: 'Nesting Completed',
        data: nestingData,
        tone: 'muted',
        tension: 0.4,
        fill: true
      },
      {
        labelKey: 'charts.fullyCompleted',
        label: 'Fully Completed',
        data: completeData,
        tone: 'accent',
        tension: 0.4,
        fill: true
      }
    ]
  };
}

/**
 * Gets every upcoming install deadline for an engineer.
 * @param {Array} projects
 * @returns {Array} All projects with a defined future install date, with the
 *                  number of days left, soonest first.
 */
export function getUpcomingDeadlines(projects) {
  // Normalize to midnight so an install scheduled for today still counts
  // (0 days left) instead of being dropped by the current time of day.
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const deadlines = [];
  projects.forEach(p => {
    if (p.install) {
      // parseInstallDateLocal ya devuelve medianoche LOCAL: hacer
      // new Date('2026-06-12') + setHours(0,0,0,0) mezclaba UTC con local y
      // corria la fecha un dia hacia atras en toda America.
      const instDate = parseInstallDateLocal(p.install);
      if (instDate) {
        if (instDate >= today) {
          const diff = instDate.getTime() - today.getTime();
          const daysLeft = Math.round(diff / (1000 * 60 * 60 * 24));
          deadlines.push({
            so: p.so,
            name: p.name,
            daysLeft,
            date: p.install
          });
        }
      }
    }
  });

  return deadlines.sort((a, b) => a.daysLeft - b.daysLeft);
}

/**
 * Gets every upcoming Finals date for an engineer.
 *
 * Hermana de getUpcomingDeadlines, con dos diferencias propias del dato:
 * la celda de Finals llega como el literal "NA" cuando todavia no se agendo
 * (no vacia), y un proyecto con Final Taken ya cargado no es "upcoming" —
 * la fecha agendada sigue ahi pero el hito ya paso.
 *
 * Los finals VENCIDOS no salen en esta lista a proposito: de esos avisa la
 * campana (ver utils/finalsAlerts.js). Aca solo va lo que todavia se puede
 * planificar.
 *
 * @param {Array} projects filas de priorityAnalysis
 * @returns {Array} { so, name, daysLeft, date }, de la mas proxima a la mas
 *                  lejana. `date` es la celda cruda: la formatea la vista.
 */
export function getUpcomingFinals(projects) {
  // Medianoche local, para que un finals de HOY cuente como 0 dias en vez de
  // caerse de la lista segun la hora a la que se abra la app.
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const finals = [];
  (projects || []).forEach(p => {
    if (isBlankSheetDate(p.finalsScheduled)) return;
    if (!isBlankSheetDate(p.finalTaken)) return;

    // parseInstallDateLocal, no new Date(): con 'YYYY-MM-DD' el constructor
    // asume UTC y en las Americas la fecha retrocede un dia.
    const finalsDate = parseInstallDateLocal(p.finalsScheduled);
    if (!finalsDate || finalsDate < today) return;

    finals.push({
      so: p.so,
      name: p.name,
      daysLeft: Math.round((finalsDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)),
      date: p.finalsScheduled,
    });
  });

  return finals.sort((a, b) => a.daysLeft - b.daysLeft);
}

/**
 * Calculates total time spent ON HOLD per designer, separating "finals" into a general bucket.
 * @param {Object} projectHistory - map of SO# -> list of history events
 * @param {Array} projects - priorityAnalysis list to map SO# to designer
 * @param {Array} onHoldNotes - current on hold notes from sheet (for current active holds without history reason)
 * @returns {Object} { labels: [], data: [], finalsTimeDays: number }
 */
export function calculateOnHoldTimeByDesigner(projectHistory, projects = [], onHoldNotes = []) {
  const designerTime = {};
  let finalsTimeMs = 0;

  // Map SO# to Designer
  const projectToDesigner = {};
  projects.forEach(p => {
    projectToDesigner[p.so] = p.eng ? p.eng.trim() : 'Unassigned';
  });

  // Helper to check if reason is 'finals'
  const isFinals = (reason) => {
    if (!reason) return false;
    const lower = reason.toLowerCase();
    return lower.includes('final') || lower.includes('finals');
  };

  // Helper to get current sheet note
  const getSheetNote = (so, name) => {
    const note = onHoldNotes.find(n => n.project.includes(so) || name.includes(n.project));
    return note ? note.notes : '';
  };

  const now = new Date().getTime();

  projects.forEach(p => {
    const designer = projectToDesigner[p.so];
    const history = projectHistory[p.so] || [];
    let activeHold = null;

    history.forEach(event => {
      if (event.type === 'status_change') {
        if (event.status === 'ON HOLD') {
          activeHold = {
            start: new Date(event.timestamp).getTime(),
            reason: event.reason || ''
          };
        } else if (activeHold && event.status === 'ACTIVE') {
          const end = new Date(event.timestamp).getTime();
          const duration = end - activeHold.start;
          if (duration > 0) {
            if (isFinals(activeHold.reason)) {
              finalsTimeMs += duration;
            } else {
              designerTime[designer] = (designerTime[designer] || 0) + duration;
            }
          }
          activeHold = null;
        }
      }
    });

    // If currently on hold
    if (activeHold) {
      const duration = now - activeHold.start;
      if (duration > 0) {
        // Try history reason first, fallback to sheet note
        const reason = activeHold.reason || getSheetNote(p.so, p.name);
        if (isFinals(reason)) {
          finalsTimeMs += duration;
        } else {
          designerTime[designer] = (designerTime[designer] || 0) + duration;
        }
      }
    } else if (p.status?.toUpperCase() === 'ON HOLD' && history.length === 0) {
      // If the project is on hold in the sheet but has no history, we can't reliably know when it started.
      // But we could guess it started when install date was missed, or just ignore since we lack start time.
    }
  });

  // Convert MS to Days
  const msToDays = (ms) => parseFloat((ms / (1000 * 60 * 60 * 24)).toFixed(1));

  const sortedDesigners = Object.keys(designerTime).sort((a, b) => designerTime[b] - designerTime[a]);
  const labels = sortedDesigners;
  const data = sortedDesigners.map(d => msToDays(designerTime[d]));

  return {
    labels,
    data,
    finalsTimeDays: msToDays(finalsTimeMs)
  };
}

/**
 * Calculates global validation time: average time between Paperwork completed (entering Check 2)
 * and Check 2 completed (entering Nesting).
 * @param {Object} projectStages - map of SO# -> stage array
 * @param {Array} projects - array of all active/recent projects
 * @returns {number} Average time in hours, rounded to 1 decimal place
 */
/**
 * Horas promedio que tarda un proyecto en pasar de CHECK a NESTING.
 *
 * Mide el par de etapas 3 -> 4 (CHECK -> NESTING). Antes medía 2 -> 3
 * (Paperwork -> CHECK), que no es la validación que se quiere seguir.
 *
 * Solo cuenta etapas con timestamp REAL. `calculateAutomaticStages` marca con
 * `estimated: true` las fechas que fabrica: el sheet trae una sola fecha por
 * proyecto (la del estado actual), así que todas las etapas anteriores salían
 * con la hora de "ahora". Promediar eso daba dos cosas, las dos inútiles: o una
 * diferencia de 0 (dos etapas fabricadas con el mismo instante) o una negativa
 * (una fabricada hoy contra una real de la semana pasada), y ambas quedaban
 * fuera de los filtros — de ahí el "0 hrs" permanente de la tarjeta.
 *
 * Las fechas reales vienen de `project_history/{so}`, que registra las
 * transiciones observadas por la app (ver statusTransitions.js). Un proyecto
 * sin esas transiciones registradas simplemente no entra en el promedio.
 *
 * Un proyecto vivo aporta al promedio solo mientras siga en el sheet: al
 * cerrarse sale de priorityAnalysis y clearAuxData le borra el
 * project_history. Por eso la muestra no crecía nunca — se reciclaba. Los
 * registros de `archive/validation_metrics` (ver validationMetrics.js) son la
 * medición congelada de cada proyecto y hacen que la muestra sea acumulativa.
 *
 * @param {Object} storedMetrics - mapa SO -> medición guardada
 * @returns {{ hours: number, sampleSize: number } | null} null cuando ningún
 *   proyecto tiene las dos transiciones registradas. Deliberadamente NO es 0:
 *   "todavía no hay datos" y "el promedio es cero" son cosas distintas, y
 *   devolver 0 para las dos es lo que hacía que la tarjeta mintiera.
 */
export function calculateGlobalValidationTime(projectStages, projects = [], storedMetrics = {}) {
  // Un SO se cuenta UNA sola vez: un proyecto ya registrado que todavía sigue
  // vivo en el sheet aparecería en las dos fuentes y pesaría el doble.
  const hoursBySo = new Map();

  // Los guardados van primero porque ganan: son la medición original del
  // proyecto, no una recalculada sobre datos que pudieron cambiar.
  Object.entries(storedMetrics || {}).forEach(([so, record]) => {
    const hours = storedMetricHours(record);
    if (hours !== null) hoursBySo.set(String(so), hours);
  });

  if (projectStages) {
    projects.forEach(p => {
      const so = String(p?.so ?? '').trim();
      if (!so || hoursBySo.has(so)) return;

      const measured = measureValidation(projectStages[p.so]);
      if (measured) hoursBySo.set(so, measured.hours);
    });
  }

  if (hoursBySo.size === 0) return null;

  const totalHours = [...hoursBySo.values()].reduce((sum, h) => sum + h, 0);
  return {
    hours: parseFloat((totalHours / hoursBySo.size).toFixed(1)),
    sampleSize: hoursBySo.size,
  };
}

