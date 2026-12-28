// Piezas chicas compartidas por las pestañas de Mi Bloc.
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { LostAddContext } from './lostAdd';
import { useUnloadHold } from './unloadGuard';
import { useLanguage } from '../utils/LanguageContext';

const worthSaving = (draft, value, allowEmpty) => {
  const next = draft?.trim();
  return draft !== null && next !== value && Boolean(next || allowEmpty);
};

// Guarda el borrador si hay algo que guardar. Se puede llamar dos veces: la
// segunda ya no encuentra borrador.
function flush(box) {
  const { draft, node, value, onSave, allowEmpty } = box;
  box.draft = null;
  // Una fecha a medio borrar informa '' y borraría la guardada.
  if (node?.validity?.badInput) return;
  if (worthSaving(draft, value, allowEmpty)) onSave(draft.trim());
}

/**
 * Campo que guarda al salir, con Enter o al desaparecer de la pantalla (React no
 * emite blur cuando saca del DOM el elemento con foco, p. ej. si un refresco
 * archiva el proyecto). Mientras hay algo escrito sin guardar manda el
 * borrador: un snapshot que llegue en el medio no lo pisa. Escape vuelve al
 * valor guardado. Un campo en blanco no se guarda (salvo `allowEmpty`, para
 * fechas).
 */
export function InlineField({ value, onSave, allowEmpty, ...props }) {
  const [draft, setDraft] = useState(null);
  // Copia de lo último renderizado, para poder guardar ya desmontado.
  const latest = useRef({ draft: null });
  useUnloadHold(worthSaving(draft, value, allowEmpty));

  useLayoutEffect(() => {
    Object.assign(latest.current, { value, onSave, allowEmpty });
  });
  useEffect(() => {
    const box = latest.current;
    return () => flush(box);
  }, []);

  const commit = () => {
    flush(latest.current);
    setDraft(null);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') {
      latest.current.draft = null;
      setDraft(null);
    }
  };

  return (
    <input
      {...props}
      value={draft ?? value}
      onChange={(e) => {
        Object.assign(latest.current, { draft: e.target.value, node: e.target });
        setDraft(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}

// Borrar no se puede deshacer: el primer toque arma el botón por 3 s.
export function DeleteButton({ label, onDelete }) {
  const { t } = useLanguage();
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);

  const name = armed ? t('bloc.confirmDelete') : label;
  return (
    <button
      type="button"
      className={`bloc-icon-btn bloc-delete ${armed ? 'armed' : ''}`}
      aria-label={name}
      title={name}
      onClick={() => (armed ? onDelete() : setArmed(true))}
    >
      {armed ? <span>{t('bloc.confirmDelete')}</span> : <Trash2 size={15} aria-hidden="true" />}
    </button>
  );
}

// El campo se limpia sin esperar al servidor (sin conexión la promesa de RTDB
// no resuelve nunca). Si guardar falla, lo escrito vuelve solo si no se empezó
// otra cosa; si no, el aviso nombra lo que se perdió.
export function AddForm({ label, placeholder, dateLabel, onAdd }) {
  const { t } = useLanguage();
  const reportLost = useContext(LostAddContext);
  const [form, setForm] = useState({ title: '', due: '' });
  // Lo que hay escrito ahora, para leerlo cuando el guardado falle.
  const latest = useRef(form);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const change = (values) => {
    latest.current = { ...latest.current, ...values };
    setForm(latest.current);
  };

  const submit = (e) => {
    e.preventDefault();
    const sent = { title: form.title.trim(), due: form.due };
    if (!sent.title) return;
    change({ title: '', due: '' });
    onAdd(sent.title, sent.due).then((ok) => {
      if (ok !== false) return;
      const { title, due } = latest.current;
      if (mounted.current && !title && !due) change(sent);
      else reportLost(sent.title);
    });
  };

  return (
    <form className={`bloc-add ${dateLabel ? '' : 'no-date'}`} onSubmit={submit}>
      <input
        className="form-input"
        value={form.title}
        onChange={(e) => change({ title: e.target.value })}
        aria-label={label}
        placeholder={placeholder}
      />
      {dateLabel && (
        <input className="form-input" type="date" value={form.due} onChange={(e) => change({ due: e.target.value })} aria-label={dateLabel} />
      )}
      <button type="submit" className="btn-primary">
        <Plus size={16} aria-hidden="true" /> {t('bloc.add')}
      </button>
    </form>
  );
}

// Pestañas con foco itinerante: se recorren con las flechas.
export function Tabs({ label, tabs, current, onChange, className = '', children }) {
  const base = useId();
  const refs = useRef({});

  const onKeyDown = (e) => {
    const i = tabs.findIndex((tab) => tab.id === current);
    const next = {
      ArrowRight: (i + 1) % tabs.length,
      ArrowLeft: (i - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onChange(tabs[next].id);
    refs.current[tabs[next].id]?.focus();
  };

  return (
    <>
      <div className={`bloc-tabs ${className}`} role="tablist" aria-label={label}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            ref={(node) => { refs.current[tab.id] = node; }}
            type="button"
            role="tab"
            id={`${base}-${tab.id}`}
            aria-selected={current === tab.id}
            aria-controls={`${base}-panel`}
            tabIndex={current === tab.id ? 0 : -1}
            className="bloc-tab"
            onClick={() => onChange(tab.id)}
            onKeyDown={onKeyDown}
          >
            {tab.label}
            {tab.count !== undefined && <span className="bloc-count">{tab.count}</span>}
          </button>
        ))}
      </div>
      <div className="bloc-panel" role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-${current}`}>
        {children}
      </div>
    </>
  );
}

export function Notice({ text, onDismiss }) {
  const { t } = useLanguage();
  return (
    <div className="bloc-notice" role="alert">
      <span>{text}</span>
      <button type="button" className="bloc-icon-btn" onClick={onDismiss} aria-label={t('bloc.dismiss')}>
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
