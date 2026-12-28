// Utilidades de medidas en pulgadas. Sin tolerancias: la comparación eq16
// solo confirma que dos valores tienen la MISMA representación a 1/16".

export function parseInches(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value)
    .replace(/[″"”'’]/g, ' ')
    .replace(/\b(in|inch|inches)\b/gi, ' ')
    .replace(/[A-Za-z]+\s*$/, '') // "5.5T" -> "5.5"
    .replace(/-/g, ' ')
    .trim();
  const m = s.match(/^(\d+(?:\.\d+)?)?\s*(?:(\d+)\s*\/\s*(\d+))?$/);
  if (!m || (!m[1] && !m[2])) return null;
  const whole = m[1] ? parseFloat(m[1]) : 0;
  const frac = m[2] ? parseInt(m[2], 10) / parseInt(m[3], 10) : 0;
  return whole + frac;
}

export function round16(inches) {
  return Math.round(inches * 16) / 16;
}

export function eq16(a, b) {
  if (a == null || b == null) return false;
  return Math.round(a * 16) === Math.round(b * 16);
}

function gcd(a, b) {
  return b ? gcd(b, a % b) : a;
}

export function formatInches(inches) {
  if (inches == null) return '—';
  const total16 = Math.round(inches * 16);
  const whole = Math.floor(total16 / 16);
  const rest = total16 % 16;
  if (!rest) return `${whole}"`;
  const g = gcd(rest, 16);
  return `${whole ? whole + ' ' : ''}${rest / g}/${16 / g}"`;
}

// "7 3/8 x 23" -> [7.375, 23]
export function parseDims(text) {
  if (!text) return [];
  return String(text)
    .split(/\s*[x×X]\s*/)
    .map(parseInches)
    .filter((v) => v !== null);
}

export const mmToIn = (mm) => mm / 25.4;
