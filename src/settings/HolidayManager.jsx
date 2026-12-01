import { useState, useEffect } from 'react';
import ErrorState from '../components/ErrorState';
import useRemoteData from '../hooks/useRemoteData';
import { api } from '../api';
import { BUILT_IN_HOLIDAYS as HOLIDAY_DATES, BUILT_IN_WORKDAYS as WORKDAY_DATES, HOLIDAY_NAMES, refreshHolidays, syncDbHolidays } from '../utils/holidays';
import { DATE_MIN, DATE_MAX } from '../utils/constants';
import { isUsableDate, DATE_INVALID_HINT, YEAR_MIN, YEAR_MAX } from '../utils/date';
import { useToast } from '../components/ToastProvider';

// Derive import records from the same fallback data rendered by calendars, so
// Settings cannot drift from the scheduling and image-export paths.
export const BUILT_IN_HOLIDAYS = Object.fromEntries(
  Object.keys(HOLIDAY_DATES).map(year => [year, [
    ...HOLIDAY_DATES[year].map(mmdd => ({
      date: `${year}-${mmdd}`, type: 'holiday', name: HOLIDAY_NAMES[mmdd] || '节假日',
    })),
    ...(WORKDAY_DATES[year] || []).map(mmdd => ({
      date: `${year}-${mmdd}`, type: 'workday', name: '调休上班',
    })),
  ]]),
);

