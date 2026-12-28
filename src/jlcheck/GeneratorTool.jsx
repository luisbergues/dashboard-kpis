// Generadores de ESS e IP: la plantilla de ingeniería tal cual, en una hoja aislada.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, FilePlus2, Printer, Upload } from 'lucide-react';
import DraftsBar from './DraftsBar';
import { jobName, projectFill } from './projectOptions';
import { GENERATORS, SANDBOX, isTemplate, withBridge } from './templateFrame';
import { fill } from '../bloc/format';
import { useUnloadHold } from '../bloc/unloadGuard';
import { useLanguage } from '../utils/LanguageContext';

// `template` y `work` llegan ya leídos (ver JlCheckView): la hoja nunca aparece en
// blanco para cambiar después por lo recuperado.
export default function GeneratorTool({ kind, template, work, store, projects }) {
  const { t } = useLanguage();
  const { label, field, minWidth } = GENERATORS[kind];
  // Lo que se cargó en la hoja. El id cambia en cada apertura para remontarla.
  const [source, setSource] = useState({ id: 0, html: work?.html || template });
  const [name, setNameState] = useState(work?.name || '');
  // Con cambios que no están ni descargados ni guardados con nombre.
  const [unsaved, setUnsaved] = useState(Boolean(work?.unsaved));
  const [message, setMessage] = useState(work ? { text: t('jlCheck.recovered') } : null);
  const [storageFailed, setStorageFailed] = useState(false);
  const frame = useRef(null);
  const picker = useRef(null);
  // Copia siempre al día de la hoja y de lo que la acompaña, para guardar sin esperar un render.
  const current = useRef({ html: work?.html || template, name: work?.name || '', unsaved: Boolean(work?.unsaved) });
  // Lo escrito se guarda solo. Únicamente si eso falla hay algo que perder al cerrar.
  useUnloadHold(storageFailed && unsaved);

  const persist = async (changes) => {
    Object.assign(current.current, changes);
    if ('unsaved' in changes) setUnsaved(changes.unsaved);
    setStorageFailed(!(await store.saveWork(kind, { ...current.current })));
  };

  const setName = (next) => {
    setNameState(next);
    // Una hoja en blanco no se guarda solo por ponerle nombre.
    if (current.current.html === template) current.current.name = next;
    else persist({ name: next });
  };

  const onMessage = (event) => {
    // Solo la hoja que está en pantalla: cualquier página puede mandar mensajes.
    if (!frame.current || event.source !== frame.current.contentWindow) return;
    const { type, html, ok } = event.data || {};
    if (type === 'change' && typeof html === 'string') {
      setMessage(null);
      persist({ html, unsaved: true });
    }
    if (type === 'downloaded') persist({ unsaved: false });
    if (type === 'filled' && !ok) setMessage({ text: t('jlCheck.project.alreadyNamed') });
  };
  const handler = useRef(onMessage);
  useEffect(() => { handler.current = onMessage; });
  useEffect(() => {
    const listen = (event) => handler.current(event);
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  const tell = (data) => frame.current?.contentWindow?.postMessage(data, '*');
  const confirmLose = () => !current.current.unsaved || window.confirm(fill(t('jlCheck.confirmLose'), { label }));

  const show = (html, nextName) => {
    setSource((s) => ({ id: s.id + 1, html }));
    setNameState(nextName);
    setMessage(null);
    setUnsaved(false);
    current.current = { html, name: nextName, unsaved: false };
  };

  const startNew = () => {
    if (!confirmLose()) return;
    show(template, '');
    store.clearWork(kind);
  };

  const openHtml = (html, nextName) => {
    show(html, nextName);
    persist({});
  };

  const openDraft = (draft) => {
    if (!confirmLose()) return false;
    openHtml(draft.data, draft.name);
    return true;
  };

  const openFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const html = await file.text();
    if (!isTemplate(kind, html)) {
      setMessage({ bad: true, text: fill(t('jlCheck.wrongFile'), { label }) });
      return;
    }
    if (confirmLose()) openHtml(html, file.name.replace(/\.html?$/i, ''));
  };

  const useProject = (e) => {
    const option = [...projects.mine, ...projects.others].find((p) => p.so === e.target.value);
    if (!option) return;
    tell({ type: 'fill', id: field, value: projectFill(kind, option) });
    if (!name.trim()) setName(jobName(option));
  };

  // La pestaña nueva también va aislada: un documento abierto directo tendría el origen de la app.
  const openAside = () => {
    const tab = window.open('', '_blank');
    if (!tab) return;
    tab.opener = null;
    tab.document.title = name || label;
    tab.document.body.style.margin = '0';
    const sheet = tab.document.createElement('iframe');
    sheet.setAttribute('sandbox', SANDBOX);
    sheet.style.cssText = 'border:0;width:100vw;height:100vh;display:block';
    sheet.srcdoc = current.current.html;
    tab.document.body.appendChild(sheet);
  };

  const srcDoc = useMemo(() => withBridge(source.html), [source]);
  const group = (key, list) => list.length > 0 && (
    <optgroup label={t(`jlCheck.project.${key}`)}>
      {list.map((p) => <option key={p.so} value={p.so}>{p.name ? `${p.name} · ${p.so}` : p.so}</option>)}
    </optgroup>
  );

  return (
    <div className="jlc-generator">
      <DraftsBar
        kind={kind}
        label={label}
        store={store}
        name={name}
        setName={setName}
        getData={() => current.current.html}
        onOpen={openDraft}
        onSaved={() => persist({ unsaved: false })}
      />
      <div className="jlc-bar">
        <select className="form-select jlc-project" value="" onChange={useProject} aria-label={t('jlCheck.project.pick')}>
          <option value="">{t('jlCheck.project.pick')}</option>
          {group('mine', projects.mine)}
          {group('others', projects.others)}
        </select>
        <button type="button" className="btn-secondary btn-sm" onClick={() => picker.current.click()}><Upload size={15} aria-hidden="true" /> {fill(t('jlCheck.openFile'), { label })}</button>
        <input ref={picker} type="file" accept=".html,.htm,text/html" hidden onChange={openFile} aria-label={fill(t('jlCheck.openFile'), { label })} />
        <button type="button" className="btn-secondary btn-sm" onClick={() => tell({ type: 'print' })}><Printer size={15} aria-hidden="true" /> {t('jlCheck.print')}</button>
        <button type="button" className="btn-secondary btn-sm" onClick={openAside}><ExternalLink size={15} aria-hidden="true" /> {t('jlCheck.openAside')}</button>
        <button type="button" className="btn-secondary btn-sm" onClick={startNew}><FilePlus2 size={15} aria-hidden="true" /> {t('jlCheck.new')}</button>
      </div>
      <p className="jlc-hint" role="status">
        {storageFailed && <strong className="bad">{t('jlCheck.storageError')} </strong>}
        {message && <strong className={message.bad ? 'bad' : ''}>{message.text} </strong>}
        {t(unsaved ? 'jlCheck.notDownloaded' : 'jlCheck.howTo')}
      </p>
      <div className="jlc-sheet">
        <iframe
          key={source.id}
          ref={frame}
          sandbox={SANDBOX}
          srcDoc={srcDoc}
          title={label}
          style={{ width: `max(100%, ${minWidth}px)` }}
        />
      </div>
    </div>
  );
}
