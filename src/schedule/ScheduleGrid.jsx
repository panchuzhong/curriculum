import { useState, useEffect, useRef, useMemo } from 'react';
import { todayStr, addDays } from '../utils/date';
import { isHoliday, isWorkday, subscribeHolidays } from '../utils/holidays';
import TimeColumn from './TimeColumn';
import DayHeader from './DayHeader';
import ScheduleBlock from './ScheduleBlock';
import useGridTouch from './useGridTouch';

const DEFAULT_START = 8;
const DEFAULT_END = 22;
const MIN_ROW_HEIGHT = 24;
const TOP_OFFSET_MIN = 5;
const BOTTOM_OFFSET_MIN = 30;
const HEADER_HEIGHT = 52;

import { toMin, duration, hasDrawableTimes, findConflictGroups, findDatedConflictIds, assignColumns } from '../utils/schedule';

function useTouchTime() {
  const ref = useRef(0);
  useEffect(() => {
    const handler = () => { ref.current = Date.now(); };
    window.addEventListener('touchstart', handler, { passive: true });
    window.addEventListener('touchend', handler, { passive: true });
    window.addEventListener('touchcancel', handler, { passive: true });
    return () => {
      window.removeEventListener('touchstart', handler);
      window.removeEventListener('touchend', handler);
      window.removeEventListener('touchcancel', handler);
    };
  }, []);
  return () => Date.now() - ref.current < 500;
}

function NowLine({ rowHeight, topGapHeight, firstLabelMin }) {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const top = topGapHeight + (nowMin - firstLabelMin) / 60 * rowHeight;
  if (top < 0) return null;

  const dotSize = 10;
  const lineThickness = 2;
  const halfDot = dotSize / 2;

  return (
    <div className="absolute z-30 pointer-events-none" style={{ top: `${top - halfDot}px`, left: 0, right: 0 }}>
      <div style={{ position: 'absolute', left: `${-halfDot}px`, top: 0, width: `${dotSize}px`, height: `${dotSize}px` }}>
        <div style={{ width: '100%', height: '100%', backgroundColor: '#ef4444', borderRadius: '50%', boxShadow: '0 1px 3px rgba(239,68,68,0.4)' }} />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: `${halfDot - lineThickness / 2}px`, height: `${lineThickness}px`, backgroundColor: '#ef4444', boxShadow: '0 1px 2px rgba(239,68,68,0.25)' }} />
    </div>
  );
}

