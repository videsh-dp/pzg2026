// Creates (or resets) a demo account with sample data so you can try the app straight away.
//   npm run seed
// Log in with:  demo@pingzest.local  /  demo1234
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import {
  User, Business, Vehicle, Customer, Booking, Message, ReviewCount, Photo,
} from './models.js';
import { SAMPLE_FLEET } from './util.js';

const EMAIL = 'demo@pingzest.local';
const PASSWORD = 'demo1234';

const at = (dayOffset, hour) => {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, 0, 0, 0);
  return d;
};

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing in server/.env');
  await mongoose.connect(process.env.MONGODB_URI);

  let user = await User.findOne({ email: EMAIL });
  if (!user) user = await User.create({ email: EMAIL, passwordHash: await bcrypt.hash(PASSWORD, 10) });

  const old = await Business.findOne({ owner: user._id });
  if (old) {
    const businessId = old._id;
    await Promise.all(
      [Vehicle, Customer, Booking, Message, ReviewCount, Photo].map((M) => M.deleteMany({ businessId }))
    );
    await old.deleteOne();
  }

  const business = await Business.create({
    owner: user._id, name: 'Demo Car & Bike Rentals', area: 'Sanquelim, Goa', waPhone: '919800000000', placeId: '',
  });
  const businessId = business._id;

  const v = await Vehicle.insertMany(SAMPLE_FLEET.map((x) => ({ ...x, businessId })));
  const c = await Customer.insertMany(
    [
      ['Rohan Mehta', '919800000101', 'google', true],
      ['Aisha Khan', '919800000102', 'google', true],
      ['Vikram Nair', '919800000103', 'repeat', true],
      ['Sneha Patil', '919800000104', 'qr', false],
      ['Arjun Rao', '919800000105', 'google', true],
      ["Priya D'Souza", '919800000106', 'justdial', true],
    ].map(([name, phone, source, marketingOptIn]) => ({ businessId, name, phone, source, marketingOptIn }))
  );

  const mk = (ci, vi, startAt, endAt, status, pickupPoint, amount, deposit, extra = {}) => ({
    businessId, customerId: c[ci]._id, vehicleId: v[vi]._id, startAt, endAt, status, pickupPoint, amount, deposit, ...extra,
  });
  const b = await Booking.insertMany([
    mk(0, 0, at(0, 10), at(3, 10), 'confirmed', 'Thivim railway station', 5400, 3000),
    mk(5, 1, at(0, 16), at(4, 16), 'confirmed', 'Mopa airport arrivals', 8000, 5000),
    mk(1, 3, at(-2, 9), at(0, 18), 'picked', 'Shop, Desai Nagar', 1200, 1000, {
      pick: { fuel: 'Full', km: 18420, lic: true, licNo: 'MH12 2019 0045123', notes: 'Small scratch on left mirror', photos: [] },
    }),
    mk(2, 2, at(-5, 8), at(-1, 17), 'returned', 'Hotel, Calangute', 14000, 5000, {
      pick: { fuel: 'Full', km: 52210, lic: true, licNo: 'KL07 2016 0098812', notes: '', photos: [] },
      ret: { fuel: '3/4', km: 53190, refund: 4500, notes: 'Sand on floor mats', photos: [] },
    }),
    mk(3, 1, at(2, 9), at(5, 9), 'enquiry', 'Mapusa bus stand', 6000, 3000),
    mk(4, 4, at(-12, 10), at(-9, 10), 'closed', 'Shop, Desai Nagar', 1200, 1000, {
      pick: { fuel: 'Full', km: 9400, lic: true, licNo: 'KA01 2020 0012345', notes: '', photos: [] },
      ret: { fuel: 'Full', km: 9610, refund: 1000, notes: '', photos: [] },
    }),
  ]);

  await Message.insertMany([
    { businessId, bookingId: b[0]._id, customerId: c[0]._id, kind: 'confirm', sentAt: at(-1, 18) },
    { businessId, bookingId: b[1]._id, customerId: c[5]._id, kind: 'confirm', sentAt: at(-2, 12) },
    { businessId, bookingId: b[2]._id, customerId: c[1]._id, kind: 'confirm', sentAt: at(-3, 11) },
    { businessId, bookingId: b[3]._id, customerId: c[2]._id, kind: 'refund', sentAt: at(-1, 17) },
    { businessId, bookingId: b[5]._id, customerId: c[4]._id, kind: 'review', sentAt: at(-9, 13) },
  ]);

  await ReviewCount.insertMany(
    [[-28, 141], [-21, 143], [-14, 146], [-7, 150], [0, 154]].map(([d, count]) => ({ businessId, count, countedAt: at(d, 9) }))
  );

  console.log(`\n  Demo data ready. Log in with:\n    email:    ${EMAIL}\n    password: ${PASSWORD}\n`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Seed failed:', err.message);
  await mongoose.disconnect();
  process.exit(1);
});
