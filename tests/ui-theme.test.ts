import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  ANDROID_FALLBACK_STATUS_BAR,
  ANDROID_NAV_BAR_ALLOWANCE,
  MIN_TEXT_CONTRAST,
  MIN_TOUCH_TARGET,
  ROOT_TABS,
  STATUS_TONES,
  TAB_BAR_HEIGHT,
  TABULAR_NUMS,
  colors,
  contrastRatio,
  heroFontSizeFor,
  parseHexColor,
  resolveScreenInsets,
  spacing,
  statusAccessibilityLabel,
  typography,
  type StatusTone,
} from '../src/ui/theme';
import { systemBackAction } from '../src/ui/system-back';

describe('redesign 2.0 colour tokens', () => {
  it('uses the approved dark palette', () => {
    assert.equal(colors.bg, '#111111');
    assert.equal(colors.surface, '#1e1e1e');
    assert.equal(colors.surfaceRaised, '#232323');
    assert.equal(colors.separator, '#333333');
    assert.equal(colors.text, '#ffffff');
    assert.equal(colors.primary, '#4ade80');
  });

  it('keeps AA contrast for every text-on-surface pairing the primitives use', () => {
    const surfaces = [colors.bg, colors.surface, colors.surfaceRaised];
    const texts = [colors.text, colors.textSoft, colors.textMuted, colors.primary, colors.caution, colors.danger, colors.info];
    for (const surface of surfaces) {
      for (const text of texts) {
        const ratio = contrastRatio(text, surface);
        assert.ok(ratio >= MIN_TEXT_CONTRAST, `${text} on ${surface} is ${ratio.toFixed(2)}:1`);
      }
    }
  });

  it('keeps AA contrast on filled buttons and badges', () => {
    assert.ok(contrastRatio(colors.onPrimary, colors.primary) >= MIN_TEXT_CONTRAST);
    assert.ok(contrastRatio(colors.onCaution, colors.caution) >= MIN_TEXT_CONTRAST);
    assert.ok(contrastRatio(colors.text, colors.dangerFill) >= MIN_TEXT_CONTRAST);
    // Legacy screens still draw WHITE text on this fill until they are migrated.
    assert.ok(contrastRatio(colors.text, colors.primaryFillLegacy) >= MIN_TEXT_CONTRAST);
    for (const tone of Object.keys(STATUS_TONES) as StatusTone[]) {
      const spec = STATUS_TONES[tone];
      const ratio = contrastRatio(spec.fg, spec.bg);
      assert.ok(ratio >= MIN_TEXT_CONTRAST, `${tone} badge is ${ratio.toFixed(2)}:1`);
    }
  });

  it('contrast helper matches known WCAG reference values', () => {
    assert.equal(Math.round(contrastRatio('#ffffff', '#000000')), 21);
    assert.equal(contrastRatio('#777777', '#777777'), 1);
    assert.throws(() => parseHexColor('#fff'));
  });
});

describe('redesign 2.0 status tones', () => {
  it('never relies on colour alone: every tone has a glyph and a spoken prefix', () => {
    for (const tone of Object.keys(STATUS_TONES) as StatusTone[]) {
      const spec = STATUS_TONES[tone];
      assert.ok(spec.icon.length > 0, `${tone} icon`);
      assert.ok(spec.spokenPrefix.length > 0, `${tone} prefix`);
    }
    const glyphs = new Set(Object.values(STATUS_TONES).map((spec) => spec.icon));
    assert.equal(glyphs.size, Object.keys(STATUS_TONES).length, 'tone glyphs must be distinct');
  });

  it('builds a screen-reader label that names the tone', () => {
    assert.equal(statusAccessibilityLabel('caution', 'Waiting for start'), 'Warning: Waiting for start');
    assert.equal(statusAccessibilityLabel('success', 'Personal best'), 'Success: Personal best');
  });

  it('reserves red for failure and amber for waiting', () => {
    assert.equal(STATUS_TONES.danger.fg, colors.danger);
    assert.equal(STATUS_TONES.caution.fg, colors.caution);
    assert.equal(STATUS_TONES.success.fg, colors.primary);
  });
});

