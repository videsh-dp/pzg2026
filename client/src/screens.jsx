import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { BookingCard, Empty, QR } from './components.jsx';
import { inr, dm, hm, sameDay, waLink, fillMessage, reviewLink, chatLink, matches } from './util.js';

function Section({ title, list, ctx, when, over }) {
  if (!list.length) return null;
  return (
    <>
      <h3>{title} <span className="count">{list.length}</span></h3>
      {list.map((b) => <BookingCard key={b.id} b={b} ctx={ctx} when={when} over={over} />)}
    </>
  );
}

function Search({ value, onChange, placeholder }) {
  return (
    <input className="search" type="search" value={value} onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder} aria-label={placeholder} />
  );
}

// ───────────── Today: only what needs attention ─────────────

export function Today({ ctx }) {
  const now = new Date();
  const B = ctx.data.bookings;
  const byStart = (a, b) => new Date(a.startAt) - new Date(b.startAt);
  const byEnd = (a, b) => new Date(a.endAt) - new Date(b.endAt);
  const overdue = B.filter((b) => b.status === 'picked' && new Date(b.endAt) < now).sort(byEnd);
  const pickups = B.filter((b) => b.status === 'confirmed' && sameDay(b.startAt)).sort(byStart);
  const late = B.filter((b) => b.status === 'confirmed' && new Date(b.startAt) < now && !sameDay(b.startAt)).sort(byStart);
  const due = B.filter((b) => b.status === 'picked' && sameDay(b.endAt) && new Date(b.endAt) >= now).sort(byEnd);
  const returned = B.filter((b) => b.status === 'returned').sort(byEnd);
  const enquiries = B.filter((b) => b.status === 'enquiry').sort(byStart);
  const onTrip = B.filter((b) => b.status === 'picked').length;
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  const upcoming = B.filter((b) => b.status === 'confirmed' && sameDay(b.startAt, tomorrow)).sort(byStart);
  const nothing = !overdue.length && !pickups.length && !late.length && !due.length && !returned.length && !enquiries.length;

  return (
    <>
      <h2>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      <div className="stats" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))', marginTop: 12 }}>
        <div className="stat"><b>{pickups.length}</b><span>Pickups today</span></div>
        <div className="stat"><b>{due.length + overdue.length}</b><span>Returns due</span></div>
        <div className="stat"><b>{onTrip}</b><span>Out on trip</span></div>
      </div>
      {nothing && (
        <div className="allclear">
          <b>All clear for today</b>
          <span>New enquiry on WhatsApp? Tap + to add the booking.</span>
        </div>
      )}
      <Section title="Overdue returns" list={overdue} ctx={ctx} when="endAt" over />
      <Section title="Pickups today" list={pickups} ctx={ctx} />
      <Section title="Pickup time passed" list={late} ctx={ctx} />
      <Section title="Returns today" list={due} ctx={ctx} when="endAt" />
      <Section title="Ask for a review" list={returned} ctx={ctx} when="endAt" />
      <Section title="Enquiries to confirm" list={enquiries} ctx={ctx} />
      <Section title="Tomorrow's pickups" list={upcoming} ctx={ctx} />
    </>
  );
}

// ───────────── Bookings ─────────────

const FILTERS = [['active', 'Active'], ['enquiry', 'Enquiries'], ['picked', 'On trip'], ['closed', 'Done'], ['all', 'All']];

