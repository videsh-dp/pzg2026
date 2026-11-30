import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { runEmbeddedSignup } from './esignup.js';
import { api } from './api.js';
import { Photo, StatusChip, VehicleTag } from './components.jsx';
import {
  STEPS, TEMPLATES, KIND_LABEL, VIA_LABEL, inr, num, fmt, dm, days, at, toLocalInput, waLink, fillMessage, template, compressImage,
  clashes, suggestedMessage,
} from './util.js';

const MSG_KINDS = ['confirm', 'pickup', 'ret', 'refund', 'review'];

function Inspection({ title, x }) {
  if (!x) return null;
  return (
    <div className="card">
      <div className="name" style={{ marginBottom: 6 }}>{title}</div>
      <dl className="kv">
        <dt>Fuel</dt><dd>{x.fuel}</dd>
        <dt>Odometer</dt><dd>{num(x.km)} km</dd>
        {x.lic !== undefined && <><dt>Licence</dt><dd>{x.lic ? 'Checked' : 'Not checked'}{x.licNo ? ' · ' + x.licNo : ''}</dd></>}
        {x.refund !== undefined && <><dt>Refunded</dt><dd>{inr(x.refund)}</dd></>}
        {x.notes && <><dt>Notes</dt><dd>{x.notes}</dd></>}
      </dl>
      {x.photos?.length > 0 && <div className="thumbs">{x.photos.map((id) => <Photo key={id} id={id} />)}</div>}
    </div>
  );
}

function Licence({ v }) {
  if (!v) return null;
  return (
    <div className="card">
      <div className="name" style={{ marginBottom: 6 }}>Licence details (from WhatsApp)</div>
      <dl className="kv">
        <dt>Name</dt><dd>{v.licName}</dd>
        <dt>Number</dt><dd>{v.licNo}</dd>
        <dt>Valid until</dt><dd>{dm(v.licExpiry)} {new Date(v.licExpiry).getFullYear()}</dd>
      </dl>
      <p className="meta" style={{ margin: '6px 0 0' }}>Check the original at pickup. Deleted 30 days after the trip.</p>
    </div>
  );
}

function historyLine(m) {
  const extra = [VIA_LABEL[m.via], m.status === 'failed' ? `failed: ${m.error}` : ['delivered', 'read'].includes(m.status) ? m.status : '']
    .filter(Boolean).join(' · ');
  return `${KIND_LABEL[m.kind] || m.kind} · ${fmt(m.sentAt)}${extra ? ' · ' + extra : ''}`;
}

// ───────────── Booking detail ─────────────

