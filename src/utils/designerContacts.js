// Canonical designer contact directory. Single source of truth — read by
// ProjectChatbot, IPGeneratorModal, and ProjectDetailView, which used to each
// carry their own hardcoded copy that had already drifted (ProjectDetailView
// had typo'd aliases for "Caryn Henslovitz" the other two lacked).
//
// Respaldo para cuando el nodo `designer_contacts` de Firebase todavia no
// llego (primer render, offline, Firebase sin configurar) — ver
// useDesignerContacts.js. Los alias mapean variantes del nombre que trae el
// sheet a la entrada canonica.
//
// SOLO NOMBRES, a proposito (diciembre 2026): este archivo viaja en el bundle,
// que es publico, y antes llevaba telefono y email de cada diseñador. Esos
// datos viven ahora solo en `designer_contacts`, que exige usuario aprobado
// para leerse. Para dar de alta o cambiar un telefono se edita ese nodo, no
// este archivo.
//
// Mismos diseñadores que la lista canonica (designers.js). Los nombres
// completos ("Melissa Ann Barker"...) van como alias: asi figuran en el
// selector de diseñador de otros formularios.
export const DESIGNER_CONTACTS = [
  { name: 'Melissa Barker', aliases: ['Melissa Ann Barker'] },
  { name: 'Blerta Veseli' },
  { name: 'Russell Reiner', aliases: ['Russell C. Reiner'] },
  { name: 'Sarah Manev', aliases: ['Sarah Elizabeth Manev'] },
  { name: 'Caryn Henslovitz', aliases: ['Caryn', 'Her Henslovitz', 'Caryn Heitlovitz', 'Her Heitlovitz'] },
  { name: 'Malanie Dalfrey' },
  { name: 'Delfina Breton' },
];

// Flat { name: phone } map, including aliases — used by callers that only
// need a phone lookup (IPGeneratorModal, ProjectDetailView).
export function buildPhoneLookup(contacts = DESIGNER_CONTACTS) {
  const lookup = {};
  contacts.forEach(d => {
    lookup[d.name] = d.phone;
    (d.aliases || []).forEach(alias => { lookup[alias] = d.phone; });
  });
  return lookup;
}
