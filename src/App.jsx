import { useState, useEffect, useMemo, lazy, Suspense } from 'react'
import { Loader2 } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { fetchAndParseData, fetchAndParseProjectMaterials } from './utils/sheetParser'
import { fetchAndParseMasterSchedule } from './utils/masterSchedule'
import { getSharedProjectSo } from './utils/projectDeepLink'
import { DESIGNER_PERFORMANCE_ENABLED } from './utils/featureFlags'
import { getCachedData, setCachedData, isCacheFresh } from './utils/dbCache'
import { checkDbSizeAndArchive } from './utils/archiveHelpers'
import { archiveMissingCompletedProjects, archiveCurrentlyCompletedProjects, fetchArchivedCompletedProjects, purgeExpiredArchives } from './utils/completedProjectsArchive'
import { withArchiveLease } from './utils/archiveCoordinator'
import { invalidateArchiveCache } from './utils/archiveStore'
import Navbar from './components/Navbar'
import ErrorBoundary from './components/ErrorBoundary'
import ViewSkeleton from './components/ViewSkeleton'
import AssignDesignerGate from './components/AssignDesignerGate'
import IntroSplash from './components/IntroSplash'

/* Estaticas a proposito. Dashboard y Login: son las pantallas que casi
   siempre son la primera, asi que partirlas solo agregaria un round-trip
   antes del primer render util. (Pipeline, landing del diseñador, paso a lazy:
   pesa ~65 KB de fuente y el diseñador ve el skeleton mientras llega.)
   CalendarView ademas es la que define, en su CSS, los primitivos compartidos
   de toda la app —.btn-primary/.btn-secondary, .form-input, .modal-overlay,
   .status-badge, .toggle-label—, que hoy llegan a las demas vistas solo porque
   este import es estatico. Mientras esas reglas no se muden a index.css, este
   archivo NO puede pasar a lazy sin dejar sin estilo al login, al Navbar y a
   todos los modales. */
import DashboardView from './views/DashboardView'
/* Pipeline: el JS va lazy (mas abajo), pero su CSS sigue estatico y en esta
   misma posicion. Define .focused-glow, que usa MyProjectsView, y pisa
   .chip/.status-badge/.project-name de index.css; cargarlo recien al abrir
   Pipeline cambiaria como se ven las otras vistas segun el orden de visita. */
import './views/PipelineView.css'
import LoginView from './views/LoginView'
import CalendarView from './views/CalendarView'

/* El resto entra por code splitting: todo el bundle era un unico archivo de
   ~1.6 MB, asi que abrir el login descargaba tambien Designer Performance
   entera, el calendario y las tablas de admin. Cada una de estas vistas se
   pide recien cuando el usuario la abre; el <Suspense> de mas abajo muestra
   el skeleton mientras llega el chunk. */
const PipelineView = lazy(() => import('./views/PipelineView'))
const MaterialsView = lazy(() => import('./views/MaterialsView'))
const MyProjectsView = lazy(() => import('./views/MyProjectsView'))
const BlocView = lazy(() => import('./views/BlocView'))
const JlCheckView = lazy(() => import('./views/JlCheckView'))
const DesignQualityView = lazy(() => import('./views/DesignQualityView'))
const ProjectDetailView = lazy(() => import('./views/ProjectDetailView'))
const LogbookView = lazy(() => import('./views/LogbookView'))
const ChecklistView = lazy(() => import('./views/ChecklistView'))
const AdminUsersView = lazy(() => import('./views/AdminUsersView'))
const DesignerPerformanceApp = lazy(() => import('./designer-performance/App'))
import NotificationBubble from './components/NotificationBubble'
import ProjectChatbot from './components/ProjectChatbot'
import { useLanguage } from './utils/LanguageContext'
import { isSuperAdminRole } from './utils/adminConfig'
import { usePendingUsersCount } from './utils/usePendingUsersCount'
import { canManageDesignerNotes } from './utils/notePermissions'
import { noteDaysOpen } from './designer-performance/utils/redFlags'
import { auth, db, onAuthStateChanged, ref, onValue, set, get, child, signOut } from './utils/firebase'
import { shortProjectName } from './utils/projectName'
import { normalizeNotesBySo, noteStorageKey } from './utils/projectNotes'
import { recordStatusTransitions } from './utils/statusTransitions'
import { recordValidationMetrics, fetchValidationMetrics } from './utils/validationMetrics'
import { WEEKLY_COMPLETED_PATH, buildCompletedEntry, completedEntryChanged, normalizeWeeklyCompleted } from './utils/weeklyCompleted'
import { pendingDesignerAssignments } from './utils/pendingDesignerAssignments'
import { useProjectTags } from './utils/useProjectTags'
import { subscribeToDirectory, registerSelf } from './utils/engineerDirectory'
import { buildTagAlerts, tagAlertDestination } from './utils/tagAlerts'
import { buildFinalsAlert } from './utils/finalsAlerts'

