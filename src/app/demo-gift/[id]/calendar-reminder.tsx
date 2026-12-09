"use client";
import { useState } from 'react';
import { useWords } from '../../studio/controls';
import { appleReminderIcs, googleReminderUrl, dailyAppleReminderIcs, dailyGoogleReminderUrl } from '@/lib/calendar-reminder';

export default function CalendarReminder({ calendarId, openedAt, giftLink }: { calendarId?: string; openedAt?: string; giftLink?: string | null }) {
  const { w } = useWords();
  const [error, setError] = useState<[string, string] | null>(null);
  function apple() {
    try {
      // Reuse an event identity for the same calendar; actual import behavior
      // still depends on the calendar application and user confirmation.
      const uid = calendarId && /^[a-f0-9-]+$/i.test(calendarId) ? calendarId : crypto.randomUUID();
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const event = openedAt ? dailyAppleReminderIcs(uid, new Date(openedAt), zone, new Date(), giftLink) : appleReminderIcs(uid, new Date(), giftLink);
      if (!event) { setError(['已沒有後續日期可加入提醒。', 'There are no remaining dates for reminders.']); return; }
      const blob = new Blob([event], {type: 'text/calendar;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'digixmas-reminder.ics';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setError(null);
    } catch { setError(['無法建立行事曆檔案，請改用其他瀏覽器。', 'Could not create the calendar file. Try another browser.']); }
  }
  function google() {
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const url = openedAt ? dailyGoogleReminderUrl(new Date(openedAt), timeZone, giftLink) : googleReminderUrl(timeZone, giftLink);
      if (!url) { setError(['已沒有後續日期可加入提醒。', 'There are no remaining dates for reminders.']); return; }
      const opened = window.open(url, '_blank', 'noopener,noreferrer');
      // Browsers may return null for a successful noopener window, so do not infer failure.
      void opened;
      setError(null);
    } catch { setError(['無法建立行事曆連結，請檢查裝置的時區設定。', 'Could not create the calendar link. Check your device timezone.']); }
  }
  return <section><h2>{w('行事曆提醒', 'Calendar reminders')}</h2><p>{openedAt ? w('從明天起至 12 月 25 日，每天當地時間 18:30。', 'Daily at 18:30 local time from tomorrow through December 25. ') : w('12 月 19 日當地時間 18:30。', 'December 19 at 18:30 local time. ')}{w('開啟後請自行確認時間、提醒及儲存；不同裝置的行為可能不同。請只加入一次，以免重複。', 'Confirm the time, reminder and save in your calendar app. Behavior varies by device. Add it only once to avoid duplicates.')}</p><button className="secondary" onClick={apple}>{w('加入 Apple 行事曆', 'Add to Apple Calendar')}</button><button className="secondary" onClick={google}>{w('加入 Google 行事曆', 'Add to Google Calendar')}</button>{error && <p role="alert">{w(error[0], error[1])}</p>}</section>;
}
