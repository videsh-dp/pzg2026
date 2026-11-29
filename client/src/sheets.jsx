import { useState } from 'react';
import { api } from './api.js';
import { Photo, StatusChip, VehicleTag } from './components.jsx';
import {
  STEPS, TEMPLATES, inr, num, fmt, days, at, toLocalInput, waLink, fillMessage, template, compressImage,
} from './util.js';

function Inspection({ title, x }) {
  if (!x) return null;
  return (
    <>
      <h3>{title}</h3>
      <div className="card">
        <dl className="kv">
          <dt>Fuel</dt><dd>{x.fuel}</dd>
          <dt>Odometer</dt><dd>{num(x.km)} km</dd>
          {x.lic !== undefined && <><dt>Licence</dt><dd>{x.lic ? 'Checked' : 'Not checked'}{x.licNo ? ' · ' + x.licNo : ''}</dd></>}
          {x.refund !== undefined && <><dt>Refunded</dt><dd>{inr(x.refund)}</dd></>}
          {x.notes && <><dt>Notes</dt><dd>{x.notes}</dd></>}
        </dl>
        {x.photos?.length > 0 && <div className="thumbs">{x.photos.map((id) => <Photo key={id} id={id} />)}</div>}
      </div>
    </>
  );
}

export function BookingSheet({ id, ctx }) {
  const b = ctx.data.bookings.find((x) => x.id === id);
  if (!b) return <p className="meta">This booking is no longer available.</p>;
  const c = ctx.customer(b.customerId);
  const v = ctx.vehicle(b.vehicleId);
  const biz = ctx.data.business;
  const step = STEPS.findIndex((s) => s[0] === b.status);
  const msg = (kind) => fillMessage(biz, kind, { customer: c, vehicle: v, booking: b });
  const log = (kind) => ctx.run(() => api.post('/messages', { bookingId: b.id, kind }));
  const setStatus = (status, ok) => ctx.run(() => api.patch(`/bookings/${b.id}`, { status }), ok);
  const history = ctx.data.messages.filter((m) => m.bookingId === b.id).slice().reverse();
  const d = days(b.startAt, b.endAt);

  const next = {
    enquiry: <button className="btn p full" onClick={() => setStatus('confirmed', 'Confirmed. Send the confirmation message next.')}>Confirm booking</button>,
    confirmed: <button className="btn p full" onClick={() => ctx.open({ type: 'check', id: b.id, kind: 'pick' })}>Start pickup checklist</button>,
    picked: <button className="btn p full" onClick={() => ctx.open({ type: 'check', id: b.id, kind: 'ret' })}>Start return checklist</button>,
    returned: (
      <a className="btn p full" target="_blank" rel="noopener noreferrer" href={waLink(c.phone, msg('review'))}
        onClick={() => ctx.run(async () => {
          await api.post('/messages', { bookingId: b.id, kind: 'review' });
          await api.patch(`/bookings/${b.id}`, { status: 'closed' });
        }, 'Review request opened. Booking closed.')}>
        Ask for Google review &amp; close
      </a>
    ),
  }[b.status];

  return (
    <>
      <p className="sub">+{c.phone} · {c.source}</p>
      {b.status === 'cancelled' ? <StatusChip status="cancelled" /> : (
        <>
          <div className="steps">{STEPS.map((s, j) => <i key={s[0]} className={j <= step ? 'on' : ''} />)}</div>
          <div className="stepl">{STEPS.map((s) => <span key={s[0]}>{s[1]}</span>)}</div>
        </>
      )}
      <div className="card" style={{ marginTop: 14 }}>
        <VehicleTag vehicle={v} style={{ margin: '0 0 8px' }} />
        <dl className="kv">
          <dt>Pickup</dt><dd>{fmt(b.startAt)}</dd>
          <dt>Return</dt><dd>{fmt(b.endAt)}</dd>
          <dt>Where</dt><dd>{b.pickupPoint}</dd>
          <dt>Amount</dt><dd>{inr(b.amount)} · {d} day{d > 1 ? 's' : ''}</dd>
          <dt>Deposit</dt><dd>{inr(b.deposit)}</dd>
        </dl>
      </div>
      {next}

      <h3>Send on WhatsApp</h3>
      <div className="btns" style={{ marginTop: 0 }}>
        {['confirm', 'pickup', 'ret', 'refund', 'review'].map((k) => (
          <a key={k} className="btn wa sm" target="_blank" rel="noopener noreferrer" href={waLink(c.phone, msg(k))} onClick={() => log(k)}>
            {TEMPLATES[k][0]}
          </a>
        ))}
      </div>
      <p className="meta">Opens WhatsApp with the message ready. You tap send.</p>

      <Inspection title="Pickup check" x={b.pick} />
      <Inspection title="Return check" x={b.ret} />

      <h3>Activity</h3>
      {history.length ? (
        <ul className="log">{history.map((m) => <li key={m.id}>{TEMPLATES[m.kind]?.[0] || m.kind} sent · {fmt(m.sentAt)}</li>)}</ul>
      ) : <p className="meta">No messages yet</p>}

      {!['closed', 'cancelled'].includes(b.status) && (
        <div className="btns">
          <button className="btn sm" onClick={async () => { if (await setStatus('cancelled', 'Booking cancelled')) ctx.close(); }}>Cancel booking</button>
        </div>
      )}
    </>
  );
}

