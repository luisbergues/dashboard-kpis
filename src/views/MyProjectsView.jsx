import React, { useState, useEffect } from 'react';
import { db, ref, set, onValue, get, child } from '../utils/firebase';
import { saveEngineeringCheck } from '../utils/engineeringCheck';
import { sendOnHoldEvent, sendReleaseHoldEvent, sendQAChecklistEvent, sendNoteEvent, sendStageStatusOnlyEvent } from '../utils/sheetSync';
import { saveMaterialOverride } from '../utils/materialOverrides';
import { shortProjectName } from '../utils/projectName';
import { DESIGNERS } from '../utils/designers';
import { formatDisplayDate } from '../utils/dateFormat';
import { jsPDF } from 'jspdf';
import { useLanguage } from '../utils/LanguageContext';
import {
  Briefcase, Calendar, Check, Clock,
  AlertCircle, Download, ToggleLeft, ToggleRight, X, Info, StickyNote, Plus, Trash2, Flag, Users, User,
  ChevronDown, ChevronUp, ChevronLeft, ChevronRight, ArrowUpDown, TrendingUp, CheckCircle2, Image as ImageIcon, Loader2, FileText, Paperclip,
  LayoutGrid, NotebookPen, ListChecks, Pencil, AtSign, FlagTriangleRight, AlertTriangle
} from 'lucide-react';
import { compressImage, uploadNoteAttachment } from '../services/imageService';
import { canManageDesignerNotes } from '../utils/notePermissions';
import { ownedArchivedProjects, visibleArchivedProjects } from '../utils/archivedVisibility';
import { ownsProject } from '../utils/projectOwnership';
import { noteDaysOpen, notePenalty } from '../designer-performance/utils/redFlags';
import { DESIGNER_PERFORMANCE_ENABLED, COMPLETE_ESS_IP_BUTTONS_ENABLED } from '../utils/featureFlags';
import TerminatedEasterEgg from '../components/TerminatedEasterEgg';
import { Chart as ChartJS, CategoryScale, LinearScale, LineElement, PointElement, Title, Tooltip as ChartTooltip, Legend, Filler } from 'chart.js';
import { Line } from 'react-chartjs-2';
import { calculateWeeklyCompletions, getUpcomingDeadlines, getUpcomingFinals } from '../services/kpiCalculator';
import SectionErrorBoundary from '../components/SectionErrorBoundary';
import SkeletonLoader from '../components/SkeletonLoader';
import PDFGeneratorModal from '../components/PDFGeneratorModal';
import IPGeneratorModal from '../components/IPGeneratorModal';
import CompletedProjectsModal from '../components/CompletedProjectsModal';
import { cleanupESSData } from '../utils/essData';
import { cleanupIPData } from '../utils/ipData';
import { cleanupLogbookData } from '../utils/logbookData';
import { cleanupChecklistData } from '../utils/checklistData';
import { calculateAutomaticStages, stagesFromProjectOrArchive, STAGES } from '../utils/stageUtils';
import { useTheme } from '../utils/ThemeContext';
import { noteStorageKey, stripInternalFields, normalizeNotesBySo } from '../utils/projectNotes';
import TagSelector from '../components/TagSelector';
import NoteReplyModal from '../components/NoteReplyModal';
import NoteTagChips from '../components/NoteTagChips';
import { buildTags, createNoteWithTags, deleteNoteWithTags } from '../utils/noteTags';
import { noteTagKey } from '../utils/projectTags';
import { tagAlertDestination } from '../utils/tagAlerts';
import { chartColors, chartTooltip, withAlpha as hexWithAlpha } from '../utils/chartColors';
import './MyProjectsView.css';

ChartJS.register(CategoryScale, LinearScale, LineElement, PointElement, Title, ChartTooltip, Legend, Filler);

const getStageLabel = (stageId, language) => {
  if (language === 'es') {
    switch (stageId) {
      case 'ingenieria': return 'Ingeniería';
      case 'check1': return 'Eng. Check';
      case 'paperwork': return 'Paperwork';
      case 'check2': return 'PW Check';
      case 'nesting': return 'Nesting';
      case 'install': return 'Install';
      default: return stageId;
    }
  } else {
    switch (stageId) {
      case 'ingenieria': return 'Engineering';
      case 'check1': return 'Eng. Check';
      case 'paperwork': return 'Paperwork';
      case 'check2': return 'PW Check';
      case 'nesting': return 'Nesting';
      case 'install': return 'Install';
      default: return stageId;
    }
  }
};


