// Lo que la pestaña Notas no puede perder al cambiar de pestaña: el texto sin
// confirmar y qué nota estaba abierta.
import { createDraftBox } from './useAutosave';

export function createNoteMemory() {
  let selected = null;
  return {
    drafts: createDraftBox(),
    selected: () => selected,
    select(id) { selected = id; },
  };
}