export function BookingSheet({ id, ctx }) {
  const b = ctx.data.bookings.find((x) => x.id === id);
  if (!b) return <p className="meta">This booking is no longer available.</p>;
  const c = ctx.customer(b.customerId);
  const v = ctx.vehicle(b.vehicleId);
  const biz = ctx.data.business;
  const step = STEPS.findIndex((s) => s[0] === b.status);
  const history = ctx.data.messages.filter((m) => m.bookingId === b.id);
  const sent = new Set(history.map((m) => m.kind));
  const suggest = suggestedMessage(b, sent);
  const msg = (kind) => fillMessage(biz, kind, { customer: c, vehicle: v, booking: b });
  const log = (kind) => ctx.run(() => api.post('/messages', { bookingId: b.id, kind }));
  const setStatus = (status, ok) => ctx.run(() => api.patch(`/bookings/${b.id}`, { status }), ok);
  const d = days(b.startAt, b.endAt);
  const open = !['closed', 'cancelled'].includes(b.status);
  const canForm = !!biz.waCloud?.flows?.verify && !b.verify && ['enquiry', 'confirmed'].includes(b.status);
  const sendForm = () => ctx.run(() => api.post('/whatsapp/send', { bookingId: b.id, kind: 'verify' }), 'Licence form sent on WhatsApp');

  const next = {
    enquiry: <button className="btn p full" onClick={() => setStatus('confirmed', 'Booking confirmed')}>Confirm booking</button>,
    confirmed: <button className="btn p full" onClick={() => ctx.open({ type: 'check', id: b.id, kind: 'pick' })}>Hand over · pickup checklist</button>,
    picked: <button className="btn p full" onClick={() => ctx.open({ type: 'check', id: b.id, kind: 'ret' })}>Vehicle back · return checklist</button>,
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
      <div className="contact">
        <span className="meta">+{c.phone} · {c.source}{b.createdVia === 'whatsapp_form' ? ' · booked on WhatsApp' : ''}</span>
        <a className="btn sm" href={`tel:+${c.phone}`}>Call</a>
        <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={waLink(c.phone)}>Chat</a>
      </div>

      {b.status === 'cancelled' ? <StatusChip status="cancelled" /> : (
        <>
          <div className="steps">{STEPS.map((s, j) => <i key={s[0]} className={j <= step ? 'on' : ''} />)}</div>
          <div className="stepl">{STEPS.map((s, j) => <span key={s[0]} className={j === step ? 'cur' : ''}>{s[1]}</span>)}</div>
        </>
      )}

      <div className="card" style={{ marginTop: 14 }}>
        <div className="row" style={{ alignItems: 'center', marginBottom: 8 }}>
          <VehicleTag vehicle={v} style={{ margin: 0 }} />
          {open && <button className="linkbtn" style={{ marginLeft: 'auto', padding: 0, minHeight: 32 }} onClick={() => ctx.open({ type: 'edit', id: b.id })}>Edit</button>}
        </div>
        <dl className="kv">
          <dt>Pickup</dt><dd>{fmt(b.startAt)}</dd>
          <dt>Return</dt><dd>{fmt(b.endAt)}</dd>
          <dt>Where</dt><dd>{b.pickupPoint || '—'}</dd>
          <dt>Amount</dt><dd>{inr(b.amount)} · {d} day{d > 1 ? 's' : ''}</dd>
          <dt>Deposit</dt><dd>{inr(b.deposit)}</dd>
        </dl>
      </div>

      {next}

      {suggest && (
        <a className="suggest" target="_blank" rel="noopener noreferrer" href={waLink(c.phone, msg(suggest))} onClick={() => log(suggest)}>
          <span><b>Send: {TEMPLATES[suggest][0]}</b><small>Opens WhatsApp with the message ready</small></span>
          <span aria-hidden="true">→</span>
        </a>
      )}

      <details className="more">
        <summary>Other WhatsApp messages</summary>
        <div className="btns" style={{ marginTop: 10 }}>
          {MSG_KINDS.map((k) => (
            <a key={k} className="btn sm" target="_blank" rel="noopener noreferrer" href={waLink(c.phone, msg(k))} onClick={() => log(k)}>
              {sent.has(k) ? '✓ ' : ''}{TEMPLATES[k][0]}
            </a>
          ))}
          {canForm && <button className="btn wa sm" onClick={sendForm}>{sent.has('verify') ? '✓ ' : ''}Send licence form</button>}
        </div>
        {canForm && <p className="meta">The licence form opens inside WhatsApp. The customer types their licence number and expiry date, and the details appear here.</p>}
      </details>

      {(b.pick || b.ret || b.verify) && (
        <details className="more" open={!!b.verify && b.status === 'confirmed'}>
          <summary>Licence, pickup &amp; return checks</summary>
          <div style={{ marginTop: 10 }}>
            <Licence v={b.verify} />
            <Inspection title="At pickup" x={b.pick} />
            <Inspection title="At return" x={b.ret} />
          </div>
        </details>
      )}

      <details className="more">
        <summary>Message history ({history.length})</summary>
        {history.length ? (
          <ul className="log" style={{ marginTop: 10 }}>{history.slice().reverse().map((m) => <li key={m.id} className={m.status === 'failed' ? 'bad' : ''}>{historyLine(m)}</li>)}</ul>
        ) : <p className="meta">No messages yet</p>}
      </details>

      {open && (
        <button className="linkbtn danger" onClick={async () => { if (await setStatus('cancelled', 'Booking cancelled')) ctx.close(); }}>
          Cancel this booking
        </button>
      )}
    </>
  );
}

// ───────────── Vehicle picker with availability ─────────────

function VehicleSelect({ ctx, value, onChange, startAt, endAt, exceptId }) {
  const list = useMemo(() => ctx.data.vehicles.filter((v) => v.active !== false || v.id === value), [ctx.data.vehicles, value]);
  const busy = useMemo(() => {
    const m = new Map();
    if (startAt && endAt && new Date(endAt) > new Date(startAt)) {
      for (const v of list) {
        const cl = clashes(ctx.data.bookings, v.id, startAt, endAt, exceptId);
        if (cl.length) m.set(v.id, cl[0]);
      }
    }
    return m;
  }, [list, startAt, endAt, exceptId, ctx.data.bookings]);
  const clash = busy.get(value);
  return (
    <>
      <select id="vh" name="vehicleId" value={value} onChange={(e) => onChange(e.target.value)}>
        {list.map((v) => (
          <option key={v.id} value={v.id}>{v.name} · {inr(v.dailyRate)}/day{busy.has(v.id) ? ' — booked' : ''}</option>
        ))}
      </select>
      {clash && <p className="warn">Already booked by {ctx.customer(clash.customerId).name} ({fmt(clash.startAt)} – {fmt(clash.endAt)}). Pick another vehicle or change the dates.</p>}
    </>
  );
}

