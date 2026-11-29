import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from './api.js';
import { STATUS_LABEL, hm, dm, sameDay } from './util.js';

const ICONS = {
  today: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /></>,
  bookings: <><path d="M7 4h10l2 4v12H5V8z" /><path d="M9 12h6M9 16h4" /></>,
  fleet: <><path d="M4 16V11l2-5h12l2 5v5z" /><circle cx="8" cy="16" r="2" /><circle cx="16" cy="16" r="2" /></>,
  inbox: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></>,
  customers: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2 .8 3 3 3 6" /></>,
  reviews: <path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z" />,
};

export function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export function StatusChip({ status }) {
  return <span className={`chip s-${status}`}>{STATUS_LABEL[status] || status}</span>;
}

export function VehicleTag({ vehicle, style }) {
  return <span className="tag" style={style}>{vehicle?.name || 'Vehicle'} · {vehicle?.regNo || ''}</span>;
}

export function Empty({ children = 'Nothing here' }) {
  return <div className="empty">{children}</div>;
}

const NEXT = { enquiry: 'Confirm', confirmed: 'Hand over', picked: 'Take back', returned: 'Ask review' };

// A booking as a card with a big hanging time. `when` picks start (pickup) or end (return).
export function BookingCard({ b, ctx, when = 'startAt', over = false }) {
  const c = ctx.customer(b.customerId);
  const v = ctx.vehicle(b.vehicleId);
  const t = b[when];
  return (
    <button type="button" className={`card cardbtn${over ? ' over' : ''}`} onClick={() => ctx.open({ type: 'booking', id: b.id })}>
      <div className="row">
        <div className="time">{hm(t)}<small>{sameDay(t) ? 'Today' : dm(t)}</small></div>
        <div className="grow">
          <div className="name">{c.name} <StatusChip status={b.status} /></div>
          <div className="meta">{b.pickupPoint}</div>
          <VehicleTag vehicle={v} />
          {NEXT[b.status] && <div className="next">Next: {NEXT[b.status]} ›</div>}
        </div>
      </div>
    </button>
  );
}

// Bottom sheet. Closes on backdrop tap or Escape.
export function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="shade" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        <div className="shead">
          <h2>{title}</h2>
          <button className="icon" style={{ margin: 0 }} onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Photos are private: fetched with the login token, shown via a temporary blob URL.
export function Photo({ id, alt = 'Vehicle photo' }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url;
    let alive = true;
    api.blob(`/photos/${id}`).then((b) => {
      if (!alive) return;
      url = URL.createObjectURL(b);
      setSrc(url);
    }).catch(() => {});
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [id]);
  return src ? <img src={src} alt={alt} /> : <span className="thumbs-ph" aria-label="Loading photo" />;
}

export function QR({ text }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!text) return;
    QRCode.toDataURL(text, { width: 280, margin: 1, color: { dark: '#1d1a17', light: '#ffffff' } })
      .then(setSrc)
      .catch(() => setSrc(''));
  }, [text]);
  return <div className="qrbox">{src ? <img src={src} alt="QR code" style={{ width: 140, height: 140 }} /> : null}</div>;
}
