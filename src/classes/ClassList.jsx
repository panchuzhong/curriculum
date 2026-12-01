import { useState, useEffect, useContext, useCallback, useRef } from 'react';
import { api } from '../api';
import { getClassColor, DarkContext } from '../utils/colors';
import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmDialog';
import ClassForm from './ClassForm';
import PricingManager from './PricingManager';
import ScheduleHistory from './ScheduleHistory';
import ErrorState from '../components/ErrorState';

export default function ClassList() {
  const dark = useContext(DarkContext);
  const toast = useToast();
  const [confirmAction, confirmDialog] = useConfirm();
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [activeTab, setActiveTab] = useState('info'); // 'info' | 'pricing' | 'schedules'
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const fetchGenRef = useRef(0);

  const refreshClasses = useCallback(() => {
    // 并发刷新要讲先后：挂载时的 A 请求可能晚于「新建班级」后的 B 请求回来，
    // 而 A 拿的是建班之前的快照。没有代次守卫的话，迟到的 A 会把 B 刚列出来的
    // 新班级抹掉；A 失败时更隐蔽——loadError 会把 B 已经成功的列表整个换成错误页。
    const gen = ++fetchGenRef.current;
    setLoading(true);
    setLoadError('');
    return api.getClasses()
      .then(list => {
        if (gen !== fetchGenRef.current) return;
        setClasses(list);
      })
      .catch(e => {
        if (gen !== fetchGenRef.current) return;
        // 失败要留下持久的错误态，而不是 toast 一闪之后显示「暂无班级」——
        // 那句话和真的没有班级一模一样，还邀请用户去新建。
        setLoadError(e.message || '加载班级失败');
      })
      .finally(() => { if (gen === fetchGenRef.current) setLoading(false); });
  }, []);

  const cancelExpand = useCallback(() => setExpandedId(null), []);

  useEffect(() => {
    refreshClasses();
    return () => { fetchGenRef.current++; };
  }, [refreshClasses]);

  async function handleCreate(form) {
    if (saving) return;
    setSaving(true);
    try {
      await api.createClass(form);
      setShowNew(false);
      await refreshClasses();
    } catch (e) { toast(e.message || '创建失败'); }
    finally { setSaving(false); }
  }

  async function handleUpdate(form) {
    if (saving) return;
    setSaving(true);
    try {
      await api.updateClass(expandedId, form);
      setExpandedId(null);
      await refreshClasses();
    } catch (e) { toast(e.message || '更新失败'); }
    finally { setSaving(false); }
  }

  async function handleDelete(id) {
    if (saving) return;
    const ok = await confirmAction('确定删除？');
    if (!ok) return;
    setSaving(true);
    try {
      await api.deleteClass(id);
      setExpandedId(null);
      await refreshClasses();
    } catch (e) { toast(e.message || '删除失败'); }
    finally { setSaving(false); }
  }

  function toggleExpand(id) {
    if (saving) return;
    if (expandedId === id) {
      setExpandedId(null);
    } else {
      setExpandedId(id);
      setActiveTab('info');
      setShowNew(false);
    }
  }

  return (
    <fieldset disabled={saving} className="min-w-0">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl">班级管理</h2>
        <button onClick={() => { setShowNew(true); setExpandedId(null); }}
          className="px-4 py-2 bg-blue-600 text-white rounded">新建班级</button>
      </div>

      {showNew && (
        <ClassForm onSubmit={handleCreate} onCancel={() => setShowNew(false)} />
      )}

      <div className="grid gap-2 mt-4">
        {loading && (
          <div className="text-center py-8 text-gray-400">加载中...</div>
        )}
        {!loading && loadError && (
          <ErrorState message={`班级加载失败：${loadError}`} onRetry={refreshClasses} />
        )}
        {!loading && !loadError && classes.length === 0 && (
          <p className="text-gray-400 text-center py-8">暂无班级，点击右上角新建</p>
        )}
        {!loadError && classes.map(cls => (
          <div key={cls.id} className="bg-gray-100 dark:bg-gray-800 rounded-lg overflow-hidden">
            {/* Collapsed header — no delete button, just chevron */}
            <div className="p-4 flex items-center justify-between cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-700"
              role="button" tabIndex={saving ? -1 : 0} aria-disabled={saving} aria-expanded={expandedId === cls.id}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpand(cls.id); }
              }}
              onClick={() => toggleExpand(cls.id)}>
              <div className="flex items-center gap-3">
                <div className="w-1 self-stretch rounded-full shrink-0" style={{ backgroundColor: getClassColor(cls, dark) }} />
                <div>
                  <div className="font-bold">
                    {cls.isCompetition && '★ '}{cls.name}
                  </div>
                  <div className="text-sm text-gray-500 dark:text-gray-400">
                    {cls.grade} · {cls.subject} · {cls.studentCount}人 · ¥{cls.unitPrice}/人/时
                    {cls.discountAmount > 0 && ` · 优惠¥${cls.discountAmount}`}
                    {cls.defaultLocationName && ` · 📍${cls.defaultLocationName}`}
                  </div>
                </div>
              </div>
              <span className="text-gray-400">{expandedId === cls.id ? '▲' : '▼'}</span>
            </div>

            {/* Expanded area with tabs */}
            {expandedId === cls.id && (
              <div className="border-t border-gray-200 dark:border-gray-700">
                {/* Tab bar */}
                <div className="flex gap-1 mx-4 mt-3 bg-gray-200 dark:bg-gray-700 rounded-lg p-1 w-fit">
                  <button onClick={() => setActiveTab('info')}
                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${activeTab === 'info' ? 'bg-white dark:bg-gray-600 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}>
                    基本信息
                  </button>
                  <button onClick={() => setActiveTab('pricing')}
                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${activeTab === 'pricing' ? 'bg-white dark:bg-gray-600 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}>
                    定价历史
                  </button>
                  <button onClick={() => setActiveTab('schedules')}
                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${activeTab === 'schedules' ? 'bg-white dark:bg-gray-600 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}>
                    排课历史
                  </button>
                </div>

                {/* Tab: 基本信息 */}
                {activeTab === 'info' && (
                  <div className="px-4 pb-4">
                    <ClassForm compact initial={cls} onSubmit={handleUpdate} onCancel={cancelExpand}
                      actions={
                        <button type="button" onClick={() => handleDelete(cls.id)}
                          className="px-4 py-2 text-red-500 border border-red-200 dark:border-red-800 rounded-lg text-sm hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-700 dark:hover:text-red-400 transition-colors shrink-0">
                          删除班级
                        </button>
                      } />
                  </div>
                )}

                {/* Tab: 定价历史 */}
                {activeTab === 'pricing' && (
                  <div className="px-4 pb-4">
                    <PricingManager classId={cls.id} onChanged={refreshClasses} />
                  </div>
                )}

                {/* Tab: 排课历史 */}
                {activeTab === 'schedules' && (
                  <div className="px-4 pb-4">
                    <ScheduleHistory classId={cls.id} />
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {confirmDialog}
    </fieldset>
  );
}
