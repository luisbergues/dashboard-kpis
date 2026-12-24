// Notas rápidas: lista a un lado y editor con guardado automático.
import { useContext, useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { DeleteButton } from './controls';
import { LostAddContext } from './lostAdd';
import { createNoteMemory } from './noteMemory';
import { useDraftAutosave } from './useAutosave';
import { useLanguage } from '../utils/LanguageContext';

const content = (note) => note && { title: String(note.title ?? ''), body: String(note.body ?? '') };

function Editor({ note, focusTitle, onChange, onDelete }) {
  const { t } = useLanguage();
  const titleRef = useRef(null);
  useEffect(() => { if (focusTitle) titleRef.current?.focus(); }, [focusTitle]);

  return (
    <div className="bloc-card bloc-note-editor">
      <div className="bloc-note-head">
        <input
          ref={titleRef}
          className="form-input"
          value={note.title}
          onChange={(e) => onChange({ ...note, title: e.target.value })}
          aria-label={t('bloc.noteTitle')}
          placeholder={t('bloc.noteTitle')}
        />
        <DeleteButton label={t('bloc.deleteNote')} onDelete={onDelete} />
      </div>
      <textarea
        className="form-textarea bloc-notes"
        rows={14}
        value={note.body}
        onChange={(e) => onChange({ ...note, body: e.target.value })}
        aria-label={t('bloc.noteBody')}
        placeholder={t('bloc.noteBody')}
      />
    </div>
  );
}

export default function NotesTab({ notes, store, memory }) {
  const { t } = useLanguage();
  const [own] = useState(createNoteMemory);
  const kept = memory ?? own;
  const [selected, setSelected] = useState(kept.selected);
  const [created, setCreated] = useState(null);
  const newRef = useRef(null);
  const reportLost = useContext(LostAddContext);
  const draft = useDraftAutosave({
    box: kept.drafts,
    read: (id) => content(notes[id]),
    save: (id, value) => store.saveNote(id, value),
  });

  const select = (id) => {
    draft.flush();
    kept.select(id);
    setSelected(id);
    setCreated(null);
  };

  // Sin esperar `saved`: sin conexión no resuelve nunca. Si falla, avisa el
  // store, y acá se muestra lo escrito en una nota que ya no va a existir.
  const add = () => {
    const { id, saved } = store.createNote();
    select(id);
    setCreated(id);
    saved.then((ok) => ok !== false, () => false).then((ok) => {
      if (ok) return;
      const text = content(kept.drafts.get(id));
      draft.cancel(id);
      kept.drafts.discard(id);
      const lost = [text?.title, text?.body].filter((part) => part?.trim()).join(' — ');
      if (lost) reportLost(lost);
    });
  };

  // El reloj se corta antes de borrar; el borrador se suelta recién confirmado,
  // para no perder lo último escrito si el borrado se rechaza.
  const remove = (id) => {
    draft.cancel(id);
    select(null);
    store.removeNote(id).then((ok) => { if (ok !== false) kept.drafts.discard(id); }, () => {});
    newRef.current?.focus();
  };

  const list = Object.entries(notes)
    .sort(([, a], [, b]) => (b.updated || 0) - (a.updated || 0));
  const open = notes[selected] ? draft.value(selected) : null;

  return (
    <>
      <button type="button" ref={newRef} className="btn-primary bloc-note-new" onClick={add}>
        <Plus size={16} aria-hidden="true" /> {t('bloc.newNote')}
      </button>
      {list.length === 0 ? <p className="bloc-empty">{t('bloc.empty.notes')}</p> : (
        <div className="bloc-note-layout">
          <ul className="bloc-list bloc-note-list" aria-label={t('bloc.notesList')}>
            {list.map(([id]) => {
              const note = draft.value(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    className="bloc-note-item"
                    aria-current={id === selected ? 'true' : undefined}
                    onClick={() => select(id)}
                  >
                    <strong>{note.title.trim() || t('bloc.untitled')}</strong>
                    <span>{note.body}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {open ? (
            // La key reinicia el botón de borrar armado al cambiar de nota.
            <Editor
              key={selected}
              note={open}
              focusTitle={created === selected}
              onChange={(value) => draft.edit(selected, value)}
              onDelete={() => remove(selected)}
            />
          ) : <p className="bloc-empty">{t('bloc.empty.noteSelected')}</p>}
        </div>
      )}
    </>
  );
}
