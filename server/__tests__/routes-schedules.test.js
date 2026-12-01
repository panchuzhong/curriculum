import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { setupApp, makeUser, auth } from './route-helpers.js';
import { DATE_MIN, DATE_MAX } from '../validations/dates.js';
import { clearSemesterCache } from '../services/schedule-helpers.js';
import { clearReportCache } from '../services/report-cache.js';
vi.mock('../services/holidays.js', () => ({ isHoliday: () => false, isWorkday: () => false, getHolidayName: () => '', getHolidaysForYear: () => ['01-01'] }));

let app, drizzleDb, token, classId, teacherId;

beforeEach(async () => {
  clearSemesterCache();
  clearReportCache();
  ({ app, drizzleDb } = await setupApp('/api/schedules', '../routes/schedules.js'));
  const user = await makeUser(drizzleDb);
  token = user.token;
  teacherId = user.id;
  const { classes } = await import('../db/schema.js');
  const r = drizzleDb.insert(classes).values({
    teacherId: user.id, name: '数学班', grade: '高一', subject: '数学', studentCount: 5, unitPrice: 100,
  }).run();
  classId = Number(r.lastInsertRowid);
});

describe('POST /api/schedules', () => {
  it('creates a schedule', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    expect(res.status).toBe(200);
    expect(res.body.id).toBeDefined();
  });

  it('rejects invalid date format', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: 'not-a-date', startTime: '09:00', endTime: '10:30' });
    expect(res.status).toBe(400);
  });

  it('rejects invalid time format', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '9:00', endTime: '10:30' });
    expect(res.status).toBe(400);
  });

  it('rejects missing classId', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    expect(res.status).toBe(400);
  });

  it('rejects class of other teacher', async () => {
    const { token: token2 } = await makeUser(drizzleDb, 'user2');
    const res = await request(app).post('/api/schedules').set(auth(token2))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    expect(res.status).toBe(404);
  });

  it('单条写入的参数是数组时 400，而不是到绑定层抛 500', async () => {
    // 同批量接口的规矩（single-values.js）：classId: [] 混过 isInt 的逐元素校验后，
    // eq(classes.id, []) 在绑定时抛错；durationBilling: [90] 会被当手动值原样写库。
    for (const body of [
      { classId: [classId], date: '2026-05-04', startTime: '09:00', endTime: '10:30' },
      { classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30', durationBilling: [90] },
      { classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30', locationLat: [31.2] },
    ]) {
      const res = await request(app).post('/api/schedules').set(auth(token)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    for (const body of [{ classId: [classId] }, { durationBilling: [90] }]) {
      const res = await request(app).put(`/api/schedules/${id}`).set(auth(token)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const list = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(list.body.map(r => [r.startTime, r.durationBilling])).toEqual([['09:00', 90]]);
  });
});

describe('GET /api/schedules', () => {
  it('lists schedules in range', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  it('filters by classId', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31&classId=99999').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(0);
  });

  it('accepts repeated classId query parameters', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '物理班', grade: '高一', subject: '物理', studentCount: 2, unitPrice: 120,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-05', startTime: '09:00', endTime: '10:30' });

    const res = await request(app).get(`/api/schedules?start=2026-05-01&end=2026-05-31&classId=${classId}&classId=${classId2}`).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  it('requires start/end params', async () => {
    const res = await request(app).get('/api/schedules').set(auth(token));
    expect(res.status).toBe(400);
  });

  it('supports range=today', async () => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: today, startTime: '09:00', endTime: '10:00' });
    const res = await request(app).get('/api/schedules?range=today').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  it('supports range=week', async () => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: today, startTime: '09:00', endTime: '10:00' });
    const res = await request(app).get('/api/schedules?range=week').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    expect(res.body[0]).toHaveProperty('classId', classId);
    expect(res.body[0]).toHaveProperty('date');
    expect(res.body[0]).toHaveProperty('class');
  });

  it('supports range=month', async () => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: today, startTime: '14:00', endTime: '15:00' });
    const res = await request(app).get('/api/schedules?range=month').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    expect(res.body.some(s => s.date === today)).toBe(true);
  });
});

describe('PUT /api/schedules/:id', () => {
  it('updates a schedule', async () => {
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).put(`/api/schedules/${id}`).set(auth(token))
      .send({ startTime: '10:00' });
    expect(res.status).toBe(200);

    // 用例名说的是"改了"，光看 200 的话一个什么都没做的 PUT 也照样通过。
    // 开始时间改了，计费时长要跟着按 10:00~10:30 重算成 30 分钟。
    const after = await request(app).get('/api/schedules?start=2026-05-04&end=2026-05-04').set(auth(token));
    const row = after.body.find(r => r.id === id);
    expect(row).toMatchObject({ startTime: '10:00', endTime: '10:30', durationBilling: 30 });
  });

  it('does not recalculate durationBilling when only locationName changes', async () => {
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00' });
    // durationBilling should be 120 (2 hours)
    const before = await request(app).get('/api/schedules?start=2026-05-04&end=2026-05-04').set(auth(token));
    expect(before.body[0].durationBilling).toBe(120);

    const res = await request(app).put(`/api/schedules/${id}`).set(auth(token))
      .send({ locationName: '新地点' });
    expect(res.status).toBe(200);

    const after = await request(app).get('/api/schedules?start=2026-05-04&end=2026-05-04').set(auth(token));
    expect(after.body[0].durationBilling).toBe(120);
    expect(after.body[0].locationName).toBe('新地点');
  });

  it('recalculates durationBilling when startTime changes', async () => {
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00' });

    await request(app).put(`/api/schedules/${id}`).set(auth(token))
      .send({ startTime: '10:00' });

    const res = await request(app).get('/api/schedules?start=2026-05-04&end=2026-05-04').set(auth(token));
    expect(res.body[0].durationBilling).toBe(60);
  });
});

describe('DELETE /api/schedules/:id', () => {
  it('deletes a schedule', async () => {
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).delete(`/api/schedules/${id}`).set(auth(token));
    expect(res.status).toBe(200);
    // Verify actual deletion
    const check = await request(app).get(`/api/schedules/${id}`).set(auth(token));
    expect(check.status).toBe(404);
  });

  it('returns 404 for nonexistent id', async () => {
    const res = await request(app).delete('/api/schedules/999999').set(auth(token));
    expect(res.status).toBe(404);
  });
});

describe('POST /api/schedules/batch', () => {
  it('creates batch by dates array', async () => {
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, startTime: '09:00', endTime: '10:30', dates: ['2026-05-04', '2026-05-11'] });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    const list = await request(app).get('/api/schedules?start=2026-05-04&end=2026-05-11').set(auth(token));
    expect(res.body.ids).toEqual(list.body.map(s => s.id));
  });

  it('rejects missing classId', async () => {
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ startTime: '09:00', endTime: '10:30', dates: ['2026-05-04'] });
    expect(res.status).toBe(400);
  });

  it('rejects empty dates array', async () => {
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, startTime: '09:00', endTime: '10:30', dates: [] });
    expect(res.status).toBe(400);
  });

  it('rejects dates array > 365', async () => {
    const dates = Array.from({ length: 366 }, (_, i) => {
      const d = new Date('2026-01-01');
      d.setDate(d.getDate() + i);
      return d.toISOString().slice(0, 10);
    });
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, startTime: '09:00', endTime: '10:30', dates });
    expect(res.status).toBe(400);
  });

  it('rejects when neither dates nor semesterId+weekday provided', async () => {
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, startTime: '09:00', endTime: '10:30' });
    expect(res.status).toBe(400);
  });

  it('rejects semester mode with no valid dates in range', async () => {
    const { semesters } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '过去学期', type: 'spring', startDate: '2020-01-01', endDate: '2020-06-30',
    }).run();
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, semesterId: Number(drizzleDb.select().from(semesters).all()[0].id), weekday: 1, startTime: '09:00', endTime: '10:30' });
    expect(res.status).toBe(400);
  });

  it('参数是数组时 400，而不是到绑定层抛 500', async () => {
    // [] 逐元素校验全过：classId: [] 会到 eq(classes.id, []) 绑定时抛错，
    // durationBilling: [90] 会被 calcDurationBilling 当手动值原样写库。
    const base = { classId, startTime: '09:00', endTime: '10:30', dates: ['2026-05-04'] };
    for (const body of [
      { ...base, classId: [] },
      { ...base, durationBilling: [90] },
      { ...base, preview: [true] },
      { classId, semesterId: [], weekday: 4, startTime: '09:00', endTime: '10:30' },
      { classId, semesterId: 1, weekday: [], startTime: '09:00', endTime: '10:30' },
    ]) {
      const res = await request(app).post('/api/schedules/batch').set(auth(token)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    // 一个都没混进去
    const list = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(list.body).toHaveLength(0);
  });
});

describe('PUT /api/schedules/batch — semester filtering', () => {
  async function seed(dates) {
    for (const d of dates) {
      await request(app).post('/api/schedules').set(auth(token))
        .send({ classId, date: d, startTime: '09:00', endTime: '10:00' });
    }
  }
  async function addSemester(start, end) {
    const { semesters } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '春季', type: 'spring', startDate: start, endDate: end,
    }).run();
  }

  it('case 1: all candidates inside a semester → modifies all, no hint', async () => {
    await addSemester('2026-02-23', '2026-07-15');
    await seed(['2026-05-04', '2026-05-11', '2026-05-18']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', updates: { startTime: '14:00', endTime: '15:00' } });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
    expect(res.body.semesterFiltered).toBeUndefined();
    expect(res.body.hint).toBeUndefined();
  });

  it('case 2: all candidates outside any semester → modifies all, no hint', async () => {
    await addSemester('2026-02-23', '2026-07-15');
    await seed(['2026-08-01', '2026-08-08', '2026-08-15']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-08-01', updates: { locationName: '新校区' } });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
    expect(res.body.semesterFiltered).toBeUndefined();
    expect(res.body.hint).toBeUndefined();
  });

  it('case 3: cross-semester (mixed) with semesterOnly=true (default) → only in-semester, with hint', async () => {
    await addSemester('2026-02-23', '2026-07-15');
    await seed(['2026-07-10', '2026-07-13', '2026-08-01', '2026-08-08']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-07-01', updates: { locationName: '新校区' } });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.semesterFiltered).toBe(2);
    expect(res.body.hint).toContain('semesterOnly=false');
  });

  it('case 3b: cross-semester with semesterOnly=false → modifies all, no hint', async () => {
    await addSemester('2026-02-23', '2026-07-15');
    await seed(['2026-07-10', '2026-08-01']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-07-01', semesterOnly: false, updates: { locationName: 'X' } });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.semesterFiltered).toBeUndefined();
  });

  it('case 4: no semesters defined → modifies all, no hint', async () => {
    await seed(['2026-05-04', '2026-08-01']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', updates: { locationName: 'X' } });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.semesterFiltered).toBeUndefined();
  });

  it('weekday omitted → matches all weekdays (no implicit weekday filter)', async () => {
    await seed(['2026-08-01', '2026-08-02', '2026-08-03']); // Sat, Sun, Mon
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-08-01', updates: { locationName: 'Y' } });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
  });
});

describe('PUT /api/schedules/batch — update validation', () => {
  it.each([
    [{ durationBilling: 'not-a-number' }, 'durationBilling'],
    [{ durationBilling: -1 }, 'durationBilling'],
    [{ locationLat: 91 }, 'locationLat'],
    [{ locationLng: -181 }, 'locationLng'],
  ])('rejects invalid nested update %o', async (updates, field) => {
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', updates });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(field);
  });
});

// 只改 startTime 或只改 endTime 时，服务端要为这一批重算计费时长，可这一批的时间
// 各不相同，"该按哪个算"是猜不出来的。放行的话代码会掉到下面那行，拿 candidates[0]
// 的时间算出一个值写到每一行上——一节 90 分钟的课和一节 60 分钟的课从此记成同一个
// 时长，报表和结算金额跟着错，而接口返回 200，界面上什么都看不出来。
// 注意这一段只在改动涉及 startTime/endTime 时才进入（只改地点不重算，也就不需要拦）。
describe('PUT /api/schedules/batch — 时间不一致时不许猜计费时长', () => {
  async function seed(rows) {
    for (const [date, st, et] of rows) {
      const r = await request(app).post('/api/schedules').set(auth(token))
        .send({ classId, date, startTime: st, endTime: et });
      expect(r.status).toBe(200);
    }
  }

  it('结束时间不一致时，只改开始时间被拒', async () => {
    await seed([['2026-06-01', '09:00', '10:00'], ['2026-06-08', '09:00', '10:30']]);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-06-01', toDate: '2026-06-08', updates: { startTime: '08:30' } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('durationBilling');
  });

  it('开始时间不一致时，只改结束时间被拒', async () => {
    await seed([['2026-06-02', '09:00', '11:00'], ['2026-06-09', '10:00', '11:00']]);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-06-02', toDate: '2026-06-09', updates: { endTime: '11:30' } });

    expect(res.status).toBe(400);
  });

  // 对照：这一批时间一致时同样的改法必须走得通，并按新的时间重算时长——
  // 否则上面两个 400 也可能只是「批量改时间坏了」。
  it('时间一致时照常改，并重算计费时长', async () => {
    await seed([['2026-06-03', '09:00', '10:30'], ['2026-06-10', '09:00', '10:30']]);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-06-03', toDate: '2026-06-10', updates: { startTime: '09:30' } });

    expect(res.status).toBe(200);
    const rows = await request(app).get('/api/schedules?start=2026-06-03&end=2026-06-10').set(auth(token));
    const touched = rows.body.filter(r => r.startTime === '09:30');
    expect(touched.length).toBe(2);
    for (const r of touched) expect(r.durationBilling).toBe(60);
  });
});

describe('DELETE /api/schedules/batch', () => {
  it('deletes by ids array', async () => {
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ ids: [id] });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
  });

  it('deletes by date range', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ start: '2026-05-01', end: '2026-05-31' });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
  });

  it('dryRun 预览在每个出口都自报身份，且一行不删', async () => {
    // 同 PUT /batch 的规矩：忘了去掉 dryRun 的调用方拿着 count:N 报告「已删」——
    // 改期还能再改回来，删除不能。
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });

    const byIds = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ ids: [id], dryRun: true });
    expect(byIds.body).toMatchObject({ dryRun: true, count: 1 });

    const byClass = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', dryRun: true });
    expect(byClass.body).toMatchObject({ dryRun: true, count: 1 });

    const byRange = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ start: '2026-05-01', end: '2026-05-31', dryRun: true });
    expect(byRange.body).toMatchObject({ dryRun: true, count: 1 });

    // 空结果出口也要自报：恰好在「一条都没匹配上」时读错，调用方会以为删过了
    const empty = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2027-01-01', dryRun: true });
    expect(empty.body).toMatchObject({ dryRun: true, count: 0 });

    // 日期范围模式里一个班都筛不出来时的提前返回
    const noClasses = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId: 999, start: '2026-05-01', end: '2026-05-31', dryRun: true });
    expect(noClasses.body).toMatchObject({ dryRun: true, count: 0 });

    const list = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(list.body).toHaveLength(1);

    const real = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ ids: [id] });
    expect(real.body.dryRun).toBeUndefined();
    expect(real.body.count).toBe(1);
  });

  it('参数是数组时 400，而不是到绑定层抛 500', async () => {
    // 与 PUT /batch 同一条规矩：[] 逐元素校验全过、又是真值，classId: [] 会混进
    // byClassId 分支，eq(classes.id, []) 在绑定时抛错。
    for (const body of [
      { classId: [], fromDate: '2026-05-01' },
      { classId: [classId], fromDate: '2026-05-01' },
      { start: [], end: '2026-05-31' },
      { start: '2026-05-01', end: [] },
      { ids: [1], semesterOnly: [false] },
      { ids: [1], dryRun: [true] },
    ]) {
      const res = await request(app).delete('/api/schedules/batch').set(auth(token)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });
});