function DateRange({ startAt, endAt, setStart, setEnd }) {
  return (
    <div className="two">
      <div><label htmlFor="st">Pickup</label><input id="st" name="startAt" type="datetime-local" value={startAt} onChange={(e) => setStart(e.target.value)} required /></div>
      <div><label htmlFor="en">Return</label><input id="en" name="endAt" type="datetime-local" value={endAt} onChange={(e) => setEnd(e.target.value)} required /></div>
    </div>
  );
}

// ───────────── New booking ─────────────

export function NewBooking({ ctx, customerId }) {
  const { customers } = ctx.data;
  const fleet = ctx.data.vehicles.filter((v) => v.active !== false);
  const preset = customerId && customers.some((c) => c.id === customerId);
  const [mode, setMode] = useState(preset ? 'old' : 'new');
  const [cid, setCid] = useState(preset ? customerId : customers[0]?.id || '');
  const [vid, setVid] = useState(fleet[0]?.id || '');
  const [startAt, setStart] = useState(toLocalInput(at(1, 10)));
  const [endAt, setEnd] = useState(toLocalInput(at(3, 10)));
  const [busy, setBusy] = useState(false);
  const v = fleet.find((x) => x.id === vid);
  const valid = new Date(endAt) > new Date(startAt);
  const n = valid ? days(startAt, endAt) : 0;
  const auto = v ? n * v.dailyRate : 0;

  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    if (!valid) { ctx.toast('Return must be after pickup'); return; }
    const body = {
      vehicleId: vid,
      startAt: new Date(startAt).toISOString(),
      endAt: new Date(endAt).toISOString(),
      pickupPoint: d.pickupPoint,
      amount: d.amount ? Number(d.amount) : undefined,
      deposit: Number(d.deposit || 0),
      status: d.status,
    };
    if (mode === 'new') body.newCustomer = { name: d.name, phone: d.phone, source: d.source, marketingOptIn: !!d.optin };
    else body.customerId = cid;
    setBusy(true);
    let created;
    const ok = await ctx.run(async () => { created = await api.post('/bookings', body); }, 'Booking saved');
    setBusy(false);
    if (ok) ctx.open({ type: 'booking', id: created.id });
  }

  if (!fleet.length) {
    return (
      <>
        <p className="meta">Add at least one vehicle before creating a booking.</p>
        <div className="btns"><button className="btn p" onClick={() => ctx.open({ type: 'vehicle' })}>Add vehicle</button></div>
      </>
    );
  }

  return (
    <form onSubmit={submit}>
      {customers.length > 0 && (
        <div className="seg" role="tablist" aria-label="Customer">
          <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>New customer</button>
          <button type="button" role="tab" aria-selected={mode === 'old'} className={mode === 'old' ? 'on' : ''} onClick={() => setMode('old')}>Existing</button>
        </div>
      )}
      {mode === 'new' ? (
        <div className="two">
          <div><label htmlFor="cn">Name</label><input id="cn" name="name" required autoComplete="off" /></div>
          <div><label htmlFor="cp">WhatsApp number</label><input id="cp" name="phone" inputMode="tel" required placeholder="98XXXXXXXX" autoComplete="off" /></div>
        </div>
      ) : (
        <>
          <label htmlFor="cs">Customer</label>
          <select id="cs" value={cid} onChange={(e) => setCid(e.target.value)}>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name} · +{c.phone}</option>)}
          </select>
        </>
      )}

      <DateRange startAt={startAt} endAt={endAt} setStart={setStart} setEnd={setEnd} />
      <label htmlFor="vh">Vehicle</label>
      <VehicleSelect ctx={ctx} value={vid} onChange={setVid} startAt={startAt} endAt={endAt} />
      <label htmlFor="pk">Pickup point</label>
      <input id="pk" name="pickupPoint" defaultValue="Shop" required />
      {v && valid && (
        <p className="meta" style={{ margin: '10px 0 0' }}>
          Amount <b>{inr(auto)}</b> · {inr(v.dailyRate)} × {n} day{n > 1 ? 's' : ''}
        </p>
      )}

      <details className="more">
        <summary>More options (amount, deposit, status, source)</summary>
        <div className="two">
          <div><label htmlFor="am">Amount (₹)</label><input id="am" name="amount" type="number" inputMode="numeric" min="0" placeholder={String(auto)} /></div>
          <div><label htmlFor="dp">Deposit (₹)</label><input id="dp" name="deposit" type="number" inputMode="numeric" min="0" defaultValue="3000" /></div>
        </div>
        <label htmlFor="ss">Status</label>
        <select id="ss" name="status" defaultValue="confirmed"><option value="confirmed">Confirmed</option><option value="enquiry">Enquiry (not confirmed yet)</option></select>
        {mode === 'new' && (
          <>
            <label htmlFor="src">Found you through</label>
            <select id="src" name="source" defaultValue="google">
              <option value="google">Google listing</option><option value="qr">QR code</option><option value="repeat">Repeat customer</option>
              <option value="justdial">Justdial</option><option value="walkin">Walk-in</option><option value="other">Other</option>
            </select>
            <label className="check" style={{ marginTop: 12 }}><input type="checkbox" name="optin" defaultChecked /> Agreed to receive offers</label>
          </>
        )}
      </details>

      <div className="btns"><button className="btn p full" disabled={busy}>{busy ? 'Saving…' : 'Save booking'}</button></div>
    </form>
  );
}

