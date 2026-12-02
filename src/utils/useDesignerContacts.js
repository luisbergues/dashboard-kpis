import { useState, useEffect } from 'react';
import { db, ref, onValue } from './firebase';
import { DESIGNER_CONTACTS, buildPhoneLookup } from './designerContacts';

// Reads the designer contact directory from Firebase (`designer_contacts`),
// falling back to the hardcoded DESIGNER_CONTACTS list if that node hasn't
// been populated yet (first deploy, or Firebase unconfigured/offline) — so
// this never regresses behavior for existing users while making the
// directory editable from Firebase (and eventually the Admin panel) instead
// of requiring a code change in three separate files.
export function useDesignerContacts() {
  const [contacts, setContacts] = useState(DESIGNER_CONTACTS);

  useEffect(() => {
    if (!db) return;
    const contactsRef = ref(db, 'designer_contacts');
    const unsubscribe = onValue(contactsRef, (snapshot) => {
      // RTDB devuelve un objeto {0: ..., 2: ...} en vez de array cuando las
      // claves dejan de ser contiguas (p. ej. si se borra una entrada desde
      // la consola). Antes eso se ignoraba y se caia al respaldo, que ahora
      // no tiene telefonos ni emails (ver designerContacts.js).
      const dbVal = snapshot.val();
      const list = Array.isArray(dbVal)
        ? dbVal
        : dbVal && typeof dbVal === 'object' ? Object.values(dbVal) : [];
      const clean = list.filter(c => c && typeof c.name === 'string');
      if (clean.length > 0) {
        setContacts(clean);
      }
      // If the node is empty/missing, keep the fallback list already in state.
    });
    return () => unsubscribe();
  }, []);

  return { contacts, phoneLookup: buildPhoneLookup(contacts) };
}
