import type { LessonSlot, NotificationCapability, ReminderSettings, WeekMode } from "../types";
import { currentDayIndex, dateKeyFromDate, hasConfirmedLessonTime, minutesFromTime, selectDayLessons } from "./time";
import { assetUrl } from "./assetUrl";

const NOTIFICATION_TIMEOUT_MS = 1800;
const MINUTE_MS = 60_000;
let cancelActiveSchedule: (() => void) | undefined;
let remindersForDay = { date: "", sent: new Set<string>(), pending: new Map<string, number>() };

function isIOSDevice() {
  const nav = navigator as Navigator & { standalone?: boolean };
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) || nav.standalone === true;
}

export function isStandaloneDisplay() {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.("(display-mode: standalone)").matches || nav.standalone === true;
}

export function getNotificationCapability(settings: ReminderSettings): NotificationCapability {
  const hasNotificationApi = typeof Notification !== "undefined";
  const hasServiceWorker = "serviceWorker" in navigator;
  const hasPushManager = "PushManager" in window;
  const isStandalone = isStandaloneDisplay();
  const isIOS = isIOSDevice();
  const permission = hasNotificationApi ? Notification.permission : settings.permission;

  if (!window.isSecureContext) {
    return {
      status: "unsupported",
      title: "Не поддерживается",
      detail: "Открой приложение через защищённую ссылку.",
      canRequestPermission: false,
      canSendNow: false,
      isStandalone,
      isIOS,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi
    };
  }

  if (!hasNotificationApi) {
    return {
      status: "unsupported",
      title: "Не поддерживается",
      detail: "Этот браузер не умеет показывать уведомления приложения.",
      canRequestPermission: false,
      canSendNow: false,
      isStandalone,
      isIOS,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi
    };
  }

  if (permission === "denied") {
    return {
      status: "denied",
      title: "Разрешение отклонено",
      detail: "Разреши уведомления в настройках браузера или iOS, затем вернись в приложение.",
      canRequestPermission: false,
      canSendNow: false,
      isStandalone,
      isIOS,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi
    };
  }

  if (isIOS && !isStandalone) {
    return {
      status: "install-required",
      title: "Нужно установить на экран Домой",
      detail: "Добавь приложение на экран Домой, затем открой его оттуда.",
      canRequestPermission: false,
      canSendNow: false,
      isStandalone,
      isIOS,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi
    };
  }

  if (permission !== "granted") {
    return {
      status: "permission-needed",
      title: "Нужно разрешение",
      detail: "Нажми “Включить”, чтобы браузер показал системный запрос.",
      canRequestPermission: true,
      canSendNow: false,
      isStandalone,
      isIOS,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi
    };
  }

  return {
    status: "available",
    title: "Доступно",
    detail: hasServiceWorker
      ? "Напоминания работают, пока приложение открыто. После закрытия они могут не прийти."
      : "Уведомления доступны, пока приложение открыто.",
    canRequestPermission: false,
    canSendNow: true,
    isStandalone,
    isIOS,
    hasServiceWorker,
    hasPushManager,
    hasNotificationApi
  };
}

export async function requestNotificationPermission() {
  if (typeof Notification === "undefined") return "unsupported" as const;
  if (Notification.permission !== "default") return Notification.permission;
  return Notification.requestPermission();
}

async function activeServiceWorkerRegistration(signal?: AbortSignal) {
  if (!("serviceWorker" in navigator)) return null;
  if (signal?.aborted) return null;

  let timer: number | undefined;
  let abort: (() => void) | undefined;
  const fallback = new Promise<null>((resolve) => {
    abort = () => resolve(null);
    timer = window.setTimeout(abort, NOTIFICATION_TIMEOUT_MS);
    signal?.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, fallback]);
  } finally {
    window.clearTimeout(timer);
    if (abort) signal?.removeEventListener("abort", abort);
  }
}

async function deliverLocalNotification(
  getTitle: () => string | undefined,
  body: string,
  tag: string,
  signal?: AbortSignal
) {
  if (typeof Notification === "undefined") {
    throw new Error("Notification API is not available");
  }
  if (Notification.permission !== "granted") {
    throw new Error("Notification permission is not granted");
  }

  const registration = await activeServiceWorkerRegistration(signal);
  if (signal?.aborted) return;
  if (Notification.permission !== "granted") {
    throw new Error("Notification permission is not granted");
  }
  const title = getTitle();
  if (title === undefined) return;

  if (registration) {
    await registration.showNotification(title, {
      body,
      tag,
      icon: assetUrl("icons/icon-192.png"),
      badge: assetUrl("icons/icon-192.png"),
      data: { url: "/" }
    });
    return;
  }

  new Notification(title, {
    body,
    tag,
    icon: assetUrl("icons/icon-192.png")
  });
}

