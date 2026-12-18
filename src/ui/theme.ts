/**
 * Red Light RNG 2.0 shared visual tokens (issue #85, stage 0).
 *
 * Pure data and pure helpers only: this module deliberately imports nothing from `react-native`
 * so the token contract (contrast, touch targets, scales) can be unit tested under the node test
 * runner. Components consume it through `./primitives` and `./styles`.
 *
 * Presentation only. Nothing here may influence tracking, timing, ranking or persistence.
 */

export const colors = {
  /** App background. */
  bg: '#111111',
  /** Default card / row surface. */
  surface: '#1e1e1e',
  /** Raised or nested surface (selected card, input, sheet). */
  surfaceRaised: '#232323',
  /** Hairline separators and card outlines. */
  separator: '#333333',
  /** Primary text. */
  text: '#ffffff',
  /** Secondary text. Must keep AA contrast on bg, surface and surfaceRaised. */
  textMuted: '#9aa0a6',
  /** Softer-than-primary body copy (long explanations). */
  textSoft: '#c5c8ce',
  /** Green: primary action, success, genuine improvement. */
  primary: '#4ade80',
  /** Text/icon colour to place ON a `primary` fill. */
  onPrimary: '#052e16',
  /** Amber: waiting, caution, stale, partial. Never a failure. */
  caution: '#fbbf24',
  /** Text/icon colour to place ON a `caution` fill. */
  onCaution: '#2b1d00',
  /** Red: actual failure / destructive. Text-safe on dark surfaces. */
  danger: '#f87171',
  /** Solid red fill that carries WHITE text (destructive buttons). */
  dangerFill: '#b42318',
  /** Info / neutral accent (restore links, selected map ring). */
  info: '#4fc3f7',
  /** Scrim behind sheets/dialog-like overlays. */
  scrim: 'rgba(0,0,0,0.6)',
} as const;

export type ColorToken = keyof typeof colors;

/** 4dp base scale. Use these; do not hand-pick pixel gaps in new code. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export type SpacingToken = keyof typeof spacing;

/** Horizontal screen gutter. Matches the legacy `styles.content.paddingHorizontal`. */
export const SCREEN_GUTTER = spacing.xl;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

/** Minimum touch target edge in dp (Android guideline). Every pressable primitive honours it. */
export const MIN_TOUCH_TARGET = 48;

/** Height of the bottom tab bar content (excluding the bottom inset). */
export const TAB_BAR_HEIGHT = 64;

/**
 * Type scale. Sizes are in sp (React Native scales them with the system font size), so layouts
 * built from these must tolerate growth: use `minHeight`, never fixed heights, around text.
 */
export const typography = {
  /** The single dominant metric of a screen (official time). */
  hero: { fontSize: 56, lineHeight: 62, fontWeight: '800' },
  /** Large secondary metric (PB, rank). */
  display: { fontSize: 34, lineHeight: 40, fontWeight: '700' },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  caption: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  /** Uppercase section / kicker label; apply `letterSpacing` from `LABEL_LETTER_SPACING`. */
  label: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  button: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
} as const;

export type TypographyToken = keyof typeof typography;

export const LABEL_LETTER_SPACING = 1.2;

/** Applied to every time/number that changes or is compared, so digits do not jitter. */
export const TABULAR_NUMS = ['tabular-nums'] as const;

/**
 * Hero time font size that keeps `m:ss` and `h:mm:ss` on one line at the default font scale.
 * `7:21` / `07:21` fit at full size; `1:07:21` and longer shrink. Never goes below `display`.
 */
export function heroFontSizeFor(text: string): number {
  const chars = text.length;
  if (chars <= 5) return typography.hero.fontSize;
  if (chars <= 7) return 48;
  return typography.display.fontSize;
}

// ---------------------------------------------------------------------------------------------
// Status tones: meaning is carried by an icon glyph AND a text label, never by colour alone.
// ---------------------------------------------------------------------------------------------

export type StatusTone = 'success' | 'caution' | 'danger' | 'neutral' | 'info';

export type StatusToneSpec = {
  /** Glyph shown next to the label (decorative for screen readers; the label carries meaning). */
  icon: string;
  /** Accessibility word used when a screen supplies only a custom label. */
  spokenPrefix: string;
  fg: string;
  bg: string;
};

export const STATUS_TONES: Record<StatusTone, StatusToneSpec> = {
  success: { icon: '✓', spokenPrefix: 'Success', fg: colors.primary, bg: '#12301f' },
  caution: { icon: '!', spokenPrefix: 'Warning', fg: colors.caution, bg: '#33260a' },
  danger: { icon: '✕', spokenPrefix: 'Problem', fg: colors.danger, bg: '#3a1616' },
  neutral: { icon: '•', spokenPrefix: 'Status', fg: colors.textMuted, bg: colors.surfaceRaised },
  info: { icon: 'i', spokenPrefix: 'Info', fg: colors.info, bg: '#10303f' },
};