export function Bookings({ ctx }) {
  const [filter, setFilter] = useState('active');
  const [q, setQ] = useState('');
  const list = ctx.data.bookings
    .filter((b) => filter === 'all' || (filter === 'active' ? !['closed', 'cancelled'].includes(b.status) : filter === 'closed' ? ['closed', 'cancelled'].includes(b.status) : b.status === filter))
    .filter((b) => { const c = ctx.customer(b.customerId); const v = ctx.vehicle(b.vehicleId); return matches(q, c.name, c.phone, v.name, v.regNo, b.pickupPoint); })
    .sort((a, b) => (filter === 'closed' || filter === 'all' ? new Date(b.startAt) - new Date(a.startAt) : new Date(a.startAt) - new Date(b.startAt)));
  return (
    <>
      <h2>Bookings</h2>
      <Search value={q} onChange={setQ} placeholder="Search name, phone or vehicle" />
      <div className="chips">
        {FILTERS.map(([k, l]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {list.length ? list.map((b) => <BookingCard key={b.id} b={b} ctx={ctx} />) : <Empty>{q ? 'No matching bookings' : 'No bookings here yet'}</Empty>}
    </>
  );
}

// ───────────── Fleet ─────────────

export function Fleet({ ctx }) {
  const { bookings } = ctx.data;
  const vehicles = ctx.data.vehicles.filter((v) => v.active !== false);
  const out = new Map(bookings.filter((b) => b.status === 'picked').map((b) => [b.vehicleId, b]));
  const group = (type) => vehicles.filter((v) => v.type === type).map((v) => {
    const trip = out.get(v.id);
    return (
      <button type="button" className="card cardbtn" key={v.id} onClick={() => ctx.open({ type: 'vehicle', id: v.id })}>
        <div className="row">
          <div className="grow"><div className="name">{v.name}</div><div className="meta">{v.regNo}</div></div>
          <div style={{ textAlign: 'right' }}>
            <div className="name">{inr(v.dailyRate)}<span className="meta">/day</span></div>
            <span className={`chip ${trip ? 's-picked' : 's-confirmed'}`}>{trip ? `Out till ${dm(trip.endAt)}` : 'Available'}</span>
          </div>
        </div>
      </button>
    );
  });
  const cars = group('car');
  const bikes = group('bike');
  return (
    <>
      <div className="row" style={{ alignItems: 'center' }}>
        <h2 className="grow">Fleet</h2>
        <button className="btn sm" onClick={() => ctx.open({ type: 'vehicle' })}>+ Add vehicle</button>
      </div>
      <p className="sub">{vehicles.length} vehicles · {out.size} out now · tap one to edit</p>
      {!vehicles.length && <Empty>No vehicles yet. Add your first one.</Empty>}
      {cars.length > 0 && <><h3>Cars</h3>{cars}</>}
      {bikes.length > 0 && <><h3>Bikes &amp; scooters</h3>{bikes}</>}
    </>
  );
}

// ───────────── Customers ─────────────

export function Inbox({ ctx }) {
  const live = !!ctx.data.business.waCloud?.phoneNumberId;
  const [view, setView] = useState(live ? 'chats' : 'customers');
  return (
    <>
      <h2>Inbox</h2>
      <div className="seg" role="tablist" aria-label="Inbox view" style={{ marginTop: 10 }}>
        <button type="button" role="tab" aria-selected={view === 'chats'} className={view === 'chats' ? 'on' : ''} onClick={() => setView('chats')}>WhatsApp chats</button>
        <button type="button" role="tab" aria-selected={view === 'customers'} className={view === 'customers' ? 'on' : ''} onClick={() => setView('customers')}>Customers</button>
      </div>
      {view === 'chats' ? <Chats ctx={ctx} live={live} /> : <Customers ctx={ctx} />}
    </>
  );
}

const ago = (d) => {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  if (sameDay(d)) return hm(d);
  return dm(d);
};

function Chats({ ctx, live }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await ctx.api.get('/inbox');
      setRows(r);
      // New customers created by the webhook aren't in the app's data yet: refresh once.
      const known = new Set(ctx.data.customers.map((c) => c.id));
      if (r.some((x) => !known.has(x.customerId))) ctx.reload();
    } catch (e) { ctx.toast(e.message); setRows([]); }
  }, [ctx]);
  useEffect(() => {
    if (!live) return undefined;
    load();
    const t = setInterval(load, 30000); // refresh every 30s while open
    return () => clearInterval(t);
  }, [live, load]);

  if (!live) {
    return (
      <div className="allclear" style={{ textAlign: 'left' }}>
        <b>Connect WhatsApp to see chats here</b>
        <span>Customer messages, instant auto-replies and Google leads will show up here. Connect your number in Settings → WhatsApp automation.</span>
        <div><button className="btn sm" style={{ marginTop: 8 }} onClick={() => ctx.open({ type: 'settings' })}>Open settings</button></div>
      </div>
    );
  }
  if (rows === null) return <div className="loading">Loading chats…</div>;
  const list = rows.filter((r) => matches(q, r.name, r.phone, r.last?.text));
  const waiting = rows.filter((r) => r.needsReply).length;
  return (
    <>
      {rows.length > 0 && <Search value={q} onChange={setQ} placeholder="Search chats" />}
      {waiting > 0 && <p className="meta" style={{ margin: '0 0 8px' }}>{waiting} chat{waiting > 1 ? 's' : ''} waiting for your reply</p>}
      {rows.length === 0 && <Empty>No WhatsApp chats yet. They appear as soon as a customer messages your number.</Empty>}
      {list.map((r) => (
        <button type="button" key={r.customerId} className={`card cardbtn chat${r.needsReply ? ' unread' : ''}`} onClick={() => ctx.open({ type: 'chat', id: r.customerId })}>
          <div className="row">
            <div className="grow">
              <div className="name">
                {r.name} {r.source === 'google' && <span className="chip s-confirmed">Google</span>}
              </div>
              <div className="snippet">
                {r.last.direction === 'out' ? (r.last.source === 'auto' ? 'Auto-reply: ' : 'You: ') : ''}{r.last.text}
              </div>
            </div>
            <div className="when">
              <span>{ago(r.last.at)}</span>
              {r.needsReply && <i className="dot" aria-label="Needs reply" />}
            </div>
          </div>
        </button>
      ))}
    </>
  );
}

