import type { ConveyorDesktopAPI } from '@conveyoriq/shared';

declare global {
  interface Window {
    conveyorAPI?: ConveyorDesktopAPI;
  }
}

export {};