const FUEL = ['Full', '3/4', '1/2', '1/4', 'Reserve'];

export function Checklist({ id, kind, ctx }) {
  const b = ctx.data.bookings.find((x) => x.id === id);
  const [photos, setPhotos] = useState([]); // { blob, url }
  const [busy, setBusy] = useState(false);
  if (!b) return null;
  const p = b.pick;

  async function onFiles(e) {
    const files = [...e.target.files].slice(0, 4);
    ctx.toast('Processing photos…');
    const out = [];
    for (const f of files) {
      const blob = await compressImage(f);
      if (blob) out.push({ blob, url: URL.createObjectURL(blob) });
    }
    setPhotos((prev) => [...prev, ...out].slice(-4));
  }

  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    const ok = await ctx.run(async () => {
      const ids = [];
      for (const ph of photos) ids.push((await api.post(`/photos?bookingId=${b.id}`, ph.blob)).id);
      const rec = { fuel: d.fuel, km: Number(d.km), notes: d.notes || '', photos: ids };
      if (kind === 'pick') {
        await api.patch(`/bookings/${b.id}`, { status: 'picked', pick: { ...rec, lic: !!d.lic, licNo: d.licNo || '' } });
      } else {
        await api.patch(`/bookings/${b.id}`, { status: 'returned', ret: { ...rec, refund: Number(d.refund || 0) } });
      }
    }, kind === 'pick' ? 'Keys handed over. Trip started.' : 'Return saved. Send the deposit message, then ask for a review.');
    setBusy(false);
    if (ok) {
      photos.forEach((ph) => URL.revokeObjectURL(ph.url));
      ctx.open({ type: 'booking', id: b.id });
    }
  }

  return (
    <form onSubmit={submit}>
      <p className="sub">{ctx.customer(b.customerId).name} · {ctx.vehicle(b.vehicleId).name}</p>
      {kind === 'ret' && p && (
        <div className="card">
          <div className="meta">At pickup: fuel <b>{p.fuel}</b> · {num(p.km)} km{p.notes ? ' · ' + p.notes : ''}</div>
          {p.photos?.length > 0 && <div className="thumbs">{p.photos.map((pid) => <Photo key={pid} id={pid} alt="Pickup photo" />)}</div>}
        </div>
      )}
      <div className="two">
        <div><label htmlFor="fu">Fuel level</label><select id="fu" name="fuel">{FUEL.map((f) => <option key={f}>{f}</option>)}</select></div>
        <div><label htmlFor="km">Odometer (km)</label><input id="km" name="km" type="number" inputMode="numeric" required min={kind === 'ret' && p ? p.km : 0} /></div>
      </div>
      {kind === 'pick' ? (
        <>
          <label className="check" style={{ marginTop: 14 }}><input type="checkbox" name="lic" required /> Original driving licence checked</label>
          <label htmlFor="ln">Licence number</label>
          <input id="ln" name="licNo" autoComplete="off" placeholder="As printed on the licence" />
        </>
      ) : (
        <>
          <label htmlFor="rf">Deposit to refund (₹)</label>
          <input id="rf" name="refund" type="number" inputMode="numeric" defaultValue={b.deposit} required min="0" />
        </>
      )}
      <label htmlFor="nt">{kind === 'pick' ? 'Existing scratches or dents' : 'Damage, cleaning or missing items'}</label>
      <textarea id="nt" name="notes" />
      <label htmlFor="ph">Photos (front, back, both sides)</label>
      <input id="ph" type="file" accept="image/*" multiple onChange={onFiles} />
      <div className="thumbs">{photos.map((ph) => <img key={ph.url} src={ph.url} alt="Photo preview" />)}</div>
      <div className="btns">
        <button className="btn p full" disabled={busy}>{busy ? 'Saving…' : kind === 'pick' ? 'Save & hand over keys' : 'Save return'}</button>
      </div>
    </form>
  );
}