export default function HolidayManager() {
  const toast = useToast();
  const { data: holidays, loading, error, reload } = useRemoteData(api.getHolidays);
  useEffect(() => { if (holidays) syncDbHolidays(holidays); }, [holidays]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ date: '', type: 'holiday', name: '' });
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);

  const busy = importing || saving;
  const yearHolidays = (holidays ?? []).filter(h => h.date.startsWith(String(year)));
  const holidayDays = yearHolidays.filter(h => h.type === 'holiday');
  const workdays = yearHolidays.filter(h => h.type === 'workday');

  async function addHoliday() {
    if (busy) return;
    // 空值不能静默返回：点了添加什么都不发生，和页面卡死了没区别。
    if (!form.date) { toast('请先选择日期'); return; }
    if (!form.name.trim()) { toast('请先填写名称'); return; }
    // min/max 只把越界值标成 :invalid，value 照样提交。上面的列表按年份筛，
    // 年份被左移成 0261 的记录哪一年都不属于，存进去就删不掉了。
    if (!isUsableDate(form.date)) { toast(DATE_INVALID_HINT); return; }
    setSaving(true);
    try {
      await api.createHoliday(form);
      setShowAdd(false);
      setForm({ date: '', type: 'holiday', name: '' });
      refreshHolidays();
      await reload();
    } catch (e) { toast(e.message || '添加失败'); }
    finally { setSaving(false); }
  }

  async function removeHoliday(id) {
    if (busy) return;
    setSaving(true);
    try {
      await api.deleteHoliday(id);
      refreshHolidays();
      await reload();
    } catch (e) { toast(e.message || '删除失败'); }
    finally { setSaving(false); }
  }

  async function importYear() {
    if (busy) return;
    setImporting(true);
    try {
      const items = BUILT_IN_HOLIDAYS[String(year)];
      if (!items) { toast(`${year}年暂无内置数据`); return; }
      const res = await api.batchImportHolidays(items);
      toast(`导入完成：新增 ${res.count} 条记录`, 'success');
      refreshHolidays();
      await reload();
    } catch (e) {
      toast(e.message || '导入失败');
    } finally {
      setImporting(false);
    }
  }

  const typeLabel = { holiday: '节假日', workday: '调休上班' };
  const typeBadge = { holiday: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400', workday: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' };

  return (
    <div className="bg-gray-100 dark:bg-gray-800 p-4 rounded-lg">
      <h3 className="font-bold mb-3">法定节假日管理</h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
        管理节假日和调休上班日。批量排课时会自动排除节假日，调休上班日会在日历中标注。
      </p>

      <div className="flex items-center gap-4 mb-4">
        <div className="flex items-center gap-2">
          {/* 年份只用于客户端过滤和内置数据查找，越界不会 400；但翻到 1899 年、
              0 年、负年份同样是个没人拦的空页，还会报一句「-3年暂无内置数据」。
              其他视图都把翻页夹在同一对上下限里，这里没理由例外。 */}
          <button onClick={() => setYear(y => Math.max(y - 1, YEAR_MIN))} disabled={year <= YEAR_MIN}
            className="px-2 py-1 bg-gray-200 dark:bg-gray-700 rounded disabled:opacity-50">◀</button>
          <span className="w-20 text-center font-medium">{year}年</span>
          <button onClick={() => setYear(y => Math.min(y + 1, YEAR_MAX))} disabled={year >= YEAR_MAX}
            className="px-2 py-1 bg-gray-200 dark:bg-gray-700 rounded disabled:opacity-50">▶</button>
        </div>
        <button onClick={importYear} disabled={busy}
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm disabled:opacity-50">
          {importing ? '导入中...' : `导入${year}年默认数据`}
        </button>
        <button disabled={busy} onClick={() => { setShowAdd(true); setForm({ date: '', type: 'holiday', name: '' }); }}
          className="px-3 py-1 bg-green-600 text-white rounded text-sm">手动添加</button>
      </div>

      {showAdd && (
        // 窄屏纵向堆叠：一行摆下日期+类型+名称+两个按钮要 544px，320px 视口下
        // 「添加」和「取消」整个落到屏幕右边外面，不横滑根本点不到。
        <fieldset disabled={busy} className="min-w-0 flex flex-col sm:flex-row flex-wrap gap-2 mb-4 p-3 bg-white dark:bg-gray-700 rounded">
          <input type="date" lang="zh-CN" min={DATE_MIN} max={DATE_MAX} className="p-2 bg-gray-100 dark:bg-gray-600 border border-gray-300 dark:border-gray-500 rounded text-sm"
            value={form.date} onChange={e => setForm({...form, date: e.target.value})} />
          <select className="p-2 bg-gray-100 dark:bg-gray-600 border border-gray-300 dark:border-gray-500 rounded text-sm"
            value={form.type} onChange={e => setForm({...form, type: e.target.value})}>
            <option value="holiday">节假日</option>
            <option value="workday">调休上班</option>
          </select>
          <input className="flex-1 min-w-0 p-2 bg-gray-100 dark:bg-gray-600 border border-gray-300 dark:border-gray-500 rounded text-sm"
            placeholder="名称（如：春节）" value={form.name} onChange={e => setForm({...form, name: e.target.value})} />
          <div className="flex gap-2">
            <button onClick={addHoliday} className="flex-1 sm:flex-none px-3 py-2 bg-blue-600 text-white rounded text-sm">添加</button>
            <button onClick={() => setShowAdd(false)} className="flex-1 sm:flex-none px-3 py-2 bg-gray-300 dark:bg-gray-600 rounded text-sm">取消</button>
          </div>
        </fieldset>
      )}

      {error && <ErrorState message={`节假日加载失败：${error}`} onRetry={reload} />}
      {loading && <p role="status">正在加载节假日…</p>}
      {!loading && !error && <div className="grid grid-cols-2 gap-4">
        <div>
          <h4 className="text-sm font-medium mb-2 text-red-600 dark:text-red-400">节假日 ({holidayDays.length}天)</h4>
          {holidayDays.length === 0 ? (
            <p className="text-gray-400 text-sm">暂无数据，点击「导入默认数据」</p>
          ) : (
            <div className="space-y-1 max-h-60 overflow-auto">
              {holidayDays.sort((a, b) => a.date.localeCompare(b.date)).map(h => (
                <div key={h.id} className="flex items-center justify-between p-2 bg-white dark:bg-gray-700 rounded text-sm">
                  <div className="flex items-center gap-2">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] ${typeBadge[h.type]}`}>{typeLabel[h.type]}</span>
                    <span>{h.date}</span>
                    {h.name && <span className="text-gray-500 dark:text-gray-400">{h.name}</span>}
                  </div>
                  <button disabled={busy} onClick={() => removeHoliday(h.id)} className="text-red-400 hover:text-red-300 text-xs">删除</button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div>
          <h4 className="text-sm font-medium mb-2 text-orange-600 dark:text-orange-400">调休上班 ({workdays.length}天)</h4>
          {workdays.length === 0 ? (
            <p className="text-gray-400 text-sm">暂无数据</p>
          ) : (
            <div className="space-y-1 max-h-60 overflow-auto">
              {workdays.sort((a, b) => a.date.localeCompare(b.date)).map(h => (
                <div key={h.id} className="flex items-center justify-between p-2 bg-white dark:bg-gray-700 rounded text-sm">
                  <div className="flex items-center gap-2">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] ${typeBadge[h.type]}`}>{typeLabel[h.type]}</span>
                    <span>{h.date}</span>
                    {h.name && <span className="text-gray-500 dark:text-gray-400">{h.name}</span>}
                  </div>
                  <button disabled={busy} onClick={() => removeHoliday(h.id)} className="text-red-400 hover:text-red-300 text-xs">删除</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>}
    </div>
  );
}
