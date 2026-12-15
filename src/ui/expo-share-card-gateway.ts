import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

import {
  SHARE_CARD_EXPORT_HEIGHT_PX,
  SHARE_CARD_EXPORT_WIDTH_PX,
} from '../product/share-card';
import { SHARE_CARD_FILE_NAME, type ShareCardGateway } from '../product/share-card-export';

function removeQuietly(file: File): void {
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best effort: the cache directory is app-private and the OS can reclaim it.
  }
}

/**
 * Native adapter for the result card export. The preview view is captured to a fixed
 * 1080x1350 PNG (independent of device density) in the app-private cache/temp directory under an
 * anonymous file name, then handed to the OS share sheet. Nothing is uploaded or stored elsewhere.
 */
export function createExpoShareCardGateway(getCaptureTarget: () => unknown): ShareCardGateway {
  let lastUri: string | null = null;
  return {
    isSharingAvailable: () => Sharing.isAvailableAsync(),
    removeCardFile() {
      if (lastUri != null) {
        removeQuietly(new File(lastUri));
        lastUri = null;
      }
      removeQuietly(new File(Paths.cache, SHARE_CARD_FILE_NAME));
    },
    async captureCardPng() {
      const target = getCaptureTarget();
      if (target == null) {
        throw new Error('The share card is not ready.');
      }
      const uri = await captureRef(target as Parameters<typeof captureRef>[0], {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
        fileName: SHARE_CARD_FILE_NAME.replace(/\.png$/, ''),
        width: SHARE_CARD_EXPORT_WIDTH_PX,
        height: SHARE_CARD_EXPORT_HEIGHT_PX,
      });
      lastUri = uri;
      return uri;
    },
    async openShareSheet(fileUri) {
      await Sharing.shareAsync(fileUri, {
        mimeType: 'image/png',
        UTI: 'public.png',
        dialogTitle: 'Share result',
      });
    },
  };
}
