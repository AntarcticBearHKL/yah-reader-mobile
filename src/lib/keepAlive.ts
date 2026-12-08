import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

const native = NativeModules.LoginKeepAlive as
  | { start(): void; stop(): void }
  | undefined;

/** Keep the process alive while the official login page waits for WeChat. */
export async function startLoginKeepAlive(): Promise<boolean> {
  if (Platform.OS !== 'android' || !native) return false;
  try {
    if (Number(Platform.Version) >= 33) {
      const permission =
        (PermissionsAndroid.PERMISSIONS as Record<string, string>).POST_NOTIFICATIONS ??
        'android.permission.POST_NOTIFICATIONS';
      await PermissionsAndroid.request(permission as any);
    }
    native.start();
    return true;
  } catch {
    return false;
  }
}

export function stopLoginKeepAlive(): void {
  try {
    native?.stop();
  } catch {
    // The service may already be gone.
  }
}
