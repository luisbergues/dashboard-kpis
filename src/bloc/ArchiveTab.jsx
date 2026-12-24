// Proyectos que ya no cuentan para las prioridades, con el motivo.
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { progress } from './blocModel';
import ProjectDetail from './ProjectDetail';
import Progress from './Progress';
import { formatDisplayDate } from '../utils/dateFormat';
import { useLanguage } from '../utils/LanguageContext';

export default function ArchiveTab({ archived, store, drafts }) {
  const { t, language } = useLanguage();
  const [openKey, setOpenKey] = useState(null);
  const open = archived.find((p) => p.key === openKey);

  const reason = (p) => (
    <span className="bloc-badge">
      {t(`bloc.reason.${p.archivedReason}`)}
      {p.archivedReason === 'delivered' && p.deliveredAt ? ` · ${formatDisplayDate(p.deliveredAt, language)}` : ''}
    </span>
  );

  // Solo lo entregado desde acá se puede deshacer: lo demás lo decide la Sheet.
  const restore = (p) => p.archivedReason === 'delivered' && (
    <button type="button" className="btn-secondary btn-sm bloc-restore" onClick={() => { setOpenKey(null); store.setDelivered(p, false); }}>
      <RotateCcw size={14} aria-hidden="true" /> {t('bloc.restore')}
    </button>
  );

  if (open) {
    return (
      <ProjectDetail
        key={open.key}
        project={open}
        store={store}
        drafts={drafts}
        readOnly
        onBack={() => setOpenKey(null)}
        actions={<>{reason(open)}{restore(open)}</>}
      />
    );
  }

  if (archived.length === 0) return <p className="bloc-empty">{t('bloc.empty.archived')}</p>;

  return (
    <ul className="bloc-grid">
      {archived.map((p) => (
        <li key={p.key} className="bloc-archived">
          <button type="button" className="bloc-card bloc-project" onClick={() => setOpenKey(p.key)}>
            <span className="bloc-project-name">{p.name || p.so}</span>
            <span className="bloc-meta">SO {p.so}</span>
            <span className="bloc-meta">
              {t('bloc.field.install')}: {p.install ? formatDisplayDate(p.install, language) : t('bloc.noDate')}
            </span>
            {reason(p)}
            <Progress {...progress(p.milestones)} />
          </button>
          {restore(p)}
        </li>
      ))}
    </ul>
  );
}
