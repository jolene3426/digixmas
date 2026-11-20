"use client";
import { useState } from 'react';
import { appleReminderIcs, googleReminderUrl } from '@/lib/calendar-reminder';

export default function CalendarReminder() {
  const [error, setError] = useState('');
  function apple() {
    try {
      const uid = crypto.randomUUID();
      const blob = new Blob([appleReminderIcs(uid, new Date())], {type: 'text/calendar;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'digixmas-reminder.ics';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setError('');
    } catch { setError('無法建立行事曆檔案，請改用其他瀏覽器。'); }
  }
  function google() {
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const opened = window.open(googleReminderUrl(timeZone), '_blank', 'noopener,noreferrer');
      // Browsers may return null for a successful noopener window, so do not infer failure.
      void opened;
      setError('');
    } catch { setError('無法建立行事曆連結，請檢查裝置的時區設定。'); }
  }
  return <section><h2>行事曆提醒（測試）</h2><p>12 月 19 日當地時間 18:30。開啟後請自行確認時間、提醒及儲存；不同裝置的行為可能不同。</p><button className="secondary" onClick={apple}>加入 Apple 行事曆</button><button className="secondary" onClick={google}>加入 Google 行事曆</button>{error && <p role="alert">{error}</p>}</section>;
}