// 学期行的日期坏了（旧备份原样还原的 '2026-9-1'）时不参与学期判断——这一条对批量
// 位移有守卫和文档，批量删除/批量创建走的是同一个 semesterMembership，钉住它：
// 按字符串比，'2026-10-08' 在「学期外」、'2027-09-30' 在「学期内」，两头都错的判断
// 不如不判。这些行在学期管理页里看得见、改得了。
describe('坏学期行不参与批量删除/创建的学期判断', () => {
  async function seedCorruptSemester() {
    const { semesters } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '坏秋季', type: 'fall', startDate: '2026-9-1', endDate: '2027-1-20',
    }).run();
  }

  it('DELETE /batch 不按坏行过滤，两节都删', async () => {
    await seedCorruptSemester();
    for (const date of ['2026-10-08', '2027-09-30']) {
      await request(app).post('/api/schedules').set(auth(token))
        .send({ classId, date, startTime: '09:00', endTime: '10:30' });
    }

    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-01-01' });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.semesterFiltered).toBeUndefined();
  });

  it('POST /batch 日期模式不按坏行报跨学期', async () => {
    await seedCorruptSemester();

    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, dates: ['2026-10-08', '2027-09-30'], startTime: '09:00', endTime: '10:30' });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
  });
});

describe('PUT /api/schedules/batch — uniqueness conflicts', () => {
  it('returns 409 (not 500) when the batch would create duplicate (class,date,startTime)', async () => {
    // Two schedules on the same date at different times
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '08:00', endTime: '09:00' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '10:00', endTime: '11:00' });

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({
        classId,
        fromDate: '2026-05-04',
        toDate: '2026-05-04',
        updates: { startTime: '14:00', endTime: '15:00' },
      });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('重复排课');

    // Nothing was partially applied
    const list = await request(app).get('/api/schedules')
      .query({ start: '2026-05-04', end: '2026-05-04' }).set(auth(token));
    expect(list.body).toHaveLength(2);
    expect(list.body.map(s => s.startTime).sort()).toEqual(['08:00', '10:00']);
  });
});

describe('GET /api/schedules/summary', () => {
  it('returns empty summary when no schedules', async () => {
    const res = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(0);
    expect(res.body.hours).toBe(0);
    expect(res.body.revenue).toBe(0);
    expect(res.body.byClass).toEqual([]);
  });

  it('returns aggregated summary', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.hours).toBe(1.5);
    expect(res.body.byClass).toHaveLength(1);
    expect(res.body.byClass[0].count).toBe(1);
  });

  it('caches JSON summary responses', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });

    const first = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(first.status).toBe(200);
    expect(first.headers['x-report-cache']).toBe('miss');

    const second = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(second.status).toBe(200);
    expect(second.headers['x-report-cache']).toBe('hit');
    expect(second.body).toEqual(first.body);
  });

  it('invalidates cached summary after schedule write', async () => {
    const first = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(first.headers['x-report-cache']).toBe('miss');

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });

    const second = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(second.status).toBe(200);
    expect(second.headers['x-report-cache']).toBe('miss');
    expect(second.body.count).toBe(1);
  });

  it('requires start/end params', async () => {
    const res = await request(app).get('/api/schedules/summary').set(auth(token));
    expect(res.status).toBe(400);
  });

  it('CSV export prefixes formula-injection cells with single quote', async () => {
    const { classes } = await import('../db/schema.js');
    drizzleDb.update(classes).set({ name: '=cmd|attack' }).where(eq(classes.id, classId)).run();
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31&format=csv').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.text).toContain(`"'=cmd|attack"`);
  });
});

describe('GET /api/schedules/free-slots edge cases', () => {
  it('rejects when after >= before', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&after=20:00&before=10:00').set(auth(token));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/schedules/free-slots parameter validation', () => {
  it('rejects invalid after time format', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&after=not-a-time').set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('after');
  });

  it('rejects invalid before time format', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&before=99:00').set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('before');
  });

  it('rejects invalid date format', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=not-a-date').set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('date');
  });

  it('rejects invalid range dates in multi-day mode', async () => {
    const res = await request(app).get('/api/schedules/free-slots?start=2026-13-01&end=2026-05-05').set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('start');
  });

  it('still accepts valid parameters', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&after=08:00&before=22:00').set(auth(token));
    expect(res.status).toBe(200);
  });

  it('rejects a non-numeric minDuration', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&minDuration=nope').set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('minDuration');
  });

  it('rejects reversed and overlong multi-day ranges', async () => {
    const reversed = await request(app).get('/api/schedules/free-slots?start=2026-05-05&end=2026-05-04').set(auth(token));
    expect(reversed.status).toBe(400);
    const overlong = await request(app).get('/api/schedules/free-slots?start=2026-01-01&end=2027-01-02').set(auth(token));
    expect(overlong.status).toBe(400);
  });
});

describe('GET /api/schedules/free-slots', () => {
  it('returns full day free when no schedules', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.date).toBe('2026-05-04');
    expect(res.body.slots).toEqual([{ start: '08:00', end: '22:30' }]);
  });

  it('excludes scheduled time from free slots', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([
      { start: '08:00', end: '09:00' },
      { start: '10:30', end: '22:30' },
    ]);
  });

  it('空时间的旧行不会把整天空闲吞掉', async () => {
    const { schedules } = await import('../db/schema.js');
    // 校验加上之前存进来的行：空开始时间让 scheduleBounds 算出 NaN，游标一旦被
    // 写成 NaN，之后每段比较都是 false，整天被报成已约满（批量模式则整天消失）。
    drizzleDb.insert(schedules).values({ classId, date: '2026-05-04', startTime: '', endTime: '10:00', durationBilling: 60 }).run();
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30' });
    const expected = [
      { start: '08:00', end: '09:00' },
      { start: '10:30', end: '22:30' },
    ];
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual(expected);
    const bulk = await request(app).get('/api/schedules/free-slots?start=2026-05-04&end=2026-05-04').set(auth(token));
    expect(bulk.status).toBe(200);
    expect(bulk.body).toEqual([{ date: '2026-05-04', slots: expected }]);
  });

  // 零时长的旧行是空区间，不占时间：不能把一整段空闲切成两段，再被 minDuration 整段筛掉。
  it('零时长的旧行不切开空闲时段', async () => {
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({ classId, date: '2026-05-04', startTime: '09:30', endTime: '09:30', durationBilling: 0 }).run();
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&minDuration=800').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([{ start: '08:00', end: '22:30' }]);
    const bulk = await request(app).get('/api/schedules/free-slots?start=2026-05-04&end=2026-05-04&minDuration=800').set(auth(token));
    expect(bulk.body).toEqual([{ date: '2026-05-04', slots: [{ start: '08:00', end: '22:30' }] }]);
  });

  it('respects after/before parameters', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '14:00', endTime: '16:00' });
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&after=12:00&before=18:00').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([
      { start: '12:00', end: '14:00' },
      { start: '16:00', end: '18:00' },
    ]);
  });

  it('does not extend a free slot past the requested window for a later schedule', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '23:00', endTime: '23:30' });
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&after=08:00&before=22:30').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([{ start: '08:00', end: '22:30' }]);
  });

  it('accounts for an overnight schedule from the previous date', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-03', startTime: '23:00', endTime: '01:00' });
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&after=00:00&before=02:00').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([{ start: '01:00', end: '02:00' }]);
  });

  it('filters by minDuration', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:00' });
    // Without minDuration: 08:00-09:00, 10:00-10:30
    // With minDuration=60: 08:00-09:00 kept, 10:00-10:30 (30min) filtered
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&after=08:00&before=10:30&minDuration=60').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([
      { start: '08:00', end: '09:00' },
    ]);
  });

  it('supports multi-day query with start+end', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:00' });
    const res = await request(app).get('/api/schedules/free-slots?start=2026-05-04&end=2026-05-05').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].date).toBe('2026-05-04');
    expect(res.body[0].slots).toHaveLength(2);
    expect(res.body[1].date).toBe('2026-05-05');
    expect(res.body[1].slots).toEqual([{ start: '08:00', end: '22:30' }]);
  });

  it('applies minDuration to a multi-day query when the teacher has no classes', async () => {
    const { classes } = await import('../db/schema.js');
    drizzleDb.delete(classes).where(eq(classes.id, classId)).run();
    const res = await request(app)
      .get('/api/schedules/free-slots?start=2026-05-04&end=2026-05-05&after=08:00&before=09:00&minDuration=90')
      .set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('requires date or start+end', async () => {
    const res = await request(app).get('/api/schedules/free-slots').set(auth(token));
    expect(res.status).toBe(400);
  });
});

// 保存时的冲突警告和标红/GET /conflicts 得是同一个说法：夹在新课中间的零时长旧行，
// 前者曾报「冲突」、后两者不认。
describe('零时长旧行：保存警告与 GET /conflicts 一致', () => {
  it('夹在新课中间的零时长旧行不算冲突', async () => {
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({ classId, date: '2026-05-04', startTime: '09:30', endTime: '09:30', durationBilling: 0 }).run();
    const created = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00' });
    expect(created.status).toBe(200);
    expect(created.body.warnings ?? []).toEqual([]);
    const conflicts = await request(app).get('/api/schedules/conflicts?start=2026-05-04&end=2026-05-04').set(auth(token));
    expect(conflicts.body.total).toBe(0);
  });
});