describe('redesign 2.0 scales and touch targets', () => {
  it('has a strictly increasing spacing scale', () => {
    const values = Object.values(spacing);
    for (let i = 1; i < values.length; i += 1) {
      assert.ok(values[i]! > values[i - 1]!, `spacing step ${i}`);
    }
  });

  it('uses a 48dp minimum touch target and a tab bar that can host it', () => {
    assert.equal(MIN_TOUCH_TARGET, 48);
    assert.ok(TAB_BAR_HEIGHT >= MIN_TOUCH_TARGET);
  });

  it('makes the hero the largest type and uses tabular numerals for numbers', () => {
    const sizes = Object.values(typography).map((entry) => entry.fontSize);
    assert.equal(typography.hero.fontSize, Math.max(...sizes));
    assert.deepEqual([...TABULAR_NUMS], ['tabular-nums']);
  });

  it('shrinks long hero times instead of clipping them, never below display size', () => {
    assert.equal(heroFontSizeFor('7:21'), typography.hero.fontSize);
    assert.equal(heroFontSizeFor('07:21'), typography.hero.fontSize);
    assert.ok(heroFontSizeFor('1:07:21') < typography.hero.fontSize);
    assert.ok(heroFontSizeFor('12:07:21') >= typography.display.fontSize);
    assert.ok(heroFontSizeFor('12:07:21') <= heroFontSizeFor('1:07:21'));
  });
});

describe('redesign 2.0 screen insets without safe-area-context', () => {
  it('uses the reported Android status bar height and a nav-bar allowance', () => {
    assert.deepEqual(resolveScreenInsets({ os: 'android', statusBarHeight: 36 }), {
      top: 36,
      bottom: ANDROID_NAV_BAR_ALLOWANCE,
    });
  });

  it('falls back when Android reports no usable status bar height', () => {
    for (const statusBarHeight of [undefined, 0, -1]) {
      assert.equal(resolveScreenInsets({ os: 'android', statusBarHeight }).top, ANDROID_FALLBACK_STATUS_BAR);
    }
  });

  it('gives iOS a notch allowance and other platforms none', () => {
    assert.ok(resolveScreenInsets({ os: 'ios', statusBarHeight: undefined }).top > 0);
    assert.deepEqual(resolveScreenInsets({ os: 'other', statusBarHeight: undefined }), { top: 0, bottom: 0 });
  });
});

describe('redesign 2.0 root navigation vocabulary', () => {
  it('is exactly Start | Journeys | Settings', () => {
    assert.deepEqual(
      ROOT_TABS.map((tab) => tab.label),
      ['Start', 'Journeys', 'Settings'],
    );
    assert.deepEqual(
      ROOT_TABS.map((tab) => tab.id),
      ['start', 'journeys', 'settings'],
    );
  });
});

describe('redesign 2.0 stage-0 guard rails', () => {
  it('leaves system-back behaviour untouched by the visual system (stage 1 changes it deliberately)', () => {
    assert.equal(systemBackAction('home'), 'none');
    assert.equal(systemBackAction('attempt-result'), 'acknowledgeAttemptResult');
    assert.equal(systemBackAction('attempt'), 'inspectAttempt');
  });

  it('keeps the legacy shared styles on the token palette (no stray legacy hex for surfaces/text)', () => {
    const source = readFileSync('src/ui/styles.ts', 'utf8');
    assert.match(source, /from '\.\/theme'/);
    for (const legacy of ["'#1b1b1b'", "'#f5f5f5'", "'#9aa0a6'", "'#444444'"]) {
      assert.ok(!source.includes(legacy), `styles.ts should use tokens instead of ${legacy}`);
    }
  });

  it('keeps theme tokens free of React Native imports so they stay unit-testable', () => {
    const source = readFileSync('src/ui/theme.ts', 'utf8');
    assert.doesNotMatch(source, /from 'react-native'/);
  });

  it('keeps primitives presentation-only (no domain, persistence, tracking or product imports)', () => {
    const source = readFileSync('src/ui/primitives.tsx', 'utf8');
    assert.doesNotMatch(source, /from '\.\.\/(domain|persistence|tracking|product)/);
  });
});