// ───────────── Edit booking ─────────────

export function EditBooking({ id, ctx }) {
  const b = ctx.data.bookings.find((x) => x.id === id);
  const [vid, setVid] = useState(b?.vehicleId || '');
  const [startAt, setStart] = useState(b ? toLocalInput(b.startAt) : '');
  const [endAt, setEnd] = useState(b ? toLocalInput(b.endAt) : '');
  if (!b) return null;

  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    if (new Date(endAt) <= new Date(startAt)) { ctx.toast('Return must be after pickup'); return; }
    const ok = await ctx.run(() => api.patch(`/bookings/${b.id}`, {
      vehicleId: vid, startAt: new Date(startAt).toISOString(), endAt: new Date(endAt).toISOString(),
      pickupPoint: d.pickupPoint, amount: Number(d.amount || 0), deposit: Number(d.deposit || 0),
    }), 'Booking updated');
    if (ok) ctx.open({ type: 'booking', id: b.id });
  }

  return (
    <form onSubmit={submit}>
      <p className="sub">{ctx.customer(b.customerId).name}</p>
      <DateRange startAt={startAt} endAt={endAt} setStart={setStart} setEnd={setEnd} />
      <label htmlFor="vh">Vehicle</label>
      <VehicleSelect ctx={ctx} value={vid} onChange={setVid} startAt={startAt} endAt={endAt} exceptId={b.id} />
      <label htmlFor="pk">Pickup point</label>
      <input id="pk" name="pickupPoint" defaultValue={b.pickupPoint} />
      <div className="two">
        <div><label htmlFor="am">Amount (₹)</label><input id="am" name="amount" type="number" inputMode="numeric" min="0" defaultValue={b.amount} /></div>
        <div><label htmlFor="dp">Deposit (₹)</label><input id="dp" name="deposit" type="number" inputMode="numeric" min="0" defaultValue={b.deposit} /></div>
      </div>
      <div className="btns">
        <button className="btn p full">Save changes</button>
        <button type="button" className="btn full" onClick={() => ctx.open({ type: 'booking', id: b.id })}>Back</button>
      </div>
    </form>
  );
}

// ───────────── Pickup / return checklist ─────────────

const FUEL = ['Full', '3/4', '1/2', '1/4', 'Reserve'];

