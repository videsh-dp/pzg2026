import { useState } from 'react';
import { api } from './api.js';
import { BookingCard, Empty, VehicleTag, QR } from './components.jsx';
import { inr, dm, sameDay, waLink, fillMessage, reviewLink, chatLink } from './util.js';

function Section({ title, list, ctx, when, over }) {
  return (
    <>
      <h3>{title}</h3>
      {list.length ? list.map((b) => <BookingCard key={b.id} b={b} ctx={ctx} when={when} over={over} />) : <Empty />}
    </>
  );
}

export function Today({ ctx }) {
  const now = new Date();
  const B = ctx.data.bookings;
  const byStart = (a, b) => new Date(a.startAt) - new Date(b.startAt);
  const pickups = B.filter((b) => ['confirmed', 'enquiry'].includes(b.status) && sameDay(b.startAt)).sort(byStart);
  const due = B.filter((b) => b.status === 'picked' && sameDay(b.endAt) && new Date(b.endAt) >= now);
  const overdue = B.filter((b) => b.status === 'picked' && new Date(b.endAt) < now);
  const onTrip = B.filter((b) => b.status === 'picked');
  const enquiries = B.filter((b) => b.status === 'enquiry').sort(byStart);
  const returned = B.filter((b) => b.status === 'returned');
  return (
    <>
      <h2>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      <p className="sub">Your desk for today</p>
      <div className="stats">
        <div className="stat"><b>{pickups.length}</b><span>Pickups today</span></div>
        <div className="stat"><b>{due.length + overdue.length}</b><span>Returns due</span></div>
        <div className="stat"><b>{onTrip.length}</b><span>On trip</span></div>
        <div className="stat"><b>{enquiries.length}</b><span>Enquiries</span></div>
      </div>
      {overdue.length > 0 && <Section title="Overdue returns" list={overdue} ctx={ctx} when="endAt" over />}
      <Section title="Pickups today" list={pickups} ctx={ctx} />
      <Section title="Returns due today" list={due} ctx={ctx} when="endAt" />
      <Section title="Returned — ask for a review" list={returned} ctx={ctx} when="endAt" />
      <Section title="Open enquiries" list={enquiries} ctx={ctx} />
    </>
  );
}

const FILTERS = [['active', 'Active'], ['enquiry', 'Enquiries'], ['confirmed', 'Confirmed'], ['picked', 'On trip'], ['returned', 'Returned'], ['closed', 'Closed'], ['all', 'All']];

