import { useEffect, useState } from 'react';
import { connect, useStore } from './store';
import { useT } from './useT';
import { Table } from './table/Table';
import { Toast } from './components/Toast';
import { OfflineIcon } from './components/Icons';
import { Checking, Login } from './screens/Login';
import { Home } from './screens/Home';
import { Invites } from './screens/Invites';
import { Lobby } from './screens/Lobby';

/** Picks the screen: session check, log in, home or invites, lobby, table. */
export function App() {
  useEffect(() => {
    connect();
  }, []);
  const code = useStore((s) => s.code);
  const started = useStore((s) => s.started);
  const view = useStore((s) => s.view);
  const authRequired = useStore((s) => s.authRequired);
  const user = useStore((s) => s.user);
  const [page, setPage] = useState<'home' | 'invites'>('home');

  if (authRequired === null) return <Checking />;
  if (authRequired && !user) return <Login />;
  if (code && started && view) {
    // The table shows its own toasts and its own offline state.
    return <Table />;
  }
  return (
    <>
      <NetBanner />
      {code ? (
        <>
          <Toast />
          <Lobby />
        </>
      ) : page === 'invites' && user?.isAdmin ? (
        <>
          <Toast />
          <Invites onBack={() => setPage('home')} />
        </>
      ) : (
        // Home shows join errors under its form instead of as a toast.
        <Home onInvites={() => setPage('invites')} />
      )}
    </>
  );
}

/** Connection banner outside the table. */
function NetBanner() {
  const t = useT();
  const status = useStore((s) => s.status);
  if (status === 'open') return null;
  return (
    <div className="banner-net" role="status">
      <OfflineIcon />
      {status === 'connecting' ? t('net.connecting') : t('net.reconnecting')}
    </div>
  );
}
