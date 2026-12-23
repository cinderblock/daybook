/** The browser's side of notifications: whether it can show them, and turning them on or off. */

export type PushState = 'on' | 'off' | 'denied' | 'needs-install' | 'unsupported';

export class PushError extends Error {}

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    // An iPhone offers notifications only to a site on the Home Screen.
    return isIos() && !matchMedia('(display-mode: standalone)').matches ? 'needs-install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ? 'on' : 'off';
}

/** Must run from a tap, or the browser won't ask for permission. */
export async function turnOn(publicKey: string): Promise<{ endpoint: string; p256dh: string; auth: string }> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new PushError('Notifications are blocked. Allow them for Daybook in Settings, then try again.');
  }
  const registration = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: publicKey };
  let subscription: PushSubscription;
  try {
    subscription = await registration.pushManager.subscribe(options);
  } catch (error) {
    // One made for an earlier server key blocks a new one.
    const old = await registration.pushManager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    subscription = await registration.pushManager.subscribe(options);
  }
  const { endpoint, keys } = subscription.toJSON();
  return { endpoint: endpoint!, p256dh: keys!.p256dh!, auth: keys!.auth! };
}

/** Returns the endpoint it had, so the server can forget it. */
export async function turnOff(): Promise<string | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return null;
  await subscription.unsubscribe();
  return subscription.endpoint;
}
