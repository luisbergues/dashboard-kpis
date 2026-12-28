// Mi Bloc: la ventana privada de cada usuario. Lo que hay acá no viaja a
// ninguna otra vista.
import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import ArchiveTab from '../bloc/ArchiveTab';
import NotesTab from '../bloc/NotesTab';
import PrioritiesTab from '../bloc/PrioritiesTab';
import ProjectsTab from '../bloc/ProjectsTab';
import { buildBlocProjects, normalizeMilestones, orderMilestones } from '../bloc/blocModel';
import { Notice, Tabs } from '../bloc/controls';
import { fill } from '../bloc/format';
import { LostAddContext } from '../bloc/lostAdd';
import { createNoteMemory } from '../bloc/noteMemory';
import { trackWrite, useWriteStatus } from '../bloc/pendingWrites';
import { createSaveGuard } from '../bloc/saveGuard';
import { createDraftBox } from '../bloc/useAutosave';
import { useUnloadHold } from '../bloc/unloadGuard';
import { useBloc } from '../bloc/useBloc';
import { useLanguage } from '../utils/LanguageContext';
import './BlocView.css';

const TABS = { priorities: PrioritiesTab, projects: ProjectsTab, notes: NotesTab, archived: ArchiveTab };

// Va con key={uid}: nada de lo que recuerda puede pasar de un usuario a otro.
export default function BlocView({ data, currentUser, userProfile }) {
  const { t } = useLanguage();
  const uid = currentUser?.uid;
  const { bloc, ready, error, offline, store } = useBloc(uid);
  const [tab, setTab] = useState('priorities');
  const [failure, setFailure] = useState(null);
  const [noteMemory] = useState(createNoteMemory);
  // Apuntes privados sin confirmar, por project.key: sobreviven a salir del proyecto.
  const [privateDrafts] = useState(createDraftBox);
  const [guard] = useState(() => createSaveGuard(setFailure, (write) => trackWrite(uid, write)));
  // Layout effect: corre antes que las limpiezas de los campos que se desmontan
  // en este mismo render.
  useLayoutEffect(() => { guard.seen(bloc); }, [guard, bloc]);
  const safeStore = useMemo(() => store && guard.wrap(store), [guard, store]);

  // Lo escrito sin confirmar retiene el cierre de la página. El borrador de una
  // nota que ya no existe no cuenta: no tiene dónde guardarse.
  const drafting = useSyncExternalStore(noteMemory.drafts.subscribe, () => (
    noteMemory.drafts.ids().some((id) => bloc.notes[id])
  ));
  const draftingPrivate = useSyncExternalStore(privateDrafts.subscribe, () => privateDrafts.ids().length > 0);
  useUnloadHold(drafting || draftingPrivate);

  const writing = useWriteStatus(uid);
  const unsaved = writing === 'slow' || (writing === 'pending' && offline);

  const { active, archived } = useMemo(() => buildBlocProjects({
    priorityAnalysis: data?.priorityAnalysis,
    bloc,
    designerName: userProfile?.designerName,
  }), [data?.priorityAnalysis, bloc, userProfile?.designerName]);
  // Sin memo: "hoy" tiene que ser el de cada render, no el del último snapshot.
  const rows = orderMilestones(active, normalizeMilestones(bloc.loose));

  const header = (
    <div className="view-header">
      <h1 className="page-title">{t('navbar.bloc')}</h1>
      <p className="view-subtitle text-muted">{t('bloc.subtitle')}</p>
    </div>
  );

  // Ni cargando ni con error se muestra el bloc vacío: parecería que no hay tareas.
  if (error) {
    return <div className="bloc-view">{header}<div className="error-state" role="alert">{t('bloc.loadError')}</div></div>;
  }
  if (!ready || !safeStore) {
    const waiting = [t(offline ? 'bloc.offlineLoading' : 'common.loading'), unsaved && t('bloc.unsaved')].filter(Boolean).join(' ');
    return <div className="bloc-view">{header}<div className="loading-state" role="status">{waiting}</div></div>;
  }

  // Con lo guardado y no con `active`: archivar el proyecto no borra sus hitos.
  const milestoneExists = (key, id) => Boolean(
    (key === 'loose' ? bloc.loose : bloc.projects[key]?.milestones)?.[id],
  );

  const Current = TABS[tab];
  // Por qué no habría proyectos: no es lo mismo no tener que no poder saberlo.
  const emptyReason = (!userProfile?.designerName?.trim() && 'noName')
    || (!data?.priorityAnalysis?.length && 'noSheet')
    || 'projects';
  const counts = {
    priorities: rows.filter((r) => !r.m.done).length,
    projects: active.length,
    notes: Object.keys(bloc.notes).length,
    archived: archived.length,
  };

  return (
    <div className="bloc-view">
      {header}
      {/* Siempre montada: un lector de pantalla anuncia los cambios de una región
          que ya estaba. */}
      <p className={`bloc-status ${unsaved ? 'unsaved' : ''}`} role="status">
        {(unsaved && t('bloc.unsaved')) || (offline && t('bloc.offline'))}
      </p>
      {failure && (
        // La key cambia con cada fallo: el role="alert" se vuelve a anunciar.
        <Notice
          key={failure.count}
          text={[
            t('bloc.saveError'),
            ...Object.values(failure.pending).map(({ kind, name }) => (kind === 'note'
              ? fill(t('bloc.unsavedNote'), { title: name || t('bloc.untitled') })
              : fill(t('bloc.unsavedPrivate'), { name }))),
            ...failure.lost.map((title) => fill(t('bloc.lostAdd'), { title })),
          ].join(' ')}
          onDismiss={() => setFailure(null)}
        />
      )}
      <LostAddContext.Provider value={guard.lost}>
        <Tabs
          label={t('navbar.bloc')}
          tabs={Object.keys(TABS).map((id) => ({ id, label: t(`bloc.tab.${id}`), count: counts[id] }))}
          current={tab}
          onChange={setTab}
        >
          <Current
            active={active}
            archived={archived}
            rows={rows}
            notes={bloc.notes}
            memory={noteMemory}
            milestoneExists={milestoneExists}
            author={userProfile?.designerName?.trim() || ''}
            drafts={privateDrafts}
            store={safeStore}
            emptyReason={emptyReason}
          />
        </Tabs>
      </LostAddContext.Provider>
    </div>
  );
}
