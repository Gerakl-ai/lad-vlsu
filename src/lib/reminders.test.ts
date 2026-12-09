import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LessonSlot, ReminderSettings } from "../types";

const MINUTE = 60_000;
const MONDAY = "2026-11-30";
const settings: ReminderSettings = { enabled: true, minutesBefore: 10, permission: "granted" };
const notification = vi.fn();
let reminders: typeof import("./reminders");

function setClock(time: string, date = MONDAY) {
  vi.setSystemTime(new Date(`${date}T${time}`));
}

function lesson(id: string, overrides: Partial<LessonSlot> = {}): LessonSlot {
  return {
    id,
    dayIndex: 1,
    dayName: "Monday",
    pairIndex: 1,
    start: "08:30",
    end: "10:00",
    subject: id,
    rawText: id,
    weekMode: "all",
    ...overrides
  };
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  setClock("08:00:00");
  notification.mockReset();
  vi.stubGlobal("window", {
    isSecureContext: true,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout
  });
  vi.stubGlobal("navigator", { userAgent: "Desktop", platform: "Win32" });
  vi.stubGlobal("Notification", class {
    static permission = "granted";

    constructor(title: string, options: NotificationOptions) {
      notification(title, options);
    }
  });
  reminders = await import("./reminders");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("scheduleNextReminder", () => {
  it("fires successive lessons from one call at the actual wall-clock deadlines", async () => {
    setClock("08:00:37.250");
    const onScheduled = vi.fn();
    reminders.scheduleNextReminder(
      [lesson("Second", { start: "10:00", end: "11:30" }), lesson("First", { room: "101" })],
      "all", settings, onScheduled
    );

    await vi.advanceTimersByTimeAsync(19 * MINUTE + 22_749);
    expect(notification).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(notification).toHaveBeenNthCalledWith(
      1, "Через 10 мин: First", expect.objectContaining({ tag: "lad-First", body: "08:30-10:00, 101" })
    );
    expect(onScheduled).toHaveBeenLastCalledWith("Следующее напоминание: 10:00, Second");

    await vi.advanceTimersByTimeAsync(90 * MINUTE - 1);
    expect(notification).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(notification).toHaveBeenNthCalledWith(
      2, "Через 10 мин: Second", expect.objectContaining({ tag: "lad-Second" })
    );
    expect(onScheduled).toHaveBeenLastCalledWith("На сегодня напоминаний больше нет");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("includes an exact deadline and deduplicates a lesson across copies and settings changes", async () => {
    setClock("08:20:00");
    const recurring = lesson("Recurring");
    reminders.scheduleNextReminder([recurring, { ...recurring }], "all", settings);
    await vi.advanceTimersByTimeAsync(0);
    expect(notification).toHaveBeenCalledTimes(1);

    reminders.scheduleNextReminder([recurring], "all", { ...settings, minutesBefore: 5 });
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(notification).toHaveBeenCalledTimes(1);

    setClock("08:20:00", "2026-12-07");
    reminders.scheduleNextReminder([recurring], "all", settings);
    await vi.advanceTimersByTimeAsync(0);
    expect(notification).toHaveBeenCalledTimes(2);
  });

  it("skips elapsed deadlines and lessons without a confirmed time or applicable date/week", async () => {
    setClock("08:20:00.001");
    const onScheduled = vi.fn();
    reminders.scheduleNextReminder([
      lesson("Elapsed"),
      lesson("Unconfirmed", { start: "10:00", end: "11:30", timeStatus: "unconfirmed" }),
      lesson("Missing end", { start: "10:00", end: undefined }),
      lesson("Other date", { start: "10:00", end: "11:30", date: "2026-12-01" }),
      lesson("Other week", { start: "10:00", end: "11:30", weekMode: "denominator" })
    ], "numerator", settings, onScheduled);

    expect(onScheduled).toHaveBeenCalledExactlyOnceWith("На сегодня напоминаний больше нет");
    expect(vi.getTimerCount()).toBe(0);
    expect(notification).not.toHaveBeenCalled();
  });

  it("replaces pending timers and lets the caller cancel without affecting newer schedules", async () => {
    const oldNotice = vi.fn();
    const cancelOld = reminders.scheduleNextReminder([lesson("Old")], "all", settings, oldNotice);
    const cancelNew = reminders.scheduleNextReminder([
      lesson("New", { start: "08:35" }),
      lesson("Later", { start: "10:00", end: "11:30" })
    ], "all", settings);
    cancelOld?.();
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(25 * MINUTE);
    expect(oldNotice).toHaveBeenCalledTimes(1);
    expect(notification).toHaveBeenCalledExactlyOnceWith(
      "Через 10 мин: New", expect.objectContaining({ tag: "lad-New" })
    );

    cancelNew?.();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(90 * MINUTE);
    expect(notification).toHaveBeenCalledTimes(1);
  });

  it("clears a pending reminder if called with disabled settings or no lessons", async () => {
    reminders.scheduleNextReminder([lesson("First")], "all", settings);
    reminders.scheduleNextReminder([lesson("First")], "all", { ...settings, enabled: false });
    expect(vi.getTimerCount()).toBe(0);

    reminders.scheduleNextReminder([lesson("First")], "all", settings);
    reminders.scheduleNextReminder([], "all", settings);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(notification).not.toHaveBeenCalled();
  });

  it("does not send a timer delivered after its lesson has already started", async () => {
    setClock("08:19:59");
    reminders.scheduleNextReminder([lesson("Late")], "all", settings);
    setClock("08:30:00");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(notification).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels a delivery waiting for a service worker and clears its fallback timer", async () => {
    const showNotification = vi.fn();
    let resolveReady!: (registration: Pick<ServiceWorkerRegistration, "showNotification">) => void;
    const ready = new Promise<Pick<ServiceWorkerRegistration, "showNotification">>((resolve) => {
      resolveReady = resolve;
    });
    vi.stubGlobal("navigator", { userAgent: "Desktop", platform: "Win32", serviceWorker: { ready } });
    setClock("08:20:00");

    const cancel = reminders.scheduleNextReminder([lesson("Cancelled")], "all", settings);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    cancel?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);

    resolveReady({ showNotification });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(showNotification).not.toHaveBeenCalled();
    expect(notification).not.toHaveBeenCalled();
  });

  it("reports a failed delivery and continues scheduling the remaining lessons", async () => {
    notification.mockImplementationOnce(() => { throw new Error("Delivery failed"); });
    const onScheduled = vi.fn();
    reminders.scheduleNextReminder([
      lesson("First"),
      lesson("Second", { start: "10:00", end: "11:30" })
    ], "all", settings, onScheduled);

    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(onScheduled).toHaveBeenLastCalledWith("Не удалось отправить напоминание. Проверь разрешения браузера.");
    await vi.advanceTimersByTimeAsync(90 * MINUTE);
    expect(notification).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resumes one in-flight delivery after a schedule refresh has crossed its deadline", async () => {
    const showNotification = vi.fn();
    let resolveReady!: (registration: Pick<ServiceWorkerRegistration, "showNotification">) => void;
    const ready = new Promise<Pick<ServiceWorkerRegistration, "showNotification">>((resolve) => { resolveReady = resolve; });
    vi.stubGlobal("navigator", { userAgent: "Desktop", platform: "Win32", serviceWorker: { ready } });
    setClock("08:20:00");
    const cancel = reminders.scheduleNextReminder([lesson("Refresh")], "all", settings);
    await vi.advanceTimersByTimeAsync(200);
    cancel?.();
    reminders.scheduleNextReminder([lesson("Refresh")], "all", settings);
    await vi.advanceTimersByTimeAsync(1);
    resolveReady({ showNotification });
    await vi.advanceTimersByTimeAsync(1);
    expect(showNotification).toHaveBeenCalledExactlyOnceWith("Через 10 мин: Refresh", expect.objectContaining({ tag: "lad-Refresh" }));
  });

  it("keeps a due reminder on refresh even if the browser has not executed its old callback", async () => {
    setClock("08:19:59");
    const cancel = reminders.scheduleNextReminder([lesson("Throttled")], "all", settings);
    setClock("08:20:13");
    cancel?.();
    reminders.scheduleNextReminder([lesson("Throttled")], "all", settings);
    await vi.advanceTimersByTimeAsync(0);
    expect(notification).toHaveBeenCalledExactlyOnceWith("Через 10 мин: Throttled", expect.objectContaining({ tag: "lad-Throttled" }));
  });
});

describe("local notifications", () => {
  it("stays local even if service worker and PushManager APIs are available", async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", {
      userAgent: "Desktop", platform: "Win32", serviceWorker: { ready: Promise.resolve({ showNotification }) }
    });
    Object.assign(window, { PushManager: class {} });
    expect(reminders.getNotificationCapability(settings)).toMatchObject({
      status: "available",
      canSendNow: true,
      hasPushManager: true,
      detail: expect.stringContaining("пока приложение открыто")
    });

    await reminders.sendTestNotification();
    expect(showNotification).toHaveBeenCalledExactlyOnceWith(
      "Лад ВлГУ: тест уведомлений", expect.objectContaining({ tag: "lad-test-now" })
    );
    expect(notification).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
