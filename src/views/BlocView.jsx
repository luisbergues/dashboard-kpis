// Mi Bloc: la ventana privada de cada usuario. Lo que hay acá no viaja a
// ninguna otra vista.
import { useLayoutEffect, useMemo, useState } from 'react';
import ArchiveTab from '../bloc/ArchiveTab';
import NotesTab from '../bloc/NotesTab';
import PrioritiesTab from '../bloc/PrioritiesTab';
import ProjectsTab from '../bloc/ProjectsTab';
import { buildBlocProjects, normalizeMilestones, orderMilestones } from '../bloc/blocModel';
import { Notice, Tabs } from '../bloc/controls';
import { fill } from '../bloc/format';
import { LostAddContext } from '../bloc/lostAdd';
import { createNoteMemory } from '../bloc/noteMemory';
import { createSaveGuard } from '../bloc/saveGuard';
import { createDraftBox } from '../bloc/useAutosave';
import { useBloc } from '../bloc/useBloc';
import { useLanguage } from '../utils/LanguageContext';
import './BlocView.css';

const TABS = { priorities: PrioritiesTab, projects: ProjectsTab, notes: NotesTab, archived: ArchiveTab };

export default function BlocView({ data, currentUser, userProfile }) {
  const { t } = useLanguage();
  const { bloc, ready, error, store } = useBloc(currentUser?.uid);
  const [tab, setTab] = useState('priorities');
  const [failure, setFailure] = useState(null);
  const [noteMemory] = useState(createNoteMemory);
  // Apuntes privados sin confirmar, por project.key: sobreviven a salir del proyecto.
  const [privateDrafts] = useState(createDraftBox);
  const [guard] = useState(() => createSaveGuard(setFailure));
  // Layout effect: corre antes que las limpiezas de los campos que se desmontan
  // en este mismo render.
  useLayoutEffect(() => { guard.seen(bloc); }, [guard, bloc]);
  const safeStore = useMemo(() => store && guard.wrap(store), [guard, store]);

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
    return <div className="bloc-view">{header}<div className="loading-state" role="status">{t('common.loading')}</div></div>;
  }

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
      {failure && (
        // La key cambia con cada fallo: el role="alert" se vuelve a anunciar.
        <Notice
          key={failure.count}
          text={[t('bloc.saveError'), ...failure.lost.map((title) => fill(t('bloc.lostAdd'), { title }))].join(' ')}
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
            drafts={privateDrafts}
            store={safeStore}
            emptyReason={emptyReason}
          />
        </Tabs>
      </LostAddContext.Provider>
    </div>
  );
}
