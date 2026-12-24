// Textos de fechas y urgencia que comparten las pestañas de Mi Bloc.
import { differenceInCalendarDays } from 'date-fns';
import { parseInstallDateLocal } from '../utils/dateFormat';

export const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => values[key]);

export const daysUntil = (iso) => (iso ? differenceInCalendarDays(parseInstallDateLocal(iso), new Date()) : null);

export function relativeDays(days, t) {
  if (days < 0) return fill(t('bloc.overdueBy'), { n: -days });
  if (days === 0) return t('bloc.today');
  if (days === 1) return t('bloc.tomorrow');
  return fill(t('bloc.inDays'), { n: days });
}
