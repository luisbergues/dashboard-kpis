// Un hito (de proyecto o tarea suelta) con sus subtareas.
import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, ListChecks, Pin, X } from 'lucide-react';
import { urgency } from './blocModel';
import { AddForm, DeleteButton, InlineField } from './controls';
import { relativeDays } from './format';
import { formatDisplayDate } from '../utils/dateFormat';
import { useLanguage } from '../utils/LanguageContext';

const DRAG_TYPE = 'application/x-bloc-milestone';

/**
 * `onMove(id, { step })` (flechas) u `onMove(id, { onto })` (arrastre): la lista
 * completa la conoce el padre.
 */
export default function MilestoneItem({ row, store, onMove, canReorder, isFirst, isLast, hideProject, readOnly, onDrag, dropEdge }) {
  const { t, language } = useLanguage();
  const { m, project, eff, days, inherited } = row;
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const itemRef = useRef(null);
  const moved = useRef(null);
  const subs = m.subs || [];
  const doneSubs = subs.filter((s) => s.done).length;

  // Reordenar mueve el nodo en el DOM y el navegador suelta el foco: se lo
  // devuelve a la flecha que se usó.
  useLayoutEffect(() => {
    if (moved.current && document.activeElement === document.body) moved.current.focus();
    moved.current = null;
  });

  const patch = (values) => store.patchMilestone(project, m.id, values);

  const arrow = (step, disabled, Icon, label) => (
    <button
      type="button"
      className="bloc-arrow"
      aria-label={`${label}: ${m.title}`}
      // aria-disabled y no disabled: al llegar al extremo el foco se queda.
      aria-disabled={disabled}
      onClick={(e) => {
        if (disabled) return;
        moved.current = e.currentTarget;
        onMove(m.id, { step });
      }}
    >
      <Icon size={14} aria-hidden="true" />
    </button>
  );

  const dragProps = canReorder ? {
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      setOver(true);
    },
    // dragleave también salta al pasar entre hijos de la misma fila.
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => {
      setOver(false);
      const id = e.dataTransfer.getData(DRAG_TYPE);
      if (!id) return;
      e.preventDefault();
      if (id !== m.id) onMove(id, { onto: m.id });
    },
  } : {};

  return (
    <li ref={itemRef} className={`bloc-row ${m.done ? 'done' : ''} ${m.pos ? 'pinned' : ''} ${over && dropEdge ? `drop-${dropEdge}` : ''}`} {...dragProps}>
      {canReorder && (
        <div className="bloc-grip">
          {arrow(-1, isFirst, ArrowUp, t('bloc.moveUp'))}
          {/* Solo la manija arrastra: con toda la fila no se podría seleccionar texto. */}
          <span
            className="bloc-handle"
            aria-hidden="true"
            draggable="true"
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_TYPE, m.id);
              e.dataTransfer.setDragImage?.(itemRef.current, 0, 0);
              onDrag?.(m.id);
            }}
            onDragEnd={() => onDrag?.(null)}
          >
            <GripVertical size={14} />
          </span>
          {arrow(1, isLast, ArrowDown, t('bloc.moveDown'))}
        </div>
      )}

      <input
        type="checkbox"
        className="bloc-check"
        checked={m.done}
        disabled={readOnly}
        onChange={(e) => patch({ done: e.target.checked })}
        aria-label={`${t('bloc.done')}: ${m.title}`}
      />

      <div className="bloc-body">
        {readOnly ? <span className="bloc-title">{m.title}</span> : (
          <InlineField
            className="bloc-inline bloc-title"
            value={m.title}
            onSave={(title) => patch({ title })}
            aria-label={t('bloc.milestoneTitle')}
          />
        )}
        <div className="bloc-meta">
          {!hideProject && <span className="bloc-badge">{project ? project.name || project.so : t('bloc.looseTask')}</span>}
          {!m.done && days !== null && (
            <span className={`bloc-badge bloc-urg-${urgency(days)}`}>{relativeDays(days, t)}</span>
          )}
          <span>
            {eff ? formatDisplayDate(eff, language) : t('bloc.noDate')}
            {inherited ? ` (${t('bloc.fromInstall')})` : ''}
          </span>
          {!readOnly && (
            <InlineField
              type="date"
              className="bloc-inline bloc-due"
              value={m.due}
              allowEmpty
              onSave={(due) => patch({ due })}
              aria-label={t('bloc.dueDate')}
            />
          )}
          {Boolean(m.pos) && !readOnly && (
            <span className="bloc-badge bloc-pin">
              <Pin size={11} aria-hidden="true" /> {t('bloc.pinned')}
              <button type="button" onClick={() => patch({ pos: null })} aria-label={`${t('bloc.unpin')}: ${m.title}`} title={t('bloc.unpin')}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          )}
          {(!readOnly || subs.length > 0) && (
            <button type="button" className="bloc-badge bloc-subs-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
              <ListChecks size={12} aria-hidden="true" /> {t('bloc.subtasks')}
              {subs.length > 0 && ` ${doneSubs}/${subs.length}`}
            </button>
          )}
        </div>
      </div>

      {!readOnly && (
        <DeleteButton label={`${t('bloc.delete')}: ${m.title}`} onDelete={() => store.removeMilestone(project, m.id)} />
      )}

      {open && (
        <div className="bloc-subs">
          {subs.length > 0 && (
            <ul>
              {subs.map((sub) => (
                <li key={sub.id} className={sub.done ? 'done' : ''}>
                  <input
                    type="checkbox"
                    className="bloc-check"
                    checked={sub.done}
                    disabled={readOnly}
                    onChange={(e) => store.patchSub(project, m.id, sub.id, { done: e.target.checked })}
                    aria-label={`${t('bloc.done')}: ${sub.title}`}
                  />
                  {readOnly ? <span className="bloc-title">{sub.title}</span> : (
                    <>
                      <InlineField
                        className="bloc-inline bloc-title"
                        value={sub.title}
                        onSave={(title) => store.patchSub(project, m.id, sub.id, { title })}
                        aria-label={t('bloc.subtaskTitle')}
                      />
                      <DeleteButton label={`${t('bloc.delete')}: ${sub.title}`} onDelete={() => store.removeSub(project, m.id, sub.id)} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!readOnly && (
            <AddForm
              label={t('bloc.newSubtask')}
              placeholder={t('bloc.newSubtask')}
              onAdd={(title) => store.addSub(project, m.id, title)}
            />
          )}
        </div>
      )}
    </li>
  );
}
