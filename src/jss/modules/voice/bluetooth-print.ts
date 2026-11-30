// @ts-nocheck
/**
 * S3 — G74 Bluetooth connect (Web Bluetooth) + G80 Printer/PC control.
 *
 * G74: Web Bluetooth (navigator.bluetooth) — scan/connect UI for
 * nearby devices. Every call is guarded by feature-detection:
 * unsupported browsers/devices get an honest "not supported here"
 * message, never a fake device list. No device is ever claimed
 * connected unless the Bluetooth API resolved.
 *
 * G80 split: printing is REAL (window.print()); PC control is
 * NOT-BUILT — there is no local agent on the user's PC for the web
 * page to talk to, and none is faked.
 */
export function bluetoothSupported(): boolean {
  try {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator
      && typeof (navigator as Navigator & { bluetooth?: { requestDevice?: unknown } }).bluetooth?.requestDevice === 'function';
  } catch { return false; }
}

export const BLUETOOTH_NOTE =
  'Needs a supporting browser (Chrome/Edge on Android/desktop) and device permission; not all devices are supported, and pairing happens in the browser’s own dialog.';

export interface BluetoothDeviceInfo {
  id: string;
  name: string | null;
}

/** Request a nearby Bluetooth device (browser dialog). Returns null when unsupported or when the user cancels. */
export async function requestBluetoothDevice(): Promise<BluetoothDeviceInfo | null> {
  if (!bluetoothSupported()) return null;
  try {
    const nav = navigator as Navigator & { bluetooth: { requestDevice: (opts: unknown) => Promise<{ id: string; name?: string | null }> } };
    const device = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
    return { id: device.id, name: device.name ?? null };
  } catch {
    return null; // user cancelled, or the request failed — never a fake device
  }
}

/** G80 print (real): prints the current page via the browser. False when no window. */
export function printPage(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.print !== 'function') return false;
    window.print();
    return true;
  } catch { return false; }
}

export const PC_CONTROL_NOTE =
  'PC control is NOT built: the web page has no local agent on your computer to control, and none is pretended. Printing this page works (window.print).';
