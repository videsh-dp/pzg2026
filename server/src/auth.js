import jwt from 'jsonwebtoken';
import { Business } from './models.js';

const secret = () => process.env.JWT_SECRET;

export const signToken = (user) => jwt.sign({ sub: String(user._id) }, secret(), { expiresIn: '30d' });

// Requires a valid "Authorization: Bearer <token>" header. Sets req.userId.
export function requireUser(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in' });
  try {
    req.userId = jwt.verify(token, secret()).sub;
    next();
  } catch {
    res.status(401).json({ error: 'Your session has expired. Please log in again.' });
  }
}

// Loads the logged-in owner's business into req.business. 409 if not set up yet.
export async function requireBusiness(req, res, next) {
  const business = await Business.findOne({ owner: req.userId });
  if (!business) return res.status(409).json({ error: 'Set up your business first', code: 'NO_BUSINESS' });
  req.business = business;
  next();
}
