// Tope de tamaño para los endpoints que reenvian texto a Gemini.
//
// Vercel acepta bodies de hasta 100 MB, y cada handler recorta el texto que
// manda al modelo, pero el body entero igual se recibe y se parsea. Con esto
// un request gigante se corta con 413 antes de usarlo. Se llama DESPUES de
// autenticar, para que sin token la respuesta siga siendo 401.
export function rejectLargeBody(req, res, maxBytes) {
  const declared = Number(req.headers?.['content-length']) || 0;
  const size = declared || Buffer.byteLength(JSON.stringify(req.body ?? ''));
  if (size > maxBytes) {
    res.status(413).json({ error: 'Request body too large' });
    return true;
  }
  return false;
}