export function Bookings({ ctx }) {
  const [filter, setFilter] = useState('active');
  const list = ctx.data.bookings
    .filter((b) => filter === 'all' || (filter === 'active' ? !['closed', 'cancelled'].includes(b.status) : b.status === filter))
    .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  return (
    <>
      <h2>Bookings</h2>
      <p className="sub">{ctx.data.bookings.length} total · tap one to open</p>
      <div className="chips">
        {FILTERS.map(([k, l]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {list.length ? list.map((b) => <BookingCard key={b.id} b={b} ctx={ctx} />) : <Empty>No bookings here yet</Empty>}
    </>
  );
}

export function Fleet({ ctx }) {
  const { vehicles, bookings } = ctx.data;
  const out = new Set(bookings.filter((b) => b.status === 'picked').map((b) => b.vehicleId));
  const group = (type) => {
    const list = vehicles.filter((v) => v.type === type);
    if (!list.length) return <Empty>None added</Empty>;
    return list.map((v) => (
      <div className="card" key={v.id}>
        <div className="row">
          <div className="grow"><div className="name">{v.name}</div><span className="tag">{v.regNo}</span></div>
          <div style={{ textAlign: 'right' }}>
            <div className="name">{inr(v.dailyRate)}<span className="meta">/day</span></div>
            <span className={`chip ${out.has(v.id) ? 's-picked' : 's-confirmed'}`}>{out.has(v.id) ? 'On trip' : 'Available'}</span>
          </div>
        </div>
      </div>
    ));
  };
  return (
    <>
      <h2>Fleet</h2>
      <p className="sub">{vehicles.length} vehicles · {out.size} out now</p>
      <div className="btns"><button className="btn" onClick={() => ctx.open({ type: 'vehicle' })}>Add vehicle</button></div>
      <h3>Cars</h3>{group('car')}
      <h3>Bikes &amp; scooters</h3>{group('bike')}
    </>
  );
}

export function Customers({ ctx }) {
  const { customers, bookings, business } = ctx.data;
  return (
    <>
      <h2>Customers</h2>
      <p className="sub">Everyone who has booked or asked · season offers go only to those who agreed</p>
      {customers.length === 0 && <Empty>Customers appear here when you add a booking</Empty>}
      {customers.map((c) => {
        const bs = bookings.filter((b) => b.customerId === c.id).sort((a, b) => new Date(b.startAt) - new Date(a.startAt));
        const last = bs[0];
        const text = fillMessage(business, 'season', { customer: c, vehicle: last && ctx.vehicle(last.vehicleId) });
        return (
          <div className="card" key={c.id}>
            <div className="name">{c.name} <span className="chip s-closed">{c.source}</span></div>
            <div className="meta">+{c.phone} · {bs.length} booking{bs.length === 1 ? '' : 's'}{last ? ' · last ' + dm(last.startAt) : ''}</div>
            <div className="btns">
              <a className="btn wa sm" target="_blank" rel="noopener noreferrer" href={waLink(c.phone)}>Chat</a>
              {c.marketingOptIn ? (
                <a className="btn sm" target="_blank" rel="noopener noreferrer" href={waLink(c.phone, text)}
                  onClick={() => ctx.run(() => api.post('/messages', { customerId: c.id, kind: 'season' }), 'Season offer opened in WhatsApp')}>
                  Send season offer
                </a>
              ) : (
                <button className="btn sm" onClick={() => ctx.run(() => api.patch(`/customers/${c.id}`, { marketingOptIn: true }), 'Marked as agreed to offers')}>
                  Mark: agreed to offers
                </button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

export function Reviews({ ctx }) {
  const { business, reviews, messages } = ctx.data;
  const rl = reviewLink(business);
  const cl = chatLink(business);
  const counts = reviews.map((r) => r.count);
  const max = Math.max(...counts, 1);
  const min = Math.min(...counts, 0);
  const latest = reviews.at(-1)?.count ?? 0;
  const thisMonth = messages.filter((m) => m.kind === 'review' && new Date(m.sentAt).getMonth() === new Date().getMonth() && new Date(m.sentAt).getFullYear() === new Date().getFullYear()).length;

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
      <p className="sub">Ask every happy customer, and watch the count climb</p>
      <div className="stats" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
        <div className="stat"><b>{latest}</b><span>Reviews now</span></div>
        <div className="stat"><b>+{reviews.length > 1 ? latest - reviews[0].count : 0}</b><span>Since tracking</span></div>
        <div className="stat"><b>{thisMonth}</b><span>Asked this month</span></div>
      </div>

      <h3>Review count by week</h3>
      <div className="card">
        {reviews.length === 0 && <p className="meta" style={{ margin: 0 }}>No counts yet. Add today's number from your Google listing.</p>}
        {reviews.map((r) => (
          <div className="bar" key={r.id}>
            <span>{dm(r.countedAt)}</span>
            <span style={{ width: `${Math.max(6, ((r.count - min + 1) / (max - min + 1)) * 100)}%` }} />
            <b>{r.count}</b>
          </div>
        ))}
        <form onSubmit={addCount} className="two" style={{ marginTop: 8, alignItems: 'end' }}>
          <div><label htmlFor="revn">Today's review count</label><input id="revn" name="n" type="number" min="0" inputMode="numeric" required /></div>
          <button className="btn p">Save</button>
        </form>
        <p className="meta" style={{ margin: '8px 0 0' }}>Check the number on your Google listing once a week. This becomes automatic later.</p>
      </div>

      <h3>Your review link</h3>
      <div className="card">
        {rl ? (
          <div className="qr">
            <QR text={rl} />
            <div className="grow">
              <div className="link">{rl}</div>
              <div className="btns"><button className="btn sm" onClick={() => copy(rl)}>Copy link</button></div>
              <p className="meta">Print this QR for the counter, keys and dashboards.</p>
            </div>
          </div>
        ) : (
          <>
            <p className="meta" style={{ margin: 0 }}>Paste your Google review link in Settings (Business Profile → Ask for reviews → copy link) to create your review QR code.</p>
            <div className="btns"><button className="btn p sm" onClick={() => ctx.open({ type: 'settings' })}>Open settings</button></div>
          </>
        )}
      </div>

      <h3>WhatsApp button for your Google listing</h3>
      <div className="card">
        <div className="qr">
          <QR text={cl} />
          <div className="grow">
            <div className="link">{cl}</div>
            <div className="btns"><button className="btn sm" onClick={() => copy(cl)}>Copy link</button></div>
            <p className="meta">On your Business Profile: Edit profile → Contact → Chat → WhatsApp, then paste this link.</p>
          </div>
        </div>
      </div>
    </>
  );
}
