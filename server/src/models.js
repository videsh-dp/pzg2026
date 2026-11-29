import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ObjectId = Schema.Types.ObjectId;

// Send `id` instead of `_id`, drop `__v`.
const toJSON = {
  versionKey: false,
  transform(_doc, ret) {
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  },
};
const opts = { timestamps: true, toJSON, minimize: false };

export const User = model(
  'User',
  new Schema(
    {
      email: { type: String, required: true, unique: true, lowercase: true, trim: true },
      passwordHash: { type: String, required: true },
    },
    {
      ...opts,
      toJSON: { ...toJSON, transform: (d, r) => { toJSON.transform(d, r); delete r.passwordHash; return r; } },
    }
  )
);

export const Business = model(
  'Business',
  new Schema(
    {
      owner: { type: ObjectId, ref: 'User', required: true, unique: true },
      name: { type: String, required: true, trim: true },
      area: { type: String, trim: true, default: '' },
      waPhone: { type: String, required: true }, // digits with country code, e.g. 919812345678
      placeId: { type: String, trim: true, default: '' },
      templates: { type: Schema.Types.Mixed, default: {} },
    },
    opts
  )
);

export const Vehicle = model(
  'Vehicle',
  new Schema(
    {
      businessId: { type: ObjectId, ref: 'Business', required: true, index: true },
      name: { type: String, required: true, trim: true },
      regNo: { type: String, required: true, trim: true, uppercase: true },
      type: { type: String, enum: ['car', 'bike'], required: true },
      dailyRate: { type: Number, min: 0, default: 0 },
      active: { type: Boolean, default: true },
    },
    opts
  )
);

const customerSchema = new Schema(
  {
    businessId: { type: ObjectId, ref: 'Business', required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    source: { type: String, default: 'walkin' },
    marketingOptIn: { type: Boolean, default: false },
  },
  opts
);
customerSchema.index({ businessId: 1, phone: 1 }, { unique: true });
export const Customer = model('Customer', customerSchema);

export const BOOKING_STATUSES = ['enquiry', 'confirmed', 'picked', 'returned', 'closed', 'cancelled'];

const bookingSchema = new Schema(
  {
    businessId: { type: ObjectId, ref: 'Business', required: true },
    customerId: { type: ObjectId, ref: 'Customer', required: true },
    vehicleId: { type: ObjectId, ref: 'Vehicle', required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    status: { type: String, enum: BOOKING_STATUSES, default: 'enquiry' },
    pickupPoint: { type: String, trim: true, default: '' },
    amount: { type: Number, min: 0, default: 0 },
    deposit: { type: Number, min: 0, default: 0 },
    pick: { type: Schema.Types.Mixed, default: null }, // fuel, km, lic, licNo, notes, photos[]
    ret: { type: Schema.Types.Mixed, default: null }, // fuel, km, refund, notes, photos[]
  },
  opts
);
bookingSchema.index({ businessId: 1, startAt: 1 });
export const Booking = model('Booking', bookingSchema);

export const Message = model(
  'Message',
  new Schema(
    {
      businessId: { type: ObjectId, ref: 'Business', required: true, index: true },
      bookingId: { type: ObjectId, ref: 'Booking', default: null },
      customerId: { type: ObjectId, ref: 'Customer', default: null },
      kind: { type: String, required: true }, // confirm, pickup, ret, refund, review, season
      sentAt: { type: Date, default: Date.now },
    },
    opts
  )
);

export const ReviewCount = model(
  'ReviewCount',
  new Schema(
    {
      businessId: { type: ObjectId, ref: 'Business', required: true, index: true },
      count: { type: Number, required: true, min: 0 },
      countedAt: { type: Date, default: Date.now },
    },
    opts
  )
);

// Vehicle photos, compressed in the browser (~30–60 KB each). Stored in MongoDB so
// the app works the same locally and on Atlas, with no file-server setup.
export const Photo = model(
  'Photo',
  new Schema(
    {
      businessId: { type: ObjectId, ref: 'Business', required: true, index: true },
      bookingId: { type: ObjectId, ref: 'Booking', required: true },
      contentType: { type: String, default: 'image/jpeg' },
      data: { type: Buffer, required: true },
    },
    opts
  )
);