export function NewBooking({ ctx }) {
  const { vehicles, customers } = ctx.data;
  const [cid, setCid] = useState('new');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    const body = {
      vehicleId: d.vehicleId,
      startAt: new Date(d.startAt).toISOString(),
      endAt: new Date(d.endAt).toISOString(),
      pickupPoint: d.pickupPoint,
      amount: d.amount ? Number(d.amount) : undefined,
      deposit: Number(d.deposit || 0),
      status: d.status,
    };
    if (cid === 'new') body.newCustomer = { name: d.name, phone: d.phone, source: d.source, marketingOptIn: !!d.optin };
    else body.customerId = cid;
    setBusy(true);
    let created;
    const ok = await ctx.run(async () => { created = await api.post('/bookings', body); }, 'Booking saved');
    setBusy(false);
    if (ok) ctx.open({ type: 'booking', id: created.id });
  }

  if (!vehicles.length) {
    return (
      <>
        <p className="meta">Add at least one vehicle before creating a booking.</p>
        <div className="btns"><button className="btn p" onClick={() => ctx.open({ type: 'vehicle' })}>Add vehicle</button></div>
      </>
    );
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="cs">Customer</label>
      <select id="cs" value={cid} onChange={(e) => setCid(e.target.value)}>
        <option value="new">+ New customer</option>
        {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {cid === 'new' && (
        <>
          <div className="two">
            <div><label htmlFor="cn">Name</label><input id="cn" name="name" required /></div>
            <div><label htmlFor="cp">WhatsApp number</label><input id="cp" name="phone" inputMode="tel" required placeholder="98XXXXXXXX" /></div>
          </div>
          <label htmlFor="src">Found you through</label>
          <select id="src" name="source">
            <option value="google">Google listing</option>
            <option value="qr">QR code</option>
            <option value="repeat">Repeat customer</option>
            <option value="justdial">Justdial</option>
            <option value="walkin">Walk-in</option>
          </select>
          <label className="check" style={{ marginTop: 12 }}><input type="checkbox" name="optin" defaultChecked /> Agreed to receive offers</label>
        </>
      )}
      <label htmlFor="vh">Vehicle</label>
      <select id="vh" name="vehicleId">{vehicles.map((v) => <option key={v.id} value={v.id}>{v.name} · {inr(v.dailyRate)}/day</option>)}</select>
      <div className="two">
        <div><label htmlFor="st">Pickup</label><input id="st" name="startAt" type="datetime-local" defaultValue={toLocalInput(at(1, 10))} required /></div>
        <div><label htmlFor="en">Return</label><input id="en" name="endAt" type="datetime-local" defaultValue={toLocalInput(at(3, 10))} required /></div>
      </div>
      <label htmlFor="pk">Pickup point</label>
      <input id="pk" name="pickupPoint" defaultValue="Shop" required />
      <div className="two">
        <div><label htmlFor="am">Amount (₹)</label><input id="am" name="amount" type="number" inputMode="numeric" min="0" placeholder="Auto from daily rate" /></div>
        <div><label htmlFor="dp">Deposit (₹)</label><input id="dp" name="deposit" type="number" inputMode="numeric" min="0" defaultValue="3000" /></div>
      </div>
      <label htmlFor="ss">Status</label>
      <select id="ss" name="status"><option value="enquiry">Enquiry (not confirmed)</option><option value="confirmed">Confirmed</option></select>
      <div className="btns"><button className="btn p full" disabled={busy}>{busy ? 'Saving…' : 'Save booking'}</button></div>
    </form>
  );
}

