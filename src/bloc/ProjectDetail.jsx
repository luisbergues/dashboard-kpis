// Un proyecto abierto: datos de la Sheet (solo lectura), hitos y apuntes.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';
import Proposals from './ActionCard';
import { askMilestones, createAiBox, useAiBox } from './blocAi';
import { orderMilestones, progress } from './blocModel';
import { AddForm } from './controls';
import MilestoneItem from './MilestoneItem';
import Progress from './Progress';
import { useDraftAutosave } from './useAutosave';
import { formatDisplayDate } from '../utils/dateFormat';
import { useLanguage } from '../utils/LanguageContext';

export default function ProjectDetail({ project, store, onBack, actions, readOnly, drafts }) {
  const { t, language } = useLanguage();
  const backRef = useRef(null);
  useEffect(() => { backRef.current?.focus(); }, []);
  // Las sugerencias duran lo que el proyecto esté abierto.
  const [box] = useState(createAiBox);
  const ai = useAiBox(box, (_, id) => project.milestones.some((m) => m.id === id));
  const suggestions = ai.get(project.key);

  const notes = useDraftAutosave({
    box: drafts,
    read: () => project.privateNotes,
    save: (_, value) => store.savePrivateNotes(project, value),
  });

  // Acá los hitos van en el orden en que se cargaron; de orderMilestones solo
  // se toma la fecha efectiva de cada uno.
  const byId = new Map(orderMilestones([project], []).map((row) => [row.m.id, row]));
  const data = [
    [t('bloc.field.name'), project.name],
    [t('bloc.field.so'), project.so],
    [t('bloc.field.designer'), project.designer],
    [t('bloc.field.install'), project.install ? formatDisplayDate(project.install, language) : t('bloc.noDate')],
  ];

  const suggest = () => ai.ask(project.key, () => (
    askMilestones({ project, privateNotes: notes.value(project.key), language })
  ));

  return (
    <div className="bloc-detail">
      <div className="bloc-detail-head">
        <button type="button" ref={backRef} className="bloc-icon-btn" onClick={onBack} aria-label={t('bloc.back')} title={t('bloc.back')}>
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <h2>{project.name || project.so}</h2>
        {actions}
      </div>

      <section className="bloc-card">
        <dl className="bloc-data">
          {data.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || '—'}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="bloc-card">
        <h3>{t('bloc.milestones')}</h3>
        <Progress {...progress(project.milestones)} />
        {project.milestones.length > 0 ? (
          <ul className="bloc-list">
            {project.milestones.map((m) => (
              <MilestoneItem key={m.id} row={byId.get(m.id)} store={store} hideProject readOnly={readOnly} />
            ))}
          </ul>
        ) : <p className="bloc-empty">{t('bloc.empty.milestones')}</p>}
        {!readOnly && (
          <AddForm
            label={t('bloc.newMilestone')}
            placeholder={t('bloc.newMilestone')}
            dateLabel={t('bloc.newDue')}
            onAdd={(title, due) => store.addMilestones(project, [{ title, due }])}
          />
        )}
        {!readOnly && (
          <>
            <button type="button" className="btn-secondary bloc-ai-button" disabled={suggestions?.status === 'busy'} onClick={suggest}>
              <Sparkles size={16} aria-hidden="true" /> {t('bloc.ai.suggest')}
            </button>
            <Proposals result={suggestions} box={ai} store={store} project={project} />
          </>
        )}
      </section>

      <section className="bloc-card">
        <h3>{t('bloc.privateNotes')}</h3>
        {readOnly ? (
          <p className="bloc-readonly-notes">{notes.value(project.key) || '—'}</p>
        ) : (
          <textarea
            rows={6}
            className="form-textarea bloc-notes"
            value={notes.value(project.key)}
            onChange={(e) => notes.edit(project.key, e.target.value)}
            onBlur={notes.flush}
            aria-label={t('bloc.privateNotes')}
          />
        )}
      </section>
    </div>
  );
}
