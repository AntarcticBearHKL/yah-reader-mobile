import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

type NativeBackgroundWork = {
  start(title: string, text: string): void;
  update(title: string, text: string): void;
  stop(): void;
};

const native = NativeModules.BackgroundWork as
  | NativeBackgroundWork
  | undefined;

type Task = { title: string; text: string };

const tasks = new Map<string, Task>();
let started = false;
let permissionAsked = false;

function combined(): Task {
  const list = [...tasks.values()];
  return {
    title: list.map((task) => task.title).join(' · '),
    text: list.map((task) => task.text).join(' · '),
  };
}

/**
 * Keeps a foreground service (and a partial wake lock) alive while downloads
 * or AI summaries run, so Android does not freeze the JS process when the app
 * goes to the background. Multiple task keys are merged into one notification.
 */
export async function setBackgroundTask(
  key: string,
  task: Task | null
): Promise<void> {
  if (task) tasks.set(key, task);
  else tasks.delete(key);

  if (Platform.OS !== 'android' || !native) return;

  if (!tasks.size) {
    try {
      native.stop();
    } catch {
      // Service may already be stopped.
    }
    started = false;
    return;
  }

  if (!permissionAsked) {
    permissionAsked = true;
    try {
      if (Number(Platform.Version) >= 33) {
        const permission =
          (PermissionsAndroid.PERMISSIONS as Record<string, string>)
            .POST_NOTIFICATIONS ?? 'android.permission.POST_NOTIFICATIONS';
        await PermissionsAndroid.request(permission as any);
      }
    } catch {
      // The foreground service still runs without notification permission.
    }
  }

  if (!tasks.size) {
    try {
      native.stop();
    } catch {
      // Ignore.
    }
    started = false;
    return;
  }

  const payload = combined();
  try {
    if (started) native.update(payload.title, payload.text);
    else {
      native.start(payload.title, payload.text);
      started = true;
    }
  } catch {
    // Never let a notification failure break the actual download/summary.
  }
}

export function clearBackgroundTask(key: string): void {
  void setBackgroundTask(key, null);
}
