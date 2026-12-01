import { useState, useEffect, useContext, useRef } from 'react';
import { GRADES } from '../utils/constants';
import { staleCoordNames, withCoordSources, dropOrphanedCoords } from '../utils/locationCoords';
import { api } from '../api';
import { getClassColor, getTextColor, DarkContext } from '../utils/colors';
import { useToast } from '../components/ToastProvider';

export default function ClassForm({ initial, onSubmit, onCancel, compact, actions }) {
  const dark = useContext(DarkContext);
  const toast = useToast();
  const [subjects, setSubjects] = useState([]);
  const [geocodeAvailable, setGeocodeAvailable] = useState(false);
  const geocodeRequest = useRef(0);
  const [form, setForm] = useState(initial ? withCoordSources(initial) : {
    name: '', grade: '初三', subject: '', studentCount: 1,
    unitPrice: 800, discountAmount: 0, discountReason: '',
    isCompetition: false, defaultLocationName: '',
    defaultLocationLat: '', defaultLocationLng: '',
    defaultLocationLatFor: '', defaultLocationLngFor: '',
  });

  useEffect(() => {
    let cancelled = false;
    api.getProfile().then(p => {
      if (cancelled) return;
      const subs = p.subjects || [];
      setSubjects(subs);
      // 下面每个 onChange 都用函数式更新：写成 {...form, x} 的话它闭包的是渲染那一刻的
      // form，学科恰好在那之后被这里填上、而用户在重渲前敲了一个字的话，
      // 那个展开会把 subject 又写回空。
      if (!initial && subs.length > 0) {
        setForm(f => (f.subject ? f : { ...f, subject: subs[0] }));
      }
    }).catch(e => { if (!cancelled) toast(e.message || '加载学科失败'); });
    api.geocodeStatus().then(({ available }) => { if (!cancelled) setGeocodeAvailable(available); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    ++geocodeRequest.current;
    if (initial) setForm(withCoordSources(initial));
    return () => { ++geocodeRequest.current; };
  }, [initial]);

  // 经纬度各记「按哪个地点名填的」（defaultLocationLatFor/LngFor，持久化在班级上）。
  // 改地点不清坐标：同一个地方补个楼层、改个错字很常见，没配高德 key 时清掉就只能手抄回来。
  // 改成在地点下面提示一句，让人自己决定要不要改；只修一个坐标时另一个仍是旧地点的，
  // 提示不消（staleCoordNames 逐字段判断）。库里没记来源的按载入时的地点名算（withCoordSources）；
  // 先填坐标、后填地点的不知道按哪个地点填的，不提示。地点名清空时按原地点填的坐标保存时一并清掉
  // （dropOrphanedCoords），提示也改口说清这一点。
  const staleNames = staleCoordNames(form);
  const hasPlace = !!form.defaultLocationName?.trim();

  // 经纬度两个输入框共用：手改哪个坐标，就把哪个的来源重新锚到当前地点名（另一个不动）。
  const onCoordChange = field => e => {
    ++geocodeRequest.current;
    setForm(f => ({ ...f, [field]: e.target.value, [`${field}For`]: f.defaultLocationName || '' }));
  };

  return (
    <form onSubmit={e => {
      e.preventDefault();
      const { studentCount, unitPrice, discountAmount, discountReason, ...details } = dropOrphanedCoords(form);
      // Pricing is edited in its own tab. A basic-info save must preserve changes made there.
      onSubmit(compact ? details : {
        ...details,
        studentCount: studentCount === '' ? 1 : +studentCount,
        unitPrice: unitPrice === '' ? 0 : +unitPrice,
        discountAmount: discountAmount === '' ? 0 : +discountAmount,
        discountReason,
      });
    }} className="bg-gray-100 dark:bg-gray-800 p-4 sm:p-6 rounded-lg">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">班级名称</label>
          <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.name}
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required />
        </div>
        <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">年级</label>
          <select className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.grade}
            onChange={e => setForm(f => ({ ...f, grade: e.target.value }))}>
            {GRADES.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">学科</label>
          <div className="flex gap-2">
            <select className="flex-1 p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.subject}
              onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}>
              {/* A class keeps the subject it was created with even after that
                  subject is removed in Settings. Without an option for it the
                  browser displays the first entry instead, misreporting the
                  class — and one stray click would silently rewrite it. */}
              {(form.subject && !subjects.includes(form.subject)
                ? [form.subject, ...subjects]
                : subjects
              ).map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <div className="w-10 h-10 rounded flex items-center justify-center text-xs font-bold shrink-0"
              style={{ backgroundColor: getClassColor(form, dark), color: getTextColor(form, dark) }}>
              {form.subject ? form.subject[0] : '?'}
            </div>
          </div>
        </div>
        {!compact && <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">学生人数</label>
          <input type="number" min="1" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
            value={form.studentCount}
            onChange={e => setForm(f => ({ ...f, studentCount: e.target.value === '' ? '' : +e.target.value }))} />
        </div>}
        {!compact && <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">单价 (元/人/小时)</label>
          <input type="number" step="0.01" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
            value={form.unitPrice}
            onChange={e => setForm(f => ({ ...f, unitPrice: e.target.value === '' ? '' : +e.target.value }))} />
        </div>}
        {!compact && <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">优惠金额</label>
          <input type="number" step="0.01" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
            value={form.discountAmount}
            onChange={e => setForm(f => ({ ...f, discountAmount: e.target.value === '' ? '' : +e.target.value }))} />
        </div>}
        {!compact && <div className="sm:col-span-2">
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">优惠原因</label>
          <input className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.discountReason || ''}
            onChange={e => setForm(f => ({ ...f, discountReason: e.target.value }))} />
        </div>}
        <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">默认上课地点</label>
          <div className="flex gap-2">
            <input className="flex-1 p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.defaultLocationName || ''}
              onChange={e => {
                ++geocodeRequest.current;
                setForm(f => ({ ...f, defaultLocationName: e.target.value }));
              }} />
            {geocodeAvailable && (
              <button type="button" onClick={async () => {
                const loc = form.defaultLocationName?.trim();
                if (!loc) return;
                const request = ++geocodeRequest.current;
                if (/^(线上|网课|在线|online)$/i.test(loc)) {
                  toast('线上课程无需经纬度，已清空', 'success');
                  setForm(f => ({ ...f, defaultLocationLat: '', defaultLocationLng: '', defaultLocationLatFor: '', defaultLocationLngFor: '' }));
                  return;
                }
                try {
                  const { lat, lng, error } = await api.geocode(loc);
                  if (request !== geocodeRequest.current) return;
                  if (lat != null) setForm(f => ({ ...f, defaultLocationLat: String(lat), defaultLocationLng: String(lng), defaultLocationLatFor: loc, defaultLocationLngFor: loc }));
                  else toast(error || '未找到该地点的经纬度');
                } catch (e) { if (request === geocodeRequest.current) toast(e.message || '地理编码失败'); }
                // 置灰条件必须和上面的 loc 用同一套归一化：只写空格时
                // form.defaultLocationName 是真值、按钮亮着，而 loc 为空直接 return。
              }} disabled={!form.defaultLocationName?.trim()}
                className="px-3 py-2 bg-indigo-600 text-white rounded text-xs hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap">获取经纬度</button>
            )}
          </div>
          {staleNames.length > 0 && (
            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
              {hasPlace
                ? `经纬度是按「${staleNames.join('、')}」填的，地点换了的话请${geocodeAvailable ? '重新获取或' : ''}手动修改`
                : `地点已清空，保存时会一并清掉按「${staleNames.join('、')}」填的经纬度`}
              {/* 还是同一个地方（补了楼层、改了错字）时，不给个出口的话这条提示每次打开都在，
                  只能把两个坐标原样重敲一遍。点了就把两个坐标的来源都锚到当前地点名，和手改坐标一样
                  作废还在路上的「获取经纬度」。地点清空时没有可锚的名字，不给这个按钮。 */}
              {hasPlace && (
                <button type="button" className="ml-2 underline hover:no-underline"
                  onClick={() => {
                    ++geocodeRequest.current;
                    setForm(f => ({ ...f, defaultLocationLatFor: f.defaultLocationName || '', defaultLocationLngFor: f.defaultLocationName || '' }));
                  }}>坐标不用改</button>
              )}
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">纬度（可选）</label>
          <input type="number" step="any" min="-90" max="90" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.defaultLocationLat ?? ''}
            onChange={onCoordChange('defaultLocationLat')} placeholder="如 31.2" />
        </div>
        <div>
          <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">经度（可选）</label>
          <input type="number" step="any" min="-180" max="180" className="w-full p-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded" value={form.defaultLocationLng ?? ''}
            onChange={onCoordChange('defaultLocationLng')} placeholder="如 121.4" />
        </div>
        <div className="flex items-center">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.isCompetition}
              onChange={e => setForm(f => ({ ...f, isCompetition: e.target.checked }))} />
            <span>竞赛课</span>
          </label>
        </div>
      </div>
      <div className="flex gap-2 mt-4">
        <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 text-sm">保存</button>
        <button type="button" onClick={onCancel} className="px-4 py-2 bg-gray-300 dark:bg-gray-600 rounded text-sm">取消</button>
        {actions && <div className="flex-1" />}
        {actions}
      </div>
    </form>
  );
}