export async function sendLocalNotification(title: string, body: string, tag = "lad-test") {
  await deliverLocalNotification(() => title, body, tag);
}

export async function sendTestNotification() {
  await sendLocalNotification(
    "Лад ВлГУ: тест уведомлений",
    "Если ты видишь это сообщение, локальные уведомления работают.",
    "lad-test-now"
  );
}

export function canUseNotifications(settings: ReminderSettings) {
  return settings.enabled && getNotificationCapability(settings).canSendNow;
}

export function scheduleNextReminder(
  lessons: LessonSlot[],
  weekMode: WeekMode,
  settings: ReminderSettings,
  onScheduled?: (message: string) => void
) {
  cancelActiveSchedule?.();
  if (!canUseNotifications(settings)) {
    remindersForDay.pending.clear();
    return;
  }

  const now = new Date();
  const date = dateKeyFromDate(now);
  if (remindersForDay.date !== date) remindersForDay = { date, sent: new Set(), pending: new Map() };
  const { sent, pending } = remindersForDay;
  const previouslyQueued = new Map(pending);
  pending.clear();
  const seen = new Set(sent);
  const upcoming: Array<{ lesson: LessonSlot & { end: string }; startsAt: number; dueAt: number }> = [];

  for (const lesson of selectDayLessons(lessons, currentDayIndex(now), weekMode, now)) {
    if (!hasConfirmedLessonTime(lesson) || seen.has(lesson.id)) continue;
    const start = new Date(now);
    const minutes = minutesFromTime(lesson.start);
    const startsAt = start.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    const dueAt = startsAt - settings.minutesBefore * MINUTE_MS;
    if (startsAt <= now.getTime() || (dueAt < now.getTime() && previouslyQueued.get(lesson.id) !== dueAt)) continue;
    seen.add(lesson.id);
    pending.set(lesson.id, dueAt);
    upcoming.push({ lesson, startsAt, dueAt });
  }
  upcoming.sort((a, b) => a.dueAt - b.dueAt);

  const controller = new AbortController();
  const { signal } = controller;
  let timer: number | undefined;
  const cancel = () => {
    window.clearTimeout(timer);
    controller.abort();
    if (cancelActiveSchedule === cancel) cancelActiveSchedule = undefined;
  };
  cancelActiveSchedule = cancel;

  let index = 0;
  function armNext() {
    if (signal.aborted) return;
    const current = new Date();
    if (dateKeyFromDate(current) !== date) return;
    const target = upcoming[index];
    if (!target) {
      onScheduled?.("На сегодня напоминаний больше нет");
      return;
    }

    const { lesson, startsAt, dueAt } = target;
    timer = window.setTimeout(() => {
      timer = undefined;
      const current = new Date();
      if (dateKeyFromDate(current) !== date) return;
      if (current.getTime() < dueAt) {
        armNext();
        return;
      }
      index++;
      if (current.getTime() < startsAt) {
        void deliverLocalNotification(
          () => {
            const deliveryTime = new Date();
            const remaining = startsAt - deliveryTime.getTime();
            pending.delete(lesson.id);
            if (remaining <= 0 || dateKeyFromDate(deliveryTime) !== date || sent.has(lesson.id)) return;
            sent.add(lesson.id);
            return `Через ${Math.ceil(remaining / MINUTE_MS)} мин: ${lesson.subject}`;
          },
          `${lesson.start}-${lesson.end}${lesson.room ? `, ${lesson.room}` : ""}`,
          `lad-${lesson.id}`,
          signal
        ).catch(() => {
          if (!signal.aborted) {
            pending.delete(lesson.id);
            onScheduled?.("Не удалось отправить напоминание. Проверь разрешения браузера.");
          }
        });
      } else {
        pending.delete(lesson.id);
      }
      armNext();
    }, Math.max(0, dueAt - current.getTime()));
    onScheduled?.(`Следующее напоминание: ${lesson.start}, ${lesson.subject}`);
  }

  armNext();
  return cancel;
}