describe('GET /api/schedules/conflicts', () => {
  it('returns empty when no schedules', async () => {
    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect(res.body.groups).toEqual([]);
  });

  it('returns empty when schedules do not overlap', async () => {
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:00' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '10:00', endTime: '11:00' });
    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('detects overlapping schedules on same day', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '物理班', grade: '高一', subject: '物理', studentCount: 3, unitPrice: 120,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-04', startTime: '10:00', endTime: '12:00' });

    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.groups).toHaveLength(1);
    expect(res.body.groups[0].date).toBe('2026-05-04');
    expect(res.body.groups[0].schedules).toHaveLength(2);
  });

  it('respects limit parameter', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '物理班B', grade: '高二', subject: '物理', studentCount: 2, unitPrice: 100,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-04', startTime: '10:00', endTime: '12:00' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-05', startTime: '09:00', endTime: '11:00' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-05', startTime: '10:00', endTime: '12:00' });

    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-01&end=2026-05-31&limit=1').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.groups).toHaveLength(1);
  });

  it('schedules on different days do not conflict', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '英语班', grade: '高一', subject: '英语', studentCount: 4, unitPrice: 90,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00' });
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-05', startTime: '09:00', endTime: '11:00' });

    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.body.total).toBe(0);
  });

  it('detects an overnight class overlapping the following morning', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '次日班', grade: '高一', subject: '物理', studentCount: 3, unitPrice: 120,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '23:00', endTime: '01:00' });
    const created = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-05', startTime: '00:30', endTime: '02:00' });
    expect(created.body.warnings).toHaveLength(1);
    // 冲突的是前一天的课：不带日期的话，「23:00–01:00」读起来像同一天一节并不重叠的课。
    expect(created.body.warnings[0]).toEqual(expect.objectContaining({ date: '2026-05-04', startTime: '23:00', endTime: '01:00' }));

    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-05&end=2026-05-05').set(auth(token));
    expect(res.body.total).toBe(1);
    expect(res.body.groups[0].schedules).toHaveLength(2);
  });

  // 上面那条只走了「往前看一天」：后建的是次日早课。反过来——先有次日早课、后建当晚的
  // 跨午夜课，或者只查晚课那一天——要靠「往后看一天」（findConflicts 的相邻日、
  // GET /conflicts 的 ctxEnd）。conflictContextRange 两端的单测钉不住调用方少取的那一天。
  it('detects the overlap from the night side too (next-day context)', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '次日班', grade: '高一', subject: '物理', studentCount: 3, unitPrice: 120,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-05', startTime: '00:30', endTime: '02:00' });
    const created = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '23:00', endTime: '01:00' });
    expect(created.body.warnings).toEqual([expect.objectContaining({ date: '2026-05-05', startTime: '00:30', endTime: '02:00' })]);

    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-04&end=2026-05-04').set(auth(token));
    expect(res.body.total).toBe(1);
    expect(res.body.groups[0].schedules).toHaveLength(2);
  });

  it('does not report the morning and night of one date as overlapping', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '夜间班', grade: '高一', subject: '物理', studentCount: 3, unitPrice: 120,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '00:30', endTime: '02:00' });
    const created = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: classId2, date: '2026-05-04', startTime: '23:00', endTime: '01:00' });
    expect(created.body.warnings).toBeUndefined();

    const res = await request(app).get('/api/schedules/conflicts?start=2026-05-04&end=2026-05-04').set(auth(token));
    expect(res.body.total).toBe(0);
  });
});

describe('matchPricing fallback', () => {
  it('uses class default pricing when no pricing record matches the date', async () => {
    const { classPricing } = await import('../db/schema.js');
    // Add a future-dated pricing record only (effectiveFrom after schedule date)
    drizzleDb.insert(classPricing).values({
      classId, studentCount: 5, unitPrice: 200, discountAmount: 0, effectiveFrom: '2027-01-01',
    }).run();

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:00' });

    // Summary should use class default (unitPrice=100, studentCount=5), NOT the future pricing (200)
    const res = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.byClass[0].revenue).toBe(100 * 5 * 1); // 500, not 200*5*1=1000
  });

  it('uses matching pricing record when one exists for the date', async () => {
    const { classPricing } = await import('../db/schema.js');
    drizzleDb.insert(classPricing).values({
      classId, studentCount: 5, unitPrice: 150, discountAmount: 0, effectiveFrom: '2026-05-01',
    }).run();

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:00' });

    const res = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.byClass[0].revenue).toBe(150 * 5 * 1); // 750, uses the pricing record
  });

  it('CSV export uses class default when no pricing record matches', async () => {
    const { classPricing } = await import('../db/schema.js');
    drizzleDb.insert(classPricing).values({
      classId, studentCount: 5, unitPrice: 300, discountAmount: 0, effectiveFrom: '2027-01-01',
    }).run();

    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:00' });

    const res = await request(app).get('/api/schedules/export?start=2026-05-01&end=2026-05-31&format=csv').set(auth(token));
    expect(res.status).toBe(200);
    // Should show class default unitPrice=100, not the future 300
    expect(res.text).toContain('"100"');
    expect(res.text).not.toContain('"300"');
  });
});

// 班级删除是软删（只把 deleted 置 true，排课行原样留着）。冲突检查若不筛掉
// 已删班级，那些课就会一直跟新排的课"撞车"——用户在界面上已经看不到这个班了，
// 却每次排课都收到一条指不出是谁的冲突提醒，而且永远消不掉。
// 两次探测必须落在同一天、都只跟"待删班"那节课重叠，否则测的就不是这个筛选。
describe('已删除班级的排课不再参与冲突提醒', () => {
  it('删掉班级后，同一天同样重叠的新课不再收到冲突警告', async () => {
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '待删班', grade: '高一', subject: '物理', studentCount: 3, unitPrice: 120,
    }).run();
    const doomedId = Number(r2.lastInsertRowid);

    // 待删班：05-06 09:00~11:00
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: doomedId, date: '2026-05-06', startTime: '09:00', endTime: '11:00' });

    // 对照：还没删时，落在它区间里的课确实会收到警告
    const before = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-06', startTime: '09:15', endTime: '09:45' });
    expect(before.status).toBe(200);
    expect(before.body.warnings?.length ?? 0).toBeGreaterThan(0);

    drizzleDb.update(classes).set({ deleted: true }).where(eq(classes.id, doomedId)).run();

    // 同一天、同样落在待删班那节课的区间里，且不与上面那节 09:15~09:45 重叠
    const after = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-06', startTime: '10:15', endTime: '10:45' });
    expect(after.status).toBe(200);
    expect(after.body.warnings).toBeUndefined();
  });
});

// 经纬度的上下限在四处各写了一遍（建排课、改排课、批量改、班级默认地点），
// 此前只有"批量改"那一份有用例。越界坐标存进去不会报错，只会把课钉在地图上
// 一个不存在的点——和地理编码返回坏坐标是同一类后果。
describe('排课的经纬度边界', () => {
  it.each([
    ['纬度超上限', { locationLat: 91 }, '纬度'],
    ['纬度超下限', { locationLat: -91 }, '纬度'],
    ['经度超上限', { locationLng: 181 }, '经度'],
    ['经度超下限', { locationLng: -181 }, '经度'],
  ])('POST 时%s被拒', async (_label, patch, word) => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-20', startTime: '09:00', endTime: '10:00', ...patch });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(word);
  });

  it.each([
    ['纬度超上限', { locationLat: 91 }],
    ['经度超下限', { locationLng: -181 }],
  ])('PUT 时%s被拒', async (_label, patch) => {
    const { body: { id } } = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-21', startTime: '09:00', endTime: '10:00' });
    const res = await request(app).put(`/api/schedules/${id}`).set(auth(token)).send(patch);
    expect(res.status).toBe(400);
  });

  it('边界值本身是允许的', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-22', startTime: '09:00', endTime: '10:00', locationLat: 90, locationLng: -180 });
    expect(res.status).toBe(200);
  });
});

// 批量删除的 ids 上限：不封顶的话一次请求就能塞进任意长的数组。
describe('批量删除的 ids 上限', () => {
  it('超过 500 项时被拒并说明上限', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => i + 1);
    const res = await request(app).delete('/api/schedules/batch').set(auth(token)).send({ ids });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('ids 最多 500 项');
  });

  it('正好 500 项是允许的', async () => {
    const ids = Array.from({ length: 500 }, (_, i) => i + 1);
    const res = await request(app).delete('/api/schedules/batch').set(auth(token)).send({ ids });
    expect(res.status).toBe(200);
  });
});

// GET /api/schedules 的 365 天上限两个方向都是承重的，而两侧此前都没有用例：
// 不加筛选时要拦住（否则一次请求把整库排课拉出来），
// 带 classId/studentId 时必须放行——ScheduleHistory 正是靠这一点一次拉完某个班的
// 全部排课（DATE_MIN~DATE_MAX，1100 年），CLAUDE.md 把这条写成了约定。
// limit 的上下夹取是 agent-help 对外写明的约定（schedules 上限 1000、
// conflicts 上限 100），而且是承重的：下界被去掉时 limit=-1 会原样传给 SQL，
// 而 SQLite 的 LIMIT -1 表示"不限"——于是一个负数就能把分页整个绕过去，
// 一次把全部排课拉出来。两处此前都没有用例。
describe('分页 limit 的夹取', () => {
  async function seed(n) {
    for (let i = 0; i < n; i++) {
      const d = `2026-03-${String(i + 1).padStart(2, '0')}`;
      await request(app).post('/api/schedules').set(auth(token))
        .send({ classId, date: d, startTime: '09:00', endTime: '10:00' });
    }
  }

  it('limit 为负数时夹到 1，而不是变成"不限"', async () => {
    await seed(3);
    const res = await request(app)
      .get('/api/schedules?start=2026-03-01&end=2026-03-31&limit=-1').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  // limit=0 走的不是夹取那条路：parseInt('0') || 100 里的 0 是假值，
  // 所以它回落到默认的 100，而不是被夹成 1。行为本身没问题（要 0 条等于没说），
  // 但容易看错，钉一下省得下次有人把 || 改成 ??（那样 0 就真成 0 条了）。
  it('limit=0 回落到默认值，不是 0 条', async () => {
    await seed(3);
    const res = await request(app)
      .get('/api/schedules?start=2026-03-01&end=2026-03-31&limit=0').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
  });

  // 库里只有 3 行的话，"不超过 1000"在有没有上限两种情况下都成立——
  // 这条用例原来就是这么写的，把 1000 的上限整个拿掉照样绿。要看出上限，
  // 库里就得多于 1000 行。
  it('limit 超过上限时按上限返回，不报错', async () => {
    const { schedules } = await import('../db/schema.js');
    const stmt = drizzleDb.$client.prepare(
      'INSERT INTO schedules (class_id, date, start_time, end_time, duration_billing) VALUES (?, ?, ?, ?, ?)'
    );
    // (class_id, date, start_time) 唯一，所以按分钟铺开：1100 行跨若干天。
    drizzleDb.$client.transaction(() => {
      for (let i = 0; i < 1100; i++) {
        const day = 1 + Math.floor(i / 60);
        const minute = i % 60;
        stmt.run(classId, `2026-03-${String(day).padStart(2, '0')}`,
          `09:${String(minute).padStart(2, '0')}`, '23:00', 60);
      }
    })();

    const res = await request(app)
      .get('/api/schedules?start=2026-03-01&end=2026-03-31&limit=999999').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.length, 'limit 的 1000 上限没生效').toBe(1000);
  });

  it('limit 在上限以内时按给的数量返回（对照）', async () => {
    await seed(3);
    const res = await request(app)
      .get('/api/schedules?start=2026-03-01&end=2026-03-31&limit=2').set(auth(token));
    expect(res.body).toHaveLength(2);
  });

  // 钉的是对外承诺的行为：负数 limit 不会把全部冲突组一次端出来。
  // 注意这里的 Math.max(1, ...) 本身是惰性的——收集循环写的是
  // `if (conflictGroups.length >= limit) break;`，limit 为 -1 时第一组就满足
  // 1 >= -1，照样只返回一组。所以这条用例盯的是结果，不是那个下界表达式；
  // 上界（100）要造出 100 组以上才观察得到，不值当。
  it('conflicts 的 limit 为负数时也只返回一组', async () => {
    // 必须先真的造出多个冲突组，否则 groups 是空的，"不超过 1 组"怎么都成立。
    // 三天，每天两节互相重叠的课 = 三组。
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId, name: '冲突班', grade: '高一', subject: '物理', studentCount: 1, unitPrice: 100,
    }).run();
    const other = Number(r2.lastInsertRowid);
    for (const d of ['2026-03-02', '2026-03-03', '2026-03-04']) {
      await request(app).post('/api/schedules').set(auth(token))
        .send({ classId, date: d, startTime: '09:00', endTime: '11:00' });
      await request(app).post('/api/schedules').set(auth(token))
        .send({ classId: other, date: d, startTime: '10:00', endTime: '12:00' });
    }

    const all = await request(app)
      .get('/api/schedules/conflicts?start=2026-03-01&end=2026-03-31').set(auth(token));
    expect(all.body.groups.length).toBeGreaterThan(1);

    const clamped = await request(app)
      .get('/api/schedules/conflicts?start=2026-03-01&end=2026-03-31&limit=-1').set(auth(token));
    expect(clamped.status).toBe(200);
    expect(clamped.body.groups).toHaveLength(1);
  });
});

