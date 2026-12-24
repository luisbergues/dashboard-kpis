// Los proyectos asignados, por fecha de instalación.
import { useState } from 'react';
import { progress, urgency } from './blocModel';
import ProjectDetail from './ProjectDetail';
import Progress from './Progress';
import { daysUntil, relativeDays } from './format';
import { formatDisplayDate } from '../utils/dateFormat';
import { useLanguage } from '../utils/LanguageContext';

export default function ProjectsTab({ active, store, emptyReason, drafts }) {
  const { t, language } = useLanguage();
  const [openKey, setOpenKey] = useState(null);
  const open = active.find((p) => p.key === openKey);

  if (open) {
    return (
      <ProjectDetail
        key={open.key}
        project={open}
        store={store}
        drafts={drafts}
        onBack={() => setOpenKey(null)}
        actions={(
          <button
            type="button"
            className="btn-primary"
            onClick={() => { setOpenKey(null); store.setDelivered(open, true); }}
          >
            {t('bloc.markDelivered')}
          </button>
        )}
      />
    );
  }

  if (active.length === 0) return <p className="bloc-empty">{t(`bloc.empty.${emptyReason}`)}</p>;

  return (
    <ul className="bloc-grid">
      {active.map((p) => {
        const days = daysUntil(p.install);
        return (
          <li key={p.key}>
            <button type="button" className="bloc-card bloc-project" onClick={() => setOpenKey(p.key)}>
              <span className="bloc-project-name">{p.name || p.so}</span>
              <span className="bloc-meta">SO {p.so}{p.designer ? ` · ${p.designer}` : ''}</span>
              <span className="bloc-meta">
                {t('bloc.field.install')}: {p.install ? formatDisplayDate(p.install, language) : t('bloc.noDate')}
                {days !== null && <span className={`bloc-badge bloc-urg-${urgency(days)}`}>{relativeDays(days, t)}</span>}
              </span>
              <Progress {...progress(p.milestones)} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
