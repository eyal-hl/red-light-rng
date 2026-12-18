import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  WIDGET_OPEN_LABEL,
  WIDGET_SETUP_DETAIL,
  WIDGET_SETUP_TITLE,
  WIDGET_UNKNOWN_DETAIL,
  WIDGET_UNKNOWN_TITLE,
} from '../src/domain/widget-state';

// The widget ships as a local Expo module (autolinked from /modules on every clean `expo prebuild`
// and EAS build). Its manifest/resources are merged by Gradle, so nothing is hand-edited in the
// gitignored /android output. These tests pin the contract that cannot be compiled here.
const MODULE = 'modules/red-light-widget';
const MAIN = `${MODULE}/android/src/main`;
const KOTLIN_DIR = `${MAIN}/java/expo/modules/redlightwidget`;

const read = (path: string) => readFileSync(path, 'utf8');
const kotlinFiles = readdirSync(KOTLIN_DIR).filter((name) => name.endsWith('.kt'));
const kotlin = (name: string) => read(`${KOTLIN_DIR}/${name}`);
const allKotlin = kotlinFiles.map(kotlin).join('\n');
const manifest = read(`${MAIN}/AndroidManifest.xml`);

function resourceNames(kind: 'layout' | 'drawable' | 'xml'): string[] {
  return readdirSync(`${MAIN}/res/${kind}`).map((file) => file.replace(/\.xml$/, ''));
}

function definedValues(tag: 'string' | 'color'): string[] {
  const names: string[] = [];
  for (const file of readdirSync(`${MAIN}/res/values`)) {
    for (const match of read(`${MAIN}/res/values/${file}`).matchAll(new RegExp(`<${tag} name="([^"]+)"`, 'g'))) {
      names.push(match[1] as string);
    }
  }
  return names;
}

