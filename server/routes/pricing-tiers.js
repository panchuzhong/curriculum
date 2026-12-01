import { Router } from 'express';
import { drizzleDb, db } from '../db/index.js';
import { pricingTiers } from '../db/schema.js';
import { eq, and } from 'drizzle-orm';
import { authMiddleware } from '../middleware/auth.js';
import handle from '../validations/handle.js';
import { validateCreateTier, validateUpdateTier } from '../validations/pricing-tiers.js';
import { logAudit } from '../services/audit.js';

const router = Router();
router.use(authMiddleware);

router.get('/', (req, res) => {
  const result = drizzleDb.select().from(pricingTiers)
    .where(eq(pricingTiers.teacherId, req.teacherId)).all();
  res.json(result);
});

router.post('/', validateCreateTier, handle, (req, res) => {
  const { minStudents, maxStudents, pricePerStudentPerHour } = req.body;
  let created;
  try {
    // Overlap check + insert must be atomic so concurrent requests (e.g. from a
    // second server process sharing the SQLite file) cannot both pass the check.
    // Ranges are closed: [1,5] and [5,10] both match 5 students, so they overlap.
    db.transaction(() => {
      const existing = drizzleDb.select().from(pricingTiers)
        .where(eq(pricingTiers.teacherId, req.teacherId)).all();
      const overlaps = existing.some(t => minStudents <= t.maxStudents && maxStudents >= t.minStudents);
      if (overlaps) {
        const err = new Error('overlapping pricing tier');
        err.status = 409;
        throw err;
      }
      const result = drizzleDb.insert(pricingTiers).values({
        teacherId: req.teacherId, minStudents, maxStudents, pricePerStudentPerHour,
      }).run();
      created = drizzleDb.select().from(pricingTiers).where(eq(pricingTiers.id, Number(result.lastInsertRowid))).get();
    }).immediate();
  } catch (e) {
    if (e.status === 409) return res.status(409).json({ error: '已存在人数区间重叠的定价阶梯' });
    throw e;
  }
  logAudit({ teacherId: req.teacherId, action: 'CREATE', tableName: 'pricing_tiers', recordId: created.id, after: created });
  res.json(created);
});

router.put('/:id', validateUpdateTier, handle, (req, res) => {
  const { id } = req.params;
  const allowed = ['minStudents', 'maxStudents', 'pricePerStudentPerHour'];
  const safeUpdates = Object.fromEntries(Object.entries(req.body).filter(([k]) => allowed.includes(k)));
  if (Object.keys(safeUpdates).length === 0) return res.status(400).json({ error: 'No valid fields' });
  let existing, updated;
  try {
    db.transaction(() => {
      existing = drizzleDb.select().from(pricingTiers)
        .where(and(eq(pricingTiers.id, +id), eq(pricingTiers.teacherId, req.teacherId))).get();
      if (!existing) { const err = new Error('Not found'); err.status = 404; throw err; }
      const newMin = safeUpdates.minStudents ?? existing.minStudents;
      const newMax = safeUpdates.maxStudents ?? existing.maxStudents;
      if (newMax < newMin) { const err = new Error('最大人数须不小于最小人数'); err.status = 400; throw err; }
      const allTiers = drizzleDb.select().from(pricingTiers)
        .where(eq(pricingTiers.teacherId, req.teacherId)).all();
      const overlaps = allTiers.some(t => t.id !== +id && newMin <= t.maxStudents && newMax >= t.minStudents);
      if (overlaps) {
        const err = new Error('overlapping pricing tier');
        err.status = 409;
        throw err;
      }
      drizzleDb.update(pricingTiers).set(safeUpdates).where(eq(pricingTiers.id, +id)).run();
      updated = drizzleDb.select().from(pricingTiers).where(eq(pricingTiers.id, +id)).get();
    }).immediate();
  } catch (e) {
    if (e.status === 404) return res.status(404).json({ error: e.message });
    if (e.status === 400) return res.status(400).json({ error: e.message });
    if (e.status === 409) return res.status(409).json({ error: '已存在人数区间重叠的定价阶梯' });
    throw e;
  }
  logAudit({ teacherId: req.teacherId, action: 'UPDATE', tableName: 'pricing_tiers', recordId: +id, before: existing, after: safeUpdates });
  res.json(updated);
});

router.delete('/:id', (req, res) => {
  const id = +req.params.id;
  if (!id || id < 1) return res.status(400).json({ error: '无效的ID' });
  const existing = drizzleDb.select().from(pricingTiers)
    .where(and(eq(pricingTiers.id, id), eq(pricingTiers.teacherId, req.teacherId))).get();
  if (!existing) return res.status(404).json({ error: 'Not found' });
  drizzleDb.delete(pricingTiers)
    .where(and(eq(pricingTiers.id, id), eq(pricingTiers.teacherId, req.teacherId))).run();
  logAudit({ teacherId: req.teacherId, action: 'DELETE', tableName: 'pricing_tiers', recordId: id, before: existing });
  res.json({ ok: true });
});

export default router;
