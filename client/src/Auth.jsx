import { useState } from 'react';
import { api, setToken } from './api.js';

export function Auth({ onDone }) {
  const [mode, setMode] = useState('login');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    setErr('');
    setBusy(true);
    try {
      const { token } = await api.post(mode === 'login' ? '/auth/login' : '/auth/register', d);
      setToken(token);
      onDone();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="logo" aria-hidden="true">PZ</div>
      <h2>{mode === 'login' ? 'Log in to PingZest' : 'Create your account'}</h2>
      <p className="sub">Bookings, pickups, returns and Google reviews for your rental business.</p>
      <form onSubmit={submit}>
        <label htmlFor="em">Email</label>
        <input id="em" name="email" type="email" autoComplete="email" required />
        <label htmlFor="pw">Password</label>
        <input id="pw" name="password" type="password" minLength={8} required
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        {err && <div className="err" role="alert">{err}</div>}
        <div className="btns">
          <button className="btn p full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}</button>
        </div>
      </form>
      <button className="linkbtn" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }}>
        {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Log in'}
      </button>
      <p className="note">Demo login after running <code>npm run seed</code>: demo@pingzest.local / demo1234</p>
    </div>
  );
}

export function Setup({ onDone, onLogout }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    setErr('');
    setBusy(true);
    try {
      await api.post('/business', { ...d, sampleFleet: !!d.sampleFleet });
      onDone();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="logo" aria-hidden="true">PZ</div>
      <h2>Set up your business</h2>
      <p className="sub">Takes a minute. You can change all of this later in Settings.</p>
      <form onSubmit={submit}>
        <label htmlFor="bn">Business name</label>
        <input id="bn" name="name" required placeholder="Goa Car & Bike Rentals" />
        <label htmlFor="ba">Area</label>
        <input id="ba" name="area" placeholder="Sanquelim, Goa" />
        <label htmlFor="bp">Business WhatsApp number</label>
        <input id="bp" name="waPhone" inputMode="tel" required placeholder="98XXXXXXXX" />
        <label htmlFor="pid">Google review link or Place ID (optional)</label>
        <input id="pid" name="placeId" placeholder="https://g.page/r/…/review or ChIJ…" autoComplete="off" />
        <label className="check" style={{ marginTop: 14 }}>
          <input type="checkbox" name="sampleFleet" defaultChecked /> Add a sample fleet to try things out
        </label>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="btns"><button className="btn p full" disabled={busy}>{busy ? 'Saving…' : 'Start using PingZest'}</button></div>
      </form>
      <button className="linkbtn" onClick={onLogout}>Log out</button>
    </div>
  );
}
