import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../api';
import { GRADES, DATE_MIN, DATE_MAX } from '../utils/constants';
import { isUsableDate, DATE_INVALID_HINT } from '../utils/date';
import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmDialog';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useBackdropClose } from '../hooks/useBackdropClose';
import { isAutoBilling } from '../utils/schedule';

function getDefaultEndTime(start) {
  if (!start) return '10:00';
  const [h, m] = start.split(':').map(Number);
  const endH = (h + 2) % 24;
  return `${String(endH).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function ScheduleDialog({ date, startTime, schedule, onClose, onSaved }) {
  const toast = useToast();
  const [confirmAction, confirmDialog] = useConfirm();
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [mode, setMode] = useState('existing');
  const [form, setForm] = useState({
    classId: '',
    date: date || '',
    startTime: startTime || '08:00',
    endTime: getDefaultEndTime(startTime || '08:00'),
    durationBilling: '',
    locationName: '',
  });
  const [newClass, setNewClass] = useState({
    name: '', grade: '初三', subject: '', studentCount: 1,
    unitPrice: 800, discountAmount: 0, discountReason: '', isCompetition: false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const dialogRef = useRef(null);
  // 保存中连遮罩、Escape 和 ✕ 也不能关：请求还在路上时用户关掉 A 的弹窗、又打开 B 的，
  // A 成功后的 onSaved 会执行 setDialog(null) 把 B 也一起收掉，未保存的输入直接没了。
  // 「取消」按钮本来就被 saving 置灰，这里把另外几条退出路径对齐到同一条规则。
  const savingRef = useRef(false);
  savingRef.current = saving;
  const requestClose = useCallback(() => {
    if (!savingRef.current) onClose();
  }, [onClose]);
  useDialogFocusTrap(dialogRef, true, requestClose);
  const backdrop = useBackdropClose(requestClose);

  useEffect(() => {
    let cancelled = false;
    api.getClasses().then(list => { if (!cancelled) setClasses(list); }).catch(e => { if (!cancelled) toast(e.message || '加载班级失败'); });
    api.getProfile().then(p => {
      if (cancelled) return;
      const subs = p.subjects || [];
      setSubjects(subs);
      // 下面每个 newClass 的 onChange 都必须用函数式更新：写成 {...newClass, x} 的话它闭包
      // 的是渲染那一刻的 newClass。学科恰好在那之后被这里填上、而用户在重渲前敲了
      // 一个字的话，那个展开会把 subject 又写回 ''，建出一个没有学科的班级。
      //
      // 同一个文件里的 setForm 还是 {...form, x}，不是漏改：form 没有任何异步写入方
      // （只有 [schedule] 那个 effect 写它，而它在绘制前就提交了），没有竞争对手就没有这个坑。
      // 哪天给 form 加了异步写入（比如拿班级默认地点回填 locationName），那六处也得一起改成函数式。
      if (subs.length > 0) setNewClass(nc => ({ ...nc, subject: nc.subject || subs[0] }));
    }).catch(e => { if (!cancelled) toast(e.message || '加载学科失败'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (schedule) {
      setMode('existing');
      setForm({
        classId: schedule.classId,
        date: schedule.date,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        durationBilling: isAutoBilling(schedule) ? '' : schedule.durationBilling,
        locationName: schedule.locationName || '',
      });
    }
  }, [schedule]);

  async function handleSave() {
    // 班级/班级名为空时保存按钮本来就是置灰的（见下方 disabled），这里不再重复判一遍：
    // 写了也跑不到，而「点了没反应」那句理由对置灰的按钮也不成立。
    // 日期不同：日期框没有置灰态，下面那道守卫是真能踩到的。
    // min/max 只把越界值标成 :invalid，value 照样提交。服务端的 isValidDate 带着同一对
    // 上下限，0261-09-17 这种被左移的年份存不进去；这里拦是为了给出写明范围的
    // 提示，而不是抛一句服务端 400。
    if (!isUsableDate(form.date)) { setError(DATE_INVALID_HINT); return; }
    setSaving(true);
    setError('');
    try {
      const data = {
        classId: +form.classId,
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        durationBilling: form.durationBilling !== '' ? +form.durationBilling : undefined,
        locationName: schedule ? (form.locationName || null) : (form.locationName || undefined),
      };
      const result = schedule
        ? await api.updateSchedule(schedule.id, data)
        : await api.createSchedule(data);
      notifyConflicts(result);
      onSaved();
    } catch (err) {
      setError(err.message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  function notifyConflicts(result) {
    if (result.warnings?.length) {
      // 跨午夜的冲突在相邻一天：不写日期的话，「23:00–01:00」读着像当天一节并不重叠的课。
      const when = s => (s.date && s.date !== result.date ? `${s.date} ` : '') + `${s.startTime}–${s.endTime}`;
      toast(`排课已保存，与 ${result.warnings.length} 节课时间冲突：${result.warnings.map(s => `${s.className} ${when(s)}`).join('；')}`);
    }
  }

  async function handleCreateClassAndSchedule() {
    // 同 handleSave：这条路径也直接建排课，而且失败还会回滚刚建的班级。
    if (!isUsableDate(form.date)) { setError(DATE_INVALID_HINT); return; }
    setSaving(true);
    setError('');
    let cls;
    try {
      cls = await api.createClass({
        ...newClass,
        studentCount: newClass.studentCount === '' ? 1 : +newClass.studentCount,
        unitPrice: newClass.unitPrice === '' ? 0 : +newClass.unitPrice,
        discountAmount: newClass.discountAmount === '' ? 0 : +newClass.discountAmount,
      });
      const scheduleData = {
        classId: cls.id,
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        durationBilling: form.durationBilling !== '' ? +form.durationBilling : undefined,
        locationName: schedule ? (form.locationName || null) : (form.locationName || undefined),
      };
      const result = schedule
        ? await api.updateSchedule(schedule.id, scheduleData)
        : await api.createSchedule(scheduleData);
      notifyConflicts(result);
      onSaved();
    } catch (err) {
      setError(err.message || '创建失败');
      // Clean up orphan class if it was created before schedule failed
      if (cls) {
        try { await api.deleteClass(cls.id); } catch (_) { /* best effort */ }
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!schedule) return;
    const ok = await confirmAction('确定删除此排课？');
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      await api.deleteSchedule(schedule.id);
      onSaved();
    } catch (err) {
      setError(err.message || '删除失败');
    } finally {
      setSaving(false);
    }
  }

  function handleClassChange(e) {
    const val = e.target.value;
    if (val === '__new__') {
      setMode('create');
    } else {
      setForm({...form, classId: val});
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-3"
      {...backdrop}
      role="dialog" aria-modal="true" aria-label="排课编辑">
      <div ref={dialogRef} tabIndex={-1} className="modal-enter bg-white dark:bg-gray-800 rounded-2xl p-4 sm:p-6 w-full max-w-[480px] max-h-[90vh] overflow-auto thin-scroll shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-5">
          <div>
            <h3 className="text-lg font-semibold">
              {mode === 'create' ? (schedule ? '新建班级并更新排课' : '新建班级并排课') : schedule ? '编辑排课' : '新建排课'}
            </h3>
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-0.5">{form.date}</p>
          </div>
          <button onClick={requestClose} disabled={saving} aria-label="关闭" className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600 flex items-center justify-center text-sm transition-colors leading-none shrink-0 disabled:opacity-50">✕</button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {mode === 'existing' && (
          <div className="space-y-3">
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">选择班级</label>
              <select className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.classId}
                onChange={handleClassChange}>
                <option value="">-- 请选择 --</option>
                {classes.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.isCompetition ? '★ ' : ''}{c.name} ({c.grade} {c.subject})
                  </option>
                ))}
                <option value="__new__" className="text-blue-600 font-medium">＋ 新建班级</option>
              </select>
            </div>
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">日期</label>
              <input type="date" lang="zh-CN" min={DATE_MIN} max={DATE_MAX} className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.date}
                onChange={e => setForm({...form, date: e.target.value})} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">开始时间</label>
                <input type="time" lang="zh-CN" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.startTime}
                  onChange={e => {
                    const v = e.target.value;
                    setForm({...form, startTime: v, endTime: form.endTime || getDefaultEndTime(v)});
                  }} />
              </div>
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">结束时间</label>
                <input type="time" lang="zh-CN" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.endTime}
                  onChange={e => setForm({...form, endTime: e.target.value})} />
              </div>
            </div>
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">计费时长（分钟，留空自动计算）</label>
              <input type="number" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.durationBilling}
                onChange={e => setForm({...form, durationBilling: e.target.value === '' ? '' : +e.target.value})}
                placeholder="默认由结束-开始时间计算" />
            </div>
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">上课地点</label>
              <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.locationName}
                onChange={e => setForm({...form, locationName: e.target.value})}
                placeholder={schedule ? '留空则清空上课地点' : '留空则使用班级默认地点'} />
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={handleSave} disabled={saving || !form.classId}
                className="flex-1 p-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50">{saving ? '保存中...' : '保存'}</button>
              {schedule && (
                <button onClick={handleDelete} disabled={saving}
                  className="p-2 bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50">删除</button>
              )}
              <button onClick={requestClose} disabled={saving}
                className="p-2 bg-gray-300 dark:bg-gray-600 rounded disabled:opacity-50">取消</button>
            </div>
          </div>
        )}

        {mode === 'create' && (
          <div className="space-y-3">
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">班级名称</label>
              <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={newClass.name}
                onChange={e => setNewClass(nc => ({ ...nc, name: e.target.value }))}
                placeholder="如：初三数学A班" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">年级</label>
                <select className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={newClass.grade}
                  onChange={e => setNewClass(nc => ({ ...nc, grade: e.target.value }))}>
                  {GRADES.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">学科</label>
                <select className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={newClass.subject}
                  onChange={e => setNewClass(nc => ({ ...nc, subject: e.target.value }))}>
                  {subjects.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">学生人数</label>
                <input type="number" min="1" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                  value={newClass.studentCount}
                  onChange={e => setNewClass(nc => ({ ...nc, studentCount: e.target.value === '' ? '' : +e.target.value }))} />
              </div>
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">单价 (元/人/时)</label>
                <input type="number" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                  value={newClass.unitPrice}
                  onChange={e => setNewClass(nc => ({ ...nc, unitPrice: e.target.value === '' ? '' : +e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">优惠金额</label>
                <input type="number" step="0.01" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                  value={newClass.discountAmount ?? 0}
                  onChange={e => setNewClass(nc => ({ ...nc, discountAmount: e.target.value === '' ? '' : +e.target.value }))} />
              </div>
              <div>
                <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">优惠原因</label>
                <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                  value={newClass.discountReason || ''}
                  onChange={e => setNewClass(nc => ({ ...nc, discountReason: e.target.value }))}
                  placeholder="可选" />
              </div>
            </div>
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">默认上课地点</label>
              <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                value={newClass.defaultLocationName || ''}
                onChange={e => setNewClass(nc => ({ ...nc, defaultLocationName: e.target.value }))}
                placeholder="可选" />
            </div>
            <div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={newClass.isCompetition}
                  onChange={e => setNewClass(nc => ({ ...nc, isCompetition: e.target.checked }))} />
                <span>竞赛课</span>
              </label>
            </div>
            <div className="flex gap-2 mt-4">
              {/* 置灰条件和 ClassForm、StudentList 一样按 trim 后判空：
                  只打空格时按钮亮着，点下去要跑一趟服务端才换回一句「班级名称不能为空」。 */}
              <button onClick={handleCreateClassAndSchedule}
                className="flex-1 p-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
                disabled={saving || !newClass.name?.trim()}>{saving ? '创建中...' : schedule ? '创建并更新排课' : '创建并排课'}</button>
              <button onClick={() => { setMode('existing'); setForm(f => ({ ...f, classId: schedule ? schedule.classId : '' })); }} disabled={saving}
                className="p-2 bg-gray-300 dark:bg-gray-600 rounded disabled:opacity-50">返回</button>
            </div>
          </div>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}