export function AddVehicle({ ctx }) {
  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    if (await ctx.run(() => api.post('/vehicles', { ...d, dailyRate: Number(d.dailyRate) }), 'Vehicle added')) ctx.close();
  }
  return (
    <form onSubmit={submit}>
      <label htmlFor="vn">Model</label><input id="vn" name="name" required placeholder="Maruti Swift" />
      <label htmlFor="vr">Registration</label><input id="vr" name="regNo" required placeholder="GA-04-X-0000" />
      <div className="two">
        <div><label htmlFor="vt">Type</label><select id="vt" name="type"><option value="car">Car</option><option value="bike">Bike / scooter</option></select></div>
        <div><label htmlFor="vrate">Daily rate (₹)</label><input id="vrate" name="dailyRate" type="number" inputMode="numeric" min="0" required /></div>
      </div>
      <div className="btns"><button className="btn p full">Add vehicle</button></div>
    </form>
  );
}

export function Settings({ ctx, onLogout }) {
  const biz = ctx.data.business;
  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    const templates = Object.fromEntries(Object.keys(TEMPLATES).map((k) => [k, (d['t-' + k] || '').trim() || TEMPLATES[k][1]]));
    const ok = await ctx.run(() => api.patch('/business', { name: d.name, area: d.area, waPhone: d.waPhone, placeId: d.placeId.trim(), templates }), 'Settings saved');
    if (ok) ctx.close();
  }
  return (
    <>
      <form onSubmit={submit}>
        <label htmlFor="bn">Business name</label><input id="bn" name="name" defaultValue={biz.name} required />
        <label htmlFor="ba">Area</label><input id="ba" name="area" defaultValue={biz.area} />
        <label htmlFor="bp">Business WhatsApp number</label><input id="bp" name="waPhone" inputMode="tel" defaultValue={biz.waPhone} required />
        <label htmlFor="pid">Google review link or Place ID</label><input id="pid" name="placeId" defaultValue={biz.placeId} placeholder="https://g.page/r/…/review or ChIJ…" autoComplete="off" />
        <p className="meta">Easiest: on your Business Profile tap Ask for reviews (or Get more reviews), copy the link and paste it here. Or use Google's Place ID Finder: <a className="link" target="_blank" rel="noopener noreferrer" href="https://developers.google.com/maps/documentation/places/web-service/place-id">developers.google.com › place-id</a></p>
        <h3>Message templates</h3>
        <p className="meta">Use {'{name} {vehicle} {start} {end} {pickup} {deposit} {refund} {review_link} {business}'}</p>
        {Object.keys(TEMPLATES).map((k) => (
          <div key={k}>
            <label htmlFor={'t-' + k}>{TEMPLATES[k][0]}</label>
            <textarea id={'t-' + k} name={'t-' + k} defaultValue={template(biz, k)} />
          </div>
        ))}
        <div className="btns"><button className="btn p full">Save settings</button></div>
      </form>
      <h3>Account</h3>
      <div className="btns"><button className="btn sm" onClick={onLogout}>Log out</button></div>
    </>
  );
}