function MyProjectsViewInner({
  data, currentUser, userProfile, setActiveTab,
  setFocusedProjectSo, focusedProjectSo, clearFocusedProjectSo,
  focusedNoteRef, setFocusedNoteRef, clearFocusedNoteRef,
  engineerDirectory = {}, unreadForMe = [], tagsByNote = {}, markTagRead,
}) {
  const { t, language } = useLanguage();
  const { theme } = useTheme();
  // A few inline styles hardcoded dark-theme text (#fff / #94A3B8) on top of a
  // translucent rgba(255,255,255,...) surface, which lets the real page
  // background show through — invisible on light theme's white background.
  const textOnSurface = 'var(--text)';
  const mutedOnSurface = 'var(--text-muted)';

  const { priorityAnalysis, onHoldNotes } = data;

  const DEFAULT_DESIGNERS = ['Joaquin', 'Jose', 'Luis', 'Santiago', 'Julieta', 'Andres', 'Delfina', 'Josema'];
  const [showTerminatedEgg, setShowTerminatedEgg] = useState(false);
  const [allowedDesigners, setAllowedDesigners] = useState(DEFAULT_DESIGNERS);
  const [designersList, setDesignersList] = useState([]);

  // Fetch allowed designers from Firebase
  useEffect(() => {
    if (!db) return;
    const designersRef = ref(db, 'allowed_designers');
    const unsubscribe = onValue(designersRef, (snapshot) => {
      const dbVal = snapshot.val();
      if (dbVal) {
        let namesArray = [];
        if (Array.isArray(dbVal)) {
          namesArray = dbVal.filter(Boolean);
        } else if (typeof dbVal === 'object') {
          namesArray = Object.values(dbVal).filter(Boolean);
        }
        setAllowedDesigners(namesArray);
      }
    });
    return () => unsubscribe();
  }, []);

  // Merge spreadsheet designers and allowed/Firebase designers
  useEffect(() => {
    const uniqueEngs = new Set();
    allowedDesigners.forEach(name => {
      if (name && name.trim() !== '') uniqueEngs.add(name.trim());
    });
    if (priorityAnalysis) {
      priorityAnalysis.forEach(p => {
        if (p.eng && p.eng.trim() !== '') {
          uniqueEngs.add(p.eng.trim());
        }
      });
    }
    setDesignersList(Array.from(uniqueEngs).sort());
  }, [priorityAnalysis, allowedDesigners]);

  const [projectStages, setProjectStages] = useState({});
  const [projectOverrides, setProjectOverrides] = useState({});
  const [projectHistory, setProjectHistory] = useState({});
  const [engineeringChecks, setEngineeringChecks] = useState({});
  const [nestingChecks, setNestingChecks] = useState({});
  const [materialOverrides, setMaterialOverrides] = useState({});
  const [kanbanState, setKanbanState] = useState({});
  // Manual within-column order set by nesters dragging cards in the Pipeline
  // Kanban board: { [columnId]: [so, so, ...] }. See PipelineView.jsx.
  const [kanbanOrder, setKanbanOrder] = useState({});
  const [projectDesigners, setProjectDesigners] = useState({});
  const [loading, setLoading] = useState(true);

  // Project Notes State
  const [projectNotes, setProjectNotes] = useState({});
  const [noteInputs, setNoteInputs] = useState({}); // { [so]: { text: '', noteType: 'normal' } }
  // El componente ya tiene un `if (!data) return null;` antes de sus hooks
  // (linea ~84), asi que react-hooks/rules-of-hooks marca TODOS los useState de
  // aca abajo como condicionales, no solo este. Arreglar ese patron es un
  // refactor fuera del alcance de esta tarea.
  const [noteTagUids, setNoteTagUids] = useState({}); // { [so]: string[] }
  const [noteImages, setNoteImages] = useState({}); // { [so]: File }
  const [isUploadingImage, setIsUploadingImage] = useState({}); // { [so]: boolean }

  // Hold Modal State
  const [isHoldModalOpen, setIsHoldModalOpen] = useState(false);
  const [activeProjectSo, setActiveProjectSo] = useState(null);
  const [holdReason, setHoldReason] = useState('');

  // Collaborators State
  const [projectCollaborators, setProjectCollaborators] = useState({});
  const [isCollabModalOpen, setIsCollabModalOpen] = useState(false);
  const [activeCollabProjectSo, setActiveCollabProjectSo] = useState(null);
  const [collabSearchTerm, setCollabSearchTerm] = useState('');

  // Designer Modal State
  const [isDesignerModalOpen, setIsDesignerModalOpen] = useState(false);
  const [activeDesignerProjectSo, setActiveDesignerProjectSo] = useState(null);
  const [designerSearchTerm, setDesignerSearchTerm] = useState('');

  // ESS Modal State
  const [isESSModalOpen, setIsESSModalOpen] = useState(false);
  const [activeESSProject, setActiveESSProject] = useState(null);

  // IP Modal State
  const [isIPModalOpen, setIsIPModalOpen] = useState(false);
  const [activeIPProject, setActiveIPProject] = useState(null);

  // Completed Projects Modal State
  const [isCompletedProjectsModalOpen, setIsCompletedProjectsModalOpen] = useState(false);
  const [selectedImage, setSelectedImage] = useState(null);

  // Analytics & Sorting State
  const [showAnalytics, setShowAnalytics] = useState(true);
  const [sortBy, setSortBy] = useState('date');
  const [sortDesc, setSortDesc] = useState(false);
  const [expandedProjects, setExpandedProjects] = useState({});

  const toggleCollapse = (so) => {
    setExpandedProjects(prev => ({ ...prev, [so]: !prev[so] }));
  };

  const getOnHoldNote = (projectName) => {
    if (!onHoldNotes) return null;
    const note = onHoldNotes.find(n => projectName.includes(n.project) || n.project.includes(projectName));
    return note ? note.notes : null;
  };

  // Filter projects where eng matches the logged in designer (bypass if role is administrative, admin, or engineer_nester)
  // Memoized so derivedProjectStages below (keyed on these two arrays) only
  // recomputes when the underlying data actually changes — plain .filter()
  // calls return a new array reference on every render, which meant that
  // useMemo never hit and calculateAutomaticStages's "no date found, fall
  // back to today" branch kept regenerating timestamps continuously.
  const myProjectsRaw = React.useMemo(
    () => priorityAnalysis.filter(p => ownsProject(userProfile, p)),
    [priorityAnalysis, userProfile]
  );

  // Alimenta las metricas personales: solo lo que es de uno. Ver
  // archivedVisibility.js para por que esto y la lista de Completados difieren.
  const myArchivedProjects = React.useMemo(
    () => ownedArchivedProjects(data.archivedProjects, userProfile),
    [data.archivedProjects, userProfile]
  );

  // Some Priority Analysis rows carry a placeholder like "SO #12480" in the
  // Name column instead of the real project name (e.g. a test/incomplete
  // sheet row). Cross-reference other sheet sections keyed by the same SO —
  // Material Requirements and Status History — which independently carry
  // their own Name column and are more likely to have the real value.
  // Coerce before trimming: PapaParse hands back a *number* for a purely
  // numeric Name cell, and the previous `!name || !name.trim()` guard only
  // caught falsy values — a numeric name sailed past it and threw
  // "name.trim is not a function", taking the Completed Projects modal down.
  const isPlaceholderName = (so, name) => {
    const str = String(name ?? '').trim();
    if (!str) return true;
    return str.toLowerCase() === `so #${so}`.toLowerCase();
  };

  const resolveProjectName = (p) => {
    if (!isPlaceholderName(p.so, p.name)) return p.name;
    const fromMaterials = (data.materialRequirements || [])
      .find(m => String(m.so) === String(p.so) && !isPlaceholderName(m.so, m.name));
    if (fromMaterials) return fromMaterials.name;
    const fromHistory = (data.statusHistory || [])
      .find(h => String(h.so) === String(p.so) && !isPlaceholderName(h.so, h.name));
    if (fromHistory) return fromHistory.name;
    return p.name;
  };

  // Archivados sin ingeniero asignado. Pasa con los que se recuperan desde
  // Orphaned Projects: se reconstruyen a partir de restos en la base y muchas
  // veces no hay de donde sacar quien los trabajo, asi que quedan con `eng`
  // vacio. El filtro personal de arriba los descartaba, con lo cual no
  // aparecian en la vista de NADIE salvo los tres roles que lo saltean.
  //
  // Se suman a la lista de completados, pero deliberadamente NO a
  // myArchivedProjects: ese es el que alimenta las metricas personales, y un
  // proyecto sin dueño no puede contar como trabajo de todos.
  const visibleArchived = visibleArchivedProjects(data.archivedProjects, userProfile);

  // "Completed Projects" should show every finished project: ones already removed
  // from the sheet (visibleArchived, from the RTDB archive) AND ones still sitting
  // in the sheet with status Completed (myProjectsRaw) that haven't been removed yet.
  const myCompletedProjects = [
    ...myProjectsRaw.filter(p => p.status && p.status.toLowerCase() === 'completed'),
    ...visibleArchived,
  ]
    .filter((p, idx, arr) => arr.findIndex(x => x.so === p.so) === idx)
    .map(p => ({ ...p, name: resolveProjectName(p) }));

  // Only projects still present in the active sheet (priorityAnalysis) exist in
  // Pipeline's data — archived ones were already removed from the sheet, so
  // there's nothing to open/highlight there.
  const activeProjectSos = new Set(priorityAnalysis.map(p => String(p.so)));

  const isAdmin = userProfile && (userProfile.role === 'administrative' || userProfile.role === 'admin');

  // Las notas designer descuentan del KPI del disenador, asi que crearlas y
  // resolverlas queda restringido a los roles de ingenieria.
  const canDesignerNote = canManageDesignerNotes(userProfile);

  // Kanban priority order: must mirror Pipeline's KANBAN_COLUMNS order exactly
  // (Procurement → Material → Nesting → Projects) so this sort reproduces the
  // same left-to-right column order as the Kanban board in Pipeline.
  const KANBAN_ORDER = { procurement: 0, material: 1, nesting: 2, projects: 3 };

  const myProjects = [...myProjectsRaw]
    .sort((a, b) => {
      const dateA = a.install ? new Date(a.install).getTime() : null;
      const dateB = b.install ? new Date(b.install).getTime() : null;

      if (sortBy === 'kanban') {
        const columnA = kanbanState[a.so] || 'projects';
        const columnB = kanbanState[b.so] || 'projects';
        // Unknown column ids fall back to the 'projects' slot (3), matching
        // the default columnA/columnB above — not the 'nesting' slot (2).
        const kanbanA = KANBAN_ORDER[columnA] ?? 3;
        const kanbanB = KANBAN_ORDER[columnB] ?? 3;
        if (kanbanA !== kanbanB) return kanbanA - kanbanB;

        // Same column: respect the nester's manual drag order from Pipeline
        // (project_kanban_order) — this is the single source of truth for
        // "Kanban order", not a locally re-derived date sort. Projects not
        // yet in the saved order fall back to install date, same as Pipeline.
        if (columnA === columnB) {
          const savedOrder = kanbanOrder[columnA];
          if (savedOrder && savedOrder.length > 0) {
            const savedIndex = new Map(savedOrder.map((so, i) => [String(so), i]));
            const idxA = savedIndex.has(String(a.so)) ? savedIndex.get(String(a.so)) : Infinity;
            const idxB = savedIndex.has(String(b.so)) ? savedIndex.get(String(b.so)) : Infinity;
            if (idxA !== idxB) return idxA - idxB;
          }
        }
      }

      // Tie-break (or default "Date" mode): install date ascending, no-date last
      if (!dateA && !dateB) return 0;
      if (!dateA) return 1;
      if (!dateB) return -1;
      return sortBy === 'date' && sortDesc ? dateB - dateA : dateA - dateB;
    });

  // Calculate analytics
  // We no longer need to track projectStages manually, we derive it.
  const derivedProjectStages = React.useMemo(() => {
    const obj = {};
    const allProj = [...myProjectsRaw, ...myArchivedProjects];
    allProj.forEach(p => {
      // projectHistory trae las transiciones de etapa realmente observadas
      // (ver statusTransitions.js). Sin eso, calculateAutomaticStages solo
      // puede fechar la etapa actual y estima el resto con "hoy".
      // Para los archivados ese nodo ya no existe: stagesFromProjectOrArchive
      // cae al snapshot que dejo el archivador, si no las semanas que el
      // proyecto ya habia sumado al grafico se borraban al archivarse.
      obj[p.so] = stagesFromProjectOrArchive(p, projectHistory[p.so]);
    });
    return obj;
  }, [myProjectsRaw, myArchivedProjects, projectHistory]);

  // 6 semanas: es la ventana que se pidio para el grafico. Las semanas sin
  // actividad intermedias se rellenan con 0 (ver calculateWeeklyCompletions),
  // pero no se inventan semanas ANTERIORES a la primera con datos: el eje
  // arranca corto y se estira hasta 6 a medida que se acumula historial.
  //
  // `weekOffset` es cuantas semanas hacia atras se corrio la ventana con las
  // flechas. 0 = el tramo mas reciente, que es como se veia antes.
  const WEEKLY_WINDOW = 6;
  const [weekOffset, setWeekOffset] = useState(0);
  const weeklyDataRaw = calculateWeeklyCompletions(
    derivedProjectStages,
    [...myProjectsRaw, ...myArchivedProjects],
    WEEKLY_WINDOW,
    language,
    weekOffset
  );

  // Tope real de retroceso: con 8 semanas de historial y ventana de 6, el
  // offset util maximo es 2.
  const maxWeekOffset = Math.max(0, (weeklyDataRaw.totalWeeks || 0) - WEEKLY_WINDOW);

  // El historial se recalcula en cada refresco de datos (cada 30 s) y puede
  // ACHICARSE: por ejemplo si un proyecto se archiva sin snapshot y sus
  // semanas dejan de contar. Si eso pasa mientras el usuario esta mirando
  // semanas viejas, `weekOffset` (el ESTADO) queda apuntando mas atras de lo
  // que existe y las flechas dejan de responder hasta varios clicks "en el
  // vacio".
  //
  // En vez de corregir el estado desde un efecto (un render extra por cada
  // refresco, y otro `set-state-in-effect`), las flechas leen el offset
  // EFECTIVO: `calculateWeeklyCompletions` ya acota el offset a lo que existe
  // y lo devuelve en `weekOffset`. Ese valor siempre esta en rango, asi que la
  // reconciliacion es automatica. El estado puede quedar alto sin molestar:
  // el proximo click lo recalcula desde el efectivo, no desde el estado viejo.
  const effectiveWeekOffset = weeklyDataRaw.weekOffset ?? 0;
  // Los labels de las series salen del diccionario estatico (antes estaban
  // fijos en ingles dentro de kpiCalculator).
  // El color de cada serie sale de su `tone` (kpiCalculator no conoce el
  // tema). Chart.js dibuja en canvas: colores resueltos, no var(--token).
  const cc = chartColors(theme === 'light');
  const weeklyData = React.useMemo(() => ({
    ...weeklyDataRaw,
    datasets: weeklyDataRaw.datasets.map(ds => {
      const toneColor = { primary: cc.text, muted: cc.textMuted, accent: cc.accent };
      const color = toneColor[ds.tone] || cc.textMuted;
      return {
        ...ds,
        label: ds.labelKey ? t(ds.labelKey) : ds.label,
        borderColor: color,
        backgroundColor: hexWithAlpha(color, 0.1),
      };
    }),
  }), [weeklyDataRaw, t, cc]);
  // Con una sola semana el grafico degenera en puntos sueltos sin linea; ahi
  // conviene el mismo empty state que ya usa Team Stats.
  const hasEnoughWeeklyHistory = (weeklyDataRaw.weeksWithData || 0) >= 2;
  const upcomingDeadlines = getUpcomingDeadlines(myProjectsRaw);
  const upcomingFinals = getUpcomingFinals(myProjectsRaw);

  const lineOptions = {
    responsive: true, maintainAspectRatio: false,
    plugins: {
      legend: { position: 'top', labels: { color: cc.textMuted } },
      tooltip: {
        ...chartTooltip(theme === 'light'),
        padding: 10,
      },
    },
    scales: {
      x: { ticks: { color: cc.textMuted }, grid: { display: false } },
      y: {
        ticks: { color: cc.textMuted, precision: 0 },
        grid: { color: cc.grid }
      }
    }
  };

  // Expandir y hacer scroll al proyecto que llega desde una notificacion.
  // Mismo comportamiento que PipelineView: las notas Designer se resuelven
  // desde aca, asi que el click en esa notificacion aterriza en esta vista y
  // tiene que dejar la tarjeta a la vista, no solo abrir la pestaña.
  useEffect(() => {
    if (!focusedProjectSo) return;

    setExpandedProjects(prev => ({ ...prev, [focusedProjectSo]: true }));

    const timer = setTimeout(() => {
      const element = document.getElementById(`project-card-${focusedProjectSo}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        element.classList.add('focused-glow');
        setTimeout(() => element.classList.remove('focused-glow'), 3000);
      }
      if (clearFocusedProjectSo) clearFocusedProjectSo();
    }, 250);

    return () => clearTimeout(timer);
  }, [focusedProjectSo, clearFocusedProjectSo]);

  // Nota sobre la que se abre el modal de respuesta al llegar desde una
  // notificacion de tag (ver App.jsx: focusedNoteRef).
  //
  // Depende SOLO de focusedNoteRef, que ya trae su propio SO. Gatearlo tambien
  // en focusedProjectSo desmontaba el modal a los 250 ms, cuando el efecto de
  // arriba llama a clearFocusedProjectSo.
  const focusedNote = React.useMemo(() => {
    if (!focusedNoteRef?.noteId) return null;
    return (projectNotes[focusedNoteRef.so] || [])
      .find(n => noteStorageKey(n) === focusedNoteRef.noteId) || null;
  }, [focusedNoteRef, projectNotes]);

  // Guarda la respuesta que se escribe en el modal como una nota nueva,
  // enlazada a la original via parentNoteId para que el timeline la muestre
  // en linea con una referencia, no anidada.
  const handleReply = async ({ text, taggedUids }) => {
    const userName = userProfile?.designerName || currentUser?.displayName || currentUser?.email || 'Unknown User';
    const so = focusedNoteRef?.so;
    const reply = {
      id: Date.now().toString(),
      text,
      noteType: 'normal',
      priority: false,
      createdAt: new Date().toISOString(),
      createdBy: userName,
      parentNoteId: focusedNoteRef?.noteId,
    };
    const builtTags = buildTags({
      so,
      noteKey: noteStorageKey(reply),
      taggedUids,
      directory: engineerDirectory,
      authorUid: currentUser?.uid,
      authorName: userName,
    });
    await createNoteWithTags({ so, note: reply, tags: builtTags });
  };

  // Hace scroll hasta la nota tageada al llegar desde la notificacion, una
  // vez que el modal ya la abrio (el modal no requiere que la nota este a la
  // vista, pero dejarla a la vista ayuda a entender el contexto).
  //
  // El efecto hermano de focusedProjectSo expande la tarjeta con un setState,
  // asi que en esta primera pasada la nota todavia no esta en el DOM. Se
  // reintenta una vez despues de ese timer de 250 ms; sin el reintento el
  // getElementById devolvia null siempre y el scroll no ocurria nunca.
  useEffect(() => {
    if (!focusedNoteRef?.noteId) return;
    const domId = `note-${focusedNoteRef.so}-${focusedNoteRef.noteId}`;
    const scrollToNote = () => {
      const el = document.getElementById(domId);
      if (!el) return false;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return true;
    };
    if (scrollToNote()) return;
    const timer = setTimeout(scrollToNote, 300);
    return () => clearTimeout(timer);
  }, [focusedNoteRef]);

  // Cleanup ESS & IP data for completed projects
  useEffect(() => {
    if (data && data.activeProjects) {
      const activeSOs = data.activeProjects.map(p => p.so);
      cleanupESSData(activeSOs);
      cleanupIPData(activeSOs);
      cleanupLogbookData(activeSOs);
      cleanupChecklistData(activeSOs);
    }
  }, [data]);

  // Listen to stage progress, overrides, and history in Realtime Database
  useEffect(() => {
    if (!db || !currentUser) {
      // Local storage fallback initialization
      const localStages = {};
      const localOverrides = {};
      const localHistory = {};
      const localEngineeringChecks = {};
      const localNotes = {};
      const localCollabs = {};
      const localNestingChecks = {};
      const localMaterialOverrides = {};
      
      myProjects.forEach(p => {
        try {
          const savedStages = localStorage.getItem(`project_stages_${p.so}`);
          localStages[p.so] = savedStages ? JSON.parse(savedStages) : Array(STAGES.length).fill(false);
          
          const savedOverride = localStorage.getItem(`project_override_${p.so}`);
          localOverrides[p.so] = savedOverride ? JSON.parse(savedOverride) : null;
          
          const savedHistory = localStorage.getItem(`project_history_${p.so}`);
          localHistory[p.so] = savedHistory ? JSON.parse(savedHistory) : [];

          const savedEngCheck = localStorage.getItem(`engineering_check_${p.so}`);
          localEngineeringChecks[p.so] = savedEngCheck ? JSON.parse(savedEngCheck) : {};

          const savedNotes = localStorage.getItem(`project_notes_${p.so}`);
          localNotes[p.so] = savedNotes ? JSON.parse(savedNotes) : [];

          const savedCollabs = localStorage.getItem(`project_collabs_${p.so}`);
          localCollabs[p.so] = savedCollabs ? JSON.parse(savedCollabs) : [];

          const savedNestingCheck = localStorage.getItem(`nesting_check_${p.so}`);
          localNestingChecks[p.so] = savedNestingCheck ? JSON.parse(savedNestingCheck) : {};

          const savedMatOverride = localStorage.getItem(`project_materials_${p.so}`);
          localMaterialOverrides[p.so] = savedMatOverride ? JSON.parse(savedMatOverride) : {};
        } catch (e) {
          localStages[p.so] = Array(STAGES.length).fill(false);
          localOverrides[p.so] = null;
          localHistory[p.so] = [];
          localEngineeringChecks[p.so] = {};
          localNotes[p.so] = [];
          localCollabs[p.so] = [];
          localNestingChecks[p.so] = {};
          localMaterialOverrides[p.so] = {};
        }
      });
      setProjectStages(localStages);
      setProjectOverrides(localOverrides);
      setProjectHistory(localHistory);
      setEngineeringChecks(localEngineeringChecks);
      setNestingChecks(localNestingChecks);
      setProjectNotes(localNotes);
      setProjectCollaborators(localCollabs);
      setMaterialOverrides(localMaterialOverrides);
      setLoading(false);
      return;
    }

    // Load Stages
    const stagesRef = ref(db, 'project_stages');
    const unsubscribeStages = onValue(stagesRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      const updatedStages = {};
      myProjects.forEach(p => {
        updatedStages[p.so] = dbData[p.so] || Array(STAGES.length).fill(false);
      });
      setProjectStages(updatedStages);
    });

    // Load Overrides
    const overridesRef = ref(db, 'project_overrides');
    const unsubscribeOverrides = onValue(overridesRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      setProjectOverrides(dbData);
    });

    // Load History
    const historyRef = ref(db, 'project_history');
    const unsubscribeHistory = onValue(historyRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      setProjectHistory(dbData);
      setLoading(false);
    });

    // Load Engineering Checks
    const engChecksRef = ref(db, 'engineering_checks');
    const unsubscribeEngChecks = onValue(engChecksRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      setEngineeringChecks(dbData);
    });

    // Load Nesting Checks
    const nestingChecksRef = ref(db, 'nesting_checks');
    const unsubscribeNestingChecks = onValue(nestingChecksRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      setNestingChecks(dbData);
    });

    // Load Project Notes — normalizado para que el resto de la vista siga
    // viendo un array por SO, venga el dato en formato viejo (array indexado)
    // o nuevo (una clave por nota). Ver projectNotes.js.
    const notesRef = ref(db, 'project_notes');
    const unsubscribeNotes = onValue(notesRef, (snapshot) => {
      setProjectNotes(normalizeNotesBySo(snapshot.val()));
    });

    // Load Project Collaborators
    const collabsRef = ref(db, 'project_collaborators');
    const unsubscribeCollabs = onValue(collabsRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      setProjectCollaborators(dbData);
    });

    // Load Project Designers
    const designersRef = ref(db, 'project_designers');
    const unsubscribeDesigners = onValue(designersRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      setProjectDesigners(dbData);
    });

    // Load Project Materials Overrides
    const matOverridesRef = ref(db, 'project_materials');
    const unsubscribeMatOverrides = onValue(matOverridesRef, (snapshot) => {
      const dbData = snapshot.val() || {};
      setMaterialOverrides(dbData);
    });

    // Load Kanban state
    const kanbanRef = ref(db, 'project_kanban_state');
    const unsubscribeKanban = onValue(kanbanRef, (snapshot) => {
      setKanbanState(snapshot.val() || {});
    });

    // Load Kanban manual within-column order (set by nesters in Pipeline)
    const kanbanOrderRef = ref(db, 'project_kanban_order');
    const unsubscribeKanbanOrder = onValue(kanbanOrderRef, (snapshot) => {
      setKanbanOrder(snapshot.val() || {});
    });

    return () => {
      unsubscribeStages();
      unsubscribeOverrides();
      unsubscribeHistory();
      unsubscribeEngChecks();
      unsubscribeNestingChecks();
      unsubscribeNotes();
      unsubscribeCollabs();
      unsubscribeDesigners();
      unsubscribeMatOverrides();
      unsubscribeKanban();
      unsubscribeKanbanOrder();
    };
  }, [currentUser, userProfile]);

  // Removed: handleEngineeringStart and handleEngineeringFinish moved to PipelineView

  // QA CNC Checklist Modal State
  const [isQAModalOpen, setIsQAModalOpen] = useState(false);
  const [qaPendingAction, setQAPendingAction] = useState(null); // { so, stageIndex }
  const [qaType, setQAType] = useState(''); // 'engineering', 'ess_ip', 'final'
  const [qaChecks, setQAChecks] = useState({});

  const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);
  // toggleStage removed as timeline is now automatic

  const handleScroll = (e) => {
    const target = e.target;
    // Check if user scrolled to the bottom (within 10 pixels margin of error)
    if (target.scrollHeight - target.scrollTop <= target.clientHeight + 10) {
      setHasScrolledToBottom(true);
    }
  };

  const handleQASubmit = async (e) => {
    e.preventDefault();

    if (!hasScrolledToBottom) {
      alert(language === 'es' ? 'Debes leer el checklist hasta el final para poder habilitar la aprobación.' : 'You must read the checklist to the bottom to enable approval.');
      return;
    }

    if (qaPendingAction) {
      const { so, stageIndex } = qaPendingAction;
      const timestamp = new Date().toISOString();
      const userName = userProfile?.designerName || currentUser?.email || 'Unknown User';

      const qaLog = {
        checkedBy: userName,
        timestamp,
        type: qaType,
        checks: qaChecks
      };

      if (db && currentUser) {
        try {
          await set(ref(db, `project_qa_checklist/${so}/${STAGES[stageIndex].id}`), qaLog);
        } catch (err) {
          console.error('Failed to save QA log to Firebase:', err);
        }
      } else {
        localStorage.setItem(`project_qa_${so}_${STAGES[stageIndex].id}`, JSON.stringify(qaLog));
      }

      // 📡 Notificar a n8n → Google Sheets
      sendQAChecklistEvent(so, STAGES[stageIndex].id, qaType, qaLog.checkedBy);
    }

    setIsQAModalOpen(false);
    setQAPendingAction(null);
    setQAType('');
    setHasScrolledToBottom(false);
  };

  const getProjectMaterials = (so) => {
    const override = materialOverrides[so];
    const sheetItem = data.materialRequirements?.find(m => String(m.so) === String(so));
    
    return {
      thermofoil: (override?.thermofoil !== undefined) ? override.thermofoil : (sheetItem?.thermofoil || 'No'),
      noHoles: (override?.noHoles !== undefined) ? override.noHoles : (sheetItem?.noHoles || 'No'),
      dovetail: (override?.dovetail !== undefined) ? override.dovetail : (sheetItem?.dovetail || 'No'),
      element: (override?.element !== undefined) ? override.element : (sheetItem?.element || 'No'),
      ordered: (override?.ordered !== undefined) ? override.ordered : (sheetItem?.ordered || 'No'),
      procurement: (override?.procurement !== undefined) ? override.procurement : (sheetItem?.procurement || 'No')
    };
  };

  // Clicking any step in the My Projects stages timeline changes ONLY the
  // STATUS column (N) in the 'copy testing' Google Sheet tab. Date columns
  // (J/K/L/M) are exclusively written by Pipeline's Start Check buttons
  // (sendStageEvent, still in PipelineView.jsx) — the two views intentionally
  // own different columns for the same underlying stage.
  const handleStageStepClick = (so, stageId) => {
    const stageLabelEs = {
      ingenieria: 'Ingeniería', check1: 'Eng. Check', paperwork: 'Paperwork',
      check2: 'PW Check', nesting: 'Nesting',
    }[stageId];
    const stageLabelEn = {
      ingenieria: 'Engineering', check1: 'Eng. Check', paperwork: 'Paperwork',
      check2: 'PW Check', nesting: 'Nesting',
    }[stageId];
    if (!stageLabelEs) return;
    const confirmMsg = language === 'es'
      ? `¿Marcar este proyecto como "${stageLabelEs}"?`
      : `Mark this project as "${stageLabelEn}"?`;
    if (!window.confirm(confirmMsg)) return;
    sendStageStatusOnlyEvent(so, stageId);
  };

  const handleToggleMaterial = async (so, key) => {
    const current = getProjectMaterials(so);
    const updated = {
      ...current,
      [key]: current[key] === 'Yes' ? 'No' : 'Yes',
      updatedBy: userProfile?.designerName || currentUser?.email || 'Engineer',
      updatedAt: new Date().toISOString()
    };
    
    await saveMaterialOverride(so, updated);
    
    setMaterialOverrides(prev => ({
      ...prev,
      [so]: updated
    }));

    // Auto-move Kanban card from Procurement to Material if procurement is marked done
    if (key === 'procurement' && updated.procurement === 'Yes' && kanbanState[so] === 'procurement') {
      if (db) {
        try {
          await set(ref(db, `project_kanban_state/${so}`), 'material');
        } catch (error) {
          console.error("Error moving Kanban card to material:", error);
        }
      }
    }
  };

  const handleHoldToggle = (so, currentStatus) => {
    if (currentStatus === 'ON HOLD') {
      // Release Hold
      releaseHold(so);
    } else {
      // Open modal to enter reason
      setActiveProjectSo(so);
      setHoldReason('');
      setIsHoldModalOpen(true);
    }
  };

  const submitHold = async (e) => {
    e.preventDefault();
    if (!holdReason.trim() || !activeProjectSo) return;

    const timestamp = new Date().toISOString();
    const overrideData = {
      status: 'ON HOLD',
      onHoldReason: holdReason
    };

    const historyEvent = {
      type: 'status_change',
      status: 'ON HOLD',
      reason: holdReason,
      timestamp: timestamp
    };

    if (db && currentUser) {
      try {
        await set(ref(db, `project_overrides/${activeProjectSo}`), overrideData);
        
        const currentHistory = projectHistory[activeProjectSo] ? [...projectHistory[activeProjectSo]] : [];
        currentHistory.push(historyEvent);
        await set(ref(db, `project_history/${activeProjectSo}`), currentHistory);
      } catch (err) {
        console.error('Failed to save hold status to Firebase:', err);
      }
    } else {
      // Local storage fallback
      try {
        localStorage.setItem(`project_override_${activeProjectSo}`, JSON.stringify(overrideData));
        setProjectOverrides({ ...projectOverrides, [activeProjectSo]: overrideData });
        
        const currentHistory = projectHistory[activeProjectSo] ? [...projectHistory[activeProjectSo]] : [];
        currentHistory.push(historyEvent);
        localStorage.setItem(`project_history_${activeProjectSo}`, JSON.stringify(currentHistory));
        setProjectHistory({ ...projectHistory, [activeProjectSo]: currentHistory });
      } catch (err) {
        console.error('Failed to save hold status to localStorage:', err);
      }
    }

    // 📡 Notificar a n8n → Google Sheets
    const projectData = priorityAnalysis?.find(p => String(p.so) === String(activeProjectSo));
    const changedBy = userProfile?.designerName || currentUser?.email || 'Unknown';
    sendOnHoldEvent(projectData || { so: activeProjectSo }, holdReason, changedBy);
    // Además enviar como observación (obs) para que se sume a la columna OBS / ACCESSORIES / NOTES
    sendNoteEvent(activeProjectSo, `ON HOLD: ${holdReason}`, changedBy, projectData || { so: activeProjectSo }, 'obs');

    setIsHoldModalOpen(false);
    setActiveProjectSo(null);
    setHoldReason('');
  };

  const releaseHold = async (so) => {
    const timestamp = new Date().toISOString();
    const historyEvent = {
      type: 'status_change',
      status: 'ACTIVE',
      timestamp: timestamp
    };

    if (db && currentUser) {
      try {
        // Delete override to return to normal sheet status
        await set(ref(db, `project_overrides/${so}`), null);
        
        const currentHistory = projectHistory[so] ? [...projectHistory[so]] : [];
        currentHistory.push(historyEvent);
        await set(ref(db, `project_history/${so}`), currentHistory);
      } catch (err) {
        console.error('Failed to release hold on Firebase:', err);
      }
    } else {
      // Local storage fallback
      try {
        localStorage.removeItem(`project_override_${so}`);
        const updatedOverrides = { ...projectOverrides };
        delete updatedOverrides[so];
        setProjectOverrides(updatedOverrides);
        
        const currentHistory = projectHistory[so] ? [...projectHistory[so]] : [];
        currentHistory.push(historyEvent);
        localStorage.setItem(`project_history_${so}`, JSON.stringify(currentHistory));
        setProjectHistory({ ...projectHistory, [so]: currentHistory });
      } catch (err) {
        console.error('Failed to release hold on localStorage:', err);
      }
    }

    // 📡 Notificar a n8n → Google Sheets
    const projectData = priorityAnalysis?.find(p => String(p.so) === String(so));
    const changedBy = userProfile?.designerName || currentUser?.email || 'Unknown';
    sendReleaseHoldEvent(projectData || { so }, changedBy);
    // Además enviar como observación (obs) para que quede registro
    sendNoteEvent(so, `HOLD RELEASED`, changedBy, projectData || { so }, 'obs');
  };

  const handleAddNote = async (so) => {
    if (userProfile && (userProfile.role === 'administrative' || userProfile.role === 'admin')) {
      return;
    }
    // No alcanza con esconder la opcion en la UI: se valida tambien aca.
    if (noteInputs[so]?.noteType === 'designer' && !canManageDesignerNotes(userProfile)) {
      return;
    }
    const input = noteInputs[so];
    const files = noteImages[so] || [];
    
    if ((!input || !input.text?.trim()) && files.length === 0) return;

    setIsUploadingImage(prev => ({ ...prev, [so]: true }));

    let attachments = [];
    if (files.length > 0) {
      try {
        const uploadPromises = files.map(async (file) => {
          if (!file.type.startsWith('image/') && file.size > 1024 * 1024) {
            throw new Error('FILE_TOO_LARGE');
          }
          const fileToUpload = file.type.startsWith('image/') ? await compressImage(file) : file;
          const url = await uploadNoteAttachment(fileToUpload, so);
          return {
            url: url,
            type: file.type.startsWith('image/') ? 'image' : 'document',
            name: file.name
          };
        });
        attachments = await Promise.all(uploadPromises);
      } catch (error) {
        if (error.message === 'FILE_TOO_LARGE') {
          alert(language === 'es' ? 'Uno de los archivos es demasiado grande (Máx 1MB)' : 'One of the files is too large (Max 1MB)');
        } else {
          console.error('Error uploading files:', error);
          alert(language === 'es' ? 'Error al subir los archivos' : 'Error uploading files');
        }
        setIsUploadingImage(prev => ({ ...prev, [so]: false }));
        return; // Halt if upload fails
      }
    }

    const userName = userProfile?.designerName || currentUser?.displayName || currentUser?.email || 'Unknown User';
    const newNote = {
      id: Date.now().toString(),
      text: input?.text?.trim() || '',
      noteType: input?.noteType || 'normal',
      priority: input?.noteType === 'priority', // Backward compatibility para UI
      createdAt: new Date().toISOString(),
      createdBy: userName
    };

    if (input?.noteType === 'designer') {
      newNote.urgency = input?.urgency || 'green';
    }

    if (attachments.length > 0) {
      newNote.attachments = attachments;
    }

    if (db && currentUser) {
      try {
        const noteKey = noteStorageKey(newNote);
        const builtTags = buildTags({
          so,
          noteKey,
          taggedUids: noteTagUids[so] || [],
          directory: engineerDirectory,
          authorUid: currentUser.uid,
          authorName: userName,
        });
        // Nota y tags salen en una sola escritura atomica (ver noteTags.js): un
        // tag no puede quedar apuntando a una nota que no se guardo.
        await createNoteWithTags({ so, note: newNote, tags: builtTags });
      } catch (err) {
        console.error('Failed to save note to Firebase:', err);
        alert(language === 'es'
          ? 'No se pudo guardar la nota. Intentá de nuevo.'
          : 'The note could not be saved. Please try again.');
        setIsUploadingImage(prev => ({ ...prev, [so]: false }));
        return;
      }
    } else {
      const currentNotes = [newNote, ...(projectNotes[so] || [])];
      localStorage.setItem(`project_notes_${so}`, JSON.stringify(currentNotes));
      setProjectNotes(prev => ({ ...prev, [so]: currentNotes }));
    }

    // 📡 Notificar a n8n → Google Sheets (columna Obs/Notes) solo si es 'obs'
    if (newNote.noteType === 'obs') {
      const project = priorityAnalysis?.find(p => String(p.so) === String(so));
      sendNoteEvent(so, newNote.text, newNote.createdBy, project || {}, 'obs');
    }

    setNoteInputs(prev => ({ ...prev, [so]: { text: '', noteType: 'normal', urgency: undefined } }));
    setNoteTagUids(prev => ({ ...prev, [so]: [] }));
    setNoteImages(prev => ({ ...prev, [so]: null }));
    setIsUploadingImage(prev => ({ ...prev, [so]: false }));
  };

  const handleDeleteNote = async (so, noteId) => {
    if (userProfile && (userProfile.role === 'administrative' || userProfile.role === 'admin')) {
      return;
    }
    const target = (projectNotes[so] || []).find(n => n.id === noteId);
    if (!target) return;

    if (db && currentUser) {
      try {
        // Borrar = poner en null solo esa clave, sin tocar el resto de las
        // notas del proyecto (ver projectNotes.js).
        const noteKey = noteStorageKey(target);
        const tagIds = (tagsByNote[noteTagKey(so, noteKey)] || []).map(t => t.id);
        // Los tags se van con la nota: si no, quedan contando como "sin leer" para
        // siempre, sin forma de llegar a ellos desde la UI.
        await deleteNoteWithTags({ so, noteKey, tagIds });
      } catch (err) {
        console.error('Failed to delete note from Firebase:', err);
        // La animacion solo se muestra si el borrado salio bien: antes estaba
        // fuera del try/catch y celebraba tambien cuando el update fallaba,
        // dejando la nota en pantalla.
        return;
      }
    } else {
      const currentNotes = (projectNotes[so] || []).filter(n => n.id !== noteId);
      localStorage.setItem(`project_notes_${so}`, JSON.stringify(currentNotes));
      setProjectNotes(prev => ({ ...prev, [so]: currentNotes }));
    }
    setShowTerminatedEgg(true);
  };

  // Permite corregir el tipo de una nota ya creada (ej. se puso Priority por
  // error y en realidad era para el Designer) sin borrarla y recrearla.
  const handleCycleNoteType = async (so, noteId) => {
    const currentNotes = projectNotes[so] ? [...projectNotes[so]] : [];
    const idx = currentNotes.findIndex(n => n.id === noteId);
    if (idx === -1) return;
    const currentType = currentNotes[idx].noteType || (currentNotes[idx].priority ? 'priority' : 'normal');
    const nextType = currentType === 'normal' ? 'priority' : currentType === 'priority' ? 'obs' : currentType === 'obs' ? 'designer' : 'normal';
    const updatedNote = { ...currentNotes[idx], noteType: nextType, priority: nextType === 'priority' };
    if (nextType === 'designer' && !updatedNote.urgency) {
      updatedNote.urgency = 'green';
    }
    currentNotes[idx] = updatedNote;

    if (db && currentUser) {
      try {
        await set(ref(db, `project_notes/${so}/${noteStorageKey(updatedNote)}`), stripInternalFields(updatedNote));
      } catch (err) {
        console.error('Failed to update note type in Firebase:', err);
      }
    } else {
      localStorage.setItem(`project_notes_${so}`, JSON.stringify(currentNotes));
      setProjectNotes(prev => ({ ...prev, [so]: currentNotes }));
    }
  };

  const handleCycleNoteUrgency = async (so, noteId) => {
    const currentNotes = projectNotes[so] ? [...projectNotes[so]] : [];
    const idx = currentNotes.findIndex(n => n.id === noteId);
    if (idx === -1) return;
    const currentUrgency = currentNotes[idx].urgency || 'green';
    const nextUrgency = currentUrgency === 'green' ? 'yellow' : currentUrgency === 'yellow' ? 'red' : 'green';
    currentNotes[idx] = { ...currentNotes[idx], urgency: nextUrgency };

    if (db && currentUser) {
      try {
        await set(ref(db, `project_notes/${so}/${noteStorageKey(currentNotes[idx])}`), stripInternalFields(currentNotes[idx]));
      } catch (err) {
        console.error('Failed to update note urgency in Firebase:', err);
      }
    } else {
      localStorage.setItem(`project_notes_${so}`, JSON.stringify(currentNotes));
      setProjectNotes(prev => ({ ...prev, [so]: currentNotes }));
    }
  };

  // Marca/desmarca una nota designer como resuelta. El reloj de penalizacion
  // de Fase 2 se detiene en resolvedAt.
  const handleResolveNote = async (so, noteId) => {
    if (!canManageDesignerNotes(userProfile)) return;
    const currentNotes = projectNotes[so] ? [...projectNotes[so]] : [];
    const idx = currentNotes.findIndex(n => n.id === noteId);
    if (idx === -1) return;
    const isResolved = Boolean(currentNotes[idx].resolvedAt);
    currentNotes[idx] = {
      ...currentNotes[idx],
      resolvedAt: isResolved ? null : new Date().toISOString(),
    };

    if (db && currentUser) {
      try {
        await set(ref(db, `project_notes/${so}/${noteStorageKey(currentNotes[idx])}`), stripInternalFields(currentNotes[idx]));
      } catch (err) {
        console.error('Failed to update note resolution in Firebase:', err);
      }
    } else {
      localStorage.setItem(`project_notes_${so}`, JSON.stringify(currentNotes));
      setProjectNotes(prev => ({ ...prev, [so]: currentNotes }));
    }
  };

  const handleOpenCollabModal = (so) => {
    setActiveCollabProjectSo(so);
    setCollabSearchTerm('');
    setIsCollabModalOpen(true);
  };

  const handleOpenDesignerModal = (so) => {
    setActiveDesignerProjectSo(so);
    setDesignerSearchTerm(projectDesigners[so] || '');
    setIsDesignerModalOpen(true);
  };

  const handleSaveDesigner = async (e) => {
    e.preventDefault();
    if (!designerSearchTerm || !activeDesignerProjectSo) return;

    try {
      // project_designers/{so} is also written from the Designer Perf. module
      // (KpiContext.tsx addProject/updateProject) with no coordination — two
      // people editing the same project from each side would otherwise
      // silently clobber one another. Re-read right before writing and warn
      // if it changed since this modal opened, instead of blindly overwriting.
      const designerRef = ref(db, `project_designers/${activeDesignerProjectSo}`);
      const snapshot = await get(designerRef);
      const currentValue = snapshot.exists() ? snapshot.val() : '';
      const valueWhenOpened = projectDesigners[activeDesignerProjectSo] || '';
      if (currentValue !== valueWhenOpened) {
        alert(language === 'es'
          ? `Otro usuario ya cambió el diseñador de este proyecto a "${currentValue}" mientras tenías este formulario abierto. Cerrá y volvé a abrirlo para ver el valor actual antes de guardar.`
          : `Another user already changed this project's designer to "${currentValue}" while you had this form open. Close and reopen it to see the current value before saving.`);
        return;
      }

      await set(designerRef, designerSearchTerm);
      setIsDesignerModalOpen(false);
      setDesignerSearchTerm('');
      setActiveDesignerProjectSo(null);
    } catch (err) {
      console.error('Error saving designer:', err);
    }
  };

  const handleAddCollab = async (e) => {
    e.preventDefault();
    if (!collabSearchTerm.trim() || !activeCollabProjectSo) return;
    
    const newName = collabSearchTerm.trim();
    const current = projectCollaborators[activeCollabProjectSo] ? [...projectCollaborators[activeCollabProjectSo]] : [];
    if (current.includes(newName)) {
      setCollabSearchTerm('');
      return; // Prevent duplicates
    }
    
    current.push(newName);
    
    if (db && currentUser) {
      try {
        await set(ref(db, `project_collaborators/${activeCollabProjectSo}`), current);
      } catch (err) {
        console.error('Failed to add collab to Firebase:', err);
      }
    } else {
      localStorage.setItem(`project_collabs_${activeCollabProjectSo}`, JSON.stringify(current));
      setProjectCollaborators(prev => ({ ...prev, [activeCollabProjectSo]: current }));
    }
    
    setCollabSearchTerm('');
  };

  const handleRemoveCollab = async (so, nameToRemove) => {
    const current = projectCollaborators[so] ? [...projectCollaborators[so]] : [];
    const updated = current.filter(n => n !== nameToRemove);
    
    if (db && currentUser) {
      try {
        await set(ref(db, `project_collaborators/${so}`), updated.length > 0 ? updated : null);
      } catch (err) {
        console.error('Failed to remove collab from Firebase:', err);
      }
    } else {
      localStorage.setItem(`project_collabs_${so}`, JSON.stringify(updated));
      setProjectCollaborators(prev => ({ ...prev, [so]: updated }));
    }
  };

  const getStatusLabelPdf = (status) => {
    if (!status) return '';
    const s = status.toUpperCase();
    if (s.includes('HOLD')) return language === 'es' ? 'EN PAUSA (HOLD)' : 'ON HOLD';
    if (s.includes('CHECK')) return 'Check';
    if (s.includes('REVIEW')) return language === 'es' ? 'Revisión' : 'Review';
    if (s.includes('ENG')) return language === 'es' ? 'Ingeniería' : 'Engineering';
    if (s.includes('NEST')) return 'Nesting';
    return status;
  };

  const generatePDF = (project) => {
    const doc = new jsPDF();
    const history = projectHistory[project.so] || [];
    const stages = calculateAutomaticStages(project);

    // Header styling
    doc.setFillColor(18, 33, 48); // Deep blue matching var(--bg-surface)
    doc.rect(0, 0, 210, 45, 'F');


    doc.setTextColor(70, 223, 177); // Mint color
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(19);
    doc.text('JL Closets Engineering Dashboard', 15, 20);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont('Helvetica', 'normal');
    doc.text(`${t('myProjects.pdfTitle')} - SO #${project.so}`, 15, 30);
    doc.setFontSize(10);
    doc.setTextColor(170, 170, 170);
    doc.text(`${t('myProjects.pdfGenerated')}: ${new Date().toLocaleDateString()} ${t('myProjects.pdfAt')} ${new Date().toLocaleTimeString()}`, 15, 38);

    // Project metadata block
    doc.setFillColor(245, 247, 250);
    doc.rect(15, 53, 180, 28, 'F');
    doc.setDrawColor(218, 224, 233);
    doc.rect(15, 53, 180, 28);

    doc.setTextColor(18, 33, 48);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(t('myProjects.pdfProject'), 20, 60);
    doc.setFont('Helvetica', 'normal');
    doc.text(project.name, 45, 60);

    doc.setFont('Helvetica', 'bold');
    doc.text(t('myProjects.pdfEngineer'), 20, 67);
    doc.setFont('Helvetica', 'normal');
    doc.text(project.eng || (language === 'es' ? 'No asignado' : 'Unassigned'), 45, 67);

    doc.setFont('Helvetica', 'bold');
    doc.text(t('myProjects.pdfInstall'), 20, 74);
    doc.setFont('Helvetica', 'normal');
    doc.text(project.install || (language === 'es' ? 'No asignada' : 'Unassigned'), 45, 74);

    doc.setFont('Helvetica', 'bold');
    const currentStatus = project.status;
    doc.text(t('myProjects.pdfStatus'), 110, 67);
    doc.setFont('Helvetica', 'normal');
    doc.text(getStatusLabelPdf(currentStatus), 140, 67);

    // --- Section 1: Progress of Stages ---
    doc.setTextColor(18, 33, 48);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(t('myProjects.pdfSecProgress'), 15, 95);

    // Line separator
    doc.setDrawColor(9, 209, 199); // Cyan
    doc.setLineWidth(0.8);
    doc.line(15, 98, 195, 98);

    let currentY = 108;
    STAGES.forEach((stage, idx) => {
      const stageData = stages[idx];
      const isCompleted = stageData && stageData.completed;
      const dateText = isCompleted && stageData.timestamp 
        ? new Date(stageData.timestamp).toLocaleString()
        : t('myProjects.pdfPending');

      // Draw bullets
      doc.setFillColor(isCompleted ? 70 : 200, isCompleted ? 223 : 200, isCompleted ? 177 : 200);
      doc.circle(20, currentY - 1.5, 3, 'F');

      // Draw stage label
      doc.setFont('Helvetica', isCompleted ? 'bold' : 'normal');
      doc.setTextColor(isCompleted ? 18 : 120, isCompleted ? 33 : 120, isCompleted ? 48 : 120);
      doc.setFontSize(11);
      doc.text(getStageLabel(stage.id, language), 30, currentY);

      // Draw timestamp
      doc.setFont('Helvetica', 'normal');
      doc.setTextColor(100, 100, 100);
      doc.setFontSize(10);
      doc.text(dateText, 110, currentY);

      currentY += 10;
    });

    // Add Engineering Checks to PDF
    const engCheck = engineeringChecks[project.so];
    if (engCheck && (engCheck.started || engCheck.finished)) {
      currentY += 5;
      doc.setFont('Helvetica', 'bold');
      doc.setTextColor(18, 33, 48);
      doc.setFontSize(12);
      doc.text(language === 'es' ? 'Tiempos de Ingeniería' : 'Engineering Times', 15, currentY);
      
      if (engCheck.user) {
        doc.setFont('Helvetica', 'italic');
        doc.setFontSize(9);
        doc.setTextColor(120, 120, 120);
        doc.text(`(${language === 'es' ? 'Por' : 'By'}: ${engCheck.user})`, 75, currentY);
      }

      currentY += 6;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(80, 80, 80);
      if (engCheck.started) {
        doc.text(`Start: ${new Date(engCheck.started).toLocaleString()}`, 15, currentY);
        currentY += 5;
      }
      if (engCheck.finished) {
        doc.text(`Finish: ${new Date(engCheck.finished).toLocaleString()}`, 15, currentY);
        currentY += 5;
      }
    }

    // Add Nesting Checks to PDF
    const nestingCheck = nestingChecks[project.so];
    if (nestingCheck && (nestingCheck.started || nestingCheck.finished)) {
      currentY += 5;
      doc.setFont('Helvetica', 'bold');
      doc.setTextColor(18, 33, 48);
      doc.setFontSize(12);
      doc.text(language === 'es' ? 'Tiempos de Nesting' : 'Nesting Times', 15, currentY);
      
      if (nestingCheck.user) {
        doc.setFont('Helvetica', 'italic');
        doc.setFontSize(9);
        doc.setTextColor(120, 120, 120);
        doc.text(`(${language === 'es' ? 'Por' : 'By'}: ${nestingCheck.user})`, 75, currentY);
      }

      currentY += 6;
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(80, 80, 80);
      if (nestingCheck.started) {
        doc.text(`Start: ${new Date(nestingCheck.started).toLocaleString()}`, 15, currentY);
        currentY += 5;
      }
      if (nestingCheck.finished) {
        doc.text(`Finish: ${new Date(nestingCheck.finished).toLocaleString()}`, 15, currentY);
        currentY += 5;
      }
    }

    // --- Section 2: Historial de Pausas (Holds Log) ---
    currentY += 10;
    if (currentY > 250) {
      doc.addPage();
      currentY = 20;
    }
    doc.setTextColor(18, 33, 48);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(t('myProjects.pdfSecHolds'), 15, currentY);

    // Line separator
    currentY += 3;
    doc.setDrawColor(255, 46, 147); // Pink/Red
    doc.line(15, currentY, 195, currentY);
    currentY += 10;

    // Extract hold periods from history logs
    const holdPeriods = [];
    let activeHold = null;

    history.forEach(event => {
      if (event.type === 'status_change') {
        if (event.status === 'ON HOLD') {
          activeHold = {
            start: event.timestamp,
            reason: event.reason,
            end: null
          };
        } else if (activeHold && event.status === 'ACTIVE') {
          activeHold.end = event.timestamp;
          holdPeriods.push(activeHold);
          activeHold = null;
        }
      }
    });

    if (activeHold) {
      // If still currently on hold
      holdPeriods.push(activeHold);
    }

    if (holdPeriods.length === 0) {
      doc.setFont('Helvetica', 'italic');
      doc.setTextColor(120, 120, 120);
      doc.setFontSize(10);
      doc.text(t('myProjects.pdfNoHolds'), 15, currentY);
    } else {
      holdPeriods.forEach((hold, index) => {
        const startStr = new Date(hold.start).toLocaleDateString();
        const startTime = new Date(hold.start).toLocaleTimeString();
        const endStr = hold.end ? new Date(hold.end).toLocaleDateString() : t('myProjects.pdfHoldActive');
        const endTime = hold.end ? new Date(hold.end).toLocaleTimeString() : '';
        
        let durationText = '';
        if (hold.end) {
          const diffTime = Math.abs(new Date(hold.end) - new Date(hold.start));
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          durationText = `(${t('myProjects.pdfHoldDuration')} ${diffDays} ${diffDays !== 1 ? t('myProjects.pdfHoldDays') : t('myProjects.pdfHoldDay')})`;
        } else {
          durationText = t('myProjects.pdfHoldInCourse');
        }

        // Draw a light red panel for each hold period
        doc.setFillColor(255, 240, 245);
        doc.rect(15, currentY - 5, 180, 22, 'F');
        doc.setDrawColor(255, 192, 203);
        doc.rect(15, currentY - 5, 180, 22);

        doc.setTextColor(255, 46, 147);
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(`${t('myProjects.pdfHoldTitle')} #${index + 1} ${durationText}`, 20, currentY + 1);

        doc.setFont('Helvetica', 'normal');
        doc.setTextColor(80, 80, 80);
        doc.setFontSize(10);
        doc.text(`${t('myProjects.pdfHoldFrom')} ${startStr} ${startTime}   ${t('myProjects.pdfHoldTo')} ${endStr} ${endTime}`, 20, currentY + 7);
        
        const wrappedReason = doc.splitTextToSize(`${t('myProjects.pdfHoldReason')} ${hold.reason || (language === 'es' ? 'No especificado' : 'Unspecified')}`, 170);
        doc.text(wrappedReason, 20, currentY + 13);

        currentY += 28;

        // Add page break if needed
        if (currentY > 260 && index < holdPeriods.length - 1) {
          doc.addPage();
          currentY = 20;
        }
      });
    }

    // --- Section 3: Notas del Proyecto (Project Notes) ---
    const notes = projectNotes[project.so] || [];
    if (notes.length > 0) {
      currentY += 15;
      
      if (currentY > 250) {
        doc.addPage();
        currentY = 20;
      }

      doc.setTextColor(18, 33, 48);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(14);
      doc.text(language === 'es' ? '3. Notas del Proyecto' : '3. Project Notes', 15, currentY);

      // Line separator
      currentY += 3;
      doc.setDrawColor(9, 209, 199); // Cyan
      doc.line(15, currentY, 195, currentY);
      currentY += 10;

      notes.forEach((note, index) => {
        if (currentY > 240) {
          doc.addPage();
          currentY = 20;
        }

        const dateStr = new Date(note.createdAt).toLocaleString(language === 'es' ? 'es-AR' : 'en-US');
        const authorStr = note.createdBy ? ` | By: ${note.createdBy}` : '';
        const priorityTag = note.priority ? (language === 'es' ? ' [PRIORITARIA]' : ' [PRIORITY]') : '';

        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(18, 33, 48);
        doc.text(`${dateStr}${authorStr}${priorityTag}`, 15, currentY);

        currentY += 5;

        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(60, 60, 60);

        const wrappedText = doc.splitTextToSize(note.text, 180);
        doc.text(wrappedText, 15, currentY);

        currentY += (wrappedText.length * 5) + 5;
      });
    }

    doc.save(`Timeline_SO_${project.so}_${shortProjectName(project.name)}.pdf`);
  };

  const calculateProgress = (stagesArray) => {
    if (!stagesArray) return 0;
    const completed = stagesArray.filter(s => s && s.completed).length;
    return Math.round((completed / STAGES.length) * 100);
  };

  return (
    <div className="my-projects-view animate-fade-in">
      {showTerminatedEgg && <TerminatedEasterEgg onClose={() => setShowTerminatedEgg(false)} />}
      <header className="view-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div className="view-header-title">
          <h1 className="page-title">{t('myProjects.title')}</h1>
          <p className="text-muted">
            {t('myProjects.subtitle')}
          </p>
        </div>
        <button
          className="btn-primary btn-sm"
          onClick={() => setIsCompletedProjectsModalOpen(true)}
          style={{ background: 'var(--color-cyan)', color: 'var(--on-primary)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px', marginRight: '90px' }}
        >
          <CheckCircle2 size={14} />
          <span>Completed Projects</span>
        </button>
      </header>

      {/* Analytics Section */}
      {!loading && myProjectsRaw.length > 0 && (
        <section className="personal-analytics-section glass-card mb-xl">
          <button
            type="button"
            className="analytics-header"
            onClick={() => setShowAnalytics(!showAnalytics)}
            aria-expanded={showAnalytics}
            style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: showAnalytics ? '16px' : '0', width: '100%', background: 'none', border: 'none', font: 'inherit', color: 'inherit', textAlign: 'left', padding: 0 }}
          >
            <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <TrendingUp size={20} className="text-neon-cyan" />
              My Analytics Dashboard
            </h2>
            {showAnalytics ? <ChevronUp size={20} className="text-muted" /> : <ChevronDown size={20} className="text-muted" />}
          </button>
          
          {showAnalytics && (
            <div className="projects-analytics-grid">
              <SectionErrorBoundary title="Weekly Output Error">
                <div className="analytics-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px' }}>
                    <h4 className="chart-subtitle" style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', margin: 0 }}>Projects Completed (Weekly)</h4>
                    {hasEnoughWeeklyHistory && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => setWeekOffset(Math.min(maxWeekOffset, effectiveWeekOffset + 1))}
                          disabled={effectiveWeekOffset >= maxWeekOffset}
                          aria-label={language === 'es' ? 'Semanas anteriores' : 'Earlier weeks'}
                          title={language === 'es' ? 'Semanas anteriores' : 'Earlier weeks'}
                          style={{ padding: '2px', opacity: effectiveWeekOffset >= maxWeekOffset ? 0.3 : 1 }}
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <span className="text-muted" style={{ fontSize: '0.72rem', minWidth: '96px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                          {weeklyDataRaw.labels.length > 0
                            ? `${weeklyDataRaw.labels[0]} – ${weeklyDataRaw.labels[weeklyDataRaw.labels.length - 1]}`
                            : ''}
                        </span>
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => setWeekOffset(Math.max(0, effectiveWeekOffset - 1))}
                          disabled={effectiveWeekOffset <= 0}
                          aria-label={language === 'es' ? 'Semanas siguientes' : 'Later weeks'}
                          title={language === 'es' ? 'Semanas siguientes' : 'Later weeks'}
                          style={{ padding: '2px', opacity: effectiveWeekOffset <= 0 ? 0.3 : 1 }}
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                  <div style={{ height: '220px' }}>
                    {hasEnoughWeeklyHistory ? (
                      <Line data={weeklyData} options={lineOptions} />
                    ) : (
                      <div className="text-muted" style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '0 16px' }}>
                        {t('charts.notEnoughWeekly')}
                      </div>
                    )}
                  </div>
                </div>
              </SectionErrorBoundary>

              <SectionErrorBoundary title="Deadlines Error">
                <div className="analytics-card deadlines-card" style={{ background: 'var(--bg-deep)', padding: '16px', borderRadius: '8px', overflowY: 'auto', maxHeight: '260px', border: '1px solid var(--card-border)' }}>
                  <h4 className="chart-subtitle" style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <AlertCircle size={16} className="text-yellow" />
                    Upcoming Install Deadlines
                  </h4>
                  {upcomingDeadlines.length === 0 ? (
                    <p className="text-muted" style={{ fontSize: '0.85rem' }}>
                      {language === 'es' ? 'No hay instalaciones programadas.' : 'No scheduled installs.'}
                    </p>
                  ) : (
                    <div className="deadlines-list" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {upcomingDeadlines.map(d => {
                        // Urgency tiers: <=3 days critical (pink), <=14 soon
                        // (yellow), further out is informational (muted).
                        const isCritical = d.daysLeft <= 3;
                        const isSoon = !isCritical && d.daysLeft <= 14;
                        const accent = isCritical ? 'var(--danger)' : isSoon ? 'var(--warn)' : 'var(--text-muted)';
                        const daysLabel = d.daysLeft === 0
                          ? (language === 'es' ? 'Hoy' : 'Today')
                          : d.daysLeft === 1
                            ? (language === 'es' ? 'Falta 1 día' : '1 day left')
                            : (language === 'es' ? `Faltan ${d.daysLeft} días` : `${d.daysLeft} days left`);
                        return (
                          <div key={d.so} className="deadline-item" style={{ background: 'var(--card-bg)', padding: '10px', borderRadius: '6px', borderLeft: `3px solid ${accent}` }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>#{d.so} {shortProjectName(d.name)}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px', display: 'flex', justifyContent: 'space-between' }}>
                              <span>{d.date}</span>
                              <span style={{ color: accent, fontWeight: isCritical || isSoon ? 600 : 400 }}>{daysLabel}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </SectionErrorBoundary>

              <SectionErrorBoundary title="Final Dates Error">
                <div className="analytics-card deadlines-card" style={{ background: 'var(--bg-deep)', padding: '16px', borderRadius: '8px', overflowY: 'auto', maxHeight: '260px', border: '1px solid var(--card-border)' }}>
                  <h4 className="chart-subtitle" style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {/* Mismo icono y color naranja que el calendario y la
                        campana usan para Finals, para que el hito se
                        reconozca en las tres pantallas. */}
                    <FlagTriangleRight size={16} style={{ color: 'var(--color-orange)' }} />
                    Upcoming Final Dates
                  </h4>
                  {upcomingFinals.length === 0 ? (
                    <p className="text-muted" style={{ fontSize: '0.85rem' }}>
                      {language === 'es' ? 'No hay finals programados.' : 'No scheduled finals.'}
                    </p>
                  ) : (
                    <div className="deadlines-list" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {upcomingFinals.map(f => {
                        // Tramo amarillo mas corto que en installs (<=7 en
                        // vez de <=14): un finals a dos semanas todavia no
                        // es accionable. El <=3 coincide con el umbral de
                        // la alerta de la campana.
                        const isCritical = f.daysLeft <= 3;
                        const isSoon = !isCritical && f.daysLeft <= 7;
                        const accent = isCritical ? 'var(--danger)' : isSoon ? 'var(--warn)' : 'var(--text-muted)';
                        const daysLabel = f.daysLeft === 0
                          ? (language === 'es' ? 'Hoy' : 'Today')
                          : f.daysLeft === 1
                            ? (language === 'es' ? 'Falta 1 día' : '1 day left')
                            : (language === 'es' ? `Faltan ${f.daysLeft} días` : `${f.daysLeft} days left`);
                        return (
                          <div key={f.so} className="deadline-item" style={{ background: 'var(--card-bg)', padding: '10px', borderRadius: '6px', borderLeft: `3px solid ${accent}` }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-primary)' }}>#{f.so} {shortProjectName(f.name)}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px', display: 'flex', justifyContent: 'space-between' }}>
                              <span>{f.date}</span>
                              <span style={{ color: accent, fontWeight: isCritical || isSoon ? 600 : 400 }}>{daysLabel}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </SectionErrorBoundary>
            </div>
          )}
        </section>
      )}

      {/* Tags para mi: cruza TODOS los proyectos activos del usuario, no solo
          los que quedan visibles despues de los filtros de esta vista, porque
          unreadForMe sale del nodo completo de tags. */}
      {unreadForMe.length > 0 && (
        <div className="my-tags-panel">
          <h3>
            <AtSign size={16} />
            {language === 'es' ? 'Tags para mí' : 'Tags for me'}
            <span className="my-tags-count">{unreadForMe.length}</span>
          </h3>
          <ul>
            {unreadForMe.map(tag => (
              <li key={tag.id}>
                {/* Mismo camino que el click en la campana (ver App.jsx): sin
                    el destino y sin la referencia a la nota, un tag de un
                    proyecto ajeno se consumia mostrando nada — unreadForMe
                    cruza TODOS los proyectos, no solo los que esta vista
                    renderiza. */}
                <button type="button" onClick={() => {
                  markTagRead(tag.so, tag.id);
                  const destino = tagAlertDestination({ so: tag.so }, priorityAnalysis, userProfile);
                  setFocusedProjectSo(tag.so);
                  if (setFocusedNoteRef) setFocusedNoteRef({ so: tag.so, noteId: tag.noteId });
                  if (destino !== 'my-projects' && setActiveTab) setActiveTab(destino);
                }}>
                  <strong>SO #{tag.so}</strong>
                  <span>{language === 'es' ? `${tag.taggedByName} te taggeó` : `${tag.taggedByName} tagged you`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="projects-list-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <h2 className="section-title" style={{ margin: 0 }}>Active Projects</h2>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            className={`btn-sm ${sortBy === 'date' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => { setSortBy('date'); setSortDesc(prev => sortBy === 'date' ? !prev : false); }}
            title="Sort by Install Date"
          >
            <Calendar size={14} /> Date {sortBy === 'date' ? (sortDesc ? '↓' : '↑') : ''}
          </button>
          <button
            className={`btn-sm ${sortBy === 'kanban' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSortBy('kanban')}
            title={language === 'es' ? 'Ordenar por columna Kanban: Procurement → Material → Nesting → Projects (mismo orden que el tablero de Pipeline)' : 'Sort by Kanban column: Procurement → Material → Nesting → Projects (same order as the Pipeline board)'}
          >
            <LayoutGrid size={14} /> {language === 'es' ? 'Orden Kanban' : 'Kanban Order'}
          </button>
        </div>
      </div>

      {loading ? (
        <SkeletonLoader type="card" count={6} />
      ) : myProjects.length === 0 ? (
        <div className="empty-projects glass-card">
          <Briefcase size={48} className="text-muted" />
          <h3>{t('myProjects.emptyTitle')}</h3>
          <p className="text-muted">
            {t('myProjects.emptySubtitle')} ({userProfile?.designerName}).
          </p>
        </div>
      ) : (
        <div className="projects-grid">
          {myProjects.map((project) => {
            const progress = calculateAutomaticStages(project);
            const percent = calculateProgress(progress);
            // project.status/onHoldReason already reflect project_overrides —
            // App.jsx's getMergedData() merges them in before this view ever
            // sees the data, so Pipeline/Dashboard/My Projects all agree.
            const currentStatus = project.status;
            const currentReason = project.onHoldReason || getOnHoldNote(project.name);
            const isCollapsed = !expandedProjects[project.so];

            return (
              <div id={`project-card-${project.so}`} key={project.so} className={`project-card glass-card ${isCollapsed ? '' : 'is-expanded'}`} style={{ paddingBottom: isCollapsed ? '12px' : '24px' }}>
                <div className="project-card-layout">
                  <div className="project-card-main">
                    {/* Mismo caso que PipelineView: la flecha ▼/▲ de mas abajo
                        no es un boton, el clickeable es este div. Rol, foco y
                        teclado van a mano para no tocar el layout. */}
                    <div
                      className="card-header-main"
                      role="button"
                      tabIndex={0}
                      aria-expanded={!isCollapsed}
                      aria-label={`${isCollapsed ? (language === 'es' ? 'Expandir' : 'Expand') : (language === 'es' ? 'Colapsar' : 'Collapse')} #${project.so}`}
                      onClick={() => toggleCollapse(project.so)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleCollapse(project.so);
                        }
                      }}
                      style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <div>
                        <a
                          href={`${window.location.origin}${window.location.pathname}?project=${project.so}`}
                          target="_blank"
                          rel="noreferrer"
                          className="project-so"
                          onClick={e => e.stopPropagation()}
                          style={{ textDecoration: 'none', cursor: 'pointer' }}
                        >SO #{project.so}</a>
                        <h3 className="project-name-title" style={{ margin: 0 }}>{shortProjectName(project.name)}</h3>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="header-status-controls" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className={`status-badge-inline ${currentStatus.toLowerCase().replace(' ', '-')}`}>
                            {getStatusLabelPdf(currentStatus)}
                          </span>
                          {userProfile && (userProfile.role === 'engineer_nester' || userProfile.role === 'admin' || userProfile.role === 'administrative') && (
                            <button 
                              onClick={() => handleToggleMaterial(project.so, 'ordered')}
                              className={`btn-hold-toggle ${getProjectMaterials(project.so).ordered === 'Yes' ? 'active-material' : ''}`}
                              title={getProjectMaterials(project.so).ordered === 'Yes' ? 'Material Ordered' : 'Material Not Ordered'}
                            >
                              {getProjectMaterials(project.so).ordered === 'Yes' ? <ToggleRight size={28} /> : <ToggleLeft size={28} />}
                              <span>Material</span>
                            </button>
                          )}
                          {/* Nester-only: procurement is a nester responsibility, not part of
                              the super admin's role, so it's hidden there too even though
                              engineer-admin technically has write access via Firebase rules. */}
                          {userProfile && userProfile.role === 'engineer_nester' && (
                            <button
                              onClick={() => handleToggleMaterial(project.so, 'procurement')}
                              className={`btn-hold-toggle ${getProjectMaterials(project.so).procurement === 'Yes' ? 'active-procurement' : ''}`}
                              title={getProjectMaterials(project.so).procurement === 'Yes' ? 'Procurement Done' : 'Procurement Pending'}
                            >
                              {getProjectMaterials(project.so).procurement === 'Yes' ? <ToggleRight size={28} /> : <ToggleLeft size={28} />}
                              <span>Procurement</span>
                            </button>
                          )}
                          <button 
                            onClick={() => handleHoldToggle(project.so, currentStatus)}
                            className={`btn-hold-toggle ${currentStatus === 'ON HOLD' ? 'active-hold' : ''}`}
                            title={currentStatus === 'ON HOLD' ? t('myProjects.releaseHold') : t('myProjects.pauseProject')}
                          >
                            {currentStatus === 'ON HOLD' ? <ToggleRight size={28} /> : <ToggleLeft size={28} />}
                            <span>On Hold</span>
                          </button>
                          <button
                            onClick={() => handleOpenCollabModal(project.so)}
                            className="btn-hold-toggle collab-btn"
                            title={language === 'es' ? 'Colaboradores' : 'Collaborators'}
                          >
                            <Users size={16} />
                            <span>{(projectCollaborators[project.so] || []).length}</span>
                          </button>
                          <button
                            onClick={() => handleOpenDesignerModal(project.so)}
                            className="btn-hold-toggle collab-btn"
                            title={`${language === 'es' ? 'Diseñador a Cargo' : 'Designer in Charge'}: ${projectDesigners[project.so] || (language === 'es' ? 'Ninguno' : 'None')}`}
                          >
                            <User size={16} />
                            <span style={{ maxWidth: '70px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {projectDesigners[project.so] || (language === 'es' ? 'Ninguno' : 'None')}
                            </span>
                          </button>
                        </div>
                        <span style={{ color: 'var(--text-muted)', marginLeft: '8px', fontSize: '0.85rem' }}>{isCollapsed ? '▼' : '▲'}</span>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <>
                        {currentStatus === 'ON HOLD' && currentReason && (
                          <div className="hold-reason-banner animate-fade-in">
                            <Info size={16} />
                            <p><strong>{t('myProjects.holdReasonLabel')}</strong> {currentReason}</p>
                          </div>
                        )}

                        <div className="project-dates">
                          <div className="date-item">
                            <Calendar size={14} className="text-muted" />
                            <span>{t('common.installDate')}: {project.install || (language === 'es' ? 'Sin fecha' : 'No date')}</span>
                          </div>
                        </div>

                        <div className="progress-section">
                          <div className="progress-meta">
                            <span className="progress-label">{t('myProjects.stagesProgress')}</span>
                            <span className="progress-percent">{percent}%</span>
                          </div>
                          <div className="progress-bar-container">
                            <div 
                              className="progress-bar-fill" 
                              style={{ width: `${percent}%` }}
                            ></div>
                          </div>
                        </div>

                        <div className="stages-timeline">
                          {STAGES.map((stage, idx) => {
                            const stageData = progress[idx];
                            const isCompleted = stageData && stageData.completed;
                            const isClickable = stage.id !== 'install';
                            const nextStageData = progress[idx + 1];
                            const isNextCompleted = nextStageData && nextStageData.completed;
                            return (
                              <div
                                key={stage.id}
                                className={`stage-step ${isCompleted ? 'completed' : ''} ${isClickable ? 'clickable' : ''}`}
                                onClick={isClickable ? () => handleStageStepClick(project.so, stage.id) : undefined}
                                role={isClickable ? 'button' : undefined}
                                title={isClickable ? (language === 'es' ? 'Click para marcar este stage' : 'Click to mark this stage') : undefined}
                                style={isClickable ? { cursor: 'pointer' } : undefined}
                              >
                                {idx < STAGES.length - 1 && (
                                  <div className={`stage-connector-line ${isCompleted && isNextCompleted ? 'filled' : ''}`}></div>
                                )}
                                <div className="stage-icon-container">
                                  {isCompleted ? (
                                    <Check size={16} className="icon-completed" />
                                  ) : (
                                    <span className="stage-number">{idx + 1}</span>
                                  )}
                                </div>
                                <span className="stage-step-label">{getStageLabel(stage.id, language)}</span>
                              </div>
                            );
                          })}
                        </div>

                        <div className="project-materials-section">
                          <h4 className="project-section-title">
                            {language === 'es' ? 'Elementos de Proyecto' : 'Project Elements'}
                          </h4>
                          <div className="materials-grid">
                            {['thermofoil', 'dovetail', 'element'].map((key) => {
                              const materials = getProjectMaterials(project.so);
                              const isChecked = materials[key] === 'Yes';
                              const label = t(`materials.headers.${key}`);
                              return (
                                <button
                                  key={key}
                                  className={`material-toggle-btn ${isChecked ? 'active' : ''}`}
                                  onClick={() => handleToggleMaterial(project.so, key)}
                                  type="button"
                                >
                                  <div className="checkbox-indicator">
                                    {isChecked && <Check size={12} />}
                                  </div>
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {data.projectSpecificMaterials && data.projectSpecificMaterials[project.so] && data.projectSpecificMaterials[project.so].length > 0 && (
                          <div className="project-materials-section" style={{ marginTop: '4px' }}>
                            <h4 className="project-section-title">
                              {language === 'es' ? 'Materiales' : 'Materials'}
                            </h4>
                            <div className="materials-grid">
                              {data.projectSpecificMaterials[project.so].flatMap((mat, idx) => {
                                const parts = mat.material ? mat.material.split(',').map(s => s.trim()).filter(Boolean) : [];
                                return parts.map((part, partIdx) => (
                                  <span key={`${idx}-${partIdx}`} className="material-toggle-btn material-pill-static">
                                    {part}
                                    {mat.quantity && <span style={{ opacity: 0.6 }}>({mat.quantity})</span>}
                                    {/* Ícono en vez del emoji ⚠️: el emoji no toma el color de la paleta. */}
                                    {mat.urgency === '⚠️' && <AlertTriangle size={13} aria-label="Urgent" style={{ color: 'var(--warn)' }} />}
                                  </span>
                                ));
                              })}
                            </div>
                          </div>
                        )}

                        <div className="card-footer-actions" style={{ display: 'flex', gap: '8px' }}>
                          <button 
                            onClick={() => generatePDF(project)}
                            className="btn-secondary btn-sm btn-download-pdf"
                          >
                            <Download size={14} />
                            <span>{t('myProjects.downloadPdf')}</span>
                          </button>
                          {COMPLETE_ESS_IP_BUTTONS_ENABLED && (<>
                          <button
                            onClick={() => { setActiveESSProject(project); setIsESSModalOpen(true); }}
                            className="btn-primary btn-sm btn-download-pdf"
                            style={{ fontWeight: 'bold' }}
                          >
                            <StickyNote size={14} />
                            <span>{t('myProjects.completarESS')}</span>
                          </button>
                          <button
                            onClick={() => { setActiveIPProject(project); setIsIPModalOpen(true); }}
                            className="btn-primary btn-sm btn-download-pdf"
                            style={{ fontWeight: 'bold' }}
                          >
                            <StickyNote size={14} />
                            <span>{t('myProjects.completarIP')}</span>
                          </button>
                          </>)}
                          <a
                            href={`${window.location.origin}${window.location.pathname}?logbook=${project.so}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={e => e.stopPropagation()}
                            className="btn-secondary btn-sm btn-download-pdf"
                            style={{ fontWeight: 'bold', textDecoration: 'none' }}
                          >
                            <NotebookPen size={14} />
                            <span>{t('myProjects.logbook')}</span>
                          </a>
                          <a
                            href={`${window.location.origin}${window.location.pathname}?checklist=${project.so}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={e => e.stopPropagation()}
                            className="btn-primary btn-sm btn-download-pdf"
                            style={{ fontWeight: 'bold', textDecoration: 'none', border: 'none' }}
                          >
                            <ListChecks size={14} />
                            <span>{t('myProjects.checklistBtn')}</span>
                          </a>
                        </div>
                      </>
                    )}
                  </div>

                  {!isCollapsed && (
                    /* ─── Notes Panel ───────────────────────────── */
                    <div className="project-notes-panel">
                      <div className="notes-panel-header">
                        <span className="notes-panel-title">
                          <StickyNote size={14} />
                          {language === 'es' ? 'Notas' : 'Notes'}
                        </span>
                        {(projectNotes[project.so] || []).length > 0 && (
                          <span className="notes-panel-count">{(projectNotes[project.so] || []).length}</span>
                        )}
                      </div>

                      {!isAdmin && (
                        <div className="add-note-form">
                          {noteImages[project.so] && noteImages[project.so].length > 0 && (
                            <div style={{ marginBottom: '8px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                              {noteImages[project.so].map((file, idx) => (
                                <div key={idx} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px', border: '1px solid var(--card-border)', borderRadius: '4px', background: 'var(--overlay-02)' }}>
                                  {file.type.startsWith('image/') ? (
                                    <img 
                                      src={URL.createObjectURL(file)} 
                                      alt="Preview" 
                                      style={{ height: '60px', borderRadius: '4px', objectFit: 'cover' }} 
                                    />
                                  ) : (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px', color: mutedOnSurface }}>
                                      <FileText size={24} />
                                      <span title={file.name} style={{ fontSize: '0.8rem', maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {file.name}
                                      </span>
                                    </div>
                                  )}
                                  <button 
                                    type="button"
                                    onClick={() => setNoteImages(prev => ({ ...prev, [project.so]: prev[project.so].filter((_, i) => i !== idx) }))}
                                    style={{ position: 'absolute', top: '-6px', right: '-6px', background: 'var(--danger)', color: 'var(--on-primary)', borderRadius: '50%', border: 'none', width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          <textarea
                            className="note-input"
                            name={`myProjectsNote-${project.so}`}
                            placeholder={language === 'es' ? 'Agregar nota...' : 'Add note...'}
                            value={noteInputs[project.so]?.text || ''}
                            onChange={(e) => setNoteInputs(prev => ({
                              ...prev,
                              [project.so]: { ...prev[project.so], text: e.target.value }
                            }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleAddNote(project.so);
                              }
                            }}
                            rows={2}
                            disabled={isUploadingImage[project.so]}
                          />
                          <div className="note-actions-row">
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                              <TagSelector
                                directory={engineerDirectory}
                                selectedUids={noteTagUids[project.so] || []}
                                onChange={(uids) => setNoteTagUids(prev => ({ ...prev, [project.so]: uids }))}
                                excludeUid={currentUser?.uid}
                                language={language}
                              />
                              <button
                                type="button"
                                className={`priority-toggle ${noteInputs[project.so]?.noteType === 'priority' ? 'is-priority' : noteInputs[project.so]?.noteType === 'obs' ? 'is-obs' : noteInputs[project.so]?.noteType === 'designer' ? 'is-designer' : 'not-priority'}`}
                                onClick={() => setNoteInputs(prev => {
                                  const currentType = prev[project.so]?.noteType || 'normal';
                                  const nextType = currentType === 'normal' ? 'priority'
                                    : currentType === 'priority' ? 'obs'
                                    : currentType === 'obs' ? (canDesignerNote ? 'designer' : 'normal')
                                    : 'normal';
                                  return {
                                    ...prev,
                                    [project.so]: { ...prev[project.so], noteType: nextType }
                                  };
                                })}
                                disabled={isUploadingImage[project.so]}
                              >
                                <Flag size={12} />
                                {noteInputs[project.so]?.noteType === 'priority'
                                  ? (language === 'es' ? 'Prioritaria' : 'Priority')
                                  : noteInputs[project.so]?.noteType === 'obs'
                                    ? (language === 'es' ? 'Observación' : 'Obs')
                                    : noteInputs[project.so]?.noteType === 'designer'
                                      ? (language === 'es' ? 'Diseñador' : 'Designer')
                                      : (language === 'es' ? 'Normal' : 'Normal')}
                              </button>

                              {noteInputs[project.so]?.noteType === 'designer' && (
                                <button
                                  type="button"
                                  className={`urgency-toggle urgency-${noteInputs[project.so]?.urgency || 'green'}`}
                                  onClick={() => setNoteInputs(prev => {
                                    const currentUrgency = prev[project.so]?.urgency || 'green';
                                    const nextUrgency = currentUrgency === 'green' ? 'yellow' : currentUrgency === 'yellow' ? 'red' : 'green';
                                    return {
                                      ...prev,
                                      [project.so]: { ...prev[project.so], urgency: nextUrgency }
                                    };
                                  })}
                                  disabled={isUploadingImage[project.so]}
                                  title={language === 'es' ? 'Grado de urgencia' : 'Urgency level'}
                                >
                                  <span className="urgency-dot" />
                                  {(() => {
                                    const u = noteInputs[project.so]?.urgency || 'green';
                                    if (language === 'es') return u === 'red' ? 'Alta' : u === 'yellow' ? 'Media' : 'Baja';
                                    return u === 'red' ? 'High' : u === 'yellow' ? 'Medium' : 'Low';
                                  })()}
                                </button>
                              )}

                              <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', background: 'var(--overlay-05)', padding: '4px 8px', borderRadius: '12px', fontSize: '0.75rem', color: mutedOnSurface }} title={language === 'es' ? 'Adjuntar Imagen o Documento (Máx 1MB)' : 'Attach Image or Document (Max 1MB)'}>
                                <Paperclip size={14} />
                                <input
                                  type="file"
                                  name={`myProjectsAttachments-${project.so}`}
                                  multiple
                                  accept="image/*,.pdf,.doc,.docx"
                                  style={{ display: 'none' }}
                                  onChange={(e) => {
                                    if (e.target.files) {
                                      const newFiles = Array.from(e.target.files);
                                      setNoteImages(prev => {
                                        const current = prev[project.so] || [];
                                        const combined = [...current, ...newFiles];
                                        if (combined.length > 4) {
                                          alert(language === 'es' ? 'Puedes adjuntar hasta 4 archivos' : 'You can attach up to 4 files');
                                        }
                                        return { ...prev, [project.so]: combined.slice(0, 4) };
                                      });
                                    }
                                  }}
                                  disabled={isUploadingImage[project.so] || (noteImages[project.so] && noteImages[project.so].length >= 4)}
                                />
                              </label>
                            </div>

                            <button
                              className="btn-add-note"
                              onClick={() => handleAddNote(project.so)}
                              disabled={(!noteInputs[project.so]?.text?.trim() && (!noteImages[project.so] || noteImages[project.so].length === 0)) || isUploadingImage[project.so]}
                              style={{ opacity: isUploadingImage[project.so] ? 0.7 : 1 }}
                            >
                              {isUploadingImage[project.so] ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                              {language === 'es' ? 'Agregar' : 'Add'}
                            </button>
                          </div>
                        </div>
                      )}

                      {(projectNotes[project.so] || []).length === 0 ? (
                        <div className="notes-empty">
                          {language === 'es' ? 'Sin notas aún' : 'No notes yet'}
                        </div>
                      ) : (
                        <div className="notes-list">
                          {/* El id de cada nota lleva el SO adelante porque la
                              clave de storage de una nota del formato viejo es
                              un indice numerico ("0", "1"), que se repite entre
                              proyectos: sin el prefijo, getElementById
                              encontraria la nota de otra tarjeta. */}
                          {(projectNotes[project.so] || []).map(note => (
                            <div key={note.id} id={`note-${project.so}-${noteStorageKey(note)}`} className={`note-item ${note.resolvedAt ? 'note-resolved' : ''}`}>
                              <div className="note-item-header">
                                <div className="note-item-header-left">
                                  {(() => {
                                    const effectiveType = note.noteType || (note.priority ? 'priority' : 'normal');
                                    return (
                                      <span className={`note-priority-tag ${effectiveType === 'priority' ? 'priority' : effectiveType === 'obs' ? 'obs' : effectiveType === 'designer' ? 'designer' : 'normal'}`}>
                                        {effectiveType === 'priority'
                                          ? (language === 'es' ? '⚑ Prioritaria' : '⚑ Priority')
                                          : effectiveType === 'obs'
                                            ? (language === 'es' ? 'Observación' : 'Obs')
                                            : effectiveType === 'designer'
                                              ? (language === 'es' ? 'Diseñador' : 'Designer')
                                              : (language === 'es' ? 'Normal' : 'Normal')}
                                        {!isAdmin && (
                                          <button
                                            type="button"
                                            className="note-tag-edit-btn"
                                            onClick={() => handleCycleNoteType(project.so, note.id)}
                                            title={language === 'es' ? 'Cambiar tipo de nota' : 'Change note type'}
                                          >
                                            <Pencil size={10} />
                                          </button>
                                        )}
                                      </span>
                                    );
                                  })()}
                                  {note.createdBy && project.eng && note.createdBy.toLowerCase() !== project.eng.toLowerCase() && (
                                    <span className="note-author" style={{ fontSize: '0.72rem', color: 'var(--accent-ink)', marginLeft: '6px', fontWeight: 'bold' }}>
                                      | By {note.createdBy}
                                    </span>
                                  )}
                                </div>
                                <div className="note-item-header-right">
                                  {(note.noteType || (note.priority ? 'priority' : 'normal')) === 'designer' && (
                                    <button
                                      type="button"
                                      className={`urgency-toggle urgency-${note.urgency || 'green'}`}
                                      onClick={() => handleCycleNoteUrgency(project.so, note.id)}
                                      disabled={isAdmin}
                                      title={language === 'es' ? 'Grado de urgencia (click para cambiar)' : 'Urgency level (click to change)'}
                                    >
                                      <span className="urgency-dot" />
                                      {(() => {
                                        const u = note.urgency || 'green';
                                        if (language === 'es') return u === 'red' ? 'Alta' : u === 'yellow' ? 'Media' : 'Baja';
                                        return u === 'red' ? 'High' : u === 'yellow' ? 'Medium' : 'Low';
                                      })()}
                                    </button>
                                  )}
                                  {(note.noteType || (note.priority ? 'priority' : 'normal')) === 'designer' && canDesignerNote && (
                                    <button
                                      type="button"
                                      className={`note-resolve-btn ${note.resolvedAt ? 'is-resolved' : ''}`}
                                      onClick={() => handleResolveNote(project.so, note.id)}
                                      title={note.resolvedAt
                                        ? (language === 'es' ? 'Reabrir red flag' : 'Reopen red flag')
                                        : (language === 'es' ? 'Marcar como resuelta' : 'Mark as resolved')}
                                    >
                                      <Check size={13} />
                                      {note.resolvedAt
                                        ? (language === 'es' ? 'Resuelta' : 'Resolved')
                                        : (language === 'es' ? 'Resolver' : 'Resolve')}
                                    </button>
                                  )}
                                  {!isAdmin && (
                                    <button
                                      className="note-delete-btn"
                                      onClick={() => handleDeleteNote(project.so, note.id)}
                                      title={language === 'es' ? 'Eliminar nota' : 'Delete note'}
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {note.parentNoteId && (
                                <button
                                  type="button"
                                  className="note-reply-ref"
                                  onClick={() => {
                                    const el = document.getElementById(`note-${project.so}-${note.parentNoteId}`);
                                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                  }}
                                >
                                  ↩ {language === 'es' ? 'En respuesta a una nota anterior' : 'In reply to an earlier note'}
                                </button>
                              )}
                              <div className="note-item-text">{note.text}</div>
                              <NoteTagChips tags={tagsByNote[noteTagKey(project.so, noteStorageKey(note))] || []} language={language} />
                              {(note.noteType || (note.priority ? 'priority' : 'normal')) === 'designer' && (() => {
                                const dias = noteDaysOpen(note, Date.now());
                                const pts  = notePenalty(note, Date.now());
                                return (
                                  <div className="note-redflag-meta">
                                    <span>
                                      {note.resolvedAt
                                        ? (language === 'es' ? `Resuelta en ${dias} días` : `Resolved in ${dias} days`)
                                        : (language === 'es' ? `${dias} días abierta` : `${dias} days open`)}
                                    </span>
                                    {/* Puntos del KPI de Fase 2: ocultos con el modulo en pausa (ver featureFlags.js). */}
                                    {DESIGNER_PERFORMANCE_ENABLED && <span className="note-redflag-penalty">&minus;{pts}</span>}
                                  </div>
                                );
                              })()}
                              {(() => {
                                const atts = note.attachments ? [...note.attachments] : [];
                                if (note.imageUrl) {
                                  atts.push({ url: note.imageUrl, type: note.attachmentType || 'image', name: note.attachmentName });
                                }
                                if (atts.length === 0) return null;
                                return (
                                  <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                    {atts.map((att, i) => (
                                      <div key={i} style={{ textDecoration: 'none' }}>
                                        {att.type === 'document' ? (
                                          <a href={att.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 12px', background: 'var(--overlay-05)', borderRadius: '6px', color: 'var(--accent-ink)', border: '1px solid var(--accent-line)' }}>
                                              <FileText size={16} />
                                              <span title={att.name || 'Document'} style={{ fontSize: '0.85rem', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {att.name || 'Document'}
                                              </span>
                                            </div>
                                          </a>
                                        ) : (
                                          <div onClick={() => setSelectedImage(att.url)} style={{ cursor: 'pointer' }}>
                                            <img src={att.url} alt="Note attachment" style={{ maxWidth: '100%', maxHeight: '200px', borderRadius: '8px', border: '1px solid var(--card-border)', objectFit: 'cover' }} />
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                );
                              })()}
                              <div className="note-item-date">
                                {note.createdBy && <span style={{ marginRight: '8px', fontWeight: 'bold' }}>{note.createdBy} &bull;</span>}
                                {formatDisplayDate(new Date(note.createdAt), language)}, {new Date(note.createdAt).toLocaleTimeString(language === 'es' ? 'es-AR' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Hold Reason Modal */}
      {isHoldModalOpen && (
        <div className="modal-overlay" onClick={() => setIsHoldModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{t('myProjects.modalHoldTitle')}</h3>
              <button className="modal-close-btn" onClick={() => setIsHoldModalOpen(false)} aria-label={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={submitHold} className="modal-form">
              <div className="form-group">
                <label className="form-label">{t('myProjects.modalHoldReasonLabel')}</label>
                <textarea
                  name="holdReason"
                  value={holdReason}
                  onChange={(e) => setHoldReason(e.target.value)}
                  placeholder={t('myProjects.modalHoldPlaceholder')}
                  className="form-textarea"
                  rows={4}
                  required
                />
              </div>

              <div className="form-actions">
                <div className="form-actions-right">
                  <button 
                    type="button" 
                    className="btn-secondary"
                    onClick={() => setIsHoldModalOpen(false)}
                  >
                    {t('common.cancel')}
                  </button>
                  <button type="submit" className="btn-primary">
                    {t('myProjects.modalHoldSubmit')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Designer Modal */}
      {isDesignerModalOpen && (
        <div className="modal-overlay" onClick={() => setIsDesignerModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{language === 'es' ? 'Diseñador a Cargo' : 'Designer in Charge'}</h3>
              <button className="modal-close-btn" onClick={() => setIsDesignerModalOpen(false)} aria-label={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ padding: '20px' }}>
              <form onSubmit={handleSaveDesigner} className="collab-add-form" style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
                <select
                  name="designerSearchTerm"
                  value={designerSearchTerm}
                  onChange={(e) => setDesignerSearchTerm(e.target.value)}
                  className="form-input"
                  style={{ flex: 1, padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--card-border)', background: 'var(--overlay-05)', color: textOnSurface, fontSize: '0.9rem' }}
                >
                  <option value="" disabled>{language === 'es' ? 'Seleccionar diseñador...' : 'Select designer...'}</option>
                  {DESIGNERS.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <button type="submit" className="btn-primary" disabled={!designerSearchTerm.trim()} style={{ padding: '0 16px' }}>
                  <Plus size={16} /> {language === 'es' ? 'Guardar' : 'Save'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Collaborators Modal */}
      {isCollabModalOpen && (
        <div className="modal-overlay" onClick={() => setIsCollabModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{language === 'es' ? 'Colaboradores del Proyecto' : 'Project Collaborators'}</h3>
              <button className="modal-close-btn" onClick={() => setIsCollabModalOpen(false)} aria-label={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ padding: '20px' }}>
              <form onSubmit={handleAddCollab} className="collab-add-form" style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
                <select
                  name="collabSearchTerm"
                  value={collabSearchTerm}
                  onChange={(e) => setCollabSearchTerm(e.target.value)}
                  className="form-input"
                  style={{ flex: 1, padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--card-border)', background: 'var(--overlay-05)', color: textOnSurface, fontSize: '0.9rem' }}
                >
                  <option value="" disabled>{language === 'es' ? 'Seleccionar ingeniero...' : 'Select engineer...'}</option>
                  {designersList.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <button type="submit" className="btn-primary" disabled={!collabSearchTerm.trim()} style={{ padding: '0 16px' }}>
                  <Plus size={16} /> {language === 'es' ? 'Añadir' : 'Add'}
                </button>
              </form>
              
              <div className="collabs-list" style={{ maxHeight: '250px', overflowY: 'auto' }}>
                {(projectCollaborators[activeCollabProjectSo] || []).length === 0 ? (
                  <p className="text-muted text-center" style={{ fontStyle: 'italic', padding: '20px 0' }}>
                    {language === 'es' ? 'No hay colaboradores aún.' : 'No collaborators yet.'}
                  </p>
                ) : (
                  <ul className="collab-items" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {(projectCollaborators[activeCollabProjectSo] || []).map((collab, idx) => (
                      <li key={idx} className="collab-item glass-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 16px', borderRadius: '8px' }}>
                        <div className="collab-info" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--accent-soft)', color: 'var(--accent-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Users size={16} />
                          </div>
                          <span style={{ fontWeight: '500', fontSize: '0.95rem' }}>{collab}</span>
                        </div>
                        <button 
                          onClick={() => handleRemoveCollab(activeCollabProjectSo, collab)}
                          title={language === 'es' ? 'Eliminar' : 'Remove'}
                          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', borderRadius: '4px', transition: 'all 0.2s' }}
                          onMouseOver={(e) => { e.currentTarget.style.color = 'var(--danger-ink)'; e.currentTarget.style.background = 'var(--danger-soft)'; }}
                          onMouseOut={(e) => { e.currentTarget.style.color = 'var(--text-muted)'; e.currentTarget.style.background = 'transparent'; }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* QA Checklist Modal for Nesting/Install */}
      {isQAModalOpen && qaType && (
        <div className="modal-overlay" onClick={() => { setIsQAModalOpen(false); setQAPendingAction(null); setQAType(''); }}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '650px', width: '90%' }}>
            <div className="modal-header" style={{ borderBottom: '1px solid var(--border)', paddingBottom: '16px' }}>
              <h3 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-ink)' }}>
                <CheckCircle2 size={20} />
                {qaType === 'engineering' && (language === 'es' ? '🛠️ 1. Checklist de Ingeniería' : '🛠️ 1. Engineering Checklist')}
                {qaType === 'ess_ip' && (language === 'es' ? '📄 2. Checklist Eng Shop Sheet (ESS) / Installer Packet (IP)' : '📄 2. Eng Shop Sheet (ESS) / Installer Packet (IP)')}
                {qaType === 'final' && (language === 'es' ? '🏁 3. Final Checklist' : '🏁 3. Final Checklist')}
              </h3>
              <button className="modal-close-btn" onClick={() => { setIsQAModalOpen(false); setQAPendingAction(null); setQAType(''); }} aria-label={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleQASubmit} className="modal-form" style={{ paddingTop: '20px' }}>
              <p className="text-muted" style={{ fontSize: '0.9rem', marginBottom: '20px', lineHeight: '1.5' }}>
                {language === 'es' 
                  ? 'Completa todas las validaciones obligatorias antes de avanzar la etapa del proyecto.' 
                  : 'Complete all mandatory validations before moving this project stage forward.'}
              </p>

              <div 
                onScroll={handleScroll}
                style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '24px', maxHeight: '350px', overflowY: 'auto', paddingRight: '8px', border: '1px solid var(--border)', borderRadius: '8px', padding: '12px', background: 'var(--overlay-10)' }}
              >
                {(t(`myProjects.checklists.${qaType}`) || []).map((item, idx) => (
                  <label key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', cursor: 'pointer', color: textOnSurface, fontSize: '0.92rem', padding: '8px 10px', background: 'var(--overlay-02)', borderRadius: '6px', border: '1px solid var(--border)', transition: 'background 0.2s' }}
                         onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--overlay-05)'}
                         onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--overlay-02)'}>
                    <input
                      type="checkbox"
                      name={`qaCheck-${qaType}-${idx}`}
                      checked={!!qaChecks[idx]}
                      onChange={(e) => setQAChecks(prev => ({ ...prev, [idx]: e.target.checked }))}
                      style={{ width: '18px', height: '18px', marginTop: '2px', cursor: 'pointer', accentColor: 'var(--accent)', flexShrink: 0 }}
                    />
                    <span style={{ lineHeight: '1.4' }}>{item}</span>
                  </label>
                ))}
              </div>

              <div className="form-actions" style={{ borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
                <div className="form-actions-right" style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', alignItems: 'center' }}>
                  <span className="text-muted" style={{ fontSize: '0.82rem', marginRight: 'auto' }}>
                    {!hasScrolledToBottom 
                      ? (language === 'es' ? '⬇️ Desplázate al final para habilitar' : '⬇️ Scroll to bottom to enable')
                      : (language === 'es' ? '✅ Leído. Puedes aprobar' : '✅ Read. Ready to approve')}
                  </span>
                  <button 
                    type="button" 
                    className="btn-secondary"
                    onClick={() => { setIsQAModalOpen(false); setQAPendingAction(null); setQAType(''); }}
                    style={{ padding: '10px 16px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: mutedOnSurface, cursor: 'pointer' }}
                  >
                    {t('common.cancel')}
                  </button>
                  <button 
                    type="submit" 
                    className="btn-primary"
                    disabled={!hasScrolledToBottom}
                    style={{ 
                      padding: '10px 16px', 
                      borderRadius: '8px', 
                      background: hasScrolledToBottom ? 'var(--color-cyan)' : 'var(--overlay-05)', 
                      color: hasScrolledToBottom ? 'var(--on-primary)' : 'var(--text-muted)',
                      border: 'none',
                      fontWeight: 'bold',
                      cursor: hasScrolledToBottom ? 'pointer' : 'not-allowed'
                    }}
                  >
                    {language === 'es' ? 'Aprobar Pase' : 'Approve Release'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ESS PDF Generator Modal */}
      {isESSModalOpen && activeESSProject && (
        <PDFGeneratorModal 
          project={activeESSProject}
          materials={getProjectMaterials(activeESSProject.so)}
          onClose={() => { setIsESSModalOpen(false); setActiveESSProject(null); }} 
        />
      )}

      {/* IP PDF Generator Modal */}
      {isIPModalOpen && activeIPProject && (
        <IPGeneratorModal 
          project={{ ...activeIPProject, designer: projectDesigners[activeIPProject.so] || '' }} 
          onClose={() => { setIsIPModalOpen(false); setActiveIPProject(null); }} 
        />
      )}

      {/* Completed Projects Modal */}
      {isCompletedProjectsModalOpen && (
        <CompletedProjectsModal
          projects={myCompletedProjects}
          activeProjectSos={activeProjectSos}
          projectNotes={projectNotes}
          onClose={() => setIsCompletedProjectsModalOpen(false)}
        />
      )}

      {/* Fullscreen Image Modal */}
      {selectedImage && (
        <div 
          onClick={() => setSelectedImage(null)}
          style={{ 
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, 
            backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 100000, 
            display: 'flex', justifyContent: 'center', alignItems: 'center',
            backdropFilter: 'blur(5px)'
          }}
        >
          <div 
            style={{ position: 'relative', maxWidth: '85vw', maxHeight: '90vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setSelectedImage(null)}
              aria-label={language === 'es' ? 'Cerrar imagen' : 'Close image'}
              style={{
                // Va sobre el fondo fijo oscuro del visor (rgba(0,0,0,0.85)) en
                // los dos temas: blanco fijo, no var(--text), o la X desaparece
                // en modo claro.
                position: 'absolute', top: '0', right: '-50px',
                border: 'none', color: '#FFFFFF',
                cursor: 'pointer', padding: '8px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'rgba(255, 255, 255, 0.1)', borderRadius: '50%'
              }}
            >
              <X size={24} />
            </button>
            <img 
              src={selectedImage} 
              alt="Enlarged Note attachment" 
              style={{ maxWidth: '100%', maxHeight: '90vh', objectFit: 'contain', borderRadius: '8px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }} 
            />
          </div>
        </div>
      )}

      {/* Modal de respuesta al llegar desde una notificacion de tag */}
      {focusedNote && (
        <NoteReplyModal
          note={focusedNote}
          tags={tagsByNote[noteTagKey(focusedNoteRef.so, focusedNoteRef.noteId)] || []}
          directory={engineerDirectory}
          currentUserUid={currentUser?.uid}
          language={language}
          onReply={handleReply}
          onClose={clearFocusedNoteRef}
        />
      )}
    </div>
  );
}

// El guard de `data` vive en este wrapper y no adentro del cuerpo. Adentro
// quedaba ANTES de todos los hooks, asi que React contaba una cantidad
// distinta de hooks segun hubiera datos o no -- "Rendered more hooks than
// during the previous render" en cuanto `data` pasara de null a objeto. Eran
// los 99 errores de react-hooks/rules-of-hooks. El cuerpo no se toco: ahora
// solo corre cuando ya hay data, que es lo que siempre quiso decir el guard.
export default function MyProjectsView(props) {
  if (!props.data) return null;
  return <MyProjectsViewInner {...props} />;
}
