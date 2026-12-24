import { fill } from './format';
import { useLanguage } from '../utils/LanguageContext';

export default function Progress({ done, total, pct }) {
  const { t } = useLanguage();
  const label = fill(t('bloc.progress'), { done, total });
  return (
    <span className="bloc-progress">
      <span className="bloc-bar" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </span>
      <span>{label}</span>
    </span>
  );
}
