// @ts-nocheck
/**
 * Tools §AG Stream 4 — category index for the Tools area.
 *
 * The coordinator mounts these four panels in the Tools area (App.tsx).
 * Each panel is one category: QR tools (#44, #45, #59), mobile & daily
 * (#46–#55), extra smart (#56–#58, #60), device tools (#61–#70).
 */
import type { SectionProps } from '../_shared/SectionKit';
import { QrToolsPanel } from './QrToolsPanel';
import { MobileDailyPanel } from './MobileDailyPanel';
import { SmartToolsPanel } from './SmartToolsPanel';
import { DeviceToolsPanel } from './DeviceToolsPanel';

export { QrToolsPanel, MobileDailyPanel, SmartToolsPanel, DeviceToolsPanel };

export const TOOLS_S4_PANELS = [
  { key: 'qr', title: 'QR Tools', render: (props: SectionProps) => <QrToolsPanel {...props} /> },
  { key: 'mobile', title: 'Mobile & Daily Tools', render: (props: SectionProps) => <MobileDailyPanel {...props} /> },
  { key: 'smart', title: 'Extra Smart Tools', render: (props: SectionProps) => <SmartToolsPanel {...props} /> },
  { key: 'device', title: 'Device Tools', render: (props: SectionProps) => <DeviceToolsPanel {...props} /> },
] as const;

/** All Stream 4 tool keys, grouped for the Tools-area navigation. */
export const TOOLS_S4_PANEL_KEYS: Record<string, number[]> = {
  qr: [44, 45, 59],
  mobile: [46, 47, 48, 49, 50, 51, 52, 53, 54, 55],
  smart: [56, 57, 58, 60],
  device: [61, 62, 63, 64, 65, 66, 67, 68, 69, 70],
};
