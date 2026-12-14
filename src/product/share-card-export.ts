/**
 * Export-and-share flow for the result card (#42), with every platform effect behind a gateway so
 * the ordering, cleanup and failure rules are unit-tested without React Native.
 *
 * The PNG only ever lives in the app-private cache under a fixed, anonymous file name. It is
 * removed before the next share, when the share surface is next opened, and immediately when
 * nothing was handed to the share sheet. It is deliberately NOT deleted the moment the sheet
 * closes: the chosen app may still be reading the file asynchronously (Android), so removal then
 * could truncate what the user is sending. It is never written to SQLite, backups or attempt
 * data, and this module has no access to any store: sharing (or cancelling the share) cannot
 * change competitive data.
 */

/** No attempt id, place name or timestamp: the name carries nothing about the run. */
export const SHARE_CARD_FILE_NAME = 'share-card.png';
export const SHARE_UNAVAILABLE_MESSAGE =
  'Sharing is not available on this device. The preview stays here; you can screenshot it instead.';
export const SHARE_FAILED_MESSAGE = 'Could not create the share image. Please try again.';

export type ShareCardGateway = {
  isSharingAvailable(): Promise<boolean>;
  /** Removes any card image left by an earlier share (best effort, never throws). */
  removeCardFile(): void;
  /** Renders the preview component to the fixed-size PNG in the cache and returns its file uri. */
  captureCardPng(): Promise<string>;
  /** Opens the native share sheet. Resolves when it closes, whether the user shared or cancelled. */
  openShareSheet(fileUri: string): Promise<void>;
};

export type ShareCardResult =
  | { status: 'shared' }
  | { status: 'unavailable'; message: string }
  | { status: 'failed'; message: string }
  | { status: 'busy' };

export function createShareCardExporter(gateway: ShareCardGateway) {
  let inFlight = false;
  return {
    async share(): Promise<ShareCardResult> {
      if (inFlight) {
        return { status: 'busy' };
      }
      inFlight = true;
      let handedOff = false;
      try {
        gateway.removeCardFile();
        let available = false;
        try {
          available = await gateway.isSharingAvailable();
        } catch {
          available = false;
        }
        if (!available) {
          return { status: 'unavailable', message: SHARE_UNAVAILABLE_MESSAGE };
        }
        let uri: string;
        try {
          uri = await gateway.captureCardPng();
        } catch {
          return { status: 'failed', message: SHARE_FAILED_MESSAGE };
        }
        try {
          handedOff = true;
          await gateway.openShareSheet(uri);
          return { status: 'shared' };
        } catch {
          handedOff = false;
          return { status: 'failed', message: SHARE_FAILED_MESSAGE };
        }
      } finally {
        if (!handedOff) {
          gateway.removeCardFile();
        }
        inFlight = false;
      }
    },
    /** When the share surface opens: drop an image left by an earlier share. */
    cleanup(): void {
      gateway.removeCardFile();
    },
  };
}
