import { useEffect, useMemo, useState } from 'react';
import { db, ref, onValue } from '../utils/firebase';
import { createBlocStore } from './blocStore';

const NOTHING = { session: null, raw: null, error: null };
// Al cargar la página .info/connected empieza siempre en false, y un corte de un
// momento no es noticia.
const OFFLINE_MS = 3000;
const NOT_CONFIGURED = new Error('Database not configured');

// true tras OFFLINE_MS seguidos sin conexión. `.info` es un dato local del SDK: no
// baja nada. Un null (base del modo demo) es "no se sabe", no un corte.
function useOffline(active) {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (!db || !active) return undefined;
    let timer = null;
    const off = onValue(ref(db, '.info/connected'), (snapshot) => {
      clearTimeout(timer);
      if (snapshot.val() === false) timer = setTimeout(() => setOffline(true), OFFLINE_MS);
      else setOffline(false);
    });
    return () => { clearTimeout(timer); off(); };
  }, [active]);

  return offline;
}

/**
 * El bloc del usuario y cómo escribirlo.
 *
 * Un solo listener sobre bloc/{uid} (más el de conexión, que es local); NO agregar acá un get() en un intervalo
 * (es el patrón que disparó el consumo de agosto de 2026).
 */
export function useBloc(uid) {
  // Una sesión nueva cada vez que cambia el uid. Lo recibido queda marcado con
  // la sesión que lo pidió, así lo del usuario anterior se descarta en el mismo
  // render y sin un setState dentro del efecto.
  const session = useMemo(() => (uid ? { uid, store: createBlocStore(uid) } : null), [uid]);
  const [received, setReceived] = useState(NOTHING);

  useEffect(() => {
    if (!db || !session) return undefined;
    return onValue(
      ref(db, `bloc/${session.uid}`),
      (snapshot) => setReceived({ session, raw: snapshot.val(), error: null }),
      (error) => {
        console.error('Failed to subscribe to bloc:', error);
        setReceived({ session, raw: null, error });
      },
    );
  }, [session]);

  const offline = useOffline(Boolean(session));

  const current = session && received.session === session ? received : NOTHING;
  const bloc = useMemo(() => ({
    projects: current.raw?.projects || {},
    loose: current.raw?.loose || {},
    notes: current.raw?.notes || {},
  }), [current.raw]);

  // Sin Firebase configurado no va a llegar ningún snapshot: no dejar cargando.
  const unavailable = Boolean(session) && !db;

  return {
    bloc,
    ready: unavailable || current !== NOTHING,
    error: unavailable ? NOT_CONFIGURED : current.error,
    offline,
    store: session?.store ?? null,
  };
}
