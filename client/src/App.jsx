import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import { Auth, Setup } from './Auth.jsx';
import { Icon, Sheet } from './components.jsx';
import { Today, Bookings, Fleet, Inbox, Reviews } from './screens.jsx';
import { BookingSheet, Checklist, NewBooking, EditBooking, VehicleForm, Settings, ChatSheet } from './sheets.jsx';

const TABS = [['today', 'Today'], ['bookings', 'Bookings'], ['inbox', 'Inbox'], ['fleet', 'Fleet'], ['reviews', 'Reviews']];

export default function App() {
  const [phase, setPhase] = useState(getToken() ? 'loading' : 'auth'); // auth | loading | setup | ready
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('today');
  const [sheet, setSheet] = useState(null); // { type: 'booking'|'check'|'new'|'edit'|'vehicle'|'settings'|'chat', id?, kind?, customerId? }
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef(null);

  const toast = useCallback((t) => {
    setToastMsg(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 2800);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setData(null);
    setSheet(null);
    setPhase('auth');
  }, []);

  const reload = useCallback(async () => {
    try {
      setData(await api.get('/data'));
      setPhase('ready');
    } catch (e) {
      if (e.status === 401) logout();
      else if (e.code === 'NO_BUSINESS') setPhase('setup');
      else { toast(e.message); setPhase((p) => (p === 'loading' ? 'error' : p)); }
    }
  }, [logout, toast]);

  useEffect(() => { if (phase === 'loading') reload(); }, [phase, reload]);

  // Run an API change, then refresh everything. Returns true on success.
  const run = useCallback(async (fn, okMsg) => {
    try {
      await fn();
      await reload();
      if (okMsg) toast(okMsg);
      return true;
    } catch (e) {
      if (e.status === 401) logout();
      else toast(e.message);
      return false;
    }
  }, [reload, toast, logout]);

  const close = useCallback(() => setSheet(null), []);

  const ctx = useMemo(() => {
    if (!data) return null;
    const cMap = new Map(data.customers.map((c) => [c.id, c]));
    const vMap = new Map(data.vehicles.map((v) => [v.id, v]));
    return {
      data, run, toast, close, open: setSheet, api, reload,
      customer: (id) => cMap.get(id) || { name: 'Unknown customer', phone: '' },
      vehicle: (id) => vMap.get(id) || { name: 'Vehicle (removed)', regNo: '' },
    };
  }, [data, run, toast, close, reload]);

  if (phase === 'auth') return <Auth onDone={() => setPhase('loading')} />;
  if (phase === 'setup') return <Setup onDone={() => setPhase('loading')} onLogout={logout} />;
  if (phase === 'error') {
    return (
      <div className="auth">
        <h2>Can't load your data</h2>
        <p className="sub">Check that the API is running (<code>npm run dev</code>) and MongoDB is reachable.</p>
        <div className="btns"><button className="btn p" onClick={() => setPhase('loading')}>Try again</button><button className="btn" onClick={logout}>Log out</button></div>
        {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      </div>
    );
  }
  if (!ctx) return <div className="loading">Loading…</div>;

  const biz = data.business;
  const sheetTitle = {
    booking: () => ctx.customer(data.bookings.find((b) => b.id === sheet.id)?.customerId).name,
    check: () => (sheet.kind === 'pick' ? 'Pickup checklist' : 'Return checklist'),
    new: () => 'New booking',
    edit: () => 'Edit booking',
    vehicle: () => (sheet.id ? 'Edit vehicle' : 'Add vehicle'),
    settings: () => 'Settings',
    chat: () => { const c = data.customers.find((x) => x.id === sheet.id); return c ? c.name : 'Chat'; },
  };

  return (
    <>
      <div className="app">
        <header>
          <div className="logo" aria-hidden="true">PZ</div>
          <div><h1>{biz.name}</h1><p>{biz.area}</p></div>
          <button className="icon" onClick={() => setSheet({ type: 'settings' })} aria-label="Settings">⚙</button>
        </header>
        <main>
          {tab === 'today' && <Today ctx={ctx} />}
          {tab === 'bookings' && <Bookings ctx={ctx} />}
          {tab === 'fleet' && <Fleet ctx={ctx} />}
          {tab === 'inbox' && <Inbox ctx={ctx} />}
          {tab === 'reviews' && <Reviews ctx={ctx} />}
          <p className="note">PingZest Rentals · local build</p>
        </main>
      </div>

      <button className="fab" onClick={() => setSheet({ type: 'new' })} aria-label="New booking">+</button>
      <nav>
        <div>
          {TABS.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); window.scrollTo(0, 0); }}>
              <Icon name={k} />{l}
            </button>
          ))}
        </div>
      </nav>

      {sheet && (
        <Sheet title={sheetTitle[sheet.type]()} onClose={close} key={sheet.type + (sheet.id || '') + (sheet.kind || '')}>
          {sheet.type === 'booking' && <BookingSheet id={sheet.id} ctx={ctx} />}
          {sheet.type === 'check' && <Checklist id={sheet.id} kind={sheet.kind} ctx={ctx} />}
          {sheet.type === 'new' && <NewBooking ctx={ctx} customerId={sheet.customerId} />}
          {sheet.type === 'chat' && <ChatSheet id={sheet.id} ctx={ctx} />}
          {sheet.type === 'edit' && <EditBooking id={sheet.id} ctx={ctx} />}
          {sheet.type === 'vehicle' && <VehicleForm id={sheet.id} ctx={ctx} />}
          {sheet.type === 'settings' && <Settings ctx={ctx} onLogout={logout} />}
        </Sheet>
      )}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </>
  );
}