// validateRange 是 GET / 、/summary、/export、/free-slots、/conflicts 五个端点共用的
// 唯一一道日期闸门——服务端这半边的日期上下限全靠它。而它的判据是
// `!isValidDate(start) || !isValidDate(end)`：把 || 写成 && 的话，**只有一端越界**
// 的区间就会被放行，/summary 会拿 1899 年到今天的数据算出一个看着完全正常的
// 收入数字返回 200。此前所有 400 用例两端都是坏的，这个 || 从来没被区分过。
// 学期区间含首尾两天（agent-help 写的是"含起止日"，客户端 semesterRange 也这么算）。
// 这个 >= / <= 一旦收紧成开区间，正好排在学期第一天或最后一天的课就被判成"学期外"。
// 最要命的是下面第二条：学期保护只在"一部分在内、一部分在外"时才生效，
// 所以当唯一那节在学期内的课是边界课时，判错会让 inSemester 变成空集——
// 保护整个失效，这一批**全部**被删掉，而删除是不可撤销的。
// 同一个班在同一天同一时刻排两节课是最常撞上的冲突，而这三处 409 此前一个用例都没有。
// 去掉之后错误会掉到兜底处理器：唯一索引 idx_schedules_unique 抛出的约束冲突
// 变成一句「Internal server error」，老师只知道"出错了"，不知道是这一格已经有课了。
describe('同一班级同一时刻不能排两节课', () => {
  it('单条新建重复时 409，并说清是重复排课', async () => {
    const first = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-04-06', startTime: '09:00', endTime: '10:00' });
    expect(first.status).toBe(200);

    const dup = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-04-06', startTime: '09:00', endTime: '11:00' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('该班级在此日期的同一时间已有排课');
  });

  // 对照：换个开始时间就不算重复（唯一键是 班级+日期+开始时间）
  it('同一天不同开始时间不算重复', async () => {
    expect((await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-04-07', startTime: '09:00', endTime: '10:00' })).status).toBe(200);
    expect((await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-04-07', startTime: '11:00', endTime: '12:00' })).status).toBe(200);
  });

  it('批量新建里混有重复日期时 409，并说清是哪一类问题', async () => {
    expect((await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-04-13', startTime: '09:00', endTime: '10:00' })).status).toBe(200);

    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, dates: ['2026-04-13', '2026-04-20'], startTime: '09:00', endTime: '10:00' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('部分日期同一时间已有排课，请检查冲突');
  });
});

// 区间倒挂时要当场说明，而不是默默匹配到 0 条然后回一句"改了 0 条"——
// 那种结果看起来像"没有符合条件的课"，用户不会想到是自己把日期填反了。
describe('批量修改的 fromDate/toDate 顺序', () => {
  it('fromDate 晚于 toDate 时 400，并说明顺序要求', async () => {
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-06-30', toDate: '2026-06-01', updates: { locationName: 'x' } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('fromDate 须不晚于 toDate');
  });

  it('顺序正确时照常执行', async () => {
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-06-01', toDate: '2026-06-30', updates: { locationName: 'x' } });
    expect(res.status).toBe(200);
  });
});

describe('学期边界的首尾两天算在学期内', () => {
  let semClassId, otherId;
  beforeEach(async () => {
    const { semesters, classes } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '边界学期', type: 'spring', startDate: '2026-06-01', endDate: '2026-06-30',
    }).run();
    clearSemesterCache();
    const r = drizzleDb.insert(classes).values({
      teacherId, name: '边界班', grade: '高一', subject: '数学', studentCount: 1, unitPrice: 100,
    }).run();
    semClassId = Number(r.lastInsertRowid);
    otherId = semClassId;
  });

  async function add(date) {
    const r = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: semClassId, date, startTime: '09:00', endTime: '10:00' });
    expect(r.status).toBe(200);
  }

  it('首日和末日的课都算学期内，只过滤掉真正在外面的那节', async () => {
    await add('2026-06-01');   // 学期第一天
    await add('2026-06-30');   // 学期最后一天
    await add('2026-05-20');   // 学期之外

    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId: semClassId, start: '2026-05-01', end: '2026-07-31', dryRun: true });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);            // 两节边界课
    expect(res.body.semesterFiltered).toBe(1); // 学期外那一节
  });

  it('唯一在学期内的是边界课时，保护不能整个失效', async () => {
    await add('2026-06-01');   // 唯一在学期内的，且正好是首日
    await add('2026-05-20');   // 学期之外

    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId: semClassId, start: '2026-05-01', end: '2026-07-31', dryRun: true });

    expect(res.status).toBe(200);
    // 判错的话 inSemester 为空 → 过滤不启用 → count 变成 2（两节全删）
    expect(res.body.count).toBe(1);
    expect(res.body.semesterFiltered).toBe(1);
  });

  // 同一个"含首尾"判据在批量新建的跨学期检查里还有第二份（schedules.js 的
  // crossSemester 那段）。边界日判错的话，"一半在学期内一半在外"就识别不出来，
  // 那道 400 不会出现，课直接跨着学期边界排进去了。
  it.each([
    ['首日', '2026-06-01'],
    ['末日', '2026-06-30'],
  ])('批量新建时 %s 也算学期内，跨学期检查照常触发', async (_label, boundary) => {
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId: semClassId, dates: [boundary, '2026-05-20'], startTime: '14:00', endTime: '15:00' });

    expect(res.status).toBe(400);
    expect(res.body.crossSemester).toBe(true);
  });

  it('末日那一侧同理', async () => {
    await add('2026-06-30');
    await add('2026-07-10');

    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId: semClassId, start: '2026-05-01', end: '2026-07-31', dryRun: true });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.semesterFiltered).toBe(1);
  });
});

// 学期本身没有跨度上限（校验器只管日期合法和首尾顺序），而按学期批量排课是
// 一天一天同步走完整个区间的。一个打错的多年学期会让这个循环在事件循环上
// 跑满几秒——服务端在那期间对谁都没有响应。这道 550 天的闸门此前没有用例。
describe('按学期批量排课的跨度上限', () => {
  async function makeSemester(startDate, endDate) {
    const { semesters } = await import('../db/schema.js');
    const r = drizzleDb.insert(semesters).values({
      teacherId, name: `跨度_${startDate}`, type: 'spring', startDate, endDate,
    }).run();
    clearSemesterCache();
    return Number(r.lastInsertRowid);
  }

  it('超过 550 天时拒绝，并说明是学期跨度的问题', async () => {
    // 排课是从**今天**走起的（今天晚于学期开始时取今天，见 semesterRange 规则），
    // 所以要触发 550 天的闸门，得让"今天到学期结束"这一段超过 550 天。
    const far = new Date(Date.now() + 900 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const semesterId = await makeSemester('2026-01-01', far);
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, semesterId, weekday: 1, startTime: '09:00', endTime: '10:00' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('学期跨度过长，请检查学期起止日期');
  });

  // 对照：正常长度的学期必须照常排，否则上面那条也可能只是"按学期排课整个坏了"。
  it('正常长度的学期照常排课', async () => {
    // 同理，学期得还没过完，否则从今天走起一个日期都剩不下（400 No valid dates）。
    const start = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 120 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const semesterId = await makeSemester(start, end);
    const res = await request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, semesterId, weekday: 1, startTime: '09:00', endTime: '10:00' });

    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThan(0);
  });
});

describe('日期区间只有一端越界时也必须拒绝', () => {
  const BAD_START = ['1899-12-31', '2026-12-31'];
  const BAD_END = ['2026-01-01', '3000-01-01'];

  it.each([
    ['GET /', (q) => `/api/schedules?start=${q[0]}&end=${q[1]}`],
    ['/summary', (q) => `/api/schedules/summary?start=${q[0]}&end=${q[1]}`],
    ['/export', (q) => `/api/schedules/export?start=${q[0]}&end=${q[1]}`],
  ])('%s：start 越界、end 正常时 400', async (_label, url) => {
    const res = await request(app).get(url(BAD_START)).set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('YYYY-MM-DD');
  });

  it.each([
    ['GET /', (q) => `/api/schedules?start=${q[0]}&end=${q[1]}`],
    ['/summary', (q) => `/api/schedules/summary?start=${q[0]}&end=${q[1]}`],
    ['/export', (q) => `/api/schedules/export?start=${q[0]}&end=${q[1]}`],
  ])('%s：start 正常、end 越界时 400', async (_label, url) => {
    const res = await request(app).get(url(BAD_END)).set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('YYYY-MM-DD');
  });

  // 对照：两端都正常时照常返回，免得上面的断言靠"什么都拒"成立。
  it('两端都在范围内时正常返回', async () => {
    const res = await request(app)
      .get('/api/schedules/summary?start=2026-01-01&end=2026-12-31').set(auth(token));
    expect(res.status).toBe(200);
  });
});

describe('GET /api/schedules 的 365 天上限', () => {
  it('不带筛选且超过 365 天时被拒，并说清该怎么办', async () => {
    const res = await request(app).get('/api/schedules?start=2026-01-01&end=2027-01-03').set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('日期范围超过365天时请指定 classId 或 studentId 筛选条件');
  });

  // 边界要贴着测：只测「一年以内放行 + 明显超出拒绝」的话，把 > 365 写成 > 366
  // 察觉不到。注意跨度算的是 end - start（不含首日），所以 365 那一天是 2027-01-01。
  it('正好 365 天是允许的', async () => {
    const res = await request(app).get('/api/schedules?start=2026-01-01&end=2027-01-01').set(auth(token));
    expect(res.status).toBe(200);
  });

  it('多一天（366）就要被拒', async () => {
    const res = await request(app).get('/api/schedules?start=2026-01-01&end=2027-01-02').set(auth(token));
    expect(res.status).toBe(400);
  });

  it.each([
    ['classId', () => `classId=${classId}`],
    ['studentId', () => 'studentId=1'],
  ])('带 %s 时不受上限约束（排课历史靠这个一次拉完整个班）', async (_label, qs) => {
    const res = await request(app)
      .get(`/api/schedules?start=${DATE_MIN}&end=${DATE_MAX}&${qs()}`)
      .set(auth(token));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe('conflicts endpoint isolates by teacher', () => {
  it('does not return conflicts from another teacher', async () => {
    const { token: token2, id: teacherId2 } = await makeUser(drizzleDb, 'user2');
    const { classes } = await import('../db/schema.js');
    const r2 = drizzleDb.insert(classes).values({
      teacherId: teacherId2, name: '别班', grade: '高一', subject: '数学', studentCount: 3, unitPrice: 80,
    }).run();
    const classId2 = Number(r2.lastInsertRowid);

    // Both teachers have schedules overlapping on same day
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00' });
    await request(app).post('/api/schedules').set(auth(token2))
      .send({ classId: classId2, date: '2026-05-04', startTime: '10:00', endTime: '12:00' });

    // Teacher 1 should see no conflicts (only their own schedules)
    const res1 = await request(app).get('/api/schedules/conflicts?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(res1.body.total).toBe(0);

    // Teacher 2 should also see no conflicts
    const res2 = await request(app).get('/api/schedules/conflicts?start=2026-05-01&end=2026-05-31').set(auth(token2));
    expect(res2.body.total).toBe(0);
  });
});

describe('edge cases', () => {
  it('rejects startTime === endTime', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-08-01', startTime: '09:00', endTime: '09:00' });
    expect(res.status).toBe(400);
  });

  it('accepts cross-midnight schedule (end < start)', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-08-02', startTime: '22:00', endTime: '01:00' });
    expect(res.status).toBe(200);
    expect(res.body.endTime).toBe('01:00');
    expect(res.body.durationBilling).toBe(180);
  });

  it('accepts extended end time and stores clock time', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-08-03', startTime: '22:00', endTime: '25:00' });
    expect(res.status).toBe(200);
    expect(res.body.endTime).toBe('01:00');
    expect(res.body.durationBilling).toBe(180);
  });

  it('rejects an extended end time representing 24 hours or more', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-08-03', startTime: '10:00', endTime: '35:00' });
    expect(res.status).toBe(400);
  });

  it('allows an update to clear schedule location fields', async () => {
    const created = await request(app).post('/api/schedules').set(auth(token))
      .send({
        classId, date: '2026-08-04', startTime: '09:00', endTime: '10:00',
        locationName: '旧地点', locationLat: 31.2, locationLng: 121.4,
      });
    const res = await request(app).put(`/api/schedules/${created.body.id}`).set(auth(token))
      .send({ locationName: null, locationLat: null, locationLng: null });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ locationName: null, locationLat: null, locationLng: null });
  });
});

