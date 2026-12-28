// Tablero de comparación: todos los paneles guardados a la misma escala y apoyados
// en el piso, para ver si los agujeros se alinean.
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { formatInches } from './fractions';
import { HOLE_SPACING_MM, drilledHoles, holeMm, panelIn } from './noBore';
import { MIN_ZOOM, PAD, holeKind, useFitZoom } from './noBoreScale';
import { fill } from '../bloc/format';
import { useLanguage } from '../utils/LanguageContext';

export default function NoBoreBoard({ board, setBoard, onClose }) {
  const { t } = useLanguage();
  const body = useRef(null);
  const close = useRef(null);
  const [tallest] = useState(() => Math.max(1, ...board.map((p) => holeMm(p.holes))));
  // 130 px: etiqueta, medida y márgenes de cada panel.
  const scale = useFitZoom(body, (height) => Math.max(MIN_ZOOM, (height - 130 - 2 * PAD) / (tallest / HOLE_SPACING_MM)));
  const yOf = (n) => PAD + (holeMm(n) / HOLE_SPACING_MM) * scale;

  useEffect(() => {
    const opener = document.activeElement;
    close.current.focus();
    const escape = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      opener?.focus?.();
    };
  }, [onClose]);

  return createPortal(
    <div className="jlc-board" role="dialog" aria-modal="true" aria-label={t('jlCheck.noBore.boardTitle')}>
      <header>
        <div>
          <h2>{t('jlCheck.noBore.boardTitle')}</h2>
          <p className="text-muted">{t('jlCheck.noBore.boardHint')}</p>
        </div>
        <div className="jlc-bar">
          {board.length > 0 && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => { if (window.confirm(t('jlCheck.noBore.confirmEmpty'))) setBoard([]); }}>
              {t('jlCheck.noBore.emptyBoard')}
            </button>
          )}
          <button type="button" ref={close} className="btn-primary btn-sm" onClick={onClose}>{t('jlCheck.noBore.close')}</button>
        </div>
      </header>
      <div className="jlc-board-body" ref={body}>
        {board.length === 0 && <p className="text-muted">{t('jlCheck.noBore.boardEmpty')}</p>}
        {board.map((panel) => {
          const byHole = new Map(panel.shelves.map((s) => [s.index, s]));
          const side = t(`jlCheck.noBore.side.${panel.side}`);
          return (
            <figure key={panel.id}>
              <figcaption>
                <strong>{side}</strong>
                <button type="button" className="bloc-icon-btn" aria-label={fill(t('jlCheck.noBore.removePanel'), { side })} onClick={() => setBoard((b) => b.filter((p) => p.id !== panel.id))}>
                  <X size={14} aria-hidden="true" />
                </button>
              </figcaption>
              <div className="jlc-panel" style={{ height: yOf(panel.holes) + PAD }}>
                {drilledHoles(panel.shelves, panel.holes).map((n) => {
                  const shelf = byHole.get(n);
                  const kind = holeKind(shelf, true);
                  return (
                    <Fragment key={n}>
                      <i className={`jlc-hole left ${kind}`} style={{ bottom: yOf(n) }} />
                      <i className={`jlc-hole right ${kind}`} style={{ bottom: yOf(n) }} />
                      {/* Los agujeros extra llevan número solo si no se pisan. */}
                      {(shelf || scale >= 11) && <span className={`jlc-mid ${kind}`} style={{ bottom: yOf(n) }}>#{n}</span>}
                    </Fragment>
                  );
                })}
              </div>
              <strong>{formatInches(panelIn(panel.holes))}</strong>
            </figure>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}
