// Lo que la pestaña Notas no puede perder al cambiar de pestaña: el texto sin
// confirmar, qué nota estaba abierta y las propuestas de la IA.
import { createAiBox } from './blocAi';
import { createDraftBox } from './useAutosave';

export function createNoteMemory() {
  let selected = null;
  return {
    drafts: createDraftBox(),
    ai: createAiBox(),
    selected: () => selected,
    select(id) { selected = id; },
  };
}