describe('PUT /api/schedules/:id location clearing', () => {
  it('clears stale coordinates when the location name is removed', async () => {
    const created = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-04', startTime: '09:00', endTime: '10:30',
              locationName: '一中', locationLat: 39.9, locationLng: 116.4 });
    expect(created.status).toBe(200);

    const res = await request(app).put(`/api/schedules/${created.body.id}`).set(auth(token))
      .send({ locationName: null });
    expect(res.status).toBe(200);
    // Keeping 39.9/116.4 would leave the row pointing at the place just removed
    expect(res.body.locationName).toBeNull();
    expect(res.body.locationLat).toBeNull();
    expect(res.body.locationLng).toBeNull();
  });

  it('keeps explicitly supplied coordinates even when the name is cleared', async () => {
    const created = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-05', startTime: '09:00', endTime: '10:30',
              locationName: '一中', locationLat: 39.9, locationLng: 116.4 });

    const res = await request(app).put(`/api/schedules/${created.body.id}`).set(auth(token))
      .send({ locationName: null, locationLat: 31.2, locationLng: 121.5 });
    expect(res.status).toBe(200);
    expect(res.body.locationLat).toBe(31.2);
    expect(res.body.locationLng).toBe(121.5);
  });
});

describe('GET /api/schedules/free-slots minDuration compatibility', () => {
  it('treats an empty minDuration the same as omitting it', async () => {
    const omitted = await request(app).get('/api/schedules/free-slots?date=2026-05-04').set(auth(token));
    // A client that always appends &minDuration= must not get a 400
    const blank = await request(app).get('/api/schedules/free-slots?date=2026-05-04&minDuration=').set(auth(token));
    expect(blank.status).toBe(200);
    expect(blank.body).toEqual(omitted.body);
  });

  it('still rejects a non-numeric minDuration', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&minDuration=abc').set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('minDuration');
  });

  it('still rejects a negative minDuration', async () => {
    const res = await request(app).get('/api/schedules/free-slots?date=2026-05-04&minDuration=-5').set(auth(token));
    expect(res.status).toBe(400);
  });
});

// 越界日期的 400 必须把范围写出来。这几处的后缀之前一条断言也没有：
// 把 DATE_RANGE_SUFFIX 整个去掉，整套服务端用例全绿。而它正是用户真正看到的那句话（前端
// 直接把服务端的 message 弹成 toast），只说「格式不对」的话老师无从知道到底要填什么。
describe('越界日期的报错里写出范围', () => {
  const OUT = '3000-01-01';

  it('GET /api/schedules 的区间校验', async () => {
    const res = await request(app).get(`/api/schedules?start=${OUT}&end=${OUT}`).set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(DATE_MIN);
    expect(res.body.error).toContain(DATE_MAX);
  });

  it('GET /api/schedules/free-slots 的日期参数', async () => {
    const res = await request(app).get(`/api/schedules/free-slots?start=${OUT}&end=${OUT}`).set(auth(token));
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(DATE_MIN);
    expect(res.body.error).toContain(DATE_MAX);
  });

  it('POST /api/schedules 的 date', async () => {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: OUT, startTime: '08:00', endTime: '10:00' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(DATE_MIN);
    expect(JSON.stringify(res.body)).toContain(DATE_MAX);
  });
});

// ?classId= 走的是「在本教师自己的班里再筛一遍」。把 filter 换成直接采用查询参数
// （classIds = queryClassIds）在五个端点上全都是绿的——因为现有用例只用自己的班号，
// 只证明了筛选会收窄，没证明它把别人的班号挡在外面。第 30 轮实测：这么改之后
// GET 会原样返回别的教师的排课，而 DELETE /batch 会把别人的课删掉。
describe('?classId= 只认本教师自己的班', () => {
  let otherClassId, otherScheduleId;

  beforeEach(async () => {
    const { classes, schedules, teachers } = await import('../db/schema.js');
    const other = drizzleDb.insert(teachers).values({
      username: 'other', passwordHash: 'x', name: 'other', apiKey: 'key-other',
    }).run();
    const oc = drizzleDb.insert(classes).values({
      teacherId: Number(other.lastInsertRowid), name: 'B的班', grade: '高二',
      subject: '物理', studentCount: 3, unitPrice: 200,
    }).run();
    otherClassId = Number(oc.lastInsertRowid);
    const os = drizzleDb.insert(schedules).values({
      classId: otherClassId, date: '2026-05-04', startTime: '09:00', endTime: '10:30',
      durationBilling: 90, locationName: 'B的秘密教室',
    }).run();
    otherScheduleId = Number(os.lastInsertRowid);
    // 第二节和第一节重叠：/conflicts 只报冲突组，别的教师那边得真有一组冲突，
    // 否则「结果里没有 B 的东西」在漏与不漏两种情况下都成立。
    drizzleDb.insert(schedules).values({
      classId: otherClassId, date: '2026-05-04', startTime: '10:00', endTime: '11:30',
      durationBilling: 90, locationName: 'B的另一间教室',
    }).run();
    // 本教师自己也排一节，避免走 classIds.length === 0 的短路。
    drizzleDb.insert(schedules).values({
      classId, date: '2026-05-04', startTime: '14:00', endTime: '15:00',
      durationBilling: 60, locationName: 'A的教室',
    }).run();
  });

  const range = { start: '2026-05-01', end: '2026-05-31' };

  it('GET /api/schedules 不返回别的教师的排课', async () => {
    const res = await request(app).get('/api/schedules')
      .query({ ...range, classId: otherClassId }).set(auth(token));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('B的秘密教室');
    expect(res.body.every(r => r.classId !== otherClassId)).toBe(true);
  });

  it('GET /api/schedules/summary 不统计别的教师的排课', async () => {
    const res = await request(app).get('/api/schedules/summary')
      .query({ ...range, classId: otherClassId }).set(auth(token));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('B的班');
  });

  it('GET /api/schedules/export 不导出别的教师的排课', async () => {
    const res = await request(app).get('/api/schedules/export')
      .query({ ...range, classId: otherClassId }).set(auth(token));
    expect(res.status).toBe(200);
    expect(String(res.text)).not.toContain('B的秘密教室');
  });

  it('GET /api/schedules/conflicts 不检查别的教师的排课', async () => {
    const res = await request(app).get('/api/schedules/conflicts')
      .query({ ...range, classId: otherClassId }).set(auth(token));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('B的');
    expect(res.body.total).toBe(0);

    // 正向对照：本教师自己也造一组冲突，不带 classId 查得出来。没有这一条的话，
    // 上面的"零冲突"在挡住了和根本查不出东西两种情况下都成立。
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({
      classId, date: '2026-05-04', startTime: '14:30', endTime: '16:00',
      durationBilling: 90, locationName: 'A的另一间教室',
    }).run();
    const mine = await request(app).get('/api/schedules/conflicts').query(range).set(auth(token));
    expect(mine.status).toBe(200);
    expect(mine.body.total).toBe(1);
    expect(JSON.stringify(mine.body)).not.toContain('B的');
  });

  // 这一条是最要紧的：读漏了是泄漏，写漏了是别人的数据没了。
  it('DELETE /api/schedules/batch 删不掉别的教师的排课', async () => {
    const { schedules } = await import('../db/schema.js');
    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ ...range, classId: otherClassId });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(0);

    const still = drizzleDb.select().from(schedules).all().filter(r => r.id === otherScheduleId);
    expect(still, '别的教师的排课被删掉了').toHaveLength(1);
  });

  // 逗号分隔的多班号只有 GET 支持（DELETE /batch 的校验要求 classId 是单个整数，
  // 传列表会 400）。混着自己的和别人的班号时，只该返回自己那个班的课。
  it('GET 同时传自己和别人的班号时，只返回自己的班', async () => {
    const res = await request(app).get('/api/schedules')
      .query({ ...range, classId: `${classId},${otherClassId}` }).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].classId).toBe(classId);
    expect(JSON.stringify(res.body)).not.toContain('B的秘密教室');
  });

  it('DELETE /batch 传逗号列表时直接 400，不会被当成多个班', async () => {
    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ ...range, classId: `${classId},${otherClassId}` });
    expect(res.status).toBe(400);
  });
});

// 排课的每一次写入都直接改报表金额，写完必须清报表缓存。缓存 TTL 是 60 秒：
// 不清的话，删掉一节课再看报表，收入还是旧的，响应头还写着 X-Report-Cache: hit，
// 页面上没有任何"这是旧数据"的迹象。九条写路径此前只有 POST 一条有用例。
//
// 铺数据必须在灌缓存之前：铺数据本身就是一次写入，也会清缓存。混在一起的话，
// 被测的那一次写入即使不清缓存，用例照样绿（第一版就是这么写的，六处删掉全绿）。
describe('排课写操作会让报表缓存失效', () => {
  const key = () => ({ teacherId, start: '2026-01-01', end: '2026-12-31' });

  async function seedSchedule(date) {
    const res = await request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date, startTime: '09:00', endTime: '10:30' });
    expect(res.status).toBe(200);
    return res.body.id ?? res.body[0]?.id;
  }

  it.each([
    ['POST /api/schedules', null, () => request(app).post('/api/schedules').set(auth(token))
      .send({ classId, date: '2026-05-06', startTime: '09:00', endTime: '10:30' })],
    ['POST /batch', null, () => request(app).post('/api/schedules/batch').set(auth(token))
      .send({ classId, dates: ['2026-05-07'], startTime: '09:00', endTime: '10:30' })],
    ['PUT /batch', () => seedSchedule('2026-05-08'), () => request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', toDate: '2026-05-31', updates: { startTime: '11:00', endTime: '12:00' } })],
    ['PUT /batch（dayShift）', () => seedSchedule('2026-05-14'), () => request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', toDate: '2026-05-31', updates: { dayShift: 1 } })],
    ['DELETE /batch（ids）', () => seedSchedule('2026-05-09'), (id) => request(app).delete('/api/schedules/batch')
      .set(auth(token)).send({ ids: [id] })],
    ['DELETE /batch（日期范围）', () => seedSchedule('2026-05-10'), () => request(app).delete('/api/schedules/batch')
      .set(auth(token)).send({ classId, start: '2026-05-01', end: '2026-05-31' })],
    ['DELETE /batch（fromDate）', () => seedSchedule('2026-05-13'), () => request(app).delete('/api/schedules/batch')
      .set(auth(token)).send({ classId, fromDate: '2026-05-01' })],
    ['PUT /:id', () => seedSchedule('2026-05-11'), (id) => request(app).put(`/api/schedules/${id}`)
      .set(auth(token)).send({ startTime: '13:00', endTime: '14:00' })],
    ['DELETE /:id', () => seedSchedule('2026-05-12'), (id) => request(app).delete(`/api/schedules/${id}`)
      .set(auth(token))],
  ])('%s 之后缓存被清掉', async (_label, setup, act) => {
    const { setReportCache, getReportCache, clearReportCache } = await import('../services/report-cache.js');
    const seeded = setup ? await setup() : null;

    clearReportCache();
    setReportCache(key(), { revenue: '旧数据' });
    expect(getReportCache(key())).toEqual({ revenue: '旧数据' });

    const res = await act(seeded);
    expect(res.status).toBe(200);
    expect(getReportCache(key()), '这次写入没有清掉报表缓存').toBeNull();
  });
});

