// Todos los hitos pendientes en un solo orden, con las tareas sueltas.
import { useState } from 'react';
import { filterRows, pinPosition } from './blocModel';
import { AddForm, Tabs } from './controls';
import MilestoneItem from './MilestoneItem';
import { fill } from './format';
import { useLanguage } from '../utils/LanguageContext';

const VIEWS = ['pend', 'week', 'late', 'done'];

export default function PrioritiesTab({ active, rows, store }) {
  const { t } = useLanguage();
  const [tab, setTab] = useState('pend');
  const [projectFilter, setProjectFilter] = useState('');
  const [q, setQ] = useState('');
  const [dragId, setDragId] = useState(null);

  // Si el proyecto filtrado se archivó, se vuelve a ver todo.
  const projectKey = projectFilter === 'loose' || active.some((p) => p.key === projectFilter) ? projectFilter : '';
  const list = filterRows(rows, { tab, projectKey, q });
  // Solo con la lista entera a la vista el índice visible es la posición real.
  const canReorder = tab === 'pend' && !projectKey && !q.trim();
  const pinned = rows.filter((r) => !r.m.done && r.m.pos);

  const move = (id, { step, onto }) => {
    const from = rows.findIndex((r) => r.m.id === id);
    if (from < 0) return;
    const to = onto ? rows.findIndex((r) => r.m.id === onto) : from + step;
    store.patchMilestone(rows[from].project, id, { pos: pinPosition(rows, to) });
  };

  // Soltar sobre una fila deja lo arrastrado en su lugar: viniendo de arriba
  // queda después, viniendo de abajo antes.
  const dragFrom = list.findIndex((r) => r.m.id === dragId);
  const dropEdge = (i) => {
    if (dragFrom < 0 || i === dragFrom) return null;
    return i > dragFrom ? 'after' : 'before';
  };

  const tabs = VIEWS.map((view) => ({
    id: view,
    label: t(`bloc.view.${view}`),
    count: filterRows(rows, { tab: view, projectKey: '', q: '' }).length,
  }));

  return (
    <>
      <AddForm
        label={t('bloc.newLoose')}
        placeholder={t('bloc.newLoose')}
        dateLabel={t('bloc.newDue')}
        onAdd={(title, due) => store.addMilestones(null, [{ title, due }])}
      />

      <Tabs label={t('bloc.viewsLabel')} tabs={tabs} current={tab} onChange={setTab} className="sub">
        <div className="bloc-toolbar">
          <select className="form-select" value={projectKey} onChange={(e) => setProjectFilter(e.target.value)} aria-label={t('bloc.filterProject')}>
            <option value="">{t('bloc.allProjects')}</option>
            <option value="loose">{t('bloc.looseTasks')}</option>
            {active.map((p) => <option key={p.key} value={p.key}>{p.name || p.so}</option>)}
          </select>
          <input
            type="search"
            className="form-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('bloc.search')}
            aria-label={t('bloc.search')}
          />
          {canReorder && list.length > 1 && <span className="bloc-hint">{t('bloc.reorderHint')}</span>}
          {pinned.length > 0 && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => store.unpinAll(rows)}>
              {fill(t('bloc.unpinAll'), { n: pinned.length })}
            </button>
          )}
        </div>

        {list.length > 0 ? (
          <ol className="bloc-list">
            {list.map((row, i) => (
              <MilestoneItem
                key={`${row.project?.key ?? 'loose'}/${row.m.id}`}
                row={row}
                store={store}
                onMove={move}
                canReorder={canReorder}
                onDrag={setDragId}
                dropEdge={dropEdge(i)}
                isFirst={i === 0}
                isLast={i === list.length - 1}
              />
            ))}
          </ol>
        ) : (
          <p className="bloc-empty">{projectKey || q.trim() ? t('bloc.empty.filtered') : t(`bloc.empty.${tab}`)}</p>
        )}
      </Tabs>
    </>
  );
}