describe('Android widget native module registration', () => {
  it('is an Android-only local Expo module with the Kotlin module class it names', () => {
    const config = JSON.parse(read(`${MODULE}/expo-module.config.json`)) as {
      platforms: string[];
      android: { modules: string[] };
      apple?: unknown;
    };
    assert.deepEqual(config.platforms, ['android']);
    assert.equal(config.apple, undefined, 'no iOS/apple module: iOS stays build-safe and the widget is a no-op there');
    assert.deepEqual(config.android.modules, ['expo.modules.redlightwidget.RedLightWidgetModule']);
    assert.match(kotlin('RedLightWidgetModule.kt'), /class RedLightWidgetModule : Module\(\)/);
    assert.match(read(`${MODULE}/android/build.gradle`), /namespace "expo\.modules\.redlightwidget"/);
    assert.match(read(`${MODULE}/android/build.gradle`), /id 'expo-module-gradle-plugin'/);
  });

  it('exposes exactly publishSnapshot and takePendingCommand under the name the JS bridge requires', () => {
    const module = kotlin('RedLightWidgetModule.kt');
    assert.match(module, /Name\("RedLightWidget"\)/);
    assert.deepEqual(
      [...module.matchAll(/(?:Async)?Function\("([^"]+)"\)/g)].map((match) => match[1]),
      ['publishSnapshot', 'takePendingCommand'],
    );
    const bridge = read('src/product/widget-native-bridge.ts');
    assert.match(bridge, /requireOptionalNativeModule<NativeWidgetModule>\('RedLightWidget'\)/);
    assert.match(bridge, /Platform\.OS === 'android'/, 'no-op off Android');
    assert.match(bridge, /publishSnapshot/);
    assert.match(bridge, /takePendingCommand/);
  });

  it('keeps the native module reference out of shared domain and product code', () => {
    const offenders = ['src/domain', 'src/product', 'src/ui']
      .flatMap((dir) => readdirSync(dir).map((file) => `${dir}/${file}`))
      .filter((file) => /\.tsx?$/.test(file) && file !== 'src/product/widget-native-bridge.ts')
      .filter((file) => /RedLightWidget|requireOptionalNativeModule/.test(read(file)));
    assert.deepEqual(offenders, []);
    for (const file of [
      'src/domain/widget-state.ts',
      'src/product/global-start.ts',
      'src/product/widget-command-inbox.ts',
      'src/product/widget-publisher.ts',
      'src/product/widget-state-reader.ts',
    ]) {
      assert.doesNotMatch(read(file), /from 'expo'|from 'react-native'|expo-modules-core/, `${file} must be platform-neutral`);
    }
  });

  it('does not touch generated native output, app id, signing or permissions', () => {
    assert.match(read('.gitignore'), /^\/android$/m);
    const app = JSON.parse(read('app.json')) as {
      expo: { android: { package: string; permissions: string[] }; plugins: unknown[] };
    };
    assert.equal(app.expo.android.package, 'com.redlightrng.app');
    assert.deepEqual(app.expo.android.permissions, [
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_LOCATION',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ]);
    assert.doesNotMatch(JSON.stringify(app.expo.plugins), /widget/i, 'autolinked module needs no config plugin entry');
    assert.doesNotMatch(read('eas.json'), /widget/i);
  });
});

describe('Android widget manifest', () => {
  it('declares one non-exported provider receiver that only listens for APPWIDGET_UPDATE', () => {
    const receivers = [...manifest.matchAll(/<receiver\b[\s\S]*?<\/receiver>/g)].map((match) => match[0]);
    assert.equal(receivers.length, 1);
    const receiver = receivers[0] as string;
    assert.match(receiver, /android:name="expo\.modules\.redlightwidget\.RedLightWidgetProvider"/);
    assert.match(receiver, /android:exported="false"/);
    assert.deepEqual(
      [...receiver.matchAll(/<action android:name="([^"]+)"/g)].map((match) => match[1]),
      ['android.appwidget.action.APPWIDGET_UPDATE'],
    );
    assert.match(receiver, /android:name="android\.appwidget\.provider"\s+android:resource="@xml\/rlr_widget_info"/);
  });

  it('adds no exported component, boot receiver, service, provider or permission', () => {
    assert.doesNotMatch(manifest, /android:exported="true"/);
    assert.doesNotMatch(manifest, /BOOT_COMPLETED|<service\b|<provider\b|<uses-permission/);
    const activities = [...manifest.matchAll(/<activity\b[\s\S]*?\/>/g)].map((match) => match[0]);
    assert.equal(activities.length, 1);
    assert.match(activities[0] as string, /WidgetActionActivity/);
    assert.match(activities[0] as string, /android:exported="false"/);
    assert.doesNotMatch(activities[0] as string, /intent-filter/);
  });

  it('references only resources that exist', () => {
    const refs = [...manifest.matchAll(/@(xml|layout|drawable|string|color)\/([A-Za-z0-9_]+)/g)];
    const widgetInfo = read(`${MAIN}/res/xml/rlr_widget_info.xml`);
    const layouts = resourceNames('layout').map((name) => read(`${MAIN}/res/layout/${name}.xml`));
    const drawables = resourceNames('drawable').map((name) => read(`${MAIN}/res/drawable/${name}.xml`));
    refs.push(...widgetInfo.matchAll(/@(xml|layout|drawable|string|color)\/([A-Za-z0-9_]+)/g));
    for (const text of [...layouts, ...drawables]) {
      refs.push(...text.matchAll(/@(layout|drawable|string|color)\/([A-Za-z0-9_]+)/g));
    }
    assert.ok(refs.length > 10);
    for (const [, kind, name] of refs) {
      const known =
        kind === 'string' || kind === 'color'
          ? definedValues(kind)
          : resourceNames(kind as 'layout' | 'drawable' | 'xml');
      assert.ok(known.includes(name as string), `missing @${kind}/${name}`);
    }
  });
});

describe('Android widget provider info and layouts', () => {
  const info = read(`${MAIN}/res/xml/rlr_widget_info.xml`);

  it('is resizable, home-screen only and never schedules periodic updates', () => {
    assert.match(info, /android:updatePeriodMillis="0"/);
    assert.match(info, /android:resizeMode="horizontal\|vertical"/);
    assert.match(info, /android:widgetCategory="home_screen"/);
    assert.match(info, /android:initialLayout="@layout\/rlr_widget"/);
    assert.match(info, /android:targetCellWidth="2"/);
  });

  it('uses only RemoteViews-safe views, shares ids across layouts and has 48dp action targets', () => {
    const allowed = new Set(['LinearLayout', 'TextView']);
    const idsPerLayout: string[][] = [];
    for (const name of resourceNames('layout')) {
      const layout = read(`${MAIN}/res/layout/${name}.xml`);
      for (const tag of layout.matchAll(/<([A-Za-z.]+)[\s>]/g)) {
        assert.ok(allowed.has(tag[1] as string), `${name} uses ${tag[1]}`);
      }
      const ids = [...layout.matchAll(/@\+id\/(rlr_widget_[a-z_]+)/g)].map((match) => match[1] as string).sort();
      idsPerLayout.push(ids);
      assert.match(layout, /android:id="@\+id\/rlr_widget_action"[\s\S]*?android:layout_height="48dp"/);
      assert.doesNotMatch(layout, /Chronometer|TextClock/);
    }
    assert.ok(idsPerLayout.length >= 2);
    for (const ids of idsPerLayout) {
      assert.deepEqual(ids, idsPerLayout[0]);
    }
    const used = [...new Set([...allKotlin.matchAll(/R\.id\.(rlr_widget_[a-z_]+)/g)].map((match) => match[1] as string))].sort();
    assert.deepEqual(used, idsPerLayout[0]);
  });

  it('keeps the native fallback strings in sync with the TypeScript projection', () => {
    const strings = read(`${MAIN}/res/values/rlr_widget_strings.xml`);
    const value = (name: string) => new RegExp(`<string name="${name}">([^<]*)</string>`).exec(strings)?.[1];
    assert.equal(value('rlr_widget_unknown_title'), WIDGET_UNKNOWN_TITLE);
    assert.equal(value('rlr_widget_unknown_detail'), WIDGET_UNKNOWN_DETAIL);
    assert.equal(value('rlr_widget_setup_title'), WIDGET_SETUP_TITLE);
    assert.equal(value('rlr_widget_setup_detail'), WIDGET_SETUP_DETAIL);
    assert.equal(value('rlr_widget_open'), WIDGET_OPEN_LABEL);
  });
});

describe('Android widget native code safety', () => {
  it('only builds explicit, immutable PendingIntents', () => {
    const renderer = kotlin('WidgetRenderer.kt');
    const pending = [...allKotlin.matchAll(/PendingIntent\.(get\w+)\(/g)].map((match) => match[1]);
    assert.deepEqual([...pending].sort(), ['getActivity', 'getBroadcast']);
    assert.match(renderer, /PendingIntent\.FLAG_IMMUTABLE/);
    assert.match(kotlin('WidgetExpiry.kt'), /PendingIntent\.FLAG_IMMUTABLE/);
    assert.doesNotMatch(allKotlin, /FLAG_MUTABLE/);
    assert.match(renderer, /Intent\(context, WidgetActionActivity::class\.java\)/);
    assert.match(kotlin('WidgetExpiry.kt'), /Intent\(context, RedLightWidgetProvider::class\.java\)/);
    assert.doesNotMatch(allKotlin, /Intent\(Intent\.ACTION|Intent\("/, 'no implicit intents');
  });

  it('adds no wake-ups, timers, boot hooks, location access or network use beyond the one expiry alarm', () => {
    assert.doesNotMatch(
      allKotlin,
      /JobScheduler|WorkManager|Handler\(|Timer\b|Chronometer|BOOT_COMPLETED|LocationManager|FusedLocation|HttpURLConnection|OkHttp|startForegroundService|startService|sendBroadcast|WakeLock/,
    );
  });

  it('schedules at most one non-wakeup, inexact, one-shot alarm (no exact, repeating or wakeup variants)', () => {
    const expiry = kotlin('WidgetExpiry.kt');
    const alarmCalls = [...allKotlin.matchAll(/\.(set\w*|setRepeating|setExact\w*|setInexactRepeating|setWindow)\(\s*AlarmManager\.(\w+)/g)];
    assert.deepEqual(
      alarmCalls.map((match) => [match[1], match[2]]),
      [['set', 'RTC']],
    );
    assert.doesNotMatch(allKotlin, /RTC_WAKEUP|ELAPSED_REALTIME_WAKEUP|ELAPSED_REALTIME\b|setAlarmClock|setAndAllowWhileIdle|setExact|setRepeating|setInexactRepeating|SCHEDULE_EXACT_ALARM|USE_EXACT_ALARM/);
    assert.match(expiry, /alarms\.cancel\(pending\)/, 'every write replaces (cancels) the previous alarm');
    assert.match(expiry, /if \(validUntilMs != null\)/, 'an unbounded snapshot leaves no alarm behind');
    assert.match(allKotlin, /ACTION_EXPIRE/);
    assert.match(kotlin('RedLightWidgetProvider.kt'), /WidgetExpiry\.ACTION_EXPIRE[\s\S]*WidgetRenderer\.updateAll/);
    assert.match(kotlin('RedLightWidgetModule.kt'), /WidgetExpiry\.reschedule\(context, WidgetExpiry\.validUntilOf\(snapshotJson\)\)/);
  });

  it('the trampoline only records a request and opens the app launcher entry, never starting tracking', () => {
    const activity = kotlin('WidgetActionActivity.kt');
    assert.match(activity, /WidgetStore\.putCommand/);
    assert.match(activity, /getLaunchIntentForPackage\(packageName\)/);
    assert.match(activity, /finish\(\)/);
    assert.match(activity, /COMMAND_START\) WidgetRenderer\.COMMAND_START else WidgetRenderer\.COMMAND_VIEW/);
  });

  it('stores the display cache outside Android auto-backup and keeps coordinates out of it', () => {
    const store = kotlin('WidgetStore.kt');
    assert.match(store, /noBackupFilesDir/);
    assert.doesNotMatch(allKotlin, /latitude|longitude|coords/i);
  });

  it('shows the unknown state after a reboot or an expired claim instead of trusting the cache', () => {
    const renderer = kotlin('WidgetRenderer.kt');
    assert.match(renderer, /BOOT_COUNT|currentBootCount/);
    assert.match(renderer, /rebooted/);
    assert.match(renderer, /validUntilMs/);
    assert.match(renderer, /now >= validUntil/);
    assert.match(renderer, /unknownModel/);
  });
});
