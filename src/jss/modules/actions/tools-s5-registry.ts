// @ts-nocheck
/**
 * Tools §AG Stream 5 — action registry export.
 *
 * The coordinator wires this into src/modules/actions/registry.ts with:
 *
 *   import { TOOLS_S5_ACTIONS } from './tools-s5-registry';
 *   for (const a of TOOLS_S5_ACTIONS) registerAction(a);
 *
 * (placed after the existing registerAction calls, once, at startup).
 * The coordinator also adds the 20 `tool_*` kinds + `target` slot to
 * src/modules/command-engine/parser.ts — until then the `as never`
 * casts in the per-tool modules keep tsc green and these actions
 * simply never receive a parsed command.
 */
import { imageResizerToolAction } from './tools-s5-image-resizer';
import { imageCropperToolAction } from './tools-s5-image-cropper';
import { imageToPdfToolAction } from './tools-s5-image-to-pdf';
import { pdfToImagesToolAction } from './tools-s5-pdf-to-images';
import { pdfMergerToolAction } from './tools-s5-pdf-merger';
import { pdfSplitterToolAction } from './tools-s5-pdf-splitter';
import { pdfCompressorToolAction } from './tools-s5-pdf-compressor';
import { ocrToolAction } from './tools-s5-ocr';
import { videoToMp3ToolAction } from './tools-s5-video-to-mp3';
import { videoTrimmerToolAction } from './tools-s5-video-trimmer';
import { ipCheckerToolAction } from './tools-s5-ip-checker';
import { dnsLookupToolAction } from './tools-s5-dns-lookup';
import { domainCheckerToolAction } from './tools-s5-domain-checker';
import { websiteStatusToolAction } from './tools-s5-website-status';
import { pingTestToolAction } from './tools-s5-ping-test';
import { wifiSignalToolAction } from './tools-s5-wifi-signal';
import { portCheckerToolAction } from './tools-s5-port-checker';
import { httpHeadersToolAction } from './tools-s5-http-headers';
import { linkCheckerToolAction } from './tools-s5-link-checker';
import { qrWifiToolAction } from './tools-s5-qr-wifi';
import type { ActionDefinition } from './types';

export const TOOLS_S5_ACTIONS: ActionDefinition[] = [
  imageResizerToolAction,
  imageCropperToolAction,
  imageToPdfToolAction,
  pdfToImagesToolAction,
  pdfMergerToolAction,
  pdfSplitterToolAction,
  pdfCompressorToolAction,
  ocrToolAction,
  videoToMp3ToolAction,
  videoTrimmerToolAction,
  ipCheckerToolAction,
  dnsLookupToolAction,
  domainCheckerToolAction,
  websiteStatusToolAction,
  pingTestToolAction,
  wifiSignalToolAction,
  portCheckerToolAction,
  httpHeadersToolAction,
  linkCheckerToolAction,
  qrWifiToolAction,
];