// Lazy: the ESS tab pulls in pdfjs-dist (~1MB+) via essPdfExtract.js, and only
// super-admins can ever open it. A static import would put that in the main
// bundle every user downloads on first load.
const EssView = lazy(() => import('./views/EssView'));

function App() {
  const { t, language } = useLanguage();
  const [activeTab, setActiveTab] = useState(() => {
    // Un link compartido (?so=12705) manda directo a Designer Perf., por encima
    // de la ultima pestana usada: el disenador lo abre para ver ese proyecto.
    // Con el modulo apagado (ver featureFlags.js) ni el link ni una pestaña
    // guardada pueden abrirlo.
    if (DESIGNER_PERFORMANCE_ENABLED && getSharedProjectSo()) return 'designer-performance';
    const stored = localStorage.getItem('active_tab');
    if (!DESIGNER_PERFORMANCE_ENABLED && stored === 'designer-performance') return 'dashboard';
    return stored || 'dashboard';
  });
  const [projectNotes, setProjectNotes] = useState({});
  const [overrides, setOverrides] = useState({});
  const [materialOverrides, setMaterialOverrides] = useState(() => {
    const local = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('project_materials_')) {
        const so = key.replace('project_materials_', '');
        try {
          local[so] = JSON.parse(localStorage.getItem(key));
        } catch (e) {}
      }
    }
    return local;
  });
  const [currentUser, setCurrentUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const [weeklyCompleted, setWeeklyCompleted] = useState([]);
  const [focusedProjectSo, setFocusedProjectSo] = useState(null);
  // Referencia { so, noteId } a la nota que abre el modal de respuesta.
  //
  // El SO viaja ACA ADENTRO y no se lee de focusedProjectSo a proposito: el
  // efecto de foco de las dos vistas llama a clearFocusedProjectSo con un timer
  // de 250 ms para hacer scroll y soltar el foco de la tarjeta. Si el modal
  // dependiera de focusedProjectSo, ese timer lo desmontaria un cuarto de
  // segundo despues de abrirlo y el flujo completo del feature (llegar a la
  // nota y poder responderla) nunca se completaria.
  const [focusedNoteRef, setFocusedNoteRef] = useState(null);
  const [projectDesigners, setProjectDesigners] = useState({});
  const [projectHistory, setProjectHistory] = useState({});
  const [engineerDirectory, setEngineerDirectory] = useState({});
  const pendingUsersCount = usePendingUsersCount(userProfile?.role);

  const { data, isLoading: loading, error } = useQuery({
    queryKey: ['dashboardData'],
    queryFn: async () => {
      const cached = await getCachedData();
      let dataToReturn = null;

      // A cache entry written before the `alerts` field existed on parsedData
      // lacks it entirely (not just empty) — serving that stale shape as-is
      // makes the Dashboard's action-required banners flicker in and out as
      // the 5-minute cache and 30s refetch interval alternate between this
      // stale cache and a live fetch. Treat a missing `alerts` key as stale
      // so it's re-fetched live instead of served as fresh.
      const cacheHasCurrentShape = cached?.parsedData && 'alerts' in cached.parsedData;

      if (cached && cacheHasCurrentShape && isCacheFresh(cached.timestamp)) {
        dataToReturn = cached.parsedData;
        // Fetch archived projects
        dataToReturn.archivedProjects = await fetchArchivedCompletedProjects();
        dataToReturn.validationMetrics = await fetchValidationMetrics();
      } else {
        try {
          // Unico punto donde el archivo se vuelve a leer de la red. El resto
          // del ciclo (y todos los ticks que pegan en el cache fresco) reusan
          // la copia en memoria de archiveStore, que se mantiene al dia sola
          // porque writeArchiveMap escribe de forma pasante. Ver el comentario
          // largo en archiveStore.js.
          invalidateArchiveCache();

          const [parsedData, projectMaterialsData] = await Promise.all([
            fetchAndParseData(),
            fetchAndParseProjectMaterials()
          ]);
          
          parsedData.projectSpecificMaterials = projectMaterialsData;

          // All archive writes go through a single-writer lease so concurrent
          // clients can't clobber each other's read-modify-write on the archive nodes.
          await withArchiveLease(async () => {
            if (cached && cached.parsedData) {
              await archiveMissingCompletedProjects(cached.parsedData, parsedData, projectDesigners);
            }
            await archiveCurrentlyCompletedProjects(parsedData, projectDesigners);
            // Dentro del lease a proposito: es el unico lock de escritura
            // compartido que hay, y sin el cada navegador abierto registraria
            // la misma transicion. Los designers no pueden escribir
            // project_history (ver database.rules.json), asi que se saltea.
            if (userProfile?.role !== 'designer') {
              await recordStatusTransitions(parsedData.priorityAnalysis || []);
            }
            // Despues de recordStatusTransitions a proposito: asi ve las
            // transiciones que aquella acaba de escribir y un proyecto que
            // entro a NESTING en esta misma pasada queda medido ya. Corre
            // tambien para designers (a diferencia de las transiciones): solo
            // necesita LEER project_history y escribir bajo `archive`, dos
            // permisos que su rol tiene.
            await recordValidationMetrics(
              parsedData.priorityAnalysis || [],
              await fetchArchivedCompletedProjects(),
              parsedData.statusHistory || [],
            );
            await checkDbSizeAndArchive();
            await purgeExpiredArchives();
          }).catch(console.error);

          await setCachedData(parsedData);
          dataToReturn = parsedData;
          dataToReturn.archivedProjects = await fetchArchivedCompletedProjects();
          dataToReturn.validationMetrics = await fetchValidationMetrics();
        } catch (err) {
          if (cached) {
            console.warn('Fallback to expired cache due to fetch error', err);
            dataToReturn = cached.parsedData;
            dataToReturn.archivedProjects = await fetchArchivedCompletedProjects();
            dataToReturn.validationMetrics = await fetchValidationMetrics();
          } else {
            throw err;
          }
        }
      }
      return dataToReturn;
    },
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  // Fuente de Designer Performance: la pestaña "Master Schedule Mirror", aguas
  // arriba del weekly KPI. Va en su propia query — no en el cache de
  // dashboardData — para no invalidar las entradas de cache ya guardadas.
  //
  // Con Designer Performance apagado solo se pide al abrir Admin (detector de
  // huerfanos), en vez de bajar ~450 KB cada 30 s para todos.
  const { data: masterProjects } = useQuery({
    queryKey: ['masterSchedule'],
    queryFn: fetchAndParseMasterSchedule,
    enabled: DESIGNER_PERFORMANCE_ENABLED || activeTab === 'admin',
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  // Medicion semanal de "Completed" para el grafico Week over Week. Va a su
  // propio nodo, weekly_completed (ver weeklyCompleted.js): weekly_history
  // guarda las mediciones viejas y se conserva sin tocar.
  //
  // Skip entirely for designers: database.rules.json denies designer writes
  // here, so the set() would always fail with PERMISSION_DENIED for that role.
  useEffect(() => {
    if (!data || !db || userProfile?.role === 'designer') return;

    const saveAndLoadHistory = async () => {
      try {
        // Solo la semana en curso. Se reescribe mientras la semana sigue
        // abierta, asi el registro termina reflejando el ultimo estado de la
        // semana y no el del primer dia en que alguien abrio la app.
        const entry = buildCompletedEntry(data.weekOverWeek, data.weekLabels?.previous);
        const weekRef = ref(db, `${WEEKLY_COMPLETED_PATH}/${entry.weekStart}`);
        const weekSnap = await get(weekRef);
        if (completedEntryChanged(weekSnap.exists() ? weekSnap.val() : null, entry)) {
          await set(weekRef, { ...entry, savedAt: new Date().toISOString() });
          console.log(`📊 Saved weekly Completed for: ${entry.weekStart}`);
        }

        const allSnap = await get(ref(db, WEEKLY_COMPLETED_PATH));
        setWeeklyCompleted(normalizeWeeklyCompleted(allSnap.exists() ? allSnap.val() : null));
      } catch (err) {
        console.error('Error managing weekly Completed:', err);
      }
    };

    saveAndLoadHistory();
  }, [data, userProfile?.role]);

  useEffect(() => {
    if (!auth) {
      setAuthLoading(false);
      return;
    }

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      if (user && db) {
        const userRef = ref(db, `users/${user.uid}`);
        onValue(userRef, (snapshot) => {
          if (snapshot.exists()) {
            const profile = snapshot.val();
            setUserProfile(profile);
            // Auto-registro en el directorio: es la unica forma de que otro usuario
            // pueda resolver este nombre a un uid, porque las reglas no le dejan leer
            // el nodo `users`. registerSelf nunca lanza.
            registerSelf(user.uid, profile.designerName);
          } else {
            setUserProfile(null);
          }
          setAuthLoading(false);
        });
      } else {
        setUserProfile(null);
        setAuthLoading(false);
      }
    });

    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!db) return;
    const overridesRef = ref(db, 'project_overrides');
    const unsubscribeOverrides = onValue(overridesRef, (snapshot) => {
      setOverrides(snapshot.val() || {});
    });

    // Normalizar aca deja a todos los consumidores viendo el mismo array de
    // siempre, sin importar si la nota se guardo con el formato viejo (array
    // indexado) o el nuevo (una clave por nota). Ver projectNotes.js.
    const notesRef = ref(db, 'project_notes');
    const unsubscribeNotes = onValue(notesRef, (snapshot) => {
      setProjectNotes(normalizeNotesBySo(snapshot.val()));
    });

    const matOverridesRef = ref(db, 'project_materials');
    const unsubscribeMatOverrides = onValue(matOverridesRef, (snapshot) => {
      setMaterialOverrides(snapshot.val() || {});
    });

    const designersRef = ref(db, 'project_designers');
    const unsubscribeDesigners = onValue(designersRef, (snapshot) => {
      setProjectDesigners(snapshot.val() || {});
    });

    // Transiciones de etapa realmente observadas por la app (ver
    // statusTransitions.js). El sheet solo trae UNA fecha por proyecto, la del
    // estado actual, asi que sin esto cualquier medicion entre dos etapas se
    // arma con fechas fabricadas. MyProjectsView ya lo leia para su timeline;
    // el Dashboard lo necesita para el promedio de CHECK -> NESTING.
    const historyRef = ref(db, 'project_history');
    const unsubscribeHistory = onValue(historyRef, (snapshot) => {
      setProjectHistory(snapshot.val() || {});
    });

    return () => {
      unsubscribeOverrides();
      unsubscribeNotes();
      unsubscribeMatOverrides();
      unsubscribeDesigners();
      unsubscribeHistory();
    };
  }, []);

  // Directorio nombre -> uid para poder tagear a otro ingeniero (ver
  // engineerDirectory.js). Un solo listener sobre el nodo entero.
  useEffect(() => subscribeToDirectory(setEngineerDirectory), []);

  // Fuente unica del estado de tags: un solo onValue montado aca, sus
  // proyecciones bajan por props a las vistas (ver useProjectTags.js).
  const {
    unreadByProject,
    unreadForMe,
    tagsByNote,
    markRead: markTagRead,
  } = useProjectTags(currentUser, projectNotes);

  useEffect(() => {
    localStorage.setItem('active_tab', activeTab);
  }, [activeTab]);

  // Memoized so this only recomputes when one of its actual data sources
  // changes, instead of on every App render — an unmemoized version was
  // producing a new mergedData object (and therefore invalidating every
  // downstream useMemo/useEffect keyed on it, e.g. realAlerts below) on
  // renders unrelated to data at all (tab switches, modal toggles, etc).
  const mergedData = useMemo(() => {
    if (!data) return null;

    // The sheet parser keeps status history as a separate top-level array
    // (parsedData.statusHistory, { so, name, status, statusDate, history })
    // instead of nesting it onto each project — so project.statusHistory is
    // always undefined on active projects. calculateAutomaticStages then has
    // no dates to work with and falls back to "today" for every stage,
    // collapsing all of a project's stage timestamps onto the same date
    // (breaks the weekly-completions chart, which needs stages spread across
    // real weeks to draw anything but isolated points). Join it here, once,
    // centrally, the same way ProjectDetailView.jsx does for archived
    // projects' nested snapshot.statusHistory.
    const statusHistoryBySo = new Map();
    (data.statusHistory || []).forEach(h => {
      const so = String(h.so);
      if (!statusHistoryBySo.has(so)) statusHistoryBySo.set(so, []);
      statusHistoryBySo.get(so).push(h);
    });

    const mergedPriorityAnalysis = data.priorityAnalysis.map(p => {
      const override = overrides[p.so];
      const costData = data.topCostProjects?.find(cp => cp.name === p.name);

      let status = p.status;
      let onHoldReason = null;
      if (override) {
        status = override.status || p.status;
        onHoldReason = override.onHoldReason || null;
      }

      return {
        ...p,
        status,
        onHoldReason,
        designer: projectDesigners[p.so] || p.designer || '',
        totalAmt: costData ? costData.cost : '$0',
        statusHistory: statusHistoryBySo.get(String(p.so)) || []
      };
    });

    // Merge material matrix requirements
    const mergedMaterialRequirements = [...(data.materialRequirements || [])];
    const seenSos = new Set(mergedMaterialRequirements.map(m => String(m.so)));

    const updatedMaterialRequirements = mergedMaterialRequirements.map(m => {
      const override = materialOverrides[m.so];
      if (override) {
        return {
          ...m,
          thermofoil: override.thermofoil !== undefined ? override.thermofoil : m.thermofoil,
          noHoles: override.noHoles !== undefined ? override.noHoles : m.noHoles,
          dovetail: override.dovetail !== undefined ? override.dovetail : m.dovetail,
          element: override.element !== undefined ? override.element : m.element,
        };
      }
      return m;
    });

    Object.entries(materialOverrides).forEach(([so, override]) => {
      if (!seenSos.has(String(so))) {
        const project = mergedPriorityAnalysis?.find(p => String(p.so) === String(so));
        updatedMaterialRequirements.push({
          so: so,
          name: project ? project.name : `SO #${so}`,
          installDate: project ? (project.install || '') : '',
          thermofoil: override.thermofoil || 'No',
          noHoles: override.noHoles || 'No',
          dovetail: override.dovetail || 'No',
          element: override.element || 'No'
        });
      }
    });

    return {
      ...data,
      priorityAnalysis: mergedPriorityAnalysis,
      materialRequirements: updatedMaterialRequirements
    };
  }, [data, overrides, projectDesigners, materialOverrides]);

  // Build real-time alerts from actual project data
  const realAlerts = useMemo(() => {
    if (!mergedData || !userProfile?.designerName) return [];
    const alerts = [];
    const projects = mergedData.priorityAnalysis || [];

    if (isSuperAdminRole(userProfile.role) && pendingUsersCount > 0) {
      alerts.push({
        type: 'admin_request',
        text: language === 'es'
          ? (pendingUsersCount === 1
            ? 'Hay 1 solicitud de cuenta pendiente de aprobación'
            : `Hay ${pendingUsersCount} solicitudes de cuenta pendientes de aprobación`)
          : (pendingUsersCount === 1
            ? '1 account request pending approval'
            : `${pendingUsersCount} account requests pending approval`)
      });
    }
    const myDesignerName = userProfile.designerName.trim().toLowerCase();
    const isGlobalRole = userProfile.role === 'engineer_nester' || userProfile.role === 'administrative' || userProfile.role === 'admin';

    // Warn about every project currently ON HOLD under this user's name
    const onHoldProjects = projects.filter(p => {
      if (p.status !== 'ON HOLD') return false;
      if (isGlobalRole) return true;
      return p.eng && p.eng.trim().toLowerCase() === myDesignerName;
    });
    onHoldProjects.forEach(p => {
      const reason = p.onHoldReason ? ` — ${p.onHoldReason}` : '';
      alerts.push({
        so: p.so,
        type: 'warning',
        text: language === 'es'
          ? `SO #${p.so} "${shortProjectName(p.name)}" está ON HOLD${reason}`
          : `SO #${p.so} "${shortProjectName(p.name)}" is ON HOLD${reason}`
      });
    });

    // Warn about installations in the next 14 days under this user's name
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const in14Days = new Date(today);
    in14Days.setDate(today.getDate() + 14);
    
    // Process new notes and installations, and clean up readNotes for COMPLETED/CANCELLED
    let readNotesUpdates = {};
    let hasReadNotesUpdates = false;

    projects.forEach(p => {
      // Raw sheet status text isn't guaranteed uppercase (sheet has e.g.
      // "Completed"); every other status comparison in this codebase
      // normalizes with .toUpperCase() (see stageUtils.js, PipelineView.jsx)
      // before comparing to constants like this — do the same here.
      const statusUpper = (p.status || '').toUpperCase();
      const isCompletedOrCancelled = statusUpper === 'COMPLETED' || statusUpper === 'CANCELLED';

      // Cleanup readNotes for completed/cancelled projects. Note: this only
      // clears this user's own "last read" marker — it must NEVER delete
      // project_notes itself. Completed Projects is meant to preserve a
      // project's full My Projects history (notes included), so notes stay
      // in RTDB indefinitely and remain visible on that project's detail
      // page even after it's archived.
      if (isCompletedOrCancelled && userProfile.readNotes && userProfile.readNotes[p.so]) {
        readNotesUpdates[p.so] = null; // Mark for deletion
        hasReadNotesUpdates = true;
      }

      // Check if user should see alerts for this project
      let belongsToMe = false;
      if (isGlobalRole) {
        belongsToMe = true;
      } else {
        belongsToMe = p.eng && p.eng.trim().toLowerCase() === myDesignerName;
      }

      if (!belongsToMe) return;

      const notes = projectNotes[p.so] || [];

      // 2. Urgent installs logic
      if (!isCompletedOrCancelled && p.status !== 'ON HOLD' && p.install) {
        const d = new Date(p.install);
        if (!isNaN(d) && d >= today && d <= in14Days) {
          const diffTime = d - today;
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          alerts.push({
            so: p.so,
            type: 'urgent',
            text: language === 'es'
              ? `¡Urgente! SO #${p.so} tiene instalación en ${diffDays} día${diffDays === 1 ? '' : 's'}: ${shortProjectName(p.name)}`
              : `Urgent! SO #${p.so} installs in ${diffDays} day${diffDays === 1 ? '' : 's'}: ${shortProjectName(p.name)}`
          });
        }
      }

      // 3. Finals proximo o vencido. buildFinalsAlert descarta por su cuenta
      // los estados que no corresponden y los "NA" del sheet, y devuelve null
      // cuando no hay nada que avisar.
      const finalsAlert = buildFinalsAlert(p, today, language);
      if (finalsAlert) alerts.push(finalsAlert);

      // 4. Unread Notes logic
      if (!isCompletedOrCancelled) {
        const lastReadTimestamp = userProfile.readNotes ? userProfile.readNotes[p.so] : null;
        
        let unreadCount = 0;
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        notes.forEach(note => {
          // createdAt/createdBy, no timestamp/author: esos dos campos no los escribe
          // ningun camino de creacion de notas, asi que `new Date(undefined)` daba
          // Invalid Date y unreadCount era SIEMPRE 0 — esta alerta nunca se disparo.
          const noteDate = new Date(note.createdAt);
          if (isNaN(noteDate)) return;

          // Ignore notes from the current user
          const isMyNote = note.createdBy && (
            note.createdBy.trim().toLowerCase() === myDesignerName ||
            note.createdBy.trim().toLowerCase() === userProfile.email.toLowerCase()
          );

          if (!isMyNote) {
            if (lastReadTimestamp) {
              if (noteDate > new Date(lastReadTimestamp)) {
                unreadCount++;
              }
            } else {
              // If no last read timestamp, only count notes from the last 7 days to avoid spam
              if (noteDate > sevenDaysAgo) {
                unreadCount++;
              }
            }
          }
        });

        if (unreadCount > 0) {
          alerts.push({
            so: p.so,
            type: 'note',
            text: language === 'es'
              ? `SO #${p.so}: ${unreadCount} nota${unreadCount > 1 ? 's' : ''} nueva${unreadCount > 1 ? 's' : ''} en ${shortProjectName(p.name)}`
              : `SO #${p.so}: ${unreadCount} new note${unreadCount > 1 ? 's' : ''} on ${shortProjectName(p.name)}`
          });
        }
      }

      // 5. Notas "Designer" sin resolver — cada día que quedan abiertas le
      // restan puntos al KPI de Fase 2 del diseñador (ver redFlags.ts), así
      // que quien puede gestionarlas (roles de ingeniería) recibe un
      // recordatorio en cada apertura de la app hasta que la resuelva o
      // confirme si el diseñador realmente pidió ese cambio.
      // Apagado junto con el modulo (ver featureFlags.js): sin Designer
      // Performance no hay KPI al que esos dias le resten puntos.
      if (DESIGNER_PERFORMANCE_ENABLED && !isCompletedOrCancelled && canManageDesignerNotes(userProfile)) {
        const unresolvedDesignerNotes = notes.filter(n => {
          const effectiveType = n.noteType || (n.priority ? 'priority' : 'normal');
          return effectiveType === 'designer' && !n.resolvedAt;
        });
        if (unresolvedDesignerNotes.length > 0) {
          const maxDays = Math.max(...unresolvedDesignerNotes.map(n => noteDaysOpen(n, Date.now())));
          const count = unresolvedDesignerNotes.length;
          alerts.push({
            so: p.so,
            type: 'designer_review',
            text: language === 'es'
              ? (count === 1
                ? `SO #${p.so} "${shortProjectName(p.name)}": revisar nota Designer (${maxDays} día${maxDays === 1 ? '' : 's'} abierta) — ¿lo solicitó el diseñador?`
                : `SO #${p.so} "${shortProjectName(p.name)}": ${count} notas Designer sin revisar (hasta ${maxDays} días abiertas)`)
              : (count === 1
                ? `SO #${p.so} "${shortProjectName(p.name)}": review Designer note (open ${maxDays} day${maxDays === 1 ? '' : 's'}) — did the designer request it?`
                : `SO #${p.so} "${shortProjectName(p.name)}": ${count} Designer notes to review (up to ${maxDays} days open)`)
          });
        }
      }
    });

    // Fire and forget readNotes cleanup
    if (hasReadNotesUpdates && currentUser && db) {
      // Small timeout to avoid state loops during render
      setTimeout(() => {
        Object.keys(readNotesUpdates).forEach(so => {
          const refPath = `users/${currentUser.uid}/readNotes/${so}`;
          set(ref(db, refPath), null);
        });
      }, 100);
    }

    // buildTagAlerts necesita el texto de la nota, que no vive en el tag
    // (el tag solo guarda metadata). Se cruza aca con projectNotes.
    const unreadForMeWithPreview = unreadForMe.map(tag => {
      const note = (projectNotes[tag.so] || [])
        .find(n => noteStorageKey(n) === tag.noteId);
      return { ...tag, notePreview: note?.text || '' };
    });
    alerts.push(...buildTagAlerts(unreadForMeWithPreview, projects, language));

    return alerts;
  }, [mergedData, userProfile, projectNotes, currentUser, pendingUsersCount, language, unreadForMe]);

  const renderView = () => {
    // Standalone shareable project detail page (intentionally public/read-only —
    // no auth required, bypasses the gate below)
    const urlParams = new URLSearchParams(window.location.search);
    const projectSoParam = urlParams.get('project');
    if (projectSoParam) {
      if (loading || authLoading) return <ViewSkeleton />;
      return (
        <ProjectDetailView
          data={mergedData}
          projectNotes={projectNotes}
          projectDesigners={projectDesigners}
          overrides={overrides}
          tagsByNote={tagsByNote}
        />
      );
    }

    if (loading || authLoading) return <ViewSkeleton />;
    // useQuery entrega un objeto Error: renderizarlo tal cual hace que React
    // tire "Objects are not valid as a React child" y se caiga toda la vista.
    if (error) return <div className="error-state">Error: {error?.message || String(error)}</div>;

    if (!currentUser) {
      return <LoginView data={data} />;
    }

    if (userProfile?.status !== 'approved' && !isSuperAdminRole(userProfile?.role)) {
      return (
        <div className="loading-state pending-approval-state">
          <h2>{t('common.pendingApprovalTitle')}</h2>
          <p>{t('common.pendingApprovalBody')}</p>
          <button className="btn-secondary" onClick={() => signOut(auth)}>{t('common.signOut')}</button>
        </div>
      );
    }

    // Standalone Logbook / Bitácora editor page — write-capable, so it sits
    // behind the same auth/approval gate as the rest of the app (unlike the
    // read-only ProjectDetailView above).
    const logbookSoParam = urlParams.get('logbook');
    if (logbookSoParam) {
      return <LogbookView so={logbookSoParam} />;
    }

    // Standalone Engineering Checklist page — same access level as Logbook
    // (write-capable, behind the same auth/approval gate).
    const checklistSoParam = urlParams.get('checklist');
    if (checklistSoParam) {
      return <ChecklistView so={checklistSoParam} />;
    }

    const isDesigner = userProfile?.role === 'designer';

    // Redirect designer away from restricted tabs
    const designerTabs = ['pipeline', 'calendar', ...(DESIGNER_PERFORMANCE_ENABLED ? ['designer-performance'] : [])];
    if (isDesigner && !designerTabs.includes(activeTab)) {
      setTimeout(() => setActiveTab('pipeline'), 0);
      return <div className="loading-state"><Loader2 size={20} className="animate-spin" /> Loading...</div>;
    }

    switch (activeTab) {
      case 'dashboard':
        return isDesigner ? null : <DashboardView data={mergedData} weeklyCompleted={weeklyCompleted} projectHistory={projectHistory} />;
      case 'calendar': return <CalendarView data={mergedData} currentUser={currentUser} userProfile={userProfile} unreadByProject={unreadByProject} />;
      case 'my-projects':
        return isDesigner ? null : <MyProjectsView data={mergedData} currentUser={currentUser} userProfile={userProfile} setActiveTab={setActiveTab} setFocusedProjectSo={setFocusedProjectSo} focusedProjectSo={focusedProjectSo} clearFocusedProjectSo={() => setFocusedProjectSo(null)} focusedNoteRef={focusedNoteRef} setFocusedNoteRef={setFocusedNoteRef} clearFocusedNoteRef={() => setFocusedNoteRef(null)} engineerDirectory={engineerDirectory} unreadForMe={unreadForMe} tagsByNote={tagsByNote} markTagRead={markTagRead} />;
      case 'pipeline': return <PipelineView data={mergedData} currentUser={currentUser} userProfile={userProfile} focusedProjectSo={focusedProjectSo} clearFocusedProjectSo={() => setFocusedProjectSo(null)} focusedNoteRef={focusedNoteRef} clearFocusedNoteRef={() => setFocusedNoteRef(null)} engineerDirectory={engineerDirectory} unreadByProject={unreadByProject} tagsByNote={tagsByNote} />;
      case 'bloc':
        return isDesigner ? null : <BlocView key={currentUser?.uid} data={mergedData} currentUser={currentUser} userProfile={userProfile} />;
      case 'jl-check':
        return isDesigner ? null : <JlCheckView key={currentUser?.uid} data={mergedData} currentUser={currentUser} userProfile={userProfile} />;
      case 'materials':
        return isDesigner ? null : <MaterialsView data={mergedData} />;
      case 'quality': 
        if (userProfile?.role === 'administrative') {
          return <DashboardView data={mergedData} weeklyCompleted={weeklyCompleted} projectHistory={projectHistory} />;
        }
        return isDesigner ? null : <DesignQualityView data={mergedData} />;
      case 'designer-performance':
        if (!DESIGNER_PERFORMANCE_ENABLED) {
          return <DashboardView data={mergedData} weeklyCompleted={weeklyCompleted} projectHistory={projectHistory} />;
        }
        return <DesignerPerformanceApp data={mergedData} projectDesigners={projectDesigners} userProfile={userProfile} currentUser={currentUser} masterProjects={masterProjects} />;
      case 'admin':
        return isSuperAdminRole(userProfile?.role) ? <AdminUsersView userProfile={userProfile} data={mergedData} masterProjects={masterProjects} /> : <DashboardView data={mergedData} weeklyCompleted={weeklyCompleted} projectHistory={projectHistory} />;
      case 'ess':
        return isSuperAdminRole(userProfile?.role) ? (
          <Suspense fallback={<div className="loading-state"><Loader2 size={20} className="animate-spin" /> Loading...</div>}>
            <EssView data={mergedData} />
          </Suspense>
        ) : <DashboardView data={mergedData} weeklyCompleted={weeklyCompleted} projectHistory={projectHistory} />;
      default: return <DashboardView data={mergedData} weeklyCompleted={weeklyCompleted} projectHistory={projectHistory} />;
    }
  };

  /* Proyectos propios que llegaron del sheet sin disenador registrado. Toda la
     decision de a quien bloquear vive en pendingDesignerAssignments; aca solo
     se pregunta si la cola tiene algo. Alcanza con `data` en vez de
     `mergedData`: lo unico que hace falta es la columna ENG del sheet. */
  const designerAssignmentQueue = useMemo(
    () => pendingDesignerAssignments({
      userProfile,
      projects: data?.priorityAnalysis,
      projectDesigners,
    }),
    [userProfile, data?.priorityAnalysis, projectDesigners],
  );

  /* Re-lee antes de escribir, igual que el modal "Disenador a Cargo" de
     MyProjectsView: project_designers/{so} tambien se escribe desde Designer
     Perf., y dos personas asignando a la vez se pisarian en silencio. Si otro
     ya lo asigno mientras este gate estaba abierto se respeta ese valor y el
     proyecto sale de la cola igual: no hay nada que corregir. */
  const assignDesigner = async (so, designerName) => {
    if (!db) return { error: 'No database connection.' };
    try {
      const designerRef = ref(db, `project_designers/${so}`);
      const snapshot = await get(designerRef);
      if (snapshot.exists() && String(snapshot.val()).trim()) return {};
      await set(designerRef, designerName);
      return {};
    } catch (err) {
      console.error('No se pudo asignar el disenador:', err);
      return {
        error: language === 'es'
          ? 'No se pudo guardar. Revisá tu conexión e intentá de nuevo.'
          : 'Could not save. Check your connection and try again.',
      };
    }
  };

  const isApproved = userProfile?.status === 'approved';
  const isSuperAdmin = isSuperAdminRole(userProfile?.role);

  return (
    <div className="app-container">
      {showSplash && <IntroSplash onDone={() => setShowSplash(false)} />}
      {(!loading && !authLoading && currentUser && (isApproved || isSuperAdmin)) && (
        <Navbar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          userProfile={userProfile}
          isSuperAdmin={isSuperAdmin}
          pendingUsersCount={pendingUsersCount}
        />
      )}
      <main className={`main-content ${(!currentUser || !(isApproved || isSuperAdmin)) ? 'no-sidebar' : ''}`}>
        <ErrorBoundary>
          {/* El ErrorBoundary queda por fuera a proposito: si falla la
              descarga de un chunk, React la propaga como error de render y
              tiene que atraparla el boundary, no el fallback. */}
          <Suspense fallback={<ViewSkeleton />}>
            {renderView()}
          </Suspense>
        </ErrorBoundary>
      </main>
      {currentUser && (isApproved || isSuperAdmin) && (
        <ProjectChatbot
          projects={mergedData?.priorityAnalysis}
          materialsMatrix={mergedData?.materialsMatrix}
          currentUser={currentUser}
          userProfile={userProfile}
        />
      )}
      <NotificationBubble
        alerts={realAlerts}
        onAlertClick={(alert) => {
          if (alert.type === 'admin_request') {
            setActiveTab('admin');
            return;
          }
          if (alert.type === 'note' && currentUser && db) {
            // Update read timestamp to dismiss the notification
            const refPath = `users/${currentUser.uid}/readNotes/${alert.so}`;
            set(ref(db, refPath), new Date().toISOString());
          }
          if (alert.type === 'tag') {
            // Se marcan TODOS los tags sin leer del proyecto, no solo el mas
            // reciente: la alerta esta agrupada por proyecto (ver tagAlerts.js)
            // y dice "(N tags sin leer)". Marcando uno solo, la alerta volveria
            // a aparecer con N-1 y habria que repetir el click N veces.
            (alert.tagIds || [alert.tagId]).forEach(tagId => markTagRead(alert.so, tagId));
            setFocusedProjectSo(alert.so);
            setFocusedNoteRef({ so: alert.so, noteId: alert.noteId });
            setActiveTab(tagAlertDestination(alert, mergedData?.priorityAnalysis || [], userProfile));
            return;
          }
          setFocusedProjectSo(alert.so);
          // Las notas Designer se resuelven desde My Projects (ahi estan los
          // controles para marcarlas resueltas y cambiarles el tipo); Pipeline
          // solo las muestra. Las demas alertas siguen yendo a Pipeline.
          setActiveTab(alert.type === 'designer_review' ? 'my-projects' : 'pipeline');
        }}
      />
      {/* Ultimo hijo a proposito: gate bloqueante por encima de todo, incluidos
          el FAB del chat y la campana. Solo se monta con la sesion ya resuelta
          y con permiso para operar, para no pisar al gate de aprobacion de
          cuenta. Mismo criterio que el Navbar: (isApproved || isSuperAdmin),
          porque el super admin entra sin pasar por la aprobacion, y con solo
          isApproved este gate no se le mostraba nunca. */}
      {!loading && !authLoading && currentUser && (isApproved || isSuperAdmin) && designerAssignmentQueue.length > 0 && (
        <AssignDesignerGate
          pending={designerAssignmentQueue}
          onAssign={assignDesigner}
          onSignOut={() => signOut(auth)}
        />
      )}
    </div>
  )
}

export default App
