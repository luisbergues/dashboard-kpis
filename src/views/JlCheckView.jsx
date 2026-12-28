// JL Check: herramientas de ingeniería traídas de JL Engineering Check.
import { useEffect, useMemo, useState } from 'react';
import { Tabs } from '../bloc/controls';
import GeneratorTool from '../jlcheck/GeneratorTool';
import NoBoreTool from '../jlcheck/NoBoreTool';
import { projectOptions } from '../jlcheck/projectOptions';
import { GENERATORS, loadTemplate } from '../jlcheck/templateFrame';
import { createToolStore } from '../jlcheck/toolStore';
import { useLanguage } from '../utils/LanguageContext';
import './BlocView.css';
import './JlCheckView.css';

const TOOLS = [{ id: 'ess', label: 'ESS' }, { id: 'ip', label: 'IP' }, { id: 'nobore', label: 'No-Bore' }];
const LAST_TOOL = 'jlcheck_tool';

// Espera la plantilla y lo que quedó a medio hacer antes de mostrar la herramienta.
function Tool({ kind, store, projects }) {
  const { t } = useLanguage();
  const [loaded, setLoaded] = useState(null);

  useEffect(() => {
    let live = true;
    Promise.all([store.getWork(kind), GENERATORS[kind] ? loadTemplate(kind) : null])
      .then(([work, template]) => { if (live) setLoaded({ work, template }); })
      .catch(() => { if (live) setLoaded({ error: true }); });
    return () => { live = false; };
  }, [kind, store]);

  if (!loaded) return <div className="loading-state" role="status">{t('common.loading')}</div>;
  if (loaded.error) return <div className="error-state" role="alert">{t('jlCheck.loadError')}</div>;
  if (kind === 'nobore') return <NoBoreTool work={loaded.work} store={store} />;
  return <GeneratorTool kind={kind} work={loaded.work} template={loaded.template} store={store} projects={projects} />;
}

// Va con key={uid}: lo que está en pantalla no puede pasar de un usuario a otro.
export default function JlCheckView({ data, currentUser, userProfile }) {
  const { t } = useLanguage();
  const uid = currentUser?.uid;
  const store = useMemo(() => createToolStore(uid), [uid]);
  const [tool, setTool] = useState(() => {
    const last = localStorage.getItem(LAST_TOOL);
    return TOOLS.some(({ id }) => id === last) ? last : 'ess';
  });
  const projects = useMemo(
    () => projectOptions(data?.priorityAnalysis, userProfile?.designerName),
    [data?.priorityAnalysis, userProfile?.designerName],
  );
  const change = (next) => {
    localStorage.setItem(LAST_TOOL, next);
    setTool(next);
  };

  return (
    <div className="jlc-view">
      <div className="view-header">
        <h1 className="page-title">{t('navbar.jlCheck')}</h1>
        <p className="view-subtitle text-muted">{t('jlCheck.subtitle')}</p>
      </div>
      <Tabs label={t('navbar.jlCheck')} tabs={TOOLS} current={tool} onChange={change}>
        <Tool key={tool} kind={tool} store={store} projects={projects} />
      </Tabs>
    </div>
  );
}
