/// <reference types="vite/client" />

import type { QalamIpcBridge } from '../shared/types';

declare global {
  interface Window {
    qalamApi: QalamIpcBridge;
  }
}

export {};
