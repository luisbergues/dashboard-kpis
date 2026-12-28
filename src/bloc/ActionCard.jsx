// Las propuestas de la IA, cada una para confirmar por separado.
import { format, subDays } from 'date-fns';
import { calendarUrl, gmailUrl } from './blocLinks';
import { formatDisplayDate, parseInstallDateLocal } from '../utils/dateFormat';
import { useLanguage } from '../utils/LanguageContext';

const external = { target: '_blank', rel: 'noopener noreferrer' };

function MilestoneCard({ item, box, store, project, projects }) {
  const { t, language } = useLanguage();
  const { action, state } = item;
  // En una nota se elige el destino; en un proyecto es ese. Si el elegido dejó
  // de estar activo, el selector muestra "suelta" y ahí va.
  const target = projects
    ? projects.find((p) => p.key === (item.target ?? action.projectKey)) || null
    : project;
  const savedIn = state ? item.savedIn : null;
  const options = savedIn && savedIn.key !== 'loose' && !projects?.some((p) => p.key === savedIn.key)
    ? [...(projects ?? []), savedIn]
    : projects;
  const add = () => box.add(
    item,
    () => store.addMilestones(target, [{ title: action.title, due: action.due }]),
    { key: target?.key ?? 'loose', name: target?.name || target?.so || '' },
  );
  const label = (state === 'done' && t('bloc.done'))
    || (state === 'saving' && t('bloc.ai.adding'))
    || t('bloc.ai.addMilestone');

  return (
    <>
      <span className="bloc-meta">
        {action.due ? formatDisplayDate(action.due, language) : t('bloc.noDate')}
        {action.why ? ` · ${action.why}` : ''}
      </span>
      <div className="bloc-ai-actions">
        {projects && (
          <select
            className="form-select"
            value={savedIn?.key ?? target?.key ?? 'loose'}
            disabled={Boolean(state)}
            onChange={(e) => box.retarget(item, e.target.value)}
            aria-label={t('bloc.ai.target')}
          >
            <option value="loose">{t('bloc.looseTask')}</option>
            {options.map((p) => <option key={p.key} value={p.key}>{p.name || p.so}</option>)}
          </select>
        )}
        <button
          type="button"
          className="btn-primary btn-sm"
          disabled={Boolean(state)}
          onClick={add}
        >
          {label}
        </button>
      </div>
    </>
  );
}

// El fin de un día completo viene exclusivo: se muestra el último día incluido.
function eventWhen({ start, end, allDay }, t, language) {
  const day = (iso) => formatDisplayDate(iso.slice(0, 10), language);
  if (allDay) {
    const last = format(subDays(parseInstallDateLocal(end), 1), 'yyyy-MM-dd');
    const days = last > start ? `${day(start)} – ${day(last)}` : day(start);
    return `${days} · ${t('bloc.ai.allDay')}`;
  }
  const from = `${day(start)} · ${start.slice(11, 16)}`;
  const sameDay = start.slice(0, 10) === end.slice(0, 10);
  return `${from} – ${sameDay ? '' : `${day(end)} · `}${end.slice(11, 16)}`;
}

function EventCard({ action }) {
  const { t, language } = useLanguage();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <>
      <span className="bloc-meta">{eventWhen(action, t, language)}{action.location ? ` · ${action.location}` : ''}</span>
      {action.description && <p className="bloc-ai-mail">{action.description}</p>}
      <a className="btn-secondary btn-sm bloc-ai-link" href={calendarUrl(action, zone)} {...external}>
        {t('bloc.ai.openCalendar')}
      </a>
    </>
  );
}

function DraftCard({ action }) {
  const { t } = useLanguage();
  return (
    <>
      <span className="bloc-meta">{t('bloc.ai.to')}: {action.to || t('bloc.ai.noRecipient')}</span>
      {action.body && <p className="bloc-ai-mail">{action.body}</p>}
      <a className="btn-secondary btn-sm bloc-ai-link" href={gmailUrl(action)} {...external}>
        {t('bloc.ai.openGmail')}
      </a>
    </>
  );
}

const CARDS = { milestone: MilestoneCard, event: EventCard, draft: DraftCard };

function ActionCard(props) {
  const { t } = useLanguage();
  const { action } = props.item;
  const Card = CARDS[action.kind];
  if (!Card) return null;

  return (
    <li className="bloc-row bloc-ai-card">
      <span className="bloc-badge">{t(`bloc.ai.kind.${action.kind}`)}</span>
      <strong className="bloc-title">
        {action.kind === 'draft' ? action.subject || t('bloc.ai.noSubject') : action.title}
      </strong>
      <Card {...props} action={action} />
    </li>
  );
}

/** Lo que haya de un pedido: esperando o el error, más las propuestas que haya. */
export default function Proposals({ result, ...props }) {
  const { t } = useLanguage();
  if (!result) return null;
  const { status, error, summary, items } = result;

  return (
    <>
      {status === 'busy' && <p className="bloc-meta" role="status">{t('bloc.ai.thinking')}</p>}
      {status === 'error' && <p className="bloc-ai-error" role="alert">{t(`bloc.ai.error.${error}`)}</p>}
      {summary && <p>{summary}</p>}
      {status === 'done' && items.length === 0 && <p className="bloc-meta" role="status">{t('bloc.ai.nothing')}</p>}
      {items?.length > 0 && (
        <ul className="bloc-list" aria-label={t('bloc.ai.proposals')}>
          {/* Las tarjetas no tienen estado propio: el índice alcanza de key. */}
          {items.map((item, i) => <ActionCard key={i} item={item} {...props} />)}
        </ul>
      )}
    </>
  );
}
