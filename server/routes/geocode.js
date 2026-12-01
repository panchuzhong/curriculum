import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authMiddleware } from '../middleware/auth.js';
import { geocodeAddress } from '../services/geocode.js';

const router = Router();
router.use(authMiddleware);
if (process.env.NODE_ENV !== 'test') {
  router.use(rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false }));
}

router.get('/status', (req, res) => {
  res.json({ available: !!process.env.AMAP_KEY });
});

router.get('/', async (req, res) => {
  const { address } = req.query;
  if (!address || typeof address !== 'string' || !address.trim()) return res.status(400).json({ error: 'address required' });
  if (address.length > 200) return res.status(400).json({ error: 'address too long' });

  try {
    const result = await geocodeAddress(address.trim());
    res.json(result);
  } catch {
    res.status(502).json({ error: 'Geocoding service unavailable' });
  }
});

export default router;
