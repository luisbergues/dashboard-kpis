// Avances con nombre (ESS, IP, No-Bore): guardar, abrir y borrar.
import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Save, Trash2 } from 'lucide-react';
import { fill } from '../bloc/format';
import { useLanguage } from '../utils/LanguageContext';

/**
 * `getData()` es lo que se guarda. `onOpen(draft)` lo vuelve a abrir y devuelve
 * false si la persona se arrepintió. El nombre lo tiene la herramienta: al abrir
 * un avance queda puesto, y "Guardar" lo reemplaza.
 */
export default function DraftsBar({ kind, label, store, name, setName, getData, onOpen, onSaved }) {
  const { t, language } = useLanguage();
  const [drafts, setDrafts] = useState([]);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(null);
  const wrap = useRef(null);

  useEffect(() => {
    let live = true;
    store.listDrafts(kind).then((list) => { if (live) setDrafts(list); });
    return () => { live = false; };
  }, [store, kind]);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const escape = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const refresh = async () => setDrafts(await store.listDrafts(kind));

  const save = async (e) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) { setMessage({ bad: true, text: t('jlCheck.drafts.needName') }); return; }
    const exists = drafts.some((d) => d.name.toLowerCase() === clean.toLowerCase());
    if (exists && !window.confirm(fill(t('jlCheck.drafts.replace'), { label, name: clean }))) return;
    if (!(await store.saveDraft(kind, clean, getData()))) {
      setMessage({ bad: true, text: t('jlCheck.storageError') });
      return;
    }
    setMessage({ text: fill(t('jlCheck.drafts.saved'), { name: clean }) });
    onSaved?.();
    refresh();
  };

  const pick = (draft) => {
    if (onOpen(draft) === false) return;
    setOpen(false);
    setMessage(null);
  };

  const remove = async (draft) => {
    if (!window.confirm(fill(t('jlCheck.drafts.confirmDelete'), { name: draft.name }))) return;
    await store.deleteDraft(kind, draft.name);
    refresh();
  };

  const when = (ms) => new Date(ms).toLocaleString(language === 'es' ? 'es-AR' : 'en-US', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });

  return (
    <div className="jlc-drafts" ref={wrap}>
      <form className="jlc-drafts-form" onSubmit={save}>
        <input
          className="form-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('jlCheck.drafts.placeholder')}
          aria-label={fill(t('jlCheck.drafts.name'), { label })}
        />
        <button type="submit" className="btn-primary btn-sm"><Save size={15} aria-hidden="true" /> {t('jlCheck.drafts.save')}</button>
      </form>
      <button type="button" className="btn-secondary btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        <FolderOpen size={15} aria-hidden="true" /> {t('jlCheck.drafts.list')} <span className="bloc-count">{drafts.length}</span>
      </button>
      <span className={`jlc-message ${message?.bad ? 'bad' : ''}`} role="status">{message?.text}</span>
      {open && (
        <div className="jlc-pop">
          {drafts.length === 0 ? <p className="text-muted">{t('jlCheck.drafts.empty')}</p> : (
            <ul>
              {drafts.map((d) => (
                <li key={d.name}>
                  <button type="button" className="jlc-pop-open" onClick={() => pick(d)}>
                    <strong>{d.name}</strong>
                    <span className="text-muted">{when(d.savedAt)}</span>
                  </button>
                  <button type="button" className="bloc-icon-btn" aria-label={fill(t('jlCheck.drafts.delete'), { name: d.name })} onClick={() => remove(d)}>
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