export function Checklist({ id, kind, ctx }) {
  const b = ctx.data.bookings.find((x) => x.id === id);
  const [photos, setPhotos] = useState([]); // { blob, url }
  const [busy, setBusy] = useState(false);
  if (!b) return null;
  const p = b.pick;

  async function onFiles(e) {
    const files = [...e.target.files].slice(0, 4);
    if (!files.length) return;
    ctx.toast('Processing photos…');
    const out = [];
    for (const f of files) {
      const blob = await compressImage(f);
      if (blob) out.push({ blob, url: URL.createObjectURL(blob) });
    }
    setPhotos((prev) => [...prev, ...out].slice(-4));
    e.target.value = '';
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
    }, kind === 'pick' ? 'Keys handed over. Trip started.' : 'Return saved');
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
        <div><label htmlFor="fu">Fuel level</label><select id="fu" name="fuel" defaultValue={kind === 'ret' && p ? p.fuel : 'Full'}>{FUEL.map((f) => <option key={f}>{f}</option>)}</select></div>
        <div><label htmlFor="km">Odometer (km)</label><input id="km" name="km" type="number" inputMode="numeric" required min={kind === 'ret' && p ? p.km : 0} /></div>
      </div>
      {kind === 'pick' ? (
        <>
          <label className="check" style={{ marginTop: 14 }}><input type="checkbox" name="lic" required /> Original driving licence checked</label>
          <label htmlFor="ln">Licence number (optional)</label>
          <input id="ln" name="licNo" autoComplete="off" defaultValue={b.verify?.licNo || ''} />
        </>
      ) : (
        <>
          <label htmlFor="rf">Deposit to refund (₹)</label>
          <input id="rf" name="refund" type="number" inputMode="numeric" defaultValue={b.deposit} required min="0" />
        </>
      )}
      <label htmlFor="ph" className="photo-drop">
        <span><b>Add photos</b><small>Front, back and both sides · up to 4</small></span>
        <span aria-hidden="true">+</span>
      </label>
      <input id="ph" type="file" accept="image/*" multiple onChange={onFiles} className="sr" />
      {photos.length > 0 && <div className="thumbs">{photos.map((ph) => <img key={ph.url} src={ph.url} alt="Photo preview" />)}</div>}
      <details className="more">
        <summary>{kind === 'pick' ? 'Note existing scratches or dents' : 'Note damage, cleaning or missing items'}</summary>
        <textarea id="nt" name="notes" aria-label="Notes" style={{ marginTop: 10 }} />
      </details>
      <div className="btns">
        <button className="btn p full" disabled={busy}>{busy ? 'Saving…' : kind === 'pick' ? 'Save & hand over keys' : 'Save return'}</button>
      </div>
    </form>
  );
}

// ───────────── Vehicles ─────────────

export function VehicleForm({ id, ctx }) {
  const v = id ? ctx.data.vehicles.find((x) => x.id === id) : null;
  const [confirmRemove, setConfirmRemove] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    const body = { ...d, dailyRate: Number(d.dailyRate) };
    const ok = await ctx.run(() => (v ? api.patch(`/vehicles/${v.id}`, body) : api.post('/vehicles', body)), v ? 'Vehicle updated' : 'Vehicle added');
    if (ok) ctx.close();
  }
  async function remove() {
    if (!confirmRemove) { setConfirmRemove(true); return; }
    if (await ctx.run(() => api.patch(`/vehicles/${v.id}`, { active: false }), 'Vehicle removed from fleet')) ctx.close();
  }
  return (
    <form onSubmit={submit}>
      <label htmlFor="vn">Model</label><input id="vn" name="name" required placeholder="Maruti Swift" defaultValue={v?.name} />
      <label htmlFor="vr">Registration</label><input id="vr" name="regNo" required placeholder="GA-04-X-0000" defaultValue={v?.regNo} />
      <div className="two">
        <div><label htmlFor="vt">Type</label><select id="vt" name="type" defaultValue={v?.type || 'car'}><option value="car">Car</option><option value="bike">Bike / scooter</option></select></div>
        <div><label htmlFor="vrate">Daily rate (₹)</label><input id="vrate" name="dailyRate" type="number" inputMode="numeric" min="0" required defaultValue={v?.dailyRate} /></div>
      </div>
      <div className="btns"><button className="btn p full">{v ? 'Save changes' : 'Add vehicle'}</button></div>
      {v && (
        <button type="button" className="linkbtn danger" onClick={remove}>
          {confirmRemove ? 'Tap again to remove from fleet' : 'Remove from fleet'}
        </button>
      )}
    </form>
  );
}

// ───────────── Settings ─────────────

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
        <label htmlFor="pid">Google review link or Place ID</label><input id="pid" name="placeId" defaultValue={biz.placeId} placeholder="https://g.page/r/…/review" autoComplete="off" />
        <p className="meta">On your Business Profile tap <b>Ask for reviews</b>, copy the link and paste it here.</p>
        <details className="more">
          <summary>WhatsApp message wording</summary>
          <p className="meta">You can use {'{name} {vehicle} {start} {end} {pickup} {deposit} {refund} {review_link} {business}'}</p>
          {Object.keys(TEMPLATES).map((k) => (
            <div key={k}>
              <label htmlFor={'t-' + k}>{TEMPLATES[k][0]}</label>
              <textarea id={'t-' + k} name={'t-' + k} defaultValue={template(biz, k)} />
            </div>
          ))}
        </details>
        <div className="btns"><button className="btn p full">Save settings</button></div>
      </form>
      <WhatsAppSettings ctx={ctx} />
      <button className="linkbtn" onClick={onLogout}>Log out</button>
    </>
  );
}