export default function ScheduleGrid({ dates, schedules, visibleDays = 7, weekStart, onScheduleClick, onCellClick }) {
  // A bare todayStr() captured per render goes stale across midnight: NowLine
  // self-updates each minute, but this component does not re-render, so
  // yesterday's column would keep the highlight until the next fetch. Poll on
  // the same cadence; the identical-string setState lets React skip re-renders
  // so the grid only actually re-renders when the day rolls over.
  const [today, setToday] = useState(todayStr);
  useEffect(() => {
    const timer = setInterval(() => {
      const t = todayStr();
      setToday(prev => (prev === t ? prev : t));
    }, 60000);
    return () => clearInterval(timer);
  }, []);
  const timeBodyRef = useRef(null);
  const [rowHeight, setRowHeight] = useState(MIN_ROW_HEIGHT);
  const [, setHolidayRevision] = useState(0);
  const gridStateRef = useRef({});

  const { startPress, cancelPress, handleDayTouchStart, handleDayTouchMove, handleDayTouchEnd, dayBodyEls } =
    useGridTouch({ gridStateRef, onCellClick });
  const wasRecentTouch = useTouchTime();

  useEffect(() => subscribeHolidays(() => setHolidayRevision(v => v + 1)), []);

  const N = dates.length;

  // 冲突按绝对时间判断，含 dates 之外多取的相邻日（见 useWeekNavigation 的 fetchRange）；
  // 只跟着数据变，翻页换 dates 时不用重算。
  const conflictIds = useMemo(() => findDatedConflictIds(schedules || []), [schedules]);

  const { byDate, conflictMap, startHour, bottomMin } = useMemo(() => {
    const ss = schedules || [];
    const bd = {};
    dates.forEach(d => bd[d] = []);
    ss.forEach(s => {
      // 时间解析不了的旧行不参与分列（见 hasDrawableTimes）：它带着有限的 startTime
      // 挤进真课的小组，把 groupEnd 写成 NaN，后面的真课全被踢成单独一组——真正重叠的课
      // 反而叠画在一起。
      if (!hasDrawableTimes(s)) return;
      if (bd[s.date] !== undefined) bd[s.date].push(s);
    });
    Object.values(bd).forEach(arr => arr.sort((a, b) => a.startTime.localeCompare(b.startTime)));

    const cm = {};
    for (const [date, dayScheds] of Object.entries(bd)) {
      // 这里只管分列；标不标红看上面的 conflictIds，按天的分组漏掉跨午夜的冲突。
      cm[date] = findConflictGroups(dayScheds).map(group => {
        const items = assignColumns(group);
        return { items, totalCols: Math.max(...items.map(it => it._col)) + 1 };
      });
    }

    const visibleDateSet = weekStart
      ? new Set(Array.from({ length: visibleDays }, (_, i) => addDays(weekStart, i)))
      : new Set(dates);
    let sh = DEFAULT_START;
    let latest = DEFAULT_END * 60;
    ss.forEach(s => {
      // 时间轴只为画得出来的课撑开（和出图的 image-gen.js 一样只看可画的行）。
      if (!visibleDateSet.has(s.date) || !hasDrawableTimes(s)) return;
      const sh2 = parseInt(s.startTime.split(':')[0]);
      if (sh2 < sh) sh = sh2;
      const actualEnd = toMin(s.startTime) + duration(s.startTime, s.endTime);
      if (actualEnd > latest) latest = actualEnd;
    });
    sh = Math.max(0, Math.min(sh, DEFAULT_START));
    const minBottom = DEFAULT_END * 60 + BOTTOM_OFFSET_MIN;
    const bm = latest > minBottom ? latest + BOTTOM_OFFSET_MIN : minBottom;
    return { byDate: bd, conflictMap: cm, startHour: sh, bottomMin: bm };
  }, [schedules, dates, weekStart, visibleDays]);
  const endHour = Math.max(DEFAULT_END, Math.floor(bottomMin / 60));

  const displayHours = [];
  const labelStart = startHour;
  for (let h = labelStart; h <= endHour; h++) displayHours.push(h);
  const numDisplayHours = displayHours.length;
  const topGapFraction = TOP_OFFSET_MIN / 60;
  const lastRowFraction = (bottomMin - endHour * 60) / 60;
  const totalRowUnits = topGapFraction + (numDisplayHours - 1) + lastRowFraction;

  useEffect(() => {
    function calcHeight() {
      if (!timeBodyRef.current) return;
      const available = timeBodyRef.current.clientHeight - HEADER_HEIGHT;
      const ideal = Math.max(MIN_ROW_HEIGHT, available / totalRowUnits);
      setRowHeight(ideal);
    }
    calcHeight();
    window.addEventListener('resize', calcHeight);
    return () => window.removeEventListener('resize', calcHeight);
  }, [totalRowUnits]);

  const topGapHeight = topGapFraction * rowHeight;
  const lastRowHeight = lastRowFraction * rowHeight;
  const totalHeight = totalRowUnits * rowHeight;
  const firstLabelMin = displayHours[0] * 60;

  gridStateRef.current = { rowHeight, topGapHeight, firstLabelMin, startHour };

  const trackStyle = {
    display: 'flex',
    width: `${N / visibleDays * 100}%`,
    height: '100%',
    transform: 'translateX(var(--day-offset, 0%))',
    transition: 'var(--day-transition, none)',
    willChange: 'transform',
  };

  return (
    <div ref={timeBodyRef} className="h-full" style={{ display: 'grid', gridTemplateColumns: '64px 1fr', overflow: 'hidden' }}>
      {/* Left: static time column */}
      <TimeColumn HEADER_HEIGHT={HEADER_HEIGHT} displayHours={displayHours} rowHeight={rowHeight} topGapHeight={topGapHeight} lastRowHeight={lastRowHeight} />

      {/* Right: single animated track containing all day columns */}
      <div className="overflow-hidden" style={{ height: '100%' }}>
        <div style={trackStyle}>
          {dates.map((date) => {
            const isToday = date === today;
            const holiday = isHoliday(date);
            const workday = isWorkday(date);
            const daySchedules = byDate[date] || [];

            return (
              <div key={date} data-date={date} style={{ width: `${100 / N}%`, flexShrink: 0 }} className="flex flex-col">
                <DayHeader date={date} isToday={isToday} HEADER_HEIGHT={HEADER_HEIGHT} />

                {/* Day body — touch handlers for long-press-to-create on mobile */}
                <div
                  ref={el => { if (el) dayBodyEls.current[date] = el; else delete dayBodyEls.current[date]; }}
                  onTouchStart={e => handleDayTouchStart(e, date)}
                  onTouchMove={handleDayTouchMove}
                  onTouchEnd={handleDayTouchEnd}
                  onTouchCancel={cancelPress}
                  className={`flex-1 relative border-r border-gray-200 dark:border-gray-700 ${
                    isToday ? 'bg-blue-100/60 dark:bg-blue-800/25' : ''
                  } ${holiday ? 'bg-red-50/30 dark:bg-red-900/5' : ''} ${workday ? 'bg-orange-50/30 dark:bg-orange-900/5' : ''}`}>
                  {/* Top gap */}
                  <div style={{ height: topGapHeight }}
                    onClick={() => { if (!wasRecentTouch()) onCellClick?.(date, `${String(startHour).padStart(2, '0')}:00`); }}
                    className="cursor-pointer hover:bg-gray-100/50 dark:hover:bg-gray-800/30 transition-colors" />

                  {/* Hour cells — hours >= 24 (extended rows) wrap to next-day times like the touch path */}
                  {displayHours.map((hour, idx) => (
                    <div key={hour}
                      onClick={() => { if (!wasRecentTouch()) onCellClick?.(addDays(date, Math.floor(hour / 24)), `${String(hour % 24).padStart(2, '0')}:00`); }}
                      className="border-t border-gray-100 dark:border-gray-800 cursor-pointer hover:bg-gray-100/50 dark:hover:bg-gray-800/30 transition-colors"
                      style={{ height: idx === numDisplayHours - 1 ? lastRowHeight : rowHeight }}
                    />
                  ))}

                  {/* Schedule blocks */}
                  {(conflictMap[date] || []).map(({ items, totalCols }) =>
                    items.map(item => (
                      <ScheduleBlock
                        key={item.id}
                        item={item}
                        hasConflict={conflictIds.has(item.id)}
                        totalCols={totalCols}
                        rowHeight={rowHeight}
                        topGapHeight={topGapHeight}
                        firstLabelMin={firstLabelMin}
                        totalHeight={totalHeight}
                        onScheduleClick={onScheduleClick}
                        startPress={startPress}
                        wasRecentTouch={wasRecentTouch}
                      />
                    ))
                  )}

                  {isToday && <NowLine rowHeight={rowHeight} topGapHeight={topGapHeight} firstLabelMin={firstLabelMin} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>

    </div>
  );
}