// /conflicts 查的是 [start-1, end+1]（跨零点的课要连上前后一天），但只该报落在
// [start, end] 里的冲突。去掉那道过滤整套测试照样全绿——缓冲区里的冲突会被当成
// 区间内的报出来，用户在冲突列表里看到一个自己这段时间根本没排的日子。
describe('/conflicts 只报区间内的冲突', () => {
  async function seedConflictOn(date) {
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({
      classId, date, startTime: '09:00', endTime: '11:00', durationBilling: 120,
    }).run();
    drizzleDb.insert(schedules).values({
      classId, date, startTime: '10:00', endTime: '12:00', durationBilling: 120,
    }).run();
  }

  it('缓冲区（区间前一天）里的冲突不报', async () => {
    await seedConflictOn('2026-05-03');
    const res = await request(app).get('/api/schedules/conflicts')
      .query({ start: '2026-05-04', end: '2026-05-10' }).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('缓冲区（区间后一天）里的冲突也不报', async () => {
    await seedConflictOn('2026-05-11');
    const res = await request(app).get('/api/schedules/conflicts')
      .query({ start: '2026-05-04', end: '2026-05-10' }).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('区间内的冲突照常报（对照）', async () => {
    await seedConflictOn('2026-05-05');
    const res = await request(app).get('/api/schedules/conflicts')
      .query({ start: '2026-05-04', end: '2026-05-10' }).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.groups[0].date).toBe('2026-05-05');
  });

  it('区间边界那天的冲突要报', async () => {
    await seedConflictOn('2026-05-04');
    const res = await request(app).get('/api/schedules/conflicts')
      .query({ start: '2026-05-04', end: '2026-05-10' }).set(auth(token));
    expect(res.body.total).toBe(1);
  });
});

// free-slots 有两条路：?date=X 和 ?start=X&end=X。两条都得把前一天的跨零点课
// 算进来，否则同一天的空闲时段在两条路上给出不同答案——而调用方（批量排课的
// "查空档"）可能走任意一条。
describe('free-slots 两条路对同一天给出同样的空档', () => {
  beforeEach(async () => {
    const { schedules } = await import('../db/schema.js');
    // 前一天 23:00 上到次日 01:00，占掉 X 当天的第一个小时。
    drizzleDb.insert(schedules).values({
      classId, date: '2026-05-03', startTime: '23:00', endTime: '01:00', durationBilling: 120,
    }).run();
  });

  it('?date= 和 ?start=&end= 给出同样的结果', async () => {
    const q = { dayStart: '00:00', dayEnd: '12:00' };
    const single = await request(app).get('/api/schedules/free-slots')
      .query({ ...q, date: '2026-05-04' }).set(auth(token));
    const ranged = await request(app).get('/api/schedules/free-slots')
      .query({ ...q, start: '2026-05-04', end: '2026-05-04' }).set(auth(token));
    expect(single.status).toBe(200);
    expect(ranged.status).toBe(200);

    const rangedForDay = (ranged.body.find(r => r.date === '2026-05-04') || {}).slots || [];
    const singleSlots = Array.isArray(single.body) ? single.body : single.body.slots;
    expect(rangedForDay).toEqual(singleSlots);
  });

  it('前一天的跨零点课确实占掉了当天第一个小时（否则上一条是空的）', async () => {
    const res = await request(app).get('/api/schedules/free-slots')
      .query({ start: '2026-05-04', end: '2026-05-04', dayStart: '00:00', dayEnd: '12:00' }).set(auth(token));
    const slots = (res.body.find(r => r.date === '2026-05-04') || {}).slots || [];
    expect(slots.length).toBeGreaterThan(0);
    // 第一个空档不该从 00:00 开始——那一小时被前一天的课占着。
    expect(slots[0].start).not.toBe('00:00');
  });
});

// /conflicts 每条排课都该带完整的 class 对象。这个接口的唯一用途就是把冲突讲清楚，
// 而只挑 id 出来的话返回的是 {id: N} 这样的残件——调用方拿不到班级名，只能再逐个去查。
// 别的排课接口给的都是完整对象，这里的 s.classId 本来就在行里，挂一个只有 id 的
// class 等于白挂。
describe('/conflicts 返回完整的班级信息', () => {
  it('每条冲突排课都带班级名、年级、学科', async () => {
    const { classes, schedules } = await import('../db/schema.js');
    const other = drizzleDb.insert(classes).values({
      teacherId, name: '物理班', grade: '高二', subject: '物理', studentCount: 2, unitPrice: 200,
    }).run();
    const otherId = Number(other.lastInsertRowid);

    drizzleDb.insert(schedules).values({
      classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00', durationBilling: 120,
    }).run();
    drizzleDb.insert(schedules).values({
      classId: otherId, date: '2026-05-04', startTime: '10:00', endTime: '12:00', durationBilling: 120,
    }).run();

    const res = await request(app).get('/api/schedules/conflicts')
      .query({ start: '2026-05-01', end: '2026-05-31' }).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);

    const group = res.body.groups[0].schedules;
    expect(group).toHaveLength(2);
    for (const s of group) {
      expect(s.class, '冲突排课没带班级对象').toBeTruthy();
      expect(s.class.name, '班级对象只有 id，没有名字').toBeTruthy();
      expect(s.class.grade).toBeTruthy();
      expect(s.class.subject).toBeTruthy();
    }
    expect(new Set(group.map(s => s.class.name))).toEqual(new Set(['数学班', '物理班']));
  });
});

// /summary 的次级形状：byClass 按收入从高到低，bySubject 的 hours 累的是课时不是节数。
// 网页端的 Reports 自己会重排重算，所以这两项只对 API 客户端和 CSV 导出可见。
describe('/summary 的排序与汇总', () => {
  // byClass 是从一个以 classId 为键的对象上 Object.entries 出来的，而整数键
  // 按数值升序遍历——所以"天然顺序"就是 classId 升序。要让排序真的起作用，
  // id 大的那个班收入必须更高，否则天然顺序本身就是收入降序，
  // 把 .sort() 整个删掉照样绿。
  beforeEach(async () => {
    const { classes, schedules } = await import('../db/schema.js');
    // 外层 beforeEach 已经建了「数学班」(unitPrice 100 × 5 人 = 500/时)，id 更小。
    const pricey = drizzleDb.insert(classes).values({
      teacherId, name: '贵班', grade: '高二', subject: '物理', studentCount: 1, unitPrice: 1000,
    }).run();
    const priceyId = Number(pricey.lastInsertRowid);

    // 数学班：1 节 × 2 小时 → 1000 元
    drizzleDb.insert(schedules).values({
      classId, date: '2026-05-04', startTime: '09:00', endTime: '11:00', durationBilling: 120,
    }).run();
    // 贵班：2 节 × 1 小时 → 2000 元，收入更高但 classId 更大
    for (const [i, d] of ['2026-05-05', '2026-05-06'].entries()) {
      drizzleDb.insert(schedules).values({
        classId: priceyId, date: d, startTime: `0${9 + i}:00`, endTime: `1${i}:00`, durationBilling: 60,
      }).run();
    }
  });

  it('byClass 按收入从高到低排', async () => {
    const res = await request(app).get('/api/schedules/summary')
      .query({ start: '2026-05-01', end: '2026-05-31' }).set(auth(token));
    expect(res.status).toBe(200);
    const revenues = res.body.byClass.map(c => c.revenue);
    expect(revenues.length).toBeGreaterThan(1);
    expect(revenues).toEqual([...revenues].sort((a, b) => b - a));
    // classId 更大的「贵班」收入更高，必须排在前面——排序没生效的话它在后面。
    expect(res.body.byClass[0].name, 'byClass 没有按收入降序排').toBe('贵班');
  });

  // 收入打平时按 classId 升序，保证同样的查询每次返回同样的顺序
  // （CSV 导出和 agent 做 diff 都指望这个）。
  it('收入相同时按 classId 升序，顺序是稳定的', async () => {
    const { classes, schedules } = await import('../db/schema.js');
    const ids = [];
    for (const name of ['并列甲', '并列乙']) {
      const c = drizzleDb.insert(classes).values({
        teacherId, name, grade: '高三', subject: '化学', studentCount: 1, unitPrice: 7,
      }).run();
      ids.push(Number(c.lastInsertRowid));
    }
    // 两个班各一节 1 小时，收入完全相同。
    for (const [i, id] of ids.entries()) {
      drizzleDb.insert(schedules).values({
        classId: id, date: '2026-05-07', startTime: `1${i}:00`, endTime: `1${i + 1}:00`, durationBilling: 60,
      }).run();
    }

    const res = await request(app).get('/api/schedules/summary')
      .query({ start: '2026-05-01', end: '2026-05-31' }).set(auth(token));
    const tied = res.body.byClass.filter(c => ids.includes(c.classId));
    expect(tied).toHaveLength(2);
    expect(tied[0].revenue).toBe(tied[1].revenue);
    expect(tied.map(c => c.classId), '收入打平时顺序不稳定').toEqual([...ids].sort((a, b) => a - b));
  });

  it('bySubject 的 hours 累的是课时，不是节数', async () => {
    const res = await request(app).get('/api/schedules/summary')
      .query({ start: '2026-05-01', end: '2026-05-31' }).set(auth(token));
    const physics = res.body.bySubject.find(x => x.subject === '物理');
    const math = res.body.bySubject.find(x => x.subject === '数学');
    // 物理：2 节 × 1 小时 = 2 小时（节数也是 2，所以数学那条才是关键）
    expect(physics.hours).toBe(2);
    // 数学：1 节 × 2 小时 = 2 小时。累成节数的话这里是 1。
    expect(math.hours).toBe(2);
    expect(math.count).toBe(1);
  });
});

describe('PUT /api/schedules/batch — dayShift', () => {
  async function seedDates(dates, startTime = '09:00', endTime = '10:30') {
    for (const date of dates) {
      const r = await request(app).post('/api/schedules').set(auth(token))
        .send({ classId, date, startTime, endTime });
      expect(r.status).toBe(200);
    }
  }
  const putBatch = (body) => request(app).put('/api/schedules/batch').set(auth(token)).send({ classId, ...body });
  const listDates = async (start, end) => {
    const res = await request(app).get(`/api/schedules?start=${start}&end=${end}`).set(auth(token));
    return res.body.map(r => r.date);
  };

  it('把周四的课统一挪到周五，排课 id 不变', async () => {
    await seedDates(['2026-05-07', '2026-05-14', '2026-05-21']); // 均为周四
    const before = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    const idsBefore = before.body.map(r => r.id).sort((a, b) => a - b);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
    expect(await listDates('2026-05-01', '2026-05-31'))
      .toEqual(['2026-05-08', '2026-05-15', '2026-05-22']);
    // 改期不是删了重建：id 必须原样保留，否则挂在这些 id 上的东西全断了
    const after = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(after.body.map(r => r.id).sort((a, b) => a - b)).toEqual(idsBefore);
  });

  // 整周后移是这个功能最容易写错的一种：一条
  // `UPDATE ... SET date = date(date,'+7 days')` 会在这里撞 idx_schedules_unique
  // ——第一节挪到第二节此刻占着的日期就报错，整条语句回滚，一节都没动。
  // 所以实现必须按方向逐行挪（后移先动最晚的一节）。
  it('整周后移一周不会撞唯一索引', async () => {
    await seedDates(['2026-05-07', '2026-05-14', '2026-05-21']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 7 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
    expect(await listDates('2026-05-01', '2026-06-30'))
      .toEqual(['2026-05-14', '2026-05-21', '2026-05-28']);
  });

  it('挪到一节不动的课头上时 409，指明是哪一节，且一行未动', async () => {
    // 周四 09:00 要挪到周五，而周五 09:00 已经有一节课——它不在 weekday=4 的
    // 移动集合里，所以不会让开。
    await seedDates(['2026-05-07', '2026-05-08']);
    const blocker = (await request(app).get('/api/schedules?start=2026-05-08&end=2026-05-08').set(auth(token))).body[0];

    const res = await putBatch({ fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });

    expect(res.status).toBe(409);
    // 只说「有重复」没用：得说清是哪一天、被哪一节占着。
    expect(res.body.error).toContain('2026-05-08');
    expect(res.body.error).toContain(`第 ${blocker.id} 条`);
    // 但不能教调用方「放宽范围把它一并纳入」：agent 照做去掉 weekday，范围内
    // 每个星期几的课都会跟着挪一天——一次安全的拒绝变成一场没人要的大改期。
    expect(res.body.error).not.toMatch(/放宽|weekday|fromDate|toDate/);
    expect(await listDates('2026-05-01', '2026-05-31'))
      .toEqual(['2026-05-07', '2026-05-08']);
  });

  async function addSpringSemester() {
    const { semesters } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '春季', type: 'spring', startDate: '2026-03-01', endDate: '2026-07-15',
    }).run();
  }

  it('位移会把课挪出学期时整单拒绝，一行未动', async () => {
    await addSpringSemester();
    // 两节都在学期内，所以位移「之前」的那道学期过滤放行；越界是位移之后才发生的。
    await seedDates(['2026-07-13', '2026-07-15']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-07-01', updates: { dayShift: 1 } });

    // 不能只把越界那几节留在原地：留下的那节会变成拦住其他几节的障碍物
    // （同班同日期同开始时间撞唯一索引），用户看到的却是一句讲「重复排课」的
    // 409，完全看不出是学期保护造成的。
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('挪出学期');
    expect(res.body.error).toContain('semesterOnly=false');
    expect(await listDates('2026-07-01', '2026-07-31'))
      .toEqual(['2026-07-13', '2026-07-15']);
  });

  it('本来就全在学期外的课，位移不受学期保护约束', async () => {
    await addSpringSemester();
    // filterBySemesters 对「整批都在学期外」的历史数据有明文豁免（README 也这么写）。
    // 位移必须沿用同一条豁免，否则会拿一句「不在当前学期内被过滤」去解释
    // 一批压根没在学期内的课。
    await seedDates(['2026-02-25', '2026-02-27']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-02-01', updates: { dayShift: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.semesterFiltered).toBeUndefined();
    expect(await listDates('2026-02-01', '2026-03-31'))
      .toEqual(['2026-02-27', '2026-03-01']);
  });

  it('semesterOnly=false 时越界也照挪', async () => {
    await addSpringSemester();
    await seedDates(['2026-07-13', '2026-07-15']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-07-01', semesterOnly: false, updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.semesterFiltered).toBeUndefined();
    expect(await listDates('2026-07-01', '2026-07-31'))
      .toEqual(['2026-07-14', '2026-07-16']);
  });

  it('dryRun 给出每节课的 from→to 但不写库', async () => {
    await seedDates(['2026-05-07', '2026-05-14']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, dryRun: true, updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.dates).toEqual([
      { id: expect.any(Number), from: '2026-05-07', to: '2026-05-08' },
      { id: expect.any(Number), from: '2026-05-14', to: '2026-05-15' },
    ]);
    expect(await listDates('2026-05-01', '2026-05-31'))
      .toEqual(['2026-05-07', '2026-05-14']);
  });

  // dryRun 要是只对 dayShift 生效，带着它改时间就会真写进去——比不支持 dryRun 更糟。
  it('dryRun 对改时间同样不写库', async () => {
    await seedDates(['2026-05-07']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, dryRun: true, updates: { startTime: '14:00', endTime: '15:00' } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    const rows = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(rows.body[0].startTime).toBe('09:00');
  });

  it('挪到节假日上照挪，但把落在节假日的日期报回来', async () => {
    const { holidays } = await import('../db/schema.js');
    drizzleDb.insert(holidays).values({
      teacherId, date: '2026-05-08', type: 'holiday', name: '测试节',
    }).run();
    await seedDates(['2026-05-07', '2026-05-14']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    // 批量排课会主动跳节假日；位移不拦，但一声不吭把课挪到节假日上同样是静默算错。
    expect(res.body.holidayDates).toEqual(['2026-05-08']);
    expect(await listDates('2026-05-01', '2026-05-31'))
      .toEqual(['2026-05-08', '2026-05-15']);
  });

  it('位移造成与别的班级重叠时照挪，但返回 warnings', async () => {
    // 单条写入（POST /schedules、PUT /:id）都会用 getConflictsForSchedule 返回
    // warnings。批量改日期/时间一次就能造出一串重叠，没有理由反倒不说。
    const { classes } = await import('../db/schema.js');
    const otherId = Number(drizzleDb.insert(classes).values({
      teacherId, name: '物理班', grade: '高一', subject: '物理', studentCount: 5, unitPrice: 100,
    }).run().lastInsertRowid);
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: otherId, date: '2026-05-08', startTime: '10:00', endTime: '12:00' });
    await seedDates(['2026-05-07']); // 09:00-10:30，挪到 05-08 就和上面那节压住半小时

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.warnings).toHaveLength(1);
    expect(res.body.warnings[0].date).toBe('2026-05-08');
    expect(res.body.warnings[0].conflicts[0]).toEqual(expect.objectContaining({
      classId: otherId, className: '物理班', startTime: '10:00', endTime: '12:00',
    }));
    // hint 是唯一的文字说明字段，文档也说各项会拼进去；只看 hint 的调用方不该漏掉重叠。
    expect(res.body.hint).toContain('重叠');
  });

  it('dryRun 也能预告会造成的重叠', async () => {
    const { classes } = await import('../db/schema.js');
    const otherId = Number(drizzleDb.insert(classes).values({
      teacherId, name: '物理班', grade: '高一', subject: '物理', studentCount: 5, unitPrice: 100,
    }).run().lastInsertRowid);
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: otherId, date: '2026-05-08', startTime: '10:00', endTime: '12:00' });
    await seedDates(['2026-05-07']);

    const res = await putBatch({ fromDate: '2026-05-01', weekday: 4, dryRun: true, updates: { dayShift: 1 } });

    // 重叠是按「改完之后的样子」算出来的，不必真写一遍才知道——预览正是用来在
    // 动手之前看清后果的。
    expect(res.status).toBe(200);
    expect(res.body.warnings?.[0]?.conflicts?.[0]?.classId).toBe(otherId);
    expect(await listDates('2026-05-01', '2026-05-31')).toEqual(['2026-05-07', '2026-05-08']);
  });

  it('只改时间时，别的班一行坏日期不能让整批 warnings 丢失', async () => {
    // 冲突查询的日期窗口若由字符串排序后的首尾日期决定，'2026-9-3' 排在
    // '2026-12-31' 之后，上界 shiftDate 出来是 0NaN-NaN-NaN，查询一行都取不到，
    // 其余合法行造成的重叠也就一条都报不出来。按具体日期取，只是多了几个
    // 匹配不到的键，其余行照常比较。
    // （坏行放在别的班：本班有坏行时整单拒绝，见下面几条用例。）
    const { classes, schedules } = await import('../db/schema.js');
    const otherId = Number(drizzleDb.insert(classes).values({
      teacherId, name: '物理班', grade: '高一', subject: '物理', studentCount: 5, unitPrice: 100,
    }).run().lastInsertRowid);
    await request(app).post('/api/schedules').set(auth(token))
      .send({ classId: otherId, date: '2026-05-07', startTime: '14:00', endTime: '16:00' });
    drizzleDb.insert(schedules).values({
      classId: otherId, date: '2026-9-3', startTime: '09:00', endTime: '10:30', durationBilling: 90,
    }).run();
    await seedDates(['2026-05-07'], '09:00', '10:30');

    const res = await putBatch({ fromDate: '2026-01-01', updates: { startTime: '14:30', endTime: '15:30' } });

    expect(res.status).toBe(200);
    expect(res.body.warnings?.map(w => w.date)).toEqual(['2026-05-07']);
  });

  it('改时间时本班有日期解析不了的课，整单拒绝而不是悄悄改写它', async () => {
    // 坏行按字符串比得过 fromDate（'2026-9-3' > '2026-01-01'），会混进候选、时间和
    // 计费被一起改写，而审计不记旧值；冲突检查又看不见它（相邻日期键是 NaN，和正常
    // 存的同一天的课永远比不到）。「真实日期不确定」对改时间和改日期同样成立。
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({
      classId, date: '2026-9-3', startTime: '09:00', endTime: '10:30', durationBilling: 90,
    }).run();
    await seedDates(['2026-05-07']);

    const res = await putBatch({ fromDate: '2026-01-01', updates: { startTime: '14:30', endTime: '15:30' } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('2026-9-3');
    // 一行未动：坏行还是 09:00，好行也没被改成 14:30
    // （'2026-9-3' 按字符串排在 '2026-12-31' 之后，上界要放宽到 2027 才查得到它）
    const rows = (await request(app).get(`/api/schedules?start=2026-01-01&end=2027-12-31&classId=${classId}`).set(auth(token))).body;
    expect(rows.find(r => r.date === '2026-9-3')?.startTime).toBe('09:00');
    expect(rows.find(r => r.date === '2026-05-07')?.startTime).toBe('09:00');
  });

  it('只改计费时长时同样被本班坏行拦住', async () => {
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({
      classId, date: '2026-9-3', startTime: '09:00', endTime: '10:30', durationBilling: 90,
    }).run();

    const res = await putBatch({ fromDate: '2026-01-01', updates: { durationBilling: 60 } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('2026-9-3');
  });

  it('只改地点不受本班坏行影响（不进计费、改错了看得见也改得回来）', async () => {
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({
      classId, date: '2026-9-3', startTime: '09:00', endTime: '10:30', durationBilling: 90,
    }).run();
    await seedDates(['2026-05-07']);

    const res = await putBatch({ fromDate: '2026-01-01', updates: { locationName: '新校区' } });

    expect(res.status).toBe(200);
    const rows = (await request(app).get('/api/schedules?start=2026-01-01&end=2026-12-31').set(auth(token))).body;
    expect(rows.find(r => r.date === '2026-05-07')?.locationName).toBe('新校区');
  });

  it('连续几天的课一起挪时，不和彼此挪走前的位置报重叠', async () => {
    // 重叠是按「改完之后的样子」算的，这些课在库里的旧位置必须从比较对象里剔掉：
    // 05-07 后移到 05-08 时，05-08 那一节也正往 05-09 挪，它挪走之前的影子不算数。
    await seedDates(['2026-05-07', '2026-05-08']);

    const preview = await putBatch({ fromDate: '2026-05-01', dryRun: true, updates: { dayShift: 1 } });
    const real = await putBatch({ fromDate: '2026-05-01', updates: { dayShift: 1 } });

    expect(preview.body.warnings).toBeUndefined();
    expect(real.status).toBe(200);
    expect(real.body.warnings).toBeUndefined();
    expect(await listDates('2026-05-01', '2026-05-31')).toEqual(['2026-05-08', '2026-05-09']);
  });

  it('没有重叠时不带 warnings 字段', async () => {
    await seedDates(['2026-05-07']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });
    expect(res.status).toBe(200);
    expect(res.body.warnings).toBeUndefined();
  });

  it('改日期却没有任何日期下界时 400，一行未动', async () => {
    // 只给 weekday 时候选集是该班历史上所有这个星期几的课（effectiveFromDate 只在
    // 传了 toDate 时才默认为今天），照发一次就会把已经上完、已经计费的课一起改期。
    // 这件事光写进文档拦不住拿 API Key 的客户端，得服务端拦。
    await seedDates(['2026-05-07']);

    const res = await putBatch({ weekday: 4, updates: { dayShift: 1 } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('fromDate');
    expect(await listDates('2026-05-01', '2026-05-31')).toEqual(['2026-05-07']);
  });

  it('只给 toDate 时下界默认为今天，可以改日期', async () => {
    await seedDates(['2999-06-01']); // 远在今天之后，用例不会随日历过期

    const res = await putBatch({ toDate: '2999-06-30', updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(await listDates('2999-06-01', '2999-06-30')).toEqual(['2999-06-02']);
  });

  it('坏日期按字符串恰好落在学期内时，也不能报成「挪出学期」', async () => {
    const { semesters, schedules } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '秋季', type: 'fall', startDate: '2026-09-01', endDate: '2027-01-15',
    }).run();
    // '2026-2-1' 按字符串比 '2026-12-31' 还大，所以会被当成在秋季学期内。
    // 学期检查若排在解析检查前面，报错就成了「挪出学期（2026-2-1 → 0NaN-NaN-NaN）
    // …请设置 semesterOnly=false」——叫人关掉保护，而真正的问题是这一行本身。
    drizzleDb.insert(schedules).values({
      classId, date: '2026-2-1', startTime: '09:00', endTime: '10:30', durationBilling: 90,
    }).run();

    const res = await putBatch({ fromDate: '2026-01-01', updates: { dayShift: 1 } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('2026-2-1');
    expect(res.body.error).not.toContain('NaN');
    expect(res.body.error).not.toContain('semesterOnly');
  });

  it('挪完后两节课自己撞在一起时，dryRun 与真跑给出同一个 409', async () => {
    // 预检若只查「与不参与移动的行是否重复」，移动集合内部的互撞只有真跑时的
    // 唯一索引才撞得出来：预览 200、真跑 409，文档承诺的「预览看到的就是真跑的
    // 结果」就是假的。
    await seedDates(['2026-05-07'], '09:00', '10:00');
    await seedDates(['2026-05-07'], '11:00', '12:00');
    const body = { fromDate: '2026-05-01', updates: { dayShift: 1, startTime: '14:00', endTime: '15:00' } };

    const preview = await putBatch({ ...body, dryRun: true });
    const real = await putBatch(body);

    expect(preview.status).toBe(409);
    expect(real.status).toBe(409);
    expect(preview.body.error).toBe(real.body.error);
    expect(real.body.error).toContain('2026-05-08 14:00');
    expect(await listDates('2026-05-01', '2026-05-31')).toEqual(['2026-05-07', '2026-05-07']);
  });

  it('只改时间、同一天两节撞在一起时，dryRun 也是 409', async () => {
    await seedDates(['2026-05-07'], '09:00', '10:00');
    await seedDates(['2026-05-07'], '11:00', '12:00');

    const res = await putBatch({
      fromDate: '2026-05-07', toDate: '2026-05-07', dryRun: true,
      updates: { startTime: '14:00', endTime: '15:00' },
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toContain('重复排课');
  });

  it('一节都没匹配上的 dryRun 也自报是预览', async () => {
    const res = await putBatch({ fromDate: '2026-05-01', dryRun: true, updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(0);
    expect(res.body.dryRun).toBe(true);
    expect(res.body.dates).toEqual([]);
  });

  it('位移后越出日期上限时 400，且一行未动', async () => {
    // 越界的日期写进去就再也看不见也删不掉：所有视图和查询都是按区间过滤的。
    await seedDates([DATE_MAX]);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: DATE_MAX, toDate: DATE_MAX, updates: { dayShift: 1 } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('3000-01-01');
    // 点名是哪一节：范围说明里本来就有 2999-12-31，所以查的是「第 N 条」
    const [row] = (await request(app).get(`/api/schedules?start=${DATE_MAX}&end=${DATE_MAX}`).set(auth(token))).body;
    expect(res.body.error).toContain(`第 ${row.id} 条`);
    expect(await listDates(DATE_MAX, DATE_MAX)).toEqual([DATE_MAX]);
  });

  it('位移又出学期又越界时先报越界——semesterOnly=false 救不了越界', async () => {
    // 两道 400 的顺序反了的话，先报的是「挪出学期…semesterOnly=false 可以照挪」，
    // 调用方照做只会换回第二句「超出可用范围」——走不通的建议不如不说。
    const { semesters } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '末日学期', type: 'fall', startDate: '2999-09-01', endDate: DATE_MAX,
    }).run();
    await seedDates(['2999-12-25']);

    const res = await putBatch({ fromDate: '2999-12-01', updates: { dayShift: 7 } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('3000-01-01');
    expect(res.body.error).toContain('超出可用范围');
    expect(res.body.error).not.toContain('semesterOnly');
  });

  it('dryRun 的响应自己说明是预览', async () => {
    await seedDates(['2026-05-07']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, dryRun: true, updates: { dayShift: 1 } });
    expect(res.status).toBe(200);
    // 形状和真跑一致是好事，但不能一模一样：忘了去掉 dryRun 的调用方会拿着
    // count:N 报告「已改期」，而库里一行没动。
    expect(res.body.dryRun).toBe(true);
  });

  it('真跑的响应不带 dryRun 字段', async () => {
    await seedDates(['2026-05-07']);
    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });
    expect(res.body.dryRun).toBeUndefined();
  });

  // 负位移走的是另一条排序分支（前移要先动最早的一节）。整周前移会撞唯一索引，
  // 正好能钉住方向：顺序反了的话 05-21 挪到 05-14 就撞上还没让开的那一节。
  it('整周前移一周不会撞唯一索引', async () => {
    await seedDates(['2026-05-07', '2026-05-14', '2026-05-21']);

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: -7 } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
    expect(await listDates('2026-04-01', '2026-05-31'))
      .toEqual(['2026-04-30', '2026-05-07', '2026-05-14']);
  });

  it('源日期在库里就解析不了时，报错要指出是哪个日期', async () => {
    // isValidDate 只在写入时把关，历史/导入的行可能是 '2026-2-1' 这种。
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({
      classId, date: '2026-2-1', startTime: '09:00', endTime: '10:30', durationBilling: 90,
    }).run();

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-01-01', updates: { dayShift: 1 } });

    expect(res.status).toBe(400);
    // 拦住是对的，但不能把操作者指向「超出日期范围」——问题在那一行的源日期本身。
    expect(res.body.error).toContain('2026-2-1');
    expect(res.body.error).not.toContain('NaN');
  });

  it('节假日提示里的课数是课数，不是日期数', async () => {
    const { holidays } = await import('../db/schema.js');
    drizzleDb.insert(holidays).values({ teacherId, date: '2026-05-08', type: 'holiday', name: '测试节' }).run();
    await seedDates(['2026-05-07'], '09:00', '10:00');
    await seedDates(['2026-05-07'], '11:00', '12:00');

    const res = await putBatch({ fromDate: '2026-05-01', updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.holidayDates).toEqual(['2026-05-08']); // 日期去重
    expect(res.body.hint).toContain('2 节课');              // 课不去重
  });

  it('学期过滤和节假日同时发生时，hint 两件事都要说', async () => {
    await addSpringSemester(); // 2026-03-01 ~ 2026-07-15
    const { holidays } = await import('../db/schema.js');
    drizzleDb.insert(holidays).values({
      teacherId, date: '2026-07-11', type: 'holiday', name: '测试节',
    }).run();
    await seedDates(['2026-07-10', '2026-08-01']); // 一节在学期内、一节在学期外 → 跨学期过滤

    const res = await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-07-01', updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
    expect(res.body.semesterFiltered).toBe(1);
    expect(res.body.holidayDates).toEqual(['2026-07-11']);
    // 只有一个 hint 字段，读它的 UI/agent 不该因为学期那句话就漏掉节假日。
    expect(res.body.hint).toContain('semesterOnly=false');
    expect(res.body.hint).toContain('节假日');
  });

  it('参数是数组时 400，不按数组的强转去猜', async () => {
    // express-validator 对数组逐个元素校验：weekday: [] 一个元素都没有，校验全过，
    // +[] 又是 0，于是悄悄变成「只改周日」、范围还是该班全部历史；dayShift: [1]
    // 过了 isInt，Number.isInteger([1]) 却是 false，位移被悄悄丢掉、别的改动照做。
    await seedDates(['2026-05-03', '2026-05-07']); // 周日、周四
    for (const body of [
      { weekday: [], updates: { locationName: 'X' } },
      { classId: [classId], fromDate: '2026-05-01', updates: { locationName: 'X' } },
      { fromDate: '2026-05-01', updates: { dayShift: [1] } },
      { fromDate: '2026-05-01', updates: { durationBilling: [30] } },
      { fromDate: '2026-05-01', updates: { locationName: ['X'] } },
      { fromDate: '2026-05-01', dryRun: [true], updates: { locationName: 'X' } },
    ]) {
      const res = await putBatch(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const rows = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(rows.body.map(r => r.locationName ?? null)).toEqual([null, null]);
  });

  it('dayShift: 0 不算改日期', async () => {
    // 它什么都不挪；当成改日期的话，只改地点的请求会被要求给日期下界、
    // 还会把本来就在节假日上的课报成「位移后落在节假日」。
    await seedDates(['2026-05-07']);

    const res = await putBatch({ weekday: 4, updates: { dayShift: 0, locationName: 'B教室' } });

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
  });

  it('只给 weekday 却改时间或时长时 400：会重算已经计费的历史', async () => {
    // 改时间会重算 durationBilling，收入按它算；审计日志又不记旧值。只给 weekday 时
    // 候选集是该班全部历史，改一次就把已经上完、已经收了钱的课的课时全改了。
    await seedDates(['2026-05-02', '2026-05-09']); // 两个周六

    const byTime = await putBatch({ weekday: 6, updates: { startTime: '14:00', endTime: '16:00' } });
    const byDuration = await putBatch({ weekday: 6, updates: { durationBilling: 30 } });

    expect(byTime.status).toBe(400);
    expect(byDuration.status).toBe(400);
    expect(byTime.body.error).toContain('fromDate');
    const rows = await request(app).get('/api/schedules?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(rows.body.map(r => [r.startTime, r.durationBilling])).toEqual([['09:00', 90], ['09:00', 90]]);
  });

  it('只给 weekday、只改地点照旧可以', async () => {
    // 地点不进计费，改错了也看得见、改得回来——这条老用法不收紧。
    await seedDates(['2026-05-02']);
    const res = await putBatch({ weekday: 6, updates: { locationName: '新校区' } });
    expect(res.status).toBe(200);
  });

  it('挪出学期的 400 说清楚 semesterOnly=false 还会连带挪哪些课', async () => {
    // semesterOnly=false 不只关掉「挪出学期」这一道，还关掉挪之前那道跨学期过滤：
    // 只说「设成 false 就能挪」，调用方照做后会连带把原本被排除的学期外的课也挪了。
    await addSpringSemester(); // 2026-03-01 ~ 2026-07-15
    await seedDates(['2026-07-10', '2026-07-14', '2026-08-01']);

    const res = await putBatch({ fromDate: '2026-07-01', updates: { dayShift: 3 } });

    expect(res.status).toBe(400);
    expect(res.body.semesterFiltered).toBe(1);
    expect(res.body.error).toContain('另外 1 节');
  });

  it('班里有日期解析不了的课时，带 weekday 也不会悄悄只挪一部分', async () => {
    // 坏日期会先被 weekday 过滤（getDay 是 NaN）、字符串区间、学期过滤悄悄丢掉，
    // 检查若只看剩下的候选，就成了「挪了一部分、不说为什么」。它的真实日期不确定，
    // 没法判断它该不该在这次范围里，所以只要班里有，改日期就先停下来。
    const { schedules } = await import('../db/schema.js');
    drizzleDb.insert(schedules).values({
      classId, date: '2026-5-7', startTime: '09:00', endTime: '10:30', durationBilling: 90,
    }).run();
    await seedDates(['2026-05-14']);

    const res = await putBatch({ fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('2026-5-7');
    expect(await listDates('2026-05-01', '2026-05-31')).toEqual(['2026-05-14']);
  });

  it('学期行的日期格式坏了时，不参与学期判断', async () => {
    // 还原备份会原样写进 '2026-9-1' 这种学期行。按字符串比，2027-09-30 反倒「在学期内」、
    // 真正的秋季课 2026-10-08 却不在——两头都判错。前端推算默认区间时也是先筛掉这种行。
    const { semesters } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '坏秋季', type: 'fall', startDate: '2026-9-1', endDate: '2027-1-20',
    }).run();
    await seedDates(['2027-09-30']);

    const res = await putBatch({ fromDate: '2027-09-01', toDate: '2027-09-30', updates: { dayShift: 1 } });

    expect(res.status).toBe(200);
  });

  it('审计日志记下位移量和源日期范围', async () => {
    const { logAudit } = await import('../services/audit.js');
    await seedDates(['2026-05-07', '2026-05-14']);
    logAudit.mockClear();

    await request(app).put('/api/schedules/batch').set(auth(token))
      .send({ classId, fromDate: '2026-05-01', weekday: 4, updates: { dayShift: 1 } });

    // dayShift 不在 safeUpdates 里（它不是列），不专门记的话这条审计只剩
    // 「改了两行，updates 是空的」——事后既看不懂也还原不回去。
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'BATCH_UPDATE',
      tableName: 'schedules',
      after: expect.objectContaining({
        dayShift: 1,
        dateRange: { from: '2026-05-07', to: '2026-05-14' },
      }),
    }));
  });

  it('dayShift 把课挪进紧邻的另一个学期时同样返回 400（不能因为目标日仍在某学期内就放行）', async () => {
    await addSpringSemester(); // 2026-03-01 ~ 2026-07-15
    const { semesters } = await import('../db/schema.js');
    drizzleDb.insert(semesters).values({
      teacherId, name: '2026暑假', type: 'summer', startDate: '2026-07-15', endDate: '2026-08-31',
    }).run();
    await seedDates(['2026-07-10']); // 在春季学期内

    const res = await putBatch({ fromDate: '2026-07-01', updates: { dayShift: 7 } }); // 目标 2026-07-17 落入暑假

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('挪出学期');
    expect(await listDates('2026-07-01', '2026-07-31')).toEqual(['2026-07-10']);
  });

  it('GET /summary 与 GET /export 中历史定价 discountAmount 为 null 时不继承班级当前优惠', async () => {
    const { classes, classPricing } = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    // 班级最新定价带 100 元优惠，但历史定价记录 discountAmount 为 null（无优惠）
    drizzleDb.update(classes).set({ studentCount: 2, unitPrice: 300, discountAmount: 100 }).where(eq(classes.id, classId)).run();
    drizzleDb.insert(classPricing).values([
      { classId, studentCount: 2, unitPrice: 300, discountAmount: null, effectiveFrom: '2026-01-01' },
      { classId, studentCount: 2, unitPrice: 300, discountAmount: 100, effectiveFrom: '2026-06-01' },
    ]).run();
    await seedDates(['2026-05-10'], '09:00', '11:00'); // 2 小时，应命中 2026-01-01（无优惠：2 * 300 * 2 = 1200）

    const summary = await request(app).get('/api/schedules/summary?start=2026-05-01&end=2026-05-31').set(auth(token));
    expect(summary.status).toBe(200);
    expect(summary.body.revenue).toBe(1200);

    const csv = await request(app).get('/api/schedules/export?start=2026-05-01&end=2026-05-31&format=csv').set(auth(token));
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('"300","2","0"');
    expect(csv.text).not.toContain('"300","2","100"');
  });

  it('DELETE /batch 匹配 0 条排课时不写 BATCH_DELETE 审计日志', async () => {
    const { logAudit } = await import('../services/audit.js');
    logAudit.mockClear();

    const res = await request(app).delete('/api/schedules/batch').set(auth(token))
      .send({ classId, start: '2026-05-01', end: '2026-05-31' });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(0);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('GET /free-slots 跨越夏令时切换日（1949-05-01）时不丢掉结束日', async () => {
    const res = await request(app).get('/api/schedules/free-slots?start=1949-04-30&end=1949-05-02').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.map(d => d.date)).toEqual(['1949-04-30', '1949-05-01', '1949-05-02']);
  });
});