export function Customers({ ctx }) {
  const { customers, bookings, business } = ctx.data;
  const [q, setQ] = useState('');
  const list = customers.filter((c) => matches(q, c.name, c.phone));
  return (
    <>
      {customers.length > 0 && <Search value={q} onChange={setQ} placeholder="Search name or phone" />}
      {customers.length === 0 && <Empty>Customers appear here when you add a booking</Empty>}
      {customers.length > 0 && list.length === 0 && <Empty>No matching customers</Empty>}
      {list.map((c) => {
        const bs = bookings.filter((b) => b.customerId === c.id).sort((a, b) => new Date(b.startAt) - new Date(a.startAt));
        const last = bs[0];
        const text = fillMessage(business, 'season', { customer: c, vehicle: last && ctx.vehicle(last.vehicleId) });
        return (
          <div className="card" key={c.id}>
            <div className="row" style={{ alignItems: 'center' }}>
              <div className="grow">
                <div className="name">{c.name}</div>
                <div className="meta">+{c.phone} · {bs.length} trip{bs.length === 1 ? '' : 's'}{last ? ' · last ' + dm(last.startAt) : ''}</div>
              </div>
              <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={waLink(c.phone)}>Chat</a>
            </div>
            {c.marketingOptIn ? (
              <a className="linkbtn" target="_blank" rel="noopener noreferrer" href={waLink(c.phone, text)}
                onClick={() => ctx.run(() => api.post('/messages', { customerId: c.id, kind: 'season' }), 'Season offer opened in WhatsApp')}>
                Send next-season offer
              </a>
            ) : (
              <button className="linkbtn muted" onClick={() => ctx.run(() => api.patch(`/customers/${c.id}`, { marketingOptIn: true }), 'Marked as agreed to offers')}>
                Hasn't agreed to offers · mark as agreed
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

// ───────────── Reviews ─────────────

export function Reviews({ ctx }) {
  const { business, reviews, messages } = ctx.data;
  const rl = reviewLink(business);
  const cl = chatLink(business);
  const counts = reviews.map((r) => r.count);
  const max = Math.max(...counts, 1);
  const min = Math.min(...counts, 0);
  const latest = reviews.at(-1)?.count ?? 0;
  const recent = reviews.slice(-8);
  const now = new Date();
  const thisMonth = messages.filter((m) => m.kind === 'review' && new Date(m.sentAt).getMonth() === now.getMonth() && new Date(m.sentAt).getFullYear() === now.getFullYear()).length;

  async function addCount(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const n = Number(new FormData(form).get('n'));
    if (await ctx.run(() => api.post('/reviews', { count: n }), 'Review count saved')) form.reset();
  }
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => ctx.toast('Link copied'), () => ctx.toast('Copy blocked — select the link text instead'));

  return (
    <>
      <h2>Google reviews</h2>
      <div className="stats" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))', marginTop: 12 }}>
        <div className="stat"><b>{latest}</b><span>Reviews now</span></div>
        <div className="stat"><b>+{reviews.length > 1 ? latest - reviews[0].count : 0}</b><span>Since you started</span></div>
        <div className="stat"><b>{thisMonth}</b><span>Asked this month</span></div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <form onSubmit={addCount} className="two" style={{ alignItems: 'end' }}>
          <div><label htmlFor="revn" style={{ marginTop: 0 }}>Update review count</label><input id="revn" name="n" type="number" min="0" inputMode="numeric" required placeholder={String(latest || '')} /></div>
          <button className="btn p">Save</button>
        </form>
        <p className="meta" style={{ margin: '8px 0 0' }}>Check the number on your Google listing once a week.</p>
        {recent.length > 1 && (
          <div style={{ marginTop: 10 }}>
            {recent.map((r) => (
              <div className="bar" key={r.id}>
                <span>{dm(r.countedAt)}</span>
                <span style={{ width: `${Math.max(6, ((r.count - min + 1) / (max - min + 1)) * 100)}%` }} />
                <b>{r.count}</b>
              </div>
            ))}
          </div>
        )}
      </div>

      <h3>Review QR for your counter</h3>
      <div className="card">
        {rl ? (
          <div className="qr">
            <QR text={rl} />
            <div className="grow">
              <p className="meta" style={{ marginTop: 0 }}>Customers scan this to leave a review. Print it for the counter, keys and dashboards.</p>
              <button className="btn sm" onClick={() => copy(rl)}>Copy review link</button>
            </div>
          </div>
        ) : (
          <>
            <p className="meta" style={{ margin: 0 }}>Paste your Google review link in Settings to get your review QR code.</p>
            <div className="btns"><button className="btn p sm" onClick={() => ctx.open({ type: 'settings' })}>Open settings</button></div>
          </>
        )}
      </div>

      <details className="more">
        <summary>WhatsApp button for your Google listing</summary>
        <div className="qr" style={{ marginTop: 10 }}>
          <QR text={cl} />
          <div className="grow">
            <p className="meta" style={{ marginTop: 0 }}>On your Business Profile: Edit profile → Contact → Chat → WhatsApp, then paste this link.</p>
            <button className="btn sm" onClick={() => copy(cl)}>Copy chat link</button>
          </div>
        </div>
      </details>
    </>
  );
}
