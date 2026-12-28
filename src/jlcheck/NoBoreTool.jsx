// No-Bore: se marcan los agujeros de los estantes y salen los rangos "No Holes"
// para cargar en el KCD. La cuenta está en noBore.js, copiada sin cambios.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Minus, Plus, Ruler } from 'lucide-react';
import DraftsBar from './DraftsBar';
import NoBoreBoard from './NoBoreBoard';
import { formatInches } from './fractions';
import {
  DEFAULT_HOLES, HOLE_SPACING_MM, MAX_HOLES, MIN_HOLES, distributeHoles, drilledHoles, holeMm, noHoleRanges, panelIn,
} from './noBore';
import { MAX_ZOOM, MIN_ZOOM, PAD, holeKind, useFitZoom } from './noBoreScale';
import { fill } from '../bloc/format';
import { useUnloadHold } from '../bloc/unloadGuard';
import { useLanguage } from '../utils/LanguageContext';

const SIDES = ['left', 'right', 'shared'];
const HEIGHTS = Array.from({ length: MAX_HOLES - MIN_HOLES + 1 }, (_, i) => MIN_HOLES + i);
const EMPTY = { holes: DEFAULT_HOLES, shelves: [], board: [], name: '' };

export default function NoBoreTool({ work, store }) {
  const { t } = useLanguage();
  const [state, setState] = useState({ ...EMPTY, ...work });
  const { holes, shelves, board, name } = state;
  const [type, setType] = useState('fixed');
  const [extra, setExtra] = useState({ holesUp: 0, holesDown: 0 });
  const [spread, setSpread] = useState({ start: '', end: '', qty: '' });
  const [side, setSide] = useState('left');
  const [zoom, setZoom] = useState(null); // null = el panel entero entra sin scroll
  const [onlyDrilled, setOnlyDrilled] = useState(false);
  const [message, setMessage] = useState(null);
  const [boardOpen, setBoardOpen] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const area = useRef(null);
  useUnloadHold(storageFailed);

  const patch = useCallback((changes) => setState((s) => ({ ...s, ...(typeof changes === 'function' ? changes(s) : changes) })), []);
  const setBoard = (next) => patch((s) => ({ board: typeof next === 'function' ? next(s.board) : next }));
  const closeBoard = useCallback(() => setBoardOpen(false), []);

  // Se guarda solo en cada cambio, sin contar el estado con el que se abrió.
  const saved = useRef(state);
  useEffect(() => {
    if (saved.current === state) return;
    saved.current = state;
    store.saveWork('nobore', state).then((ok) => setStorageFailed(!ok));
  }, [state, store]);

  const fitZoom = useFitZoom(area, (height) => Math.max(MIN_ZOOM, (height - 20 - 2 * PAD) / (holeMm(holes) / HOLE_SPACING_MM)));
  const z = zoom ?? fitZoom;
  const zoomBy = (d) => setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z) + d)));

  const drilled = useMemo(() => new Set(drilledHoles(shelves, holes)), [shelves, holes]);
  const ranges = useMemo(() => noHoleRanges(shelves, holes), [shelves, holes]);
  const byHole = useMemo(() => new Map(shelves.map((s) => [s.index, s])), [shelves]);
  const newShelf = (index) => ({ index, type, ...(type === 'adjustable' ? extra : { holesUp: 0, holesDown: 0 }) });

  const changeHeight = (n) => {
    if (shelves.length && !window.confirm(t('jlCheck.noBore.confirmHeight'))) return;
    patch({ holes: n, shelves: [] });
  };
  const toggle = (n) => patch((s) => ({
    shelves: s.shelves.some((x) => x.index === n) ? s.shelves.filter((x) => x.index !== n) : [...s.shelves, newShelf(n)],
  }));

  const distribute = () => {
    const [start, end, qty] = [spread.start, spread.end, spread.qty].map((v) => parseInt(v, 10));
    if ([start, end, qty].some(Number.isNaN) || qty <= 0) {
      setMessage({ bad: true, text: t('jlCheck.noBore.needSpread') });
      return;
    }
    setMessage(null);
    const added = distributeHoles(start, end, qty, holes).filter((n) => !byHole.has(n)).map(newShelf);
    patch((s) => ({ shelves: [...s.shelves, ...added] }));
  };

  const addToBoard = () => {
    setBoard((b) => [...b, { id: Date.now(), side, holes, shelves }]);
    setMessage({ text: fill(t('jlCheck.noBore.boardSaved'), { side: t(`jlCheck.noBore.side.${side}`) }) });
  };

  // El KCD usa siempre Top / Bot: estos nombres no se traducen.
  const copy = async () => {
    const text = ranges.map((r, i) => `No Holes ${i + 1} Top: ${formatInches(r.top)}\nNo Holes ${i + 1} Bot: ${formatInches(r.bot)}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setMessage({ text: t('jlCheck.noBore.copied') });
    } catch {
      setMessage({ bad: true, text: t('jlCheck.noBore.copyError') });
    }
  };

  const openDraft = (draft) => {
    if (shelves.length && !window.confirm(fill(t('jlCheck.noBore.confirmOpen'), { name: draft.name }))) return false;
    patch({ ...EMPTY, ...draft.data, name: draft.name });
    return true;
  };

  const yOf = (n) => PAD + (holeMm(n) / HOLE_SPACING_MM) * z;
  const shelfPx = Math.max(3, ((0.75 * 25.4) / HOLE_SPACING_MM) * z);
  // Un número común no se muestra si se pisa (menos de 12 px) con uno marcado o con el del tope.
  const near = Math.max(1, Math.ceil(12 / z));
  const numbered = (n) => byHole.has(n) || (
    (n === 1 || n % 5 === 0 || n === holes)
    && ![...byHole.keys()].some((k) => Math.abs(k - n) < near)
    && (n === holes || holes - n >= near)
  );
  const visible = Array.from({ length: holes }, (_, i) => i + 1).filter((n) => !onlyDrilled || drilled.has(n));

  const extraSelect = (key) => (
    <label>
      {t(`jlCheck.noBore.${key}`)}
      <select className="form-select" value={extra[key]} onChange={(e) => setExtra({ ...extra, [key]: Number(e.target.value) })}>
        {[0, 1, 2, 3].map((n) => <option key={n}>{n}</option>)}
      </select>
    </label>
  );
  const spreadInput = (key, placeholder) => (
    <label>
      {t(`jlCheck.noBore.${key}`)}
      <input className="form-input" type="number" min="1" placeholder={placeholder} value={spread[key]} onChange={(e) => setSpread({ ...spread, [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="jlc-nobore">
      <DraftsBar kind="nobore" label="No-Bore" store={store} name={name} setName={(next) => patch({ name: next })} getData={() => ({ holes, shelves, board })} onOpen={openDraft} />
      <div className="jlc-grid">
        <section className="jlc-card" aria-label={t('jlCheck.noBore.controls')}>
          <label>
            {t('jlCheck.noBore.height')}
            <select className="form-select" value={holes} onChange={(e) => changeHeight(Number(e.target.value))}>
              {HEIGHTS.map((n) => <option key={n} value={n}>{fill(t('jlCheck.noBore.heightOption'), { n, inches: formatInches(panelIn(n)) })}</option>)}
            </select>
          </label>
          <div className="jlc-types" role="group" aria-label={t('jlCheck.noBore.clickMarks')}>
            <span>{t('jlCheck.noBore.clickMarks')}</span>
            {['fixed', 'adjustable'].map((id) => (
              <button key={id} type="button" className={`jlc-type ${id === 'fixed' ? 'fix' : 'adj'}`} aria-pressed={type === id} onClick={() => setType(id)}>{t(`jlCheck.noBore.${id}`)}</button>
            ))}
          </div>
          {type === 'adjustable' && <div className="jlc-pair">{extraSelect('holesUp')}{extraSelect('holesDown')}</div>}
          <div className="jlc-spread">
            <h3>{t('jlCheck.noBore.spread')}</h3>
            <div className="jlc-trio">{spreadInput('start', '10')}{spreadInput('end', '70')}{spreadInput('qty', '3')}</div>
            <button type="button" className="btn-secondary btn-sm" onClick={distribute}><Ruler size={15} aria-hidden="true" /> {t('jlCheck.noBore.distribute')}</button>
          </div>
          <button type="button" className="btn-secondary btn-sm" disabled={!shelves.some((s) => s.type === type)} onClick={() => patch((s) => ({ shelves: s.shelves.filter((x) => x.type !== type) }))}>
            {t(`jlCheck.noBore.clear.${type}`)}
          </button>
          <label>
            {t('jlCheck.noBore.panel')}
            <select className="form-select" value={side} onChange={(e) => setSide(e.target.value)}>
              {SIDES.map((id) => <option key={id} value={id}>{t(`jlCheck.noBore.side.${id}`)}</option>)}
            </select>
          </label>
          <button type="button" className="btn-primary btn-sm" disabled={!shelves.length} onClick={addToBoard}>{t('jlCheck.noBore.addToBoard')}</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setBoardOpen(true)}>{t('jlCheck.noBore.openBoard')} <span className="bloc-count">{board.length}</span></button>
          <p className={`jlc-message ${message?.bad || storageFailed ? 'bad' : ''}`} role="status">{storageFailed ? t('jlCheck.storageError') : message?.text}</p>
        </section>

        <section className="jlc-card" aria-label="No Holes (KCD)">
          <div className="jlc-card-head">
            <h2>No Holes (KCD)</h2>
            <button type="button" className="bloc-icon-btn" disabled={!ranges.length} onClick={copy} aria-label={t('jlCheck.noBore.copy')} title={t('jlCheck.noBore.copy')}><Copy size={16} aria-hidden="true" /></button>
          </div>
          <p className="text-muted">{t('jlCheck.noBore.rangeHint')}</p>
          {ranges.length === 0 ? <p className="text-muted">{t('jlCheck.noBore.noRanges')}</p> : (
            <ol className="jlc-ranges">
              {ranges.map((r, i) => (
                <li key={r.bot}>
                  <span>{i + 1}</span>
                  <dl><dt>Top</dt><dd>{formatInches(r.top)}</dd><dt>Bot</dt><dd>{formatInches(r.bot)}</dd></dl>
                </li>
              ))}
            </ol>
          )}
          <p className="jlc-legend">
            <span className="fix">{t('jlCheck.noBore.fixed')}</span>
            <span className="adj">{t('jlCheck.noBore.adjustable')}</span>
            <span className="extra">{t('jlCheck.noBore.extra')}</span>
          </p>
        </section>

        <section className="jlc-card jlc-drawing" aria-label={t('jlCheck.noBore.panel')}>
          <div className="jlc-bar">
            <label className="jlc-check"><input type="checkbox" checked={onlyDrilled} onChange={(e) => setOnlyDrilled(e.target.checked)} /> {t('jlCheck.noBore.onlyDrilled')}</label>
            <span className="jlc-zoom">
              {zoom !== null && <button type="button" className="btn-secondary btn-sm" onClick={() => setZoom(null)}>{t('jlCheck.noBore.fit')}</button>}
              <button type="button" className="bloc-icon-btn" onClick={() => zoomBy(-2)} aria-label={t('jlCheck.noBore.zoomOut')}><Minus size={16} aria-hidden="true" /></button>
              <button type="button" className="bloc-icon-btn" onClick={() => zoomBy(2)} aria-label={t('jlCheck.noBore.zoomIn')}><Plus size={16} aria-hidden="true" /></button>
            </span>
          </div>
          <div className="jlc-scroll" ref={area}>
            <div className="jlc-panel" style={{ height: yOf(holes) + PAD }}>
              {visible.map((n) => {
                const shelf = byHole.get(n);
                const kind = holeKind(shelf, drilled.has(n));
                const tip = fill(t('jlCheck.noBore.hole'), { n, inches: formatInches(holeMm(n) / 25.4) });
                return (
                  <Fragment key={n}>
                    {numbered(n) && <span className={`jlc-num ${shelf ? kind : ''}`} style={{ bottom: yOf(n) }}>#{n}</span>}
                    <button type="button" className={`jlc-hole left ${kind}`} style={{ bottom: yOf(n) }} onClick={() => toggle(n)} aria-label={tip} title={tip} aria-pressed={Boolean(shelf)} />
                    {/* El agujero de enfrente es el mismo: alcanza con uno para el teclado. */}
                    <button type="button" className={`jlc-hole right ${kind}`} style={{ bottom: yOf(n) }} onClick={() => toggle(n)} aria-hidden="true" tabIndex={-1} title={tip} />
                  </Fragment>
                );
              })}
              {shelves.map((s) => (
                <div key={s.index} className={`jlc-shelf ${holeKind(s)}`} style={{ bottom: yOf(s.index) - shelfPx / 2, height: shelfPx }}>
                  <span>{t(`jlCheck.noBore.short.${s.type}`)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
      {boardOpen && <NoBoreBoard board={board} setBoard={setBoard} onClose={closeBoard} />}
    </div>
  );
}