// ───────────── WhatsApp automation settings (beta) ─────────────

function WhatsAppSettings({ ctx }) {
  const w = ctx.data.business.waCloud || {};
  const a = w.autoReply || {};
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [coexist, setCoexist] = useState(true);
  const [confirmOff, setConfirmOff] = useState(false);
  const [open, setOpen] = useState(!w.phoneNumberId); // starts open until connected; then the owner decides
  const loadStatus = useCallback(() => ctx.api.get('/whatsapp/status').then(setStatus).catch(() => setStatus(null)), [ctx.api]);
  useEffect(() => { loadStatus(); }, [loadStatus]);
  const conn = status?.connection || {};
  const connected = !!conn.phoneNumberId;

  async function connect() {
    setBusy(true);
    try {
      const r = await runEmbeddedSignup({ appId: status.appId, configId: status.configId, version: status.graphVersion, coexistence: coexist });
      const ok = await ctx.run(() => ctx.api.post('/whatsapp/connect', r), 'WhatsApp connected');
      if (ok) await loadStatus();
    } catch (e) {
      ctx.toast(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    if (!confirmOff) { setConfirmOff(true); return; }
    if (await ctx.run(() => ctx.api.post('/whatsapp/disconnect'), 'WhatsApp disconnected')) { setConfirmOff(false); await loadStatus(); }
  }
  async function saveTestNumber(e) {
    e.preventDefault();
    const id = new FormData(e.currentTarget).get('phoneNumberId');
    if (await ctx.run(() => ctx.api.patch('/business', { waCloud: { phoneNumberId: id } }), 'Test number saved')) await loadStatus();
  }
  async function saveReplies(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    await ctx.run(() => ctx.api.patch('/business', {
      waCloud: { autoReply: { enabled: !!d.enabled, welcome: d.welcome, night: d.night, nightFrom: Number(d.nightFrom), nightTo: Number(d.nightTo) } },
    }), 'Auto-reply settings saved');
  }

  return (
    <details className="more" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>WhatsApp automation (beta)</summary>

      {connected ? (
        <div className="card connected">
          <div className="name">{conn.mode === 'test' ? 'Meta test number' : (conn.displayPhone || 'WhatsApp connected')}</div>
          <div className="meta">
            {conn.verifiedName ? conn.verifiedName + ' · ' : ''}
            {conn.mode === 'coexistence' ? 'Phone app keeps working' : conn.mode === 'test' ? `Phone number ID ${conn.phoneNumberId}` : 'Cloud API only'}
            {conn.connectedAt ? ' · since ' + fmt(conn.connectedAt) : ''}
          </div>
          <button className="linkbtn danger" onClick={disconnect}>{confirmOff ? 'Tap again to disconnect' : 'Disconnect WhatsApp'}</button>
        </div>
      ) : status?.signupReady ? (
        <>
          {window.location.protocol !== 'https:' && (
            <p className="warn">Facebook login needs HTTPS. Open the app with <code>npm run dev:https</code> or through your ngrok address.</p>
          )}
          <p className="meta" style={{ marginTop: 0 }}>Connect your business number so customer chats arrive in the Inbox and PingZest can reply instantly. You log in with Facebook and confirm with a QR code from your WhatsApp Business app.</p>
          <label className="check"><input type="checkbox" checked={coexist} onChange={(e) => setCoexist(e.target.checked)} /> I use the WhatsApp Business app on this number and want to keep using it</label>
          <div className="btns"><button className="btn wa full" disabled={busy} onClick={connect}>{busy ? 'Connecting…' : 'Connect WhatsApp Business'}</button></div>
          <p className="meta">Use a number you use only for business: chats on it will appear in PingZest.</p>
        </>
      ) : status ? (
        <p className="warn">The Connect button needs server setup: add {status.missing.join(', ')} to server/.env and restart.</p>
      ) : null}

      {!connected && (
        <details className="more">
          <summary>Developer: use Meta's test number</summary>
          {!status?.testTokenSet && <p className="meta">Set WA_ACCESS_TOKEN in server/.env first.</p>}
          <form onSubmit={saveTestNumber}>
            <label htmlFor="wpid">Phone number ID (Meta → WhatsApp → API Setup)</label>
            <input id="wpid" name="phoneNumberId" inputMode="numeric" placeholder="e.g. 123456789012345" autoComplete="off" />
            <div className="btns"><button className="btn full">Use test number</button></div>
          </form>
        </details>
      )}

      {connected && (
        <form onSubmit={saveReplies}>
          <h3 style={{ marginTop: 16 }}>Auto-replies</h3>
          <label className="check"><input type="checkbox" name="enabled" defaultChecked={!!a.enabled} /> Send instant auto-replies</label>
          <p className="meta" style={{ margin: '4px 0 0' }}>Replies once to a new chat, and at night. Stays quiet once you reply from your phone. Turn off the WhatsApp Business app's own greeting and away messages to avoid double replies.</p>
          <label htmlFor="wwel">Welcome message</label>
          <textarea id="wwel" name="welcome" defaultValue={a.welcome} />
          <label htmlFor="wnight">Night message</label>
          <textarea id="wnight" name="night" defaultValue={a.night} />
          <div className="two">
            <div><label htmlFor="wnf">Night from (hour)</label><input id="wnf" name="nightFrom" type="number" min="0" max="23" defaultValue={a.nightFrom ?? 22} /></div>
            <div><label htmlFor="wnt">Night until (hour)</label><input id="wnt" name="nightTo" type="number" min="0" max="23" defaultValue={a.nightTo ?? 7} /></div>
          </div>
          <p className="meta">Use {'{business}'} for your business name.</p>
          <div className="btns"><button className="btn full">Save auto-replies</button></div>
        </form>
      )}

      {connected && <AutomationSettings ctx={ctx} status={status} />}
    </details>
  );
}

// ───────────── Automatic booking messages + WhatsApp forms ─────────────

const AUTO_ITEMS = [
  ['confirm', 'Booking confirmation', 'as soon as you confirm'],
  ['verify', 'Licence details form', 'after confirming; needs forms set up'],
  ['pickup', 'Pickup reminder', 'before pickup'],
  ['ret', 'Return reminder', 'before the vehicle is due back'],
  ['refund', 'Deposit refunded', 'after the return checklist'],
  ['review', 'Google review request', 'after the return; needs your review link'],
];
const TPL_STATUS = { APPROVED: 'Approved', PENDING: 'Waiting for Meta', REJECTED: 'Rejected', PAUSED: 'Paused', DISABLED: 'Disabled' };

function AutomationSettings({ ctx, status }) {
  const biz = ctx.data.business;
  const a = biz.automation || {};
  const flows = biz.waCloud?.flows || {};
  const [templates, setTemplates] = useState(null);
  const [setup, setSetup] = useState(null);
  const [busy, setBusy] = useState(false);
  const loadTemplates = useCallback(() => ctx.api.get('/whatsapp/templates').then(setTemplates).catch(() => setTemplates(null)), [ctx.api]);
  useEffect(() => { if (biz.waCloud?.setupAt) loadTemplates(); }, [biz.waCloud?.setupAt, loadTemplates]);

  async function runSetup() {
    setBusy(true);
    let r;
    const ok = await ctx.run(async () => { r = await ctx.api.post('/whatsapp/setup'); }, 'Setup finished');
    setBusy(false);
    if (ok) { setSetup(r); setTemplates(r.templates); }
  }
  async function save(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    const automation = { enabled: !!d.enabled, bookingForm: !!d.bookingForm, leadHours: Number(d.leadHours), reviewDelayHours: Number(d.reviewDelayHours) };
    for (const [k] of AUTO_ITEMS) automation[k] = !!d[k];
    await ctx.run(() => ctx.api.patch('/business', { automation }), 'Automatic messages saved');
  }

  return (
    <>
      <h3 style={{ marginTop: 18 }}>Message templates &amp; forms</h3>
      <p className="meta" style={{ marginTop: 0 }}>
        WhatsApp needs approved templates to message customers who have not written in the last 24 hours, and two forms
        that open inside WhatsApp (booking with live prices, licence details). One tap creates them on your WhatsApp account.
      </p>
      {status && !status.formsReady && <p className="warn">Forms need server setup: add {status.formsMissing.join(', ')} to server/.env and restart.</p>}
      <div className="btns"><button className="btn full" disabled={busy} onClick={runSetup}>{busy ? 'Setting up…' : biz.waCloud?.setupAt ? 'Run setup again' : 'Set up messages & forms'}</button></div>
      {(flows.booking || flows.verify) && (
        <p className="meta">Forms: {flows.booking ? '✓ booking' : '✗ booking'} · {flows.verify ? '✓ licence' : '✗ licence'}</p>
      )}
      {setup?.errors?.length > 0 && <ul className="log bad" style={{ marginTop: 6 }}>{setup.errors.map((x) => <li key={x}>{x}</li>)}</ul>}
      {templates && (
        <ul className="log" style={{ marginTop: 6 }}>
          {templates.length === 0 && <li>No templates yet</li>}
          {templates.map((t) => (
            <li key={t.name} className={t.status === 'REJECTED' ? 'bad' : ''}>
              {t.name}: {TPL_STATUS[t.status] || t.status}{t.category && t.category !== 'UTILITY' ? ` (${t.category.toLowerCase()})` : ''}{t.reason ? ` · ${t.reason}` : ''}
            </li>
          ))}
          <li><button className="linkbtn" style={{ padding: 0, minHeight: 28 }} onClick={loadTemplates}>Refresh status</button></li>
        </ul>
      )}

      <form onSubmit={save}>
        <h3 style={{ marginTop: 18 }}>Automatic booking messages</h3>
        <label className="check"><input type="checkbox" name="enabled" defaultChecked={!!a.enabled} /> Send booking messages automatically</label>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          Uses your own wording when the customer wrote in the last 24 hours (free), otherwise the approved template
          (Meta charges about ₹0.15 per message). Never at night, never twice.
        </p>
        {AUTO_ITEMS.map(([k, label, when]) => (
          <label key={k} className="check"><input type="checkbox" name={k} defaultChecked={a[k] !== false} /> {label} <small className="meta">· {when}</small></label>
        ))}
        <label className="check"><input type="checkbox" name="bookingForm" defaultChecked={a.bookingForm !== false} /> New chats get the booking form with the welcome reply</label>
        <div className="two">
          <div><label htmlFor="alead">Reminders (hours before)</label><input id="alead" name="leadHours" type="number" min="1" max="12" defaultValue={a.leadHours ?? 3} /></div>
          <div><label htmlFor="arev">Review request (hours after return)</label><input id="arev" name="reviewDelayHours" type="number" min="1" max="48" defaultValue={a.reviewDelayHours ?? 3} /></div>
        </div>
        <div className="btns"><button className="btn full">Save automatic messages</button></div>
      </form>
    </>
  );
}

// ───────────── One WhatsApp chat ─────────────

export function ChatSheet({ id, ctx }) {
  const [data, setData] = useState(null);
  const end = useRef(null);
  useEffect(() => {
    let alive = true;
    const load = () => ctx.api.get(`/inbox/${id}`).then((d) => alive && setData(d)).catch((e) => alive && ctx.toast(e.message));
    load();
    const t = setInterval(load, 15000);
    return () => { alive = false; clearInterval(t); };
  }, [id, ctx.api, ctx.toast]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [data]);

  if (!data) return <div className="loading">Loading chat…</div>;
  const c = data.customer;
  const bookings = ctx.data.bookings.filter((b) => b.customerId === c.id && !['closed', 'cancelled'].includes(b.status));
  const label = { customer: '', phone: 'You', auto: 'Auto-reply' };
  return (
    <>
      <div className="contact">
        <span className="meta">+{c.phone} · {c.source}</span>
        <a className="btn sm" href={`tel:+${c.phone}`}>Call</a>
        <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={waLink(c.phone)}>Reply in WhatsApp</a>
      </div>
      <div className="thread">
        {data.messages.map((m) => (
          <div key={m.id} className={`bubble ${m.direction}`}>
            {label[m.source] && <small>{label[m.source]}</small>}
            <span>{m.text}</span>
            <time>{fmt(m.at)}</time>
          </div>
        ))}
        <div ref={end} />
      </div>
      {bookings.length > 0 ? (
        <button className="btn full" onClick={() => ctx.open({ type: 'booking', id: bookings[0].id })}>Open their booking</button>
      ) : (
        <button className="btn p full" onClick={() => ctx.open({ type: 'new', customerId: c.id })}>Create booking from this chat</button>
      )}
      {ctx.data.business.waCloud?.flows?.booking && (
        <button className="btn wa full" style={{ marginTop: 8 }}
          onClick={() => ctx.run(() => ctx.api.post('/whatsapp/booking-form', { customerId: c.id }), 'Booking form sent')}>
          Send booking form (prices &amp; dates)
        </button>
      )}
    </>
  );
}