/** Screen-reader label for a badge: `Warning: Waiting for start`. */
export function statusAccessibilityLabel(tone: StatusTone, label: string): string {
  return `${STATUS_TONES[tone].spokenPrefix}: ${label}`;
}

// ---------------------------------------------------------------------------------------------
// Contrast helpers (WCAG 2.x relative luminance), used by tests and by anyone adding a new token.
// ---------------------------------------------------------------------------------------------

export function parseHexColor(hex: string): [number, number, number] {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!match) {
    throw new Error(`Expected a #rrggbb colour, got "${hex}"`);
  }
  const value = parseInt(match[1]!, 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function channelLuminance(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexColor(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG AA for normal text. */
export const MIN_TEXT_CONTRAST = 4.5;

// Screen insets. `react-native-safe-area-context` is NOT a dependency of this app and adding it
// (a native module) needs owner approval, so insets come from RN core only:
//  - top: `StatusBar.currentHeight`. On RN 0.86 Android this is the TOP of the status-bar /
//    navigation-bar / display-cutout insets read from the real window insets, in dp. It is a
//    constant captured when the module loads; the app is portrait-locked (app.json), so it does
//    not go stale on rotation.
//  - bottom: RN core exposes no bottom inset. The only core measurement is the difference between
//    `Dimensions.get('screen').height` (real display) and `Dimensions.get('window').height` (app
//    window). That difference is the navigation bar (plus the status bar when the window metrics
//    exclude it), so it can only OVER-estimate, which is the safe direction. It is trusted only
//    when plausible (0 < delta <= MAX), and never lets the inset drop below the conservative
//    allowance, because in forced edge-to-edge the window metrics may already include the bars
//    (delta 0) while the nav bar still overlaps content. It is re-evaluated on every dimension
//    change (rotation, fold, multi-window), not memoized once.
// Real per-device values still need a physical-device check; see docs/specs/redesign-2.0.md 2.3.
// ---------------------------------------------------------------------------------------------

export type ScreenInsets = { top: number; bottom: number };

export type InsetInputs = {
  os: 'android' | 'ios' | 'other';
  /** `StatusBar.currentHeight` (Android only; undefined elsewhere). */
  statusBarHeight: number | undefined;
  /** `Dimensions.get('screen').height` in dp (Android measurement input). */
  screenHeight?: number;
  /** `Dimensions.get('window').height` in dp (Android measurement input). */
  windowHeight?: number;
};

export const ANDROID_FALLBACK_STATUS_BAR = 24;
export const IOS_TOP_ALLOWANCE = 50;
export const ANDROID_NAV_BAR_ALLOWANCE = 24;
export const IOS_HOME_INDICATOR_ALLOWANCE = 20;
/** Largest screen-minus-window gap trusted as system bars (3-button nav is about 48dp + status bar). */
export const ANDROID_MAX_MEASURED_BOTTOM_INSET = 96;

/**
 * Bottom system-bar height from the screen/window height difference, or null when it is not a
 * plausible measurement (missing, non-finite, zero, negative or a multi-window sized gap).
 */
export function measureAndroidBottomInset(
  screenHeight: number | undefined,
  windowHeight: number | undefined,
): number | null {
  if (screenHeight == null || windowHeight == null || !Number.isFinite(screenHeight) || !Number.isFinite(windowHeight)) {
    return null;
  }
  const delta = screenHeight - windowHeight;
  return delta > 0 && delta <= ANDROID_MAX_MEASURED_BOTTOM_INSET ? delta : null;
}

export function resolveScreenInsets({ os, statusBarHeight, screenHeight, windowHeight }: InsetInputs): ScreenInsets {
  if (os === 'android') {
    const top = statusBarHeight != null && statusBarHeight > 0 ? statusBarHeight : ANDROID_FALLBACK_STATUS_BAR;
    const measured = measureAndroidBottomInset(screenHeight, windowHeight);
    return { top, bottom: Math.max(ANDROID_NAV_BAR_ALLOWANCE, measured ?? 0) };
  }
  if (os === 'ios') {
    return { top: IOS_TOP_ALLOWANCE, bottom: IOS_HOME_INDICATOR_ALLOWANCE };
  }
  return { top: 0, bottom: 0 };
}

// ---------------------------------------------------------------------------------------------
// Bottom navigation contract (stage 1 wires it; stage 0 only fixes the vocabulary).
// ---------------------------------------------------------------------------------------------

export type RootTabId = 'start' | 'journeys' | 'settings';

export const ROOT_TABS: readonly { id: RootTabId; label: string; icon: string }[] = [
  { id: 'start', label: 'Start', icon: '▶' },
  { id: 'journeys', label: 'Journeys', icon: '⌁' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];
