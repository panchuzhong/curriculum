import { useState, useEffect, useContext, useCallback, useRef } from 'react';
import { api } from '../api';
import { getClassColor, DarkContext } from '../utils/colors';
import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmDialog';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useBackdropClose } from '../hooks/useBackdropClose';
import ErrorState from '../components/ErrorState';

function StudentDialog({ student, classes, onClose, onSaved }) {
  const toast = useToast();
  const dark = useContext(DarkContext);
  const [confirmAction, confirmDialog] = useConfirm();
  const dialogRef = useRef(null);
  const [saving, setSaving] = useState(false);
  // 和 ScheduleDialog 同一条规矩：保存请求还在路上时，遮罩、Escape 和 ✕ 也不能关。
  // 关掉 A 再打开 B 之后，A 成功回调里的 onSaved 会执行 setDialog(null)，
  // 把 B 连同未保存的输入一起收掉。学生弹窗此前漏了这道守卫。
  const savingRef = useRef(false);
  savingRef.current = saving;
  const requestClose = useCallback(() => {
    if (!savingRef.current) onClose();
  }, [onClose]);
  useDialogFocusTrap(dialogRef, true, requestClose);
  const backdrop = useBackdropClose(requestClose);
  const [form, setForm] = useState({
    name: '', birthDate: '', phone: '', parentName: '', parentPhone: '', note: '', classIds: [],
  });

  useEffect(() => {
    if (student) {
      setForm({
        name: student.name || '',
        birthDate: student.birthDate || '',
        phone: student.phone || '',
        parentName: student.parentName || '',
        parentPhone: student.parentPhone || '',
        note: student.note || '',
        classIds: student.classIds || [],
      });
    }
  }, [student]);

  function toggleClass(classId) {
    setForm(f => ({
      ...f,
      classIds: f.classIds.includes(classId)
        ? f.classIds.filter(id => id !== classId)
        : [...f.classIds, classId],
    }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving) return;
    // 输入框带 required，空着提交浏览器自己会拦。但只打一个空格就过了 required，
    // 走到这里 trim 完为空、直接 return——点「保存」毫无反应，也没人说为什么。
    // 和 HolidayManager 一样把理由说出来。
    if (!form.name.trim()) { toast('请先填写学生姓名'); return; }
    setSaving(true);
    try {
      if (student) {
        await api.updateStudent(student.id, form);
      } else {
        await api.createStudent(form);
      }
      onSaved();
    } catch (e) { toast(e.message || '保存失败'); }
    finally { setSaving(false); }
  }

  async function handleDelete() {
    if (!student || saving) return;
    const ok = await confirmAction('确定删除此学生？');
    if (!ok) return;
    setSaving(true);
    try {
      await api.deleteStudent(student.id);
      onSaved();
    } catch (e) { toast(e.message || '删除失败'); }
    finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-3"
      {...backdrop}
      role="dialog" aria-modal="true" aria-label={student ? '编辑学生' : '新建学生'}>
      <div ref={dialogRef} tabIndex={-1} className="bg-white dark:bg-gray-800 rounded-lg p-4 sm:p-6 w-full max-w-[480px] max-h-[90vh] overflow-auto shadow-xl" onClick={e => e.stopPropagation()}>
        <h3 className="text-lg mb-4">{student ? '编辑学生' : '新建学生'}</h3>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">姓名 *</label>
            <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
              value={form.name} onChange={e => setForm({...form, name: e.target.value})} required />
          </div>
          <div>
            <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">出生日期（可只填年份）</label>
            <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
              value={form.birthDate} onChange={e => setForm({...form, birthDate: e.target.value})}
              placeholder="如：2010 或 2010-05-15" />
          </div>
          <div>
            <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">电话</label>
            <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
              value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">父母姓名</label>
              <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                value={form.parentName} onChange={e => setForm({...form, parentName: e.target.value})} />
            </div>
            <div>
              <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">父母联系方式</label>
              <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                value={form.parentPhone} onChange={e => setForm({...form, parentPhone: e.target.value})} />
            </div>
          </div>
          <div>
            <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">备注</label>
            <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
              value={form.note} onChange={e => setForm({...form, note: e.target.value})} />
          </div>
          <div>
            <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">所在班级（可多选）</label>
            <div className="flex flex-wrap gap-2">
              {classes.map(cls => (
                <button key={cls.id} type="button" onClick={() => toggleClass(cls.id)}
                  className={`px-3 py-1 rounded text-sm border ${
                    form.classIds.includes(cls.id)
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600'
                  }`}>
                  <span className="inline-block w-2 h-2 rounded mr-1" style={{ backgroundColor: getClassColor(cls, dark) }} />
                  {cls.name}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button type="submit" disabled={saving}
              className="flex-1 p-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50">{saving ? '保存中...' : '保存'}</button>
            {student && (
              <button type="button" onClick={handleDelete} disabled={saving}
                className="p-2 bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50">删除</button>
            )}
            <button type="button" onClick={requestClose} disabled={saving}
              className="p-2 bg-gray-300 dark:bg-gray-600 rounded disabled:opacity-50">取消</button>
          </div>
        </form>
      </div>
      {confirmDialog}
    </div>
  );
}

export default function StudentList() {
  const dark = useContext(DarkContext);
  const toast = useToast();
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState(null); // null | 'new' | student object
  const [filterClass, setFilterClass] = useState('all');
  const fetchGenRef = useRef(0);

  const reload = useCallback(() => {
    // 和学生保存后的那次 reload 可能并发：挂载时的 A 比 B 晚回来时，
    // A 的旧快照会把新建的学生从表里抹掉，A 失败则会把 B 的表格换成错误页。
    const gen = ++fetchGenRef.current;
    setLoading(true);
    setLoadError('');
    api.getClasses()
      .then(list => { if (gen === fetchGenRef.current) setClasses(list); })
      .catch(e => { if (gen === fetchGenRef.current) toast(e.message || '加载班级失败'); });
    // 学生列表失败要有持久错误态：否则 toast 消失后页面写着「暂无学生，点击右上角新建」，
    // 和真的一个学生都没有完全一样，而筛班下拉框里还列着旧的人数。
    api.getAllStudents()
      .then(list => { if (gen === fetchGenRef.current) setStudents(list); })
      .catch(e => { if (gen === fetchGenRef.current) setLoadError(e.message || '加载学生失败'); })
      .finally(() => { if (gen === fetchGenRef.current) setLoading(false); });
  }, []);

  const closeDialog = useCallback(() => setDialog(null), []);
  const onSaved = useCallback(() => { setDialog(null); reload(); }, [reload]);

  const getClassNames = useCallback((classIds) => {
    if (!classIds || classIds.length === 0) return '未分班';
    return classIds.map(id => classes.find(c => c.id === id)).filter(Boolean).map(c => c.name).join('、');
  }, [classes]);

  useEffect(() => {
    reload();
    return () => { fetchGenRef.current++; };
  }, [reload]);

  const filtered = filterClass === 'all'
    ? students
    : students.filter(s => s.classIds?.includes(+filterClass));

  return (
    <div>
      <div className="flex justify-between items-center mb-3 sm:mb-4 gap-2">
        <h2 className="text-lg sm:text-xl font-medium">学生管理</h2>
        <div className="flex gap-1 sm:gap-2 items-center">
          <select className="p-1.5 sm:p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-xs sm:text-sm max-w-[140px] sm:max-w-none truncate"
            value={filterClass} onChange={e => setFilterClass(e.target.value)}>
            <option value="all">全部 ({students.length}人)</option>
            {classes.map(cls => {
              const count = students.filter(s => s.classIds?.includes(cls.id)).length;
              return <option key={cls.id} value={cls.id}>{cls.name} ({count}人)</option>;
            })}
          </select>
          <button onClick={() => setDialog('new')}
            className="px-2 sm:px-4 py-1.5 sm:py-2 bg-blue-600 text-white rounded text-xs sm:text-sm whitespace-nowrap">新建</button>
        </div>
      </div>

      {loading ? (
        <p className="text-gray-400 text-center py-8">加载中...</p>
      ) : loadError ? (
        <ErrorState message={`学生加载失败：${loadError}`} onRetry={reload} />
      ) : filtered.length === 0 ? (
        <p className="text-gray-400 text-center py-8">
          {students.length === 0 ? '暂无学生，点击右上角新建' : '该班级暂无学生'}
        </p>
      ) : (
        <div className="bg-gray-100 dark:bg-gray-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto thin-scroll">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="bg-gray-200 dark:bg-gray-700">
                  <th className="text-left p-3">姓名</th>
                  <th className="text-left p-3">出生日期</th>
                  <th className="text-left p-3">电话</th>
                  <th className="text-left p-3">父母</th>
                  <th className="text-left p-3">联系方式</th>
                  <th className="text-left p-3">所在班级</th>
                  <th className="text-right p-3">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(s => (
                  <tr key={s.id} className="border-t border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="p-3 font-medium">{s.name}</td>
                    <td className="p-3 text-gray-500 dark:text-gray-400">{s.birthDate || '-'}</td>
                    <td className="p-3 text-gray-500 dark:text-gray-400">{s.phone || '-'}</td>
                    <td className="p-3 text-gray-500 dark:text-gray-400">{s.parentName || '-'}</td>
                    <td className="p-3 text-gray-500 dark:text-gray-400">{s.parentPhone || '-'}</td>
                    <td className="p-3 text-gray-500 dark:text-gray-400 text-xs">{getClassNames(s.classIds)}</td>
                    <td className="p-3 text-right">
                      <button onClick={() => setDialog(s)}
                        className="px-2 py-1 bg-gray-300 dark:bg-gray-600 rounded text-xs">编辑</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {dialog && (
        <StudentDialog
          student={dialog === 'new' ? null : dialog}
          classes={classes}
          onClose={closeDialog}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}
