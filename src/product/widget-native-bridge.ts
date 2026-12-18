import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type { WidgetSnapshot } from '../domain/widget-state';
import type { WidgetCommandSource } from './widget-command-inbox';
import type { WidgetSink } from './widget-publisher';

/**
 * The only JS file that touches the Android widget's local Expo module (`modules/red-light-widget`).
 * It resolves to nothing on iOS/web or in a build without the native module, so every call is a
 * safe no-op there and shared code stays platform-neutral.
 */
type NativeWidgetModule = {
  publishSnapshot(snapshotJson: string): boolean;
  takePendingCommand(): string | null;
};

const nativeWidget: NativeWidgetModule | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<NativeWidgetModule>('RedLightWidget') : null;

export const widgetNativeSink: WidgetSink = {
  publish(snapshot: WidgetSnapshot) {
    nativeWidget?.publishSnapshot(JSON.stringify(snapshot));
  },
};

export const widgetNativeCommands: WidgetCommandSource = {
  async takePendingCommand() {
    return nativeWidget?.takePendingCommand() ?? null;
  },
};
