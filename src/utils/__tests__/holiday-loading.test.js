import { it, expect, vi, afterEach } from 'vitest';

const { getHolidays } = vi.hoisted(() => ({ getHolidays: vi.fn() }));
vi.mock('../../api.js', () => ({ api: { getHolidays }, getToken: () => 'same-token' }));
afterEach(() => vi.unstubAllGlobals());

it('an old holiday load cannot undo the refresh following an edit', async () => {
  vi.resetModules();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {});
  let oldResponse;
  getHolidays.mockReturnValueOnce(new Promise(resolve => { oldResponse = resolve; }));
  const holidays = await import('../holidays.js');
  getHolidays.mockResolvedValueOnce([{ date: '2026-11-02', name: '新的假日', type: 'holiday' }]);
  holidays.refreshHolidays();
  await vi.waitFor(() => expect(holidays.getHolidayName('2026-11-02')).toBe('新的假日'));
  oldResponse([{ date: '2026-11-02', name: '旧的假日', type: 'holiday' }]);
  await new Promise(resolve => setImmediate(resolve));
  expect(holidays.getHolidayName('2026-11-02')).toBe('新的假日');
});

it('transient refresh failure keeps existing DB holidays instead of reverting to built-in data', async () => {
  vi.resetModules();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {});
  getHolidays.mockResolvedValueOnce([{ date: '2026-11-02', name: '自定义假日', type: 'holiday' }]);
  const holidays = await import('../holidays.js');
  await vi.waitFor(() => expect(holidays.getHolidayName('2026-11-02')).toBe('自定义假日'));

  // Refresh fails transiently: cached DB override for 2026 must remain active (2026-01-01 built-in stays overridden).
  getHolidays.mockRejectedValueOnce(new Error('network down'));
  holidays.refreshHolidays();
  await new Promise(resolve => setImmediate(resolve));
  expect(holidays.getHolidayName('2026-11-02')).toBe('自定义假日');
  expect(holidays.isHoliday('2026-01-01')).toBe(false);

  // syncDbHolidays updates cache directly when HolidayManager loads fresh data.
  holidays.syncDbHolidays([{ date: '2026-11-03', name: '同步假日', type: 'holiday' }]);
  expect(holidays.getHolidayName('2026-11-03')).toBe('同步假日');
});
