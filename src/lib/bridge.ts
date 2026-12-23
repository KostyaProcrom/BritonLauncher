import type { BritonBridge } from '../types';
import { createMockBridge } from './mock';

export const isElectron = Boolean(window.briton);
export const bridge: BritonBridge = window.briton ?? createMockBridge();

export function cleanError(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error ?? '');
  message = message
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^(?:Uncaught\s*)?\(in promise\)\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim();
  return message || 'Неизвестная ошибка';
}
