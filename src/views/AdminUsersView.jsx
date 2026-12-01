import React, { useState, useEffect } from 'react';
import { CheckCircle2, ShieldOff } from 'lucide-react';
import { db, ref, onValue, update, get, set } from '../utils/firebase';
import { useLanguage } from '../utils/LanguageContext';
import { isSuperAdminRole } from '../utils/adminConfig';
import { getAssignableEngineers } from '../utils/assignableEngineers';
import OrphanedProjectsPanel from '../components/OrphanedProjectsPanel';
import TerminatedEasterEgg from '../components/TerminatedEasterEgg';

const ROLES = ['engineer', 'engineer_nester', 'administrative', 'designer'];

// /team/engineers es lo que lee el <select> "Assign ENG" de Pipeline (ver
// useTeam.js). Las reglas solo dejan leer /users al super admin, asi que es
// esta vista la que publica ahi la lista ya filtrada cada vez que cambian los
// usuarios: aprobar, revocar o cambiar un rol se refleja en el selector.
async function publishAssignableEngineers(users) {
  const names = getAssignableEngineers(users);
  // Una lista vacia dejaria el selector sin opciones (y la regla la rechaza).
  if (names.length === 0) return;
  try {
    const current = (await get(ref(db, 'team/engineers'))).val();
    const currentList = Array.isArray(current) ? current : Object.values(current || {});
    if (JSON.stringify([...currentList].sort()) === JSON.stringify(names)) return;
    await set(ref(db, 'team/engineers'), names);
  } catch (err) {
    console.warn('No se pudo actualizar /team/engineers:', err);
  }
}

export default function AdminUsersView({ userProfile, data, masterProjects }) {
  const { t } = useLanguage();
  const [users, setUsers] = useState({});
  const [pendingRoleChoice, setPendingRoleChoice] = useState({});
  const [showTerminatedEgg, setShowTerminatedEgg] = useState(false);

  useEffect(() => {
    if (!db || !isSuperAdminRole(userProfile?.role)) return;
    const usersRef = ref(db, 'users');
    const unsubscribe = onValue(usersRef, (snapshot) => {
      const all = snapshot.val() || {};
      setUsers(all);
      publishAssignableEngineers(all);
    });
    return () => unsubscribe();
  }, [userProfile?.role]);

  const roleLabel = (role) => {
    switch (role) {
      case 'administrative': return t('admin.roleAdministrative');
      case 'engineer_nester': return t('admin.roleEngineerNester');
      case 'designer': return t('admin.roleDesigner');
      default: return t('admin.roleEngineer');
    }
  };

  const statusLabel = (status) => {
    switch (status) {
      case 'approved': return t('admin.statusApproved');
      case 'rejected': return t('admin.statusRejected');
      default: return t('admin.statusPending');
    }
  };

  // A rejected write here (e.g. a rules change that locks out the admin) used
  // to fail silently: the button looked like it worked while nothing was
  // saved, and the user stayed stuck on the pending-approval screen with no
  // clue why. Surface it instead.
  const handleApprove = async (uid, requestedRole) => {
    const role = pendingRoleChoice[uid] || requestedRole || 'engineer';
    try {
      await update(ref(db, `users/${uid}`), { role, status: 'approved' });
    } catch (err) {
      console.error('Failed to approve user:', err);
      window.alert(t('admin.approveError'));
    }
  };

  const handleRevoke = async (uid) => {
    if (!window.confirm(t('admin.revokeConfirm'))) return;
    try {
      await update(ref(db, `users/${uid}`), { status: 'rejected' });
      setShowTerminatedEgg(true);
    } catch (err) {
      console.error('Failed to revoke user:', err);
      window.alert(t('admin.revokeError'));
    }
  };

  // Mismo motivo que handleApprove/handleRevoke arriba: sin este catch, un
  // write rechazado dejaba el dropdown mostrando el rol nuevo mientras en la
  // base seguia el viejo, sin ninguna senal para el admin.
  const handleRoleChange = async (uid, role) => {
    try {
      await update(ref(db, `users/${uid}`), { role });
    } catch (err) {
      console.error('Failed to change user role:', err);
      window.alert(t('admin.roleChangeError'));
    }
  };

  if (!isSuperAdminRole(userProfile?.role)) return null;

  const entries = Object.entries(users);
  const pending = entries.filter(([, u]) => u.status === 'pending' || !u.status);
  const others = entries.filter(([, u]) => u.status === 'approved' || u.status === 'rejected');

  return (
    <div className="admin-users-view animate-fade-in">
      {showTerminatedEgg && <TerminatedEasterEgg onClose={() => setShowTerminatedEgg(false)} />}
      <header className="view-header">
        <h1 className="page-title">{t('admin.title')}</h1>
        <p className="text-muted">{t('admin.subtitle')}</p>
      </header>

      <div className="table-container glass-card" style={{ marginBottom: '24px' }}>
        <h3 style={{ padding: '16px 16px 0' }}>{t('admin.pendingSection')}</h3>
        {pending.length === 0 ? (
          <p className="text-muted" style={{ padding: '16px' }}>{t('admin.noPending')}</p>
        ) : (
          <table className="materials-table">
            <thead>
              <tr>
                <th>{t('admin.name')}</th>
                <th>{t('admin.email')}</th>
                <th>{t('admin.requestedRole')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {pending.map(([uid, u]) => (
                <tr key={uid}>
                  <td>{u.designerName || '—'}</td>
                  <td>{u.email}</td>
                  <td>
                    <select
                      className="form-input form-select"
                      value={pendingRoleChoice[uid] || u.requestedRole || 'engineer'}
                      onChange={(e) => setPendingRoleChoice(prev => ({ ...prev, [uid]: e.target.value }))}
                    >
                      {ROLES.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
                    </select>
                  </td>
                  <td>
                    <button className="btn-sm btn-primary" onClick={() => handleApprove(uid, u.requestedRole)}>
                      <CheckCircle2 size={14} /> {t('admin.approve')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="table-container glass-card">
        <h3 style={{ padding: '16px 16px 0' }}>{t('admin.activeSection')}</h3>
        <table className="materials-table">
          <thead>
            <tr>
              <th>{t('admin.name')}</th>
              <th>{t('admin.email')}</th>
              <th>{t('admin.role')}</th>
              <th>{t('admin.status')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {others.map(([uid, u]) => (
              <tr key={uid}>
                <td>{u.designerName || '—'}</td>
                <td>{u.email}</td>
                <td>
                  <select
                    className="form-input form-select"
                    value={u.role || 'engineer'}
                    onChange={(e) => handleRoleChange(uid, e.target.value)}
                    disabled={u.status === 'rejected'}
                  >
                    {ROLES.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
                  </select>
                </td>
                <td>{statusLabel(u.status)}</td>
                <td>
                  {u.status !== 'rejected' && (
                    <button className="btn-sm btn-secondary" onClick={() => handleRevoke(uid)}>
                      <ShieldOff size={14} /> {t('admin.revoke')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <OrphanedProjectsPanel data={data} masterProjects={masterProjects} />
    </div>
  );
}
