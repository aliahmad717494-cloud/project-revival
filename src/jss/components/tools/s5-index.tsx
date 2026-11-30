// @ts-nocheck
/**
 * Tools §AG Stream 5 — category index for the Tools area.
 *
 * The coordinator mounts these panels in the Tools area (App.tsx).
 * Category 9: Image, video & file (#71–80). Category 10: Internet &
 * network (#81–90). Every tool has its own panel file; the video
 * tools share one panel because both are honestly-unavailable
 * conversions with a real info + preview section.
 */
import type { SectionProps } from '../_shared/SectionKit';
import { ImageResizerPanel } from './ImageResizerPanel';
import { ImageCropperPanel } from './ImageCropperPanel';
import { ImageToPdfPanel } from './ImageToPdfPanel';
import { PdfToImagesPanel } from './PdfToImagesPanel';
import { PdfMergerPanel } from './PdfMergerPanel';
import { PdfSplitterPanel } from './PdfSplitterPanel';
import { PdfCompressorPanel } from './PdfCompressorPanel';
import { OcrPanel } from './OcrPanel';
import { VideoToolsPanel } from './VideoToolsPanel';
import { IpCheckerPanel } from './IpCheckerPanel';
import { DnsLookupPanel } from './DnsLookupPanel';
import { DomainCheckerPanel } from './DomainCheckerPanel';
import { WebsiteStatusPanel } from './WebsiteStatusPanel';
import { PingTestPanel } from './PingTestPanel';
import { WifiSignalPanel } from './WifiSignalPanel';
import { PortCheckerPanel } from './PortCheckerPanel';
import { HttpHeadersPanel } from './HttpHeadersPanel';
import { LinkCheckerPanel } from './LinkCheckerPanel';
import { QrWifiPanel } from './QrWifiPanel';

export {
  ImageResizerPanel,
  ImageCropperPanel,
  ImageToPdfPanel,
  PdfToImagesPanel,
  PdfMergerPanel,
  PdfSplitterPanel,
  PdfCompressorPanel,
  OcrPanel,
  VideoToolsPanel,
  IpCheckerPanel,
  DnsLookupPanel,
  DomainCheckerPanel,
  WebsiteStatusPanel,
  PingTestPanel,
  WifiSignalPanel,
  PortCheckerPanel,
  HttpHeadersPanel,
  LinkCheckerPanel,
  QrWifiPanel,
};

export const TOOLS_S5_PANELS = [
  { key: 'image_video_file', title: 'Image, Video & File Tools', render: (props: SectionProps) => <ImageResizerPanel {...props} /> },
  { key: 'internet_network', title: 'Internet & Network Tools', render: (props: SectionProps) => <IpCheckerPanel {...props} /> },
] as const;

/** All Stream 5 tool numbers, grouped for the Tools-area navigation. */
export const TOOLS_S5_PANEL_KEYS: Record<string, number[]> = {
  image_video_file: [71, 72, 73, 74, 75, 76, 77, 78, 79, 80],
  internet_network: [81, 82, 83, 84, 85, 86, 87, 88, 89, 90],
};

/** Every Stream 5 panel, in tool-number order, for the Tools area. */
export const TOOLS_S5_ALL_PANELS = [
  { num: 71, key: 'image_resizer', title: 'Image Resizer', render: (props: SectionProps) => <ImageResizerPanel {...props} /> },
  { num: 72, key: 'image_cropper', title: 'Image Cropper', render: (props: SectionProps) => <ImageCropperPanel {...props} /> },
  { num: 73, key: 'image_to_pdf', title: 'Image to PDF', render: (props: SectionProps) => <ImageToPdfPanel {...props} /> },
  { num: 74, key: 'pdf_to_images', title: 'PDF to Images', render: (props: SectionProps) => <PdfToImagesPanel {...props} /> },
  { num: 75, key: 'pdf_merger', title: 'PDF Merger', render: (props: SectionProps) => <PdfMergerPanel {...props} /> },
  { num: 76, key: 'pdf_splitter', title: 'PDF Splitter', render: (props: SectionProps) => <PdfSplitterPanel {...props} /> },
  { num: 77, key: 'pdf_compressor', title: 'PDF Compressor', render: (props: SectionProps) => <PdfCompressorPanel {...props} /> },
  { num: 78, key: 'ocr', title: 'Text Extractor / OCR', render: (props: SectionProps) => <OcrPanel {...props} /> },
  { num: 79, key: 'video_to_mp3', title: 'Video to MP3', render: (props: SectionProps) => <VideoToolsPanel {...props} /> },
  { num: 80, key: 'video_trimmer', title: 'Video Trimmer', render: (props: SectionProps) => <VideoToolsPanel {...props} /> },
  { num: 81, key: 'ip_checker', title: 'IP Address Checker', render: (props: SectionProps) => <IpCheckerPanel {...props} /> },
  { num: 82, key: 'dns_lookup', title: 'DNS Lookup', render: (props: SectionProps) => <DnsLookupPanel {...props} /> },
  { num: 83, key: 'domain_checker', title: 'Domain Checker', render: (props: SectionProps) => <DomainCheckerPanel {...props} /> },
  { num: 84, key: 'website_status', title: 'Website Status Checker', render: (props: SectionProps) => <WebsiteStatusPanel {...props} /> },
  { num: 85, key: 'ping_test', title: 'Ping Test', render: (props: SectionProps) => <PingTestPanel {...props} /> },
  { num: 86, key: 'wifi_signal', title: 'Wi-Fi Signal Meter', render: (props: SectionProps) => <WifiSignalPanel {...props} /> },
  { num: 87, key: 'port_checker', title: 'Port Checker', render: (props: SectionProps) => <PortCheckerPanel {...props} /> },
  { num: 88, key: 'http_headers', title: 'HTTP Header Checker', render: (props: SectionProps) => <HttpHeadersPanel {...props} /> },
  { num: 89, key: 'link_checker', title: 'Link Checker', render: (props: SectionProps) => <LinkCheckerPanel {...props} /> },
  { num: 90, key: 'qr_wifi', title: 'QR Wi-Fi Password Reader', render: (props: SectionProps) => <QrWifiPanel {...props} /> },
] as const;
